import { pc, ent, walkTree } from '../world/engine.js';
import { clamp, lerp, easeOutBack } from '../core/util.js';
import { WEAPONS, WEAPON_UPGRADE, VIEW, PLAYER } from './config.js';
function weaponStats(id, level = 1, tune = null, playerStats = null) {
  const base = WEAPONS[id],
    stats = {
      ...base,
      id: id,
      level: level,
    };
  if (tune && level >= WEAPON_UPGRADE.tuneAt && base.tune[tune]) {
    Object.assign(stats, base.tune[tune].set);
  }
  stats.dmg = stats.dmg * (1 + WEAPON_UPGRADE.dmg * (level - 1)) * (playerStats ? playerStats.dmg : 1);
  stats.mag = Math.max(
    1,
    Math.round(stats.mag * (stats.magK || 1) * (playerStats ? playerStats.mag : 1) * (level >= 2 ? 1.1 : 1) * (level >= 4 ? 1.1 : 1)),
  );
  if (base.mag === 1 || base.mag === 2 || base.kind === 'beam') {
    stats.mag = Math.round(base.mag * (stats.magK || 1));
  }
  stats.rpm = stats.rpm * (playerStats ? playerStats.rate : 1);
  stats.reload = stats.reload * (stats.reloadK || 1) * (playerStats ? playerStats.reload : 1);
  stats.reserve = base.reserve === 1 / 0 ? 1 / 0 : Math.round(base.reserve * (playerStats ? playerStats.ammo : 1));
  if (stats.blast) {
    stats.blast = [stats.blast[0], stats.blast[1] * (1 + WEAPON_UPGRADE.dmg * (level - 1)) * (playerStats ? playerStats.dmg : 1)];
  }
  return stats;
}
var DEG2RAD4 = Math.PI / 180;
var tmpVecA = new pc.Vec3();
var tmpVecRight = new pc.Vec3();
var tmpVecUp = new pc.Vec3();
var unusedQuat = new pc.Quat();
var smoothstep2 = (edge0, edge1, x) => {
  const k = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return k * k * (3 - 2 * k);
};
var VIEW_PART_TRAVEL = {
  default: {
    slide: 0.035,
    pump: 0.07,
    mag: 0.17,
    break: 35,
    spin: 60,
  },
  revolver: {
    slide: 0.02,
    spin: 60,
  },
  nailer: {
    slide: 0.035,
    mag: 0.16,
    spin: 45,
  },
  shotgun: {
    slide: 0.015,
    break: 35,
  },
  rifle: {
    pump: 0.07,
    mag: 0.14,
  },
  caster: {
    mag: 0.14,
    spin: 60,
  },
  launcher: {
    break: 35,
  },
  arc: {
    slide: 0.03,
    spin: 40,
  },
};
var partTravel = (weaponId, part) =>
  VIEW_PART_TRAVEL[weaponId] && VIEW_PART_TRAVEL[weaponId][part] !== void 0
    ? VIEW_PART_TRAVEL[weaponId][part]
    : VIEW_PART_TRAVEL.default[part];
class ViewModel {
  constructor(engine, weaponId, colors) {
    this.id = weaponId;
    const def = WEAPONS[weaponId],
      holder = (this.holder = ent('view_' + weaponId)),
      hasModel = engine.hasModel(def.model),
      gun = (this.gun = engine.model(def.model, {
        batch: false,
        castShadows: false,
        size: [0.07, 0.12, 0.55],
        color: '#4a4c50',
      }));
    gun.setLocalEulerAngles(0, 180, 0);
    if (!hasModel) {
      gun.children[0].setLocalPosition(0, 0.03, 0.22);
    }
    holder.addChild(gun);
    this.parts = {};
    this.rest = {};
    walkTree(gun, (node) => {
      const nodeName = node.name || '';
      if (['slide', 'spin', 'mag', 'break', 'pump', 'muzzle', 'eject', 'sight', 'grip_l', 'arm_l', 'arm_r'].includes(nodeName)) {
        this.parts[nodeName] = node;
        this.rest[nodeName] = {
          p: node.getLocalPosition().clone(),
          r: node.getLocalEulerAngles().clone(),
        };
      }
      if (nodeName.startsWith('glow_')) {
        (this.glow || (this.glow = [])).push(node);
      }
      if (node.render) {
        for (const meshInstance of node.render.meshInstances) {
          const matName = (meshInstance.material && meshInstance.material.name) || '';
          if (!matName.startsWith('tint_')) continue;
          const _ = meshInstance.material.clone(),
            color = matName.startsWith('tint_sleeve')
              ? colors.sleeve
              : matName.startsWith('tint_cuff')
                ? colors.cuff
                : matName.startsWith('tint_skin_dark')
                  ? colors.skinDark
                  : colors.skin;
          _.diffuse = new pc.Color().fromString(color);
          _.gloss = 0.1;
          _.update();
          meshInstance.material = _;
        }
      }
    });
    this.glowMats = [];
    if (this.glow) {
      const mats = [];
      for (const glowNode of this.glow) {
        engine.glowOf(glowNode, mats);
      }
      this.glowMats = mats;
    }
    const sightPos = this.parts.sight ? this.parts.sight.getLocalPosition() : new pc.Vec3(0, 0.12, 0);
    this.adsPos = new pc.Vec3(sightPos.x, -sightPos.y, -VIEW.adsBack + sightPos.z);
    this.muzzleLocal = this.parts.muzzle ? null : new pc.Vec3(0, 0.05, 0.5);
    const flash = (this.flash = ent('flash')),
      flashMat = new pc.StandardMaterial();
    flashMat.useLighting = false;
    flashMat.useFog = false;
    flashMat.diffuse = new pc.Color(0, 0, 0);
    flashMat.emissive = new pc.Color().fromString(def.kind === 'bullet' ? '#ffd27a' : def.tracer);
    flashMat.emissiveIntensity = 2.4;
    flashMat.blendType = pc.BLEND_ADDITIVE;
    flashMat.depthWrite = false;
    flashMat.cull = pc.CULLFACE_NONE;
    flashMat.update();
    for (let i = 0; i < 3; i++) {
      const flashPart = ent('flash_p');
      flashPart.addComponent('render', {
        type: 'box',
        material: flashMat,
        castShadows: false,
        receiveShadows: false,
      });
      if (i < 2) {
        flashPart.setLocalScale(0.085, 0.085, 8e-3);
        flashPart.setLocalEulerAngles(0, 0, i * 45);
        flashPart.setLocalPosition(0, 0, 0.02 + i * 0.012);
      } else {
        flashPart.setLocalScale(0.028, 0.028, 0.15);
        flashPart.setLocalPosition(0, 0, 0.085);
      }
      flash.addChild(flashPart);
    }
    (this.parts.muzzle || gun).addChild(flash);
    if (!this.parts.muzzle) {
      flash.setLocalPosition(this.muzzleLocal);
    }
    flash.enabled = false;
    engine.toViewLayer(holder);
    holder.enabled = false;
    this.kick = 0;
    this.kickV = 0;
    this.climb = 0;
    this.climbV = 0;
    this.twist = 0;
    this.twistV = 0;
    this.slideT = 0;
    this.spinA = 0;
    this.spinTo = 0;
    this.pumpT = 0;
    this.flashT = 0;
    this.heat = 0;
  }
  muzzle(out) {
    return this.parts.muzzle
      ? out.copy(this.parts.muzzle.getPosition())
      : this.gun.getWorldTransform().transformPoint(this.muzzleLocal, out);
  }
  eject(out) {
    return this.parts.eject ? out.copy(this.parts.eject.getPosition()) : this.muzzle(out);
  }
}
class Arsenal {
  constructor(engine, input, player, level, fx, shots, mobs) {
    this.engine = engine;
    this.input = input;
    this.player = player;
    this.level = level;
    this.fx = fx;
    this.shots = shots;
    this.mobs = mobs;
    this.views = {};
    this.slots = [null, null, null];
    this.levels = {};
    this.tunes = {};
    this.ammo = {};
    this.cur = 0;
    this.last = 0;
    this.next = -1;
    this.state = 'ready';
    this.t = 0;
    this.cd = 0;
    this.bloom = 0;
    this.ads = 0;
    this.want = 0;
    this.charge = 0;
    this.beamAcc = 0;
    this.beamOn = false;
    this.idle = 0;
    this.nades = 0;
    this.medkits = 0;
    this.free = false;
    this.sway = {
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      bob: 0,
    };
    this.cb = {
      shot: null,
      hit: null,
      miss: null,
      reload: null,
      dry: null,
      swap: null,
      melee: null,
      throw: null,
      heal: null,
      sfx: null,
      need: null,
    };
    this.colors = {
      sleeve: '#c8362f',
      cuff: '#8c241f',
      skin: '#ffd400',
      skinDark: '#c7a300',
    };
    this.frenzy = 0;
    this.frenzyT = 0;
  }
  setColors(colors) {
    Object.assign(this.colors, colors);
  }
  equip(slots, levels = {}, tunes = {}) {
    for (const view of Object.values(this.views)) {
      view.holder.destroy();
    }
    this.views = {};
    this.slots = slots.slice();
    this.levels = {
      ...levels,
    };
    this.tunes = {
      ...tunes,
    };
    if (!this.viewRoot) {
      this.viewRoot = ent('viewroot');
      this.engine.camera.addChild(this.viewRoot);
      const fill = ent('gunfill');
      fill.addComponent('light', {
        type: 'directional',
        color: new pc.Color(1, 0.94, 0.84),
        intensity: 0.75,
        castShadows: false,
        layers: [this.engine.viewLayer.id],
      });
      fill.setLocalEulerAngles(38, 150, 0);
      this.engine.camera.addChild(fill);
    }
    for (const weaponId of slots) {
      if (!weaponId) continue;
      const view = new ViewModel(this.engine, weaponId, this.colors);
      this.viewRoot.addChild(view.holder);
      this.views[weaponId] = view;
      const stats = this.stats(weaponId);
      this.ammo[weaponId] = {
        mag: stats.mag,
        reserve: stats.reserve,
      };
    }
    this.cur = this.slots[1] ? 1 : 0;
    this.last = 0;
    this._show();
    this.state = 'draw';
    this.t = 0;
  }
  stats(weaponId) {
    return weaponStats(weaponId, this.levels[weaponId] || 1, this.tunes[weaponId] || null, this.player.stats);
  }
  get id() {
    return this.slots[this.cur];
  }
  get W() {
    return this.id ? this.stats(this.id) : null;
  }
  get view() {
    return this.views[this.id];
  }
  refill(fraction = 1) {
    let changed = false;
    for (const weaponId of this.slots) {
      if (!weaponId) continue;
      const stats = this.stats(weaponId),
        ammo = this.ammo[weaponId];
      if (stats.reserve !== 1 / 0 && ammo.reserve < stats.reserve) {
        ammo.reserve = Math.min(stats.reserve, ammo.reserve + Math.ceil(stats.reserve * fraction));
        changed = true;
      }
    }
    return changed;
  }
  needsAmmo() {
    return this.slots.some(
      (weaponId) => weaponId && this.stats(weaponId).reserve !== 1 / 0 && this.ammo[weaponId].reserve < this.stats(weaponId).reserve,
    );
  }
  _show() {
    for (const [weaponId, view] of Object.entries(this.views)) {
      view.holder.enabled = weaponId === this.id;
    }
  }
  swapTo(slot) {
    if (slot === this.cur || !this.slots[slot] || this.state === 'holster') return;
    this.next = slot;
    this.state = 'holster';
    this.t = 0;
    this.want = 0;
    this.beamOn = false;
    this.charge = 0;
  }
  update(dt) {
    const input = this.input,
      player = this.player,
      weapon = this.W,
      view = this.view;
    if (!weapon || !view) {
      return;
    }
    const ammo = this.ammo[this.id],
      canAct = input.live && !player.frozen && !player.dead;
    this.cd -= dt;
    this.t += dt;
    this.frenzyT -= dt;
    if (this.frenzyT <= 0) {
      this.frenzy = 0;
    }
    if (canAct) {
      if (input.hit.slot1) {
        this.swapTo(0);
      } else if (input.hit.slot2) {
        this.swapTo(1);
      } else if (input.hit.slot3) {
        this.swapTo(2);
      } else if (input.hit.swap && this.slots[this.last]) {
        this.swapTo(this.last);
      } else if (input.wheel) {
        const filled = [0, 1, 2].filter((slot) => this.slots[slot]),
          curIdx = filled.indexOf(this.cur);
        this.swapTo(filled[(curIdx + (input.wheel > 0 ? 1 : filled.length - 1)) % filled.length]);
      }
    }
    if (this.state === 'holster' && this.t > 0.13) {
      this.last = this.cur;
      this.cur = this.next;
      this._show();
      this.state = 'draw';
      this.t = 0;
      this.bloom = 0;
      if (this.cb.swap) {
        this.cb.swap(this.id);
      }
      return;
    }
    if (this.state === 'draw' && this.t > 0.26) {
      this.state = 'ready';
    }
    const doubleBarrel = weapon.both && weapon.id === 'shotgun',
      wantAds =
        canAct &&
        input.down.aim &&
        !doubleBarrel &&
        this.state !== 'reload' &&
        this.state !== 'holster' &&
        this.state !== 'heal' &&
        this.state !== 'throw' &&
        !player.sprinting;
    this.ads = clamp(this.ads + ((wantAds ? 1 : -1) * dt) / weapon.adsTime, 0, 1);
    player.ads = this.ads;
    player.adsFov = weapon.adsFov;
    if (canAct && this.state === 'ready') {
      if (input.hit.reload && ammo.mag < weapon.mag && ammo.reserve > 0 && weapon.kind !== 'beam') {
        this._reload(weapon);
      } else {
        if (input.hit.melee) {
          this.state = 'melee';
          this.t = 0;
          this.hitDone = false;
          if (this.cb.melee) {
            this.cb.melee();
          }
        } else {
          if (input.hit.grenade) {
            if (this.nades > 0 || this.free) {
              this.state = 'throw';
              this.t = 0;
              this.hitDone = false;
            } else {
              if (this.cb.need) {
                this.cb.need('grenade');
              }
            }
          } else {
            if (input.hit.heal) {
              if (this.medkits > 0 && player.hp < player.stats.hp) {
                this.state = 'heal';
                this.t = 0;
                this.hitDone = false;
              } else {
                if (this.cb.need) {
                  this.cb.need(this.medkits > 0 ? 'full' : 'medkit');
                }
              }
            }
          }
        }
      }
    }
    if (this.state === 'reload') {
      const progress = this.t / this.reloadT;
      if (!this.hitDone && progress >= 0.62) {
        this.hitDone = true;
        const needed = weapon.mag - ammo.mag,
          loaded = ammo.reserve === 1 / 0 ? needed : Math.min(needed, ammo.reserve);
        ammo.mag += loaded;
        if (ammo.reserve !== 1 / 0) {
          ammo.reserve -= loaded;
        }
      }
      if (progress >= 1) {
        this.state = 'ready';
      }
    } else if (this.state === 'melee') {
      if (!this.hitDone && this.t >= PLAYER.melee.time * 0.34) {
        this.hitDone = true;
        this._melee();
      }
      if (this.t >= PLAYER.melee.time) {
        this.state = 'ready';
      }
    } else if (this.state === 'throw') {
      if (!this.hitDone && this.t >= 0.2) {
        this.hitDone = true;
        this._throw();
      }
      if (this.t >= 0.5) {
        this.state = 'ready';
      }
    } else if (this.state === 'heal') {
      if (!this.hitDone && this.t >= PLAYER.medkit.time * 0.8) {
        this.hitDone = true;
        this.medkits--;
        const healed = player.heal(PLAYER.medkit.heal);
        if (this.cb.heal) {
          this.cb.heal(healed);
        }
        const pos = player.pos;
        this.fx.burst('heal', pos.x, pos.y + 1, pos.z, 16, 1.2, {
          radius: 0.5,
        });
      }
      if (this.t >= PLAYER.medkit.time) {
        this.state = 'ready';
      }
    }
    this.bloom = Math.max(0, this.bloom - dt * (weapon.kind === 'bullet' && !weapon.auto ? 5 : 7) * (1 + this.ads));
    const triggered = (canAct && (weapon.auto ? input.down.fire : input.hit.fire)) || (canAct && doubleBarrel && input.hit.aim);
    if (canAct && !weapon.auto && input.hit.fire) {
      this.want = 0.14;
    }
    this.want -= dt;
    const shouldFire = triggered || (this.want > 0 && !weapon.auto);
    this.beamOn = false;
    if (weapon.kind === 'beam') {
      this._beam(dt, weapon, ammo, canAct && input.down.fire && this.state === 'ready');
    } else if (weapon.charge) {
      this._charged(dt, weapon, ammo, canAct, input);
    } else if (shouldFire && this.state === 'ready' && this.cd <= 0) {
      if (ammo.mag > 0 || this.free) {
        this.want = 0;
        this._fire(weapon, ammo, doubleBarrel && input.hit.aim && !input.hit.fire ? 2 : 1);
      } else if (((this.want = 0), input.hit.fire && this.cb.dry && this.cb.dry(), ammo.reserve > 0)) {
        this._reload(weapon);
      } else if (input.hit.fire) {
        const fallbackSlot = [1, 2, 0].find(
          (slot) =>
            slot !== this.cur && this.slots[slot] && (this.ammo[this.slots[slot]].mag > 0 || this.ammo[this.slots[slot]].reserve > 0),
        );
        if (fallbackSlot !== void 0) {
          this.swapTo(fallbackSlot);
          if (this.cb.need) {
            this.cb.need('ammo');
          }
        }
      }
    }
    if (player.sprinting && (shouldFire || this.state === 'reload')) {
      player.sprinting = false;
    }
    if (this.state === 'ready' && ammo.mag <= 0 && ammo.reserve > 0 && weapon.kind !== 'beam' && this.cd <= -0.25 && !this.free) {
      this._reload(weapon);
    }
    this._animate(dt, weapon, view);
  }
  _reload(weapon) {
    this.state = 'reload';
    this.t = 0;
    this.hitDone = false;
    this.reloadT = weapon.reload;
    this.want = 0;
    if (this.cb.reload) {
      this.cb.reload(weapon.id, weapon.reload);
    }
  }
  _spread(weapon) {
    const player = this.player,
      move = clamp(player.speed / PLAYER.sprint, 0, 1) * (player.onGround ? 1 : 1.6) + (player.onGround ? 0 : 0.5);
    return (
      lerp(weapon.spread[0], weapon.spread[1], clamp(move * 0.55 + this.bloom / 6, 0, 1)) *
      lerp(1, weapon.pellets > 1 ? 0.8 : 0.25, this.ads) *
      (player.crouching && player.sliding <= 0 ? 0.75 : 1)
    );
  }
  get spread() {
    const weapon = this.W;
    return weapon ? this._spread(weapon) : 1;
  }
  _dir(spreadDeg, out) {
    const player = this.player,
      aim = player.aim(out);
    if (spreadDeg <= 0) {
      return aim;
    }
    const tilt = Math.sqrt(Math.random()) * spreadDeg * DEG2RAD4,
      around = Math.random() * Math.PI * 2;
    tmpVecA.set(0, 1, 0);
    tmpVecRight.cross(aim, tmpVecA).normalize();
    tmpVecUp.cross(tmpVecRight, aim).normalize();
    const rightK = Math.cos(around) * Math.sin(tilt),
      upK = Math.sin(around) * Math.sin(tilt),
      fwdK = Math.cos(tilt);
    return out.set(
      aim.x * fwdK + tmpVecRight.x * rightK + tmpVecUp.x * upK,
      aim.y * fwdK + tmpVecRight.y * rightK + tmpVecUp.y * upK,
      aim.z * fwdK + tmpVecRight.z * rightK + tmpVecUp.z * upK,
    );
  }
  _fire(weapon, ammo, count = 1) {
    const player = this.player,
      view = this.view,
      fx = this.fx,
      playerStats = player.stats;
    count = this.free ? count : Math.min(count, ammo.mag);
    if (!this.free) {
      ammo.mag -= count;
    }
    const rpm = weapon.rpm * (1 + this.frenzy * 0.05 * playerStats.frenzy);
    this.cd = 60 / rpm;
    const eye = player.eyePos(new pc.Vec3()),
      muzzle = view.muzzle(new pc.Vec3()),
      surgeK = player.surge > 0 ? 2 : 1;
    player.surge = 0;
    let spread = this._spread(weapon),
      hits = 0,
      kills = 0;
    for (let n = 0; n < count; n++) {
      if (weapon.kind === 'bullet') {
        const pellets = weapon.pellets || 1;
        for (let j = 0; j < pellets; j++) {
          const result = this._bullet(weapon, eye, muzzle, this._dir(spread, new pc.Vec3()), surgeK, j === 0);
          hits += result.hits;
          kills += result.kills;
        }
      } else {
        let dir = this._dir(spread, new pc.Vec3()),
          dist = 60,
          solidHit = this.level.solids.ray(eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, 120, 'shot'),
          mobHit = this.mobs.rayHit(eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, 120);
        if (solidHit) {
          dist = solidHit.t;
        }
        if (mobHit && mobHit.t < dist) {
          dist = mobHit.t;
        }
        dist = Math.max(dist, 6);
        const aimX = eye.x + dir.x * dist,
          aimY = eye.y + dir.y * dist + (weapon.kind === 'lob' ? dist * 0.045 : 0),
          aimZ = eye.z + dir.z * dist,
          dx = aimX - muzzle.x,
          dy = aimY - muzzle.y,
          dz = aimZ - muzzle.z,
          len = Math.hypot(dx, dy, dz) || 1,
          cluster = weapon.cluster || 1;
        for (let k = 0; k < cluster; k++) {
          const jitterX = cluster > 1 ? (Math.random() - 0.5) * 0.16 : 0,
            jitterZ = cluster > 1 ? (Math.random() - 0.5) * 0.16 : 0;
          this.shots.fire({
            x: muzzle.x,
            y: muzzle.y,
            z: muzzle.z,
            vx: (dx / len + jitterX) * weapon.speed,
            vy: (dy / len) * weapon.speed,
            vz: (dz / len + jitterZ) * weapon.speed,
            grav: weapon.gravity || 0,
            look: weapon.kind === 'lob' ? 'jar' : 'bolt',
            color: weapon.tracer,
            owner: 'player',
            dmg: weapon.dmg * surgeK * (cluster > 1 ? 0.5 : 1),
            blast: weapon.blast ? [weapon.blast[0] * (cluster > 1 ? 0.75 : 1), weapon.blast[1] * surgeK * (cluster > 1 ? 0.5 : 1)] : null,
            life: 4,
            homing: weapon.homing || 0,
            W: weapon,
            radius: weapon.kind === 'lob' ? 0.2 : 0.14,
            pool: weapon.pool || 0,
          });
        }
      }
    }
    const _ = count > 1 ? 1.5 : 1;
    view.kickV += weapon.kick * 46 * _;
    view.climbV += weapon.recoil[0] * 3.4 * _;
    view.twistV += (Math.random() - 0.5) * 60 * weapon.kick * 9;
    view.slideT = 1;
    view.spinTo += partTravel(weapon.id, 'spin');
    view.flashT = 0.05;
    view.heat = Math.min(1, view.heat + 0.12);
    if (weapon.id === 'rifle') {
      view.pumpT = 1;
    }
    player.kick(weapon.recoil[0] * lerp(1, 0.65, this.ads) * _, (Math.random() - 0.5) * 2 * weapon.recoil[1]);
    this.bloom = Math.min(6, this.bloom + weapon.bloom * _);
    fx.shake(weapon.kick * 0.9 * _);
    if (weapon.kind === 'bullet') {
      fx.burst('muzzle', muzzle.x, muzzle.y, muzzle.z, weapon.pellets > 1 ? 9 : 4, weapon.pellets > 1 ? 1.5 : 1, {
        dir: [player.aim(tmpVecA).x, tmpVecA.y, tmpVecA.z],
        angle: 22,
        flat: true,
      });
      if (weapon.pellets > 1 || !weapon.auto) {
        fx.burst(
          'gunsmoke',
          muzzle.x + tmpVecA.x * 0.5,
          muzzle.y + tmpVecA.y * 0.5,
          muzzle.z + tmpVecA.z * 0.5,
          weapon.pellets > 1 ? 4 : 2,
          1,
          {
            dir: [tmpVecA.x, tmpVecA.y + 0.2, tmpVecA.z],
            angle: 30,
          },
        );
      }
      fx.flash(muzzle.x, muzzle.y, muzzle.z, '#ffc070', weapon.pellets > 1 ? 5 : 3, 10, 0.06);
      if (view.parts.eject && weapon.id !== 'revolver' && weapon.id !== 'shotgun') {
        const ejectPos = view.eject(tmpVecRight);
        tmpVecUp.set(1, 0, 0);
        this.engine.camera.getWorldTransform().transformVector(tmpVecUp, tmpVecUp);
        fx.burst('shell', ejectPos.x, ejectPos.y, ejectPos.z, 1, 1, {
          dir: [tmpVecUp.x, tmpVecUp.y + 0.9, tmpVecUp.z],
          angle: 18,
          vel: [player.vel.x, 0, player.vel.z],
        });
      }
    } else {
      fx.burst('energy', muzzle.x, muzzle.y, muzzle.z, 6, 1, {
        colors: [weapon.tracer, '#fffbe8'],
        dir: [player.aim(tmpVecA).x, tmpVecA.y, tmpVecA.z],
        angle: 30,
      });
      fx.flash(muzzle.x, muzzle.y, muzzle.z, weapon.tracer, 3.5, 10, 0.08);
    }
    this.mobs.hear(player.pos.x, player.pos.z, weapon.id === 'arc' ? 25 : 55);
    if (this.cb.shot) {
      this.cb.shot(weapon, count, hits, kills);
    }
  }
  _bullet(weapon, eye, muzzle, dir, dmgK, first) {
    let fx = this.fx,
      level = this.level,
      playerStats = this.player.stats,
      solidHit = level.solids.ray(eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, weapon.range, 'shot'),
      maxDist = solidHit ? solidHit.t : weapon.range,
      worldHit = solidHit
        ? {
            x: solidHit.x,
            y: solidHit.y,
            z: solidHit.z,
            nx: solidHit.nx,
            ny: solidHit.ny,
            nz: solidHit.nz,
            solid: solidHit.solid,
            ground: solidHit.ground,
          }
        : null,
      endDist = maxDist,
      pierceLeft = 1 + (weapon.pierce || 0),
      _ = 0,
      skipMob = null,
      hits = 0,
      kills = 0,
      firstHit = true;
    for (; pierceLeft > 0; ) {
      const mobHit = this.mobs.rayHit(
        eye.x + dir.x * _,
        eye.y + dir.y * _,
        eye.z + dir.z * _,
        dir.x,
        dir.y,
        dir.z,
        maxDist - _,
        0,
        skipMob,
      );
      if (!mobHit) break;
      const dist = _ + mobHit.t,
        mob = mobHit.mob,
        falloffK = weapon.falloff ? lerp(1, weapon.falloff[2], smoothstep2(weapon.falloff[0], weapon.falloff[1], dist)) : 1,
        crit = playerStats.crit > 0 && Math.random() < playerStats.crit,
        result = this.mobs.damage(mob, weapon.dmg * falloffK * dmgK * (firstHit ? 1 : 0.7) * (crit ? 2 : 1), {
          zone: mobHit.zone,
          part: mobHit.part,
          headK: weapon.head * playerStats.weak,
          weakK: playerStats.weak,
          x: mobHit.x,
          y: mobHit.y,
          z: mobHit.z,
          dx: dir.x,
          dz: dir.z,
          owner: this.player,
          knock: weapon.knock || (weapon.pellets > 1 ? 2 : 1.2),
          crit: crit,
          weapon: weapon.id,
          burn: weapon.burn || 0,
          slow: playerStats.tar ? 1.6 + playerStats.tar : 0,
        });
      hits++;
      if (result.killed) {
        kills++;
      }
      fx.burst(result.crit ? 'crit' : 'hit', mobHit.x, mobHit.y, mobHit.z, result.crit ? 7 : 4, 1, {
        dir: [-dir.x, 0.4, -dir.z],
        angle: 55,
      });
      fx.burst('gib', mobHit.x, mobHit.y, mobHit.z, 2, 0.45, {
        colors: mob.colors,
        dir: [-dir.x, 0.6, -dir.z],
        angle: 50,
        speed: 0.6,
      });
      if (this.cb.hit) {
        this.cb.hit(mob, result, mobHit);
      }
      if (result.killed && weapon.refund && !this.free) {
        const ammo = this.ammo[weapon.id];
        ammo.mag = Math.min(weapon.mag, ammo.mag + 1);
      }
      if (firstHit && playerStats.ricochet > 0) {
        this._ricochet(mob, mobHit, weapon, playerStats.ricochet);
      }
      if (weapon.blast && weapon.kind === 'bullet') {
        this.mobs.blast(mobHit.x, mobHit.y, mobHit.z, weapon.blast[0], weapon.blast[1], {
          owner: this.player,
          skip: mob,
        });
        fx.explode(mobHit.x, mobHit.y, mobHit.z, weapon.blast[0] * 0.8);
      }
      firstHit = false;
      pierceLeft--;
      _ = dist + 0.05;
      skipMob = mob;
      endDist = dist;
      if (pierceLeft > 0) {
        endDist = maxDist;
      }
    }
    if ((pierceLeft > 0 || hits === 0) && ((endDist = maxDist), worldHit)) {
      const surf = worldHit.ground
        ? level.terrain.isWater(worldHit.x, worldHit.z)
          ? 'water'
          : 'ground'
        : (worldHit.solid && worldHit.solid.surf) || 'wood';
      fx.impact(surf, worldHit.x, worldHit.y, worldHit.z, worldHit.nx, worldHit.ny, worldHit.nz, weapon.pellets > 1 ? 0.6 : 1);
      if (worldHit.solid && worldHit.solid.ref && worldHit.solid.ref.hurt) {
        worldHit.solid.ref.hurt(weapon.dmg * dmgK, {
          owner: this.player,
          x: worldHit.x,
          y: worldHit.y,
          z: worldHit.z,
          dx: dir.x,
          dz: dir.z,
          weapon: weapon.id,
        });
      }
      if (weapon.blast && weapon.kind === 'bullet' && hits === 0) {
        this.mobs.blast(worldHit.x, worldHit.y, worldHit.z, weapon.blast[0], weapon.blast[1], {
          owner: this.player,
        });
        fx.explode(worldHit.x, worldHit.y, worldHit.z, weapon.blast[0] * 0.8);
      }
    }
    if (first || Math.random() < 0.6) {
      fx.tracer(
        muzzle.x,
        muzzle.y,
        muzzle.z,
        eye.x + dir.x * endDist,
        eye.y + dir.y * endDist,
        eye.z + dir.z * endDist,
        weapon.tracer,
        weapon.pellets > 1 ? 0.028 : weapon.id === 'rifle' ? 0.06 : 0.04,
        weapon.id === 'rifle' ? 380 : 230,
        weapon.id === 'rifle' ? 16 : 8,
      );
    }
    return {
      hits: hits,
      kills: kills,
    };
  }
  _ricochet(fromMob, hit, weapon, bounces) {
    let prevMob = fromMob,
      fromX = hit.x,
      fromY = hit.y,
      fromZ = hit.z,
      struck = /* @__PURE__ */ new Set([fromMob]);
    for (let i = 0; i < bounces; i++) {
      const mob = this.mobs.nearest(prevMob.x, prevMob.z, 8, (mob) => !struck.has(mob));
      if (!mob) {
        return;
      }
      const centre = this.mobs.centre(mob);
      this.fx.tracer(fromX, fromY, fromZ, centre.x, centre.y, centre.z, '#ffe9a8', 0.03, 200, 4);
      this.mobs.damage(mob, weapon.dmg * 0.5, {
        zone: 'body',
        owner: this.player,
        weapon: weapon.id,
        x: centre.x,
        y: centre.y,
        z: centre.z,
      });
      if (this.cb.hit) {
        this.cb.hit(
          mob,
          {
            dealt: Math.round(weapon.dmg * 0.5),
            killed: !mob.alive,
            crit: false,
            zone: 'body',
          },
          {
            x: centre.x,
            y: centre.y,
            z: centre.z,
          },
        );
      }
      struck.add(mob);
      prevMob = mob;
      fromX = centre.x;
      fromY = centre.y;
      fromZ = centre.z;
    }
  }
  _charged(dt, weapon, ammo, canAct, input) {
    const view = this.view;
    if (this.state !== 'ready') {
      this.charge = 0;
      return;
    }
    if (canAct && input.down.fire && (ammo.mag > 0 || this.free) && this.cd <= 0) {
      this.charge = Math.min(1, this.charge + dt / 1.1);
      view.heat = this.charge;
      if (Math.random() < dt * 40 * this.charge) {
        const muzzlePos = view.muzzle(tmpVecA);
        this.fx.burst('energy', muzzlePos.x, muzzlePos.y, muzzlePos.z, 1, 0.6 + this.charge, {
          colors: [weapon.tracer, '#fffbe8'],
          speed: 0.4,
        });
      }
    } else if (this.charge > 0) {
      const charge = this.charge;
      this.charge = 0;
      const spent = this.free ? 0 : Math.min(ammo.mag, 1 + Math.round(charge * 3)),
        boosted = {
          ...weapon,
          dmg: weapon.dmg * (1 + charge * 4.5),
          blast: [weapon.blast[0] * (1 + charge * 1.6), weapon.blast[1] * (1 + charge * 4)],
          kick: weapon.kick * (1 + charge * 2),
          recoil: [weapon.recoil[0] * (1 + charge * 2), weapon.recoil[1]],
        };
      ammo.mag -= Math.max(0, spent - 1);
      this._fire(boosted, ammo, 1);
    } else {
      if (ammo.mag <= 0 && ammo.reserve > 0 && canAct && input.hit.fire) {
        this._reload(weapon);
      }
    }
  }
  _beam(dt, weapon, ammo, firing) {
    const player = this.player,
      view = this.view,
      fx = this.fx,
      playerStats = player.stats;
    if (!firing || ammo.mag <= 0) {
      this.sinceBeam = (this.sinceBeam || 0) + dt;
      if (this.sinceBeam > weapon.regenDelay) {
        ammo.mag = Math.min(weapon.mag, ammo.mag + weapon.regen * dt);
      }
      view.heat = Math.max(0, view.heat - dt * 2);
      if (firing && ammo.mag <= 0 && this.input.hit.fire && this.cb.dry) {
        this.cb.dry();
      }
      return;
    }
    this.sinceBeam = 0;
    this.beamOn = true;
    if (!this.free) {
      ammo.mag = Math.max(0, ammo.mag - weapon.drain * dt);
    }
    view.heat = 1;
    view.spinTo += 720 * dt;
    this.beamAcc += dt;
    const tick = 0.08;
    if (this.beamAcc < tick) {
      return;
    }
    this.beamAcc -= tick;
    let eye = player.eyePos(new pc.Vec3()),
      aim = player.aim(new pc.Vec3()),
      muzzle = view.muzzle(new pc.Vec3()),
      target = null,
      targetPos = new pc.Vec3(),
      _ = this.mobs.rayHit(eye.x, eye.y, eye.z, aim.x, aim.y, aim.z, weapon.range, 0.25),
      solidHit = this.level.solids.ray(eye.x, eye.y, eye.z, aim.x, aim.y, aim.z, weapon.range, 'shot');
    if (_ && (!solidHit || _.t < solidHit.t)) {
      target = _.mob;
      targetPos.set(_.x, _.y, _.z);
    } else {
      let bestDot = 0.965;
      for (const mob of this.mobs.list) {
        if (!mob.alive) continue;
        const centre = this.mobs.centre(mob, tmpVecA),
          dx = centre.x - eye.x,
          dy = centre.y - eye.y,
          dz = centre.z - eye.z,
          dist = Math.hypot(dx, dy, dz);
        if (dist > weapon.range) continue;
        const dot = (dx * aim.x + dy * aim.y + dz * aim.z) / dist;
        if (dot > bestDot && this.level.solids.sees(eye.x, eye.y, eye.z, centre.x, centre.y, centre.z)) {
          bestDot = dot;
          target = mob;
          targetPos.copy(centre);
        }
      }
    }
    const tickDmg = weapon.dmg * tick;
    if (target) {
      let from = muzzle,
        chainMob = target,
        dmgK = 1,
        struck = /* @__PURE__ */ new Set();
      for (let link = 0; link <= weapon.chain[0] && chainMob; link++) {
        const pos = link === 0 ? targetPos : this.mobs.centre(chainMob, new pc.Vec3());
        fx.bolt(from.x, from.y, from.z, pos.x, pos.y, pos.z, link ? weapon.tracer : '#fffbe8', link ? 0.05 : 0.07, 0.09, 0.3);
        if (link === 0) {
          fx.bolt(from.x, from.y, from.z, pos.x, pos.y, pos.z, weapon.tracer, 0.12, 0.07, 0.4);
        }
        const result = this.mobs.damage(chainMob, tickDmg * dmgK, {
          zone: 'body',
          owner: player,
          weapon: weapon.id,
          x: pos.x,
          y: pos.y,
          z: pos.z,
          stun: weapon.stun || 0,
          slow: playerStats.tar ? 1.6 : 0,
          quiet: true,
        });
        if (Math.random() < 0.5) {
          fx.burst('energy', pos.x, pos.y, pos.z, 2, 0.9, {
            colors: [weapon.tracer, '#fffbe8'],
          });
        }
        if (this.cb.hit) {
          this.cb.hit(
            chainMob,
            result,
            {
              x: pos.x,
              y: pos.y,
              z: pos.z,
            },
            true,
          );
        }
        struck.add(chainMob);
        from = pos.clone ? pos.clone() : pos;
        dmgK *= weapon.chain[2];
        chainMob = this.mobs.nearest(chainMob.x, chainMob.z, weapon.chain[1], (mob) => !struck.has(mob));
      }
    } else {
      const dist = solidHit ? solidHit.t : weapon.range,
        endX = eye.x + aim.x * dist,
        endY = eye.y + aim.y * dist,
        endZ = eye.z + aim.z * dist;
      fx.bolt(muzzle.x, muzzle.y, muzzle.z, endX, endY, endZ, weapon.tracer, 0.05, 0.08, 0.5);
      if (solidHit) {
        fx.burst('spark', endX, endY, endZ, 3, 1, {
          dir: [solidHit.nx, solidHit.ny + 0.3, solidHit.nz],
          angle: 60,
        });
        if (solidHit.solid && solidHit.solid.ref && solidHit.solid.ref.hurt) {
          solidHit.solid.ref.hurt(tickDmg, {
            owner: player,
            x: endX,
            y: endY,
            z: endZ,
            weapon: weapon.id,
          });
        }
      }
    }
    fx.flash(muzzle.x, muzzle.y, muzzle.z, weapon.tracer, 2.2, 8, 0.1);
    player.kick(weapon.recoil[0], (Math.random() - 0.5) * weapon.recoil[1]);
    view.kickV += 0.4;
    view.twistV += (Math.random() - 0.5) * 40;
    this.mobs.hear(player.pos.x, player.pos.z, 25);
    if (this.cb.shot) {
      this.cb.shot(weapon, 0, target ? 1 : 0, 0, true);
    }
  }
  _melee() {
    let player = this.player,
      melee = PLAYER.melee,
      eye = player.eyePos(tmpVecA),
      aim = player.aim(new pc.Vec3()),
      landed = false;
    for (const mob of this.mobs.list) {
      if (!mob.alive) continue;
      const centre = this.mobs.centre(mob, tmpVecRight),
        dx = centre.x - eye.x,
        dy = centre.y - eye.y,
        dz = centre.z - eye.z,
        dist = Math.hypot(dx, dy, dz);
      if (dist - mob.r > melee.range || (dx * aim.x + dy * aim.y + dz * aim.z) / dist < melee.arc) continue;
      const result = this.mobs.damage(mob, melee.dmg * player.stats.dmg, {
        zone: 'body',
        owner: player,
        weapon: 'melee',
        x: centre.x,
        y: centre.y,
        z: centre.z,
        dx: aim.x,
        dz: aim.z,
        knock: melee.knock,
        stun: 0.35,
      });
      this.fx.burst('hit', centre.x, centre.y, centre.z, 6, 1.3);
      if (this.cb.hit) {
        this.cb.hit(mob, result, {
          x: centre.x,
          y: centre.y,
          z: centre.z,
        });
      }
      landed = true;
    }
    const solidHit = this.level.solids.ray(eye.x, eye.y, eye.z, aim.x, aim.y, aim.z, melee.range, 'shot');
    if (solidHit && solidHit.solid) {
      this.fx.impact(solidHit.solid.surf || 'wood', solidHit.x, solidHit.y, solidHit.z, solidHit.nx, solidHit.ny, solidHit.nz, 1.2);
      if (solidHit.solid.ref && solidHit.solid.ref.hurt) {
        solidHit.solid.ref.hurt(melee.dmg, {
          owner: player,
          x: solidHit.x,
          y: solidHit.y,
          z: solidHit.z,
          weapon: 'melee',
        });
      }
      landed = true;
    }
    if (landed) {
      this.fx.shake(0.22);
    }
    if (this.cb.sfx) {
      this.cb.sfx(landed ? 'melee_hit' : 'melee');
    }
  }
  _throw() {
    const player = this.player,
      nade = PLAYER.grenade,
      eye = player.eyePos(new pc.Vec3()),
      aim = player.aim(new pc.Vec3());
    if (!this.free) {
      this.nades--;
    }
    tmpVecA.set(-0.25, -0.1, 0);
    this.engine.camera.getWorldTransform().transformVector(tmpVecA, tmpVecA);
    this.shots.fire({
      x: eye.x + tmpVecA.x + aim.x * 0.5,
      y: eye.y + tmpVecA.y + aim.y * 0.5,
      z: eye.z + tmpVecA.z + aim.z * 0.5,
      vx: aim.x * nade.speed + player.vel.x * 0.5,
      vy: aim.y * nade.speed + 4.2,
      vz: aim.z * nade.speed + player.vel.z * 0.5,
      grav: 17,
      look: 'jar',
      color: '#b06bff',
      owner: 'player',
      dmg: 0,
      blast: [nade.radius, nade.dmg * player.stats.dmg],
      life: 4,
      radius: 0.2,
      W: {
        id: 'nade',
      },
    });
    if (this.cb.throw) {
      this.cb.throw();
    }
  }
  _animate(dt, weapon, view) {
    const player = this.player,
      input = this.input,
      sway = this.sway,
      parts = view.parts,
      rest = view.rest,
      fovK = Math.tan(player.fovBase * 0.5 * DEG2RAD4) / Math.tan(VIEW.gunFov * 0.5 * DEG2RAD4);
    if (fovK !== this._K) {
      this._K = fovK;
      this.viewRoot.setLocalScale(fovK, fovK, 1);
    }
    const spring = (value, vel, stiffness, damping) => {
      vel += (-value * stiffness - vel * damping) * dt;
      return [value + vel * dt, vel];
    };
    [view.kick, view.kickV] = spring(view.kick, view.kickV, 210, 19);
    [view.climb, view.climbV] = spring(view.climb, view.climbV, 150, 15);
    [view.twist, view.twistV] = spring(view.twist, view.twistV, 170, 14);
    const canLook = input.live && !player.frozen,
      lookX = canLook ? clamp(input.dx, -60, 60) : 0,
      lookY = canLook ? clamp(input.dy, -60, 60) : 0;
    sway.vx += (-lookX * 0.9 - sway.x * 90 - sway.vx * 13) * dt;
    sway.vy += (-lookY * 0.9 - sway.y * 90 - sway.vy * 13) * dt;
    sway.x += sway.vx * dt;
    sway.y += sway.vy * dt;
    const hipK = 1 - this.ads * 0.88,
      _ = player.bob * hipK,
      bobPhase = player.bobT;
    this.idle += dt;
    let hip = weapon.hip || VIEW.hip,
      x = lerp(hip[0], view.adsPos.x, this.ads),
      posY = lerp(hip[1], view.adsPos.y, this.ads),
      posZ = lerp(hip[2], view.adsPos.z, this.ads),
      y = 0,
      yaw = 0,
      roll = 0;
    x += Math.cos(bobPhase) * 0.012 * _ + sway.x * 9e-4 * hipK;
    posY +=
      Math.sin(bobPhase * 2) * 0.01 * _ +
      Math.sin(this.idle * 1.3) * 25e-4 * hipK -
      sway.y * 7e-4 * hipK +
      player.dip * 0.012 -
      (player.onGround ? 0 : clamp(player.vel.y * 4e-3, -0.03, 0.03));
    yaw += sway.x * 0.05 * hipK;
    y += sway.y * 0.04 * hipK;
    roll += sway.x * 0.07 * hipK - player.roll * 0.8;
    posZ += view.kick * 0.9;
    y += view.climb * lerp(1, 0.45, this.ads);
    roll += view.twist * 0.08;
    posY += view.kick * 0.12;
    const run = (this._run = lerp(this._run || 0, player.sprinting && this.state === 'ready' ? 1 : 0, Math.min(1, dt * 9)));
    x -= run * 0.07;
    posY -= run * 0.05;
    yaw += run * 32;
    y -= run * 6;
    roll += run * 10;
    if (player.sliding > 0) {
      roll -= 14;
    }
    let magK = 0,
      breakK = 0,
      armK = 0;
    if (this.state === 'draw') {
      const drop = 1 - easeOutBack(clamp(this.t / 0.26, 0, 1));
      posY -= drop * 0.32;
      y -= drop * 40;
    } else if (this.state === 'holster') {
      const k = clamp(this.t / 0.13, 0, 1);
      posY -= k * k * 0.32;
      y -= k * 30;
    } else if (this.state === 'reload') {
      const k = clamp(this.t / this.reloadT, 0, 1),
        swing = Math.sin(Math.min(1, k * 1.15) * Math.PI);
      posY -= swing * 0.07;
      y += swing * 22;
      roll += swing * 24;
      yaw -= swing * 12;
      if (parts.break) {
        breakK = k < 0.18 ? k / 0.18 : k > 0.8 ? (1 - k) / 0.2 : 1;
        if (this._lastK < 0.3 && k >= 0.3) {
          this._ejectShells(view, 2);
        }
      } else {
        if (parts.mag) {
          magK = k < 0.22 ? k / 0.22 : k < 0.5 ? 1 : k < 0.68 ? 1 - (k - 0.5) / 0.18 : 0;
          armK = magK;
        } else {
          if (weapon.id === 'revolver') {
            view.spinTo += 900 * dt * (k < 0.7 ? 1 : 0);
            if (this._lastK < 0.25 && k >= 0.25) {
              this._ejectShells(view, 6);
            }
          }
        }
      }
      if (k > 0.82 && k < 0.95) {
        view.slideT = Math.max(view.slideT, 0.9);
      }
      this._lastK = k;
    } else if (this.state === 'melee') {
      const k = clamp(this.t / PLAYER.melee.time, 0, 1),
        swing = Math.sin(Math.min(1, k * 2.4) * Math.PI);
      posZ -= swing * 0.34;
      x -= swing * 0.16;
      roll += swing * 62;
      y -= swing * 14;
      yaw += swing * 24;
    } else if (this.state === 'throw') {
      const k = clamp(this.t / 0.5, 0, 1),
        swing = Math.sin(k * Math.PI);
      posY -= swing * 0.1;
      roll -= swing * 14;
      x += swing * 0.04;
    } else if (this.state === 'heal') {
      const k = clamp(this.t / PLAYER.medkit.time, 0, 1),
        swing = Math.sin(k * Math.PI);
      posY -= swing * 0.36;
      y -= swing * 30;
    }
    view.holder.setLocalPosition(x, posY, posZ);
    view.holder.setLocalEulerAngles(y, yaw, roll);
    const scoped = weapon.scope && this.ads > 0.92;
    this.scoped = scoped;
    view.gun.enabled = !scoped;
    view.slideT = Math.max(0, view.slideT - dt * 14);
    if (parts.slide) {
      parts.slide.setLocalPosition(rest.slide.p.x, rest.slide.p.y, rest.slide.p.z - partTravel(weapon.id, 'slide') * view.slideT);
    }
    view.pumpT = Math.max(0, view.pumpT - dt * 2.2);
    if (parts.pump) {
      const pump = view.pumpT > 0 ? Math.sin(clamp(1 - view.pumpT, 0, 1) * Math.PI) : 0;
      parts.pump.setLocalPosition(rest.pump.p.x, rest.pump.p.y, rest.pump.p.z - partTravel(weapon.id, 'pump') * pump);
    }
    view.spinA = lerp(view.spinA, view.spinTo, Math.min(1, dt * 22));
    if (parts.spin) {
      parts.spin.setLocalEulerAngles(rest.spin.r.x, rest.spin.r.y, rest.spin.r.z + view.spinA);
    }
    if (parts.mag) {
      parts.mag.setLocalPosition(rest.mag.p.x, rest.mag.p.y - partTravel(weapon.id, 'mag') * magK, rest.mag.p.z);
    }
    if (parts.break) {
      parts.break.setLocalEulerAngles(rest.break.r.x + partTravel(weapon.id, 'break') * breakK, rest.break.r.y, rest.break.r.z);
    }
    if (parts.arm_l) {
      parts.arm_l.setLocalPosition(
        rest.arm_l.p.x,
        rest.arm_l.p.y - 0.12 * armK - (this.state === 'throw' ? Math.sin(clamp(this.t / 0.5, 0, 1) * Math.PI) * 0.3 : 0),
        rest.arm_l.p.z,
      );
    }
    view.heat = Math.max(0, view.heat - dt * 0.9);
    const ammo = this.ammo[this.id],
      glow = weapon.kind === 'beam' ? 0.5 + 0.5 * (ammo.mag / weapon.mag) + view.heat * 0.8 : 0.75 + view.heat * 1.4 + this.charge * 1.5;
    for (const glowSet of view.glowMats) {
      const intensity = glow * (0.92 + 0.08 * Math.sin(this.idle * 5 + glowSet.ph));
      if (Math.abs(intensity - glowSet.k) > 0.03) {
        glowSet.k = intensity;
        for (const entry of glowSet.mis) {
          entry.m.emissiveIntensity = entry.base * intensity;
          entry.m.update();
        }
      }
    }
    view.flashT -= dt;
    const flashOn = view.flashT > 0 && !scoped;
    if (view.flash.enabled !== flashOn) {
      view.flash.enabled = flashOn;
    }
    if (flashOn) {
      const scale =
        (0.75 + Math.random() * 0.6) *
        (weapon.pellets > 1 ? 1.7 : weapon.id === 'rifle' || weapon.id === 'launcher' ? 1.45 : weapon.id === 'nailer' ? 0.8 : 1);
      view.flash.setLocalScale(scale, scale, scale);
      view.flash.setLocalEulerAngles(0, 0, Math.random() * 360);
    }
  }
  _ejectShells(view, count) {
    const pos = view.eject(tmpVecRight);
    this.fx.burst('shell', pos.x, pos.y, pos.z, count, count === 2 ? 1.6 : 1, {
      dir: [0, 1, 0],
      angle: 50,
      speed: 0.6,
      colors: count === 2 ? ['#c8321c', '#a02818', '#d8a83a'] : void 0,
    });
    if (this.cb.sfx) {
      this.cb.sfx('shell');
    }
  }
}
export { weaponStats, Arsenal };
