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
};
var MAX_VOICES_PER_SOUND = 5;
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
      send = opts.send || 0;
    if (!this.files.has(name)) {
      this._synth(name, gain, opts.pan || 0, rate, send);
      return;
    }
    const buf = this.buffers.get(name);
    if (!buf) {
      this._load(name);
      this._synth(name, gain, opts.pan || 0, rate, send);
      return;
    }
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
      send: name === 'explode' ? 0.45 : 0,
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
      band = (dur, gain, freq, q = 1.5, delay = 0) => this._band(dur, gain * vol, freq * rate, q, delay, pan, send);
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
      default:
        break;
    }
  }
}
export { AudioManager };
