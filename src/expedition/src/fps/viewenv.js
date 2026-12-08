import { pc } from '../world/engine.js';

// "Let metal be metal on the view model only" (art-style.md 9.2). The world keeps its matte clamp; the gun in
// your hands gets metallic iron and steel and a small procedural environment to reflect (ported from Gaptooth's
// env.js): a warm hazy sky over a dark earthy ground, a soft sun glow, no image downloads. The atlas is set on
// the view-model materials only (StandardMaterial.envAtlas), so the scene's lighting is untouched.

// float -> IEEE half
const _f = new Float32Array(1),
  _u = new Uint32Array(_f.buffer);
function half(v) {
  _f[0] = v;
  const x = _u[0],
    sign = (x >>> 16) & 0x8000,
    exp = ((x >>> 23) & 0xff) - 112;
  if (exp <= 0) return sign;
  if (exp >= 31) return sign | 0x7bff;
  return sign | (exp << 10) | ((x >>> 13) & 0x3ff);
}
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// Direction convention matches the engine's env sampling (row 0 = straight up, x mirrored).
function equirect(device, W, H, fn) {
  const tex = new pc.Texture(device, {
    name: 'viewenv-src',
    width: W,
    height: H,
    format: pc.PIXELFORMAT_RGBA16F,
    mipmaps: false,
    projection: pc.TEXTUREPROJECTION_EQUIRECT,
    addressU: pc.ADDRESS_REPEAT,
    addressV: pc.ADDRESS_CLAMP_TO_EDGE,
    minFilter: pc.FILTER_LINEAR,
    magFilter: pc.FILTER_LINEAR,
  });
  const data = tex.lock(),
    d = [0, 0, 0];
  for (let j = 0; j < H; j++) {
    const el = (0.5 - (j + 0.5) / H) * Math.PI,
      ce = Math.cos(el),
      se = Math.sin(el);
    for (let i = 0; i < W; i++) {
      const ph = ((i + 0.5) / W - 0.5) * 2 * Math.PI;
      d[0] = -ce * Math.sin(ph);
      d[1] = se;
      d[2] = ce * Math.cos(ph);
      const c = fn(d),
        k = (j * W + i) * 4;
      data[k] = half(c[0]);
      data[k + 1] = half(c[1]);
      data[k + 2] = half(c[2]);
      data[k + 3] = half(1);
    }
  }
  tex.unlock();
  return tex;
}

// The camera turns with the player, the environment does not: a sky with no strong azimuth (a broad warm glow
// high up, a pale horizon band) reads the same in every direction, and the dark ground gives iron its depth.
function frontierSky(d) {
  const y = d[1],
    zen = [0.42, 0.52, 0.62],
    hor = [0.95, 0.84, 0.68],
    grdHor = [0.4, 0.34, 0.26],
    grd = [0.12, 0.1, 0.08];
  let c;
  if (y >= 0) {
    c = mix(hor, zen, Math.pow(smooth(0, 1, y), 0.6));
    const top = Math.pow(Math.max(0, y), 6) * 0.35;
    c = [c[0] + top, c[1] + top * 0.95, c[2] + top * 0.85];
  } else {
    c = mix(grdHor, grd, smooth(0, 0.3, -y));
  }
  // a soft light band just above the horizon all the way round: the long highlight along a barrel
  const band = smooth(0.08, 0.2, y) * (1 - smooth(0.3, 0.46, y)) * 0.45;
  return [c[0] + band, c[1] + band * 0.95, c[2] + band * 0.85];
}

var atlas = null;
function viewEnvAtlas(app) {
  if (atlas !== null) return atlas || null;
  try {
    const src = equirect(app.graphicsDevice, 128, 64, frontierSky),
      lighting = pc.EnvLighting.generateLightingSource(src, { size: 64 });
    atlas = pc.EnvLighting.generateAtlas(lighting, { size: 256 });
    lighting.destroy();
    src.destroy();
  } catch (err) {
    console.warn('[fps] no view-model environment', err);
    atlas = false;
  }
  return atlas || null;
}

// Material families by the house naming (`<tile>_#rrggbb_`): which view-model surfaces are metal.
var IRON = new Set(['2f3134', '4a4c50', '3a3d44', '6e7478', '8d9498', '6a6864', 'b4bbbd', '5e6268', '3d3a37']);
var BRASS = new Set(['c4922a', 'dca836', 'c69730', 'b8702f', 'd8914c']);
function metalOf(name) {
  if (!name || name.startsWith('tint_') || name.startsWith('emis_')) return null;
  if (/^(caster_iron|iron_worn)/.test(name)) return 'iron';
  const hex = /#([0-9a-f]{6})/i.exec(name);
  if (!hex) return null;
  const h = hex[1].toLowerCase();
  return IRON.has(h) ? 'iron' : BRASS.has(h) ? 'brass' : null;
}
// [metalness, gloss (= 1 - roughness), albedo lift]. The painted contrast of dark body against light worn edges
// is the look: only the darkest irons get a small lift (so they do not reflect to pure black), the steels and
// edge-wear greys keep their painted value exactly.
var LOOK = { iron: [0.85, 0.65, 1], brass: [0.7, 0.58, 1] };
var DARK_IRON = new Set(['2f3134', '4a4c50', '3a3d44', '3d3a37']);
var DARK_LIFT = 1.15;
function liftOf(name, kind) {
  if (kind !== 'iron') return viewLook.look[kind][2];
  if (/^(caster_iron|iron_worn)/.test(name)) return DARK_LIFT;
  const hex = /#([0-9a-f]{6})/i.exec(name);
  return hex && DARK_IRON.has(hex[1].toLowerCase()) ? DARK_LIFT : viewLook.look.iron[2];
}

// Switch for comparisons (__fps.arsenal.viewLook.metal = false, then re-equip).
var viewLook = {
  metal: true,
  look: LOOK,
  reset() {
    copies.clear();
  },
};
// One metal copy per source material, shared by every gun.
var copies = new Map();
function metalMaterials(app, root) {
  const env = viewEnvAtlas(app);
  const visit = (node) => {
    if (node.render) {
      for (const mi of node.render.meshInstances) {
        const src = mi.material,
          kind = metalOf(src && src.name);
        if (!kind) continue;
        let m = copies.get(src);
        if (!m) {
          m = src.clone();
          m.name = src.name + 'view';
          m._canon = true;
          m.useMetalness = true;
          const look = viewLook.look[kind];
          m.metalness = look[0];
          m.gloss = look[1];
          // lift in linear light, keeping the hue
          const lift = liftOf(src.name, kind),
            c = src.diffuse;
          m.diffuse = new pc.Color(Math.min(1, c.r * lift), Math.min(1, c.g * lift), Math.min(1, c.b * lift));
          m.glossInvert = false;
          m.metalnessMap = null;
          m.glossMap = null;
          if (env) m.envAtlas = env;
          m.update();
          copies.set(src, m);
        }
        mi.material = m;
      }
    }
    for (const child of node.children) visit(child);
  };
  visit(root);
}

export { metalMaterials, viewEnvAtlas, metalOf, viewLook };
