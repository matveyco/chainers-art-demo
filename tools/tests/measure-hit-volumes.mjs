// Hit registration against what is drawn, before (git c5cd414) and after this change.
// Ground truth: the model's triangles, exactly (what the player sees).
// Each beast (scale 1, rest pose) is scanned with parallel rays 4 cm apart from five sides
// (front, front-quarter, flank, rear-quarter, rear) at the angle of a standing player's eye
// 12 m away, and from above at 45°. Reported, as shares of the drawn silhouette:
//   missed  — drawn, but the shot registers nothing (should be 0),
//   extra   — registered where nothing is drawn (generosity of the hit shape),
//   head    — share of the drawn silhouette that counts as a head shot,
//   sores   — of the silhouette where a sore is the first thing drawn, the share that counts
//             as a weak hit (plates intact; sores under a live plate are shielded on purpose).
// Run: node --import ./tools/tests/lib/register.mjs tools/tests/measure-hit-volumes.mjs
// (ONLY=wolf,tusker to measure some beasts; the full run takes a few minutes.)
import { makeMobs, SRC, beforeSrc, load, drawnTris, rayTri, pc } from './lib/fake-world.mjs';

const STEP = 0.04;
const VIEWS = [
  { name: 'front', az: 0, el: 7 },
  { name: 'quarter', az: 45, el: 7 },
  { name: 'flank', az: 90, el: 7 },
  { name: 'rear-q', az: 135, el: 7 },
  { name: 'rear', az: 180, el: 7 },
  { name: 'above', az: 30, el: 45 },
];
const sides = [
  { name: 'before', src: beforeSrc() },
  { name: 'after', src: SRC },
];
const results = {};
for (const side of sides) {
  const { MOBS } = await load(side.src, 'fps/config.js');
  const { mobs } = await makeMobs(side.src);
  const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
  for (const type of Object.keys(MOBS)) {
    if (only && !only.includes(type)) continue;
    mobs.list.length = 0;
    const mob = mobs.spawn(type, 0, 0, { yaw: 0, scale: 1 });
    mob.spawnT = 0;
    mob.model.setLocalScale(mob.sc, mob.sc, mob.sc);
    const tris = drawnTris(mob);
    let r = 0;
    for (const tri of tris) for (let k = 0; k < 9; k += 3) r = Math.max(r, Math.hypot(tri.p[k], tri.p[k + 1] - 1, tri.p[k + 2]));
    r += 0.8;
    const out = { drawn: 0, missed: 0, extra: 0, head: 0, sore: 0, soreWeak: 0, views: {} };
    for (const view of VIEWS) {
      const az = (view.az * Math.PI) / 180,
        el = (view.el * Math.PI) / 180,
        // Ray direction: from the shooter towards the beast.
        dir = [-Math.sin(az) * Math.cos(el), -Math.sin(el), -Math.cos(az) * Math.cos(el)],
        right = [Math.cos(az), 0, -Math.sin(az)],
        up = [dir[1] * right[2] - dir[2] * right[1], dir[2] * right[0] - dir[0] * right[2], dir[0] * right[1] - dir[1] * right[0]];
      const v = { drawn: 0, soreWeak: 0, sore: 0 };
      for (let a = -r; a <= r; a += STEP) {
        for (let b = -r; b <= r; b += STEP) {
          const o = [right[0] * a + up[0] * b - dir[0] * 30, 1 + right[1] * a + up[1] * b - dir[1] * 30, right[2] * a + up[2] * b - dir[2] * 30];
          let first = null,
            firstT = 1e9;
          for (const tri of tris) {
            const t = rayTri(tri.p, o, dir);
            if (t >= 0 && t < firstT) {
              firstT = t;
              first = tri;
            }
          }
          const hit = mobs.rayHit(o[0], o[1], o[2], dir[0], dir[1], dir[2], 80);
          if (first) {
            out.drawn++;
            v.drawn++;
            if (!hit) out.missed++;
            if (hit && hit.zone === 'head') out.head++;
            if (first.node.name.startsWith('weak_')) {
              out.sore++;
              v.sore++;
              if (hit && hit.zone === 'weak') {
                out.soreWeak++;
                v.soreWeak++;
              }
            }
          } else if (hit) out.extra++;
        }
      }
      out.views[view.name] = v;
    }
    (results[type] || (results[type] = {}))[side.name] = out;
  }
}
const pct = (a, b) => (b ? Math.round((100 * a) / b) + ' %' : '–');
console.log('Hit shape against the drawn silhouette, six views (before → after)\n');
console.log('| beast | drawn but missed | registered on air (share of drawn) | head shots (share of drawn) | visible sores that count as weak |');
console.log('|---|---|---|---|---|');
for (const [type, s] of Object.entries(results)) {
  const b = s.before,
    a = s.after;
  const cell = (fn) => (b ? fn(b) : '–') + ' → ' + (a ? fn(a) : 'removed');
  console.log(`| ${type} | ${cell((x) => pct(x.missed, x.drawn))} | ${cell((x) => pct(x.extra, x.drawn))} | ${cell((x) => pct(x.head, x.drawn))} | ${cell((x) => pct(x.soreWeak, x.sore))} |`);
}
console.log('\nVisible sores that count as weak, per view (front / quarter / flank / rear-quarter / rear / above)\n');
console.log('| beast | before | after |');
console.log('|---|---|---|');
for (const [type, s] of Object.entries(results)) {
  const fmt = (x) => (x ? VIEWS.map((view) => (x.views[view.name].sore ? Math.round((100 * x.views[view.name].soreWeak) / x.views[view.name].sore) : '–')).join(' / ') : 'removed');
  if ((s.before && s.before.sore) || (s.after && s.after.sore)) console.log(`| ${type} | ${fmt(s.before)} | ${fmt(s.after)} |`);
}
