import { pc, ent } from '../world/engine.js';
import { lerp, clamp, easeOutBack } from '../core/util.js';
var PARTICLE_KINDS = {
  muzzle: {
    ramp: ['#fffbe8', '#ffe58a', '#ffc94a', '#f2a93b', '#e8742a'],
    size: [0.05, 0.12],
    life: [0.05, 0.11],
    vy: [0, 0],
    speed: [5, 16],
    drag: 9,
    in: 0.2,
    grow: 1.5,
    out: 0.3,
    glow: true,
    turn: 400,
  },
  gunsmoke: {
    colors: ['#d8d2c4', '#c4bdae', '#b3ab9b'],
    to: '#8d8678',
    size: [0.025, 0.05],
    life: [0.3, 0.6],
    vy: [0.4, 0.9],
    speed: [1.5, 4],
    drag: 3.2,
    wind: 0.5,
    in: 0.15,
    grow: 2.2,
    out: 0.3,
    turn: 40,
  },
  spark: {
    ramp: ['#fffbe8', '#ffe58a', '#f2a93b', '#e8742a'],
    size: [0.025, 0.06],
    life: [0.16, 0.42],
    vy: [1, 4],
    speed: [4, 13],
    grav: -16,
    drag: 1.2,
    bounce: 0.4,
    in: 0.05,
    out: 0.5,
    glow: true,
    long: [0.5, 0.5, 2.6],
    spin: 300,
    face: true,
  },
  shell: {
    colors: ['#d8a83a', '#c4922a', '#e6c05a'],
    size: [0.035, 0.045],
    life: [1.6, 2.4],
    vy: [2, 3.4],
    speed: [1.4, 2.6],
    grav: -17,
    drag: 0.4,
    bounce: 0.45,
    in: 0.02,
    out: 0.85,
    long: [1, 1, 2.3],
    spin: 900,
    tink: true,
  },
  dirt: {
    colors: ['#8a6a44', '#a07a4c', '#6e5438', '#b08f5e'],
    size: [0.05, 0.13],
    life: [0.4, 0.8],
    vy: [2, 5],
    speed: [1.5, 5],
    grav: -15,
    drag: 1,
    in: 0.05,
    out: 0.6,
    spin: 500,
  },
  dust: {
    colors: ['#c9a876', '#b08f5e', '#dcc296', '#bf9d6a'],
    size: [0.1, 0.24],
    life: [0.5, 1],
    vy: [0.3, 1.2],
    speed: [0.8, 3.2],
    grav: -0.5,
    drag: 3.4,
    in: 0.1,
    grow: 1.7,
    out: 0.3,
    turn: 50,
    long: [1, 0.72, 1],
  },
  chips: {
    colors: ['#e0b478', '#c8935a', '#8a5a2c', '#efd09c', '#5a3518'],
    size: [0.05, 0.14],
    life: [0.6, 1.1],
    vy: [2, 5],
    speed: [2, 6.5],
    grav: -15,
    drag: 0.4,
    bounce: 0.35,
    in: 0.05,
    out: 0.7,
    long: [1.9, 0.55, 0.8],
    spin: 620,
  },
  // Chips of rock: small, and they land within a couple of metres (no grey crates over the tree line).
  stone: {
    colors: ['#c3c6ce', '#8a8d99', '#a8a48e', '#5e616c'],
    size: [0.035, 0.1],
    life: [0.6, 1.1],
    vy: [1.5, 4],
    speed: [1.5, 5],
    grain: 0.12,
    grav: -17,
    drag: 0.3,
    bounce: 0.42,
    in: 0.05,
    out: 0.7,
    spin: 540,
  },
  leaves: {
    colors: ['#d5761a', '#dfa126', '#b85c14', '#62782a'],
    size: [0.14, 0.26],
    life: [1.2, 2.2],
    vy: [1, 3.5],
    speed: [1, 4],
    grav: -4.5,
    drag: 1.7,
    wind: 0.5,
    flutter: 2.2,
    lie: true,
    in: 0.06,
    out: 0.75,
    long: [1, 0.14, 0.72],
    spin: 300,
  },
  splash: {
    colors: ['#9fc8e6', '#c9e2f2', '#6fa8d0'],
    size: [0.06, 0.16],
    life: [0.4, 0.8],
    vy: [3, 7],
    speed: [1, 4],
    grav: -18,
    drag: 0.6,
    in: 0.05,
    out: 0.55,
    spin: 200,
  },
  // Chunks of beast: small, in the beast's fur and meat (FxSystem.meat), each a little lighter or darker (grain),
  // landing within about 2 m: a readable voxel pop, not slabs thrown into the sky.
  gib: {
    colors: ['#7a2a1a', '#9e3324', '#5a1e14'],
    size: [0.04, 0.12],
    life: [1.1, 1.9],
    vy: [1.5, 4],
    speed: [1.5, 4.5],
    grain: 0.16,
    grav: -19,
    drag: 0.5,
    bounce: 0.35,
    in: 0.03,
    out: 0.8,
    spin: 600,
  },
  hit: {
    colors: ['#fffbe8', '#ffe9a8', '#ffd0a0'],
    size: [0.05, 0.11],
    life: [0.14, 0.3],
    vy: [0.5, 2.5],
    speed: [3, 9],
    drag: 6,
    in: 0.1,
    out: 0.4,
    glow: true,
    spin: 500,
  },
  crit: {
    colors: ['#fffbe8', '#ffe58a', '#f2a93b', '#ff7a3a'],
    size: [0.07, 0.15],
    life: [0.22, 0.45],
    vy: [1, 4],
    speed: [5, 13],
    drag: 5,
    in: 0.08,
    out: 0.4,
    glow: true,
    long: [0.5, 0.5, 2.2],
    spin: 200,
    face: true,
  },
  shard: {
    colors: ['#b06bff', '#8a4fe0', '#3fe0d0', '#d6c2ff'],
    size: [0.05, 0.13],
    life: [0.6, 1.2],
    vy: [1.5, 4.5],
    speed: [2, 6],
    grav: -15,
    drag: 0.6,
    bounce: 0.4,
    in: 0.03,
    out: 0.7,
    glow: true,
    long: [0.5, 0.5, 1.2],
    spin: 700,
  },
  plate: {
    colors: ['#6f7378', '#4a4c50', '#8d9498'],
    size: [0.1, 0.22],
    life: [1.4, 2.2],
    vy: [2, 4.5],
    speed: [2, 5],
    grain: 0.12,
    grav: -19,
    drag: 0.3,
    bounce: 0.4,
    in: 0.02,
    out: 0.85,
    long: [1.4, 0.3, 1],
    spin: 520,
  },
  fire: {
    ramp: ['#ffe58a', '#ffc94a', '#f2a93b', '#e8742a', '#c8321c', '#7a2a14'],
    size: [0.15, 0.3],
    life: [0.4, 0.85],
    vy: [1.5, 3.2],
    speed: [0.5, 2.5],
    drag: 1.6,
    in: 0.08,
    grow: 0.8,
    out: 0.2,
    glow: true,
    turn: 120,
  },
  blast: {
    ramp: ['#fffbe8', '#ffe58a', '#ffc94a', '#f2a93b', '#e8742a', '#c8321c', '#5a2a1a'],
    size: [0.3, 0.75],
    life: [0.35, 0.75],
    vy: [1, 5],
    speed: [4, 13],
    drag: 3.5,
    in: 0.08,
    grow: 1.5,
    out: 0.3,
    glow: true,
    turn: 160,
  },
  smoke: {
    colors: ['#6f675c', '#5c554c', '#857c6e'],
    to: '#3c3833',
    size: [0.35, 0.8],
    life: [1.2, 2.4],
    vy: [1.2, 2.6],
    speed: [0.6, 3],
    drag: 1.2,
    wind: 0.8,
    in: 0.1,
    grow: 2.2,
    out: 0.35,
    turn: 30,
  },
  ember: {
    ramp: ['#ffe9a8', '#f2a93b', '#e8742a', '#c8321c'],
    size: [0.04, 0.09],
    life: [0.9, 1.9],
    vy: [2, 6],
    speed: [2, 8],
    grav: -5,
    drag: 0.6,
    wind: 0.5,
    flutter: 1.6,
    in: 0.05,
    out: 0.6,
    glow: true,
  },
  energy: {
    colors: ['#3fe0d0', '#8ff5e6', '#fffbe8', '#b06bff'],
    size: [0.05, 0.14],
    life: [0.25, 0.6],
    vy: [0.5, 3],
    speed: [2, 9],
    drag: 4,
    in: 0.1,
    out: 0.4,
    glow: true,
    spin: 600,
  },
  goo: {
    colors: ['#8a9a3a', '#62782a', '#b3b84a'],
    size: [0.05, 0.13],
    life: [0.5, 1],
    vy: [1.5, 4],
    speed: [1.5, 4.5],
    grav: -16,
    drag: 0.6,
    in: 0.05,
    out: 0.6,
    spin: 300,
  },
  sparkle: {
    colors: ['#fffbe8', '#ffe9a8', '#f2a93b', '#ffd75a'],
    size: [0.08, 0.17],
    life: [0.55, 1.05],
    vy: [0.6, 1.8],
    speed: [0.2, 1.4],
    drag: 2.2,
    in: 0.14,
    out: 0.45,
    glow: true,
    long: [1, 1, 0.3],
    tilt: 45,
    turn: 520,
    blink: 9,
  },
  heal: {
    colors: ['#9fe08a', '#d6f2b0', '#fffbe8'],
    size: [0.07, 0.14],
    life: [0.6, 1.1],
    vy: [1.2, 2.6],
    speed: [0.2, 1.2],
    drag: 1.6,
    in: 0.14,
    out: 0.5,
    glow: true,
    tilt: 45,
    turn: 300,
  },
  trail: {
    colors: ['#fffbe8'],
    size: [0.05, 0.09],
    life: [0.18, 0.3],
    vy: [0, 0],
    speed: [0, 0.3],
    in: 0.05,
    out: 0.2,
    glow: true,
  },
  confetti: {
    colors: ['#c8321c', '#f2a93b', '#fffbe8', '#6c7b25', '#4d5a8c', '#dfa126'],
    size: [0.12, 0.22],
    life: [1.3, 2.1],
    vy: [4, 8],
    speed: [3, 8],
    grav: -9.5,
    drag: 1.5,
    flutter: 2.6,
    lie: true,
    in: 0.04,
    out: 0.8,
    long: [1, 0.12, 0.6],
    spin: 520,
    glow: true,
  },
};
// Impact sizing (FxSystem.impact): the most a far hit's star and dust may grow, the most its debris may grow,
// the range past which no dust puff is drawn, and the dust's life share (dust lives 0.5-1 s; x0.5 is under 0.5 s).
var IMPACT_FAR_PUFF = 1.2;
var IMPACT_FAR_DEBRIS = 1.6;
var IMPACT_DUST_RANGE = 15;
var IMPACT_DUST_LIFE = 0.5;
// Beast chunks (FxSystem.meat): two meat reds, and the grey palette mobs.js gives a beast without one.
var MEAT = ['#7a2a1a', '#a3372a'];
var GREY_FALLBACK = ['#5b5a62', '#37363c'];
var RING_SEGMENTS = 28;
var RING_HALF = Math.tan(Math.PI / RING_SEGMENTS) * 1.03;
var FACES = [
  [0, 1, 1, 2],
  [0, -1, 2, 1],
  [1, 1, 2, 0],
  [1, -1, 0, 2],
  [2, 1, 0, 1],
  [2, -1, 1, 0],
];
var FACE_SHADE = [0.86, 0.7, 1, 0.6, 0.78, 0.92];
var DEG2RAD = Math.PI / 180;
var hexCache = /* @__PURE__ */ new Map();
function hexToRgb(hex) {
  let rgb = hexCache.get(hex);
  if (!rgb) {
    const num = parseInt(hex.slice(1), 16);
    rgb = [(num >> 16) & 255, (num >> 8) & 255, num & 255];
    hexCache.set(hex, rgb);
  }
  return rgb;
}
var ONE = [1, 1, 1];
var EMPTY_OPTS = {};
var NOOP = () => {};

// Bullet holes, splats and scorches that stay on terrain and fixed solids. A ring buffer of slots: the oldest mark
// is overwritten. Until the decal atlas exists every mark is a few flat voxel boxes (the particle style); once
// `textures/decals.png` is in the manifest, `setAtlas` switches every mark to one textured quad.
var DECAL_SLOTS = 256;
var DECAL_BOXES = 4; // boxes per mark in box mode
var DECAL_STRIDE = 7; // floats per vertex: position 3, normal 1 (packed), uv 2, colour 1 (packed)
var HOLE_LOOK = {
  wood: ['#3a2414', '#c8935a'],
  stone: ['#34363d', '#b4b7bf'],
  metal: ['#2a2c30', '#9aa1a8'],
  ground: ['#3b2b1c', '#7a5e3e'],
};
// Atlas layout (textures/decals.png + decals.json from the art hand-off): 4 × 4 cells of 64 px, row-major from
// the top left. Colours are final (no tint). Holes by the surface's material family, splats by the land or beast
// family (`family`: woods, marsh, shard), scorch for small burns and crater for blasts.
var DECAL_CELLS = {
  hole_wood: [0, 1],
  hole_stone: [2, 3],
  hole_ground: [4, 5],
  hole_metal: [6, 7],
  scorch: [8],
  crater: [9],
  splat_woods: [10, 11],
  splat_marsh: [12, 13],
  splat_shard: [14, 15],
};
// Cell quad size per mark size: the painted holes fill about 35 of 64 px (an 11 cm hole on a 0.22 m quad at the
// default 0.1), splats about 53 px, scorch and crater about 60 px.
var DECAL_QUAD = { hole: 2.2, splat: 1.25, scorch: 1.6, crater: 1.375 };
var HOLE_SURF = { wood: 'wood', stone: 'stone', rock: 'stone', metal: 'metal', iron: 'metal', ground: 'ground', dirt: 'ground' };
class DecalLayer {
  constructor(engine) {
    this.engine = engine;
    this.marks = [];
    this.next = 0;
    this.atlas = null;
    this.checked = false;
    const device = engine.app.graphicsDevice,
      quads = DECAL_SLOTS * DECAL_BOXES * 6;
    this.format = new pc.VertexFormat(device, [
      { semantic: pc.SEMANTIC_POSITION, components: 3, type: pc.TYPE_FLOAT32 },
      { semantic: pc.SEMANTIC_NORMAL, components: 4, type: pc.TYPE_INT8, normalize: true },
      { semantic: pc.SEMANTIC_TEXCOORD0, components: 2, type: pc.TYPE_FLOAT32 },
      { semantic: pc.SEMANTIC_COLOR, components: 4, type: pc.TYPE_UINT8, normalize: true },
    ]);
    this.vb = new pc.VertexBuffer(device, this.format, quads * 4, { usage: pc.BUFFER_DYNAMIC });
    const indices = new Uint16Array(quads * 6);
    for (let q = 0, c = 0; q < quads; q++) {
      const b = q * 4;
      indices.set([b, b + 1, b + 2, b, b + 2, b + 3], c);
      c += 6;
    }
    this.ib = new pc.IndexBuffer(device, pc.INDEXFORMAT_UINT16, indices.length, pc.BUFFER_STATIC, indices.buffer);
    const storage = this.vb.lock();
    this._f32 = new Float32Array(storage);
    this._u32 = new Uint32Array(storage);
    this._f32.fill(0);
    this.vb.unlock();
    this.material = this._boxMaterial();
    const mesh = new pc.Mesh(device);
    mesh.vertexBuffer = this.vb;
    mesh.indexBuffer[0] = this.ib;
    mesh.primitive[0] = { type: pc.PRIMITIVE_TRIANGLES, base: 0, count: 0, indexed: true };
    mesh.aabb = new pc.BoundingBox(new pc.Vec3(0, 0, 0), new pc.Vec3(1e5, 1e5, 1e5));
    this.root = ent('decals');
    this.mi = new pc.MeshInstance(mesh, this.material, this.root);
    this.mi.cull = false;
    this.mi.castShadows = false;
    this.mi.receiveShadows = true;
    this.mi.visible = false;
    this.root.addComponent('render', { type: 'asset', meshInstances: [this.mi], castShadows: false });
    engine.app.root.addChild(this.root);
  }
  _boxMaterial() {
    const m = new pc.StandardMaterial();
    m.name = 'decal_box';
    m.diffuse = new pc.Color(1, 1, 1);
    m.diffuseVertexColor = true;
    m.diffuseVertexColorChannel = 'rgb';
    m.vertexColorGamma = true;
    m.gloss = 0.08;
    m.useMetalness = true;
    m.metalness = 0;
    m.cull = pc.CULLFACE_NONE;
    m.update();
    return m;
  }
  // Switch to the painted atlas (4 × 4 cells, see DECAL_CELLS): one alpha-tested quad per mark.
  setAtlas(texture) {
    if (!texture) return;
    texture.addressU = pc.ADDRESS_CLAMP_TO_EDGE;
    texture.addressV = pc.ADDRESS_CLAMP_TO_EDGE;
    // nearest, no blending between mips (the cells must not bleed into each other)
    texture.minFilter = pc.FILTER_NEAREST_MIPMAP_NEAREST;
    texture.magFilter = pc.FILTER_NEAREST;
    const m = new pc.StandardMaterial();
    m.name = 'decal_atlas';
    m.diffuse = new pc.Color(1, 1, 1);
    m.diffuseMap = texture;
    m.diffuseVertexColor = true;
    m.diffuseVertexColorChannel = 'rgb';
    m.vertexColorGamma = true;
    m.opacityMap = texture;
    m.opacityMapChannel = 'a';
    m.alphaTest = 0.5;
    m.gloss = 0.1;
    m.useMetalness = true;
    m.metalness = 0;
    m.cull = pc.CULLFACE_NONE;
    m.update();
    this.atlas = texture;
    this.material = m;
    this.mi.material = m;
    this._f32.fill(0);
    this.marks.forEach((mark, slot) => this._write(slot, mark));
    this._upload(0, DECAL_SLOTS);
  }
  get quadsPerMark() {
    return this.atlas ? 1 : DECAL_BOXES * 6;
  }
  add(kind, x, y, z, nx, ny, nz, size, extra, family = null) {
    if (!this.checked) {
      this.checked = true;
      const tex = this.engine.tex && this.engine.tex('decals');
      if (tex) this.setAtlas(tex);
    }
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    // A tangent frame on the surface, turned at random around the normal.
    let tx = Math.abs(ny) < 0.95 ? -nz : 1,
      ty = 0,
      tz = Math.abs(ny) < 0.95 ? nx : 0;
    const tl = Math.hypot(tx, ty, tz) || 1;
    tx /= tl;
    tz /= tl;
    const bx = ny * tz - nz * ty,
      by = nz * tx - nx * tz,
      bz = nx * ty - ny * tx,
      a = Math.random() * Math.PI * 2,
      ca = Math.cos(a),
      sa = Math.sin(a),
      mark = {
        kind,
        x: x + nx * 0.008,
        y: y + ny * 0.008,
        z: z + nz * 0.008,
        n: [nx, ny, nz],
        u: [tx * ca + bx * sa, ty * ca + by * sa, tz * ca + bz * sa],
        v: [bx * ca - tx * sa, by * ca - ty * sa, bz * ca - tz * sa],
        size,
        extra,
        family,
        seed: Math.random(),
      };
    const slot = this.next;
    this.next = (this.next + 1) % DECAL_SLOTS;
    this.marks[slot] = mark;
    this._write(slot, mark);
    this._upload(slot, 1);
    this.mi.mesh.primitive[0].count = this.marks.length * this.quadsPerMark * 6;
    this.mi.visible = true;
  }
  clear() {
    this.marks.length = 0;
    this.next = 0;
    this.mi.visible = false;
    this.mi.mesh.primitive[0].count = 0;
  }
  _upload(slot, count) {
    const bytes = this.format.size * 4 * this.quadsPerMark;
    this.vb.unlock(slot * bytes, count * bytes);
  }
  _colors(mark) {
    if (mark.kind === 'hole') {
      return HOLE_LOOK[mark.extra] || HOLE_LOOK.ground;
    }
    if (mark.kind === 'scorch') {
      return ['#1d1a17', '#2e2925'];
    }
    // Splats: the beast's own colours, darkened, as if wet.
    const cols = mark.extra && mark.extra.length ? mark.extra : ['#5b3a2a'];
    return [cols[(mark.seed * 7) % cols.length | 0], cols[(mark.seed * 13) % cols.length | 0]].map((hex) => {
      const rgb = hexToRgb(hex);
      return [rgb[0] * 0.5, rgb[1] * 0.42, rgb[2] * 0.42];
    });
  }
  _write(slot, mark) {
    const per = this.quadsPerMark,
      base = slot * per,
      cols = this._colors(mark).map((c) => (typeof c === 'string' ? hexToRgb(c) : c));
    let quad = base;
    const s = mark.size;
    if (this.atlas) {
      // A blast leaves a crater, a beam or a small burn a scorch.
      const look = mark.kind === 'scorch' && s >= 0.9 ? 'crater' : mark.kind,
        name =
          look === 'hole'
            ? 'hole_' + (HOLE_SURF[mark.extra] || 'ground')
            : look === 'splat'
              ? 'splat_' + (DECAL_CELLS['splat_' + mark.family] ? mark.family : 'woods')
              : look,
        cells = DECAL_CELLS[name] || DECAL_CELLS.hole_ground,
        cell = cells[(mark.seed * cells.length) | 0],
        quadSize = s * (DECAL_QUAD[look] || 1.3);
      this._quad(quad, mark, 0, 0, quadSize, quadSize, cell, [255, 255, 255]);
      return;
    }
    // Box mode: a dark core and a few lighter chips (holes), or a cluster of flat blobs (splats, scorch).
    const pieces = [];
    if (mark.kind === 'hole') {
      pieces.push([0, 0, s, s, 0]);
      for (let i = 0; i < 3; i++) {
        const ang = mark.seed * 6.283 + i * 2.1,
          r = s * 0.62;
        pieces.push([Math.cos(ang) * r, Math.sin(ang) * r, s * 0.32, s * 0.22, 1]);
      }
    } else {
      for (let i = 0; i < DECAL_BOXES; i++) {
        const ang = mark.seed * 6.283 + i * 1.9,
          r = i === 0 ? 0 : s * (0.35 + ((mark.seed * (i + 3) * 17) % 1) * 0.35),
          k = i === 0 ? 1 : 0.38 + ((mark.seed * (i + 5) * 11) % 1) * 0.3;
        pieces.push([Math.cos(ang) * r, Math.sin(ang) * r, s * k, s * k * 0.75, i === 0 ? 0 : 1]);
      }
    }
    for (let i = 0; i < DECAL_BOXES; i++) {
      const p = pieces[i];
      if (!p) {
        for (let f = 0; f < 6; f++) this._quad(quad++, mark, 0, 0, 0, 0, -1, cols[0]);
        continue;
      }
      this._box(quad, mark, p[0], p[1], p[2], p[3], cols[p[4]] || cols[0]);
      quad += 6;
    }
  }
  // One flat box (6 quads) on the surface: half sizes hu × hv, 4 mm thick.
  _box(quad, mark, ou, ov, su, sv, rgb) {
    const [ux, uy, uz] = mark.u,
      [vx, vy, vz] = mark.v,
      [nx, ny, nz] = mark.n,
      hu = su / 2,
      hv = sv / 2,
      hn = 0.002,
      cx = mark.x + ux * ou + vx * ov,
      cy = mark.y + uy * ou + vy * ov,
      cz = mark.z + uz * ou + vz * ov,
      axes = [
        [ux * hu, uy * hu, uz * hu],
        [vx * hv, vy * hv, vz * hv],
        [nx * hn, ny * hn, nz * hn],
      ],
      units = [mark.u, mark.v, mark.n];
    for (let face = 0; face < 6; face++) {
      const fd = FACES[face],
        a = axes[fd[0]],
        sign = fd[1],
        t1 = axes[fd[2]],
        t2 = axes[fd[3]],
        unit = units[fd[0]];
      this._corners(quad + face, cx + a[0] * sign, cy + a[1] * sign, cz + a[2] * sign, t1, t2, [unit[0] * sign, unit[1] * sign, unit[2] * sign], 0, 0, 1, 1, rgb);
    }
  }
  _quad(quad, mark, ou, ov, su, sv, cell, rgb) {
    if (cell < 0) {
      this._corners(quad, 0, -9999, 0, [0, 0, 0], [0, 0, 0], mark.n, 0, 0, 0, 0, rgb);
      return;
    }
    const [ux, uy, uz] = mark.u,
      [vx, vy, vz] = mark.v,
      col = cell % 4,
      row = (cell / 4) | 0,
      // v runs down the image unless the texture was flipped on upload
      flip = !!(this.atlas && this.atlas.flipY),
      vTop = flip ? 1 - row / 4 : row / 4,
      vBottom = flip ? 1 - (row + 1) / 4 : (row + 1) / 4;
    this._corners(
      quad,
      mark.x + ux * ou + vx * ov,
      mark.y + uy * ou + vy * ov,
      mark.z + uz * ou + vz * ov,
      [(ux * su) / 2, (uy * su) / 2, (uz * su) / 2],
      [(vx * sv) / 2, (vy * sv) / 2, (vz * sv) / 2],
      mark.n,
      col / 4,
      vBottom,
      (col + 1) / 4,
      vTop,
      rgb,
    );
  }
  _corners(quad, cx, cy, cz, t1, t2, n, u0, v0, u1, v1, rgb) {
    const f32 = this._f32,
      u32 = this._u32,
      normal = (((n[0] * 127) & 255) | (((n[1] * 127) & 255) << 8) | (((n[2] * 127) & 255) << 16)) >>> 0,
      color = ((rgb[0] & 255) | ((rgb[1] & 255) << 8) | ((rgb[2] & 255) << 16) | 4278190080) >>> 0,
      corners = [
        [-1, -1, u0, v0],
        [1, -1, u1, v0],
        [1, 1, u1, v1],
        [-1, 1, u0, v1],
      ];
    let o = quad * 4 * DECAL_STRIDE;
    for (const [a, b, u, v] of corners) {
      f32[o] = cx + t1[0] * a + t2[0] * b;
      f32[o + 1] = cy + t1[1] * a + t2[1] * b;
      f32[o + 2] = cz + t1[2] * a + t2[2] * b;
      u32[o + 3] = normal;
      f32[o + 4] = u;
      f32[o + 5] = v;
      u32[o + 6] = color;
      o += DECAL_STRIDE;
    }
  }
}

class FxSystem {
  constructor(engine, maxParticles = 2600) {
    this.engine = engine;
    this.max = Math.min(maxParticles, 2700);
    this.live = [];
    this.free = [];
    this.tweens = [];
    this._scale = /* @__PURE__ */ new Map();
    this._ax = new Float32Array(9);
    this._nx = new Float32Array(9);
    this.floorAt = null;
    // Gib palettes per beast palette (meat()).
    this._meat = new WeakMap();
    this.wind = () => 1;
    this.calm = false;
    // Hit-stop: debris, beasts and projectiles (Game wraps their updates) run at stopScale for stopT real seconds.
    // The player, the gun, tracers and lights never slow down.
    this.stopT = 0;
    this.stopScale = 1;
    // Called on a casing's first bounce: (x, y, z)
    this.onTink = null;
    try {
      const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.calm = motionQuery.matches;
      motionQuery.addEventListener('change', (change) => {
        this.calm = change.matches;
      });
    } catch {}
    this._build();
    this._lights();
    this.decals = new DecalLayer(engine);
    engine.onFrame((dt) => this.update(dt));
  }
  get worldScale() {
    return this.stopT > 0 ? this.stopScale : 1;
  }
  hitStop(duration, scale = 0.05) {
    if (this.calm) return;
    this.stopScale = this.stopT > 0 ? Math.min(this.stopScale, scale) : scale;
    this.stopT = Math.max(this.stopT, duration);
  }
  // kind: 'hole' (extra = surface), 'splat' (extra = palette for the voxel fallback, family = the beast's land:
  // woods, marsh, shard), 'scorch' (size 0.9 and up draws a blast crater)
  decal(kind, x, y, z, nx, ny, nz, size = 0.1, extra = null, family = null) {
    this.decals.add(kind, x, y, z, nx, ny, nz, size, extra, family);
  }
  _build() {
    const app = this.engine.app,
      device = app.graphicsDevice,
      maxParticles = this.max,
      vertexFormat = new pc.VertexFormat(device, [
        {
          semantic: pc.SEMANTIC_POSITION,
          components: 3,
          type: pc.TYPE_FLOAT32,
        },
        {
          semantic: pc.SEMANTIC_NORMAL,
          components: 4,
          type: pc.TYPE_INT8,
          normalize: true,
        },
        {
          semantic: pc.SEMANTIC_COLOR,
          components: 4,
          type: pc.TYPE_UINT8,
          normalize: true,
        },
      ]);
    this.vb = new pc.VertexBuffer(device, vertexFormat, maxParticles * 24, {
      usage: pc.BUFFER_DYNAMIC,
    });
    const indices = new Uint16Array(maxParticles * 36);
    for (let face = 0, cursor = 0; face < maxParticles * 6; face++) {
      const base = face * 4;
      indices[cursor++] = base;
      indices[cursor++] = base + 1;
      indices[cursor++] = base + 2;
      indices[cursor++] = base;
      indices[cursor++] = base + 2;
      indices[cursor++] = base + 3;
    }
    const indexBuffer = new pc.IndexBuffer(device, pc.INDEXFORMAT_UINT16, indices.length, pc.BUFFER_STATIC, indices.buffer),
      makeMaterial = (glow) => {
        const mat = new pc.StandardMaterial();
        mat.name = glow ? 'fx_glow' : 'fx_lit';
        mat.vertexColorGamma = true;
        mat.cull = pc.CULLFACE_NONE;
        mat.gloss = 0.05;
        mat.metalness = 0;
        mat.useMetalness = true;
        if (glow) {
          mat.useLighting = false;
          mat.useFog = false;
          mat.diffuse = new pc.Color(0, 0, 0);
          mat.emissive = new pc.Color(1, 1, 1);
          mat.emissiveVertexColor = true;
          mat.emissiveVertexColorChannel = 'rgb';
          mat.emissiveIntensity = 2.2;
        } else {
          mat.diffuse = new pc.Color(1, 1, 1);
          mat.diffuseVertexColor = true;
          mat.diffuseVertexColorChannel = 'rgb';
          mat.emissive = new pc.Color(1, 1, 1);
          mat.emissiveVertexColor = true;
          mat.emissiveVertexColorChannel = 'rgb';
          mat.emissiveIntensity = 0.14;
        }
        mat.update();
        return mat;
      },
      root = (this.root = ent('fx')),
      makeMeshInstance = (glow) => {
        const mesh = new pc.Mesh(device);
        mesh.vertexBuffer = this.vb;
        mesh.indexBuffer[0] = indexBuffer;
        mesh.primitive[0] = {
          type: pc.PRIMITIVE_TRIANGLES,
          base: 0,
          count: 0,
          indexed: true,
        };
        mesh.aabb = new pc.BoundingBox(new pc.Vec3(0, 0, 0), new pc.Vec3(1e5, 1e5, 1e5));
        const meshInstance = new pc.MeshInstance(mesh, makeMaterial(glow), root);
        meshInstance.cull = false;
        meshInstance.castShadows = false;
        meshInstance.receiveShadows = false;
        meshInstance.visible = false;
        return meshInstance;
      };
    this.miLit = makeMeshInstance(false);
    this.miGlow = makeMeshInstance(true);
    root.addComponent('render', {
      type: 'asset',
      meshInstances: [this.miLit, this.miGlow],
      castShadows: false,
      receiveShadows: false,
    });
    app.root.addChild(root);
    this._views();
  }
  _views() {
    const storage = this.vb.lock();
    this._buf = storage;
    this._f32 = new Float32Array(storage);
    this._u32 = new Uint32Array(storage);
    this.vb.unlock();
  }
  _lights() {
    this.lights = [];
    for (let i = 0; i < 4; i++) {
      const entity = ent('fx_light');
      entity.addComponent('light', {
        type: 'omni',
        color: new pc.Color(1, 0.8, 0.5),
        intensity: 0,
        range: 8,
        castShadows: false,
        falloffMode: pc.LIGHTFALLOFF_INVERSESQUARED,
      });
      entity.light.layers = [...entity.light.layers, this.engine.viewLayer.id];
      entity.enabled = false;
      this.engine.app.root.addChild(entity);
      this.lights.push({
        e: entity,
        t: 0,
        dur: 0,
        power: 0,
      });
    }
  }
  flash(x, y, z, color = '#ffc94a', intensity = 3, range = 9, dur = 0.07) {
    let light = this.lights.find((candidate) => candidate.t >= candidate.dur);
    if (!light) {
      light = this.lights.reduce((best, candidate) => (best.dur - best.t < candidate.dur - candidate.t ? best : candidate));
    }
    const rgb = hexToRgb(color);
    light.e.setPosition(x, y, z);
    light.e.light.color = new pc.Color(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255);
    light.e.light.range = range;
    light.e.light.intensity = intensity;
    light.e.enabled = true;
    light.t = 0;
    light.dur = dur;
    light.power = intensity;
    // Rendered once at full power before it starts to fade (gameplay runs before this update in a frame).
    light.fresh = true;
  }
  shake(amount) {
    if (!this.calm) {
      this.engine.shake(amount);
    }
  }
  burst(kind, originX, originY, originZ, count = 8, scale = 1, opts = null) {
    const def = PARTICLE_KINDS[kind];
    if (!def) {
      return;
    }
    let cfg = opts || EMPTY_OPTS,
      colors = cfg.colors || def.colors,
      speedMul = cfg.speed || 1,
      lifeMul = cfg.life || 1,
      upMul = cfg.up === void 0 ? 1 : cfg.up,
      floorY = cfg.floor !== void 0 ? cfg.floor : (this.floorAt ? this.floorAt(originX, originZ) : 0) + 0.03,
      dirX = 0,
      dirY = 1,
      dirZ = 0,
      coneAngle = -1;
    if (cfg.dir) {
      const dirLen = Math.hypot(cfg.dir[0], cfg.dir[1], cfg.dir[2]) || 1;
      dirX = cfg.dir[0] / dirLen;
      dirY = cfg.dir[1] / dirLen;
      dirZ = cfg.dir[2] / dirLen;
      coneAngle = (cfg.angle === void 0 ? 26 : cfg.angle) * DEG2RAD;
    }
    const spreadRadius = cfg.radius || 0;
    for (let idx = 0; idx < count; idx++) {
      if (this.live.length >= this.max) {
        return;
      }
      let part = this.free.pop() || {},
        size = lerp(def.size[0], def.size[1], Math.random()) * scale * (cfg.size || 1),
        azimuth = Math.random() * Math.PI * 2,
        cosAz = Math.cos(azimuth),
        sinAz = Math.sin(azimuth),
        px = originX,
        py = originY,
        pz = originZ,
        vx,
        vy,
        vz,
        speed =
          lerp(def.speed ? def.speed[0] : 0, def.speed ? def.speed[1] : 1, Math.random()) * speedMul * (def.grav ? Math.sqrt(scale) : 1);
      if (coneAngle >= 0) {
        let polar = Math.sqrt(Math.random()) * coneAngle,
          sinPolar = Math.sin(polar),
          cosPolar = Math.cos(polar),
          sideX = dirZ,
          sideY = 0,
          sideZ = -dirX,
          sideLen = Math.hypot(sideX, sideZ);
        if (sideLen < 1e-3) {
          sideX = 1;
          sideZ = 0;
          sideLen = 1;
        }
        sideX /= sideLen;
        sideZ /= sideLen;
        const crossX = dirY * sideZ - dirZ * sideY,
          crossY = dirZ * sideX - dirX * sideZ,
          crossZ = dirX * sideY - dirY * sideX;
        vx = (dirX * cosPolar + (sideX * cosAz + crossX * sinAz) * sinPolar) * speed;
        vy = (dirY * cosPolar + (sideY * cosAz + crossY * sinAz) * sinPolar) * speed;
        vz = (dirZ * cosPolar + (sideZ * cosAz + crossZ * sinAz) * sinPolar) * speed;
        if (!cfg.flat) {
          vy += lerp(def.vy[0], def.vy[1], Math.random()) * upMul * 0.35;
        }
      } else {
        const elevation = (Math.random() - 0.3) * 1.6,
          cosElev = Math.cos(elevation);
        vx = cosAz * cosElev * speed;
        vz = sinAz * cosElev * speed;
        vy = Math.sin(elevation) * speed * 0.5 + lerp(def.vy[0], def.vy[1], Math.random()) * upMul;
      }
      if (spreadRadius) {
        const spreadDist = Math.sqrt(Math.random()) * spreadRadius,
          spreadAngle = Math.random() * Math.PI * 2;
        px += Math.cos(spreadAngle) * spreadDist;
        pz += Math.sin(spreadAngle) * spreadDist;
        if (cfg.ball) {
          py += (Math.random() - 0.5) * spreadRadius;
        }
      }
      part.K = def;
      part.type = 0;
      part.rest = 0;
      part.tinked = 0;
      part.glow = !!def.glow;
      part.s = size;
      part.life = lerp(def.life[0], def.life[1], Math.random()) * lifeMul;
      part.t = cfg.delay ? -Math.random() * cfg.delay : 0;
      part.x = px;
      part.y = py;
      part.z = pz;
      part.vx = vx + (cfg.vel ? cfg.vel[0] : 0);
      part.vy = vy + (cfg.vel ? cfg.vel[1] : 0);
      part.vz = vz + (cfg.vel ? cfg.vel[2] : 0);
      part.fy = Math.min(floorY, py);
      part.ph = Math.random() * 6.283;
      const stretch = def.long || ONE;
      part.lx = stretch[0];
      part.ly = stretch[1];
      part.lz = stretch[2];
      if (def.spin) {
        part.rx = Math.random() * 6.283;
        part.ry = Math.random() * 6.283;
        part.rz = Math.random() * 6.283;
        part.wx = (Math.random() - 0.5) * 2 * def.spin * DEG2RAD;
        part.wy = (Math.random() - 0.5) * 2 * def.spin * DEG2RAD;
        part.wz = (Math.random() - 0.5) * def.spin * DEG2RAD;
      } else {
        part.rx = 0;
        part.rz = (def.tilt || 0) * DEG2RAD;
        part.ry = def.turn || def.tilt ? Math.random() * 6.283 : 0;
        part.wx = 0;
        part.wz = 0;
        part.wy = def.turn ? (Math.random() < 0.5 ? -1 : 1) * def.turn * DEG2RAD * (0.6 + Math.random() * 0.8) : 0;
      }
      const rgb = hexToRgb(colors ? colors[(Math.random() * colors.length) | 0] : def.ramp[0]);
      if (def.grain) {
        // Each chunk a shade lighter or darker, as the noise grain varies across a beast's voxels.
        const k = 1 + (Math.random() * 2 - 1) * def.grain;
        part.r = Math.min(255, rgb[0] * k) | 0;
        part.g = Math.min(255, rgb[1] * k) | 0;
        part.b = Math.min(255, rgb[2] * k) | 0;
      } else {
        part.r = rgb[0];
        part.g = rgb[1];
        part.b = rgb[2];
      }
      this.live.push(part);
    }
  }
  tracer(x0, y0, z0, x1, y1, z1, color = '#ffe9a8', width = 0.03, speed = 260, streakLength = 5) {
    if (this.live.length >= this.max) {
      return;
    }
    const dx = x1 - x0,
      dy = y1 - y0,
      dz = z1 - z0,
      dist = Math.hypot(dx, dy, dz);
    if (dist < 0.5) {
      return;
    }
    const part = this.free.pop() || {},
      rgb = hexToRgb(color);
    part.type = 2;
    part.K = null;
    part.glow = true;
    part.rest = 0;
    part.x = x0;
    part.y = y0;
    part.z = z0;
    part.dx = dx / dist;
    part.dy = dy / dist;
    part.dz = dz / dist;
    part.d = dist;
    part.len = Math.min(streakLength, dist * 0.6);
    part.s = width;
    part.v = speed;
    // First drawn frame: the streak starts at the muzzle; it ends with its tail on the hit point.
    part.t = 0;
    part.fresh = true;
    part.life = dist / speed + 0.02;
    part.r = rgb[0];
    part.g = rgb[1];
    part.b = rgb[2];
    this.live.push(part);
  }
  bolt(x0, y0, z0, x1, y1, z1, color = '#c98bff', width = 0.05, life = 0.08, jitter = 0.35) {
    let dist = Math.hypot(x1 - x0, y1 - y0, z1 - z0),
      segments = clamp(Math.round(dist / 1.6), 1, 14),
      rgb = hexToRgb(color),
      prevX = x0,
      prevY = y0,
      prevZ = z0;
    for (let i = 1; i <= segments; i++) {
      if (this.live.length >= this.max) {
        return;
      }
      const frac = i / segments,
        wobble = i === segments ? 0 : jitter * Math.min(1, dist / 6),
        jointX = lerp(x0, x1, frac) + (Math.random() - 0.5) * 2 * wobble,
        jointY = lerp(y0, y1, frac) + (Math.random() - 0.5) * 2 * wobble,
        jointZ = lerp(z0, z1, frac) + (Math.random() - 0.5) * 2 * wobble,
        segX = jointX - prevX,
        segY = jointY - prevY,
        segZ = jointZ - prevZ,
        segLen = Math.hypot(segX, segY, segZ) || 1e-3,
        part = this.free.pop() || {};
      part.type = 3;
      part.K = null;
      part.glow = true;
      part.rest = 0;
      part.x = (prevX + jointX) / 2;
      part.y = (prevY + jointY) / 2;
      part.z = (prevZ + jointZ) / 2;
      part.dx = segX / segLen;
      part.dy = segY / segLen;
      part.dz = segZ / segLen;
      part.len = segLen;
      part.s = width * (0.7 + Math.random() * 0.6);
      part.t = 0;
      part.life = life * (0.7 + Math.random() * 0.6);
      part.r = rgb[0];
      part.g = rgb[1];
      part.b = rgb[2];
      this.live.push(part);
      prevX = jointX;
      prevY = jointY;
      prevZ = jointZ;
    }
  }
  ring(x, y, z, fromRadius = 0.6, toRadius = 2.4, opts = null) {
    const cfg = opts || EMPTY_OPTS,
      rgb = hexToRgb(cfg.color || '#fffbe8'),
      life = cfg.life || 0.42,
      width = cfg.width || 0.2,
      startAngle = Math.random() * 6.283;
    for (let i = 0; i < RING_SEGMENTS; i++) {
      if (this.live.length >= this.max) {
        return;
      }
      const part = this.free.pop() || {};
      part.K = null;
      part.type = 1;
      part.rest = 0;
      part.glow = !cfg.lit;
      part.t = -(cfg.delay || 0);
      part.life = life;
      part.x = x;
      part.y = y;
      part.z = z;
      part.a = startAngle + (i / RING_SEGMENTS) * Math.PI * 2;
      part.r0 = fromRadius;
      part.r1 = toRadius;
      part.s = width;
      part.h = cfg.height || 0.07;
      part.r = rgb[0];
      part.g = rgb[1];
      part.b = rgb[2];
      this.live.push(part);
    }
  }
  // Bullet or melee hit on the world: small debris per surface and a short hot star, as Counter-Strike does. The
  // particles are opaque voxels, so nothing that sits on the aim point may grow with range: the star and the puff
  // stay within 1.2x (IMPACT_FAR_PUFF), debris that flies off it within 1.6x, and the dust puff is short and left
  // out past IMPACT_DUST_RANGE (there it would only be a block over the shooter's own target).
  impact(surface, x, y, z, nx, ny, nz, strength = 1) {
    const dir = [nx + 1e-4, ny + 0.35, nz],
      cam = this.engine.camera.getPosition(),
      dist = Math.hypot(x - cam.x, y - cam.y, z - cam.z),
      far = clamp(dist / 12, 1, IMPACT_FAR_DEBRIS),
      puff = clamp(dist / 12, 1, IMPACT_FAR_PUFF),
      dust = dist < IMPACT_DUST_RANGE,
      many = (n) => Math.max(1, Math.round(n * strength));
    if (surface !== 'water') {
      this.burst('hit', x, y, z, strength >= 1 ? 2 : 1, 0.75 * puff, {
        dir: dir,
        angle: 70,
        speed: 0.35,
        colors: surface === 'metal' || surface === 'stone' ? ['#fffbe8', '#ffe58a'] : ['#fff3c4', '#e8d6b0'],
      });
    }
    if (surface === 'wood') {
      this.burst('chips', x, y, z, many(5), far, { dir: dir, angle: 50, speed: 0.8 });
      if (dust) this.burst('dust', x, y, z, 1, 0.5 * puff, { dir: dir, angle: 40, life: IMPACT_DUST_LIFE, colors: ['#c8935a', '#a27440'] });
    } else if (surface === 'stone') {
      this.burst('stone', x, y, z, many(4), 0.7 * far, { dir: dir, angle: 50, speed: 0.8 });
      this.burst('spark', x, y, z, many(4), far, { dir: dir, angle: 55 });
      if (dust) this.burst('dust', x, y, z, 1, 0.5 * puff, { dir: dir, angle: 40, life: IMPACT_DUST_LIFE, colors: ['#b9bcc4', '#8f93a0'] });
    } else if (surface === 'metal') {
      this.burst('spark', x, y, z, many(9), 1.2 * far, { dir: dir, angle: 60 });
    } else if (surface === 'water') {
      this.burst('splash', x, y, z, many(7), far, { dir: [0, 1, 0], angle: 30 });
      this.ring(x, y + 0.02, z, 0.1, 0.9, { color: '#c9e2f2', life: 0.4, width: 0.08, lit: true });
    } else if (surface === 'leaf') {
      this.burst('leaves', x, y, z, 3, 0.8, { dir: dir, angle: 70 });
    } else {
      this.burst('dirt', x, y, z, many(6), far, { dir: dir, angle: 45 });
      if (dust) this.burst('dust', x, y, z, strength >= 1 ? 2 : 1, 0.55 * puff, { dir: dir, angle: 35, life: IMPACT_DUST_LIFE });
    }
  }
  explode(x, y, z, radius = 5, tint = null) {
    const scale = radius / 5,
      tintColors = tint ? [tint] : null;
    this.burst(
      'blast',
      x,
      y + 0.4,
      z,
      Math.round(26 * scale),
      1.1 * scale,
      tintColors
        ? {
            colors: ['#fffbe8', tint, tint],
          }
        : null,
    );
    this.burst(
      'ember',
      x,
      y + 0.4,
      z,
      Math.round(18 * scale),
      1.2,
      tintColors
        ? {
            colors: [tint, '#fffbe8'],
          }
        : null,
    );
    this.burst('smoke', x, y + 0.8, z, Math.round(9 * scale), 1 * scale, {
      delay: 0.25,
      speed: 0.6,
    });
    this.burst('dirt', x, y, z, Math.round(16 * scale), 1.5, {
      speed: 1.5,
      up: 1.6,
    });
    this.ring(x, (this.floorAt ? this.floorAt(x, z) : y) + 0.08, z, radius * 0.15, radius * 1.05, {
      color: tint || '#ffe58a',
      life: 0.4,
      width: 0.3 * scale,
    });
    this.ring(x, (this.floorAt ? this.floorAt(x, z) : y) + 0.06, z, radius * 0.1, radius * 0.8, {
      color: '#efe0bf',
      lit: true,
      life: 0.55,
      width: 0.22 * scale,
      delay: 0.04,
    });
    this.flash(x, y + 1, z, tint || '#ffb060', 9 * scale, radius * 3.4, 0.22);
  }
  // Colours for chunks of a beast: its three main fur colours (the mob's baked palette, most-used first) and two
  // meat reds. A beast without a palette (the grey fallback) gets its land's gore and the meat. Cached per palette.
  meat(fur, gore = null) {
    if (!fur) return gore ? [...gore.slice(0, 2), ...MEAT] : MEAT;
    let palette = this._meat.get(fur);
    if (!palette) {
      const own = fur.filter((c) => !GREY_FALLBACK.includes(c)).slice(0, 3);
      palette = own.length ? [...own, ...MEAT] : [...(gore || []).slice(0, 2), ...MEAT];
      this._meat.set(fur, palette);
    }
    return palette;
  }
  gibs(x, y, z, colors, strength = 1, glowColors = null) {
    this.burst('gib', x, y, z, Math.round(6 + 4 * strength), 0.8 + strength * 0.3, {
      colors: colors,
      radius: 0.3 * strength,
      ball: true,
    });
    this.burst('dust', x, y - 0.2, z, Math.round(3 + 2 * strength), 0.8 + strength * 0.3, { life: 0.6 });
    if (glowColors) {
      this.burst('shard', x, y, z, Math.round(3 + 3 * strength), 0.8 + strength * 0.3, {
        colors: glowColors,
      });
    }
  }
  tween(dur, fn, done) {
    const entry = {
      dur: dur,
      fn: fn,
      done: done,
      t: 0,
    };
    this.tweens.push(entry);
    return entry;
  }
  later(delay, done) {
    return this.tween(delay, NOOP, done);
  }
  _scaleTween(entity, dur, fn, done) {
    let prev = this._scale.get(entity),
      base;
    if (prev) {
      base = prev.base;
      prev.dead = true;
    } else {
      base = entity.getLocalScale().clone();
      if (base.x < 1e-3 || base.y < 1e-3 || base.z < 1e-3) {
        base.set(1, 1, 1);
      }
    }
    const entry = this.tween(
      dur,
      (progress) => {
        if (entity.parent) {
          fn(progress, base);
        }
      },
      () => {
        if (this._scale.get(entity) === entry) {
          this._scale.delete(entity);
        }
        if (done) {
          done();
        } else {
          if (entity.parent) {
            entity.setLocalScale(base.x, base.y, base.z);
          }
        }
      },
    );
    entry.base = base;
    this._scale.set(entity, entry);
    fn(0, base);
    return entry;
  }
  pop(entity, from = 0.6, dur = 0.35) {
    this._scaleTween(entity, dur, (progress, base) => {
      const scale = lerp(from, 1, easeOutBack(progress)),
        stretch = 1 + Math.sin(progress * Math.PI) * 0.12 * (from < 1 ? 1 : -1),
        sideScale = scale / Math.sqrt(stretch);
      entity.setLocalScale(base.x * sideScale, base.y * scale * stretch, base.z * sideScale);
    });
  }
  squash(entity, amp = 0.14, dur = 0.28) {
    this._scaleTween(entity, dur, (progress, base) => {
      const wobble = Math.sin(progress * Math.PI * 2.2) * (1 - progress) * amp;
      entity.setLocalScale(base.x * (1 + wobble), base.y * (1 - wobble), base.z * (1 + wobble));
    });
  }
  shrinkAway(entity, dur = 0.3, done = null) {
    this._scaleTween(
      entity,
      dur,
      (progress, base) => {
        const scale = Math.max(1e-3, 1 - progress * progress);
        entity.setLocalScale(base.x * scale, base.y * scale, base.z * scale);
      },
      () => {
        if (done) {
          done();
        } else {
          if (entity.parent) {
            entity.destroy();
          }
        }
      },
    );
  }
  clear() {
    for (const part of this.live) {
      this.free.push(part);
    }
    this.live.length = 0;
    this.tweens.length = 0;
    this._scale.clear();
    this.decals.clear();
    this.stopT = 0;
  }
  update(dt) {
    this.stopT = Math.max(0, this.stopT - dt);
    for (const light of this.lights) {
      if (light.t >= light.dur) {
        if (light.e.enabled) {
          light.e.enabled = false;
        }
        continue;
      }
      if (light.fresh) {
        light.fresh = false;
        light.e.light.intensity = light.power;
        continue;
      }
      light.t += dt;
      const fade = Math.max(0, 1 - light.t / light.dur);
      light.e.light.intensity = light.power * fade * fade;
    }
    this._simulate(dt);
    const tweens = this.tweens;
    for (let idx = tweens.length - 1; idx >= 0; idx--) {
      const entry = tweens[idx];
      if (entry.dead) {
        tweens.splice(idx, 1);
        continue;
      }
      entry.t += dt;
      const progress = Math.min(1, entry.t / entry.dur);
      entry.fn(progress);
      if (progress >= 1) {
        const index = tweens.indexOf(entry);
        if (index >= 0) {
          tweens.splice(index, 1);
        }
        if (entry.done) {
          entry.done();
        }
      }
    }
  }
  _simulate(dt) {
    const live = this.live;
    if (!live.length) {
      if (this.miLit.visible) {
        this.miLit.visible = false;
        this.miGlow.visible = false;
      }
      return;
    }
    let wind = this.wind(),
      windX = wind * 0.92,
      windZ = wind * 0.38,
      litCount = 0;
    const realDt = dt,
      stopDt = dt * this.worldScale;
    for (let i = live.length - 1; i >= 0; i--) {
      const part = live[i];
      // Debris freezes with the hit-stop; tracers, bolts and rings keep real time.
      dt = part.type ? realDt : stopDt;
      if (part.fresh) {
        part.fresh = false;
      } else {
        part.t += dt;
      }
      if (part.t >= part.life) {
        this.free.push(part);
        live[i] = live[live.length - 1];
        live.pop();
        continue;
      }
      if (!part.glow) {
        litCount++;
      }
      if (part.t < 0 || part.type || part.rest) continue;
      const def = part.K;
      if (def.grav) {
        part.vy += def.grav * dt;
      }
      if (def.drag) {
        const dragKeep = Math.max(0, 1 - def.drag * dt);
        part.vx *= dragKeep;
        part.vy *= def.grav ? 1 - (1 - dragKeep) * 0.35 : dragKeep;
        part.vz *= dragKeep;
      }
      if (def.wind) {
        const windBlend = Math.min(1, def.wind * dt);
        part.vx += (windX - part.vx) * windBlend;
        part.vz += (windZ - part.vz) * windBlend;
      }
      if (def.flutter) {
        const flutter = def.flutter * dt,
          phase = part.ph + part.t * 5.2;
        part.vx += Math.cos(phase) * flutter;
        part.vz += Math.sin(phase * 0.83) * flutter;
      }
      part.x += part.vx * dt;
      part.y += part.vy * dt;
      part.z += part.vz * dt;
      if ((def.grav || def.lie) && part.y < part.fy && part.vy < 0 && this.floorAt) {
        // The floor was taken under the burst's origin: debris thrown off a cliff face or a slope keeps falling to
        // the ground where it is now instead of resting in mid-air at the hit's height.
        const here = this.floorAt(part.x, part.z) + 0.03;
        if (here < part.fy - 0.05) part.fy = here;
      }
      if ((def.grav || def.lie) && part.y < part.fy && part.vy < 0) {
        part.y = part.fy;
        if (def.tink && !part.tinked && part.vy < -1.2 && this.onTink) {
          part.tinked = 1;
          this.onTink(part.x, part.y, part.z);
        }
        if (def.bounce && part.vy < -1.2) {
          part.vy *= -def.bounce;
          part.vx *= 0.6;
          part.vz *= 0.6;
          part.wx *= 0.6;
          part.wy *= 0.6;
          part.wz *= 0.6;
        } else {
          part.rest = 1;
          if (def.lie) {
            part.rx = 0;
            part.rz = 0;
            part.y = part.fy - 0.01;
          }
        }
        continue;
      }
      part.rx += part.wx * dt;
      part.ry += part.wy * dt;
      part.rz += part.wz * dt;
    }
    dt = realDt;
    const count = live.length;
    if (!count) {
      this.miLit.visible = false;
      this.miGlow.visible = false;
      return;
    }
    const camPos = this.engine.camera.getPosition(),
      camX = camPos.x,
      camY = camPos.y,
      camZ = camPos.z;
    if (this.vb.storage && this.vb.storage !== this._buf) {
      this._views();
    }
    this.vb.lock();
    let litSlot = 0,
      glowSlot = litCount,
      axes = this._ax,
      basis = this._nx;
    for (let i = 0; i < count; i++) {
      const part = live[i],
        slot = part.glow ? glowSlot++ : litSlot++;
      if (part.t < 0) {
        this._hide(slot);
        continue;
      }
      let age = part.t / part.life,
        halfX,
        halfY,
        halfZ,
        red = part.r,
        green = part.g,
        blue = part.b,
        px = part.x,
        py = part.y,
        pz = part.z;
      if (part.type === 1) {
        const ease = 1 - (1 - age) * (1 - age) * (1 - age),
          radius = lerp(part.r0, part.r1, ease),
          cosA = Math.cos(part.a),
          sinA = Math.sin(part.a);
        px += cosA * radius;
        pz += sinA * radius;
        halfX = radius * RING_HALF;
        halfY = part.h * 0.5;
        halfZ = part.s * 0.5 * (1 - age) * (1 - age * age) + 4e-3;
        basis[0] = -sinA;
        basis[1] = 0;
        basis[2] = cosA;
        basis[3] = 0;
        basis[4] = 1;
        basis[5] = 0;
        basis[6] = cosA;
        basis[7] = 0;
        basis[8] = sinA;
      } else if (part.type === 2 || part.type === 3) {
        let length, thickness;
        if (part.type === 2) {
          const head = Math.min(part.d, part.len + part.t * part.v),
            tail = Math.min(Math.max(0, head - part.len), part.d - 0.05);
          length = Math.max(0.05, head - tail);
          thickness = part.s;
          const mid = (head + tail) / 2;
          px += part.dx * mid;
          py += part.dy * mid;
          pz += part.dz * mid;
        } else {
          length = part.len;
          thickness = part.s * (1 - age * age);
        }
        let dirX = part.dx,
          dirY = part.dy,
          dirZ = part.dz,
          sideX = dirZ,
          sideY = 0,
          sideZ = -dirX,
          sideLen = Math.hypot(sideX, sideZ);
        if (sideLen < 1e-3) {
          sideX = 1;
          sideZ = 0;
          sideLen = 1;
        }
        sideX /= sideLen;
        sideZ /= sideLen;
        const upX = dirY * sideZ - dirZ * sideY,
          upY = dirZ * sideX - dirX * sideZ,
          upZ = dirX * sideY - dirY * sideX;
        basis[0] = sideX;
        basis[1] = sideY;
        basis[2] = sideZ;
        basis[3] = upX;
        basis[4] = upY;
        basis[5] = upZ;
        basis[6] = dirX;
        basis[7] = dirY;
        basis[8] = dirZ;
        halfX = thickness * 0.5;
        halfY = thickness * 0.5;
        halfZ = length * 0.5;
      } else {
        let def = part.K,
          fadeIn = def.in || 0.08,
          fadeOut = def.out === void 0 ? 0.6 : def.out,
          size = part.s;
        if (age < fadeIn) {
          size *= Math.max(0, easeOutBack(age / fadeIn));
        }
        if (def.grow !== void 0 && def.grow !== 1) {
          size *= 1 + (def.grow - 1) * (1 - (1 - age) * (1 - age) * (1 - age));
        }
        if (age > fadeOut) {
          const outK = (age - fadeOut) / (1 - fadeOut);
          size *= 1 - outK * outK;
        }
        if (def.blink) {
          size *= Math.sin(part.ph + part.t * def.blink * 6.283) > -0.2 ? 1 : 0.45;
        }
        {
          const offX = px - camX,
            offY = py - camY,
            offZ = pz - camZ,
            distSq = offX * offX + offY * offY + offZ * offZ,
            nearDist = 1.1 + size * 3;
          if (distSq < nearDist * nearDist) {
            const nearK = Math.max(0, (Math.sqrt(distSq) - 0.3) / (nearDist - 0.3));
            size *= nearK * nearK;
          }
        }
        halfX = size * 0.5 * part.lx;
        halfY = size * 0.5 * part.ly;
        halfZ = size * 0.5 * part.lz;
        if (def.ramp) {
          const ramp = def.ramp,
            rampRgb = hexToRgb(
              ramp[Math.min(ramp.length - 1, (Math.min(0.999, age + (part.ph - 3.14) * 0.03) * ramp.length) | 0)] || ramp[0],
            );
          red = rampRgb[0];
          green = rampRgb[1];
          blue = rampRgb[2];
        } else if (def.to) {
          const toRgb = hexToRgb(def.to),
            blend = age * age;
          red += (toRgb[0] - red) * blend;
          green += (toRgb[1] - green) * blend;
          blue += (toRgb[2] - blue) * blend;
        }
        if (def.face && !part.rest) {
          let speed = Math.hypot(part.vx, part.vy, part.vz) || 1,
            fwdX = part.vx / speed,
            fwdY = part.vy / speed,
            fwdZ = part.vz / speed,
            sideX = fwdZ,
            sideZ = -fwdX,
            sideLen = Math.hypot(sideX, sideZ);
          if (sideLen < 1e-3) {
            sideX = 1;
            sideZ = 0;
            sideLen = 1;
          }
          sideX /= sideLen;
          sideZ /= sideLen;
          basis[0] = sideX;
          basis[1] = 0;
          basis[2] = sideZ;
          basis[3] = fwdY * sideZ;
          basis[4] = fwdZ * sideX - fwdX * sideZ;
          basis[5] = -fwdY * sideX;
          basis[6] = fwdX;
          basis[7] = fwdY;
          basis[8] = fwdZ;
        } else {
          const rotX = part.rx,
            rotY = part.ry,
            rotZ = part.rz;
          if (rotX === 0 && rotZ === 0) {
            if (rotY === 0) {
              basis[0] = 1;
              basis[1] = 0;
              basis[2] = 0;
              basis[3] = 0;
              basis[4] = 1;
              basis[5] = 0;
              basis[6] = 0;
              basis[7] = 0;
              basis[8] = 1;
            } else {
              const cosY = Math.cos(rotY),
                sinY = Math.sin(rotY);
              basis[0] = cosY;
              basis[1] = 0;
              basis[2] = -sinY;
              basis[3] = 0;
              basis[4] = 1;
              basis[5] = 0;
              basis[6] = sinY;
              basis[7] = 0;
              basis[8] = cosY;
            }
          } else {
            const cosX = Math.cos(rotX),
              sinX = Math.sin(rotX),
              cosY = Math.cos(rotY),
              sinY = Math.sin(rotY),
              cosZ = Math.cos(rotZ),
              sinZ = Math.sin(rotZ);
            basis[0] = cosY * cosZ + sinY * sinX * sinZ;
            basis[1] = cosX * sinZ;
            basis[2] = -sinY * cosZ + cosY * sinX * sinZ;
            basis[3] = -cosY * sinZ + sinY * sinX * cosZ;
            basis[4] = cosX * cosZ;
            basis[5] = sinY * sinZ + cosY * sinX * cosZ;
            basis[6] = sinY * cosX;
            basis[7] = -sinX;
            basis[8] = cosY * cosX;
          }
        }
      }
      axes[0] = basis[0] * halfX;
      axes[1] = basis[1] * halfX;
      axes[2] = basis[2] * halfX;
      axes[3] = basis[3] * halfY;
      axes[4] = basis[4] * halfY;
      axes[5] = basis[5] * halfY;
      axes[6] = basis[6] * halfZ;
      axes[7] = basis[7] * halfZ;
      axes[8] = basis[8] * halfZ;
      this._box(slot, px, py, pz, red, green, blue, part.glow);
    }
    // Upload only the slots in use (480 bytes per box), not the whole 1.25 MB buffer.
    this.vb.unlock(0, count * 480);
    const glowCount = count - litCount;
    this.miLit.mesh.primitive[0].count = litCount * 36;
    this.miLit.visible = litCount > 0;
    this.miGlow.mesh.primitive[0].base = litCount * 36;
    this.miGlow.mesh.primitive[0].count = glowCount * 36;
    this.miGlow.visible = glowCount > 0;
  }
  _box(slot, px, py, pz, red, green, blue, glow) {
    let f32 = this._f32,
      u32 = this._u32,
      axes = this._ax,
      basis = this._nx,
      offset = slot * 120;
    for (let face = 0; face < 6; face++) {
      const faceDef = FACES[face],
        nOff = faceDef[0] * 3,
        sign = faceDef[1],
        uOff = faceDef[2] * 3,
        vOff = faceDef[3] * 3,
        cx = px + axes[nOff] * sign,
        cy = py + axes[nOff + 1] * sign,
        cz = pz + axes[nOff + 2] * sign,
        ux = axes[uOff],
        uy = axes[uOff + 1],
        uz = axes[uOff + 2],
        vx = axes[vOff],
        vy = axes[vOff + 1],
        vz = axes[vOff + 2],
        packedNormal =
          (((basis[nOff] * sign * 127) & 255) |
            (((basis[nOff + 1] * sign * 127) & 255) << 8) |
            (((basis[nOff + 2] * sign * 127) & 255) << 16)) >>>
          0,
        shade = glow ? FACE_SHADE[face] : 1,
        packedColor = (((red * shade) & 255) | (((green * shade) & 255) << 8) | (((blue * shade) & 255) << 16) | 4278190080) >>> 0;
      f32[offset] = cx - ux - vx;
      f32[offset + 1] = cy - uy - vy;
      f32[offset + 2] = cz - uz - vz;
      u32[offset + 3] = packedNormal;
      u32[offset + 4] = packedColor;
      f32[offset + 5] = cx + ux - vx;
      f32[offset + 6] = cy + uy - vy;
      f32[offset + 7] = cz + uz - vz;
      u32[offset + 8] = packedNormal;
      u32[offset + 9] = packedColor;
      f32[offset + 10] = cx + ux + vx;
      f32[offset + 11] = cy + uy + vy;
      f32[offset + 12] = cz + uz + vz;
      u32[offset + 13] = packedNormal;
      u32[offset + 14] = packedColor;
      f32[offset + 15] = cx - ux + vx;
      f32[offset + 16] = cy - uy + vy;
      f32[offset + 17] = cz - uz + vz;
      u32[offset + 18] = packedNormal;
      u32[offset + 19] = packedColor;
      offset += 20;
    }
  }
  _hide(slot) {
    const f32 = this._f32;
    for (let v = slot * 24, end = v + 24; v < end; v++) {
      const word = v * 5;
      f32[word] = 0;
      f32[word + 1] = -9999;
      f32[word + 2] = 0;
    }
  }
}
export { FxSystem };
