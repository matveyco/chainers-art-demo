// The expedition loop's maths and save, headless: City's numbers (camp power, hero power, odds, loss share, squad
// cap), the squad plan, settlement (wounded, deadline, fragments, camp respawn), the hospital, the Reward Pool and
// the conversion of an old (v1) save.
// Run: node tools/tests/meta-loop.test.mjs
import * as esbuild from 'esbuild';
import fs from 'fs';
import os from 'os';
import path from 'path';
import assert from 'assert/strict';
import { fileURLToPath, pathToFileURL } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FPS = path.join(ROOT, 'src/expedition/src/fps');

// A localStorage before the module loads (meta.js picks its storage at import).
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  key: (i) => [...store.keys()][i] ?? null,
  get length() {
    return store.size;
  },
};

const out = await esbuild.build({
  stdin: { contents: `export * from './meta.js'; export * as config from './config.js';`, resolveDir: FPS, loader: 'js' },
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
  logLevel: 'silent',
});
const file = path.join(os.tmpdir(), `exp-meta-${process.pid}-${Date.now()}.mjs`);
fs.writeFileSync(file, out.outputFiles[0].text);
const M = await import(pathToFileURL(file).href);
fs.rmSync(file);
const { config: C } = M;

// Run's wounded maths, with the engine stubbed out (Run imports pc only for vectors).
const runOut = await esbuild.build({
  stdin: { contents: `export { Run } from './run.js';`, resolveDir: FPS, loader: 'js' },
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
  logLevel: 'silent',
  plugins: [
    {
      name: 'stub-engine',
      setup(build) {
        build.onResolve({ filter: /world\/engine\.js$/ }, () => ({ path: 'engine', namespace: 'stub' }));
        build.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const pc = { Vec3: class { constructor(){ this.x=0; this.y=0; this.z=0; } } };', loader: 'js' }));
      },
    },
  ],
});
const runFile = path.join(os.tmpdir(), `exp-run-${process.pid}-${Date.now()}.mjs`);
fs.writeFileSync(runFile, runOut.outputFiles[0].text);
const { Run } = await import(pathToFileURL(runFile).href);
fs.rmSync(runFile);
// A Run without a game: just the fields the wounded maths read.
const fakeRun = (troops, baseLoss, step = 0) =>
  Object.assign(Object.create(Run.prototype), {
    plan: { troops },
    baseLoss,
    woundAdd: 0,
    events: [],
    step,
    def: { steps: ['Find', 'Fight', 'Hold out', 'Wagon'] },
  });

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log('ok  ', name);
};

test('camp power ladder is City’s', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8].map(C.campPower), [60, 89, 131, 195, 288, 426, 631, 933]);
});
test('heroes at level 1 have City’s power', () => {
  const p = (id) => M.heroPower(id, { lvl: 1, stars: 0 });
  assert.deepEqual(['rook', 'vela', 'brann', 'tor', 'ilsa', 'nyx'].map(p), [70, 65, 69, 102, 94, 134]);
  assert.equal(M.heroPower('rook', { lvl: 2, stars: 0 }), 77);
  assert.deepEqual(M.heroStats('tor', { lvl: 1, stars: 0 }), { hp: 238, atk: 11.3, def: 10 });
});
test('odds words and loss share', () => {
  assert.equal(M.oddsOf(134, 60).say, 'Looks easy');
  assert.equal(M.oddsOf(60, 60).say, 'You should win');
  assert.equal(M.oddsOf(50, 60).say.startsWith('Just short'), true);
  assert.equal(M.oddsOf(40, 60).say, 'Far too strong');
  assert.equal(M.lossShare(60, 60, true), 0.3);
  assert.equal(M.lossShare(600, 60, true), 0.03);
  assert.equal(M.lossShare(10, 60, true), 0.4);
  assert.equal(M.lossShare(600, 60, false), 0.6);
});

test('a fresh profile: Rook, five Infantry, camp 1 looks easy', () => {
  store.clear();
  const meta = new M.MetaProfile('Tester_1').load();
  assert.equal(meta.isNew, true);
  assert.ok(meta.owned('rook'));
  assert.equal(meta.s.troops.inf, 5);
  const pick = meta.defaultPick();
  assert.equal(pick.heroes.inf, 'rook');
  assert.equal(pick.troops.inf, 5);
  const plan = meta.plan('camp1', pick);
  // City: Rook level 1 + 5 tier-1 Infantry with Rook's lead (0.05 + 0.08) = 70 + 5 x 10 x 1.13 = 126.5
  assert.equal(plan.power, Math.round(70 + 5 * 10 * 1.13));
  assert.equal(plan.enemy, 60);
  assert.equal(plan.odds.say, 'Looks easy');
  assert.equal(plan.cap, 6 + 4 + 1);
  assert.equal(plan.stands, 1);
  assert.equal(plan.volleys, 0);
  assert.equal(plan.haulCap, 40 + 5 * 6);
  assert.equal(plan.why, null);
  assert.equal(meta.campState('camp5').state, 'locked');
  assert.equal(meta.campState('lair_tusker').why, 'Clear camp 4 first');
});

test('over the cap and nobody chosen are blocked in City’s words', () => {
  store.clear();
  const meta = new M.MetaProfile('Tester_2').load();
  meta.s.troops.inf = 40;
  const plan = meta.plan('camp1', { heroes: { inf: 'rook' }, troops: { inf: 30 } });
  assert.match(plan.why, /^This squad takes up to 11 troops/);
  const none = meta.plan('camp1', { heroes: {}, troops: {} });
  assert.equal(none.why, 'Choose who goes');
});

test('the first win: Relics, Hero XP, 10 Vela fragments, at least the forecast wounded, the camp empties', () => {
  store.clear();
  const meta = new M.MetaProfile('Tester_3').load();
  const pick = meta.defaultPick(),
    plan = meta.plan('camp1', pick),
    offer = meta.offerFor('camp1');
  const bank = meta.finish({ won: true, scrap: 50, shard: 0, kills: 9, offer, plan, wounded: { inf: 1 }, haul: plan.haulCap }, () => 0.99);
  assert.equal(bank.relics, 5);
  assert.equal(bank.xp, 20);
  assert.equal(meta.s.res.err, 5);
  assert.equal(meta.s.res.xp, 20);
  assert.ok(meta.owned('vela'), 'Vela joins with her 10 fragments');
  assert.deepEqual(bank.joined, ['vela']);
  assert.equal(meta.s.troops.inf, 4);
  assert.deepEqual(meta.s.wounded, [{ type: 'inf', tier: 1, n: 1, left: 2 }]);
  assert.equal(meta.s.tut, 'hospital');
  assert.equal(meta.campState('camp1').state, 'empty');
  assert.equal(bank.haul, 70, 'Rook + 5 Infantry carry 70 of the 100 in the stash');
  assert.equal(meta.s.scrap, 50 + 70);
  // The hospital: one bed, back after 3 s; the guided chain's first treatment is free
  const t = meta.treat(0);
  assert.equal(t.ok, true);
  assert.equal(t.free, true);
  assert.equal(meta.s.scrap, 120);
  assert.equal(meta.bedsUsed(), 1);
  assert.equal(meta.hospitalTick(Date.now() / 1000 + 4).length, 1);
  assert.equal(meta.s.troops.inf, 5);
  assert.ok(meta.tutDone('hospital'));
  assert.equal(meta.s.tut, 'pool');
});

test('the tutorial treatment is free once: a first expedition lost with no scrap can still be treated', () => {
  store.clear();
  const meta = new M.MetaProfile('Tester_free').load();
  const plan = meta.plan('camp1', meta.defaultPick());
  meta.finish({ won: false, scrap: 0, shard: 0, offer: meta.offerFor('camp1'), plan, wounded: { inf: 3 } });
  assert.equal(meta.s.scrap, 0);
  assert.equal(meta.s.tut, 'hospital');
  assert.equal(meta.canTreat(), true, 'the hospital step can be done with 0 scrap');
  const t = meta.treat(0);
  assert.equal(t.ok, true);
  assert.equal(t.n, 3);
  assert.equal(meta.s.scrap, 0);
  // the next one is paid for
  meta.s.wounded.push({ type: 'inf', tier: 1, n: 1, left: 2 });
  assert.equal(meta.treatFree(), false);
  assert.equal(meta.canTreat(), false);
  assert.equal(meta.treat(0).why, '5 scrap short');
});

test('treatment is parallel: every batch starts at once, beds count the patients', () => {
  store.clear();
  const meta = new M.MetaProfile('Tester_beds').load();
  meta.s.tut = 'done';
  meta.s.scrap = 500;
  meta.s.wounded = [
    { type: 'inf', tier: 1, n: 3, left: 2 },
    { type: 'arc', tier: 1, n: 3, left: 2 },
    { type: 'cav', tier: 1, n: 2, left: 2 },
  ];
  assert.equal(meta.treatAll().n, 8);
  assert.equal(meta.bedsUsed(), 8);
  const now = Date.now() / 1000;
  assert.ok(meta.s.treating.every((b) => b.t0 <= now + 0.01), 'nobody waits for a bed');
  assert.equal(meta.hospitalTick(now + 10).length, 3);
});

test('heroes alone cannot take a camp far too strong for them; harder camps need troops', () => {
  store.clear();
  const meta = new M.MetaProfile('Tester_heroes').load();
  meta.join('vela');
  meta.s.camps = { camp1: { wins: 1, back: 0 }, camp2: { wins: 1, back: 0 }, camp3: { wins: 1, back: 0 }, camp4: { wins: 1, back: 0 } };
  const alone = meta.plan('lair_tusker', { heroes: { inf: 'rook', arc: 'vela' }, troops: { inf: 0, arc: 0, cav: 0 } });
  assert.equal(alone.odds.id, 'lose');
  assert.match(alone.why, /needs at least 4 troops/);
  // camps 1-3 stay open to heroes alone unless far too strong, so a squad can always ride out
  assert.equal(meta.plan('camp1', { heroes: { inf: 'rook' }, troops: {} }).why, null);
  assert.equal(meta.plan('camp2', { heroes: { inf: 'rook' }, troops: {} }).why, null);
  assert.equal(meta.plan('camp3', { heroes: { inf: 'rook', arc: 'vela' }, troops: {} }).why, null);
  assert.equal(meta.plan('camp3', { heroes: { inf: 'rook' }, troops: {} }).why, 'Far too strong for heroes alone: take troops along');
  assert.equal(C.CAMP_RULES.minTroops(3), 0);
  assert.equal(C.CAMP_RULES.minTroops(9), 12);
});

test('an expedition left mid-way (a reload) is settled as a give-up on the next load', () => {
  store.clear();
  const meta = new M.MetaProfile('Tester_away').load();
  meta.s.troops = { inf: 5, arc: 5, cav: 4 };
  meta.s.camps = { camp1: { wins: 1, back: 1 } };
  meta.s.wounded = [{ type: 'arc', tier: 1, n: 2, left: 1 }];
  meta.s.runs = 2;
  const pick = meta.defaultPick(),
    plan = meta.plan('camp2', pick),
    offer = meta.offerFor('camp2');
  assert.equal(plan.why, null);
  meta.setAway(offer, plan);
  // the tab closes; the next load
  const again = new M.MetaProfile('Tester_away').load();
  assert.equal(again.s.away, undefined);
  assert.ok(again.abandoned && again.abandoned.won === false);
  assert.equal(again.s.runs, 3);
  const sent = plan.count,
    hurt = Math.round(sent * C.WOUNDS.defeat);
  assert.equal(again.abandoned.bank.woundedN, hurt);
  assert.equal(again.s.troops.inf + again.s.troops.arc + again.s.troops.cav, 5 + 5 + 4 - hurt);
  assert.deepEqual(again.abandoned.bank.lostTroops, [{ type: 'arc', n: 2 }], 'deadlines advance');
  assert.equal(again.campState('camp1').state, 'ready', 'camp timers advance');
  assert.equal(again.campState('camp2').state, 'ready', 'the camp still stands');
  // settled once: a further load changes nothing
  const third = new M.MetaProfile('Tester_away').load();
  assert.equal(third.abandoned, null);
  assert.equal(third.s.runs, 3);
  // a finished expedition clears the record
  third.setAway(third.offerFor('camp2'), third.plan('camp2', third.defaultPick()));
  third.finish({ won: false, scrap: 0, shard: 0, offer: third.offerFor('camp2'), plan: third.plan('camp2', third.defaultPick()), wounded: {} });
  assert.equal(new M.MetaProfile('Tester_away').load().abandoned, null);
});

test('camps of one tier have their own names', () => {
  const names = C.CAMPS.map((c) => M.campName(c));
  assert.equal(new Set(names).size, names.length);
  assert.equal(M.campName(C.CAMPS[0]), 'Meadow raiders of Fox Hollow');
  assert.equal(M.campName(C.CAMPS[1]), 'Meadow raiders of the Old Mill');
});

test('wounded are lost when two expeditions end untreated; camps come back after two', () => {
  store.clear();
  const meta = new M.MetaProfile('Tester_4').load();
  const pick = meta.defaultPick(),
    plan = meta.plan('camp1', pick);
  meta.finish({ won: false, scrap: 10, shard: 0, offer: meta.offerFor('camp1'), plan, wounded: { inf: 3 } });
  assert.equal(meta.s.troops.inf, 2);
  assert.equal(meta.campState('camp1').state, 'ready', 'a lost fight leaves the camp standing');
  const plan2 = meta.plan('camp1', meta.defaultPick());
  const b2 = meta.finish({ won: true, scrap: 0, shard: 0, offer: meta.offerFor('camp1'), plan: plan2, wounded: {} }, () => 0.99);
  assert.equal(b2.lostTroops.length, 0);
  assert.equal(meta.s.wounded[0].left, 1);
  const plan3 = meta.plan('camp2', meta.defaultPick());
  const b3 = meta.finish({ won: true, scrap: 0, shard: 0, offer: meta.offerFor('camp2'), plan: plan3, wounded: {} }, () => 0.99);
  assert.deepEqual(b3.lostTroops, [{ type: 'inf', n: 3 }]);
  assert.equal(meta.s.wounded.length, 0);
  assert.equal(meta.campState('camp1').back, 1, 'one more expedition until camp 1 is back');
  assert.equal(meta.campState('camp2').state, 'empty');
  meta.finish({ won: false, scrap: 0, shard: 0, offer: meta.offerFor('camp3'), plan: meta.plan('camp3', meta.defaultPick()), wounded: {} });
  assert.equal(meta.campState('camp1').state, 'ready', 'camp 1 is back after two expeditions');
});

test('muster post: recruit for scrap, tier and cap follow its level', () => {
  store.clear();
  const meta = new M.MetaProfile('Tester_5').load();
  meta.s.scrap = 1000;
  meta.s.shard = 5;
  assert.equal(meta.recruit('arc', 5).ok, true);
  assert.equal(meta.s.scrap, 1000 - 60);
  assert.equal(meta.upgradeMuster().ok, true);
  assert.equal(meta.tier(), 2);
  assert.equal(meta.cap({ heroes: { inf: 'rook' }, troops: {} }), 6 + 8 + 1);
  assert.equal(meta.recruitCost('inf', 10).scrap, Math.round(8 * 10 * 1.5));
  assert.equal(meta.room('inf'), 30 - 5);
});

test('heroes: levels with Hero XP, stars with fragments', () => {
  store.clear();
  const meta = new M.MetaProfile('Tester_6').load();
  meta.s.res.xp = 100;
  assert.equal(meta.levelHero('rook').ok, true);
  assert.equal(meta.s.res.xp, 82);
  assert.equal(meta.hero('rook').lvl, 2);
  meta.s.frags.rook = 10;
  assert.equal(meta.starHero('rook').ok, true);
  assert.equal(meta.hero('rook').stars, 1);
  assert.equal(M.skillLevel(meta.hero('rook')), 2);
});

test('Reward Pool: put in, the round pays by share, the disclaimer is City’s', () => {
  store.clear();
  const meta = new M.MetaProfile('Tester_7').load();
  const t0 = 1_800_000_000;
  meta.poolSettle(t0);
  meta.s.res.err = 5;
  assert.equal(meta.contribute(t0).ok, true);
  assert.equal(meta.contribute(t0).why, 'No Relics. Win them on expeditions');
  const info = meta.poolInfo(t0 + 300);
  assert.equal(info.mine, 5);
  assert.ok(info.share > 0 && info.share < 1);
  const paid = meta.poolSettle(t0 + 700);
  assert.equal(paid.length, 1);
  assert.ok(paid[0].eth > 0 && paid[0].eth < C.POOL.pays);
  assert.equal(meta.s.pool.mine, 0);
  assert.match(C.POOL.say, /Nothing here is real money/);
  const others = M.MetaProfile.poolOthers(123);
  assert.equal(others.length, 24);
  assert.ok(others.every((o) => o.n >= 0 && o.n < 40));
});

test('an old v1 save is converted: guns, forge, scrap kept; recruits gone; Rook leads', () => {
  store.clear();
  store.set(
    'chainers_fps_v1_Old_1',
    JSON.stringify({
      v: 1,
      seed: 42,
      scrap: 777,
      shard: 9,
      weapons: { revolver: 3, nailer: 2 },
      tunes: { revolver: 'b' },
      loadout: ['revolver', 'nailer', null],
      forge: { hp: 2 },
      medkits: 2,
      nades: 1,
      squad: [{ id: 'c0', name: 'Biscuit', role: 'rifle', lvl: 4 }],
      party: ['c0'],
      slots: 2,
      recruits: [],
      runs: 6,
      wins: 4,
      kills: 120,
      best: {},
      bosses: { woods: 1 },
      zoneWins: { woods: 4 },
      offers: [],
      offerN: 3,
      seen: { tip_move: 1, board: 1 },
      look: 99,
      settings: { sfx: true, music: false, sens: 1.4, fov: 80, post: true },
    }),
  );
  assert.ok(M.MetaProfile.listUsers().includes('Old_1'));
  const meta = new M.MetaProfile('Old_1').load();
  assert.equal(meta.migrated, true);
  assert.equal(meta.s.v, 2);
  assert.equal(meta.s.scrap, 777);
  assert.equal(meta.s.shard, 9);
  assert.deepEqual(meta.s.weapons, { revolver: 3, nailer: 2 });
  assert.deepEqual(meta.s.tunes, { revolver: 'b' });
  assert.deepEqual(meta.s.forge, { hp: 2 });
  assert.deepEqual(Object.keys(meta.s.heroes), ['rook']);
  assert.equal(meta.s.squad, undefined);
  assert.equal(meta.s.settings.sens, 1.4);
  assert.equal(meta.zoneOpen('marsh'), true, 'lands stay open');
  assert.ok(store.has('chainers_fps_v2_Old_1'), 'converted save is written');
  meta.wipe();
  meta.save();
  assert.equal(store.has('chainers_fps_v2_Old_1') || store.has('chainers_fps_v1_Old_1'), false, 'Start over erases both');
});

test('every camp maps onto the mission generator', () => {
  store.clear();
  const meta = new M.MetaProfile('Tester_8').load();
  for (const camp of C.CAMPS) {
    const offer = meta.offerFor(camp.id),
      info = meta.campInfo(camp.id);
    assert.ok(C.ZONES[offer.zone] && C.JOBS[offer.type] && offer.threat >= 1 && offer.threat <= 5 && offer.seed > 0);
    assert.ok(info.pack.length >= 2, camp.id + ' pack');
    assert.ok(info.pack.every((p) => C.MOBS[p.kind]), camp.id + ' pack kinds');
  }
});

test('a converted v1 profile with old wins still gets City’s scripted first win (Vela)', () => {
  store.clear();
  store.set('chainers_fps_v1_Old_2', JSON.stringify({ v: 1, seed: 7, scrap: 10, wins: 4, runs: 6, weapons: { revolver: 1 }, loadout: ['revolver', null, null] }));
  const meta = new M.MetaProfile('Old_2').load();
  assert.equal(meta.s.firstCamp, false);
  const plan = meta.plan('camp1', meta.defaultPick()),
    bank = meta.finish({ won: true, scrap: 0, shard: 0, kills: 3, offer: meta.offerFor('camp1'), plan, wounded: {}, haul: 0 }, () => 0.99);
  assert.equal(bank.firstWin, true);
  assert.ok(meta.owned('vela'), 'Vela joins');
  assert.equal(meta.s.firstCamp, true);
  // and only once
  const bank2 = meta.finish({ won: true, scrap: 0, shard: 0, kills: 3, offer: meta.offerFor('camp2'), plan: meta.plan('camp2', meta.defaultPick()), wounded: {}, haul: 0 }, () => 0.99);
  assert.equal(bank2.firstWin, false);
  // a v2 save from before the flag that has won already does not get it again
  store.clear();
  store.set('chainers_fps_v2_New_1', JSON.stringify({ v: 2, wins: 2, runs: 3, heroes: { rook: { lvl: 1, stars: 0 } } }));
  assert.equal(new M.MetaProfile('New_1').load().s.firstCamp, true);
});

test('live wounded: the per-type counts add up to City’s forecast (largest remainders)', () => {
  // Rook + Vela, 5 Infantry + 5 Archers at camp 3: share 0.104 -> about 1, not 1 + 1
  const run = fakeRun({ inf: 5, arc: 5, cav: 0 }, 0.104);
  const at0 = run._woundCounts(run.woundShare(true));
  assert.equal(at0.count, 1);
  assert.equal(at0.byType.inf + at0.byType.arc + at0.byType.cav, 1);
  for (const [troops, share] of [
    [{ inf: 7, arc: 3, cav: 2 }, 0.3],
    [{ inf: 5, arc: 0, cav: 0 }, 0.6],
    [{ inf: 1, arc: 1, cav: 1 }, 0.4],
    [{ inf: 9, arc: 9, cav: 9 }, 0.17],
  ]) {
    const total = troops.inf + troops.arc + troops.cav,
      got = fakeRun(troops, 0)._woundCounts(share);
    assert.equal(got.count, Math.round(total * share));
    assert.equal(got.byType.inf + got.byType.arc + got.byType.cav, got.count);
    for (const t of ['inf', 'arc', 'cav']) assert.ok(got.byType[t] <= troops[t]);
  }
});

test('live wounded: an event adds its share to the clean-play slide, not to City’s full share', () => {
  const run = fakeRun({ inf: 20, arc: 0, cav: 0 }, 0.3, 2); // at the hold-out, 2 of 3 steps done
  const clean = run.woundShare(true);
  assert.ok(Math.abs(clean - (0.03 + 0.27 / 3)) < 1e-9);
  run.events.push({ kind: 'breach' });
  run.woundAdd += C.WOUNDS.breach;
  assert.ok(Math.abs(run.woundShare(true) - (clean + C.WOUNDS.breach)) < 1e-9, 'one beast at the beacon costs its share');
  assert.equal(run.woundShare(false), C.WOUNDS.defeat);
});

console.log(`\n${passed} passed`);
