// "I go underground": the island's flat `outer` ground quad must never lie above walkable ground.
// Generates many missions per land with the real Level.buildMission site/trail layout and the
// real Terrain.shape, then samples the playable disc on a 1 m lattice.
//   node tests/terrain-plane.test.mjs [--seeds 120] [--src <dir>]
import { loadGame, arg } from './lib/load.mjs';
import { makeTerrain } from './lib/maps.mjs';

const src = arg('src');
const seeds = Number(arg('seeds', 120));
const game = await loadGame(src);
const { Level, terrainModule } = game;
const { GRID, TILE, HALF, PLAY_RADIUS } = terrainModule;
// Where the outer quad is and which square around the centre it leaves open. The shipped game
// had one full 760 m quad at y = -0.04 (no hole).
const plane = terrainModule.OUTER_PLANE || { y: -0.04, hole: 0 };
const TYPES = ['hunt', 'rescue', 'boss', 'purge'];

function levelFor(opts) {
  const level = Object.create(Level.prototype);
  level.engine = { hasModel: () => false };
  level.terrain = makeTerrain(game);
  level.terrain.build = () => {};
  for (const name of ['clear', '_ground', '_dress', '_forest', '_rocks', '_litter', '_finish']) level[name] = () => {};
  if (opts.outpost) {
    // buildOutpost places props right after shaping; only its shape call matters here
    level.terrain.build = () => {
      throw 'shaped';
    };
    try {
      level.buildOutpost();
    } catch (e) {
      if (e !== 'shaped') throw e;
    }
  } else {
    level.buildMission({ zone: opts.zone, type: opts.type, seed: opts.seed, threat: 1 });
  }
  return level;
}

// Is the tile (or one of its 8 neighbours) water? Shore tiles slope down into the water bed.
function nearWater(terrain, x, z) {
  const i = Math.floor((x + HALF) / TILE),
    j = Math.floor((z + HALF) / TILE);
  for (let dj = -1; dj <= 1; dj++)
    for (let di = -1; di <= 1; di++) {
      const a = i + di,
        b = j + dj;
      if (a >= 0 && b >= 0 && a < GRID && b < GRID && terrain.water[b * GRID + a]) return true;
    }
  return false;
}

// Does the outer quad exist above (x, z)?
const planeCovers = (x, z) => Math.max(Math.abs(x), Math.abs(z)) >= plane.hole;

function survey(level) {
  const terrain = level.terrain;
  let dry = 0,
    covered = 0,
    belowOld = 0,
    minDry = Infinity,
    shoreCovered = 0;
  for (let z = -PLAY_RADIUS; z <= PLAY_RADIUS; z += 1) {
    for (let x = -PLAY_RADIUS; x <= PLAY_RADIUS; x += 1) {
      if (x * x + z * z > PLAY_RADIUS * PLAY_RADIUS) continue;
      const h = terrain.heightAt(x, z);
      if (terrain.isWater(x, z)) continue;
      if (nearWater(terrain, x, z)) {
        if (planeCovers(x, z) && h < plane.y) shoreCovered++;
        continue;
      }
      dry++;
      minDry = Math.min(minDry, h);
      if (h < -0.04) belowOld++;
      if (planeCovers(x, z) && h < plane.y) covered++;
    }
  }
  // where the quad overlaps the terrain square (its inner rim), the terrain must stay above it
  let rimClash = 0;
  if (plane.hole > 0) {
    for (let t = -HALF; t <= HALF; t += 0.5) {
      for (const [x, z] of [
        [t, plane.hole + 0.25],
        [t, -plane.hole - 0.25],
        [plane.hole + 0.25, t],
        [-plane.hole - 0.25, t],
      ]) {
        if (terrain.heightAt(x, z) < plane.y + 0.03) rimClash++;
      }
    }
  }
  const drop = level.drop;
  const dropCovered = drop && planeCovers(drop.x, drop.z) && terrain.heightAt(drop.x, drop.z) < plane.y;
  return { dry, covered, belowOld, minDry, shoreCovered, rimClash, dropCovered };
}

console.log(`\nOuter-plane survey (${src || 'this worktree'}): plane y ${plane.y}, open square |x|,|z| < ${plane.hole}`);
const failures = [];
const lands = [
  ...['woods', 'shard', 'marsh'].map((zone) => ({ zone, n: seeds })),
  { zone: 'outpost', n: 1 },
];
for (const { zone, n } of lands) {
  let dry = 0,
    covered = 0,
    belowOld = 0,
    minDry = Infinity,
    worst = 0,
    mapsCovered = 0,
    shore = 0,
    rimClash = 0,
    drops = 0;
  for (let s = 0; s < n; s++) {
    const level =
      zone === 'outpost' ? levelFor({ outpost: true }) : levelFor({ zone, type: TYPES[s % 4], seed: 1 + s * 7919 });
    const r = survey(level);
    dry += r.dry;
    covered += r.covered;
    belowOld += r.belowOld;
    minDry = Math.min(minDry, r.minDry);
    worst = Math.max(worst, r.covered / r.dry);
    if (r.covered > 0) mapsCovered++;
    shore += r.shoreCovered;
    rimClash += r.rimClash;
    if (r.dropCovered) drops++;
  }
  const pct = (a, b) => ((100 * a) / Math.max(1, b)).toFixed(2) + ' %';
  console.log(
    `  ${zone.padEnd(8)} ${String(n).padStart(3)} maps: dry ground under the plane ${pct(covered, dry)} (worst map ${(worst * 100).toFixed(1)} %, ` +
      `${mapsCovered} maps affected, drop site under it on ${drops}), shore points under it ${shore}, ` +
      `dry ground below y -0.04 ${pct(belowOld, dry)}, lowest dry ground ${minDry.toFixed(2)} m`,
  );
  if (covered > 0) failures.push(`${zone}: ${covered} dry points under the plane`);
  if (shore > 0) failures.push(`${zone}: ${shore} shore points under the plane`);
  if (rimClash > 0) failures.push(`${zone}: plane pokes through the terrain at the map edge (${rimClash} points)`);
  if (minDry < 0) failures.push(`${zone}: dry ground goes below 0 (${minDry.toFixed(2)})`);
}
if (!src) {
  if (plane.hole < PLAY_RADIUS + 10) failures.push(`plane hole ${plane.hole} does not clear the play disc`);
  if (failures.length) {
    console.error('\nFAIL\n  ' + failures.join('\n  '));
    process.exit(1);
  }
  console.log('\nOK');
}
