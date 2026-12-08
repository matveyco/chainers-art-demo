import { mulberry32, clamp, lerp } from '../core/util.js';
import { ZONES, JOBS, THREAT, MOBS, PLAYER, SOLO_BONUS, xpToNext, PERKS, SUPPORTS, WOUNDS, TROOP_ORDER, tierK } from './config.js';
import { lossShare } from './meta.js';
import { pc } from '../world/engine.js';
var TAU3 = Math.PI * 2;
// Game seconds the level-up panel waits after a boss kill: the 2.4 s buckle, the collapse and
// a beat to see the pieces fall.
var BOSS_PERK_HOLD = 3.4;
var PICKUPS = {
  scrap: {
    model: 'pk_scrap',
    color: '#e0a01c',
  },
  shard: {
    model: 'pk_shard',
    color: '#3fe0d0',
  },
  ammo: {
    model: 'pk_ammo',
    color: '#ffd75a',
  },
  health: {
    model: 'pk_medkit',
    color: '#9fe08a',
  },
  nade: {
    model: 'pk_nade',
    color: '#b06bff',
  },
  medkit: {
    model: 'pk_medkit',
    color: '#9fe08a',
  },
};
class Run {
  // offer: the camp as the mission generator wants it (meta.offerFor). plan: the squad sent (meta.plan), or null
  // when a script starts a mission without one.
  constructor(game, offer, plan = null) {
    this.g = game;
    this.offer = offer;
    this.plan = plan;
    this.zone = ZONES[offer.zone];
    this.def = JOBS[offer.type];
    this.threat = offer.threat;
    this.r = mulberry32((offer.seed ^ 20973) >>> 0);
    this.step = 0;
    this.time = 0;
    this.over = null;
    this.xp = 0;
    this.level = 1;
    this.perks = {};
    this.pending = 0;
    this.perkHoldT = 0;
    this.rerolls = 0;
    this.scrap = 0;
    this.shard = 0;
    this.kills = 0;
    this.dmgDone = 0;
    this.pickups = [];
    this.use = [];
    this.marks = [];
    this.breakables = [];
    this.packT = 26;
    this.holdT = 0;
    this.waveT = 0;
    this.wave = 0;
    this.lastWave = false;
    this.lanes = null;
    this.nests = [];
    this.target = null;
    this.prisoner = null;
    this.downT = 0;
    this.combo = 0;
    this.comboT = 0;
    this.bestCombo = 0;
    this.banner = null;
    // fight stats for the result card
    this.shots = 0;
    this.hits = 0;
    this.headHits = 0;
    this.weakHits = 0;
    this.headKills = 0;
    this.volleyKills = 0;
    // what moves the wounded count (WOUNDS): events with their share and a line for the result's cause
    this.events = [];
    this.woundAdd = 0;
    this._initLoop();
  }
  // The squad's side of the mission: the camp, the supports the troops buy and the live wounded estimate.
  // These are the fields of the data contract the HUD reads (game.run.camp / supports / wounded / heroes).
  _initLoop() {
    const plan = this.plan,
      meta = this.g.meta,
      info = this.offer.camp ? meta.campInfo(this.offer.camp) : null;
    this.info = info;
    // the contract's fields, plus what a win pays (for the Tab overlay's stakes)
    this.camp = info
      ? { id: info.id, name: info.name, level: info.level, tier: info.tier, power: info.power, relics: info.relics, xp: info.xp }
      : null;
    this.baseLoss = plan ? lossShare(plan.power, plan.enemy, true) : 0;
    const troops = plan ? plan.count : 0;
    // The haul is filled even when only heroes went (they carry too); supports.haul is the same object.
    this.haul = { carried: 0, cap: plan ? plan.haulCap : 0 };
    this.supports = troops
      ? {
          stand: { left: plan.stands, total: plan.stands },
          volley: { left: plan.volleys, total: plan.volleys, called: false },
          haul: this.haul,
        }
      : null;
    // Seeded with the starting estimate, so the HUD gets no +1 chips before anything has happened.
    const start = this._woundCounts(this.woundShare(true));
    this.wounded = {
      count: start.count,
      byType: start.byType,
      forecast: plan ? plan.about : 0,
    };
    this._woundT = 0;
  }
  get stepIndex() {
    return this.step;
  }
  // The hero squad mates as the HUD wants them.
  get heroes() {
    const player = this.g.player;
    return this.g.squad.heroes.map((mate) => ({
      id: mate.heroId,
      name: mate.name,
      cls: mate.cls,
      hp: Math.max(0, Math.round(mate.hp)),
      maxHp: mate.maxHp,
      down: mate.down,
      bleed: mate.down && !mate.out ? Math.max(0, mate.bleed) : 0,
      dist: Math.round(Math.hypot(mate.pos.x - player.pos.x, mate.pos.z - player.pos.z)),
    }));
  }
  start() {
    const game = this.g,
      level = game.level,
      mobs = game.mobs,
      threat = this.threat,
      tier = this.zone.tier;
    mobs.scale = {
      hp: THREAT.hp[threat] * (1 + (tier - 1) * 0.15),
      dmg: THREAT.dmg[threat] * (1 + (tier - 1) * 0.12),
    };
    mobs.maxAlive = THREAT.maxAlive[threat];
    mobs.bakeNav();
    const goals = level.goals;
    for (const site of level.sites) {
      if (site.kind === 'drop') continue;
      const isGoal = goals.includes(site),
        guardBudget = THREAT.guard[threat] * (isGoal ? 1.15 : site.kind === 'shrine' ? 0.45 : 0.7) * (site.kind === 'arena' ? 0.5 : 1);
      this._guards(site, guardBudget);
      if (site.kind === 'den') {
        const mouth = site.at.mouth;
        this.target = mobs.spawn(this.zone.elite, mouth.x, mouth.z, {
          alpha: true,
          hpK: (1.5 + 0.3 * threat) / 2.4,
          home: {
            x: site.x,
            z: site.z,
            r: 6,
          },
          tag: 'alpha',
        });
      } else if (site.kind === 'arena') {
        this.target = mobs.spawn(this.zone.boss, site.x, site.z, {
          home: {
            x: site.x,
            z: site.z,
            r: 5,
          },
          tag: 'boss',
          scale: 1,
        });
      } else if (site.kind === 'nest') {
        const nest = mobs.spawn('nest', site.x, site.z, {
          home: {
            x: site.x,
            z: site.z,
            r: 0,
          },
          tag: 'nest',
          scale: 1,
          yaw: this.r() * 360,
          hpK: 0.8 + threat * 0.2,
        });
        nest.summons = this._cheap();
        this.nests.push(nest);
      } else {
        if (site.kind === 'cage') {
          this._cage(site);
        } else {
          if (site.kind === 'shrine') {
            this._shrine(site);
          } else {
            if (site.kind === 'cache') {
              this._chest(site);
            } else {
              if (site.kind === 'ruins') {
                this._ammoCrate(site.at.ammo, site);
              }
            }
          }
        }
      }
    }
    const drop = level.drop;
    this.beacon = {
      x: drop.at.beaconPos.x,
      z: drop.at.beaconPos.z,
      lit: false,
    };
    for (const barrel of level.booms || []) {
      this._barrel(barrel);
    }
    level.root.find((node) => node.name === 'fp_crate' && node.solid).forEach((node) => this._crate(node));
    level.root.find((node) => node.name === 'fp_crate_ammo' && node.solid && !node._ammo).forEach((node) => this._ammoCrate(node, null));
    this._goalMarks();
    this.say(this.def.verb, this.camp ? `${this.camp.name} \xB7 Level ${this.camp.level} \xB7 ${this.zone.name}` : this.zone.name);
    mobs.cb.intro = (mob) => this._intro(mob);
  }
  // An elite, alpha or boss has seen you: its name on the banner (the roar comes from the mob).
  _intro(mob) {
    if (this.g.run !== this || this.over) {
      return;
    }
    const def = mob.def;
    // The job's own target gets one banner: its title and what to do, not two in a row.
    const hint = mob === this.target ? this._targetHint() : '';
    if (hint) {
      this._targetSaid = true;
    }
    this.say(def.name, [mob.alpha ? 'The pack leader' : def.title || '', hint].filter(Boolean).join(' \xB7 '));
    if (def.boss) {
      this.g.hud.boss(mob);
    }
    this.g.fx.shake(def.boss ? 0.5 : 0.25);
  }
  _targetHint() {
    return !this.target ? '' : this.target.def.boss ? 'Shoot the glowing sores' : 'Bring it down';
  }
  // What nests breed: the land's fodder.
  _cheap() {
    return this.zone.fodder || this.zone.mobs[0][0];
  }
  // Spend a budget on a group: optionally the land's elite (half the time, or 'always'), then
  // weighted picks from the land's table. A bigger beast is only bought if fodder still fits
  // beside it, so small budgets buy groups (three wolves, or a quillback with a wolf) rather
  // than one lone beast; after a pick the same kind is less likely, so groups mix. Turrets
  // (`still`) only stand guard.
  compose(budget, allowElite = false, guard = false) {
    const zone = this.zone,
      fodder = zone.fodder || zone.mobs[0][0],
      fodderCost = MOBS[fodder].cost,
      weights = new Map(zone.mobs),
      pack = [];
    let left = budget;
    if (allowElite && budget >= MOBS[zone.elite].cost + 2 * fodderCost && (allowElite === 'always' || this.r() < 0.5)) {
      pack.push(zone.elite);
      left -= MOBS[zone.elite].cost;
    }
    for (let tries = 0; left > fodderCost - 0.5 && tries < 30; tries++) {
      const affordable = zone.mobs.filter(([kind]) => {
        const def = MOBS[kind];
        if (def.cost > left + 0.5 || (def.still && !guard)) return false;
        return kind === fodder || left - def.cost >= fodderCost - 0.5 || left < 2 * fodderCost;
      });
      if (!affordable.length) break;
      let totalWeight = 0;
      for (const [kind] of affordable) {
        totalWeight += weights.get(kind);
      }
      let roll = this.r() * totalWeight,
        kind = affordable[0][0];
      for (const [entryKind] of affordable) {
        roll -= weights.get(entryKind);
        if (roll <= 0) {
          kind = entryKind;
          break;
        }
      }
      weights.set(kind, weights.get(kind) * 0.45);
      const mobDef = MOBS[kind],
        packRange = mobDef.pack || [1, 1],
        count = Math.max(
          1,
          Math.min(Math.floor((left + 0.5) / mobDef.cost), packRange[0] + Math.floor(this.r() * (packRange[1] - packRange[0] + 1))),
        );
      for (let j = 0; j < count; j++) {
        pack.push(kind);
      }
      left -= count * mobDef.cost;
    }
    return pack;
  }
  _guards(site, budget) {
    const mobs = this.g.mobs;
    this.compose(budget, this.threat >= 3 && site.kind !== 'den' && site.kind !== 'arena', true).forEach((kind, index) => {
      for (let attempt = 0; attempt < 10; attempt++) {
        const angle = this.r() * TAU3,
          dist = 3 + this.r() * (site.r * 0.9),
          x = site.x + Math.sin(angle) * dist,
          z = site.z + Math.cos(angle) * dist;
        if (mobs.freeSpot(x, z, MOBS[kind].r * (MOBS[kind].scale || 1))) {
          mobs.spawn(kind, x, z, {
            home: {
              x: site.x,
              z: site.z,
              r: Math.min(site.r, 9),
            },
          });
          break;
        }
      }
    });
  }
  _shrine(site) {
    const shrine = site.at.shrine;
    this.use.push({
      x: site.x,
      z: site.z,
      y: 1.2,
      r: 3.4,
      label: 'Touch the shrine',
      hold: 0.6,
      once: true,
      site: site,
      mark: {
        kind: 'shrine',
        x: site.x,
        z: site.z,
        y: 3,
      },
      fn: () => {
        this.g.fx.burst('sparkle', site.x, site.y + 2.2, site.z, 26, 1.6, {
          radius: 1.2,
        });
        this.g.fx.ring(site.x, site.y + 0.1, site.z, 0.5, 5, {
          color: '#3fe0d0',
          life: 0.6,
          width: 0.3,
        });
        this.g.sfx.play('shrine');
        const shard = shrine.findByName('bob_shard');
        if (shard) {
          this.g.fx.shrinkAway(shard, 0.5, () => {
            shard.enabled = false;
          });
        }
        this.pending++;
        this._offerPerk('The shrine answers');
      },
    });
  }
  _chest(site) {
    const chest = site.at.chest;
    this.use.push({
      x: site.x,
      z: site.z,
      y: 0.6,
      r: 3,
      label: 'Open the chest',
      hold: 0.5,
      once: true,
      site: site,
      mark: {
        kind: 'chest',
        x: site.x,
        z: site.z,
        y: 1.6,
      },
      fn: () => {
        const lid = chest.findByName('lid'),
          game = this.g;
        if (lid) {
          const baseAngles = lid.getLocalEulerAngles().clone();
          game.fx.tween(0.45, (progress) =>
            lid.setLocalEulerAngles(baseAngles.x - 105 * (1 - (1 - progress) * (1 - progress)), baseAngles.y, baseAngles.z),
          );
        }
        game.sfx.play('chest_open');
        game.fx.burst('sparkle', site.x, site.y + 1, site.z, 20, 1.5, {
          radius: 0.6,
        });
        game.fx.burst('confetti', site.x, site.y + 1, site.z, 14, 1);
        const threat = this.threat,
          scrap = Math.round((38 + this.r() * 26) * THREAT.scrap[threat] * this.zone.tier);
        this.dropLoot(
          site.x,
          site.y + 0.9,
          site.z,
          {
            scrap: scrap,
            shard: this.r() < 0.35 + threat * 0.08 ? 1 : 0,
            ammo: 1,
            health: 1,
            medkit: this.r() < 0.4 ? 1 : 0,
            nade: this.r() < 0.4 ? 1 : 0,
          },
          2.2,
        );
      },
    });
  }
  _ammoCrate(node, site) {
    if (!node) {
      return;
    }
    node._ammo = true;
    const pos = node.getPosition();
    this.use.push({
      x: pos.x,
      z: pos.z,
      y: pos.y + 0.5,
      r: 2.8,
      label: 'Take ammunition',
      hold: 0.35,
      once: true,
      site: site,
      mark: site
        ? {
            kind: 'ammo',
            x: pos.x,
            z: pos.z,
            y: 1.4,
          }
        : null,
      can: () => (this.g.arsenal.needsAmmo() ? null : 'Ammunition is full'),
      fn: () => {
        this.g.arsenal.refill(1);
        this.g.sfx.play('ammo');
        this.g.hud.toast('Ammunition refilled');
        this.g.fx.burst('shell', pos.x, pos.y + 0.7, pos.z, 8, 1.2, {
          dir: [0, 1, 0],
          angle: 40,
        });
      },
    });
  }
  _cage(site) {
    const game = this.g,
      cage = site.at.cage;
    this.prisoner = game.squad.prisoner(site.x, site.z);
    this.cage = {
      s: site,
      open: false,
    };
    this.use.push({
      x: site.x,
      z: site.z,
      y: 1.2,
      r: 3.6,
      label: 'Break the lock',
      hold: 3.2,
      once: true,
      site: site,
      can: () => {
        this.step >= 1;
        return null;
      },
      fn: () => {
        this.cage.open = true;
        const door = cage.findByName('door');
        if (door) {
          const baseAngles = door.getLocalEulerAngles().clone();
          game.fx.tween(0.5, (progress) => door.setLocalEulerAngles(baseAngles.x, baseAngles.y - 110 * progress, baseAngles.z));
        }
        if (cage.solid) {
          game.level.solids.remove(cage.solid);
          cage.solid = null;
        }
        game.fx.burst('spark', site.x, site.y + 1.2, site.z, 16, 1.4);
        game.fx.burst('chips', site.x, site.y + 1, site.z, 12, 1.3);
        game.sfx.play('unlock');
        if (this.prisoner) {
          game.squad.free(this.prisoner);
        }
        this.say('Freed!', this.prisoner ? `${this.prisoner.name} fights with you now` : '');
        if (this.def === JOBS.rescue) {
          this._advance(2);
        }
      },
      onHold: () => {
        if (!this._lockWave) {
          this._lockWave = true;
          this._pack(THREAT.pack[this.threat] * 0.8, site, 'The camp is waking up');
        }
      },
    });
  }
  _barrel(node) {
    const game = this.g,
      pos = node.getPosition().clone(),
      breakable = {
        hp: 18,
        hurt: (dmg, hit) => {
          if (!breakable.dead) {
            breakable.hp -= dmg;
            if (breakable.hp > 0) {
              game.fx.burst('spark', pos.x, pos.y + 0.8, pos.z, 4, 1);
              return;
            }
            breakable.dead = true;
            game.level.forget(node);
            node.destroy();
            game.fx.explode(pos.x, pos.y + 0.6, pos.z, 6, '#3fe0d0');
            game.fx.shake(0.6);
            game.sfx.at('explode', pos.x, pos.z, 1);
            game.mobs.blast(pos.x, pos.y + 0.6, pos.z, 6, 170, {
              owner: hit && hit.owner === 'mob' ? null : game.player,
              knock: 9,
            });
            game.blastActors(pos.x, pos.y + 0.6, pos.z, 5, 38, null);
            for (const other of this.breakables) {
              if (other.boom && !other.dead && Math.hypot(other.p.x - pos.x, other.p.z - pos.z) < 6.5) {
                game.fx.later(0.12 + Math.random() * 0.15, () => other.hurt(99, hit));
              }
            }
          }
        },
      };
    breakable.boom = true;
    breakable.p = pos;
    if (node.solid) {
      node.solid.ref = breakable;
    }
    this.breakables.push(breakable);
  }
  _crate(node) {
    const game = this.g,
      pos = node.getPosition().clone(),
      breakable = {
        hp: 34,
        p: pos,
        hurt: (dmg) => {
          if (breakable.dead || ((breakable.hp -= dmg), game.fx.squash(node, 0.08, 0.15), breakable.hp > 0)) {
            return;
          }
          breakable.dead = true;
          game.level.forget(node);
          node.destroy();
          game.fx.burst('chips', pos.x, pos.y + 0.5, pos.z, 22, 1.8, {
            radius: 0.4,
            ball: true,
          });
          game.fx.burst('dust', pos.x, pos.y + 0.3, pos.z, 8, 1.3);
          game.sfx.at('crate', pos.x, pos.z, 0.8);
          const roll = this.r();
          this.dropLoot(
            pos.x,
            pos.y + 0.5,
            pos.z,
            roll < 0.4
              ? {
                  scrap: 4 + Math.round(this.r() * 8),
                }
              : roll < 0.62
                ? {
                    ammo: 1,
                  }
                : roll < 0.8
                  ? {
                      health: 1,
                    }
                  : roll < 0.87
                    ? {
                        nade: 1,
                      }
                    : {},
            1.2,
          );
        },
      };
    if (node.solid) {
      node.solid.ref = breakable;
    }
    this.breakables.push(breakable);
  }
  dropLoot(x, y, z, loot, spread = 1) {
    const game = this.g,
      spawnPickup = (kind, value) => {
        const pickupDef = PICKUPS[kind],
          entity = game.engine.model(pickupDef.model, {
            batch: false,
            castShadows: false,
            size: [0.3, 0.3, 0.3],
            color: pickupDef.color,
          }),
          angle = Math.random() * TAU3,
          speed = (1.5 + Math.random() * 2.5) * spread;
        entity.setPosition(x, y, z);
        game.level.root.addChild(entity);
        this.pickups.push({
          kind: kind,
          value: value,
          e: entity,
          x: x,
          y: y,
          z: z,
          vx: Math.sin(angle) * speed,
          vy: 3.5 + Math.random() * 2.5 * spread,
          vz: Math.cos(angle) * speed,
          t: 0,
          rot: Math.random() * 360,
          rest: false,
          pull: false,
        });
      };
    if (loot.scrap) {
      const pieces = clamp(Math.round(loot.scrap / 9), 1, 7),
        pieceValue = loot.scrap / pieces;
      for (let i = 0; i < pieces; i++) {
        spawnPickup('scrap', pieceValue);
      }
    }
    for (const kind of ['shard', 'ammo', 'health', 'nade', 'medkit']) {
      for (let j = 0; j < (loot[kind] || 0); j++) {
        spawnPickup(kind, 1);
      }
    }
  }
  _pickups(dt) {
    const game = this.g,
      player = game.player,
      tune = PLAYER,
      level = game.level,
      arsenal = game.arsenal,
      px = player.pos.x,
      py = player.pos.y + 0.9,
      pz = player.pos.z;
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const pickup = this.pickups[i];
      pickup.t += dt;
      const dist = Math.hypot(pickup.x - px, pickup.y - py, pickup.z - pz),
        wanted =
          pickup.kind === 'scrap' ||
          pickup.kind === 'shard' ||
          (pickup.kind === 'ammo' && arsenal.needsAmmo()) ||
          (pickup.kind === 'health' && player.hp < player.stats.hp) ||
          (pickup.kind === 'nade' && arsenal.nades < player.stats.nades) ||
          (pickup.kind === 'medkit' && arsenal.medkits < player.stats.medkits);
      if (
        wanted &&
        pickup.t > 0.45 &&
        dist < tune.pickup * (pickup.kind === 'scrap' || pickup.kind === 'shard' ? 2.2 : 1.4) &&
        !player.dead
      ) {
        pickup.pull = true;
      }
      if (pickup.pull && wanted) {
        const pullSpeed = 9 + pickup.t * 12 + Math.max(0, 6 - dist) * 3;
        pickup.x += ((px - pickup.x) / (dist || 1)) * pullSpeed * dt;
        pickup.y += ((py - pickup.y) / (dist || 1)) * pullSpeed * dt;
        pickup.z += ((pz - pickup.z) / (dist || 1)) * pullSpeed * dt;
        if (dist < 0.7) {
          this._take(pickup);
          pickup.e.destroy();
          this.pickups.splice(i, 1);
          continue;
        }
      } else if (((pickup.pull = false), pickup.rest)) {
        pickup.y = pickup.base + 0.12 + Math.sin(pickup.t * 3 + pickup.rot) * 0.1;
      } else {
        pickup.vy -= 16 * dt;
        pickup.x += pickup.vx * dt;
        pickup.y += pickup.vy * dt;
        pickup.z += pickup.vz * dt;
        const floorY = level.heightAt(pickup.x, pickup.z) + 0.35;
        if (pickup.y <= floorY) {
          pickup.y = floorY;
          if (pickup.vy < -2) {
            pickup.vy *= -0.4;
            pickup.vx *= 0.5;
            pickup.vz *= 0.5;
          } else {
            pickup.rest = true;
            pickup.base = floorY;
          }
        }
      }
      pickup.rot += 140 * dt;
      pickup.e.setPosition(pickup.x, pickup.y, pickup.z);
      pickup.e.setEulerAngles(0, pickup.rot, 0);
      if (pickup.t > 75 && !pickup.pull) {
        pickup.e.destroy();
        this.pickups.splice(i, 1);
      }
    }
  }
  _take(pickup) {
    const game = this.g,
      player = game.player,
      arsenal = game.arsenal;
    if (pickup.kind === 'scrap') {
      const amount = Math.max(1, Math.round(pickup.value));
      this.scrap += amount;
      game.hud.gain('scrap', amount);
      game.sfx.play('scrap');
    } else if (pickup.kind === 'shard') {
      this.shard++;
      game.hud.gain('shard', 1);
      game.sfx.play('shard');
      game.fx.burst('energy', player.pos.x, player.pos.y + 1, player.pos.z, 8, 1);
    } else if (pickup.kind === 'ammo') {
      arsenal.refill(0.34);
      game.sfx.play('ammo');
      game.hud.toast('Ammunition');
    } else if (pickup.kind === 'health') {
      const healed = player.heal(22);
      game.sfx.play('heal');
      game.hud.toast(`+${Math.round(healed)} health`);
    } else {
      if (pickup.kind === 'nade') {
        arsenal.nades++;
        game.sfx.play('ammo');
        game.hud.toast('Jar grenade');
      } else {
        if (pickup.kind === 'medkit') {
          arsenal.medkits++;
          game.sfx.play('ammo');
          game.hud.toast('Medkit');
        }
      }
    }
  }
  onKill(mob, hit, pos) {
    const game = this.g,
      stats = game.player.stats,
      threat = this.threat,
      mobDef = mob.def;
    this.kills++;
    if (hit && hit.weapon === 'volley') this.volleyKills++;
    // The HUD's kill line for what the squad does (the player's own kills it confirms itself), and big kills.
    const killLine =
      hit && hit.weapon === 'volley'
        ? `Volley · ${mobDef.name}`
        : hit && hit.owner && hit.owner.heroId
          ? `${hit.owner.name} · ${mobDef.name}`
          : hit && hit.owner === game.player && (mobDef.elite || mobDef.boss || mob.alpha)
            ? `${mobDef.name} is down`
            : null;
    if (killLine && game.hud.killLine) game.hud.killLine(killLine);
    if (hit && hit.owner === game.player && (hit.zone === 'head' || hit.zone === 'weak')) this.headKills++;
    const credited = !hit || !hit.self;
    if (credited) {
      this.combo++;
      this.comboT = 3.5;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
      if (this.combo === 5 || this.combo === 10 || this.combo === 20) {
        game.hud.toast(this.combo === 5 ? 'Streak! Beasts drop more scrap' : this.combo === 10 ? 'Rampage!' : 'Unstoppable!', 'good');
        game.sfx.play('perk', {
          vol: 0.6,
          rate: 1.2,
        });
      }
    }
    const comboMul = this.combo >= 10 ? 1.4 : this.combo >= 5 ? 1.2 : 1,
      scrap =
        (mobDef.scrap[0] + this.r() * (mobDef.scrap[1] - mobDef.scrap[0])) *
        THREAT.scrap[threat] *
        stats.scrap *
        (mob.alpha ? 2.5 : 1) *
        (game.squad.count ? 1 : SOLO_BONUS.scrap) *
        comboMul,
      shards = mobDef.shard ? mobDef.shard[0] + Math.round(this.r() * (mobDef.shard[1] - mobDef.shard[0])) : 0,
      lowAmmo = game.arsenal.needsAmmo(),
      lowHp = game.player.hp < game.player.stats.hp * 0.5,
      loot = {
        scrap: credited ? scrap : scrap * 0.5,
        shard: shards + (mob.alpha ? 1 : 0),
      };
    if (this.r() < (lowAmmo ? 0.16 : 0.03) * stats.ammoDrop * (mobDef.elite ? 3 : 1)) {
      loot.ammo = 1;
    }
    if (this.r() < (lowHp ? 0.14 : 0.03) * (mobDef.elite ? 3 : 1)) {
      loot.health = 1;
    }
    if (mobDef.boss) {
      loot.ammo = 2;
      loot.health = 2;
      loot.medkit = 1;
    }
    this.dropLoot(pos.x, pos.y, pos.z, loot, mobDef.boss ? 2.4 : mobDef.elite ? 1.5 : 1);
    // A boss buckles and breaks apart for about 3 s: the level-up panel (which pauses the game)
    // waits until it is over instead of freezing the death behind a modal.
    if (mobDef.boss) {
      this.perkHoldT = BOSS_PERK_HOLD;
    }
    // A Shardling that blew itself up on you pays no experience.
    if (credited) {
      this.addXp(mobDef.xp * THREAT.xp[threat] * (mob.alpha ? 2 : 1) * (game.squad.count ? 1 : SOLO_BONUS.xp));
    }
    if (stats.leech && credited) {
      game.player.heal(4 * stats.leech);
    }
    if (stats.burst && credited && !mobDef.boom) {
      game.fx.explode(pos.x, pos.y, pos.z, 3.2, '#b06bff');
      game.fx.later(0.05, () =>
        game.mobs.blast(pos.x, pos.y, pos.z, 3.2, 26 * stats.burst, {
          owner: game.player,
          knock: 3,
        }),
      );
    }
    if (stats.frenzy && credited) {
      game.arsenal.frenzy = Math.min(10, game.arsenal.frenzy + 1);
      game.arsenal.frenzyT = 4;
    }
    if (stats.nadeKills) {
      this._nk = (this._nk || 0) + 1;
      if (this._nk >= 15) {
        this._nk = 0;
        if (game.arsenal.nades < stats.nades) {
          game.arsenal.nades++;
        }
      }
    }
    if (mob === this.target) {
      this.target = null;
      this._advance(2);
      game.hud.boss(null);
      if (mobDef.boss) {
        game.slowmo(0.25, 1.6);
        this.say(`${mobDef.name} is down!`, 'Light the beacon and go home');
      }
    }
    if (mob.tag === 'nest') {
      this.nests = this.nests.filter((nest) => nest !== mob);
      game.fx.explode(pos.x, pos.y, pos.z, 7, '#b06bff');
      game.fx.shake(0.7);
      game.mobs.blast(pos.x, pos.y, pos.z, 7, 120, {
        owner: game.player,
        knock: 8,
      });
      const nestsLeft = this.nests.length,
        nestsTotal = JOBS.purge.nests;
      if (nestsLeft) {
        this.say('Nest destroyed', `${nestsTotal - nestsLeft} of ${nestsTotal}`);
      } else {
        this._advance(1);
      }
      this._goalMarks();
    }
  }
  addXp(amount) {
    this.xp += amount;
    let need = xpToNext(this.level);
    for (; this.xp >= need; ) {
      this.xp -= need;
      this.level++;
      this.pending++;
      need = xpToNext(this.level);
    }
    if (this.pending > 0 && !this.g.choosing && !(this.perkHoldT > 0)) {
      this._offerPerk('Level ' + this.level);
    }
  }
  // The level-up panel held back during a boss death comes up when it is over.
  _perkHold(dt) {
    if (this.perkHoldT > 0 && (this.perkHoldT -= dt) <= 0 && this.pending > 0 && !this.g.choosing) {
      this._offerPerk('Level ' + this.level);
    }
  }
  _offerPerk(title) {
    const game = this.g,
      pool = Object.keys(PERKS).filter((id) => (this.perks[id] || 0) < PERKS[id].max && (!PERKS[id].squad || game.squad.count > 0)),
      choices = [];
    for (; choices.length < 3 && pool.length; ) {
      choices.push(pool.splice(Math.floor(this.r() * pool.length), 1)[0]);
    }
    if (!choices.length) {
      this.pending = 0;
      return;
    }
    game.choose(title, choices, this.rerollsLeft(), (choice) => {
      if (choice === '@reroll') {
        this.rerolls++;
        this._offerPerk(title);
        return;
      }
      this.pending--;
      this.takePerk(choice);
      if (this.pending > 0) {
        this._offerPerk('Level ' + this.level);
      }
    });
  }
  rerollsLeft() {
    return Math.max(0, (this.g.meta.stats().rerolls || 0) - this.rerolls);
  }
  takePerk(id) {
    const game = this.g,
      player = game.player;
    this.perks[id] = (this.perks[id] || 0) + 1;
    const oldMaxHp = player.stats.hp;
    game.applyStats();
    if (id === 'hide') {
      player.heal(25 + (player.stats.hp - oldMaxHp));
    }
    if (id === 'plating') {
      player.shield = player.stats.shield;
    }
    if (id === 'bando') {
      game.arsenal.nades = Math.min(player.stats.nades, game.arsenal.nades + 1);
    }
    if (id === 'pockets') {
      for (const weaponId of game.arsenal.slots) {
        if (weaponId) {
          game.arsenal.ammo[weaponId].mag = game.arsenal.stats(weaponId).mag;
        }
      }
    }
    game.fx.burst('sparkle', player.pos.x, player.pos.y + 1, player.pos.z, 18, 1.4, {
      radius: 0.6,
    });
    game.sfx.play('perk');
  }
  apply(stats) {
    const perks = this.perks,
      rank = (id) => perks[id] || 0;
    stats.dmg *= 1 + 0.18 * rank('hot');
    stats.reload *= Math.pow(0.78, rank('hands'));
    stats.rate *= 1 + 0.14 * rank('trigger');
    stats.mag *= 1 + 0.3 * rank('pockets');
    stats.hp += 25 * rank('hide');
    stats.shield += 25 * rank('plating');
    stats.shieldDelay *= Math.pow(0.8, rank('plating'));
    stats.leech = rank('leech');
    stats.weak *= 1 + 0.35 * rank('eye');
    stats.ricochet = rank('ricochet');
    stats.burst = rank('burst');
    stats.tar = rank('tar');
    stats.speed *= 1 + 0.1 * rank('legs');
    stats.dashRate *= 1 + 0.3 * rank('legs');
    stats.jumps = rank('jump');
    stats.dashCharges += rank('dash');
    stats.nades += rank('bando');
    stats.nadeKills = rank('bando');
    stats.squadDmg *= 1 + 0.3 * rank('leader');
    stats.crit = 0.12 * rank('lucky');
    stats.surge = rank('surge');
    stats.frenzy = rank('frenzy');
    stats.scrap *= 1 + 0.3 * rank('scav');
    stats.ammoDrop *= 1 + 0.6 * rank('scav');
    stats.secondWind = rank('wind') && !this._windUsed ? 1 : 0;
    stats.slideKick = rank('stomp');
    return stats;
  }
  get steps() {
    return this.def.steps;
  }
  get stepText() {
    const text = this.steps[this.step] || '';
    return this.def === JOBS.purge && this.step === 0
      ? `${text} (${JOBS.purge.nests - this.nests.length}/${JOBS.purge.nests})`
      : text === 'Hold out'
        ? `Hold out  ${Math.ceil(this.holdT)}s`
        : text;
  }
  _advance(step) {
    if (step <= this.step) {
      return;
    }
    this.step = step;
    const label = this.steps[step];
    this.g.sfx.play('objective');
    if (label === 'Light the beacon') {
      this.say('Objective done', 'Get back to the beacon');
    }
    this._goalMarks();
  }
  _goalMarks() {
    const game = this.g,
      level = game.level,
      stepLabel = this.steps[this.step],
      drop = level.drop;
    this.marks = this.marks.filter((mark) => mark.kind !== 'goal');
    const addMark = (x, z, y, label) =>
      this.marks.push({
        kind: 'goal',
        x: x,
        z: z,
        y: y,
        label: label,
      });
    if (stepLabel === 'Light the beacon' || stepLabel === 'Hold out') {
      addMark(this.beacon.x, this.beacon.z, 2.4, stepLabel === 'Hold out' ? 'Hold' : 'Beacon');
    } else if (stepLabel === 'Board the wagon') {
      const wagonPos = drop.at.wagon.getPosition();
      addMark(wagonPos.x, wagonPos.z, 2.2, 'Wagon');
    } else if (this.def === JOBS.purge) {
      for (const nest of this.nests) {
        addMark(nest.x, nest.z, 3, 'Nest');
      }
    } else {
      for (const goal of level.goals) {
        addMark(goal.x, goal.z, 3, goal.kind === 'cage' ? 'Cage' : goal.kind === 'arena' ? 'Monster' : 'Den');
      }
    }
  }
  _objective(dt) {
    const game = this.g,
      player = game.player,
      level = game.level,
      stepLabel = this.steps[this.step],
      drop = level.drop,
      near = (x, z, range) => Math.hypot(player.pos.x - x, player.pos.z - z) < range;
    if (this.step === 0 && this.def !== JOBS.purge) {
      const goal = level.goals[0];
      if (near(goal.x, goal.z, goal.r + 16)) {
        this._advance(1);
        if (this.target && this.target.def.boss) {
          game.hud.boss(this.target);
        }
        // Skipped when the target has already introduced itself with the same hint.
        if (this.target && !this._targetSaid) {
          this._targetSaid = true;
          this.say(this.target.def.boss ? this.target.def.name : 'The pack leader', this._targetHint());
        }
      }
    }
    if (this.target && this.target.def.boss && this.step === 1) {
      game.hud.boss(this.target);
    }
    if (stepLabel === 'Light the beacon' && !this._beaconUse) {
      this._beaconUse = true;
      this.use.push({
        x: this.beacon.x,
        z: this.beacon.z,
        y: 1.2,
        r: 3.2,
        label: 'Light the beacon',
        hold: 1.4,
        once: true,
        fn: () => {
          this.beacon.lit = true;
          // an all-rider squad and Brann's Forced march shorten the hold-out
          this.holdT = THREAT.holdout[this.threat] * (this.plan ? this.plan.holdK : 1);
          this.waveT = 2.5;
          this.wave = 0;
          this.lastWave = false;
          this.lanes = this._lanes();
          game.fx.burst('fire', this.beacon.x, level.heightAt(this.beacon.x, this.beacon.z) + 3.8, this.beacon.z, 30, 1.6);
          game.fx.flash(this.beacon.x, level.heightAt(this.beacon.x, this.beacon.z) + 4, this.beacon.z, '#ff9a2e', 8, 40, 0.6);
          game.sfx.play('beacon');
          this._advance(this.steps.indexOf('Hold out'));
          this.say('The beacon is lit', 'Everything in the valley saw it. Hold out!');
        },
      });
    }
    if (stepLabel === 'Hold out') {
      this.holdT -= dt;
      this.waveT -= dt;
      const fireY = level.heightAt(this.beacon.x, this.beacon.z) + 3.9;
      if (Math.random() < dt * 14) {
        game.fx.burst('fire', this.beacon.x, fireY, this.beacon.z, 1, 1.1);
      }
      if (Math.random() < dt * 5) {
        game.fx.burst('ember', this.beacon.x, fireY, this.beacon.z, 1, 1.2);
      }
      this._holdWaves();
      if (this.holdT <= 0) {
        this._advance(this.steps.indexOf('Board the wagon'));
        this.say('The wagon is ready', 'Get on!');
        const wagonPos = drop.at.wagon.getPosition();
        this.use.push({
          x: wagonPos.x,
          z: wagonPos.z,
          y: 1,
          r: 4.2,
          label: 'Board the wagon',
          hold: 0.8,
          once: true,
          fn: () => this.end(true),
        });
      }
    }
  }
  // A roaming pack (or the cage alarm): out of sight if it can be, never close to the player.
  // Returns false when there was no room or no safe spot; the caller tries again later.
  _pack(budget, origin, message, close = false) {
    const game = this.g,
      player = game.player,
      mobs = game.mobs,
      room = (mobs.maxAlive || 16) - mobs.active;
    if (room <= 0) {
      return false;
    }
    const pack = this.compose(budget, this.threat >= 3).slice(0, room);
    if (!pack.length) {
      return false;
    }
    const spot = this._spawnSpot(origin ? origin.x : player.pos.x, origin ? origin.z : player.pos.z, close ? 24 : 34, 14, true);
    if (!spot) {
      return false;
    }
    this._place(pack, spot.x, spot.z, 4);
    game.sfx.at('howl', spot.x, spot.z, 1);
    if (message) {
      game.hud.toast(message, 'warn');
    }
    return true;
  }
  // A spawn point `near`…`near + span` m from (cx, cz) on open ground. Never within 20 m of the
  // player, and never within 32 m inside his view (no beast pops up in front of his gun).
  _spawnSpot(cx, cz, near, span, behind = false) {
    const game = this.g,
      player = game.player,
      mobs = game.mobs,
      lookX = -Math.sin(player.yaw),
      lookZ = -Math.cos(player.yaw),
      facing = Math.atan2(lookX, lookZ);
    for (let attempt = 0; attempt < 28; attempt++) {
      const angle = behind && attempt < 10 ? facing + Math.PI + (this.r() - 0.5) * 2.4 : this.r() * TAU3,
        dist = near + this.r() * span + (attempt > 14 ? 6 : 0),
        x = cx + Math.sin(angle) * dist,
        z = cz + Math.cos(angle) * dist;
      if (!this._safeSpawn(x, z, 1)) continue;
      return { x: x, z: z };
    }
    return null;
  }
  _safeSpawn(x, z, r) {
    const player = this.g.player,
      dx = x - player.pos.x,
      dz = z - player.pos.z,
      dist = Math.hypot(dx, dz);
    if (dist < 20 || !this.g.mobs.freeSpot(x, z, r)) {
      return false;
    }
    const inView = (dx * -Math.sin(player.yaw) + dz * -Math.cos(player.yaw)) / dist > Math.cos(55 * (Math.PI / 180));
    return !(inView && dist < 32);
  }
  // Spread a group around a spot on open ground, facing the player.
  _place(pack, x, z, spread, lineX = 0, lineZ = 0) {
    const game = this.g,
      mobs = game.mobs,
      player = game.player,
      spawned = [];
    pack.forEach((kind, index) => {
      let px = x,
        pz = z;
      for (let attempt = 0; attempt < 6; attempt++) {
        const along = lineX || lineZ ? (index / Math.max(1, pack.length - 1) - 0.5) * 2 * spread + (this.r() - 0.5) * 1.5 : 0,
          angle = this.r() * TAU3,
          offset = lineX || lineZ ? this.r() * 2 : this.r() * spread,
          tx = x + lineX * along + Math.sin(angle) * offset,
          tz = z + lineZ * along + Math.cos(angle) * offset;
        if (this._safeSpawn(tx, tz, MOBS[kind].r * (MOBS[kind].scale || 1))) {
          px = tx;
          pz = tz;
          break;
        }
      }
      const mob = mobs.spawn(kind, px, pz, {
        alert: true,
        from: 'den',
        yaw: ((Math.atan2(player.pos.x - px, player.pos.z - pz) * 180) / Math.PI + 360) % 360,
      });
      if (mob) {
        spawned.push(mob);
      }
    });
    return spawned;
  }
  // Three approach lanes around the beacon, about 120° apart, 33–40 m out.
  _lanes() {
    const lanes = [],
      start = this.r() * TAU3;
    for (let i = 0; i < 3; i++) {
      const base = start + (i * TAU3) / 3;
      for (let attempt = 0; attempt < 16; attempt++) {
        const angle = base + (this.r() - 0.5) * (attempt < 8 ? 0.6 : 1.6),
          dist = 33 + this.r() * 7,
          x = this.beacon.x + Math.sin(angle) * dist,
          z = this.beacon.z + Math.cos(angle) * dist;
        if (this.g.mobs.freeSpot(x, z, 1.2)) {
          lanes.push({ x: x, z: z, angle: angle });
          break;
        }
      }
    }
    return lanes;
  }
  // When the next hold-out wave goes (called every frame of the hold).
  _holdWaves() {
    const threat = this.threat,
      gap = THREAT.waveGap[threat],
      wait = THREAT.waveWait ? THREAT.waveWait[threat] : 0;
    // Keep the pressure on: when the field is nearly clear the next wave comes early.
    if (this.wave > 0 && !this.lastWave && this.waveT > 2.5 && this.g.mobs.active <= 2) {
      this.waveT = 2.5;
    }
    // Once the last wave (and its elite) has been sent, the rest of the hold is fighting it.
    if (this.waveT <= 0 && this.holdT > 4 && !this.lastWave) {
      if (wait && this.wave > 0 && this.g.mobs.active > wait && this.holdT >= gap * 1.6) {
        // A crowded field at high threat: the wave waits for the last one to thin out (the
        // mirror of the early call above). The last wave never waits.
        this.waveT = 0.5;
      } else {
        this.waveT = this._wave() ? gap : 2;
      }
    }
    // The waves the HUD counts: those sent and those that still fit in the hold.
    if (this.wave > 0) {
      let left = 0;
      if (!this.lastWave) {
        for (let t = this.holdT - Math.max(0, this.waveT); t > 4; t -= gap) {
          left++;
          if (t < gap * 1.6) break;
        }
      }
      this.waves = this.wave + left;
    }
  }
  // One hold-out wave: a bigger group from one announced lane — howls from that side, a toast
  // naming the direction, a marker on screen and compass for a few seconds.
  _wave() {
    const game = this.g,
      mobs = game.mobs,
      threat = this.threat,
      room = THREAT.holdCap[threat] - mobs.active;
    if (room <= 0) {
      return false;
    }
    const lanes = this.lanes && this.lanes.length ? this.lanes : this._lanes();
    let lane = lanes[this.wave % Math.max(1, lanes.length)];
    if (!lane || !this._safeSpawn(lane.x, lane.z, 1)) {
      lane = lanes.find((other) => this._safeSpawn(other.x, other.z, 1));
      if (!lane) {
        const spot = this._spawnSpot(this.beacon.x, this.beacon.z, 30, 8);
        if (!spot) {
          return false;
        }
        lane = { x: spot.x, z: spot.z, angle: Math.atan2(spot.x - this.beacon.x, spot.z - this.beacon.z) };
      }
    }
    this.wave++;
    // The last wave is the first one sent with too little time left for a full gap after it.
    const last = this.holdT < THREAT.waveGap[threat] * 1.6,
      // The last wave brings the land's elite from threat 2 (any wave from threat 4), on top
      // of the horde rather than instead of it.
      elite = (last && threat >= 2) || threat >= 4,
      budget = THREAT.wave[threat] * (1 + 0.15 * (this.wave - 1)) + (elite && last ? MOBS[this.zone.elite].cost : 0);
    let pack = this.compose(budget, elite && last ? 'always' : elite).slice(0, room);
    const fodderCap = THREAT.fodderCap ? THREAT.fodderCap[threat] : 0;
    if (fodderCap) {
      // Top the field's fodder up to the cap, no further (each Shardling is a blast).
      const fodder = this.zone.fodder;
      let fodderRoom = fodderCap - (mobs.list || []).filter((mob) => mob.alive && mob.type === fodder && mob.state !== 'idle').length;
      pack = pack.filter((kind) => kind !== fodder || fodderRoom-- > 0);
    }
    if (!pack.length) {
      this.wave--;
      return false;
    }
    this.lastWave = last;
    // A front across the lane, so the wave reads as one line coming in.
    this._place(pack, lane.x, lane.z, Math.min(7, 2 + pack.length * 0.7), Math.cos(lane.angle), -Math.sin(lane.angle));
    game.sfx.at('howl', lane.x, lane.z, 1, 120);
    game.fx.later(0.35, () => game.sfx.at('howl', lane.x, lane.z, 0.8, 120));
    game.sfx.play('horde');
    game.fx.burst('dust', lane.x, game.level.heightAt(lane.x, lane.z) + 0.3, lane.z, 24, 2.2, {
      radius: 5,
    });
    const bearing = ((Math.atan2(lane.x - this.beacon.x, -(lane.z - this.beacon.z)) * 180) / Math.PI + 360) % 360,
      side = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(bearing / 45) % 8];
    game.hud.toast(`${this.wave === 1 ? 'Here they come' : last ? 'Last wave' : 'Another wave'}: from the ${side}`, 'warn');
    this.marks = this.marks.filter((mark) => mark.kind !== 'horde');
    this.marks.push({
      kind: 'horde',
      x: lane.x,
      z: lane.z,
      y: 3,
      label: 'Horde',
      until: this.time + 6,
    });
    return true;
  }
  update(dt) {
    if (this.over) {
      return;
    }
    const game = this.g,
      player = game.player;
    this.time += dt;
    this._perkHold(dt);
    this._pickups(dt);
    this._objective(dt);
    if (this.marks.some((mark) => mark.until !== void 0 && mark.until < this.time)) {
      this.marks = this.marks.filter((mark) => mark.until === void 0 || mark.until >= this.time);
    }
    if (this.steps[this.step] !== 'Hold out' && this.steps[this.step] !== 'Board the wagon' && ((this.packT -= dt), this.packT <= 0)) {
      const ramp = clamp(this.time / 420, 0, 1);
      this.packT = THREAT.every[this.threat] * lerp(1, 0.6, ramp) * (0.8 + this.r() * 0.4);
      if (this.time > 15 && !this._pack(THREAT.pack[this.threat] * lerp(0.8, 1.4, ramp), null, 'A pack has your scent')) {
        this.packT = 5;
      }
    }
    if (player.dead) {
      this.downT += dt;
      const stand = this.supports && this.supports.stand;
      if (stand && stand.left > 0) {
        if (Math.random() < dt * 10) {
          game.fx.burst('heal', player.pos.x, player.pos.y + 0.6, player.pos.z, 1, 1, { radius: 0.5 });
        }
        if (this.downT >= SUPPORTS.stand.down) this._standUp();
      } else if (this.downT > 2.2) {
        this.end(false);
      }
    }
    this._loop(dt);
    if (this.combo > 0) {
      this.comboT -= dt;
      if (this.comboT <= 0) {
        this.combo = 0;
      }
    }
    if (this.banner) {
      this.banner.t -= dt;
      if (this.banner.t <= 0) {
        this.banner = null;
      }
    }
  }
  say(title, sub = '') {
    this.banner = {
      title: title,
      sub: sub,
      t: 4,
    };
    this.g.hud.banner(title, sub);
  }
  // ---- The squad's side: stands, the volley, the haul, the wounded ----
  // Every 5 Infantry are one stand: they carry you back up (Rook's Shield wall and Tor's Hold the line add health).
  _standUp() {
    const game = this.g,
      player = game.player,
      stand = this.supports.stand;
    stand.left--;
    player.dead = false;
    player.hp = player.stats.hp * Math.min(1, SUPPORTS.stand.hp * tierK(this.plan.tier) * this.plan.standK);
    player.invuln = SUPPORTS.stand.invuln;
    player.downed = 0;
    this.downT = 0;
    this._event('stand', WOUNDS.stand, 'a stand used');
    game.hud.toast(
      stand.left
        ? `The Infantry carry you back up \xB7 ${stand.left} ${stand.left === 1 ? 'stand' : 'stands'} left`
        : 'The Infantry carry you back up \xB7 that was the last stand',
      'good',
    );
    game.sfx.play('revive');
    game.fx.burst('heal', player.pos.x, player.pos.y + 1, player.pos.z, 16, 1.2, { radius: 0.6 });
    if (game.hud.supportUsed) game.hud.supportUsed('stand');
  }
  // Every 5 Archers are one volley, called with the ping key on a spot: a marker, a whistle, then arrows rain there.
  // Returns false when there is no volley to call (the ping then marks a beast for the heroes, as before).
  callVolley() {
    const game = this.g,
      volley = this.supports && this.supports.volley;
    if (!volley || !volley.total || this.over) return false;
    if (volley.called) return true;
    if (volley.left <= 0) return false;
    const player = game.player,
      eye = player.eyePos(new pc.Vec3()),
      dir = player.aim(new pc.Vec3()),
      mobHit = game.mobs.rayHit(eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, 90, 0.6),
      wallHit = game.level.solids.ray(eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, 90, 'shot'),
      reach = mobHit ? mobHit.t : wallHit ? wallHit.t : 40,
      x = eye.x + dir.x * reach,
      z = eye.z + dir.z * reach;
    if (Math.hypot(x - player.pos.x, z - player.pos.z) < 5) {
      game.hud.toast('Aim further away to call the volley', 'warn');
      return true;
    }
    if (mobHit) game.squad.mark = mobHit.mob;
    volley.left--;
    volley.called = true;
    const V = SUPPORTS.volley,
      y = game.level.heightAt(x, z),
      dmg = V.dmg * game.mobs.scale.hp * this.plan.volleyK;
    this.volleyAt = { x: x, z: z, t: this.time + V.delay };
    this.marks.push({ kind: 'goal', x: x, z: z, y: 1.2, label: 'Volley', until: this.time + V.delay + V.pulses * V.gap });
    game.fx.ring(x, y + 0.15, z, V.radius, V.radius * 0.96, { color: '#f2a93b', life: V.delay, width: 0.3 });
    game.fx.ring(x, y + 0.15, z, 0.4, V.radius, { color: '#ff5636', life: V.delay, width: 0.14 });
    game.sfx.play('whoosh', { vol: 0.8 });
    game.hud.toast(`Volley called \xB7 ${volley.left} left`, 'good');
    if (game.hud.supportUsed) game.hud.supportUsed('volley');
    game.fx.later(V.delay * 0.5, () => game.sfx.at('whoosh', x, z, 1));
    for (let i = 0; i < V.pulses; i++) {
      game.fx.later(V.delay + i * V.gap, () => {
        if (game.run !== this) return;
        if (i === V.pulses - 1) {
          volley.called = false;
          this.volleyAt = null;
        }
        if (this.over) return;
        for (let j = 0; j < 14; j++) {
          const ang = Math.random() * TAU3,
            r = Math.sqrt(Math.random()) * V.radius,
            ax = x + Math.sin(ang) * r,
            az = z + Math.cos(ang) * r,
            ay = game.level.heightAt(ax, az);
          game.fx.tracer(ax - 3, ay + 26, az - 2, ax, ay, az, '#e6dcc0', 0.035, 120, 4);
          if (j % 3 === 0) game.fx.burst('dust', ax, ay + 0.1, az, 2, 0.7);
        }
        game.sfx.at('spit', x, z, 0.9);
        // No owner: the arrows are the Archers', not the player's shots, so they give no hitmarker, hit sound,
        // damage number or damage-dealt stat; their kills get the HUD's kill line ("Volley · Wolf").
        game.mobs.blast(x, y + 0.8, z, V.radius, dmg, { owner: null, weapon: 'volley', knock: 1.5 });
      });
    }
    return true;
  }
  onMateDown(mate) {
    if (mate.heroId) this._event('down', WOUNDS.heroDown, `${mate.name} went down`);
  }
  onMateOut(mate) {
    if (mate.heroId) this._event('out', WOUNDS.leftDown, `${mate.name} left down`);
  }
  _event(kind, share, line) {
    this.events.push({ kind: kind, line: line, t: this.time });
    this.woundAdd += share;
  }
  // How far the job is: the stash is loaded and clean play pulls the wounded to the floor as the steps go by.
  get progress() {
    return clamp(this.step / Math.max(1, this.steps.length - 1), 0, 1);
  }
  // City's loss share moved by what happened: the job's progress slides it from City's share to the floor, and
  // every event adds its share on top of that slide (so one breach costs its 1.5 %, not the clean-play credit).
  woundShare(won = true) {
    if (!won) return WOUNDS.defeat;
    const slide = WOUNDS.min + (Math.max(WOUNDS.min, this.baseLoss) - WOUNDS.min) * (1 - this.progress);
    return clamp(slide + this.woundAdd, WOUNDS.min, WOUNDS.max);
  }
  // The share spread over the troop types by largest remainders: the total is round(sent × share), as City's
  // forecast, never a type rounded up on its own.
  _woundCounts(share) {
    const byType = { inf: 0, arc: 0, cav: 0 },
      sent = {};
    let total = 0;
    for (const type of TROOP_ORDER) {
      sent[type] = this.plan ? this.plan.troops[type] || 0 : 0;
      total += sent[type];
    }
    const count = Math.min(total, Math.round(total * share));
    let left = count;
    const rest = [];
    for (const type of TROOP_ORDER) {
      const exact = sent[type] * share;
      byType[type] = Math.min(sent[type], Math.floor(exact));
      left -= byType[type];
      rest.push({ type: type, frac: exact - Math.floor(exact) });
    }
    rest.sort((a, b) => b.frac - a.frac);
    for (const entry of rest) {
      if (left <= 0) break;
      if (byType[entry.type] < sent[entry.type]) {
        byType[entry.type]++;
        left--;
      }
    }
    return { count: count - left, byType: byType };
  }
  _loop(dt) {
    const game = this.g;
    if (!this.plan) return;
    // beasts reaching the beacon during the hold-out
    if (this.steps[this.step] === 'Hold out') {
      for (const mob of game.mobs.list) {
        if (!mob.alive || mob._breach || mob.tag === 'nest') continue;
        if (Math.hypot(mob.x - this.beacon.x, mob.z - this.beacon.z) < WOUNDS.breachR) {
          mob._breach = true;
          this._event('breach', WOUNDS.breach, 'beasts at the beacon');
          if (this.time - (this._breachSaid ?? -9) > 6) {
            this._breachSaid = this.time;
            game.hud.toast('Beasts at the beacon: the troops take the hits', 'warn');
          }
        }
      }
    }
    this.haul.carried = Math.round(Math.min(this.haul.cap, this.info ? this.info.stash : 0) * this.progress);
    // the live estimate, a few times a second
    if ((this._woundT -= dt) > 0) return;
    this._woundT = 0.25;
    const now = this._woundCounts(this.woundShare(true)),
      live = this.wounded;
    for (const type of TROOP_ORDER) {
      if (now.byType[type] > live.byType[type] && game.hud.woundedPlus) game.hud.woundedPlus(type);
    }
    live.count = now.count;
    live.byType = now.byType;
  }
  // Wounded for the settlement: the live share, City's 60 % on a defeat, and City's first-win script (somebody is
  // always wounded, so the hospital has a patient).
  finalWounds(won) {
    const result = this._woundCounts(this.woundShare(won));
    if (won && this.plan && !this.g.meta.s.firstCamp && !result.count) {
      const type = TROOP_ORDER.find((t) => this.plan.troops[t] > 1);
      if (type) {
        result.byType[type] = 1;
        result.count = 1;
        this.events.push({ kind: 'first', line: 'the first fight is never clean' });
      }
    }
    return result;
  }
  // The causes, grouped, for the result card ("one stand used, Brann left down").
  causes() {
    const groups = new Map();
    for (const event of this.events) {
      const key = event.kind === 'down' || event.kind === 'out' ? event.line : event.kind,
        prev = groups.get(key);
      groups.set(key, { line: event.line, n: (prev ? prev.n : 0) + 1, kind: event.kind });
    }
    const lines = [...groups.values()].map((group) =>
      group.kind === 'stand'
        ? `${group.n === 1 ? 'one stand' : group.n + ' stands'} used`
        : group.kind === 'breach'
          ? `${group.n} ${group.n === 1 ? 'beast' : 'beasts'} at the beacon`
          : group.line,
    );
    // a defeat sets the 60 % by itself: say so first, the events only came before it
    if (this.over && !this.over.won) lines.unshift(this.gaveUp ? 'a defeat (gave up)' : 'a defeat');
    return lines;
  }
  end(won) {
    if (!this.over) {
      if (won) {
        this.step = this.steps.length - 1;
        this._loop(0);
      }
      this.over = {
        won: won,
        wounded: this.finalWounds(won),
      };
      for (const pickup of this.pickups) {
        pickup.e.destroy();
      }
      this.pickups.length = 0;
      this.g.endRun(won);
    }
  }
}
export { Run };
