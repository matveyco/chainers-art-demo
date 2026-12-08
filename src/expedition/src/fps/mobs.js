import { pc, ent, walkTree } from '../world/engine.js';
import { GRID, TILE, HALF } from './terrain.js';
import { ballisticVelocity } from './shots.js';
import { clamp, lerp } from '../core/util.js';
import { MOBS, HIT_ZONES, ZONES, PLAYER } from './config.js';
import { rayVsSphere } from './solids.js';
import { MobBaker } from './bake.js';

// Mobs: every beast of a mission, its AI, hit registration, reactions and death.
//
// Hit volumes. At spawn every part node of the model becomes volumes that follow the node
// (and so every pose, lunge, rear and head turn): each mesh node is cut into a few boxes that
// hug its triangles (fitBoxes: slabs along its longest side, then cuts where they save the most
// air — body, legs, shins, arms, tail, quills…); `head` and `jaw` boxes count as head shots;
// `armor_*` are boxes with health; `weak_*` are their drawn box plus a sphere of at least
// HIT_ZONES.weakMin (0.25 m) or weakMinBoss (0.4 m). A ray takes the first box it enters; the
// head wins where its own surface is drawn (within HEAD_TOL) behind the air of a body box; a
// plate wins if it is entered no deeper than ARMOR_TOL behind the first box. A sore counts where
// its own triangles are the first thing drawn, or where a visible part of it, about as deep as
// the surface the shot lands on, lies within a ring around the ray that makes it at least the
// minimum sphere wide (_soreHit); a sore under a live plate only where it shows past it.
// `MOBS[id].hitBoxes[node]` replaces a node's boxes (model space, scale 1) where the mesh is
// misleading: the Tusker's head node carries its tusks, so only its skull boxes are head and the
// tusks are body boxes of their own.
// Node names read: head, jaw, leg_<fl|fr|bl|br|ml|mr>, shin_<..> (child of a leg, bends),
// arm_l/r, body|torso (rearing pivot), sway_tail, sway_quills, muzzle, weak_*, armor_*, glow_*,
// spinZ_*.
//
// Reactions. damage() calls react(): a flinch scaled by the share of health taken and pushed
// from the side the hit came from, a head snap on head shots, a capped knock-back by mass, and
// a stagger (wind-up cancelled, 0.35–0.5 s) on heavy hits or weak-spot hits.
//   mobs.react(mob, dealt, opts)   — call it to add a reaction without damage, e.g.
//     mobs.react(mob, 0, { dx, dz, force: 2, zone: 'head', stagger: true })
//     opts: dx/dz (direction the hit travels), x/y/z (impact), zone, force (× flinch),
//     knock (m/s-ish push), stagger (force a stagger).
//   mobs.onHitReact = (mob, info) => {}  — called after every reaction, info: { dealt, zone,
//     crit, killed, stagger, force, dx, dz, x, y, z, owner, weapon }. Use it for hit-stop or
//     camera kicks (check owner === player: squad shots and burns react too).
//
// Death. A beast breaks into its part nodes, which tumble with gravity and bounce on the
// terrain for about a second, then sink into the ground; a burst in the land's colour
// (ZONES[zone].gore) goes with it. Bosses buckle for 2.4 s first.
//
// Sound cues sent to cb.sfx(cue, mob): alert, windup_<kind>, strike_<kind>, crash, blink,
// kamikaze (Shardling running in), intro (elite/boss first sees you), death_boss, collapse.
// cb.intro(mob) is called once when an elite, alpha or boss first wakes up.

var DEG = Math.PI / 180;
var TAU = Math.PI * 2;
var LEG_PHASE = {
  fl: 0,
  br: 0.08,
  fr: 0.5,
  bl: 0.58,
  ml: 0.3,
  mr: 0.8,
};
// Share of a wind-up during which the beast still follows its target; then the aim is locked.
// A bite locks at half its wind-up: a 0.5 s snarl leaves 0.25 s to step out of the jaws, about
// 1.2 m at walking speed, more than the jaws' reach (BITE_JAWS + the player's radius, 0.93 m).
var BITE_LOCK = 0.5;
var AIM_LOCK = 0.72;
// A bite hurts actors within this radius (plus the actor's own) of where the jaws close; the
// small beasts' (not elites or bosses) jaws are BITE_JAWS_SMALL.
var BITE_JAWS = 0.55;
var BITE_JAWS_SMALL = 0.42;
// Feet more than this above the beast's own ground clear a slam (a jump near its apex does).
var SLAM_CLEAR = 1.1;
// A slam's ring is never bigger than a player who starts walking SLAM_REACT s into the wind-up can
// leave (with SLAM_SPARE m to spare): close in on a boss and the walk out still works.
var SLAM_REACT = 0.3;
var SLAM_SPARE = 1.2;
// A mortar volley: the first shell lands where the target stood at launch (no lead), the rest on a
// ring MORTAR_RING x the blast radius around it, leaving a MORTAR_GAP (radians) opening to one side
// of the line from the beast: standing still costs about one shell, walking out the gap none.
var MORTAR_RING = 1.15;
var MORTAR_GAP = 1.75;
// Lead of a single spit, in shares of its flight time.
var SPIT_LEAD = 0.3;
// Hit acceptance behind the first body surface (metres).
// Smallest ring (metres) around a ray in which a visible sore still counts (see _soreHit).
var SORE_SLACK = 0.1;
var SORE_SLACK_BOSS = 0.16;
// How much deeper than the surface the shot lands on a sore seen by the ring may lie (plus the ring).
var SORE_DEPTH = 0.12;
var SEAL = 0.025;
var SEAL_DEPTH = 0.3;
var ARMOR_TOL = 0.15;
// A head surface this close behind what the ray meets first (fur, a mane) still takes the shot.
var HEAD_TOL = 0.15;
// How far behind the first box an exact triangle check may still find a sore or plate in the open.
var OPEN_DEPTH = 3;
// Knock-back: largest change of speed from one hit, and how much faster than its run a beast
// can be pushed.
var KNOCK_HIT = 4;
var KNOCK_OVER = 4.5;
// Pack and summon beasts climb out of the ground for this long (hittable all the while).
var SPAWN_RISE = 0.45;
// Hit flash: the struck part's soft additive lift (emissive intensity), how long, and how often.
var HIT_FLASH = { glow: 0.3, time: 0.035, every: 0.12 };
var CORPSE_TUMBLE = 1.05;
var CORPSE_SINK = 0.7;
var BOSS_DEATH = 2.4;
var GRAVITY = 22;
var BLINK_TELL = {
  kind: 'blink',
  windup: 0.5,
  cool: 0,
};
var _tmpVec = new pc.Vec3();
var _tmpVec2 = new pc.Vec3();
var _tmpMat = new pc.Mat4();
var _tmpMat2 = new pc.Mat4();
var _tmpQuat = new pc.Quat();
var _tmpQuat2 = new pc.Quat();
// Rearing on a body/torso pivot (degrees per unit of mob.rear): body lift, foreleg raise (X) and spread (Z),
// forearm curl, head pitch back to the player, jaw, and the whole-model tilt that is left. The bear's values are
// the art hand-off's checked slam pose (fmob_bear_rear_*).
var REAR_POSE = {
  default: { body: 36, tilt: 8 },
  fmob_bear: { body: 55, legX: -30, legZ: 14, shin: -40, head: 45, jaw: 30, tilt: 6 },
};
// Shin fold while the foot is up, per model: front and hind factors on the lift (positive X swings the foot
// back), or `counter` for many-legged walkers (the shin turns against its thigh). From each artist's rig notes.
var SHIN_FOLD = {
  default: { front: -1, hind: 1 },
  fmob_wolf: { front: 1, hind: 0.6 },
  fmob_boar: { front: 0.8, hind: -0.6 },
  fmob_bear: { front: -0.6, hind: 0.8 },
  fmob_golem: { front: 1, hind: 1 },
  fmob_crab: { counter: 0.6 },
  fmob_shardling: { counter: 0.6 },
};
// Sores that count only while the beast rears (mob.rear > 0.4): standing, the bear's belly sphere sits
// inside its flank and would turn every side shot at belly height into a weak hit (art hand-off note 4).
var WEAK_ON_REAR = { fmob_bear: ['belly'] };
// The crab's claws-up bite wind-up: [X, Y] degrees per claw, and the jaw.
var CLAWS_UP = {
  fmob_crab: { l: [-55, 15], r: [-35, -50], jaw: 30 },
};
var nextMobId = 1;
// Shadow budget: every beast's body and head cast; only the SHADOW_FULL nearest beasts within
// SHADOW_FULL_R m of the camera also cast with their legs, jaw, tail and the rest (each part is a
// shadow draw in every cascade it touches; a hold-out of 40 beasts spent 2,500 draws on them).
var SHADOW_FULL = 6;
var SHADOW_FULL_R = 22;
var SHADOW_CORE = /^(body|torso|head)$/;
// The facing a state asks for this frame (one shared buffer, read right after _think's switch).
var FACE = [0, 0];
var faceTo = (x, z) => ((FACE[0] = x), (FACE[1] = z), FACE);
var isMeshNode = (node) => !!(node.render && node.render.meshInstances && node.render.meshInstances.length);
function meshBox(node) {
  let min = null,
    max = null;
  for (const meshInst of node.render.meshInstances) {
    const aabb = meshInst.mesh && meshInst.mesh.aabb;
    if (!aabb) continue;
    const lo = aabb.getMin(),
      hi = aabb.getMax();
    if (!min) {
      min = [lo.x, lo.y, lo.z];
      max = [hi.x, hi.y, hi.z];
    } else {
      min = [Math.min(min[0], lo.x), Math.min(min[1], lo.y), Math.min(min[2], lo.z)];
      max = [Math.max(max[0], hi.x), Math.max(max[1], hi.y), Math.max(max[2], hi.z)];
    }
  }
  return min ? { min: min, max: max } : null;
}
// A part's mesh as a few boxes that hug its triangles: first cut into slabs along its longest side
// (about 0.45 m each, up to 5), then boxes are cut in two where that saves the most volume, while a
// cut leaves at most FIT_KEEP of a box's volume, up to FIT_MAX boxes for a small part and
// FIT_MAX_BIG for a big one.
// A tapering spire, a mound, a thin crab leg or the tree on the Snapper's shell is hit where it is
// drawn, not in the air of one big box around it. Shared meshes share the result.
var SLAB = 0.45;
var FIT_MAX = 6;
var FIT_MAX_BIG = 24;
var FIT_KEEP = 0.8;
var FIT_MIN = 0.1;
var slabCache = new WeakMap();
// The triangles (node space) of a part as pieces to cut, optionally only those `keep(tris, i)` accepts.
// A piece is a convex polygon (flat x, y, z list) with its bounds.
function piecesOf(pts) {
  const lo = [1e9, 1e9, 1e9],
    hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < pts.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      if (pts[i + k] < lo[k]) lo[k] = pts[i + k];
      if (pts[i + k] > hi[k]) hi[k] = pts[i + k];
    }
  }
  return { pts: pts, lo: lo, hi: hi };
}
function triBounds(tris, keep) {
  const out = [];
  for (let i = 0; i < tris.length; i += 9) {
    if (keep && !keep(tris, i)) continue;
    out.push(piecesOf(Array.prototype.slice.call(tris, i, i + 9)));
  }
  return out;
}
// The part of a convex polygon on one side of the plane `axis = at` (keepAbove: the side above).
function clipPoly(pts, axis, at, keepAbove) {
  const out = [],
    n = pts.length / 3;
  for (let i = 0; i < n; i++) {
    const a = i * 3,
      b = ((i + 1) % n) * 3,
      da = keepAbove ? pts[a + axis] - at : at - pts[a + axis],
      db = keepAbove ? pts[b + axis] - at : at - pts[b + axis];
    if (da >= 0) out.push(pts[a], pts[a + 1], pts[a + 2]);
    if ((da >= 0) !== (db >= 0)) {
      const f = da / (da - db);
      out.push(pts[a] + (pts[b] - pts[a]) * f, pts[a + 1] + (pts[b + 1] - pts[a + 1]) * f, pts[a + 2] + (pts[b + 2] - pts[a + 2]) * f);
    }
  }
  return out;
}
function boundOf(pieces) {
  const box = { min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9] };
  for (const piece of pieces) {
    for (let k = 0; k < 3; k++) {
      if (piece.lo[k] < box.min[k]) box.min[k] = piece.lo[k];
      if (piece.hi[k] > box.max[k]) box.max[k] = piece.hi[k];
    }
  }
  return box;
}
// Volume with a floor on each side, so a flat plate still counts as something.
var boxVol = (box) => Math.max(0.04, box.max[0] - box.min[0]) * Math.max(0.04, box.max[1] - box.min[1]) * Math.max(0.04, box.max[2] - box.min[2]);
// Pieces cut to `from`…`to` along an axis (a triangle that crosses a cut is clipped to each side).
function cutPieces(pieces, axis, from, to) {
  const out = [];
  for (const piece of pieces) {
    if (piece.hi[axis] < from || piece.lo[axis] > to) continue;
    if (piece.lo[axis] >= from && piece.hi[axis] <= to) {
      out.push(piece);
      continue;
    }
    let pts = piece.pts;
    if (piece.lo[axis] < from) pts = clipPoly(pts, axis, from, true);
    if (pts.length && piece.hi[axis] > to) pts = clipPoly(pts, axis, to, false);
    if (pts.length >= 3) out.push(piecesOf(pts));
  }
  return out;
}
// A box cut in two at a quarter, the middle or three quarters of each side that is long enough,
// best (least volume) first.
var CUTS = [0.25, 0.5, 0.75];
function splitLeaf(leaf) {
  const out = [];
  for (let k = 0; k < 3; k++) {
    const lo = leaf.box.min[k],
      hi = leaf.box.max[k];
    if (hi - lo < FIT_MIN) continue;
    for (const f of CUTS) {
      const at = lo + (hi - lo) * f,
        a = cutPieces(leaf.pieces, k, lo, at),
        b = cutPieces(leaf.pieces, k, at, hi);
      if (!a.length || !b.length) continue;
      const boxA = boundOf(a),
        boxB = boundOf(b);
      out.push({ vol: boxVol(boxA) + boxVol(boxB), a: { pieces: a, box: boxA }, b: { pieces: b, box: boxB } });
    }
  }
  return out.sort((p, q) => p.vol - q.vol);
}
// The cut worth making in a box, or null: the best single cut if it leaves at most FIT_KEEP of the
// volume; else (a thin spike on a broad body, where either half still holds a tall box) the cut
// whose halves, each cut once more, would.
function bestCut(leaf) {
  const vol = boxVol(leaf.box),
    splits = splitLeaf(leaf);
  if (!splits.length) return null;
  if (splits[0].vol <= vol * FIT_KEEP) {
    return { a: splits[0].a, b: splits[0].b, save: vol - splits[0].vol };
  }
  let deep = null;
  for (const split of splits.slice(0, 3)) {
    let after = 0;
    for (const child of [split.a, split.b]) {
      const next = splitLeaf(child)[0];
      after += next ? Math.min(next.vol, boxVol(child.box)) : boxVol(child.box);
    }
    if (after <= vol * FIT_KEEP && (!deep || after < deep.after)) deep = { after: after, split: split };
  }
  return deep ? { a: deep.split.a, b: deep.split.b, save: (vol - deep.after) / 2 } : null;
}
function fitBoxes(pieces, maxBoxes = 0) {
  if (!pieces.length) {
    return [];
  }
  const whole = boundOf(pieces),
    ext = [whole.max[0] - whole.min[0], whole.max[1] - whole.min[1], whole.max[2] - whole.min[2]];
  // Big parts (a boss's shell with a tree on it) get more boxes than a leg.
  maxBoxes = maxBoxes || clamp(Math.round(FIT_MAX + 1.6 * (ext[0] + ext[1] + ext[2])), FIT_MAX, FIT_MAX_BIG);
  const axis = ext[0] >= ext[1] && ext[0] >= ext[2] ? 0 : ext[1] >= ext[2] ? 1 : 2,
    count = clamp(Math.round(ext[axis] / SLAB), 1, Math.min(5, maxBoxes)),
    step = ext[axis] / count,
    leaves = [];
  for (let s = 0; s < count; s++) {
    const from = whole.min[axis] + s * step,
      cut = cutPieces(pieces, axis, from, s === count - 1 ? whole.max[axis] : from + step);
    if (cut.length) {
      leaves.push({ pieces: cut, box: boundOf(cut) });
    }
  }
  // The cut that saves the most volume goes first, until none saves enough or the boxes run out.
  while (leaves.length < maxBoxes) {
    let leaf = null;
    for (const other of leaves) {
      if (other.cut === undefined) other.cut = bestCut(other);
      if (other.cut && (!leaf || other.cut.save > leaf.cut.save)) leaf = other;
    }
    if (!leaf) break;
    leaves.splice(leaves.indexOf(leaf), 1, leaf.cut.a, leaf.cut.b);
  }
  return leaves.map((leaf) => leaf.box);
}
function slabBoxes(node) {
  const whole = meshBox(node);
  if (!whole) {
    return [];
  }
  const key = node.render.meshInstances[0].mesh;
  const cached = key && slabCache.get(key);
  if (cached) {
    return cached;
  }
  const fitted = fitBoxes(triBounds(nodeTris(node))),
    boxes = fitted.length ? fitted : [whole];
  if (key) {
    slabCache.set(key, boxes);
  }
  return boxes;
}
// The triangles of a part (node space), for the one exact test rayHit needs: is anything drawn
// in front of a sore the ray reaches a little behind a body box?
var triCache = new WeakMap();
function nodeTris(node) {
  const key = node.render.meshInstances[0].mesh;
  let tris = key && triCache.get(key);
  if (tris) {
    return tris;
  }
  const out = [];
  for (const meshInst of node.render.meshInstances) {
    const mesh = meshInst.mesh;
    if (!mesh || !mesh.getPositions) continue;
    const pos = [],
      idx = [];
    try {
      mesh.getPositions(pos);
      mesh.getIndices(idx);
    } catch (err) {
      continue;
    }
    const n = idx.length || pos.length / 3;
    for (let i = 0; i + 2 < n; i += 3) {
      for (let k = 0; k < 3; k++) {
        const v = (idx.length ? idx[i + k] : i + k) * 3;
        out.push(pos[v], pos[v + 1], pos[v + 2]);
      }
    }
  }
  tris = new Float32Array(out);
  if (key) {
    triCache.set(key, tris);
  }
  return tris;
}
// First triangle along a ray given in world space, tested in node space. -1 if none before maxT.
function rayVsLocalTris(inv, tris, ox, oy, oz, dx, dy, dz, maxT) {
  const lox = inv[0] * ox + inv[4] * oy + inv[8] * oz + inv[12],
    loy = inv[1] * ox + inv[5] * oy + inv[9] * oz + inv[13],
    loz = inv[2] * ox + inv[6] * oy + inv[10] * oz + inv[14],
    ldx = inv[0] * dx + inv[4] * dy + inv[8] * dz,
    ldy = inv[1] * dx + inv[5] * dy + inv[9] * dz,
    ldz = inv[2] * dx + inv[6] * dy + inv[10] * dz;
  let best = -1;
  for (let i = 0; i < tris.length; i += 9) {
    const e1x = tris[i + 3] - tris[i],
      e1y = tris[i + 4] - tris[i + 1],
      e1z = tris[i + 5] - tris[i + 2],
      e2x = tris[i + 6] - tris[i],
      e2y = tris[i + 7] - tris[i + 1],
      e2z = tris[i + 8] - tris[i + 2],
      px = ldy * e2z - ldz * e2y,
      py = ldz * e2x - ldx * e2z,
      pz = ldx * e2y - ldy * e2x,
      det = e1x * px + e1y * py + e1z * pz;
    if (det > -1e-12 && det < 1e-12) continue;
    const inv2 = 1 / det,
      tx = lox - tris[i],
      ty = loy - tris[i + 1],
      tz = loz - tris[i + 2],
      u = (tx * px + ty * py + tz * pz) * inv2;
    if (u < 0 || u > 1) continue;
    const qx = ty * e1z - tz * e1y,
      qy = tz * e1x - tx * e1z,
      qz = tx * e1y - ty * e1x,
      v = (ldx * qx + ldy * qy + ldz * qz) * inv2;
    if (v < 0 || u + v > 1) continue;
    const t = (e2x * qx + e2y * qy + e2z * qz) * inv2;
    if (t > 0 && t < maxT && (best < 0 || t < best)) {
      best = t;
    }
  }
  return best;
}
// Ray against an axis-aligned box given in the space of an inverse world matrix `inv`
// (Float32Array, column-major). The ray parameter is the same in both spaces.
function rayVsLocalBox(inv, min, max, pad, ox, oy, oz, dx, dy, dz, maxT) {
  const lox = inv[0] * ox + inv[4] * oy + inv[8] * oz + inv[12],
    loy = inv[1] * ox + inv[5] * oy + inv[9] * oz + inv[13],
    loz = inv[2] * ox + inv[6] * oy + inv[10] * oz + inv[14],
    ldx = inv[0] * dx + inv[4] * dy + inv[8] * dz,
    ldy = inv[1] * dx + inv[5] * dy + inv[9] * dz,
    ldz = inv[2] * dx + inv[6] * dy + inv[10] * dz;
  let tNear = 0,
    tFar = maxT;
  for (let axis = 0; axis < 3; axis++) {
    const o = axis === 0 ? lox : axis === 1 ? loy : loz,
      d = axis === 0 ? ldx : axis === 1 ? ldy : ldz,
      lo = min[axis] - pad,
      hi = max[axis] + pad;
    if (Math.abs(d) < 1e-12) {
      if (o < lo || o > hi) {
        return -1;
      }
      continue;
    }
    let t0 = (lo - o) / d,
      t1 = (hi - o) / d;
    if (t0 > t1) {
      const swap = t0;
      t0 = t1;
      t1 = swap;
    }
    if (t0 > tNear) tNear = t0;
    if (t1 < tFar) tFar = t1;
    if (tNear > tFar) {
      return -1;
    }
  }
  return tNear;
}
// Distance from a point to an axis-aligned box.
function pointBoxDist(p, min, max) {
  let d2 = 0;
  for (let i = 0; i < 3; i++) {
    const v = p[i] < min[i] ? min[i] - p[i] : p[i] > max[i] ? p[i] - max[i] : 0;
    d2 += v * v;
  }
  return Math.sqrt(d2);
}
class Mobs {
  constructor(engine, level, fx, shots) {
    this.engine = engine;
    // scratch: this frame's leg angles of the beast being posed, by leg suffix (fl, fr, ml…)
    this._legAngles = {};
    this.level = level;
    this.fx = fx;
    this.shots = shots;
    this.list = [];
    this.actors = [];
    this.corpses = [];
    this.root = ent('mobs');
    this.corpseRoot = ent('corpses');
    engine.app.root.addChild(this.root);
    engine.app.root.addChild(this.corpseRoot);
    this.scale = {
      hp: 1,
      dmg: 1,
    };
    this.cb = {
      hurt: null,
      kill: null,
      sfx: null,
      hitActor: null,
      armor: null,
      summon: null,
      intro: null,
    };
    this.onHitReact = null;
    this.flow = null;
    this.flowT = 0;
    // Where shells and globs in flight will land ({ x, z, r, until }): telegraphs the squad reads.
    this.landing = [];
    // The one result object of rayHit: copy what you need before the next call.
    this._hit = {
      mob: null,
      t: 0,
      zone: 'body',
      part: null,
      x: 0,
      y: 0,
      z: 0,
    };
    this._flashMats = {};
    this.time = 0;
    // Bumped after every pose: cached inverse transforms of hit volumes are valid for one stamp.
    this.stamp = 1;
    this.baker = new MobBaker(engine);
  }
  // Additive overlays. Tells (a bite's hot flash, fuses, quills) are strong; hit flashes are a
  // soft lift (HIT_FLASH.glow) that keeps the beast's shading and form.
  _flashMat(color, soft = false) {
    const key = soft ? color + '_hit' : color;
    if (this._flashMats[key]) {
      return this._flashMats[key];
    }
    const mat = new pc.StandardMaterial();
    mat.useLighting = false;
    mat.useFog = false;
    mat.diffuse = new pc.Color(0, 0, 0);
    mat.emissive = new pc.Color().fromString(color);
    mat.emissiveIntensity = soft ? HIT_FLASH.glow : 1.6;
    mat.blendType = pc.BLEND_ADDITIVE;
    mat.depthWrite = false;
    mat.opacity = soft ? 0.4 : 0.85;
    mat.update();
    return (this._flashMats[key] = mat);
  }
  clear() {
    for (const mob of this.list) {
      mob.alive = false;
      if (mob.e) {
        mob.e.destroy();
        mob.e = null;
      }
    }
    this.list.length = 0;
    for (const corpse of this.corpses) {
      for (const piece of corpse.pieces) {
        piece.e.destroy();
      }
    }
    this.corpses.length = 0;
    this.landing.length = 0;
    this.flow = null;
  }
  get alive() {
    let count = 0;
    for (const mob of this.list) {
      if (mob.alive) {
        count++;
      }
    }
    return count;
  }
  // Awake, moving beasts: what caps packs, waves and summons (idle guards far away do not count).
  get active() {
    let count = 0;
    for (const mob of this.list) {
      if (mob.alive && mob.state !== 'idle' && !mob.def.still) {
        count++;
      }
    }
    return count;
  }
  spawn(type, x, z, opts = {}) {
    const def = MOBS[type];
    if (!def) {
      return null;
    }
    const engine = this.engine,
      scale = (def.scale || 1) * (opts.alpha ? 1.28 : 1) * (opts.scale || 0.96 + Math.random() * 0.1),
      entity = ent('mob_' + type),
      model = engine.model(def.model, {
        batch: false,
        size: [def.size[0] * 2, def.size[1], def.size[2] * 2],
        color: def.boss ? '#6a38c2' : def.elite ? '#8a4a2a' : '#5b5a62',
      }),
      baked = engine.hasModel(def.model) ? this.baker.bake(def.model, model) : null;
    model.setLocalScale(scale, scale, scale);
    entity.addChild(model);
    this.root.addChild(entity);
    const y = this.level.heightAt(x, z),
      rise = opts.from ? SPAWN_RISE : 0,
      mob = {
        id: nextMobId++,
        type: type,
        def: def,
        e: entity,
        model: model,
        sc: scale,
        x: x,
        y: y,
        z: z,
        yaw: opts.yaw ?? Math.random() * 360,
        vx: 0,
        vz: 0,
        fallV: 0,
        alive: true,
        maxHp: Math.round(def.hp * this.scale.hp * (opts.alpha ? 2.4 : 1) * (opts.hpK || 1)),
        hp: 0,
        state: opts.alert ? 'chase' : 'idle',
        t: 0,
        target: null,
        retarget: 0,
        cool: def.attacks.map((attack) => (attack.kind === 'summon' ? attack.cool * 0.5 : 0.4 + Math.random() * 1.2)),
        atk: null,
        seq: null,
        hitDone: false,
        home: opts.home || {
          x: x,
          z: z,
          r: 7,
        },
        wanderT: Math.random() * 3,
        wx: x,
        wz: z,
        alpha: !!opts.alpha,
        tag: opts.tag || null,
        dmgK: this.scale.dmg * (opts.alpha ? 1.25 : 1),
        gait: 0,
        moveK: 0,
        lunge: 0,
        rear: 0,
        crouch: 0,
        jawA: 0,
        headYaw: 0,
        headPitch: 0,
        // Reaction springs: body pitch/roll (degrees), shove along the body (m), head snap.
        kickP: 0,
        kickPV: 0,
        kickR: 0,
        kickRV: 0,
        shove: 0,
        shoveV: 0,
        headKick: 0,
        headKickV: 0,
        poise: 0,
        staggerT: 0,
        staggerCd: 0,
        slopeP: 0,
        slopeR: 0,
        air: 0,
        bristle: 0,
        // Wind-up poses of the new art: the crab's claws up (bite), the toad's throat sac swelling (leap).
        claws: 0,
        swell: 0,
        flashT: 0,
        slowT: 0,
        burnT: 0,
        burnDmg: 0,
        stunT: 0,
        spawnT: rise,
        riseT: rise,
        blinkT: 3 + Math.random() * 4,
        screamT: Math.random(),
        orbit: Math.random() < 0.5 ? 1 : -1,
        spin: [],
        glow: [],
        colors: baked ? baked.colors.slice() : [],
        glowCols: baked ? baked.glowCols.slice() : [],
        gore: (ZONES[def.zone] || ZONES.shard).gore,
        baked: !!baked,
        lastHurtBy: null,
        r: def.r * scale,
      };
    mob.hp = mob.maxHp;
    // Beasts that arrive awake (packs, waves, summons) announce themselves once they are out.
    mob.introPending = !!opts.alert && (def.elite || def.boss || !!opts.alpha);
    mob.mass = Math.max(0.6, (mob.r / 0.55) ** 2);
    mob.accel = def.accel || clamp(26 - mob.mass * 2.2, 8, 22);
    entity.setPosition(x, y, z);
    entity.setEulerAngles(0, mob.yaw, 0);
    mob.parts = this._parts(mob);
    this._shadowParts(mob);
    this._flashes(mob);
    if (rise > 0) {
      this.fx.burst('dust', x, y + 0.2, z, 10, 1 + mob.r * 0.6);
      this.fx.burst('dirt', x, y + 0.1, z, 8, 1, {
        radius: mob.r,
      });
    }
    this.list.push(mob);
    return mob;
  }
  _parts(mob) {
    const def = mob.def,
      parts = {
        legs: [],
        shins: [],
        arms: [],
        weak: [],
        armor: [],
        vols: [],
        head: null,
        jaw: null,
        tail: null,
        quills: null,
        muzzle: null,
        body: null,
        swell: null,
        headZone: null,
      },
      scale = mob.sc,
      seenMats = /* @__PURE__ */ new Set(),
      overrides = def.hitBoxes || null,
      modelWorld = mob.model.getWorldTransform(),
      // A box given in model space (scale 1) as the node-space bounds of its corners.
      toNode = (node, own) => {
        _tmpMat.copy(node.getWorldTransform()).invert();
        _tmpMat2.mul2(_tmpMat, modelWorld);
        const min = [1e9, 1e9, 1e9],
          max = [-1e9, -1e9, -1e9];
        for (let c = 0; c < 8; c++) {
          _tmpVec.set(c & 1 ? own[3] : own[0], c & 2 ? own[4] : own[1], c & 4 ? own[5] : own[2]);
          _tmpMat2.transformPoint(_tmpVec, _tmpVec);
          min[0] = Math.min(min[0], _tmpVec.x);
          min[1] = Math.min(min[1], _tmpVec.y);
          min[2] = Math.min(min[2], _tmpVec.z);
          max[0] = Math.max(max[0], _tmpVec.x);
          max[1] = Math.max(max[1], _tmpVec.y);
          max[2] = Math.max(max[2], _tmpVec.z);
        }
        return { min: min, max: max };
      },
      // The node's boxes with their kind: its fitted slabs, or its entry in MOBS[id].hitBoxes —
      // [x0, y0, z0, x1, y1, z1] boxes of the node's own kind, and `{ clip: [...], kind, max }`:
      // the node's triangles whose centre lies in `clip`, fitted as up to `max` boxes of `kind`
      // (the Tusker's tusks). Model space, scale 1.
      boxesOf = (node, kind) => {
        const own = overrides && overrides[node.name];
        if (!own) {
          return (isMeshNode(node) ? slabBoxes(node) : []).map((box) => ({ box: box, kind: kind }));
        }
        const out = [];
        for (const entry of typeof own[0] === 'number' ? [own] : own) {
          if (Array.isArray(entry)) {
            out.push({ box: toNode(node, entry), kind: kind });
          } else if (entry && entry.clip && isMeshNode(node)) {
            const clip = toNode(node, entry.clip),
              inside = (tris, i) =>
                pointBoxDist(
                  [(tris[i] + tris[i + 3] + tris[i + 6]) / 3, (tris[i + 1] + tris[i + 4] + tris[i + 7]) / 3, (tris[i + 2] + tris[i + 5] + tris[i + 8]) / 3],
                  clip.min,
                  clip.max,
                ) === 0;
            for (const box of fitBoxes(triBounds(nodeTris(node), inside), entry.max || 0)) {
              out.push({ box: box, kind: entry.kind || kind });
            }
          }
        }
        return out;
      },
      // One volume per box of the node; the boxes share the node's cached inverse transform.
      addVol = (node, kind) => {
        const cache = {
            n: node,
            inv: new Float32Array(16),
            st: 0,
          },
          added = boxesOf(node, kind);
        for (const entry of added) {
          parts.vols.push({
            n: node,
            kind: entry.kind,
            min: entry.box.min,
            max: entry.box.max,
            c: cache,
          });
        }
        return added;
      },
      makeZone = (node, key, kind) => {
        if (!isMeshNode(node)) {
          return null;
        }
        const box = meshBox(node);
        if (!box) {
          return null;
        }
        const half = [(box.max[0] - box.min[0]) / 2, (box.max[1] - box.min[1]) / 2, (box.max[2] - box.min[2]) / 2],
          sum = half[0] + half[1] + half[2],
          visual = ((sum - Math.max(...half)) / 2) * scale,
          minR = def.weakMin ?? (def.boss ? HIT_ZONES.weakMinBoss : HIT_ZONES.weakMin);
        return {
          n: node,
          key: key,
          kind: kind,
          c: new pc.Vec3((box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2, (box.min[2] + box.max[2]) / 2),
          min: box.min,
          max: box.max,
          // Head: mean half-extent (aim point, squad, muzzle). Weak spots are their drawn box
          // plus a sphere of at least minR around its centre.
          r: kind === 'head' ? (sum / 3) * scale : kind === 'weak' ? Math.max(minR, visual * 1.1) : visual,
          seen: visual,
          alive: true,
          hp: 0,
          cover: null,
          inv: new Float32Array(16),
          st: 0,
        };
      };
    walkTree(mob.model, (node) => {
      const nodeName = node.name || '';
      if (node.render && !mob.baked) {
        for (const meshInst of node.render.meshInstances) {
          const mat = meshInst.material;
          if (!mat || seenMats.has(mat)) continue;
          seenMats.add(mat);
          const glowing = mat.emissiveIntensity > 0.2 && mat.emissive.r + mat.emissive.g + mat.emissive.b > 0.3,
            col = glowing ? mat.emissive : mat.diffuse;
          (glowing ? mob.glowCols : mob.colors).push(
            '#' +
              [col.r, col.g, col.b]
                .map((channel) =>
                  Math.round(clamp(channel, 0, 1) * 255)
                    .toString(16)
                    .padStart(2, '0'),
                )
                .join(''),
          );
        }
      }
      if (nodeName === 'head') {
        parts.head = node;
        parts.headRest = node.getLocalEulerAngles().clone();
        parts.headZone = makeZone(node, 'head', 'head');
        const added = addVol(node, 'head');
        if (parts.headZone && overrides && overrides.head) {
          // The aim point and size of a head whose boxes are given: the head boxes, not the whole mesh.
          const own = boundOf(added.filter((entry) => entry.kind === 'head').map((entry) => ({ lo: entry.box.min, hi: entry.box.max })));
          if (own.min[0] <= own.max[0]) {
            const zone = parts.headZone;
            zone.min = own.min;
            zone.max = own.max;
            zone.c.set((own.min[0] + own.max[0]) / 2, (own.min[1] + own.max[1]) / 2, (own.min[2] + own.max[2]) / 2);
            zone.r = ((own.max[0] - own.min[0] + own.max[1] - own.min[1] + own.max[2] - own.min[2]) / 6) * scale;
          }
        }
      } else if (nodeName === 'jaw') {
        parts.jaw = node;
        parts.jawRest = node.getLocalEulerAngles().clone();
        addVol(node, 'head');
      } else if (nodeName.startsWith('leg_')) {
        parts.legs.push({
          n: node,
          off: LEG_PHASE[nodeName.slice(4, 6)] ?? 0,
          rest: node.getLocalEulerAngles().clone(),
        });
        addVol(node, 'body');
      } else if (nodeName.startsWith('shin_')) {
        const key = nodeName.slice(5, 7);
        parts.shins.push({
          n: node,
          off: LEG_PHASE[key] ?? 0,
          back: key[0] === 'b',
          rest: node.getLocalEulerAngles().clone(),
        });
        addVol(node, 'body');
      } else if (nodeName.startsWith('arm_')) {
        parts.arms.push({
          n: node,
          side: nodeName.endsWith('_l') ? 1 : -1,
          rest: node.getLocalEulerAngles().clone(),
        });
        addVol(node, 'body');
      } else if (nodeName === 'body' || nodeName === 'torso') {
        parts.body = node;
        parts.bodyRest = node.getLocalEulerAngles().clone();
        addVol(node, 'body');
      } else if (nodeName.startsWith('sway_tail')) {
        parts.tail = node;
        parts.tailRest = node.getLocalEulerAngles().clone();
        addVol(node, 'body');
      } else if (nodeName.startsWith('sway_quills')) {
        parts.quills = node;
        addVol(node, 'body');
      } else if (nodeName.startsWith('weak_')) {
        // The toad's throat sac rides on its jaw and swells as the leap tell.
        if (nodeName === 'weak_throat' && def.model === 'fmob_toad') parts.swell = node;
        const weakZone = makeZone(node, nodeName.slice(5), 'weak');
        // A sore that only faces the player while the beast rears (the bear's belly in the slam wind-up).
        if (weakZone && (WEAK_ON_REAR[def.model] || EMPTY).includes(weakZone.key)) weakZone.onRear = true;
        if (weakZone) {
          parts.weak.push(weakZone);
        }
      } else if (nodeName.startsWith('armor_')) {
        // Plates are their mesh box, tested on their own (see rayHit), not as body volumes.
        const plate = makeZone(node, nodeName.slice(6), 'armor');
        if (plate) {
          plate.hp = plate.hpMax = Math.max(20, mob.maxHp * HIT_ZONES.armorHp);
          parts.armor.push(plate);
        }
      } else if (nodeName === 'muzzle') {
        parts.muzzle = node;
      } else if (nodeName.startsWith('spinZ_') || (node === mob.model && isMeshNode(node))) {
        addVol(node, 'body');
      } else if (isMeshNode(node) && !nodeName.startsWith('glow_') && !nodeName.startsWith('bob_') && !nodeName.startsWith('deco_')) {
        // Any other solid part counts as body (new models may add segments such as a neck).
        addVol(node, 'body');
      }
      if (nodeName.startsWith('glow_') && !mob.baked) {
        this.engine.glowOf(node, mob.glow);
      } else if (nodeName.startsWith('spinZ_')) {
        mob.spin.push({
          n: node,
          ax: 1,
        });
      }
    });
    if (!parts.vols.length) {
      // Placeholder box or an unusual model: one box of the table size.
      parts.vols.push({
        n: mob.model,
        kind: 'body',
        min: [-def.size[0], 0, -def.size[2]],
        max: [def.size[0], def.size[1], def.size[2]],
        c: {
          n: mob.model,
          inv: new Float32Array(16),
          st: 0,
        },
      });
    }
    // A sore under a live plate is shielded by it.
    for (const weak of parts.weak) {
      weak.n.getWorldTransform().transformPoint(weak.c, _tmpVec2);
      for (const plate of parts.armor) {
        _tmpMat.copy(plate.n.getWorldTransform()).invert();
        _tmpMat.transformPoint(_tmpVec2, _tmpVec);
        if (pointBoxDist([_tmpVec.x, _tmpVec.y, _tmpVec.z], plate.min, plate.max) * scale <= weak.seen + 0.02) {
          weak.cover = plate;
          break;
        }
      }
    }
    // Broad phase: a sphere around every volume at rest, with room for poses.
    let top = 0,
      reach = 0;
    const corners = [];
    for (const vol of [...parts.vols, ...parts.armor]) {
      const world = vol.n.getWorldTransform();
      for (let c = 0; c < 8; c++) {
        _tmpVec.set(c & 1 ? vol.max[0] : vol.min[0], c & 2 ? vol.max[1] : vol.min[1], c & 4 ? vol.max[2] : vol.min[2]);
        world.transformPoint(_tmpVec, _tmpVec);
        corners.push(_tmpVec.x - mob.x, _tmpVec.y - mob.y, _tmpVec.z - mob.z);
        top = Math.max(top, _tmpVec.y - mob.y);
      }
    }
    mob.boundY = top * 0.5;
    for (let i = 0; i < corners.length; i += 3) {
      reach = Math.max(reach, Math.hypot(corners[i], corners[i + 1] - mob.boundY, corners[i + 2]));
    }
    for (const weak of parts.weak) {
      weak.n.getWorldTransform().transformPoint(weak.c, _tmpVec);
      reach = Math.max(reach, weak.r + Math.hypot(_tmpVec.x - mob.x, _tmpVec.y - mob.y - mob.boundY, _tmpVec.z - mob.z));
    }
    // Room for rearing, lunges and reactions.
    mob.boundR = reach * 1.25 + 0.4;
    if (!mob.colors.length) {
      mob.colors = ['#5b5a62', '#37363c'];
    }
    return parts;
  }
  // The casting mesh instances of a beast: `core` (the root mesh, body, torso, head) always cast,
  // `rest` only while the beast is one of the nearest (see _shadowLod). Starts with core only.
  _shadowParts(mob) {
    const core = [],
      rest = [];
    walkTree(mob.model, (node) => {
      if (!isMeshNode(node)) return;
      for (const meshInst of node.render.meshInstances) {
        if (!meshInst.castShadows || meshInst._glow) continue;
        (node === mob.model || SHADOW_CORE.test(node.name || '') ? core : rest).push(meshInst);
        if (node !== mob.model && !SHADOW_CORE.test(node.name || '')) meshInst.castShadows = false;
      }
    });
    // a model with no core part (a placeholder box) keeps everything
    if (!core.length) {
      for (const meshInst of rest) meshInst.castShadows = true;
      rest.length = 0;
    }
    mob.shadowRest = rest;
    mob.shadowFull = false;
  }
  _setShadowFull(mob, full) {
    if (mob.shadowFull === full) return;
    mob.shadowFull = full;
    for (const meshInst of mob.shadowRest) meshInst.castShadows = full;
  }
  // Picks the beasts that cast full shadows, a few times a second.
  _shadowLod(dt) {
    if ((this._shadowT = (this._shadowT || 0) - dt) > 0) return;
    this._shadowT = 0.2;
    const cam = this.engine.camera && this.engine.camera.getPosition(),
      near = this._shadowNear || (this._shadowNear = []);
    near.length = 0;
    for (const mob of this.list) {
      if (!mob.shadowRest || !mob.shadowRest.length) continue;
      const d2 = cam ? (mob.x - cam.x) ** 2 + (mob.z - cam.z) ** 2 : 0;
      // a little hysteresis, so a beast on the edge does not flicker
      mob._shadowD2 = d2 * (mob.shadowFull ? 0.8 : 1);
      if ((mob.alive || mob.state === 'dying') && mob._shadowD2 < SHADOW_FULL_R * SHADOW_FULL_R) near.push(mob);
      else this._setShadowFull(mob, false);
    }
    near.sort((a, b) => a._shadowD2 - b._shadowD2);
    for (let i = 0; i < near.length; i++) this._setShadowFull(near[i], i < SHADOW_FULL);
  }
  _flashes(mob) {
    mob.flashMis = [];
    // The overlay of each part node, so a hit can light just the part it struck.
    mob.flashParts = new Map();
    const mat = this._flashMat('#fff3c4'),
      nodes = [];
    walkTree(mob.model, (node) => {
      if (isMeshNode(node)) {
        nodes.push(node);
      }
    });
    for (const node of nodes) {
      const flashMis = node.render.meshInstances
        .filter((meshInst) => !meshInst._glow)
        .map((meshInst) => {
          const flashMi = new pc.MeshInstance(meshInst.mesh, mat);
          flashMi.visible = false;
          return flashMi;
        });
      if (!flashMis.length) continue;
      const flashEnt = ent('flash');
      flashEnt.addComponent('render', {
        meshInstances: flashMis,
        castShadows: false,
        receiveShadows: false,
      });
      node.addChild(flashEnt);
      for (const meshInst of flashMis) {
        meshInst.visible = false;
      }
      mob.flashMis.push(...flashMis);
      mob.flashParts.set(node, flashMis);
    }
  }
  // Light the beast (or one part node of it) with an overlay for `time` seconds; `soft` is a hit's
  // light lift, otherwise a strong tell.
  _flash(mob, color = '#fff3c4', time = 0.07, node = null, soft = false) {
    const mat = this._flashMat(color, soft),
      only = node && mob.flashParts ? mob.flashParts.get(node) : null;
    if (only) {
      for (const meshInst of mob.flashMis) {
        meshInst.visible = false;
      }
    }
    for (const meshInst of only || mob.flashMis) {
      meshInst.material = mat;
      meshInst.visible = true;
    }
    mob.flashT = time;
  }
  _unflash(mob) {
    mob.flashT = 0;
    for (const meshInst of mob.flashMis) {
      meshInst.visible = false;
    }
  }
  // The part node nearest to a point on the beast (the one a shot struck).
  _partAt(mob, x, y, z) {
    let best = null,
      bestD = 1 / 0;
    const p = [0, 0, 0];
    for (const vol of mob.parts.vols) {
      const inv = this._inv(vol.c);
      p[0] = inv[0] * x + inv[4] * y + inv[8] * z + inv[12];
      p[1] = inv[1] * x + inv[5] * y + inv[9] * z + inv[13];
      p[2] = inv[2] * x + inv[6] * y + inv[10] * z + inv[14];
      const d = pointBoxDist(p, vol.min, vol.max);
      if (d < bestD) {
        bestD = d;
        best = vol.n;
      }
    }
    return best;
  }
  zonePos(mob, zone, out = new pc.Vec3()) {
    return zone.n.getWorldTransform().transformPoint(zone.c, out);
  }
  aimPoint(mob, out = new pc.Vec3()) {
    return mob.parts.headZone ? this.zonePos(mob, mob.parts.headZone, out) : out.set(mob.x, mob.y + mob.def.size[1] * mob.sc * 0.55, mob.z);
  }
  centre(mob, out = new pc.Vec3()) {
    return out.set(mob.x, mob.y + mob.def.size[1] * mob.sc * 0.5 + mob.air, mob.z);
  }
  _inv(vol) {
    if (vol.st !== this.stamp) {
      vol.st = this.stamp;
      _tmpMat.copy(vol.n.getWorldTransform()).invert();
      vol.inv.set(_tmpMat.data);
    }
    return vol.inv;
  }
  // A sore reached behind the first body box still counts when nothing
  // drawn is in front of it: the box was air there (recessed cores, mouths, throats).
  _openTo(entered, t, plate, ox, oy, oz, dirX, dirY, dirZ) {
    if (plate && rayVsLocalTris(this._inv(plate), nodeTris(plate.n), ox, oy, oz, dirX, dirY, dirZ, t - 0.005) >= 0) {
      return false;
    }
    const seen = this._seenNodes || (this._seenNodes = new Set());
    seen.clear();
    for (let i = 0; i < entered.length; i += 2) {
      const vol = entered[i];
      if (entered[i + 1] >= t || seen.has(vol.n)) continue;
      seen.add(vol.n);
      if (rayVsLocalTris(this._inv(vol.c), nodeTris(vol.n), ox, oy, oz, dirX, dirY, dirZ, t - 0.005) >= 0) {
        return false;
      }
    }
    return !this._soreInFront(t, ox, oy, oz, dirX, dirY, dirZ);
  }
  // A sore seen through a crack: if rays SEAL m to both sides of the shot (left and right, or above
  // and below) meet something drawn more than SEAL_DEPTH in front of it (a recessed sore's own rim
  // is closer than that), the shot slipped through a seam between two body pieces, and the sore on
  // the far side does not count.
  _sealed(entered, t, ox, oy, oz, dirX, dirY, dirZ) {
    let ax = -dirZ,
      az = dirX;
    const len = Math.hypot(ax, az) || 1;
    ax /= len;
    az /= len;
    const bx = dirY * az,
      by = dirZ * ax - dirX * az,
      bz = -dirY * ax,
      shut = (u, v) => !this._openTo(entered, t - SEAL_DEPTH, null, ox + ax * u + bx * v, oy + by * v, oz + az * u + bz * v, dirX, dirY, dirZ);
    // A crack is drawn on both sides of the shot; the edge of a leg or head in front only on one.
    return !((shut(SEAL, 0) && shut(-SEAL, 0)) || (shut(0, SEAL) && shut(0, -SEAL)));
  }
  // Is another sore of the beast drawn on the ray before t? (A sore is no hit volume, so without
  // this a far-side sore would show through the near one.) The beast and the sore being tested are
  // set by rayHit.
  _soreInFront(t, ox, oy, oz, dirX, dirY, dirZ) {
    const mob = this._occMob;
    if (!mob) return false;
    for (const other of mob.parts.weak) {
      if (other === this._occSelf || !other.alive || !isMeshNode(other.n)) continue;
      if (rayVsLocalTris(this._inv(other), nodeTris(other.n), ox, oy, oz, dirX, dirY, dirZ, t - 0.005) >= 0) {
        return true;
      }
    }
    return false;
  }
  // Is an open sore honestly hit? Yes where its own triangles are the first thing drawn on the
  // ray; and, so small sores stay easy to hit (HIT_ZONES.weakMin), when a visible part of the
  // sore lies within a small ring around the ray (sampled with 12 offset rays). A sore hidden
  // under the skin (the croc's mouth with the jaw shut) is not visible, so the snout over it
  // never counts.
  _soreHit(mob, weak, inv, entered, pad, ox, oy, oz, dirX, dirY, dirZ, maxT, firstT = 1 / 0) {
    const soreTris = nodeTris(weak.n),
      tSore = rayVsLocalTris(inv, soreTris, ox, oy, oz, dirX, dirY, dirZ, maxT);
    if (tSore >= 0 && this._openTo(entered, tSore, null, ox, oy, oz, dirX, dirY, dirZ) && this._sealed(entered, tSore, ox, oy, oz, dirX, dirY, dirZ)) {
      return true;
    }
    const half = Math.min(weak.max[0] - weak.min[0], weak.max[1] - weak.min[1], weak.max[2] - weak.min[2]) * 0.5 * mob.sc,
      ring = clamp(weak.r - half, mob.def.boss ? SORE_SLACK_BOSS : SORE_SLACK, weak.r) + pad;
    // The ring only forgives a near miss beside the sore: the sore must lie about as deep as the
    // surface the shot itself lands on. A sore on the far side, seen under the belly or through a
    // gap by a ring sample, never counts from the near side.
    let surfT = 1 / 0;
    const seen = this._seenNodes || (this._seenNodes = new Set());
    seen.clear();
    for (let i = 0; i < entered.length; i += 2) {
      const vol = entered[i];
      if (seen.has(vol.n)) continue;
      seen.add(vol.n);
      const t = rayVsLocalTris(this._inv(vol.c), nodeTris(vol.n), ox, oy, oz, dirX, dirY, dirZ, Math.min(maxT, surfT));
      if (t >= 0) surfT = t;
    }
    for (const plate of mob.parts.armor) {
      if (!plate.alive) continue;
      const t = rayVsLocalTris(this._inv(plate), nodeTris(plate.n), ox, oy, oz, dirX, dirY, dirZ, Math.min(maxT, surfT));
      if (t >= 0) surfT = t;
    }
    // A shot that meets nothing drawn: the first box it enters stands in for the surface.
    maxT = Math.min(maxT, (surfT < 1 / 0 ? surfT : firstT) + SORE_DEPTH + ring);
    // Two axes across the ray.
    let ax = -dirZ,
      ay = 0,
      az = dirX;
    const len = Math.hypot(ax, az);
    if (len < 1e-4) {
      ax = 1;
      az = 0;
    } else {
      ax /= len;
      az /= len;
    }
    const bx = dirY * az - dirZ * ay,
      by = dirZ * ax - dirX * az,
      bz = dirX * ay - dirY * ax;
    for (let k = 0; k < 12; k++) {
      const ang = (k % 6) * (Math.PI / 3) + (k < 6 ? 0 : Math.PI / 6),
        rad = ring * (k < 6 ? 0.5 : 1),
        ca = Math.cos(ang) * rad,
        sa = Math.sin(ang) * rad;
      if (this._soreSeen(mob, inv, soreTris, ox + ax * ca + bx * sa, oy + ay * ca + by * sa, oz + az * ca + bz * sa, dirX, dirY, dirZ, maxT)) {
        return true;
      }
    }
    return false;
  }
  // Does an offset ray meet the sore with nothing of the beast drawn in front? (Its own boxes
  // are checked here: the main ray's entered list does not hold what the offset ray crosses.)
  _soreSeen(mob, inv, soreTris, ox, oy, oz, dirX, dirY, dirZ, maxT) {
    const t = rayVsLocalTris(inv, soreTris, ox, oy, oz, dirX, dirY, dirZ, maxT);
    if (t < 0) {
      return false;
    }
    const seen = this._seenNodes || (this._seenNodes = new Set()),
      parts = mob.parts;
    seen.clear();
    for (const vol of parts.vols) {
      if (seen.has(vol.n)) continue;
      const vinv = this._inv(vol.c);
      if (rayVsLocalBox(vinv, vol.min, vol.max, 0, ox, oy, oz, dirX, dirY, dirZ, t) < 0) continue;
      seen.add(vol.n);
      if (rayVsLocalTris(vinv, nodeTris(vol.n), ox, oy, oz, dirX, dirY, dirZ, t - 0.005) >= 0) {
        return false;
      }
    }
    for (const plate of parts.armor) {
      if (plate.alive && rayVsLocalTris(this._inv(plate), nodeTris(plate.n), ox, oy, oz, dirX, dirY, dirZ, t - 0.005) >= 0) {
        return false;
      }
    }
    return !this._soreInFront(t, ox, oy, oz, dirX, dirY, dirZ);
  }
  // Where the ray first meets the drawn surface of a head node (head, jaw) inside one of its head
  // boxes, behind the first box entered; -1 if it does not.
  _headSurface(parts, entered, firstT, ox, oy, oz, dirX, dirY, dirZ, maxT) {
    const tested = this._headNodes || (this._headNodes = new Set());
    tested.clear();
    let best = -1;
    for (let i = 0; i < entered.length; i += 2) {
      const vol = entered[i];
      if (vol.kind !== 'head' || entered[i + 1] > firstT + OPEN_DEPTH || tested.has(vol.n)) continue;
      tested.add(vol.n);
      const inv = this._inv(vol.c),
        t = rayVsLocalTris(inv, nodeTris(vol.n), ox, oy, oz, dirX, dirY, dirZ, best >= 0 ? best : maxT);
      if (t < 0) continue;
      const px = ox + dirX * t,
        py = oy + dirY * t,
        pz = oz + dirZ * t,
        local = [inv[0] * px + inv[4] * py + inv[8] * pz + inv[12], inv[1] * px + inv[5] * py + inv[9] * pz + inv[13], inv[2] * px + inv[6] * py + inv[10] * pz + inv[14]];
      for (const other of parts.vols) {
        if (other.n === vol.n && other.kind === 'head' && pointBoxDist(local, other.min, other.max) < 0.01) {
          best = t;
          break;
        }
      }
    }
    return best;
  }
  // First beast along a ray, with the zone it was hit in. Returns the shared `_hit` or null.
  rayHit(ox, oy, oz, dirX, dirY, dirZ, maxDist, pad = 0, skip = null) {
    let hit = this._hit,
      bestT = maxDist,
      bestMob = null,
      bestZone = 'body',
      bestPart = null;
    for (const mob of this.list) {
      if (!mob.alive || mob === skip) continue;
      if (rayVsSphere(ox, oy, oz, dirX, dirY, dirZ, mob.x, mob.y + mob.boundY + mob.air, mob.z, mob.boundR + pad, bestT) < 0) continue;
      const parts = mob.parts,
        padLocal = pad / mob.sc;
      this._occMob = mob;
      this._occSelf = null;
      let firstT = 1 / 0,
        zone = 'body',
        part = null;
      const entered = this._entered || (this._entered = []);
      entered.length = 0;
      for (const vol of parts.vols) {
        const t = rayVsLocalBox(this._inv(vol.c), vol.min, vol.max, padLocal, ox, oy, oz, dirX, dirY, dirZ, bestT);
        if (t < 0) continue;
        entered.push(vol, t);
        if (t < firstT) {
          firstT = t;
          zone = vol.kind;
          part = vol.kind === 'head' ? parts.headZone : null;
        }
      }
      let specT = 1 / 0;
      // A head drawn behind the air of a body box still takes the shot: the ray meets the head's
      // own surface, inside a head box, with nothing drawn more than HEAD_TOL in front of it (a
      // neck or shoulder slab around the head in profile, the Blight Bear's mane over its skull).
      if (zone !== 'head' && parts.headZone) {
        const headT = this._headSurface(parts, entered, firstT, ox, oy, oz, dirX, dirY, dirZ, bestT);
        if (headT >= 0 && this._openTo(entered, headT - HEAD_TOL, null, ox, oy, oz, dirX, dirY, dirZ)) {
          specT = headT;
          zone = 'head';
          part = parts.headZone;
        }
      }
      for (const plate of parts.armor) {
        if (!plate.alive) continue;
        const vol = plate,
          t = rayVsLocalBox(this._inv(vol), vol.min, vol.max, padLocal, ox, oy, oz, dirX, dirY, dirZ, bestT);
        if (t >= 0 && t < specT && (t <= firstT + ARMOR_TOL || (t < firstT + OPEN_DEPTH && this._openTo(entered, t, null, ox, oy, oz, dirX, dirY, dirZ)))) {
          specT = t;
          zone = 'armor';
          part = plate;
        }
      }
      for (const weak of parts.weak) {
        if (!weak.alive || (weak.onRear && mob.rear < 0.4)) continue;
        this._occSelf = weak;
        const cover = weak.cover && weak.cover.alive ? weak.cover : null;
        const inv = this._inv(weak);
        let t = rayVsLocalBox(inv, weak.min, weak.max, padLocal, ox, oy, oz, dirX, dirY, dirZ, bestT),
          sphereT = -1;
        if (!cover) {
          this.zonePos(mob, weak, _tmpVec);
          sphereT = rayVsSphere(ox, oy, oz, dirX, dirY, dirZ, _tmpVec.x, _tmpVec.y, _tmpVec.z, weak.r + pad, bestT);
          if (sphereT >= 0 && (t < 0 || sphereT < t)) {
            t = sphereT;
          }
        }
        if (t < 0 || !(t < specT || (cover && part === cover))) continue;
        // A sore under a live plate counts only where it is drawn and nothing (the plate
        // included) is in front of it. An open sore: see _soreHit.
        if (
          cover
            ? t < firstT + OPEN_DEPTH && this._openTo(entered, t, cover, ox, oy, oz, dirX, dirY, dirZ)
            : t < firstT + OPEN_DEPTH && this._soreHit(mob, weak, inv, entered, pad, ox, oy, oz, dirX, dirY, dirZ, bestT, firstT)
        ) {
          specT = t;
          zone = 'weak';
          part = weak;
        }
      }
      this._occMob = this._occSelf = null;
      const mobT = Math.min(firstT, specT);
      if (mobT < bestT) {
        bestT = mobT;
        bestMob = mob;
        bestZone = zone;
        bestPart = part;
      }
    }
    return bestMob
      ? ((hit.mob = bestMob),
        (hit.t = bestT),
        (hit.zone = bestZone),
        (hit.part = bestPart),
        (hit.x = ox + dirX * bestT),
        (hit.y = oy + dirY * bestT),
        (hit.z = oz + dirZ * bestT),
        hit)
      : null;
  }
  damage(mob, amount, opts = {}) {
    if (!mob.alive) {
      return {
        dealt: 0,
        killed: false,
        zone: 'body',
      };
    }
    let zone = opts.zone || 'body',
      dealt = amount,
      crit = !!opts.crit;
    if (zone === 'head') {
      dealt *= opts.headK || 1.5;
      crit = true;
    } else if (zone === 'weak') {
      dealt *= HIT_ZONES.weak * (opts.weakK || 1);
      crit = true;
    } else if (zone === 'armor' && opts.part && opts.part.alive) {
      const plate = opts.part;
      plate.hp -= amount;
      dealt *= HIT_ZONES.armor;
      if (plate.hp <= 0) {
        this._breakArmor(mob, plate);
      }
    }
    dealt = Math.max(1, Math.round(dealt));
    mob.hp -= dealt;
    // Burn ticks carry no owner: they must not wipe who the beast is angry with.
    if (opts.owner) {
      mob.lastHurtBy = opts.owner;
    }
    const killed = mob.hp <= 0;
    if (!opts.dot) {
      // A hit reads through the marker, the number and the puff: the beast keeps its form. Only the
      // part struck lifts softly for a frame or two (a plate, a sore, or the part nearest the
      // impact), at most every HIT_FLASH.every s; a kill lights the whole beast.
      const broke = zone === 'armor' && opts.part && !opts.part.alive;
      if (killed || broke || !(this.time - mob.flashAt < HIT_FLASH.every)) {
        mob.flashAt = this.time;
        const color = zone === 'armor' ? '#9fd0ee' : crit ? '#ffd75a' : '#fff3c4',
          node = killed || broke
            ? null
            : (zone === 'armor' || zone === 'weak') && opts.part && opts.part.n
              ? opts.part.n
              : opts.x !== void 0
                ? this._partAt(mob, opts.x, opts.y, opts.z)
                : null;
        this._flash(mob, color, killed || broke ? 0.08 : HIT_FLASH.time, node, true);
      }
      if (opts.x !== void 0 && zone !== 'armor' && !killed) {
        this._spill(mob, opts.x, opts.y, opts.z, crit ? 5 : 3, opts.dx || 0, opts.dz || 0, 0.7);
      }
    }
    const reaction = this.react(mob, dealt, {
      ...opts,
      zone: zone,
      crit: crit,
      killed: killed,
    });
    if (opts.burn) {
      mob.burnT = 3;
      mob.burnDmg = Math.max(mob.burnDmg, opts.burn);
    }
    if (opts.slow) {
      mob.slowT = Math.max(mob.slowT, opts.slow);
    }
    if (opts.stun && !mob.def.boss && !killed) {
      mob.stunT = Math.max(mob.stunT, opts.stun);
      if (mob.state !== 'attack') {
        this._set(mob, 'stun');
      }
    }
    if (mob.state === 'idle') {
      this._alert(mob, true);
    }
    if (this.cb.hurt) {
      this.cb.hurt(mob, dealt, zone, killed, crit, opts);
    }
    if (killed) {
      this.kill(mob, opts);
    }
    return {
      dealt: dealt,
      killed: killed,
      zone: zone,
      crit: crit,
      stagger: reaction.stagger,
    };
  }
  // Hit reaction: flinch away from the hit, scaled by the share of health it took; head snap;
  // knock-back capped by mass; stagger on heavy hits. Public: see the note at the top.
  react(mob, dealt, opts = {}) {
    const def = mob.def,
      zone = opts.zone || 'body',
      result = {
        force: 0,
        stagger: false,
      };
    if (!mob.alive && !opts.killed) {
      return result;
    }
    let dx = opts.dx || 0,
      dz = opts.dz || 0,
      len = Math.hypot(dx, dz);
    if (len < 1e-4 && opts.x !== void 0) {
      dx = mob.x - opts.x;
      dz = mob.z - opts.z;
      len = Math.hypot(dx, dz);
    }
    if (len > 1e-4) {
      dx /= len;
      dz /= len;
    } else {
      dx = dz = 0;
    }
    const share = dealt / Math.max(1, mob.maxHp),
      weight = def.still ? 0.15 : def.boss ? 0.3 : def.elite ? 0.6 : 1,
      force = clamp(0.3 + share * 4, 0.3, 1.5) * weight * (opts.force ?? 1),
      yawRad = mob.yaw * DEG,
      along = dx * Math.sin(yawRad) + dz * Math.cos(yawRad),
      side = dx * Math.cos(yawRad) - dz * Math.sin(yawRad);
    result.force = force;
    mob.kickPV += along * 260 * force;
    mob.kickRV -= side * 200 * force;
    mob.shoveV += along * 1.4 * force;
    if (zone === 'head') {
      mob.headKickV += 320 * force;
    }
    if (opts.knock && !def.boss && !def.still && (dx || dz)) {
      const dv = Math.min(KNOCK_HIT, (opts.knock * 1.6) / mob.mass) / (def.elite ? 2.5 : 1);
      mob.vx += dx * dv;
      mob.vz += dz * dv;
      const speed = Math.hypot(mob.vx, mob.vz),
        cap = (mob.state === 'attack' && mob.atk && mob.atk.speed ? mob.atk.speed : def.speed) + KNOCK_OVER;
      if (speed > cap) {
        mob.vx *= cap / speed;
        mob.vz *= cap / speed;
      }
    }
    if (!opts.killed && !def.still && mob.state !== 'dying' && mob.spawnT <= 0) {
      mob.poise += dealt;
      let stagger = !!opts.stagger;
      if (!stagger && mob.staggerCd <= 0) {
        if (def.boss) {
          // Bosses reel only when their sores are being punished.
          stagger = zone === 'weak' && mob.poise >= mob.maxHp * 0.06;
        } else {
          const heavy = share >= (def.elite ? 0.12 : 0.25) || ((zone === 'weak' || zone === 'head') && share >= (def.elite ? 0.07 : 0.15));
          stagger = heavy || mob.poise >= mob.maxHp * (def.elite ? 0.3 : 0.45);
        }
      }
      if (stagger) {
        this._stagger(mob, force);
        result.stagger = true;
      }
    }
    if (this.onHitReact) {
      this.onHitReact(mob, {
        dealt: dealt,
        zone: zone,
        crit: !!opts.crit,
        killed: !!opts.killed,
        stagger: result.stagger,
        force: force,
        dx: dx,
        dz: dz,
        x: opts.x,
        y: opts.y,
        z: opts.z,
        owner: opts.owner || null,
        weapon: opts.weapon || null,
      });
    }
    return result;
  }
  _stagger(mob, force) {
    const def = mob.def;
    if (mob.state === 'attack' && mob.atk && mob.atk.kind === 'leap') {
      return;
    }
    if (mob.state === 'attack' && mob.atk && mob.atk.kind === 'charge' && def.elite) {
      return;
    }
    mob.seq = null;
    mob.rear = mob.crouch = mob.bristle = mob.claws = mob.swell = 0;
    mob.poise = 0;
    mob.staggerT = def.boss ? 0.6 : def.elite ? 0.45 : mob.mass < 1.5 ? 0.35 : 0.5;
    mob.staggerCd = mob.staggerT + (def.boss ? 6 : def.elite ? 2.2 : 1.1);
    mob.kickPV -= 120 * Math.max(0.6, force);
    mob.jawA = 1;
    this._set(mob, 'stagger');
  }
  _breakArmor(mob, plate) {
    plate.alive = false;
    // A plate breaking is an event: the whole beast lights up once.
    this._flash(mob, '#9fd0ee', 0.08, null, true);
    this.zonePos(mob, plate, _tmpVec);
    plate.n.enabled = false;
    this.fx.burst('plate', _tmpVec.x, _tmpVec.y, _tmpVec.z, 7, 1 + mob.sc * 0.3, {
      colors: mob.glowCols.length && mob.def.zone === 'shard' ? ['#4e4a59', '#2a2831', ...mob.glowCols.slice(0, 1)] : void 0,
    });
    this.fx.burst('spark', _tmpVec.x, _tmpVec.y, _tmpVec.z, 12, 1.4);
    this.fx.shake(0.25);
    mob.kickPV -= 160;
    if (!mob.def.boss) {
      mob.stunT = 0.6;
      this._set(mob, 'stun');
    }
    if (this.cb.armor) {
      this.cb.armor(mob, plate, _tmpVec);
    }
  }
  blast(x, y, z, radius, dmg, opts = {}) {
    const hits = [];
    // A copy: kills during the loop must not make the loop skip a neighbour.
    for (const mob of this.list.slice()) {
      if (!mob.alive || mob === opts.skip) continue;
      const dist = Math.hypot(mob.x - x, mob.y + mob.def.size[1] * mob.sc * 0.5 - y, mob.z - z) - mob.r;
      if (dist > radius) continue;
      const falloff = clamp(1 - Math.max(0, dist) / radius, 0.25, 1),
        flatDist = Math.hypot(mob.x - x, mob.z - z) || 1;
      this.damage(mob, dmg * falloff, {
        ...opts,
        zone: 'body',
        dx: (mob.x - x) / flatDist,
        dz: (mob.z - z) / flatDist,
        knock: opts.knock ?? 6,
        blast: true,
      });
      hits.push(mob);
    }
    return hits;
  }
  kill(mob, opts = {}) {
    if (!mob.alive) {
      return;
    }
    mob.alive = false;
    mob.hp = 0;
    const pos = this.centre(mob);
    if (this.cb.kill) {
      this.cb.kill(mob, opts, pos);
    }
    if (mob.def.boss) {
      mob.state = 'dying';
      mob.t = 0;
      mob.dying = BOSS_DEATH;
      mob.killOpts = opts;
      mob.puffT = 0;
      if (this.cb.sfx) {
        this.cb.sfx('death_boss', mob);
      }
      return;
    }
    this._die(mob, opts, pos);
  }
  // The beast breaks apart, spills, and (Shardlings) blows up. Removed from the list on the next update.
  _die(mob, opts, pos) {
    const def = mob.def,
      size = def.boss ? 3 : def.elite ? 1.8 : clamp(mob.sc * def.size[1], 0.6, 1.6);
    if (def.boom && !mob.noBoom) {
      this.fx.explode(pos.x, pos.y, pos.z, def.boom[0], mob.glowCols[0] || '#3fe0d0');
      if (this.cb.boom) {
        this.cb.boom(mob, pos.x, pos.y, pos.z, def.boom[0], def.boom[1] * mob.dmgK);
      }
    }
    let dx = opts.dx || 0,
      dz = opts.dz || 0;
    const len = Math.hypot(dx, dz);
    if (len > 1e-4) {
      dx /= len;
      dz /= len;
    }
    this._spill(mob, pos.x, pos.y, pos.z, Math.round(6 + 4 * size), dx, dz, 0.8 + size * 0.35, true);
    this._unflash(mob);
    this._breakApart(mob, dx, dz, opts.blast ? 1.6 : def.boss ? 0.6 : 1);
    if (mob.e) {
      mob.e.destroy();
      mob.e = null;
    }
    mob.state = 'dead';
  }
  // Goo or crystal in the colours of the beast's land.
  _spill(mob, x, y, z, count, dx, dz, scale, death = false) {
    const fx = this.fx,
      colors = mob.gore,
      crystal = mob.def.zone === 'shard' || mob.def.zone === 'any',
      opts = {
        colors: colors,
        dir: dx || dz ? [dx, death ? 0.9 : 0.5, dz] : void 0,
        angle: death ? 75 : 45,
      };
    if (crystal) {
      fx.burst('shard', x, y, z, Math.ceil(count * 0.7), scale, opts);
      if (death) {
        fx.burst('stone', x, y, z, Math.ceil(count * 0.5), scale, {
          colors: ['#4e4a59', '#2a2831', '#6a6478'],
        });
      }
    } else {
      fx.burst('goo', x, y, z, count, scale, opts);
      if (death) {
        fx.burst('gib', x, y, z, Math.ceil(count * 0.6), scale * 0.8, {
          colors: fx.meat ? fx.meat(mob.colors, colors) : colors,
        });
      }
    }
  }
  // Detach the part nodes into tumbling pieces (see _corpses).
  _breakApart(mob, dx, dz, kick) {
    const model = mob.model,
      nodes = [],
      hasMesh = (node) => {
        let found = false;
        walkTree(node, (child) => {
          if (!found && child.name !== 'flash' && isMeshNode(child) && child.enabled) {
            found = true;
          }
        });
        return found;
      },
      take = (parent) => {
        for (const child of parent.children.slice()) {
          if (child.name !== 'flash' && child.enabled && hasMesh(child) && nodes.length < 14) {
            nodes.push(child);
          }
        }
      };
    take(model);
    if (mob.parts.body) {
      take(mob.parts.body);
    }
    nodes.push(model);
    const def = mob.def,
      boss = !!def.boss,
      cx = mob.x,
      cy = mob.y + def.size[1] * mob.sc * 0.5,
      cz = mob.z,
      corpse = {
        t: 0,
        tumble: boss ? 1.7 : CORPSE_TUMBLE,
        sink: boss ? 1.2 : CORPSE_SINK,
        pieces: [],
      };
    for (const node of nodes) {
      const own = isMeshNode(node) ? meshBox(node) : null,
        world = node.getWorldTransform(),
        wscale = world.getScale(_tmpVec2).clone(),
        centre = own ? [(own.min[0] + own.max[0]) / 2, (own.min[1] + own.max[1]) / 2, (own.min[2] + own.max[2]) / 2] : [0, 0, 0],
        half = own ? [(own.max[0] - own.min[0]) / 2, (own.max[1] - own.min[1]) / 2, (own.max[2] - own.min[2]) / 2] : [0.15, 0.15, 0.15],
        rot = node.getRotation().clone(),
        holder = ent('corpse_piece');
      world.transformPoint(_tmpVec.set(centre[0], centre[1], centre[2]), _tmpVec);
      const px = _tmpVec.x,
        py = _tmpVec.y,
        pz = _tmpVec.z;
      this.corpseRoot.addChild(holder);
      holder.setPosition(px, py, pz);
      holder.setRotation(rot);
      node.reparent(holder);
      node.setLocalPosition(-centre[0] * wscale.x, -centre[1] * wscale.y, -centre[2] * wscale.z);
      node.setLocalEulerAngles(0, 0, 0);
      node.setLocalScale(wscale.x, wscale.y, wscale.z);
      // Out from the body, along the killing hit, and up.
      let ox = px - cx,
        oz = pz - cz;
      const olen = Math.hypot(ox, oz) || 1,
        spread = boss ? 1.2 : 2.2,
        push = (boss ? 1.2 : 2.4) * kick;
      ox /= olen;
      oz /= olen;
      const sorted = half.slice().sort((a, b) => a - b),
        ms = (wscale.x + wscale.y + wscale.z) / 3;
      corpse.pieces.push({
        e: holder,
        x: px,
        y: py,
        z: pz,
        vx: ox * spread * Math.random() + dx * push * (0.6 + Math.random() * 0.8) + mob.vx * 0.4,
        vy: (boss ? 1.5 : 2.5) + Math.random() * (boss ? 2 : 3) + (py - cy) * 1.2,
        vz: oz * spread * Math.random() + dz * push * (0.6 + Math.random() * 0.8) + mob.vz * 0.4,
        wx: (Math.random() - 0.5) * (boss ? 160 : 520),
        wy: (Math.random() - 0.5) * (boss ? 90 : 300),
        wz: (Math.random() - 0.5) * (boss ? 160 : 520),
        rest: Math.max(0.05, ((sorted[0] + sorted[1]) / 2) * ms * 0.85),
        size: Math.max(0.2, sorted[2] * ms * 2),
        bounced: 0,
      });
    }
    this.corpses.push(corpse);
  }
  _corpses(dt) {
    const level = this.level;
    for (let i = this.corpses.length - 1; i >= 0; i--) {
      const corpse = this.corpses[i];
      corpse.t += dt;
      if (corpse.t >= corpse.tumble + corpse.sink) {
        for (const piece of corpse.pieces) {
          piece.e.destroy();
        }
        this.corpses.splice(i, 1);
        continue;
      }
      const sinking = corpse.t > corpse.tumble,
        sinkK = sinking ? (corpse.t - corpse.tumble) / corpse.sink : 0;
      for (const piece of corpse.pieces) {
        if (!sinking) {
          piece.vy -= GRAVITY * dt;
          piece.x += piece.vx * dt;
          piece.y += piece.vy * dt;
          piece.z += piece.vz * dt;
          const floor = (level.solids ? level.solids.floor(piece.x, piece.z, piece.y, 0.3, 0.2) : level.heightAt(piece.x, piece.z)) + piece.rest;
          if (piece.y < floor) {
            piece.y = floor;
            if (piece.vy < 0) {
              if (piece.vy < -3 && piece.bounced < 2) {
                this.fx.burst('dust', piece.x, floor - piece.rest + 0.05, piece.z, 2, 0.5 + piece.size * 0.3);
              }
              piece.bounced++;
              piece.vy = -piece.vy * 0.3;
              piece.vx *= 0.55;
              piece.vz *= 0.55;
              piece.wx *= 0.45;
              piece.wy *= 0.45;
              piece.wz *= 0.45;
            }
          }
          piece.e.setPosition(piece.x, piece.y, piece.z);
          piece.e.rotate(piece.wx * dt, piece.wy * dt, piece.wz * dt);
        } else {
          piece.e.setPosition(piece.x, piece.y - sinkK * sinkK * piece.size, piece.z);
          const k = 1 - sinkK * 0.45;
          piece.e.setLocalScale(k, k, k);
        }
      }
    }
  }
  // The way out of every telegraphed attack covering (x, z), `pad` m wide (an actor's radius plus
  // room): a slam ring or fuse winding up, a leap's landing ring, shells and globs about to land,
  // a beam or a charge lining up. Returns a push { x, z } (direction times depth) or null.
  dangerAt(x, z, pad = 0.9, out = { x: 0, z: 0 }) {
    let px = 0,
      pz = 0,
      hit = false;
    const circle = (cx, cz, r) => {
      const dx = x - cx,
        dz = z - cz,
        d = Math.hypot(dx, dz),
        depth = r + pad - d;
      if (depth <= 0) return;
      hit = true;
      const k = d > 1e-3 ? depth / d : depth;
      px += d > 1e-3 ? dx * k : k;
      pz += d > 1e-3 ? dz * k : 0;
    };
    const line = (ax, az, bx, bz, w) => {
      const lx = bx - ax,
        lz = bz - az,
        len2 = lx * lx + lz * lz || 1,
        f = clamp(((x - ax) * lx + (z - az) * lz) / len2, 0, 1),
        cx = ax + lx * f,
        cz = az + lz * f;
      if (f <= 0) return;
      const dx = x - cx,
        dz = z - cz,
        d = Math.hypot(dx, dz),
        depth = w + pad - d;
      if (depth <= 0) return;
      hit = true;
      // Step out sideways, on the side already taken (or the left of the line).
      const len = Math.sqrt(len2),
        sx = d > 1e-3 ? dx / d : -lz / len,
        sz = d > 1e-3 ? dz / d : lx / len;
      px += sx * depth;
      pz += sz * depth;
    };
    for (let i = this.landing.length - 1; i >= 0; i--) {
      const spot = this.landing[i];
      if (spot.until < this.time) {
        this.landing.splice(i, 1);
        continue;
      }
      circle(spot.x, spot.z, spot.r);
    }
    for (const mob of this.list) {
      if (!mob.alive || !mob.atk) continue;
      const atk = mob.atk;
      if (mob.state === 'windup') {
        if (atk.kind === 'slam') circle(mob.x, mob.z, mob.slamR || atk.radius);
        else if (atk.kind === 'burst') circle(mob.x, mob.z, atk.radius);
        else if (atk.kind === 'leap') circle(mob.aimX, mob.aimZ, atk.radius);
        else if (atk.kind === 'beam' && mob.beamX !== undefined) {
          const dx = mob.beamX - mob.x,
            dz = mob.beamZ - mob.z,
            l = Math.hypot(dx, dz) || 1;
          line(mob.x, mob.z, mob.x + (dx / l) * (atk.reach + 20), mob.z + (dz / l) * (atk.reach + 20), 0.55);
        } else if (atk.kind === 'charge') {
          const dx = mob.aimX - mob.x,
            dz = mob.aimZ - mob.z,
            l = Math.hypot(dx, dz) || 1;
          line(mob.x, mob.z, mob.x + (dx / l) * atk.speed * atk.time, mob.z + (dz / l) * atk.speed * atk.time, mob.r);
        }
      } else if (mob.state === 'attack' && atk.kind === 'leap' && mob.landX !== undefined) {
        circle(mob.landX, mob.landZ, atk.radius);
      } else if (mob.state === 'attack' && atk.kind === 'charge') {
        line(mob.x, mob.z, mob.x + mob.dirX * atk.speed, mob.z + mob.dirZ * atk.speed, mob.r);
      }
    }
    if (!hit) return null;
    out.x = px;
    out.z = pz;
    return out;
  }
  // How far an actor keeps from a beast it fights so its slam never reaches: the slam's radius
  // plus `spare` for elites and bosses, 0 for the rest.
  slamKeep(mob, spare = 1) {
    if (!mob.def.elite && !mob.def.boss) return 0;
    let r = 0;
    for (const atk of mob.def.attacks) {
      if (atk.kind === 'slam') r = Math.max(r, atk.radius);
    }
    return r ? r + spare : 0;
  }
  nearest(x, z, range, filter = null) {
    let best = null,
      bestD2 = range * range;
    for (const mob of this.list) {
      if (!mob.alive || (filter && !filter(mob))) continue;
      const d2 = (mob.x - x) ** 2 + (mob.z - z) ** 2;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = mob;
      }
    }
    return best;
  }
  hear(x, z, range) {
    for (const mob of this.list) {
      if (mob.alive && mob.state === 'idle' && (mob.x - x) ** 2 + (mob.z - z) ** 2 < range * range) {
        this._alert(mob, false);
      }
    }
  }
  bakeNav() {
    const blocked = (this.blocked = new Uint8Array(GRID * GRID)),
      terrain = this.level.terrain;
    for (const solid of this.level.solids.all) {
      if (solid.pass || solid.y1 - solid.y0 < 1.3) continue;
      const reach = (solid.kind === 'cyl' ? solid.r : Math.hypot(solid.hx, solid.hz)) + 0.5,
        span = Math.ceil(reach / TILE),
        centerCol = Math.floor((solid.x + HALF) / TILE),
        centerRow = Math.floor((solid.z + HALF) / TILE);
      for (let row = centerRow - span; row <= centerRow + span; row++) {
        for (let col = centerCol - span; col <= centerCol + span; col++) {
          if (col < 0 || row < 0 || col >= GRID || row >= GRID) continue;
          const cx = (col + 0.5) * TILE - HALF,
            cz = (row + 0.5) * TILE - HALF;
          if (solid.kind === 'cyl') {
            if (Math.hypot(cx - solid.x, cz - solid.z) < solid.r + 0.7) {
              blocked[row * GRID + col] = 1;
            }
          } else {
            const dx = cx - solid.x,
              dz = cz - solid.z,
              localX = dx * solid.c + dz * solid.s,
              localZ = -dx * solid.s + dz * solid.c;
            if (Math.abs(localX) < solid.hx + 0.7 && Math.abs(localZ) < solid.hz + 0.7) {
              blocked[row * GRID + col] = 1;
            }
          }
        }
      }
    }
    for (let row = 0; row < GRID; row++) {
      for (let col = 0; col < GRID; col++) {
        const cx = (col + 0.5) * TILE - HALF,
          cz = (row + 0.5) * TILE - HALF;
        if (Math.hypot(cx, cz) > (this.level.bounds || 100) - 1 || terrain.slopeAt(cx, cz) > 1.1) {
          blocked[row * GRID + col] = 1;
        }
      }
    }
    this.flow = new Uint16Array(GRID * GRID);
    this.flowT = 0;
    this._queue = new Int32Array(GRID * GRID);
  }
  // Whether a beast of radius r can stand at (x, z): inside the bounds, on an open nav cell,
  // not inside a prop.
  freeSpot(x, z, r = 0.6) {
    const level = this.level;
    if (Math.hypot(x, z) > (level.bounds || 100) - 2) {
      return false;
    }
    if (this.blocked && this.blocked[clamp(Math.floor((z + HALF) / TILE), 0, GRID - 1) * GRID + clamp(Math.floor((x + HALF) / TILE), 0, GRID - 1)]) {
      return false;
    }
    const probe = this._probe || (this._probe = { x: 0, z: 0 });
    probe.x = x;
    probe.z = z;
    return !level.solids.resolve(probe, r, level.heightAt(x, z), 2, 0.5);
  }
  _flood(x, z) {
    const flow = this.flow,
      blocked = this.blocked,
      queue = this._queue;
    flow.fill(65535);
    let startCol = clamp(Math.floor((x + HALF) / TILE), 0, GRID - 1),
      startRow = clamp(Math.floor((z + HALF) / TILE), 0, GRID - 1),
      head = 0,
      tail = 0;
    flow[startRow * GRID + startCol] = 0;
    queue[tail++] = startRow * GRID + startCol;
    for (; head < tail; ) {
      const cell = queue[head++],
        dist = flow[cell] + 1,
        col = cell % GRID,
        row = (cell / GRID) | 0;
      if (!(dist > 90)) {
        if (col > 0 && flow[cell - 1] > dist && !blocked[cell - 1]) {
          flow[cell - 1] = dist;
          queue[tail++] = cell - 1;
        }
        if (col < GRID - 1 && flow[cell + 1] > dist && !blocked[cell + 1]) {
          flow[cell + 1] = dist;
          queue[tail++] = cell + 1;
        }
        if (row > 0 && flow[cell - GRID] > dist && !blocked[cell - GRID]) {
          flow[cell - GRID] = dist;
          queue[tail++] = cell - GRID;
        }
        if (row < GRID - 1 && flow[cell + GRID] > dist && !blocked[cell + GRID]) {
          flow[cell + GRID] = dist;
          queue[tail++] = cell + GRID;
        }
      }
    }
  }
  _clearLine(x0, z0, x1, z1) {
    const blocked = this.blocked;
    if (!blocked) {
      return true;
    }
    const dist = Math.hypot(x1 - x0, z1 - z0),
      steps = Math.ceil(dist / 1.6);
    for (let i = 1; i < steps; i++) {
      const frac = i / steps,
        x = x0 + (x1 - x0) * frac,
        z = z0 + (z1 - z0) * frac;
      if (blocked[clamp(Math.floor((z + HALF) / TILE), 0, GRID - 1) * GRID + clamp(Math.floor((x + HALF) / TILE), 0, GRID - 1)]) {
        return false;
      }
    }
    return true;
  }
  _wayTo(mob, tx, tz, out) {
    let dx = tx - mob.x,
      dz = tz - mob.z;
    if (this.flow && mob.target && mob.target.isPlayer && !this._clearLine(mob.x, mob.z, tx, tz)) {
      let col = clamp(Math.floor((mob.x + HALF) / TILE), 0, GRID - 1),
        row = clamp(Math.floor((mob.z + HALF) / TILE), 0, GRID - 1),
        flow = this.flow,
        best = flow[row * GRID + col],
        stepCol = 0,
        stepRow = 0;
      for (let dRow = -1; dRow <= 1; dRow++) {
        for (let dCol = -1; dCol <= 1; dCol++) {
          if (!dCol && !dRow) continue;
          const nCol = col + dCol,
            nRow = row + dRow;
          if (nCol < 0 || nRow < 0 || nCol >= GRID || nRow >= GRID) continue;
          const cost = flow[nRow * GRID + nCol];
          if (cost < best) {
            best = cost;
            stepCol = dCol;
            stepRow = dRow;
          }
        }
      }
      if (stepCol || stepRow) {
        dx = (col + stepCol + 0.5) * TILE - HALF - mob.x;
        dz = (row + stepRow + 0.5) * TILE - HALF - mob.z;
      }
    }
    const len = Math.hypot(dx, dz) || 1;
    out[0] = dx / len;
    out[1] = dz / len;
    return out;
  }
  update(dt) {
    this.time += dt;
    this.baker.pulse(0.86 + 0.16 * Math.sin(this.time * 2.6));
    this.baker.light();
    // Dead beasts leave the list here, never in the middle of someone's loop over it.
    for (let k = this.list.length - 1; k >= 0; k--) {
      const mob = this.list[k];
      if (!mob.alive && mob.state !== 'dying') {
        this.list.splice(k, 1);
      }
    }
    const player = this.actors[0];
    if (this.flow && player) {
      this.flowT -= dt;
      if (this.flowT <= 0) {
        this.flowT = 0.4;
        this._flood(player.pos.x, player.pos.z);
      }
    }
    for (let k = this.list.length - 1; k >= 0; k--) {
      const mob = this.list[k];
      if (mob.state === 'dying') {
        this._dying(mob, dt);
        continue;
      }
      if (mob.alive) {
        this._think(mob, dt);
        if (mob.alive) {
          this._pose(mob, dt);
        }
      }
    }
    this._corpses(dt);
    this._shadowLod(dt);
    this.stamp++;
  }
  // A boss buckles: legs give, wounds burst, the ground shakes; then it breaks apart.
  _dying(mob, dt) {
    mob.t += dt;
    const prog = clamp(mob.t / mob.dying, 0, 1),
      ease = prog * prog * (3 - 2 * prog),
      height = mob.def.size[1] * mob.sc,
      shakeK = 1 - prog * 0.6;
    mob.model.setLocalPosition(
      (Math.random() - 0.5) * 0.12 * shakeK,
      -ease * height * 0.22,
      (Math.random() - 0.5) * 0.12 * shakeK,
    );
    mob.model.setLocalEulerAngles(ease * 11 + Math.sin(mob.t * 7) * 2 * shakeK, 0, Math.sin(mob.t * 3.1) * 5 * ease);
    for (const leg of mob.parts.legs) {
      const front = leg.n.name.endsWith('fl') || leg.n.name.endsWith('fr');
      leg.n.setLocalEulerAngles(leg.rest.x + (front ? -1 : 1) * ease * 28, leg.rest.y, leg.rest.z);
    }
    if (mob.parts.head) {
      mob.parts.head.setLocalEulerAngles(mob.parts.headRest.x + ease * 24, mob.parts.headRest.y, mob.parts.headRest.z);
    }
    mob.puffT -= dt;
    if (mob.puffT <= 0) {
      mob.puffT = 0.16 + Math.random() * 0.1;
      const vol = mob.parts.vols[(Math.random() * mob.parts.vols.length) | 0],
        world = vol.n.getWorldTransform();
      world.transformPoint(
        _tmpVec.set(lerp(vol.min[0], vol.max[0], Math.random()), lerp(vol.min[1], vol.max[1], Math.random()), lerp(vol.min[2], vol.max[2], Math.random())),
        _tmpVec,
      );
      this._spill(mob, _tmpVec.x, _tmpVec.y, _tmpVec.z, 8, 0, 0, 1.3);
      this.fx.burst('dust', mob.x, mob.y + 0.2, mob.z, 4, 1.4, {
        radius: mob.r,
      });
      this._flash(mob, '#ffd9a0', 0.05);
      this.fx.shake(0.18 + 0.2 * prog);
    }
    if (mob.flashT > 0 && ((mob.flashT -= dt), mob.flashT <= 0)) {
      this._unflash(mob);
    }
    if (mob.t >= mob.dying) {
      const pos = this.centre(mob);
      this.fx.ring(mob.x, mob.y + 0.08, mob.z, mob.r * 0.5, mob.r * 4, {
        color: '#efe0bf',
        lit: true,
        life: 0.7,
        width: 0.6,
      });
      this.fx.burst('dust', mob.x, mob.y + 0.3, mob.z, 40, 2.4, {
        radius: mob.r * 1.5,
        speed: 1.6,
      });
      this.fx.burst('smoke', mob.x, mob.y + 1, mob.z, 12, 1.6, {
        radius: mob.r,
      });
      this.fx.shake(1);
      if (this.cb.sfx) {
        this.cb.sfx('collapse', mob);
      }
      this._die(mob, mob.killOpts || {}, pos);
    }
  }
  _set(mob, state) {
    // A wind-up cut short by a stagger or stun was never used: it comes back soon instead of
    // keeping its full cool-down (a staggered Shardling would otherwise stand by you for 9 s).
    if (mob.state === 'windup' && (state === 'stagger' || state === 'stun') && mob.atk) {
      const idx = mob.def.attacks.indexOf(mob.atk),
        retry = clamp((mob.atk.windup || 0.5) * 1.5, 0.6, 1.2);
      if (idx >= 0) {
        mob.cool[idx] = Math.min(mob.cool[idx], retry + ((state === 'stagger' ? mob.staggerT : mob.stunT) || 0));
      } else if (mob.atk === BLINK_TELL && mob.def.blink) {
        mob.blinkT = Math.min(mob.blinkT, retry + 0.5);
      }
    }
    mob.state = state;
    mob.t = 0;
  }
  _alert(mob, fromHit) {
    if (mob.state === 'idle' && (this._set(mob, 'alert'), (mob.jawA = 1), this.cb.sfx && this.cb.sfx('alert', mob), !mob._woke)) {
      mob._woke = true;
      this._intro(mob);
      for (const other of this.list) {
        if (other !== mob && other.alive && other.state === 'idle' && (other.x - mob.x) ** 2 + (other.z - mob.z) ** 2 < 324) {
          other._woke = true;
          this._alert(other, false);
        }
      }
    }
  }
  // Elites, alphas and bosses announce themselves once: a roar here, a banner from the run.
  _intro(mob) {
    if ((mob.def.elite || mob.def.boss || mob.alpha) && !mob.introduced) {
      mob.introduced = true;
      if (this.cb.sfx) {
        this.cb.sfx('intro', mob);
      }
      if (this.cb.intro) {
        this.cb.intro(mob);
      }
    }
  }
  _pickTarget(mob) {
    let best = null,
      bestDist = 1 / 0;
    for (const actor of this.actors) {
      if (!actor.alive) continue;
      let dist = Math.hypot(actor.pos.x - mob.x, actor.pos.z - mob.z);
      if (!actor.isPlayer) {
        dist *= 1.25;
      }
      if (mob.lastHurtBy === actor) {
        dist *= 0.6;
      }
      if (dist < bestDist) {
        bestDist = dist;
        best = actor;
      }
    }
    mob.target = best;
  }
  _think(mob, dt) {
    const def = mob.def,
      level = this.level;
    mob.t += dt;
    mob.retarget -= dt;
    if (mob.retarget <= 0 || !mob.target || !mob.target.alive) {
      mob.retarget = 0.6 + Math.random() * 0.4;
      this._pickTarget(mob);
    }
    const target = mob.target,
      tx = target ? target.pos.x : mob.x,
      tz = target ? target.pos.z : mob.z,
      ty = target ? target.pos.y : mob.y,
      dx = tx - mob.x,
      dz = tz - mob.z,
      dist = Math.hypot(dx, dz) || 1e-3,
      dirX = dx / dist,
      dirZ = dz / dist;
    for (let i = 0; i < mob.cool.length; i++) {
      mob.cool[i] -= dt;
    }
    if (mob.burnT > 0 && ((mob.burnT -= dt), (mob._burnAcc = (mob._burnAcc || 0) + dt), mob._burnAcc > 0.5)) {
      mob._burnAcc = 0;
      this.damage(mob, mob.burnDmg * 0.5, {
        zone: 'body',
        owner: null,
        dot: true,
      });
      if (!mob.alive) {
        return;
      }
      this.fx.burst('fire', mob.x, mob.y + def.size[1] * mob.sc * 0.6, mob.z, 3, 0.7);
    }
    mob.slowT -= dt;
    mob.staggerCd -= dt;
    mob.poise = Math.max(0, mob.poise - mob.maxHp * 0.3 * dt);
    if (mob.spawnT > 0) {
      // Climbing out of the ground: hittable, not yet acting.
      mob.spawnT -= dt;
      mob.y = level.heightAt(mob.x, mob.z);
      if (mob.spawnT <= 0) {
        this.fx.burst('dust', mob.x, mob.y + 0.2, mob.z, 6, 1 + mob.r * 0.5);
      }
      return;
    }
    if (mob.introPending) {
      mob.introPending = false;
      this._intro(mob);
    }
    let speed = 0,
      moveX = 0,
      moveZ = 0,
      face = null,
      turnLimited = false,
      way = this._way || (this._way = [0, 0]);
    switch (mob.state) {
      case 'idle': {
        mob.wanderT -= dt;
        if (mob.wanderT <= 0) {
          mob.wanderT = 3 + Math.random() * 5;
          const ang = Math.random() * TAU,
            rad = Math.random() * mob.home.r,
            wx = mob.home.x + Math.sin(ang) * rad,
            wz = mob.home.z + Math.cos(ang) * rad;
          if (this.freeSpot(wx, wz, mob.r)) {
            mob.wx = wx;
            mob.wz = wz;
          }
        }
        const wanderDist = Math.hypot(mob.wx - mob.x, mob.wz - mob.z);
        if (wanderDist > 1 && !def.still) {
          moveX = (mob.wx - mob.x) / wanderDist;
          moveZ = (mob.wz - mob.z) / wanderDist;
          speed = def.speed * 0.22;
        }
        if (
          target &&
          dist < (def.boss ? 46 : 30) &&
          (dist < 9 || level.solids.sees(mob.x, mob.y + def.size[1] * 0.8, mob.z, tx, ty + 1.4, tz))
        ) {
          this._alert(mob, false);
        }
        break;
      }
      case 'alert':
        face = faceTo(dirX, dirZ);
        if (mob.t > 0.45) {
          this._set(mob, 'chase');
        }
        break;
      case 'stun':
        if (mob.t > mob.stunT) {
          mob.stunT = 0;
          this._set(mob, 'chase');
        }
        break;
      case 'stagger':
        if (mob.t > mob.staggerT) {
          this._set(mob, 'chase');
        }
        break;
      case 'chase': {
        if (!target) {
          this._set(mob, 'idle');
          break;
        }
        let atkIdx = -1;
        for (let j = 0; j < def.attacks.length; j++) {
          const atk = def.attacks[j];
          if (!(mob.cool[j] > 0)) {
            if (atk.kind === 'summon') {
              if ((atk.always || mob.hp < mob.maxHp * 0.8) && this.active < (this.maxAlive || 16)) {
                atkIdx = j;
                break;
              }
              continue;
            }
            if (
              !(dist < (atk.min || 0) || dist > atk.reach + mob.r * (atk.kind === 'bite' ? 0.5 : 0)) &&
              !(
                (atk.kind === 'quill' || atk.kind === 'spit' || atk.kind === 'beam' || atk.kind === 'charge') &&
                !level.solids.sees(mob.x, mob.y + def.size[1] * mob.sc * 0.7, mob.z, tx, ty + 1.2, tz)
              )
            ) {
              atkIdx = j;
              break;
            }
          }
        }
        if (atkIdx >= 0) {
          this._windup(mob, def.attacks[atkIdx], atkIdx, tx, tz);
          break;
        }
        if (def.still) {
          face = faceTo(dirX, dirZ);
          if (dist > 60) {
            this._set(mob, 'idle');
          }
          break;
        }
        this._wayTo(mob, tx, tz, way);
        speed = def.speed;
        if (def.keep) {
          if (dist < def.keep * 0.65) {
            moveX = -dirX;
            moveZ = -dirZ;
          } else if (dist > def.keep * 1.25) {
            moveX = way[0];
            moveZ = way[1];
          } else {
            moveX = -dirZ * mob.orbit;
            moveZ = dirX * mob.orbit;
            speed *= 0.55;
            if (Math.random() < dt * 0.3) {
              mob.orbit = -mob.orbit;
            }
          }
          face = faceTo(dirX, dirZ);
        } else if (def.circle && dist < def.circle * 1.4 && mob.cool[0] > 0.4) {
          const bias = clamp((dist - def.circle) / def.circle, -0.6, 0.6);
          moveX = -dirZ * mob.orbit + dirX * bias;
          moveZ = dirX * mob.orbit + dirZ * bias;
          speed *= 0.8;
          if (Math.random() < dt * 0.15) {
            mob.orbit = -mob.orbit;
          }
          face = faceTo(dirX, dirZ);
        } else if (def.strafe && dist < 12) {
          moveX = way[0] * 0.75 - dirZ * mob.orbit * 0.6;
          moveZ = way[1] * 0.75 + dirX * mob.orbit * 0.6;
          if (Math.random() < dt * 0.4) {
            mob.orbit = -mob.orbit;
          }
          face = faceTo(dirX, dirZ);
        } else {
          const stopDist = Math.max(mob.r + (target.radius || 0.4) + 0.5, (mob.front || 0) + 0.25); // mob.front: player.js beastFootprint
          if (dist > stopDist) {
            moveX = way[0];
            moveZ = way[1];
            turnLimited = true;
          } else {
            face = faceTo(dirX, dirZ);
          }
        }
        if (def.kamikaze && dist < 28) {
          // The Shardling screams as it runs in: the horde is heard before it is seen.
          mob.screamT -= dt;
          if (mob.screamT <= 0) {
            mob.screamT = 1.6 + Math.random() * 0.8;
            if (this.cb.sfx) {
              this.cb.sfx('kamikaze', mob);
            }
            this._flash(mob, '#3fe0d0', 0.08);
          }
        }
        if (def.blink) {
          mob.blinkT -= dt;
          if (mob.blinkT <= 0 && dist > def.blink[0] && dist < 24) {
            mob.blinkT = def.blink[1] * (0.6 + Math.random() * 0.8);
            this._windup(mob, BLINK_TELL, -1, tx, tz);
            break;
          }
        }
        if (mob.def.pack && dist > 70) {
          speed *= 1.5;
        }
        break;
      }
      case 'windup': {
        const atk = mob.atk;
        if (mob.t < atk.windup * (atk.kind === 'bite' ? BITE_LOCK : AIM_LOCK)) {
          const lead = atk.kind === 'mortar' || atk.kind === 'leap' ? 0.5 : 0;
          mob.aimX = tx + (target && target.vel ? target.vel.x * lead : 0);
          mob.aimZ = tz + (target && target.vel ? target.vel.z * lead : 0);
          mob.aimY = ty;
          // Where the beast stood when its aim locked: the jaws close from there, so a beast
          // still sliding in from its run does not carry them onto a player stepping back.
          mob.lockX = mob.x;
          mob.lockZ = mob.z;
        }
        const aimDx = mob.aimX - mob.x,
          aimDz = mob.aimZ - mob.z,
          aimDist = Math.hypot(aimDx, aimDz) || 1;
        face = faceTo(aimDx / aimDist, aimDz / aimDist);
        this._telegraph(mob, atk, dt);
        if (mob.t >= atk.windup) {
          this._strike(mob, atk);
        }
        break;
      }
      case 'attack': {
        const atk = mob.atk;
        if (atk.kind === 'charge') {
          moveX = mob.dirX;
          moveZ = mob.dirZ;
          speed = atk.speed;
          face = faceTo(mob.dirX, mob.dirZ);
          if (Math.random() < dt * 30) {
            this.fx.burst('dust', mob.x - mob.dirX * mob.r, mob.y + 0.15, mob.z - mob.dirZ * mob.r, 2, 1.2);
          }
          if (!mob.hitDone) {
            for (const actor of this.actors) {
              if (
                actor.alive &&
                Math.hypot(actor.pos.x - mob.x, actor.pos.z - mob.z) < mob.r + actor.radius + 0.35 &&
                actor.pos.y - mob.y < def.size[1] * mob.sc + 0.3 &&
                actor.pos.y - mob.y > -1
              ) {
                mob.hitDone = true;
                this._hurt(mob, actor, atk.dmg, 'charge');
                if (actor.push) {
                  actor.push(mob.dirX * 9, 4.5, mob.dirZ * 9);
                }
              }
            }
          }
          if (mob.t >= atk.time) {
            this._set(mob, 'recover');
          }
        } else if (atk.kind === 'leap') {
          const prog = clamp(mob.t / mob.leapT, 0, 1);
          mob.x = lerp(mob.fromX, mob.landX, prog);
          mob.z = lerp(mob.fromZ, mob.landZ, prog);
          mob.air = 4 * 3.2 * prog * (1 - prog);
          face = faceTo(mob.dirX, mob.dirZ);
          if (prog >= 1) {
            mob.air = 0;
            this._shock(mob, atk.radius, atk.dmg, false);
            this._set(mob, 'recover');
          }
        } else if (atk.kind === 'seq') {
          face = faceTo(dirX, dirZ);
          if (mob.seq) {
            mob.seq.gap -= dt;
            if (mob.seq.gap <= 0) {
              mob.seq.gap = mob.seq.a.gap || 0.15;
              this._launch(mob, mob.seq.a, target);
              if (--mob.seq.left <= 0) {
                mob.seq = null;
                this._set(mob, 'recover');
              }
            }
          } else {
            this._set(mob, 'recover');
          }
        } else {
          this._set(mob, 'recover');
        }
        break;
      }
      case 'recover':
        if (mob.t > (mob.atk && mob.atk.rest !== void 0 ? mob.atk.rest : 0.35)) {
          this._set(mob, 'chase');
        }
        break;
    }
    this._move(mob, dt, speed, moveX, moveZ, turnLimited);
    const vel = Math.hypot(mob.vx, mob.vz),
      faceX = face ? face[0] : vel > 0.3 ? mob.vx / vel : null,
      faceZ = face ? face[1] : vel > 0.3 ? mob.vz / vel : null;
    if (faceX !== null && def.turn > 0 && mob.state !== 'stagger' && mob.state !== 'stun') {
      const wantYaw = Math.atan2(faceX, faceZ) / DEG,
        diff = ((wantYaw - mob.yaw + 540) % 360) - 180,
        maxTurn = def.turn * dt * (mob.state === 'windup' ? 0.8 : 1);
      mob.yaw += clamp(diff, -maxTurn, maxTurn);
    }
    mob.moveK = lerp(mob.moveK, clamp(vel / Math.max(1, def.speed), 0, 1.6), Math.min(1, dt * 8));
    mob.gait += (vel * dt) / Math.max(0.6, def.size[2] * mob.sc * 1.5);
  }
  // Steering, acceleration, sub-stepped movement against props, ground following.
  _move(mob, dt, speed, moveX, moveZ, turnLimited) {
    const def = mob.def,
      level = this.level,
      leaping = mob.state === 'attack' && mob.atk && mob.atk.kind === 'leap',
      charging = mob.state === 'attack' && mob.atk && mob.atk.kind === 'charge';
    if (mob.slowT > 0) {
      speed *= 0.6;
    }
    if (def.still || leaping) {
      speed = 0;
    }
    const moveLen = Math.hypot(moveX, moveZ);
    if (moveLen > 1e-3) {
      moveX /= moveLen;
      moveZ /= moveLen;
      if (turnLimited) {
        // A beast runs where it faces: it slows down to turn instead of sliding sideways.
        const yawRad = mob.yaw * DEG,
          facing = moveX * Math.sin(yawRad) + moveZ * Math.cos(yawRad);
        speed *= 0.4 + 0.6 * Math.max(0, facing);
      }
    }
    let sepX = 0,
      sepZ = 0;
    if (!def.still && !charging && !leaping) {
      for (const other of this.list) {
        if (other === mob || !other.alive) continue;
        const ox = mob.x - other.x,
          oz = mob.z - other.z,
          d = Math.hypot(ox, oz),
          minDist = mob.r + other.r + 0.25;
        if (d < minDist && d > 1e-3) {
          const overlap = (minDist - d) / minDist;
          sepX += (ox / d) * overlap;
          sepZ += (oz / d) * overlap;
        }
      }
    }
    // Separation keeps working while standing (wind-ups, packs around the player), so beasts
    // never merge into one blob.
    const accel =
        mob.state === 'attack' ? 70 : mob.state === 'windup' || mob.state === 'stagger' || mob.state === 'stun' ? 30 : mob.accel,
      sepSpeed = Math.max(speed, 2.5) * 1.6,
      wantVx = moveX * speed + sepX * sepSpeed,
      wantVz = moveZ * speed + sepZ * sepSpeed;
    let ax = wantVx - mob.vx,
      az = wantVz - mob.vz;
    const need = Math.hypot(ax, az),
      maxDv = accel * dt;
    if (need > maxDv) {
      ax *= maxDv / need;
      az *= maxDv / need;
    }
    mob.vx += ax;
    mob.vz += az;
    if (!leaping) {
      const travel = Math.hypot(mob.vx, mob.vz) * dt,
        stepLen = clamp(mob.r * 0.5, 0.15, 0.35),
        steps = Math.min(10, Math.max(1, Math.ceil(travel / stepLen))),
        hitOut = this._hitOut || (this._hitOut = {}),
        pos = this._pos || (this._pos = { x: 0, z: 0 }),
        height = def.size[1] * mob.sc,
        maxR = (level.bounds || 100) - 1;
      for (let s = 0; s < steps; s++) {
        pos.x = mob.x + (mob.vx * dt) / steps;
        pos.z = mob.z + (mob.vz * dt) / steps;
        hitOut.solid = null;
        if (level.solids.resolve(pos, mob.r * 0.85, mob.y, height, 0.5, hitOut)) {
          if (charging && mob.vx * hitOut.nx + mob.vz * hitOut.nz < -mob.atk.speed * 0.45) {
            mob.x = pos.x;
            mob.z = pos.z;
            this._crash(mob, hitOut);
            break;
          }
        }
        mob.x = pos.x;
        mob.z = pos.z;
        const r = Math.hypot(mob.x, mob.z);
        if (r > maxR) {
          mob.x *= maxR / r;
          mob.z *= maxR / r;
        }
      }
    }
    // Ground: never below the terrain, fall (do not snap) when the ground drops away.
    const ground = level.heightAt(mob.x, mob.z);
    if (ground >= mob.y || leaping) {
      mob.y = ground;
      mob.fallV = 0;
    } else {
      mob.fallV += GRAVITY * dt;
      mob.y = Math.max(ground, mob.y - mob.fallV * dt);
    }
  }
  _crash(mob, hitOut) {
    mob.stunT = mob.atk.stun || 1.2;
    this._set(mob, 'stun');
    mob.vx = hitOut.nx * 3;
    mob.vz = hitOut.nz * 3;
    mob.kickPV -= 220;
    this.fx.burst('dust', mob.x, mob.y + 0.6, mob.z, 14, 1.5);
    this.fx.burst(
      hitOut.solid && hitOut.solid.surf === 'stone' ? 'stone' : 'chips',
      mob.x - hitOut.nx * mob.r,
      mob.y + 0.8,
      mob.z - hitOut.nz * mob.r,
      10,
      1.3,
    );
    this.fx.shake(0.35);
    if (this.cb.sfx) {
      this.cb.sfx('crash', mob);
    }
    if (hitOut.solid && hitOut.solid.ref && hitOut.solid.ref.hurt) {
      hitOut.solid.ref.hurt(200, {
        owner: 'mob',
      });
    }
  }
  _windup(mob, atk, atkIdx, aimX, aimZ) {
    mob.atk = atk;
    if (atkIdx >= 0) {
      mob.cool[atkIdx] = atk.cool * (0.85 + Math.random() * 0.3) + atk.windup;
    }
    mob.aimX = aimX;
    mob.aimZ = aimZ;
    mob.lockX = mob.x;
    mob.lockZ = mob.z;
    mob.hitDone = false;
    if (atk.kind === 'slam') {
      // The ring shrinks to what a walk out can beat from where the target stands now.
      const target = mob.target,
        dist = target ? Math.hypot(target.pos.x - mob.x, target.pos.z - mob.z) : 0;
      mob.slamR = clamp(dist + PLAYER.walk * Math.max(0, atk.windup - SLAM_REACT) - SLAM_SPARE, Math.min(atk.radius, 2.5), atk.radius);
    }
    mob.ringT = 0;
    this._set(mob, 'windup');
    if (this.cb.sfx) {
      this.cb.sfx('windup_' + atk.kind, mob);
    }
    if (atk.kind === 'bite' || atk.kind === 'burst') {
      // Melee tells: a hot flash the moment it commits.
      this._flash(mob, '#ff5a2e', 0.08);
    }
  }
  _telegraph(mob, atk, dt) {
    const prog = mob.t / atk.windup,
      fx = this.fx;
    mob.ringT -= dt;
    if (atk.kind === 'slam') {
      mob.rear = Math.sin(Math.min(1, prog * 1.15) * Math.PI * 0.5);
      if (mob.ringT <= 0) {
        mob.ringT = 0.3;
        // Drawn at the true reach (the actor's radius is part of the test).
        const ringR = (mob.slamR || atk.radius) + 0.38;
        fx.ring(mob.x, mob.y + 0.08, mob.z, ringR, ringR * 0.25, {
          color: '#ff5a2e',
          life: 0.3,
          width: 0.16,
        });
      }
    } else if (atk.kind === 'charge') {
      mob.crouch = Math.min(1, prog * 2);
      if (Math.random() < dt * 14) {
        fx.burst('dust', mob.x - Math.sin(mob.yaw * DEG) * mob.r, mob.y + 0.1, mob.z - Math.cos(mob.yaw * DEG) * mob.r, 2, 1.1, {
          dir: [-Math.sin(mob.yaw * DEG), 0.6, -Math.cos(mob.yaw * DEG)],
          angle: 30,
        });
      }
      if (mob.ringT <= 0 && prog > 0.3) {
        mob.ringT = 0.22;
        fx.ring(mob.x, mob.y + 0.08, mob.z, mob.r * 0.6, mob.r * 1.6, {
          color: '#ff5a2e',
          life: 0.22,
          width: 0.12,
        });
      }
    } else if (atk.kind === 'leap') {
      mob.crouch = Math.min(1, prog * 1.6);
      // The sac swells over the first 60 % and holds (art hand-off: scale 1 → 1.3).
      mob.swell = Math.min(1, prog / 0.6);
      if (mob.ringT <= 0) {
        mob.ringT = 0.28;
        fx.ring(mob.aimX, this.level.heightAt(mob.aimX, mob.aimZ) + 0.08, mob.aimZ, atk.radius + 0.38, (atk.radius + 0.38) * 0.3, {
          color: '#ff5a2e',
          life: 0.28,
          width: 0.14,
        });
      }
    } else if (atk.kind === 'bite') {
      mob.crouch = Math.min(1, prog * 2) * 0.6;
      mob.jawA = Math.max(mob.jawA, prog);
      mob.claws = Math.min(1, prog * 1.8);
    } else if (atk.kind === 'quill') {
      mob.bristle = Math.min(1, prog * 1.5);
      // The fan rises and the front lifts a little (6.5 degrees): it sells the tell and bares the neck.
      mob.rear = prog * 0.25;
      if (mob.ringT <= 0) {
        mob.ringT = 0.12;
        this._flash(mob, '#ffe9a8', 0.04);
      }
    } else if (atk.kind === 'spit' || atk.kind === 'mortar') {
      mob.jawA = Math.max(mob.jawA, prog);
      mob.rear = prog * 0.25;
      if (Math.random() < dt * 20) {
        const muzzle = this._muzzle(mob);
        fx.burst(atk.kind === 'spit' ? 'fire' : 'energy', muzzle.x, muzzle.y, muzzle.z, 1, 0.6, {
          colors: atk.kind === 'mortar' ? [atk.color, '#fffbe8'] : void 0,
        });
      }
    } else if (atk.kind === 'burst' || atk.kind === 'blink') {
      // Fuse / blink: faster and faster teal pulses.
      if (mob.ringT <= 0) {
        mob.ringT = lerp(0.14, 0.05, prog);
        this._flash(mob, '#3fe0d0', 0.04);
        if (atk.kind === 'blink') {
          const pos = this.centre(mob, _tmpVec);
          fx.burst('energy', pos.x, pos.y + 0.3, pos.z, 3, 0.9);
        }
      }
      mob.crouch = atk.kind === 'burst' ? -prog * 0.5 : prog * 0.7;
    } else if (atk.kind === 'beam') {
      const muzzle = this._muzzle(mob),
        target = mob.target,
        beamY = (target ? target.pos.y : mob.y) + 1.1;
      if (prog < 0.75) {
        mob.beamX = mob.aimX;
        mob.beamY = beamY;
        mob.beamZ = mob.aimZ;
      }
      if (mob.ringT <= 0) {
        mob.ringT = 0.045;
        fx.bolt(
          muzzle.x,
          muzzle.y,
          muzzle.z,
          mob.beamX,
          mob.beamY,
          mob.beamZ,
          prog > 0.75 ? '#fffbe8' : atk.color,
          prog > 0.75 ? 0.05 : 0.025,
          0.06,
          0,
        );
      }
      if (Math.random() < dt * 30) {
        fx.burst('energy', muzzle.x, muzzle.y, muzzle.z, 1, 0.8, {
          colors: [atk.color, '#fffbe8'],
        });
      }
    } else if (atk.kind === 'summon') {
      mob.rear = Math.sin(prog * Math.PI) * 0.6;
      mob.jawA = 1;
    }
  }
  _strike(mob, atk) {
    const fx = this.fx,
      target = mob.target;
    mob.rear = 0;
    mob.crouch = 0;
    mob.bristle = 0;
    mob.swell = 0;
    if (this.cb.sfx) {
      this.cb.sfx('strike_' + atk.kind, mob);
    }
    switch (atk.kind) {
      case 'bite': {
        // The jaws close where the target was when the aim locked (or closer), reached from where
        // the beast stood then: step out of that spot after the snarl and the bite misses.
        const yawRad = mob.yaw * DEG,
          fwdX = Math.sin(yawRad),
          fwdZ = Math.cos(yawRad),
          fromX = mob.lockX ?? mob.x,
          fromZ = mob.lockZ ?? mob.z,
          reach = atk.reach + mob.r * 0.5,
          aimDist = Math.hypot(mob.aimX - fromX, mob.aimZ - fromZ),
          jawDist = Math.min(reach, Math.max(mob.r * 0.6, aimDist)),
          jawX = fromX + (aimDist > 1e-3 ? (mob.aimX - fromX) / aimDist : fwdX) * jawDist,
          jawZ = fromZ + (aimDist > 1e-3 ? (mob.aimZ - fromZ) / aimDist : fwdZ) * jawDist;
        mob.lunge = 1;
        mob.jawA = 0;
        if (atk.lunge) {
          mob.vx += fwdX * atk.lunge;
          mob.vz += fwdZ * atk.lunge;
        }
        for (const actor of this.actors) {
          if (!actor.alive) continue;
          const dy = actor.pos.y - mob.y;
          if (
            Math.hypot(actor.pos.x - jawX, actor.pos.z - jawZ) < (mob.def.elite || mob.def.boss ? BITE_JAWS : BITE_JAWS_SMALL) + (actor.radius || 0.4) &&
            dy < mob.def.size[1] * mob.sc + 0.6 &&
            dy > -1
          ) {
            this._hurt(mob, actor, atk.dmg, 'bite');
            if (atk.burn && actor.isPlayer) {
              actor.burn = 2.5;
              actor.burnDmg = atk.burn;
              actor.burnT = 0.5;
            }
          }
        }
        this._set(mob, 'recover');
        break;
      }
      case 'charge': {
        const dx = mob.aimX - mob.x,
          dz = mob.aimZ - mob.z,
          len = Math.hypot(dx, dz) || 1;
        mob.dirX = dx / len;
        mob.dirZ = dz / len;
        this._set(mob, 'attack');
        break;
      }
      case 'leap': {
        mob.fromX = mob.x;
        mob.fromZ = mob.z;
        const dx = mob.aimX - mob.x,
          dz = mob.aimZ - mob.z,
          len = Math.hypot(dx, dz) || 1;
        mob.dirX = dx / len;
        mob.dirZ = dz / len;
        // Land on open ground only: walk back from the aim point to the first free spot.
        let land = len;
        for (; land > 1 && !this.freeSpot(mob.x + mob.dirX * land, mob.z + mob.dirZ * land, mob.r * 0.85); land -= 0.75);
        mob.landX = mob.x + mob.dirX * land;
        mob.landZ = mob.z + mob.dirZ * land;
        mob.leapT = clamp(land / 16, 0.45, 0.95);
        // The landing ring stays up for the whole flight.
        fx.ring(mob.landX, this.level.heightAt(mob.landX, mob.landZ) + 0.08, mob.landZ, atk.radius + 0.38, (atk.radius + 0.38) * 0.2, {
          color: '#ff5a2e',
          life: mob.leapT,
          width: 0.18,
        });
        this._set(mob, 'attack');
        break;
      }
      case 'slam':
        this._shock(mob, mob.slamR || atk.radius, atk.dmg, true);
        this._set(mob, 'recover');
        break;
      case 'quill':
      case 'spit':
      case 'mortar':
        mob.seq = {
          a: atk,
          left: atk.count || 1,
          gap: 0,
        };
        mob.atk = {
          ...atk,
          kind: 'seq',
          rest: 0.4,
        };
        this._set(mob, 'attack');
        break;
      case 'burst': {
        const pos = this.centre(mob);
        fx.explode(pos.x, pos.y, pos.z, atk.radius, atk.color);
        for (const actor of this.actors) {
          if (!actor.alive) continue;
          const dist = Math.hypot(actor.pos.x - mob.x, actor.pos.z - mob.z);
          if (dist < atk.radius) {
            this._hurt(mob, actor, atk.dmg * clamp(1.15 - dist / atk.radius, 0.3, 1), 'blast');
          }
        }
        mob.noBoom = true;
        this.kill(mob, {
          owner: null,
          self: true,
        });
        break;
      }
      case 'blink':
        this._blink(mob, target);
        this._set(mob, 'recover');
        break;
      case 'beam': {
        let muzzle = this._muzzle(mob),
          endX = mob.beamX,
          endY = mob.beamY,
          endZ = mob.beamZ,
          dx = endX - muzzle.x,
          dy = endY - muzzle.y,
          dz = endZ - muzzle.z,
          len = Math.hypot(dx, dy, dz) || 1,
          hit = this.level.solids.ray(muzzle.x, muzzle.y, muzzle.z, dx / len, dy / len, dz / len, atk.reach + 20, 'shot'),
          beamLen = hit ? hit.t : atk.reach + 20;
        endX = muzzle.x + (dx / len) * beamLen;
        endY = muzzle.y + (dy / len) * beamLen;
        endZ = muzzle.z + (dz / len) * beamLen;
        for (let i = 0; i < 3; i++) {
          fx.bolt(muzzle.x, muzzle.y, muzzle.z, endX, endY, endZ, i ? atk.color : '#fffbe8', i ? 0.3 : 0.14, 0.22, 0.12);
        }
        fx.flash(muzzle.x, muzzle.y, muzzle.z, atk.color, 6, 14, 0.2);
        fx.burst('energy', endX, endY, endZ, 14, 1.4, {
          colors: [atk.color, '#fffbe8'],
        });
        for (const actor of this.actors) {
          if (!actor.alive) continue;
          const ax = actor.pos.x - muzzle.x,
            ay = actor.pos.y + actor.height * 0.55 - muzzle.y,
            az = actor.pos.z - muzzle.z,
            along = clamp((ax * dx + ay * dy + az * dz) / len, 0, beamLen),
            offX = muzzle.x + (dx / len) * along - actor.pos.x,
            offY = muzzle.y + (dy / len) * along - (actor.pos.y + actor.height * 0.55),
            offZ = muzzle.z + (dz / len) * along - actor.pos.z;
          if (Math.hypot(offX, offZ) < actor.radius + 0.55 && Math.abs(offY) < actor.height * 0.6) {
            this._hurt(mob, actor, atk.dmg, 'beam');
          }
        }
        this._set(mob, 'recover');
        break;
      }
      case 'summon': {
        const kind = atk.what === '@zone' ? mob.summons : atk.what,
          player = this.actors[0];
        for (let i = 0; kind && i < atk.count; i++) {
          // Around the summoner, on open ground, never on top of the player.
          for (let attempt = 0; attempt < 8; attempt++) {
            const ang = Math.random() * TAU,
              rad = mob.r + 2 + Math.random() * 3,
              sx = mob.x + Math.sin(ang) * rad,
              sz = mob.z + Math.cos(ang) * rad;
            if (player && Math.hypot(sx - player.pos.x, sz - player.pos.z) < 6) continue;
            if (!this.freeSpot(sx, sz, (MOBS[kind] ? MOBS[kind].r : 0.6) * 0.9)) continue;
            const spawned = this.spawn(kind, sx, sz, {
              alert: true,
              from: 'den',
              yaw: (Math.atan2(sx - mob.x, sz - mob.z) / DEG + 360) % 360,
            });
            if (spawned && this.cb.summon) {
              this.cb.summon(spawned, mob);
            }
            break;
          }
        }
        fx.ring(mob.x, mob.y + 0.1, mob.z, mob.r, mob.r + 6, {
          color: '#ffd75a',
          life: 0.5,
          width: 0.3,
        });
        fx.shake(0.3);
        this._set(mob, 'recover');
        break;
      }
      default:
        this._set(mob, 'recover');
    }
  }
  _shock(mob, radius, dmg, groundOnly) {
    const fx = this.fx,
      ringY = mob.y + 0.08;
    fx.ring(mob.x, ringY, mob.z, mob.r * 0.5, radius + 0.38, {
      color: '#ffd9a0',
      life: 0.42,
      width: 0.5,
    });
    fx.ring(mob.x, ringY, mob.z, mob.r * 0.3, radius * 0.8, {
      color: '#efe0bf',
      lit: true,
      life: 0.55,
      width: 0.36,
      delay: 0.05,
    });
    fx.burst('dust', mob.x, mob.y + 0.2, mob.z, 26, 1.8, {
      radius: radius * 0.5,
      speed: 1.6,
    });
    fx.burst('dirt', mob.x, mob.y + 0.1, mob.z, 18, 1.5, {
      radius: mob.r,
      speed: 1.4,
      up: 1.5,
    });
    fx.shake(clamp(0.3 + radius * 0.05, 0.3, 0.9));
    for (const actor of this.actors) {
      if (!actor.alive) continue;
      const dist = Math.hypot(actor.pos.x - mob.x, actor.pos.z - mob.z),
        above = actor.pos.y - mob.y;
      // Slams travel along the ground: only feet high above the beast's ground clear them.
      if (dist > radius + actor.radius || (groundOnly && above > SLAM_CLEAR) || above < -1.5) continue;
      this._hurt(mob, actor, dmg * clamp(1.2 - (dist / radius) * 0.6, 0.5, 1), 'slam');
      if (actor.push) {
        const pushK = 7 / (dist || 1);
        actor.push((actor.pos.x - mob.x) * pushK, 5, (actor.pos.z - mob.z) * pushK);
      }
    }
  }
  _muzzle(mob) {
    return mob.parts.muzzle
      ? mob.parts.muzzle.getPosition()
      : mob.parts.headZone
        ? this.zonePos(mob, mob.parts.headZone, _tmpVec)
        : _tmpVec.set(mob.x, mob.y + mob.def.size[1] * mob.sc * 0.8, mob.z);
  }
  _launch(mob, atk, target) {
    const muzzle = this._muzzle(mob),
      mx = muzzle.x,
      my = muzzle.y,
      mz = muzzle.z,
      tx = target ? target.pos.x : mob.aimX,
      ty = target ? target.pos.y : mob.aimY,
      tz = target ? target.pos.z : mob.aimZ,
      tvx = target && target.vel ? target.vel.x : 0,
      tvz = target && target.vel ? target.vel.z : 0,
      dmg = atk.dmg * mob.dmgK;
    if (atk.kind === 'quill') {
      const dist = Math.hypot(tx - mx, tz - mz),
        leadT = (dist / atk.speed) * 0.75,
        dx = tx + tvx * leadT + (Math.random() - 0.5) * 1.1 - mx,
        dy = ty + 1.15 - my,
        dz = tz + tvz * leadT + (Math.random() - 0.5) * 1.1 - mz,
        len = Math.hypot(dx, dy, dz) || 1;
      this.shots.fire({
        x: mx,
        y: my,
        z: mz,
        vx: (dx / len) * atk.speed,
        vy: (dy / len) * atk.speed,
        vz: (dz / len) * atk.speed,
        look: 'quill',
        color: '#e8dcc0',
        owner: 'mob',
        dmg: dmg,
        life: 3,
        from: mob,
      });
      this.fx.burst('dust', mx, my, mz, 2, 0.6);
    } else {
      const isMortar = atk.kind === 'mortar';
      let landX, landZ, flight;
      if (isMortar) {
        // The volley's pattern (see MORTAR_RING): a centre where the target stands at the first
        // launch, then a ring around it with an opening to one side.
        const seq = mob.seq || { left: 1 },
          shot = (atk.count || 1) - seq.left;
        if (shot === 0 || seq.cx === undefined) {
          const side = Math.random() < 0.5 ? 1 : -1;
          seq.cx = tx + (Math.random() - 0.5) * 0.8;
          seq.cz = tz + (Math.random() - 0.5) * 0.8;
          // The opening faces across the line from the beast, to its left or right.
          seq.gapAng = Math.atan2(tx - mob.x, tz - mob.z) + (side * Math.PI) / 2;
        }
        landX = seq.cx;
        landZ = seq.cz;
        if (shot > 0) {
          const ring = (atk.count || 1) - 1,
            step = ring > 1 ? (TAU - MORTAR_GAP) / (ring - 1) : 0,
            ang = ring > 1 ? seq.gapAng + MORTAR_GAP / 2 + (shot - 1) * step : seq.gapAng + Math.PI,
            rad = atk.radius * MORTAR_RING;
          landX += Math.sin(ang) * rad;
          landZ += Math.cos(ang) * rad;
        }
        flight = clamp(1.3 + Math.hypot(landX - mx, landZ - mz) / 45, 1.4, 2.3);
      } else {
        flight = clamp(Math.hypot(tx - mx, tz - mz) / atk.speed, 0.45, 1.5);
        landX = tx + tvx * flight * SPIT_LEAD + (Math.random() - 0.5) * 1.6;
        landZ = tz + tvz * flight * SPIT_LEAD + (Math.random() - 0.5) * 1.6;
      }
      const grav = isMortar ? 12 : 14,
        landY = this.level.heightAt(landX, landZ),
        vel = ballisticVelocity(mx, my, mz, landX, landY + 0.2, landZ, grav, flight);
      this.shots.fire({
        x: mx,
        y: my,
        z: mz,
        vx: vel[0],
        vy: vel[1],
        vz: vel[2],
        grav: grav,
        look: isMortar ? (mob.def.zone === 'marsh' ? 'mud' : 'mortar') : 'glob',
        color: atk.color || '#ff8a2e',
        owner: 'mob',
        dmg: 0,
        blast: [atk.radius, dmg],
        burn: atk.burn || 0,
        life: flight + 1.5,
        from: mob,
      });
      this.landing.push({ x: landX, z: landZ, r: atk.radius, until: this.time + flight + 0.1 });
      this.fx.ring(landX, landY + 0.08, landZ, atk.radius + 0.38, (atk.radius + 0.38) * 0.2, {
        color: '#ff5a2e',
        life: flight,
        width: 0.2,
      });
      this.fx.ring(landX, landY + 0.07, landZ, atk.radius + 0.36, atk.radius + 0.38, {
        color: '#ff5a2e',
        life: flight,
        width: 0.1,
      });
      this.fx.burst(isMortar ? 'energy' : 'fire', mx, my, mz, 6, 1, {
        colors: isMortar ? [atk.color, '#fffbe8'] : void 0,
      });
    }
  }
  // Teleport to the target's flank, onto open ground only (several tries, else it stays).
  _blink(mob, target) {
    if (!target) {
      return;
    }
    const base = Math.atan2(mob.x - target.pos.x, mob.z - target.pos.z);
    let nx = 0,
      nz = 0,
      found = false;
    for (let attempt = 0; attempt < 10 && !found; attempt++) {
      const ang = base + (Math.random() < 0.5 ? 1 : -1) * (1.1 + Math.random() * 1.1),
        rad = 4.5 + Math.random() * 2;
      nx = target.pos.x + Math.sin(ang) * rad;
      nz = target.pos.z + Math.cos(ang) * rad;
      found = this.freeSpot(nx, nz, mob.r * 0.9);
    }
    if (!found) {
      mob.blinkT = 1.5;
      return;
    }
    const pos = this.centre(mob);
    this.fx.burst('energy', pos.x, pos.y, pos.z, 14, 1.3);
    this.fx.bolt(pos.x, pos.y, pos.z, nx, this.level.heightAt(nx, nz) + 0.8, nz, '#3fe0d0', 0.08, 0.15, 0.4);
    mob.x = nx;
    mob.z = nz;
    mob.y = this.level.heightAt(nx, nz);
    mob.vx = 0;
    mob.vz = 0;
    mob.yaw = (Math.atan2(target.pos.x - nx, target.pos.z - nz) / DEG + 360) % 360;
    this.fx.burst('energy', nx, mob.y + 0.8, nz, 14, 1.3);
    mob.cool[0] = Math.max(mob.cool[0], 0.45);
    if (this.cb.sfx) {
      this.cb.sfx('blink', mob);
    }
  }
  _hurt(mob, actor, dmg, kind) {
    const amount = dmg * mob.dmgK;
    actor.hurt(amount, mob.x, mob.z, kind);
    if (this.cb.hitActor) {
      this.cb.hitActor(mob, actor, amount, kind);
    }
  }
  _pose(mob, dt) {
    const parts = mob.parts,
      def = mob.def,
      level = this.level,
      clock = this.time + mob.id * 0.37,
      sdt = Math.min(dt, 1 / 30);
    if (mob.flashT > 0 && ((mob.flashT -= dt), mob.flashT <= 0)) {
      this._unflash(mob);
    }
    // Reaction springs (stiff, a little under-damped: a jolt and a settle).
    mob.kickPV += (-mob.kickP * 240 - mob.kickPV * 20) * sdt;
    mob.kickP = clamp(mob.kickP + mob.kickPV * sdt, -30, 30);
    mob.kickRV += (-mob.kickR * 240 - mob.kickRV * 20) * sdt;
    mob.kickR = clamp(mob.kickR + mob.kickRV * sdt, -25, 25);
    mob.shoveV += (-mob.shove * 200 - mob.shoveV * 22) * sdt;
    mob.shove = clamp(mob.shove + mob.shoveV * sdt, -0.4, 0.4);
    mob.headKickV += (-mob.headKick * 260 - mob.headKickV * 18) * sdt;
    mob.headKick = clamp(mob.headKick + mob.headKickV * sdt, -40, 40);
    mob.lunge = Math.max(0, mob.lunge - dt * 4.5);
    if (mob.state !== 'windup') {
      mob.rear = lerp(mob.rear, 0, Math.min(1, dt * 9));
      mob.crouch = lerp(mob.crouch, 0, Math.min(1, dt * 9));
      mob.bristle = lerp(mob.bristle, 0, Math.min(1, dt * 5));
      mob.claws = Math.max(0, mob.claws - dt * 3);
      mob.swell = Math.max(0, mob.swell - dt * 8);
      mob.jawA = Math.max(0, mob.jawA - dt * 2.2);
    }
    // Lean with the ground under the body (pitch along it, roll across it).
    if (!def.still) {
      const yawRad = mob.yaw * DEG,
        fx = Math.sin(yawRad),
        fz = Math.cos(yawRad),
        halfLen = Math.max(0.4, def.size[2] * mob.sc * 0.8),
        halfWid = Math.max(0.3, def.size[0] * mob.sc * 0.8),
        front = level.heightAt(mob.x + fx * halfLen, mob.z + fz * halfLen),
        back = level.heightAt(mob.x - fx * halfLen, mob.z - fz * halfLen),
        left = level.heightAt(mob.x + fz * halfWid, mob.z - fx * halfWid),
        right = level.heightAt(mob.x - fz * halfWid, mob.z + fx * halfWid),
        wantP = clamp(-Math.atan2(front - back, halfLen * 2) / DEG, -24, 24),
        wantR = clamp(Math.atan2(left - right, halfWid * 2) / DEG, -16, 16);
      mob.slopeP = lerp(mob.slopeP, mob.air > 0 ? 0 : wantP, Math.min(1, dt * 8));
      mob.slopeR = lerp(mob.slopeR, mob.air > 0 ? 0 : wantR, Math.min(1, dt * 8));
    }
    const moveK = mob.moveK,
      gait = mob.gait,
      swing = (def.biped ? 22 : def.boss ? 20 : def.elite ? 24 : 34) * Math.min(1, moveK * 1.3),
      hasBody = !!parts.body,
      rearPose = hasBody ? REAR_POSE[def.model] || REAR_POSE.default : null,
      rear = mob.rear,
      legAngles = this._legAngles;
    for (const leg of parts.legs) {
      let phase = TAU * (gait + leg.off),
        legAng = swing * (Math.sin(phase) + 0.2 * Math.sin(2 * phase + 0.6)),
        spread = 0;
      const front = leg.n.name.endsWith('fl') || leg.n.name.endsWith('fr');
      if (rear > 0 && front && !def.biped) {
        if (!rearPose) {
          legAng += -rear * 38;
        } else if (rearPose.legX) {
          // Reared on the body pivot: the forelegs come up beside the head, spread outward.
          legAng += rearPose.legX * rear;
          spread = (leg.n.name.endsWith('fl') ? 1 : -1) * rearPose.legZ * rear;
        }
      }
      legAngles[leg.n.name.slice(4)] = legAng;
      leg.n.setLocalEulerAngles(leg.rest.x + legAng, leg.rest.y, leg.rest.z + spread);
    }
    const fold = SHIN_FOLD[def.model] || SHIN_FOLD.default;
    for (const shin of parts.shins) {
      const key = shin.n.name.slice(5);
      let ang;
      if (fold.counter) {
        // Spider-like legs: the shin turns against its thigh so the foot stays under the knee.
        ang = -fold.counter * (legAngles[key] || 0) + mob.crouch * 16;
      } else {
        // Knees fold while the foot is up; the sign and size per model follow each artist's rig notes
        // (positive X swings the foot back). Crouching bends them too.
        const lift = Math.max(0, Math.sin(TAU * (gait + shin.off) + 1.2)) * swing * 1.1 + mob.crouch * 22;
        ang = lift * (shin.back ? fold.hind : fold.front);
      }
      if (rearPose && rearPose.shin && rear > 0 && !shin.back) {
        ang += rearPose.shin * rear;
      }
      shin.n.setLocalEulerAngles(shin.rest.x + ang, shin.rest.y, shin.rest.z);
    }
    const claws = CLAWS_UP[def.model];
    for (const arm of parts.arms) {
      let armAng = -swing * 0.7 * Math.sin(TAU * (gait + (arm.side > 0 ? 0.5 : 0)));
      if (rear > 0) {
        armAng -= rear * 150;
      }
      if (def.strafe && arm.side > 0) {
        armAng = -18 + Math.sin(clock * 2) * 4;
      }
      if (claws && mob.claws > 0) {
        // Claws up for the bite: raise about X first, then swing out about the parent's Y.
        const pose = claws[arm.side > 0 ? 'l' : 'r'],
          k = mob.claws * mob.claws * (3 - 2 * mob.claws);
        _tmpQuat.setFromEulerAngles(arm.rest.x + lerp(armAng, pose[0], k), 0, 0);
        _tmpQuat2.setFromEulerAngles(0, arm.rest.y + pose[1] * k, arm.rest.z);
        arm.n.setLocalRotation(_tmpQuat2.mul(_tmpQuat));
        continue;
      }
      arm.n.setLocalEulerAngles(arm.rest.x + armAng, arm.rest.y, arm.rest.z);
    }
    if (claws && mob.claws > 0) {
      mob.jawA = Math.max(mob.jawA, (mob.claws * claws.jaw) / 34);
    }
    if (hasBody) {
      // New models rear from a body pivot over the hind legs.
      parts.body.setLocalEulerAngles(parts.bodyRest.x - rear * rearPose.body, parts.bodyRest.y, parts.bodyRest.z);
      if (rearPose.jaw && rear > 0) {
        mob.jawA = Math.max(mob.jawA, (rear * rearPose.jaw) / 34);
      }
    }
    if (parts.swell) {
      const sac = 1 + 0.3 * mob.swell;
      parts.swell.setLocalScale(sac, sac, sac);
    }
    const reeling = mob.state === 'stun' || mob.state === 'stagger',
      bob = moveK * 0.05 * mob.sc * Math.abs(Math.sin(TAU * gait * 2)) + (1 - Math.min(1, moveK)) * 0.012 * Math.sin(clock * 1.8),
      bodyRoll = (reeling ? Math.sin(clock * 9) * (mob.state === 'stagger' ? 4 : 7) : 0) + mob.slopeR + mob.kickR,
      bodyPitch =
        -mob.rear * (hasBody ? rearPose.tilt : 26) +
        mob.crouch * 7 +
        mob.lunge * -8 +
        moveK * 2.2 * Math.sin(TAU * gait * 2 + 0.7) +
        mob.slopeP +
        mob.kickP -
        (mob.air > 0 ? 14 : 0),
      shiftZ = mob.lunge * 0.5 * mob.sc - mob.crouch * 0.22 * mob.sc + mob.shove,
      squash = 1 - mob.crouch * 0.1,
      height = def.size[1] * mob.sc,
      riseK = mob.spawnT > 0 && mob.riseT > 0 ? 1 - mob.spawnT / mob.riseT : 1,
      sink = (1 - riseK * riseK * (3 - 2 * riseK)) * height * 1.05;
    mob.model.setLocalPosition(0, bob + mob.air + (hasBody ? 0 : mob.rear * 0.18 * height) - mob.crouch * 0.06 - sink, shiftZ);
    mob.model.setLocalEulerAngles(bodyPitch, 0, bodyRoll);
    mob.model.setLocalScale(mob.sc * (1 + (1 - squash) * 0.5), mob.sc * squash, mob.sc * (1 + (1 - squash) * 0.5));
    mob.e.setPosition(mob.x, mob.y, mob.z);
    mob.e.setEulerAngles(0, mob.yaw, 0);
    if (parts.head) {
      let headYaw = 0,
        headPitch = 0,
        target = mob.target;
      if (target && mob.state !== 'idle' && !reeling) {
        const dx = target.pos.x - mob.x,
          dz = target.pos.z - mob.z,
          dist = Math.hypot(dx, dz) || 1;
        headYaw = clamp(((Math.atan2(dx, dz) / DEG - mob.yaw + 540) % 360) - 180, -42, 42);
        headPitch = clamp(-Math.atan2(target.pos.y + 1.3 - (mob.y + def.size[1] * mob.sc * 0.8), dist) / DEG, -24, 24);
      } else if (mob.state === 'idle') {
        headYaw = Math.sin(clock * 0.5) * 18;
        headPitch = Math.sin(clock * 0.33) * 5;
      } else if (reeling) {
        headPitch = mob.state === 'stagger' ? 10 : 22;
        headYaw = Math.sin(clock * 6) * 10;
      }
      if (mob.state === 'windup' && mob.atk && mob.atk.kind === 'charge') {
        headPitch += 20;
      }
      if (rearPose && rearPose.head) {
        // keeps facing the player while the body rears
        headPitch += rearPose.head * rear;
      }
      mob.headYaw = lerp(mob.headYaw, headYaw, Math.min(1, dt * 7));
      mob.headPitch = lerp(mob.headPitch, headPitch, Math.min(1, dt * 7));
      parts.head.setLocalEulerAngles(
        parts.headRest.x + mob.headPitch - mob.lunge * 14 - mob.headKick,
        parts.headRest.y + mob.headYaw,
        parts.headRest.z,
      );
    }
    if (parts.jaw) {
      parts.jaw.setLocalEulerAngles(
        parts.jawRest.x + clamp(mob.jawA, 0, 1) * 34 + (mob.state === 'idle' ? 0 : 2 + 2 * Math.sin(clock * 6)),
        parts.jawRest.y,
        parts.jawRest.z,
      );
    }
    if (parts.tail) {
      parts.tail.setLocalEulerAngles(
        parts.tailRest.x - moveK * 8,
        parts.tailRest.y + Math.sin(TAU * gait + 1) * 16 * Math.min(1, moveK) + Math.sin(clock * 1.4) * 6,
        parts.tailRest.z,
      );
    }
    if (parts.quills) {
      const quillScale = 1 + mob.bristle * 0.28 + Math.sin(clock * 2) * 0.015;
      parts.quills.setLocalScale(quillScale, quillScale, quillScale);
    }
    if (mob.glow.length || mob.spin.length) {
      this.engine.animate(
        {
          spin: mob.spin,
          bob: EMPTY,
          sway: EMPTY,
          glow: mob.glow,
        },
        dt,
        clock,
        mob.state === 'windup' ? 3 : 1,
      );
    }
  }
}
var EMPTY = [];
export { Mobs };
