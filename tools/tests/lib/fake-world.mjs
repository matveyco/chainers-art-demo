// A minimal world for running the game's Mobs class in node: the real PlayCanvas scene graph
// (no device), mob models rebuilt from the shipped GLB node trees with their mesh bounds,
// a flat or sloped terrain and the real CollisionWorld for props.
import * as pc from 'playcanvas';
import { readGlb, readAccessor } from './glb.mjs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execSync } from 'node:child_process';
import { mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const REPO = fileURLToPath(new URL('../../../', import.meta.url));
export const MODELS = join(REPO, 'site/demos/expedition/assets/models/');
export const SRC = join(REPO, 'src/expedition/src/');
// The rebuilt sources before this work: the baseline for before/after numbers.
export const BEFORE_REF = 'c5cd414';

const refDirs = new Map();
// The game sources at a git ref, extracted to a temp folder (for before/after measurements).
export function srcAt(ref) {
  if (refDirs.has(ref)) return refDirs.get(ref);
  const dir = mkdtempSync(join(tmpdir(), 'exp-ref-'));
  execSync(`git archive ${ref} src/expedition/src | tar -x -C ${dir}`, { cwd: REPO });
  refDirs.set(ref, join(dir, 'src/expedition/src/'));
  return refDirs.get(ref);
}
export const beforeSrc = () => srcAt(BEFORE_REF);
export const load = (srcRoot, rel) => import(pathToFileURL(join(srcRoot, rel)).href);

const glbCache = new Map();
function buildModel(name) {
  const path = join(MODELS, name + '.glb');
  if (!existsSync(path)) return null;
  let gltf = glbCache.get(name);
  if (!gltf) glbCache.set(name, (gltf = readGlb(path)));
  const mat = {
    diffuse: new pc.Color(0.4, 0.35, 0.3),
    emissive: new pc.Color(0, 0, 0),
    emissiveIntensity: 0,
  };
  const make = (index) => {
    const node = gltf.nodes[index];
    const e = new pc.Entity(node.name || name);
    if (node.matrix) {
      const m = new pc.Mat4();
      m.set(node.matrix);
      e.setLocalPosition(m.getTranslation());
      e.setLocalRotation(new pc.Quat().setFromMat4(m));
      e.setLocalScale(m.getScale());
    } else {
      if (node.translation) e.setLocalPosition(...node.translation);
      if (node.rotation) e.setLocalRotation(new pc.Quat(...node.rotation));
      if (node.scale) e.setLocalScale(...node.scale);
    }
    if (node.mesh !== undefined) {
      const meshInstances = [];
      for (const prim of gltf.meshes[node.mesh].primitives) {
        const acc = gltf.accessors[prim.attributes.POSITION];
        if (!acc.min) continue;
        const min = new pc.Vec3(...acc.min),
          max = new pc.Vec3(...acc.max),
          box = new pc.BoundingBox();
        box.setMinMax(min, max);
        const key = node.mesh + ':' + gltf.meshes[node.mesh].primitives.indexOf(prim);
        let geo = gltf._geo && gltf._geo.get(key);
        if (!geo) {
          geo = {
            pos: readAccessor(gltf, prim.attributes.POSITION),
            idx: prim.indices !== undefined ? readAccessor(gltf, prim.indices) : null,
          };
          (gltf._geo || (gltf._geo = new Map())).set(key, geo);
        }
        // Same mesh object for every instance of the model, like the engine's shared resources.
        const mesh = geo.mesh || (geo.mesh = {
          aabb: box,
          getPositions(out) {
            out.push(...geo.pos);
            return geo.pos.length / 3;
          },
          getIndices(out) {
            if (geo.idx) out.push(...geo.idx);
            return geo.idx ? geo.idx.length : 0;
          },
        });
        meshInstances.push({ mesh, material: mat });
      }
      if (meshInstances.length) e.render = { meshInstances };
    }
    for (const child of node.children || []) e.addChild(make(child));
    return e;
  };
  const scene = gltf.scenes[gltf.scene || 0];
  if (scene.nodes.length === 1) {
    const root = make(scene.nodes[0]);
    return root;
  }
  const root = new pc.Entity(name);
  for (const i of scene.nodes) root.addChild(make(i));
  return root;
}

export function fakeEngine() {
  const app = { root: new pc.Entity('root') };
  // Like the application root: enabled in the hierarchy, so `node.enabled` reads true.
  app.root._enabledInHierarchy = true;
  return {
    app,
    hasModel: () => false,
    model(name, opts = {}) {
      const built = buildModel(name);
      if (built) {
        built.name = name;
        return built;
      }
      const e = new pc.Entity(name);
      return e;
    },
    glowOf() {},
    animate() {},
    flatMaterial() {
      return {};
    },
  };
}

// Every effect call is recorded (kind → count) and otherwise ignored.
export function fakeFx() {
  const calls = {};
  const later = [];
  return new Proxy(
    { calls, later },
    {
      get(target, prop) {
        if (prop in target) return target[prop];
        if (prop === 'later') return (delay, fn) => later.push(fn);
        return (kind) => {
          const key = prop + (typeof kind === 'string' ? ':' + kind : '');
          calls[key] = (calls[key] || 0) + 1;
        };
      },
    },
  );
}

export async function fakeLevel(srcRoot, heightAt = () => 0) {
  const { CollisionWorld } = await load(srcRoot, 'fps/solids.js');
  const solids = new CollisionWorld(128, heightAt);
  return {
    heightAt,
    solids,
    terrain: { slopeAt: () => 0, isWater: () => false },
    bounds: 100,
  };
}

export function fakeActor(x = 0, z = 0, y = 0) {
  const actor = {
    pos: new pc.Vec3(x, y, z),
    vel: new pc.Vec3(),
    radius: 0.38,
    height: 1.8,
    alive: true,
    isPlayer: true,
    taken: [],
    pushes: [],
    hurt(dmg, fx, fz, kind) {
      actor.taken.push({ dmg, kind });
    },
    push(x, y, z) {
      actor.pushes.push([x, y, z]);
    },
  };
  return actor;
}

// A Mobs instance from a source tree (current or before), with flashes stubbed out
// (they need a graphics device).
export async function makeMobs(srcRoot = SRC, heightAt) {
  const { Mobs } = await load(srcRoot, 'fps/mobs.js');
  Mobs.prototype._flashes = function (mob) {
    mob.flashMis = [];
  };
  Mobs.prototype._flashMat = () => ({});
  const engine = fakeEngine(),
    level = await fakeLevel(srcRoot, heightAt),
    fx = fakeFx(),
    shots = { fired: [], fire(s) { this.fired.push(s); return s; } };
  const mobs = new Mobs(engine, level, fx, shots);
  return { mobs, engine, level, fx, shots, pc };
}

// Mesh boxes of a spawned mob's model (world space via the node transforms), the ground truth
// of "what is drawn" for the hit-volume measurements. Optionally only nodes matching `filter`.
export function drawnBoxes(mob, filter = () => true) {
  const out = [];
  const visit = (node) => {
    if (node.name === 'flash' || node.name === 'corpse_piece') return;
    if (node.render && node.render.meshInstances && node.render.meshInstances.length && filter(node)) {
      const box = node.render.meshInstances[0].mesh.aabb;
      let min = box.getMin().clone(),
        max = box.getMax().clone();
      for (const mi of node.render.meshInstances) {
        min.min(mi.mesh.aabb.getMin());
        max.max(mi.mesh.aabb.getMax());
      }
      const inv = node.getWorldTransform().clone().invert();
      out.push({ node, min: [min.x, min.y, min.z], max: [max.x, max.y, max.z], world: node.getWorldTransform().clone(), inv });
    }
    for (const c of node.children) visit(c);
  };
  visit(mob.model);
  return out;
}

// Every triangle drawn for a mob, in world space, with the node it belongs to: the exact
// ground truth of "the shot visibly hit the beast".
export function drawnTris(mob) {
  const tris = [];
  const visit = (node) => {
    if (node.name === 'flash') return;
    if (node.render && node.render.meshInstances) {
      const world = node.getWorldTransform();
      for (const mi of node.render.meshInstances) {
        const pos = [],
          idx = [];
        if (!mi.mesh.getPositions) continue;
        mi.mesh.getPositions(pos);
        mi.mesh.getIndices(idx);
        const wp = [];
        const v = new pc.Vec3();
        for (let i = 0; i < pos.length; i += 3) {
          world.transformPoint(v.set(pos[i], pos[i + 1], pos[i + 2]), v);
          wp.push(v.x, v.y, v.z);
        }
        const n = idx.length ? idx.length : pos.length / 3;
        for (let i = 0; i + 2 < n; i += 3) {
          const a = idx.length ? idx[i] : i,
            b = idx.length ? idx[i + 1] : i + 1,
            c = idx.length ? idx[i + 2] : i + 2;
          tris.push({ node, p: [wp[a * 3], wp[a * 3 + 1], wp[a * 3 + 2], wp[b * 3], wp[b * 3 + 1], wp[b * 3 + 2], wp[c * 3], wp[c * 3 + 1], wp[c * 3 + 2]] });
        }
      }
    }
    for (const c of node.children) visit(c);
  };
  visit(mob.model);
  return tris;
}

// Möller–Trumbore, both faces. Returns the distance or -1.
export function rayTri(p, o, d) {
  const e1x = p[3] - p[0], e1y = p[4] - p[1], e1z = p[5] - p[2],
    e2x = p[6] - p[0], e2y = p[7] - p[1], e2z = p[8] - p[2],
    px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x,
    det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-12) return -1;
  const inv = 1 / det,
    tx = o[0] - p[0], ty = o[1] - p[1], tz = o[2] - p[2],
    u = (tx * px + ty * py + tz * pz) * inv;
  if (u < 0 || u > 1) return -1;
  const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x,
    v = (d[0] * qx + d[1] * qy + d[2] * qz) * inv;
  if (v < 0 || u + v > 1) return -1;
  const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
  return t > 0 ? t : -1;
}

export function rayBox(box, o, d, maxT = 1e9) {
  const inv = box.inv.data;
  const lo = [inv[0] * o[0] + inv[4] * o[1] + inv[8] * o[2] + inv[12], inv[1] * o[0] + inv[5] * o[1] + inv[9] * o[2] + inv[13], inv[2] * o[0] + inv[6] * o[1] + inv[10] * o[2] + inv[14]];
  const ld = [inv[0] * d[0] + inv[4] * d[1] + inv[8] * d[2], inv[1] * d[0] + inv[5] * d[1] + inv[9] * d[2], inv[2] * d[0] + inv[6] * d[1] + inv[10] * d[2]];
  let t0 = 0,
    t1 = maxT;
  for (let a = 0; a < 3; a++) {
    if (Math.abs(ld[a]) < 1e-12) {
      if (lo[a] < box.min[a] || lo[a] > box.max[a]) return -1;
      continue;
    }
    let ta = (box.min[a] - lo[a]) / ld[a],
      tb = (box.max[a] - lo[a]) / ld[a];
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta);
    t1 = Math.min(t1, tb);
    if (t0 > t1) return -1;
  }
  return t0;
}

export function randomIn(box, rnd = Math.random) {
  const p = new pc.Vec3(
    box.min[0] + (box.max[0] - box.min[0]) * rnd(),
    box.min[1] + (box.max[1] - box.min[1]) * rnd(),
    box.min[2] + (box.max[2] - box.min[2]) * rnd(),
  );
  return box.world.transformPoint(p, p);
}

export function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export { pc };
