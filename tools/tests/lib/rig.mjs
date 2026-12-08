// Headless stand-ins for the engine, input, level and FX so PlayerController can run under Node.
// Works with both the shipped controller and the fixed-step one (same public surface).

export function makeInput() {
  return {
    live: true,
    sens: 1,
    dx: 0,
    dy: 0,
    down: {},
    hit: {},
    // Hold or release a key; a press also raises the one-frame `hit` flag.
    set(key, on) {
      if (on && !this.down[key]) this.hit[key] = true;
      this.down[key] = on;
    },
    tap(key) {
      this.hit[key] = true;
    },
    endFrame() {
      this.hit = {};
      this.dx = 0;
      this.dy = 0;
    },
  };
}

export function makeEngine() {
  const listeners = {};
  const cam = {
    pos: { x: 0, y: 0, z: 0 },
    camera: { fov: 72, aspectRatio: 16 / 9, horizontalFov: false, camera: {} },
    setPosition(x, y, z) {
      this.pos.x = x;
      this.pos.y = y;
      this.pos.z = z;
    },
    getPosition() {
      return this.pos;
    },
    setRotation(q) {
      this.rot = q.clone ? q.clone() : q;
    },
  };
  return {
    camera: cam,
    rig: { shake: 0 },
    shake(a) {
      this.rig.shake = Math.max(this.rig.shake, a);
    },
    app: {
      on(name, fn) {
        (listeners[name] || (listeners[name] = [])).push(fn);
      },
      fire(name, ...args) {
        for (const fn of listeners[name] || []) fn(...args);
      },
    },
  };
}

export function makeFx(engine) {
  return {
    burst() {},
    shake(a) {
      engine.shake(a);
    },
  };
}

// A level around a CollisionWorld. `heightAt` defaults to flat ground at y = 0.
export function makeLevel(game, heightAt = () => 0, opts = {}) {
  const solids = new game.CollisionWorld(128, heightAt);
  const level = {
    solids,
    heightAt,
    bounds: opts.bounds ?? 102,
    terrain: {
      heightAt,
      isWater: opts.isWater || (() => false),
      slopeAt(x, z, s = 1.2) {
        return Math.hypot(heightAt(x + s, z) - heightAt(x - s, z), heightAt(x, z + s) - heightAt(x, z - s)) / (2 * s);
      },
    },
  };
  return level;
}

export function makePlayer(game, level, opts = {}) {
  const engine = makeEngine();
  const input = makeInput();
  const fx = makeFx(engine);
  const player = new game.PlayerController(engine, input, level, fx);
  player.radius = 0.38;
  player.height = 1.8;
  if (opts.beasts) player.beasts = opts.beasts;
  player.place(opts.x ?? 0, opts.z ?? 0, opts.yaw ?? 0);
  return { player, input, engine, fx };
}

// Runs `seconds` of game time at `fps`, calling `each(frameIndex, t)` before every frame.
export function run(rig, fps, seconds, each) {
  const dt = 1 / fps;
  const frames = Math.round(seconds * fps);
  for (let i = 0; i < frames; i++) {
    if (each && each(i, i * dt) === false) return i;
    rig.player.update(dt);
    rig.engine.app.fire('prerender');
    rig.input.endFrame();
  }
  return frames;
}

// Small deterministic PRNG for tests.
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
