import { pc, ent, walkTree } from '../world/engine.js';
import { Terrain, HALF, GRID, TILE, distToSegment, PLAY_RADIUS } from './terrain.js';
import { mulberry32, clamp, lerp } from '../core/util.js';
import { ZONES, JOBS } from './config.js';
import { CollisionWorld } from './solids.js';
var TAU = Math.PI * 2;
var PROP_COLLIDERS = {
  tree_a: ['cyl', 0.42, 7, 'wood'],
  tree_b: ['cyl', 0.42, 7, 'wood'],
  tree_c: ['cyl', 0.45, 7, 'wood'],
  tree_big: ['cyl', 0.78, 9, 'wood'],
  tree_big_b: ['cyl', 0.78, 9, 'wood'],
  tree_pine: ['cyl', 0.4, 8, 'wood'],
  tree_dark: ['cyl', 0.42, 7, 'wood'],
  tree_green: ['cyl', 0.42, 7, 'wood'],
  ancient_tree: ['cyl', 1.6, 10, 'wood'],
  tree_far_a: ['cyl', 0.5, 7, 'wood'],
  tree_far_b: ['cyl', 0.5, 7, 'wood'],
  tree_far_c: ['cyl', 0.5, 7, 'wood'],
  rock_a: ['box', 'stone', 0.82],
  rock_b: ['box', 'stone', 0.82],
  rock_ore: ['box', 'stone', 0.8],
  rock_crystal: ['box', 'stone', 0.75],
  stump: ['cyl', 0.5, 0.62, 'wood'],
  log: ['box', 'wood', 0.9],
  ruin_wall: ['box', 'stone', 0.94],
  ruin_pillar: ['cyl', 0.55, 3.2, 'stone'],
  trail_cairn: ['cyl', 0.6, 1.4, 'stone'],
  // a sloped canvas: land on it and slip off
  camp_tent: ['box', 'wood', 0.8, { walk: false }],
  // Boxes in the model's frame (scale 1): [centre x, centre z, half x, half z, top, walkable].
  // The wagon is a mule (+z) in harness and a cart: you can stand on the bed and on the crates,
  // never on the mule. The pack mule is its body from tail to muzzle, packs included.
  wagon: [
    'parts',
    'wood',
    [
      [0, -0.85, 0.74, 0.96, 1.09, true],
      [0, -0.62, 0.6, 0.52, 1.95, true],
      [0, 0.9, 0.4, 0.94, 1.9, false],
    ],
  ],
  pack_mule: ['parts', 'wood', [[0, 0.01, 0.45, 0.88, 1.9, false]]],
  well: ['cyl', 1, 1.2, 'stone'],
  // open rail fences block walking only: shots and eyes pass between and over the rails
  fence_a: ['box', 'wood', 1, { shot: false, sight: false }],
  fence_b: ['box', 'wood', 1, { shot: false, sight: false }],
  fence_pillar: ['cyl', 0.35, 1.5, 'stone'],
  wall_straight: ['box', 'wood', 1],
  wall_post: ['cyl', 0.4, 3.4, 'wood'],
  barricade: ['box', 'wood', 0.9],
  watchtower: ['box', 'wood', 0.55],
  abandoned_cabin: ['box', 'wood', 0.9],
  decor_campfire: ['cyl', 0.6, 0.35, 'stone'],
  decor_scarecrow: ['cyl', 0.25, 2, 'wood'],
  decor_signpost: ['cyl', 0.15, 2, 'wood'],
  trail_sign: ['cyl', 0.15, 2, 'wood'],
  land_sign: ['cyl', 0.2, 1.6, 'wood'],
  decor_lantern: ['cyl', 0.15, 2.2, 'wood'],
  stone_circle: null,
  poi_flag: ['cyl', 0.12, 3, 'wood'],
  fp_crate: ['box', 'wood', 1],
  fp_crate_ammo: ['box', 'wood', 1],
  fp_barrel: ['cyl', 0.42, 1.1, 'wood'],
  fp_barrel_boom: ['cyl', 0.42, 1.15, 'metal'],
  fp_cover_logs: ['box', 'wood', 1],
  fp_cover_stone: ['box', 'stone', 1],
  fp_den: ['box', 'stone', 0.95],
  fp_cage: ['box', 'wood', 1],
  fp_beacon: ['cyl', 0.55, 4.2, 'metal'],
  fp_chest: ['box', 'wood', 1],
  fp_shrine: ['cyl', 0.8, 1.3, 'stone'],
  op_gunsmith: ['box', 'wood', 0.95],
  op_supply: ['box', 'wood', 0.95],
  op_board: ['box', 'wood', 1],
  op_tent: ['box', 'wood', 0.9],
  op_target: ['cyl', 0.3, 2, 'wood'],
  op_forge: ['box', 'stone', 0.95],
};
var PROP_PLACEHOLDERS = {
  fp_crate: [1, 1, 1, '#a27440'],
  fp_crate_ammo: [1.1, 0.6, 0.7, '#5a6a3a'],
  fp_barrel: [0.8, 1.1, 0.8, '#7a4a1f'],
  fp_barrel_boom: [0.8, 1.15, 0.8, '#c8321c'],
  fp_cover_logs: [2.6, 1.15, 0.9, '#7a4a1f'],
  fp_cover_stone: [2.8, 1.3, 0.8, '#8f8870'],
  fp_den: [5, 3, 4.5, '#55533f'],
  fp_cage: [1.8, 2.4, 1.8, '#4c2f17'],
  fp_nest: [2.6, 2.4, 2.6, '#6a38c2'],
  fp_beacon: [1.4, 4.2, 1.4, '#4a4c50'],
  fp_chest: [1.3, 0.9, 0.8, '#4c2f17'],
  fp_shrine: [1.6, 2.8, 1.6, '#57734a'],
  op_gunsmith: [3.2, 2.6, 1.8, '#7a4a1f'],
  op_supply: [3, 2.8, 2, '#a23c26'],
  op_board: [2.6, 2.9, 0.7, '#a27440'],
  op_tent: [4, 2.7, 3.4, '#e6dcc0'],
  op_target: [0.9, 2, 0.6, '#cf9a5a'],
  op_forge: [2.4, 3, 2, '#55533f'],
  pk_ammo: [0.35, 0.3, 0.3, '#c4922a'],
  pk_medkit: [0.35, 0.3, 0.3, '#57734a'],
  pk_scrap: [0.35, 0.25, 0.35, '#8d9498'],
  pk_shard: [0.2, 0.35, 0.2, '#3fe0d0'],
  pk_nade: [0.22, 0.3, 0.22, '#b06bff'],
};
var ZONE_TREES = {
  woods: [
    ['tree_a', 4],
    ['tree_b', 4],
    ['tree_c', 4],
    ['tree_big', 2],
    ['tree_big_b', 2],
    ['tree_pine', 1],
  ],
  marsh: [
    ['tree_green', 4],
    ['tree_dark', 3],
    ['tree_c', 2],
    ['tree_big', 1],
    ['tree_pine', 1],
  ],
  shard: [
    ['tree_pine', 5],
    ['tree_dark', 3],
    ['tree_a', 1],
    ['tree_big_b', 1],
  ],
};
var ZONE_GROUND_KINDS = {
  woods: ['floor', 'grass', 'dirt'],
  marsh: ['grass', 'floor', 'dirt'],
  shard: ['dirt', 'stone', 'floor'],
};
// A prop that is not batched draws every part on its own, in the shadow passes too (a camp lantern
// is a dozen parts, a practice target thirty-five). Parts smaller than this (half-extent, m) and
// glowing parts cast no shadow; their shadows were a third of the outpost's shadow draws.
var SMALL_CASTER = 0.2;
function dropSmallCasters(root) {
  const visit = (node, glow) => {
    glow = glow || (node.name || '').startsWith('glow_');
    if (node.render) {
      for (const meshInst of node.render.meshInstances) {
        if (!meshInst.castShadows) continue;
        const half = meshInst.aabb.halfExtents;
        if (glow || Math.max(half.x, half.y, half.z) < SMALL_CASTER) meshInst.castShadows = false;
      }
    }
    for (const child of node.children) visit(child, glow);
  };
  visit(root, false);
}
class Level {
  constructor(engine, fx) {
    this.engine = engine;
    this.fx = fx;
    this.terrain = new Terrain(engine);
    this.solids = new CollisionWorld(HALF, this.terrain.heightAt);
    fx.floorAt = this.terrain.heightAt;
    this.root = null;
    this.group = null;
    this.sites = [];
    this.paths = [];
    this.anim = {
      spin: [],
      bob: [],
      sway: [],
      glow: [],
      lean: [],
      drift: [],
    };
    this.zone = 'woods';
    this.kind = 'none';
    engine.onUpdate((dt, time) => {
      if (this.root) {
        engine.animate(this.anim, dt, time);
      }
    });
  }
  heightAt(x, z) {
    return this.terrain.heightAt(x, z);
  }
  clear() {
    const app = this.engine.app;
    if (this.root) {
      this.root.destroy();
    }
    if (this.group)
      try {
        app.batcher.removeGroup(this.group.id);
      } catch {}
    this.root = ent('level');
    app.root.addChild(this.root);
    this.group = app.batcher.addGroup('lvl_' + Math.random().toString(36).slice(2, 7), false, 46);
    this.solids.clear();
    this.sites = [];
    this.paths = [];
    this.anim = {
      spin: [],
      bob: [],
      sway: [],
      glow: [],
      lean: [],
      drift: [],
    };
    this._occ = new Uint8Array(GRID * GRID);
    this.fx.clear();
  }
  put(model, x, z, opts = {}) {
    const engine = this.engine,
      placeholder = PROP_PLACEHOLDERS[model],
      batched = opts.batch !== false && engine.hasModel(model),
      entity = engine.model(model, {
        batch: batched,
        group: this.group,
        castShadows: opts.shadows !== false,
        size: placeholder ? [placeholder[0], placeholder[1], placeholder[2]] : void 0,
        color: placeholder ? placeholder[3] : void 0,
      }),
      scale = opts.scale || 1,
      yaw = opts.yaw || 0,
      y = (opts.ground === false ? 0 : this.terrain.heightAt(x, z)) + (opts.y || 0);
    entity.setLocalPosition(x, y, z);
    entity.setLocalEulerAngles(0, yaw, 0);
    entity.setLocalScale(scale, scale * (opts.tall || 1), scale);
    (opts.parent || this.root).addChild(entity);
    if (!batched) {
      dropSmallCasters(entity);
    }
    if (opts.solid !== false) {
      entity.solid = this._solidFor(entity, model, x, y, z, yaw, scale, opts);
    }
    if (!batched || opts.alive) {
      this.collect(entity);
    }
    return entity;
  }
  _solidFor(entity, model, x, y, z, yaw, scale, opts) {
    const collider = PROP_COLLIDERS[model];
    if (!collider) {
      return null;
    }
    let solid;
    if (collider[0] === 'parts') {
      return this._partSolids(entity, model, x, y, z, yaw, scale, opts, collider);
    }
    if (collider[0] === 'cyl') {
      const r = collider[1] * scale;
      solid = {
        kind: 'cyl',
        x: x,
        z: z,
        r: r,
        y0: this._bottom(x, z, r, r, 1, 0, y, opts),
        y1: y + collider[2] * scale * (opts.tall || 1),
        surf: collider[3],
        walk: collider[2] * scale < 2.4,
      };
    } else {
      const aabb = meshLocalAabb(entity) || placeholderAabb(model);
      if (!aabb) {
        return null;
      }
      const shrink = collider[2] ?? 1,
        yawRad = (yaw * Math.PI) / 180,
        cos = Math.cos(yawRad),
        sin = Math.sin(yawRad),
        offX = aabb.center.x * scale,
        offZ = aabb.center.z * scale;
      solid = {
        kind: 'box',
        x: x + offX * cos + offZ * sin,
        z: z - offX * sin + offZ * cos,
        hx: aabb.halfExtents.x * scale * shrink,
        hz: aabb.halfExtents.z * scale * shrink,
        c: cos,
        s: -sin,
        y1: y + (aabb.center.y + aabb.halfExtents.y) * scale * (shrink < 1 ? 0.92 : 1),
        surf: collider[1],
      };
      solid.y0 = this._bottom(solid.x, solid.z, solid.hx, solid.hz, cos, -sin, y, opts);
      solid.walk = solid.y1 - y < 3.2;
    }
    // blocks line of sight when it stands more than 0.8 m above its base (as before y0 followed
    // the slope)
    solid.sight = solid.y1 - y > 0.8;
    // per-model overrides (walk, shot, sight)
    if (collider[0] === 'box' && collider[3]) Object.assign(solid, collider[3]);
    solid.ref = opts.ref || null;
    solid.model = model;
    solid.e = entity;
    return this.solids.add(solid);
  }
  // A prop made of several boxes (PROP_COLLIDERS 'parts'). The first is entity.solid, all of them
  // are entity.solids.
  _partSolids(entity, model, x, y, z, yaw, scale, opts, collider) {
    const yawRad = (yaw * Math.PI) / 180,
      cos = Math.cos(yawRad),
      sin = Math.sin(yawRad),
      tall = opts.tall || 1;
    entity.solids = collider[2].map(([offX, offZ, hx, hz, top, walk]) => {
      const solid = {
        kind: 'box',
        x: x + offX * scale * cos + offZ * scale * sin,
        z: z - offX * scale * sin + offZ * scale * cos,
        hx: hx * scale,
        hz: hz * scale,
        c: cos,
        s: -sin,
        y1: y + top * scale * tall,
        surf: collider[1],
        walk: walk,
        sight: top * scale * tall > 0.8,
        ref: opts.ref || null,
        model: model,
        e: entity,
      };
      solid.y0 = this._bottom(solid.x, solid.z, solid.hx, solid.hz, cos, -sin, y, opts);
      return this.solids.add(solid);
    });
    return entity.solids[0];
  }
  // Bottom of a collider: 0.5 m under the lowest ground below its footprint (centre, corners and
  // edge midpoints), so on a slope nothing can pass under its downhill side.
  _bottom(x, z, hx, hz, cos, sin, baseY, opts) {
    let low = baseY;
    if (opts.ground !== false) {
      for (let i = -1; i <= 1; i++) {
        for (let j = -1; j <= 1; j++) {
          const lx = i * hx,
            lz = j * hz;
          low = Math.min(low, this.terrain.heightAt(x + lx * cos - lz * sin, z + lx * sin + lz * cos) + (opts.y || 0));
        }
      }
    }
    return low - 0.5;
  }
  collect(root) {
    const anim = this.anim;
    walkTree(root, (node) => {
      const nodeName = node.name || '';
      if (nodeName.startsWith('sway_')) {
        anim.sway.push({
          n: node,
          ph: Math.random() * 6,
          r: node.getLocalEulerAngles().clone(),
        });
      } else {
        if (nodeName.startsWith('spinX_')) {
          anim.spin.push({
            n: node,
            ax: 0,
          });
        } else {
          if (nodeName.startsWith('spinY_')) {
            anim.spin.push({
              n: node,
              ax: 2,
            });
          } else {
            if (nodeName.startsWith('spinZ_')) {
              anim.spin.push({
                n: node,
                ax: 1,
              });
            } else {
              if (nodeName.startsWith('bob_')) {
                anim.bob.push({
                  n: node,
                  y: node.getLocalPosition().y,
                  ph: Math.random() * 6,
                });
              } else {
                if (nodeName.startsWith('glow_')) {
                  this.engine.glowOf(node, anim.glow);
                }
              }
            }
          }
        }
      }
    });
  }
  forget(root) {
    const isUnderRoot = (node) => {
      for (let cur = node; cur; cur = cur.parent) {
        if (cur === root) {
          return true;
        }
      }
      return false;
    };
    for (const key of ['spin', 'bob', 'sway']) {
      this.anim[key] = this.anim[key].filter((item) => !isUnderRoot(item.n));
    }
    if (root.solid) {
      this.solids.remove(root.solid);
      root.solid = null;
    }
    if (root.solids) {
      for (const solid of root.solids) this.solids.remove(solid);
      root.solids = null;
    }
  }
  _mark(x, z, radius) {
    const span = Math.ceil(radius / TILE),
      col = Math.floor((x + HALF) / TILE),
      row = Math.floor((z + HALF) / TILE);
    for (let j = row - span; j <= row + span; j++) {
      for (let i = col - span; i <= col + span; i++) {
        if (i >= 0 && j >= 0 && i < GRID && j < GRID) {
          this._occ[j * GRID + i] = 1;
        }
      }
    }
  }
  _taken(x, z) {
    const col = Math.floor((x + HALF) / TILE),
      row = Math.floor((z + HALF) / TILE);
    return col < 0 || row < 0 || col >= GRID || row >= GRID || this._occ[row * GRID + col] === 1;
  }
  open(x, z, margin = 0) {
    for (const site of this.sites) {
      if (Math.hypot(x - site.x, z - site.z) < site.r + margin) {
        return false;
      }
    }
    for (const path of this.paths) {
      if (distToSegment(x, z, path[0], path[1], path[2], path[3]) < path[4] + margin) {
        return false;
      }
    }
    return true;
  }
  buildOutpost(unlocked = {}) {
    this.clear();
    this.kind = 'outpost';
    this.zone = 'woods';
    const terrain = this.terrain,
      seed = 20261125;
    this.sites = [
      {
        id: 'yard',
        kind: 'yard',
        x: 0,
        z: 0,
        r: 22,
        y: 2,
      },
      {
        id: 'range',
        kind: 'range',
        x: 30,
        z: -8,
        r: 13,
        y: 2,
      },
    ];
    this.paths = [
      [0, 16, 0, 96, 3.2],
      [16, -5, 30, -8, 2.4],
    ];
    terrain.shape({
      seed: seed,
      rough: 0.8,
      flatAt: this.sites,
      paths: this.paths,
      rim: 14,
    });
    terrain.build();
    this._ground(seed, 'woods');
    terrain.setKind(0, 0, 20, 'dirt');
    terrain.setKind(0, 0, 5, 'floor');
    terrain.setKind(30, -8, 12, 'grass');
    const stations = {},
      addStation = (id, model, x, z, yaw, label, verb) => {
        const entity = this.put(model, x, z, {
            yaw: yaw,
            batch: false,
          }),
          yawRad = (yaw * Math.PI) / 180;
        stations[id] = {
          id: id,
          e: entity,
          x: x,
          z: z,
          yaw: yaw,
          label: label,
          verb: verb,
          at: {
            x: x + Math.sin(yawRad) * 2.6,
            z: z + Math.cos(yawRad) * 2.6,
          },
          open: !!unlocked[id],
        };
        this._mark(x, z, 3);
      };
    // The outpost is the Scout Lodge's yard: the old board is its map table, the squad tent the hero hall.
    addStation('map', 'op_board', 0, -10, 0, 'Map table', 'Open the world map');
    addStation('gunsmith', 'op_gunsmith', -10.5, -5, 68, 'Gunsmith', 'Buy and tune guns');
    addStation('supply', 'op_supply', 10.5, -5, -68, 'Quartermaster', 'Buy supplies');
    addStation('heroes', 'op_tent', -10.5, 6.5, 122, 'Hero hall', 'Your heroes');
    addStation('forge', 'op_forge', 10.5, 6.5, -122, 'Shard forge', 'Make yourself tougher');
    addStation('hospital', 'camp_tent', -13.5, -11, 51, 'Field hospital', 'Treat the wounded');
    addStation('pool', 'fp_shrine', 13.5, -11, -51, 'Reward Pool', 'Put in Relics');
    addStation('muster', 'barricade', -7.5, 13.5, 151, 'Muster post', 'Recruit troops');
    this.stations = stations;
    // the muster post's flag and the hospital's lanterns
    this.put('poi_flag', -9.3, 14.6, { yaw: 151, batch: false });
    this.put('decor_lantern', -11.6, -13.4, { batch: false });
    this.put('decor_lantern', -15.6, -8.8, { batch: false });
    this.put('decor_campfire', 0, 0, {
      batch: false,
    });
    for (const [x, z, yaw] of [
      [-2.6, 1.6, 60],
      [2.7, 1.2, -50],
      [0.3, -3, 5],
    ]) {
      this.put('log', x, z, {
        yaw: yaw,
      });
    }
    this.put('fp_crate', -3.8, -8.6, {
      yaw: 12,
    });
    this.put('fp_crate', -4.9, -9.2, {
      yaw: -20,
    });
    this.put('fp_barrel', 4, -8.9, {});
    this.put('fp_crate_ammo', 5.4, -8.2, {
      yaw: 30,
    });
    this.put('fp_crate', 6.8, 11, {
      yaw: 40,
    });
    this.put('fp_cover_logs', 0, 12.6, {
      yaw: 4,
    });
    this.put('decor_lantern', -4.6, -4.4, {
      batch: false,
    });
    this.put('decor_lantern', 4.6, -4.4, {
      batch: false,
    });
    this.put('decor_lantern', -3, 14.6, {
      batch: false,
    });
    this.put('decor_lantern', 3, 14.6, {
      batch: false,
    });
    const wallRadius = 19;
    for (let i = 0; i < 34; i++) {
      const angle = (i / 34) * TAU,
        x = Math.sin(angle) * wallRadius,
        z = Math.cos(angle) * wallRadius,
        yaw = (angle * 180) / Math.PI;
      if (Math.abs(((yaw + 180) % 360) - 180) < 14 || Math.abs(yaw - 104) < 11) continue;
      this.put('wall_straight', x, z, {
        yaw: yaw,
        scale: 1,
      });
      this._mark(x, z, 2);
    }
    this.put('gate_arch', 0, wallRadius, {
      yaw: 180,
      solid: false,
      scale: 1.25,
    });
    for (const side of [-1, 1]) {
      this.solids.add({
        kind: 'cyl',
        x: side * 3.6,
        z: wallRadius,
        r: 0.8,
        y0: 0,
        y1: 8,
        surf: 'wood',
        walk: false,
      });
    }
    this.put('watchtower', -14, 17.5, {
      yaw: 150,
    });
    const wagon = this.put('wagon', 2.2, 25.5, {
      yaw: 172,
      batch: false,
    });
    this.put('pack_mule', 1.9, 29.9, {
      yaw: 176,
      batch: false,
    });
    this.wagon = {
      e: wagon,
      x: 2.2,
      z: 25.5,
      at: {
        x: -0.6,
        z: 24.5,
      },
    };
    this.put('decor_signpost', -3.4, 22.5, {
      yaw: 30,
    });
    this.targets = [];
    for (const [x, z] of [
      [36, -15],
      [40, -9],
      [41, -2],
      [32, -18],
      [27, -17],
    ]) {
      const target = this.put('op_target', x, z, {
        yaw: (Math.atan2(22 - x, -6 - z) * 180) / Math.PI,
        batch: false,
      });
      this.targets.push(target);
    }
    this.put('fp_cover_logs', 24.5, -4.5, {
      yaw: 100,
    });
    this.put('fence_a', 23, 0.5, {
      yaw: 20,
    });
    this.put('fence_b', 25, 1.2, {
      yaw: 14,
    });
    this._forest(seed, 'woods', 1);
    this._litter(seed, 'woods');
    this._finish(seed, 'woods');
    this.spawn = {
      x: 0,
      z: 5,
      yaw: 0,
    };
    return this;
  }
  buildMission(mission) {
    this.clear();
    this.kind = 'mission';
    this.zone = mission.zone;
    const zoneDef = ZONES[mission.zone],
      seed = mission.seed >>> 0,
      rand = mulberry32(seed),
      polar = (angle, dist) => ({
        x: Math.sin(angle) * dist,
        z: Math.cos(angle) * dist,
      }),
      dropAngle = rand() * TAU,
      sites = [],
      addSite = (kind, angle, dist, radius, extra = {}) => {
        const pos = polar(angle, dist),
          site = {
            id: kind + '_' + sites.length,
            kind: kind,
            x: pos.x,
            z: pos.z,
            r: radius,
            a: angle,
            ...extra,
          };
        sites.push(site);
        return site;
      },
      drop = addSite('drop', dropAngle, 80, 11),
      goalAngle = dropAngle + Math.PI + (rand() - 0.5) * 0.9,
      goals = [];
    if (mission.type === 'purge') {
      const nestCount = JOBS.purge.nests,
        side = rand() < 0.5 ? 1 : -1;
      for (let i = 0; i < nestCount; i++) {
        goals.push(addSite('nest', dropAngle + side * (0.5 + i * 0.5) * Math.PI + (rand() - 0.5) * 0.3, 44 + rand() * 30, 12));
      }
    } else {
      if (mission.type === 'rescue') {
        goals.push(addSite('cage', goalAngle, 56 + rand() * 14, 14));
      } else {
        if (mission.type === 'boss') {
          goals.push(addSite('arena', goalAngle, 52 + rand() * 8, 25));
        } else {
          goals.push(addSite('den', goalAngle, 60 + rand() * 12, 16));
        }
      }
    }
    const extras = ['shrine', 'cache', 'ruins', 'cache'];
    for (const kind of extras) {
      for (let attempt = 0; attempt < 40; attempt++) {
        const angle = rand() * TAU,
          dist = 18 + rand() * 64,
          pos = polar(angle, dist),
          radius = kind === 'ruins' ? 10 : 8;
        if (sites.every((other) => Math.hypot(other.x - pos.x, other.z - pos.z) > other.r + radius + 20)) {
          addSite(kind, angle, dist, radius);
          break;
        }
      }
    }
    let paths = [],
      addPath = (from, to, width = 2.3) => {
        const midX = (from.x + to.x) / 2 + (rand() - 0.5) * 22,
          midZ = (from.z + to.z) / 2 + (rand() - 0.5) * 22,
          pull = clamp((PLAY_RADIUS * 0.8) / Math.max(1, Math.hypot(midX, midZ)), 0, 1);
        paths.push([from.x, from.z, midX * pull, midZ * pull, width], [midX * pull, midZ * pull, to.x, to.z, width]);
      },
      current = drop,
      pending = [...goals];
    for (; pending.length; ) {
      pending.sort(
        (siteA, siteB) => Math.hypot(siteA.x - current.x, siteA.z - current.z) - Math.hypot(siteB.x - current.x, siteB.z - current.z),
      );
      const next = pending.shift();
      addPath(current, next);
      current = next;
    }
    for (const site of sites) {
      if (!goals.includes(site) && site !== drop) {
        const nearest = [drop, ...goals].sort(
          (siteA, siteB) => Math.hypot(siteA.x - site.x, siteA.z - site.z) - Math.hypot(siteB.x - site.x, siteB.z - site.z),
        )[0];
        addPath(nearest, site, 1.7);
      }
    }
    this.sites = sites;
    this.paths = paths;
    const terrain = this.terrain;
    terrain.shape({
      seed: seed,
      rough: mission.zone === 'marsh' ? 0.4 : mission.zone === 'shard' ? 1.25 : 1,
      flatAt: sites,
      paths: paths,
      water: zoneDef.water,
      rim: 16,
    });
    terrain.build();
    for (const site of sites) {
      site.y = terrain.heightAt(site.x, site.z);
    }
    this._ground(seed, mission.zone);
    for (const site of sites) {
      this._dress(site, rand, mission);
    }
    this._forest(seed, mission.zone, zoneDef.trees);
    this._rocks(seed, mission.zone);
    this._litter(seed, mission.zone);
    this._finish(seed, mission.zone);
    const spawnYaw = (Math.atan2(-drop.x, -drop.z) * 180) / Math.PI;
    this.spawn = {
      x: drop.x,
      z: drop.z,
      yaw: spawnYaw,
    };
    this.drop = drop;
    this.goals = goals;
    return this;
  }
  _ground(seed, zone) {
    const terrain = this.terrain,
      rand = mulberry32(seed + 77),
      kinds = ZONE_GROUND_KINDS[zone] || ZONE_GROUND_KINDS.woods,
      size = 14,
      values = new Float32Array(size * size);
    for (let i = 0; i < values.length; i++) {
      values[i] = rand();
    }
    const sampleNoise = (x, z) => {
      const gx = ((x + HALF) / (HALF * 2)) * (size - 1),
        gz = ((z + HALF) / (HALF * 2)) * (size - 1),
        ix = Math.min(size - 2, Math.floor(gx)),
        iz = Math.min(size - 2, Math.floor(gz)),
        fx = gx - ix,
        fz = gz - iz;
      return lerp(
        lerp(values[iz * size + ix], values[iz * size + ix + 1], fx),
        lerp(values[(iz + 1) * size + ix], values[(iz + 1) * size + ix + 1], fx),
        fz,
      );
    };
    for (let row = 0; row < GRID; row++) {
      for (let col = 0; col < GRID; col++) {
        let x = (col + 0.5) * TILE - HALF,
          z = (row + 0.5) * TILE - HALF,
          value = sampleNoise(x, z),
          kind = value < 0.52 ? kinds[0] : value < 0.74 ? kinds[1] : kinds[2];
        if (terrain.slopeAt(x, z) > 0.62) {
          kind = 'stone';
        }
        for (const path of this.paths) {
          if (distToSegment(x, z, path[0], path[1], path[2], path[3]) < path[4] * 0.62) {
            kind = 'sand';
            break;
          }
        }
        terrain.kind[row * GRID + col] = kind;
        terrain.shade[row * GRID + col] = 1;
      }
    }
  }
  _dress(site, rand, mission) {
    const terrain = this.terrain,
      faceYaw = (Math.atan2(-site.x, -site.z) * 180) / Math.PI,
      ring = (count, minDist, maxDist, place) => {
        for (let i = 0; i < count; i++) {
          const angle = ((i + rand() * 0.7) / count) * TAU,
            dist = lerp(minDist, maxDist, rand());
          place(site.x + Math.sin(angle) * dist, site.z + Math.cos(angle) * dist, (angle * 180) / Math.PI, i);
        }
      };
    site.at = {};
    this._mark(site.x, site.z, Math.min(site.r, 6));
    if (site.kind === 'drop') {
      terrain.setKind(site.x, site.z, site.r * 0.9, 'dirt');
      const back = ((faceYaw + 180) * Math.PI) / 180,
        wagonX = site.x + Math.sin(back) * 5,
        wagonZ = site.z + Math.cos(back) * 5;
      site.at.wagon = this.put('wagon', wagonX, wagonZ, {
        yaw: faceYaw + 100,
        batch: false,
      });
      this.put('pack_mule', wagonX + Math.sin(back + 1.5) * 4.2, wagonZ + Math.cos(back + 1.5) * 4.2, {
        yaw: faceYaw + 100,
        batch: false,
      });
      const beaconX = site.x + Math.sin(back + 1) * 6.5,
        beaconZ = site.z + Math.cos(back + 1) * 6.5;
      site.at.beacon = this.put('fp_beacon', beaconX, beaconZ, {
        yaw: faceYaw,
        batch: false,
      });
      site.at.beaconPos = {
        x: beaconX,
        z: beaconZ,
      };
      this.put('decor_campfire', site.x + Math.sin(back - 1.1) * 4, site.z + Math.cos(back - 1.1) * 4, {
        batch: false,
      });
      this.put('fp_crate', site.x + Math.sin(back - 0.5) * 7, site.z + Math.cos(back - 0.5) * 7, {
        yaw: rand() * 90,
        batch: false,
      });
      this.put('fp_crate_ammo', site.x + Math.sin(back - 0.7) * 6.2, site.z + Math.cos(back - 0.7) * 6.2, {
        yaw: rand() * 90,
      });
      ring(3, 8, 10.5, (x, z, yaw) =>
        this.put(rand() < 0.5 ? 'fp_cover_logs' : 'fp_cover_stone', x, z, {
          yaw: yaw + 90,
        }),
      );
    } else if (site.kind === 'den' || site.kind === 'arena') {
      terrain.setKind(site.x, site.z, site.r * 0.85, 'dirt');
      const back = ((faceYaw + 180) * Math.PI) / 180,
        denX = site.x + Math.sin(back) * site.r * 0.55,
        denZ = site.z + Math.cos(back) * site.r * 0.55;
      site.at.den = this.put('fp_den', denX, denZ, {
        yaw: faceYaw,
      });
      site.at.mouth = {
        x: denX + Math.sin((faceYaw * Math.PI) / 180) * 3.2,
        z: denZ + Math.cos((faceYaw * Math.PI) / 180) * 3.2,
      };
      ring(site.kind === 'arena' ? 6 : 4, site.r * 0.45, site.r * 0.8, (x, z, yaw, i) => {
        if (Math.hypot(x - denX, z - denZ) > 5) {
          this.put(['fp_cover_stone', 'fp_cover_logs', 'rock_a', 'rock_b'][i % 4], x, z, {
            yaw: yaw + 90,
            scale: i % 4 > 1 ? 1.4 : 1,
          });
        }
      });
      ring(3, site.r * 0.3, site.r * 0.7, (x, z) => {
        if (Math.hypot(x - denX, z - denZ) > 5) {
          site.at['boom' + x.toFixed(0)] = this._boom(x, z);
        }
      });
    } else {
      if (site.kind === 'nest') {
        terrain.setKind(site.x, site.z, site.r * 0.8, mission.zone === 'shard' ? 'stone' : 'dirt');
        site.at.pos = {
          x: site.x,
          z: site.z,
        };
        ring(5, site.r * 0.5, site.r * 0.85, (x, z, yaw, i) =>
          this.put(['rock_crystal', 'fp_cover_stone', 'rock_b', 'fp_cover_logs', 'rock_a'][i % 5], x, z, {
            yaw: yaw + 90,
            scale: i % 5 === 0 ? 1.5 : 1.15,
          }),
        );
        ring(2, site.r * 0.4, site.r * 0.6, (x, z) => this._boom(x, z));
      } else {
        if (site.kind === 'cage') {
          terrain.setKind(site.x, site.z, site.r * 0.85, 'dirt');
          site.at.cage = this.put('fp_cage', site.x, site.z, {
            yaw: faceYaw,
            batch: false,
          });
          this.put('decor_campfire', site.x + 4.5, site.z + 3, {
            batch: false,
          });
          ring(3, 6, 9, (x, z, yaw) =>
            this.put('camp_tent', x, z, {
              yaw: yaw + 180,
            }),
          );
          ring(4, site.r * 0.6, site.r * 0.9, (x, z, yaw, i) =>
            this.put(i % 2 ? 'fp_cover_logs' : 'barricade', x, z, {
              yaw: yaw + 90,
            }),
          );
          ring(2, 5, 8, (x, z) => this._boom(x, z));
        } else {
          if (site.kind === 'shrine') {
            terrain.setKind(site.x, site.z, site.r * 0.9, 'grass');
            site.at.shrine = this.put('fp_shrine', site.x, site.z, {
              yaw: faceYaw,
              batch: false,
            });
            ring(5, 4.5, 6.5, (x, z, yaw) =>
              this.put('ruin_pillar', x, z, {
                yaw: yaw,
                scale: 0.8 + rand() * 0.5,
              }),
            );
          } else {
            if (site.kind === 'cache') {
              terrain.setKind(site.x, site.z, site.r * 0.8, 'dirt');
              site.at.chest = this.put('fp_chest', site.x, site.z, {
                yaw: faceYaw,
                batch: false,
              });
              this.put('camp_tent', site.x + 4, site.z - 3, {
                yaw: faceYaw + 140,
              });
              ring(3, 4, 6.5, (x, z, yaw, i) =>
                this.put(i === 0 ? 'fp_crate' : i === 1 ? 'fp_barrel' : 'log', x, z, {
                  yaw: yaw,
                  batch: i !== 0,
                }),
              );
            } else {
              if (site.kind === 'ruins') {
                terrain.setKind(site.x, site.z, site.r * 0.9, 'stone');
                site.at.ammo = this.put('fp_crate_ammo', site.x, site.z, {
                  yaw: faceYaw,
                });
                ring(6, 4, site.r * 0.85, (x, z, yaw, i) =>
                  this.put(i % 3 === 0 ? 'ruin_pillar' : 'ruin_wall', x, z, {
                    yaw: yaw + (i % 2 ? 90 : 0),
                    scale: 1 + rand() * 0.3,
                  }),
                );
                ring(2, 3, 6, (x, z, yaw) =>
                  this.put('fp_cover_stone', x, z, {
                    yaw: yaw,
                  }),
                );
              }
            }
          }
        }
      }
    }
  }
  _boom(x, z) {
    const barrel = this.put('fp_barrel_boom', x, z, {
      batch: false,
      yaw: Math.random() * 360,
    });
    (this.booms || (this.booms = [])).push(barrel);
    return barrel;
  }
  _forest(seed, zone, density) {
    const rand = mulberry32(seed + 5),
      terrain = this.terrain,
      weights = ZONE_TREES[zone] || ZONE_TREES.woods,
      engine = this.engine,
      pool = weights.flatMap(([model, weight]) => new Array(weight).fill(model)).filter((model) => engine.hasModel(model));
    if (!pool.length) {
      return;
    }
    const cell = 6.4,
      span = Math.ceil(HALF / cell);
    for (let gx = -span; gx <= span; gx++) {
      for (let gz = -span; gz <= span; gz++) {
        const treeX = (gx + 0.15 + rand() * 0.7) * cell,
          treeZ = (gz + 0.15 + rand() * 0.7) * cell,
          roll = rand(),
          yawRoll = rand(),
          sizeRoll = rand(),
          pickRoll = rand(),
          dist = Math.hypot(treeX, treeZ);
        if (dist > HALF - 4) continue;
        const patch = 0.5 + 0.5 * Math.sin(treeX * 0.045 + seed) * Math.cos(treeZ * 0.052 + seed * 0.7),
          chance = dist > PLAY_RADIUS - 4 ? 0.8 : (0.34 + 0.4 * patch) * density;
        if (
          roll > chance ||
          !this.open(treeX, treeZ, 2.6) ||
          terrain.isWater(treeX, treeZ) ||
          this._taken(treeX, treeZ) ||
          terrain.slopeAt(treeX, treeZ) > 0.75
        )
          continue;
        const far = dist > PLAY_RADIUS + 6 && engine.hasModel('tree_far_a'),
          model = far ? ['tree_far_a', 'tree_far_b', 'tree_far_c'][Math.floor(pickRoll * 3)] : pool[Math.floor(pickRoll * pool.length)];
        this.put(model, treeX, treeZ, {
          yaw: yawRoll * 360,
          scale: (far ? 1.15 : 0.95) + sizeRoll * 0.5,
          tall: 0.94 + sizeRoll * 0.16,
          shadows: !far,
          solid: dist < PLAY_RADIUS + 4,
        });
        const tile = terrain.tileOf(treeX, treeZ);
        for (let dj = -1; dj <= 1; dj++) {
          for (let di = -1; di <= 1; di++) {
            const idx = (tile.j + dj) * GRID + tile.i + di;
            if (idx >= 0 && idx < GRID * GRID) {
              terrain.shade[idx] = Math.min(terrain.shade[idx], di === 0 && dj === 0 ? 0.84 : 0.92);
            }
          }
        }
      }
    }
  }
  _rocks(seed, zone) {
    const rand = mulberry32(seed + 9),
      terrain = this.terrain,
      engine = this.engine,
      models = (
        zone === 'shard'
          ? ['rock_a', 'rock_b', 'rock_crystal', 'rock_crystal', 'stump']
          : zone === 'marsh'
            ? ['rock_a', 'log', 'stump', 'log', 'rock_b']
            : ['rock_a', 'rock_b', 'log', 'stump', 'rock_ore']
      ).filter((model) => engine.hasModel(model));
    if (models.length) {
      for (let i = 0; i < 150; i++) {
        const angle = rand() * TAU,
          dist = Math.sqrt(rand()) * (PLAY_RADIUS - 3),
          x = Math.sin(angle) * dist,
          z = Math.cos(angle) * dist;
        if (!this.open(x, z, 1.5) || terrain.isWater(x, z) || this._taken(x, z)) continue;
        const model = models[Math.floor(rand() * models.length)],
          big = model.startsWith('rock') && rand() < 0.35;
        this.put(model, x, z, {
          yaw: rand() * 360,
          scale: big ? 1.7 + rand() * 1.1 : 0.9 + rand() * 0.5,
        });
        this._mark(x, z, big ? 2 : 1);
      }
    }
  }
  _litter(seed, zone) {
    const rand = mulberry32(seed + 13),
      terrain = this.terrain,
      engine = this.engine,
      seasonLitter = (engine.seasons && engine.seasons.def.litter) || {},
      zoneLitter =
        zone === 'marsh'
          ? [
              ['reeds', 0.5],
              ['mushrooms', 0.03],
            ]
          : zone === 'woods'
            ? [
                ['mushrooms', 0.02],
                ['bush_a', 0.012],
                ['bush_berry', 8e-3],
              ]
            : [['bush_a', 6e-3]];
    for (let row = 2; row < GRID - 2; row++) {
      for (let col = 2; col < GRID - 2; col++) {
        const spotX = (col + rand()) * TILE - HALF,
          spotZ = (row + rand()) * TILE - HALF,
          roll = rand(),
          yawRoll = rand();
        if (Math.hypot(spotX, spotZ) > PLAY_RADIUS + 8) continue;
        const kind = terrain.kind[row * GRID + col];
        if (terrain.water[row * GRID + col]) {
          if (zone === 'marsh' && roll < 0.05 && engine.hasModel('lilypad')) {
            const lily = this.put('lilypad', spotX, spotZ, {
              yaw: yawRoll * 360,
              solid: false,
              shadows: false,
              ground: false,
              y: 0.05,
            });
            engine.aliveOf(lily, this.anim);
          }
          continue;
        }
        if (
          zone === 'marsh' &&
          roll < 0.5 &&
          (terrain.water[row * GRID + col + 1] ||
            terrain.water[row * GRID + col - 1] ||
            terrain.water[(row + 1) * GRID + col] ||
            terrain.water[(row - 1) * GRID + col]) &&
          engine.hasModel('reeds')
        ) {
          this.put('reeds', spotX, spotZ, {
            yaw: yawRoll * 360,
            solid: false,
            shadows: false,
            scale: 1.1 + rand() * 0.6,
          });
          continue;
        }
        let choices = [...(seasonLitter[kind] || []), ...zoneLitter.filter(([model]) => model !== 'reeds')],
          acc = 0;
        for (const [model, chance] of choices) {
          acc += chance * 1.5;
          if (roll < acc) {
            if (engine.hasModel(model) && (!model.startsWith('bush') || (this.open(spotX, spotZ, 1) && !this._taken(spotX, spotZ)))) {
              this.put(model, spotX, spotZ, {
                yaw: yawRoll * 360,
                solid: false,
                shadows: model.startsWith('bush'),
                scale: model.startsWith('bush') ? 1.2 + rand() * 0.6 : 0.9 + rand() * 0.5,
              });
            }
            break;
          }
        }
      }
    }
  }
  _finish(seed, zone) {
    const engine = this.engine,
      zoneDef = ZONES[zone];
    this.terrain.paint(seed);
    this.terrain.far({
      clearAt: null,
    });
    engine.fogNear = zoneDef.fog[0];
    engine.fogFar = zoneDef.fog[1];
    this.bounds = PLAY_RADIUS;
  }
}
function meshLocalAabb(entity) {
  if (!entity.render || !entity.render.meshInstances.length) {
    return null;
  }
  let box = new pc.BoundingBox(),
    first = true;
  for (const meshInstance of entity.render.meshInstances) {
    if (first) {
      box.copy(meshInstance.mesh.aabb);
      first = false;
    } else {
      box.add(meshInstance.mesh.aabb);
    }
  }
  return box;
}
function placeholderAabb(model) {
  const size = PROP_PLACEHOLDERS[model];
  return size ? new pc.BoundingBox(new pc.Vec3(0, size[1] / 2, 0), new pc.Vec3(size[0] / 2, size[1] / 2, size[2] / 2)) : null;
}
export { Level };
