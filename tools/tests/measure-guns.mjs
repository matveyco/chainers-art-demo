// Measures the guns headlessly: real rate of fire at 30/60/144 fps, recoil pattern (aim offset per shot) and the
// spread cone at rest, walking and in the air. Run: node tools/tests/measure-guns.mjs
import { makeWorld } from './lib/harness.mjs';

const GUNS = ['revolver', 'nailer', 'shotgun', 'rifle', 'caster', 'launcher'];
const FPS = [30, 60, 144];
const f = (n, d = 1) => (Math.round(n * 10 ** d) / 10 ** d).toFixed(d);

async function rpm(id, fps, tune = null) {
  const w = await makeWorld({ weapon: id, tune, level: tune ? 3 : 1 });
  w.ready();
  const W = w.arsenal.W;
  const dt = 1 / fps;
  // Automatic: hold. Semi-automatic: a fresh press every frame (the fastest a human could click is slower).
  w.run(4, dt, (i, wd) => {
    if (W.auto) wd.input.down.fire = true;
    else wd.input.press('fire');
  });
  const s = w.log.shots;
  const n = s.length;
  const real = n > 1 ? (60 * (n - 1)) / (s[n - 1].t - s[0].t) : 0;
  return { nominal: W.rpm, real };
}

async function recoil(id) {
  const w = await makeWorld({ weapon: id });
  w.ready();
  const W = w.arsenal.W;
  const rows = [];
  const n = Math.min(W.auto ? 30 : 6, W.mag || 30);
  let last = -1;
  w.run(4, 1 / 144, (i, wd) => {
    if (W.auto) wd.input.down.fire = rows.length < n;
    else if (rows.length < n) wd.input.press('fire');
    if (w.log.shots.length !== last) {
      last = w.log.shots.length;
      rows.push([wd.player.aimOffsetP, -wd.player.aimOffsetY]);
    }
  });
  return rows.slice(1, n + 1);
}

async function spread(id) {
  const w = await makeWorld({ weapon: id });
  w.ready();
  const a = w.arsenal,
    p = w.player;
  const rest = a.spread;
  p.speed = 5.4;
  const walk = a.spread;
  p.speed = 0;
  p.onGround = false;
  const air = a.spread;
  p.onGround = true;
  p.crouching = true;
  const crouch = a.spread;
  p.crouching = false;
  a.ads = 1;
  const ads = a.spread;
  a.ads = 0;
  return { rest, walk, air, crouch, ads };
}

const out = [];
out.push('## Real rate of fire (rounds per minute), 4 s of fire');
out.push('| gun | nominal | ' + FPS.map((x) => x + ' fps').join(' | ') + ' |');
out.push('|---|---|' + FPS.map(() => '---').join('|') + '|');
for (const id of [...GUNS, 'revolver:a']) {
  const [gun, tune] = id.split(':');
  const r = [];
  let nominal = 0;
  for (const fps of FPS) {
    const m = await rpm(gun, fps, tune || null);
    nominal = m.nominal;
    r.push(f(m.real, 0));
  }
  out.push(`| ${id} | ${f(nominal, 0)} | ${r.join(' | ')} |`);
}
out.push('\n## Spread cone half-angle (degrees)');
out.push('| gun | rest | walking 5.4 m/s | air | crouch | aimed |');
out.push('|---|---|---|---|---|---|');
for (const id of GUNS) {
  const s = await spread(id);
  out.push(`| ${id} | ${f(s.rest, 2)} | ${f(s.walk, 2)} | ${f(s.air, 2)} | ${f(s.crouch, 2)} | ${f(s.ads, 2)} |`);
}
out.push('\n## Recoil: aim offset after each shot (degrees up, degrees right), 144 fps');
for (const id of GUNS) {
  const rows = await recoil(id);
  out.push(`${id}: ` + rows.map(([p, y]) => `${f(p, 2)}/${f(y, 2)}`).join('  '));
}
console.log(out.join('\n'));
