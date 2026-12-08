import { mulberry32, pick, clamp, lerp } from '../core/util.js';
import { ZONES, JOBS, THREAT, MOBS, PLAYER, SOLO_BONUS, xpToNext, PERKS } from './config.js';
var TAU3 = Math.PI * 2;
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
  constructor(game, offer) {
    this.g = game;
    this.offer = offer;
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
    this.nests = [];
    this.target = null;
    this.prisoner = null;
    this.downT = 0;
    this.revives = 2;
    this.combo = 0;
    this.comboT = 0;
    this.bestCombo = 0;
    this.banner = null;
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
    this.say(this.def.verb, `${this.zone.name} \xB7 threat ${'\u25CF'.repeat(threat)}`);
  }
  _cheap() {
    const kinds = this.zone.mobs.map(([kind]) => kind).filter((kind) => MOBS[kind].cost <= 3 && !MOBS[kind].still);
    return kinds.length ? pick(kinds, this.r) : this.zone.mobs[0][0];
  }
  compose(budget, allowElite = false) {
    let pack = [],
      zone = this.zone,
      left = budget,
      tries = 0;
    for (
      allowElite && budget >= MOBS[zone.elite].cost + 2 && this.r() < 0.5 && (pack.push(zone.elite), (left -= MOBS[zone.elite].cost));
      left > 0.5 && tries++ < 30;

    ) {
      const affordable = zone.mobs.filter(([kind]) => MOBS[kind].cost <= left + 0.5);
      if (!affordable.length) break;
      let totalWeight = 0;
      for (const [, weight] of affordable) {
        totalWeight += weight;
      }
      let roll = this.r() * totalWeight,
        kind = affordable[0][0];
      for (const [entryKind, entryWeight] of affordable) {
        roll -= entryWeight;
        if (roll <= 0) {
          kind = entryKind;
          break;
        }
      }
      const mobDef = MOBS[kind],
        packRange = mobDef.pack || [1, 1],
        count = Math.max(
          1,
          Math.min(Math.floor(left / mobDef.cost), packRange[0] + Math.floor(this.r() * (packRange[1] - packRange[0] + 1))),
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
    this.compose(budget, this.threat >= 3 && site.kind !== 'den' && site.kind !== 'arena').forEach((kind, index) => {
      for (let attempt = 0; attempt < 8; attempt++) {
        const angle = this.r() * TAU3,
          dist = 3 + this.r() * (site.r * 0.9),
          x = site.x + Math.sin(angle) * dist,
          z = site.z + Math.cos(angle) * dist;
        if (!mobs.blocked[clamp(Math.floor((z + 128) / 2), 0, 127) * 128 + clamp(Math.floor((x + 128) / 2), 0, 127)]) {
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
    this.addXp(mobDef.xp * THREAT.xp[threat] * (mob.alpha ? 2 : 1) * (game.squad.count ? 1 : SOLO_BONUS.xp));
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
    if (this.pending > 0 && !this.g.choosing) {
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
          this.say(this.target.def.name, 'Shoot the glowing sores');
        } else {
          if (this.target) {
            this.say('The pack leader', 'Bring it down');
          }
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
          this.holdT = THREAT.holdout[this.threat];
          this.waveT = 1.5;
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
      if (this.waveT <= 0) {
        this.waveT = 7;
        this._pack(THREAT.pack[this.threat] * 0.75, drop, null, true);
      }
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
  _pack(budget, origin, message, close = false) {
    const game = this.g,
      player = game.player,
      mobs = game.mobs;
    if (mobs.alive >= mobs.maxAlive) {
      return;
    }
    const pack = this.compose(budget, this.threat >= 3).slice(0, Math.max(1, mobs.maxAlive - mobs.alive));
    if (!pack.length) {
      return;
    }
    let cx = origin ? origin.x : player.pos.x,
      cz = origin ? origin.z : player.pos.z,
      facing = Math.atan2(-Math.sin(player.yaw), -Math.cos(player.yaw)),
      spawnX = cx,
      spawnZ = cz;
    for (let attempt = 0; attempt < 14; attempt++) {
      const angle = facing + Math.PI + (this.r() - 0.5) * (attempt < 7 ? 2.4 : 6.2),
        dist = (close ? 24 : 34) + this.r() * 14,
        tryX = cx + Math.sin(angle) * dist,
        tryZ = cz + Math.cos(angle) * dist;
      if (
        !(Math.hypot(tryX, tryZ) > (game.level.bounds || 100) - 4) &&
        !mobs.blocked[clamp(Math.floor((tryZ + 128) / 2), 0, 127) * 128 + clamp(Math.floor((tryX + 128) / 2), 0, 127)] &&
        !(Math.hypot(tryX - player.pos.x, tryZ - player.pos.z) < 18)
      ) {
        spawnX = tryX;
        spawnZ = tryZ;
        break;
      }
    }
    pack.forEach((kind) => {
      const angle = this.r() * TAU3,
        offset = this.r() * 4;
      mobs.spawn(kind, spawnX + Math.sin(angle) * offset, spawnZ + Math.cos(angle) * offset, {
        alert: true,
        from: 'den',
      });
    });
    game.sfx.at('howl', spawnX, spawnZ, 1);
    if (message) {
      game.hud.toast(message, 'warn');
    }
  }
  update(dt) {
    if (this.over) {
      return;
    }
    const game = this.g,
      player = game.player;
    this.time += dt;
    this._pickups(dt);
    this._objective(dt);
    if (this.steps[this.step] !== 'Hold out' && this.steps[this.step] !== 'Board the wagon' && ((this.packT -= dt), this.packT <= 0)) {
      const ramp = clamp(this.time / 420, 0, 1);
      this.packT = THREAT.every[this.threat] * lerp(1, 0.6, ramp) * (0.8 + this.r() * 0.4);
      if (this.time > 15) {
        this._pack(THREAT.pack[this.threat] * lerp(0.8, 1.4, ramp), null, 'A pack has your scent');
      }
    }
    if (player.dead) {
      this.downT += dt;
      if (game.squad.reviver(dt) === 'done') {
        player.dead = false;
        player.hp = player.stats.hp * 0.4;
        player.invuln = 2.5;
        player.downed = 0;
        this.downT = 0;
        this.revives--;
        game.hud.toast('Back on your feet', 'good');
        game.sfx.play('revive');
      } else {
        if (this.downT > (game.squad.canRevive() && this.revives > 0 ? 14 : 2.2)) {
          this.end(false);
        }
      }
    }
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
  end(won) {
    if (!this.over) {
      this.over = {
        won: won,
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
