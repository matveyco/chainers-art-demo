// Movement numbers of the first-person controller, measured headless on flat ground.
//   node tests/player-movement.test.mjs                 measure this worktree and check the targets
//   node tests/player-movement.test.mjs --src <dir>     only measure another copy of src/expedition/src
import { loadGame, arg } from './lib/load.mjs';
import { makeLevel, makePlayer, run } from './lib/rig.mjs';

const src = arg('src');
const game = await loadGame(src);
const checking = !src;
const failures = [];
const check = (ok, what) => {
  if (!ok) failures.push(what);
};
const fmt = (v, d = 2) => (typeof v === 'number' ? v.toFixed(d) : String(v));

function fresh(heightAt, opts) {
  const level = makeLevel(game, heightAt);
  return { level, rig: makePlayer(game, level, opts) };
}

// Horizontal speed averaged over the last second of holding `keys` for `seconds`.
function steadySpeed(keys, fps = 60, seconds = 4) {
  const { rig } = fresh();
  for (const k of keys) rig.input.set(k, true);
  let x0 = 0,
    z0 = 0;
  run(rig, fps, seconds, (i, t) => {
    if (Math.abs(t - (seconds - 1)) < 0.5 / fps) {
      x0 = rig.player.pos.x;
      z0 = rig.player.pos.z;
    }
  });
  return Math.hypot(rig.player.pos.x - x0, rig.player.pos.z - z0);
}

function jumpApex(fps) {
  const { rig } = fresh();
  run(rig, fps, 0.3);
  rig.input.tap('jump');
  let apex = 0,
    air = 0,
    left = false;
  run(rig, fps, 1.5, () => {
    apex = Math.max(apex, rig.player.pos.y);
    if (!rig.player.onGround) {
      left = true;
      air += 1 / fps;
    }
  });
  return { apex, air: left ? air : 0 };
}

function timeTo(fraction, fps = 60) {
  const { rig } = fresh();
  rig.input.set('forward', true);
  let last = rig.player.pos.z,
    t = 0;
  const target = steadySpeed(['forward'], fps);
  run(rig, fps, 2, (i) => {
    const v = (last - rig.player.pos.z) * fps;
    last = rig.player.pos.z;
    if (i > 0 && v >= target * fraction && !t) t = i / fps;
  });
  return t;
}

function stopDistance(fps = 60) {
  const { rig } = fresh();
  rig.input.set('forward', true);
  run(rig, fps, 3);
  rig.input.set('forward', false);
  const z = rig.player.pos.z;
  run(rig, fps, 2);
  return Math.abs(rig.player.pos.z - z);
}

function slideFromSprint(fps = 60) {
  const { rig } = fresh();
  rig.input.set('forward', true);
  rig.input.set('sprint', true);
  run(rig, fps, 3);
  rig.input.tap('crouch');
  run(rig, fps, 1 / fps);
  return rig.player.sliding > 0;
}

// Dash, then chain slide -> jump -> slide ... and report the fastest horizontal speed seen.
function chainPeak(fps = 60) {
  const { rig } = fresh();
  const p = rig.player;
  rig.input.set('forward', true);
  rig.input.set('sprint', true);
  run(rig, fps, 1);
  rig.input.tap('dash');
  let peak = 0;
  run(rig, fps, 0.18);
  for (let hop = 0; hop < 8; hop++) {
    rig.input.tap('crouch');
    run(rig, fps, 0.25, () => {
      peak = Math.max(peak, Math.hypot(p.vel.x, p.vel.z));
    });
    rig.input.tap('jump');
    run(rig, fps, 0.7, (i) => {
      peak = Math.max(peak, Math.hypot(p.vel.x, p.vel.z));
      if (p.onGround && i > 2) return false;
    });
  }
  return peak;
}

// Holding forward + sprint and jumping again the moment we land: speed after 5 s.
function hopSpeed(fps = 60) {
  const { rig } = fresh();
  rig.input.set('forward', true);
  rig.input.set('sprint', true);
  run(rig, fps, 1);
  let x0 = 0,
    z0 = 0;
  run(rig, fps, 6, (i, t) => {
    if (!rig.player.onGround || i % 3 === 0) rig.input.tap('jump');
    if (Math.abs(t - 5) < 0.5 / fps) {
      x0 = rig.player.pos.x;
      z0 = rig.player.pos.z;
    }
  });
  return Math.hypot(rig.player.pos.x - x0, rig.player.pos.z - z0);
}

// Walk at a box of the given height (near edge 2.5 m ahead); returns the final feet height.
function stepOnto(height, fps) {
  const { level, rig } = fresh();
  level.solids.add({ kind: 'box', x: 0, z: -5.5, hx: 1, hz: 3, c: 1, s: 0, y0: -0.5, y1: height, walk: true });
  rig.input.set('forward', true);
  run(rig, fps, 1.2);
  return rig.player.pos.y;
}

// Sprinting straight up a ramp of the given slope (rise over run) for 3 s from its foot.
function climb(slope, fps = 60) {
  const ramp = (x, z) => Math.max(0, -z) * slope;
  const { rig } = fresh(ramp);
  rig.input.set('forward', true);
  rig.input.set('sprint', true);
  let z0 = 0;
  run(rig, fps, 3, (i, t) => {
    if (Math.abs(t - 2) < 0.5 / fps) z0 = rig.player.pos.z;
  });
  return { height: rig.player.pos.y, speed: Math.abs(rig.player.pos.z - z0) };
}

const rows = [];
const walk = steadySpeed(['forward']);
const sprint = steadySpeed(['forward', 'sprint']);
const crouchKeys = (() => {
  const { rig } = fresh();
  rig.input.tap('crouch');
  run(rig, 60, 0.05);
  rig.input.set('forward', true);
  let x0 = 0;
  run(rig, 60, 3, (i, t) => {
    if (Math.abs(t - 2) < 0.5 / 60) x0 = rig.player.pos.z;
  });
  return Math.abs(rig.player.pos.z - x0);
})();
rows.push(['walk speed (m/s)', walk], ['sprint speed (m/s)', sprint], ['crouch speed (m/s)', crouchKeys]);
rows.push(['time to 95 % walk (s)', timeTo(0.95)], ['stop distance from walk (m)', stopDistance()]);
rows.push(['slide startable from sprint', slideFromSprint()]);
rows.push(['dash/slide/jump chain peak (m/s)', chainPeak()]);
rows.push(['hopping W+Shift after 5 s (m/s)', hopSpeed()]);
const climbs = {};
for (const slope of [0.3, 0.6, 1.2]) {
  climbs[slope] = climb(slope);
  rows.push([`sprint up slope ${slope}: speed along / height after 3 s`, `${fmt(climbs[slope].speed)} / ${fmt(climbs[slope].height)}`]);
}
const apex = {};
for (const fps of [30, 60, 144]) {
  apex[fps] = jumpApex(fps);
  rows.push([`jump apex @${fps} fps (m)`, apex[fps].apex, 3], [`jump air time @${fps} fps (s)`, apex[fps].air, 3]);
}
const steps = {};
for (const fps of [20, 30, 60, 144]) {
  steps[fps] = [stepOnto(0.45, fps), stepOnto(0.62, fps)];
  rows.push([`feet after walking at 0.45 / 0.62 m box @${fps} fps`, `${fmt(steps[fps][0])} / ${fmt(steps[fps][1])}`]);
}

console.log(`\nPlayer movement (${src ? src : 'this worktree'})`);
for (const [name, v, d] of rows) console.log('  ' + name.padEnd(52) + fmt(v, d));

if (checking) {
  const P = game.PLAYER;
  check(Math.abs(walk - P.walk) < 0.05, `walk ${fmt(walk)} != ${P.walk}`);
  check(Math.abs(sprint - P.sprint) < 0.05, `sprint ${fmt(sprint)} != ${P.sprint}`);
  check(slideFromSprint(), 'slide cannot be started from a sprint');
  const apexes = Object.values(apex).map((a) => a.apex);
  check(Math.max(...apexes) - Math.min(...apexes) < 0.02, `jump apex depends on frame rate: ${apexes.map((a) => fmt(a, 3))}`);
  check(chainPeak() <= P.slide.max * 1.001, `speed chain not capped: ${fmt(chainPeak())}`);
  check(hopSpeed() <= sprint + 0.05, `hopping (${fmt(hopSpeed())}) beats running (${fmt(sprint)})`);
  check(climbs[0.6].speed < climbs[0.3].speed && climbs[0.3].speed < sprint, 'slopes do not slow the climb');
  check(climbs[1.2].height < 1.5, `a 1.2 slope can be climbed (${fmt(climbs[1.2].height)} m)`);
  for (const fps of Object.keys(steps)) {
    check(Math.abs(steps[fps][0] - 0.45) < 1e-6, `did not step onto 0.45 m box at ${fps} fps`);
    check(Math.abs(steps[fps][1]) < 1e-6, `stepped onto / into 0.62 m box at ${fps} fps`);
  }
  if (failures.length) {
    console.error('\nFAIL\n  ' + failures.join('\n  '));
    process.exit(1);
  }
  console.log('\nOK');
}
