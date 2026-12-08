// Camera weight and the camera API the weapon code uses, measured headless.
//   node tests/player-camera.test.mjs               measure this worktree and check
//   node tests/player-camera.test.mjs --src <dir>   only measure the parts an older build has
import { loadGame, arg } from './lib/load.mjs';
import { makeLevel, makePlayer, run } from './lib/rig.mjs';

const src = arg('src');
const game = await loadGame(src);
const checking = !src;
const failures = [];
const check = (ok, what) => {
  if (!ok) failures.push(what);
};
const rows = [];
const fmt = (v, d = 3) => (typeof v === 'number' ? v.toFixed(d) : String(v));

function fresh(opts) {
  const level = makeLevel(game);
  return { level, rig: makePlayer(game, level, opts) };
}

// Largest camera rise in one frame and the total rise when walking onto a 0.45 m box.
function stepCamera(fps) {
  const { level, rig } = fresh();
  level.solids.add({ kind: 'box', x: 0, z: -5.5, hx: 1, hz: 3, c: 1, s: 0, y0: -0.5, y1: 0.45, walk: true });
  rig.input.set('forward', true);
  let last = rig.engine.camera.pos.y,
    worst = 0;
  run(rig, fps, 1.2, () => {
    const y = rig.engine.camera.pos.y;
    worst = Math.max(worst, y - last);
    last = y;
  });
  return worst;
}

// Deepest camera dip below the resting eye after a fall of `drop` metres onto flat ground.
function landingDip(drop, fps = 60) {
  const { rig } = fresh();
  const p = rig.player;
  run(rig, fps, 0.3);
  p.pos.y = drop;
  if (p.prevPos) p.prevPos.copy(p.pos);
  p.onGround = false;
  p.vel.set(0, 0, 0);
  let minY = Infinity,
    rest = 0,
    seenGround = false;
  run(rig, fps, 1.5, () => {
    if (p.onGround && p.pos.y < 0.01) seenGround = true;
    if (seenGround) minY = Math.min(minY, rig.engine.camera.pos.y - p.pos.y);
    rest = rig.engine.camera.pos.y - p.pos.y;
  });
  return rest - minY;
}

// Time for a viewPunch to fall below 10 % of its size.
function punchReturn(fps) {
  const { rig } = fresh();
  run(rig, fps, 0.2);
  rig.player.viewPunch(4, 0, 0);
  let t = 0;
  run(rig, fps, 1, (i) => {
    if (!t && Math.abs(rig.player.punchVP) < 0.4) t = i / fps;
  });
  return t;
}

if (src) {
  rows.push(['largest camera rise in one frame onto 0.45 m @60 fps (m)', stepCamera(60)]);
  for (const drop of [1.2, 3, 8]) rows.push([`landing dip after a ${drop} m drop (m)`, landingDip(drop)]);
} else {
  for (const fps of [30, 60, 144]) rows.push([`largest camera rise in one frame onto 0.45 m @${fps} fps (m)`, stepCamera(fps)]);
  const dips = [1.2, 3, 8].map((d) => landingDip(d));
  [1.2, 3, 8].forEach((d, i) => rows.push([`landing dip after a ${d} m drop (m)`, dips[i]]));
  check(dips[0] > 0.02 && dips[0] < 0.07, `landing dip after 1.2 m is ${fmt(dips[0])}`);
  check(dips[2] > dips[1] && dips[1] > dips[0], 'landing dip does not grow with the fall');
  check(stepCamera(60) < 0.12, 'step-up pops the camera');
  const returns = [30, 60, 144].map(punchReturn);
  rows.push(['viewPunch back under 10 % @30/60/144 fps (s)', returns.map((r) => fmt(r, 3)).join(' / ')]);
  check(returns.every((r) => r >= 0.07 && r <= 0.14), `viewPunch return ${returns}`);

  // aim offsets and the damage punch go to aim(); viewPunch and shake do not
  const { rig } = fresh();
  const p = rig.player;
  const a0 = p.aim().clone();
  p.viewPunch(5, 5, 5);
  rig.engine.shake(1);
  run(rig, 60, 0.05);
  check(p.aim().distance(a0) < 1e-9, 'viewPunch or shake moved the aim');
  p.aimOffsetP = 2;
  const pitchUp = Math.asin(p.aim().y) / (Math.PI / 180);
  check(Math.abs(pitchUp - 2) < 1e-6, `aimOffsetP 2 gives aim pitch ${pitchUp}`);
  p.aimOffsetP = 0;
  for (let i = 0; i < 20; i++) p.hurt(40, 0, -5);
  check(Math.abs(p.hurtP) <= 5 && Math.abs(p.hurtY) <= 3, 'damage punch not clamped');
  rows.push(['aim pitch after 20 heavy hits (deg, clamped)', p.hurtP]);

  // the crosshair (camera forward) is where aim() points, with a damage punch and a rolled view
  {
    const { rig: r5 } = fresh();
    const q = r5.player;
    q.pitch = 0.5;
    q.hurt(30, 3, 0);
    q.viewPunch(0, 0, 8);
    q.aimOffsetP = 1.5;
    r5.engine.rig.shake = 0;
    run(r5, 60, 1 / 60, () => {
      r5.engine.rig.shake = 0;
    });
    q.trauma = 0;
    r5.engine.app.fire('prerender');
    const rot = r5.engine.camera.rot,
      fwd = rot.transformVector(new (q.pos.constructor)(0, 0, -1)),
      off = (Math.acos(Math.min(1, fwd.dot(q.aim()))) * 180) / Math.PI;
    rows.push(['crosshair vs aim() with hurt punch, roll and recoil (deg)', off]);
    check(off < 0.01, `crosshair is ${fmt(off)} deg off the aim`);
  }

  // FOV punch: through the projection, camera.fov untouched
  const { rig: r3 } = fresh();
  run(r3, 60, 0.5);
  const cam = r3.engine.camera.camera,
    fovBefore = cam.fov;
  r3.player.fovPunch(6);
  run(r3, 60, 1 / 60);
  const mat = { data: new Float32Array(16) };
  cam.calculateProjection(mat);
  const shownFov = (2 * Math.atan(1 / mat.data[5])) / (Math.PI / 180);
  check(Math.abs(cam.fov - fovBefore) < 1e-6, 'fovPunch changed camera.fov');
  check(shownFov > fovBefore + 4, `projection fov ${shownFov} after a 6 deg punch`);
  rows.push(['projection fov one frame after fovPunch(6) (deg)', shownFov]);

  // beasts block the body
  const beast = { alive: true, x: 0, z: -3, y: 0, r: 0.55, sc: 1, def: { size: [0.4, 1.1, 0.95] } };
  const { rig: r4 } = fresh({ beasts: { list: [beast] } });
  r4.input.set('forward', true);
  run(r4, 60, 2);
  const gap = Math.hypot(r4.player.pos.x - beast.x, r4.player.pos.z - beast.z);
  rows.push(['distance to a wolf after walking into it (m)', gap]);
  check(gap >= beast.r * 0.85 + 0.38 - 1e-6, `walked into a beast (${fmt(gap)})`);
}

console.log(`\nPlayer camera (${src || 'this worktree'})`);
for (const [name, v] of rows) console.log('  ' + name.padEnd(58) + fmt(v));
if (checking) {
  if (failures.length) {
    console.error('\nFAIL\n  ' + failures.join('\n  '));
    process.exit(1);
  }
  console.log('\nOK');
}
