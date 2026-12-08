// Headless checks of the gun model (timing, recoil, spread, hit registration, reload).
// Run: node tools/tests/guns.test.mjs   (exit code 1 on any failure)
import { makeWorld, loadGunCode } from './lib/harness.mjs';

let failed = 0,
  passed = 0;
function check(name, ok, detail = '') {
  if (ok) {
    passed++;
    console.log(`  ok  ${name}${detail ? '  (' + detail + ')' : ''}`);
  } else {
    failed++;
    console.log(`FAIL  ${name}${detail ? '  (' + detail + ')' : ''}`);
  }
}
const near = (a, b, tol) => Math.abs(a - b) <= tol;

// 1. Exact rate of fire at 30 / 60 / 144 fps (the cooldown carries its remainder).
for (const id of ['nailer', 'caster', 'revolver', 'shotgun']) {
  for (const fps of [30, 60, 144]) {
    const w = await makeWorld({ weapon: id });
    w.ready();
    const W = w.arsenal.W;
    w.run(5, 1 / fps, (i, wd) => (W.auto ? (wd.input.down.fire = true) : wd.input.press('fire')));
    const s = w.log.shots,
      real = (60 * (s.length - 1)) / (s[s.length - 1].t - s[0].t);
    check(`${id} rpm at ${fps} fps`, near(real, W.rpm, W.rpm * 0.015), `${real.toFixed(1)} vs ${W.rpm}`);
  }
}
{
  // A 100 ms hitch while spraying: the shots owed leave in that frame.
  const w = await makeWorld({ weapon: 'nailer' });
  w.ready();
  w.input.down.fire = true;
  w.run(0.5, 1 / 60);
  const before = w.log.shots.length;
  w.step(0.1);
  check('long frame fires the shots it owes', w.log.shots.length - before === 1 || w.log.shots.length - before === 2, `${w.log.shots.length - before} in 100 ms at 750 rpm`);
}

// 2. Clicks are never dropped: an automatic tapped inside one frame still fires.
{
  const w = await makeWorld({ weapon: 'nailer' });
  w.ready();
  w.input.hit.fire = true; // press and release inside one frame: down stays false
  w.step(1 / 30);
  check('sub-frame tap on an automatic fires', w.log.shots.length === 1);
}
{
  // A click while the gun is still cycling is buffered and fires when it can.
  const w = await makeWorld({ weapon: 'revolver' });
  w.ready();
  w.input.press('fire');
  w.step(1 / 60);
  w.input.release('fire');
  w.run(0.1, 1 / 60);
  w.input.press('fire');
  w.step(1 / 60);
  w.input.release('fire');
  w.run(0.5, 1 / 60);
  check('click during the cooldown is buffered', w.log.shots.length === 2, `${w.log.shots.length} shots`);
  const gap = w.log.shots[1].t - w.log.shots[0].t;
  check('buffered shot leaves on the cooldown, not later', near(gap, 60 / w.arsenal.W.rpm, 1 / 60 + 1e-6), gap.toFixed(3) + ' s');
}
{
  // No shot buffered past death.
  const w = await makeWorld({ weapon: 'revolver' });
  w.ready();
  w.input.press('fire');
  w.step(1 / 60);
  w.input.release('fire');
  w.run(0.05, 1 / 60);
  w.input.press('fire');
  w.step(1 / 60);
  w.player.dead = true;
  w.run(0.6, 1 / 60);
  check('no buffered shot after death', w.log.shots.length === 1, `${w.log.shots.length} shots`);
}

// 3. Per-gun cooldown and handling times.
{
  const w = await makeWorld({ weapon: 'launcher' });
  w.ready();
  w.arsenal.swapTo(0); // revolver in slot 0
  w.run(1, 1 / 60);
  w.log.shots.length = 0;
  w.arsenal.swapTo(1); // back to the launcher
  w.input.down.fire = false;
  w.run(1.2, 1 / 60);
  w.input.press('fire');
  w.step(1 / 60);
  w.input.release('fire');
  const t0 = w.time;
  w.arsenal.swapTo(0);
  let drawn = -1;
  w.run(1, 1 / 120, (i, wd) => {
    if (drawn < 0 && wd.arsenal.state === 'ready' && wd.arsenal.id === 'revolver') drawn = wd.time;
    wd.input.press('fire');
  });
  const W = w.arsenal.stats('revolver'),
    L = w.arsenal.stats('launcher'),
    revShot = w.log.shots.find((s) => s.t > t0);
  check('swap time = holster(launcher) + draw(revolver)', near(drawn - t0, L.handling[1] + W.handling[0], 0.02), `${(drawn - t0).toFixed(3)} s`);
  check('revolver does not inherit the launcher cooldown', revShot && revShot.t - t0 < L.handling[1] + W.handling[0] + 0.05, revShot ? (revShot.t - t0).toFixed(3) + ' s' : 'none');
}

// 4. Recoil: pattern accumulates, resets after idle, recovery is frame-rate independent.
{
  const sample = async (fps) => {
    const w = await makeWorld({ weapon: 'nailer' });
    w.ready();
    const out = [],
      t0 = w.time;
    w.run(2.5, 1 / fps, (i, wd) => {
      const t = wd.time - t0;
      wd.input.down.fire = t < 1.0;
      if (Math.abs(t - 1.0) < 0.5 / fps || Math.abs(t - 1.25) < 0.5 / fps || Math.abs(t - 1.6) < 0.5 / fps) out.push(wd.player.aimOffsetP);
    });
    const peak = w.log.shots.length;
    return { out, shots: peak, end: w.player.aimOffsetP };
  };
  const a = await sample(30),
    b = await sample(144);
  check('recoil climbs while spraying', a.out[0] > 3 && b.out[0] > 3, `${a.out[0].toFixed(2)}° / ${b.out[0].toFixed(2)}° after 1 s`);
  check('recovery matches at 30 and 144 fps (0.25 s after release)', near(a.out[1], b.out[1], 0.3), `${a.out[1].toFixed(2)} vs ${b.out[1].toFixed(2)}`);
  check('recovery matches at 30 and 144 fps (0.6 s after release)', near(a.out[2], b.out[2], 0.15), `${a.out[2].toFixed(2)} vs ${b.out[2].toFixed(2)}`);
  check('aim returns after the spray', a.end < 0.05 && b.end < 0.05, `${a.end.toFixed(3)} / ${b.end.toFixed(3)}`);
}
{
  // Pattern is the same every spray (learnable): two sprays of 15 give the same offsets but for jitter.
  const spray = async () => {
    const w = await makeWorld({ weapon: 'nailer' });
    w.ready();
    let at = null;
    w.run(1.5, 1 / 144, (i, wd) => {
      wd.input.down.fire = wd.log.shots.length < 15;
      if (!at && wd.log.shots.length === 15) at = [wd.player.aimOffsetP, wd.player.aimOffsetY];
    });
    return at;
  };
  const s1 = await spray(),
    s2 = await spray();
  check('pattern repeats between sprays', near(s1[0], s2[0], 0.4) && near(s1[1], s2[1], 0.4), `${s1.map((v) => v.toFixed(2))} vs ${s2.map((v) => v.toFixed(2))}`);
  const w = await makeWorld({ weapon: 'nailer' });
  w.ready();
  w.run(0.5, 1 / 60, (i, wd) => (wd.input.down.fire = true));
  w.input.down.fire = false;
  w.run(1, 1 / 60);
  check('pattern index resets after idle', w.arsenal.rec.i === 0, 'index ' + w.arsenal.rec.i);
}
{
  // The player can pull down: the offset is added to the view, so moving the pitch down cancels it.
  const w = await makeWorld({ weapon: 'nailer' });
  w.ready();
  const D2R = Math.PI / 180;
  w.run(0.8, 1 / 60, (i, wd) => {
    wd.input.down.fire = true;
    wd.player.pitch = -wd.player.aimOffsetP * D2R; // perfect compensation
  });
  const aim = w.player.aim();
  check('pulling down holds the aim level', Math.abs(Math.asin(aim.y) / D2R) < 0.7, (Math.asin(aim.y) / D2R).toFixed(2) + '°');
}

// 5. Spread: first-shot accuracy, bloom from spraying, none from tapping, centre-weighted cone.
{
  const w = await makeWorld({ weapon: 'nailer' });
  w.ready();
  const rest = w.arsenal.spread;
  w.run(0.6, 1 / 60, (i, wd) => (wd.input.down.fire = true));
  const sprayed = w.arsenal.spread;
  w.input.down.fire = false;
  w.run(1, 1 / 60);
  const after = w.arsenal.spread;
  check('spraying opens the cone', sprayed > rest * 2, `${rest.toFixed(2)}° → ${sprayed.toFixed(2)}°`);
  check('bloom recovers after the delay', near(after, rest, 1e-6));
  const r = await makeWorld({ weapon: 'revolver' });
  r.ready();
  let worst = 0;
  r.run(4, 1 / 60, (i, wd) => {
    if (i % 30 === 0) wd.input.press('fire');
    else wd.input.release('fire');
    if (i % 30 === 29) worst = Math.max(worst, wd.arsenal.spread);
  });
  check('tapping every 0.5 s keeps the first-shot cone', near(worst, r.arsenal.W.spread[0], 1e-6), worst.toFixed(3) + '°');
}
{
  const w = await makeWorld({ weapon: 'nailer' });
  w.ready();
  const G = await loadGunCode();
  const cone = 3,
    radii = [];
  for (let i = 0; i < 20000; i++) {
    const d = w.arsenal._dir(cone, new G.pc.Vec3());
    radii.push(Math.acos(Math.min(1, -d.z)) / (Math.PI / 180));
  }
  const mean = radii.reduce((a, b) => a + b, 0) / radii.length,
    max = Math.max(...radii),
    inner = radii.filter((x) => x < cone / 2).length / radii.length;
  check('shots never leave the drawn cone', max <= cone + 1e-6, max.toFixed(3) + '°');
  check('centre-weighted: half of the shots inside half the radius', near(inner, 0.5, 0.02), (inner * 100).toFixed(1) + '% (a flat disc gives 25%)');
  check('mean radius is half the cone', near(mean, cone / 2, 0.05), mean.toFixed(3) + '°');
}

// 6. Hit registration: padding, pierce without double hits, merged pellets, one capped shove per shell.
{
  const w = await makeWorld({ weapon: 'revolver', targets: [{ x: 0.335, y: 1.62, z: -20, r: 0.3 }] });
  w.ready();
  // Pin the cone to its centre: the first-shot spread (0.12° = 4 cm at 20 m) would otherwise decide the graze.
  const random = Math.random;
  Math.random = () => 0;
  w.input.press('fire');
  w.step(1 / 60);
  Math.random = random;
  check('5 cm hit padding catches a graze', w.log.hits.length === 1);
}
{
  // B sits inside A: the bullet enters A, then B, and must not count A again on the way out.
  const w = await makeWorld({ weapon: 'rifle', targets: [{ x: 0, y: 1.62, z: -20, r: 1.5 }, { x: 0, y: 1.62, z: -20.3, r: 0.4 }] });
  w.ready();
  w.input.press('fire');
  w.step(1 / 60);
  const byMob = new Map();
  for (const h of w.log.hits) byMob.set(h.mob, (byMob.get(h.mob) || 0) + 1);
  check('pierce hits each beast once', w.log.hits.length === 2 && [...byMob.values()].every((n) => n === 1), `${w.log.hits.length} hits`);
}
{
  const w = await makeWorld({ weapon: 'shotgun', targets: [{ x: 0, y: 1.62, z: -6, r: 0.9 }] });
  w.ready();
  let volleys = 0,
    open = 0;
  w.arsenal.cb.volley = (begin) => {
    if (begin) volleys++;
    open += begin ? 1 : -1;
  };
  const mob = w.mobs.list[0];
  w.input.press('fire');
  w.step(1 / 60);
  const pellets = w.log.hits.length,
    shove = Math.hypot(mob.vx, mob.vz),
    W = w.arsenal.W;
  check('one volley per shell, closed', volleys === 1 && open === 0);
  check('pellets land as separate hits inside the volley', pellets >= 8, `${pellets} of ${W.pellets}`);
  check('one shove per shell, capped by the gun', shove > 0 && shove <= W.knock / Math.max(0.6, mob.r) + 1e-6, `${shove.toFixed(2)} m/s (cap ${(W.knock / Math.max(0.6, mob.r)).toFixed(2)})`);
  check('pellets carry no knock of their own', w.log.hits.every((h) => !h.opts.knock));
}

// 7. Reload: ammo arrives on the seat key frame, sounds on their key frames, in order.
{
  const w = await makeWorld({ weapon: 'nailer', free: false });
  w.ready();
  const keys = [];
  w.arsenal.cb.key = (name) => keys.push([name, w.arsenal.t / w.arsenal.reloadT, w.arsenal.ammo.nailer.mag]);
  w.run(0.3, 1 / 60, (i, wd) => (wd.input.down.fire = true));
  w.input.down.fire = false;
  w.input.press('reload');
  w.step(1 / 60);
  w.input.release('reload');
  const magBefore = w.arsenal.ammo.nailer.mag;
  let seatedAt = -1;
  w.run(2.5, 1 / 60, (i, wd) => {
    if (seatedAt < 0 && wd.arsenal.ammo.nailer.mag > magBefore) seatedAt = wd.arsenal.t / wd.arsenal.reloadT;
  });
  check('reload sounds play on key frames', keys.map((k) => k[0]).join(',') === 'mag_out,mag_in,rack', keys.map((k) => k[0] + '@' + k[1].toFixed(2)).join(' '));
  check('ammo arrives when the magazine is seated', near(seatedAt, 0.6, 0.02), 'at ' + seatedAt.toFixed(2));
  check('magazine full after the reload', w.arsenal.ammo.nailer.mag === w.arsenal.W.mag);
}
{
  // Empty with the trigger held: dry click, then the reload starts by itself.
  const w = await makeWorld({ weapon: 'revolver', free: false });
  w.ready();
  w.arsenal.ammo.revolver.mag = 0;
  w.input.press('fire');
  w.step(1 / 60);
  w.run(0.3, 1 / 60, (i, wd) => (wd.input.down.fire = true));
  check('dry click on an empty gun', w.log.events.some((e) => e.e === 'dry'));
  w.input.release('fire');
  w.run(0.4, 1 / 60);
  check('reload starts after the dry click', w.arsenal.state === 'reload');
}

// 8. Spring integrator: one long step equals many small ones (closed form).
{
  const G = await loadGunCode();
  const a = { x: 1, v: 0 },
    b = { x: 1, v: 0 };
  G.springStep(a, 26, 0.62, 0.1);
  for (let i = 0; i < 100; i++) G.springStep(b, 26, 0.62, 0.001);
  check('spring is exact for any frame length', near(a.x, b.x, 1e-9) && near(a.v, b.v, 1e-6), `${a.x.toFixed(6)} vs ${b.x.toFixed(6)}`);
}

// 9. Review fixes: no charged release after death or a freeze, each shot of a long frame on its own aim,
//    sprint held off while firing.
for (const how of ['dead', 'frozen']) {
  const w = await makeWorld({ weapon: 'caster', level: 3, tune: 'a' });
  w.ready();
  w.input.press('fire');
  w.run(0.6, 1 / 60, (i, wd) => (wd.input.down.fire = true));
  const before = w.log.shots.length,
    charged = w.arsenal.charge;
  w.player[how] = true;
  w.run(0.3, 1 / 60, (i, wd) => (wd.input.down.fire = Math.random() < 0.5));
  check(`overcharge is dropped when ${how}`, charged > 0.4 && w.log.shots.length === before && w.arsenal.charge === 0, `charge ${charged.toFixed(2)}, ${w.log.shots.length - before} shots after`);
}
{
  const w = await makeWorld({ weapon: 'nailer' });
  w.ready();
  const aims = [];
  const orig = w.arsenal._dir.bind(w.arsenal);
  w.arsenal._dir = (s, o, slot, turn) => {
    const d = orig(0, o, slot, turn);
    aims.push((Math.asin(d.y) * 180) / Math.PI);
    return d;
  };
  w.input.down.fire = true;
  w.run(0.3, 1 / 60);
  const last = aims[aims.length - 1];
  aims.length = 0;
  w.step(0.2);
  const climbs = aims.length >= 2 && aims[0] >= last - 0.05 && aims.every((a, i) => i === 0 || a > aims[i - 1]);
  check('shots inside one long frame climb the pattern', climbs, `before ${last.toFixed(2)}, then ${aims.map((a) => a.toFixed(2)).join(' ')}`);
  check('spraying holds the sprint off', w.arsenal.blockSprint === true && w.player.blockSprint === true);
  w.input.down.fire = false;
  w.run(0.5, 1 / 60);
  check('sprint is free again after the spray', w.arsenal.blockSprint === false);
}

// ADS lines the sight up: at ads = 1 the gun sits exactly at its ADS pose (no hip turn, no leftover kick or sway),
// also when the gun was swapped in mid-reload or mid-beam.
{
  const adsPose = (w) => {
    const view = w.arsenal.view,
      p = view.holder.getLocalPosition(),
      e = view.holder.getLocalEulerAngles(),
      off = Math.hypot(p.x - view.adsPos.x, p.y - view.adsPos.y, p.z - view.adsPos.z),
      // the gun's own aimed tilt (VIEW_FIT adsTurn: pitch, yaw, roll as Euler x, y, z) is part of its ADS pose
      want = view.adsTurn || [0, 0, 0],
      turn = Math.max(...[e.x - want[1], e.y - want[0], e.z - want[2]].map((a) => Math.abs(((a + 540) % 360) - 180)));
    return { off, turn };
  };
  const aimed = (w, label) => {
    w.input.down.aim = true;
    w.run(1, 1 / 60);
    const { off, turn } = adsPose(w);
    check(`${label}: aimed gun sits on its sight line`, w.arsenal.ads === 1 && off < 0.002 && turn < 0.3, `${(off * 1000).toFixed(2)} mm, ${turn.toFixed(2)} deg`);
    w.input.down.aim = false;
    w.run(0.5, 1 / 60);
  };
  for (const id of ['revolver', 'nailer', 'shotgun', 'rifle', 'caster', 'launcher', 'arc']) {
    const w = await makeWorld({ weapon: id });
    w.ready();
    aimed(w, id);
  }
  {
    const w = await makeWorld({ weapon: 'nailer', free: false });
    w.ready();
    w.input.down.fire = true;
    w.run(0.3, 1 / 60);
    w.input.down.fire = false;
    w.input.press('reload');
    w.run(0.4, 1 / 60);
    const midReload = w.arsenal.state === 'reload';
    w.input.press('slot1');
    w.run(1, 1 / 60);
    check('swap out of a reload', midReload && w.arsenal.id === 'revolver');
    aimed(w, 'revolver swapped in mid-reload');
  }
  {
    const w = await makeWorld({ weapon: 'arc' });
    w.ready();
    w.input.down.fire = true;
    w.run(0.8, 1 / 60);
    const midBeam = w.arsenal.beamOn || w.arsenal.charge > 0 || w.log.shots.length > 0;
    w.input.press('slot1');
    w.run(0.1, 1 / 60);
    w.input.down.fire = false;
    w.run(1, 1 / 60);
    check('swap out of a beam', midBeam && w.arsenal.id === 'revolver');
    aimed(w, 'revolver swapped in mid-beam');
  }
}
// The kick of an aimed shot never brings the gun into the near plane: at most ADS_KICK_ROOM (3 cm) behind the ADS
// pose (the shotgun's sight is only 15 cm from the eye).
for (const id of ['shotgun', 'revolver', 'rifle', 'launcher']) {
  const w = await makeWorld({ weapon: id });
  w.ready();
  w.input.down.aim = true;
  w.run(1, 1 / 60);
  const view = w.arsenal.view;
  let worst = -Infinity;
  w.input.press('fire');
  w.run(0.4, 1 / 60, () => (worst = Math.max(worst, view.holder.getLocalPosition().z - view.adsPos.z)));
  check(`${id}: aimed kick stays clear of the eye`, w.log.shots.length === 1 && worst <= 0.0301, `${(worst * 100).toFixed(1)} cm back`);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
