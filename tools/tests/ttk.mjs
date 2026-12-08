// Time-to-kill table for the seven guns against wolf / boar / bear at level 1, threat 1, read from the live tables
// (WEAPONS and MOBS) through weaponStats. Prints the table and checks the targets written above WEAPONS.
// Run: node tools/tests/ttk.mjs
import { loadGunCode } from './lib/harness.mjs';

const G = await loadGunCode();
const { config } = G;
const BEASTS = ['wolf', 'boar', 'bear'];
const GUNS = ['revolver', 'nailer', 'shotgun', 'rifle', 'caster', 'launcher', 'arc'];

// Damage of one trigger pull on the body (and the head) at close range, every round landing.
function perPull(W, zone) {
  if (W.kind === 'beam') return null;
  const headK = zone === 'head' ? W.head : 1;
  if (W.kind === 'bolt' || W.kind === 'lob') {
    return W.dmg * headK + (W.blast ? W.blast[1] : 0);
  }
  return W.dmg * headK * (W.pellets || 1) * (W.pellets > 1 ? 0.8 : 1); // 8 of 10 pellets inside 8 m
}
function ttk(W, hp, zone) {
  if (W.kind === 'beam') return { pulls: null, time: hp / W.dmg };
  const dmg = perPull(W, zone),
    pulls = Math.ceil(hp / dmg - 1e-9),
    interval = 60 / W.rpm,
    reloads = W.mag === 1 ? 0 : Math.max(0, Math.ceil(pulls / W.mag) - 1),
    // a gun with a one-round magazine reloads instead of cycling
    cycle = W.mag === 1 ? Math.max(interval, W.reload + 0.22) : interval;
  return { pulls, time: (pulls - 1) * cycle + reloads * W.reload };
}

const rows = [];
let failed = 0;
const want = {
  // [beast, zone]: max pulls (the targets written above WEAPONS)
  revolver: { wolf: [2, 1], boar: [5, 3], bear: [14, 7] },
  nailer: { wolf: [6, 3], boar: [14, 8], bear: [40, 23] },
  shotgun: { wolf: [1, 1], boar: [2, 2], bear: [4, 4] },
  rifle: { wolf: [1, 1], boar: [2, 1], bear: [4, 2] },
  caster: { wolf: [2, 2], boar: [4, 4], bear: [12, 11] },
  launcher: { wolf: [1, 1], boar: [1, 1], bear: [2, 2] },
};
console.log('| gun | rpm | ' + BEASTS.map((b) => `${b} (${config.MOBS[b].hp} hp) body / head`).join(' | ') + ' |');
console.log('|---|---|' + BEASTS.map(() => '---').join('|') + '|');
for (const id of GUNS) {
  const W = G.weaponStats(id, 1, null, G.makeBaseStats());
  const cells = BEASTS.map((b) => {
    const hp = config.MOBS[b].hp,
      body = ttk(W, hp, 'body'),
      head = ttk(W, hp, 'head');
    if (want[id]) {
      const [maxBody, maxHead] = want[id][b];
      if (body.pulls > maxBody || head.pulls > maxHead) {
        failed++;
        console.error(`FAIL ${id} vs ${b}: ${body.pulls}/${head.pulls} pulls, want at most ${maxBody}/${maxHead}`);
      }
    }
    return body.pulls === null
      ? `${body.time.toFixed(2)} s beam`
      : `${body.pulls} (${body.time.toFixed(2)} s) / ${head.pulls} (${head.time.toFixed(2)} s)`;
  });
  rows.push(`| ${id} | ${Math.round(W.rpm)} | ${cells.join(' | ')} |`);
}
console.log(rows.join('\n'));
process.exit(failed ? 1 : 0);
