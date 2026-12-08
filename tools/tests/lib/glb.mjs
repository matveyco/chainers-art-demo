// Minimal GLB reader for headless tests: node hierarchy, transforms and the
// mesh bounds of every node, read from the accessors' min/max (no binary decode).
import { readFileSync } from 'node:fs';

export function readGlb(path) {
  const buf = readFileSync(path);
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('not a GLB: ' + path);
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.slice(20, 20 + jsonLen).toString('utf8'));
  const binStart = 20 + jsonLen;
  if (binStart + 8 <= buf.length) {
    const binLen = buf.readUInt32LE(binStart);
    gltf._bin = buf.subarray(binStart + 8, binStart + 8 + binLen);
  }
  return gltf;
}

// Decoded accessor data as a flat number array (float / unsigned ints, tightly or stride packed).
export function readAccessor(gltf, index) {
  const acc = gltf.accessors[index],
    view = gltf.bufferViews[acc.bufferView],
    comps = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[acc.type],
    size = { 5126: 4, 5125: 4, 5123: 2, 5121: 1 }[acc.componentType],
    stride = view.byteStride || comps * size,
    base = (view.byteOffset || 0) + (acc.byteOffset || 0),
    bin = gltf._bin,
    out = new Array(acc.count * comps);
  for (let i = 0; i < acc.count; i++) {
    for (let c = 0; c < comps; c++) {
      const at = base + i * stride + c * size;
      out[i * comps + c] =
        acc.componentType === 5126
          ? bin.readFloatLE(at)
          : acc.componentType === 5125
            ? bin.readUInt32LE(at)
            : acc.componentType === 5123
              ? bin.readUInt16LE(at)
              : bin.readUInt8(at);
    }
  }
  return out;
}

// Column-major 4x4 helpers (same layout as glTF matrices).
const ident = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function mul(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}
function trs(node) {
  if (node.matrix) return node.matrix.slice();
  const [tx, ty, tz] = node.translation || [0, 0, 0];
  const [x, y, z, w] = node.rotation || [0, 0, 0, 1];
  const [sx, sy, sz] = node.scale || [1, 1, 1];
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    tx, ty, tz, 1,
  ];
}
export const apply = (m, p) => [
  m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
  m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
  m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
];

// Returns [{ name, parent, depth, local, world, box: {min,max} (node space) | null, wbox (model space) | null }]
export function glbNodes(path) {
  const gltf = readGlb(path);
  const out = [];
  const scene = gltf.scenes[gltf.scene || 0];
  const visit = (index, parent, parentWorld, depth) => {
    const node = gltf.nodes[index];
    const local = trs(node);
    const world = mul(parentWorld, local);
    let box = null;
    if (node.mesh !== undefined) {
      for (const prim of gltf.meshes[node.mesh].primitives) {
        const acc = gltf.accessors[prim.attributes.POSITION];
        if (!acc.min) continue;
        if (!box) box = { min: acc.min.slice(), max: acc.max.slice() };
        else for (let i = 0; i < 3; i++) (box.min[i] = Math.min(box.min[i], acc.min[i])), (box.max[i] = Math.max(box.max[i], acc.max[i]));
      }
    }
    let wbox = null;
    if (box) {
      wbox = { min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9] };
      for (let c = 0; c < 8; c++) {
        const p = apply(world, [c & 1 ? box.max[0] : box.min[0], c & 2 ? box.max[1] : box.min[1], c & 4 ? box.max[2] : box.min[2]]);
        for (let i = 0; i < 3; i++) (wbox.min[i] = Math.min(wbox.min[i], p[i])), (wbox.max[i] = Math.max(wbox.max[i], p[i]));
      }
    }
    const rec = { name: node.name || '', parent, depth, local, world, box, wbox };
    out.push(rec);
    for (const child of node.children || []) visit(child, rec, world, depth + 1);
  };
  for (const root of scene.nodes) visit(root, null, ident(), 0);
  return out;
}
