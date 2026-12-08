import { pc } from '../world/engine.js';
var GLOW_INTENSITY = 1.7;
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
      mat.getShaderChunks(pc.SHADERLANGUAGE_GLSL).set('diffusePS', BAKED_DIFFUSE_CHUNK),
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
        baked = this._build(entity);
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
  _build(root) {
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
        const isGlow = mat.emissiveIntensity > 0.2 && mat.emissive.r + mat.emissive.g + mat.emissive.b > 0.25,
          tex = isGlow ? null : mat.diffuseMap || null;
        if (tex) {
          texWeights.set(tex, (texWeights.get(tex) || 0) + vertCount);
        }
        const baseColor = isGlow ? mat.emissive : mat.diffuse,
          hex = rgbToHex(baseColor.r, baseColor.g, baseColor.b);
        (isGlow ? glowWeights : colorWeights).set(hex, ((isGlow ? glowWeights : colorWeights).get(hex) || 0) + vertCount);
        sources.push({
          m: mat,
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
          tint = src.glow ? srcMat.emissive : srcMat.diffuse,
          brightness = src.glow ? Math.min(1, Math.max(0.45, srcMat.emissiveIntensity / GLOW_INTENSITY)) : 1,
          texAlpha = !src.glow && src.tex ? 255 : 0;
        for (let k = 0; k < src.nv; k++) {
          group.p.push(src.pos[k * 3], src.pos[k * 3 + 1], src.pos[k * 3 + 2]);
          group.n.push(src.nrm[k * 3] || 0, src.nrm[k * 3 + 1] || 0, src.nrm[k * 3 + 2] || 0);
          group.uv.push(src.uv[k * 2] || 0, src.uv[k * 2 + 1] || 0);
          let red = tint.r * brightness,
            green = tint.g * brightness,
            blue = tint.b * brightness;
          if (colorScale && !src.glow) {
            red *= Math.pow(src.col[k * 4] * colorScale, 1 / 2.2);
            green *= Math.pow(src.col[k * 4 + 1] * colorScale, 1 / 2.2);
            blue *= Math.pow(src.col[k * 4 + 2] * colorScale, 1 / 2.2);
          }
          group.c.push(Math.min(255, red * 255) | 0, Math.min(255, green * 255) | 0, Math.min(255, blue * 255) | 0, texAlpha);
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
