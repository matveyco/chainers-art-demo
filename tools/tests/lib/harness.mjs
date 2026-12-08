// Headless harness for the Expedition gun code: bundles the real sources with esbuild for node, then drives the
// Arsenal with a stub engine, player, level and mobs at a fixed frame rate. No browser, no WebGL.
import * as esbuild from 'esbuild';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '../../..');
const FPS = path.join(ROOT, 'src/expedition/src/fps');

let cached = null;
// Bundles arsenal.js (+ config and the engine's pc) into one ES module and imports it.
export async function loadGunCode() {
  if (cached) return cached;
  const out = await esbuild.build({
    stdin: {
      contents: `export * from './arsenal.js'; export * as config from './config.js'; export { pc } from '../world/engine.js';
        export { makeBaseStats } from './meta.js';`,
      resolveDir: FPS,
      loader: 'js',
    },
    bundle: true,
    format: 'esm',
    platform: 'node',
    write: false,
    nodePaths: [path.join(ROOT, 'tools/node_modules')],
    logLevel: 'silent',
  });
  const file = path.join(os.tmpdir(), `exp-guns-${process.pid}-${Date.now()}.mjs`);
  fs.writeFileSync(file, out.outputFiles[0].text);
  cached = await import(pathToFileURL(file).href);
  fs.rmSync(file);
  // Components need a running app; headless, they are plain records.
  cached.pc.Entity.prototype.addComponent = function (type, data = {}) {
    const comp = { ...data, meshInstances: data.meshInstances || [], layers: data.layers || [] };
    this[type] = comp;
    return comp;
  };
  return cached;
}

const noop = () => {};
// Anything not listed answers with a no-op, so new fx/hud calls never break a test.
const stub = (fields = {}) =>
  new Proxy(fields, {
    get: (t, k) => (k in t ? t[k] : noop),
  });

// A world with one gun, a player standing still at the origin looking down -Z, and optional targets.
export async function makeWorld({ weapon = 'nailer', level = 1, tune = null, free = true, targets = [] } = {}) {
  const G = await loadGunCode();
  const { pc, config } = G;
  const camera = new pc.Entity('camera');
  const engine = {
    camera,
    viewLayer: { id: 99 },
    hasModel: () => false,
    model: (name, opts = {}) => {
      const e = new pc.Entity(name);
      const box = new pc.Entity('placeholder');
      e.addChild(box);
      return e;
    },
    glowOf: noop,
    toViewLayer: noop,
    flatMaterial: () => ({}),
    tex: () => null,
  };
  const input = {
    live: true,
    down: {},
    hit: {},
    dx: 0,
    dy: 0,
    wheel: 0,
    press(action) {
      this.hit[action] = true;
      this.down[action] = true;
    },
    release(action) {
      this.down[action] = false;
    },
    endFrame() {
      this.hit = {};
      this.dx = 0;
      this.dy = 0;
      this.wheel = 0;
    },
  };
  const D2R = Math.PI / 180;
  const player = {
    stats: G.makeBaseStats(),
    pos: new pc.Vec3(0, 0, 0),
    vel: new pc.Vec3(0, 0, 0),
    yaw: 0,
    pitch: 0,
    eye: config.VIEW.eye,
    speed: 0,
    onGround: true,
    crouching: false,
    sliding: 0,
    sprinting: false,
    frozen: false,
    dead: false,
    hp: 100,
    fovBase: 72,
    bob: 0,
    bobT: 0,
    dip: 0,
    roll: 0,
    surge: 0,
    recoilP: 0,
    recoilY: 0,
    aimOffsetP: 0,
    aimOffsetY: 0,
    punches: [],
    fovPunches: [],
    eyePos(out = new pc.Vec3()) {
      return out.set(this.pos.x, this.pos.y + this.eye, this.pos.z);
    },
    aim(out = new pc.Vec3()) {
      const p = this.pitch + (this.aimOffsetP || 0) * D2R,
        y = this.yaw + (this.aimOffsetY || 0) * D2R,
        c = Math.cos(p);
      return out.set(-Math.sin(y) * c, Math.sin(p), -Math.cos(y) * c);
    },
    kick(p, y) {
      this.recoilP += p; // old API: only counted
    },
    viewPunch(p, y, r) {
      this.punches.push([p, y, r]);
    },
    fovPunch(d) {
      this.fovPunches.push(d);
    },
    heal: () => 0,
  };
  // Targets are spheres: {x, y, z, r, hp}
  const mobList = targets.map((t, i) => ({
    id: i + 1,
    alive: true,
    x: t.x,
    y: t.y - t.r,
    z: t.z,
    r: t.r,
    sc: 1,
    air: 0,
    yaw: 0,
    hp: t.hp || 1e9,
    maxHp: t.hp || 1e9,
    flinchV: 0,
    vx: 0,
    vz: 0,
    colors: ['#777777'],
    def: { name: 'dummy', size: [t.r, t.r * 2, t.r], elite: false, boss: false },
    parts: { weak: [], armor: [] },
    _c: t,
  }));
  const hitsLog = [];
  const mobs = stub({
    list: mobList,
    rayHit(ox, oy, oz, dx, dy, dz, maxDist, pad = 0, skip = null) {
      let best = null;
      for (const m of mobList) {
        if (!m.alive || m === skip || (skip && skip.has && skip.has(m))) continue;
        const t = m._c,
          tx = t.x - ox,
          ty = t.y - oy,
          tz = t.z - oz,
          along = tx * dx + ty * dy + tz * dz,
          perp2 = tx * tx + ty * ty + tz * tz - along * along,
          R = t.r + pad;
        if (perp2 > R * R) continue;
        let d = along - Math.sqrt(R * R - perp2);
        if (d < 0) d = along + Math.sqrt(R * R - perp2) >= 0 ? 0 : -1;
        if (d < 0 || d > maxDist) continue;
        if (!best || d < best.t) best = { mob: m, t: d, zone: 'body', part: null, x: ox + dx * d, y: oy + dy * d, z: oz + dz * d };
      }
      return best;
    },
    damage(mob, amount, opts = {}) {
      const dealt = Math.max(1, Math.round(amount));
      mob.hp -= dealt;
      const killed = mob.hp <= 0;
      if (killed) mob.alive = false;
      hitsLog.push({ mob, dealt, opts });
      return { dealt, killed, zone: opts.zone || 'body', crit: false };
    },
    centre(mob, out = new pc.Vec3()) {
      return out.set(mob._c.x, mob._c.y, mob._c.z);
    },
    nearest: () => null,
    blast: () => [],
  });
  const lvl = stub({
    solids: stub({ ray: () => null, sees: () => true }),
    terrain: stub({ isWater: () => false }),
    heightAt: () => 0,
  });
  const fx = stub({});
  const shots = stub({ fired: [], fire(o) { this.fired.push(o); } });
  const arsenal = new G.Arsenal(engine, input, player, lvl, fx, shots, mobs);
  arsenal.free = free;
  arsenal.equip(['revolver', weapon === 'revolver' ? null : weapon, null], { [weapon]: level }, tune ? { [weapon]: tune } : {});
  if (weapon === 'revolver') arsenal.cur = 0;
  arsenal._show && arsenal._show();
  const log = { shots: [], hits: hitsLog, events: [] };
  arsenal.cb.shot = (W, count, hits, kills) => log.shots.push({ t: world.time, count, hits, kills });
  arsenal.cb.dry = () => log.events.push({ t: world.time, e: 'dry' });
  const world = {
    G,
    pc,
    config,
    engine,
    input,
    player,
    arsenal,
    mobs,
    shots,
    log,
    time: 0,
    // Runs the game's frame order for the arsenal: input is read, then cleared at the end of the frame.
    step(dt) {
      this.time += dt;
      arsenal.update(dt);
      input.endFrame();
    },
    run(seconds, dt, each = null) {
      const n = Math.round(seconds / dt);
      for (let i = 0; i < n; i++) {
        if (each) each(i, this);
        this.step(dt);
      }
    },
    // Settles the draw animation so the gun can fire.
    ready() {
      this.run(1.2, 1 / 60);
      log.shots.length = 0;
      log.events.length = 0;
      hitsLog.length = 0;
    },
  };
  return world;
}
