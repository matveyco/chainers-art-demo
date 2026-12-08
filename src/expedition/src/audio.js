import { audioUrl } from './core/assets.js';
var SFX_BASE_VOLUME = {
  click: 0.5,
  tick: 0.4,
  open: 0.55,
  close: 0.5,
  select: 0.5,
  error: 0.6,
  buy: 0.6,
  upgrade: 0.7,
  unlock: 0.7,
  hit: 0.42,
  crit: 0.6,
  kill: 0.55,
  armor: 0.5,
  armor_break: 0.8,
  hit_tick: 0.5,
  hit_dink: 0.7,
  hit_clank: 0.65,
  kill_thump: 0.9,
  rl_mag_out: 0.55,
  rl_mag_in: 0.7,
  rl_rack: 0.7,
  rl_bolt_back: 0.6,
  rl_bolt_fwd: 0.65,
  rl_cyl_open: 0.55,
  rl_cyl_close: 0.65,
  rl_shell_in: 0.5,
  rl_break_open: 0.6,
  rl_break_close: 0.75,
  imp_wood: 0.45,
  imp_stone: 0.45,
  imp_metal: 0.5,
  imp_ground: 0.4,
  imp_water: 0.4,
  step: 0.24,
  jump: 0.35,
  land: 0.5,
  dash: 0.6,
  slide: 0.5,
  hurt: 0.8,
  shield_break: 0.7,
  heal: 0.6,
  shot_revolver: 0.8,
  shot_nailer: 0.5,
  shot_shotgun: 0.9,
  shot_rifle: 0.9,
  shot_caster: 0.6,
  shot_launcher: 0.8,
  shot_arc: 0.45,
  reload: 0.6,
  swap: 0.5,
  dry: 0.5,
  shell: 0.3,
  melee: 0.5,
  melee_hit: 0.7,
  throw: 0.5,
  explode: 1,
  scrap: 0.4,
  shard: 0.6,
  ammo: 0.6,
  perk: 0.7,
  levelup: 0.7,
  objective: 0.7,
  beacon: 0.9,
  shrine: 0.8,
  crate: 0.7,
  chest_open: 0.8,
  win: 0.8,
  lose: 0.8,
  warn: 0.7,
  revive: 0.7,
  mate_down: 0.7,
  howl: 0.9,
  alert: 0.6,
  bite: 0.6,
  roar: 0.9,
  slam: 1,
  crash: 0.9,
  spit: 0.6,
  beam: 0.9,
  charge_up: 0.6,
  blink: 0.6,
  // Beasts (synthesised, see _synth): wind-ups, strikes, voices, steps, stingers.
  wu_bite: 0.85,
  wu_charge: 0.95,
  wu_slam: 0.9,
  wu_spit: 0.8,
  wu_beam: 0.85,
  wu_mortar: 0.9,
  wu_quill: 0.8,
  wu_leap: 0.85,
  wu_summon: 0.95,
  wu_burst: 0.7,
  wu_blink: 0.6,
  st_mortar: 0.9,
  st_quill: 0.7,
  st_leap: 0.8,
  kamikaze_whine: 0.7,
  sting_elite: 0.85,
  sting_boss: 0.9,
  pain_s: 0.55,
  pain_m: 0.65,
  pain_l: 0.8,
  pain_boss: 0.9,
  pain_shard: 0.65,
  pain_shard_l: 0.8,
  death_s: 0.7,
  death_m: 0.8,
  death_l: 0.95,
  shatter_s: 0.7,
  shatter_l: 0.8,
  dies_boss: 1,
  boss_fall: 0.85,
  stomp_l: 0.7,
  stomp_boss: 0.95,
  horde: 0.95,
};
// Share of a sound sent to the echo when it is played in the world (the land throws big things back).
var SFX_SEND = {
  explode: 0.45,
  sting_elite: 0.5,
  sting_boss: 0.6,
  wu_summon: 0.35,
  horde: 0.45,
  dies_boss: 0.4,
  boss_fall: 0.5,
  stomp_boss: 0.2,
};
var SFX_JITTER = {
  step: [0.12, 0.3],
  hit: [0.08, 0.2],
  crit: [0.05, 0.1],
  scrap: [0.1, 0.2],
  shot_nailer: [0.05, 0.12],
  shot_revolver: [0.03, 0.05],
  shot_shotgun: [0.03, 0.05],
  shell: [0.1, 0.3],
  bite: [0.1, 0.2],
  alert: [0.12, 0.2],
  kill: [0.08, 0.1],
  hit_tick: [0.06, 0.15],
  hit_dink: [0.02, 0.05],
  hit_clank: [0.06, 0.1],
  rl_shell_in: [0.06, 0.15],
  imp_wood: [0.12, 0.3],
  imp_stone: [0.12, 0.3],
  imp_metal: [0.1, 0.3],
  imp_ground: [0.12, 0.3],
  imp_water: [0.12, 0.3],
  wu_bite: [0.08, 0.15],
  wu_slam: [0.06, 0.1],
  wu_leap: [0.06, 0.1],
  wu_quill: [0.06, 0.1],
  pain_s: [0.12, 0.2],
  pain_m: [0.1, 0.2],
  pain_l: [0.08, 0.15],
  pain_boss: [0.05, 0.1],
  pain_shard: [0.1, 0.2],
  pain_shard_l: [0.08, 0.15],
  death_s: [0.1, 0.15],
  death_m: [0.08, 0.12],
  death_l: [0.06, 0.1],
  shatter_s: [0.1, 0.15],
  stomp_l: [0.1, 0.25],
  stomp_boss: [0.06, 0.2],
  kamikaze_whine: [0.08, 0.1],
};
var MAX_VOICES_PER_SOUND = 5;
// Synthesised sounds cannot be stopped once started, so the busy ones are thinned out instead: at most `max` of
// them ringing at once (each counted for `hold` seconds, about its length) and none closer than `gap` seconds to
// the last. A pack of Shardlings, a stampede or a shotgun volley into a crowd stays a sound, not a chorus.
var SYNTH_LIMIT = {
  kamikaze_whine: { max: 2, hold: 0.9, gap: 0.3 },
  stomp_l: { max: 3, hold: 0.2, gap: 0.08 },
  stomp_boss: { max: 2, hold: 0.34, gap: 0.15 },
  wu_bite: { max: 3, hold: 0.42, gap: 0.06 },
  pain_s: { max: 3, hold: 0.14, gap: 0.04 },
  pain_m: { max: 3, hold: 0.22, gap: 0.05 },
  pain_l: { max: 2, hold: 0.34, gap: 0.08 },
  pain_boss: { max: 1, hold: 0.6, gap: 0.3 },
  pain_crystal: { max: 3, hold: 0.25, gap: 0.05 },
  pain_shard: { max: 3, hold: 0.25, gap: 0.05 },
  pain_shard_l: { max: 2, hold: 0.36, gap: 0.08 },
  death_s: { max: 4, hold: 0.35, gap: 0.03 },
  shatter_s: { max: 4, hold: 0.3, gap: 0.03 },
  sting_elite: { max: 1, hold: 1.3, gap: 0.6 },
  sting_boss: { max: 1, hold: 2.3, gap: 1 },
};
// Layers under each gun's sample: a synthesised low thump [start Hz, seconds, gain], a short dry mechanical snap
// [band Hz, seconds, gain] and how much of the shot goes to the echo (the tail). Every shot is also pitched
// ±4 % at random. `heavy` drops the thump an extra fifth for double shells and full charges.
var GUN_LAYERS = {
  shot_revolver: { thump: [150, 0.16, 0.9], snap: [3200, 0.03, 0.35], tail: 0.38 },
  shot_nailer: { thump: [190, 0.07, 0.45], snap: [4200, 0.018, 0.25], tail: 0.18 },
  shot_shotgun: { thump: [105, 0.3, 1.2], snap: [1500, 0.05, 0.4], tail: 0.5 },
  shot_rifle: { thump: [120, 0.26, 1.1], snap: [3600, 0.035, 0.4], tail: 0.6 },
  shot_caster: { thump: [210, 0.1, 0.4], snap: [5200, 0.02, 0.2], tail: 0.25 },
  shot_launcher: { thump: [85, 0.3, 1.1], snap: [900, 0.06, 0.35], tail: 0.5 },
  shot_arc: { thump: [0, 0, 0], snap: [7000, 0.015, 0.12], tail: 0.1 },
};
class AudioManager {
  constructor() {
    this.ctx = null;
    this._on = true;
    this.vol = {
      sfx: 0.8,
      music: 0.45,
      ambience: 0.5,
    };
    this.files = /* @__PURE__ */ new Set();
    this.buffers = /* @__PURE__ */ new Map();
    this.loading = /* @__PURE__ */ new Map();
    this.voices = {};
    this.synthBusy = {};
    this.lx = 0;
    this.lz = 0;
    this.lyaw = 0;
    this.loops = {
      music: null,
      ambience: null,
    };
    this.want = {
      music: null,
      ambience: null,
    };
    this.musicOn = true;
    const unlock = () => {
      this._ctx();
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume();
      }
      this._sync();
    };
    if (typeof window < 'u') {
      window.addEventListener('pointerdown', unlock);
      window.addEventListener('keydown', unlock);
      document.addEventListener('visibilitychange', () => this._sync());
    }
  }
  list(names) {
    this.files = new Set(names || []);
    for (const name of ['click', 'open', 'close', 'hit', 'crit', 'kill', 'scrap', 'step', 'shot_revolver', 'reload', 'hurt']) {
      if (this.files.has(name)) {
        this._load(name);
      }
    }
    const rest = [...this.files].filter((n) => !/^(music_|amb_)/.test(n)),
      next = () => {
        const n = rest.shift();
        if (n) {
          (this.buffers.has(n) ? Promise.resolve() : this._load(n)).then(() => setTimeout(next, 30));
        }
      };
    setTimeout(next, 1500);
  }
  get on() {
    return this._on;
  }
  set on(v) {
    this._on = !!v;
    if (this.bus) {
      this.bus.sfx.gain.setTargetAtTime(this._on ? this.vol.sfx : 0, this.ctx.currentTime, 0.03);
    }
    this._sync();
  }
  setVolume(kind, v) {
    this.vol[kind] = Math.max(0, Math.min(1, v));
    if (this.bus) {
      this.bus[kind].gain.setTargetAtTime(kind === 'sfx' && !this._on ? 0 : this.vol[kind], this.ctx.currentTime, 0.05);
    }
  }
  listener(x, z, yaw) {
    this.lx = x;
    this.lz = z;
    this.lyaw = yaw;
  }
  _ctx() {
    if (this.ctx) {
      return this.ctx;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) {
      return null;
    }
    const c = (this.ctx = new AudioCtx()),
      compressor = c.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.ratio.value = 5;
    compressor.attack.value = 4e-3;
    compressor.release.value = 0.18;
    compressor.connect(c.destination);
    this.bus = {};
    for (const k of ['sfx', 'music', 'ambience']) {
      const g = c.createGain();
      g.gain.value = k === 'sfx' && !this._on ? 0 : this.vol[k];
      g.connect(compressor);
      this.bus[k] = g;
    }
    // Echo send: the tail of shots and blasts, a darkened slap-back off the land. Returns into the sfx bus.
    const echo = c.createGain(),
      delay = c.createDelay(1),
      feedback = c.createGain(),
      dark = c.createBiquadFilter(),
      wet = c.createGain();
    delay.delayTime.value = 0.12;
    feedback.gain.value = 0.34;
    dark.type = 'lowpass';
    dark.frequency.value = 1700;
    wet.gain.value = 0.55;
    echo.connect(delay);
    delay.connect(dark);
    dark.connect(feedback);
    feedback.connect(delay);
    dark.connect(wet);
    wet.connect(this.bus.sfx);
    this.bus.echo = echo;
    return c;
  }
  _load(name) {
    if (this.buffers.has(name)) {
      return Promise.resolve(this.buffers.get(name));
    }
    if (this.loading.has(name)) {
      return this.loading.get(name);
    }
    const p = fetch(audioUrl(name))
      .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(res.status)))
      .then(
        (data) =>
          new Promise((ok, bad) => {
            const ctx = this._ctx();
            if (ctx) {
              ctx.decodeAudioData(data, ok, bad);
            } else {
              bad('no audio');
            }
          }),
      )
      .then((buf) => {
        this.buffers.set(name, buf);
        return buf;
      })
      .catch(() => {
        this.files.delete(name);
        return null;
      });
    this.loading.set(name, p);
    return p;
  }
  play(name, opts = {}) {
    if (!this._on) {
      return;
    }
    const c = this._ctx();
    if (!c || c.state !== 'running') {
      return;
    }
    const vol = (SFX_BASE_VOLUME[name] ?? 0.8) * (opts.vol ?? 1);
    if (vol < 0.02) {
      return;
    }
    const vary = opts.exact ? null : SFX_JITTER[name],
      rate = (opts.rate || 1) * (vary ? 1 + (Math.random() * 2 - 1) * vary[0] : 1),
      gain = vol * (vary ? 1 - Math.random() * vary[1] : 1),
      send = opts.send ?? SFX_SEND[name] ?? 0;
    if (!this.files.has(name) || !this.buffers.get(name)) {
      if (this.files.has(name)) {
        this._load(name);
      }
      if (this._synthFree(name, c.currentTime)) {
        this._synth(name, gain, opts.pan || 0, rate, send);
      }
      return;
    }
    const buf = this.buffers.get(name);
    const list = this.voices[name] || (this.voices[name] = []);
    if (list.length >= MAX_VOICES_PER_SOUND) {
      const old = list.shift();
      try {
        old.stop();
      } catch {}
    }
    const src = c.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = c.createGain();
    g.gain.value = gain;
    let out = g;
    if (opts.pan && c.createStereoPanner) {
      const panner = c.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, opts.pan));
      g.connect(panner);
      out = panner;
    }
    src.connect(g);
    out.connect(this.bus.sfx);
    if (send > 0) {
      const tail = c.createGain();
      tail.gain.value = send;
      out.connect(tail);
      tail.connect(this.bus.echo);
    }
    src.onended = () => {
      const i = list.indexOf(src);
      if (i >= 0) {
        list.splice(i, 1);
      }
    };
    src.start();
    list.push(src);
  }
  // Whether a synthesised `name` may start now (SYNTH_LIMIT); books it if so.
  _synthFree(name, now) {
    const limit = SYNTH_LIMIT[name];
    if (!limit) {
      return true;
    }
    const busy = this.synthBusy[name] || (this.synthBusy[name] = { ends: [], last: -1e9 });
    busy.ends = busy.ends.filter((t) => t > now);
    if (busy.ends.length >= limit.max || now - busy.last < limit.gap) {
      return false;
    }
    busy.ends.push(now + limit.hold);
    busy.last = now;
    return true;
  }
  // A musical cue tied to something in the world (an elite's or a boss's stinger): full strength at any distance,
  // leaning only a little towards where it came from.
  cue(name, x, z, vol = 1) {
    const dx = x - this.lx,
      dz = z - this.lz,
      dist = Math.hypot(dx, dz),
      pan = dist < 1 ? 0 : ((dx * Math.cos(this.lyaw) - dz * Math.sin(this.lyaw)) / dist) * 0.3;
    this.play(name, {
      vol: vol,
      pan: pan,
      send: SFX_SEND[name] || 0,
    });
  }
  at(name, x, z, vol = 1, radius = 70) {
    const dx = x - this.lx,
      dz = z - this.lz,
      dist = Math.hypot(dx, dz);
    if (dist > radius) {
      return;
    }
    const falloff = Math.pow(1 - dist / radius, 1.6),
      pan = dist < 1 ? 0 : ((dx * Math.cos(this.lyaw) - dz * Math.sin(this.lyaw)) / dist) * 0.85;
    this.play(name, {
      vol: vol * falloff,
      pan: pan,
      send: SFX_SEND[name] || 0,
    });
  }
  // A player gunshot in layers: the gun's sample pitched ±4 %, a low thump that falls in pitch, a dry mechanical
  // snap, and an echo send for the tail. `heavy` (> 1) for both barrels or a full charge.
  gunshot(name, opts = {}) {
    const c = this._ctx();
    if (!this._on || !c || c.state !== 'running') {
      return;
    }
    const layers = GUN_LAYERS[name] || { thump: [140, 0.15, 0.8], snap: [3000, 0.03, 0.3], tail: 0.3 },
      vol = opts.vol ?? 1,
      heavy = opts.heavy || 1,
      rate = 1 + (Math.random() * 2 - 1) * 0.04,
      base = (SFX_BASE_VOLUME[name] ?? 0.8) * vol * 0.8;
    this.play(name, { vol: vol * Math.min(1.25, heavy), rate: rate, send: layers.tail, exact: true });
    const [freq, dur, gain] = layers.thump;
    if (gain > 0) {
      this._tone((freq * rate) / Math.sqrt(heavy), dur * Math.sqrt(heavy), 'sine', gain * base * Math.min(1.4, heavy), 0, 0.32, 0, layers.tail * 0.5);
    }
    const [band, snapDur, snapGain] = layers.snap;
    this._band(snapDur, snapGain * base, band * rate, 1.4, 0, 0, 0);
  }
  // The arc's continuous hum while the beam is on. Call with true every frame; it fades out by itself when the
  // calls stop (a pause, a panel), or at once with false.
  hum(on) {
    const c = this._ctx();
    if (!c) {
      return;
    }
    clearTimeout(this._humKeep);
    if (on) {
      this._humKeep = setTimeout(() => this.hum(false), 150);
    }
    if (on && !this._hum && this._on && c.state === 'running') {
      const g = c.createGain(),
        lp = c.createBiquadFilter(),
        a = c.createOscillator(),
        b = c.createOscillator(),
        wobble = c.createOscillator(),
        depth = c.createGain();
      a.type = 'sawtooth';
      a.frequency.value = 96;
      b.type = 'square';
      b.frequency.value = 193;
      wobble.frequency.value = 13;
      depth.gain.value = 500;
      lp.type = 'lowpass';
      lp.frequency.value = 1300;
      lp.Q.value = 4;
      wobble.connect(depth);
      depth.connect(lp.frequency);
      a.connect(lp);
      b.connect(lp);
      lp.connect(g);
      g.gain.value = 0;
      // bus.sfx already applies the sfx volume.
      g.gain.setTargetAtTime(0.11, c.currentTime, 0.03);
      g.connect(this.bus.sfx);
      for (const o of [a, b, wobble]) o.start();
      this._hum = { g, nodes: [a, b, wobble] };
    } else if (!on && this._hum) {
      const hum = this._hum;
      this._hum = null;
      hum.g.gain.setTargetAtTime(0, c.currentTime, 0.04);
      setTimeout(() => hum.nodes.forEach((o) => o.stop()), 300);
    }
  }
  music(name) {
    this.want.music = name;
    this._sync();
  }
  ambience(name) {
    this.want.ambience = name;
    this._sync();
  }
  _sync() {
    const c = this.ctx;
    if (c) {
      for (const kind of ['music', 'ambience']) {
        let name = this._on && !document.hidden && (kind !== 'music' || this.musicOn) ? this.want[kind] : null;
        if (name && !this.files.has(name)) {
          name = null;
        }
        const cur = this.loops[kind];
        if (cur && cur.name === name) continue;
        if (cur) {
          cur.g.gain.setTargetAtTime(0, c.currentTime, 0.5);
          const src = cur.src;
          setTimeout(() => {
            try {
              src.stop();
            } catch {}
          }, 2200);
          this.loops[kind] = null;
        }
        if (!name) continue;
        const loop = (this.loops[kind] = {
          name: name,
          g: null,
          src: null,
        });
        this._load(name).then((buf) => {
          if (!buf || this.loops[kind] !== loop) {
            return;
          }
          const src = c.createBufferSource();
          src.buffer = buf;
          src.loop = true;
          const g = c.createGain();
          g.gain.value = 0;
          g.gain.setTargetAtTime(1, c.currentTime, 0.9);
          src.connect(g);
          g.connect(this.bus[kind]);
          src.start();
          loop.g = g;
          loop.src = src;
        });
        if (!loop.g) {
          loop.g = {
            gain: {
              setTargetAtTime() {},
            },
          };
          loop.src = {
            stop() {},
          };
        }
      }
    }
  }
  _tone(freq, dur, type, gain, delay = 0, sweep = 0, pan = 0, send = 0) {
    const c = this.ctx,
      t = c.currentTime + delay,
      osc = c.createOscillator(),
      g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (sweep) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freq * sweep), t + dur);
    }
    g.gain.setValueAtTime(gain * 0.5, t);
    g.gain.exponentialRampToValueAtTime(1e-3, t + dur);
    osc.connect(g);
    this._out(g, pan, send);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }
  _noiseBuffer() {
    const c = this.ctx;
    if (!this._nb) {
      const buf = c.createBuffer(1, c.sampleRate, c.sampleRate),
        data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this._nb = buf;
    }
    return this._nb;
  }
  // A short burst of band-passed noise: clicks, clacks and snaps of metal parts.
  _band(dur, gain, freq, q = 1.5, delay = 0, pan = 0, send = 0) {
    const c = this.ctx,
      t = c.currentTime + delay,
      src = c.createBufferSource(),
      bp = c.createBiquadFilter(),
      g = c.createGain();
    src.buffer = this._noiseBuffer();
    src.loop = true;
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    bp.Q.value = q;
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(1e-3, t + dur);
    src.connect(bp);
    bp.connect(g);
    this._out(g, pan, send);
    src.start(t, Math.random());
    src.stop(t + dur + 0.02);
  }
  _noise(dur, gain, delay = 0, lowpass = 4e3, highpass = 100, pan = 0, send = 0) {
    const c = this.ctx,
      t = c.currentTime + delay;
    this._noiseBuffer();
    const src = c.createBufferSource();
    src.buffer = this._nb;
    src.loop = true;
    const lpf = c.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(lowpass, t);
    lpf.frequency.exponentialRampToValueAtTime(Math.max(120, lowpass * 0.25), t + dur);
    const hpf = c.createBiquadFilter();
    hpf.type = 'highpass';
    hpf.frequency.value = highpass;
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(1e-3, t + dur);
    src.connect(lpf);
    lpf.connect(hpf);
    hpf.connect(g);
    this._out(g, pan, send);
    src.start(t, Math.random());
    src.stop(t + dur + 0.02);
  }
  // A shaped voice for the beasts: an oscillator gliding from `freq` to `to` through a resonant low-pass (which can
  // sweep from `lp` to `lpTo`), with an attack, a hold and a decay. `am` [rate Hz, depth 0-1] is a tremolo, the
  // rasp of a growl or a snarl; `vib` [rate Hz, cents] a vibrato, the wobble of a gurgle or a call.
  _voice(o, vol, pan, rate, send) {
    const c = this.ctx,
      t = c.currentTime + (o.delay || 0),
      dur = o.dur,
      attack = Math.min(o.attack ?? 0.01, dur * 0.9),
      hold = Math.min(o.hold || 0, dur - attack - 0.01),
      peak = Math.max(1e-3, o.gain * vol),
      osc = c.createOscillator(),
      lp = c.createBiquadFilter(),
      g = c.createGain(),
      lfos = [];
    osc.type = o.type || 'sawtooth';
    osc.frequency.setValueAtTime(o.freq * rate, t);
    if (o.to && o.to !== o.freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.to * rate), t + dur);
    }
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(o.lp || 2400, t);
    if (o.lpTo) {
      lp.frequency.exponentialRampToValueAtTime(o.lpTo, t + dur);
    }
    lp.Q.value = o.q ?? 0.8;
    g.gain.setValueAtTime(1e-4, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.setValueAtTime(peak, t + attack + Math.max(0, hold));
    g.gain.exponentialRampToValueAtTime(1e-3, t + dur);
    osc.connect(lp);
    lp.connect(g);
    let out = g;
    if (o.am) {
      const trem = c.createGain(),
        lfo = c.createOscillator(),
        depth = c.createGain();
      trem.gain.value = 1 - o.am[1] / 2;
      lfo.frequency.value = o.am[0];
      depth.gain.value = o.am[1] / 2;
      lfo.connect(depth);
      depth.connect(trem.gain);
      g.connect(trem);
      out = trem;
      lfos.push(lfo);
    }
    if (o.vib) {
      const lfo = c.createOscillator(),
        depth = c.createGain();
      lfo.frequency.value = o.vib[0];
      depth.gain.value = o.vib[1];
      lfo.connect(depth);
      depth.connect(osc.detune);
      lfos.push(lfo);
    }
    this._out(out, pan, send);
    for (const n of [osc, ...lfos]) {
      n.start(t);
      n.stop(t + dur + 0.05);
    }
  }
  // Shaped noise: an attack and decay like _voice, low/high-passed or band-passed (`bp` with `q`), the low-pass
  // sweeping from `lp` to `lpTo`. Breath, rasp, rumble and debris under the voices.
  _hiss(o, vol, pan, send) {
    const c = this.ctx,
      t = c.currentTime + (o.delay || 0),
      dur = o.dur,
      attack = Math.min(o.attack ?? 0.005, dur * 0.9),
      peak = Math.max(1e-3, o.gain * vol),
      src = c.createBufferSource(),
      f = c.createBiquadFilter(),
      g = c.createGain();
    src.buffer = this._noiseBuffer();
    src.loop = true;
    if (o.bp) {
      f.type = 'bandpass';
      f.frequency.setValueAtTime(o.bp, t);
      if (o.bpTo) {
        f.frequency.exponentialRampToValueAtTime(o.bpTo, t + dur);
      }
      f.Q.value = o.q ?? 1.5;
    } else {
      f.type = 'lowpass';
      f.frequency.setValueAtTime(o.lp || 3000, t);
      if (o.lpTo) {
        f.frequency.exponentialRampToValueAtTime(o.lpTo, t + dur);
      }
    }
    src.connect(f);
    let last = f;
    if (o.hp) {
      const hp = c.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = o.hp;
      f.connect(hp);
      last = hp;
    }
    g.gain.setValueAtTime(1e-4, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(1e-3, t + dur);
    last.connect(g);
    this._out(g, pan, send);
    src.start(t, Math.random());
    src.stop(t + dur + 0.02);
  }
  _out(node, pan, send = 0) {
    let out = node;
    if (pan && this.ctx.createStereoPanner) {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = pan;
      node.connect(panner);
      out = panner;
    }
    out.connect(this.bus.sfx);
    if (send > 0 && this.bus.echo) {
      const tail = this.ctx.createGain();
      tail.gain.value = send;
      out.connect(tail);
      tail.connect(this.bus.echo);
    }
  }
  _synth(name, vol, pan, rate, send = 0) {
    const tone = (freq, dur, type, gain, delay, sweep) => this._tone(freq * rate, dur, type, gain * vol, delay, sweep, pan, send),
      noise = (dur, gain, delay, lowpass, highpass) => this._noise(dur, gain * vol, delay, lowpass, highpass, pan, send),
      band = (dur, gain, freq, q = 1.5, delay = 0) => this._band(dur, gain * vol, freq * rate, q, delay, pan, send),
      voice = (o) => this._voice(o, vol, pan, rate, send),
      hiss = (o) => this._hiss(o, vol, pan, send);
    if (name.startsWith('shot_')) {
      const gun = name.slice(5);
      if (gun === 'shotgun') {
        noise(0.32, 1.1, 0, 2600, 60);
        tone(90, 0.22, 'sine', 1.2, 0, 0.4);
      } else {
        if (gun === 'rifle') {
          noise(0.4, 1, 0, 5200, 120);
          tone(140, 0.3, 'sine', 1.1, 0, 0.3);
        } else {
          if (gun === 'nailer') {
            noise(0.07, 0.6, 0, 6e3, 900);
            tone(320, 0.05, 'square', 0.35, 0, 0.5);
          } else {
            if (gun === 'caster') {
              tone(880, 0.16, 'sawtooth', 0.5, 0, 0.3);
              tone(1320, 0.1, 'sine', 0.4, 0, 0.5);
            } else {
              if (gun === 'launcher') {
                tone(120, 0.2, 'sine', 1.1, 0, 0.5);
                noise(0.14, 0.5, 0, 900, 60);
              } else {
                if (gun === 'arc') {
                  noise(0.09, 0.4, 0, 8e3, 2500);
                  tone(180 + Math.random() * 60, 0.08, 'sawtooth', 0.3);
                } else {
                  noise(0.18, 0.9, 0, 4200, 200);
                  tone(170, 0.16, 'sine', 1, 0, 0.4);
                }
              }
            }
          }
        }
      }
      return;
    }
    switch (name) {
      // Hit confirmation: body tick, head/weak-spot "dink", armour clank, kill thump.
      case 'hit_tick':
        tone(1850, 0.028, 'triangle', 0.55);
        band(0.02, 0.35, 4200, 2);
        break;
      case 'hit_dink':
        tone(1760, 0.3, 'sine', 0.75);
        tone(2640, 0.22, 'sine', 0.45);
        tone(3520, 0.07, 'triangle', 0.25);
        band(0.015, 0.3, 6000, 2);
        break;
      case 'hit_clank':
        tone(620, 0.14, 'triangle', 0.45, 0, 0.92);
        tone(1153, 0.11, 'square', 0.16);
        tone(1697, 0.09, 'triangle', 0.3);
        band(0.05, 0.45, 2600, 3);
        break;
      case 'kill_thump':
        tone(98, 0.36, 'sine', 1.4, 0, 0.42);
        noise(0.2, 0.55, 0, 900, 40);
        tone(660, 0.05, 'triangle', 0.28, 0.015, 0.6);
        break;
      // Reload key frames.
      case 'rl_mag_out':
        band(0.05, 0.6, 1800, 2);
        tone(420, 0.04, 'square', 0.22, 0, 0.7);
        break;
      case 'rl_mag_in':
        band(0.035, 0.8, 2400, 2);
        tone(250, 0.06, 'square', 0.32, 0, 0.6);
        band(0.03, 0.6, 3300, 3, 0.04);
        break;
      case 'rl_rack':
        band(0.05, 0.7, 2000, 2);
        band(0.05, 0.85, 2900, 2.5, 0.085);
        tone(180, 0.05, 'square', 0.3, 0.085, 0.7);
        break;
      case 'rl_bolt_back':
        band(0.07, 0.6, 1500, 1.5);
        tone(300, 0.07, 'sawtooth', 0.18, 0, 0.6);
        break;
      case 'rl_bolt_fwd':
        band(0.05, 0.8, 2600, 2.5);
        tone(210, 0.05, 'square', 0.35, 0, 0.7);
        break;
      case 'rl_cyl_open':
        band(0.04, 0.55, 3000, 3);
        tone(900, 0.07, 'triangle', 0.22, 0, 1.4);
        break;
      case 'rl_cyl_close':
        band(0.05, 0.75, 2200, 2.5);
        tone(1300, 0.04, 'square', 0.25);
        band(0.03, 0.5, 3800, 3, 0.03);
        break;
      case 'rl_shell_in':
        band(0.03, 0.6, 3600, 3);
        tone(1500, 0.03, 'triangle', 0.2);
        break;
      case 'rl_break_open':
        band(0.08, 0.6, 1200, 1.5);
        tone(160, 0.1, 'square', 0.28, 0, 0.6);
        break;
      case 'rl_break_close':
        band(0.06, 0.9, 1800, 2);
        tone(120, 0.11, 'sine', 0.8, 0, 0.6);
        break;
      // Bullet impacts on the world (played in 3D).
      case 'imp_wood':
        band(0.06, 0.7, 900, 1.2);
        tone(240, 0.05, 'triangle', 0.3, 0, 0.7);
        break;
      case 'imp_stone':
        band(0.05, 0.7, 2800, 1.5);
        tone(1700, 0.03, 'square', 0.12);
        break;
      case 'imp_metal':
        tone(2310, 0.14, 'sine', 0.4);
        tone(3460, 0.1, 'sine', 0.25);
        band(0.02, 0.4, 5200, 2);
        break;
      case 'imp_ground':
        noise(0.08, 0.6, 0, 900, 60);
        break;
      case 'imp_water':
        noise(0.12, 0.45, 0, 2600, 400);
        tone(560, 0.07, 'sine', 0.22, 0, 1.8);
        break;
      case 'hit':
        tone(1500, 0.035, 'square', 0.3);
        break;
      case 'crit':
        tone(1900, 0.05, 'square', 0.4);
        tone(2500, 0.06, 'square', 0.3, 0.04);
        break;
      case 'kill':
        tone(700, 0.07, 'square', 0.4, 0, 0.5);
        noise(0.12, 0.4, 0, 1500, 150);
        break;
      case 'armor':
        tone(2200, 0.05, 'triangle', 0.5);
        noise(0.05, 0.3, 0, 7e3, 3e3);
        break;
      case 'armor_break':
        noise(0.3, 0.9, 0, 5e3, 400);
        tone(300, 0.2, 'square', 0.5, 0, 0.4);
        break;
      case 'dry':
        tone(900, 0.03, 'square', 0.3);
        break;
      case 'reload':
        noise(0.05, 0.4, 0, 3e3, 800);
        noise(0.05, 0.5, 0.35, 3500, 600);
        tone(500, 0.04, 'square', 0.2, 0.36);
        break;
      case 'swap':
        noise(0.08, 0.35, 0, 2500, 400);
        break;
      case 'step':
        noise(0.06, 0.5, 0, 700, 80);
        break;
      case 'jump':
        noise(0.08, 0.3, 0, 900, 100);
        break;
      case 'land':
        noise(0.12, 0.6, 0, 500, 50);
        tone(80, 0.1, 'sine', 0.6, 0, 0.6);
        break;
      case 'dash':
        noise(0.22, 0.6, 0, 3e3, 400);
        tone(300, 0.2, 'sine', 0.3, 0, 2.2);
        break;
      case 'slide':
        noise(0.4, 0.45, 0, 1400, 200);
        break;
      case 'hurt':
        tone(160, 0.14, 'sawtooth', 0.6, 0, 0.6);
        noise(0.1, 0.5, 0, 900, 100);
        break;
      case 'shield_break':
        tone(1200, 0.25, 'sawtooth', 0.45, 0, 0.25);
        break;
      case 'melee':
        noise(0.14, 0.5, 0, 2200, 500);
        break;
      case 'melee_hit':
        noise(0.1, 0.8, 0, 1200, 80);
        tone(110, 0.1, 'sine', 0.8, 0, 0.6);
        break;
      case 'throw':
        noise(0.16, 0.4, 0, 2400, 500);
        break;
      case 'explode':
        noise(0.7, 1.3, 0, 1800, 30);
        tone(60, 0.5, 'sine', 1.4, 0, 0.4);
        break;
      case 'scrap':
        tone(1319, 0.05, 'square', 0.22);
        tone(1760, 0.09, 'square', 0.22, 0.04);
        break;
      case 'shard':
        tone(1568, 0.1, 'sine', 0.5);
        tone(2349, 0.2, 'sine', 0.5, 0.07);
        break;
      case 'ammo':
        noise(0.05, 0.5, 0, 4e3, 1200);
        tone(600, 0.05, 'square', 0.25, 0.05);
        break;
      case 'heal':
        tone(523, 0.1, 'sine', 0.5);
        tone(784, 0.18, 'sine', 0.5, 0.08);
        break;
      case 'perk':
      case 'levelup':
        [523, 659, 784, 1047, 1319].forEach((freq, i) => tone(freq, 0.14, 'square', 0.3, i * 0.06));
        break;
      case 'objective':
        [659, 880, 1175].forEach((freq, i) => tone(freq, 0.16, 'triangle', 0.5, i * 0.09));
        break;
      case 'beacon':
        noise(0.6, 0.8, 0, 2500, 100);
        tone(220, 0.6, 'sawtooth', 0.4, 0, 2);
        break;
      case 'shrine':
        [392, 587, 784, 1175].forEach((freq, i) => tone(freq, 0.4, 'sine', 0.4, i * 0.1));
        break;
      case 'chest_open':
        noise(0.2, 0.5, 0, 1200, 100);
        [784, 988, 1175, 1568].forEach((freq, i) => tone(freq, 0.12, 'square', 0.28, 0.15 + i * 0.07));
        break;
      case 'unlock':
        tone(1e3, 0.05, 'square', 0.4);
        tone(1500, 0.12, 'square', 0.4, 0.06);
        break;
      case 'crate':
        noise(0.25, 0.8, 0, 2e3, 150);
        break;
      case 'howl':
        tone(300, 0.9, 'sawtooth', 0.35, 0, 1.6);
        tone(450, 0.7, 'sine', 0.3, 0.1, 1.3);
        break;
      case 'alert':
        tone(220, 0.22, 'sawtooth', 0.4, 0, 0.6);
        noise(0.15, 0.3, 0, 1200, 200);
        break;
      case 'bite':
        noise(0.08, 0.6, 0, 2500, 300);
        tone(200, 0.08, 'square', 0.3, 0, 0.5);
        break;
      case 'crash':
        noise(0.3, 1, 0, 900, 40);
        tone(70, 0.25, 'sine', 1, 0, 0.5);
        break;
      case 'slam':
        noise(0.5, 1.2, 0, 700, 30);
        tone(55, 0.45, 'sine', 1.3, 0, 0.5);
        break;
      case 'roar':
        tone(110, 0.8, 'sawtooth', 0.7, 0, 0.6);
        noise(0.7, 0.5, 0, 900, 80);
        break;
      case 'spit':
        noise(0.14, 0.5, 0, 2e3, 500);
        tone(400, 0.12, 'sine', 0.3, 0, 0.4);
        break;
      case 'beam':
        tone(1400, 0.4, 'sawtooth', 0.5, 0, 0.3);
        noise(0.3, 0.5, 0, 6e3, 1500);
        break;
      case 'charge_up':
        tone(200, 0.7, 'sawtooth', 0.3, 0, 3);
        break;
      case 'blink':
        tone(1800, 0.12, 'sine', 0.4, 0, 0.4);
        break;
      case 'revive':
        [392, 523, 659, 784].forEach((freq, i) => tone(freq, 0.18, 'triangle', 0.5, i * 0.08));
        break;
      case 'mate_down':
        tone(330, 0.2, 'sawtooth', 0.45, 0, 0.5);
        tone(220, 0.3, 'sawtooth', 0.45, 0.16, 0.6);
        break;
      case 'win':
        [523, 523, 659, 784, 1047].forEach((freq, i) => tone(freq, i === 4 ? 0.45 : 0.12, 'square', 0.34, i * 0.12));
        break;
      case 'lose':
        [392, 349, 294, 220].forEach((freq, i) => tone(freq, 0.24, 'sawtooth', 0.26, i * 0.16));
        break;
      case 'buy':
        tone(988, 0.06, 'square', 0.3);
        tone(1319, 0.06, 'square', 0.3, 0.06);
        tone(1760, 0.14, 'square', 0.3, 0.12);
        break;
      case 'click':
        tone(620, 0.05, 'square', 0.25);
        break;
      case 'tick':
        tone(900, 0.03, 'square', 0.15);
        break;
      case 'open':
        tone(440, 0.07, 'triangle', 0.4);
        tone(660, 0.09, 'triangle', 0.4, 0.05);
        break;
      case 'close':
        tone(520, 0.06, 'triangle', 0.3);
        tone(390, 0.08, 'triangle', 0.3, 0.04);
        break;
      case 'error':
        tone(180, 0.12, 'sawtooth', 0.3);
        tone(140, 0.16, 'sawtooth', 0.3, 0.09);
        break;
      case 'warn':
        tone(440, 0.12, 'square', 0.35);
        tone(440, 0.12, 'square', 0.35, 0.18);
        break;
      // ---- Beasts. Low, rough and short: chest and throat under 250 Hz, noise for breath and grit, nothing tuned
      // to a melody. Every attack has its own wind-up voice, heard where the beast stands (game.js MOB_SOUNDS).
      // Bite: a wet snarl, a rasping growl that rises into the lunge.
      case 'wu_bite':
        voice({ freq: 84, to: 96, dur: 0.42, gain: 0.9, attack: 0.04, lp: 650, lpTo: 900, q: 3, am: [31, 0.85] });
        voice({ freq: 168, to: 190, dur: 0.36, type: 'square', gain: 0.16, attack: 0.05, lp: 1100, am: [31, 0.9] });
        hiss({ dur: 0.36, gain: 0.3, attack: 0.05, bp: 1300, q: 1.2 });
        tone(52, 0.18, 'sine', 0.7, 0, 0.8);
        break;
      // Charge: two heavy stomps (the beast digs in) under a roar that builds.
      case 'wu_charge':
        tone(54, 0.22, 'sine', 1.1, 0, 0.55);
        noise(0.12, 0.6, 0, 380, 30);
        tone(48, 0.24, 'sine', 1.1, 0.26, 0.55);
        noise(0.12, 0.6, 0.26, 380, 30);
        voice({ freq: 58, to: 98, dur: 0.9, gain: 0.5, attack: 0.65, lp: 450, lpTo: 1500, q: 2, am: [22, 0.5] });
        hiss({ dur: 0.85, gain: 0.22, attack: 0.6, lp: 600, lpTo: 2000, hp: 150 });
        break;
      // Slam: a short chest grunt as the forelegs come up.
      case 'wu_slam':
        voice({ freq: 112, to: 64, dur: 0.34, gain: 0.6, attack: 0.02, lp: 650, lpTo: 300, q: 2.5, am: [18, 0.35] });
        hiss({ dur: 0.2, gain: 0.25, lp: 900, hp: 120 });
        tone(46, 0.3, 'sine', 0.8, 0.02, 0.7);
        break;
      // Spit: a gurgle in the throat, bubbling as the glob comes up.
      case 'wu_spit':
        voice({ freq: 150, to: 112, dur: 0.46, type: 'triangle', gain: 0.45, attack: 0.03, lp: 900, vib: [19, 700] });
        voice({ freq: 300, to: 250, dur: 0.36, type: 'sine', gain: 0.14, attack: 0.05, vib: [23, 900] });
        hiss({ dur: 0.42, gain: 0.18, attack: 0.08, bp: 1100, q: 4 });
        break;
      // Beam: a hum that climbs and opens up, with a crystal edge at the top.
      case 'wu_beam':
        tone(58, 0.16, 'sine', 0.8, 0, 0.7);
        voice({ freq: 70, to: 240, dur: 1.0, gain: 0.4, attack: 0.78, lp: 400, lpTo: 2600, q: 6 });
        voice({ freq: 45, to: 62, dur: 1.0, type: 'sine', gain: 0.6, attack: 0.6 });
        voice({ freq: 1180, to: 1900, dur: 0.6, delay: 0.45, type: 'sine', gain: 0.06, attack: 0.4, vib: [11, 40] });
        break;
      // Mortar: the sac swells (a rising hollow breath), then a deep thump as it seats.
      case 'wu_mortar':
        voice({ freq: 58, to: 96, dur: 0.55, type: 'sine', gain: 0.7, attack: 0.4 });
        hiss({ dur: 0.5, gain: 0.2, attack: 0.35, lp: 300, lpTo: 700, hp: 60 });
        tone(42, 0.35, 'sine', 1.2, 0.52, 0.6);
        break;
      // Quills: a dry rattle as they stand up, over a low hiss.
      case 'wu_quill':
        for (let i = 0; i < 14; i++) {
          band(0.025, 0.45 * (0.6 + Math.random() * 0.4), 2400 + Math.random() * 1600, 4, i * 0.03 + Math.random() * 0.01);
        }
        tone(92, 0.4, 'sine', 0.35, 0, 0.8);
        hiss({ dur: 0.45, gain: 0.12, attack: 0.1, bp: 3000, q: 1 });
        break;
      // Leap: a deep double croak from the throat sac.
      case 'wu_leap':
        voice({ freq: 80, to: 72, dur: 0.17, type: 'square', gain: 0.42, attack: 0.015, lp: 520, q: 5, am: [45, 0.9] });
        voice({ freq: 66, to: 58, dur: 0.24, delay: 0.21, type: 'square', gain: 0.45, attack: 0.015, lp: 480, q: 5, am: [40, 0.9] });
        tone(40, 0.3, 'sine', 0.6, 0.21, 0.8);
        break;
      // Summon: a long low call, a horn in the chest, answered from the woods.
      case 'wu_summon':
        voice({ freq: 98, to: 88, dur: 1.3, gain: 0.26, attack: 0.25, hold: 0.55, lp: 700, lpTo: 1100, q: 2, vib: [5, 25] });
        voice({ freq: 49, to: 44, dur: 1.3, type: 'sine', gain: 0.3, attack: 0.3 });
        voice({ freq: 147, to: 131, dur: 1.1, gain: 0.09, attack: 0.3, lp: 900, vib: [5.5, 30] });
        break;
      // Burst (a Shardling about to blow): crystal crackling over a rising tone.
      case 'wu_burst':
        for (let i = 0; i < 8; i++) {
          band(0.02, 0.4, 3000 + Math.random() * 3000, 6, i * 0.06 + Math.random() * 0.03);
        }
        voice({ freq: 300, to: 900, dur: 0.6, type: 'triangle', gain: 0.18, attack: 0.5, lp: 3000 });
        tone(60, 0.5, 'sine', 0.5, 0, 1.4);
        break;
      // Blink: the air folds in before the jump.
      case 'wu_blink':
        voice({ freq: 900, to: 300, dur: 0.4, type: 'sine', gain: 0.15, attack: 0.3, vib: [13, 60] });
        hiss({ dur: 0.35, gain: 0.15, attack: 0.3, bp: 4000, bpTo: 1500, q: 3 });
        break;
      // Strikes that had none of their own.
      case 'st_mortar':
        tone(76, 0.3, 'sine', 1.2, 0, 0.45);
        band(0.08, 0.55, 320, 1.4);
        hiss({ dur: 0.35, gain: 0.25, attack: 0.04, bp: 700, bpTo: 2200, q: 1 });
        break;
      case 'st_quill':
        for (let i = 0; i < 5; i++) {
          hiss({ dur: 0.12, gain: 0.3, delay: i * 0.03, bp: 1800 + i * 400, bpTo: 900, q: 2 });
        }
        tone(110, 0.12, 'sine', 0.4, 0, 0.6);
        break;
      case 'st_leap':
        voice({ freq: 120, to: 85, dur: 0.22, gain: 0.45, attack: 0.02, lp: 700, q: 2, am: [24, 0.4] });
        hiss({ dur: 0.32, gain: 0.35, attack: 0.03, lp: 1400, lpTo: 400, hp: 120 });
        break;
      // A Shardling running in: a thin crystal whine that climbs, heard before it is seen.
      case 'kamikaze_whine':
        voice({ freq: 420, to: 1300, dur: 0.9, gain: 0.16, attack: 0.6, lp: 1400, lpTo: 3800, q: 5, vib: [14, 35] });
        voice({ freq: 840, to: 2600, dur: 0.85, type: 'sine', gain: 0.07, attack: 0.6 });
        hiss({ dur: 0.8, gain: 0.09, attack: 0.6, bp: 5000, q: 2 });
        break;
      // An elite or an alpha has seen you: one heavy low hit, a detuned brass fifth that closes down, a ring.
      case 'sting_elite':
        voice({ freq: 55, to: 50, dur: 1.3, gain: 0.55, attack: 0.015, lp: 1400, lpTo: 220, q: 1.5 });
        voice({ freq: 82.4, to: 75, dur: 1.2, gain: 0.38, attack: 0.015, lp: 1200, lpTo: 200 });
        tone(40, 0.7, 'sine', 1.4, 0, 0.6);
        noise(0.4, 0.8, 0, 1600, 40);
        band(0.6, 0.2, 1250, 8);
        break;
      // A boss: two hits, da-DUM, the second one huge, with a long dark chord and a metal ring.
      case 'sting_boss':
        tone(46, 0.5, 'sine', 1.2, 0, 0.6);
        noise(0.25, 0.6, 0, 900, 40);
        voice({ freq: 41, to: 36, dur: 2.0, delay: 0.32, gain: 0.42, attack: 0.015, lp: 1100, lpTo: 160 });
        voice({ freq: 61.7, to: 55, dur: 1.9, delay: 0.32, gain: 0.32, attack: 0.015, lp: 1000, lpTo: 150 });
        voice({ freq: 82.4, to: 74, dur: 1.6, delay: 0.32, gain: 0.2, attack: 0.015, lp: 900, lpTo: 150 });
        tone(36, 1.2, 'sine', 1.2, 0.32, 0.7);
        noise(0.6, 0.9, 0.32, 1400, 30);
        band(1.4, 0.18, 980, 9, 0.32);
        band(1.2, 0.12, 1470, 9, 0.32);
        break;
      // Pain, by size: a rasping bark, a grunt, a groan, a bellow; crystal beasts crack.
      case 'pain_s':
        voice({ freq: 420, to: 250, dur: 0.14, gain: 0.35, attack: 0.01, lp: 1800, q: 2 });
        hiss({ dur: 0.1, gain: 0.25, bp: 1400, q: 1.5 });
        break;
      case 'pain_m':
        voice({ freq: 170, to: 112, dur: 0.22, gain: 0.5, attack: 0.012, lp: 1000, q: 2, am: [26, 0.4] });
        tone(70, 0.16, 'sine', 0.6, 0, 0.7);
        hiss({ dur: 0.14, gain: 0.22, bp: 800, q: 1.2 });
        break;
      case 'pain_l':
        voice({ freq: 120, to: 78, dur: 0.34, gain: 0.55, attack: 0.02, lp: 800, q: 2.5, am: [20, 0.45] });
        tone(55, 0.25, 'sine', 0.7, 0, 0.7);
        hiss({ dur: 0.2, gain: 0.25, bp: 500, q: 1.2 });
        break;
      case 'pain_boss':
        voice({ freq: 78, to: 55, dur: 0.6, gain: 0.6, attack: 0.03, lp: 700, lpTo: 350, q: 2, am: [16, 0.4] });
        voice({ freq: 117, to: 82, dur: 0.5, gain: 0.28, attack: 0.03, lp: 800, am: [16, 0.5] });
        tone(40, 0.4, 'sine', 0.9, 0, 0.7);
        break;
      case 'pain_crystal':
        band(0.25, 0.3, 2400, 12);
        band(0.2, 0.2, 3600, 12, 0.01);
        voice({ freq: 160, to: 110, dur: 0.2, type: 'square', gain: 0.2, lp: 700 });
        hiss({ dur: 0.12, gain: 0.2, bp: 5000, q: 2 });
        break;
      // A living crystal beast hurt: the crack of pain_crystal over a grunt (mid) or a groan (big).
      case 'pain_shard':
        band(0.18, 0.22, 2600, 12);
        band(0.14, 0.14, 3900, 12, 0.01);
        voice({ freq: 160, to: 108, dur: 0.22, gain: 0.45, attack: 0.012, lp: 950, q: 2, am: [26, 0.4] });
        tone(68, 0.16, 'sine', 0.55, 0, 0.7);
        hiss({ dur: 0.1, gain: 0.15, bp: 4800, q: 2 });
        break;
      case 'pain_shard_l':
        band(0.26, 0.24, 2100, 12);
        band(0.2, 0.16, 3300, 12, 0.015);
        voice({ freq: 112, to: 74, dur: 0.36, gain: 0.52, attack: 0.02, lp: 760, q: 2.5, am: [20, 0.45] });
        tone(52, 0.25, 'sine', 0.7, 0, 0.7);
        hiss({ dur: 0.14, gain: 0.18, bp: 4200, q: 2 });
        break;
      // Death, by size: the voice falls away and the body hits the ground; crystal beasts shatter.
      case 'death_s':
        voice({ freq: 300, to: 120, dur: 0.35, gain: 0.4, attack: 0.01, lp: 1200, lpTo: 400, q: 2 });
        tone(70, 0.2, 'sine', 0.8, 0.05, 0.6);
        noise(0.15, 0.4, 0.05, 600, 60);
        break;
      case 'death_m':
        voice({ freq: 170, to: 70, dur: 0.6, gain: 0.5, attack: 0.015, lp: 900, lpTo: 300, q: 2, am: [14, 0.3] });
        tone(55, 0.3, 'sine', 1.0, 0.25, 0.6);
        noise(0.2, 0.5, 0.25, 500, 40);
        break;
      case 'death_l':
        voice({ freq: 105, to: 48, dur: 1.0, gain: 0.6, attack: 0.02, lp: 800, lpTo: 200, q: 2, am: [11, 0.35] });
        tone(42, 0.45, 'sine', 1.3, 0.5, 0.6);
        noise(0.35, 0.7, 0.5, 450, 30);
        break;
      case 'shatter_s':
        for (let i = 0; i < 6; i++) {
          band(0.12 + Math.random() * 0.2, 0.35, 2500 + Math.random() * 3500, 10, Math.random() * 0.08);
        }
        noise(0.15, 0.5, 0, 7000, 1500);
        tone(65, 0.18, 'sine', 0.6, 0, 0.6);
        break;
      case 'shatter_l':
        for (let i = 0; i < 12; i++) {
          band(0.2 + Math.random() * 0.4, 0.3, 1600 + Math.random() * 4400, 12, Math.random() * 0.16);
        }
        noise(0.3, 0.7, 0, 6000, 900);
        tone(48, 0.4, 'sine', 1.1, 0, 0.6);
        noise(0.3, 0.5, 0.12, 500, 40);
        break;
      // A boss buckles (2.4 s): a long falling bellow over a rumble; then it hits the ground.
      case 'dies_boss':
        voice({ freq: 90, to: 38, dur: 2.4, gain: 0.6, attack: 0.05, hold: 0.4, lp: 900, lpTo: 160, q: 2, am: [9, 0.4] });
        voice({ freq: 135, to: 57, dur: 2.0, gain: 0.28, attack: 0.05, lp: 900, lpTo: 200, am: [9, 0.5] });
        hiss({ dur: 2.2, gain: 0.3, attack: 0.4, lp: 300, hp: 30 });
        break;
      case 'boss_fall':
        tone(38, 0.9, 'sine', 1.6, 0, 0.6);
        noise(1.0, 1.2, 0, 800, 25);
        band(0.5, 0.2, 180, 1);
        tone(44, 0.4, 'sine', 0.9, 0.28, 0.6);
        noise(0.3, 0.5, 0.28, 400, 30);
        break;
      // Footfalls of the big ones: felt more than heard.
      case 'stomp_l':
        tone(62, 0.2, 'sine', 0.9, 0, 0.55);
        noise(0.1, 0.45, 0, 320, 30);
        break;
      case 'stomp_boss':
        tone(44, 0.34, 'sine', 1.3, 0, 0.55);
        noise(0.18, 0.7, 0, 260, 25);
        band(0.12, 0.12, 900, 1.5, 0.02);
        break;
      // The beacon's hold-out: a wave is coming. Three war-drum hits, the last one accented, and a low horn.
      case 'horde':
        [0, 0.22, 0.5].forEach((d, i) => {
          const k = i === 2 ? 1.3 : 1;
          tone(68, 0.35, 'sine', 1.1 * k, d, 0.6);
          noise(0.08, 0.6 * k, d, 1200, 60);
          band(0.15, 0.3 * k, 180, 1.5, d);
        });
        voice({ freq: 73.4, to: 69, dur: 1.2, delay: 0.5, gain: 0.4, attack: 0.3, lp: 500, lpTo: 1100, q: 1.5, vib: [5, 20] });
        voice({ freq: 110, to: 104, dur: 1.1, delay: 0.5, gain: 0.18, attack: 0.3, lp: 700, vib: [5, 22] });
        break;
      default:
        break;
    }
  }
}
export { AudioManager };
