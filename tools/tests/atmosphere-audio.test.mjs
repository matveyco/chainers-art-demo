// Headless checks of the land looks (data/seasons.js, the grade colour table in fps/fps-engine.js) and of the beast
// sound pass (audio.js synth recipes, the MOB_SOUNDS cue table in fps/game.js).
// Run: node --import ./tools/tests/lib/register.mjs tools/tests/atmosphere-audio.test.mjs
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { load, SRC, REPO } from './lib/fake-world.mjs';

const { SEASONS, GRADE } = await load(SRC, 'data/seasons.js');
const { fillGradeLut, GRADE_LEN } = await load(SRC, 'fps/fps-engine.js');
const { SeasonController } = await load(SRC, 'world/seasons.js');
const { ZONES, MOBS } = await load(SRC, 'fps/config.js');
const { AudioManager } = await load(SRC, 'audio.js');

let passed = 0;
const failures = [];
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log('  ok  ' + name);
  } catch (err) {
    failures.push(name);
    console.log('  FAIL ' + name + '\n       ' + String(err.message).split('\n').join('\n       '));
  }
}

// ---------- looks ----------
const state = (def) => SeasonController.prototype._state.call({}, def);
const lutAt = (lut, r, g, b) => {
  const i = (g * 256 + b * 16 + r) * 4;
  return [lut[i], lut[i + 1], lut[i + 2]];
};
const hue = ([r, g, b]) => {
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b),
    d = max - min || 1;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
};

await test('every land has its own look; the outpost keeps the warm evening', () => {
  const looks = Object.values(ZONES).map((z) => z.look);
  assert.deepEqual(looks, ['amber', 'greenmarsh', 'shardfall']);
  for (const id of looks) {
    assert.ok(SEASONS[id], id + ' exists');
    assert.notEqual(SEASONS[id].sky[2], SEASONS.autumn.sky[2], id + ' has its own fog colour');
  }
  assert.equal(new Set(looks.map((id) => SEASONS[id].sky[2])).size, 3, 'three different horizons');
  assert.deepEqual(SEASONS.autumn.grade || GRADE, GRADE, 'outpost grade is the neutral one');
  assert.deepEqual(SEASONS.autumn.fog, [34, 215], 'outpost fog range as before');
});

await test('lands keep their ground, leaves and litter; only the light changes', () => {
  for (const [id, base] of [['amber', 'autumn'], ['greenmarsh', 'summer'], ['shardfall', 'winter']]) {
    for (const key of ['ground', 'leaf', 'litter', 'snow', 'water', 'burst', 'tuft', 'fallen']) {
      assert.deepEqual(SEASONS[id][key], SEASONS[base][key], `${id}.${key}`);
    }
    assert.equal(SEASONS[id].fog, null, `${id}: the fog range stays ZONES.fog`);
  }
});

await test('flat grade has the layout FpsEngine.setGrade reads', () => {
  for (const id of ['autumn', 'amber', 'greenmarsh', 'shardfall']) {
    const s = state(SEASONS[id]);
    assert.equal(s.grade.length, GRADE_LEN, id);
    assert.ok(s.grade.every(Number.isFinite), id);
    assert.equal(s.snowCol.length, 3);
    assert.equal(s.water.length, 3);
  }
  const n = state(SEASONS.autumn).grade;
  assert.deepEqual([n[0], n[1], n[2], n[8], n[12], n[13]], [0.045, 0, 0.42, 1, 0, 1], 'outpost post effects unchanged');
});

await test('neutral grade writes the identity colour table', () => {
  const lut = fillGradeLut(new Uint8Array(256 * 16 * 4), state(SEASONS.autumn).grade);
  for (let b = 0; b < 16; b++)
    for (let g = 0; g < 16; g++)
      for (let r = 0; r < 16; r++) {
        const out = lutAt(lut, r, g, b);
        assert.deepEqual(out, [r, g, b].map((v) => Math.round((v / 15) * 255)), `cell ${r},${g},${b}`);
      }
});

await test('land grades: black and white stay put, greys stay ordered, hues do not turn', () => {
  for (const id of ['amber', 'greenmarsh', 'shardfall']) {
    const lut = fillGradeLut(new Uint8Array(256 * 16 * 4), state(SEASONS[id]).grade);
    const black = lutAt(lut, 0, 0, 0),
      white = lutAt(lut, 15, 15, 15);
    assert.ok(Math.max(...black) <= 12, `${id} black ${black}`);
    assert.ok(Math.min(...white) >= 240, `${id} white ${white}`);
    let last = -1;
    for (let v = 0; v < 16; v++) {
      const [r, g, b] = lutAt(lut, v, v, v),
        l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      assert.ok(l >= last, `${id}: grey ${v} darker than grey ${v - 1}`);
      last = l;
    }
    // Contrast: the darks go down and the lights go up around mid grey.
    const q1 = lutAt(lut, 4, 4, 4),
      q3 = lutAt(lut, 11, 11, 11);
    assert.ok(q1[1] < 70, `${id}: quarter grey darker (${q1})`);
    assert.ok(q3[1] > 186, `${id}: three-quarter grey lighter (${q3})`);
    // Saturated colours keep their hue within 12°: orange leaves stay orange, teal crystals teal.
    for (const c of [[13, 7, 1], [12, 3, 1], [2, 13, 12], [7, 9, 3], [6, 4, 12]]) {
      const before = hue(c.map((v) => v / 15)),
        after = hue(lutAt(lut, ...c));
      const turn = Math.min(Math.abs(before - after), 360 - Math.abs(before - after));
      assert.ok(turn < 12, `${id}: ${c} turns ${turn.toFixed(1)}°`);
    }
  }
});

await test('darker, colder lands are darker and colder than the outpost', () => {
  const lum = (hex) => {
    const n = parseInt(hex.slice(1), 16);
    return (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
  };
  const out = SEASONS.autumn;
  for (const id of ['amber', 'greenmarsh', 'shardfall']) {
    assert.ok(lum(SEASONS[id].sky[2]) < lum(out.sky[2]) - 0.1, `${id} horizon darker than the outpost's cream`);
  }
  const shard = SEASONS.shardfall;
  assert.ok(shard.ambient[2] > shard.ambient[0] + 0.1, 'Shardfall ambient is blue');
  assert.ok(shard.sun.pitch < 20, 'Shardfall sun is down to the treeline');
  assert.ok(SEASONS.greenmarsh.sun.shadow < 0.5, 'Greenmarsh overcast: soft shadows');
  assert.ok(ZONES.marsh.fog[0] <= 12 && ZONES.marsh.fog[1] < Math.min(ZONES.woods.fog[1], ZONES.shard.fog[1]), 'Greenmarsh fog is the closest');
  assert.ok(SEASONS.amber.sun.pitch < out.sun.pitch, 'Amber Woods sun lower than the outpost evening');
});

// ---------- sounds ----------
// A minimal Web Audio stand-in that records what each recipe builds and checks the automation it is given.
class Param {
  constructor(name, v = 0) {
    this.name = name;
    this.value = v;
    this.events = [];
  }
  setValueAtTime(v, t) {
    this.events.push(['set', v, t]);
  }
  exponentialRampToValueAtTime(v, t) {
    assert.ok(v > 0, `${this.name}: exponential ramp to ${v}`);
    const lastT = this.events.length ? this.events[this.events.length - 1][2] : 0;
    assert.ok(t >= lastT - 1e-9, `${this.name}: ramp goes back in time`);
    this.events.push(['exp', v, t]);
  }
  linearRampToValueAtTime(v, t) {
    this.events.push(['lin', v, t]);
  }
  setTargetAtTime(v, t) {
    this.events.push(['target', v, t]);
  }
}
class Node {
  constructor(ctx, kind) {
    this.ctx = ctx;
    this.kind = kind;
    this.out = [];
    ctx.nodes.push(this);
  }
  connect(n) {
    this.out.push(n);
    return n;
  }
}
class FakeCtx {
  constructor() {
    this.currentTime = 0;
    this.sampleRate = 8000;
    this.state = 'running';
    this.nodes = [];
    this.destination = new Node(this, 'dest');
  }
  reset() {
    this.nodes = [];
  }
  src(kind) {
    const n = new Node(this, kind);
    n.frequency = new Param(kind + '.frequency', 440);
    n.detune = new Param(kind + '.detune');
    n.start = (t = 0) => (n.t0 = t);
    n.stop = (t) => (n.t1 = t);
    return n;
  }
  createOscillator() {
    return this.src('osc');
  }
  createBufferSource() {
    const n = this.src('buffer');
    n.playbackRate = new Param('rate', 1);
    return n;
  }
  createBuffer(ch, len) {
    return { getChannelData: () => new Float32Array(len) };
  }
  createGain() {
    const n = new Node(this, 'gain');
    n.gain = new Param('gain', 1);
    return n;
  }
  createBiquadFilter() {
    const n = new Node(this, 'filter');
    n.frequency = new Param('filter.frequency', 350);
    n.Q = new Param('Q', 1);
    return n;
  }
  createStereoPanner() {
    const n = new Node(this, 'pan');
    n.pan = new Param('pan');
    return n;
  }
  createDynamicsCompressor() {
    const n = new Node(this, 'comp');
    for (const k of ['threshold', 'ratio', 'attack', 'release']) n[k] = new Param(k);
    return n;
  }
  createDelay() {
    const n = new Node(this, 'delay');
    n.delayTime = new Param('delay');
    return n;
  }
}
globalThis.window = { AudioContext: FakeCtx, addEventListener() {} };
globalThis.document = { hidden: false, addEventListener() {} };
const sfx = new AudioManager();
sfx._ctx();
const ctx = sfx.ctx;

const gameSrc = readFileSync(join(SRC, 'fps/game.js'), 'utf8');
const tableSrc = gameSrc.slice(gameSrc.indexOf('var MOB_SOUNDS'), gameSrc.indexOf('class Game'));
const { MOB_SOUNDS, mobSound } = new Function(tableSrc + '\nreturn { MOB_SOUNDS, mobSound };')();
const mp3 = new Set(readdirSync(join(REPO, 'site/demos/expedition/audio')).map((f) => f.replace(/\.mp3$/, '')));
const ids = new Set();
for (const v of Object.values(MOB_SOUNDS)) for (const id of typeof v === 'string' ? [v] : Object.values(v)) ids.add(id);
ids.add('horde');
const synthIds = [...ids].filter((id) => !mp3.has(id));

await test('every beast cue plays a sound that exists (a sample or a synth recipe)', () => {
  for (const id of synthIds) {
    ctx.reset();
    sfx._synth(id, 1, 0, 1, 0);
    const started = ctx.nodes.filter((n) => n.t0 !== undefined);
    assert.ok(started.length > 0, `${id} has no recipe`);
    const end = Math.max(...started.map((n) => n.t1));
    assert.ok(end > 0.05 && end < 2.8, `${id} lasts ${end.toFixed(2)} s`);
  }
  console.log(`       ${synthIds.length} synthesised: ${synthIds.join(' ')}`);
});

await test('beast sounds are low: their oscillators start under 450 Hz (the whine and the crystal ones excepted)', () => {
  const bright = /^(kamikaze_whine|shatter_|pain_crystal|wu_blink|wu_burst)/;
  for (const id of synthIds.filter((id) => !bright.test(id))) {
    ctx.reset();
    sfx._synth(id, 1, 0, 1, 0);
    const oscs = ctx.nodes.filter((n) => n.kind === 'osc' && n.frequency.events.length);
    const loudest = Math.min(...oscs.map((n) => n.frequency.events[0][1]));
    assert.ok(loudest < 450, `${id}: lowest voice starts at ${loudest} Hz`);
  }
});

await test('cue table by size: everyone hurts and dies in its own voice, the big ones are announced and heard walking', () => {
  for (const [type, def] of Object.entries(MOBS)) {
    const mob = { type, def, alpha: false };
    if (def.speed === 0) {
      assert.equal(mobSound('pain', mob), 'pain_crystal', type);
      assert.equal(mobSound('death', mob), 'shatter_l', type);
      assert.equal(mobSound('step', mob), null, type);
      continue;
    }
    assert.ok(mobSound('pain', mob), `${type} pain`);
    if (def.boss) {
      assert.equal(mobSound('death', mob), null, `${type}: bosses die through death_boss and collapse`);
      assert.equal(mobSound('intro', mob), 'sting_boss');
      assert.equal(mobSound('step', mob), 'stomp_boss');
      continue;
    }
    const death = mobSound('death', mob);
    assert.ok(def.zone === 'shard' ? /^shatter_/.test(death) : /^death_/.test(death), `${type} death ${death}`);
    if (def.elite) {
      assert.equal(mobSound('intro', mob), 'sting_elite', type);
      assert.equal(mobSound('step', mob), 'stomp_l', type);
    } else {
      assert.equal(mobSound('step', mob), null, `${type} is too small to be heard walking`);
      assert.equal(mobSound('intro', { ...mob, alpha: true }), 'sting_elite', `${type} alpha`);
    }
    for (const atk of def.attacks) {
      const wind = mobSound('windup_' + atk.kind, mob);
      assert.ok(wind && wind.startsWith('wu_'), `${type} ${atk.kind} wind-up has its own sound (${wind})`);
    }
  }
  assert.equal(mobSound('kamikaze', { def: MOBS.shardling }), 'kamikaze_whine');
});

await test('new sound ids do not collide with a shipped sample (the sample would win)', () => {
  for (const id of ids) {
    if (/^(wu_|st_|pain_|death_|shatter_|stomp_|sting_|kamikaze_|dies_|boss_|horde)/.test(id)) {
      assert.ok(!mp3.has(id), id);
    }
  }
});

await test('the gun and hands get back the light a land takes away (none at the outpost, most in Shardfall)', () => {
  const fills = {};
  for (const id of ['autumn', 'amber', 'greenmarsh', 'shardfall']) {
    let got = null;
    SeasonController.prototype._viewFill.call({ _state: SeasonController.prototype._state, engine: { setViewFill: (i, c) => (got = [i, c.slice()]) } }, state(SEASONS[id]));
    console.log(`       ${id}: fill ${got[0].toFixed(2)} [${got[1].map((v) => v.toFixed(2))}]`);
    fills[id] = got;
  }
  assert.equal(fills.autumn[0], 0, 'outpost: no fill');
  for (const id of ['amber', 'greenmarsh', 'shardfall']) assert.ok(fills[id][0] > 0.2 && fills[id][0] <= 1.2, `${id} fill ${fills[id][0]}`);
  assert.ok(fills.shardfall[0] > fills.amber[0], 'Shardfall darkest');
  const [r, g, b] = fills.shardfall[1];
  assert.ok(Math.max(r, g, b) - Math.min(r, g, b) < 0.25, `fill stays near white in Shardfall (${fills.shardfall[1]})`);
});

await test('busy synth sounds are thinned out: a Shardling pack is two whines, not a chorus', () => {
  const now = { t: 0 };
  const thin = { synthBusy: {} };
  const free = (id) => AudioManager.prototype._synthFree.call(thin, id, now.t);
  let whines = 0;
  // 15 Shardlings each re-trigger every 1.6-2.4 s for 12 s: about 90 requests
  const asks = [];
  for (let i = 0; i < 15; i++) for (let t = Math.random() * 2; t < 12; t += 1.6 + Math.random() * 0.8) asks.push(t);
  asks.sort((a, b) => a - b);
  for (const t of asks) {
    now.t = t;
    if (free('kamikaze_whine')) whines++;
  }
  assert.ok(asks.length > 60 && whines <= 12 / 0.45 + 2, `${asks.length} asked, ${whines} played`);
  now.t = 100;
  assert.ok(free('stomp_boss') && !free('stomp_boss'), 'no two boss stomps in the same instant');
  assert.ok(free('alert') && free('alert'), 'sounds without a limit are untouched');
});

await test('stingers are heard at full strength wherever the beast is, leaning a little towards it', () => {
  const played = [];
  const fake = { lx: 0, lz: 0, lyaw: 0, play: (name, opts) => played.push([name, opts]) };
  AudioManager.prototype.cue.call(fake, 'sting_boss', 120, 0, 1.3);
  assert.equal(played[0][1].vol, 1.3);
  assert.ok(Math.abs(played[0][1].pan) > 0.1 && Math.abs(played[0][1].pan) <= 0.3, `pan ${played[0][1].pan}`);
  assert.ok(/MOB_STINGERS = new Set\(\['intro'\]\)/.test(gameSrc) && /sfx\.cue\(sound/.test(gameSrc), 'intro cues go through sfx.cue');
});

await test('big beasts step at most every STEP_GAP, and not while charging; small alphas are not heard walking', () => {
  const body = gameSrc.slice(gameSrc.indexOf('  _beastSteps() {'), gameSrc.indexOf('  _actors() {'));
  const { STEP_GAP } = new Function(tableSrc + '\nreturn { STEP_GAP };')();
  const steps = new Function('STEP_GAP', `return { ${body} };`)(STEP_GAP)._beastSteps;
  const run = (mob, secs, fps = 60, speed = 19, divisor = 3.45) => {
    const heard = [];
    const game = { time: 0, mobs: { list: [mob], cb: { sfx: (cue, m) => heard.push(game.time) } } };
    for (let f = 0; f < secs * fps; f++) {
      game.time += 1 / fps;
      mob.gait += speed / divisor / fps;
      steps.call(game);
    }
    return heard.length;
  };
  const tusker = () => ({ alive: true, def: MOBS.tusker, gait: 0, moveK: 1, air: 0, state: 'chase', maxHp: 3000 });
  const walking = run(tusker(), 2);
  assert.ok(walking <= 2 / STEP_GAP.boss + 1, `Tusker at charge pace: ${walking} stomps in 2 s`);
  const charging = run({ ...tusker(), state: 'attack', atk: { kind: 'charge' } }, 2);
  assert.equal(charging, 0, 'no stomps during the charge');
  assert.ok(run(tusker(), 2, 12) <= run(tusker(), 2, 60) + 1, 'cadence does not grow with frame rate');
  const wolf = { alive: true, def: MOBS.wolf || Object.values(MOBS).find((d) => !d.elite && !d.boss), alpha: true, maxHp: 132, gait: 0, moveK: 1, air: 0, state: 'chase' };
  assert.equal(run(wolf, 2), 0, 'an alpha wolf is not heard walking');
});

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
