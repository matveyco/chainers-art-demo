import { ChainerAvatar, makeLook } from '../world/avatar.js';
import { Level } from './level.js';
import { FxSystem } from './fx.js';
import { Projectiles } from './shots.js';
import { Mobs } from './mobs.js';
import { Arsenal } from './arsenal.js';
import { Squad } from './squad.js';
import { Panels } from './panels.js';
import { clamp } from '../core/util.js';
import { PlayerController } from './player.js';
import { Run } from './run.js';
import { Hud, keyCap } from './hud.js';
import { PLAYER, OUTPOST_UNLOCKS, JOBS, ZONES, xpToNext } from './config.js';
import { pc } from '../world/engine.js';
// The sound of each beast cue (mobs.js cb.sfx, plus pain, death and step raised here), played where the beast
// stands. A cue is one sound id (audio.js), or one per size class: small, mid, big (elites, alphas, anything of 400 hp
// or more), boss; crystal_<size> replaces it for Shardfall's beasts when given, still_<size> always for the crystal
// things that never move (spire, nest: a class left out is silent for them).
var MOB_SOUNDS = {
  alert: 'alert',
  crash: 'crash',
  blink: 'blink',
  // Every attack has its own sound at the start of its wind-up (mobs.js).
  windup_bite: 'wu_bite',
  windup_charge: 'wu_charge',
  windup_slam: 'wu_slam',
  windup_spit: 'wu_spit',
  windup_beam: 'wu_beam',
  windup_mortar: 'wu_mortar',
  windup_quill: 'wu_quill',
  windup_leap: 'wu_leap',
  windup_summon: 'wu_summon',
  windup_burst: 'wu_burst',
  windup_blink: 'wu_blink',
  strike_bite: 'bite',
  strike_charge: 'roar',
  strike_slam: 'slam',
  strike_beam: 'beam',
  strike_quill: 'st_quill',
  strike_spit: 'spit',
  strike_mortar: 'st_mortar',
  strike_summon: 'roar',
  strike_leap: 'st_leap',
  strike_burst: 'explode',
  // A Shardling running in: a rising crystal whine.
  kamikaze: 'kamikaze_whine',
  // An elite, alpha or boss first sees you.
  intro: { big: 'sting_elite', boss: 'sting_boss' },
  death_boss: 'dies_boss',
  collapse: 'boss_fall',
  pain: {
    small: 'pain_s',
    mid: 'pain_m',
    big: 'pain_l',
    boss: 'pain_boss',
    // Shardfall's living crystal beasts crack as they yelp (and shatter when they die)
    crystal_small: 'pain_crystal',
    crystal_mid: 'pain_shard',
    crystal_big: 'pain_shard_l',
    still_big: 'pain_crystal',
  },
  death: {
    small: 'death_s',
    mid: 'death_m',
    big: 'death_l',
    crystal_small: 'shatter_s',
    crystal_mid: 'shatter_s',
    crystal_big: 'shatter_l',
    still_big: 'shatter_l',
  },
  step: { big: 'stomp_l', boss: 'stomp_boss' },
};
// Cues that are music more than a sound in the world: heard at full strength wherever the beast is, leaning a
// little towards it (the banner shows at the same moment).
var MOB_STINGERS = new Set(['intro']);
// The shortest time between two footfalls of one beast (s): a charge or a fast gait would otherwise drum.
var STEP_GAP = { big: 0.26, boss: 0.34 };
var mobSize = (mob) => {
  const def = mob.def;
  return def.boss ? 'boss' : def.elite || mob.alpha || def.hp >= 400 ? 'big' : def.hp >= 120 ? 'mid' : 'small';
};
var mobSound = (cue, mob) => {
  const sound = MOB_SOUNDS[cue];
  if (!sound || typeof sound === 'string') {
    return sound || null;
  }
  const size = mobSize(mob);
  if (mob.def.speed === 0) {
    return sound['still_' + size] || null;
  }
  const crystal = mob.def.zone === 'shard' && sound['crystal_' + size];
  return crystal || sound[size] || null;
};
var TROOP_NAMES = {
  inf: { one: 'Infantry', many: 'Infantry' },
  arc: { one: 'Archer', many: 'Archers' },
  cav: { one: 'Cavalry rider', many: 'Cavalry' },
};
class Game {
  constructor({ engine: engine, seasons: seasons, input: input, sfx: sfx, meta: meta, studio: studio }) {
    Object.assign(this, {
      engine: engine,
      seasons: seasons,
      input: input,
      sfx: sfx,
      meta: meta,
      studio: studio,
    });
    this.mode = 'boot';
    this.time = 0;
    this.slow = 1;
    this.slowT = 0;
    this.cinematic = false;
    this.fx = new FxSystem(engine);
    this.fx.wind = () => (seasons.def ? seasons.def.wind : 1);
    this.level = new Level(engine, this.fx);
    this.player = new PlayerController(engine, input, this.level, this.fx);
    this.shots = new Projectiles(engine, this.level, this.fx);
    this.mobs = new Mobs(engine, this.level, this.fx, this.shots);
    this.shots.mobs = this.mobs;
    this.shots.actors = () => this.mobs.actors;
    this.arsenal = new Arsenal(engine, input, this.player, this.level, this.fx, this.shots, this.mobs);
    this.squad = new Squad(this);
    this.hud = new Hud(this);
    this.panels = new Panels(this);
    this.run = null;
    this.offer = null;
    // the camp picked on the map (an id of CAMPS)
    this.camp = null;
    this.marchHold = false;
    this.uses = [];
    this.useT = 0;
    this.useOn = null;
    this.choosing = false;
    this.player.radius = PLAYER.radius;
    this.player.height = PLAYER.height;
    this.player.isPlayer = true;
    // beasts block the player's body
    this.player.beasts = this.mobs;
    Object.defineProperty(this.player, 'alive', {
      get() {
        return !this.dead;
      },
    });
    this._wire();
    this._wireStats();
    const settings = meta.s.settings;
    input.sens = settings.sens;
    this.player.fovBase = settings.fov;
    sfx.on = settings.sfx !== false;
    sfx.musicOn = settings.music !== false;
    input.onLock = (locked) => this._onLock(locked);
    window.addEventListener('keydown', (keyEvent) => this._key(keyEvent));
    engine.onUpdate((dt) => this.update(dt));
    window.addEventListener('beforeunload', () => this.meta.save());
  }
  _wire() {
    const { mobs: mobs, shots: shots, player: player, arsenal: arsenal, hud: hud, sfx: sfx, fx: fx } = this;
    // ---- Hit feedback, merged. Every damage event the player causes inside one volley (a trigger pull with all its
    // pellets and pierces, a blast, a beam tick, a swing) is summed per beast, then confirmed once: one number per
    // beast, one hit marker, one sound, one flinch.
    const ZONE_RANK = { body: 0, armor: 1, head: 2, weak: 2 };
    // Hit-marker classes (hud.js): shape first; the strongest class in a volley wins.
    const MARK_RANK = { body: 0, armor: 1, weak: 2, break: 3, kill: 4, weakkill: 5 };
    let volley = null,
      depth = 0,
      lastSound = -1,
      lastRank = -1;
    const confirm = (entries) => {
      let rank = -1,
        marker = 'body',
        markRank = -1,
        landed = 0,
        audible = false,
        big = null;
      for (const e of entries) {
        const kind = e.killed ? 'kill' : e.crit ? 'crit' : e.zone === 'armor' ? 'armor' : '',
          r = e.killed ? 3 : e.crit ? 2 : e.zone === 'armor' ? 1 : 0,
          cls = e.killed ? (e.crit ? 'weakkill' : 'kill') : e.broke ? 'break' : e.crit ? 'weak' : e.zone === 'armor' ? 'armor' : 'body';
        if (!e.quiet || e.killed || Math.random() < 0.35) {
          hud.number(e.x, e.y + 0.3, e.z, e.dealt, kind, e.mob);
        }
        if (r > rank) rank = r;
        if (MARK_RANK[cls] > markRank) {
          markRank = MARK_RANK[cls];
          marker = cls;
        }
        landed += e.hits || 1;
        audible = audible || !e.quiet || e.killed;
        const mob = e.mob;
        // A flinch you can see, by the share of health this volley took (elites and bosses less).
        if (e.target) {
          // Range targets: confirmed like a beast, no flinch (they squash on every hit already).
        } else if (mob.alive) {
          const share = e.dealt / Math.max(1, mob.maxHp || e.dealt),
            weight = mob.def.boss ? 0.25 : mob.def.elite ? 0.5 : 1;
          mob.flinchV = (mob.flinchV || 0) + clamp(share * 900, e.quiet ? 15 : 60, 320) * weight * (e.crit ? 1.3 : 1);
        } else if (e.killed && (mob.def.elite || mob.def.boss || (mob.maxHp || 0) >= 300)) {
          big = mob;
        }
      }
      // Pellet guns: one marker per pull, its ticks as long as the share of pellets that landed.
      const gun = arsenal.W,
        pellets = gun && gun.pellets > 1 && !entries.some((e) => e.blast) ? gun.pellets : 0;
      hud.hitmarker(marker, pellets ? { pellets: landed, of: pellets } : null);
      // One sound per volley; a weaker one inside 30 ms of a stronger one is dropped (pellets, direct hit + blast).
      const now = this.time;
      if (audible && !(now - lastSound < 0.03 && rank <= lastRank)) {
        lastSound = now;
        lastRank = rank;
        if (rank === 3) {
          sfx.play('kill_thump');
          sfx.play('kill', { vol: 0.7 });
        } else if (rank === 2) {
          sfx.play('hit_dink');
          sfx.play('crit', { vol: 0.4 });
        } else if (rank === 1) {
          sfx.play('hit_clank');
          sfx.play('armor', { vol: 0.6 });
        } else {
          sfx.play('hit_tick');
          sfx.play('hit', { vol: 0.55 });
        }
      }
      // A short hit-stop on big kills: beasts, debris and projectiles freeze; the player and the gun do not.
      if (big) {
        fx.hitStop(big.def.boss ? 0.11 : 0.065, 0.05);
      }
    };
    const beginVolley = () => {
        if (!depth++) volley = new Map();
      },
      endVolley = () => {
        if (depth <= 0 || --depth) return;
        const merged = volley;
        volley = null;
        if (merged.size) confirm([...merged.values()]);
      };
    mobs.cb.hurt = (mob, dealt, zone, killed, crit, hit) => {
      const byPlayer = hit && hit.owner === player;
      // A pain voice for a hit that hurts (a tenth of its health or 60, or a crit), at most every 0.45 s (bosses 1.2 s).
      const hurts = crit || dealt >= Math.min((mob.maxHp || 100) * 0.1, 60);
      if (!killed && !(hit && hit.dot) && hurts && this.time >= (mob.painT || 0)) {
        mob.painT = this.time + (mob.def.boss ? 1.2 : 0.45);
        mobs.cb.sfx('pain', mob);
      }
      if (hit && hit.dot) {
        hud.number(mob.x, mob.y + mob.def.size[1] * mob.sc, mob.z, dealt, 'armor', mob);
        return;
      }
      if (!byPlayer) {
        return;
      }
      if (this.run) {
        this.run.dmgDone += dealt;
      }
      const entry = volley && volley.get(mob);
      // This hit broke an armour plate (mobs.damage breaks it before it reports the hit).
      const broke = zone === 'armor' && !!hit.part && hit.part.alive === false;
      if (entry) {
        entry.dealt += dealt;
        entry.hits++;
        entry.killed = entry.killed || killed;
        entry.crit = entry.crit || crit;
        entry.broke = entry.broke || broke;
        entry.quiet = entry.quiet && !!hit.quiet;
        if ((ZONE_RANK[zone] || 0) > (ZONE_RANK[entry.zone] || 0)) entry.zone = zone;
        return;
      }
      const fresh = {
        mob,
        dealt,
        zone,
        killed,
        crit,
        broke,
        hits: 1,
        blast: !!hit.blast,
        quiet: !!hit.quiet,
        x: hit.x ?? mob.x,
        y: hit.y ?? mob.y + 1,
        z: hit.z ?? mob.z,
      };
      if (volley) {
        volley.set(mob, fresh);
      } else {
        confirm([fresh]);
      }
    };
    // Outpost range targets join the same merge: one number, one marker and one sound per target per pull.
    this._targetHit = (ref, dealt, x, y, z, quiet = false) => {
      const entry = volley && volley.get(ref);
      if (entry) {
        entry.dealt += dealt;
        entry.quiet = entry.quiet && quiet;
        return;
      }
      const fresh = { mob: ref, target: true, dealt, zone: 'body', killed: false, crit: false, quiet, x, y, z };
      if (volley) {
        volley.set(ref, fresh);
      } else {
        confirm([fresh]);
      }
    };
    mobs.cb.kill = (mob, hit, centre) => {
      const run = this.run,
        mine = !!hit && hit.owner === player;
      // Experience this kill paid, for the kill line under the crosshair.
      const xpTotal = () => {
        let total = run.xp;
        for (let level = 1; level < run.level; level++) total += xpToNext(level);
        return total;
      };
      const before = run && mine ? xpTotal() : 0;
      if (run) {
        run.onKill(mob, hit, centre);
      }
      if (mine && !mob.def.nest && mob.tag !== 'nest') {
        hud.killLine(mob.alpha ? `Pack leader · ${mob.def.name}` : mob.def.name, {
          xp: run ? xpTotal() - before : 0,
          weak: hit.zone === 'weak' || hit.zone === 'head',
        });
      }
      // The player's own kills are confirmed by the kill thump already; others are heard where they fall.
      if (!hit || hit.owner !== player) {
        sfx.at('kill', mob.x, mob.z, 1);
      }
      mobs.cb.sfx('death', mob);
      if (mob.def.elite || mob.def.boss) {
        fx.shake(0.4);
      }
    };
    mobs.cb.sfx = (cue, mob) => {
      const sound = mobSound(cue, mob);
      if (!sound) return;
      const vol = mob.def.boss ? 1.3 : mob.def.elite ? 1 : 0.7;
      if (MOB_STINGERS.has(cue)) {
        sfx.cue(sound, mob.x, mob.z, vol);
      } else {
        sfx.at(sound, mob.x, mob.z, vol);
      }
    };
    mobs.cb.boom = (mob, x, y, z, radius, dmg) => {
      sfx.at('explode', x, z, 0.9);
      this.blastActors(x, y, z, radius, dmg, mob);
      fx.later(0.03, () =>
        mobs.blast(x, y, z, radius * 0.8, dmg * 0.6, {
          owner: null,
          knock: 4,
        }),
      );
    };
    mobs.cb.armor = (mob) => {
      sfx.at('armor_break', mob.x, mob.z, 1);
      hud.toast('Armour broken: hit the sore spot', 'good');
    };
    shots.onHitMob = (shot, hit, x, y, z) => {
      if (shot.dmg > 0) {
        beginVolley();
        const result = mobs.damage(hit.mob, shot.dmg, {
          zone: hit.zone,
          part: hit.part,
          headK: (shot.W && shot.W.head ? shot.W.head : 1.5) * player.stats.weak,
          weakK: player.stats.weak,
          x: x,
          y: y,
          z: z,
          dx: shot.vx,
          dz: shot.vz,
          owner: shot.owner === 'player' ? player : null,
          weapon: shot.W ? shot.W.id : null,
          knock: 1.5,
          slow: player.stats.tar ? 1.6 : 0,
        });
        endVolley();
        fx.burst(result.crit ? 'crit' : 'energy', x, y, z, 6, 1, {
          colors: result.crit ? void 0 : [shot.color, '#fffbe8'],
        });
      }
    };
    shots.onHitActor = (shot, actor, x, y, z) => {
      if (shot.dmg > 0) {
        actor.hurt(shot.dmg, shot.from ? shot.from.x : x, shot.from ? shot.from.z : z, 'shot');
      }
      fx.burst('hit', x, y, z, 5, 1);
    };
    shots.onBlast = (shot, x, y, z) => {
      const [radius, dmg] = shot.blast,
        color = shot.look === 'jar' ? '#b06bff' : shot.look === 'glob' ? null : shot.look === 'mud' ? '#8a9a3a' : shot.color;
      fx.explode(x, y, z, radius, color);
      sfx.at('explode', x, z, clamp(radius / 5, 0.5, 1.2));
      if (shot.owner === 'mob') {
        this.blastActors(x, y, z, radius, dmg, shot.from, shot.burn);
        if (shot.look === 'glob') {
          fx.burst('fire', x, y + 0.2, z, 14, 1.2, {
            radius: radius * 0.5,
          });
        }
        return;
      }
      beginVolley();
      mobs.blast(x, y, z, radius, dmg, {
        owner: player,
        weapon: shot.W ? shot.W.id : null,
        knock: 7,
        burn: shot.pool ? 8 : 0,
        slow: shot.pool ? 3 : 0,
      });
      endVolley();
      // Scorch where a player's blast went off on the ground.
      const below = this.level.solids.ray(x, y + 0.5, z, 0, -1, 0, 2, 'shot');
      if (below && below.ground) {
        fx.decal('scorch', below.x, below.y, below.z, below.nx, below.ny, below.nz, Math.min(1.6, radius * 0.4), null);
      }
      const dist = Math.hypot(player.pos.x - x, player.pos.y + 0.9 - y, player.pos.z - z);
      if (dist < radius * 0.75) {
        player.hurt(dmg * 0.22 * (1 - dist / radius), x, z, 'blast');
        const pushK = (7 * (1 - dist / radius)) / (dist || 1);
        player.push((player.pos.x - x) * pushK, 4, (player.pos.z - z) * pushK);
      }
      this.level.solids.near(x, z, radius, (solid) => {
        if (solid.ref && solid.ref.hurt && Math.hypot(solid.x - x, solid.z - z) < radius) {
          solid.ref.hurt(dmg, {
            owner: player,
          });
        }
      });
      mobs.hear(x, z, 60);
    };
    player.cb.hurt = (amount, angle, kind, hpLost) => {
      hud.hurt(angle, !hpLost, amount, kind);
      sfx.play('hurt', {
        vol: clamp(amount / 30, 0.4, 1),
      });
    };
    player.cb.shieldBreak = () => {
      sfx.play('shield_break');
      hud.shieldBreak();
    };
    player.cb.die = () => {
      const stand = this.run && this.run.supports && this.run.supports.stand,
        saved = stand && stand.left > 0;
      sfx.play(saved ? 'mate_down' : 'lose');
      if (saved) {
        hud.banner('You are down', 'The Infantry are coming for you');
      }
    };
    player.cb.step = (inWater, sprinting) =>
      sfx.play('step', {
        vol: sprinting ? 1 : 0.7,
        rate: inWater ? 0.7 : 1,
      });
    player.cb.land = (fallSpeed) =>
      sfx.play('land', {
        vol: clamp(fallSpeed / 14, 0.3, 1),
      });
    player.cb.jump = () => sfx.play('jump');
    player.cb.dash = () => {
      sfx.play('dash');
      this._tip('dash');
    };
    player.cb.slide = () => {
      sfx.play('slide');
      this._slid = /* @__PURE__ */ new Set();
    };
    player.cb.secondWind = () => {
      if (this.run) {
        this.run._windUsed = true;
      }
      hud.banner('Second wind', '');
      sfx.play('revive');
      this.applyStats();
    };
    arsenal.cb.shot = (weapon, count, hits, kills, quiet, heavy = 1) => {
      if (quiet) {
        // Beam ticks: the hum carries it, a crackle now and then.
        if (Math.random() < 0.3) {
          sfx.play(weapon.sfx, { vol: 0.35 });
        }
      } else {
        sfx.gunshot(weapon.sfx, { heavy: heavy });
      }
      this._tip('fire');
    };
    arsenal.cb.reload = () => {
      this._tip('reload');
    };
    // Reload key frames: magazine out / in, rack, cylinder, shells, break-action, bolt.
    // The recorded reload sample is layered under the key frame that seats the rounds.
    arsenal.cb.key = (name, gunId, seat) => {
      sfx.play('rl_' + name);
      if (seat) sfx.play('reload', { vol: 0.45 });
    };
    arsenal.cb.volley = (begin) => (begin ? beginVolley() : endVolley());
    arsenal.cb.impact = (surface, x, y, z) => sfx.at('imp_' + surface, x, z, 0.9);
    arsenal.cb.beam = (on) => sfx.hum(on);
    fx.onTink = (x, y, z) => sfx.at('shell', x, z, 0.5);
    arsenal.cb.dry = () => {
      sfx.play('dry');
      hud.dry();
    };
    arsenal.cb.swap = () => sfx.play('swap');
    arsenal.cb.melee = () => sfx.play('melee');
    arsenal.cb.sfx = (sound, x, z) => (x === void 0 ? sfx.play(sound) : sfx.at(sound, x, z, 1));
    arsenal.cb.throw = () => sfx.play('throw');
    arsenal.cb.heal = (amount) => {
      sfx.play('heal');
      hud.toast(`+${Math.round(amount)} health`, 'good');
    };
    arsenal.cb.need = (reason) => {
      sfx.play('dry');
      hud.toast(
        reason === 'grenade'
          ? 'No jar grenades'
          : reason === 'full'
            ? 'Health is full'
            : reason === 'ammo'
              ? 'Out of ammunition for that gun'
              : 'No medkits',
      );
    };
    arsenal.cb.hit = () => {};
  }
  // Counts for the result card (accuracy, head and weak-spot hits), taken around the feedback callbacks.
  _wireStats() {
    const { mobs, arsenal, player } = this,
      hurt = mobs.cb.hurt,
      shot = arsenal.cb.shot;
    mobs.cb.hurt = (mob, dealt, zone, killed, crit, hit) => {
      const run = this.run;
      if (run && hit && hit.owner === player && !hit.dot) {
        if (zone === 'head') run.headHits++;
        if (zone === 'weak') run.weakHits++;
      }
      hurt(mob, dealt, zone, killed, crit, hit);
    };
    arsenal.cb.shot = (weapon, count, hits, kills, quiet, heavy) => {
      const run = this.run;
      if (run && !quiet) {
        run.shots += count || 0;
        run.hits += Math.min(count || 0, hits || 0);
      }
      shot(weapon, count, hits, kills, quiet, heavy);
    };
  }
  blastActors(x, y, z, radius, dmg, source, burn = 0) {
    for (const actor of this.mobs.actors) {
      if (!actor.alive) continue;
      const dist = Math.hypot(actor.pos.x - x, actor.pos.y + actor.height * 0.5 - y, actor.pos.z - z);
      if (
        !(dist > radius + actor.radius) &&
        (actor.hurt(dmg * clamp(1.15 - dist / radius, 0.3, 1), source ? source.x : x, source ? source.z : z, 'blast'),
        burn && actor.isPlayer && ((actor.burn = 2.5), (actor.burnDmg = burn), (actor.burnT = 0.5)),
        actor.push)
      ) {
        const pushK = (6 * (1 - dist / (radius + 1))) / (Math.hypot(actor.pos.x - x, actor.pos.z - z) || 1);
        actor.push((actor.pos.x - x) * pushK, 3.5, (actor.pos.z - z) * pushK);
      }
    }
  }
  slowmo(factor, duration) {
    this.slow = factor;
    this.slowT = duration;
  }
  applyStats() {
    const stats = this.meta.stats();
    if (this.run) {
      this.run.apply(stats);
    }
    const player = this.player;
    player.stats = stats;
    player.hp = Math.min(player.hp, stats.hp);
    player.shield = Math.min(player.shield, stats.shield);
    player.dashCharges = Math.min(player.dashCharges, stats.dashCharges);
  }
  portrait(chainer) {
    return (this.studio && this.studio.ready && this.studio.portrait(chainer, 'head')) || '';
  }
  setting(key, value, skipSave = false) {
    const settings = this.meta.s.settings;
    settings[key] = value;
    if (key === 'sens') {
      this.input.sens = value;
    } else if (key === 'fov') {
      this.player.fovBase = value;
    } else if (key === 'sfx') {
      this.sfx.on = value;
    } else if (key === 'music') {
      this.sfx.musicOn = value;
      this.sfx._sync();
    } else if (key === 'post') {
      const engine = this.engine;
      if (value && !engine.frame) {
        engine.postFx();
      } else {
        if (engine.frame) {
          engine.frame.enabled = !!value;
        }
      }
      engine.app.graphicsDevice.maxPixelRatio = value ? Math.min(window.devicePixelRatio || 1, 1.5) : 1;
      engine.app.resizeCanvas();
    }
    if (!skipSave) {
      this.meta.save();
    }
  }
  onPanel(open, relock = true) {
    this.input.enabled = !open;
    if (open) {
      this.input.unlock();
    } else {
      if (relock) {
        this.input.lock();
      }
    }
  }
  _onLock(locked) {
    if (locked || this.panels.open || this.mode === 'boot' || this.mode === 'loading') return;
    this.panels.show('pause');
  }
  _key(ev) {
    const panels = this.panels;
    if (panels.open && panels.key(ev)) {
      ev.preventDefault();
      return;
    }
    if (panels.open === 'perk' && ['Digit1', 'Digit2', 'Digit3'].includes(ev.code)) {
      const index = +ev.code.slice(5) - 1,
        pick = panels.arg.picks[index];
      if (pick) {
        panels.act('perk', pick);
      }
      ev.preventDefault();
      return;
    }
    if (ev.code === 'Escape' && panels.open && panels.open !== 'perk' && panels.open !== 'result') {
      panels.act(panels.open === 'tune' ? 'close' : 'close');
      ev.preventDefault();
      return;
    }
    // Tab is the tactical overlay now (update); P and Esc pause.
    if (ev.code === 'KeyP' && !panels.open && this.mode !== 'boot' && this.mode !== 'loading') {
      panels.show('pause');
      ev.preventDefault();
    }
  }
  choose(title, picks, rerolls, onDone) {
    this.choosing = true;
    this.panels.onPick = null;
    this.panels.show('perk', {
      title: title,
      picks: picks,
      rerolls: rerolls,
    });
    this.panels.onPick = (pick) => {
      this.choosing = false;
      onDone(pick);
    };
    this.sfx.play('levelup');
  }
  loading(text) {
    let el = document.getElementById('f-load');
    if (!el) {
      el = document.createElement('div');
      el.id = 'f-load';
      el.style.cssText =
        'position:fixed;inset:0;z-index:90;display:grid;place-items:center;background:#1a120b;color:#fffbe8;font:900 30px Geologica,sans-serif;transition:opacity .4s;text-align:center';
      document.body.appendChild(el);
    }
    if (text) {
      // The login card is still fading out (main.js): the title waits until it is gone instead of showing through.
      const login = document.getElementById('login'),
        fading = !!login && login.classList.contains('out') && login.style.display !== 'none';
      el.innerHTML = `<div${fading ? ' style="opacity:0;transition:opacity .3s .5s"' : ''}>${text}<div style="font:700 15px Geologica,sans-serif;opacity:.75;margin-top:10px">${this._loadSub || ''}</div></div>`;
      el.style.opacity = '1';
      el.style.pointerEvents = 'auto';
      if (fading) {
        const title = el.firstElementChild;
        requestAnimationFrame(() => requestAnimationFrame(() => (title.style.opacity = '1')));
      }
    } else {
      el.style.opacity = '0';
      el.style.pointerEvents = 'none';
    }
  }
  // The first trip to the outpost keeps the plain title card; every expedition travels behind the march overlay.
  _travel(title, subtitle, build) {
    this.mode = 'loading';
    this._loadSub = subtitle;
    this.loading(title);
    const finish = () => {
      build();
      this.loading(null);
    };
    if (this.input.bot) {
      finish();
    } else {
      setTimeout(finish, 60);
    }
  }
  // The march: "On the way" while the land is built, "Coming home" on the way back. It lasts at least the leg
  // (6 s or more) unless Space skips it once the level stands; a bot (scripted test) does not wait unless
  // `marchHold` is set.
  _march(status, march, build, done) {
    this.mode = 'loading';
    this.input.unlock();
    const started = performance.now(),
      wait = this.input.bot && !this.marchHold ? 0 : march.leg * 1000;
    let built = false,
      over = false;
    const finish = () => {
      if (over) return;
      over = true;
      clearInterval(timer);
      window.removeEventListener('keydown', onKey, true);
      this.panels.march(null);
      this._marching = null;
      done();
    };
    const tick = () => {
      const t = (performance.now() - started) / 1000;
      this.panels.march({ ...march, status: status, t: t, built: built });
      if (built && t * 1000 >= wait) finish();
    };
    // The skip keys belong to the march alone: swallowed before the game's own listeners (the result card would
    // take the same Enter/Esc as "home" and close at once; Space would make the player jump in the mission).
    const onKey = (ev) => {
      if (ev.code !== 'Space' && ev.code !== 'Enter' && ev.code !== 'Escape') return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      if (built && !ev.repeat) finish();
    };
    window.addEventListener('keydown', onKey, true);
    const timer = setInterval(tick, 100);
    this._marching = { skip: () => built && finish() };
    tick();
    const doBuild = () => {
      build();
      built = true;
      tick();
    };
    if (this.input.bot) doBuild();
    else setTimeout(doBuild, 350);
  }
  // Test hook: skip the march once the level is built.
  skipMarch() {
    if (this._marching) this._marching.skip();
  }
  toOutpost(first = false, after = null) {
    const build = () => {
      const {
        meta: meta,
        level: level,
        player: player,
        arsenal: arsenal,
        squad: squad,
        mobs: mobs,
        shots: shots,
        seasons: seasons,
        sfx: sfx,
      } = this;
      mobs.clear();
      shots.clear();
      squad.clear();
      this.hud.boss(null);
      this.hud.tgtMob = null;
      this.hud.aim(null);
      this._keepers(null);
      this.run = null;
      this.offer = null;
      this.camp = null;
      seasons.set('autumn', true);
      const unlocked = {};
      for (const unlock of OUTPOST_UNLOCKS) {
        unlocked[unlock.what] = meta.unlocked(unlock.what);
      }
      level.buildOutpost(unlocked);
      mobs.scale = {
        hp: 1,
        dmg: 1,
      };
      mobs.blocked = null;
      mobs.flow = null;
      player.stats = meta.stats();
      player.reset();
      player.place(level.spawn.x, level.spawn.z, level.spawn.yaw);
      this._equip();
      arsenal.free = true;
      // The heroes picked for the next squad wait at the hero hall.
      const hall = level.stations.heroes,
        pick = meta.defaultPick();
      squad.deploy(
        meta.heroIds(pick).map((id) => meta.mateFor(id)),
        {
          x: hall.at.x,
          z: hall.at.z,
          yaw: hall.yaw,
        },
      );
      squad.mates.forEach((mate, i) => {
        mate.caged = true;
        mate.place(hall.at.x + (i - 1) * 1.4 + 0.6, hall.at.z + 1.2 + (i % 2) * 0.8, hall.yaw + 0 + (i - 1) * 25);
      });
      this._outpostUses();
      this._keepers(unlocked);
      for (const target of level.targets || []) {
        this._target(target);
      }
      sfx.music(sfx.files.has('music_outpost') ? 'music_outpost' : 'music_home');
      sfx.ambience('amb_autumn');
      this.mode = 'outpost';
    };
    if (after) {
      // back from an expedition: the march has built the outpost already
      build();
      after();
      return;
    }
    this._travel(first ? 'Chainers Expedition' : 'Rolling home…', first ? 'The outpost, beyond the City gate' : '', () => {
      build();
      // An expedition left mid-way (a reload, a closed tab) was settled as a give-up when the profile loaded.
      const left = first && this.meta.abandoned;
      if (left) {
        this.meta.abandoned = null;
        this.lastResult = left;
        this.panels.show('result', left);
        return;
      }
      // The first arrival's banner waits until the player takes the mouse: the first card would hide it.
      if (first) {
        this._liveBanner = this.meta.isNew
          ? ['The outpost', 'Pick a camp at the map table']
          : this.meta.migrated
            ? ['The outpost has changed', 'Rook leads now: pick a camp at the map table']
            : 'tut';
      }
      this._payouts();
      if (!first) this._tutBanner();
    });
  }
  _keepers(unlocked) {
    for (const keeper of this.keepers || []) {
      keeper.destroy();
    }
    this.keepers = [];
    if (!unlocked) {
      return;
    }
    const stations = this.level.stations,
      specs = {
        gunsmith: [5352247, -1.5, 0.6, 20, 'tool_hammer'],
        supply: [10235665, 1.4, 0.5, -25, null],
        forge: [2610409, -1.7, 0.4, 30, null],
        map: [8068693, 1.9, 0.9, -30, null],
        muster: [7719023, 1.6, 0.6, -20, 'tool_sword'],
        hospital: [3381201, 1.5, 0.4, -15, null],
      };
    for (const what of Object.keys(specs)) {
      if (!unlocked[what] || !stations[what]) continue;
      const [look, sideOff, fwdOff, turn, tool] = specs[what],
        station = stations[what],
        yawRad = (station.yaw * Math.PI) / 180,
        avatar = new ChainerAvatar(
          this.engine,
          {
            id: 'keeper_' + what,
            look: look,
            rarity: 'common',
          },
          {},
        ),
        x = station.x + Math.cos(yawRad) * sideOff + Math.sin(yawRad) * fwdOff,
        z = station.z - Math.sin(yawRad) * sideOff + Math.cos(yawRad) * fwdOff;
      avatar.entity.setPosition(x, this.level.heightAt(x, z), z);
      avatar.entity.setEulerAngles(0, station.yaw + turn, 0);
      if (tool) {
        avatar.setTool(tool);
      }
      this.level.root.addChild(avatar.entity);
      this.level.solids.add({
        kind: 'cyl',
        x: x,
        z: z,
        r: 0.4,
        y0: 0,
        y1: this.level.heightAt(x, z) + 1.9,
        surf: 'wood',
        walk: false,
        shot: false,
      });
      this.keepers.push(avatar);
    }
  }
  _equip() {
    const { meta: meta, arsenal: arsenal } = this,
      save = meta.s,
      look = makeLook({
        look: save.look,
        rarity: 'common',
      }),
      shade = (hex, factor) =>
        '#' +
        [1, 3, 5]
          .map((i) =>
            Math.round(parseInt(hex.slice(i, i + 2), 16) * factor)
              .toString(16)
              .padStart(2, '0'),
          )
          .join('');
    arsenal.setColors({
      sleeve: look.shirt,
      cuff: shade(look.shirt, 0.7),
      skin: look.skin,
      skinDark: shade(look.skin, 0.78),
    });
    arsenal.equip(save.loadout, save.weapons, save.tunes);
    arsenal.medkits = save.medkits;
    arsenal.nades = save.nades;
  }
  _outpostUses() {
    const { level: level, meta: meta } = this,
      stations = level.stations;
    this.uses = [];
    for (const what of Object.keys(stations)) {
      const station = stations[what],
        unlock = OUTPOST_UNLOCKS.find((entry) => entry.what === what);
      this.uses.push({
        x: station.at.x,
        z: station.at.z,
        y: 1.3,
        r: 3.6,
        label: station.verb,
        hold: 0,
        can: () =>
          meta.unlocked(what)
            ? null
            : `${station.label}: opens after ${unlock.at - meta.s.runs} more ${unlock.at - meta.s.runs === 1 ? 'expedition' : 'expeditions'}`,
        fn: () => {
          this.sfx.play('open');
          this.panels.show(what);
        },
      });
    }
    // The wagon leaves from the squad screen; walking up to it opens the map.
    const wagon = level.wagon;
    this.uses.push({
      x: wagon.at.x,
      z: wagon.at.z,
      y: 1.2,
      r: 4.2,
      label: 'Board the wagon',
      hold: 0,
      fn: () => {
        this.sfx.play('open');
        if (this.camp) this.panels.show('squad', this.camp);
        else this.panels.show('map');
      },
    });
  }
  _target(node) {
    const body = node.findByName('sway_body') || node,
      pos = node.getPosition().clone(),
      ref = {
        hurt: (dmg, source) => {
          this.fx.squash(body, 0.12, 0.25);
          // Merged per pull with the beast hits (_wire); number, marker and sound come from there.
          this._targetHit(
            ref,
            dmg,
            source && source.x !== void 0 ? source.x : pos.x,
            ((source && source.y) || pos.y + 1.4) - 0.3,
            source && source.z !== void 0 ? source.z : pos.z,
            !!(source && source.quiet),
          );
          this.fx.burst(
            'chips',
            (source && source.x) || pos.x,
            (source && source.y) || pos.y + 1.3,
            (source && source.z) || pos.z,
            3,
            0.8,
            {
              colors: ['#cf9a5a', '#e6dcc0', '#a27440'],
            },
          );
        },
      };
    if (node.solid) {
      node.solid.ref = ref;
      node.solid.surf = 'wood';
    }
  }
  // Choose the target (a camp id). Kept under its old name for the test hooks: pickOffer() with no id or an unknown
  // one takes the next ready camp.
  pickOffer(id) {
    const meta = this.meta,
      camp = (id && meta.campState(id).state === 'ready' && id) || (meta.nextCamp() && meta.nextCamp().id);
    this.camp = camp || null;
    this.offer = camp ? meta.offerFor(camp) : null;
    return this.camp;
  }
  goalText() {
    if (this.mode !== 'outpost') return '';
    return this._goal().goal;
  }
  // The outpost's goal line and its marker: the guided chain first, then wounded that wait for treatment (while a
  // treatment can start), else the map table.
  _goal() {
    const tut = this._tutStep();
    if (tut) return tut;
    const meta = this.meta,
      waiting = meta.s.wounded.reduce((sum, group) => sum + group.n, 0);
    if (waiting && meta.unlocked('hospital') && meta.canTreat()) {
      const due = meta.s.wounded.filter((group) => group.left <= 1).reduce((sum, group) => sum + group.n, 0);
      return {
        station: 'hospital',
        goal: due
          ? `${waiting} wounded wait at the field hospital: ${due} ${due === 1 ? 'is' : 'are'} lost when your next expedition ends`
          : `${waiting} wounded wait at the field hospital`,
      };
    }
    return { station: 'map', goal: 'Pick a camp at the map table' };
  }
  // The guided chain after the first expedition: treat the wounded, then put the Relics into the pool.
  _tutStep() {
    const meta = this.meta,
      tut = meta.s.tut;
    if (tut === 'hospital') {
      if (!meta.s.wounded.length) {
        meta.tutDone('hospital');
        meta.save();
        return this._tutStep();
      }
      // The first treatment is free (meta.treatFree), so this holds; should it not, the step waits for scrap.
      if (!meta.canTreat()) {
        return {
          station: 'map',
          goal: 'Win scrap at a camp, then treat your wounded at the field hospital',
          banner: ['Some of ours came back hurt', 'The field hospital treats them for scrap: win some at a camp'],
        };
      }
      return {
        station: 'hospital',
        goal: 'Treat your wounded troops at the field hospital',
        banner: ['Some of ours came back hurt', 'The field hospital saves them if they get there in time'],
      };
    }
    if (tut === 'pool') {
      // No Relics yet (the first expedition was lost): the way to the pool goes through the map table.
      if (meta.s.res.err <= 0) {
        return {
          station: 'map',
          goal: 'Win Relics at a camp, then put them into the Reward Pool',
          banner: ['No Relics yet', 'Clear a camp: its Relics go into the Reward Pool'],
        };
      }
      return {
        station: 'pool',
        goal: 'Put your Relics into the Reward Pool',
        banner: ['The camp left Relics behind', 'Put them into the Reward Pool for a share of the payout'],
      };
    }
    return null;
  }
  _tutBanner() {
    const step = this._tutStep();
    if (step && this._tutSaid !== step.station) {
      this._tutSaid = step.station;
      // behind a full-screen panel (the result card going to the hospital) it waits for the panel to close; the
      // panels drop it when the step is done in the meantime (Panels._tut)
      const say = () => this.hud.banner(step.banner[0], step.banner[1]);
      say.tut = true;
      this.panels.later(say);
    }
  }
  // Payouts of the pool that finished while you were away meet you at the gate.
  _payouts() {
    const paid = this.meta.poolSettle();
    if (paid.length && !this.panels.open) {
      this.panels.show('payout');
    }
  }
  afterMeta() {
    if (this.mode === 'outpost') {
      const carried = this.arsenal.slots.join(),
        loadout = this.meta.s.loadout.join(),
        gunKey = JSON.stringify(this.meta.s.weapons) + JSON.stringify(this.meta.s.tunes);
      if (carried !== loadout || gunKey !== this._lv) {
        this._lv = gunKey;
        this._equip();
        this.arsenal.free = true;
      }
      this.player.stats = this.meta.stats();
      this.player.hp = this.player.stats.hp;
      this.player.shield = this.player.stats.shield;
    }
  }
  // Attack: the squad sheet's plan goes out. Without a plan (a test hook) the camp's default squad goes.
  depart(plan = null) {
    const meta = this.meta;
    if (!this.camp && !this.pickOffer()) return;
    if (!plan) plan = meta.plan(this.camp, meta.defaultPick());
    if (plan.why) {
      this.hud.toast(plan.why, 'warn');
      return;
    }
    const offer = (this.offer = meta.offerFor(this.camp)),
      zone = ZONES[offer.zone],
      info = meta.campInfo(this.camp);
    // on record until the wagon is home: a reload or a closed tab now settles it as a give-up (meta.load)
    meta.setAway(offer, plan);
    this.sfx.play('whoosh');
    this._march(
      'out',
      { info: info, plan: plan, leg: plan.leg, job: JOBS[offer.type], zone: zone, n: meta.s.runs + 1 },
      () => this._buildMission(offer, plan),
      () => {
        this.mode = 'mission';
        this.input.lock();
        this.run.say(this.run.def.verb, `${info.name} · Level ${info.level} · ${zone.name}`);
      },
    );
  }
  _buildMission(offer, plan) {
    const {
      meta: meta,
      level: level,
      player: player,
      arsenal: arsenal,
      squad: squad,
      mobs: mobs,
      shots: shots,
      seasons: seasons,
      sfx: sfx,
    } = this;
    const zone = ZONES[offer.zone];
    mobs.clear();
    shots.clear();
    squad.clear();
    this._keepers(null);
    this.hud.tgtMob = null;
    this.hud.aim(null);
    seasons.set(zone.look, true);
    level.buildMission(offer);
    this.run = new Run(this, offer, plan);
    this.hud.prepMap(); // the Tab map is drawn here, behind the march card, not on the first Tab press
    player.stats = meta.stats();
    player.reset();
    player.place(level.spawn.x, level.spawn.z, level.spawn.yaw);
    this._equip();
    arsenal.free = false;
    squad.deploy(
      plan.heroes.map((id) => meta.mateFor(id)),
      level.spawn,
    );
    this.uses = this.run.use;
    this.run.start();
    sfx.music(zone.music);
    sfx.ambience(zone.amb);
    // the HUD runs while the march card covers it; the world waits (mode 'loading')
  }
  endRun(won) {
    const run = this.run,
      arsenal = this.arsenal,
      plan = run.plan,
      result = {
        won: won,
        scrap: run.scrap,
        shard: run.shard,
        kills: run.kills,
        time: run.time,
        level: run.level,
        offer: run.offer,
        plan: plan,
        medkits: arsenal.medkits,
        nades: arsenal.nades,
        wounded: run.over.wounded.byType,
        haul: run.haul.carried,
        squadSize: plan ? plan.heroes.length : 0,
        stats: {
          shots: run.shots,
          hits: run.hits,
          headHits: run.headHits,
          weakHits: run.weakHits,
          headKills: run.headKills,
          dmg: Math.round(run.dmgDone),
          bestCombo: run.bestCombo,
          volleyKills: run.volleyKills,
          standsUsed: run.supports ? run.supports.stand.total - run.supports.stand.left : 0,
          standsTotal: run.supports ? run.supports.stand.total : 0,
          perks: { ...run.perks },
          step: run.steps[Math.min(run.step, run.steps.length - 1)],
          gaveUp: !!run.gaveUp,
        },
        causes: run.causes(),
        forecast: run.wounded.forecast,
        info: run.info,
      };
    result.bank = this.meta.finish(result);
    this.lastResult = result;
    // a perk choice still on screen has nothing left to choose for
    if (this.panels.open === 'perk') this.panels.close(false);
    this.choosing = false;
    this.sfx.play(won ? 'win' : 'lose');
    this.sfx.music(null);
    // Coming home: the march overlay with the outcome line, the outpost built behind it, then the result card.
    this.fx.later(won ? 1.2 : 1.6, () => {
      this._march(
        'back',
        { info: run.info, plan: plan, leg: Math.min(plan ? plan.leg : 6, 6), job: run.def, zone: run.zone, n: this.meta.s.runs, result: result },
        () => {
          this.toOutpost(false, () => {});
          // the outpost stands behind the overlay, but stays shut (no pause sheet, no payout card) until it lifts
          this.mode = 'loading';
        },
        () => {
          this.mode = 'outpost';
          this.panels.show('result', result);
        },
      );
    });
  }
  marks() {
    const list = this._marks || (this._marks = []);
    list.length = 0;
    if (this.mode === 'outpost') {
      const stations = this.level.stations,
        station = stations && stations[this._goal().station];
      if (station) {
        list.push({
          kind: 'goal',
          x: station.x,
          z: station.z,
          y: 3.4,
          label: station.label,
        });
      }
      return list;
    }
    if (!this.run) {
      return list;
    }
    for (const mark of this.run.marks) {
      list.push(mark);
    }
    for (const use of this.run.use) {
      // a use that is gone for good (a hero bled out) leaves no marker
      if (use.mark && !(use.can && use.can() === 'x')) {
        list.push(use.mark);
      }
    }
    const focus = this.squad.mark;
    if (focus && focus.alive) {
      list.push({
        kind: 'focus',
        x: focus.x,
        z: focus.z,
        wy: focus.y + focus.def.size[1] * focus.sc + 0.6,
      });
    }
    return list;
  }
  _use(dt) {
    const player = this.player,
      input = this.input;
    if (player.dead) {
      this.hud.prompt(null);
      return;
    }
    let best = null,
      bestScore = 1 / 0,
      bestWhy = null,
      aim = player.aim(this._aim || (this._aim = new pc.Vec3()));
    for (const use of this.uses) {
      const dx = use.x - player.pos.x,
        dz = use.z - player.pos.z,
        dist = Math.hypot(dx, dz);
      if (dist > use.r) continue;
      const facing = dist < 1.4 ? 1 : (dx * aim.x + dz * aim.z) / dist;
      if (facing < 0.25) continue;
      const why = use.can ? use.can() : null;
      if (why === 'x') continue;
      const score = dist - facing + (why ? 100 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = use;
        bestWhy = why;
      }
    }
    if (best !== this.useOn) {
      this.useOn = best;
      this.useT = 0;
    }
    if (!best) {
      this.hud.prompt(null);
      return;
    }
    if (bestWhy) {
      this.hud.prompt(best, 0, bestWhy);
      return;
    }
    if (best.hold > 0) {
      if (input.held('use')) {
        this.useT += dt;
        if (best.onHold) {
          best.onHold();
        }
      } else {
        this.useT = Math.max(0, this.useT - dt * 2);
      }
      this.hud.prompt(best, clamp(this.useT / best.hold, 0, 1));
      if (this.useT < best.hold) {
        return;
      }
    } else if ((this.hud.prompt(best, 0), !input.pressed('use'))) {
      return;
    }
    this.useT = 0;
    this.useOn = null;
    if (best.once) {
      const index = this.uses.indexOf(best);
      if (index >= 0) {
        this.uses.splice(index, 1);
      }
    }
    best.fn();
  }
  _tip(key) {
    if (key) {
      this.meta.s.seen['tip_' + key] = 1;
    }
  }
  _tips() {
    let seen = this.meta.s.seen,
      player = this.player,
      arsenal = this.arsenal,
      text = '';
    if (this.mode === 'outpost') {
      if (seen.tip_move) {
        if (!seen.tip_fire && this.meta.s.runs === 0 && this.camp) {
          text = 'The range is through the east gap: left mouse fires, right mouse aims';
        }
      } else {
        text = `<span class="f-key">W</span><span class="f-key">A</span><span class="f-key">S</span><span class="f-key">D</span> walk \xB7 mouse looks \xB7 ${keyCap('sprint')} sprint`;
        if (Math.hypot(player.pos.x, player.pos.z - 5) > 4) {
          seen.tip_move = 1;
        }
      }
    } else {
      if (this.mode === 'mission' && this.meta.s.runs === 0) {
        if (seen.tip_fire) {
          if (seen.tip_dash) {
            if (!seen.tip_reload && arsenal.W && arsenal.ammo[arsenal.id].mag <= arsenal.W.mag * 0.5) {
              text = `${keyCap('reload')} reload`;
            } else {
              if (
                !seen.tip_weak &&
                this.mobs.list.some(
                  (mob) =>
                    mob.alive &&
                    mob.state !== 'idle' &&
                    mob.parts.weak.length &&
                    Math.hypot(mob.x - player.pos.x, mob.z - player.pos.z) < 30,
                )
              ) {
                text = 'Glowing sores and heads take far more damage';
                this._weakT = (this._weakT || 0) + 1 / 60;
                if (this._weakT > 7) {
                  seen.tip_weak = 1;
                }
              }
            }
          } else {
            text = `${keyCap('dash')} dash out of the way \xB7 ${keyCap('crouch')} while sprinting slides`;
          }
        } else {
          text = 'Left mouse fires \xB7 right mouse aims \xB7 the diamond marks your objective';
        }
      }
    }
    this.hud.hint(text);
  }
  update(dt) {
    const { input: input, player: player, arsenal: arsenal, mobs: mobs, shots: shots, squad: squad, hud: hud, sfx: sfx } = this;
    this.time += dt;
    const inWorld = this.mode === 'outpost' || this.mode === 'mission',
      paused = !inWorld || !!this.panels.open || !input.live;
    if (this.slowT > 0) {
      this.slowT -= dt;
      if (this.slowT <= 0) {
        this.slow = 1;
      }
    }
    const step = paused ? 0 : dt * this.slow,
      showCard = inWorld && !this.panels.open && !input.live && !this._marching;
    if (showCard !== this._card) {
      this._card = showCard;
      this.panels.lockCard(showCard, !this._played);
    }
    // The card says "Chainers Expedition" until the player has had the mouse in the world once, "Paused" after.
    if (inWorld && input.live && !this.panels.open && !this._marching) {
      this._played = true;
      if (this._liveBanner) {
        const said = this._liveBanner;
        this._liveBanner = null;
        if (said === 'tut') this._tutBanner();
        else hud.banner(said[0], said[1]);
      }
    }
    if (step > 0) {
      mobs.actors = this._actors();
      player.update(step);
      arsenal.update(step);
      squad.update(step);
      // Beasts run on the hit-stop clock (fx.worldScale); shots.update scales all but the player's own shots.
      mobs.update(step * this.fx.worldScale);
      shots.update(step);
      if (this.run) {
        this.run.update(step);
      }
      this._use(step);
      this._slideKick();
      if (input.pressed('order') && squad.count) {
        const order = squad.toggleOrder();
        hud.toast(order === 'hold' ? 'Squad: hold here' : 'Squad: follow me');
        sfx.play('click');
      }
      // The ping key calls the Archers' volley on the aimed spot; without one it marks a beast for the heroes.
      if (input.pressed('ping') || input.pressed('mid')) {
        if (!(this.run && this.run.callVolley()) && squad.count) {
          this._ping();
        }
      }
      sfx.listener(player.pos.x, player.pos.z, player.yaw);
      this._beastSteps();
      this._lookT = (this._lookT || 0) - step;
      if (this._lookT <= 0) {
        // 20 times a second: the exact ray under the crosshair (reticle state), then a padded one for the target bar.
        this._lookT = 0.05;
        const eye = player.eyePos(this._eye || (this._eye = new pc.Vec3())),
          dir = player.aim(this._dir || (this._dir = new pc.Vec3())),
          exact = mobs.rayHit(eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, 160, 0);
        if (exact && !this.level.solids.ray(eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, exact.t, 'shot')) {
          hud.aim(exact.mob, exact.zone, exact.t);
        } else {
          hud.aim(null);
        }
        const hit = mobs.rayHit(eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, 70, 0.35);
        hud.target(hit && !hit.mob.def.boss && this.level.solids.sees(eye.x, eye.y, eye.z, hit.x, hit.y, hit.z) ? hit.mob : null);
      }
      this._tips();
    }
    if (this.mode === 'outpost') this._outpostTick(dt);
    this._tactical();
    hud.frame(dt);
    input.endFrame();
  }
  // Once a second at the outpost: treated troops come back to the ranks, finished pool rounds pay out.
  _outpostTick(dt) {
    if ((this._tickT = (this._tickT || 0) - dt) > 0) return;
    this._tickT = 1;
    const back = this.meta.hospitalTick();
    for (const batch of back) {
      const line = `${batch.n} ${batch.n === 1 ? TROOP_NAMES[batch.type].one : TROOP_NAMES[batch.type].many} back in the ranks`;
      // under a full-screen panel the toast would play unseen: it waits until the panel closes
      this.panels.later(() => this.hud.toast(line, 'good'));
      this.sfx.play('revive', { vol: 0.6 });
    }
    if (back.length) this.meta.save();
    const before = this.meta.s.pool.paid.length;
    if (this.meta.poolSettle().length > before) {
      this.meta.save();
      if (!this.panels.open) this.panels.show('payout');
    }
    if (this.panels.open === 'hospital' || this.panels.open === 'pool') this.panels.render();
  }
  // After the result card: the station notes, the guided chain, a waiting payout.
  afterResult() {
    const result = this.lastResult;
    this.lastResult = null;
    if (result && result.bank) {
      for (const unlock of result.bank.unlocks || []) this.hud.toast(unlock.say, 'good');
    }
    this._tutBanner();
    this._payouts();
  }
  // Tab overlay: held (default) or toggled (settings.tabToggle); in a mission, over the running game.
  _tactical() {
    const input = this.input,
      can = this.mode === 'mission' && !!this.run && !this.run.over && !this.panels.open && input.live;
    if (!can) {
      this._tacOn = false;
    } else if (this.meta.s.settings.tabToggle) {
      if (input.pressed('map')) this._tacOn = !this._tacOn;
    } else {
      this._tacOn = !!input.down.map;
    }
    this.hud.tactical(this._tacOn, !this.meta.s.settings.tabToggle);
  }
  // Footfalls of the big beasts (elites, bosses, alphas of 400 hp or more): one per half stride of their walk cycle
  // (mob.gait) while they walk on the ground, never closer than STEP_GAP on game time. None while charging, leaping
  // or reeling: the charge has its own roar, and a fast gait would turn the steps into a drum roll.
  _beastSteps() {
    for (const mob of this.mobs.list) {
      if (!mob.alive || !(mob.def.boss || mob.def.elite || (mob.alpha && mob.maxHp >= 400))) continue;
      const foot = Math.floor(mob.gait * 2),
        stepped = mob.stepN !== undefined && foot !== mob.stepN;
      mob.stepN = foot;
      if (!stepped || mob.moveK <= 0.25 || mob.air > 0 || this.time < (mob.stepT || 0)) continue;
      const state = mob.state,
        kind = mob.atk && mob.atk.kind;
      if (state === 'stun' || state === 'stagger' || state === 'dying' || (state === 'attack' && (kind === 'charge' || kind === 'leap')))
        continue;
      mob.stepT = this.time + STEP_GAP[mob.def.boss ? 'boss' : 'big'];
      this.mobs.cb.sfx('step', mob);
    }
  }
  _actors() {
    const list = this._act || (this._act = []);
    list.length = 0;
    list.push(this.player);
    for (const mate of this.squad.mates) {
      if (!mate.caged) {
        list.push(mate);
      }
    }
    return list;
  }
  _ping() {
    const player = this.player,
      eye = player.eyePos(new pc.Vec3()),
      dir = player.aim(new pc.Vec3()),
      hit = this.mobs.rayHit(eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, 90, 0.6);
    if (hit) {
      this.squad.mark = hit.mob;
      this.hud.toast(`Squad: get the ${hit.mob.def.name}`);
      this.sfx.play('select');
    }
  }
  _slideKick() {
    const player = this.player;
    if (player.sliding <= 0 || !player.stats.slideKick) return;
    for (const mob of this.mobs.list) {
      if (!mob.alive || (this._slid && this._slid.has(mob)) || Math.hypot(mob.x - player.pos.x, mob.z - player.pos.z) > mob.r + 1.1)
        continue;
      (this._slid || (this._slid = /* @__PURE__ */ new Set())).add(mob);
      const speed = Math.hypot(player.vel.x, player.vel.z) || 1;
      this.mobs.damage(mob, 45 * player.stats.dmg, {
        zone: 'body',
        owner: player,
        weapon: 'kick',
        x: mob.x,
        y: mob.y + 0.6,
        z: mob.z,
        dx: player.vel.x / speed,
        dz: player.vel.z / speed,
        knock: 14,
        stun: 0.6,
      });
      this.fx.burst('hit', mob.x, mob.y + 0.6, mob.z, 8, 1.4);
      this.fx.shake(0.3);
      this.sfx.play('melee_hit');
    }
  }
}
export { Game };
