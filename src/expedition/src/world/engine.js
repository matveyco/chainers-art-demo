import * as pc from 'playcanvas';
import { clamp, lerp } from '../core/util.js';
import { asset } from '../core/assets.js';
var currentApp = null;
var ent = (name) => new pc.Entity(name, currentApp);
class EngineBase {
  constructor(canvas) {
    this.canvas = canvas;
    const app = new pc.Application(canvas, {
      keyboard: new pc.Keyboard(window),
      graphicsDeviceOptions: {
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      },
    });
    this.app = app;
    currentApp = app;
    app.setCanvasFillMode(pc.FILLMODE_FILL_WINDOW);
    app.setCanvasResolution(pc.RESOLUTION_AUTO);
    app.graphicsDevice.maxPixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
    this.batchGroup = app.batcher.addGroup('world', true, 70);
    this.farGroup = app.batcher.addGroup('far', false, 420);
    this._canonMats = /* @__PURE__ */ new Map();
    this.islands = /* @__PURE__ */ new Set();
    this.onCanon = null;
    this.seasons = null;
    this.skyline = null;
    window.addEventListener('resize', () => app.resizeCanvas());
    this.containers = /* @__PURE__ */ new Map();
    this.textures = /* @__PURE__ */ new Map();
    this.manifest = {
      models: [],
      icons: [],
      textures: [],
    };
    this.updaters = /* @__PURE__ */ new Set();
    this.time = 0;
    this._setupScene();
    this._setupCamera();
    this._setupInput();
    app.on('update', (dt) => {
      dt = Math.min(dt, 0.1);
      this.time += dt;
      this._updateCamera(dt);
      for (const fn of this.updaters) {
        fn(dt, this.time);
      }
    });
  }
  start() {
    this.app.start();
  }
  onUpdate(fn) {
    this.updaters.add(fn);
    return () => this.updaters.delete(fn);
  }
  async loadManifest() {
    try {
      this.manifest = await (
        await fetch(asset('manifest.json'), {
          cache: 'no-cache',
        })
      ).json();
    } catch (e) {
      console.warn('no manifest', e);
    }
    return this.manifest;
  }
  _loadOne(url, type, name) {
    return new Promise((resolve) => {
      this.app.assets.loadFromUrlAndFilename(url, name, type, (err, asset) => {
        if (err) {
          console.warn('asset failed', url, err);
          resolve(null);
        } else {
          resolve(asset);
        }
      });
    });
  }
  async loadAssets(onProgress) {
    let m = this.manifest,
      jobs = [],
      done = 0,
      total = m.models.length + m.textures.length,
      tick = () => {
        done++;
        if (onProgress) {
          onProgress(done / Math.max(1, total));
        }
      };
    for (const name of m.textures) {
      jobs.push(
        this._loadOne(asset(`textures/${name}.png`), 'texture', name + '.png').then((a) => {
          if (a) {
            const t = a.resource;
            t.minFilter = 3;
            t.magFilter = 0;
            t.addressU = 0;
            t.addressV = 0;
            t.anisotropy = 4;
            this.textures.set(name, t);
          }
          tick();
        }),
      );
    }
    for (const name of m.models) {
      jobs.push(
        this._loadOne(asset(`models/${name}.glb`), 'container', name + '.glb').then((a) => {
          if (a) {
            this.containers.set(name, a);
          }
          tick();
        }),
      );
    }
    await Promise.all(jobs);
  }
  hasModel(name) {
    return this.containers.has(name);
  }
  tex(name) {
    return this.textures.get(name) || null;
  }
  model(name, opts = {}) {
    let a = this.containers.get(name),
      e;
    if (a) {
      e = a.resource.instantiateRenderEntity({
        castShadows: opts.castShadows !== false,
        receiveShadows: true,
      });
      this._optimise(e, opts.batch !== false, opts.group || this.batchGroup);
    } else {
      e = ent(name);
      const box = ent('placeholder'),
        size = opts.size || [1.6, 1.6, 1.6];
      box.addComponent('render', {
        type: 'box',
        material: this.flatMaterial(opts.color || '#d19a5b'),
      });
      box.setLocalScale(size[0], size[1], size[2]);
      box.setLocalPosition(0, size[1] / 2, 0);
      e.addChild(box);
    }
    e.name = name;
    return e;
  }
  _optimise(root, batch, group) {
    const visit = (n, glow) => {
      glow = glow || (n.name || '').startsWith('glow_');
      if (n.render) {
        for (const mi of n.render.meshInstances) {
          mi.material = this._canon(mi.material);
        }
        if (batch && !glow) {
          n.render.batchGroupId = group.id;
        }
      }
      for (const c of n.children) {
        visit(c, glow);
      }
    };
    visit(root, false);
  }
  _canon(m) {
    if (!m || m._canon || (m.name || '').startsWith('tint_')) {
      return m;
    }
    const shared = m.diffuseMap && this.textures.get((m.diffuseMap.name || '').replace(/-\d+$/, ''));
    if (shared && shared !== m.diffuseMap) {
      m.diffuseMap = shared;
    }
    const c = (x) => (x ? `${x.r.toFixed(3)},${x.g.toFixed(3)},${x.b.toFixed(3)}` : '-'),
      leaf = (m.name || '').startsWith('leafc'),
      key = `${m.diffuseMap ? m.diffuseMap.name : '-'}|${c(m.diffuse)}|${c(m.emissive)}|${(m.emissiveIntensity || 0).toFixed(2)}|${m.emissiveMap ? m.emissiveMap.name : '-'}|${(m.opacity ?? 1).toFixed(2)}|${m.blendType}|${leaf ? 'leaf' : ''}`,
      hit = this._canonMats.get(key);
    if (hit) return hit;
    return (
      (m._canon = true),
      m.glossInvert ? (m.gloss = Math.max(m.gloss ?? 0.9, 0.85)) : (m.gloss = Math.min(m.gloss ?? 0.1, 0.15)),
      leaf &&
        ((m.emissive = m.diffuse.clone()),
        (m.emissiveIntensity = 0.3),
        (m.emissiveVertexColor = true),
        (m.emissiveVertexColorChannel = 'rgb'),
        (m.twoSidedLighting = true),
        (m.cull = 0),
        (m.gloss = 0)),
      this.onCanon && this.onCanon(m),
      m.update(),
      this._canonMats.set(key, m),
      m
    );
  }
  glowOf(node, list) {
    const mis = [];
    walkTree(node, (k) => {
      if (k.render) {
        for (const mi of k.render.meshInstances) {
          const m = mi.material.clone();
          m._canon = true;
          mi.material = m;
          mis.push({
            m: m,
            base: m.emissiveIntensity || 1,
          });
        }
      }
    });
    const nm = node.name || '',
      kind = /fire|flame|burner|mouth|torch/.test(nm) ? 2 : /lantern|lamp|window/.test(nm) ? 1 : 0;
    if (mis.length) {
      list.push({
        mis: mis,
        ph: Math.random() * 6,
        acc: 0,
        kind: kind,
        k: -1,
        n: kind === 2 && !/mouth/.test(nm) ? node : null,
        sc: node.getLocalScale().clone(),
      });
    }
  }
  animate(set, dt, t, speed = 1) {
    for (const s of set.spin) {
      const a = 130 * dt * speed;
      s.n.rotateLocal(s.ax === 0 ? a : 0, s.ax === 1 ? a : 0, s.ax === 2 ? a : 0);
    }
    for (const b of set.bob) {
      const p = b.n.getLocalPosition();
      b.n.setLocalPosition(p.x, b.y + Math.sin(t * 1.6 + b.ph) * 0.18, p.z);
      b.n.rotateLocal(0, 28 * dt, 0);
    }
    const sn = this.seasons,
      wind = (sn && sn.def ? sn.def.wind : 1) * (0.8 + 0.3 * Math.sin(t * 0.37) + 0.14 * Math.sin(t * 1.21 + 1.3)),
      wk = 0.55 + 0.75 * wind;
    for (const s of set.sway) {
      s.n.setLocalEulerAngles(s.r.x + Math.sin(t * 1.3 + s.ph) * 2.2 * wk, s.r.y, s.r.z + Math.cos(t * 1.1 + s.ph) * 2.6 * wk);
    }
    if (set.lean) {
      for (const s of set.lean) {
        const a =
          s.amp * (0.35 * wind + Math.sin(t * 1.7 + s.ph) * (0.3 + 0.5 * wind) + Math.sin(t * 3.1 + s.ph * 2.3) * 0.18 * wind) * 8727e-6;
        tmpQuatB.set(a * 0.38, 0, -a * 0.92, 1).normalize();
        s.n.setLocalRotation(tmpQuatA.mul2(tmpQuatB, s.q));
      }
    }
    if (set.drift && !(sn && sn.def && sn.def.water === 'ice')) {
      for (const s of set.drift) {
        const p = s.n.getLocalPosition(),
          a = t * 1.15 + s.ph;
        s.n.setLocalPosition(p.x, s.y + Math.sin(a) * 0.014, p.z);
        s.n.setLocalEulerAngles(Math.sin(a + 1.3) * 2.4, s.ry + Math.sin(t * 0.31 + s.ph) * 7, Math.cos(a * 0.83) * 2.4);
      }
    }
    for (const g of set.glow) {
      g.acc += dt;
      if (g.acc < (g.kind === 2 ? 0.07 : 0.11)) continue;
      g.acc = 0;
      let k;
      if (g.kind === 2) {
        const h = hash01(Math.floor(t * 14) + g.ph * 31),
          gut = hash01(Math.floor(t * 2.6 + g.ph) + 7.7) > 0.88 ? 0.72 : 1;
        k = (0.74 + 0.36 * h + 0.12 * Math.sin(t * 3.1 + g.ph)) * gut;
        if (g.n) {
          const up = 0.86 + 0.3 * h * gut,
            w = 1.05 - 0.1 * h;
          g.n.setLocalScale(g.sc.x * w, g.sc.y * up, g.sc.z * w);
        }
      } else {
        if (g.kind === 1) {
          k = 0.95 + 0.05 * Math.sin(t * 1.7 + g.ph);
          if (hash01(Math.floor(t * 9) + g.ph * 17) > 0.975) {
            k *= 0.74;
          }
        } else {
          k = 0.86 + 0.18 * Math.sin(t * 1.3 + g.ph);
        }
      }
      if (!(Math.abs(k - g.k) < 0.012)) {
        g.k = k;
        for (const x of g.mis) {
          x.m.emissiveIntensity = x.base * k;
          x.m.update();
        }
      }
    }
  }
  aliveOf(m, into) {
    const nm = m.name || '';
    if (nm === 'lilypad') {
      (into.drift = into.drift || []).push({
        n: m,
        y: m.getLocalPosition().y,
        ry: m.getLocalEulerAngles().y,
        ph: Math.random() * 6,
      });
    } else {
      const amp = LEAN[nm] || (nm.startsWith('crop_') ? 2.6 : 0);
      if (amp) {
        (into.lean = into.lean || []).push({
          n: m,
          q: m.getLocalRotation().clone(),
          amp: amp,
          ph: Math.random() * 6,
        });
      }
    }
  }
  gaitOf(root) {
    const g = {
      root: root,
      legs: [],
      wheels: [],
      tail: null,
      tailR: null,
      x: 0,
      z: 0,
      yaw: 0,
      set: false,
      ph: 0,
      odo: 0,
      k: 0,
      v: 0,
      seed: Math.random() * 9,
    };
    walkTree(root, (n) => {
      const nm = n.name || '';
      if (nm.startsWith('leg_')) {
        g.legs.push({
          n: n,
          off: GAIT[nm.slice(4, 6)] || 0,
          len: Math.max(0.3, n.getLocalPosition().y),
        });
      } else if (nm.startsWith('wheel_')) {
        const mi = n.render && n.render.meshInstances[0];
        g.wheels.push({
          n: n,
          rad: mi ? Math.max(0.2, mi.mesh.aabb.halfExtents.y) : 0.56,
          a: 0,
        });
      } else {
        if (nm.startsWith('sway_tail')) {
          g.tail = n;
          g.tailR = n.getLocalEulerAngles().clone();
        }
      }
    });
    return g;
  }
  gait(g, x, z, yaw, dt, t) {
    let d = 0;
    if (!g.set || dt <= 0) {
      g.set = true;
      g.yaw = yaw;
    } else if (((d = Math.hypot(x - g.x, z - g.z)), d > 3)) {
      d = 0;
      g.yaw = yaw;
    } else {
      const dy = ((yaw - g.yaw + 540) % 360) - 180;
      g.yaw += dy * Math.min(1, dt * 5);
    }
    g.x = x;
    g.z = z;
    if (dt > 0) {
      g.v += (d / dt - g.v) * Math.min(1, dt * 6);
    }
    g.k += ((g.v > 0.06 ? 1 : 0) - g.k) * Math.min(1, dt * 7);
    g.odo += d;
    let k = g.k,
      TAU = Math.PI * 2,
      y = 0,
      pitch = 0,
      roll = 0;
    if (g.legs.length) {
      const stride = clamp(g.v * 1.05, 1.2, 1.5);
      g.ph = (g.ph + Math.max(d / stride, d > 0 ? 0.8 * dt : 0)) % 1;
      for (const l of g.legs) {
        const amp = Math.asin(Math.min(0.5, stride / (4 * l.len))) * 57.3,
          angle = TAU * (g.ph + l.off);
        l.n.setLocalEulerAngles(amp * k * (Math.sin(angle) + 0.18 * Math.sin(2 * angle + 0.6)), 0, 0);
      }
      y = k * 0.032 * (0.5 - 0.5 * Math.cos(2 * TAU * g.ph));
      pitch = k * 1.7 * Math.sin(2 * TAU * g.ph + 0.7);
      roll = k * 1.4 * Math.sin(TAU * g.ph) + (1 - k) * 1.1 * Math.sin(t * 0.55 + g.seed);
    }
    if (g.wheels.length) {
      for (const w of g.wheels) {
        w.a = (w.a + (d / w.rad) * 57.2958) % 360;
        w.n.setLocalEulerAngles(w.a, 0, 0);
      }
      const o = g.odo;
      y += k * (0.022 * Math.abs(Math.sin(o * 2.9 + g.seed)) + 0.012 * Math.abs(Math.sin(o * 4.4)));
      roll += k * 1.1 * Math.sin(o * 1.7 + g.seed);
      pitch += k * (0.7 * Math.sin(o * 2.3) + 0.5 * Math.sin(o * 8.2)) + (1 - k) * 0.35 * Math.sin(t * 1.3 + g.seed);
    }
    if (g.tail) {
      const u = (t * 0.27 + g.seed) % 1,
        flick = u < 0.16 ? Math.sin((u / 0.16) * Math.PI) * Math.sin(u * 90) * 24 : 0,
        r = g.tailR;
      g.tail.setLocalEulerAngles(
        r.x - k * 9 + flick * 0.3,
        r.y,
        r.z + k * 13 * Math.sin(TAU * g.ph + 1) + (1 - k * 0.7) * (flick + 3 * Math.sin(t * 1.1 + g.seed)),
      );
    }
    g.root.setLocalPosition(x, y, z);
    tmpQuatA.setFromEulerAngles(0, g.yaw, 0);
    tmpQuatB.setFromEulerAngles(pitch, 0, roll);
    g.root.setLocalRotation(tmpQuatA.mul(tmpQuatB));
  }
  flatMaterial(hex, opts = {}) {
    const key = hex + JSON.stringify(opts);
    this._mats = this._mats || /* @__PURE__ */ new Map();
    if (this._mats.has(key)) {
      return this._mats.get(key);
    }
    const m = new pc.StandardMaterial(),
      c = new pc.Color().fromString(hex);
    m.diffuse = c;
    m.gloss = 0.1;
    m.metalness = 0;
    m.useMetalness = true;
    if (opts.emissive) {
      m.emissive = new pc.Color().fromString(opts.emissive);
      m.emissiveIntensity = opts.intensity ?? 1;
    }
    if (opts.unlit) {
      m.useLighting = false;
      m.emissive = c;
      m.diffuse = new pc.Color(0, 0, 0);
    }
    if (opts.opacity !== void 0) {
      m.opacity = opts.opacity;
      m.blendType = pc.BLEND_NORMAL;
      m.depthWrite = false;
    }
    if (opts.additive) {
      m.blendType = pc.BLEND_ADDITIVE;
      m.depthWrite = false;
    }
    m.update();
    this._mats.set(key, m);
    return m;
  }
  _setupScene() {
    const app = this.app;
    app.scene.ambientLight = new pc.Color(0.5, 0.42, 0.4);
    app.scene.exposure = 1;
    const sun = ent('sun');
    sun.addComponent('light', {
      type: 'directional',
      color: new pc.Color(1, 0.88, 0.7),
      intensity: 1.75,
      castShadows: true,
      shadowResolution: 2048,
      shadowDistance: 150,
      numCascades: 2,
      cascadeDistribution: 0.5,
      shadowBias: 0.25,
      normalOffsetBias: 0.06,
      shadowType: pc.SHADOW_PCF5_32F,
      shadowIntensity: 0.78,
    });
    sun.setEulerAngles(54, 215, 0);
    app.root.addChild(sun);
    this.sun = sun;
    const cv = document.createElement('canvas');
    cv.width = 4;
    cv.height = 256;
    this._skyCv = cv;
    this._skyG = cv.getContext('2d');
    const skyTex = new pc.Texture(app.graphicsDevice, {
      width: 4,
      height: 256,
      format: pc.PIXELFORMAT_SRGBA8,
      mipmaps: false,
      addressU: 1,
      addressV: 1,
    });
    this._skyTex = skyTex;
    app.scene.fog.type = pc.FOG_LINEAR;
    this.setSky([
      0.435, 0.612, 0.769, 0.663, 0.776, 0.855, 0.945, 0.863, 0.729, 0.965, 0.827, 0.643, 0.933, 0.741, 0.549, 0.851, 0.627, 0.439,
    ]);
    const skyMat = new pc.StandardMaterial();
    skyMat.useLighting = false;
    skyMat.diffuse = new pc.Color(0, 0, 0);
    skyMat.emissive = new pc.Color(1, 1, 1);
    skyMat.emissiveMap = skyTex;
    skyMat.cull = 2;
    skyMat.depthWrite = false;
    skyMat.useFog = false;
    skyMat.update();
    const sky = ent('sky');
    sky.addComponent('render', {
      type: 'sphere',
      material: skyMat,
      castShadows: false,
      receiveShadows: false,
    });
    sky.setLocalScale(1600, 1600, 1600);
    app.root.addChild(sky);
    this.sky = sky;
  }
  setSky(c) {
    const g = this._skyG,
      grad = g.createLinearGradient(0, 0, 0, 256),
      at = [0, 0.36, 0.5, 0.6, 0.8, 1];
    for (let i = 0; i < 6; i++) {
      grad.addColorStop(at[i], `rgb(${Math.round(c[i * 3] * 255)},${Math.round(c[i * 3 + 1] * 255)},${Math.round(c[i * 3 + 2] * 255)})`);
    }
    g.fillStyle = grad;
    g.fillRect(0, 0, 4, 256);
    this._skyTex.setSource(this._skyCv);
    this._skyTex.upload();
    this.app.scene.fog.color.set(c[6], c[7], c[8]);
  }
  _setupCamera() {
    const cam = ent('camera');
    cam.addComponent('camera', {
      fov: 30,
      nearClip: 1.5,
      farClip: 2500,
      clearColor: new pc.Color(0.93, 0.8, 0.62),
    });
    cam.camera.gammaCorrection = pc.GAMMA_SRGB;
    cam.camera.toneMapping = pc.TONEMAP_NEUTRAL;
    this.app.root.addChild(cam);
    this.camera = cam;
    this.rig = {
      target: new pc.Vec3(0, 0, 0),
      cur: new pc.Vec3(0, 0, 0),
      dist: 58,
      curDist: 130,
      yaw: 36,
      curYaw: 36,
      pitch: 40,
      curPitch: 40,
      minDist: 15,
      maxDist: 104,
      bounds: 30,
      origin: new pc.Vec3(0, 0, 0),
      shake: 0,
      locked: false,
    };
  }
  setCameraHome(origin, bounds, dist, snap = false) {
    const r = this.rig;
    r.origin.copy(origin);
    r.bounds = bounds;
    r.target.copy(origin);
    if (dist) {
      r.dist = dist;
    }
    if (snap) {
      r.cur.copy(origin);
      r.curDist = r.dist;
    }
  }
  focus(x, z, dist) {
    const r = this.rig;
    r.target.set(x, r.origin.y, z);
    if (dist) {
      r.dist = clamp(dist, r.minDist, r.maxDist);
    }
  }
  shake(a = 0.5) {
    this.rig.shake = Math.max(this.rig.shake, a);
  }
  _updateCamera(dt) {
    const r = this.rig,
      k = 1 - Math.exp(-dt * 7);
    r.target.x = clamp(r.target.x, r.origin.x - r.bounds, r.origin.x + r.bounds);
    r.target.z = clamp(r.target.z, r.origin.z - r.bounds, r.origin.z + r.bounds);
    r.cur.lerp(r.cur, r.target, k);
    r.curDist = lerp(r.curDist, r.dist, k);
    r.curYaw = lerp(r.curYaw, r.yaw, k);
    r.curPitch = lerp(r.curPitch, r.pitch, k);
    let p = (r.curPitch * Math.PI) / 180,
      y = (r.curYaw * Math.PI) / 180,
      cx = r.cur.x + Math.sin(y) * Math.cos(p) * r.curDist,
      cy = r.cur.y + Math.sin(p) * r.curDist,
      cz = r.cur.z + Math.cos(y) * Math.cos(p) * r.curDist,
      sx = 0,
      sy = 0;
    if (r.shake > 1e-3) {
      sx = (Math.random() - 0.5) * r.shake;
      sy = (Math.random() - 0.5) * r.shake;
      r.shake *= Math.exp(-dt * 9);
    }
    this.camera.setPosition(cx + sx, cy + sy, cz);
    this.camera.lookAt(r.cur.x + sx, r.cur.y + sy + 1.2, r.cur.z);
    this.sky.setPosition(cx, 0, cz);
    const fog = this.app.scene.fog;
    fog.start = r.curDist + 34;
    fog.end = r.curDist + 118;
  }
  groundAt(sx, sy, planeY = 0, out = new pc.Vec3()) {
    const cam = this.camera.camera,
      a = cam.screenToWorld(sx, sy, cam.nearClip, this._va || (this._va = new pc.Vec3())),
      b = cam.screenToWorld(sx, sy, cam.farClip, this._vb || (this._vb = new pc.Vec3())),
      dy = b.y - a.y;
    if (Math.abs(dy) < 1e-6) {
      return null;
    }
    const t = (planeY - a.y) / dy;
    return t < 0 ? null : (out.set(a.x + (b.x - a.x) * t, planeY, a.z + (b.z - a.z) * t), out);
  }
  ray(sx, sy) {
    const cam = this.camera.camera,
      a = cam.screenToWorld(sx, sy, cam.nearClip, new pc.Vec3()),
      b = cam.screenToWorld(sx, sy, cam.farClip, new pc.Vec3());
    return {
      o: a,
      d: b.sub(a).normalize(),
    };
  }
  toScreen(
    x,
    y,
    z,
    out = {
      x: 0,
      y: 0,
    },
  ) {
    const v = this._vs || (this._vs = new pc.Vec3()),
      w = this._vw || (this._vw = new pc.Vec3());
    w.set(x, y, z);
    this.camera.camera.worldToScreen(w, v);
    return v.z < 0 ? null : ((out.x = v.x), (out.y = v.y), out);
  }
  _setupInput() {
    const cv = this.canvas;
    this.input = {
      onTap: null,
      onMove: null,
      onDragStart: null,
      onDrag: null,
      onDragEnd: null,
      hover: {
        x: 0,
        y: 0,
      },
    };
    let pts = /* @__PURE__ */ new Map(),
      dragging = false,
      moved = 0,
      downAt = 0,
      pinch = 0,
      custom = false,
      last = null,
      pos = (e) => {
        const r = cv.getBoundingClientRect();
        return {
          x: e.clientX - r.left,
          y: e.clientY - r.top,
        };
      };
    cv.addEventListener('pointerdown', (e) => {
      cv.setPointerCapture(e.pointerId);
      const p = pos(e);
      pts.set(e.pointerId, p);
      if (pts.size === 1) {
        dragging = true;
        moved = 0;
        downAt = performance.now();
        last = p;
        custom = !!(this.input.onDragStart && this.input.onDragStart(p.x, p.y));
      } else if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch = Math.hypot(a.x - b.x, a.y - b.y);
        custom = false;
      }
    });
    cv.addEventListener('pointermove', (e) => {
      const p = pos(e);
      this.input.hover = p;
      if (!pts.has(e.pointerId)) {
        if (this.input.onMove) {
          this.input.onMove(p.x, p.y);
        }
        return;
      }
      pts.set(e.pointerId, p);
      if (pts.size === 2) {
        const [a, b] = [...pts.values()],
          d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch > 0) {
          this.zoomBy(pinch / d);
        }
        pinch = d;
        moved = 99;
        return;
      }
      if (!dragging || !last) {
        return;
      }
      const dx = p.x - last.x,
        dy = p.y - last.y;
      moved += Math.abs(dx) + Math.abs(dy);
      if (custom) {
        if (this.input.onDrag) {
          this.input.onDrag(p.x, p.y);
        }
        last = p;
        return;
      }
      if (moved > 6 && !this.rig.locked) {
        const g0 = this.groundAt(last.x, last.y, this.rig.origin.y),
          g1 = this.groundAt(p.x, p.y, this.rig.origin.y);
        if (g0 && g1) {
          this.rig.target.x -= g1.x - g0.x;
          this.rig.target.z -= g1.z - g0.z;
          this.rig.cur.x -= (g1.x - g0.x) * 0.6;
          this.rig.cur.z -= (g1.z - g0.z) * 0.6;
        }
      }
      last = p;
    });
    const up = (e) => {
      const p = pos(e),
        had = pts.has(e.pointerId);
      pts.delete(e.pointerId);
      if (pts.size < 2) {
        pinch = 0;
      }
      if (had) {
        if (pts.size === 0) {
          if (custom && this.input.onDragEnd) {
            this.input.onDragEnd(p.x, p.y, moved);
          }
          if (moved <= 8 && performance.now() - downAt < 600 && this.input.onTap) {
            this.input.onTap(p.x, p.y);
          }
          dragging = false;
          custom = false;
          last = null;
        } else {
          last = [...pts.values()][0];
        }
      }
    };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.zoomBy(Math.exp(clamp(e.deltaY, -120, 120) * 16e-4));
      },
      {
        passive: false,
      },
    );
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  zoomBy(f) {
    const r = this.rig;
    r.dist = clamp(r.dist * f, r.minDist, r.maxDist);
  }
}
var tmpQuatA = new pc.Quat();
var tmpQuatB = new pc.Quat();
var LEAN = {
  reeds: 4.5,
  fern: 3,
  grass_tuft: 3.4,
  flowers_a: 3,
  flowers_b: 3,
  decor_scarecrow: 1.4,
};
var GAIT = {
  fl: 0,
  br: 0.1,
  fr: 0.5,
  bl: 0.6,
};
var hash01 = (x) => {
  const v = Math.sin(x * 12.9898) * 43758.5453;
  return v - Math.floor(v);
};
function walkTree(e, fn) {
  fn(e);
  for (const c of e.children) {
    walkTree(c, fn);
  }
}
export { pc, EngineBase, ent, walkTree };
