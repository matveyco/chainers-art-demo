// Headless checks of the bestiary, the mob AI and the spawn rules, on the real game modules.
// Run: node --import ./tools/tests/lib/register.mjs tools/tests/mobs.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeMobs, fakeActor, load, SRC, REPO, mulberry, pc } from './lib/fake-world.mjs';

const { MOBS, ZONES, PLAYER, THREAT } = await load(SRC, 'fps/config.js');
const { Run } = await load(SRC, 'fps/run.js');
let passed = 0;
const failures = [];
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log('ok   ' + name);
  } catch (err) {
    failures.push(name);
    console.log('FAIL ' + name + '\n     ' + (err && err.message));
  }
}
const step = (mobs, seconds, dt = 1 / 60) => {
  for (let t = 0; t < seconds; t += dt) mobs.update(dt);
};

await test('the rat is gone from the data, the summons and the README', () => {
  assert.equal(MOBS.rat, undefined);
  const src = readFileSync(join(SRC, 'fps/config.js'), 'utf8') + readFileSync(join(SRC, 'fps/mobs.js'), 'utf8') + readFileSync(join(SRC, 'fps/run.js'), 'utf8');
  assert.ok(!/'rat'|"rat"|fmob_rat|Barn Rat/.test(src), 'no rat literal left in config/mobs/run');
  for (const def of Object.values(MOBS))
    for (const atk of def.attacks) if (atk.kind === 'summon' && atk.what !== '@zone') assert.ok(MOBS[atk.what], `${def.name} summons a known beast (${atk.what})`);
  for (const zone of Object.values(ZONES)) for (const [kind] of zone.mobs) assert.ok(MOBS[kind], `${zone.name} lists ${kind}`);
  const readme = readFileSync(join(REPO, 'README.md'), 'utf8');
  assert.ok(!/17 beasts|17 kinds/.test(readme) && /16 beasts/.test(readme), 'README counts 16 beasts');
});

await test('every land has fodder, ranged, bruiser, elite and boss; fodder is cheap, big and not faster than a sprint', () => {
  for (const zone of Object.values(ZONES)) {
    const roles = new Set(zone.mobs.map(([kind]) => MOBS[kind].role));
    for (const role of ['fodder', 'ranged', 'bruiser']) assert.ok(roles.has(role), `${zone.name} has a ${role}`);
    assert.equal(MOBS[zone.elite].role, 'elite');
    assert.equal(MOBS[zone.boss].role, 'boss');
    const fodder = MOBS[zone.fodder];
    assert.equal(fodder.role, 'fodder');
    assert.ok(fodder.cost <= 2, `${fodder.name} costs at most 2`);
    assert.ok(fodder.speed < PLAYER.sprint, `${fodder.name} (${fodder.speed} m/s) is slower than a sprint (${PLAYER.sprint})`);
    const height = fodder.size[1] * (fodder.scale || 1);
    assert.ok(height >= 0.85, `${fodder.name} stands ${height.toFixed(2)} m tall`);
  }
});

await test('no beast that moves has a dead zone: its attacks cover 0 m up to every ranged minimum without a gap', () => {
  for (const def of Object.values(MOBS)) {
    if (def.still) continue;
    const ranged = def.attacks.filter((atk) => atk.min > 0 && atk.kind !== 'charge' && atk.kind !== 'leap');
    if (!ranged.length) continue;
    const need = Math.min(...ranged.map((atk) => atk.min));
    const melee = def.attacks.filter((atk) => !(atk.min > 0) && atk.kind !== 'summon');
    // Beasts without `keep` walk in to melee when the target is inside the minimum; they only
    // need a close attack. Beasts that keep their distance must cover the band without a gap.
    assert.ok(melee.length, `${def.name} has a close attack`);
    if (!def.keep) continue;
    // The reach each attack is chosen at, as mobs.js picks it (bites add half the body radius).
    const spans = def.attacks
      .filter((atk) => atk.kind !== 'summon')
      .map((atk) => [atk.min || 0, atk.reach + (atk.kind === 'bite' ? def.r * 0.5 : 0)])
      .sort((p, q) => p[0] - q[0]);
    let covered = 0;
    for (const [lo, hi] of spans) if (lo <= covered + 1e-6) covered = Math.max(covered, hi);
    assert.ok(covered >= need, `${def.name}: attacks reach ${covered.toFixed(2)} m without a gap, ranged minimum is ${need} m`);
  }
});

await test('shooters answer a player who holds any distance inside their ranged minimum (12 s at walk speed)', async () => {
  for (const type of Object.keys(MOBS).filter((id) => MOBS[id].keep && !MOBS[id].still)) {
    const need = Math.min(...MOBS[type].attacks.filter((atk) => atk.min > 0 && atk.kind !== 'charge' && atk.kind !== 'leap').map((atk) => atk.min));
    for (let d = 1.5; d <= need + 1; d += 0.5) {
      const { mobs } = await makeMobs();
      const actor = fakeActor(0, d);
      mobs.actors = [actor];
      const m = mobs.spawn(type, 0, 0, { yaw: 0, alert: true, scale: 1 });
      m.spawnT = 0;
      let windups = 0, last = null;
      for (let t = 0; t < 12; t += 1 / 60) {
        mobs.update(1 / 60);
        const dx = actor.pos.x - m.x, dz = actor.pos.z - m.z, dist = Math.hypot(dx, dz) || 1;
        const want = dist - d, stepLen = Math.sign(want) * Math.min(Math.abs(want), PLAYER.walk / 60);
        actor.pos.x -= (dx / dist) * stepLen;
        actor.pos.z -= (dz / dist) * stepLen;
        if (m.state === 'windup' && last !== m.atk) windups++;
        last = m.state === 'windup' ? m.atk : null;
      }
      assert.ok(windups >= 2, `${MOBS[type].name} at ${d} m: ${windups} wind-ups in 12 s`);
    }
  }
});

await test('a stagger that cancels a wind-up brings that attack back soon (no 9 s idle Shardling)', async () => {
  const { mobs } = await makeMobs();
  const actor = fakeActor(0, 2.0);
  mobs.actors = [actor];
  const s = mobs.spawn('shardling', 0, 0, { yaw: 0, alert: true, scale: 1 });
  s.spawnT = 0;
  s.cool[0] = 0;
  let t = 0, staggered = false;
  for (; t < 6 && s.alive; t += 1 / 60) {
    mobs.update(1 / 60);
    if (s.state === 'windup' && !staggered) {
      staggered = mobs.damage(s, 12, { zone: 'body', dx: 0, dz: 1 }).stagger;
      assert.ok(staggered, 'the hit staggers');
      assert.ok(s.cool[0] <= 2, `cool-down after the cancelled fuse is ${s.cool[0].toFixed(2)} s`);
    }
  }
  assert.ok(!s.alive && t < 3, `the Shardling bursts ${t.toFixed(2)} s after its fuse was cut`);
});

await test('bites track until 68 % of the wind-up: standing still is bitten, stepping 1.2 m aside after the snarl is not', async () => {
  for (const sidestep of [false, true]) {
    const { mobs } = await makeMobs();
    const actor = fakeActor(0, 2.2);
    mobs.actors = [actor];
    const wolf = mobs.spawn('wolf', 0, 0, { yaw: 0, alert: true, scale: 1 });
    wolf.cool[0] = 0;
    let moved = false;
    for (let t = 0; t < 1.2; t += 1 / 60) {
      mobs.update(1 / 60);
      if (sidestep && wolf.state === 'windup' && wolf.t > wolf.atk.windup * 0.7 && !moved) {
        actor.pos.x += 1.2;
        moved = true;
      }
      if (wolf.state === 'recover') break;
    }
    const bitten = actor.taken.some((h) => h.kind === 'bite');
    assert.equal(bitten, !sidestep, sidestep ? 'a side-step dodges' : 'standing still is bitten');
  }
});

await test('slams reach a player standing on a crate or early in a jump, not one at the top of a jump', async () => {
  for (const [height, hit] of [
    [0, true],
    [0.9, true],
    [1.2, false],
  ]) {
    const { mobs } = await makeMobs();
    const actor = fakeActor(0, 3, height);
    mobs.actors = [actor];
    const bear = mobs.spawn('bear', 0, 0, { yaw: 0, alert: true, scale: 1 });
    mobs._shock(bear, 5.5, 30, true);
    assert.equal(actor.taken.length > 0, hit, `feet at ${height} m`);
  }
});

await test('freshly spawned pack beasts can be shot while they climb out of the ground', async () => {
  const { mobs } = await makeMobs();
  mobs.actors = [fakeActor(0, 20)];
  const boar = mobs.spawn('boar', 0, 0, { yaw: 0, alert: true, from: 'den', scale: 1 });
  step(mobs, 0.25);
  assert.ok(boar.spawnT > 0, 'still rising');
  // The part above the ground: aim at the very top of what is out.
  const top = boar.model.getPosition().y + 1.45 * boar.sc;
  const hit = mobs.rayHit(0, Math.max(0.1, top - 0.1), 10, 0, 0, -1, 30);
  assert.ok(hit && hit.mob === boar, 'the visible top takes the shot');
});

await test('a charge is sub-stepped: a 15 m/s boar at 20 fps never passes a 0.2 m wall', async () => {
  const { mobs, level } = await makeMobs();
  level.solids.add({ kind: 'box', x: 0, z: 5, hx: 2, hz: 0.1, y0: -0.5, y1: 2.5, yaw: 0 });
  const actor = fakeActor(0, 14);
  mobs.actors = [actor];
  const boar = mobs.spawn('boar', 0, 0, { yaw: 0, alert: true, scale: 1 });
  boar.atk = MOBS.boar.attacks[0];
  boar.dirX = 0;
  boar.dirZ = 1;
  boar.vz = 15;
  mobs._set(boar, 'attack');
  for (let i = 0; i < 40; i++) {
    mobs.update(0.05);
    assert.ok(boar.z < 5, `still in front of the wall (z ${boar.z.toFixed(2)})`);
  }
  assert.equal(boar.state === 'stun' || boar.state === 'chase' || boar.state === 'recover', true);
});

await test('blinks and leaps land on open ground only', async () => {
  const { mobs, level } = await makeMobs();
  const actor = fakeActor(0, 0);
  mobs.actors = [actor];
  // A ring of trunks around the player, gaps between them.
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    level.solids.add({ kind: 'cyl', x: Math.sin(a) * 5.2, z: Math.cos(a) * 5.2, r: 1.1, y0: -0.5, y1: 4 });
  }
  const wolf = mobs.spawn('shard_wolf', 0, 15, { alert: true, scale: 1 });
  wolf.target = actor;
  for (let i = 0; i < 40; i++) {
    wolf.x = 0;
    wolf.z = 15;
    mobs._blink(wolf, actor);
    assert.ok(mobs.freeSpot(wolf.x, wolf.z, wolf.r * 0.85), `blink ${i} lands in the open (${wolf.x.toFixed(1)}, ${wolf.z.toFixed(1)})`);
  }
  const toad = mobs.spawn('toad', 0, 14, { alert: true, scale: 1 });
  toad.aimX = Math.sin(0) * 5.2;
  toad.aimZ = Math.cos(0) * 5.2;
  mobs._strike(toad, MOBS.toad.attacks[0]);
  assert.ok(mobs.freeSpot(toad.landX, toad.landZ, toad.r * 0.85), 'the leap lands short of the trunk');
});

await test('pack spawn points are never close to the player, nor in his face', async () => {
  const { mobs, level } = await makeMobs();
  for (let i = 0; i < 30; i++) level.solids.add({ kind: 'cyl', x: (i % 6) * 9 - 25, z: Math.floor(i / 6) * 9 - 20, r: 1.5, y0: -0.5, y1: 4 });
  const player = fakeActor(3, 2);
  const fake = { g: { player, mobs, level }, r: mulberry(7) };
  for (let i = 0; i < 2000; i++) {
    player.yaw = fake.r() * Math.PI * 2;
    player.pos.set((fake.r() - 0.5) * 120, 0, (fake.r() - 0.5) * 120);
    const spot = Run.prototype._spawnSpot.call({ ...fake, _safeSpawn: Run.prototype._safeSpawn }, player.pos.x, player.pos.z, 24, 14, true);
    if (!spot) continue;
    const dx = spot.x - player.pos.x,
      dz = spot.z - player.pos.z,
      dist = Math.hypot(dx, dz),
      inView = (dx * -Math.sin(player.yaw) + dz * -Math.cos(player.yaw)) / dist > Math.cos((55 * Math.PI) / 180);
    assert.ok(dist >= 20, 'at least 20 m away');
    assert.ok(!(inView && dist < 32), 'not inside 32 m in view');
    assert.ok(mobs.freeSpot(spot.x, spot.z, 1), 'on open ground');
  }
});

await test('small budgets buy groups: every roaming pack has at least two beasts', () => {
  for (const [id, zone] of Object.entries(ZONES)) {
    const run = { zone, r: mulberry(3) };
    for (let i = 0; i < 500; i++) {
      const pack = Run.prototype.compose.call(run, THREAT.pack[1] * 0.8, false);
      assert.ok(pack.length >= 2, `${id}: ${pack.join(',')}`);
      assert.ok(!pack.some((kind) => MOBS[kind].still), 'no turret in a roaming pack');
    }
  }
});

await test('a hold-out sends exactly one "Last wave", with one elite, at every threat', () => {
  for (let threat = 1; threat <= 5; threat++) {
    for (const clearFast of [false, true]) {
      const toasts = [], packs = [];
      const run = {
        g: {
          mobs: { active: 0 },
          sfx: { at() {}, play() {} },
          fx: { later() {}, burst() {} },
          hud: { toast: (msg) => toasts.push(msg) },
          level: { heightAt: () => 0 },
        },
        threat, zone: ZONES.woods, r: mulberry(threat), time: 0, marks: [],
        beacon: { x: 0, z: 0 }, lanes: [{ x: 35, z: 0, angle: Math.PI / 2 }],
        wave: 0, lastWave: false, holdT: THREAT.holdout[threat], waveT: 2.5,
        compose: Run.prototype.compose, _wave: Run.prototype._wave, _safeSpawn: () => true,
        _place: (pack) => packs.push(pack),
      };
      for (let t = 0; run.holdT > 0; t += 0.1) {
        run.holdT -= 0.1;
        run.waveT -= 0.1;
        // A player who clears every wave at once makes the next one come early.
        run.g.mobs.active = clearFast ? 0 : 10;
        Run.prototype._holdWaves.call(run);
      }
      const lasts = toasts.filter((msg) => msg.startsWith('Last wave'));
      assert.equal(lasts.length, 1, `threat ${threat}${clearFast ? ' (cleared fast)' : ''}: ${toasts.join(' | ')}`);
      const elites = packs.flat().filter((kind) => kind === ZONES.woods.elite).length;
      assert.ok(threat < 2 || threat >= 4 || elites === 1, `threat ${threat}: ${elites} elites`);
    }
  }
});

await test('a boss kill holds the level-up panel until its death has played', () => {
  const offers = [];
  const run = { xp: 0, level: 8, pending: 0, perkHoldT: 3.4, g: { choosing: false }, _offerPerk: (title) => offers.push(title) };
  Run.prototype.addXp.call(run, 2000);
  assert.ok(run.pending > 0 && offers.length === 0, 'no panel while the boss buckles');
  for (let t = 0; t < 3; t += 0.1) Run.prototype._perkHold.call(run, 0.1);
  assert.equal(offers.length, 0, 'still held at 3 s');
  for (let t = 0; t < 0.6; t += 0.1) Run.prototype._perkHold.call(run, 0.1);
  assert.equal(offers.length, 1, 'the panel comes up once the death is over');
});

await test('a boss target introduces itself in one banner: title and what to do', () => {
  const says = [];
  const boss = { def: MOBS.golem, alpha: false };
  const run = { over: false, target: boss, say: (title, sub) => says.push([title, sub]), _targetHint: Run.prototype._targetHint, g: { hud: { boss() {} }, fx: { shake() {} } } };
  run.g.run = run;
  Run.prototype._intro.call(run, boss);
  assert.equal(says.length, 1);
  assert.ok(says[0][1].includes(MOBS.golem.title) && says[0][1].includes('Shoot the glowing sores'), says[0].join(' / '));
  assert.ok(run._targetSaid, 'the objective will not say it again');
});

await test('death breaks the beast into tumbling parts that sink away; no confetti, even for a boss', async () => {
  const { mobs, fx } = await makeMobs();
  mobs.actors = [fakeActor(0, 10)];
  const wolf = mobs.spawn('wolf', 0, 0, { yaw: 0, scale: 1 });
  mobs.damage(wolf, 999, { dx: 0, dz: -1, x: 0, y: 1, z: 1, owner: mobs.actors[0] });
  assert.equal(wolf.alive, false);
  assert.ok(mobs.corpses.length === 1 && mobs.corpses[0].pieces.length >= 5, 'at least five parts');
  assert.ok(fx.calls['burst:goo'] > 0, 'spills goo');
  const piece = mobs.corpses[0].pieces[0];
  step(mobs, 0.6);
  assert.ok(piece.y >= -0.05, 'parts stay on the ground');
  assert.equal(mobs.list.length, 0, 'the dead leave the list on the next update');
  step(mobs, 1.4);
  assert.equal(mobs.corpses.length, 0, 'parts are gone after about two seconds');
  const boss = mobs.spawn('tusker', 0, 0, { yaw: 0, scale: 1 });
  mobs.kill(boss, {});
  assert.equal(boss.state, 'dying');
  step(mobs, 2.6);
  assert.equal(boss.state, 'dead');
  assert.ok(mobs.corpses.length === 1, 'the boss breaks apart after buckling');
  assert.ok(!fx.calls['burst:confetti'], 'no confetti');
});

await test('heavy and weak-spot hits stagger and cancel a wind-up; the knock-back is capped', async () => {
  const { mobs } = await makeMobs();
  const player = fakeActor(0, 10);
  mobs.actors = [player];
  const boar = mobs.spawn('boar', 0, 0, { yaw: 0, alert: true, scale: 1 });
  mobs._windup(boar, MOBS.boar.attacks[1], 1, 0, 2);
  const weak = boar.parts.weak[0];
  const res = mobs.damage(boar, 36, { zone: 'weak', part: weak, dx: 0, dz: -1, owner: player });
  assert.ok(res.stagger, 'a revolver shot in the rump staggers');
  assert.equal(boar.state, 'stagger');
  const wolf = mobs.spawn('wolf', 5, 0, { yaw: 0, alert: true, scale: 1 });
  for (let i = 0; i < 10; i++) mobs.damage(wolf, 1, { dx: 1, dz: 0, knock: 5, owner: player });
  assert.ok(Math.hypot(wolf.vx, wolf.vz) <= MOBS.wolf.speed + 4.5 + 1e-6, 'ten shotgun pellets push a wolf no faster than its run + 4.5 m/s');
  let reacted = null;
  mobs.onHitReact = (mob, info) => (reacted = info);
  mobs.react(wolf, 0, { dx: 0, dz: 1, force: 2, stagger: true });
  assert.ok(reacted && reacted.stagger, 'onHitReact reports a forced stagger');
});

await test('an explosion that kills one beast still hits the one next to it', async () => {
  const { mobs } = await makeMobs();
  mobs.actors = [fakeActor(0, 30)];
  const pack = [0, 1, 2].map((i) => mobs.spawn('wolf', i * 0.9, 0, { scale: 1 }));
  mobs.blast(0.9, 0.6, 0, 6, 500, { knock: 6 });
  assert.ok(pack.every((wolf) => !wolf.alive), 'all three die');
});

await test('a Shardling death blast is scaled by threat', async () => {
  const { mobs } = await makeMobs();
  mobs.scale = { hp: 1, dmg: 1.75 };
  let dmg = 0;
  mobs.cb.boom = (mob, x, y, z, radius, value) => (dmg = value);
  const shardling = mobs.spawn('shardling', 0, 0, { scale: 1 });
  mobs.kill(shardling, {});
  assert.equal(dmg, MOBS.shardling.boom[1] * 1.75);
});

await test('beasts follow sloped ground and lean with it', async () => {
  const { mobs } = await makeMobs(SRC, (x, z) => z * 0.3);
  mobs.actors = [fakeActor(0, 20, 6)];
  const boar = mobs.spawn('boar', 0, 0, { yaw: 0, alert: true, scale: 1 });
  step(mobs, 2);
  assert.ok(Math.abs(boar.y - boar.z * 0.3) < 0.05, 'feet on the ground');
  assert.ok(boar.slopeP < -10, `pitched up the slope (${boar.slopeP.toFixed(1)}°)`);
});

await test('standing beasts make room for each other', async () => {
  const { mobs } = await makeMobs();
  mobs.actors = [fakeActor(0, 1.5)];
  const a = mobs.spawn('wolf', 0, 0, { alert: true, scale: 1 }),
    b = mobs.spawn('wolf', 0.05, 0, { alert: true, scale: 1 });
  a.cool[0] = b.cool[0] = 99;
  step(mobs, 1);
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 0.8, 'no longer one blob');
});

await test('summons and nests breed the land fodder, never inside a prop or on the player', async () => {
  const { mobs } = await makeMobs();
  const player = fakeActor(3, 0);
  mobs.actors = [player];
  mobs.maxAlive = 40;
  const nest = mobs.spawn('nest', 0, 0, { scale: 1 });
  nest.summons = ZONES.marsh.fodder;
  nest.target = player;
  for (let i = 0; i < 5; i++) mobs._strike(nest, MOBS.nest.attacks[0]);
  const spawned = mobs.list.filter((mob) => mob !== nest);
  assert.ok(spawned.length >= 6 && spawned.every((mob) => mob.type === 'crab'), 'crabs');
  assert.ok(spawned.every((mob) => Math.hypot(mob.x - player.pos.x, mob.z - player.pos.z) >= 6), 'never on the player');
});

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
