import { pc, walkTree } from './engine.js';
import { mulberry32, pick, clamp } from '../core/util.js';
import { asset } from '../core/assets.js';
var GAIT2 = {
  walk: {
    stride: 0.95,
    min: 0.7,
    max: 2,
  },
  run: {
    stride: 1.8,
    min: 1,
    max: 2.9,
  },
  carry: {
    stride: 0.84,
    min: 0.7,
    max: 2.1,
  },
};
var RUN_ABOVE = 1.75;
var WALK_BELOW = 1.45;
var TOOL_CLIP = {
  tool_axe: 'chop',
  tool_pickaxe: 'mine',
  tool_hoe: 'dig',
  tool_hammer: 'hammer',
};
var HIT_AT = {
  work: 15 / 24,
  chop: 15 / 24,
  mine: 15 / 24,
  dig: 14 / 24,
  hammer: 12 / 24,
};
var FADE_IN = {
  idle: 0.28,
  walk: 0.2,
  run: 0.2,
  carry: 0.25,
  work: 0.22,
  chop: 0.22,
  mine: 0.22,
  dig: 0.22,
  hammer: 0.22,
  cheer: 0.12,
  wave: 0.25,
  sit: 0.45,
  fidget: 0.35,
};
var FADE_PAIR = {
  'walk>run': 0.25,
  'run>walk': 0.3,
  'sit>idle': 0.4,
  'sit>walk': 0.35,
  'sit>run': 0.35,
  'cheer>idle': 0.3,
  'fidget>idle': 0.4,
};
var FROM_START = {
  cheer: 1,
  wave: 1,
  fidget: 1,
};
var OWN_TEMPO = {
  idle: 1,
  sit: 1,
  wave: 1,
};
var FIDGET_LEN = 76 / 24;
var OUTFIT_TEX_SIZE = 128;
var EMPTY = 32767;
var chainerTexmap = null;
var chainerBaseImage = null;
async function loadChainerTexmap() {
  const buf = await (await fetch(asset('models/chainer_texmap.bin'))).arrayBuffer();
  chainerTexmap = new Int16Array(buf);
  chainerBaseImage = await new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = rej;
    im.src = asset('textures/chainer_base.png');
  });
}
var SKINS = [
  '#ffd400',
  '#ffd400',
  '#ffd400',
  '#ffd400',
  '#ffd400',
  '#ffd400',
  '#ffc21a',
  '#ffb347',
  '#ff9eb5',
  '#8fd96a',
  '#7fc8ff',
  '#c9a0ff',
  '#ffe27a',
];
var SHIRTS = [
  '#c8362f',
  '#2f9c95',
  '#3d6fd6',
  '#7b5bd0',
  '#e9813a',
  '#4fa64a',
  '#f0705a',
  '#f2c84b',
  '#e8e2d0',
  '#b0305c',
  '#5b6c8f',
  '#f08fb0',
  '#36a6d9',
  '#8a5a3c',
];
var PANTS = ['#4a5578', '#6b4a36', '#3f4a3c', '#5a5f6b', '#7a4f2e', '#2f3e5c', '#8a6f4d', '#444b52', '#3b6a8c'];
var BOOTS = ['#4b3324', '#2f2b2a', '#6b3f2a', '#8a5a3c', '#3a3f4a'];
var HAIRS = [
  '#8a3b1c',
  '#2f6fe0',
  '#3a2a22',
  '#f2c84b',
  '#e9813a',
  '#f08fb0',
  '#6b4a36',
  '#9aa3ad',
  '#2f9c95',
  '#7b5bd0',
  '#e8e2d0',
  '#c8362f',
];
var STYLES = ['plaid', 'solid', 'stripes', 'overalls', 'vest', 'apron', 'coat', 'tee', 'overalls', 'plaid'];
var HEADGEAR = [
  null,
  'acc_hat_straw',
  'acc_hat_cowboy',
  'acc_hair_spiky',
  'acc_hair_pigtails',
  'acc_hair_bob',
  'acc_hair_mohawk',
  'acc_beanie',
  'acc_cap',
  'acc_flower_crown',
  'acc_bandana',
  'acc_hair_spiky',
  'acc_hair_bob',
  'acc_hair_pigtails',
  'acc_hat_straw',
];
var EXTRAS = [null, null, null, null, 'acc_goggles', 'acc_backpack', 'acc_scarf', 'acc_scarf', 'acc_backpack'];
function makeLook(chainer) {
  const r = mulberry32(chainer.look >>> 0),
    rarityStars =
      {
        common: 1,
        uncommon: 2,
        rare: 3,
        epic: 4,
        legendary: 5,
      }[chainer.rarity] || 1,
    look = {
      skin: pick(SKINS, r),
      style: pick(STYLES, r),
      shirt: pick(SHIRTS, r),
      shirt2: pick(SHIRTS, r),
      pants: pick(PANTS, r),
      boots: pick(BOOTS, r),
      hair: pick(HAIRS, r),
      hair2: pick(SHIRTS, r),
      head: pick(HEADGEAR, r),
      extra: pick(EXTRAS, r),
      sleeves: r() < 0.6 ? 'long' : 'short',
    };
  if (rarityStars >= 4 && r() < 0.6) {
    look.extra = 'acc_goggles';
  }
  if (rarityStars === 5) {
    look.head = r() < 0.6 ? 'acc_crown' : look.head || 'acc_hair_spiky';
  }
  if (chainer.trait === 'stonehand' && r() < 0.5) {
    look.head = 'acc_helmet_miner';
  }
  return look;
}
var hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
var mul = (c, k) => [Math.min(255, c[0] * k) | 0, Math.min(255, c[1] * k) | 0, Math.min(255, c[2] * k) | 0];
var stepf = (v, s) => Math.floor((v + 10.0001) / s);
function paintOutfitTexture(look) {
  const cv = document.createElement('canvas');
  cv.width = OUTFIT_TEX_SIZE;
  cv.height = OUTFIT_TEX_SIZE;
  const g = cv.getContext('2d', {
    willReadFrequently: true,
  });
  g.imageSmoothingEnabled = false;
  g.drawImage(chainerBaseImage, 0, 0, OUTFIT_TEX_SIZE, OUTFIT_TEX_SIZE);
  const img = g.getImageData(0, 0, OUTFIT_TEX_SIZE, OUTFIT_TEX_SIZE),
    d = img.data,
    skin = hex(look.skin),
    shirt = hex(look.shirt),
    shirt2 = hex(look.shirt2),
    pants = hex(look.pants),
    boots = hex(look.boots),
    sleeveEnd = look.sleeves === 'long' ? 0.976 : 0.56,
    denim = hex('#4a6fa8');
  for (let i = 0; i < OUTFIT_TEX_SIZE * OUTFIT_TEX_SIZE; i++) {
    const o = i * 4,
      r0 = d[o],
      g0 = d[o + 1],
      b0 = d[o + 2],
      isYellow = r0 > 200 && g0 > 150 && b0 < 90,
      isDetail = r0 > 170 && g0 > 90 && g0 <= 170 && b0 < 90;
    if (isYellow) {
      d[o] = skin[0];
      d[o + 1] = skin[1];
      d[o + 2] = skin[2];
    } else if (isDetail) {
      const shade = mul(skin, 0.78);
      d[o] = shade[0];
      d[o + 1] = shade[1];
      d[o + 2] = shade[2];
    }
    const mx = chainerTexmap[i * 3];
    if (mx === EMPTY) continue;
    let x = mx / 1e3,
      y = chainerTexmap[i * 3 + 1] / 1e3,
      z = chainerTexmap[i * 3 + 2] / 1e3,
      ax = Math.abs(x),
      front = y < 0.05,
      top = Math.min(1.5, 1.3 + Math.floor((ax + 1e-4) / 0.05) * 0.05);
    if (y > 0.145) {
      top = 1.5;
    }
    let onTorso = ax <= 0.2265 && z >= 0.7 && z < top,
      onSleeve = ax > 0.2265 && ax < sleeveEnd && z > 1.3,
      c = null;
    if (z < 0.1) {
      c = boots;
    } else if (z < 0.7) {
      c = pants;
      if (z > 0.655) {
        c = mul(pants, 0.72);
      }
      if (front && ax < 0.035 && z > 0.655) {
        c = hex('#e9b23f');
      }
    } else if (onTorso || onSleeve) {
      const a = onTorso ? x : ax - 0.2265;
      switch (look.style) {
        case 'plaid': {
          const sa = stepf(a, 0.05) % 4 < 2,
            sb = stepf(z, 0.05) % 4 < 2;
          c = mul(shirt, [1, 0.72, 0.5][(sa ? 1 : 0) + (sb ? 1 : 0)]);
          break;
        }
        case 'stripes':
          c = stepf(z, 0.1) % 2 ? shirt : shirt2;
          break;
        case 'overalls': {
          c = shirt;
          if (onTorso && (z < 1.12 || (ax > 0.09 && ax < 0.165))) {
            c = denim;
          }
          if (onTorso && front && z > 1.04 && z < 1.12 && ax > 0.09 && ax < 0.165) {
            c = hex('#e9b23f');
          }
          if (onTorso && front && ax < 0.08 && z > 0.84 && z < 1) {
            c = mul(denim, 0.82);
          }
          break;
        }
        case 'vest':
          c = onSleeve || (front && ax < 0.045) ? shirt2 : shirt;
          break;
        case 'apron':
          c = onTorso && front && ax < 0.17 && z < 1.26 ? hex('#f4ead2') : shirt;
          if (onTorso && front && ax < 0.17 && z > 1.2 && z < 1.26) {
            c = mul(hex('#f4ead2'), 0.8);
          }
          break;
        case 'coat': {
          c = shirt;
          if (onTorso && front) {
            if (ax < 0.02) {
              c = mul(shirt, 0.6);
            }
            if (Math.abs(ax - (z - 0.98) * 0.47) < 0.02 && z > 1.01 && z < 1.4) {
              c = mul(shirt, 1.35);
            }
            if (ax < 0.016 && stepf(z - 0.78, 0.14) * 0.14 + 0.78 - z > -0.03 && (z - 0.78) % 0.14 < 0.03) {
              c = hex('#e9b23f');
            }
          }
          break;
        }
        case 'tee':
          c = shirt;
          if (onTorso && front && ax < 0.1 && z > 1 && z < 1.2) {
            c = shirt2;
          }
          break;
        default:
          c = shirt;
      }
      if (onSleeve && ax > sleeveEnd - 0.05) {
        c = mul(c, 0.72);
      }
      if (onTorso && z < 0.73) {
        c = mul(c, 0.8);
      }
    }
    if (look.style === 'overalls' && z >= 0.1 && z < 0.7) {
      c = z > 0.655 ? mul(denim, 0.8) : denim;
    }
    if (look.style === 'coat' && z >= 0.5 && z < 0.7 && Math.abs(x) <= 0.2265) {
      c = mul(shirt, 0.9);
    }
    if (!c) continue;
    const k = 0.96 + (((i * 2654435761) >>> 28) / 15) * 0.08;
    d[o] = Math.min(255, c[0] * k);
    d[o + 1] = Math.min(255, c[1] * k);
    d[o + 2] = Math.min(255, c[2] * k);
    d[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return cv;
}
class ChainerAvatar {
  constructor(host, chainer, opts = {}) {
    this.host = host;
    this.chainer = chainer;
    this.look = makeLook(chainer);
    const container = host.containers.get('chainer'),
      e = container.resource.instantiateRenderEntity({
        castShadows: opts.castShadows !== false,
      });
    this.entity = new pc.Entity('avatar_' + chainer.id, host.app);
    this.body = e;
    this.entity.addChild(e);
    e.setLocalScale(0.85, 0.85, 0.85);
    this.attached = [];
    this._restInv = {};
    this._prepareBones();
    this._applyOutfit();
    this._attachGear();
    e.addComponent('anim', {
      activate: true,
    });
    this.clips = /* @__PURE__ */ new Set();
    for (const a of container.resource.animations) {
      const tr = a.resource,
        name = (tr && tr.name) || a.name;
      if (tr) {
        e.anim.assignAnimation(name, tr, void 0, 1, true);
        this.clips.add(name);
      }
    }
    this.anim = null;
    this.tool = null;
    this.toolName = null;
    const r = mulberry32(((chainer.look >>> 0) ^ 2654435769) >>> 0);
    this._phase = 0.03 + 0.94 * r();
    this._rate = 0.93 + 0.14 * r();
    this._fidT = 6 + 24 * r();
    this._fid = 0;
    this._spd = 0;
    this._v = 0;
    this._wait = 0;
    this._m = {
      lean: 0,
      leanV: 0,
      bank: 0,
      bankV: 0,
      sq: 0,
      sqV: 0,
      yaw: 0,
    };
    this.onHit = null;
    this.play('idle', 0);
    this._live = !opts.still;
    if (this._live) {
      this._tick = (dt) => this._update(dt);
      host.app.on('update', this._tick);
    }
  }
  _prepareBones() {
    const root = this.body,
      rw = root.getWorldTransform().clone();
    for (const bone of ['Head', 'Hand_Right', 'UpperChest']) {
      const b = root.findByName(bone);
      if (!b) continue;
      const inv = b.getWorldTransform().clone().invert();
      this._restInv[bone] = {
        node: b,
        m: inv.mul(rw),
      };
    }
  }
  _applyOutfit() {
    const dev = this.host.app.graphicsDevice,
      cv = paintOutfitTexture(this.look);
    walkTree(this.body, (n) => {
      if (n.render) {
        for (const mi of n.render.meshInstances) {
          const mat = mi.material;
          if (!mat || !/Chainer_material/i.test(mat.name || '')) continue;
          const orig = mat.diffuseMap,
            tex = new pc.Texture(dev, {
              width: OUTFIT_TEX_SIZE,
              height: OUTFIT_TEX_SIZE,
              format: orig ? orig.format : pc.PIXELFORMAT_SRGBA8,
              mipmaps: true,
              minFilter: pc.FILTER_NEAREST_MIPMAP_LINEAR,
              magFilter: pc.FILTER_NEAREST,
              addressU: pc.ADDRESS_CLAMP_TO_EDGE,
              addressV: pc.ADDRESS_CLAMP_TO_EDGE,
              flipY: orig ? orig.flipY : false,
            });
          tex.setSource(cv);
          const m = mat.clone();
          m.diffuseMap = tex;
          m.gloss = 0.08;
          m.update();
          mi.material = m;
          this._tex = tex;
          this._mat = m;
        }
      }
    });
  }
  _attach(modelName, bone, tints) {
    const slot = this._restInv[bone];
    if (!slot || !this.host.containers.has(modelName)) {
      return null;
    }
    const acc = this.host.model(modelName),
      m = slot.m;
    acc.setLocalPosition(m.getTranslation());
    acc.setLocalEulerAngles(m.getEulerAngles());
    acc.setLocalScale(m.getScale());
    slot.node.addChild(acc);
    if (tints) {
      walkTree(acc, (n) => {
        if (n.render) {
          for (const mi of n.render.meshInstances) {
            const nm = (mi.material && mi.material.name) || '',
              t = nm.startsWith('tint_main') ? tints[0] : nm.startsWith('tint_alt') ? tints[1] : null;
            if (!t) continue;
            const c = mi.material.clone();
            c.diffuse = new pc.Color().fromString(t);
            c.update();
            mi.material = c;
          }
        }
      });
    }
    this.attached.push(acc);
    return acc;
  }
  _attachGear() {
    const L = this.look;
    if (L.head) {
      this._attach(L.head, 'Head', [L.hair, L.hair2]);
    }
    if (L.extra) {
      this._attach(L.extra, L.extra === 'acc_goggles' ? 'Head' : 'UpperChest', [L.shirt2, L.hair2]);
    }
  }
  setTool(name) {
    if (
      this.toolName === name ||
      (this.tool && (this.tool.destroy(), (this.tool = null)), (this.toolName = name), !name || !this.host.containers.has(name))
    ) {
      return;
    }
    const slot = this._restInv.Hand_Right;
    if (!slot) {
      return;
    }
    const t = this.host.model(name),
      holder = new pc.Entity('toolholder', this.host.app),
      m = slot.m;
    holder.setLocalPosition(m.getTranslation());
    holder.setLocalEulerAngles(m.getEulerAngles());
    holder.setLocalScale(m.getScale());
    t.setLocalPosition(-1.06, 1.42, -0.02);
    holder.addChild(t);
    slot.node.addChild(holder);
    this.tool = holder;
  }
  play(name, fade) {
    if (!this.clips.has(name)) {
      name = 'idle';
    }
    this._req = name;
    this._reqFade = fade;
    if (!this._live) {
      this._apply();
    }
  }
  _apply() {
    let name = this._req,
      cur = this.anim,
      layer = this.body.anim.baseLayer;
    if (name === 'work') {
      const c = TOOL_CLIP[this.toolName];
      if (c && this.clips.has(c)) {
        name = c;
      }
    } else if (name === 'walk' && this.clips.has('run')) {
      if (!GAIT2[cur] && this._v < 0.05 && this._wait++ < 2) {
        return;
      }
      name = cur === 'run' ? (this._v < WALK_BELOW ? 'walk' : 'run') : this._v > RUN_ABOVE ? 'run' : 'walk';
    } else {
      if (name === 'idle' && this._fid && this.clips.has('fidget')) {
        name = 'fidget';
      }
    }
    this._wait = 0;
    if (cur === name) {
      return;
    }
    this.anim = name;
    const fade = this._reqFade !== void 0 ? this._reqFade : (FADE_PAIR[cur + '>' + name] ?? FADE_IN[name] ?? 0.2);
    try {
      let off = FROM_START[name] ? null : this._phase;
      if (GAIT2[name] && GAIT2[cur] && layer.activeStateDuration > 0) {
        off = clamp((layer.activeStateCurrentTime / layer.activeStateDuration) % 1, 1e-3, 0.999);
      }
      if (fade > 0 && layer.activeState) {
        layer.transition(name, fade, off);
      } else {
        layer.play(name);
      }
      if (cur === null) {
        this._phased = false;
      }
    } catch {}
    if (name === 'sit' || (GAIT2[cur] && !GAIT2[name])) {
      this._m.sqV -= 0.85;
    }
  }
  _update(dt) {
    const e = this.entity,
      body = this.body,
      anim = body.anim;
    if (!e.enabled || !anim || dt <= 0) {
      return;
    }
    let p = e.getLocalPosition(),
      q = e.getLocalRotation(),
      yaw = (2 * Math.atan2(q.y, q.w) * 180) / Math.PI,
      v = 0,
      turn = 0;
    if (this._px !== void 0) {
      const d = Math.hypot(p.x - this._px, p.z - this._pz);
      if (d < 1.5) {
        v = d / Math.min(dt, 0.1) / 0.85;
      }
      turn = ((yaw - this._pyaw + 540) % 360) - 180;
    }
    this._px = p.x;
    this._pz = p.z;
    this._pyaw = yaw;
    dt = Math.min(dt, 0.05);
    this._v = v;
    this._spd += (v - this._spd) * Math.min(1, dt * 14);
    if (this._req === 'idle' && (this.anim === 'idle' || this.anim === 'fidget')) {
      this._fidT -= dt;
      if (this._fidT <= 0) {
        this._fid = this._fid ? 0 : 1;
        this._fidT = this._fid ? FIDGET_LEN - 0.45 : 14 + Math.random() * 24;
      }
    } else {
      if (this._fid) {
        this._fid = 0;
        this._fidT = 10 + Math.random() * 20;
      }
    }
    this._apply();
    const layer = anim.baseLayer,
      g = GAIT2[this.anim];
    if (!this._phased && layer.activeState === this.anim) {
      this._phased = true;
      try {
        if (!FROM_START[this.anim]) {
          layer.activeStateCurrentTime = this._phase * layer.activeStateDuration;
        }
      } catch {}
    }
    anim.speed = g ? clamp(this._spd / g.stride, g.min, g.max) : OWN_TEMPO[this.anim] ? this._rate : 1;
    const hitAt = HIT_AT[this.anim];
    if (hitAt !== void 0 && layer.activeState === this.anim && layer.activeStateDuration > 0) {
      const ph = (layer.activeStateCurrentTime / layer.activeStateDuration) % 1,
        was = this._ph;
      if (was !== void 0 && (ph >= was ? was < hitAt && ph >= hitAt : was < hitAt || ph >= hitAt) && this.onHit) {
        this.onHit(this.anim);
      }
      this._ph = ph;
    } else {
      this._ph = void 0;
    }
    const m = this._m,
      leanT = g ? Math.min(5, this._spd * 1.3) : 0,
      bankT = g ? clamp((-turn / dt) * 0.028, -7, 7) : 0;
    m.leanV += ((leanT - m.lean) * 70 - m.leanV * 8) * dt;
    m.lean += m.leanV * dt;
    m.bankV += ((bankT - m.bank) * 90 - m.bankV * 15) * dt;
    m.bank += m.bankV * dt;
    m.sqV += (-m.sq * 170 - m.sqV * 13) * dt;
    m.sq += m.sqV * dt;
    m.yaw = clamp(m.yaw - turn, -60, 60) * Math.exp(-dt * 13);
    body.setLocalEulerAngles(m.lean, m.yaw, m.bank);
    const s = 0.85,
      k = clamp(m.sq, -0.12, 0.12);
    body.setLocalScale(s * (1 - k * 0.5), s * (1 + k), s * (1 - k * 0.5));
  }
  destroy() {
    if (this._tick) {
      this.host.app.off('update', this._tick);
    }
    if (this._tex) {
      this._tex.destroy();
    }
    this.entity.destroy();
  }
}
class PortraitStudio {
  constructor(size = 192) {
    const cv = document.createElement('canvas');
    cv.id = 'portrait-studio';
    cv.width = size;
    cv.height = size;
    this.canvas = cv;
    this.app = new pc.Application(cv, {
      graphicsDeviceOptions: {
        antialias: true,
        alpha: true,
        preserveDrawingBuffer: true,
        premultipliedAlpha: false,
      },
    });
    this.app.setCanvasFillMode(pc.FILLMODE_NONE, size, size);
    this.app.setCanvasResolution(pc.RESOLUTION_FIXED, size, size);
    this.app.autoRender = false;
    this.containers = /* @__PURE__ */ new Map();
    this.cache = /* @__PURE__ */ new Map();
    this.app.scene.ambientLight = new pc.Color(0.62, 0.64, 0.72);
    const sun = new pc.Entity('sun', this.app);
    sun.addComponent('light', {
      type: 'directional',
      color: new pc.Color(1, 0.96, 0.88),
      intensity: 1.5,
      castShadows: false,
    });
    sun.setEulerAngles(40, 150, 0);
    this.app.root.addChild(sun);
    const cam = new pc.Entity('cam', this.app);
    cam.addComponent('camera', {
      fov: 24,
      nearClip: 0.2,
      farClip: 50,
      clearColor: new pc.Color(0, 0, 0, 0),
    });
    cam.camera.gammaCorrection = pc.GAMMA_SRGB;
    cam.camera.toneMapping = pc.TONEMAP_NEUTRAL;
    this.app.root.addChild(cam);
    this.cam = cam;
    this.ready = false;
  }
  async load(names) {
    await Promise.all(
      names.map(
        (name) =>
          new Promise((resolve) => {
            this.app.assets.loadFromUrlAndFilename(asset(`models/${name}.glb`), name + '.glb', 'container', (err, a) => {
              if (!err && a) {
                this.containers.set(name, a);
              }
              resolve();
            });
          }),
      ),
    );
    this.ready = this.containers.has('chainer');
  }
  model(name) {
    const a = this.containers.get(name);
    return a
      ? a.resource.instantiateRenderEntity({
          castShadows: false,
        })
      : new pc.Entity(name, this.app);
  }
  portrait(chainer, kind = 'head') {
    const key = chainer.id + ':' + chainer.look + ':' + kind;
    if (this.cache.has(key)) {
      return this.cache.get(key);
    }
    if (!this.ready) {
      return '';
    }
    let url = '';
    try {
      const av = new ChainerAvatar(this, chainer, {
        castShadows: false,
        still: true,
      });
      this.app.root.addChild(av.entity);
      av.entity.setEulerAngles(0, 24, 0);
      const s = 0.85;
      if (kind === 'head') {
        this.cam.setPosition(0.25, 1.88 * s, 4.3 * s);
        this.cam.lookAt(0, 1.62 * s, 0);
      } else {
        this.cam.setPosition(0.6, 1.5 * s, 8.4 * s);
        this.cam.lookAt(0, 1.08 * s, 0);
      }
      this.app.update(0.6);
      this.app.update(0.1);
      this.app.render();
      url = this.canvas.toDataURL('image/png');
      av.destroy();
    } catch (e) {
      console.warn('portrait failed', e);
    }
    if (url) {
      this.cache.set(key, url);
    }
    return url;
  }
}
export { ChainerAvatar, makeLook, loadChainerTexmap, PortraitStudio };
