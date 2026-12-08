import { pc, ent, walkTree } from '../world/engine.js';
import { GRID, TILE, HALF } from './terrain.js';
import { ballisticVelocity } from './shots.js';
import { clamp, lerp } from '../core/util.js';
import { MOBS, HIT_ZONES } from './config.js';
import { rayVsSphere, rayVsOrientedBox } from './solids.js';
import { MobBaker } from './bake.js';
var DEG2RAD3 = Math.PI / 180;
var TAU2 = Math.PI * 2;
// fastest a mob can be knocked back (m/s); a ten-pellet shotgun blast used to reach ~80
var KNOCK_MAX = 12;
var LEG_PHASE = {
  fl: 0,
  br: 0.08,
  fr: 0.5,
  bl: 0.58,
  ml: 0.3,
  mr: 0.8,
};
var _tmpVec = new pc.Vec3();
var OZt = new pc.Mat4();
var nextMobId = 1;
class Mobs {
  constructor(engine, level, fx, shots) {
    this.engine = engine;
    this.level = level;
    this.fx = fx;
    this.shots = shots;
    this.list = [];
    this.actors = [];
    this.root = ent('mobs');
    engine.app.root.addChild(this.root);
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
    };
    this.flow = null;
    this.flowT = 0;
    this.noise = null;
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
    this.baker = new MobBaker(engine);
  }
  _flashMat(color) {
    if (this._flashMats[color]) {
      return this._flashMats[color];
    }
    const mat = new pc.StandardMaterial();
    mat.useLighting = false;
    mat.useFog = false;
    mat.diffuse = new pc.Color(0, 0, 0);
    mat.emissive = new pc.Color().fromString(color);
    mat.emissiveIntensity = 1.6;
    mat.blendType = pc.BLEND_ADDITIVE;
    mat.depthWrite = false;
    mat.opacity = 0.85;
    mat.update();
    return (this._flashMats[color] = mat);
  }
  clear() {
    for (const mob of this.list) {
      mob.alive = false;
      mob.e.destroy();
    }
    this.list.length = 0;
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
  spawn(type, x, z, opts = {}) {
    const def = MOBS[type];
    if (!def) {
      return null;
    }
    const engine = this.engine,
      scale = (opts.alpha ? 1.28 : 1) * (opts.scale || 0.96 + Math.random() * 0.1),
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
        alive: true,
        maxHp: Math.round(def.hp * this.scale.hp * (opts.alpha ? 2.4 : 1) * (opts.hpK || 1)),
        hp: 0,
        state: opts.alert ? 'chase' : 'idle',
        t: 0,
        target: null,
        retarget: 0,
        cool: def.attacks.map((attack) => (attack.kind === 'summon' ? attack.cool * 0.5 : Math.random() * 1.2)),
        atk: null,
        atkI: -1,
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
        flinch: 0,
        flinchV: 0,
        roll: 0,
        air: 0,
        bristle: 0,
        flashT: 0,
        slowT: 0,
        burnT: 0,
        burnDmg: 0,
        stunT: 0,
        spawnT: opts.from ? 0.7 : 0.25,
        blinkT: 3 + Math.random() * 4,
        orbit: Math.random() < 0.5 ? 1 : -1,
        spin: [],
        glow: [],
        colors: baked ? baked.colors.slice() : [],
        glowCols: baked ? baked.glowCols.slice() : [],
        baked: !!baked,
        lastHurtBy: null,
        r: def.r * scale,
      };
    mob.hp = mob.maxHp;
    mob.parts = this._parts(mob);
    this._flashes(mob);
    entity.setPosition(x, y, z);
    entity.setEulerAngles(0, mob.yaw, 0);
    if (mob.spawnT > 0) {
      model.setLocalScale(scale * 0.2, scale * 0.2, scale * 0.2);
    }
    this.list.push(mob);
    return mob;
  }
  _parts(mob) {
    const parts = {
        legs: [],
        arms: [],
        weak: [],
        armor: [],
        head: null,
        jaw: null,
        tail: null,
        quills: null,
        muzzle: null,
        headZone: null,
      },
      scale = mob.sc,
      seenMats = /* @__PURE__ */ new Set(),
      makeZone = (node, key) => {
        if (!node.render || !node.render.meshInstances.length) {
          return null;
        }
        let box = new pc.BoundingBox(),
          first = true;
        for (const meshInst of node.render.meshInstances) {
          if (first) {
            box.copy(meshInst.mesh.aabb);
            first = false;
          } else {
            box.add(meshInst.mesh.aabb);
          }
        }
        const half = box.halfExtents,
          maxHalf = Math.max(half.x, half.y, half.z),
          radius = (key === 'head' ? (half.x + half.y + half.z) / 3 : (half.x + half.y + half.z - maxHalf) / 2) * 1.15 * scale;
        return {
          n: node,
          key: key,
          c: box.center.clone(),
          r: Math.max(0.12, radius),
          alive: true,
          hp: 0,
        };
      };
    walkTree(mob.model, (node) => {
      const nodeName = node.name || '';
      if (node.render && !mob.baked) {
        for (const meshInst of node.render.meshInstances) {
          const mat = meshInst.material;
          if (!mat || seenMats.has(mat)) continue;
          seenMats.add(mat);
          const diffuse = mat.diffuse,
            glowing = mat.emissiveIntensity > 0.2 && mat.emissive.r + mat.emissive.g + mat.emissive.b > 0.3,
            col = glowing ? mat.emissive : diffuse;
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
        parts.headZone = makeZone(node, 'head');
      } else if (nodeName === 'jaw') {
        parts.jaw = node;
        parts.jawRest = node.getLocalEulerAngles().clone();
      } else if (nodeName.startsWith('leg_')) {
        parts.legs.push({
          n: node,
          off: LEG_PHASE[nodeName.slice(4, 6)] ?? 0,
          rest: node.getLocalEulerAngles().clone(),
          len: Math.max(0.25, node.getLocalPosition().y),
        });
      } else if (nodeName.startsWith('arm_')) {
        parts.arms.push({
          n: node,
          side: nodeName.endsWith('_l') ? 1 : -1,
          rest: node.getLocalEulerAngles().clone(),
        });
      } else if (nodeName.startsWith('sway_tail')) {
        parts.tail = node;
        parts.tailRest = node.getLocalEulerAngles().clone();
      } else if (nodeName.startsWith('sway_quills')) {
        parts.quills = node;
      } else if (nodeName.startsWith('weak_')) {
        const weakZone = makeZone(node, nodeName.slice(5));
        if (weakZone) {
          parts.weak.push(weakZone);
        }
      } else if (nodeName.startsWith('armor_')) {
        const plate = makeZone(node, nodeName.slice(6));
        if (plate) {
          plate.hp = plate.max = Math.max(20, mob.maxHp * HIT_ZONES.armorHp);
          parts.armor.push(plate);
        }
      } else {
        if (nodeName === 'muzzle') {
          parts.muzzle = node;
        }
      }
      if (nodeName.startsWith('glow_') && !mob.baked) {
        this.engine.glowOf(node, mob.glow);
      } else {
        if (nodeName.startsWith('spinZ_')) {
          mob.spin.push({
            n: node,
            ax: 1,
          });
        }
      }
    });
    if (!mob.colors.length) {
      mob.colors = ['#5b5a62', '#37363c'];
    }
    return parts;
  }
  _flashes(mob) {
    mob.flashMis = [];
    const mat = this._flashMat('#fff3c4'),
      nodes = [];
    walkTree(mob.model, (node) => {
      if (node.render && node.render.meshInstances.length) {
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
    }
  }
  _flash(mob, color = '#fff3c4', time = 0.07) {
    const mat = this._flashMat(color);
    for (const meshInst of mob.flashMis) {
      meshInst.material = mat;
      meshInst.visible = true;
    }
    mob.flashT = time;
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
  rayHit(ox, oy, oz, dirX, dirY, dirZ, maxDist, pad = 0, skip = null) {
    let hit = this._hit,
      bestT = maxDist,
      bestMob = null,
      bestZone = 'body',
      bestPart = null;
    for (const mob of this.list) {
      if (!mob.alive || mob === skip || mob.spawnT > 0.4) continue;
      const size = mob.def.size,
        sc = mob.sc,
        cy = mob.y + size[1] * sc * 0.5 + mob.air,
        boundR = Math.max(size[0], size[1], size[2]) * sc * 1.9 + 1.2 + pad;
      if (rayVsSphere(ox, oy, oz, dirX, dirY, dirZ, mob.x, cy, mob.z, boundR, bestT) < 0) continue;
      let yawRad = mob.yaw * DEG2RAD3,
        cos = Math.cos(yawRad),
        sin = -Math.sin(yawRad),
        boxT = rayVsOrientedBox(
          ox,
          oy,
          oz,
          dirX,
          dirY,
          dirZ,
          mob.x,
          cy,
          mob.z,
          size[0] * sc + pad,
          size[1] * sc * 0.5 + pad,
          size[2] * sc + pad,
          cos,
          sin,
          bestT,
        ),
        mobZone = 'body',
        mobPart = null,
        mobT = boxT >= 0 ? boxT : 1 / 0,
        parts = mob.parts,
        testZone = (part, zoneKind) => {
          if (!part.alive) {
            return;
          }
          this.zonePos(mob, part, _tmpVec);
          const sphereT = rayVsSphere(ox, oy, oz, dirX, dirY, dirZ, _tmpVec.x, _tmpVec.y, _tmpVec.z, part.r + pad, bestT);
          if (
            sphereT >= 0 &&
            sphereT < mobT + (zoneKind === 'armor' ? 0.6 : zoneKind === 'weak' ? 0.45 : 0.3) &&
            (zoneKind !== 'head' || mobZone === 'body')
          ) {
            mobT = Math.min(mobT, sphereT);
            mobZone = zoneKind;
            mobPart = part;
          }
        };
      if (parts.headZone) {
        testZone(parts.headZone, 'head');
      }
      for (const weakZone of parts.weak) {
        testZone(weakZone, 'weak');
      }
      for (const plate of parts.armor) {
        testZone(plate, 'armor');
      }
      if (mobT < bestT) {
        bestT = mobT;
        bestMob = mob;
        bestZone = mobZone;
        bestPart = mobPart;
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
    mob.lastHurtBy = opts.owner || null;
    this._flash(mob, zone === 'armor' ? '#9fd0ee' : crit ? '#ffd75a' : '#fff3c4', crit ? 0.1 : 0.06);
    mob.flinchV += (crit ? 9 : 5) * (mob.def.boss ? 0.25 : mob.def.elite ? 0.5 : 1);
    if (opts.knock && !mob.def.boss && !mob.def.still) {
      const knock = opts.knock / (mob.def.elite ? 3 : 1) / Math.max(0.6, mob.r),
        before = Math.hypot(mob.vx, mob.vz);
      mob.vx += (opts.dx || 0) * knock;
      mob.vz += (opts.dz || 0) * knock;
      // knock-back is added per pellet: cap what it can add up to (a charge keeps its speed)
      const after = Math.hypot(mob.vx, mob.vz),
        cap = Math.max(before, KNOCK_MAX);
      if (after > cap) {
        mob.vx *= cap / after;
        mob.vz *= cap / after;
      }
    }
    if (opts.burn) {
      mob.burnT = 3;
      mob.burnDmg = Math.max(mob.burnDmg, opts.burn);
    }
    if (opts.slow) {
      mob.slowT = Math.max(mob.slowT, opts.slow);
    }
    if (opts.stun && !mob.def.boss) {
      mob.stunT = Math.max(mob.stunT, opts.stun);
      if (mob.state !== 'attack') {
        this._set(mob, 'stun');
      }
    }
    if (mob.state === 'idle') {
      this._alert(mob, true);
    }
    const killed = mob.hp <= 0;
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
    };
  }
  _breakArmor(mob, plate) {
    plate.alive = false;
    this.zonePos(mob, plate, _tmpVec);
    plate.n.enabled = false;
    this.fx.burst('plate', _tmpVec.x, _tmpVec.y, _tmpVec.z, 7, 1 + mob.sc * 0.3, {
      colors: mob.glowCols.length && mob.def.zone === 'shard' ? ['#4e4a59', '#2a2831', ...mob.glowCols.slice(0, 1)] : void 0,
    });
    this.fx.burst('spark', _tmpVec.x, _tmpVec.y, _tmpVec.z, 12, 1.4);
    this.fx.shake(0.25);
    mob.flinchV += 12;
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
    for (const mob of this.list) {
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
    const gibSize = mob.def.boss ? 3 : mob.def.elite ? 1.8 : mob.sc * Math.max(0.6, mob.def.size[1]),
      pos = this.centre(mob),
      finish = () => {
        this.fx.gibs(pos.x, pos.y, pos.z, mob.colors, gibSize, mob.glowCols.length ? mob.glowCols : null);
        if (mob.def.boom) {
          this.fx.explode(pos.x, pos.y, pos.z, mob.def.boom[0], mob.glowCols[0] || '#3fe0d0');
          if (this.cb.boom) {
            this.cb.boom(mob, pos.x, pos.y, pos.z, mob.def.boom[0], mob.def.boom[1]);
          }
        }
        if (mob.def.boss) {
          this.fx.explode(pos.x, pos.y, pos.z, 9);
          this.fx.burst('confetti', pos.x, pos.y + 2, pos.z, 40, 1.4);
          this.fx.shake(1);
        }
        mob.e.destroy();
        const index = this.list.indexOf(mob);
        if (index >= 0) {
          this.list.splice(index, 1);
        }
      };
    if (this.cb.kill) {
      this.cb.kill(mob, opts, pos);
    }
    if (mob.def.boss) {
      mob.state = 'dying';
      mob.t = 0;
      mob.dying = 1.3;
      mob.done = finish;
    } else {
      finish();
    }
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
  }
  _dying(mob, dt) {
    mob.t += dt;
    const prog = mob.t / mob.dying;
    mob.model.setLocalPosition((Math.random() - 0.5) * 0.25 * prog, 0, (Math.random() - 0.5) * 0.25 * prog);
    if (Math.random() < dt * 14) {
      const pos = this.centre(mob);
      this.fx.burst(
        'blast',
        pos.x + (Math.random() - 0.5) * mob.r * 2,
        pos.y + (Math.random() - 0.5) * 2,
        pos.z + (Math.random() - 0.5) * mob.r * 2,
        5,
        0.8,
      );
      this._flash(mob, '#ffd75a', 0.05);
      this.fx.shake(0.2);
    }
    if (mob.flashT > 0 && ((mob.flashT -= dt), mob.flashT <= 0)) {
      for (const meshInst of mob.flashMis) {
        meshInst.visible = false;
      }
    }
    if (mob.t >= mob.dying) {
      mob.done();
    }
  }
  _set(mob, state) {
    mob.state = state;
    mob.t = 0;
  }
  _alert(mob, fromHit) {
    if (mob.state === 'idle' && (this._set(mob, 'alert'), (mob.jawA = 1), this.cb.sfx && this.cb.sfx('alert', mob), !mob._woke)) {
      mob._woke = true;
      for (const other of this.list) {
        if (other !== mob && other.alive && other.state === 'idle' && (other.x - mob.x) ** 2 + (other.z - mob.z) ** 2 < 324) {
          other._woke = true;
          this._alert(other, false);
        }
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
    if (mob.spawnT > 0) {
      mob.spawnT -= dt;
      const grow = clamp(1 - mob.spawnT / 0.5, 0.2, 1);
      mob.model.setLocalScale(mob.sc * grow, mob.sc * grow, mob.sc * grow);
      if (mob.spawnT <= 0) {
        mob.model.setLocalScale(mob.sc, mob.sc, mob.sc);
        this.fx.burst('dust', mob.x, mob.y + 0.2, mob.z, 8, 1 + mob.r * 0.5);
      }
      return;
    }
    let speed = 0,
      moveX = 0,
      moveZ = 0,
      face = null,
      way = this._way || (this._way = [0, 0]);
    switch (mob.state) {
      case 'idle': {
        mob.wanderT -= dt;
        if (mob.wanderT <= 0) {
          mob.wanderT = 3 + Math.random() * 5;
          const ang = Math.random() * TAU2,
            rad = Math.random() * mob.home.r;
          mob.wx = mob.home.x + Math.sin(ang) * rad;
          mob.wz = mob.home.z + Math.cos(ang) * rad;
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
        face = [dirX, dirZ];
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
              if ((atk.always || mob.hp < mob.maxHp * 0.8) && this.alive < (this.maxAlive || 16)) {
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
          this._windup(mob, atkIdx, tx, tz);
          break;
        }
        if (def.still) {
          face = [dirX, dirZ];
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
          } else {
            if (dist > def.keep * 1.25) {
              moveX = way[0];
              moveZ = way[1];
            } else {
              moveX = -dirZ * mob.orbit;
              moveZ = dirX * mob.orbit;
              speed *= 0.55;
              if (Math.random() < dt * 0.4) {
                mob.orbit = -mob.orbit;
              }
            }
          }
          face = [dirX, dirZ];
        } else if (def.circle && dist < def.circle * 1.4 && mob.cool[0] > 0.25) {
          const bias = clamp((dist - def.circle) / def.circle, -0.6, 0.6);
          moveX = -dirZ * mob.orbit + dirX * bias;
          moveZ = dirX * mob.orbit + dirZ * bias;
          speed *= 0.85;
          if (Math.random() < dt * 0.3) {
            mob.orbit = -mob.orbit;
          }
          face = [dirX, dirZ];
        } else if (def.strafe && dist < 12) {
          moveX = way[0] * 0.75 - dirZ * mob.orbit * 0.6;
          moveZ = way[1] * 0.75 + dirX * mob.orbit * 0.6;
          if (Math.random() < dt * 0.5) {
            mob.orbit = -mob.orbit;
          }
          face = [dirX, dirZ];
        } else {
          const stopDist = mob.r + (target.radius || 0.4) + 0.5;
          if (dist > stopDist) {
            moveX = way[0];
            moveZ = way[1];
          } else {
            face = [dirX, dirZ];
          }
          if (def.jitter) {
            const jitter = Math.sin(this.time * 5 + mob.id * 1.7) * def.jitter * 0.4;
            moveX += -dirZ * jitter;
            moveZ += dirX * jitter;
          }
        }
        if (def.blink) {
          mob.blinkT -= dt;
          if (mob.blinkT <= 0 && dist > def.blink[0] && dist < 24) {
            mob.blinkT = def.blink[1] * (0.6 + Math.random() * 0.8);
            this._blink(mob, target);
          }
        }
        if (mob.def.pack && dist > 70) {
          speed *= 1.5;
        }
        break;
      }
      case 'windup': {
        const atk = mob.atk;
        if (mob.t < atk.windup * 0.72 || atk.kind === 'bite') {
          mob.aimX = tx + (target && target.vel ? target.vel.x * (atk.kind === 'mortar' || atk.kind === 'leap' ? 0.5 : 0) : 0);
          mob.aimZ = tz + (target && target.vel ? target.vel.z * (atk.kind === 'mortar' || atk.kind === 'leap' ? 0.5 : 0) : 0);
          mob.aimY = ty;
        }
        const aimDx = mob.aimX - mob.x,
          aimDz = mob.aimZ - mob.z,
          aimDist = Math.hypot(aimDx, aimDz) || 1;
        face = [aimDx / aimDist, aimDz / aimDist];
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
          face = [mob.dirX, mob.dirZ];
          if (Math.random() < dt * 30) {
            this.fx.burst('dust', mob.x - mob.dirX * mob.r, mob.y + 0.15, mob.z - mob.dirZ * mob.r, 2, 1.2);
          }
          if (!mob.hitDone) {
            for (const actor of this.actors) {
              if (
                actor.alive &&
                Math.hypot(actor.pos.x - mob.x, actor.pos.z - mob.z) < mob.r + actor.radius + 0.35 &&
                Math.abs(actor.pos.y - mob.y) < def.size[1] * mob.sc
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
          mob.x = lerp(mob.fromX, mob.aimX, prog);
          mob.z = lerp(mob.fromZ, mob.aimZ, prog);
          mob.air = 4 * 3.2 * prog * (1 - prog);
          face = [mob.dirX, mob.dirZ];
          if (prog >= 1) {
            mob.air = 0;
            this._shock(mob, atk.radius, atk.dmg, false);
            this._set(mob, 'recover');
          }
        } else {
          if (atk.kind === 'seq') {
            face = [dirX, dirZ];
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
        }
        break;
      }
      case 'recover':
        if (mob.t > (mob.atk && mob.atk.rest !== void 0 ? mob.atk.rest : 0.35)) {
          this._set(mob, 'chase');
        }
        break;
    }
    if (mob.slowT > 0) {
      speed *= 0.6;
    }
    if (def.still) {
      speed = 0;
    }
    const moveSpeed = mob.state === 'attack' && mob.atk && mob.atk.kind === 'leap' ? 0 : speed,
      moveLen = Math.hypot(moveX, moveZ);
    if (moveLen > 1e-3) {
      moveX /= moveLen;
      moveZ /= moveLen;
    }
    let sepX = 0,
      sepZ = 0;
    if (moveSpeed > 0 && mob.state !== 'attack') {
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
    const accel = mob.state === 'attack' ? 80 : 26,
      wantVx = (moveX + sepX * 1.6) * moveSpeed,
      wantVz = (moveZ + sepZ * 1.6) * moveSpeed,
      blend = Math.min(1, (accel * dt) / Math.max(1, def.speed));
    mob.vx += (wantVx - mob.vx) * blend;
    mob.vz += (wantVz - mob.vz) * blend;
    if (!(mob.state === 'attack' && mob.atk && mob.atk.kind === 'leap')) {
      const hitOut = this._hitOut || (this._hitOut = {}),
        pos =
          this._pos ||
          (this._pos = {
            x: 0,
            z: 0,
          }),
        // sub-steps of at most 0.3 m so fast mobs (charges, knock-back) cannot pass through cover
        subSteps = Math.max(1, Math.ceil((Math.hypot(mob.vx, mob.vz) * dt) / 0.3));
      let hit = false;
      pos.x = mob.x;
      pos.z = mob.z;
      for (let i = 0; i < subSteps; i++) {
        pos.x += (mob.vx * dt) / subSteps;
        pos.z += (mob.vz * dt) / subSteps;
        if (level.solids.resolve(pos, mob.r * 0.8, mob.y, def.size[1] * mob.sc, 0.5, hitOut)) {
          hit = true;
        }
      }
      mob.x = pos.x;
      mob.z = pos.z;
      if (hit) {
        if (
          mob.state === 'attack' &&
          mob.atk &&
          mob.atk.kind === 'charge' &&
          mob.vx * hitOut.nx + mob.vz * hitOut.nz < -mob.atk.speed * 0.45
        ) {
          mob.stunT = mob.atk.stun || 1.2;
          this._set(mob, 'stun');
          mob.vx = hitOut.nx * 3;
          mob.vz = hitOut.nz * 3;
          mob.flinchV += 14;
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
      }
      const maxR = (level.bounds || 100) - 1,
        r = Math.hypot(mob.x, mob.z);
      if (r > maxR) {
        mob.x *= maxR / r;
        mob.z *= maxR / r;
      }
    }
    mob.y = level.heightAt(mob.x, mob.z);
    const vel = Math.hypot(mob.vx, mob.vz),
      faceX = face ? face[0] : vel > 0.3 ? mob.vx / vel : null,
      faceZ = face ? face[1] : vel > 0.3 ? mob.vz / vel : null;
    if (faceX !== null && def.turn > 0) {
      const wantYaw = Math.atan2(faceX, faceZ) / DEG2RAD3,
        diff = ((wantYaw - mob.yaw + 540) % 360) - 180,
        maxTurn = def.turn * dt * (mob.state === 'windup' ? 0.8 : 1);
      mob.yaw += clamp(diff, -maxTurn, maxTurn);
    }
    mob.moveK = lerp(mob.moveK, clamp(vel / Math.max(1, def.speed), 0, 1.6), Math.min(1, dt * 8));
    mob.gait += (vel * dt) / Math.max(0.6, def.size[2] * mob.sc * 1.5);
  }
  _windup(mob, atkIdx, aimX, aimZ) {
    const atk = mob.def.attacks[atkIdx];
    mob.atk = atk;
    mob.atkI = atkIdx;
    mob.cool[atkIdx] = atk.cool * (0.85 + Math.random() * 0.3) + atk.windup;
    mob.aimX = aimX;
    mob.aimZ = aimZ;
    mob.hitDone = false;
    mob.ringT = 0;
    this._set(mob, 'windup');
    if (this.cb.sfx) {
      this.cb.sfx('windup_' + atk.kind, mob);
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
        fx.ring(mob.x, mob.y + 0.08, mob.z, atk.radius, atk.radius * 0.25, {
          color: '#ff5a2e',
          life: 0.3,
          width: 0.16,
        });
      }
    } else if (atk.kind === 'charge') {
      mob.crouch = Math.min(1, prog * 2);
      if (Math.random() < dt * 14) {
        fx.burst('dust', mob.x - Math.sin(mob.yaw * DEG2RAD3) * mob.r, mob.y + 0.1, mob.z - Math.cos(mob.yaw * DEG2RAD3) * mob.r, 2, 1.1, {
          dir: [-Math.sin(mob.yaw * DEG2RAD3), 0.6, -Math.cos(mob.yaw * DEG2RAD3)],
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
      if (mob.ringT <= 0) {
        mob.ringT = 0.28;
        fx.ring(mob.aimX, this.level.heightAt(mob.aimX, mob.aimZ) + 0.08, mob.aimZ, atk.radius, atk.radius * 0.3, {
          color: '#ff5a2e',
          life: 0.28,
          width: 0.14,
        });
      }
    } else if (atk.kind === 'bite') {
      mob.crouch = Math.min(1, prog * 2) * 0.6;
      mob.jawA = Math.max(mob.jawA, prog);
    } else if (atk.kind === 'quill') {
      mob.bristle = Math.min(1, prog * 1.5);
    } else if (atk.kind === 'spit' || atk.kind === 'mortar') {
      mob.jawA = Math.max(mob.jawA, prog);
      mob.rear = prog * 0.25;
      if (Math.random() < dt * 20) {
        const muzzle = this._muzzle(mob);
        fx.burst(atk.kind === 'spit' ? 'fire' : 'energy', muzzle.x, muzzle.y, muzzle.z, 1, 0.6, {
          colors: atk.kind === 'mortar' ? [atk.color, '#fffbe8'] : void 0,
        });
      }
    } else if (atk.kind === 'burst') {
      if (mob.ringT <= 0) {
        mob.ringT = 0.1;
        this._flash(mob, '#3fe0d0', 0.05);
      }
      mob.crouch = -prog * 0.5;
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
    } else {
      if (atk.kind === 'summon') {
        mob.rear = Math.sin(prog * Math.PI) * 0.6;
        mob.jawA = 1;
      }
    }
  }
  _strike(mob, atk) {
    const fx = this.fx,
      target = mob.target;
    mob.rear = 0;
    mob.crouch = 0;
    mob.bristle = 0;
    if (this.cb.sfx) {
      this.cb.sfx('strike_' + atk.kind, mob);
    }
    switch (atk.kind) {
      case 'bite': {
        const fwd = [Math.sin(mob.yaw * DEG2RAD3), Math.cos(mob.yaw * DEG2RAD3)];
        mob.lunge = 1;
        mob.jawA = 0;
        if (atk.lunge) {
          mob.vx += fwd[0] * atk.lunge;
          mob.vz += fwd[1] * atk.lunge;
        }
        for (const actor of this.actors) {
          if (!actor.alive) continue;
          const dx = actor.pos.x - mob.x,
            dz = actor.pos.z - mob.z,
            dist = Math.hypot(dx, dz);
          if (
            dist < atk.reach + mob.r * 0.5 + 0.5 &&
            (dx * fwd[0] + dz * fwd[1]) / (dist || 1) > 0.35 &&
            Math.abs(actor.pos.y - mob.y) < mob.def.size[1] * mob.sc + 1
          ) {
            this._hurt(mob, actor, atk.dmg, 'bite');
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
        mob.leapT = clamp(len / 16, 0.45, 0.95);
        this._set(mob, 'attack');
        break;
      }
      case 'slam':
        this._shock(mob, atk.radius, atk.dmg, true);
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
        mob.def = {
          ...mob.def,
          boom: null,
        };
        this.kill(mob, {
          owner: null,
          self: true,
        });
        break;
      }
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
        for (let i = 0; i < atk.count; i++) {
          const ang = Math.random() * TAU2,
            rad = mob.r + 2 + Math.random() * 3,
            spawned = this.spawn(
              atk.what === '@zone' ? mob.summons || 'rat' : atk.what,
              mob.x + Math.sin(ang) * rad,
              mob.z + Math.cos(ang) * rad,
              {
                alert: true,
                from: 'den',
              },
            );
          if (spawned && this.cb.summon) {
            this.cb.summon(spawned, mob);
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
    fx.ring(mob.x, ringY, mob.z, mob.r * 0.5, radius, {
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
      const dist = Math.hypot(actor.pos.x - mob.x, actor.pos.z - mob.z);
      if (
        !(dist > radius + actor.radius) &&
        !(groundOnly && actor.pos.y - this.level.heightAt(actor.pos.x, actor.pos.z) > 0.7) &&
        (this._hurt(mob, actor, dmg * clamp(1.2 - (dist / radius) * 0.6, 0.5, 1), 'slam'), actor.push)
      ) {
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
      const isMortar = atk.kind === 'mortar',
        grav = isMortar ? 12 : 14,
        dist = Math.hypot(tx - mx, tz - mz),
        flight = isMortar ? clamp(1.3 + dist / 45, 1.4, 2.3) : clamp(dist / atk.speed, 0.45, 1.5),
        spreadX = (Math.random() - 0.5) * (isMortar ? 5 : 1.6),
        spreadZ = (Math.random() - 0.5) * (isMortar ? 5 : 1.6),
        landX = tx + tvx * flight * 0.6 + spreadX,
        landZ = tz + tvz * flight * 0.6 + spreadZ,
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
      this.fx.ring(landX, landY + 0.08, landZ, atk.radius, atk.radius * 0.2, {
        color: '#ff5a2e',
        life: flight,
        width: 0.2,
      });
      this.fx.ring(landX, landY + 0.07, landZ, atk.radius * 0.98, atk.radius, {
        color: '#ff5a2e',
        life: flight,
        width: 0.1,
      });
      this.fx.burst(isMortar ? 'energy' : 'fire', mx, my, mz, 6, 1, {
        colors: isMortar ? [atk.color, '#fffbe8'] : void 0,
      });
    }
  }
  _blink(mob, target) {
    const ang = Math.atan2(mob.x - target.pos.x, mob.z - target.pos.z) + (Math.random() < 0.5 ? 1 : -1) * (1.2 + Math.random()),
      rad = 4 + Math.random() * 2,
      nx = target.pos.x + Math.sin(ang) * rad,
      nz = target.pos.z + Math.cos(ang) * rad,
      pos = this.centre(mob);
    this.fx.burst('energy', pos.x, pos.y, pos.z, 14, 1.3);
    this.fx.bolt(pos.x, pos.y, pos.z, nx, this.level.heightAt(nx, nz) + 0.8, nz, '#3fe0d0', 0.08, 0.15, 0.4);
    mob.x = nx;
    mob.z = nz;
    mob.y = this.level.heightAt(nx, nz);
    mob.vx = 0;
    mob.vz = 0;
    this.fx.burst('energy', nx, mob.y + 0.8, nz, 14, 1.3);
    mob.cool[0] = Math.min(mob.cool[0], 0.35);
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
      clock = this.time + mob.id * 0.37;
    if (mob.flashT > 0 && ((mob.flashT -= dt), mob.flashT <= 0)) {
      for (const meshInst of mob.flashMis) {
        meshInst.visible = false;
      }
    }
    mob.flinchV += (-mob.flinch * 180 - mob.flinchV * 16) * dt;
    mob.flinch += mob.flinchV * dt;
    mob.lunge = Math.max(0, mob.lunge - dt * 4.5);
    if (mob.state !== 'windup') {
      mob.rear = lerp(mob.rear, 0, Math.min(1, dt * 9));
      mob.crouch = lerp(mob.crouch, 0, Math.min(1, dt * 9));
      mob.bristle = lerp(mob.bristle, 0, Math.min(1, dt * 5));
      mob.jawA = Math.max(0, mob.jawA - dt * 2.2);
    }
    const moveK = mob.moveK,
      gait = mob.gait,
      swing = (def.biped ? 22 : def.boss ? 20 : def.elite ? 24 : 34) * Math.min(1, moveK * 1.3);
    for (const leg of parts.legs) {
      let phase = TAU2 * (gait + leg.off),
        legAng = swing * (Math.sin(phase) + 0.2 * Math.sin(2 * phase + 0.6));
      if (mob.rear > 0 && (leg.n.name.endsWith('fl') || leg.n.name.endsWith('fr')) && !def.biped) {
        legAng += -mob.rear * 38;
      }
      leg.n.setLocalEulerAngles(leg.rest.x + legAng, leg.rest.y, leg.rest.z);
    }
    for (const arm of parts.arms) {
      let armAng = -swing * 0.7 * Math.sin(TAU2 * (gait + (arm.side > 0 ? 0.5 : 0)));
      if (mob.rear > 0) {
        armAng -= mob.rear * 150;
      }
      if (def.strafe && arm.side > 0) {
        armAng = -18 + Math.sin(clock * 2) * 4;
      }
      arm.n.setLocalEulerAngles(arm.rest.x + armAng, arm.rest.y, arm.rest.z);
    }
    const bob = moveK * 0.05 * mob.sc * Math.abs(Math.sin(TAU2 * gait * 2)) + (1 - Math.min(1, moveK)) * 0.012 * Math.sin(clock * 1.8),
      bodyRoll = mob.state === 'stun' ? Math.sin(clock * 9) * 7 : 0,
      bodyPitch =
        -mob.rear * 26 +
        mob.crouch * 7 +
        mob.lunge * -8 +
        moveK * 2.2 * Math.sin(TAU2 * gait * 2 + 0.7) +
        mob.flinch * 0.6 -
        (mob.air > 0 ? 14 : 0),
      shiftZ = mob.lunge * 0.5 * mob.sc - mob.crouch * 0.22 * mob.sc - mob.flinch * 4e-3,
      squash = 1 - mob.crouch * 0.1 + mob.flinch * 3e-3;
    mob.model.setLocalPosition(0, bob + mob.air + mob.rear * 0.18 * def.size[1] * mob.sc - mob.crouch * 0.06, shiftZ);
    mob.model.setLocalEulerAngles(bodyPitch, 0, bodyRoll + mob.flinch * 0.35);
    if (mob.spawnT <= 0) {
      mob.model.setLocalScale(mob.sc * (1 + (1 - squash) * 0.5), mob.sc * squash, mob.sc * (1 + (1 - squash) * 0.5));
    }
    mob.e.setPosition(mob.x, mob.y, mob.z);
    mob.e.setEulerAngles(0, mob.yaw, 0);
    if (parts.head) {
      let headYaw = 0,
        headPitch = 0,
        target = mob.target;
      if (target && mob.state !== 'idle' && mob.state !== 'stun') {
        const dx = target.pos.x - mob.x,
          dz = target.pos.z - mob.z,
          dist = Math.hypot(dx, dz) || 1;
        headYaw = clamp(((Math.atan2(dx, dz) / DEG2RAD3 - mob.yaw + 540) % 360) - 180, -42, 42);
        headPitch = clamp(-Math.atan2(target.pos.y + 1.3 - (mob.y + def.size[1] * mob.sc * 0.8), dist) / DEG2RAD3, -24, 24);
      } else {
        if (mob.state === 'idle') {
          headYaw = Math.sin(clock * 0.5) * 18;
          headPitch = Math.sin(clock * 0.33) * 5;
        } else {
          if (mob.state === 'stun') {
            headPitch = 22;
            headYaw = Math.sin(clock * 6) * 10;
          }
        }
      }
      if (mob.state === 'windup' && mob.atk && mob.atk.kind === 'charge') {
        headPitch += 20;
      }
      mob.headYaw = lerp(mob.headYaw, headYaw, Math.min(1, dt * 7));
      mob.headPitch = lerp(mob.headPitch, headPitch, Math.min(1, dt * 7));
      parts.head.setLocalEulerAngles(parts.headRest.x + mob.headPitch - mob.lunge * 14, parts.headRest.y + mob.headYaw, parts.headRest.z);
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
        parts.tailRest.y + Math.sin(TAU2 * gait + 1) * 16 * Math.min(1, moveK) + Math.sin(clock * 1.4) * 6,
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
          bob: EMPTY2,
          sway: EMPTY2,
          glow: mob.glow,
        },
        dt,
        clock,
        mob.state === 'windup' ? 3 : 1,
      );
    }
  }
}
var EMPTY2 = [];
export { Mobs };
