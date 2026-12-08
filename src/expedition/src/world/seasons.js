import { pc, ent } from './engine.js';
import { SNOW, GRADE, WEATHER_KINDS, DEFAULT_SEASON, SEASONS } from '../data/seasons.js';
var DUR = 2.8;
var SEAM = 0.2;
var FAMILIES = ['russet', 'orange', 'gold', 'green'];
var hexToRgb01 = (hex) => {
  const c = new pc.Color().fromString(hex);
  return [c.r, c.g, c.b];
};
var lin = (hex) => hexToRgb01(hex).map((v) => Math.pow(v, 2.2));
var lerp2 = (a, b, k) => a + (b - a) * k;
var mixN = (a, b, k) => a.map((v, i) => lerp2(v, b[i], k));
var smooth = (x) => {
  x = Math.min(1, Math.max(0, x));
  return x * x * (3 - 2 * x);
};
var windNow = (engine) => {
  const s = engine.seasons,
    t = engine.time;
  return (s ? s.def.wind : 1) * (0.8 + 0.3 * Math.sin(t * 0.37) + 0.14 * Math.sin(t * 1.21 + 1.3));
};
var ALBEDO = `
	dAlbedo = material_diffuse.rgb;
	#ifdef STD_DIFFUSE_TEXTURE
		dAlbedo *= {STD_DIFFUSE_TEXTURE_DECODE}(texture2DBias({STD_DIFFUSE_TEXTURE_NAME}, {STD_DIFFUSE_TEXTURE_UV}, {STD_TEXTURE_BIAS})).{STD_DIFFUSE_TEXTURE_CHANNEL};
	#endif
`;
var LEAF_DIFFUSE = `
uniform vec3 material_diffuse;
uniform float uLeafK;
uniform float uLeafGlow;
uniform float uLeafSnow;
uniform vec3 uSnowCol;
uniform vec3 uSnowShade;
uniform vec3 uLeafShade;
uniform vec3 uLeafR0; uniform vec3 uLeafR1;
uniform vec3 uLeafO0; uniform vec3 uLeafO1;
uniform vec3 uLeafB0; uniform vec3 uLeafB1;
uniform vec3 uLeafG0; uniform vec3 uLeafG1;
float sLeafTone = 0.0;      // 0 shade .. 1 the lightest cards of a crown
float sLeafSnow = 0.0;      // 1 where this card carries snow
// baked autumn colour -> this season's colour. Family by green/red ratio, tone by brightness.
vec3 seasonLeaf(vec3 c) {
	float v = max(c.r, max(c.g, c.b));
	float q = c.g / max(c.r, 0.0001);
	float wG = smoothstep(0.80, 1.00, q);
	float wB = smoothstep(0.42, 0.54, q) * (1.0 - wG);
	float wR = 1.0 - smoothstep(0.18, 0.23, q);
	float wO = max(0.0, 1.0 - wG - wB - wR);
	float vRef = wR * 0.69 + wO * 0.74 + wB * 0.87 + wG * 0.32;
	float t = clamp(v / vRef, 0.0, 1.12);
	sLeafTone = t;
	vec3 mid = wR * uLeafR0 + wO * uLeafO0 + wB * uLeafB0 + wG * uLeafG0;
	vec3 top = wR * uLeafR1 + wO * uLeafO1 + wB * uLeafB1 + wG * uLeafG1;
	vec3 ramp = t < 0.55 ? mix(uLeafShade, mid, t / 0.55) : mix(mid, top, (t - 0.55) / 0.45);
	return mix(c, ramp, uLeafK);
}
void getAlbedo() {${ALBEDO}
	#ifdef STD_DIFFUSE_VERTEX
		dAlbedo *= saturate(vVertexColor.{STD_DIFFUSE_VERTEX_CHANNEL});
	#endif
	dAlbedo = seasonLeaf(dAlbedo);
	sLeafSnow = 0.0;
	#ifdef LIT_NEEDS_NORMAL
	if (uLeafSnow > 0.002) {
		// every leaf normal leans skyward; only the middle of a crown points straight up, so "up" picks the
		// cap of each tree. A card's own tone (lighter towards the top and the tip) breaks the edge into leaves.
		float up = smoothstep(0.82, 0.98, dVertexNormalW.y);
		float tone = smoothstep(0.5, 1.0, sLeafTone);
		sLeafSnow = step(1.0 - uLeafSnow, up * 0.7 + tone * 0.3);
		dAlbedo = mix(dAlbedo, mix(uSnowShade, uSnowCol, tone), sLeafSnow);
	}
	#endif
}
`;
var LEAF_EMISSIVE = `
#ifndef MESH_COLOR
	uniform vec3 material_emissive;
#endif
uniform float material_emissiveIntensity;
void getEmission() {
	#ifdef MESH_COLOR
		dEmission = mesh_color.rgb;
	#else
		dEmission = material_emissive;
	#endif
	#ifdef STD_EMISSIVE_TEXTURE
	dEmission *= {STD_EMISSIVE_TEXTURE_DECODE}(texture2DBias({STD_EMISSIVE_TEXTURE_NAME}, {STD_EMISSIVE_TEXTURE_UV}, {STD_TEXTURE_BIAS})).{STD_EMISSIVE_TEXTURE_CHANNEL};
	#endif
	#ifdef STD_EMISSIVE_VERTEX
	dEmission *= saturate(vVertexColor.{STD_EMISSIVE_VERTEX_CHANNEL});
	#endif
	dEmission = seasonLeaf(dEmission) * material_emissiveIntensity * mix(1.0, uLeafGlow, uLeafK) * (1.0 - sLeafSnow);
}
`;
var LEAF_GLOSS = `
#ifdef STD_GLOSS_CONSTANT
uniform float material_gloss;
#endif
uniform float uLeafMatte;
void getGlossiness() {
	dGlossiness = 1.0;
	#ifdef STD_GLOSS_CONSTANT
	dGlossiness *= material_gloss;
	#endif
	#ifdef STD_GLOSS_TEXTURE
	dGlossiness *= texture2DBias({STD_GLOSS_TEXTURE_NAME}, {STD_GLOSS_TEXTURE_UV}, {STD_TEXTURE_BIAS}).{STD_GLOSS_TEXTURE_CHANNEL};
	#endif
	#ifdef STD_GLOSS_VERTEX
	dGlossiness *= saturate(vVertexColor.{STD_GLOSS_VERTEX_CHANNEL});
	#endif
	#ifdef STD_GLOSS_INVERT
	dGlossiness = 1.0 - dGlossiness;
	#endif
	dGlossiness = mix(dGlossiness, min(dGlossiness, 0.25), uLeafMatte);
	dGlossiness += 0.0000001;
}
`;
var SNOW_DIFFUSE = `
uniform vec3 material_diffuse;
uniform float uSnow;
uniform vec3 uSnowCol;
uniform vec3 uSnowShade;
uniform vec3 uSnowEye;
uniform float uViewModel;
float seasonHash(vec3 p) {
	p = fract(p * vec3(0.1031, 0.1030, 0.0973));
	p += dot(p, p.yxz + 33.33);
	return fract((p.x + p.y) * p.z);
}
// soft blobs about a metre wide: where the snow lies thick and where it has slid or blown off
float seasonDrift(vec3 p) {
	vec3 i = floor(p), f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	float a = mix(mix(seasonHash(i), seasonHash(i + vec3(1.0, 0.0, 0.0)), f.x), mix(seasonHash(i + vec3(0.0, 0.0, 1.0)), seasonHash(i + vec3(1.0, 0.0, 1.0)), f.x), f.z);
	float b = mix(mix(seasonHash(i + vec3(0.0, 1.0, 0.0)), seasonHash(i + vec3(1.0, 1.0, 0.0)), f.x), mix(seasonHash(i + vec3(0.0, 1.0, 1.0)), seasonHash(i + vec3(1.0, 1.0, 1.0)), f.x), f.z);
	return mix(a, b, f.y);
}
void getAlbedo() {${ALBEDO}
	#ifdef LIT_NEEDS_NORMAL
	if (uSnow > 0.002) {
		// 16 chunky pixels per metre, like the ground; cover thins out as the face tips over
		vec3 cell = floor(vPositionW * 16.0 + dVertexNormalW * 0.5);
		float n = seasonHash(cell);
		float drift = seasonDrift(cell / 16.0 * 1.1 + 3.7);
		// no snow on the first-person hands and gun, which share these materials: their mesh instances say
		// uViewModel = 1 (FpsEngine.toViewLayer); a small sphere round the camera catches any that do not
		float cover = uSnow * smoothstep(0.34, 0.66, dVertexNormalW.y) * (1.0 - uViewModel) * step(0.5, distance(vPositionW, uSnowEye));
		float m = step(n * 0.4 + drift * 0.6, cover * 1.25 - 0.12);
		float n2 = seasonHash(floor(vPositionW * 5.0) + 7.0);
		dAlbedo = mix(dAlbedo, mix(uSnowShade, uSnowCol, step(0.2, n2 * 0.55 + n * 0.45)), m);
	}
	#endif
	#ifdef STD_DIFFUSE_VERTEX
		dAlbedo *= saturate(vVertexColor.{STD_DIFFUSE_VERTEX_CHANNEL});
	#endif
}
`;
// The ground's water. uWaterMurk 0: the water texture times the tint (the outpost's clear blue). 1: only the
// texture's ripple brightness is kept and the tint gives the colour, so a land can have muddy water from the
// blue texture; uWaterScum > 0 adds still patches of floating scum, fixed in the world while the ripples move.
var WATER_DIFFUSE = `
uniform vec3 material_diffuse;
uniform float uWaterMurk;
uniform float uWaterScum;
uniform vec3 uWaterScumCol;
float waterHash(vec2 p) {
	vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
	q += dot(q, q.yzx + 33.33);
	return fract((q.x + q.y) * q.z);
}
float waterNoise(vec2 p) {
	vec2 i = floor(p), f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(waterHash(i), waterHash(i + vec2(1.0, 0.0)), f.x), mix(waterHash(i + vec2(0.0, 1.0)), waterHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
void getAlbedo() {
	dAlbedo = material_diffuse.rgb;
	#ifdef STD_DIFFUSE_TEXTURE
		vec3 tex = {STD_DIFFUSE_TEXTURE_DECODE}(texture2DBias({STD_DIFFUSE_TEXTURE_NAME}, {STD_DIFFUSE_TEXTURE_UV}, {STD_TEXTURE_BIAS})).{STD_DIFFUSE_TEXTURE_CHANNEL};
		float ripple = dot(tex, vec3(0.299, 0.587, 0.114));
		dAlbedo *= mix(tex, vec3(0.3 + ripple * 2.2), uWaterMurk);
	#endif
	#ifdef LIT_NEEDS_NORMAL
	if (uWaterScum > 0.002) {
		// 8 chunky pixels per metre like the ground; soft blobs a few metres wide, ragged at the edge
		vec2 cell = floor(vPositionW.xz * 8.0);
		float blob = waterNoise(vPositionW.xz * 0.32 + 5.1) * 0.75 + waterNoise(vPositionW.xz * 1.1) * 0.25;
		float m = step(1.0 - uWaterScum, blob - waterHash(cell) * 0.12);
		dAlbedo = mix(dAlbedo, uWaterScumCol * (0.85 + waterHash(cell + 11.0) * 0.3), m);
	}
	#endif
}
`;
// the island's own glow on open water (world/island.js)
var WATER_GLOW = '#2a6590';
var NO_SNOW = /^(emit|emis|exp_emit|exp_crystal|flame|lamp|eth_|plus_gold|glass)/;
var TUFT = {
  '#b8742c': 0,
  '#c98a3c': 1,
  '#a5621f': 2,
};
var RETINT = {
  '#f4a9c0': '#d79c90',
  '#fbd0dc': '#ebc7b4',
  '#fff8fa': '#f5e8d6',
  '#f4f7fc': SNOW.color,
};
class WeatherParticles {
  constructor(engine, max = 150) {
    this.engine = engine;
    this.root = ent('weather');
    engine.app.root.addChild(this.root);
    this.group = engine.app.batcher.addGroup('weather', true, 600);
    this.items = [];
    const base = engine.flatMaterial('#ffffff');
    for (let i = 0; i < max; i++) {
      const e = ent('w');
      e.addComponent('render', {
        type: 'box',
        castShadows: false,
        receiveShadows: false,
        material: base,
      });
      e.render.batchGroupId = this.group.id;
      e.enabled = false;
      this.root.addChild(e);
      this.items.push({
        e: e,
        x: 0,
        y: 0,
        z: 0,
        vy: 0,
        ph: Math.random() * 6.28,
        s: 0.1,
        spin: 0,
        rot: Math.random() * 360,
        yaw: Math.random() * 360,
        flip: false,
      });
    }
    this.kind = null;
    this.cfg = null;
    this.wind = 0;
    this.R = 25;
    this.H = 15;
  }
  set(kind, wind) {
    this.wind = wind;
    if (kind === this.kind) {
      return;
    }
    this.kind = kind;
    // `alpha` (optional): the flakes are see-through, one material per colour and alpha so they vary.
    const c = (this.cfg = WEATHER_KINDS[kind] || null),
      eng = this.engine,
      mats = c
        ? c.colors.flatMap((hex) =>
            (c.alpha || [void 0]).map((opacity) =>
              eng.flatMaterial(hex, {
                emissive: hex,
                intensity: c.glow,
                ...(opacity !== void 0 ? { opacity } : {}),
              }),
            ),
          )
        : [];
    this.items.forEach((it, i) => {
      const on = !!c && i < c.count;
      if (it.e.enabled !== on) {
        it.e.enabled = on;
      }
      if (on) {
        it.e.render.material = mats[i % mats.length];
        this._spawn(it, true);
      }
    });
    eng.app.batcher.markGroupDirty(this.group.id);
  }
  _spawn(it, anywhere) {
    const c = this.cfg,
      o = this.engine.rig.cur,
      top = c.low ? 6 : this.H;
    it.x = o.x + (Math.random() * 2 - 1) * this.R;
    it.z = o.z + (Math.random() * 2 - 1) * this.R;
    it.y = o.y + (anywhere ? 0.4 + Math.random() * (top - 0.4) : top * (0.8 + Math.random() * 0.2));
    it.vy = lerp2(c.fall[0], c.fall[1], Math.random());
    it.s = lerp2(c.size[0], c.size[1], Math.random());
    it.spin = c.spin * (0.5 + Math.random());
    it.flip = Math.random() < 0.3;
    if (!c.flat && !c.low && Math.random() < 0.12) {
      it.s *= 1.3;
      it.vy *= 0.75;
    }
  }
  update(dt, t) {
    const c = this.cfg;
    if (!c) {
      return;
    }
    const o = this.engine.rig.cur,
      R = this.R,
      top = c.low ? 6 : this.H,
      wind = windNow(this.engine),
      wx = wind * 0.92,
      wz = wind * 0.38,
      cp = this.engine.camera.getPosition(),
      near = Math.max(7, this.engine.rig.curDist * 0.42);
    for (let i = 0; i < c.count; i++) {
      const it = this.items[i],
        sw = t * (1.7 + (it.ph % 1) * 0.9) + it.ph,
        rock = c.flat ? Math.sin(sw) : 0;
      it.x += (wx + Math.sin(t * 0.9 + it.ph) * c.drift + rock * Math.cos(it.ph) * c.drift * 0.9) * dt;
      it.z += (wz + Math.cos(t * 0.7 + it.ph * 1.3) * c.drift + rock * Math.sin(it.ph) * c.drift * 0.9) * dt;
      it.y -= it.vy * (c.flat ? 0.55 + 0.75 * Math.abs(Math.cos(sw)) : 1) * dt;
      if (c.low) {
        it.y += Math.sin(t * 0.6 + it.ph) * 0.35 * dt;
      }
      if (it.x - o.x > R) {
        it.x -= 2 * R;
      } else {
        if (it.x - o.x < -R) {
          it.x += 2 * R;
        }
      }
      if (it.z - o.z > R) {
        it.z -= 2 * R;
      } else {
        if (it.z - o.z < -R) {
          it.z += 2 * R;
        }
      }
      if (it.y < o.y + 0.04 || it.y > o.y + top + 1) {
        this._spawn(it, c.low);
      }
      it.e.setPosition(it.x, it.y, it.z);
      const cd = Math.hypot(it.x - cp.x, it.y - cp.y, it.z - cp.z),
        k = cd >= near ? 1 : Math.max(1e-3, (cd / near) ** 3);
      if (c.flat) {
        it.yaw += it.spin * 0.22 * dt;
        if (it.flip) {
          it.rot += it.spin * dt;
          it.e.setLocalEulerAngles(it.rot, it.yaw, rock * 30);
        } else {
          it.e.setLocalEulerAngles(Math.cos(sw * 0.8) * 22, it.yaw, rock * 58);
        }
        it.e.setLocalScale(it.s * k, it.s * 0.12 * k, it.s * 0.8 * k);
      } else if (c.low) {
        const b = Math.sin(t * 2.6 + it.ph * 3),
          s = it.s * (b > 0.35 ? 1 : b > -0.45 ? 0.62 : 0.22) * k;
        it.e.setLocalScale(s, s, s);
      } else {
        it.rot += (38 + (it.ph % 1) * 70) * dt;
        it.e.setLocalEulerAngles(it.rot, it.rot * 0.7 + it.yaw, 0);
        const s = it.s * k;
        it.e.setLocalScale(s, s, s);
      }
    }
  }
}
class SeasonController {
  constructor(engine) {
    this.engine = engine;
    this.scope = engine.app.graphicsDevice.scope;
    this.id = DEFAULT_SEASON;
    this.to = SEASONS[this.id];
    this.a = this.b = this.cur = this._state(this.to);
    this.p = 1;
    this._swapped = true;
    this._swapFns = /* @__PURE__ */ new Set();
    this._jobs = [];
    this._tuft = [];
    this._water = [];
    this._col = new pc.Color();
    this._uni = {};
    engine.onCanon = (m) => this._adopt(m);
    this.weather = new WeatherParticles(engine);
    this.weather.set(this.to.weather, this.to.wind);
    this._apply(this.cur);
    this._set('uSnowEye', [0, -1e5, 0]);
    engine.onUpdate((dt, t) => this._update(dt, t));
  }
  get def() {
    return this.to;
  }
  get turning() {
    return this.p < 1;
  }
  onSwap(fn) {
    this._swapFns.add(fn);
  }
  defer(fn) {
    this._jobs.push(fn);
  }
  set(id, instant = false) {
    const to = SEASONS[id];
    return !to || (id === this.id && !instant)
      ? false
      : ((this.id = id),
        (this.to = to),
        (this.a = this.cur),
        (this.b = this._state(to)),
        (this.p = instant ? 1 : 0),
        (this._swapped = false),
        instant && ((this.cur = this.b), this._apply(this.cur), this._swap(false)),
        true);
  }
  refresh() {
    this._apply(this.cur);
  }
  _state(d) {
    const L = d.leaf,
      G = d.grade || GRADE;
    return {
      sun: d.sun.color.slice(),
      sunI: d.sun.intensity,
      pitch: d.sun.pitch,
      yaw: d.sun.yaw ?? 215,
      shadow: d.sun.shadow,
      amb: d.ambient.slice(),
      sky: d.sky.flatMap(hexToRgb01),
      cloud: d.cloud.flatMap(hexToRgb01),
      tuft: d.tuft.flatMap(hexToRgb01),
      snow: d.snow,
      snowCol: lin(d.snowColor || SNOW.color),
      snowShade: lin(d.snowShade || SNOW.shade),
      water: hexToRgb01(d.waterTint || '#ffffff'),
      waterMurk: d.waterMurk || 0,
      // the open water's glow: the outpost's blue, or a land's sky and fog lying on it as a dull reflection
      waterGlow: hexToRgb01(d.waterGlow || WATER_GLOW),
      waterGlowI: d.waterGlowI ?? 0.16,
      waterScum: d.waterScum || 0,
      waterScumCol: lin(d.waterScumColor || '#5e6a34'),
      fog: d.fog ? d.fog.slice() : null,
      // the camera grade, flat (see FpsEngine.setGrade for the order)
      grade: [
        ...G.bloom,
        ...G.vignette,
        ...G.vignetteColor,
        G.exposure,
        ...G.tint,
        G.contrast,
        G.saturation,
        ...G.shadows,
        ...G.highlights,
      ],
      leafSnow: (L && L.snow) || 0,
      leafK: L ? 1 : 0,
      glow: L ? L.glow : 1,
      ramp: L ? [lin(L.shade), ...FAMILIES.flatMap((f) => [lin(L[f][0]), lin(L[f][1])])].flat() : null,
    };
  }
  _blend(a, b, p) {
    const e = smooth(p),
      snowK = b.snow > a.snow ? smooth((p - 0.3) / 0.7) : smooth(p / 0.6);
    return {
      sun: mixN(a.sun, b.sun, e),
      sunI: lerp2(a.sunI, b.sunI, e),
      pitch: lerp2(a.pitch, b.pitch, e),
      yaw: lerp2(a.yaw, b.yaw, e),
      shadow: lerp2(a.shadow, b.shadow, e),
      snowCol: mixN(a.snowCol, b.snowCol, e),
      snowShade: mixN(a.snowShade, b.snowShade, e),
      water: mixN(a.water, b.water, e),
      waterMurk: lerp2(a.waterMurk, b.waterMurk, e),
      waterGlow: mixN(a.waterGlow, b.waterGlow, e),
      waterGlowI: lerp2(a.waterGlowI, b.waterGlowI, e),
      waterScum: lerp2(a.waterScum, b.waterScum, e),
      waterScumCol: mixN(a.waterScumCol, b.waterScumCol, e),
      fog: a.fog && b.fog ? mixN(a.fog, b.fog, e) : b.fog,
      grade: mixN(a.grade, b.grade, e),
      amb: mixN(a.amb, b.amb, e),
      sky: mixN(a.sky, b.sky, e),
      cloud: mixN(a.cloud, b.cloud, e),
      tuft: mixN(a.tuft, b.tuft, e),
      snow: lerp2(a.snow, b.snow, snowK),
      leafSnow: lerp2(a.leafSnow, b.leafSnow, snowK),
      leafK: lerp2(a.leafK, b.leafK, e),
      glow: lerp2(a.glow, b.glow, e),
      ramp: b.ramp ? (a.ramp ? mixN(a.ramp, b.ramp, e) : b.ramp) : a.ramp,
    };
  }
  _set(name, v) {
    let u = this._uni[name];
    if (!u) {
      u = this._uni[name] = {
        id: this.scope.resolve(name),
        buf: typeof v == 'number' ? null : new Float32Array(3),
      };
    }
    if (u.buf) {
      u.buf[0] = v[0];
      u.buf[1] = v[1];
      u.buf[2] = v[2];
      u.id.setValue(u.buf);
    } else {
      u.id.setValue(v);
    }
  }
  _apply(s) {
    const eng = this.engine,
      sun = eng.sun.light;
    sun.color = this._col.set(s.sun[0], s.sun[1], s.sun[2]);
    sun.intensity = s.sunI;
    sun.shadowIntensity = s.shadow;
    eng.sun.setEulerAngles(s.pitch, s.yaw, 0);
    eng.app.scene.ambientLight.set(s.amb[0], s.amb[1], s.amb[2]);
    eng.setSky(s.sky);
    if (eng.skyline) {
      eng.skyline.tint(s.cloud);
    }
    // First-person only: the fog range and the camera grade belong to the look (Homestead's engine has neither hook).
    if ('lookFog' in eng) {
      eng.lookFog = s.fog;
    }
    if (eng.setGrade) {
      eng.setGrade(s.grade);
    }
    if (eng.setViewFill) {
      this._viewFill(s);
    }
    for (const isl of eng.islands) {
      const w = isl.mats && isl.mats.water;
      if (w) {
        w.diffuse.set(s.water[0], s.water[1], s.water[2]);
        this._waterLook(isl, s);
        w.update();
      }
    }
    this._set('uWaterMurk', s.waterMurk);
    this._set('uWaterScum', s.waterScum);
    this._set('uWaterScumCol', s.waterScumCol);
    this._set('uSnow', s.snow);
    this._set('uLeafSnow', s.leafSnow);
    this._set('uSnowCol', s.snowCol);
    this._set('uSnowShade', s.snowShade);
    this._set('uLeafK', s.ramp ? s.leafK : 0);
    this._set('uLeafMatte', s.ramp ? s.leafK : 0);
    this._set('uLeafGlow', s.glow);
    const r = s.ramp || this._zero || (this._zero = new Array(27).fill(0)),
      names = ['uLeafShade', 'uLeafR0', 'uLeafR1', 'uLeafO0', 'uLeafO1', 'uLeafB0', 'uLeafB1', 'uLeafG0', 'uLeafG1'];
    for (let i = 0; i < 9; i++) {
      this._set(names[i], [r[i * 3], r[i * 3 + 1], r[i * 3 + 2]]);
    }
    for (const [m, i] of this._tuft) {
      m.diffuse.set(s.tuft[i * 3], s.tuft[i * 3 + 1], s.tuft[i * 3 + 2]);
      m.update();
    }
  }
  // The island's water material takes the murk/scum albedo once, and the look's glow while it is not ice (the
  // island sets the ice's own glow, and its blue again whenever it re-dresses the water; _update puts it back).
  // Returns true when the material changed.
  _waterLook(isl, s) {
    const w = isl.mats.water;
    let changed = false;
    if (!w._murk) {
      w._murk = true;
      w.getShaderChunks(pc.SHADERLANGUAGE_GLSL).set('diffusePS', WATER_DIFFUSE);
      w.shaderChunksVersion = pc.CHUNKAPI_2_8 || '2.8';
      changed = true;
    }
    if (isl.frozen) {
      return changed;
    }
    const g = s.waterGlow,
      e = w.emissive;
    if (Math.abs(e.r - g[0]) > 1e-4 || Math.abs(e.g - g[1]) > 1e-4 || Math.abs(e.b - g[2]) > 1e-4 || Math.abs(w.emissiveIntensity - s.waterGlowI) > 1e-4) {
      w.emissive = new pc.Color(g[0], g[1], g[2]);
      w.emissiveIntensity = s.waterGlowI;
      changed = true;
    }
    return changed;
  }
  // The first-person gun and hands get back the light a look takes away from the outpost's evening (`autumn`):
  // the sun's and the ambient's loss in brightness, as a fill from in front tinted a quarter towards the sun.
  _viewFill(s) {
    const ref = this._fillRef || (this._fillRef = this._state(SEASONS.autumn)),
      luma = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2],
      lost = Math.max(0, luma(ref.sun) * ref.sunI - luma(s.sun) * s.sunI) * 0.7 + Math.max(0, luma(ref.amb) - luma(s.amb)) * 2.5,
      peak = Math.max(s.sun[0], s.sun[1], s.sun[2]) || 1,
      col = this._fillCol || (this._fillCol = [1, 1, 1]);
    for (let i = 0; i < 3; i++) {
      col[i] = [1, 0.95, 0.88][i] * 0.75 + (s.sun[i] / peak) * 0.25;
    }
    this.engine.setViewFill(Math.min(1.2, lost), col);
  }
  _adopt(m) {
    const n = m.name || '',
      chunks = m.getShaderChunks(pc.SHADERLANGUAGE_GLSL);
    if (n.startsWith('leafc')) {
      chunks.set('diffusePS', LEAF_DIFFUSE);
      chunks.set('emissivePS', LEAF_EMISSIVE);
      chunks.set('glossPS', LEAF_GLOSS);
    } else if (m.diffuseMap && /^water/.test(m.diffuseMap.name || '')) {
      m._liquid = m.diffuseMap;
      this._water.push(m);
      this._freeze(m);
      return;
    } else {
      if (NO_SNOW.test(n) || m.blendType !== pc.BLEND_NONE) {
        return;
      }
      {
        chunks.set('diffusePS', SNOW_DIFFUSE);
        // the world's default; the view layer's mesh instances override it with 1
        m.setParameter('uViewModel', 0);
        const hex = /^flat_(#[0-9a-f]{6})_/.exec(n);
        if (hex && hex[1] in TUFT) {
          const i = TUFT[hex[1]],
            t = this.cur.tuft;
          this._tuft.push([m, i]);
          m.diffuse.set(t[i * 3], t[i * 3 + 1], t[i * 3 + 2]);
        } else {
          if (hex && hex[1] in RETINT) {
            m.diffuse.fromString(RETINT[hex[1]]);
          }
        }
      }
    }
    m.shaderChunksVersion = pc.CHUNKAPI_2_8 || '2.8';
  }
  _freeze(m) {
    const want = (this.to.water === 'ice' ? this.engine.tex('ice') : null) || m._liquid;
    if (m.diffuseMap !== want) {
      m.diffuseMap = want;
      m.update();
    }
  }
  _swap(fade) {
    this._swapped = true;
    this.fading = fade;
    this.weather.set(this.to.weather, this.to.wind);
    for (const m of this._water) {
      this._freeze(m);
    }
    for (const fn of this._swapFns) {
      fn(fade);
    }
  }
  _update(dt, t) {
    if (this._jobs.length) {
      this._jobs.shift()();
    }
    if (this.cur.snow > 0.002) {
      const eye = this.engine.camera.getPosition();
      this._set('uSnowEye', [eye.x, eye.y, eye.z]);
    }
    if (
      this.p < 1 &&
      ((this.p = Math.min(1, this.p + dt / DUR)),
      (this.cur = this.p >= 1 ? this.b : this._blend(this.a, this.b, this.p)),
      this._apply(this.cur),
      !this._swapped && this.p >= SEAM && this._swap(true),
      this.fading)
    ) {
      const k = 1 - smooth((this.p - SEAM) / 0.62);
      for (const isl of this.engine.islands) {
        isl.setFade(k);
      }
      if (k <= 0) {
        this.fading = false;
      }
    }
    for (const isl of this.engine.islands) {
      if (isl.mats && isl.mats.water && this._waterLook(isl, this.cur)) {
        isl.mats.water.update();
      }
    }
    this.weather.update(dt, t);
  }
}
export { SeasonController };
