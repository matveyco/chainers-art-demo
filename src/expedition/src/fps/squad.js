import { pc, walkTree, ent } from '../world/engine.js';
import { ChainerAvatar, makeLook } from '../world/avatar.js';
import { lerp, clamp } from '../core/util.js';
import { SQUAD_ROLES, WEAPONS, SQUAD_RULES, RECRUIT_NAMES } from './config.js';
var DEG2RAD_squad = Math.PI / 180;
var tmpMuzzle = new pc.Vec3();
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
    this.role = SQUAD_ROLES[chainer.role] || SQUAD_ROLES.rifle;
    this.roleId = chainer.role;
    this.isPlayer = false;
    this.radius = 0.4;
    this.height = 1.9;
    this.pos = new pc.Vec3();
    this.vel = new pc.Vec3();
    this.maxHp = Math.round(this.role.hp * (1 + (chainer.lvl - 1) * 0.12));
    this.hp = this.maxHp;
    this.alive = true;
    this.down = false;
    this.caged = false;
    this.yaw = 0;
    this.target = null;
    this.thinkT = 0;
    this.burst = 0;
    this.cd = 0;
    this.rest = 0;
    this.healT = 6;
    this.stuck = 0;
    this.reviveK = 0;
    this.av = new ChainerAvatar(game.engine, chainer, {});
    game.level.root.addChild(this.av.entity);
    this.look = makeLook(chainer);
    const weapon = {
      ...WEAPONS[this.role.weapon],
      id: this.role.weapon,
    };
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
          this.av.play('sit'),
          this.g.hud.toast(`${this.name} is down! Get them up`, 'warn'),
          this.g.sfx.play('mate_down'),
          this.squad._downUse(this)),
        dmg);
  }
  revive() {
    this.alive = true;
    this.down = false;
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
      this._sync();
      return;
    }
    this.thinkT -= dt;
    this.cd -= dt;
    this.rest -= dt;
    if (this.thinkT <= 0) {
      this.thinkT = 0.35 + Math.random() * 0.2;
      let best = null,
        bestD2 = role.range * role.range,
        marked = this.squad.mark;
      for (const mob of mobs.list) {
        if (!mob.alive || mob.state === 'idle') continue;
        let d2 = (mob.x - this.pos.x) ** 2 + (mob.z - this.pos.z) ** 2;
        if (mob === marked) {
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
    if (player.dead && this.squad.canRevive()) {
      goalX = player.pos.x;
      goalZ = player.pos.z;
      speed = playerDist > 1.6 ? 7.5 : 0;
    } else if (target && playerDist < SQUAD_RULES.leash) {
      const targetDist = Math.hypot(target.x - this.pos.x, target.z - this.pos.z),
        dirX = (target.x - this.pos.x) / (targetDist || 1),
        dirZ = (target.z - this.pos.z) / (targetDist || 1);
      if (targetDist < role.keep * 0.7) {
        goalX = this.pos.x - dirX * 4;
        goalZ = this.pos.z - dirZ * 4;
        speed = 6;
      } else if (targetDist > role.range * 0.85 && !holding) {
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
    if (role.heals && ((this.healT -= dt), this.healT <= 0 && player.hp < player.stats.hp * 0.65 && playerDist < 12 && !player.dead)) {
      this.healT = role.heals[1];
      const healed = player.heal(role.heals[0]);
      game.fx.bolt(this.pos.x, this.pos.y + 1.4, this.pos.z, player.pos.x, player.pos.y + 1.1, player.pos.z, '#9fe08a', 0.06, 0.3, 0.2);
      game.fx.burst('heal', player.pos.x, player.pos.y + 1, player.pos.z, 12, 1.1, {
        radius: 0.5,
      });
      game.hud.toast(`${this.name} patched you up  +${Math.round(healed)}`, 'good');
      game.sfx.play('heal');
    }
  }
  _shoot(mob) {
    let game = this.g,
      weapon = this.W,
      role = this.role,
      stats = game.player.stats,
      muzzle = this.muzzle ? this.muzzle.getPosition() : tmpMuzzle.set(this.pos.x, this.pos.y + 1.45, this.pos.z),
      aim = game.mobs.aimPoint(mob, tmpAimPoint),
      dist = Math.hypot(aim.x - muzzle.x, aim.y - muzzle.y, aim.z - muzzle.z),
      spread = 0.035 * dist,
      tx = aim.x + (Math.random() - 0.5) * spread,
      ty = aim.y - 0.2 + (Math.random() - 0.5) * spread,
      tz = aim.z + (Math.random() - 0.5) * spread,
      dx = tx - muzzle.x,
      dy = ty - muzzle.y,
      dz = tz - muzzle.z,
      len = Math.hypot(dx, dy, dz) || 1,
      pellets = weapon.pellets || 1,
      x = null;
    for (let i = 0; i < pellets; i++) {
      const dirX = dx / len + (Math.random() - 0.5) * (pellets > 1 ? 0.12 : 0.01),
        dirY = dy / len + (Math.random() - 0.5) * (pellets > 1 ? 0.08 : 0.01),
        dirZ = dz / len + (Math.random() - 0.5) * (pellets > 1 ? 0.12 : 0.01),
        wallHit = game.level.solids.ray(muzzle.x, muzzle.y, muzzle.z, dirX, dirY, dirZ, role.range + 10, 'shot'),
        mobHit = game.mobs.rayHit(muzzle.x, muzzle.y, muzzle.z, dirX, dirY, dirZ, wallHit ? wallHit.t : role.range + 10),
        reach = mobHit ? mobHit.t : wallHit ? wallHit.t : role.range + 10;
      if (mobHit) {
        game.mobs.damage(mobHit.mob, weapon.dmg * role.dmgK * stats.squadDmg * (1 + (this.chainer.lvl - 1) * 0.1), {
          zone: mobHit.zone === 'head' || mobHit.zone === 'weak' ? mobHit.zone : 'body',
          part: mobHit.part,
          headK: 1.5,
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
    this.reviveT = 0;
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
  canRevive() {
    return this.standing.length > 0;
  }
  reviver(dt) {
    const player = this.g.player,
      helper = this.standing.find((mate) => Math.hypot(mate.pos.x - player.pos.x, mate.pos.z - player.pos.z) < 2.4);
    return !helper || this.g.run.revives <= 0
      ? ((this.reviveT = 0), null)
      : ((this.reviveT += dt),
        Math.random() < dt * 10 &&
          this.g.fx.burst('heal', player.pos.x, player.pos.y + 0.6, player.pos.z, 1, 1, {
            radius: 0.5,
          }),
        this.reviveT >= SQUAD_RULES.revive ? ((this.reviveT = 0), 'done') : helper);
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
        can: () => (mate.down ? null : 'x'),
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
