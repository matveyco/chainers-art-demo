import { clamp } from '../core/util.js';
import { iconUrl } from '../core/assets.js';
import { WEAPONS, xpToNext, PERKS, PLAYER, THREAT, JOBS, ZONES } from './config.js';
import { KEY_LABELS } from './input.js';
import { GRID, TILE, HALF, PLAY_RADIUS } from './terrain.js';
var escapeHtml = (value) =>
  String(value).replace(
    /[&<>"]/g,
    (ch) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
      })[ch],
  );
var iconImg = (icon, cls = 'f-ic') => `<img class="${cls}" src="${iconUrl(icon)}" alt="" draggable="false">`;
if (typeof document < 'u') {
  document.addEventListener(
    'error',
    (ev) => {
      const img = ev.target;
      if (img && img.tagName === 'IMG' && /assets\/icons\//.test(img.getAttribute('src') || '')) {
        img.style.visibility = 'hidden';
      }
    },
    true,
  );
}
var keyCap = (action) => `<span class="f-key">${KEY_LABELS[action] || action}</span>`;
var key = (label) => `<span class="k">${label}</span>`;
var DEG = Math.PI / 180;

// ---- Hit markers (artboard 01): shape, size and time first, colour second.
// The gun-feel merge in game.js sends one confirm per volley; older names still map ('' / 'hit' / 'crit' / 'head').
var MARKER_CLASS = {
  '': 'body',
  body: 'body',
  hit: 'body',
  crit: 'weak',
  head: 'weak',
  weak: 'weak',
  armor: 'armor',
  break: 'break',
  kill: 'kill',
  weakkill: 'weakkill',
};
var MARKER_RANK = { body: 0, armor: 1, weak: 2, break: 3, kill: 4, weakkill: 5 };
// Seconds lit: body 140 ms, weak spot 200, armour 140, armour break 260, kill 600 (snap 60 + hold 380 + fade).
var MARKER_TIME = { body: 0.14, armor: 0.14, weak: 0.2, break: 0.26, kill: 0.6, weakkill: 0.6 };
// Sustained fire (Nailer, Arc Coil): a hit inside this window keeps the marker lit instead of restarting it.
var SUSTAIN = 0.12;
// ---- Merged damage numbers: one per target, summed until 650 ms after its last hit, gone 250 ms later.
var NUM_MERGE = 0.65;
var NUM_LIFE = 0.9;
var NUM_RANK = { armor: 0, normal: 1, weak: 2, kill: 3 };
var NUM_STATE = { '': 'normal', hit: 'normal', crit: 'weak', weak: 'weak', armor: 'armor', kill: 'kill' };
// ---- Damage direction: tapered arcs, merged within 20°, 900 ms.
var ARC_LIFE = 0.9;
var ARC_MERGE = 20;
var MELEE = { bite: 1, charge: 1, slam: 1, melee: 1 };
// Wind-up chevrons: big telegraphed attacks always (on an edge, or under the beast when close and in view);
// plain melee only from off-screen, so a wolf pack in front does not keep both edges lit.
var WINDUP_BIG = { charge: 1, leap: 1, mortar: 1 };
var WINDUP_OFFSCREEN = { bite: 1, slam: 1 };
var WINDUP_NEAR = 8;
var KILL_LINE_LIFE = 1.8;
var CLASS_NAME = { inf: 'Infantry', arc: 'Archer', cav: 'Cavalry' };
var TROOP_NAME = { inf: 'Infantry', arc: 'Archers', cav: 'Cavalry' };
var SUPPORT_ICON = { stand: 'barricade', volley: 'item_feather', haul: 'pack_mule' };
var SITE_LABEL = {
  den: 'Den',
  arena: 'Monster',
  cage: 'Cage',
  nest: 'Nest',
  shrine: 'Shrine',
  cache: 'Cache',
  ruins: 'Ruins',
  drop: 'Wagon \xB7 beacon',
};
var MARK_LABEL = { shrine: 'Shrine', chest: 'Cache', ammo: 'Ammo', horde: 'Horde' };
var MAP_TINT = {
  woods: ['#4a3d24', '#8f7746', '#2e4a57'],
  marsh: ['#36422a', '#71844a', '#284650'],
  shard: ['#3f4350', '#8d93a6', '#2f4b66'],
};
var fmtClock = (seconds) => {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};
var heldWord = (n) => (n === 1 ? '' : 's');

class Hud {
  constructor(game) {
    this.g = game;
    const uiRoot = document.getElementById('ui'),
      root = (this.el = document.createElement('div'));
    root.id = 'hud';
    root.innerHTML = `
      <div id="hud-fx" class="keep"><i class="low"></i><i class="pain"></i><i class="edge-l"></i><i class="edge-r"></i></div>
      <div id="scope"></div>
      <div id="hud-marks"></div><div id="hud-nums"></div><div id="hud-arcs"></div>
      <div class="hud-center">
        <div id="reticle" data-kind="cross"><i class="t"></i><i class="r"></i><i class="b"></i><i class="l"></i><b class="rdot"></b><s class="hring"></s><u></u><u></u><u></u><em></em><em></em><em></em><em></em></div>
        <div id="hitm" data-cls="body"><i></i><i></i><i></i><i></i><b></b><em></em><em></em><em></em><em></em><s></s><s></s><s></s><s></s><s></s><s></s><s></s><s></s></div>
        <div class="shield-crack"></div>
        <div id="tgt" class="hide"><span></span><div class="hbar"><i></i></div></div>
        <div class="ammo-cue hide" data-state="low"><div class="hring"></div><span></span></div>
        <div id="kills"><div class="lines"></div><span class="streak hide"></span></div>
        <div class="medkit-prompt hide">${key('H')}<span></span></div>
      </div>
      <div class="hud-top">
        <div id="compass"><div class="strip"></div><div id="compass-marks"></div></div><div id="compass-line"></div>
        <div id="objective" class="hide"><i></i><span class="t"></span><span class="d"></span><span class="n cap"></span></div>
        <div id="holdout" class="hide"><div class="lbl"><i></i><span class="cap">Hold out at the beacon</span></div><span class="clock"></span><div class="pips"></div><div class="note"><b></b><small></small></div></div>
        <div id="leader-bar" class="hide"><span class="cap"></span><div class="hbar"><i></i></div></div>
        <div id="boss" class="hide"><div class="head"><span class="name"></span><span class="hint"></span></div><div class="segs"></div><div class="foot"><span class="cap ph"></span><span class="cap pc"></span></div></div>
      </div>
      <div class="hud-tl"><div id="squad"></div><div id="order" class="hide"></div><div id="supports" class="hide"></div></div>
      <div class="hud-tr">
        <span id="clock" class="hide"></span>
        <div id="loot"><img src="${iconUrl('pk_scrap')}" alt=""><b class="sc">0</b><span class="sh hide"><img src="${iconUrl('pk_shard')}" alt=""><b>0</b></span></div>
        <div id="wounded" class="hide"><span class="wchip hide">+1</span><span class="cap">Wounded</span><span class="n">0</span></div>
        <span id="wounded-line" class="hide"></span>
        <div id="rank" class="hide"><span class="cap">Rank 1</span><div class="hbar"><i></i></div></div>
      </div>
      <div class="hud-bl"><div id="vitals">
        <div class="kit">
          <div class="item" id="v-med"><img src="${iconUrl('pk_medkit')}" alt="Medkit"><b>0</b>${key(KEY_LABELS.heal)}</div>
          <div class="item" id="v-nade"><img src="${iconUrl('pk_nade')}" alt="Jar grenade"><b>0</b>${key(KEY_LABELS.grenade)}</div>
          <div class="dash"></div>
        </div>
        <div class="nums"><span id="hp-n">100</span><span id="hp-max">/ 100</span><span id="sh-n">0<small> / 0</small></span><span id="sh-down" class="cap hide"></span></div>
        <div class="blocks" id="sh-blocks">${'<b><i></i></b>'.repeat(5)}</div>
        <div class="blocks" id="hp-blocks">${'<b><i></i></b>'.repeat(10)}</div>
      </div></div>
      <div class="hud-br">
        <div id="slots"></div>
        <span id="gun-name" class="cap"></span>
        <div id="ammo"><div id="shells"></div><span id="mag">0</span><span id="reserve"></span></div>
        <div id="mag-bar"><i></i></div>
        <span id="ammo-note" class="cap hide"></span>
      </div>
      <div id="toasts"></div><div id="banner"><b></b><small></small></div><div id="prompt" class="hide"></div><div id="hint" class="hide"></div>
      <div id="tactical" class="hide"></div>`;
    uiRoot.appendChild(root);
    const pick = (sel) => root.querySelector(sel);
    this.d = {
      fxLow: pick('#hud-fx .low'),
      fxPain: pick('#hud-fx .pain'),
      edgeL: pick('#hud-fx .edge-l'),
      edgeR: pick('#hud-fx .edge-r'),
      scope: pick('#scope'),
      marks: pick('#hud-marks'),
      nums: pick('#hud-nums'),
      arcs: pick('#hud-arcs'),
      reticle: pick('#reticle'),
      hitm: pick('#hitm'),
      crack: pick('.shield-crack'),
      tgt: pick('#tgt'),
      tgtName: pick('#tgt span'),
      tgtBar: pick('#tgt .hbar i'),
      cue: pick('.ammo-cue'),
      cueRing: pick('.ammo-cue .hring'),
      cueText: pick('.ammo-cue span'),
      kills: pick('#kills'),
      killLines: pick('#kills .lines'),
      streak: pick('#kills .streak'),
      medkit: pick('.medkit-prompt'),
      medkitText: pick('.medkit-prompt span:last-child'),
      strip: pick('#compass .strip'),
      cmarks: pick('#compass-marks'),
      objective: pick('#objective'),
      objText: pick('#objective .t'),
      objDist: pick('#objective .d'),
      objStep: pick('#objective .n'),
      holdout: pick('#holdout'),
      holdClock: pick('#holdout .clock'),
      holdPips: pick('#holdout .pips'),
      holdNote: pick('#holdout .note'),
      leader: pick('#leader-bar'),
      leaderName: pick('#leader-bar .cap'),
      leaderBar: pick('#leader-bar .hbar i'),
      boss: pick('#boss'),
      bossName: pick('#boss .name'),
      bossHint: pick('#boss .hint'),
      bossSegs: pick('#boss .segs'),
      bossPhase: pick('#boss .ph'),
      bossPct: pick('#boss .pc'),
      squad: pick('#squad'),
      order: pick('#order'),
      supports: pick('#supports'),
      clock: pick('#clock'),
      loot: pick('#loot'),
      scrap: pick('#loot .sc'),
      shardBox: pick('#loot .sh'),
      shard: pick('#loot .sh b'),
      wounded: pick('#wounded'),
      woundedN: pick('#wounded .n'),
      woundedChip: pick('#wounded .wchip'),
      woundedLine: pick('#wounded-line'),
      rank: pick('#rank'),
      rankText: pick('#rank .cap'),
      rankBar: pick('#rank .hbar i'),
      vitals: pick('#vitals'),
      med: pick('#v-med'),
      nade: pick('#v-nade'),
      dash: pick('#vitals .dash'),
      hpN: pick('#hp-n'),
      hpMax: pick('#hp-max'),
      shN: pick('#sh-n'),
      shDown: pick('#sh-down'),
      shBlocks: [...root.querySelectorAll('#sh-blocks i')],
      hpBlocks: [...root.querySelectorAll('#hp-blocks i')],
      slots: pick('#slots'),
      gunName: pick('#gun-name'),
      ammo: pick('#ammo'),
      shells: pick('#shells'),
      mag: pick('#mag'),
      reserve: pick('#reserve'),
      magBar: pick('#mag-bar'),
      magFill: pick('#mag-bar i'),
      ammoNote: pick('#ammo-note'),
      toasts: pick('#toasts'),
      banner: pick('#banner'),
      prompt: pick('#prompt'),
      hint: pick('#hint'),
      tac: pick('#tactical'),
    };
    this.v = {};
    this.time = 0;
    this.nums = [];
    this.numPool = [];
    this.markEls = [];
    this.cmarkEls = [];
    this.arcs = [];
    this.windEls = [];
    this.killEls = [];
    this.toastEls = [];
    this.painT = 0;
    this.edgeT = [0, 0];
    this.crackT = 0;
    this.bannerT = 0;
    this.dryT = 0;
    this.bossMob = null;
    this.bossLag = 1;
    this.bossHitT = 0;
    this.tgtMob = null;
    this.tgtT = 0;
    this.aimMob = null;
    this.aimZone = 'body';
    this.aimDist = 0;
    this.chipT = 0;
    this.woundedSeen = -1;
    this.bleedMax = {};
    this.stepTimes = {};
    this.tacOn = false;
    this.tacT = 0;
    this.heroes = [];
    this.fog = null;
    this.reduced = false;
    if (typeof matchMedia === 'function') {
      const query = matchMedia('(prefers-reduced-motion: reduce)');
      this.reduced = query.matches;
      // Followed live: the player may flip the OS setting mid-run.
      if (query.addEventListener) query.addEventListener('change', (e) => (this.reduced = e.matches));
    }
    this.kickT = 0;
    this._buildCompass();
    this._resize();
    window.addEventListener('resize', () => this._resize());
  }
  // One write per resize: every cluster is scaled by --hud-scale, the Tab overlay by its own fit.
  _resize() {
    const w = window.innerWidth,
      h = window.innerHeight;
    this.scale = clamp(h / 1080, 0.72, 1.5);
    this.el.style.setProperty('--hud-scale', this.scale.toFixed(3));
    this.el.style.setProperty('--tac-scale', Math.min(w / 1920, h / 1080).toFixed(3));
    this.v = {};
  }
  _set(key, value, apply) {
    if (this.v[key] !== value) {
      this.v[key] = value;
      apply(value);
    }
  }
  // Compass: one long strip of labels and ticks (−180°…540°), slid by the heading with one transform per frame.
  _buildCompass() {
    const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
    this.ppd = 640 / 150;
    let html = '';
    for (let deg = -180; deg <= 540; deg += 15) {
      const norm = ((deg % 360) + 360) % 360,
        x = Math.round(deg * this.ppd);
      html +=
        norm % 90 === 0
          ? `<b style="left:${x}px">${names[norm]}</b>`
          : norm % 45 === 0
            ? `<em style="left:${x}px">${names[norm]}</em>`
            : `<i style="left:${x}px"></i>`;
    }
    this.d.strip.innerHTML = html;
  }

  // ======================================================================= frame
  frame(dt) {
    const game = this.g,
      live = game.mode !== 'boot';
    this.time += dt;
    this.dt = dt;
    this._set('off', !live || game.cinematic, (off) => this.el.classList.toggle('off', off));
    if (!live) {
      return;
    }
    const run = game.run;
    this._set('mission', !!run, (on) => {
      this.el.classList.toggle('in-mission', on);
      if (!on) {
        this.bleedMax = {};
        this.stepTimes = {};
        this.fog = null;
        this.woundedSeen = -1;
        this.tactical(false);
      }
    });
    // Once the run is over (death or result) the combat cues stop: no low-health pulse, shield countdown or boss bar
    // behind the result panel.
    this.ended = !!(run && run.over);
    this._set('ended', this.ended, (on) => this.el.classList.toggle('ended', on));
    this._reticle();
    this._hitm(dt);
    this._vitals();
    this._weapon();
    this._topRight(run);
    this._top(run);
    this._squad(run);
    this._target(dt);
    this._centre(dt, run);
    this._marks();
    this._nums(dt);
    this._arcs(dt);
    this._windups();
    this._fx(dt);
    this._feed(dt);
    if (run) {
      this._explore(dt);
    }
    if (this.tacOn) {
      this._tacFrame(dt);
    }
  }

  // ======================================================================= reticle
  // Gap = the true spread cone at the current field of view (no 90 px clamp; at most 18 % of the height).
  _reticle() {
    const game = this.g,
      arsenal = game.arsenal,
      weapon = arsenal.W,
      dom = this.d;
    if (!weapon) return;
    const fov = game.engine.camera.camera.fov,
      vh = window.innerHeight,
      gap = (Math.tan(arsenal.spread * DEG) / Math.tan(fov * 0.5 * DEG)) * (vh / 2),
      px = Math.round(clamp(gap, 3, vh * 0.18));
    this.gapPx = px;
    // Kicks out for ~30 ms on each shot (set by _weapon when the magazine drops); none under reduced motion.
    let kick = 0;
    if (this.kickT > 0) {
      kick = Math.round(6 * this.scale);
      this.kickT -= this.dt;
    }
    this._set('gap', px + kick, (value) => dom.reticle.style.setProperty('--gap', value + 'px'));
    const ads = arsenal.ads > 0.6,
      kind =
        weapon.pellets > 1
          ? 'ring'
          : weapon.kind === 'lob'
            ? 'drop'
            : weapon.kind === 'beam'
              ? 'brackets'
              : ads
                ? 'ads'
                : 'cross';
    this._set('rkind', kind, (value) => (dom.reticle.dataset.kind = value));
    this._set('scoped', !!arsenal.scoped, (on) => {
      dom.scope.classList.toggle('on', on);
      dom.reticle.classList.toggle('gone', on);
    });
    const mob = this.aimMob && this.aimMob.alive ? this.aimMob : null,
      weak = !!mob && (this.aimZone === 'weak' || this.aimZone === 'head'),
      reach = weapon.falloff ? weapon.falloff[1] : weapon.range || 60,
      far = !!mob && this.aimDist > reach;
    this._set('onbeast', !!mob && !weak, (on) => dom.reticle.classList.toggle('on-beast', on));
    this._set('onweak', weak, (on) => dom.reticle.classList.toggle('on-weak', on));
    this._set('far', far, (on) => dom.reticle.classList.toggle('far', on));
  }
  // What the exact crosshair ray touches (game.js, 20 times a second): drives .on-beast / .on-weak / .far.
  aim(mob, zone = 'body', dist = 0) {
    this.aimMob = mob || null;
    this.aimZone = zone || 'body';
    this.aimDist = dist || 0;
  }

  // ======================================================================= hit marker
  // kind: body | weak | armor | break | kill | weakkill (older '', 'crit', 'hit' still map).
  // info.pellets / info.of: one marker per trigger pull, tick length 8→16 px by the share of pellets that landed.
  hitmarker(kind = '', info = null) {
    const cls = MARKER_CLASS[kind] || 'body',
      now = this.time,
      cur = this.hm,
      // Pellet share only sets the length of plain body / armour ticks: weak, break and kill keep their class length.
      len =
        info && info.of > 1 && (cls === 'body' || cls === 'armor')
          ? 8 + 8 * clamp((info.pellets || 1) / info.of, 0, 1)
          : 0;
    if (cur && cur.t < cur.dur) {
      const curKill = cur.cls === 'kill' || cur.cls === 'weakkill';
      // A kill holds its X for 440 ms: a weaker hit landing meanwhile does not replace it.
      if (curKill && cur.t < 0.44 && MARKER_RANK[cls] < MARKER_RANK[cur.cls]) return;
      // Sustained fire: within 120 ms of the last hit the marker stays lit with no re-pop, ticks thicken;
      // a weaker class never overwrites a stronger one.
      if (now - cur.last <= SUSTAIN && MARKER_RANK[cls] <= MARKER_RANK[cur.cls] && !curKill) {
        cur.last = now;
        cur.sus++;
        if (MARKER_RANK[cls] === MARKER_RANK[cur.cls]) cur.t = 0;
        if (cur.sus === 1) this.d.hitm.classList.add('sus');
        return;
      }
    }
    this.hm = { cls, t: 0, dur: MARKER_TIME[cls], last: now, sus: 0, len };
    const el = this.d.hitm;
    if (el.dataset.cls !== cls) el.dataset.cls = cls;
    el.classList.remove('sus');
    el.style.removeProperty('--hg');
    if (len) el.style.setProperty('--hl', len.toFixed(1));
    else el.style.removeProperty('--hl');
    this._hmK = null;
  }
  _hitm(dt) {
    const hm = this.hm,
      el = this.d.hitm;
    if (!hm) return;
    hm.t += dt;
    if (hm.t >= hm.dur) {
      this.hm = null;
      el.style.opacity = '0';
      el.style.transform = '';
      el.classList.remove('sus');
      el.style.removeProperty('--hg');
      return;
    }
    const kill = hm.cls === 'kill' || hm.cls === 'weakkill',
      k = hm.t / hm.dur;
    let scale = 1,
      gap = null,
      alpha = 1;
    if (kill) {
      // The red X snaps shut in 60 ms, holds 380 ms, then fades.
      const snap = this.reduced ? 1 : Math.min(1, hm.t / 0.06);
      gap = (hm.cls === 'weakkill' ? 5 : 3) + (1 - snap) * 10;
      alpha = hm.t < 0.44 ? 1 : 1 - (hm.t - 0.44) / (hm.dur - 0.44);
    } else if (hm.cls === 'break') {
      // Brackets fly out and eight shards burst.
      gap = this.reduced ? 20 : 14 + 12 * Math.sqrt(k);
      alpha = k < 0.5 ? 1 : 1 - (k - 0.5) / 0.5;
    } else {
      // Pops on the hit frame (reduced motion: no pop) and snaps in.
      if (!this.reduced && hm.sus === 0) {
        const snap = Math.min(1, hm.t / 0.06);
        scale = 1.3 - 0.3 * (1 - (1 - snap) * (1 - snap));
      }
      alpha = k < 0.55 ? 1 : 1 - (k - 0.55) / 0.45;
    }
    const sig = (gap === null ? '' : gap.toFixed(1)) + '|' + scale.toFixed(2) + '|' + alpha.toFixed(2);
    if (this._hmK === sig) return;
    this._hmK = sig;
    if (gap !== null) el.style.setProperty('--hg', gap.toFixed(1));
    el.style.transform = scale === 1 ? '' : `scale(${scale.toFixed(2)})`;
    el.style.opacity = alpha.toFixed(2);
  }

  // ======================================================================= vitals (bottom left)
  _vitals() {
    const game = this.g,
      player = game.player,
      arsenal = game.arsenal,
      stats = player.stats,
      dom = this.d;
    this._set('med', arsenal.medkits, (count) => {
      dom.med.querySelector('b').textContent = count;
      dom.med.classList.toggle('none', count <= 0);
    });
    this._set('nade', arsenal.nades, (count) => {
      dom.nade.querySelector('b').textContent = count;
      dom.nade.classList.toggle('none', count <= 0);
    });
    this._set('dashN', stats.dashCharges, (count) => {
      dom.dash.innerHTML = '<b><i></i></b>'.repeat(count) + key(KEY_LABELS.dash);
      this.dashPips = [...dom.dash.querySelectorAll('b > i')];
    });
    const cooldown = PLAYER.dash ? PLAYER.dash.cooldown : 2.4;
    for (let i = 0; i < this.dashPips.length; i++) {
      const fill = i < player.dashCharges ? 1 : i === player.dashCharges ? clamp(1 - player.dashCool / cooldown, 0, 1) : 0,
        steps = Math.round(fill * 16);
      if (this.dashPips[i]._k !== steps) {
        this.dashPips[i]._k = steps;
        this.dashPips[i].style.transform = steps === 16 ? '' : `scaleX(${steps / 16})`;
        this.dashPips[i].style.opacity = steps === 16 ? '' : '0.55';
      }
    }
    const hp = Math.max(0, Math.ceil(player.hp)),
      frac = clamp(player.hp / stats.hp, 0, 1);
    this._set('hp', hp, (value) => (dom.hpN.textContent = value));
    this._set('hpmax', Math.round(stats.hp), (value) => (dom.hpMax.textContent = '/ ' + value));
    this._blocks('hpb', dom.hpBlocks, frac);
    const low = frac < 0.3 && !player.dead && !this.ended,
      crit = low && frac < 0.15;
    this._set('low', low, (on) => {
      dom.vitals.classList.toggle('low', on);
      dom.fxLow.classList.toggle('on', on);
      document.body.classList.toggle('hud-lowhp', on);
    });
    this._set('crit', crit, (on) => dom.fxLow.classList.toggle('crit', on));
    // Shield: numerals with max; at zero, "back in N s" until the regeneration delay is over.
    const shieldMax = Math.round(stats.shield),
      delay = PLAYER.shieldDelay * (stats.shieldDelay || 1) - (player.sinceHit || 0),
      down = shieldMax > 0 && player.shield < 0.5 && delay > 0 && !this.ended;
    this._set('shdown', down ? Math.ceil(delay) : 0, (secs) => {
      dom.shN.classList.toggle('hide', !!secs || shieldMax <= 0);
      dom.shDown.classList.toggle('hide', !secs);
      if (secs) dom.shDown.textContent = `Shield down \xB7 back in ${secs} s`;
    });
    if (!down) {
      this._set('sh', Math.ceil(player.shield) + '/' + shieldMax, () => {
        dom.shN.innerHTML = `${Math.ceil(player.shield)}<small> / ${shieldMax}</small>`;
        dom.shN.classList.toggle('hide', shieldMax <= 0);
      });
    } else {
      this.v.sh = null;
    }
    this._blocks('shb', dom.shBlocks, shieldMax > 0 ? clamp(player.shield / stats.shield, 0, 1) : 0);
  }
  // Segmented bar: block i holds frac × n − i of its width. Written per block, only when it changes.
  _blocks(name, els, frac) {
    const n = els.length,
      q = Math.round(frac * n * 20);
    if (this.v[name] === q) return;
    this.v[name] = q;
    for (let i = 0; i < n; i++) {
      const f = clamp(q / 20 - i, 0, 1),
        t = f >= 1 ? '' : `scaleX(${f.toFixed(2)})`;
      if (els[i]._t !== t) {
        els[i]._t = t;
        els[i].style.transform = t;
      }
    }
  }

  // ======================================================================= weapon (bottom right)
  _ammoText(id) {
    const arsenal = this.g.arsenal,
      weapon = arsenal.stats(id),
      ammo = arsenal.ammo[id];
    if (!ammo) return '';
    if (weapon.kind === 'beam') return Math.round(ammo.mag) + '%';
    if (arsenal.free || ammo.reserve === 1 / 0) return '∞';
    return String(ammo.mag);
  }
  _weapon() {
    const game = this.g,
      arsenal = game.arsenal,
      weapon = arsenal.W,
      dom = this.d;
    this._set('slots', arsenal.slots.join('|') + '#' + arsenal.cur, () => {
      dom.slots.innerHTML = arsenal.slots
        .map((weaponId, slot) =>
          weaponId
            ? `<div class="slot${slot === arsenal.cur ? ' active' : ''}"><span class="cap">${slot + 1}</span><img src="${iconUrl(WEAPONS[weaponId].model)}" alt="${escapeHtml(WEAPONS[weaponId].name)}"><span class="am"></span></div>`
            : '',
        )
        .join('');
      this.slotAmmo = [];
      let k = 0;
      arsenal.slots.forEach((weaponId) => {
        if (weaponId) this.slotAmmo.push({ id: weaponId, el: dom.slots.querySelectorAll('.am')[k++], t: null });
      });
    });
    for (const slot of this.slotAmmo || []) {
      const ammo = arsenal.ammo[slot.id],
        text = this._ammoText(slot.id),
        out = !!ammo && !arsenal.free && ammo.mag <= 0 && ammo.reserve <= 0,
        sig = text + (out ? '!' : '');
      if (slot.t !== sig) {
        slot.t = sig;
        slot.el.textContent = text;
        slot.el.classList.toggle('out', out);
        slot.el.classList.toggle('inf', text === '∞');
      }
    }
    if (!weapon) return;
    const ammo = arsenal.ammo[arsenal.id],
      beam = weapon.kind === 'beam',
      reloading = arsenal.state === 'reload',
      level = arsenal.levels[arsenal.id] || 1,
      doing = reloading ? 'reloading' : arsenal.scoped || arsenal.ads > 0.6 ? 'aiming' : arsenal.charge > 0 ? 'charging' : `level ${level}`;
    this._set('gunname', weapon.name + doing, () => (dom.gunName.textContent = `${weapon.name} \xB7 ${doing}`));
    const magText = beam ? Math.round(ammo.mag) + '%' : arsenal.free ? '∞' : String(ammo.mag);
    // The magazine numeral flashes for one frame on each shot.
    const prevMag = this.v.magN;
    this.v.magN = ammo.mag;
    if (this.v.magFlash) {
      this.v.magFlash = false;
      dom.mag.classList.remove('shot');
    }
    if (prevMag !== undefined && this.v.gunId === arsenal.id && ammo.mag < prevMag && !reloading && !beam) {
      dom.mag.classList.add('shot');
      this.v.magFlash = true;
      if (!this.reduced) this.kickT = 0.03;
    }
    this.v.gunId = arsenal.id;
    this._set('mag', magText, (text) => (dom.mag.textContent = text));
    const infinite = ammo.reserve === 1 / 0,
      reserveText = beam || arsenal.free ? '' : '/ ' + (infinite ? '∞' : ammo.reserve),
      reserveState = beam || arsenal.free || infinite ? '' : ammo.reserve <= 0 ? 'none' : ammo.reserve <= weapon.mag * 2 ? 'few' : '';
    // The never-dry reserve (Peacemaker): the infinity sign drawn at numeral size, as in artboard 02 (at the 20 px
    // reserve size its glyph is a flat dash).
    this._set('res', reserveText, (text) => {
      if (infinite && text) dom.reserve.innerHTML = '/ <b class="inf">∞</b>';
      else dom.reserve.textContent = text;
    });
    this._set('resState', reserveState, (state) => {
      dom.reserve.className = state;
      dom.ammoNote.classList.toggle('hide', !state);
      dom.ammoNote.classList.toggle('none', state === 'none');
      dom.ammoNote.textContent = state === 'none' ? 'No reserve' : state === 'few' ? 'Last two reloads' : '';
    });
    this._set('alow', !arsenal.free && !beam && ammo.mag <= weapon.mag * 0.25, (low) => dom.ammo.classList.toggle('low', low));
    this._set('re', reloading, (on) => {
      dom.ammo.classList.toggle('re', on);
      dom.magBar.classList.toggle('re', on);
    });
    // Shell pips for magazines of eight or fewer (beam guns show their charge in % instead).
    const pips = !beam && weapon.mag <= 8 ? Math.round(weapon.mag) : 0;
    this._set('pipN', pips, (count) => {
      dom.shells.innerHTML = '<i></i>'.repeat(count);
      dom.shells.classList.toggle('small', count > 4);
      dom.shells.classList.toggle('hide', !count);
      this.shellEls = [...dom.shells.children];
      this.v.pipOn = -1;
    });
    if (pips) {
      this._set('pipOn', arsenal.free ? pips : ammo.mag, (on) => {
        this.shellEls.forEach((el, i) => el.classList.toggle('on', i < on));
      });
    }
    const bar = reloading ? clamp(arsenal.t / arsenal.reloadT, 0, 1) : clamp(ammo.mag / weapon.mag, 0, 1);
    this._set('bar', Math.round(bar * 100), (pct) => (dom.magFill.style.transform = pct >= 100 ? '' : `scaleX(${pct / 100})`));
  }

  // ======================================================================= top right
  _topRight(run) {
    const game = this.g,
      dom = this.d;
    this._set('scrap', (run ? run.scrap : game.meta.s.scrap) | 0, (value) => (dom.scrap.textContent = value));
    const shards = run ? run.shard : game.meta.s.shard;
    this._set('shard', shards, (value) => {
      dom.shard.textContent = value;
      dom.shardBox.classList.toggle('hide', !value);
    });
    this._set('clockOn', !!run, (on) => {
      dom.clock.classList.toggle('hide', !on);
      dom.rank.classList.toggle('hide', !on);
    });
    if (!run) {
      this._set('wOn', false, () => {
        dom.wounded.classList.add('hide');
        dom.woundedLine.classList.add('hide');
      });
      return;
    }
    this._set('clock', Math.floor(run.time), (secs) => (dom.clock.textContent = fmtClock(secs)));
    this._set('rank', run.level, (level) => (dom.rankText.textContent = 'Rank ' + level));
    this._set('rankw', Math.round(clamp(run.xp / xpToNext(run.level), 0, 1) * 100), (pct) => {
      dom.rankBar.style.transform = `scaleX(${pct / 100})`;
    });
    // Wounded (data contract: run.wounded = { count, byType: { inf, arc, cav }, forecast }).
    const wounded = run.wounded;
    this._set('wOn', !!wounded, (on) => {
      dom.wounded.classList.toggle('hide', !on);
      dom.woundedLine.classList.toggle('hide', !on);
    });
    if (!wounded) return;
    const count = wounded.count | 0;
    if (this.woundedSeen >= 0 && count > this.woundedSeen) {
      this.woundedPlus();
    }
    this.woundedSeen = count;
    this._set('wN', count, (value) => (dom.woundedN.textContent = value));
    const byType = wounded.byType || {},
      parts = ['inf', 'arc', 'cav'].filter((type) => byType[type] > 0).map((type) => `${byType[type]} ${TROOP_NAME[type]}`),
      forecast = wounded.forecast != null ? `forecast about ${Math.round(wounded.forecast)}` : '',
      line = [parts.join(', '), forecast].filter(Boolean).join(' \xB7 ');
    this._set('wLine', line, (text) => {
      dom.woundedLine.textContent = text;
      dom.woundedLine.classList.toggle('hide', !text);
    });
  }
  // A troop wounded by an event (a stand used, a hero left down, beasts at the wagon): a +1 chip for 1.5 s.
  woundedPlus(type) {
    this.chipT = 1.5;
    this.d.woundedChip.classList.remove('hide');
    if (type && this.g.sfx) this.g.sfx.play('tick');
  }
  supportUsed(type) {
    this._usedSupport = type;
    this._usedT = 0.6;
    this.v.sup = null;
  }

  // ======================================================================= top centre
  _top(run) {
    const game = this.g,
      player = game.player,
      dom = this.d,
      heading = (((-player.yaw / DEG) % 360) + 360) % 360;
    this.heading = heading;
    this._set('heading', Math.round(heading * this.ppd), (px) => (dom.strip.style.transform = `translateX(${-px}px)`));
    this._compassMarks(heading);
    // Objective line, or the hold-out clock while the beacon burns.
    const steps = run ? run.steps || [] : [],
      index = run ? (run.stepIndex != null ? run.stepIndex : run.step) : 0,
      label = run ? steps[index] || '' : '',
      holding = run && label === 'Hold out';
    if (run && !(index in this.stepTimes)) this.stepTimes[index] = run.time;
    const goal = run ? (holding ? '' : run.stepText || label) : game.goalText(),
      nearest = this._nearestGoal(),
      dist = nearest ? Math.round(nearest.d) : -1;
    this._set('goal', goal, (text) => {
      dom.objective.classList.toggle('hide', !text);
      dom.objText.textContent = text;
    });
    this._set('goalD', dist, (m) => (dom.objDist.textContent = m >= 0 ? m + ' m' : ''));
    this._set('goalN', run && steps.length ? `Step ${index + 1} of ${steps.length}` : '', (text) => (dom.objStep.textContent = text));
    this._set('holdOn', !!holding, (on) => {
      dom.holdout.classList.toggle('hide', !on);
      if (!on && dom.holdNote) {
        dom.holdNote.classList.remove('on');
        this.holdNoteT = 0;
      }
    });
    if (holding) {
      const left = Math.max(0, Math.ceil(run.holdT));
      this._set('hold', left, (secs) => {
        dom.holdClock.textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
        dom.holdout.classList.toggle('last', secs <= 10);
        if (secs <= 10 && secs > 0) game.sfx.play('tick');
      });
      const total = Math.max(run.wave || 0, this._waveCount(run));
      this._set('waves', (run.wave || 0) + '/' + total, () => {
        dom.holdPips.innerHTML =
          Array.from({ length: total }, (_, i) => `<i class="${i < run.wave ? 'on' : ''}"></i>`).join('') +
          `<span class="cap">Wave ${Math.max(1, run.wave || 0)} of ${total}</span>`;
      });
    }
    // The hunt's pack leader: an amber bar under the objective once the den is found.
    const leader = run && run.target && run.target.alive && run.target.alpha && !run.target.def.boss && index >= 1 ? run.target : null;
    this._set('leader', leader ? leader.id : 0, () => {
      dom.leader.classList.toggle('hide', !leader);
      if (leader) dom.leaderName.textContent = `Pack leader \xB7 ${leader.def.name}`;
    });
    if (leader) {
      this._set('leaderw', Math.round((leader.hp / leader.maxHp) * 200), (w) => (dom.leaderBar.style.transform = `scaleX(${w / 200})`));
    }
    this._boss();
  }
  // Waves in this hold-out, from the same timing run.js uses: the first at 2.5 s, then one per gap, the last one
  // being the first sent with less than 1.6 gaps left.
  _waveCount(run) {
    if (run.waves) return run.waves;
    const threat = run.threat || 1,
      gap = THREAT.waveGap[threat],
      hold = THREAT.holdout[threat];
    let t = hold - 2.5,
      n = 1;
    while (t >= gap * 1.6 && n < 12) {
      t -= gap;
      n++;
    }
    return n;
  }
  _nearestGoal() {
    const game = this.g,
      player = game.player;
    let best = null;
    for (const mark of game.marks()) {
      if (mark.kind !== 'goal') continue;
      const dist = Math.hypot(mark.x - player.pos.x, mark.z - player.pos.z);
      if (!best || dist < best.d) best = { m: mark, d: dist };
    }
    return best;
  }
  _compassMarks(heading) {
    const game = this.g,
      player = game.player,
      half = 75,
      els = this.cmarkEls;
    let used = 0,
      behindL = false,
      behindR = false;
    // mode: 'pin' keeps it at the end of the strip when outside the window, 'foe' turns it into ‹ ›, 'skip' drops it.
    const place = (x, z, cls, mode) => {
      const bearing = (Math.atan2(x - player.pos.x, -(z - player.pos.z)) / DEG + 360) % 360,
        delta = ((bearing - heading + 540) % 360) - 180;
      if (Math.abs(delta) > half && mode !== 'pin') {
        if (mode === 'foe') {
          if (delta < 0) behindL = true;
          else behindR = true;
        }
        return;
      }
      let el = els[used];
      if (!el) {
        el = document.createElement('i');
        this.d.cmarks.appendChild(el);
        els.push(el);
      }
      used++;
      const px = Math.round(320 + (clamp(delta, -half, half) / 150) * 640),
        t = cls === 'goal' ? `translateX(${px}px) rotate(45deg)` : `translateX(${px}px)`;
      if (el._c !== cls) {
        el._c = cls;
        el.className = cls;
        el.textContent = cls === 'mate-down' ? '+' : '';
      }
      if (el._t !== t) {
        el._t = t;
        el.style.transform = t;
      }
      if (el._h) {
        el._h = false;
        el.style.display = '';
      }
    };
    for (const mark of game.marks()) {
      if (mark.kind === 'focus') continue;
      place(
        mark.x,
        mark.z,
        mark.kind === 'goal' ? 'goal' : mark.kind === 'mate' ? 'mate-down' : mark.kind === 'horde' ? 'horde' : 'side',
        mark.kind === 'goal' || mark.kind === 'mate' || mark.kind === 'horde' ? 'pin' : 'skip',
      );
    }
    let foes = 0;
    for (const mob of game.mobs.list) {
      if (foes >= 10) break;
      if (!mob.alive || mob.state === 'idle' || (mob.x - player.pos.x) ** 2 + (mob.z - player.pos.z) ** 2 > 1600) continue;
      place(mob.x, mob.z, 'foe', 'foe');
      foes++;
    }
    // Foes behind you: ‹ › at the ends of the strip.
    for (const [on, side] of [
      [behindL, -1],
      [behindR, 1],
    ]) {
      if (!on) continue;
      let el = els[used];
      if (!el) {
        el = document.createElement('i');
        this.d.cmarks.appendChild(el);
        els.push(el);
      }
      used++;
      const t = `translateX(${side < 0 ? 84 : 552}px)`;
      if (el._c !== 'edge' + side) {
        el._c = 'edge' + side;
        el.className = 'edge';
        el.textContent = side < 0 ? '‹' : '›';
      }
      if (el._t !== t) {
        el._t = t;
        el.style.transform = t;
      }
      if (el._h) {
        el._h = false;
        el.style.display = '';
      }
    }
    for (let i = used; i < els.length; i++) {
      if (!els[i]._h) {
        els[i]._h = true;
        els[i].style.display = 'none';
      }
    }
  }
  boss(mob) {
    if (mob !== this.bossMob) {
      this.bossLag = 1;
      this.v.bossSegs = null;
    }
    this.bossMob = mob;
  }
  // Boss bar: one segment per phase; recent damage is a pale chunk that drains 0.5 s after the last hit.
  _boss() {
    const mob = this.bossMob,
      dom = this.d,
      show = !!mob && mob.hp > 0 && !this.ended;
    this._set('bosson', show ? mob.id : 0, (id) => {
      dom.boss.classList.toggle('hide', !id);
      if (id) {
        dom.bossName.textContent = mob.def.name;
        this.bossLag = mob.hp / mob.maxHp;
        this.bossFrac = this.bossLag;
      }
    });
    if (!show) return;
    // Segments are blocks of health (three unless the beast has real phases); the phase label only shows real ones.
    const realPhases = mob.def.phases > 1,
      phases = realPhases ? mob.def.phases : 3;
    this._set('bossSegs', phases, (n) => {
      dom.bossSegs.innerHTML = '<div class="bseg"><u></u><i></i></div>'.repeat(n);
      this.bossSegEls = [...dom.bossSegs.children].map((seg) => ({ i: seg.querySelector('i'), u: seg.querySelector('u'), ti: null, tu: null }));
    });
    const frac = clamp(mob.hp / mob.maxHp, 0, 1);
    if (frac < this.bossFrac - 1e-4) this.bossHitT = this.time;
    this.bossFrac = frac;
    if (this.time - this.bossHitT > 0.5 && this.bossLag > frac) {
      this.bossLag = Math.max(frac, this.bossLag - 0.6 * this.dt);
    }
    if (this.bossLag < frac) this.bossLag = frac;
    const n = this.bossSegEls.length;
    for (let s = 0; s < n; s++) {
      const seg = this.bossSegEls[s],
        fill = clamp(frac * n - s, 0, 1),
        lag = clamp(this.bossLag * n - s, 0, 1),
        ti = fill >= 1 ? '' : `scaleX(${fill.toFixed(3)})`,
        tu = lag >= 1 ? '' : `scaleX(${lag.toFixed(3)})`;
      if (seg.ti !== ti) {
        seg.ti = ti;
        seg.i.style.transform = ti;
      }
      if (seg.tu !== tu) {
        seg.tu = tu;
        seg.u.style.transform = tu;
      }
    }
    const phase = Math.min(n, n - Math.ceil(frac * n) + 1),
      sores = mob.parts && mob.parts.weak ? mob.parts.weak : [],
      burst = sores.filter((sore) => !sore.alive).length,
      hint = sores.length ? `Shoot the glowing sores \xB7 ${burst} of ${sores.length} burst` : 'Bring it down';
    this._set('bossHint', hint, (text) => (dom.bossHint.textContent = text));
    this._set('bossPh', realPhases ? phase : 0, (p) => (dom.bossPhase.textContent = p ? `Phase ${p} of ${n}` : ''));
    this._set('bossPc', Math.ceil(frac * 100), (pct) => (dom.bossPct.textContent = pct + ' %'));
  }

  // ======================================================================= squad (top left)
  // Heroes from the data contract (run.heroes) or, without it, from the squad itself.
  _heroList(run) {
    const game = this.g,
      out = this.heroes,
      player = game.player;
    out.length = 0;
    const mates = game.squad.mates,
      pool = this.heroPool || (this.heroPool = []),
      // Row objects are reused frame to frame: no garbage in the hot path.
      row = (i) => pool[i] || (pool[i] = {});
    if (run && Array.isArray(run.heroes)) {
      for (const hero of run.heroes) {
        let mate = null;
        for (const m of mates) {
          if (m.chainer && m.chainer.id === hero.id) {
            mate = m;
            break;
          }
        }
        const r = row(out.length);
        r.id = hero.id;
        r.name = hero.name;
        r.cls = hero.cls;
        r.role = '';
        r.hp = hero.hp;
        r.maxHp = hero.maxHp || 1;
        r.down = !!hero.down;
        r.bleed = hero.bleed || 0;
        r.dist = hero.dist != null ? hero.dist : mate ? Math.hypot(mate.pos.x - player.pos.x, mate.pos.z - player.pos.z) : 0;
        r.mate = mate;
        out.push(r);
      }
      return out;
    }
    for (const mate of mates) {
      if (mate.caged) continue;
      const r = row(out.length);
      r.id = mate.chainer.id;
      r.name = mate.name;
      r.cls = mate.cls || null;
      r.role = mate.role ? mate.role.name : '';
      r.hp = mate.hp;
      r.maxHp = mate.maxHp || 1;
      r.down = !!mate.down;
      r.bleed = mate.bleed || 0;
      r.dist = Math.hypot(mate.pos.x - player.pos.x, mate.pos.z - player.pos.z);
      r.mate = mate;
      out.push(r);
    }
    return out;
  }
  _squad(run) {
    const game = this.g,
      dom = this.d,
      heroes = this._heroList(run);
    let anyDown = false,
      sig = '';
    for (const h of heroes) {
      if (h.down) anyDown = true;
      sig += h.id + (h.down ? 'd' : h.hp / h.maxHp < 0.35 ? 'l' : 'o') + ',';
    }
    this._set('mates', sig, () => {
      dom.squad.innerHTML =
        heroes
          .map((hero) => {
            const state = hero.down ? 'down' : hero.hp / hero.maxHp < 0.35 ? 'low' : 'ok',
              portrait = hero.mate && hero.mate.chainer ? game.portrait(hero.mate.chainer) : '',
              cls = hero.down ? 'Down' : CLASS_NAME[hero.cls] || hero.role || '';
            return `<div class="mate" data-state="${state}" data-id="${escapeHtml(hero.id)}">${portrait ? `<img src="${portrait}" alt="">` : `<span class="ph">${escapeHtml((hero.name || '?')[0])}</span>`}<div class="tx"><div class="nm"><b>${escapeHtml(hero.name)}</b><span class="cap">${cls}</span></div><div class="blocks">${'<b><i></i></b>'.repeat(8)}</div></div></div>`;
          })
          .join('') + '<div class="down-row hide"><div class="hring"></div><div class="tx"><b></b><small></small></div></div>';
      this.mateBlocks = [...dom.squad.querySelectorAll('.mate')].map((row) => [...row.querySelectorAll('.blocks i')]);
      this.downRow = dom.squad.querySelector('.down-row');
      dom.squad.classList.toggle('someone-down', anyDown);
      heroes.forEach((_, i) => (this.v['mb' + i] = null));
      this.v.downRow = null;
    });
    heroes.forEach((hero, i) => {
      if (this.mateBlocks[i]) this._blocks('mb' + i, this.mateBlocks[i], hero.down ? 0 : clamp(hero.hp / hero.maxHp, 0, 1));
    });
    // The nearest downed hero: bleed-out ring, distance, and what to do.
    let downed = null;
    for (const hero of heroes) {
      if (!hero.down) continue;
      if (!downed || hero.dist < downed.dist) downed = hero;
    }
    for (const hero of heroes) {
      if (hero.down && hero.bleed > (this.bleedMax[hero.id] || 0)) this.bleedMax[hero.id] = hero.bleed;
      if (!hero.down) delete this.bleedMax[hero.id];
    }
    const downSig = downed ? `${downed.id}|${Math.round(downed.dist)}|${Math.ceil(downed.bleed)}` : '';
    this._set('downRow', downSig, () => {
      this.downRow.classList.toggle('hide', !downed);
      if (!downed) return;
      this.downRow.querySelector('b').textContent = `${downed.name} is down \xB7 ${Math.round(downed.dist)} m`;
      this.downRow.querySelector('small').textContent =
        downed.bleed > 0
          ? `Bleeds out in ${Math.ceil(downed.bleed)} s \xB7 hold ${KEY_LABELS.use} to get them up`
          : `Hold ${KEY_LABELS.use} by them to get them up`;
    });
    if (downed) {
      const max = this.bleedMax[downed.id] || 0,
        pct = max > 0 ? Math.round((downed.bleed / max) * 100) : 100;
      this._set('bleed', pct, (p) => this.downRow.querySelector('.hring').style.setProperty('--p', p));
    }
    this._set('order', heroes.length ? game.squad.order : '', (order) => {
      dom.order.classList.toggle('hide', !order);
      dom.order.innerHTML = order ? `${key(KEY_LABELS.order)}<span>${order === 'hold' ? 'Holding here' : 'Following you'}</span>` : '';
    });
    this._supports(run);
  }
  // Troop supports (data contract: run.supports = { stand: { left, total }, volley: { left, total, called }, haul: { carried, cap } }).
  _supports(run) {
    const dom = this.d,
      sup = run && run.supports;
    if (this._usedT > 0) {
      this._usedT -= this.dt;
      if (this._usedT <= 0) this._usedSupport = null;
    }
    const st = sup && sup.stand,
      vo = sup && sup.volley,
      ha = sup && sup.haul,
      sig = sup
        ? (st ? st.left + '/' + st.total : '-') +
          '|' +
          (vo ? vo.left + '/' + vo.total + (vo.called ? 'c' : '') : '-') +
          '|' +
          (ha ? Math.round(ha.carried) + '/' + Math.round(ha.cap) : '-') +
          '|' +
          (this._usedSupport || '')
        : '';
    this._set('sup', sig, () => {
      dom.supports.classList.toggle('hide', !sup);
      if (!sup) return;
      const rows = [];
      if (sup.stand) {
        const { left = 0, total = 0 } = sup.stand,
          dias = Array.from({ length: Math.min(total, 6) }, (_, i) => `<i class="${i < left ? 'on' : ''}"></i>`).join('');
        rows.push(
          `<div class="sup${left <= 0 ? ' spent' : ''}${this._usedSupport === 'stand' ? ' used' : ''}" data-type="stand"><img src="${iconUrl(SUPPORT_ICON.stand)}" alt=""><span class="nm">Stands</span><span class="dias">${dias}</span><span class="note">${left > 0 ? `${left} left` : 'spent'}</span></div>`,
        );
      }
      if (sup.volley) {
        const { left = 0, called = false } = sup.volley,
          note = called
            ? '<span class="note called cap">Called</span>'
            : left > 0
              ? `${key(KEY_LABELS.ping || 'Z')}<span class="note">${left} ready \xB7 on a marked spot</span>`
              : '<span class="note">spent</span>';
        rows.push(
          `<div class="sup${!called && left <= 0 ? ' spent' : ''}${this._usedSupport === 'volley' ? ' used' : ''}" data-type="volley"><img src="${iconUrl(SUPPORT_ICON.volley)}" alt=""><span class="nm">Volley</span>${note}</div>`,
        );
      }
      if (sup.haul) {
        const { carried = 0, cap = 0 } = sup.haul;
        rows.push(
          `<div class="sup${this._usedSupport === 'haul' ? ' used' : ''}" data-type="haul"><img src="${iconUrl(SUPPORT_ICON.haul)}" alt=""><span class="nm">Haul</span><span class="haul">${Math.round(carried)}<small> / ${Math.round(cap)} scrap</small></span></div>`,
        );
      }
      dom.supports.innerHTML = `<div class="rule"></div><span class="cap dim title">Troop supports</span>${rows.join('')}`;
    });
  }

  // ======================================================================= aimed beast, centre cues
  target(mob) {
    if (mob) {
      this.tgtMob = mob;
      this.tgtT = 1.2;
    }
  }
  _target(dt) {
    const dom = this.d;
    this.tgtT -= dt;
    const mob = this.tgtMob,
      show = !!mob && mob.alive && this.tgtT > 0;
    if (!show) this.plateMob = null;
    this._set('tgton', show ? mob.id : 0, (id) => {
      dom.tgt.classList.toggle('hide', !id);
      if (id) {
        dom.tgtName.textContent = (mob.alpha ? 'Pack leader \xB7 ' : '') + mob.def.name;
        dom.tgt.classList.toggle('elite', !!(mob.def.elite || mob.alpha));
      }
    });
    if (show) {
      this._set('tgtw', Math.round((mob.hp / mob.maxHp) * 100), (pct) => (dom.tgtBar.style.transform = `scaleX(${pct / 100})`));
      // Name and bar sit just above the beast's head (its drawn head box, else the top of the drawn model), so they
      // read as part of the target; kept on screen when the head is out of view at the top.
      const top = this._headTop(mob),
        scr = this.g.engine.toScreen(top.x, top.y, top.z, this._tscr || (this._tscr = { x: 0, y: 0 })),
        s = this.scale,
        vw = window.innerWidth,
        vh = window.innerHeight;
      let tr = 'none';
      this.plateMob = null;
      if (scr) {
        const x = clamp(scr.x, 90 * s, vw - 90 * s) - vw / 2,
          y = clamp(scr.y - 6 * s, 56 * s, vh - 150 * s) - vh / 2;
        tr = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(0, -100%) scale(${s.toFixed(3)})`;
        // the plate's top on screen (name ~17 px, gap 4, bar 5): this beast's damage numbers rise above it
        this.plateMob = mob;
        this.plateTop = y + vh / 2 - 28 * s;
      }
      this._set('tgtTr', tr, (t) => {
        dom.tgt.style.transform = t === 'none' ? '' : t;
        dom.tgt.style.visibility = t === 'none' ? 'hidden' : '';
      });
    }
  }
  // World point just above a beast's head: over its head node's drawn box (followed through every pose), at the
  // height of whatever part of the drawn model stands highest (a bear's hump, a back of crystals), so the plate
  // clears the silhouette; without a head node, over the beast at the top of its drawn bounds, else its listed size.
  _headTop(mob) {
    const out = this._htop || (this._htop = { x: 0, y: 0, z: 0 }),
      zone = mob.parts && mob.parts.headZone,
      top = this._modelTop(mob);
    if (zone && zone.n && zone.n.getWorldTransform) {
      const m = zone.n.getWorldTransform().data,
        lx = zone.c.x,
        ly = zone.max[1],
        lz = zone.c.z;
      out.x = m[0] * lx + m[4] * ly + m[8] * lz + m[12];
      out.y = Math.max(m[1] * lx + m[5] * ly + m[9] * lz + m[13], top) + 0.08;
      out.z = m[2] * lx + m[6] * ly + m[10] * lz + m[14];
      return out;
    }
    out.x = mob.x;
    out.z = mob.z;
    out.y = top > -1 / 0 ? top + 0.08 : mob.y + (mob.def.size ? mob.def.size[1] * (mob.sc || 1) : 1.5);
    return out;
  }
  // Top of a beast's drawn model this frame (world bounds of its visible meshes), -Infinity when it has none.
  _modelTop(mob) {
    let mis = mob._hudMis;
    if (!mis) {
      mis = mob._hudMis = [];
      const walk = (node) => {
        if (node.render) mis.push(...node.render.meshInstances);
        for (const child of node.children || []) walk(child);
      };
      if (mob.model) walk(mob.model);
    }
    let topY = -1 / 0;
    for (const mi of mis) {
      if (mi.visible !== false && mi.aabb) topY = Math.max(topY, mi.aabb.center.y + mi.aabb.halfExtents.y);
    }
    return topY;
  }
  dry() {
    this.dryT = 1;
    this.d.cue.classList.remove('dry');
    if (!this.reduced) {
      void this.d.cue.offsetWidth;
      this.d.cue.classList.add('dry');
    }
  }
  shieldBreak() {
    this.crackT = 0.25;
  }
  // Kill line under-right of the crosshair: at most three, 1.8 s each.
  // killLine(text) per the data contract; killLine(name, { xp, weak }) from game.js.
  killLine(text, opts = {}) {
    let el = this.killEls.length >= 3 ? this.killEls.shift().el : document.createElement('div');
    el.className = 'kill-line' + (opts.weak ? ' weak' : '');
    const xp = opts.xp > 0 ? ` <em>+${Math.round(opts.xp)} XP</em>` : '';
    el.innerHTML = escapeHtml(text) + (opts.weak ? ' \xB7 weak spot' : '') + xp;
    this.d.killLines.appendChild(el);
    this.killEls.push({ el, t: 0 });
  }
  _centre(dt, run) {
    const game = this.g,
      arsenal = game.arsenal,
      weapon = arsenal.W,
      player = game.player,
      dom = this.d,
      gap = this.gapPx || 9,
      s = this.scale;
    // Centre ammo cue: only at ≤ 25 % of the magazine, while reloading, or empty.
    let state = '',
      ring = 0,
      text = '';
    if (weapon && !arsenal.free && weapon.kind !== 'beam') {
      const ammo = arsenal.ammo[arsenal.id];
      if (arsenal.state === 'reload') {
        state = 'reload';
        ring = clamp(arsenal.t / arsenal.reloadT, 0, 1);
        text = KEY_LABELS.reload;
      } else if (ammo.mag <= 0) {
        state = 'empty';
        text = ammo.reserve > 0 ? `Empty \xB7 ${KEY_LABELS.reload}` : `Empty \xB7 ${KEY_LABELS.swap} swap`;
      } else if (weapon.mag > 2 && ammo.mag <= weapon.mag * 0.25) {
        state = 'low';
        ring = ammo.mag / weapon.mag;
        text = String(ammo.mag);
      }
    }
    this._set('cue', state, (value) => {
      dom.cue.classList.toggle('hide', !value);
      if (value) dom.cue.dataset.state = value;
    });
    const cueY = Math.round(Math.max(26 * s, gap + 22 * s));
    if (state) {
      this._set('cueText', text.toUpperCase(), (value) => (dom.cueText.textContent = value));
      this._set('cueRing', Math.round(ring * 50), (value) => dom.cueRing.style.setProperty('--p', value * 2));
      this._set('cueY', cueY, (value) => dom.cue.style.setProperty('--cue-y', value + 'px'));
    }
    // Kill lines and streak sit under-right of the crosshair, pushed out by a wide reticle.
    this._set('killXY', Math.round(Math.max(36 * s, gap * 0.8 + 18 * s)) + ',' + Math.round(Math.max(40 * s, gap * 0.8 + 22 * s)), (xy) => {
      const [x, y] = xy.split(',');
      dom.kills.style.setProperty('--kx', x + 'px');
      dom.kills.style.setProperty('--ky', y + 'px');
    });
    for (let i = this.killEls.length - 1; i >= 0; i--) {
      const line = this.killEls[i];
      line.t += dt;
      if (line.t > KILL_LINE_LIFE - 0.3 && !line.out) {
        line.out = true;
        line.el.classList.add('out');
      }
      if (line.t > KILL_LINE_LIFE) {
        line.el.remove();
        this.killEls.splice(i, 1);
      }
    }
    const combo = run && run.combo >= 3 ? run.combo : 0;
    this._set('combo', combo, (count) => {
      dom.streak.classList.toggle('hide', !count);
      if (!count) return;
      dom.streak.textContent = `\xD7${count} STREAK`;
      if (!this.reduced) {
        dom.streak.classList.remove('pop');
        void dom.streak.offsetWidth;
        dom.streak.classList.add('pop');
      }
    });
    // Medkit prompt under 30 % health when one is carried.
    const lowHp = player.hp < player.stats.hp * 0.3 && !player.dead,
      kits = lowHp ? arsenal.medkits : 0;
    this._set('medkit', kits, (count) => {
      dom.medkit.classList.toggle('hide', !count);
      if (count) dom.medkitText.textContent = `MEDKIT \xD7${count}`;
    });
    // Under the ammo cue when both show, else just under the reticle.
    if (kits) {
      const medY = state ? cueY + Math.round(44 * s) : Math.round(Math.max(124 * s, gap + 30 * s));
      this._set('medY', medY, (value) => dom.medkit.style.setProperty('--med-y', value + 'px'));
    }
    // Shield break: a cracked ring flashes round the crosshair for 250 ms.
    if (this.crackT > 0 || this.v.crack) {
      this.crackT = Math.max(0, this.crackT - dt);
      const a = this.crackT > 0 ? (this.crackT / 0.25).toFixed(2) : 0;
      this._set('crack', a, (value) => {
        dom.crack.style.opacity = value || '0';
        dom.crack.style.transform = value && !this.reduced ? `translate(-50%, -50%) scale(${(1.15 - 0.15 * value).toFixed(3)})` : '';
      });
    }
    if (this.chipT > 0) {
      this.chipT -= dt;
      if (this.chipT <= 0) dom.woundedChip.classList.add('hide');
    }
  }

  // ======================================================================= world markers
  _marks() {
    const game = this.g,
      engine = game.engine,
      player = game.player,
      layer = this.d.marks,
      vw = window.innerWidth,
      vh = window.innerHeight,
      s = this.scale,
      list = this._markList || (this._markList = []);
    list.length = 0;
    for (const mark of game.marks()) {
      const dist = Math.hypot(mark.x - player.pos.x, mark.z - player.pos.z),
        always = mark.kind === 'goal' || mark.kind === 'focus' || mark.kind === 'mate' || mark.kind === 'horde';
      if ((!always && dist > 46) || (dist < 4 && mark.kind !== 'focus')) continue;
      const wy = mark.wy !== void 0 ? mark.wy : game.level.heightAt(mark.x, mark.z) + (mark.y || 2),
        scr = engine.toScreen(mark.x, wy, mark.z, this._scr || (this._scr = { x: 0, y: 0 }));
      let edge = false,
        sx,
        sy;
      if (scr && scr.x > 30 && scr.x < vw - 30 && scr.y > 60 && scr.y < vh - 110) {
        sx = scr.x;
        sy = scr.y;
      } else if (mark.kind === 'goal' || mark.kind === 'mate') {
        const ang = Math.atan2(mark.x - player.pos.x, -(mark.z - player.pos.z)) + player.yaw,
          rad = Math.min(vw, vh) * 0.42;
        sx = clamp(vw / 2 + Math.sin(ang) * rad * (vw / vh) * 0.9, 40, vw - 40);
        // kept clear of the compass, objective and boss bar at the top
        // and above the tutorial hint line while one shows
        sy = clamp(vh / 2 - Math.cos(ang) * rad, vh * 0.24, vh - (this.v.hint ? 215 : 140) * this.scale);
        edge = true;
      } else continue;
      const label = mark.label || MARK_LABEL[mark.kind] || '';
      list.push({
        kind: mark.kind,
        dist,
        sx,
        sy,
        edge,
        text: mark.kind === 'focus' ? '' : (label ? label + ' \xB7 ' : '') + Math.round(dist) + ' m',
        // the active ones first (objective, downed mate, focus target, horde), then the nearer
        rank: (mark.kind === 'goal' || mark.kind === 'mate' || mark.kind === 'focus' ? 0 : mark.kind === 'horde' ? 1 : 2) * 1e4 + dist,
      });
    }
    // Markers on nearly the same bearing must not print over each other: each label, in rank order, takes the first
    // free slot at its point or stacked one row above the label in its way; with no free slot it drops its text
    // and stays a diamond (only the nearer or active one keeps its label).
    list.sort((a, b) => a.rank - b.rank);
    const boxes = this._markBoxes || (this._markBoxes = []),
      fs = Math.max(12, 13 * s),
      icon = 14 * s,
      rowH = icon + 3 + fs * 1.25;
    boxes.length = 0;
    const hits = (x0, y0, x1, y1) => {
      for (const b of boxes) if (x0 < b.x1 && x1 > b.x0 && y0 < b.y1 && y1 > b.y0) return b;
      return null;
    };
    const dot = icon / 2 + 2;
    for (const m of list) {
      const w = Math.max(icon, m.text.length * fs * 0.58 + 6),
        h = m.text ? rowH : icon;
      m.short = m.skip = false;
      let y = m.sy,
        b = hits(m.sx - w / 2, y - h / 2, m.sx + w / 2, y + h / 2);
      if (b && m.text) {
        // one row up: stacked above what is in its way, the same bearing
        y = b.y0 - h / 2 - 2;
        if (y - h / 2 < 60 || hits(m.sx - w / 2, y - h / 2, m.sx + w / 2, y + h / 2)) m.short = true;
      }
      if (m.short) {
        // the diamond alone, moved up the bearing past any label or diamond under it; dropped if none is free
        y = m.sy;
        for (let i = 0; i < 4 && (b = hits(m.sx - dot, y - dot, m.sx + dot, y + dot)); i++) y = b.y0 - dot - 1;
        if (b || y - dot < 60) {
          m.skip = true;
          continue;
        }
      }
      m.sy = y;
      const hw = m.short ? dot : w / 2,
        hh = m.short ? dot : h / 2;
      boxes.push({ x0: m.sx - hw, y0: y - hh, x1: m.sx + hw, y1: y + hh });
    }
    let used = 0;
    for (const m of list) {
      if (m.skip) continue;
      let el = this.markEls[used];
      if (!el) {
        el = document.createElement('div');
        el.innerHTML = '<i></i><span></span>';
        layer.appendChild(el);
        this.markEls.push(el);
      }
      const cls =
        'wmark ' +
        (m.kind === 'goal' ? 'goal' : m.kind === 'mate' ? 'mate' : m.kind === 'focus' ? 'focus' : m.kind === 'horde' ? 'horde' : 'side') +
        (m.edge ? ' edge' : '') +
        (m.short ? ' short' : '');
      if (el._c !== cls) {
        el._c = cls;
        el.className = cls;
      }
      const t = `translate(${Math.round(m.sx)}px, ${Math.round(m.sy)}px) translate(-50%, -50%)`;
      if (el._t !== t) {
        el._t = t;
        el.style.transform = t;
      }
      if (el._h) {
        el._h = false;
        el.style.display = '';
      }
      const text = m.short ? '' : m.text;
      if (el._x !== text) {
        el._x = text;
        el.lastChild.textContent = text;
      }
      used++;
    }
    for (let i = used; i < this.markEls.length; i++) {
      if (!this.markEls[i]._h) {
        this.markEls[i]._h = true;
        this.markEls[i].style.display = 'none';
      }
    }
  }

  // ======================================================================= damage numbers
  // One number per target (key: the beast or the range target), summed while hits keep landing within 650 ms,
  // anchored above its head. Weak spot: yellow and 30 % larger. Kill: red, rises 24 px and fades.
  number(x, y, z, value, kind = '', key = null) {
    const settings = this.g.meta && this.g.meta.s.settings;
    if (settings && settings.hideNumbers) return;
    const state = NUM_STATE[kind] || 'normal';
    // Above the head of a beast, not at the impact point.
    if (key && key.def && key.def.size) {
      x = key.x;
      z = key.z;
      y = key.y + key.def.size[1] * (key.sc || 1) + 0.45;
    }
    for (const num of this.nums) {
      if (num.dying) continue;
      const same = key ? num.key === key : !num.key && Math.hypot(num.x - x, num.y - y, num.z - z) < 0.8;
      if (!same || this.time - num.last > NUM_MERGE) continue;
      num.v += value;
      num.last = this.time;
      num.pop = 0;
      num.x = x;
      num.y = y;
      num.z = z;
      if (NUM_RANK[state] > NUM_RANK[num.state] || (num.state === 'armor' && state !== 'armor')) {
        num.state = state;
        num.e.dataset.state = state;
      }
      if (state === 'kill') num.killT = this.time;
      num.e.textContent = Math.round(num.v);
      return;
    }
    let el = this.numPool.pop();
    if (!el) {
      el = document.createElement('div');
      el.className = 'dmg';
      this.d.nums.appendChild(el);
    }
    el.dataset.state = state;
    el.textContent = Math.round(value);
    el.style.display = '';
    el.style.opacity = '1';
    this.nums.push({
      e: el,
      key,
      state,
      v: value,
      x,
      y,
      z,
      last: this.time,
      pop: 0,
      killT: state === 'kill' ? this.time : -1,
      tr: '',
      op: '1',
    });
    if (this.nums.length > 14) this._dropNum(0);
  }
  _dropNum(i) {
    const num = this.nums[i];
    num.e.style.display = 'none';
    this.numPool.push(num.e);
    this.nums.splice(i, 1);
  }
  _nums(dt) {
    const engine = this.g.engine,
      s = this.scale,
      scr = this._nscr || (this._nscr = { x: 0, y: 0 });
    for (let i = this.nums.length - 1; i >= 0; i--) {
      const num = this.nums[i],
        mob = num.key && num.key.def ? num.key : null;
      num.pop += dt;
      const killed = num.killT >= 0,
        age = killed ? this.time - num.killT : this.time - num.last,
        life = killed ? 0.6 : NUM_LIFE;
      if (age > life) {
        this._dropNum(i);
        continue;
      }
      // Above the head of a beast (followed while it moves), else where it was hit.
      let wx = num.x,
        wy = num.y,
        wz = num.z;
      if (mob && mob.alive) {
        // Followed while it lives; a dead beast's number stays where its head was.
        wx = num.x = mob.x;
        wz = num.z = mob.z;
        wy = num.y = mob.y + (mob.def.size ? mob.def.size[1] * (mob.sc || 1) : 1.5) + 0.45;
      }
      const at = engine.toScreen(wx, wy, wz, scr);
      if (!at) {
        if (num.op !== '0') {
          num.op = '0';
          num.e.style.opacity = '0';
        }
        continue;
      }
      // never on top of the aimed beast's name plate: above it
      if (mob && mob === this.plateMob) at.y = Math.min(at.y, this.plateTop - 2 * s);
      const pop = this.reduced ? 1 : num.pop < 0.08 ? 1.25 - (num.pop / 0.08) * 0.25 : 1,
        rise = killed && !this.reduced ? Math.min(1, age / 0.6) * 24 * s : 0,
        tr = `translate(${Math.round(at.x)}px, ${Math.round(at.y - rise)}px) translate(-50%, -100%) scale(${pop.toFixed(2)})`,
        op = killed ? (age < 0.25 ? 1 : 1 - (age - 0.25) / 0.35).toFixed(2) : age < life - 0.25 ? '1' : Math.max(0, (life - age) / 0.25).toFixed(2);
      if (num.tr !== tr) {
        num.tr = tr;
        num.e.style.transform = tr;
      }
      if (num.op !== String(op)) {
        num.op = String(op);
        num.e.style.opacity = num.op;
      }
    }
  }

  // ======================================================================= damage direction
  // angle: radians, 0 = in front, positive = to the right (player.js). Arcs within 20° merge and refresh;
  // thickness 4–10 px by the share of health the hit took; melee also flashes that whole side of the screen.
  hurt(angle, onShield, amount = 10, kind = 'hit') {
    const fx = this.d.fxPain;
    fx.classList.toggle('shield', !!onShield);
    this.painT = 0.14;
    if (angle == null) return;
    const deg = angle / DEG,
      maxHp = this.g.player.stats.hp || 100,
      thick = clamp(4 + (amount / maxHp / 0.25) * 6, 4, 10);
    if (MELEE[kind]) {
      this.edgeT[deg < 0 ? 0 : 1] = 0.3;
    }
    for (const arc of this.arcs) {
      if (arc.t >= ARC_LIFE) continue;
      const diff = Math.abs(((deg - arc.deg + 540) % 360) - 180);
      if (diff <= ARC_MERGE) {
        arc.deg = arc.deg + (((deg - arc.deg + 540) % 360) - 180) * 0.5;
        arc.thick = Math.max(arc.thick, thick);
        arc.t = 0;
        arc.dirty = true;
        return;
      }
    }
    let arc = this.arcs.find((a) => a.t >= ARC_LIFE);
    if (!arc) {
      if (this.arcs.length >= 6) {
        arc = this.arcs.reduce((a, b) => (a.t > b.t ? a : b));
      } else {
        const el = document.createElement('div');
        el.className = 'arc';
        this.d.arcs.appendChild(el);
        arc = { el, t: ARC_LIFE, op: '' };
        this.arcs.push(arc);
      }
    }
    arc.deg = deg;
    arc.thick = thick;
    arc.t = 0;
    arc.dirty = true;
  }
  _arcs(dt) {
    for (const arc of this.arcs) {
      if (arc.t >= ARC_LIFE && arc.op === '0') continue;
      arc.t += dt;
      if (arc.dirty) {
        arc.dirty = false;
        arc.el.style.setProperty('--angle', arc.deg.toFixed(0) + 'deg');
        arc.el.style.setProperty('--thick', arc.thick.toFixed(1) + 'px');
      }
      const op = arc.t >= ARC_LIFE ? '0' : arc.t < 0.6 ? '0.9' : ((1 - (arc.t - 0.6) / 0.3) * 0.9).toFixed(2);
      if (arc.op !== op) {
        arc.op = op;
        arc.el.style.opacity = op;
      }
    }
  }
  // Wind-up warning (artboard 01): a beast winding up a big attack on you (charge, leap, mortar) gets an amber
  // chevron on the screen edge for the wind-up time; a bite or slam only when it comes from off-screen.
  // A big wind-up close by and in view gets its cue under the beast itself, never on an edge.
  // Chevrons on the same edge stack along it instead of sharing one spot.
  _windups() {
    const game = this.g,
      player = game.player,
      engine = game.engine,
      s = this.scale,
      vw = window.innerWidth,
      vh = window.innerHeight,
      fov = engine.camera.camera.fov,
      halfH = Math.atan(Math.tan(fov * 0.5 * DEG) * (vw / vh)) / DEG,
      heading = this.heading || 0,
      perSide = this._wuSide || (this._wuSide = { left: 0, right: 0, bottom: 0, under: 0 }),
      scr = this._wscr || (this._wscr = { x: 0, y: 0 });
    perSide.left = perSide.right = perSide.bottom = perSide.under = 0;
    let used = 0;
    for (const mob of game.mobs.list) {
      if (used >= 4) break;
      if (!mob.alive || mob.state !== 'windup' || !mob.atk || mob.target !== player) continue;
      const kind = mob.atk.kind || '',
        big = WINDUP_BIG[kind],
        melee = WINDUP_OFFSCREEN[kind];
      if (!big && !melee) continue;
      const dx = mob.x - player.pos.x,
        dz = mob.z - player.pos.z,
        dist = Math.hypot(dx, dz),
        bearing = (Math.atan2(dx, -dz) / DEG + 360) % 360,
        rel = ((bearing - heading + 540) % 360) - 180,
        off = Math.abs(rel) > halfH - 4;
      let side, x, y;
      if (off) {
        side = Math.abs(rel) > 150 ? 'bottom' : rel < 0 ? 'left' : 'right';
        const n = perSide[side]++,
          k = clamp((Math.abs(rel) - halfH) / (180 - halfH), 0, 1);
        if (side === 'bottom') {
          x = vw / 2 + (rel < 0 ? -1 : 1) * ((180 - Math.abs(rel)) * 4 + n * 70) * s;
          y = vh - 150 * s;
        } else {
          x = side === 'left' ? 30 * s : vw - 30 * s;
          y = Math.min(vh * (0.45 + 0.35 * k) + n * 64 * s, vh - 170 * s);
        }
      } else {
        if (!big || dist > WINDUP_NEAR) continue;
        // In view and close: under its feet, clamped clear of the top bars and the bottom clusters.
        const at = engine.toScreen(mob.x, mob.y, mob.z, scr);
        if (!at) continue;
        side = 'under';
        const n = perSide.under++;
        x = clamp(at.x, 60 * s, vw - 60 * s);
        y = clamp(at.y + 20 * s + n * 44 * s, vh * 0.24, vh - 170 * s);
      }
      let el = this.windEls[used];
      if (!el) {
        el = document.createElement('div');
        el.className = 'windup';
        el.innerHTML = '<b></b><span></span>';
        this.d.arcs.appendChild(el);
        this.windEls.push(el);
      }
      used++;
      const t = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -50%)`,
        label = kind.toUpperCase(),
        sig = side + label;
      if (el._s !== sig) {
        el._s = sig;
        el.dataset.side = side;
        el.firstChild.textContent = side === 'left' ? '\u2039' : side === 'right' ? '\u203A' : side === 'bottom' ? '\u2304' : '!';
        el.lastChild.textContent = label;
      }
      if (el._t !== t) {
        el._t = t;
        el.style.transform = t;
      }
      if (el._h) {
        el._h = false;
        el.style.display = '';
      }
    }
    for (let i = used; i < this.windEls.length; i++) {
      if (!this.windEls[i]._h) {
        this.windEls[i]._h = true;
        this.windEls[i].style.display = 'none';
      }
    }
  }
  _fx(dt) {
    const dom = this.d;
    if (this.painT > 0 || this.v.pain) {
      this.painT = Math.max(0, this.painT - dt);
      const a = this.painT > 0 ? '1' : '';
      this._set('pain', a, (value) => (dom.fxPain.style.opacity = value || '0'));
    }
    for (let i = 0; i < 2; i++) {
      if (this.edgeT[i] <= 0 && !this.v['edge' + i]) continue;
      this.edgeT[i] = Math.max(0, this.edgeT[i] - dt);
      const a = this.edgeT[i] > 0 ? (this.edgeT[i] / 0.3).toFixed(1) : 0;
      this._set('edge' + i, a, (value) => ((i ? dom.edgeR : dom.edgeL).style.opacity = value || '0'));
    }
  }

  // ======================================================================= feed: toasts, banner, prompt, hint
  toast(text, kind = '') {
    const el = document.createElement('div');
    el.className = 'htoast ' + kind;
    el.textContent = text;
    this.d.toasts.prepend(el);
    this.toastEls.unshift({ el, t: 0 });
    while (this.toastEls.length > 4) {
      this.toastEls.pop().el.remove();
    }
  }
  banner(title, sub = '') {
    // Mid hold-out (an elite's intro while the waves close in) the card is a short line under the wave pips at the
    // top, not a title over the middle of the view.
    const note = this.d.holdNote;
    if (this.v.holdOn && note) {
      note.querySelector('b').textContent = title;
      note.querySelector('small').textContent = sub;
      note.classList.add('on');
      this.holdNoteT = 3.4;
      return;
    }
    const el = this.d.banner;
    el.querySelector('b').textContent = title;
    el.querySelector('small').textContent = sub;
    el.classList.add('on');
    this.bannerT = 3.4;
  }
  _feed(dt) {
    for (let i = this.toastEls.length - 1; i >= 0; i--) {
      const toast = this.toastEls[i];
      toast.t += dt;
      if (toast.t > 2.2 && !toast.out) {
        toast.out = true;
        toast.el.classList.add('out');
      }
      if (toast.t > 2.6) {
        toast.el.remove();
        this.toastEls.splice(i, 1);
      }
    }
    if (this.bannerT > 0) {
      this.bannerT -= dt;
      if (this.bannerT <= 0) this.d.banner.classList.remove('on');
    }
    if (this.holdNoteT > 0) {
      this.holdNoteT -= dt;
      if (this.holdNoteT <= 0 && this.d.holdNote) this.d.holdNote.classList.remove('on');
    }
  }
  gain(what) {
    const el = this.d.loot;
    if (this.reduced) return;
    el.classList.remove('pop');
    void el.offsetWidth;
    el.classList.add('pop');
  }
  prompt(use, progress = 0, blocked = null) {
    const el = this.d.prompt,
      sig = use ? use.label + '|' + (blocked || '') : '';
    this._set('prompt', sig, () => {
      el.classList.toggle('hide', !use);
      el.classList.toggle('no', !!blocked);
      if (use) {
        el.innerHTML = blocked
          ? `<div class="srow">${escapeHtml(blocked)}</div>`
          : `<div class="srow">${key(KEY_LABELS.use)}<span>${escapeHtml(use.label)}</span></div>${use.hold > 0.45 ? '<div class="hbar"><i></i></div>' : ''}`;
        this.promptBar = el.querySelector('.hbar i');
      }
    });
    if (use && !blocked && this.promptBar) {
      this._set('promptP', Math.round(progress * 50), (p) => (this.promptBar.style.transform = `scaleX(${p / 50})`));
    }
  }
  hint(text) {
    const el = this.d.hint;
    this._set('hint', text || '', (html) => {
      el.classList.toggle('hide', !html);
      el.innerHTML = html;
    });
  }

  // ======================================================================= Tab overlay (artboard 08)
  // Opens over the running game (no pause, no pointer release); the scene dims and only vitals and ammo stay.
  tactical(on, held = true) {
    on = !!on && !!this.g.run;
    if (on === this.tacOn) return;
    this.tacOn = on;
    const tac = this.d.tac;
    this.el.classList.toggle('tac', on);
    if (on) {
      if (!this.tacBuilt) this._tacBuild();
      this.tacHeld = held;
      tac.classList.remove('hide');
      this.tacT = 0;
      this.v.tacSig = null;
      this._tacMap();
      this._tacFrame(0);
      void tac.offsetWidth;
      tac.classList.add('on');
    } else {
      tac.classList.remove('on');
      tac.classList.add('hide');
    }
  }
  _tacBuild() {
    this.tacBuilt = true;
    const tac = this.d.tac;
    tac.innerHTML = `<div class="frame">
      <div class="head">${key(KEY_LABELS.map || 'Tab')}<span class="how"></span><h1></h1><span class="sub"></span><span class="clock"></span></div>
      <div class="pnl map"><canvas class="base" width="400" height="400"></canvas><canvas class="fog" width="48" height="48"></canvas><canvas class="live" width="800" height="800"></canvas>
        <div class="legend"><span>Only the ground you have seen is drawn</span><span>Diamond: objective \xB7 red: beasts on your trail</span></div></div>
      <div class="side">
        <div class="pnl steps"></div>
        <div class="pnl squad"></div>
        <div class="stakes"></div>
        <div class="pnl perks"></div>
      </div></div>`;
    const pick = (sel) => tac.querySelector(sel);
    this.t = {
      how: pick('.head .how'),
      title: pick('.head h1'),
      sub: pick('.head .sub'),
      clock: pick('.head .clock'),
      base: pick('canvas.base'),
      fog: pick('canvas.fog'),
      live: pick('canvas.live'),
      steps: pick('.steps'),
      squad: pick('.squad'),
      stakes: pick('.stakes'),
      perks: pick('.perks'),
    };
  }
  // World square drawn on the map: the play disc plus a rim. North (−z) is up, as on the compass.
  _mapXY(x, z, size) {
    const R = PLAY_RADIUS + 10;
    return [((x + R) / (2 * R)) * size, ((z + R) / (2 * R)) * size];
  }
  // The land drawn once per mission from its height field, water and trails.
  _tacMap() {
    const game = this.g,
      run = game.run,
      level = game.level,
      sig = run ? run.offer.seed + run.offer.zone : '';
    if (this.mapSig === sig) return;
    this.mapSig = sig;
    const canvas = this.t.base,
      ctx = canvas.getContext('2d'),
      size = canvas.width,
      R = PLAY_RADIUS + 10,
      img = ctx.createImageData(size, size),
      tint = MAP_TINT[level.zone] || MAP_TINT.woods,
      lo = hex(tint[0]),
      hi = hex(tint[1]),
      wet = hex(tint[2]),
      terrain = level.terrain,
      step = (2 * R) / size;
    let hMin = 1e9,
      hMax = -1e9;
    const hs = new Float32Array(size * size);
    for (let py = 0; py < size; py++) {
      for (let px = 0; px < size; px++) {
        const h = level.heightAt(-R + (px + 0.5) * step, -R + (py + 0.5) * step);
        hs[py * size + px] = h;
        if (h < hMin) hMin = h;
        if (h > hMax) hMax = h;
      }
    }
    const span = Math.max(1, hMax - hMin);
    for (let py = 0; py < size; py++) {
      for (let px = 0; px < size; px++) {
        const i = py * size + px,
          x = -R + (px + 0.5) * step,
          z = -R + (py + 0.5) * step,
          h = hs[i],
          k = (h - hMin) / span,
          // light from the north-west
          shade = clamp(1 + ((hs[i - 1] ?? h) - h + (hs[i - size] ?? h) - h) * -0.08, 0.7, 1.25),
          col = Math.floor((x + HALF) / TILE),
          row = Math.floor((z + HALF) / TILE),
          water = terrain && terrain.water && col >= 0 && row >= 0 && col < GRID && row < GRID && terrain.water[row * GRID + col],
          outside = Math.hypot(x, z) > PLAY_RADIUS ? 0.55 : 1;
        let r, g, b;
        if (water) {
          [r, g, b] = wet;
        } else {
          r = (lo[0] + (hi[0] - lo[0]) * k) * shade;
          g = (lo[1] + (hi[1] - lo[1]) * k) * shade;
          b = (lo[2] + (hi[2] - lo[2]) * k) * shade;
        }
        img.data[i * 4] = r * outside;
        img.data[i * 4 + 1] = g * outside;
        img.data[i * 4 + 2] = b * outside;
        img.data[i * 4 + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    // Trails: dashed cream.
    ctx.save();
    ctx.strokeStyle = 'rgba(207,195,160,.55)';
    ctx.lineCap = 'round';
    ctx.setLineDash([2, 6]);
    ctx.lineWidth = 2;
    for (const path of level.paths || []) {
      const [x0, y0] = this._mapXY(path[0], path[1], size),
        [x1, y1] = this._mapXY(path[2], path[3], size);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }
    ctx.restore();
    this.v.fogSig = null;
  }
  // Fog of war: 48 × 48 cells over the map, opened 34 m around the player (four times a second).
  _explore(dt) {
    if (!this.fog) {
      this.fog = new Uint8Array(48 * 48);
      this.fogT = 0;
      this.fogN = 0;
    }
    this.fogT -= dt;
    if (this.fogT > 0) return;
    this.fogT = 0.25;
    const player = this.g.player,
      R = PLAY_RADIUS + 10,
      cell = (2 * R) / 48,
      reach = 34,
      cx = (player.pos.x + R) / cell,
      cz = (player.pos.z + R) / cell,
      rc = Math.ceil(reach / cell);
    for (let j = Math.max(0, Math.floor(cz - rc)); j <= Math.min(47, Math.ceil(cz + rc)); j++) {
      for (let i = Math.max(0, Math.floor(cx - rc)); i <= Math.min(47, Math.ceil(cx + rc)); i++) {
        const idx = j * 48 + i;
        if (this.fog[idx]) continue;
        if (Math.hypot(i + 0.5 - cx, j + 0.5 - cz) * cell <= reach) {
          this.fog[idx] = 1;
          this.fogN++;
        }
      }
    }
  }
  _seen(x, z) {
    if (!this.fog) return false;
    const R = PLAY_RADIUS + 10,
      i = Math.floor(((x + R) / (2 * R)) * 48),
      j = Math.floor(((z + R) / (2 * R)) * 48);
    return i >= 0 && j >= 0 && i < 48 && j < 48 && !!this.fog[j * 48 + i];
  }
  _tacFrame(dt) {
    const game = this.g,
      run = game.run;
    if (!run) return;
    this._tacMap();
    // Fog canvas: redrawn when a cell opens.
    this._set('fogSig', this.fogN, () => {
      const ctx = this.t.fog.getContext('2d'),
        img = ctx.createImageData(48, 48);
      for (let i = 0; i < 48 * 48; i++) {
        img.data[i * 4] = 14;
        img.data[i * 4 + 1] = 9;
        img.data[i * 4 + 2] = 5;
        img.data[i * 4 + 3] = this.fog && this.fog[i] ? 0 : 218;
      }
      ctx.putImageData(img, 0, 0);
    });
    this._tacLive();
    // Text panels: four times a second is plenty.
    this.tacT -= dt;
    if (this.tacT > 0) return;
    this.tacT = 0.25;
    this._tacText(run);
  }
  _tacLive() {
    const game = this.g,
      player = game.player,
      level = game.level,
      canvas = this.t.live,
      ctx = canvas.getContext('2d'),
      size = canvas.width,
      at = (x, z) => this._mapXY(x, z, size);
    ctx.clearRect(0, 0, size, size);
    ctx.font = '700 15px Geologica, "Trebuchet MS", sans-serif';
    ctx.textBaseline = 'middle';
    const label = (text, x, y, color) => {
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(14,9,5,.9)';
      ctx.strokeText(text, x, y);
      ctx.fillStyle = color;
      ctx.fillText(text, x, y);
    };
    // Typed sites, once seen.
    for (const site of level.sites || []) {
      if (!this._seen(site.x, site.z)) continue;
      const [x, y] = at(site.x, site.z),
        goal = (level.goals || []).includes(site);
      if (goal) continue;
      ctx.fillStyle = site.kind === 'drop' ? '#343c6d' : '#c9d2ff';
      if (site.kind === 'drop') {
        ctx.fillRect(x - 11, y - 11, 22, 22);
        ctx.strokeStyle = '#fffbe8';
        ctx.lineWidth = 2;
        ctx.strokeRect(x - 11, y - 11, 22, 22);
      } else if (site.kind === 'shrine') {
        ctx.beginPath();
        ctx.arc(x, y, 7, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(x - 7, y - 7, 14, 14);
      }
      label(SITE_LABEL[site.kind] || site.kind, x + 16, y, site.kind === 'drop' ? '#fffbe8' : '#c9d2ff');
    }
    // Objective diamonds with metres (always shown: the job tells you where to go).
    for (const mark of game.marks()) {
      if (mark.kind !== 'goal') continue;
      const [x, y] = at(mark.x, mark.z),
        dist = Math.round(Math.hypot(mark.x - player.pos.x, mark.z - player.pos.z));
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#f2a93b';
      ctx.strokeStyle = '#0e0905';
      ctx.lineWidth = 3;
      ctx.strokeRect(-10, -10, 20, 20);
      ctx.fillRect(-10, -10, 20, 20);
      ctx.restore();
      label(`${mark.label || 'Objective'} \xB7 ${dist} m`, x + 18, y, '#f2a93b');
    }
    // Beasts on your trail (alerted) in ground you have seen.
    ctx.fillStyle = 'rgba(255,86,54,.85)';
    for (const mob of game.mobs.list) {
      if (!mob.alive || mob.state === 'idle' || !this._seen(mob.x, mob.z)) continue;
      const [x, y] = at(mob.x, mob.z),
        r = mob.def.boss ? 9 : mob.def.elite || mob.alpha ? 7 : 5;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // Heroes: green, red when down.
    for (const hero of this.heroes) {
      const mate = hero.mate;
      if (!mate) continue;
      const [x, y] = at(mate.pos.x, mate.pos.z);
      ctx.beginPath();
      ctx.arc(x, y, 7, 0, Math.PI * 2);
      ctx.fillStyle = hero.down ? '#ff5636' : '#a9c23f';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#0e0905';
      ctx.stroke();
      if (hero.down) label(`${hero.name} \xB7 down`, x + 14, y, '#ff8a6e');
    }
    // You: an arrow along your heading.
    const [px, py] = at(player.pos.x, player.pos.z);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate((this.heading || 0) * DEG);
    ctx.beginPath();
    ctx.moveTo(0, -18);
    ctx.lineTo(12, 12);
    ctx.lineTo(0, 6);
    ctx.lineTo(-12, 12);
    ctx.closePath();
    ctx.fillStyle = '#fffbe8';
    ctx.strokeStyle = '#0e0905';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fill();
    ctx.restore();
  }
  _tacText(run) {
    const game = this.g,
      player = game.player,
      t = this.t,
      steps = run.steps || [],
      index = run.stepIndex != null ? run.stepIndex : run.step,
      label = steps[index] || '',
      fighting = game.mobs.list.some(
        (mob) => mob.alive && mob.state !== 'idle' && (mob.x - player.pos.x) ** 2 + (mob.z - player.pos.z) ** 2 < 1600,
      ),
      title = label === 'Hold out' ? 'Holding out!' : label === 'Board the wagon' ? 'Get to the wagon!' : fighting ? 'Fighting!' : 'On the trail',
      zone = ZONES[run.offer.zone],
      camp = run.camp,
      sub = camp
        ? `${camp.name} \xB7 ${zone.name} \xB7 Level ${camp.level}`
        : `${JOBS[run.offer.type] ? JOBS[run.offer.type].name : 'Expedition'} \xB7 ${zone.name} \xB7 threat ${run.threat}`;
    this._txt(t.how, this.tacHeld ? 'held \xB7 the fight goes on' : 'open \xB7 the fight goes on');
    this._txt(t.title, title);
    this._txt(t.sub, sub);
    this._txt(t.clock, fmtClock(run.time));
    // Steps: done struck through, current amber, next dimmed.
    const nearest = this._nearestGoal();
    const stepRows = steps
      .map((text, i) => {
        const state = i < index ? 'done' : i === index ? 'cur' : 'next';
        let note = '';
        if (state === 'done' && this.stepTimes[i + 1] != null) note = fmtClock(this.stepTimes[i + 1]);
        if (state === 'cur') note = text === 'Hold out' ? `${Math.ceil(run.holdT)} s` : nearest ? `${Math.round(nearest.d)} m` : '';
        const shown = state === 'cur' && run.stepText && text !== 'Hold out' ? run.stepText : text;
        return `<div class="step ${state}"><i></i><b>${escapeHtml(shown)}</b><small>${note}</small></div>`;
      })
      .join('');
    this._html(t.steps, `<span class="cap">Steps</span>${stepRows}`);
    // Squad and what the troops have left.
    const heroRows = this.heroes
      .map((hero) => {
        const mate = hero.mate,
          level = mate && mate.chainer ? mate.chainer.lvl : null,
          cls = CLASS_NAME[hero.cls] || hero.role || '',
          frac = hero.down ? 0 : clamp(hero.hp / hero.maxHp, 0, 1),
          portrait = mate && mate.chainer ? game.portrait(mate.chainer) : '',
          state = hero.down
            ? `Down${hero.bleed > 0 ? ' \xB7 ' + Math.ceil(hero.bleed) + ' s' : ''}`
            : mate && mate.target
              ? 'Fighting'
              : game.squad.order === 'hold'
                ? 'Holding'
                : 'Following';
        return `<div class="hero${hero.down ? ' down' : ''}">${portrait ? `<img src="${portrait}" alt="">` : '<span class="ph"></span>'}<span class="nm"><b>${escapeHtml(hero.name)}</b><small>${escapeHtml(cls)}${level ? ' \xB7 Lv ' + level : ''}</small></span><div class="hbar"><i style="width:${Math.round(frac * 100)}%"></i></div><span class="state">${state}</span></div>`;
      })
      .join('');
    const sup = run.supports,
      troops = run.troops || {},
      troopCell = (type, line) =>
        `<div class="troop"><img src="${iconUrl(SUPPORT_ICON[type === 'inf' ? 'stand' : type === 'arc' ? 'volley' : 'haul'])}" alt=""><span><b>${troops[type] ? troops[type] + ' ' : ''}${TROOP_NAME[type]}</b><small>${line}</small></span></div>`,
      troopRows = sup
        ? [
            sup.stand ? troopCell('inf', `${sup.stand.left} of ${sup.stand.total} stand${heldWord(sup.stand.total)} left`) : '',
            sup.volley
              ? troopCell('arc', sup.volley.called ? 'Volley called' : sup.volley.left > 0 ? `Volley ready \xB7 ${KEY_LABELS.ping || 'Z'}` : 'Volley spent')
              : '',
            sup.haul ? troopCell('cav', `Carrying ${Math.round(sup.haul.carried)} of ${Math.round(sup.haul.cap)}`) : '',
          ].join('')
        : '';
    this._html(
      t.squad,
      `<span class="cap">Squad</span>${heroRows || '<span class="dim" style="font-size:14px;font-weight:700">Alone: more scrap and experience</span>'}` +
        (troopRows ? `<div class="rule"></div><div class="troops">${troopRows}</div>` : ''),
    );
    // Stakes: wounded against the forecast; loot against the haul cap; Relics on a win.
    const wounded = run.wounded,
      byType = wounded && wounded.byType ? wounded.byType : {},
      kinds = ['inf', 'arc', 'cav'].filter((type) => byType[type] > 0).map((type) => `${byType[type]} ${TROOP_NAME[type]}`),
      cap = sup && sup.haul ? Math.round(sup.haul.cap) : 0,
      relics = run.relics != null ? run.relics : camp && camp.relics != null ? camp.relics : null;
    this._html(
      t.stakes,
      (wounded
        ? `<div class="pnl"><span class="cap" style="color:var(--wound-text)">Wounded so far</span><div class="big"><b>${wounded.count | 0}</b><span>${kinds.join(', ') || 'none yet'}</span></div><p>${wounded.forecast != null ? `Forecast about ${Math.round(wounded.forecast)}. ` : ''}A stand used, a hero left down or beasts at the wagon add more.</p></div>`
        : '') +
      `<div class="pnl"><span class="cap">Carried</span><div class="srow"><img src="${iconUrl('pk_scrap')}" alt=""><b>${run.scrap | 0}</b><small>${cap ? `scrap of ${cap}` : 'scrap'}</small></div>${run.shard ? `<div class="srow"><img src="${iconUrl('pk_shard')}" alt=""><b>${run.shard}</b><small>shard${heldWord(run.shard)}</small></div>` : ''}${relics != null ? `<div class="srow"><img src="${iconUrl('item_trophy')}" alt=""><b>+${relics}</b><small>Relics on a win</small></div>` : ''}</div>`,
    );
    // Field perks with names and stacks.
    const perks = Object.entries(run.perks || {})
      .filter(([id]) => PERKS[id])
      .map(([id, stacks]) => `<span class="pk">${escapeHtml(PERKS[id].name)}${stacks > 1 ? ` <em>\xD7${stacks}</em>` : ''} <small>${escapeHtml(PERKS[id].text || '')}</small></span>`)
      .join('');
    this._html(
      t.perks,
      `<span class="cap">Field perks \xB7 Rank ${run.level}</span><div class="list">${perks || '<span class="dim" style="font-size:14px;font-weight:700">None yet: kills raise your Rank</span>'}</div>`,
    );
  }
  // DOM writes only on change: the Tab text panels are rebuilt as strings, but written only when they differ.
  _html(el, html) {
    if (el._html === html) return;
    el._html = html;
    el.innerHTML = html;
  }
  _txt(el, text) {
    if (el._txt === text) return;
    el._txt = text;
    el.textContent = text;
  }
  // The Tab map is drawn at mission start (game.js, behind the travel screen) so the first Tab press does not hitch.
  prepMap() {
    if (!this.g.run) return;
    if (!this.tacBuilt) this._tacBuild();
    this._tacMap();
  }
}
var hex = (color) => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
export { iconImg, keyCap, escapeHtml, Hud };
