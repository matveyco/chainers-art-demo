import { hashStr, mulberry32, pick, clamp } from '../core/util.js';
import {
  PLAYER,
  SAVE_PREFIX,
  OLD_SAVE_PREFIX,
  FRESH_SAVE,
  OUTPOST_UNLOCKS,
  ZONES,
  ZONE_ORDER,
  THREAT,
  WEAPONS,
  WEAPON_UPGRADE,
  FORGE_UPGRADES,
  SUPPLIES,
  FAIL_KEEP,
  CAMPS,
  CAMP_RULES,
  CAMP_TIERS,
  campPower,
  ODDS,
  WOUNDS,
  RARITY,
  HERO_CLASSES,
  HEROES,
  HERO_ORDER,
  HERO_RULES,
  TROOPS,
  TROOP_ORDER,
  tierK,
  MUSTER,
  SUPPORTS,
  HOSPITAL,
  POOL,
  SQUAD_ROLES,
  MOBS,
  NAME_ADJECTIVES,
  NAME_NOUNS,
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
var nowSecs = () => Date.now() / 1000;

// ---- City's formulas, as plain functions (tested headless in tools/tests/meta-loop.test.mjs) ----

var campDef = (id) => CAMPS.find((camp) => camp.id === id) || null;
var campTier = (camp) => clamp(Math.ceil(Math.min(camp.lvl, 8) / 2), 1, 4);
// The tier's name and the camp's own place, so two camps of a tier are told apart: "Meadow raiders of Fox Hollow".
var campName = (camp) =>
  camp.kind === 'lair'
    ? lairName(camp)
    : CAMP_TIERS[campTier(camp) - 1] + (camp.place ? ' of ' + camp.place.replace(/^The /, 'the ') : '');
// The short name on a map pin: the place alone.
var campPlace = (camp) => (camp.kind === 'lair' ? lairName(camp) : camp.place || CAMP_TIERS[campTier(camp) - 1]);
var lairName = (camp) => ({ lair_tusker: 'The Tusker', lair_snapper: 'The Snapper', lair_golem: 'The Shard Golem' })[camp.id] || 'The lair';
// City's odds: easy from 1.5 x, win from 1 x, risky from 0.75 x, else lose.
var oddsOf = (squadPower, enemyPower) => {
  const ratio = squadPower / Math.max(1, enemyPower);
  return ODDS.find((odds) => ratio >= odds.at) || ODDS[ODDS.length - 1];
};
// City's share of troops wounded (C:4323). `won` is the outcome; the forecast assumes a win when the odds say so.
var lossShare = (squadPower, enemyPower, won) =>
  won ? clamp(0.3 * Math.pow(enemyPower / Math.max(1, squadPower), 1.6), WOUNDS.min, WOUNDS.max) : WOUNDS.defeat;
// A share of the troops sent, spread over the types by largest remainders: the total is round(sent x share), as
// City's forecast, never a type rounded up on its own. (Run's live count and the settlement of a left expedition.)
var splitWounds = (troops, share) => {
  const byType = { inf: 0, arc: 0, cav: 0 },
    sent = {};
  let total = 0;
  for (const type of TROOP_ORDER) {
    sent[type] = (troops && troops[type]) || 0;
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
};
// A hero's skill level: 1 + stars (City raises it with Gold).
var skillLevel = (rec) => Math.min(HERO_RULES.maxSkill, 1 + ((rec && rec.stars) || 0));
// City's hero stats (aJ / heroStats): k = rarity x (1 + 0.1 (level - 1)) x (1 + 0.08 stars).
var heroK = (id, rec) => RARITY[HEROES[id].rarity].k * (1 + 0.1 * ((rec.lvl || 1) - 1)) * (1 + 0.08 * (rec.stars || 0));
var heroStats = (id, rec) => {
  const k = heroK(id, rec),
    [hp, atk, def] = HEROES[id].base;
  return { hp: Math.round(hp * k), atk: Math.round(atk * k * 10) / 10, def: Math.round(def * k * 10) / 10 };
};
// City: power = round(health x 0.2 + attack x 3 + defense x 2) + 3 per skill level beyond the first.
var heroPower = (id, rec) => {
  const st = heroStats(id, rec);
  return Math.round(st.hp * 0.2 + st.atk * 3 + st.def * 2) + 3 * (skillLevel(rec) - 1);
};
// City: a hero adds 0.05 x (1 + stars) plus the expedition skill's share to the power of the troops of its class.
var heroLead = (id, rec) => HERO_RULES.lead * (1 + (rec.stars || 0)) + (HEROES[id].skill.troop || 0) * skillLevel(rec);
var unitPower = (type, tier) => TROOPS[type].power * tierK(tier);

class MetaProfile {
  constructor(user) {
    this.user = user;
    this.key = SAVE_PREFIX + user;
    this.oldKey = OLD_SAVE_PREFIX + user;
    this.s = null;
    this.isNew = false;
    this.migrated = false;
    this.wiped = false;
    // an expedition left mid-way (a reload, a closed tab), settled as a defeat on load: the result card's data
    this.abandoned = null;
  }
  // Every profile in this browser, the converted ones and those still in the old format.
  static listUsers() {
    const users = [];
    for (let i = 0; i < storage.length; i++) {
      const storeKey = storage.key(i);
      for (const prefix of [SAVE_PREFIX, OLD_SAVE_PREFIX]) {
        if (storeKey && storeKey.startsWith(prefix)) {
          const name = storeKey.slice(prefix.length);
          if (!users.includes(name)) users.push(name);
        }
      }
    }
    return users;
  }
  load() {
    const read = (key) => {
      try {
        return JSON.parse(storage.getItem(key));
      } catch {
        return null;
      }
    };
    let data = read(this.key);
    if (!data || data.v !== 2) {
      const old = read(this.oldKey);
      if (old && old.v === 1) {
        data = this.migrate(old);
        this.migrated = true;
      } else {
        data = this._fresh();
        this.isNew = true;
      }
    }
    this.s = this._defaults(data);
    this.poolSettle();
    this.hospitalTick();
    // An expedition still out when the page went away is lost: settled as a give-up, so a reload is no way out.
    if (this.s.away) this.abandoned = this.settleAway();
    if (this.migrated) this.save();
    return this;
  }
  // The wagon leaves: the expedition is on record until it comes home (finish clears it).
  setAway(offer, plan, now = Date.now()) {
    this.s.away = { camp: offer.camp || offer.id, offer: { ...offer }, plan: plan, t: now };
    this.save();
  }
  // The abandon path of finish(): a defeat with nothing found, 60 % of the troops sent wounded. Returns the result
  // the result card shows.
  settleAway() {
    const away = this.s.away;
    delete this.s.away;
    if (!away || !away.offer || !away.plan) {
      this.save();
      return null;
    }
    const camp = campDef(away.camp),
      plan = away.plan,
      wounded = splitWounds(plan.troops, WOUNDS.defeat).byType,
      result = {
        won: false,
        scrap: 0,
        shard: 0,
        kills: 0,
        time: null,
        level: 1,
        offer: away.offer,
        plan: plan,
        wounded: wounded,
        haul: 0,
        info: camp ? this.campInfo(camp.id) : null,
        stats: { gaveUp: true, left: true, step: null },
        causes: ['a defeat (the expedition was left)'],
        forecast: plan.about || 0,
      };
    result.bank = this.finish(result);
    return result;
  }
  save() {
    if (this.wiped) return;
    try {
      storage.setItem(this.key, JSON.stringify(this.s));
    } catch {}
  }
  // Erases both formats; nothing is written again before the reload (the unload save used to bring it back).
  wipe() {
    this.wiped = true;
    try {
      storage.removeItem(this.key);
      storage.removeItem(this.oldKey);
    } catch {}
  }
  _fresh() {
    const seed = hashStr(this.user) || 1;
    return {
      v: 2,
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
      // City's field names for the shared part (study 8.5): heroes, troops, wounded, res, pool
      heroes: { rook: { lvl: 1, stars: 0 } },
      frags: {},
      troops: { ...FRESH_SAVE.troops },
      muster: 1,
      wounded: [],
      treating: [],
      res: { err: 0, xp: 0 },
      pool: { round: null, mine: 0, hist: [], earned: 0, paid: [] },
      camps: {},
      pick: { inf: 'rook', arc: null, cav: null },
      runs: 0,
      wins: 0,
      // City's scripted first camp win (10 Vela fragments, a first wounded) has happened; a v2 flag, so converted
      // v1 profiles with old wins still get it
      firstCamp: false,
      kills: 0,
      best: {},
      bosses: {},
      zoneWins: {},
      seen: {},
      // the guided chain after the first expedition: due -> hospital -> pool -> done
      tut: 'due',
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
  // An old (v1) profile: guns, tunings, forge, supplies, currencies, lands and settings carry over. Hired recruits
  // and job offers do not: Rook leads, with the five Infantry every new profile gets. The guided chain runs after
  // the next expedition.
  migrate(old) {
    const s = this._fresh();
    for (const key of ['scrap', 'shard', 'medkits', 'nades', 'runs', 'wins', 'kills', 'look']) {
      if (typeof old[key] === 'number') s[key] = old[key];
    }
    for (const key of ['weapons', 'tunes', 'forge', 'best', 'bosses', 'zoneWins', 'seen']) {
      if (old[key] && typeof old[key] === 'object') s[key] = { ...old[key] };
    }
    if (Array.isArray(old.loadout)) s.loadout = old.loadout.slice(0, 3);
    if (old.settings) s.settings = { ...s.settings, ...old.settings };
    if (old.seed) s.seed = old.seed;
    s.weapons.revolver = Math.max(1, s.weapons.revolver || 0);
    s.loadout[0] = 'revolver';
    // the board's unlock note is gone; the new stations announce themselves
    delete s.seen.board;
    delete s.seen.tent;
    s.from = 1;
    return s;
  }
  // Missing fields get their defaults (a save from an older build of v2 stays playable).
  _defaults(data) {
    const fresh = this._fresh();
    // a v2 save from before the flag: a native v2 win already had the script
    if (data.firstCamp === undefined) data.firstCamp = !data.from && data.wins > 0;
    for (const key in fresh) {
      if (data[key] === undefined) data[key] = fresh[key];
    }
    data.res = { ...fresh.res, ...data.res };
    data.pool = { ...fresh.pool, ...data.pool };
    data.troops = { inf: 0, arc: 0, cav: 0, ...data.troops };
    data.settings = { ...fresh.settings, ...data.settings };
    if (!data.heroes.rook) data.heroes.rook = { lvl: 1, stars: 0 };
    return data;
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
  // Stations reached and not yet announced (the first three are there from the start and need no note).
  fresh() {
    const newly = OUTPOST_UNLOCKS.filter((unlock) => this.s.runs >= unlock.at && !this.s.seen[unlock.what]);
    for (const unlock of newly) {
      this.s.seen[unlock.what] = 1;
    }
    return newly.filter((unlock) => unlock.at > 0);
  }
  zoneOpen(zoneId) {
    const req = ZONES[zoneId].unlock;
    return !req || !!this.s.bosses[req.zone];
  }
  zoneWhy(zoneId) {
    const req = ZONES[zoneId].unlock;
    return !req || this.zoneOpen(zoneId) ? null : `Bring down ${lairName(CAMPS.find((camp) => camp.kind === 'lair' && camp.zone === req.zone))} first`;
  }

  // ---- Camps ----
  // The troops a squad must take to this camp.
  minTroops(id) {
    const camp = campDef(id);
    return camp ? CAMP_RULES.minTroops(camp.lvl) : 0;
  }
  // City's first win is scripted: 10 fragments of Vela, guaranteed (shown on the camp card while it applies).
  firstWinGift() {
    return !this.s.firstCamp && !this.owned('vela') ? { id: 'vela', n: RARITY[HEROES.vela.rarity].frags } : null;
  }
  campRec(id) {
    return this.s.camps[id] || (this.s.camps[id] = { wins: 0, back: 0 });
  }
  // ready | empty | locked, with the reason in City's words.
  campState(id) {
    const camp = campDef(id),
      rec = this.campRec(id);
    if (!camp) return { state: 'locked', why: 'Unknown camp' };
    if (!this.zoneOpen(camp.zone)) return { state: 'locked', why: this.zoneWhy(camp.zone) };
    if (camp.after && !this.campRec(camp.after).wins) {
      return { state: 'locked', why: `Clear camp ${campDef(camp.after).lvl} first` };
    }
    if (rec.back > 0) {
      return {
        state: 'empty',
        back: rec.back,
        why: `The camp is empty. They are back in ${rec.back} ${rec.back === 1 ? 'expedition' : 'expeditions'}`,
      };
    }
    return { state: 'ready', why: null };
  }
  // The first ready camp in level order (the tutorial arrow, and the test hook pickOffer()).
  nextCamp() {
    const ready = CAMPS.filter((camp) => this.campState(camp.id).state === 'ready');
    return ready.find((camp) => !this.campRec(camp.id).wins) || ready[0] || null;
  }
  // The camp as the mission generator wants it: zone, job type, threat and a seed (new every expedition).
  offerFor(id) {
    const camp = campDef(id);
    if (!camp) return null;
    const index = CAMPS.indexOf(camp),
      rng = mulberry32((this.s.seed ^ (index * 7919 + this.s.runs * 977 + 13)) >>> 0),
      tier = ZONES[camp.zone].tier;
    return {
      id: camp.id,
      camp: camp.id,
      zone: camp.zone,
      type: camp.type,
      threat: camp.threat,
      seed: Math.floor(rng() * 1e9) + 1,
      shard: THREAT.shard[camp.threat] + (camp.type === 'boss' ? tier + 1 : 0),
    };
  }
  // What the camp is: name, tier, power, rewards in three honest kinds and the pack you will meet.
  campInfo(id) {
    const camp = campDef(id),
      zone = ZONES[camp.zone],
      frag = camp.kind === 'lair' ? CAMP_RULES.frag.lair : camp.type === 'rescue' ? CAMP_RULES.frag.rescue : CAMP_RULES.frag.camp,
      pack = this.campPack(camp);
    return {
      camp: camp,
      id: camp.id,
      name: campName(camp),
      place: campPlace(camp),
      level: camp.lvl,
      tier: campTier(camp),
      zone: zone.name,
      power: campPower(camp.lvl),
      relics: CAMP_RULES.relics(camp.lvl),
      xp: CAMP_RULES.xp(camp.lvl),
      stash: Math.round(CAMP_RULES.stash(camp.lvl) * (camp.kind === 'lair' ? 1.5 : 1)),
      frag: { chance: frag[0], n: frag[1] },
      shards: this.offerFor(id).shard,
      pack: pack,
      // City's camp icon: the alpha if there is one, else the brute; here the costliest beast of the pack
      icon: 'fmob_' + pack.filter((entry) => entry.kind !== 'nest').sort((a, b) => (MOBS_COST[b.kind] || 0) - (MOBS_COST[a.kind] || 0))[0].kind,
    };
  }
  // The beasts you will meet, as the mission builds them: the job's own target first, then the land's table spent
  // on the guard budget of the goal and two side sites (Run._guards), by weight.
  campPack(camp) {
    const zone = ZONES[camp.zone],
      threat = camp.threat,
      pack = [];
    if (camp.type === 'boss') pack.push({ kind: zone.boss, n: 1 });
    if (camp.type === 'hunt') pack.push({ kind: zone.elite, n: 1, leader: true });
    if (camp.type === 'purge') pack.push({ kind: 'nest', n: 3 });
    const budget = THREAT.guard[threat] * (camp.type === 'purge' ? 3 * 1.15 : 1.15 + 1.4),
      total = zone.mobs.reduce((sum, [kind, weight]) => sum + weight, 0);
    for (const [kind, weight] of zone.mobs) {
      const n = Math.round((budget * weight) / total / (MOBS_COST[kind] || 4));
      if (n > 0) pack.push({ kind: kind, n: n });
    }
    if (threat >= 3 && camp.type !== 'hunt') pack.push({ kind: zone.elite, n: 1 });
    return pack;
  }

  // ---- Heroes ----
  owned(id) {
    return !!this.s.heroes[id];
  }
  hero(id) {
    return this.s.heroes[id] || null;
  }
  heroInfo(id) {
    const rec = this.s.heroes[id] || { lvl: 1, stars: 0 },
      def = HEROES[id],
      rarity = RARITY[def.rarity],
      have = this.s.frags[id] || 0;
    return {
      id: id,
      def: def,
      owned: !!this.s.heroes[id],
      lvl: rec.lvl,
      stars: rec.stars,
      skill: skillLevel(rec),
      power: heroPower(id, rec),
      stats: heroStats(id, rec),
      lead: heroLead(id, rec),
      rarity: rarity,
      frags: have,
      needFrags: this.s.heroes[id] ? HERO_RULES.starFrags[rec.stars] || null : rarity.frags,
      levelCost: rec.lvl < HERO_RULES.maxLevel ? HERO_RULES.levelCost(rec.lvl) : null,
    };
  }
  levelHero(id) {
    const rec = this.s.heroes[id];
    if (!rec) return { ok: false, why: 'Not with you yet' };
    if (rec.lvl >= HERO_RULES.maxLevel) return { ok: false, why: 'At the top level' };
    const cost = HERO_RULES.levelCost(rec.lvl);
    if (this.s.res.xp < cost) return { ok: false, why: `${cost - this.s.res.xp} Hero XP short` };
    this.s.res.xp -= cost;
    rec.lvl++;
    return { ok: true };
  }
  starHero(id) {
    const rec = this.s.heroes[id];
    if (!rec) return { ok: false, why: 'Not with you yet' };
    const need = HERO_RULES.starFrags[rec.stars];
    if (!need) return { ok: false, why: 'Five stars already' };
    if ((this.s.frags[id] || 0) < need) return { ok: false, why: `${need - (this.s.frags[id] || 0)} fragments short` };
    this.s.frags[id] -= need;
    rec.stars++;
    return { ok: true };
  }
  // Fragments of a hero; enough of them bring the hero to your side (City asks for a tap; here they come at once).
  addFrags(id, n) {
    this.s.frags[id] = (this.s.frags[id] || 0) + n;
    if (!this.s.heroes[id] && this.s.frags[id] >= RARITY[HEROES[id].rarity].frags) {
      this.s.frags[id] -= RARITY[HEROES[id].rarity].frags;
      this.s.heroes[id] = { lvl: 1, stars: 0 };
      if (!this.s.pick[HEROES[id].cls]) this.s.pick[HEROES[id].cls] = id;
      return true;
    }
    return false;
  }
  join(id) {
    if (this.s.heroes[id]) return false;
    this.s.heroes[id] = { lvl: 1, stars: 0 };
    if (!this.s.pick[HEROES[id].cls]) this.s.pick[HEROES[id].cls] = id;
    return true;
  }
  // A hero as a squad mate: role from the class, look from the seed (City draws heroes as "epic" Chainers), the
  // power factor on health and damage, and the gun at your level of it (or one level per four hero levels).
  mateFor(id) {
    const rec = this.s.heroes[id],
      def = HEROES[id],
      role = HERO_CLASSES[def.cls].role,
      weapon = SQUAD_ROLES[role].weapon,
      own = this.s.weapons[weapon] || 0;
    return {
      id: id,
      hero: true,
      name: def.name,
      cls: def.cls,
      role: role,
      look: def.look,
      rarity: 'epic',
      lvl: rec.lvl,
      k: heroK(id, rec),
      skill: skillLevel(rec),
      gunLvl: own || clamp(1 + Math.floor((rec.lvl - 1) / 4), 1, WEAPON_UPGRADE.max),
      tune: own ? this.s.tunes[weapon] || null : null,
    };
  }

  // ---- Troops and the muster post ----
  tier() {
    return clamp(this.s.muster, 1, MUSTER.max);
  }
  keep() {
    return MUSTER.keep(this.s.muster);
  }
  woundedOf(type) {
    return this.s.wounded.filter((group) => group.type === type).reduce((sum, group) => sum + group.n, 0) +
      this.s.treating.filter((batch) => batch.type === type).reduce((sum, batch) => sum + batch.n, 0);
  }
  recruitCost(type, n) {
    return { scrap: Math.round(TROOPS[type].cost * n * (1 + 0.5 * (this.tier() - 1))) };
  }
  // How many of a type can still be recruited (the post keeps 10 + 10 x level, wounded included).
  room(type) {
    return Math.max(0, this.keep() - this.s.troops[type] - this.woundedOf(type));
  }
  recruit(type, n) {
    if (!TROOPS[type]) return { ok: false };
    const room = this.room(type);
    if (room <= 0) return { ok: false, why: 'The muster post is full: raise it' };
    n = Math.min(n, room);
    const cost = this.recruitCost(type, n);
    if (!canAfford(this.s, cost)) return { ok: false, why: `${cost.scrap - (this.s.scrap | 0)} scrap short` };
    this._pay(cost);
    this.s.troops[type] += n;
    return { ok: true, n: n };
  }
  musterCost() {
    return this.s.muster < MUSTER.max ? MUSTER.cost[this.s.muster] : null;
  }
  upgradeMuster() {
    const cost = this.musterCost();
    if (!cost) return { ok: false, why: 'At the top level' };
    if (!canAfford(this.s, cost)) return { ok: false, why: 'Not enough scrap or shards' };
    this._pay(cost);
    this.s.muster++;
    return { ok: true };
  }

  // ---- Squad formation (City's squadPlan) ----
  // The default squad for a camp: the heroes you last took (else the strongest of each class), then troops filled to
  // the cap in City's order, Infantry, Archers, Cavalry.
  defaultPick() {
    const heroes = {};
    for (const cls of Object.keys(HERO_CLASSES)) {
      const last = this.s.pick[cls];
      if (last && this.owned(last) && HEROES[last].cls === cls) {
        heroes[cls] = last;
      } else {
        const best = HERO_ORDER.filter((id) => this.owned(id) && HEROES[id].cls === cls).sort(
          (a, b) => heroPower(b, this.s.heroes[b]) - heroPower(a, this.s.heroes[a]),
        )[0];
        heroes[cls] = best || null;
      }
    }
    const pickNow = { heroes: heroes, troops: { inf: 0, arc: 0, cav: 0 } };
    let room = this.cap(pickNow);
    for (const type of TROOP_ORDER) {
      pickNow.troops[type] = Math.min(this.s.troops[type], room);
      room -= pickNow.troops[type];
    }
    return pickNow;
  }
  bestPick() {
    const saved = this.s.pick;
    this.s.pick = { inf: null, arc: null, cav: null };
    const best = this.defaultPick();
    this.s.pick = saved;
    return best;
  }
  heroIds(pickNow) {
    return Object.keys(HERO_CLASSES)
      .map((cls) => pickNow.heroes[cls])
      .filter((id) => id && this.owned(id));
  }
  // City's cap with the muster post in place of the City and the Scout Lodge.
  cap(pickNow) {
    const levels = this.heroIds(pickNow).reduce((sum, id) => sum + this.s.heroes[id].lvl, 0);
    return MUSTER.capBase + MUSTER.capPerLevel * this.s.muster + levels;
  }
  plan(campId, pickNow) {
    const s = this.s,
      camp = campDef(campId),
      tier = this.tier(),
      heroes = this.heroIds(pickNow),
      troops = {};
    let count = 0;
    for (const type of TROOP_ORDER) {
      troops[type] = clamp(Math.floor(pickNow.troops[type] || 0), 0, s.troops[type]);
      count += troops[type];
    }
    const cap = this.cap(pickNow),
      bonus = { inf: 0, arc: 0, cav: 0 };
    let power = 0;
    for (const id of heroes) {
      power += heroPower(id, s.heroes[id]);
      bonus[HEROES[id].cls] += heroLead(id, s.heroes[id]);
    }
    for (const type of TROOP_ORDER) {
      power += troops[type] * unitPower(type, tier) * (1 + bonus[type]);
    }
    power = Math.round(power);
    const enemy = campPower(camp.lvl),
      odds = oddsOf(power, enemy),
      // the forecast reads the odds: a squad that should win is shown City's win share, else the defeat share
      loss = lossShare(power, enemy, power >= enemy),
      skillOf = (key) =>
        heroes.reduce((sum, id) => sum + (HEROES[id].skill[key] ? HEROES[id].skill[key] * skillLevel(s.heroes[id]) : 0), 0),
      allCav = count > 0 && troops.cav === count,
      march = Math.min(0.5, skillOf('march')),
      haulK = 1 + skillOf('haul'),
      haulCap = Math.round(
        (TROOP_ORDER.reduce((sum, type) => sum + troops[type] * TROOPS[type].carry * tierK(tier), 0) +
          SUPPORTS.heroCarry * heroes.length) *
          haulK,
      ),
      leg = Math.max(CAMP_RULES.legMin, Math.round(CAMP_RULES.leg(camp.lvl) * (allCav ? 0.5 : 1) * (1 - march))),
      state = this.campState(campId);
    // City's order of reasons (C:6001-6015); the squad-out and mobs-at-the-gate reasons have no case here.
    let why = null;
    const classes = heroes.map((id) => HEROES[id].cls),
      need = CAMP_RULES.minTroops(camp.lvl);
    if (new Set(classes).size !== classes.length) why = 'One hero of each class in a squad';
    else if (state.state !== 'ready') why = state.why;
    else if (count > cap) why = `This squad takes up to ${cap} troops. Higher hero levels and a bigger muster post raise it`;
    else if (!heroes.length && !count) why = 'Choose who goes';
    // Power never changes how many bullets a beast takes; it decides who may ride out and how many come home hurt.
    else if (count < need) why = `A level ${camp.lvl} camp needs at least ${need} troops: heroes alone cannot hold it`;
    else if (!count && odds.id === 'lose') why = 'Far too strong for heroes alone: take troops along';
    return {
      camp: campId,
      heroes: heroes,
      troops: troops,
      count: count,
      cap: cap,
      need: need,
      tier: tier,
      power: power,
      enemy: enemy,
      odds: odds,
      loss: loss,
      // City's caption number: round(all troops x loss)
      about: Math.round(count * loss),
      stands: Math.floor(troops.inf / SUPPORTS.per),
      volleys: Math.floor(troops.arc / SUPPORTS.per),
      haulCap: haulCap,
      allCav: allCav,
      leg: leg,
      // hold-out factor: an all-rider squad holds 40 % shorter, Brann 6 % per skill level
      holdK: (allCav ? SUPPORTS.cavHold : 1) * (1 - march),
      standK: 1 + skillOf('stand'),
      volleyK: (1 + skillOf('volley')) * tierK(tier),
      why: why,
    };
  }
  savePick(pickNow) {
    this.s.pick = { ...pickNow.heroes };
  }

  // ---- Field hospital ----
  // Every patient has a bed of their own: a batch takes as many beds as it has patients, all treated at once.
  bedsUsed() {
    return this.s.treating.reduce((sum, batch) => sum + batch.n, 0);
  }
  // The guided chain's treatment is on the house: the first one, while the hospital step is open, so the tutorial
  // can always be done (a first expedition lost with no scrap still has a patient and nothing to pay with).
  treatFree() {
    return this.s.tut === 'hospital' && !this.s.freeTreat;
  }
  treatEach(group) {
    return this.treatFree() ? 0 : HOSPITAL.cost(group.tier);
  }
  // How many of a group could be treated now (free beds, scrap), and why not all of them.
  treatable(group, beds = HOSPITAL.beds - this.bedsUsed(), scrap = this.s.scrap | 0) {
    const each = this.treatEach(group),
      afford = each ? Math.floor(scrap / each) : Infinity,
      take = Math.max(0, Math.min(group.n, beds, afford));
    return { each: each, take: take, why: beds <= 0 ? 'No free beds' : afford <= 0 ? `${each - scrap} scrap short` : null };
  }
  // At least one treatment can start now (a bed is free and the scrap is there).
  canTreat() {
    return this.s.wounded.some((group) => this.treatable(group).take > 0);
  }
  // Treat up to n of a wounded group: capped by free beds and by scrap. Returns the batch.
  treat(index, n = Infinity) {
    const group = this.s.wounded[index];
    if (!group) return { ok: false };
    const { each, take: can, why } = this.treatable(group),
      take = Math.min(can, n);
    if (take <= 0) return { ok: false, why: why };
    const free = !each;
    this._pay({ scrap: take * each });
    group.n -= take;
    if (group.n <= 0) this.s.wounded.splice(index, 1);
    const start = nowSecs();
    this.s.treating.push({ type: group.type, tier: group.tier, n: take, t0: start, t1: start + Math.ceil(take * HOSPITAL.secs(group.tier)) });
    // the free treatment is one batch: the next one is paid for
    if (free) this.s.freeTreat = 1;
    return { ok: true, n: take, free: free };
  }
  // "Treat N, most urgent first": the groups with the fewest expeditions left go first.
  treatAll() {
    let total = 0,
      last = null;
    for (;;) {
      const order = this.s.wounded.map((group, i) => [group, i]).sort((a, b) => a[0].left - b[0].left);
      if (!order.length) break;
      const result = this.treat(order[0][1]);
      if (!result.ok) {
        last = result;
        break;
      }
      total += result.n;
    }
    return total ? { ok: true, n: total } : last || { ok: false, why: 'Nobody is wounded' };
  }
  // Batches that are done go back to the ranks. Returns them (for the toast).
  hospitalTick(now = nowSecs()) {
    const done = this.s.treating.filter((batch) => batch.t1 <= now);
    if (!done.length) return [];
    this.s.treating = this.s.treating.filter((batch) => batch.t1 > now);
    for (const batch of done) {
      this.s.troops[batch.type] += batch.n;
    }
    return done;
  }

  // ---- Reward Pool (City's pool, simulated players) ----
  // The 24 simulated players of a round: City's floor(40 u^2) Relics each.
  static poolOthers(round) {
    const rng = mulberry32((round * 2654435761) >>> 0),
      list = [];
    for (let i = 0; i < POOL.players; i++) {
      list.push({
        name: `${pick(NAME_ADJECTIVES, rng)}${pick(NAME_NOUNS, rng)}_${1000 + Math.floor(rng() * 9000)}`,
        n: Math.floor(POOL.most * Math.pow(rng(), 2)),
      });
    }
    return list;
  }
  poolInfo(now = nowSecs()) {
    const round = Math.floor(now / POOL.round),
      progress = (now - round * POOL.round) / POOL.round,
      grow = Math.pow(progress, 0.7),
      others = MetaProfile.poolOthers(round).map((other) => ({ name: other.name, n: Math.floor(other.n * grow) })),
      mine = this.s.pool.round === round ? this.s.pool.mine : 0,
      total = others.reduce((sum, other) => sum + other.n, 0),
      share = mine ? mine / (mine + total) : 0;
    return {
      round: round,
      left: POOL.round * (1 - progress),
      progress: progress,
      mine: mine,
      others: others,
      total: total + mine,
      share: share,
      meth: POOL.pays * share * 1000,
      held: this.s.res.err,
    };
  }
  // A finished round pays by share. Payouts not yet shown wait in pool.paid for the payout card.
  poolSettle(now = nowSecs()) {
    const pool = this.s.pool,
      round = Math.floor(now / POOL.round);
    if (pool.round !== null && pool.round < round && pool.mine > 0) {
      const total = MetaProfile.poolOthers(pool.round).reduce((sum, other) => sum + other.n, 0),
        share = pool.mine / (pool.mine + total),
        eth = POOL.pays * share,
        entry = { round: pool.round, relics: pool.mine, share: share, eth: eth };
      pool.hist.unshift(entry);
      pool.hist.length = Math.min(pool.hist.length, POOL.keepHist);
      pool.earned += eth;
      pool.paid.push(entry);
      pool.mine = 0;
    }
    if (pool.round !== round) {
      pool.round = round;
      pool.mine = 0;
    }
    return pool.paid;
  }
  contribute(now = nowSecs()) {
    this.poolSettle(now);
    const held = this.s.res.err;
    if (held <= 0) return { ok: false, why: 'No Relics. Win them on expeditions' };
    this.s.pool.mine += held;
    this.s.res.err = 0;
    return { ok: true, n: held };
  }

  // ---- Guns, forge and supplies (unchanged) ----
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
    if (nextLevel === WEAPON_UPGRADE.tuneAt && !tune) {
      return { ok: false, why: 'Choose a tuning', needTune: true };
    }
    if (!canAfford(save, cost)) {
      return { ok: false, why: 'Not enough scrap or shards' };
    }
    this._pay(cost);
    save.weapons[weaponId] = nextLevel;
    if (nextLevel === WEAPON_UPGRADE.tuneAt) {
      save.tunes[weaponId] = tune;
    }
    return { ok: true };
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
    if (!cost) return { ok: false, why: 'Finished' };
    if (!canAfford(this.s, cost)) return { ok: false, why: 'Not enough scrap or shards' };
    this._pay(cost);
    this.s.forge[forgeId] = (this.s.forge[forgeId] || 0) + 1;
    return { ok: true };
  }
  carry(supply) {
    return supply === 'medkit' ? PLAYER.medkit.carry + (this.s.forge.medkit || 0) : PLAYER.grenade.carry + (this.s.forge.nade || 0);
  }
  buySupply(supply) {
    const save = this.s,
      field = supply === 'medkit' ? 'medkits' : 'nades',
      cost = SUPPLIES[supply].cost;
    if (save[field] >= this.carry(supply)) return { ok: false, why: 'You cannot carry more' };
    if (!canAfford(save, cost)) return { ok: false, why: 'Not enough scrap' };
    this._pay(cost);
    save[field]++;
    return { ok: true };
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

  // ---- Settlement: the squad is home ----
  // result: { won, scrap, shard, kills, time, level, offer, plan, medkits, nades, wounded: { inf, arc, cav }, haul }
  finish(result, rng = Math.random) {
    const save = this.s,
      offer = result.offer,
      plan = result.plan,
      camp = campDef(offer.camp || offer.id),
      info = camp ? this.campInfo(camp.id) : null,
      won = !!result.won,
      keep = won ? 1 : FAIL_KEEP,
      loot = Math.round(result.scrap * keep),
      shards = won ? result.shard + offer.shard : 0,
      bank = {
        loot: loot,
        lost: result.scrap - loot,
        shards: shards,
        haul: 0,
        haulCap: plan ? plan.haulCap : 0,
        stash: info ? info.stash : 0,
        relics: 0,
        xp: 0,
        frags: [],
        joined: [],
        wounded: { inf: 0, arc: 0, cav: 0 },
        woundedN: 0,
        lostTroops: [],
        firstWin: false,
      };
    // the wagon is home: the expedition is off the record (a reload no longer settles it)
    delete save.away;
    save.scrap += loot;
    save.shard += shards;
    save.runs++;
    save.kills += result.kills || 0;
    save.medkits = Math.max(0, result.medkits ?? save.medkits);
    save.nades = Math.max(0, result.nades ?? save.nades);
    // The deadline: groups already waiting lose one expedition; at none left they are lost.
    for (const group of save.wounded) group.left--;
    bank.lostTroops = save.wounded.filter((group) => group.left <= 0).map((group) => ({ type: group.type, n: group.n }));
    save.wounded = save.wounded.filter((group) => group.left > 0);
    // Cleared camps come back after two expeditions.
    for (const id in save.camps) {
      if (save.camps[id].back > 0) save.camps[id].back--;
    }
    if (won) {
      const firstWin = !save.firstCamp;
      bank.firstWin = firstWin;
      save.firstCamp = true;
      save.wins++;
      save.zoneWins[offer.zone] = (save.zoneWins[offer.zone] || 0) + 1;
      if (!save.best[offer.zone] || offer.threat > save.best[offer.zone]) save.best[offer.zone] = offer.threat;
      if (info) {
        bank.relics = info.relics;
        bank.xp = info.xp;
        bank.haul = Math.min(info.stash, Math.round(result.haul ?? bank.haulCap));
        save.res.err += bank.relics;
        save.res.xp += bank.xp;
        save.scrap += bank.haul;
        const rec = this.campRec(camp.id);
        rec.wins++;
        rec.back = CAMP_RULES.back;
        if (camp.kind === 'lair') save.bosses[offer.zone] = 1;
        // Fragments: City's first win is scripted (10 of Vela); later a roll by the camp's kind.
        const give = (id, n, why) => {
          if (!id) return;
          const joined = this.addFrags(id, n);
          bank.frags.push({ id: id, n: n, why: why, joined: joined, have: save.frags[id] || 0 });
          if (joined) bank.joined.push(id);
        };
        if (firstWin && !this.owned('vela')) {
          give('vela', RARITY.rare.frags, 'first');
        } else if (rng() < info.frag.chance) {
          const locked = HERO_ORDER.filter((id) => !this.owned(id) && id !== 'brann'),
            pool = camp.kind === 'lair' && locked.length ? locked : HERO_ORDER.filter((id) => id !== 'brann' || this.owned(id));
          give(pool[Math.floor(rng() * pool.length)], info.frag.n, camp.kind === 'lair' ? 'lair' : 'chance');
        }
        // City gives Brann with the Stable; here clearing camp 3 brings him.
        if (camp.id === 'camp3' && this.join('brann')) bank.joined.push('brann');
      }
    }
    // Wounded: from the fight (Run.wounded), never more than were sent; heroes are never wounded.
    if (plan) {
      for (const type of TROOP_ORDER) {
        const n = clamp(Math.round((result.wounded && result.wounded[type]) || 0), 0, Math.min(plan.troops[type], save.troops[type]));
        if (!n) continue;
        bank.wounded[type] = n;
        bank.woundedN += n;
        save.troops[type] -= n;
        // City merges a type and tier into one group and restarts its clock
        const group = save.wounded.find((entry) => entry.type === type && entry.tier === plan.tier);
        if (group) {
          group.n += n;
          group.left = HOSPITAL.keep;
        } else {
          save.wounded.push({ type: type, tier: plan.tier, n: n, left: HOSPITAL.keep });
        }
      }
    }
    // The guided chain after the first expedition: the hospital, then the pool.
    if (save.tut === 'due') {
      save.tut = save.wounded.length ? 'hospital' : 'pool';
      bank.tutorial = save.tut;
    }
    bank.zoneOpened = (won && camp && camp.kind === 'lair' && ZONE_ORDER[ZONE_ORDER.indexOf(offer.zone) + 1]) || null;
    bank.unlocks = this.fresh();
    this.save();
    return bank;
  }
  // The tutorial moves on when its step is done (called by the panels after an action).
  tutDone(step) {
    if (this.s.tut === step) {
      this.s.tut = step === 'hospital' ? 'pool' : 'done';
      return true;
    }
    return false;
  }
}
// Beast costs for the pack preview.
var MOBS_COST = Object.fromEntries(Object.entries(MOBS).map(([kind, def]) => [kind, def.cost || 4]));
var stripZeroCosts = (cost) => {
  const out = {};
  for (const res in cost) {
    if (cost[res] > 0) {
      out[res] = cost[res];
    }
  }
  return out;
};
export {
  makeBaseStats,
  MetaProfile,
  campDef,
  campTier,
  campName,
  lairName,
  oddsOf,
  lossShare,
  splitWounds,
  campPlace,
  heroStats,
  heroPower,
  heroLead,
  heroK,
  skillLevel,
  unitPower,
};
