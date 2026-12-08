import { pc, ent } from './engine.js';
import { mulberry32 } from '../core/util.js';
var TEX_M = 4;
var OUTER = 760;
var FAR = ['tree_far_a', 'tree_far_b', 'tree_far_c', 'forest_clump_a', 'forest_clump_b'];
var FAR_FALLBACK = ['tree_a', 'tree_b', 'tree_c', 'tree_pine'];
var PX_PER_TILE = 32;
var FRINGE = 0.42;
var RUT_AT = 0.44;
var RUT_W = 0.021;
var WORN_AT = 0.63;
var WORN = '#6e645e';
var LEAF_SHAPES = [
  ['...a..a...', '.a.aa.aa.a', '.aaaaaaaaa', 'aaaabbaaa.', '.aabbbbaaa', 'aaabbbbba.', '.aaabbbaa.', '..a.abb...', '......c...'],
  ['..a..a..', 'a.aa.aa.', 'aaaaaaaa', '.aabbaa.', 'aaabbbaa', '.aabbaa.', '.a.ab...', '....c...'],
  ['.a..a..', 'aaa.aa.', 'aaabbaa', '.abbba.', 'aaabaa.', '.a.c...'],
  ['.aa.', 'aaba', '.abc'],
  ['aa', 'ab'],
];
var FALLEN = {
  amount: 1,
  colors: [
    ['#af7529', '#c5913a'],
    ['#a06129', '#b67835'],
    ['#bfa136', '#d7b846'],
    ['#856349', '#9a724e'],
  ],
};
var LEAF_DENSITY = [0.1, 0.42, 0.07, 0.03, 0.03, 0, 0];
var KIND_TEX = {
  dirt: 'dirt',
  floor: 'floor',
  grass: 'grass',
  sand: 'sand',
  stone: 'rock',
  soil: 'soil',
  water: 'floor',
};
function makeTexturedMaterial(engine, texName, opts = {}) {
  const m = new pc.StandardMaterial(),
    t = engine.tex(texName);
  if (t) {
    m.diffuseMap = t;
  }
  m.diffuse = new pc.Color().fromString(opts.tint || '#ffffff');
  m.diffuseVertexColor = !!opts.vertexColor;
  m.gloss = opts.gloss ?? 0.05;
  m.useMetalness = true;
  m.metalness = 0;
  if (opts.tiling) {
    m.diffuseMapTiling = new pc.Vec2(opts.tiling[0], opts.tiling[1]);
  }
  if (opts.emissive) {
    m.emissive = new pc.Color().fromString(opts.emissive);
    m.emissiveIntensity = opts.intensity ?? 0.2;
  }
  m.update();
  return m;
}
var hash012 = (x, z, s) => {
  let n = (Math.imul(x, 374761393) + Math.imul(z, 668265263) + Math.imul(s, 362437)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
};
var texelCache = /* @__PURE__ */ new Map();
function texelsOf(engine, name) {
  if (texelCache.has(name)) {
    return texelCache.get(name);
  }
  let t = engine.tex(name),
    data = null;
  if (t) {
    const cv = document.createElement('canvas');
    cv.width = 64;
    cv.height = 64;
    const g = cv.getContext('2d', {
      willReadFrequently: true,
    });
    try {
      g.drawImage(t.getSource(), 0, 0, 64, 64);
      data = g.getImageData(0, 0, 64, 64).data;
    } catch {
      data = null;
    }
  }
  if (!data) {
    data = new Uint8ClampedArray(4096 * 4);
    for (let i = 0; i < data.length; i += 4) {
      data[i] = 173;
      data[i + 1] = 116;
      data[i + 2] = 57;
      data[i + 3] = 255;
    }
  }
  texelCache.set(name, data);
  return data;
}
// The flat ground around the island: a square of half size `half`, or, with `hole` > 0, a square
// frame that leaves |x|, |z| < hole open so it can never cover a height field inside it.
// UVs span 0..1 over the full square either way, so the tiled texture lines up.
function outerGeometry(half, hole) {
  const ring = hole > 0 ? [half, hole] : [half],
    positions = [],
    uvs = [],
    normals = [],
    indices = [];
  for (const h of ring) {
    for (const [x, z] of [
      [-h, -h],
      [h, -h],
      [h, h],
      [-h, h],
    ]) {
      positions.push(x, 0, z);
      normals.push(0, 1, 0);
      uvs.push((x + half) / (2 * half), (z + half) / (2 * half));
    }
  }
  if (hole > 0) {
    // outer corners 0-3, inner corners 4-7; one quad per side, wound to face up
    for (let side = 0; side < 4; side++) {
      const a = side,
        b = (side + 1) % 4,
        c = 4 + b,
        d = 4 + side;
      indices.push(a, c, b, a, d, c);
    }
  } else {
    indices.push(0, 2, 1, 0, 3, 2);
  }
  return { positions, normals, uvs, indices };
}
class Island {
  constructor(engine, opts) {
    this.engine = engine;
    this.grid = opts.grid;
    this.margin = opts.margin ?? 2;
    this.cliff = opts.cliff ?? 5;
    this.origin = opts.origin ? opts.origin.clone() : new pc.Vec3();
    this.seed = opts.seed ?? 1;
    this.root = ent('island');
    this.root.setPosition(this.origin);
    engine.app.root.addChild(this.root);
    const dev = engine.app.graphicsDevice,
      T = this.grid + this.margin * 2;
    this.size = T * PX_PER_TILE;
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.size;
    this.canvas.height = this.size;
    this.ctx = this.canvas.getContext('2d', {
      willReadFrequently: true,
    });
    this.groundTex = new pc.Texture(dev, {
      width: this.size,
      height: this.size,
      format: pc.PIXELFORMAT_SRGBA8,
      mipmaps: true,
      minFilter: pc.FILTER_LINEAR_MIPMAP_LINEAR,
      magFilter: pc.FILTER_NEAREST,
      addressU: pc.ADDRESS_CLAMP_TO_EDGE,
      addressV: pc.ADDRESS_CLAMP_TO_EDGE,
      anisotropy: 8,
    });
    const gm = new pc.StandardMaterial();
    gm.diffuseMap = this.groundTex;
    gm.gloss = 0.03;
    gm.useMetalness = true;
    gm.metalness = 0;
    gm.update();
    this.groundMat = gm;
    engine.islands.add(this);
    const W = T * 2,
      h = W / 2,
      mesh = new pc.Mesh(dev);
    mesh.setPositions([-h, 0, -h, h, 0, -h, h, 0, h, -h, 0, h]);
    mesh.setNormals([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]);
    mesh.setUvs(0, [0, 0, 1, 0, 1, 1, 0, 1]);
    mesh.setIndices(new Uint16Array([0, 2, 1, 0, 3, 2]));
    mesh.update(pc.PRIMITIVE_TRIANGLES);
    this.groundMesh = mesh;
    const ground = ent('ground');
    ground.addComponent('render', {
      meshInstances: [new pc.MeshInstance(mesh, gm)],
      castShadows: false,
      receiveShadows: true,
    });
    this.root.addChild(ground);
    this.mats = {
      water: makeTexturedMaterial(engine, 'water', {
        gloss: 0.5,
        emissive: '#2a6590',
        intensity: 0.16,
      }),
    };
    this.waterNode = ent('water');
    this.root.addChild(this.waterNode);
    this.half = (this.grid / 2 + this.margin) * 2;
    this.outerMat = makeTexturedMaterial(engine, 'floor', {
      tiling: [OUTER / TEX_M, OUTER / TEX_M],
    });
    this._outerName = 'floor';
    const om = new pc.Mesh(dev),
      outerQuad = outerGeometry(OUTER / 2, opts.outerHole || 0);
    om.setPositions(outerQuad.positions);
    om.setNormals(outerQuad.normals);
    om.setUvs(0, outerQuad.uvs);
    om.setIndices(new Uint16Array(outerQuad.indices));
    om.update(pc.PRIMITIVE_TRIANGLES);
    const outer = ent('outer');
    outer.addComponent('render', {
      meshInstances: [new pc.MeshInstance(om, this.outerMat)],
      castShadows: false,
      receiveShadows: true,
    });
    outer.setLocalPosition(0, opts.outerY ?? -0.04, 0);
    this.root.addChild(outer);
    this._t = 0;
    engine.onUpdate((dt) => {
      if (!this.waterNode.render || this.frozen) {
        return;
      }
      this._t += dt;
      const w = this.mats.water;
      w.diffuseMapOffset = new pc.Vec2((this._t * 0.035) % 1, (this._t * 0.02) % 1);
      w.update();
    });
  }
  tileCenter(x, z, out = new pc.Vec3()) {
    out.set(this.origin.x + (x + 0.5 - this.grid / 2) * 2, this.origin.y, this.origin.z + (z + 0.5 - this.grid / 2) * 2);
    return out;
  }
  worldToTile(wx, wz) {
    return {
      x: Math.floor((wx - this.origin.x) / 2 + this.grid / 2),
      z: Math.floor((wz - this.origin.z) / 2 + this.grid / 2),
    };
  }
  rebuild(typeAt, shadeAt, fade = false) {
    const eng = this.engine,
      G = this.grid,
      M = this.margin,
      T = G + 2 * M,
      N = this.size,
      seed = this.seed;
    this._typeAt = typeAt;
    this._shadeAt = shadeAt;
    if (fade) {
      this._beginFade();
    }
    const season = eng.seasons ? eng.seasons.def : null,
      map = (season && season.ground) || KIND_TEX;
    this._dressSeason(season, map);
    const names = Object.keys(KIND_TEX),
      src = names.map((k) => texelsOf(eng, eng.tex(map[k]) ? map[k] : KIND_TEX[k])),
      kinds = new Uint8Array(T * T),
      shade = new Float32Array(T * T * 3),
      water = [];
    for (let tz = 0; tz < T; tz++) {
      for (let tx = 0; tx < T; tx++) {
        const k = typeAt(tx - M, tz - M) || 'floor',
          i = tz * T + tx;
        kinds[i] = Math.max(0, names.indexOf(k));
        const s = shadeAt ? shadeAt(tx - M, tz - M) : null;
        shade[i * 3] = s ? s[0] : 1;
        shade[i * 3 + 1] = s ? s[1] : 1;
        shade[i * 3 + 2] = s ? s[2] : 1;
        if (k === 'water') {
          water.push([tx - M, tz - M]);
        }
      }
    }
    const field = (cell, s, extent = N) => {
        const n = Math.ceil(extent / cell) + 3,
          a = new Float32Array(n * n);
        for (let i = 0; i < a.length; i++) {
          a[i] = hash012(i % n, (i / n) | 0, seed + s);
        }
        return {
          a: a,
          n: n,
          cell: cell,
        };
      },
      smp = (f, x, z) => {
        let fx = x / f.cell,
          fz = z / f.cell,
          ix = fx | 0,
          iz = fz | 0,
          n = f.n,
          a = f.a,
          i = iz * n + ix,
          wx = fx - ix,
          wz = fz - iz;
        wx = wx * wx * (3 - 2 * wx);
        wz = wz * wz * (3 - 2 * wz);
        return a[i] + (a[i + 1] - a[i]) * wx + (a[i + n] - a[i]) * wz + (a[i] - a[i + 1] - a[i + n] + a[i + n + 1]) * wx * wz;
      },
      drift = field(6 * PX_PER_TILE, 5),
      wxA = field(44, 11),
      wzA = field(44, 12),
      wxB = field(13, 13),
      wzB = field(13, 14),
      wornA = field(26, 15, N * 1.5),
      wornB = field(9, 16, N * 1.5),
      gate = field(40, 17),
      WATER = names.indexOf('water'),
      SAND = names.indexOf('sand'),
      DIRT = names.indexOf('dirt'),
      FLOOR = names.indexOf('floor'),
      land = new Uint8Array(T * T),
      sandF = new Float32Array(T * T);
    for (let i = 0; i < land.length; i++) {
      land[i] = kinds[i] === WATER ? FLOOR : kinds[i];
    }
    const isSand = (x, z) => (x >= 0 && z >= 0 && x < T && z < T && kinds[z * T + x] === SAND ? 1 : 0);
    for (let tz = 0; tz < T; tz++) {
      for (let tx = 0; tx < T; tx++) {
        let s = 0;
        for (let j = -1; j <= 1; j++) {
          for (let i = -1; i <= 1; i++) {
            s += isSand(tx + i, tz + j) * (2 - Math.abs(i)) * (2 - Math.abs(j));
          }
        }
        sandF[tz * T + tx] = s / 16;
      }
    }
    let shaded = false;
    for (let i = 0; i < shade.length; i++) {
      if (shade[i] !== 1) {
        shaded = true;
        break;
      }
    }
    const wornHex = season ? season.worn : WORN,
      worn = wornHex ? new pc.Color().fromString(wornHex) : null,
      mean = src.map((sp) => {
        let m = 0;
        for (let i = 0; i < sp.length; i += 4) {
          m += sp[i] * 0.3 + sp[i + 1] * 0.59 + sp[i + 2] * 0.11;
        }
        return m / (sp.length / 4);
      }),
      img = this.ctx.createImageData(N, N),
      out = img.data,
      kmap = new Uint8Array(N * N),
      acc = new Float32Array(names.length),
      lim = N - 1,
      tl = T - 1;
    for (let gz = 0; gz < N; gz++) {
      const tz0 = (gz / PX_PER_TILE) | 0;
      for (let gx = 0; gx < N; gx++) {
        let own = tz0 * T + ((gx / PX_PER_TILE) | 0),
          o = (gz * N + gx) * 4,
          rim = Math.min(1, Math.min(gx, gz, lim - gx, lim - gz) / (2.5 * PX_PER_TILE)),
          k,
          sr = 1,
          sg = 1,
          sb = 1,
          rut = false;
        if (kinds[own] === WATER) {
          k = WATER;
          sr = shade[own * 3] * 0.62;
          sg = shade[own * 3 + 1] * 0.62;
          sb = shade[own * 3 + 2] * 0.62;
        } else {
          let px = gx + ((smp(wxA, gx, gz) - 0.5) * 22 + (smp(wxB, gx, gz) - 0.5) * 7) * rim,
            pz = gz + ((smp(wzA, gx, gz) - 0.5) * 22 + (smp(wzB, gx, gz) - 0.5) * 7) * rim;
          px = px < 0 ? 0 : px > lim ? lim : px;
          pz = pz < 0 ? 0 : pz > lim ? lim : pz;
          const u = px / PX_PER_TILE - 0.5,
            v = pz / PX_PER_TILE - 0.5,
            fi = Math.floor(u),
            fj = Math.floor(v),
            fu = u - fi,
            fv = v - fj,
            i0 = fi < 0 ? 0 : fi,
            i1 = fi + 1 > tl ? tl : fi + 1,
            j0 = fj < 0 ? 0 : fj,
            j1 = fj + 1 > tl ? tl : fj + 1,
            t00 = j0 * T + i0,
            t10 = j0 * T + i1,
            t01 = j1 * T + i0,
            t11 = j1 * T + i1,
            w00 = (1 - fu) * (1 - fv),
            w10 = fu * (1 - fv),
            w01 = (1 - fu) * fv,
            w11 = fu * fv,
            k00 = land[t00],
            k10 = land[t10],
            k01 = land[t01],
            k11 = land[t11];
          k = k00;
          if (k10 !== k00 || k01 !== k00 || k11 !== k00) {
            acc[k00] += w00;
            acc[k10] += w10;
            acc[k01] += w01;
            acc[k11] += w11;
            let best = -1,
              second = -1;
            for (let q = 0; q < 4; q++) {
              const kk = q === 0 ? k00 : q === 1 ? k10 : q === 2 ? k01 : k11;
              if (kk === best || kk === second) continue;
              if (best < 0 || acc[kk] > acc[best]) {
                second = best;
                best = kk;
              } else {
                if (second < 0 || acc[kk] > acc[second]) {
                  second = kk;
                }
              }
            }
            k = best;
            const m = acc[best] - acc[second];
            if (m < FRINGE) {
              const p = 0.5 * Math.pow(1 - m / FRINGE, 1.6);
              if (hash012(gx >> 1, gz >> 1, seed) < p) {
                k = second;
              }
            }
            acc[k00] = 0;
            acc[k10] = 0;
            acc[k01] = 0;
            acc[k11] = 0;
          }
          if (shaded) {
            const a = t00 * 3,
              b = t10 * 3,
              c = t01 * 3,
              d = t11 * 3;
            sr = shade[a] * w00 + shade[b] * w10 + shade[c] * w01 + shade[d] * w11;
            sg = shade[a + 1] * w00 + shade[b + 1] * w10 + shade[c + 1] * w01 + shade[d + 1] * w11;
            sb = shade[a + 2] * w00 + shade[b + 2] * w10 + shade[c + 2] * w01 + shade[d + 2] * w11;
          }
          if (worn) {
            const cx = gx & -2,
              cz = gz & -2;
            if (k === SAND) {
              const f = sandF[t00] * w00 + sandF[t10] * w10 + sandF[t01] * w01 + sandF[t11] * w11;
              rut = Math.abs(f - RUT_AT) < RUT_W && hash012(cx, cz, seed + 9) > 0.2 && smp(gate, gx, gz) > 0.4;
            } else if (k === DIRT) {
              const a = cx * 0.8 + cz * 0.6,
                b = cz * 0.8 - cx * 0.6 + N * 0.6;
              rut = (smp(wornA, a / 3, b) + (smp(wornB, a / 2, b) - 0.5) * 0.22 + (hash012(cx, cz, seed + 8) - 0.5) * 0.07) * rim > WORN_AT;
            }
          }
        }
        kmap[gz * N + gx] = k;
        const sp = src[k],
          si = ((gz & 63) * 64 + (gx & 63)) * 4,
          lv = 1 + (0.14 * smp(drift, gx, gz) - 0.07) * rim;
        if (rut) {
          const g = ((sp[si] * 0.3 + sp[si + 1] * 0.59 + sp[si + 2] * 0.11) / mean[k]) * 255 * lv;
          out[o] = worn.r * g * sr;
          out[o + 1] = worn.g * g * sg;
          out[o + 2] = worn.b * g * sb;
        } else {
          out[o] = sp[si] * sr * lv;
          out[o + 1] = sp[si + 1] * sg * lv;
          out[o + 2] = sp[si + 2] * sb * lv;
        }
        out[o + 3] = 255;
      }
    }
    const fallen = season ? season.fallen : FALLEN;
    if (fallen && fallen.colors.length) {
      const cols = fallen.colors.map((pair) =>
          pair.map((h) => {
            const c = new pc.Color().fromString(h);
            return [c.r * 255, c.g * 255, c.b * 255];
          }),
        ),
        shapes = fallen.big === false ? LEAF_SHAPES.slice(2) : LEAF_SHAPES,
        cell = 11,
        cn = Math.floor(N / cell);
      for (let cz = 0; cz < cn; cz++) {
        for (let cx = 0; cx < cn; cx++) {
          const x = cx * cell + ((hash012(cx, cz, seed + 22) * cell) | 0),
            z = cz * cell + ((hash012(cx, cz, seed + 23) * cell) | 0),
            kk = kmap[z * N + x],
            rim = Math.min(1, Math.min(x, z, lim - x, lim - z) / (3 * PX_PER_TILE));
          if (hash012(cx, cz, seed + 21) >= LEAF_DENSITY[kk] * fallen.amount * rim) continue;
          const pick = hash012(cx, cz, seed + 24),
            sh = shapes[(pick * pick * shapes.length) | 0],
            turn = (hash012(cx, cz, seed + 25) * 8) | 0,
            col = cols[(hash012(cx, cz, seed + 26) * cols.length) | 0],
            h = sh.length,
            w = sh[0].length;
          for (let pass = 0; pass < 2; pass++) {
            for (let j = 0; j < h; j++) {
              for (let i = 0; i < w; i++) {
                const ch = sh[j][i];
                if (ch === '.') continue;
                let dx = turn & 1 ? w - 1 - i : i,
                  dz = turn & 2 ? h - 1 - j : j;
                if (turn & 4) {
                  const t = dx;
                  dx = dz;
                  dz = t;
                }
                const qx = x + dx + (pass ? 0 : 1),
                  qz = z + dz + (pass ? 0 : 1);
                if (qx < 0 || qz < 0 || qx > lim || qz > lim) continue;
                const q = qz * N + qx,
                  qk = kmap[q];
                if (qk === WATER || LEAF_DENSITY[qk] === 0) continue;
                if (!pass) {
                  out[q * 4] *= 0.8;
                  out[q * 4 + 1] *= 0.8;
                  out[q * 4 + 2] *= 0.82;
                  continue;
                }
                const c = ch === 'b' ? col[1] : col[0],
                  dk = ch === 'c' ? 0.62 : 1;
                out[q * 4] = c[0] * dk;
                out[q * 4 + 1] = c[1] * dk;
                out[q * 4 + 2] = c[2] * dk;
              }
            }
          }
        }
      }
    }
    this.ctx.putImageData(img, 0, 0);
    this.groundTex.setSource(this.canvas);
    this.groundTex.upload();
    if (this.waterNode.render) {
      this.waterNode.removeComponent('render');
    }
    if (water.length) {
      const p = [],
        n = [],
        uv = [],
        idx = [],
        wet = new Set(water.map(([x, z]) => x + ',' + z)),
        lip = 0.14,
        bank = (x, z) => (wet.has(x + ',' + z) ? 0 : lip);
      for (const [x, z] of water) {
        const x0 = (x - G / 2) * 2 + bank(x - 1, z),
          z0 = (z - G / 2) * 2 + bank(x, z - 1),
          x1 = (x - G / 2 + 1) * 2 - bank(x + 1, z),
          z1 = (z - G / 2 + 1) * 2 - bank(x, z + 1),
          b = p.length / 3;
        p.push(x0, 0.03, z0, x1, 0.03, z0, x1, 0.03, z1, x0, 0.03, z1);
        n.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
        uv.push(x0 / TEX_M, -z0 / TEX_M, x1 / TEX_M, -z0 / TEX_M, x1 / TEX_M, -z1 / TEX_M, x0 / TEX_M, -z1 / TEX_M);
        idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
      }
      const mesh = new pc.Mesh(eng.app.graphicsDevice);
      mesh.setPositions(p);
      mesh.setNormals(n);
      mesh.setUvs(0, uv);
      mesh.setIndices(new Uint16Array(idx));
      mesh.update(pc.PRIMITIVE_TRIANGLES);
      this.waterNode.addComponent('render', {
        meshInstances: [new pc.MeshInstance(mesh, this.mats.water)],
        castShadows: false,
        receiveShadows: true,
      });
    }
  }
  repaint(fade = false) {
    if (this._typeAt) {
      this.rebuild(this._typeAt, this._shadeAt, fade);
    }
  }
  _dressSeason(season, map) {
    const eng = this.engine,
      wname = season && eng.tex(season.water) ? season.water : 'water';
    if (this._waterName !== wname) {
      this._waterName = wname;
      this.frozen = wname === 'ice';
      const w = this.mats.water;
      w.diffuseMap = eng.tex(wname);
      w.diffuseMapOffset = new pc.Vec2(0, 0);
      w.emissive = new pc.Color().fromString(this.frozen ? '#9cc6e6' : '#2a6590');
      w.emissiveIntensity = this.frozen ? 0.1 : 0.16;
      w.gloss = this.frozen ? 0.7 : 0.5;
      w.update();
    }
    const floor = eng.tex(map.floor) ? map.floor : 'floor';
    if (this._outerName !== floor) {
      this._outerName = floor;
      this.outerMat.diffuseMap = eng.tex(floor);
      this.outerMat.update();
    }
  }
  forest(opts = {}) {
    const eng = this.engine,
      radius = opts.radius || 118,
      cell = opts.cell || 5.3;
    if (this._forest) {
      this._forest.destroy();
    }
    const node = ent('forest');
    this.root.addChild(node);
    this._forest = node;
    const names = FAR.filter((n) => eng.hasModel(n)),
      real = FAR_FALLBACK.filter((n) => eng.hasModel(n)),
      lod = names.length > 0,
      list = lod ? names : real;
    if (!list.length) {
      return;
    }
    const nearR = opts.near ?? this.half + 13,
      r = mulberry32(this.seed * 131 + 17),
      inner = opts.inner || this.half - 0.5,
      n = Math.ceil(radius / cell);
    for (let i = -n; i <= n; i++) {
      for (let j = -n; j <= n; j++) {
        const x = (i + 0.15 + r() * 0.7) * cell,
          z = (j + 0.15 + r() * 0.7) * cell,
          roll = r(),
          pickR = r(),
          rot = r(),
          sc = r();
        if (Math.max(Math.abs(x), Math.abs(z)) < inner) continue;
        const d = Math.hypot(x, z);
        if (
          d > radius ||
          roll > (lod ? 0.86 : 0.4) - (Math.max(0, d - radius * 0.7) / radius) * 0.5 ||
          (opts.clearAt && opts.clearAt(x, z))
        )
          continue;
        const close = d < nearR && real.length > 0;
        if (close && roll > 0.7) continue;
        const name = close ? real[Math.floor(pickR * real.length)] : list[Math.floor(pickR * list.length)],
          m = eng.model(name, {
            castShadows: false,
            group: eng.farGroup,
          });
        m.setLocalPosition(x, 0, z);
        m.setLocalEulerAngles(0, rot * 360, 0);
        const k = (close ? 1.15 : lod ? 1.1 : 0.8) + sc * 0.5;
        m.setLocalScale(k, k * (0.92 + sc * 0.2), k);
        node.addChild(m);
      }
    }
  }
  _beginFade() {
    const dev = this.engine.app.graphicsDevice;
    if (!this.fadeTex) {
      this.fadeCanvas = document.createElement('canvas');
      this.fadeCanvas.width = this.size;
      this.fadeCanvas.height = this.size;
      this.fadeCtx = this.fadeCanvas.getContext('2d');
      this.fadeTex = new pc.Texture(dev, {
        width: this.size,
        height: this.size,
        format: pc.PIXELFORMAT_SRGBA8,
        mipmaps: true,
        minFilter: pc.FILTER_LINEAR_MIPMAP_LINEAR,
        magFilter: pc.FILTER_NEAREST,
        addressU: pc.ADDRESS_CLAMP_TO_EDGE,
        addressV: pc.ADDRESS_CLAMP_TO_EDGE,
        anisotropy: 8,
      });
      const fm = new pc.StandardMaterial();
      fm.diffuseMap = this.fadeTex;
      fm.gloss = 0.03;
      fm.useMetalness = true;
      fm.metalness = 0;
      fm.opacity = 0.99;
      fm.blendType = pc.BLEND_NORMAL;
      fm.depthWrite = false;
      fm.update();
      this.fadeMat = fm;
      const q = ent('ground_fade');
      q.addComponent('render', {
        meshInstances: [new pc.MeshInstance(this.groundMesh, fm)],
        castShadows: false,
        receiveShadows: true,
      });
      q.setLocalPosition(0, 8e-3, 0);
      this.root.addChild(q);
      this.fadeQuad = q;
    }
    this.fadeCtx.drawImage(this.canvas, 0, 0);
    this.fadeTex.setSource(this.fadeCanvas);
    this.fadeTex.upload();
    this.fadeQuad.enabled = true;
    this.fadeMat.opacity = 1;
    this.fadeMat.update();
  }
  setFade(a) {
    if (!this.fadeQuad || !this.fadeQuad.enabled) return;
    if (a <= 4e-3) {
      this.fadeQuad.enabled = false;
      return;
    }
    this.fadeMat.opacity = a;
    this.fadeMat.update();
  }
}
export { Island };
