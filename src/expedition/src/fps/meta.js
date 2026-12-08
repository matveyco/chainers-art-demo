import { hashStr, mulberry32, pick } from '../core/util.js';
import {
  PLAYER,
  SAVE_PREFIX,
  FRESH_SAVE,
  OUTPOST_UNLOCKS,
  ZONES,
  ZONE_ORDER,
  THREAT,
  WEAPONS,
  WEAPON_UPGRADE,
  FORGE_UPGRADES,
  SUPPLIES,
  SQUAD_ROLES,
  RECRUIT_NAMES,
  SQUAD_RULES,
  FAIL_KEEP,
  SOLO_BONUS,
} from './config.js';
function makeBaseStats() {
  return {
    hp: PLAYER.hp,
    shield: PLAYER.shield,
    shieldDelay: 1,
    taken: 1,
    speed: 1,
    jumps: 0,
    dashCharges: PLAYER.dash.charges,
    dashRate: 1,
    surge: 0,
    secondWind: 0,
    dmg: 1,
    rate: 1,
    reload: 1,
    mag: 1,
    weak: 1,
    crit: 0,
    ricochet: 0,
    burst: 0,
    tar: 0,
    leech: 0,
    frenzy: 0,
    scrap: 1,
    ammoDrop: 1,
    squadDmg: 1,
    slideKick: 0,
    medkits: PLAYER.medkit.carry,
    nades: PLAYER.grenade.carry,
    ammo: 1,
  };
}
var storage =
  typeof localStorage < 'u'
    ? localStorage
    : {
        getItem: () => null,
        setItem: () => {},
        removeItem: () => {},
        key: () => null,
        length: 0,
      };
var canAfford = (wallet, cost) => Object.keys(cost || {}).every((res) => (wallet[res] || 0) >= cost[res]);
class MetaProfile {
  constructor(user) {
    this.user = user;
    this.key = SAVE_PREFIX + user;
    this.s = null;
    this.isNew = false;
  }
  static listUsers() {
    const users = [];
    for (let i = 0; i < storage.length; i++) {
      const storeKey = storage.key(i);
      if (storeKey && storeKey.startsWith(SAVE_PREFIX)) {
        users.push(storeKey.slice(SAVE_PREFIX.length));
      }
    }
    return users;
  }
  load() {
    let data = null;
    try {
      data = JSON.parse(storage.getItem(this.key));
    } catch {
      data = null;
    }
    if (!data || data.v !== 1) {
      data = this._fresh();
      this.isNew = true;
    }
    this.s = data;
    if (!data.offers || !data.offers.length) {
      this.rollOffers();
    }
    return this;
  }
  save() {
    try {
      storage.setItem(this.key, JSON.stringify(this.s));
    } catch {}
  }
  wipe() {
    try {
      storage.removeItem(this.key);
    } catch {}
  }
  _fresh() {
    const seed = hashStr(this.user) || 1;
    return {
      v: 1,
      seed: seed,
      scrap: FRESH_SAVE.scrap,
      shard: FRESH_SAVE.shard,
      weapons: {
        ...FRESH_SAVE.weapons,
      },
      tunes: {},
      loadout: FRESH_SAVE.loadout.slice(),
      forge: {},
      medkits: 1,
      nades: 1,
      squad: [],
      party: [],
      slots: 1,
      recruits: [],
      runs: 0,
      wins: 0,
      kills: 0,
      best: {},
      bosses: {},
      zoneWins: {},
      offers: [],
      offerN: 0,
      seen: {},
      look: (seed * 2654435761) >>> 0,
      settings: {
        sfx: true,
        music: true,
        sens: 1,
        fov: 72,
        post: true,
      },
    };
  }
  unlocked(what) {
    return OUTPOST_UNLOCKS.some((unlock) => unlock.what === what && this.s.runs >= unlock.at);
  }
  nextUnlock() {
    const next = OUTPOST_UNLOCKS.filter((unlock) => this.s.runs < unlock.at).sort((a, b) => a.at - b.at)[0];
    return next
      ? {
          ...next,
          left: next.at - this.s.runs,
        }
      : null;
  }
  fresh() {
    const newly = OUTPOST_UNLOCKS.filter((unlock) => this.s.runs >= unlock.at && !this.s.seen[unlock.what]);
    for (const unlock of newly) {
      this.s.seen[unlock.what] = 1;
    }
    return newly.filter((unlock) => unlock.what !== 'board');
  }
  zoneOpen(zoneId) {
    const req = ZONES[zoneId].unlock;
    return !req || !!this.s.bosses[req.zone];
  }
  zoneWhy(zoneId) {
    const req = ZONES[zoneId].unlock;
    return !req || this.zoneOpen(zoneId) ? null : `Bring down ${ZONES[req.zone].name}\u2019s monster first`;
  }
  rollOffers() {
    const save = this.s,
      rng = mulberry32((save.seed + save.offerN * 7919) >>> 0);
    save.offerN++;
    const openZones = ZONE_ORDER.filter((zoneId) => this.zoneOpen(zoneId)),
      frontZone = openZones[openZones.length - 1],
      types = ['hunt', 'purge', 'rescue'],
      offers = [],
      makeOffer = (zoneId, type, threat) => ({
        id: 'o' + save.offerN + '_' + offers.length,
        zone: zoneId,
        type: type,
        threat: threat,
        seed: Math.floor(rng() * 1e9) + 1,
        reward: Math.round(THREAT.reward[threat] * (0.9 + rng() * 0.25) * ZONES[zoneId].tier),
        shard: THREAT.shard[threat] + (type === 'boss' ? ZONES[zoneId].tier + 1 : 0),
      }),
      threat = Math.min(3, 1 + Math.floor((save.zoneWins[frontZone] || 0) / 2));
    if (save.runs === 0) {
      offers.push(makeOffer('woods', 'hunt', 1));
      save.offers = offers;
      return offers;
    }
    let typeA = types[Math.floor(rng() * 3)],
      typeB = types[Math.floor(rng() * 3)];
    if (typeB === typeA) {
      typeB = types[(types.indexOf(typeA) + 1) % 3];
    }
    offers.push(makeOffer(openZones.length > 1 && rng() < 0.4 ? openZones[openZones.length - 2] : frontZone, typeA, threat));
    const veteran = save.wins >= 4;
    offers.push(makeOffer(frontZone, typeB, Math.min(5, threat + 1 + (veteran && rng() < 0.3 ? 1 : 0))));
    if ((save.zoneWins[frontZone] || 0) >= 2 && !save.bosses[frontZone]) {
      offers.push(makeOffer(frontZone, 'boss', Math.min(5, threat + 1)));
    } else {
      offers.push(makeOffer(pick(openZones, rng), types[Math.floor(rng() * 3)], Math.min(5, threat + (veteran ? 2 : 1))));
    }
    save.offers = offers;
    return offers;
  }
  offer(id) {
    return this.s.offers.find((offer) => offer.id === id) || null;
  }
  owns(weaponId) {
    return (this.s.weapons[weaponId] || 0) > 0;
  }
  buyWeapon(weaponId) {
    const save = this.s,
      weapon = WEAPONS[weaponId];
    if (!weapon || this.owns(weaponId)) {
      return {
        ok: false,
        why: 'Already yours',
      };
    }
    if (!canAfford(save, weapon.cost)) {
      return {
        ok: false,
        why: 'Not enough scrap or shards',
      };
    }
    this._pay(weapon.cost);
    save.weapons[weaponId] = 1;
    if (weapon.slot === 'main') {
      const freeSlot = save.loadout[1] ? (save.loadout[2] ? -1 : 2) : 1;
      if (freeSlot > 0) {
        save.loadout[freeSlot] = weaponId;
      }
    }
    return {
      ok: true,
    };
  }
  upgradeCost(weaponId) {
    const level = this.s.weapons[weaponId] || 0;
    return level > 0 && level < WEAPON_UPGRADE.max ? WEAPON_UPGRADE.cost[level] : null;
  }
  upgradeWeapon(weaponId, tune = null) {
    const save = this.s,
      cost = this.upgradeCost(weaponId);
    if (!cost) {
      return {
        ok: false,
        why: 'Fully upgraded',
      };
    }
    const nextLevel = save.weapons[weaponId] + 1;
    return nextLevel === WEAPON_UPGRADE.tuneAt && !tune
      ? {
          ok: false,
          why: 'Choose a tuning',
          needTune: true,
        }
      : canAfford(save, cost)
        ? (this._pay(cost),
          (save.weapons[weaponId] = nextLevel),
          nextLevel === WEAPON_UPGRADE.tuneAt && (save.tunes[weaponId] = tune),
          {
            ok: true,
          })
        : {
            ok: false,
            why: 'Not enough scrap or shards',
          };
  }
  equip(slot, weaponId) {
    const save = this.s;
    if (slot < 1 || slot > 2 || (weaponId && (!this.owns(weaponId) || WEAPONS[weaponId].slot !== 'main'))) {
      return {
        ok: false,
      };
    }
    const otherSlot = slot === 1 ? 2 : 1;
    if (weaponId && save.loadout[otherSlot] === weaponId) {
      save.loadout[otherSlot] = save.loadout[slot];
    }
    save.loadout[slot] = weaponId;
    return {
      ok: true,
    };
  }
  _pay(cost) {
    for (const res in cost) {
      this.s[res] -= cost[res];
    }
  }
  forgeCost(forgeId) {
    const level = this.s.forge[forgeId] || 0;
    return level >= FORGE_UPGRADES[forgeId].max ? null : stripZeroCosts(FORGE_UPGRADES[forgeId].cost(level));
  }
  buyForge(forgeId) {
    const cost = this.forgeCost(forgeId);
    return cost
      ? canAfford(this.s, cost)
        ? (this._pay(cost),
          (this.s.forge[forgeId] = (this.s.forge[forgeId] || 0) + 1),
          {
            ok: true,
          })
        : {
            ok: false,
            why: 'Not enough scrap or shards',
          }
      : {
          ok: false,
          why: 'Finished',
        };
  }
  carry(supply) {
    return supply === 'medkit' ? PLAYER.medkit.carry + (this.s.forge.medkit || 0) : PLAYER.grenade.carry + (this.s.forge.nade || 0);
  }
  buySupply(supply) {
    const save = this.s,
      field = supply === 'medkit' ? 'medkits' : 'nades',
      cost = SUPPLIES[supply].cost;
    return save[field] >= this.carry(supply)
      ? {
          ok: false,
          why: 'You cannot carry more',
        }
      : canAfford(save, cost)
        ? (this._pay(cost),
          save[field]++,
          {
            ok: true,
          })
        : {
            ok: false,
            why: 'Not enough scrap',
          };
  }
  stats() {
    const stats = makeBaseStats(),
      forge = this.s.forge;
    stats.hp += (forge.hp || 0) * 12;
    stats.shield += (forge.shield || 0) * 10;
    stats.dashRate *= 1 + (forge.dash || 0) * 0.15;
    stats.ammo *= 1 + (forge.ammo || 0) * 0.2;
    stats.medkits = this.carry('medkit');
    stats.nades = this.carry('nade');
    stats.rerolls = forge.reroll || 0;
    return stats;
  }
  recruits() {
    const save = this.s;
    if (!save.recruits.length) {
      const rng = mulberry32((save.seed ^ (save.runs * 977 + 13)) >>> 0),
        roles = Object.keys(SQUAD_ROLES),
        usedNames = new Set(save.squad.map((mate) => mate.name));
      for (let i = 0; i < 3; i++) {
        let recruitName = pick(RECRUIT_NAMES, rng);
        for (let tries = 0; tries < 20 && usedNames.has(recruitName); tries++) {
          recruitName = pick(RECRUIT_NAMES, rng);
        }
        usedNames.add(recruitName);
        save.recruits.push({
          id: 'c' + save.runs + '_' + i + '_' + Math.floor(rng() * 1e6),
          name: recruitName,
          role: roles[(i + Math.floor(rng() * roles.length)) % roles.length],
          look: Math.floor(rng() * 4294967295),
          rarity: 'common',
          lvl: 1,
          xp: 0,
        });
      }
    }
    return save.recruits;
  }
  hireCost() {
    const count = this.s.squad.length;
    return count >= SQUAD_RULES.hire.length
      ? null
      : SQUAD_RULES.hire[count]
        ? {
            scrap: SQUAD_RULES.hire[count],
          }
        : {};
  }
  hire(recruitId) {
    const save = this.s,
      recruit = this.recruits().find((entry) => entry.id === recruitId),
      cost = this.hireCost();
    return !recruit || !cost
      ? {
          ok: false,
          why: 'The tent is full',
        }
      : canAfford(save, cost)
        ? (this._pay(cost),
          save.squad.push(recruit),
          (save.recruits = save.recruits.filter((entry) => entry.id !== recruitId)),
          save.party.length < save.slots && save.party.push(recruit.id),
          {
            ok: true,
            chainer: recruit,
          })
        : {
            ok: false,
            why: 'Not enough scrap',
          };
  }
  slotCost() {
    return this.s.slots >= SQUAD_RULES.max ? null : SQUAD_RULES.slotCost[this.s.slots + 1];
  }
  buySlot() {
    const cost = this.slotCost();
    return cost
      ? canAfford(this.s, cost)
        ? (this._pay(cost),
          this.s.slots++,
          {
            ok: true,
          })
        : {
            ok: false,
            why: 'Not enough scrap or shards',
          }
      : {
          ok: false,
          why: 'Three is a full squad',
        };
  }
  toggleParty(mateId) {
    const save = this.s,
      idx = save.party.indexOf(mateId);
    if (idx >= 0) {
      save.party.splice(idx, 1);
    } else {
      if (!save.squad.some((mate) => mate.id === mateId)) {
        return {
          ok: false,
        };
      }
      if (save.party.length >= save.slots) {
        save.party.shift();
      }
      save.party.push(mateId);
    }
    return {
      ok: true,
    };
  }
  party() {
    return this.s.party.map((mateId) => this.s.squad.find((mate) => mate.id === mateId)).filter(Boolean);
  }
  finish(result) {
    const save = this.s,
      offer = result.offer,
      solo = !result.squadSize,
      keep = result.won ? 1 : FAIL_KEEP,
      loot = Math.round(result.scrap * keep),
      pay = result.won ? Math.round(offer.reward * (solo ? SOLO_BONUS.scrap : 1)) : 0,
      shards = result.won ? result.shard + offer.shard : 0;
    save.scrap += loot + pay;
    save.shard += shards;
    save.runs++;
    save.kills += result.kills || 0;
    save.medkits = Math.max(0, result.medkits ?? save.medkits);
    save.nades = Math.max(0, result.nades ?? save.nades);
    if (result.won) {
      save.wins++;
      save.zoneWins[offer.zone] = (save.zoneWins[offer.zone] || 0) + 1;
      if (offer.type === 'boss') {
        save.bosses[offer.zone] = 1;
      }
      if (!save.best[offer.zone] || offer.threat > save.best[offer.zone]) {
        save.best[offer.zone] = offer.threat;
      }
    }
    for (const mate of this.party()) {
      for (mate.xp += result.won ? 3 : 1; mate.xp >= mate.lvl * 3 && mate.lvl < 10; ) {
        mate.xp -= mate.lvl * 3;
        mate.lvl++;
      }
    }
    save.recruits = [];
    this.rollOffers();
    this.save();
    return {
      loot: loot,
      pay: pay,
      shards: shards,
      lost: result.scrap - loot,
      lone: solo,
      unlocks: this.fresh(),
      zoneOpened: (result.won && offer.type === 'boss' && ZONE_ORDER[ZONE_ORDER.indexOf(offer.zone) + 1]) || null,
    };
  }
}
var stripZeroCosts = (cost) => {
  const out = {};
  for (const res in cost) {
    if (cost[res] > 0) {
      out[res] = cost[res];
    }
  }
  return out;
};
export { makeBaseStats, MetaProfile };
