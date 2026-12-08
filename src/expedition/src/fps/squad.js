import { pc, walkTree, ent } from '../world/engine.js';
import { ChainerAvatar, makeLook } from '../world/avatar.js';
import { lerp, clamp } from '../core/util.js';
import { SQUAD_ROLES, SQUAD_RULES, RECRUIT_NAMES, WOUNDS } from './config.js';
import { weaponStats } from './arsenal.js';
var DEG2RAD_squad = Math.PI / 180;
var tmpMuzzle = new pc.Vec3();
var tmpDanger = { x: 0, z: 0 };
var tmpAimPoint = new pc.Vec3();
class SquadMate {
  constructor(squad, chainer, slot, temp = false) {
    const game = squad.g;
    this.squad = squad;
    this.g = game;
    this.chainer = chainer;
    this.slot = slot;
    this.temp = temp;
    this.driver = 'ai';
    this.name = chainer.name;
    this.role = SQUAD_ROLES[chainer.role] || SQUAD_ROLES.scout;
    this.roleId = chainer.role;
    // A hero: City's id and class; `k` is the hero's power factor (rarity, level, stars) on health and damage.
    this.heroId = chainer.hero ? chainer.id : null;
    this.cls = chainer.cls || null;
    this.powerK = chainer.k || 1;
    this.isPlayer = false;
    this.radius = 0.4;
    this.height = 1.9;
    this.pos = new pc.Vec3();
    this.vel = new pc.Vec3();
    this.maxHp = Math.round(this.role.hp * this.powerK);
    this.hp = this.maxHp;
    this.alive = true;
    this.down = false;
    // seconds left before a downed mate bleeds out and stays down until the wagon (`out`)
    this.bleed = 0;
    this.out = false;
    this.caged = false;
    this.yaw = 0;
    this.target = null;
    this.thinkT = 0;
    this.burst = 0;
    this.cd = 0;
    this.rest = 0;
    this.stuck = 0;
    this.reviveK = 0;
    this.av = new ChainerAvatar(game.engine, chainer, {});
    game.level.root.addChild(this.av.entity);
    this.look = makeLook(chainer);
    // The gun at the hero's level of it (meta.mateFor), so damage follows the upgrades rather than the raw table.
    const weapon = weaponStats(this.role.weapon, chainer.gunLvl || 1, chainer.tune || null, null);
    this.W = weapon;
    const hand = this.av.body.findByName('Hand_Right');
    if (hand && game.engine.hasModel(weapon.model)) {
      const gunModel = game.engine.model(weapon.model, {
        batch: false,
      });
      walkTree(gunModel, (node) => {
        if (node.name === 'arm_l' || node.name === 'arm_r') {
          node.enabled = false;
        }
        if (node.name === 'muzzle') {
          this.muzzle = node;
        }
      });
      const gun = ent('gun');
      gun.addChild(gunModel);
      hand.addChild(gun);
      const invScale = 1 / (hand.getWorldTransform().getScale().x || 1);
      gun.setLocalScale(invScale, invScale, invScale);
      gun.setLocalEulerAngles(MATE_GUN_GRIP.rot[0], MATE_GUN_GRIP.rot[1], MATE_GUN_GRIP.rot[2]);
      gun.setLocalPosition(MATE_GUN_GRIP.pos[0], MATE_GUN_GRIP.pos[1], MATE_GUN_GRIP.pos[2]);
      this.gun = gun;
    }
    this.bones = {};
    for (const boneName of ['UpperArm_Right', 'LowerArm_Right', 'UpperArm_Left', 'LowerArm_Left', 'Spine', 'Head']) {
      this.bones[boneName] = this.av.body.findByName(boneName);
    }
    this.aimK = 0;
    this._late = () => this._poseArms();
    game.engine.app.on('update', this._late);
  }
  place(x, z, yaw = 0) {
    this.pos.set(x, this.g.level.heightAt(x, z), z);
    this.yaw = yaw;
    this._sync();
  }
  _sync() {
    this.av.entity.setPosition(this.pos.x, this.pos.y, this.pos.z);
    this.av.entity.setEulerAngles(0, this.yaw, 0);
  }
  hurt(dmg) {
    return !this.alive || this.caged
      ? 0
      : ((this.hp -= dmg * 0.8),
        this.g.fx.burst('hit', this.pos.x, this.pos.y + 1.2, this.pos.z, 3, 1),
        this.hp <= 0 &&
          ((this.hp = 0),
          (this.alive = false),
          (this.down = true),
          (this.bleed = WOUNDS.bleed),
          this.av.play('sit'),
          this.g.hud.toast(`${this.name} is down! Get them up`, 'warn'),
          this.g.sfx.play('mate_down'),
          this.g.run && this.g.run.onMateDown(this),
          this.squad._downUse(this)),
        dmg);
  }
  revive() {
    this.alive = true;
    this.down = false;
    this.bleed = 0;
    this.hp = this.maxHp * 0.5;
    this.av.play('idle');
    this.g.fx.burst('heal', this.pos.x, this.pos.y + 1, this.pos.z, 16, 1.2, {
      radius: 0.5,
    });
  }
  _poseArms() {
    const aimGoal = this.alive && !this.caged && this.target ? 1 : 0;
    this.aimK = lerp(this.aimK, aimGoal, 0.2);
    if (this.aimK < 0.02) {
      return;
    }
    const bones = this.bones,
      blend = this.aimK,
      pose = MATE_AIM_POSE,
      poseBone = (bone, euler) => {
        if (!bone) {
          return;
        }
        const rot = bone.getLocalRotation();
        tmpQuatTarget.setFromEulerAngles(euler[0], euler[1], euler[2]);
        tmpQuatBlend.slerp(rot, tmpQuatTarget, blend);
        bone.setLocalRotation(tmpQuatBlend);
      };
    poseBone(bones.UpperArm_Right, pose.upperR);
    poseBone(bones.LowerArm_Right, pose.lowerR);
    poseBone(bones.UpperArm_Left, pose.upperL);
    poseBone(bones.LowerArm_Left, pose.lowerL);
  }
  update(dt) {
    const game = this.g,
      player = game.player,
      level = game.level,
      mobs = game.mobs,
      role = this.role;
    if (this.caged) {
      this._sync();
      return;
    }
    if (!this.alive) {
      // Bleeding out: at zero the mate stays down; the troops carry them to the wagon.
      if (this.down && !this.out && this.bleed > 0 && (this.bleed -= dt) <= 0) {
        this.bleed = 0;
        this.out = true;
        game.hud.toast(`${this.name} is out of the fight: the troops carry them to the wagon`, 'warn');
        if (game.run) game.run.onMateOut(this);
      }
      this._sync();
      return;
    }
    this.thinkT -= dt;
    this.cd -= dt;
    this.rest -= dt;
    if (this.thinkT <= 0) {
      this.thinkT = 0.35 + Math.random() * 0.2;
      let best = null,
        bestD2 = 1 / 0,
        marked = this.squad.mark;
      const playerTarget = game.hud && game.hud.tgtMob && game.hud.tgtMob.alive ? game.hud.tgtMob : null;
      for (const mob of mobs.list) {
        if (!mob.alive || mob.state === 'idle') continue;
        // Support, not replace: the player's target first, then what goes for the player or for
        // this mate, or comes close to the player; the rest of the field is the player's to take.
        const players = mob === playerTarget || mob === marked || mob.lastHurtBy === player,
          threat =
            players ||
            mob.target === player ||
            mob.target === this ||
            (mob.x - player.pos.x) ** 2 + (mob.z - player.pos.z) ** 2 < SQUAD_RULES.guard * SQUAD_RULES.guard;
        if (!threat) continue;
        const range = this._range(mob);
        let d2 = (mob.x - this.pos.x) ** 2 + (mob.z - this.pos.z) ** 2;
        if (d2 > range * range) continue;
        if (players) {
          d2 *= 0.25;
        }
        if (d2 < bestD2 && level.solids.sees(this.pos.x, this.pos.y + 1.5, this.pos.z, mob.x, mob.y + mob.def.size[1] * 0.6, mob.z)) {
          bestD2 = d2;
          best = mob;
        }
      }
      this.target = best;
    }
    if (this.target && !this.target.alive) {
      this.target = null;
    }
    let target = this.target,
      goalX,
      goalZ,
      speed = 0,
      playerDist = Math.hypot(player.pos.x - this.pos.x, player.pos.z - this.pos.z),
      holding = this.squad.order === 'hold' && this.holdAt;
    if (player.dead) {
      // the troops carry you back up; the heroes cover you meanwhile
      goalX = player.pos.x;
      goalZ = player.pos.z;
      speed = playerDist > 2.6 ? 7.5 : 0;
    } else if (target && playerDist < SQUAD_RULES.leash) {
      const targetDist = Math.hypot(target.x - this.pos.x, target.z - this.pos.z),
        dirX = (target.x - this.pos.x) / (targetDist || 1),
        dirZ = (target.z - this.pos.z) / (targetDist || 1),
        // Outside an elite's or boss's slam, whatever the role likes (the Breacher's 4 m included).
        slamKeep = mobs.slamKeep ? mobs.slamKeep(target, SQUAD_RULES.slamSpare) : 0,
        keep = Math.max(role.keep, slamKeep),
        range = this._range(target);
      if (targetDist < (slamKeep > role.keep ? slamKeep : keep * 0.7)) {
        goalX = this.pos.x - dirX * 4;
        goalZ = this.pos.z - dirZ * 4;
        speed = 6;
      } else if (targetDist > range * 0.85 && !holding) {
        goalX = target.x;
        goalZ = target.z;
        speed = 6;
      } else {
        const strafe = (this.slot % 2 ? 1 : -1) * Math.sin(game.time * 0.7 + this.slot * 2);
        goalX = this.pos.x - dirZ * strafe * 3;
        goalZ = this.pos.z + dirX * strafe * 3;
        speed = 2.2;
      }
    } else if (holding) {
      goalX = this.holdAt.x;
      goalZ = this.holdAt.z;
      speed = Math.hypot(goalX - this.pos.x, goalZ - this.pos.z) > 1.2 ? 5.5 : 0;
    } else {
      const angle = player.yaw + Math.PI + (this.slot - 1) * 0.9 - 0.45,
        spacing = 3.2 + this.slot * 0.6;
      goalX = player.pos.x + Math.sin(angle) * spacing * -1;
      goalZ = player.pos.z + Math.cos(angle) * spacing * -1;
      const gap = Math.hypot(goalX - this.pos.x, goalZ - this.pos.z);
      speed = gap > 9 ? 9.4 : gap > 2.2 ? Math.max(4.2, player.speed * 1.02) : 0;
    }
    // A telegraph on the ground (slam or leap ring, shells about to land, a beam or charge lining
    // up): step out of it before anything else.
    const danger = !player.dead && mobs.dangerAt ? mobs.dangerAt(this.pos.x, this.pos.z, this.radius + 0.6, tmpDanger) : null;
    if (danger) {
      const len = Math.hypot(danger.x, danger.z) || 1;
      goalX = this.pos.x + (danger.x / len) * (len + 2);
      goalZ = this.pos.z + (danger.z / len) * (len + 2);
      speed = 7.5;
    }
    speed *= role.speedK || 1;
    let moveX = goalX - this.pos.x,
      moveZ = goalZ - this.pos.z,
      moveLen = Math.hypot(moveX, moveZ);
    if (moveLen > 1e-3) {
      moveX /= moveLen;
      moveZ /= moveLen;
    }
    if (moveLen < 0.4) {
      speed = 0;
    }
    const blend = Math.min(1, dt * 9);
    this.vel.x += (moveX * speed - this.vel.x) * blend;
    this.vel.z += (moveZ * speed - this.vel.z) * blend;
    const prevX = this.pos.x,
      prevZ = this.pos.z;
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    level.solids.resolve(this.pos, this.radius, this.pos.y, this.height, 0.5);
    for (const other of [player, ...this.squad.mates]) {
      if (other === this || !other.alive) continue;
      const dx = this.pos.x - other.pos.x,
        dz = this.pos.z - other.pos.z,
        sep = Math.hypot(dx, dz),
        minSep = this.radius + (other.radius || 0.4) + 0.15;
      if (sep < minSep && sep > 1e-3) {
        this.pos.x += (dx / sep) * (minSep - sep);
        this.pos.z += (dz / sep) * (minSep - sep);
      }
    }
    this.pos.y = level.heightAt(this.pos.x, this.pos.z);
    const moved = Math.hypot(this.pos.x - prevX, this.pos.z - prevZ);
    this.stuck = speed > 3 && moved < speed * dt * 0.25 ? this.stuck + dt : 0;
    if ((playerDist > 46 || this.stuck > 2.5) && !holding) {
      const warpAngle = player.yaw + Math.PI + (Math.random() - 0.5),
        warpDist = 4;
      this.pos.set(player.pos.x - Math.sin(warpAngle) * warpDist * -1, 0, player.pos.z - Math.cos(warpAngle) * warpDist * -1);
      level.solids.resolve(this.pos, this.radius, this.pos.y, this.height, 0.5);
      this.pos.y = level.heightAt(this.pos.x, this.pos.z);
      this.stuck = 0;
      game.fx.burst('dust', this.pos.x, this.pos.y + 0.3, this.pos.z, 8, 1);
    }
    let faceYaw = null;
    if (target) {
      faceYaw = Math.atan2(target.x - this.pos.x, target.z - this.pos.z) / DEG2RAD_squad;
    } else {
      if (Math.hypot(this.vel.x, this.vel.z) > 0.6) {
        faceYaw = Math.atan2(this.vel.x, this.vel.z) / DEG2RAD_squad;
      }
    }
    if (faceYaw !== null) {
      const turn = ((faceYaw - this.yaw + 540) % 360) - 180;
      this.yaw += clamp(turn, -560 * dt, 560 * dt);
    }
    this.av.play(Math.hypot(this.vel.x, this.vel.z) > 0.5 ? 'walk' : 'idle');
    this._sync();
    if (target && this.cd <= 0 && this.rest <= 0) {
      const aimErr = ((Math.atan2(target.x - this.pos.x, target.z - this.pos.z) / DEG2RAD_squad - this.yaw + 540) % 360) - 180;
      if (Math.abs(aimErr) < 16) {
        this._shoot(target);
      }
    }
  }
  // How far this mate shoots at a beast: its role's range, and far enough to fight an elite or boss
  // from outside its slam.
  _range(mob) {
    const keep = this.g.mobs.slamKeep ? this.g.mobs.slamKeep(mob, SQUAD_RULES.slamSpare) : 0;
    return Math.max(this.role.range, keep ? keep + 4 : 0);
  }
  // Hero damage against an easy camp: the squad backs the player up rather than clearing it alone.
  _easyK() {
    const plan = this.g.run && this.g.run.plan;
    if (!plan || !plan.enemy || !plan.power) return 1;
    return clamp(SQUAD_RULES.easy / (plan.power / plan.enemy), SQUAD_RULES.easyMin, 1);
  }
  _shoot(mob) {
    let game = this.g,
      weapon = this.W,
      role = this.role,
      stats = game.player.stats,
      muzzle = this.muzzle ? this.muzzle.getPosition() : tmpMuzzle.set(this.pos.x, this.pos.y + 1.45, this.pos.z),
      // Centre mass: mates land solid hits, the player lands the crits (a mate's head or sore hit is
      // a lucky one, and pays less than the player's).
      aim = game.mobs.centre(mob, tmpAimPoint),
      dist = Math.hypot(aim.x - muzzle.x, aim.y - muzzle.y, aim.z - muzzle.z),
      spread = 0.035 * dist,
      tx = aim.x + (Math.random() - 0.5) * spread,
      ty = aim.y + (Math.random() - 0.5) * spread,
      tz = aim.z + (Math.random() - 0.5) * spread,
      dx = tx - muzzle.x,
      dy = ty - muzzle.y,
      dz = tz - muzzle.z,
      len = Math.hypot(dx, dy, dz) || 1,
      pellets = weapon.pellets || 1,
      reachMax = this._range(mob) + 10,
      x = null;
    for (let i = 0; i < pellets; i++) {
      const dirX = dx / len + (Math.random() - 0.5) * (pellets > 1 ? 0.12 : 0.01),
        dirY = dy / len + (Math.random() - 0.5) * (pellets > 1 ? 0.08 : 0.01),
        dirZ = dz / len + (Math.random() - 0.5) * (pellets > 1 ? 0.12 : 0.01),
        wallHit = game.level.solids.ray(muzzle.x, muzzle.y, muzzle.z, dirX, dirY, dirZ, reachMax, 'shot'),
        mobHit = game.mobs.rayHit(muzzle.x, muzzle.y, muzzle.z, dirX, dirY, dirZ, wallHit ? wallHit.t : reachMax),
        reach = mobHit ? mobHit.t : wallHit ? wallHit.t : reachMax;
      if (mobHit) {
        game.mobs.damage(mobHit.mob, weapon.dmg * role.dmgK * stats.squadDmg * this.powerK * this._easyK(), {
          zone: mobHit.zone === 'head' || mobHit.zone === 'weak' ? mobHit.zone : 'body',
          part: mobHit.part,
          headK: 1.25,
          weakK: 0.5,
          x: mobHit.x,
          y: mobHit.y,
          z: mobHit.z,
          dx: dirX,
          dz: dirZ,
          owner: this,
          knock: 0.6,
          weapon: 'squad',
        });
        game.fx.burst('hit', mobHit.x, mobHit.y, mobHit.z, 2, 0.9);
      } else {
        if (wallHit) {
          game.fx.impact(
            wallHit.ground ? 'ground' : (wallHit.solid && wallHit.solid.surf) || 'wood',
            wallHit.x,
            wallHit.y,
            wallHit.z,
            wallHit.nx,
            wallHit.ny,
            wallHit.nz,
            0.5,
          );
        }
      }
      if (i === 0) {
        x = [muzzle.x + dirX * reach, muzzle.y + dirY * reach, muzzle.z + dirZ * reach];
      }
    }
    game.fx.tracer(muzzle.x, muzzle.y, muzzle.z, x[0], x[1], x[2], weapon.tracer, 0.03, 240, 5);
    game.fx.burst('muzzle', muzzle.x, muzzle.y, muzzle.z, 3, 0.9, {
      dir: [dx / len, dy / len, dz / len],
      angle: 22,
      flat: true,
    });
    game.fx.flash(muzzle.x, muzzle.y, muzzle.z, '#ffc070', 1.6, 6, 0.05);
    game.sfx.at(weapon.sfx, this.pos.x, this.pos.z, 0.45);
    this.cd = 60 / Math.min(weapon.rpm, 420);
    this.burst++;
    const burstLen = weapon.auto ? 5 + Math.floor(Math.random() * 4) : weapon.id === 'rifle' ? 1 : 2;
    if (this.burst >= burstLen) {
      this.burst = 0;
      this.rest = (weapon.auto ? 0.7 : weapon.reload * 0.5) + Math.random() * 0.5;
    }
    if (role.marks && !this.squad.mark) {
      this.squad.mark = mob;
    }
  }
  destroy() {
    this.g.engine.app.off('update', this._late);
    this.av.destroy();
  }
}
var tmpQuatTarget = new pc.Quat();
var tmpQuatBlend = new pc.Quat();
var MATE_GUN_GRIP = {
  pos: [-0.12, 0, 0],
  rot: [-105, -45, 90],
};
var MATE_AIM_POSE = {
  upperR: [-180, 75, 135],
  lowerR: [0, 0, 0],
  upperL: [-120, -60, -90],
  lowerL: [-75, 45, 0],
};
class Squad {
  constructor(game) {
    this.g = game;
    this.mates = [];
    this.pose = {
      aim: MATE_AIM_POSE,
      grip: MATE_GUN_GRIP,
    };
    this.order = 'follow';
    this.mark = null;
  }
  get count() {
    return this.mates.filter((mate) => !mate.caged).length;
  }
  get standing() {
    return this.mates.filter((mate) => mate.alive && !mate.caged);
  }
  clear() {
    for (const mate of this.mates) {
      mate.destroy();
    }
    this.mates = [];
    this.mark = null;
    this.order = 'follow';
  }
  deploy(chainers, spawn) {
    this.clear();
    chainers.forEach((chainer, i) => {
      const mate = new SquadMate(this, chainer, i + 1),
        angle = (spawn.yaw || 0) * DEG2RAD_squad + Math.PI + (i - (chainers.length - 1) / 2) * 0.8;
      mate.place(spawn.x - Math.sin(angle) * 2.6 * -1, spawn.z - Math.cos(angle) * 2.6 * -1, spawn.yaw || 0);
      this.mates.push(mate);
    });
    return this.mates;
  }
  prisoner(x, z) {
    const taken = new Set(this.mates.map((mate) => mate.name)),
      recruitName = RECRUIT_NAMES.find((candidate) => !taken.has(candidate)) || 'Stray',
      chainer = {
        id: 'prisoner_' + Math.floor(Math.random() * 1e6),
        name: recruitName,
        role: 'scout',
        look: Math.floor(Math.random() * 4294967295),
        rarity: 'common',
        lvl: 1,
        xp: 0,
      },
      mate = new SquadMate(this, chainer, this.mates.length + 1, true);
    mate.caged = true;
    mate.place(x, z, Math.random() * 360);
    mate.av.play('sit');
    this.mates.push(mate);
    return mate;
  }
  free(mate) {
    mate.caged = false;
    mate.av.play('cheer');
    this.g.fx.later(1.1, () => {
      if (mate.alive) {
        mate.av.play('idle');
      }
    });
  }
  // The heroes in the field (not a freed prisoner).
  get heroes() {
    return this.mates.filter((mate) => mate.heroId);
  }
  _downUse(mate) {
    const run = this.g.run;
    if (run) {
      run.use.push({
        x: mate.pos.x,
        z: mate.pos.z,
        y: 0.8,
        r: 2.6,
        label: `Get ${mate.name} up`,
        hold: SQUAD_RULES.revive,
        once: true,
        mark: {
          kind: 'mate',
          x: mate.pos.x,
          z: mate.pos.z,
          y: 2,
        },
        can: () => (mate.down && !mate.out ? null : 'x'),
        fn: () => {
          mate.revive();
          this.g.hud.toast(`${mate.name} is back up`, 'good');
          this.g.sfx.play('revive');
        },
      });
    }
  }
  toggleOrder() {
    this.order = this.order === 'follow' ? 'hold' : 'follow';
    for (const mate of this.mates) {
      mate.holdAt =
        this.order === 'hold'
          ? {
              x: mate.pos.x,
              z: mate.pos.z,
            }
          : null;
    }
    return this.order;
  }
  update(dt) {
    if (this.mark && !this.mark.alive) {
      this.mark = null;
    }
    for (const mate of this.mates) {
      mate.update(dt);
    }
  }
}
export { Squad };
