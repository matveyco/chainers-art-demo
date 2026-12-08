// Numbers for the bestiary, before (git c5cd414) and after:
//  1. hits to kill every beast with every gun (level 1, no perks), body / head / weak spot;
//  2. what the spawn composer buys per land and threat: roaming packs, hold-out waves, guards.
// Run: node --import ./tools/tests/lib/register.mjs tools/tests/measure-bestiary.mjs
import { load, SRC, beforeSrc, mulberry } from './lib/fake-world.mjs';

const after = { ...(await load(SRC, 'fps/config.js')), Run: (await load(SRC, 'fps/run.js')).Run };
const before = { ...(await load(beforeSrc(), 'fps/config.js')), Run: (await load(beforeSrc(), 'fps/run.js')).Run };
const W = after.WEAPONS;
const landOf = (cfg, id) => cfg.ZONES[cfg.MOBS[id].zone] || cfg.ZONES.woods;
const hpAt = (cfg, id, threat) => Math.round(cfg.MOBS[id].hp * cfg.THREAT.hp[threat] * (1 + (landOf(cfg, id).tier - 1) * 0.15));
// Damage of one trigger pull on a body, head and weak spot (×2.4) at 10 m.
function pull(weapon) {
  const falloff = (d) => (weapon.falloff ? (d <= weapon.falloff[0] ? 1 : d >= weapon.falloff[1] ? weapon.falloff[2] : 1 - ((d - weapon.falloff[0]) / (weapon.falloff[1] - weapon.falloff[0])) * (1 - weapon.falloff[2])) : 1);
  const pellets = weapon.pellets || 1,
    base = weapon.dmg * falloff(10) * pellets * (pellets > 1 ? 0.8 : 1) + (weapon.blast ? weapon.blast[1] : 0);
  return { body: base, head: base + weapon.dmg * falloff(10) * pellets * (pellets > 1 ? 0.8 : 1) * ((weapon.head || 1) - 1), weak: base + weapon.dmg * falloff(10) * pellets * (pellets > 1 ? 0.8 : 1) * 1.4 };
}
const guns = ['revolver', 'nailer', 'shotgun', 'rifle', 'caster', 'launcher'];
const shots = (hp, dmg) => Math.ceil(hp / Math.max(1, dmg));
console.log('## Hits to kill, threat 1 in the beast\'s own land (body / head / weak spot; shotgun: shells with 8 of 10 pellets at 10 m; caster and launcher include their blast)\n');
console.log('| beast | role | hp before → after | ' + guns.join(' | ') + ' |');
console.log('|---|---|---|' + guns.map(() => '---').join('|') + '|');
const ids = [...new Set([...Object.keys(before.MOBS), ...Object.keys(after.MOBS)])];
for (const id of ids) {
  const a = after.MOBS[id],
    hpB = before.MOBS[id] ? hpAt(before, id, 1) : null,
    hpA = a ? hpAt(after, id, 1) : null;
  const cells = guns.map((gun) => {
    if (!a) return 'removed';
    const p = pull(W[gun]),
      weak = a.boss || a.elite ? null : null;
    return `${shots(hpA, p.body)} / ${shots(hpA, p.head)} / ${shots(hpA, p.weak)}`;
  });
  console.log(`| ${a ? a.name : before.MOBS[id].name} | ${a ? a.role : '–'} | ${hpB ?? '–'} → ${hpA ?? 'removed'} | ${cells.join(' | ')} |`);
}

// Composition.
function sample(cfg, zoneId, budget, allowElite, guard, n = 3000) {
  const run = { zone: cfg.ZONES[zoneId], r: mulberry(11), threat: 1 },
    counts = {};
  let total = 0,
    lone = 0;
  for (let i = 0; i < n; i++) {
    const pack = cfg.Run.prototype.compose.call(run, budget, allowElite, guard);
    total += pack.length;
    if (pack.length < 2) lone++;
    for (const kind of pack) counts[kind] = (counts[kind] || 0) + 1;
  }
  const mix = Object.entries(counts)
    .sort((x, y) => y[1] - x[1])
    .map(([kind, c]) => `${kind} ${Math.round((100 * c) / total)}%`)
    .join(', ');
  return { avg: total / n, mix, lone: lone / n };
}
console.log('\n## What a spawn buys (3000 samples each)\n');
console.log('| land | threat | roaming pack at the start | roaming pack after 7 min | hold-out wave | goal-site guards |');
console.log('|---|---|---|---|---|---|');
for (const zoneId of ['woods', 'marsh', 'shard']) {
  for (const threat of [1, 3, 5]) {
    const row = [];
    for (const [label, fn] of [
      ['start', (cfg) => sample(cfg, zoneId, cfg.THREAT.pack[threat] * 0.8, threat >= 3)],
      ['late', (cfg) => sample(cfg, zoneId, cfg.THREAT.pack[threat] * 1.4, threat >= 3)],
      ['wave', (cfg) => (cfg === before ? sample(cfg, zoneId, cfg.THREAT.pack[threat] * 0.75, threat >= 3) : sample(cfg, zoneId, cfg.THREAT.wave[threat] * 1.15, threat >= 3))],
      ['guard', (cfg) => sample(cfg, zoneId, cfg.THREAT.guard[threat] * 1.15, threat >= 3, true)],
    ]) {
      const b = before.ZONES[zoneId] ? fn(before) : null,
        a = fn(after);
      row.push(`before ${b.avg.toFixed(1)} (${b.mix}; alone ${Math.round(b.lone * 100)}%)<br>after ${a.avg.toFixed(1)} (${a.mix}; alone ${Math.round(a.lone * 100)}%)`);
    }
    console.log(`| ${zoneId} | ${threat} | ${row.join(' | ')} |`);
  }
}
console.log('\n## The beacon hold-out, per threat\n');
console.log('| threat | before: waves × budget (every 7 s, capped by all living beasts incl. idle guards) | after: waves × budget (announced lanes, capped by awake beasts) |');
console.log('|---|---|---|');
for (const threat of [1, 2, 3, 4, 5]) {
  const hold = before.THREAT.holdout[threat],
    wavesB = Math.floor((hold - 1.5) / 7) + 1,
    holdA = after.THREAT.holdout[threat],
    gap = after.THREAT.waveGap[threat];
  let wavesA = 0,
    budgetA = [];
  for (let t = holdA - 2.5; t > 4; t -= gap) {
    wavesA++;
    budgetA.push((after.THREAT.wave[threat] * (1 + 0.15 * (wavesA - 1))).toFixed(1));
  }
  const fodderB = { woods: 1, marsh: 1, shard: 2 },
    avgB = sample(before, 'woods', before.THREAT.pack[threat] * 0.75, threat >= 3).avg,
    avgA = budgetA.reduce((s, b) => s + sample(after, 'woods', +b, threat >= 2).avg, 0);
  console.log(
    `| ${threat} | ${wavesB} × ${(before.THREAT.pack[threat] * 0.75).toFixed(1)} ≈ ${(wavesB * avgB).toFixed(0)} woods beasts, cap ${before.THREAT.maxAlive[threat]} alive | ${wavesA} × [${budgetA.join(', ')}] ≈ ${avgA.toFixed(0)} woods beasts, cap ${after.THREAT.holdCap[threat]} awake |`,
  );
}
