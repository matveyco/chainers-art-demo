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
  assert.ok(ZONES.marsh.fog[0] < 10, 'Greenmarsh fog starts close');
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

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
