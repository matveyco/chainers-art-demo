import { pc, walkTree } from '../world/engine.js';

// The first-person arms (fp_arms.glb) on each gun.
//
// The arms file holds both arms in one rest pose; every gun file keeps only the gun. arm_r goes under the gun's
// root (whose origin is the right hand's grip), arm_l under the gun's grip_l empty (on the shotgun and the
// launcher that empty rides on `break`, so the left hand follows the barrels open). Each gun has a hold:
//   root    the arm root's local transform in its parent (translation, quaternion x y z w)
//   d       per node, a delta rotation on the file's rest:   local = rest_local * delta
//   pull    for index_r1 / index_r2, the trigger pull on top of the hold (blended by the trigger amount)
// Node translations never change. The tables come from the artists' solver (.work/art/src/fp_arms/hold.py,
// assemble.py): the revolver, shotgun, nailer and rifle as delivered; the caster, launcher and arc solved with
// the same solver from their grip, trigger and fore-end measurements (see .work in the hand-off notes).
// Keys: hand, index1, index2, mitt1, mitt2, thumb1, thumb2 (node names are `<key minus digit>_<side><digit>`).
var HOLDS = {
  revolver: {
    r: { root: { t: [0, 0, 0], q: [0, 0, 0, 1] }, d: {} },
    pull: { index1: [0.01742, 0.05948, -0.01373, 0.99798], index2: [0.09585, 0, 0, 0.9954] },
    // one-handed
    l: null,
  },
  shotgun: {
    r: {
      root: { t: [0.001, -0.02973, -0.01082], q: [0, 0, 0, 1] },
      d: {
        hand: [0, -0.0349, 0, 0.99939],
        index1: [-0.00871, 0.05129, -0.01043, 0.99859],
        index2: [-0.27564, 0, 0, 0.96126],
        thumb1: [-0.00452, -0.02265, -0.02617, 0.99939],
      },
    },
    pull: { index1: [-0.00871, 0.06003, -0.01113, 0.9981], index2: [0.12187, 0, 0, 0.99255] },
    l: { root: { t: [0, 0, 0], q: [0, 0, 0, 1] }, d: {} },
  },
  nailer: {
    r: {
      root: { t: [0.0055, -0.05389, -0.01245], q: [0, 0, 0, 1] },
      d: {
        hand: [0, 0.01745, 0, 0.99985],
        index1: [-0.00873, -0.0171, 0.00348, 0.99981],
        index2: [-0.43051, 0, 0, 0.90259],
        mitt2: [0.11537, 0, 0, 0.99332],
        thumb1: [0.00226, 0.01132, 0.01309, 0.99985],
      },
    },
    pull: { index1: [-0.04358, 0.04314, -0.00645, 0.9981], index2: [0.19081, 0, 0, 0.98163] },
    // round the vertical foregrip
    l: {
      root: { t: [-0.01188, -0.02275, -0.00046], q: [-0.18477, 0.33747, 0.45756, 0.80163] },
      d: {
        hand: [0.14879, -0.16423, 0.11758, 0.96802],
        index1: [-0.14772, -0.01557, 0.03123, 0.98841],
        index2: [0.67559, 0, 0, 0.73728],
        mitt1: [0.08716, 0, 0, 0.99619],
        mitt2: [0.61196, 0, 0, 0.79089],
        thumb1: [0.37301, 0.48013, -0.20906, 0.76592],
        thumb2: [0.04247, 0, 0, 0.9991],
      },
    },
  },
  rifle: {
    r: {
      root: { t: [0.003, -0.05922, -0.0421], q: [0, 0, 0, 1] },
      d: {
        hand: [0, 0.01745, 0, 0.99985],
        index1: [0.02618, 0, 0, 0.99966],
        index2: [-0.47716, 0, 0, 0.87882],
        thumb1: [0.00226, 0.01132, 0.01309, 0.99985],
      },
    },
    pull: { index1: [-0.04359, 0.03407, -0.00755, 0.99844], index2: [0.19081, 0, 0, 0.98163] },
    l: {
      root: { t: [-0.01, 0.041, -0.017], q: [0, 0, 0, 1] },
      d: {
        index1: [0.0349, 0, 0, 0.99939],
        index2: [-0.10453, 0, 0, 0.99452],
        mitt1: [0.01745, 0, 0, 0.99985],
        mitt2: [-0.13917, 0, 0, 0.99027],
      },
    },
  },
  caster: {
    r: {
      root: { t: [0.0045, -0.05417, -0.01149], q: [0, 0, 0, 1] },
      d: {
        hand: [0, 0.01745, 0, 0.99985],
        index1: [-0.05224, 0.0603, -0.00955, 0.99677],
        index2: [-0.19081, 0, 0, 0.98163],
        mitt2: [0.06561, 0, 0, 0.99785],
        thumb1: [0.00226, 0.01132, 0.01309, 0.99985],
      },
    },
    pull: { index1: [-0.00871, 0.0521, -0.00502, 0.99859], index2: [0.1132, 0, 0, 0.99357] },
    l: {
      root: { t: [-0.01, 0.003, -0.017], q: [0, 0, 0, 1] },
      d: {
        index1: [0.01745, 0, 0, 0.99985],
        index2: [-0.0349, 0, 0, 0.99939],
        mitt2: [-0.0349, 0, 0, 0.99939],
      },
    },
  },
  launcher: {
    r: {
      root: { t: [0.0015, -0.04086, -0.01532], q: [0, 0, 0, 1] },
      d: {
        hand: [0, -0.0349, 0, 0.99939],
        index1: [0.00859, 0.16953, -0.03758, 0.98477],
        index2: [-0.3665, 0, 0, 0.93042],
        thumb1: [-0.00452, -0.02265, -0.02617, 0.99939],
      },
    },
    pull: { index1: [-0.02613, 0.05982, -0.01217, 0.99779], index2: [0.13053, 0, 0, 0.99144] },
    l: { root: { t: [-0.004, 0.031, -0.017], q: [0, 0, 0, 1] }, d: {} },
  },
  arc: {
    r: {
      root: { t: [0.0045, -0.05609, -0.01204], q: [0, 0, 0, 1] },
      d: {
        hand: [0, 0.01745, 0, 0.99985],
        index1: [0.05217, 0.07579, -0.02031, 0.99555],
        index2: [-0.5807, 0, 0, 0.81412],
        mitt2: [0.06561, 0, 0, 0.99785],
        thumb1: [0.00226, 0.01132, 0.01309, 0.99985],
      },
    },
    pull: { index1: [-0.06969, 0.04232, -0.01055, 0.99661], index2: [0.24192, 0, 0, 0.9703] },
    l: {
      root: { t: [-0.009, 0.027, -0.015], q: [0, 0, 0, 1] },
      d: {
        index1: [0.05234, 0, 0, 0.99863],
        index2: [0.0349, 0, 0, 0.99939],
        mitt1: [0.0349, 0, 0, 0.99939],
        mitt2: [0.0349, 0, 0, 0.99939],
      },
    },
  },
};
// Forearm swings per gun and side ([about Z, about X] in degrees, see attachArms): on the long guns the left
// sleeve otherwise runs as a slab from the lower left corner up to the fore-end. Tuned by eye at the hip camera.
var SWING = {
  shotgun_l: [-6, -22],
  rifle_l: [-6, -22],
  caster_l: [-6, -22],
  launcher_l: [-6, -22],
  arc_l: [-6, -22],
};
var KEYS = ['hand', 'index1', 'index2', 'mitt1', 'mitt2', 'thumb1', 'thumb2'];
var nodeName = (key, side) => (key === 'hand' ? 'hand_' + side : key.slice(0, -1) + '_' + side + key.slice(-1));
var quat = (a) => new pc.Quat(a[0], a[1], a[2], a[3]);
var tmpQ = new pc.Quat();

// Builds the arms on one gun. Returns null when fp_arms is not loaded (the gun shows without hands).
//   engine   the FpsEngine (model(), hasModel())
//   gunRoot  the gun file's root node (origin = right-hand grip)
//   gripL    the gun's grip_l empty (or null)
function attachArms(engine, weaponId, gunRoot, gripL) {
  const hold = HOLDS[weaponId];
  if (!hold || !engine.hasModel('fp_arms')) return null;
  const model = engine.model('fp_arms', { batch: false, castShadows: false }),
    nodes = {};
  walkTree(model, (node) => {
    if (node.name) nodes[node.name] = node;
  });
  const arms = { model, r: null, l: null, trigger: [] };
  for (const side of ['r', 'l']) {
    const root = nodes['arm_' + side],
      table = side === 'r' ? hold.r : hold.l,
      parent = side === 'r' ? gunRoot : gripL;
    if (!root) continue;
    if (!table || !parent) {
      root.enabled = false;
      continue;
    }
    root.reparent(parent);
    root.setLocalPosition(table.root.t[0], table.root.t[1], table.root.t[2]);
    root.setLocalRotation(quat(table.root.q));
    root.setLocalScale(1, 1, 1);
    const pose = {};
    for (const key of KEYS) {
      const node = nodes[nodeName(key, side)];
      if (!node) continue;
      const held = node.getLocalRotation().clone();
      if (table.d[key]) held.mul(quat(table.d[key]));
      node.setLocalRotation(held);
      pose[key] = { n: node, q: held };
    }
    // The forearm swung about the wrist (the hand stays where the hold put it): degrees about the arm root's
    // Z (elbow in from the left) then X (elbow down), so the sleeve enters from the bottom of the screen.
    const swing = table.swing || SWING[weaponId + '_' + side],
      forearm = nodes['forearm_' + side],
      wrist = nodes['wrist_' + side];
    if (swing && forearm && wrist && pose.hand) {
      const rf = forearm.getLocalRotation().clone(),
        q = new pc.Quat().setFromEulerAngles(swing[1], 0, swing[0]),
        rn = new pc.Quat().mul2(q, rf),
        w = rf.transformVector(wrist.getLocalPosition(), new pc.Vec3()).add(forearm.getLocalPosition()),
        e = rn.transformVector(wrist.getLocalPosition(), new pc.Vec3());
      forearm.setLocalRotation(rn);
      forearm.setLocalPosition(w.sub(e));
      // hand' = rn^-1 * rf * hand (the wrist node has no rotation of its own)
      const hand = rn.clone().invert().mul(rf).mul(pose.hand.q);
      pose.hand.n.setLocalRotation(hand);
      pose.hand.q = hand;
    }
    arms[side] = { root, rest: root.getLocalPosition().clone(), pose };
  }
  // The trigger finger: the hold and the hold with the pull, blended by the trigger amount.
  if (arms.r && hold.pull) {
    for (const key of ['index1', 'index2']) {
      const p = arms.r.pose[key];
      if (!p) continue;
      arms.trigger.push({ n: p.n, a: p.q, b: p.q.clone().mul(quat(hold.pull[key])) });
    }
  }
  // The arms now live on the gun; the empty root of the arms file goes.
  model.destroy();
  arms.model = null;
  return arms;
}

// k: 0 = finger on the trigger, 1 = pulled through.
function poseTrigger(arms, k) {
  if (!arms || arms.triggerK === k) return;
  arms.triggerK = k;
  for (const f of arms.trigger) {
    tmpQ.slerp(f.a, f.b, k);
    f.n.setLocalRotation(tmpQ);
  }
}

export { HOLDS, SWING, attachArms, poseTrigger };
