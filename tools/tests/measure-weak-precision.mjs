// How honest weak spots are: of the shots that register as a weak-spot hit, the share whose
// first drawn triangle is the sore itself, on another part, or on air; and the weak area as a
// multiple of the sore's visible area. Five views at 7° elevation, 5 cm grid.
// Compares the rebuilt sources (c5cd414), the first bestiary pass (47f0244) and the working tree.
// Run: node --import ./tools/tests/lib/register.mjs tools/tests/measure-weak-precision.mjs  (ONLY=croc,boar to pick)
import { makeMobs, SRC, srcAt, drawnTris, rayTri } from './lib/fake-world.mjs';
const STEP = 0.05;
const VIEWS = [0, 45, 90, 135, 180];
const versions = [
  ['c5cd414', srcAt('c5cd414')],
  ['47f0244', srcAt('47f0244')],
  ['now', SRC],
];
const only = (process.env.ONLY || 'boar,tusker,crab,newt,croc,shardling,shard_wolf,shard_toad,shard_bear,golem,snapper').split(',');
const rows = {};
for (const [label, src] of versions) {
  const { mobs } = await makeMobs(src);
  for (const type of only) {
    mobs.list.length = 0;
    const mob = mobs.spawn(type, 0, 0, { yaw: 0, scale: 1 });
    mob.spawnT = 0;
    mob.model.setLocalScale(mob.sc, mob.sc, mob.sc);
    const tris = drawnTris(mob);
    let r = 0;
    for (const tri of tris) for (let k = 0; k < 9; k += 3) r = Math.max(r, Math.hypot(tri.p[k], tri.p[k + 1] - 1, tri.p[k + 2]));
    r += 0.8;
    let weak = 0, onSore = 0, onOther = 0, onAir = 0, soreDrawn = 0;
    for (const azd of VIEWS) {
      const az = (azd * Math.PI) / 180, el = (7 * Math.PI) / 180;
      const dir = [-Math.sin(az) * Math.cos(el), -Math.sin(el), -Math.cos(az) * Math.cos(el)], right = [Math.cos(az), 0, -Math.sin(az)];
      const up = [dir[1] * right[2] - dir[2] * right[1], dir[2] * right[0] - dir[0] * right[2], dir[0] * right[1] - dir[1] * right[0]];
      for (let a = -r; a <= r; a += STEP)
        for (let b = -r; b <= r; b += STEP) {
          const o = [right[0] * a + up[0] * b - dir[0] * 30, 1 + right[1] * a + up[1] * b - dir[1] * 30, right[2] * a + up[2] * b - dir[2] * 30];
          let first = null, ft = 1e9;
          for (const tri of tris) {
            const t = rayTri(tri.p, o, dir);
            if (t >= 0 && t < ft) { ft = t; first = tri; }
          }
          const sore = first && first.node.name.startsWith('weak_');
          if (sore) soreDrawn++;
          const hit = mobs.rayHit(o[0], o[1], o[2], dir[0], dir[1], dir[2], 80);
          if (hit && hit.zone === 'weak') {
            weak++;
            if (!first) onAir++;
            else if (sore) onSore++;
            else onOther++;
          }
        }
    }
    const pct = (n) => Math.round((100 * n) / Math.max(1, weak)) + ' %';
    (rows[type] ||= []).push({ label, prec: pct(onSore), other: pct(onOther), air: pct(onAir), ratio: (weak / Math.max(1, soreDrawn)).toFixed(1) + '×' });
  }
}
console.log('Weak-spot hits: first drawn surface is the sore / another part / air; weak area ÷ visible sore area\n');
console.log('| beast | ' + versions.map(([l]) => `${l}: sore / other / air / area`).join(' | ') + ' |');
console.log('|---|' + versions.map(() => '---|').join(''));
for (const type of only) console.log(`| ${type} | ` + rows[type].map((v) => `${v.prec} / ${v.other} / ${v.air} / ${v.ratio}`).join(' | ') + ' |');
