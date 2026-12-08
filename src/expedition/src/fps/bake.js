import { pc } from '../world/engine.js';
var GLOW_INTENSITY = 1.7;
// Readability. The beasts' authored palettes are dark (the Frontier Bear's coat is #33241b) and
// read as black shapes in a land's light, far darker than their turntable renders and icons.
//   lift: each baked colour's lightness is raised in sRGB (luma^power, at most `max` times),
//     keeping its hue, so a dark coat reads against the ground while a muzzle, claws, plates and
//     sores stay lighter than it (the authored value structure).
//   ambient, fill: beasts take more of the land's ambient light, plus a fill in the land's fog
//     colour (`fill` of their albedo), so a side out of the sun is shaded in the land's tone,
//     not black (or the cold blue of a bare ambient).
//   rim: a fresnel edge in the land's fog (sky) colour, `rim` of it (`rimNight` in a dark land),
//     so a silhouette separates from trees and grass at night and in fog.
var READ = { power: 1 / 1.7, max: 2.3, ambient: 1.3, fill: 0.35, rim: 0.2, rimNight: 0.4 };
// Accents per model, by source material: a new colour (sRGB) and whether it glows. The marsh
// beasts get warm bellies and mouths against the green; the Snapper's sores glow.
var ACCENTS = {
  fmob_toad: { '#cbbe8b': ['#d9a24e'], '#b4525c': ['#e8693a'], '#4f1c1e': ['#9a3a22'] },
  fmob_croc: {
    '#c4b074': ['#dd9a40'],
    '#9c8a57': ['#c27f3a'],
    croc_mouth_dark: ['#b8452a'],
    croc_mouth: ['#ef7a3c'],
    '#c9646e': ['#ea7c46'],
  },
  fmob_snapper: {
    emis_swamp_gas_light: ['#ffe27a', true],
    emis_swamp_gas_dark: ['#c9771c', true],
    emis_swamp_gas: ['#f5b02e', true],
  },
};
var luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
function lift(rgb) {
  const l = luma(rgb[0], rgb[1], rgb[2]);
  if (l <= 0.001) {
    return rgb;
  }
  let k = Math.min(READ.max, Math.pow(l, READ.power) / l);
  const top = Math.max(rgb[0], rgb[1], rgb[2]) * k;
  if (top > 1) {
    k /= top;
  }
  rgb[0] *= Math.max(1, k);
  rgb[1] *= Math.max(1, k);
  rgb[2] *= Math.max(1, k);
  return rgb;
}
var BAKED_EMISSIVE_CHUNK = `
uniform vec3 mob_rim;
uniform vec3 mob_fill;
void getEmission() {
	float facing = abs(dot(dNormalW, dViewDirW));
	dEmission = dAlbedo * mob_fill + mob_rim * pow(1.0 - facing, 3.0);
}
`;
var BAKED_DIFFUSE_CHUNK = `
uniform vec3 material_diffuse;
void getAlbedo() {
	dAlbedo = material_diffuse.rgb;
	vec3 grain = vec3(1.0);
	#ifdef STD_DIFFUSE_TEXTURE
		grain = {STD_DIFFUSE_TEXTURE_DECODE}(texture2DBias({STD_DIFFUSE_TEXTURE_NAME}, {STD_DIFFUSE_TEXTURE_UV}, {STD_TEXTURE_BIAS})).{STD_DIFFUSE_TEXTURE_CHANNEL};
	#endif
	#ifdef STD_DIFFUSE_VERTEX
		dAlbedo *= saturate(vVertexColor.rgb) * mix(vec3(1.0), grain, vVertexColor.a);
	#else
		dAlbedo *= grain;
	#endif
}
`;
var rgbToHex = (r, g, b) =>
  '#' +
  [r, g, b]
    .map((channel) =>
      Math.round(Math.min(1, Math.max(0, channel)) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');
class MobBaker {
  constructor(engine) {
    this.engine = engine;
    this.cache = /* @__PURE__ */ new Map();
    this.lit = /* @__PURE__ */ new Map();
    this.glow = null;
    this.ok = true;
    this.rim = new Float32Array(3);
    this.fill = new Float32Array(3);
  }
  // The rim follows the land's light: its fog colour, stronger when the land is dark (night).
  light() {
    const scene = this.engine.app.scene,
      fog = scene && (scene.fog ? scene.fog.color : scene.fogColor);
    if (!fog || !this.lit.size) {
      return;
    }
    const dark = 1 - Math.min(1, luma(fog.r, fog.g, fog.b) / 0.45),
      k = READ.rim + (READ.rimNight - READ.rim) * dark;
    this.rim[0] = fog.r * k;
    this.rim[1] = fog.g * k;
    this.rim[2] = fog.b * k;
    this.fill[0] = fog.r * READ.fill;
    this.fill[1] = fog.g * READ.fill;
    this.fill[2] = fog.b * READ.fill;
    for (const mat of this.lit.values()) {
      mat.setParameter('mob_rim', this.rim);
      mat.setParameter('mob_fill', this.fill);
    }
  }
  litMat(tex) {
    let mat = this.lit.get(tex);
    return (
      mat ||
      ((mat = new pc.StandardMaterial()),
      (mat.name = 'baked_' + (tex ? tex.name : 'flat')),
      (mat.diffuse = new pc.Color(1, 1, 1)),
      tex && (mat.diffuseMap = tex),
      (mat.diffuseVertexColor = true),
      (mat.diffuseVertexColorChannel = 'rgb'),
      (mat.vertexColorGamma = true),
      (mat.gloss = 0.1),
      (mat.metalness = 0),
      (mat.useMetalness = true),
      (mat.cull = pc.CULLFACE_NONE),
      mat.ambient.set(READ.ambient, READ.ambient, READ.ambient),
      // An emissive colour (any) so the emission chunk is in the shader; the chunk draws the rim.
      mat.emissive.set(1, 1, 1),
      mat.setParameter('mob_rim', this.rim),
      mat.setParameter('mob_fill', this.fill),
      mat.getShaderChunks(pc.SHADERLANGUAGE_GLSL).set('diffusePS', BAKED_DIFFUSE_CHUNK),
      mat.getShaderChunks(pc.SHADERLANGUAGE_GLSL).set('emissivePS', BAKED_EMISSIVE_CHUNK),
      (mat.shaderChunksVersion = pc.CHUNKAPI_2_8 || '2.8'),
      mat.update(),
      this.lit.set(tex, mat),
      mat)
    );
  }
  glowMat() {
    if (this.glow) {
      return this.glow;
    }
    const mat = (this.glow = new pc.StandardMaterial());
    mat.name = 'baked_glow';
    mat.useLighting = false;
    mat.diffuse = new pc.Color(0, 0, 0);
    mat.emissive = new pc.Color(1, 1, 1);
    mat.emissiveVertexColor = true;
    mat.emissiveVertexColorChannel = 'rgb';
    mat.vertexColorGamma = true;
    mat.emissiveIntensity = GLOW_INTENSITY;
    mat.cull = pc.CULLFACE_NONE;
    mat.update();
    return mat;
  }
  pulse(factor) {
    if (this.glow) {
      this.glow.emissiveIntensity = GLOW_INTENSITY * factor;
      this.glow.update();
    }
  }
  bake(modelKey, entity) {
    if (!this.ok) {
      return null;
    }
    let baked = this.cache.get(modelKey);
    if (baked === void 0) {
      try {
        baked = this._build(entity, modelKey);
      } catch (err) {
        console.warn('[bake] failed for', modelKey, err);
        baked = null;
      }
      this.cache.set(modelKey, baked);
    }
    return baked
      ? (walkTreeWithPath(entity, '', (node, path) => {
          const parts = baked.nodes.get(path);
          if (!parts || !node.render) {
            return;
          }
          const meshInstances = parts.map((part) => {
            const meshInstance = new pc.MeshInstance(part.mesh, part.glow ? this.glowMat() : this.litMat(part.tex));
            meshInstance._glow = part.glow;
            return meshInstance;
          });
          node.render.meshInstances = meshInstances;
          for (const meshInstance of meshInstances) {
            if (meshInstance._glow) {
              meshInstance.castShadows = false;
            }
          }
        }),
        baked)
      : null;
  }
  _build(root, modelKey) {
    const accents = ACCENTS[modelKey] || null,
      accentOf = (mat) => {
        if (!accents || !mat.name) return null;
        for (const key in accents) {
          if (mat.name === key || (key[0] === '#' && mat.name.includes(key))) return accents[key];
        }
        return null;
      };
    const device = this.engine.app.graphicsDevice,
      nodes = /* @__PURE__ */ new Map(),
      colorWeights = /* @__PURE__ */ new Map(),
      glowWeights = /* @__PURE__ */ new Map();
    walkTreeWithPath(root, '', (node, path) => {
      if (!node.render || !node.render.meshInstances.length) {
        return;
      }
      const texWeights = /* @__PURE__ */ new Map(),
        sources = [];
      for (const meshInstance of node.render.meshInstances) {
        const mat = meshInstance.material,
          mesh = meshInstance.mesh,
          positions = [],
          normals = [],
          uvs = [],
          colors = [],
          indices = [];
        mesh.getPositions(positions);
        mesh.getNormals(normals);
        mesh.getUvs(0, uvs);
        mesh.getColors(colors);
        mesh.getIndices(indices);
        const vertCount = positions.length / 3;
        if (!vertCount || !indices.length) continue;
        const accent = accentOf(mat),
          isGlow = accent ? !!accent[1] : mat.emissiveIntensity > 0.2 && mat.emissive.r + mat.emissive.g + mat.emissive.b > 0.25,
          tex = isGlow ? null : mat.diffuseMap || null;
        if (tex) {
          texWeights.set(tex, (texWeights.get(tex) || 0) + vertCount);
        }
        const baseColor = accent ? new pc.Color().fromString(accent[0]) : isGlow ? mat.emissive : mat.diffuse,
          hex = rgbToHex(baseColor.r, baseColor.g, baseColor.b);
        (isGlow ? glowWeights : colorWeights).set(hex, ((isGlow ? glowWeights : colorWeights).get(hex) || 0) + vertCount);
        sources.push({
          m: mat,
          tint: baseColor,
          pos: positions,
          nrm: normals,
          uv: uvs,
          col: colors,
          idx: indices,
          nv: vertCount,
          glow: isGlow,
          tex: tex,
        });
      }
      if (!sources.length) {
        return;
      }
      let mainTex = null,
        mainTexWeight = 0;
      for (const [texKey, weight] of texWeights) {
        if (weight > mainTexWeight) {
          mainTexWeight = weight;
          mainTex = texKey;
        }
      }
      const groups = /* @__PURE__ */ new Map();
      for (const src of sources) {
        let groupTex = src.glow ? null : src.tex && src.tex !== mainTex ? src.tex : mainTex,
          groupKey = src.glow ? 'glow' : groupTex,
          group = groups.get(groupKey);
        if (!group) {
          group = {
            tex: groupTex,
            glow: src.glow,
            p: [],
            n: [],
            uv: [],
            c: [],
            i: [],
            nv: 0,
          };
          groups.set(groupKey, group);
        }
        const baseIndex = group.nv,
          srcMat = src.m,
          colorScale =
            src.col.length >= src.nv * 4 ? (Math.max(src.col[0], src.col[1], src.col[2], src.col[4] || 0) > 1.5 ? 1 / 255 : 1) : 0,
          tint = src.tint,
          brightness = src.glow ? Math.min(1, Math.max(0.45, srcMat.emissiveIntensity / GLOW_INTENSITY)) : 1,
          rgb = [0, 0, 0],
          texAlpha = !src.glow && src.tex ? 255 : 0;
        for (let k = 0; k < src.nv; k++) {
          group.p.push(src.pos[k * 3], src.pos[k * 3 + 1], src.pos[k * 3 + 2]);
          group.n.push(src.nrm[k * 3] || 0, src.nrm[k * 3 + 1] || 0, src.nrm[k * 3 + 2] || 0);
          group.uv.push(src.uv[k * 2] || 0, src.uv[k * 2 + 1] || 0);
          rgb[0] = tint.r * brightness;
          rgb[1] = tint.g * brightness;
          rgb[2] = tint.b * brightness;
          if (colorScale && !src.glow) {
            rgb[0] *= Math.pow(src.col[k * 4] * colorScale, 1 / 2.2);
            rgb[1] *= Math.pow(src.col[k * 4 + 1] * colorScale, 1 / 2.2);
            rgb[2] *= Math.pow(src.col[k * 4 + 2] * colorScale, 1 / 2.2);
          }
          if (!src.glow) {
            lift(rgb);
          }
          group.c.push(Math.min(255, rgb[0] * 255) | 0, Math.min(255, rgb[1] * 255) | 0, Math.min(255, rgb[2] * 255) | 0, texAlpha);
        }
        for (let k = 0; k < src.idx.length; k++) {
          group.i.push(src.idx[k] + baseIndex);
        }
        group.nv += src.nv;
      }
      const parts = [];
      for (const group of groups.values()) {
        const mesh = new pc.Mesh(device);
        mesh.setPositions(group.p);
        mesh.setNormals(group.n);
        mesh.setUvs(0, group.uv);
        mesh.setColors32(group.c);
        mesh.setIndices(group.nv > 65535 ? new Uint32Array(group.i) : new Uint16Array(group.i));
        mesh.update(pc.PRIMITIVE_TRIANGLES);
        mesh.incRefCount();
        parts.push({
          mesh: mesh,
          tex: group.tex,
          glow: group.glow,
        });
      }
      nodes.set(path, parts);
    });
    const topKeys = (weights, count) =>
      [...weights.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, count)
        .map((entry) => entry[0]);
    return {
      nodes: nodes,
      colors: topKeys(colorWeights, 5),
      glowCols: topKeys(glowWeights, 3),
    };
  }
}
function walkTreeWithPath(node, path, visit) {
  visit(node, path);
  const children = node.children;
  for (let i = 0; i < children.length; i++) {
    walkTreeWithPath(children[i], path + '/' + i, visit);
  }
}
export { MobBaker };
