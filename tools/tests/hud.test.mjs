// Headless checks of the combat HUD's logic (no browser): hit-marker classes, sustain window and pellet scaling,
// merged damage numbers, damage-direction arcs merging within 20°, and the hold-out wave count shown as pips.
// Run: node tools/tests/hud.test.mjs   (exit code 1 on any failure)
import * as esbuild from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TOOLS = path.resolve(HERE, '..');
const SRC = path.resolve(TOOLS, '..', 'src', 'expedition', 'src');

let failed = 0,
  passed = 0;
function check(name, ok, detail = '') {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? '  ok ' : 'FAIL '} ${name}${detail ? '  (' + detail + ')' : ''}`);
}

// Bundle hud.js (and what it imports) for node.
const entry = `export { Hud } from ${JSON.stringify(path.join(SRC, 'fps/hud.js'))};
export { THREAT } from ${JSON.stringify(path.join(SRC, 'fps/config.js'))};`;
const out = await esbuild.build({
  stdin: { contents: entry, resolveDir: SRC, loader: 'js' },
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
  logLevel: 'error',
  nodePaths: [path.join(TOOLS, 'node_modules')],
});
const file = path.join(os.tmpdir(), `exp-hud-${process.pid}.mjs`);
fs.writeFileSync(file, out.outputFiles[0].text);
const { Hud, THREAT } = await import(pathToFileURL(file).href);
fs.unlinkSync(file);

// A tiny stand-in for DOM elements: enough for the methods under test.
const fakeEl = () => {
  const classes = new Set();
  const props = {};
  return {
    dataset: {},
    children: [],
    textContent: '',
    classList: {
      add: (c) => classes.add(c),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      toggle: (c, on) => ((on ?? !classes.has(c)) ? classes.add(c) : classes.delete(c)),
      contains: (c) => classes.has(c),
    },
    style: {
      setProperty: (k, v) => (props[k] = v),
      removeProperty: (k) => delete props[k],
      getPropertyValue: (k) => props[k] || '',
    },
    appendChild(child) {
      this.children.push(child);
      return child;
    },
    has: (c) => classes.has(c),
    props,
  };
};
globalThis.document = { createElement: fakeEl };

// A Hud without its constructor: only the fields the methods read.
const makeHud = () => {
  const hud = Object.create(Hud.prototype);
  Object.assign(hud, {
    time: 0,
    v: {},
    reduced: false,
    scale: 1,
    nums: [],
    numPool: [],
    arcs: [],
    edgeT: [0, 0],
    painT: 0,
    g: { meta: { s: { settings: {} } }, player: { stats: { hp: 100 } } },
    d: { hitm: fakeEl(), nums: fakeEl(), arcs: fakeEl(), fxPain: fakeEl() },
  });
  return hud;
};
const step = (hud, dt) => {
  hud.time += dt;
  hud._hitm(dt);
};

// ---- Hit markers
{
  const hud = makeHud();
  hud.hitmarker('crit');
  check("legacy 'crit' maps to the weak-spot class", hud.d.hitm.dataset.cls === 'weak');
  hud.hm = null;
  hud.hitmarker('');
  check("legacy '' maps to body", hud.d.hitm.dataset.cls === 'body');
}
{
  const hud = makeHud();
  hud.hitmarker('kill');
  step(hud, 0.1);
  hud.hitmarker('body');
  check('a body hit 100 ms into a kill does not replace the held kill X', hud.hm.cls === 'kill');
  step(hud, 0.4);
  hud.hitmarker('body');
  check('after the 440 ms hold a new hit shows again', hud.hm.cls === 'body');
}
{
  const hud = makeHud();
  hud.hitmarker('body');
  for (let i = 0; i < 10; i++) {
    step(hud, 0.077); // 780 rpm
    hud.hitmarker('body');
  }
  check('sustained fire keeps one marker lit (no restart, no pop)', hud.hm.sus === 10 && hud.hm.t < 0.14, `sus ${hud.hm.sus}`);
  check('sustained fire thickens the ticks (.sus)', hud.d.hitm.classList.contains('sus'));
  step(hud, 0.2);
  check('the marker goes out 140 ms after the last hit', hud.hm === null);
  hud.hitmarker('body');
  check('a fresh pull after a pause pops a new marker', hud.hm && hud.hm.sus === 0 && !hud.d.hitm.classList.contains('sus'));
}
{
  const hud = makeHud();
  hud.hitmarker('body');
  step(hud, 0.05);
  hud.hitmarker('weak');
  check('a stronger class inside the sustain window replaces a weaker one', hud.hm.cls === 'weak');
  step(hud, 0.05);
  hud.hitmarker('body');
  check('a weaker class inside the window keeps the stronger one', hud.hm.cls === 'weak');
}
{
  const hud = makeHud();
  hud.hitmarker('body', { pellets: 1, of: 10 });
  const few = +hud.d.hitm.props['--hl'];
  hud.hm = null;
  hud.hitmarker('body', { pellets: 10, of: 10 });
  const all = +hud.d.hitm.props['--hl'];
  check('pellets: tick length 8→16 px by pellets landed', few > 8 && few < 9 && all === 16, `${few} / ${all}`);
  hud.hm = null;
  hud.hitmarker('body');
  check('a single bullet clears the pellet length', hud.d.hitm.props['--hl'] === undefined);
}
{
  const hud = makeHud();
  const dur = (cls) => {
    hud.hm = null;
    hud.hitmarker(cls);
    let t = 0;
    while (hud.hm && t < 2) {
      step(hud, 0.004);
      t += 0.004;
    }
    return Math.round(t * 1000);
  };
  const want = { body: 140, weak: 200, armor: 140, break: 260, kill: 600, weakkill: 600 },
    got = Object.keys(want).map((c) => [c, dur(c)]);
  check(
    'lit times: body 140, weak 200, armour 140, break 260, kill 600 ms',
    got.every(([c, ms]) => Math.abs(ms - want[c]) <= 5),
    got.map(([c, ms]) => `${c} ${ms}`).join(', '),
  );
}

{
  // The pellet share only sets body / armour tick length: a shotgun kill keeps the class's 22 px X.
  const hud = makeHud();
  for (const cls of ['kill', 'weakkill', 'weak', 'break']) {
    hud.hm = null;
    hud.hitmarker(cls, { pellets: 3, of: 10 });
    check(`pellets: a '${cls}' marker keeps its class tick length`, hud.d.hitm.props['--hl'] === undefined, hud.d.hitm.props['--hl']);
  }
  hud.hm = null;
  hud.hitmarker('armor', { pellets: 5, of: 10 });
  check('pellets: armour ticks still scale by pellets landed', +hud.d.hitm.props['--hl'] === 12, hud.d.hitm.props['--hl']);
}

// ---- Wind-up chevrons: big attacks on an edge or under the beast; melee only from off-screen; stacked, never on one spot
{
  const prevDoc = globalThis.document,
    prevWin = globalThis.window;
  globalThis.window = { innerWidth: 1920, innerHeight: 1080 };
  globalThis.document = {
    createElement: () => Object.assign(fakeEl(), { firstChild: { textContent: '' }, lastChild: { textContent: '' } }),
  };
  const hud = makeHud();
  hud.windEls = [];
  hud.heading = 0; // facing north (−z)
  const mobs = [];
  const player = { pos: { x: 0, z: 0 } };
  hud.g = {
    player,
    mobs: { list: mobs },
    engine: {
      camera: { camera: { fov: 70 } },
      // in view: straight ahead projects to the screen centre, a bit below the horizon
      toScreen: (x, y, z, o) => Object.assign(o, { x: 960 + x * 40, y: 620 }),
    },
  };
  const beast = (x, z, kind) => ({ alive: true, state: 'windup', atk: { kind }, target: player, x, y: 0, z });
  const shown = () => hud.windEls.filter((el) => !el._h && el._s);
  // A bear slamming 4.5 m dead ahead: you can see it, no edge cue.
  mobs.push(beast(0, -4.5, 'slam'));
  hud._windups();
  check('wind-up: an on-screen slam gets no chevron', shown().length === 0);
  // A boar charging 5 m ahead: cue under the beast, not on a side edge.
  mobs.length = 0;
  mobs.push(beast(0, -5, 'charge'));
  hud._windups();
  const under = shown()[0];
  check(
    'wind-up: a close charge in view sits under the beast',
    !!under && under.dataset.side === 'under' && /translate\(960px/.test(under.style.transform || under._t),
    under ? under.dataset.side + ' ' + under._t : 'none',
  );
  // A charge far ahead in view: no cue (you can see it coming).
  mobs.length = 0;
  mobs.push(beast(0, -30, 'charge'));
  hud._windups();
  check('wind-up: a far charge in view gets no chevron', shown().length === 0);
  // Two bites from the left, off-screen: two chevrons on the left edge, at different heights.
  mobs.length = 0;
  mobs.push(beast(-5, 1, 'bite'), beast(-5, 1.2, 'bite'));
  hud._windups();
  const left = shown();
  check(
    'wind-up: off-screen bites stack along the edge',
    left.length === 2 && left.every((el) => el.dataset.side === 'left') && left[0]._t !== left[1]._t,
    left.map((el) => el._t).join(' / '),
  );
  // A wolf biting in front: no chevron.
  mobs.length = 0;
  mobs.push(beast(0.5, -2, 'bite'));
  hud._windups();
  check('wind-up: an on-screen bite gets no chevron', shown().length === 0);
  globalThis.document = prevDoc;
  globalThis.window = prevWin;
}

// ---- Damage numbers: one per target, summed within 650 ms, state escalates
{
  const hud = makeHud();
  const wolf = { x: 0, y: 0, z: 0, sc: 1, alive: true, def: { size: [1, 1.2, 2] } };
  hud.number(0, 1, 0, 10, '', wolf);
  hud.time += 0.3;
  hud.number(0, 1, 0, 12, '', wolf);
  hud.time += 0.3;
  hud.number(0, 1, 0, 30, 'crit', wolf);
  check('hits on one beast within 650 ms merge into one number', hud.nums.length === 1 && hud.nums[0].v === 52, `${hud.nums.length} / ${hud.nums[0].v}`);
  check('a weak-spot hit turns the number yellow (weak)', hud.nums[0].state === 'weak');
  check('anchored above the head', Math.abs(hud.nums[0].y - 1.65) < 1e-9, hud.nums[0].y);
  hud.time += 0.1;
  hud.number(0, 1, 0, 5, '', wolf);
  check('a plain hit does not downgrade it', hud.nums[0].state === 'weak');
  hud.time += 0.1;
  hud.number(0, 1, 0, 40, 'kill', wolf);
  check('the kill turns it red', hud.nums[0].state === 'kill' && hud.nums[0].killT >= 0);
  hud.time += 0.7;
  hud.number(0, 1, 0, 9, '', wolf);
  check('a dying number is not merged into', hud.nums.length === 2);
  const hud2 = makeHud();
  hud2.number(0, 1, 0, 7, 'armor', wolf);
  check('armour-only damage is blue (armor)', hud2.nums[0].state === 'armor');
  hud2.number(0, 1, 0, 7, '', wolf);
  check('body damage after armour makes it normal', hud2.nums[0].state === 'normal');
  hud2.time += 0.7;
  hud2.number(0, 1, 0, 7, '', wolf);
  check('past the 650 ms window a new number starts', hud2.nums.length === 2);
  const hud3 = makeHud();
  hud3.g.meta.s.settings.hideNumbers = true;
  hud3.number(0, 1, 0, 7, '', wolf);
  check('setting: numbers off', hud3.nums.length === 0);
}

// ---- Damage direction arcs
{
  const hud = makeHud();
  const DEG = Math.PI / 180;
  hud.hurt(10 * DEG, false, 10, 'hit');
  hud.hurt(25 * DEG, false, 30, 'hit');
  check('hits within 20° merge into one arc', hud.arcs.length === 1, `${hud.arcs.length} arcs`);
  check('merged arc keeps the heavier thickness', hud.arcs[0].thick > 9 && hud.arcs[0].thick <= 10, hud.arcs[0].thick.toFixed(2));
  hud.hurt(80 * DEG, false, 0, 'hit');
  check('a hit 60° away is a second arc', hud.arcs.length === 2);
  check('thickness floor 4 px', hud.arcs[1].thick === 4);
  hud.hurt(178 * DEG, false, 10, 'hit');
  hud.hurt(-178 * DEG, false, 10, 'hit');
  check('arcs merge across ±180°', hud.arcs.length === 3);
  hud.hurt(-90 * DEG, false, 20, 'bite');
  check('melee flashes the side it came from (left)', hud.edgeT[0] > 0 && hud.edgeT[1] === 0);
  hud.hurt(null, true, 5, 'burn');
  check('a hit with no direction draws no arc', hud.arcs.length === 4 && hud.painT > 0);
}

// ---- Hold-out waves: the pip count matches run.js's timing at every threat
{
  for (let threat = 1; threat <= 5; threat++) {
    // run.js: holdT counts down; the first wave at 2.5 s, then one per waveGap; the last one is the first sent with
    // holdT < waveGap × 1.6; no wave once holdT ≤ 4.
    let holdT = THREAT.holdout[threat],
      waveT = 2.5,
      waves = 0,
      last = false;
    const dt = 1 / 60;
    while (holdT > 0) {
      holdT -= dt;
      waveT -= dt;
      if (waveT <= 0 && holdT > 4 && !last) {
        waves++;
        last = holdT < THREAT.waveGap[threat] * 1.6;
        waveT = THREAT.waveGap[threat];
      }
    }
    const shown = Hud.prototype._waveCount.call({}, { threat });
    check(`threat ${threat}: ${waves} waves, pips show ${shown}`, shown === waves);
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
