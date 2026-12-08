import { weaponStats } from './arsenal.js';
import { iconImg, keyCap, escapeHtml } from './hud.js';
import { iconUrl } from '../core/assets.js';
import { clamp } from '../core/util.js';
import {
  ZONES,
  JOBS,
  WEAPON_ORDER,
  WEAPONS,
  WEAPON_UPGRADE,
  SUPPLIES,
  FORGE_UPGRADES,
  FAIL_KEEP,
  PERKS,
  CAMPS,
  MAP_OUTPOST,
  MAP_LANDS,
  ZONE_ORDER,
  ODDS,
  RARITY,
  HERO_CLASSES,
  HEROES,
  HERO_ORDER,
  TROOPS,
  TROOP_ORDER,
  MUSTER,
  SUPPORTS,
  HOSPITAL,
  POOL,
  MOBS,
  WOUNDS,
  tierK,
} from './config.js';
import { campDef } from './meta.js';

/*
  The menus, in the "Field paper" style of the design (menus.css): cream paper in a dark bark frame, 2 px ink
  borders, hard shadows, corners of 8 px at most, sticker icons. Full screens (world map, squad formation, hero hall,
  result, gunsmith) are laid out on a 1600 x 900 canvas zoomed to the window; the small sheets stay centred.
  Mouse: every control is a button. Keyboard: Esc closes or goes back, Enter confirms, numbers where they help.
*/
var LOGICAL = [1600, 900];
var FULL = new Set(['map', 'squad', 'heroes', 'result', 'gunsmith', 'hospital', 'pool', 'muster', 'forge', 'supply']);
var icon = (name, cls = 'm-ic') => iconImg(name, cls);
var num = (n) => Math.round(n).toLocaleString('en-US');
// City's time format: "45s", "3m 20s".
var fmtTime = (secs) => {
  secs = Math.max(0, Math.ceil(secs));
  return secs < 60 ? `${secs}s` : `${Math.floor(secs / 60)}m${secs % 60 ? ' ' + (secs % 60) + 's' : ''}`;
};
var fmtClock = (secs) => `${Math.floor(secs / 60)}:${String(Math.floor(secs % 60)).padStart(2, '0')}`;
var plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
// The Reward Pool's numbers in one format each: mETH to three decimals, a share to one ("1.5%").
var meth = (eth) => `${(eth * 1000).toFixed(3)} mETH`;
var pct = (share) => `${(share * 100).toFixed(1)}%`;
// A troop's flavour line with the carry of the current tier filled in.
var troopFp = (type, tier) => TROOPS[type].fp.replace('{carry}', Math.round(TROOPS[type].carry * tierK(tier)));
var troopWord = (type, n) => (type === 'arc' ? (n === 1 ? 'Archer' : 'Archers') : TROOPS[type].name);
var canAfford = (cost, wallet) => Object.keys(cost || {}).every((kind) => (wallet[kind] || 0) >= cost[kind]);
var payHtml = (cost, wallet) => {
  const kinds = Object.keys(cost || {}).filter((kind) => cost[kind] > 0);
  return kinds.length
    ? `<span class="m-pay">${kinds.map((kind) => `<span class="${wallet && (wallet[kind] || 0) < cost[kind] ? 'no' : ''}">${icon(kind === 'scrap' ? 'pk_scrap' : 'pk_shard')}${cost[kind]}</span>`).join('')}</span>`
    : '<span class="m-pay"><span>Free</span></span>';
};
var shortfall = (cost, wallet) =>
  Object.keys(cost || {})
    .filter((kind) => (wallet[kind] || 0) < cost[kind])
    .map((kind) => `${Math.ceil(cost[kind] - (wallet[kind] || 0))} ${kind === 'scrap' ? 'scrap' : cost[kind] - (wallet[kind] || 0) === 1 ? 'shard' : 'shards'}`)
    .join(', ');
var beastIcon = (kind) => (kind === 'nest' ? 'res_crystal' : 'fmob_' + kind);
var beastName = (kind) => (kind === 'nest' ? 'Shard nest' : (MOBS[kind] && MOBS[kind].name) || kind);
var oddsTag = (odds) => `<span class="m-odds" style="--odds:${odds.color}">${escapeHtml(odds.say.split(':')[0])}</span>`;
var escBtn = (label = 'Close', act = 'close') =>
  `<button class="m-esc" data-act="${act}" aria-label="${label}"><b>Esc</b> ${label}</button>`;
// One tip per trip, from the beasts of the camp.
var BEAST_TIPS = {
  wolf: 'Wolves come in packs: back up and keep them in front of you.',
  boar: 'A boar telegraphs its charge: dash sideways when it lowers its head.',
  quill: 'Quillbacks shoot from range: close in behind cover.',
  bear: 'Bears shrug off body shots: aim for the head.',
  tusker: 'The Tusker’s sores glow when its armour breaks: hit them.',
  crab: 'Bog crabs swarm low: a shotgun or a jar grenade clears them.',
  newt: 'Fire newts spit from the reeds: keep moving.',
  toad: 'Marsh toads lob from far away: watch the sky.',
  croc: 'Crocs lunge from the water: fight them on dry ground.',
  snapper: 'The Snapper is armoured: break the plates, then hit the sores.',
  shardling: 'Shardlings explode: shoot them before they reach you.',
  shard_wolf: 'Blight wolves blink in close: listen for the shriek.',
  shard_toad: 'Mortar toads arc their shots: step out of the marked circle.',
  shard_bear: 'Blight bears are elites: save a jar grenade for them.',
  spire: 'Shard spires stand still and shoot: break them from cover.',
  golem: 'The Shard Golem has phases: hit the glowing crystal each time.',
  nest: 'Nests keep breeding until they break: go for the nests first.',
};
class Panels {
  constructor(game) {
    this.g = game;
    this.host = document.createElement('div');
    this.host.id = 'f-panel';
    this.host.className = 'hide';
    document.getElementById('ui').appendChild(this.host);
    this.marchEl = document.createElement('div');
    this.marchEl.id = 'march';
    this.marchEl.className = 'hide';
    document.getElementById('ui').appendChild(this.marchEl);
    this.lock = document.createElement('div');
    this.lock.id = 'f-lock';
    this.lock.className = 'hide';
    document.getElementById('ui').appendChild(this.lock);
    this.lock.addEventListener('click', () => {
      if (!this.open) {
        this.g.input.lock();
      }
    });
    this.open = null;
    this.arg = null;
    this.onPick = null;
    // banners and toasts held while a full-screen panel covers the HUD, played when it closes
    this._held = [];
    // per-screen state
    this.sel = null;
    this.pick = null;
    this.gunSel = 'revolver';
    this.tunePick = null;
    this.host.addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-act]');
      if (!btn) return;
      if (btn.disabled || btn.classList.contains('off')) {
        // a blocked button says why and ticks
        this.g.sfx.play('error');
        if (btn.dataset.why) this.g.hud.toast(btn.dataset.why, 'warn');
        return;
      }
      this.act(btn.dataset.act, btn.dataset.arg, btn);
    });
    this.host.addEventListener('input', (ev) => {
      const field = ev.target;
      if (field.dataset && field.dataset.set) {
        this.g.setting(field.dataset.set, +field.value, true);
        const readout = field.nextElementSibling;
        if (readout && readout.tagName === 'B') {
          readout.textContent = field.dataset.set === 'fov' ? Math.round(field.value) : (+field.value).toFixed(2);
        }
      }
      if (field.dataset && field.dataset.troop) {
        this.pick.troops[field.dataset.troop] = +field.value;
        this._squadLive();
      }
    });
    window.addEventListener('resize', () => this._zoom());
  }
  _zoom() {
    const z = clamp(Math.min(window.innerWidth / LOGICAL[0], window.innerHeight / LOGICAL[1]), 0.5, 2);
    this.host.style.setProperty('--mz', z.toFixed(4));
    this.marchEl.style.setProperty('--mz', z.toFixed(4));
  }
  show(panel, arg = null) {
    const opening = this.open !== panel;
    this.open = panel;
    this.arg = arg;
    if (opening) this._enter(panel, arg);
    // the screen rises in once when it opens, not on every redraw
    this._rise = opening;
    this.host.classList.remove('hide');
    this.host.classList.toggle('mx', FULL.has(panel));
    this._zoom();
    this.render();
    this.g.onPanel(true);
  }
  // Fresh state when a screen opens.
  _enter(panel, arg) {
    const game = this.g,
      meta = game.meta;
    if (panel === 'map') {
      this.sel = arg || game.camp || (meta.nextCamp() && meta.nextCamp().id) || CAMPS[0].id;
    } else if (panel === 'squad') {
      this.sel = arg;
      this.pick = meta.defaultPick();
    } else if (panel === 'gunsmith') {
      this.tunePick = null;
    } else if (panel === 'result') {
      this._counted = false;
      this._resultAt = performance.now();
    }
  }
  close(relock = true) {
    if (this.open) {
      this.open = null;
      this.onPick = null;
      this.host.classList.add('hide');
      this.host.classList.remove('mx');
      this.host.innerHTML = '';
      this.g.onPanel(false, relock);
      const held = this._held.splice(0);
      for (const fn of held) fn();
    }
  }
  // A banner or toast for the HUD: at once, or when the full-screen panel that hides the HUD closes.
  later(fn) {
    if (this.open && FULL.has(this.open)) this._held.push(fn);
    else fn();
  }
  lockCard(show, first = false) {
    this.lock.classList.toggle('hide', !show);
    if (!show || this._lockHtml === first) return;
    this._lockHtml = first;
    this.lock.innerHTML = `<div class="card"><h2>${first ? 'Chainers Expedition' : 'Paused'}</h2><p>${first ? 'Click to take the mouse and play' : 'Click to take the mouse and play on'}</p><div class="f-keys">
      <span><span class="f-key">W</span><span class="f-key">A</span><span class="f-key">S</span><span class="f-key">D</span> Move</span><span><span class="f-key">Mouse</span> Look \xB7 fire \xB7 aim</span>
      <span>${keyCap('sprint')} Sprint</span><span>${keyCap('jump')} Jump</span><span>${keyCap('crouch')} Crouch \xB7 slide when sprinting</span><span>${keyCap('dash')} Dash</span>
      <span>${keyCap('reload')} Reload</span><span><span class="f-key">1</span><span class="f-key">2</span><span class="f-key">3</span> Guns</span><span>${keyCap('melee')} Rifle butt</span><span>${keyCap('grenade')} Jar grenade</span>
      <span>${keyCap('heal')} Medkit</span><span>${keyCap('use')} Use</span><span>${keyCap('order')} Squad: follow / hold</span><span><span class="f-key">Z</span> Call the volley</span><span><span class="f-key">Esc</span> Menu</span></div></div>`;
  }
  render() {
    const draw = this['_' + this.open];
    // keep the scroll of a list when a screen redraws itself (the hospital and the pool tick every second)
    const scroller = this.host.querySelector('.m-scroll'),
      top = scroller ? scroller.scrollTop : 0;
    this.host.innerHTML = draw ? draw.call(this, this.arg) : '';
    const again = this.host.querySelector('.m-scroll');
    if (again) again.scrollTop = top;
    if (this._rise) {
      this._rise = false;
      const first = this.host.firstElementChild;
      if (first) first.classList.add('rise');
    }
    if (this.open === 'result' && !this._counted) {
      this._counted = true;
      this._countUp();
    }
  }
  // Keyboard on an open screen. Returns true when the key was used.
  key(ev) {
    const open = this.open,
      code = ev.code;
    if (open === 'perk' || open === 'pause') return false;
    // The result card ignores keys for a moment: an Enter/Space meant to skip the march, landing just as the march
    // ends on its own, must not close the card unseen.
    if (open === 'result' && performance.now() - this._resultAt < 900) return true;
    if (code === 'Escape') {
      if (open === 'squad') this.act('back-map');
      else if (open === 'result') this.act('res-home');
      else if (open === 'payout') this.act('payout-ok');
      else this.act('close');
      return true;
    }
    if (open === 'map') {
      const walk = CAMPS.filter((camp) => this.g.meta.campState(camp.id).state !== 'locked'),
        at = walk.findIndex((camp) => camp.id === this.sel);
      if (code === 'ArrowRight' || code === 'ArrowDown' || (code === 'Tab' && !ev.shiftKey)) {
        this.act('map-sel', walk[(at + 1) % walk.length].id);
        return true;
      }
      if (code === 'ArrowLeft' || code === 'ArrowUp' || (code === 'Tab' && ev.shiftKey)) {
        this.act('map-sel', walk[(at - 1 + walk.length) % walk.length].id);
        return true;
      }
      const digit = /^Digit([1-8])$/.exec(code);
      if (digit) {
        const camp = CAMPS.find((entry) => entry.kind === 'camp' && entry.lvl === +digit[1]);
        if (camp) this.act('map-sel', camp.id);
        return true;
      }
      if (code === 'Enter') {
        this.act('attack');
        return true;
      }
    }
    if (open === 'squad') {
      if (code === 'Enter') {
        this.act('go');
        return true;
      }
      if (code === 'KeyB') {
        this.act('sq-best');
        return true;
      }
    }
    if (open === 'result' && code === 'Enter') {
      this.act('res-home');
      return true;
    }
    if (open === 'payout' && code === 'Enter') {
      this.act('payout-ok');
      return true;
    }
    if (open === 'hospital' && code === 'Enter') {
      this.act('treat-all');
      return true;
    }
    if (open === 'pool' && code === 'Enter') {
      this.act('pool-in');
      return true;
    }
    if (open === 'heroes') {
      const digit = /^Digit([1-6])$/.exec(code);
      if (digit && HERO_ORDER[+digit[1] - 1]) {
        this.act('hero-up', HERO_ORDER[+digit[1] - 1]);
        return true;
      }
    }
    if (open === 'muster') {
      const digit = /^Digit([1-3])$/.exec(code);
      if (digit) {
        this.act('recruit', `${TROOP_ORDER[+digit[1] - 1]}:5`);
        return true;
      }
    }
    if (open === 'forge') {
      const digit = /^Digit([1-9])$/.exec(code),
        keys = Object.keys(FORGE_UPGRADES);
      if (digit && keys[+digit[1] - 1]) {
        this.act('forge', keys[+digit[1] - 1]);
        return true;
      }
    }
    if (open === 'supply') {
      const digit = /^Digit([1-2])$/.exec(code);
      if (digit) {
        this.act('supply', ['medkit', 'nade'][+digit[1] - 1]);
        return true;
      }
      if (code === 'Enter') {
        this.act('supply-fill');
        return true;
      }
    }
    if (open === 'gunsmith') {
      const at = WEAPON_ORDER.indexOf(this.gunSel);
      if (code === 'ArrowDown' || code === 'ArrowUp') {
        this.act('gun-sel', WEAPON_ORDER[(at + (code === 'ArrowDown' ? 1 : WEAPON_ORDER.length - 1)) % WEAPON_ORDER.length]);
        return true;
      }
      if (code === 'Enter') {
        this.act('gun-act', this.gunSel);
        return true;
      }
      if (code === 'Digit2' || code === 'Digit3') {
        this.act('hand', `${this.gunSel}:${code === 'Digit2' ? 1 : 2}`);
        return true;
      }
    }
    return false;
  }
  act(action, arg, btn) {
    const game = this.g,
      meta = game.meta,
      settle = (result, sound = 'buy') => {
        if (result && result.ok === false) {
          game.sfx.play('error');
          if (result.why) {
            game.hud.toast(result.why, 'warn');
          }
        } else {
          game.sfx.play(sound);
          meta.save();
        }
        this.render();
        game.afterMeta();
        return result;
      };
    switch (action) {
      case 'close':
        game.sfx.play('close');
        this.close();
        break;
      // ---- world map and squad ----
      case 'map-sel':
        if (this.sel !== arg) game.sfx.play('click');
        this.sel = arg;
        this.render();
        break;
      case 'attack': {
        const state = meta.campState(this.sel);
        if (state.state !== 'ready') {
          game.sfx.play('error');
          game.hud.toast(state.why, 'warn');
          break;
        }
        game.sfx.play('select');
        game.pickOffer(this.sel);
        this.show('squad', this.sel);
        break;
      }
      case 'back-map':
        game.sfx.play('close');
        this.show('map', this.sel);
        break;
      // a station straight from another screen (the squad sheet's warning, the tutorial's next step)
      case 'goto':
        if (!meta.unlocked(arg)) break;
        game.sfx.play('open');
        this.show(arg);
        break;
      case 'sq-hero': {
        const id = arg,
          cls = HEROES[id].cls;
        if (!meta.owned(id)) {
          game.sfx.play('error');
          game.hud.toast(`${HEROES[id].name}: ${meta.s.frags[id] || 0} of ${RARITY[HEROES[id].rarity].frags} fragments`, 'warn');
          break;
        }
        // one of each class: a hero takes the slot of the class, a second click empties it
        this.pick.heroes[cls] = this.pick.heroes[cls] === id ? null : id;
        this._clampTroops();
        game.sfx.play('click');
        this.render();
        break;
      }
      case 'sq-best':
        this.pick = meta.bestPick();
        game.sfx.play('select');
        this.render();
        break;
      case 'sq-step': {
        const [type, delta] = arg.split(':');
        this.pick.troops[type] = clamp((this.pick.troops[type] || 0) + +delta, 0, this._troopMax(type));
        game.sfx.play('click', { vol: 0.5 });
        this.render();
        break;
      }
      case 'sq-max': {
        const max = this._troopMax(arg);
        this.pick.troops[arg] = this.pick.troops[arg] >= max ? 0 : max;
        game.sfx.play('click');
        this.render();
        break;
      }
      case 'go': {
        const plan = meta.plan(this.sel, this.pick);
        if (plan.why) {
          game.sfx.play('error');
          game.hud.toast(plan.why, 'warn');
          this.render();
          break;
        }
        meta.savePick({ heroes: { inf: this.pick.heroes.inf || '', arc: this.pick.heroes.arc || '', cav: this.pick.heroes.cav || '' } });
        this.close(false);
        game.depart(plan);
        break;
      }
      // ---- hero hall ----
      case 'hero-up':
        settle(meta.levelHero(arg), 'upgrade');
        break;
      case 'hero-star':
        settle(meta.starHero(arg), 'upgrade');
        break;
      // ---- muster post ----
      case 'recruit': {
        const [type, n] = arg.split(':');
        settle(meta.recruit(type, +n));
        break;
      }
      case 'muster-up':
        settle(meta.upgradeMuster(), 'upgrade');
        break;
      // ---- field hospital and pool ----
      // (the redraw inside settle may close the hospital step already, once nobody is left wounded: _tutStep)
      case 'treat': {
        const was = meta.s.tut;
        if (settle(meta.treat(+arg), 'heal').ok) this._tut('hospital', was === 'hospital');
        break;
      }
      case 'treat-all': {
        const was = meta.s.tut;
        if (settle(meta.treatAll(), 'heal').ok) this._tut('hospital', was === 'hospital');
        break;
      }
      case 'pool-in':
        if (settle(meta.contribute(), 'coin').ok) {
          game.sfx.play('coins_shower', { vol: 0.6 });
          this._tut('pool');
        }
        break;
      case 'payout-ok':
        meta.s.pool.paid = [];
        meta.save();
        game.sfx.play('close');
        this.close();
        break;
      // ---- result ----
      case 'res-home':
        game.sfx.play('click');
        this.close();
        game.afterResult();
        break;
      case 'res-hospital':
        game.sfx.play('open');
        game.afterResult();
        this.show('hospital');
        break;
      case 'res-map':
        game.sfx.play('open');
        game.afterResult();
        this.show('map');
        break;
      // ---- gunsmith (logic as before) ----
      case 'gun-sel':
        this.gunSel = arg;
        this.tunePick = null;
        game.sfx.play('click');
        this.render();
        break;
      case 'gun-tune':
        this.tunePick = arg;
        game.sfx.play('click');
        this.render();
        break;
      case 'gun-act': {
        const id = arg,
          level = meta.s.weapons[id] || 0;
        if (!level) {
          settle(meta.buyWeapon(id));
        } else if (level + 1 === WEAPON_UPGRADE.tuneAt) {
          if (!this.tunePick) {
            game.sfx.play('error');
            game.hud.toast('Pick one tuning first', 'warn');
          } else {
            settle(meta.upgradeWeapon(id, this.tunePick), 'upgrade');
            this.tunePick = null;
          }
        } else {
          settle(meta.upgradeWeapon(id), 'upgrade');
        }
        break;
      }
      case 'hand': {
        const [weaponId, slot] = arg.split(':'),
          held = meta.s.loadout[+slot] === weaponId;
        if (!meta.owns(weaponId) || WEAPONS[weaponId].slot !== 'main') {
          game.sfx.play('error');
          break;
        }
        settle(meta.equip(+slot, held ? null : weaponId), 'click');
        break;
      }
      case 'range':
        game.sfx.play('close');
        this.close();
        game.hud.toast('The range is through the east gap', 'good');
        break;
      // ---- quartermaster, forge, perks, pause ----
      case 'supply':
        settle(meta.buySupply(arg));
        break;
      // Enter at the quartermaster: medkits and grenades up to what you can carry, as the scrap allows
      case 'supply-fill': {
        let n = 0;
        for (const kind of ['medkit', 'nade']) {
          while (meta.buySupply(kind).ok) n++;
        }
        settle(n ? { ok: true } : { ok: false, why: this._supplyWhy() });
        break;
      }
      case 'forge':
        settle(meta.buyForge(arg), 'upgrade');
        break;
      case 'perk': {
        const onPick = this.onPick;
        this.close();
        if (onPick) {
          onPick(arg);
        }
        break;
      }
      case 'resume':
        game.sfx.play('close');
        this.close();
        break;
      case 'abandon':
        if (btn.dataset.sure) {
          this.close(false);
          if (game.run) {
            game.run.gaveUp = true;
            game.run.end(false);
          }
        } else {
          // the confirm step says what giving up costs: a defeat's wounded and the scrap left behind
          btn.dataset.sure = '1';
          btn.textContent = 'Give up: click again';
          const price = this.host.querySelector('#give-up-price');
          if (price) {
            price.textContent = this._giveUpPrice();
            price.classList.remove('hide');
          }
        }
        break;
      case 'toggle':
        game.setting(arg, !meta.s.settings[arg]);
        this.render();
        break;
      case 'wipe':
        if (btn.dataset.sure) {
          meta.wipe();
          location.reload();
        } else {
          btn.dataset.sure = '1';
          btn.textContent = 'Erase everything? Click again';
        }
        break;
      default:
        break;
    }
  }
  _tut(step, was = false) {
    const meta = this.g.meta;
    if (meta.tutDone(step) || was) {
      meta.save();
      const next = this.g._tutStep(),
        title = step === 'hospital' ? 'They will be back in the ranks' : 'Your Relics are in the pool',
        sub = next ? next.goal : 'Every round pays by share. Next: another camp';
      // the hospital and the pool cover the HUD: the banner plays when the panel closes (the panel shows the next
      // step itself, _tutNext); one held banner at a time, the latest
      this._held = this._held.filter((fn) => !fn.tut);
      const say = () => this.g.hud.banner(title, sub);
      say.tut = true;
      this.later(say);
      // the hospital shows the next step itself (_tutNext)
      if (this.open) this.render();
    }
  }
  // Inside the hospital (and the pool): the guided chain's next step, with a button straight to it.
  _tutNext() {
    const game = this.g,
      next = game._tutStep();
    if (!next || next.station === this.open) return '';
    const station = game.level && game.level.stations && game.level.stations[next.station],
      name = station ? station.label : next.station === 'pool' ? 'Reward Pool' : 'map table';
    return `<div class="m-next"><span class="m-cap">Next</span><b>${escapeHtml(next.goal)}</b><button class="m-btn amber" data-act="goto" data-arg="${next.station}">To the ${escapeHtml(name === 'Reward Pool' ? name : name.toLowerCase())}</button></div>`;
  }
  // What giving up costs, for the pause sheet's confirm step.
  _giveUpPrice() {
    const run = this.g.run;
    if (!run) return '';
    const wounded = run._woundCounts(WOUNDS.defeat).count,
      sent = run.plan ? run.plan.count : 0,
      lost = Math.round((run.scrap || 0) * (1 - FAIL_KEEP));
    return `Counts as a defeat: ${sent ? `${wounded} of ${plural(sent, 'troop', 'troops')} wounded` : 'no troops to wound'}, ${Math.round((1 - FAIL_KEEP) * 100)}% of the scrap found lost${lost ? ` (${lost})` : ''}, no Relics. Click again to give up.`;
  }

  // ---------------------------------------------------------------- shared pieces
  _wallet(kinds = ['err', 'xp', 'scrap', 'shard']) {
    const s = this.g.meta.s,
      item = { err: ['res_err', s.res.err, 'Relics'], xp: ['item_book', s.res.xp, 'Hero XP'], scrap: ['pk_scrap', s.scrap | 0, 'Scrap'], shard: ['pk_shard', s.shard, 'Shards'] };
    return `<div class="m-wallet">${kinds.map((k) => `<span>${icon(item[k][0])}<b>${num(item[k][1])}</b><small>${item[k][2]}</small></span>`).join('')}</div>`;
  }
  _head(cap, title, right = '', extra = '') {
    return `<header class="m-head"><div class="m-title"><span class="m-cap">${cap}</span><h1>${title}</h1></div>${extra}<div class="m-right">${right}</div></header>`;
  }
  _face(id) {
    const def = HEROES[id],
      url = this.g.portrait({ id: 'hero_' + id, name: def.name, look: def.look, rarity: 'epic' });
    return url || iconUrl('chainer_bust');
  }
  _duel(mine, theirs, h = 16) {
    const top = Math.max(mine, theirs, 1);
    return `<div class="m-duel"><span>Your squad</span><div class="m-bar ok" style="height:${h}px"><i style="width:${((mine / top) * 100).toFixed(1)}%"></i></div><b>${num(mine)}</b>
      <span>The camp</span><div class="m-bar foe" style="height:${h}px"><i style="width:${((theirs / top) * 100).toFixed(1)}%"></i></div><b>${num(theirs)}</b></div>`;
  }
  _stars(n) {
    return `<span class="m-stars">${[0, 1, 2, 3, 4].map((i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</span>`;
  }

  // ---------------------------------------------------------------- 05 world map
  _map() {
    const game = this.g,
      meta = game.meta,
      sel = this.sel,
      best = meta.bestPick(),
      // City's first expedition: an arrow bobs over the first camp until one has been attacked
      first = meta.s.runs === 0 && meta.nextCamp() ? meta.nextCamp().id : null,
      pins = CAMPS.map((camp) => {
        const state = meta.campState(camp.id),
          info = meta.campInfo(camp.id),
          odds = meta.plan(camp.id, best).odds,
          label = state.state === 'empty' ? `Back in ${plural(state.back, 'expedition', 'expeditions')}` : info.place;
        return `<button class="m-pin ${camp.kind} ${camp.id === first ? 'first' : ''}" data-state="${camp.id === sel ? 'selected' : state.state === 'ready' ? 'ready' : state.state === 'empty' ? 'cleared' : 'locked'}" data-act="map-sel" data-arg="${camp.id}" style="left:${camp.map[0]}%;top:${camp.map[1]}%;--odds:${odds.color}" title="${escapeHtml(info.name)}, level ${camp.lvl}">
          <span class="tile"><i class="strip"></i>${icon(info.icon, 'm-st')}<b class="m-lv">${camp.kind === 'lair' ? 'B' : camp.lvl}</b></span><span class="lbl">${escapeHtml(label)}</span></button>`;
      }).join(''),
      // trails: from the outpost to each camp of a land in order, the lair after its camp
      pt = (camp) => camp.map,
      trail = (a, b) => {
        const mx = (a[0] + b[0]) / 2 + (b[1] - a[1]) * 0.12,
          my = (a[1] + b[1]) / 2 - (b[0] - a[0]) * 0.12;
        return `<path d="M${a[0] * 10} ${a[1] * 7.5} Q ${mx * 10} ${my * 7.5}, ${b[0] * 10} ${b[1] * 7.5}"/>`;
      },
      trails = [];
    let from = MAP_OUTPOST;
    for (const camp of CAMPS.filter((entry) => entry.kind === 'camp')) {
      trails.push(trail(from, pt(camp)));
      from = pt(camp);
    }
    for (const lair of CAMPS.filter((entry) => entry.kind === 'lair')) trails.push(trail(pt(campDef(lair.after)), pt(lair)));
    const lands = ZONE_ORDER.map((zoneId) => {
      const [x0, x1] = MAP_LANDS[zoneId],
        open = meta.zoneOpen(zoneId);
      return `<div class="land ${zoneId} ${open ? '' : 'locked'}" style="left:${x0}%;width:${x1 - x0}%"><span class="name">${escapeHtml(ZONES[zoneId].name)}</span>${open ? '' : `<span class="why">Locked \xB7 ${escapeHtml(meta.zoneWhy(zoneId))}</span>`}</div>`;
    }).join('');
    return `<div class="m-screen map-screen">${this._head('Step 1 of 2 \xB7 pick a target at the map table', 'World map', this._wallet(['err', 'xp', 'scrap']) + escBtn('Close'))}
      <div class="m-body">
        <div class="map-sheet m-sheet">${lands}<svg class="trails" viewBox="0 0 1000 750" preserveAspectRatio="none">${trails.join('')}</svg>
          <div class="outpost" style="left:${MAP_OUTPOST[0]}%;top:${MAP_OUTPOST[1]}%">${icon('trail_lodge', 'm-st')}<span>Your outpost</span></div>
          ${pins}
          <div class="legend"><span class="m-cap">Pins</span><div><i style="background:${ODDS[0].color}"></i>Looks easy<i style="background:${ODDS[1].color}"></i>You should win</div><div><i style="background:${ODDS[2].color}"></i>Just short<i style="background:${ODDS[3].color}"></i>Far too strong</div><div>Grey: cleared, back after expeditions</div></div>
        </div>
        ${this._campPanel(sel, best)}
      </div></div>`;
  }
  _campPanel(id, best) {
    const meta = this.g.meta,
      info = meta.campInfo(id),
      camp = info.camp,
      job = JOBS[camp.type],
      state = meta.campState(id),
      plan = meta.plan(id, best),
      gift = meta.firstWinGift(),
      carry = Math.min(info.stash, plan.haulCap);
    const pack = info.pack
      .slice(0, 5)
      .map((p) => `<div class="beast"><span class="ico">${icon(beastIcon(p.kind), 'm-st')}<b>\xD7${p.n}</b></span><span>${escapeHtml(beastName(p.kind))}${p.leader ? ' \xB7 leader' : ''}</span></div>`)
      .join('');
    const foot =
      state.state === 'ready'
        ? `<div class="odds-line">${oddsTag(plan.odds)}<span>Your best squad at home: <b>${num(plan.power)}</b> against <b>${num(info.power)}</b>${plan.need ? ` \xB7 takes ${plan.need}+ troops` : ''}</span></div>
          <button class="m-btn red big" data-act="attack">Attack <span class="m-k">Enter</span></button>
          <div class="keys"><span class="m-k">←</span><span class="m-k">→</span> walk the pins \xB7 <span class="m-k">1</span>–<span class="m-k">8</span> a camp \xB7 <span class="m-k">Esc</span> close</div>`
        : `<div class="m-blocked">${escapeHtml(state.why)}</div>`;
    return `<aside class="camp-panel m-paper">
      <div class="cp-head"><span class="big-ico">${icon(info.icon, 'm-st')}</span><div><span class="m-cap ink">${escapeHtml(info.zone)} \xB7 ${camp.kind === 'lair' ? 'Boss lair' : 'Beast camp'}</span><h2>${escapeHtml(info.name)}</h2>
        <div class="m-row"><span class="m-chip navy">${camp.kind === 'lair' ? 'LAIR \xB7 ' : ''}LEVEL ${camp.lvl}</span><span>Combat power <b>${num(info.power)}</b></span></div></div></div>
      <div class="cp-sec"><span class="m-cap ink">The job</span><div class="job">${escapeHtml(job.verb)}</div><div class="steps">${job.steps.map(escapeHtml).join(' \xB7 ')}</div></div>
      <div class="cp-sec"><span class="m-cap ink">The pack</span><div class="pack">${pack}</div></div>
      <div class="cp-sec"><span class="m-cap ink">Possible rewards</span><div class="rewards">
        <div><span class="k olive">Guaranteed on a win</span><p>${icon('res_err')}<b>+${info.relics}</b> Relics</p><p>${icon('item_book')}<b>+${info.xp}</b> Hero XP</p>${info.shards ? `<p>${icon('pk_shard')}<b>+${info.shards}</b> Shards</p>` : ''}${gift ? `<p class="gift">${icon('item_shard')}<b>${escapeHtml(HEROES[gift.id].name)} joins</b></p><small>${gift.n} fragments, on your first win</small>` : ''}</div>
        <div><span class="k amber">Scrap</span><p>${icon('pk_scrap')}<b>${carry}</b> Scrap</p><small>The camp holds ${info.stash}: your best squad carries ${plan.haulCap}</small></div>
        <div><span class="k navy">Chance</span><p>${icon('item_shard')}<b>${Math.round(info.frag.chance * 100)}%</b></p><small>${plural(info.frag.n, 'hero fragment', 'hero fragments')}${camp.kind === 'lair' ? ' of a hero not yet with you' : camp.type === 'rescue' ? ': the freed Chainer brings them' : ' of a random hero'}</small></div>
      </div></div>
      <div class="cp-foot">${foot}</div></aside>`;
  }

  // ---------------------------------------------------------------- 06 squad formation
  _troopMax(type) {
    const meta = this.g.meta,
      cap = meta.cap(this.pick),
      others = TROOP_ORDER.filter((t) => t !== type).reduce((sum, t) => sum + (this.pick.troops[t] || 0), 0);
    return Math.max(0, Math.min(meta.s.troops[type], cap - others));
  }
  _clampTroops() {
    for (const type of TROOP_ORDER) this.pick.troops[type] = Math.min(this.pick.troops[type] || 0, this._troopMax(type));
  }
  _gives(type, n, plan) {
    // every 5 buy one support; the rest do nothing until 5 more join them, so say how many are over
    const per = SUPPORTS.per,
      over = n % per,
      rest = over ? ` \xB7 ${over} left over: ${per - over} more make ${Math.floor(n / per) ? 'another' : 'one'}` : '';
    if (type === 'inf') return `${n} Infantry = ${plural(Math.floor(n / per), 'stand', 'stands')}${rest}`;
    if (type === 'arc') return `${n} ${troopWord('arc', n)} = ${plural(Math.floor(n / per), 'volley', 'volleys')}${rest}`;
    return `${n} Cavalry = +${Math.round(n * TROOPS.cav.carry * (1 + 0.4 * (plan.tier - 1)))} scrap carried${plan.allCav ? ' \xB7 all riders: hold-out 40% shorter' : ''}`;
  }
  _squad() {
    const game = this.g,
      meta = game.meta,
      info = meta.campInfo(this.sel),
      job = JOBS[info.camp.type],
      pick = this.pick,
      plan = meta.plan(this.sel, pick),
      chosen = Object.keys(HERO_CLASSES).filter((cls) => pick.heroes[cls]).length;
    const slots = Object.keys(HERO_CLASSES)
      .map((cls) => {
        const id = pick.heroes[cls],
          klass = HERO_CLASSES[cls];
        if (!id) {
          const any = HERO_ORDER.some((h) => HEROES[h].cls === cls && meta.owned(h));
          return `<div class="m-slot empty" data-class="${cls}"><div class="m-bar">${icon(klass.icon)}<span>${klass.name} slot</span></div><div class="none">${any ? `Pick ${cls === 'arc' ? 'an' : 'an'} ${klass.name}` : `No ${klass.name} yet`}<small>${any ? 'from the heroes at home below' : escapeHtml(HEROES[HERO_ORDER.find((h) => HEROES[h].cls === cls && !meta.owned(h))]?.joins || '')}</small></div></div>`;
        }
        const h = meta.heroInfo(id);
        return `<button class="m-slot" data-class="${cls}" data-act="sq-hero" data-arg="${id}" title="Click to leave ${escapeHtml(h.def.name)} at home"><div class="m-bar">${icon(klass.icon)}<span>${klass.name} slot</span></div>
          <div class="m-face"><img src="${this._face(id)}" alt=""><span class="rar" style="background:${h.rarity.color}">${h.rarity.name}</span><span class="m-lv">Lv ${h.lvl}</span></div>
          <div class="txt"><div class="nm"><b>${escapeHtml(h.def.name)}</b>${this._stars(h.stars)}</div><span class="pw">Power <b>${h.power}</b> \xB7 +${Math.round(h.lead * 100)}% to ${klass.name}</span><span class="sk"><b>${escapeHtml(h.def.skill.name)}</b>: ${escapeHtml(h.def.skill.text)} \xB7 skill ${h.skill}</span></div></button>`;
      })
      .join('');
    const bench = HERO_ORDER.filter((id) => !Object.values(pick.heroes).includes(id))
      .map((id) => {
        const h = meta.heroInfo(id),
          cls = HERO_CLASSES[h.def.cls];
        return `<button class="hero ${h.owned ? '' : 'locked'}" data-act="sq-hero" data-arg="${id}"><img src="${this._face(id)}" alt=""><span><b>${escapeHtml(h.def.name)} <small style="color:${h.rarity.color === '#4d5a8c' ? '#c9d2ff' : h.rarity.color}">${h.rarity.name}</small></b><small>${cls.name} \xB7 ${h.owned ? `Lv ${h.lvl} \xB7 ${escapeHtml(h.def.skill.name)}` : h.def.camp ? escapeHtml(h.def.joins) : `locked \xB7 ${h.frags} of ${h.rarity.frags} fragments`}</small></span></button>`;
      })
      .join('');
    const anyTroops = TROOP_ORDER.some((type) => meta.s.troops[type] > 0);
    const rows = anyTroops
      ? TROOP_ORDER.map((type) => {
          const T = TROOPS[type],
            home = meta.s.troops[type],
            n = pick.troops[type] || 0,
            max = this._troopMax(type);
          return `<div class="troop-row" data-type="${type}"><span class="ico">${icon(T.icon, 'm-st')}</span>
            <div class="txt"><div class="nm"><b>${T.name}</b><span class="m-chip navy">TIER ${plan.tier}</span><span class="home">${home} at home</span></div><span>${escapeHtml(T.line)} ${escapeHtml(troopFp(type, plan.tier))}</span><b class="gives" id="sq-gives-${type}">${this._gives(type, n, plan)}</b></div>
            <div class="ctl"><div class="r"><button class="sq" data-act="sq-step" data-arg="${type}:-1" aria-label="One less">−</button><input type="range" min="0" max="${home}" value="${n}" data-troop="${type}" aria-label="${T.name} in the squad" ${home ? '' : 'disabled'}><button class="sq" data-act="sq-step" data-arg="${type}:1" aria-label="One more">+</button><b class="n" id="sq-n-${type}">${n}</b></div>
            <div class="r2"><span>0</span><button class="link" data-act="sq-max" data-arg="${type}" id="sq-max-${type}">${n >= max && max > 0 ? 'None' : 'Max'}</button><span id="sq-mx-${type}">${max}</span></div></div></div>`;
        }).join('')
      : '<div class="m-empty">No troops at home. Recruit some at the muster post.</div>';
    return `<div class="m-screen squad-screen">${this._head(
      'Step 2 of 2 \xB7 before the wagon leaves',
      'Squad formation',
      `<button class="m-esc" data-act="back-map"><b>Esc</b> Back to the map</button>`,
      `<div class="target-chip">${icon(info.icon, 'm-st')}<div><b>${escapeHtml(info.name)}</b><small>${escapeHtml(info.zone)} \xB7 Level ${info.level} \xB7 ${escapeHtml(job.verb)} \xB7 Combat power ${num(info.power)}</small></div></div>`,
    )}
      <div class="m-body">
        <section class="heroes-col"><div class="sec-h"><h2>Heroes</h2><span>One of each class \xB7 ${chosen} of 3</span><button class="m-btn ghost" data-act="sq-best">Best squad <span class="m-k">B</span></button></div>
          <div class="m-slots">${slots}</div>
          <div class="sec-h small"><span class="m-cap">At home</span><span>Click one to swap it into its class slot.</span></div>
          <div class="m-bench">${bench || '<span class="m-dim">Everyone you have is in the squad.</span>'}</div></section>
        <section class="troops-col m-paper"><div class="sec-h"><h2>Troops</h2><div class="cap" id="sq-cap">${this._capHtml(plan)}</div></div>
          <p class="hint">Higher hero levels and a bigger muster post raise the squad limit.${plan.need ? ` A level ${info.level} camp needs at least ${plan.need} troops.` : ''}</p>
          ${this._dueHtml()}<div class="rows">${rows}</div>
          <div class="duel-box" id="sq-duel">${this._duelHtml(plan)}</div>
          <div class="sq-foot" id="sq-foot">${this._squadFoot(plan)}</div></section>
      </div></div>`;
  }
  // Wounded that the end of this expedition will cost, with the way to the hospital (City warns the same way).
  _dueHtml() {
    const meta = this.g.meta,
      due = meta.s.wounded.filter((group) => group.left <= 1);
    if (!due.length || !meta.unlocked('hospital')) return '';
    const n = due.reduce((sum, group) => sum + group.n, 0),
      who = due.map((group) => `${group.n} wounded ${troopWord(group.type, group.n)}`).join(', ');
    return `<div class="m-due">${icon('clinic', 'm-st')}<div><b>${escapeHtml(who)} ${n === 1 ? 'is' : 'are'} lost when this expedition ends</b><small>Treat them first: the field hospital saves them.</small></div><button class="m-btn red" data-act="goto" data-arg="hospital">To the field hospital</button></div>`;
  }
  _capHtml(plan) {
    return `<b>${plan.count} of ${plan.cap}</b><div class="m-bar ink"><i style="width:${Math.min(100, (plan.count / Math.max(1, plan.cap)) * 100).toFixed(1)}%"></i></div>`;
  }
  _duelHtml(plan) {
    const odds = plan.odds;
    return `${this._duel(plan.power, plan.enemy, 18)}
      <div class="caption">Combat power ${num(plan.power)} against ${num(plan.enemy)} \xB7 <b style="color:${odds.id === 'lose' ? '#8e2010' : odds.id === 'easy' ? '#3f4a12' : odds.id === 'risky' ? '#c8321c' : '#8a520c'}">${escapeHtml(odds.say)}</b>${plan.count ? `, about ${plural(plan.about, 'wounded', 'wounded')}` : ''}</div>
      <div class="note">Power never changes how many bullets a beast takes. It sets who may ride out (heroes alone cannot take a camp far too strong for them, and harder camps need troops), the wounded and your supports. How you fight moves the wounded count: clean play pulls it to the floor.</div>`;
  }
  _squadFoot(plan) {
    const parts = [];
    if (plan.stands) parts.push(plural(plan.stands, 'stand', 'stands'));
    if (plan.volleys) parts.push(plural(plan.volleys, 'volley', 'volleys'));
    parts.push(`carries ${plan.haulCap} scrap`);
    return `<div class="m-sum"><b>${parts.join(' \xB7 ')}</b><small>${fmtTime(plan.leg)} each way \xB7 you ride out with them on the wagon</small></div>
      <div class="go"><button class="m-btn red big ${plan.why ? 'off' : ''}" data-act="go" ${plan.why ? `data-why="${escapeHtml(plan.why)}"` : ''}>Attack <span class="m-k">Enter</span></button>${plan.why ? `<span class="why">${escapeHtml(plan.why)}</span>` : ''}</div>`;
  }
  // Slider moves: update what depends on the counts without replacing the slider being dragged.
  _squadLive() {
    const meta = this.g.meta,
      plan = meta.plan(this.sel, this.pick),
      $ = (id) => this.host.querySelector('#' + id);
    if (!$('sq-cap')) return;
    for (const type of TROOP_ORDER) {
      const max = this._troopMax(type);
      if (this.pick.troops[type] > max) {
        this.pick.troops[type] = max;
        const input = this.host.querySelector(`input[data-troop="${type}"]`);
        if (input) input.value = max;
      }
      const n = this.pick.troops[type] || 0;
      if ($('sq-n-' + type)) $('sq-n-' + type).textContent = n;
      if ($('sq-gives-' + type)) $('sq-gives-' + type).textContent = this._gives(type, n, plan);
      if ($('sq-mx-' + type)) $('sq-mx-' + type).textContent = max;
      if ($('sq-max-' + type)) $('sq-max-' + type).textContent = n >= max && max > 0 ? 'None' : 'Max';
    }
    const fresh = meta.plan(this.sel, this.pick);
    $('sq-cap').innerHTML = this._capHtml(fresh);
    $('sq-duel').innerHTML = this._duelHtml(fresh);
    $('sq-foot').innerHTML = this._squadFoot(fresh);
  }

  // ---------------------------------------------------------------- 07 march overlay
  march(m) {
    const el = this.marchEl;
    if (!m) {
      el.classList.add('hide');
      el.innerHTML = '';
      this._marchKey = null;
      return;
    }
    el.classList.remove('hide');
    this._zoom();
    const left = Math.max(0, m.leg - m.t),
      progress = clamp(m.t / Math.max(0.1, m.leg), 0, 1),
      back = m.status === 'back',
      key = `${m.status}|${m.built}|${Math.ceil(left)}|${Math.round(progress * 60)}`;
    if (key === this._marchKey) return;
    this._marchKey = key;
    const info = m.info,
      plan = m.plan,
      meta = this.g.meta,
      // the route on the paper: outpost at the left, the camp at the right; the wagon rides the line
      along = back ? 1 - progress : progress,
      P = (t) => {
        const x0 = 110,
          y0 = 300,
          x1 = 1240,
          y1 = 110,
          cx = 600,
          cy = 40;
        return [(1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * cx + t * t * x1, (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * cy + t * t * y1];
      },
      // the route between two points of the curve (0 = outpost, 1 = camp)
      pathTo = (t0, t1) => {
        const pts = [];
        for (let i = 0; i <= 24; i++) pts.push(P(t0 + ((t1 - t0) * i) / 24).map((v) => v.toFixed(1)).join(' '));
        return 'M' + pts.join(' L');
      },
      wagon = P(along),
      statuses = [
        ['out', 'On the way', back ? 'done' : fmtClock(left)],
        ['fight', 'Fighting!', back ? (m.result && m.result.won ? 'won' : 'lost') : 'you, in first person'],
        ['back', 'Coming home', back ? fmtClock(left) : 'after the wagon'],
      ],
      cur = back ? 'back' : 'out',
      heroes = (plan ? plan.heroes : [])
        .map((id) => {
          const def = HEROES[id],
            rec = meta.hero(id);
          return `<div class="m-who"><span class="m-face"><img src="${this._face(id)}" alt="">${icon(HERO_CLASSES[def.cls].icon, 'cls')}</span><b>${escapeHtml(def.name)}</b><small>${HERO_CLASSES[def.cls].name} \xB7 Lv ${rec ? rec.lvl : 1}</small></div>`;
        })
        .join(''),
      troops = plan
        ? TROOP_ORDER.filter((type) => plan.troops[type])
            .map((type) => `<span class="tr">${icon(TROOPS[type].icon)}<b>${plan.troops[type]} ${troopWord(type, plan.troops[type])}</b></span>`)
            .join('')
        : '',
      result = m.result,
      outcome = result
        ? `${result.won ? 'Camp cleared!' : 'Beaten back'} \xB7 ${result.bank.woundedN ? `${plural(result.bank.woundedN, 'wounded', 'wounded')} on the wagon` : 'nobody wounded'}`
        : '',
      tipKind = info ? (info.pack.find((p) => BEAST_TIPS[p.kind] && p.kind !== 'nest') || info.pack[0]) : null,
      tip = back ? (result && result.bank.woundedN ? 'Wounded troops are lost when two more expeditions end: the field hospital saves them.' : 'Hero XP buys hero levels at the hero hall.') : (tipKind && BEAST_TIPS[tipKind.kind]) || 'Glowing sores and heads take far more damage.';
    el.innerHTML = `<div class="m-screen march-screen" data-status="${m.status}">
      <div class="mh"><span class="m-cap">Expedition ${m.n} \xB7 ${back ? 'the wagon is rolling home' : 'the wagon is rolling'}</span><h1>${back ? 'Coming home' : 'On the way'}</h1>
        <span class="sub">${back ? escapeHtml(outcome) : `to ${escapeHtml(info.name)} \xB7 ${escapeHtml(m.zone.name)} \xB7 Level ${info.level} \xB7 ${escapeHtml(m.job.verb)}`}</span></div>
      <div class="route m-sheet"><i class="blob a"></i><i class="blob b ${m.zone && info ? info.camp.zone : ''}"></i>
        <svg viewBox="0 0 1400 400" preserveAspectRatio="none"><path class="ahead" d="${pathTo(0, 1)}"/><path class="done" d="${back ? pathTo(along, 1) : pathTo(0, along)}"/></svg>
        <div class="end a" style="left:${(110 / 14).toFixed(2)}%;top:${(300 / 4).toFixed(2)}%">${icon('trail_lodge', 'm-st')}<span>Outpost</span></div>
        <div class="end b" style="left:${(1240 / 14).toFixed(2)}%;top:${(110 / 4).toFixed(2)}%"><span class="tile">${icon(info.icon, 'm-st')}<b>${info.camp.kind === 'lair' ? 'B' : info.level}</b></span><span>${escapeHtml(info.name)}</span></div>
        <div class="wagon" style="left:${(wagon[0] / 14).toFixed(2)}%;top:${(wagon[1] / 4).toFixed(2)}%"><span class="clock">${fmtClock(left)}</span>${icon('wagon', 'm-st')}</div></div>
      <div class="cols">
        <div><span class="m-cap dim">Status</span><div class="statuses">${statuses.map(([id, name, note]) => `<div class="m-stat ${id === cur ? 'on' : ''}"><i></i><b>${name}</b><span>${note}</span></div>`).join('')}</div></div>
        <div><span class="m-cap dim">Who went</span><div class="m-whos">${heroes || '<span class="m-dim">No heroes</span>'}</div><div class="troops">${troops || '<span class="m-dim">No troops</span>'}</div></div>
        <div><span class="m-cap dim">The job</span><ol>${m.job.steps.map((step) => `<li>${escapeHtml(step)}</li>`).join('')}</ol>${
          // on the way home the outcome replaces the forecast
          back && result
            ? `<span class="m-dim">${result.won ? 'Camp cleared' : 'Beaten back'} \xB7 ${result.bank.woundedN ? plural(result.bank.woundedN, 'wounded', 'wounded') : 'nobody wounded'}${plan && plan.count ? ` \xB7 forecast was about ${result.forecast}` : ''}</span>`
            : plan
              ? `<span class="m-dim">Combat power ${num(plan.power)} against ${num(plan.enemy)} \xB7 ${escapeHtml(plan.odds.say.split(':')[0])}${plan.count ? `, about ${plural(plan.about, 'wounded', 'wounded')}` : ''}</span>`
              : ''
        }</div>
      </div>
      <div class="load"><span>${m.built ? (back ? 'Home' : `${escapeHtml(m.zone.name)} is ready`) + ` \xB7 <span class="m-k">Space</span> ${back ? 'to the gate' : 'to ride in'}` : `Building ${back ? 'the outpost' : escapeHtml(m.zone.name)}…`}</span><div class="m-bar amber"><i style="width:${m.built ? 100 : 35 + 50 * Math.min(1, m.t / 1.2)}%"></i></div><span class="tip">${escapeHtml(tip)}</span></div>
    </div>`;
  }

  // ---------------------------------------------------------------- 09 / 10 result
  _result(result) {
    const game = this.g,
      meta = game.meta,
      bank = result.bank,
      info = result.info || meta.campInfo(result.offer.camp),
      plan = result.plan,
      job = JOBS[result.offer.type],
      won = result.won,
      st = result.stats || {},
      woundedTypes = TROOP_ORDER.filter((type) => bank.wounded[type]),
      woundedLine = woundedTypes.map((type) => `${bank.wounded[type]} ${troopWord(type, bank.wounded[type])}`).join(', '),
      loot = won
        ? [
            ['res_err', bank.relics, 'Relics', 'for the Reward Pool', '+'],
            ['item_book', bank.xp, 'Hero XP', 'spend it at the hero hall', '+'],
            ['pk_scrap', bank.haul, 'Scrap carried', `of ${bank.stash}, the squad carries ${bank.haulCap}`, '+'],
            ['pk_scrap', bank.loot, 'Scrap found', 'picked up in the field', '+'],
          ].concat(bank.shards ? [['pk_shard', bank.shards, 'Shards', 'found and paid', '+']] : [])
        : [
            ['res_err', 0, 'Relics', 'only on a win', ''],
            ['item_book', 0, 'Hero XP', 'only on a win', ''],
            ['pk_scrap', bank.loot, 'Scrap found', st.left ? 'nothing came home' : `${Math.round(FAIL_KEEP * 100)}% kept of ${num(bank.loot + bank.lost)} found`, '+'],
          ],
      tiles = loot
        .map(([ic, n, name, note, sign]) => `<div class="tile">${icon(ic, 'm-st')}<b class="cnt" data-to="${n}" data-sign="${sign}">${sign}${num(n)}</b><span>${name}</span><small>${escapeHtml(note)}</small></div>`)
        .join(''),
      nextHero = HERO_ORDER.filter((id) => meta.owned(id)).find((id) => meta.heroInfo(id).levelCost && meta.heroInfo(id).levelCost <= meta.s.res.xp),
      frags = bank.frags.length
        ? bank.frags
            .map((f) => {
              const def = HEROES[f.id],
                need = RARITY[def.rarity].frags;
              return `<div class="strip navy">${icon('item_shard', 'm-st')}<div><b>+${plural(f.n, 'fragment', 'fragments')} of ${escapeHtml(def.name)}</b><small>${f.joined ? `${escapeHtml(def.name)} joins you! Find her at the hero hall`.replace('her at', def.name === 'Rook' || def.name === 'Brann' || def.name === 'Tor' ? 'him at' : 'her at') : f.why === 'first' ? 'The first camp always has them' : `${f.have} of ${need} \xB7 ${f.why === 'lair' ? 'the lair’s keeper had them' : `the ${Math.round(info.frag.chance * 100)}% chance came up`}`}</small></div>${nextHero ? `<span class="aside">${bank.xp} Hero XP: enough to raise ${escapeHtml(HEROES[nextHero].name)} a level</span>` : ''}</div>`;
            })
            .join('')
        : won
          ? bank.joined.includes('brann')
            ? `<div class="strip navy">${icon('troop_cavalry', 'm-st')}<div><b>Brann joins you</b><small>He came with the horses. Find him at the hero hall</small></div></div>`
            : nextHero
              ? `<div class="strip navy">${icon('item_book', 'm-st')}<div><b>+${bank.xp} Hero XP</b><small>Enough to raise ${escapeHtml(HEROES[nextHero].name)} a level at the hero hall</small></div></div>`
              : ''
          : `<div class="strip dark">${icon('chainer_bust', 'm-st')}<div><b>No Relics, no Hero XP, no fragments</b><small>Heroes are never wounded: the troops take the hits. The camp still stands.</small></div></div>`,
      causes = result.causes && result.causes.length ? result.causes.join(', ') : won ? 'a clean fight' : '',
      wounded = bank.woundedN
        ? `<div class="wounded">${icon(TROOPS[woundedTypes[0]].icon, 'm-st')}<div><b>Wounded: ${woundedLine}.</b><span>The field hospital can save them before your next two expeditions end.${won ? '' : ' A defeat wounds 6 in 10 of every troop type.'}</span><small>Forecast was about ${result.forecast}${causes ? ' \xB7 ' + escapeHtml(causes) : ''}</small></div></div>`
        : `<div class="nothing">Nobody wounded.${plan && plan.count ? ` <small>Forecast was about ${result.forecast} \xB7 ${escapeHtml(causes)}</small>` : ''}</div>`,
      lostLine = bank.lostTroops.length
        ? `<div class="nothing warn">${bank.lostTroops.map((g) => `${g.n} wounded ${troopWord(g.type, g.n)}`).join(', ')} ${bank.lostTroops.reduce((s, g) => s + g.n, 0) === 1 ? 'was' : 'were'} lost: nobody treated them in time.</div>`
        : '',
      acc = st.shots ? `${Math.round((st.hits / st.shots) * 100)}%` : '–',
      stats = [
        [num(result.kills), 'Kills'],
        [acc, 'Accuracy'],
        [num(st.headHits || 0), 'Headshots'],
        [num(st.weakHits || 0), 'Hits on weak spots'],
        [num(st.dmg || 0), 'Damage dealt'],
        [result.time == null ? '–' : fmtClock(result.time), 'Time'],
        [st.standsTotal ? `${st.standsUsed} of ${st.standsTotal}` : '–', 'Stands used'],
        [st.bestCombo ? `\xD7${st.bestCombo}` : '–', 'Best squad streak'],
      ]
        .map(([v, k]) => `<div><b>${v}</b><span>${k}</span></div>`)
        .join(''),
      perks = Object.entries(st.perks || {})
        .map(([id, n]) => `${PERKS[id] ? PERKS[id].name : id}${n > 1 ? ' \xD7' + n : ''}`)
        .join(', '),
      sub = st.left
        ? `${escapeHtml(info.name)} \xB7 ${escapeHtml(info.zone)} \xB7 Level ${info.level} \xB7 the expedition was left before it came home: it counts as giving up`
        : `${escapeHtml(info.name)} \xB7 ${escapeHtml(info.zone)} \xB7 Level ${info.level} \xB7 ${escapeHtml(job.verb)} \xB7 ${fmtClock(result.time)}${won ? '' : ` \xB7 ${st.gaveUp ? 'you gave up at' : 'you fell at'} “${escapeHtml(st.step || '')}”`}`,
      unlocks = (bank.unlocks || []).map((u) => `<div class="nothing ok">${escapeHtml(u.say)}</div>`).join('') +
        (bank.zoneOpened ? `<div class="nothing ok">A new land is open: ${escapeHtml(ZONES[bank.zoneOpened].name)}.</div>` : '');
    return `<div class="m-screen result-screen" data-outcome="${won ? 'win' : 'loss'}"><div class="card m-paper">
      <div class="band">${icon(won ? 'item_chest_open' : info.icon, 'm-st')}<div><span class="m-cap">Expedition ${meta.s.runs} \xB7 ${won ? 'home safe' : 'carried home'}</span><h1>${won ? 'Camp cleared!' : 'Beaten back'}</h1><span class="sub">${sub}</span></div></div>
      <div class="cols"><div class="main">
        <div class="duel-wrap">${plan ? this._duel(plan.power, plan.enemy) : ''}<span class="caption">${plan ? `Combat power ${num(plan.power)} against ${num(plan.enemy)}${!won && plan.odds.id === 'risky' ? ` \xB7 <b class="red">Just short</b>: add troops or raise a hero` : !won && plan.odds.id === 'lose' ? ` \xB7 <b class="red">Far too strong</b>: the troops paid for it. Bring more, or raise your heroes` : ''}` : ''}</span></div>
        <div><span class="m-cap ink">Brought home</span><div class="m-loot">${tiles}</div></div>
        ${frags}${wounded}${lostLine}${unlocks}
      </div><div class="side"><span class="m-cap ink">The fight</span><div class="stats">${stats}</div><span class="note">${st.volleyKills ? `Volley kills: ${st.volleyKills}. ` : ''}${perks ? `Perks taken: ${escapeHtml(perks)}.` : 'No perks taken.'}</span></div></div>
      <div class="foot"><button class="m-btn ${!won && bank.woundedN ? 'red' : 'ink-ghost'}" data-act="res-hospital">To the field hospital</button><button class="m-btn ink-ghost" data-act="res-map">Next target</button><button class="m-btn olive big" data-act="res-home">Back to the outpost <span class="m-k">Enter</span></button></div>
    </div></div>`;
  }
  // Loot tiles count up one after another (120 ms apart, 400 ms each); the chest sound on the first.
  _countUp() {
    const els = [...this.host.querySelectorAll('.cnt')],
      won = this.arg && this.arg.won;
    els.forEach((el, i) => {
      const to = +el.dataset.to,
        sign = el.dataset.sign || '';
      el.textContent = sign + '0';
      setTimeout(() => {
        if (i === 0 && won) this.g.sfx.play('chest_open', { vol: 0.7 });
        const t0 = performance.now(),
          step = () => {
            const k = Math.min(1, (performance.now() - t0) / 400);
            el.textContent = sign + num(to * k);
            if (k < 1 && el.isConnected) requestAnimationFrame(step);
          };
        step();
      }, 160 + i * 120);
    });
  }

  // ---------------------------------------------------------------- hero hall
  _heroes() {
    const meta = this.g.meta,
      cards = HERO_ORDER.map((id, i) => {
        const h = meta.heroInfo(id),
          cls = HERO_CLASSES[h.def.cls],
          st = h.stats;
        const act = h.owned
          ? `<div class="acts"><button class="m-btn navy ${h.levelCost && meta.s.res.xp >= h.levelCost ? '' : 'off'}" data-act="hero-up" data-arg="${id}" data-why="${h.levelCost ? `${h.levelCost - meta.s.res.xp} Hero XP short` : 'At the top level'}">${h.levelCost ? `Level ${h.lvl + 1} \xB7 ${icon('item_book')}${h.levelCost}` : 'Top level'} <span class="m-k">${i + 1}</span></button>
             <button class="m-btn ink-ghost ${h.needFrags && h.frags >= h.needFrags ? '' : 'off'}" data-act="hero-star" data-arg="${id}" data-why="${h.needFrags ? `${h.needFrags - h.frags} fragments short` : 'Five stars already'}">${h.needFrags ? `Star ${h.stars + 1} \xB7 ${h.frags} of ${h.needFrags} ${icon('item_shard')}` : 'Five stars'}</button></div>`
          : h.def.camp
            ? `<div class="locked-line"><span>${escapeHtml(h.def.joins)}</span></div>`
            : `<div class="locked-line"><div class="m-bar navy"><i style="width:${Math.min(100, (h.frags / h.rarity.frags) * 100)}%"></i></div><span>${h.frags} of ${h.rarity.frags} fragments \xB7 ${escapeHtml(h.def.joins)}</span></div>`;
        return `<div class="m-hcard ${h.owned ? '' : 'locked'}"><div class="m-bar">${icon(cls.icon)}<span>${cls.name}</span><span class="rar" style="background:${h.rarity.color}">${h.rarity.name}</span></div>
          <div class="m-face"><img src="${this._face(id)}" alt="">${h.owned ? `<span class="m-lv">Lv ${h.lvl}</span>` : ''}</div>
          <div class="txt"><div class="nm"><b>${escapeHtml(h.def.name)}</b>${this._stars(h.stars)}</div><i class="m-line">“${escapeHtml(h.def.line)}”</i>
          <span class="pw">Power <b>${h.power}</b> \xB7 health ${st.hp} \xB7 attack ${st.atk} \xB7 defense ${st.def}</span>
          <span class="sk"><b>${escapeHtml(h.def.skill.name)}</b> (skill ${h.skill}): ${escapeHtml(h.def.skill.text)}. +${Math.round(h.lead * 100)}% to ${cls.name}. In the field: ${escapeHtml(cls.name === 'Infantry' ? 'a Breacher with the Boomstick' : cls.name === 'Archer' ? 'a Sharpshooter with the Longshot' : 'a Scout with the Peacemaker')}.</span></div>${act}</div>`;
      }).join('');
    return `<div class="m-screen heroes-screen">${this._head('Outpost station', 'Hero hall', this._wallet(['xp', 'scrap']) + escBtn('Close'))}
      <p class="m-lead">Hero XP from camps buys levels: every level adds 10% to every stat and one more troop to the squad limit. Fragments bring heroes and their stars; a star adds 8% and a skill level.</p>
      <div class="hgrid">${cards}</div></div>`;
  }

  // ---------------------------------------------------------------- muster post
  _muster() {
    const meta = this.g.meta,
      s = meta.s,
      tier = meta.tier(),
      up = meta.musterCost(),
      rows = TROOP_ORDER.map((type, i) => {
        const T = TROOPS[type],
          wounded = meta.woundedOf(type),
          room = meta.room(type),
          btns = MUSTER.batch
            .map((n) => {
              const take = Math.min(n, room),
                cost = meta.recruitCost(type, take || n),
                ok = take > 0 && canAfford(cost, s);
              return `<button class="m-btn navy ${ok ? '' : 'off'}" data-act="recruit" data-arg="${type}:${n}" data-why="${take <= 0 ? 'The muster post is full: raise it' : `${shortfall(cost, s)} short`}">+${take || n} ${payHtml(cost, null)}</button>`;
            })
            .join('');
        return `<div class="mrow"><span class="ico">${icon(T.icon, 'm-st')}</span><div class="txt"><div class="nm"><b>${T.name}</b><span class="m-chip navy">TIER ${tier}</span><span class="m-k">${i + 1}</span></div>
          <span>${escapeHtml(T.line)} ${escapeHtml(troopFp(type, tier))}</span><small>${s.troops[type]} at home${wounded ? ` \xB7 ${wounded} wounded` : ''} \xB7 keeps ${meta.keep()} \xB7 power ${Math.round(T.power * (1 + 0.4 * (tier - 1)) * 10) / 10} each \xB7 carries ${Math.round(T.carry * (1 + 0.4 * (tier - 1)))}</small></div><div class="btns">${btns}</div></div>`;
      }).join('');
    return `<div class="m-screen sheet-screen">${this._head('Outpost station', 'Muster post', this._wallet(['scrap', 'shard']) + escBtn('Close'))}
      <div class="m-paper solo"><div class="band">${icon('barracks', 'm-st')}<div><b>Level ${s.muster} of ${MUSTER.max}</b><span>Every troop is tier ${tier} \xB7 squad limit ${MUSTER.capBase} + ${MUSTER.capPerLevel * s.muster} + your heroes’ levels</span></div></div>
      <div class="m-scroll">${rows}</div>
      <div class="foot">${up ? `<span>Raise the post to level ${s.muster + 1}: every troop becomes tier ${tier + 1} (\xD7${(1 + 0.4 * tier).toFixed(1)} power and support), +${MUSTER.capPerLevel} squad limit, keeps 10 more.</span>${payHtml(up, s)}<button class="m-btn amber ${canAfford(up, s) ? '' : 'off'}" data-act="muster-up" data-why="${shortfall(up, s)} short">Raise to level ${s.muster + 1}</button>` : '<span>The muster post is at its top level.</span>'}</div></div></div>`;
  }

  // ---------------------------------------------------------------- 11 field hospital
  _hospital() {
    const meta = this.g.meta,
      s = meta.s,
      now = Date.now() / 1000,
      used = meta.bedsUsed(),
      free = HOSPITAL.beds - used,
      gratis = meta.treatFree(),
      beds = Array.from({ length: HOSPITAL.beds }, (_, i) => `<i class="${i < used ? 'on' : ''}"></i>`).join(''),
      // every patient has a bed: a batch is treated at once (a save from before may still hold a queued one)
      treating = s.treating
        .map((b) => {
          const k = clamp((now - b.t0) / Math.max(0.1, b.t1 - b.t0), 0, 1);
          return `<div class="trow">${icon(TROOPS[b.type].icon, 'm-st')}<div><b>${b.n} ${troopWord(b.type, b.n)} \xB7 Tier ${b.tier}</b><small>${now < b.t0 ? `In line \xB7 starts in ${fmtTime(b.t0 - now)}` : `Back in the ranks in ${fmtTime(b.t1 - now)}`}</small></div><div class="m-bar ok"><i style="width:${(k * 100).toFixed(1)}%"></i></div></div>`;
        })
        .join(''),
      order = s.wounded.map((g, i) => [g, i]).sort((a, b) => a[0].left - b[0].left),
      groups = order
        .map(([g, i]) => {
          const { each, take, why: none } = meta.treatable(g, free),
            why = none || (take < g.n ? (free < g.n ? `Only ${plural(free, 'bed', 'beds')} free` : `Scrap for ${take}`) : ''),
            n = take || g.n;
          return `<div class="wgroup" data-urgent="${g.left <= 1 ? 1 : 0}">${icon(TROOPS[g.type].icon, 'm-st')}<div><b>${g.n} ${troopWord(g.type, g.n)} \xB7 Tier ${g.tier}</b>
            <div class="left"><span class="pips">${Array.from({ length: HOSPITAL.keep }, (_, j) => `<i class="${j < g.left ? (g.left <= 1 ? 'red' : 'on') : ''}"></i>`).join('')}</span><span>${g.left <= 1 ? 'Lost when your next expedition ends' : `Lost when your next ${g.left} expeditions end`}</span></div>
            <small>${gratis ? 'Your first treatment is free' : `${each} scrap`} \xB7 ${HOSPITAL.secs(g.tier)} s each</small></div>
            <div class="act"><button class="m-btn navy ${take > 0 ? '' : 'off'}" data-act="treat" data-arg="${i}" data-why="${escapeHtml(why)}">Treat ${n} ${payHtml(each ? { scrap: n * HOSPITAL.cost(g.tier) } : {}, take > 0 ? null : s)}</button><span class="why">${escapeHtml(why)}</span></div></div>`;
        })
        .join(''),
      totalWounded = s.wounded.reduce((sum, g) => sum + g.n, 0),
      // "Treat all" as treatAll() does it: most urgent first, while beds and scrap last (the free treatment is the
      // first group only)
      all = (() => {
        let bedsLeft = free,
          scrap = s.scrap | 0,
          n = 0,
          cost = 0,
          full = 0,
          first = true;
        for (const [g] of order) {
          const each = first && gratis ? 0 : HOSPITAL.cost(g.tier),
            take = Math.max(0, Math.min(g.n, bedsLeft, each ? Math.floor(scrap / each) : Infinity));
          full += g.n * HOSPITAL.cost(g.tier);
          n += take;
          cost += take * each;
          bedsLeft -= take;
          scrap -= take * each;
          if (take) first = false;
        }
        return { n, cost, full };
      })(),
      // nothing affordable: the button shows the real price of treating them all, in red, and what is missing
      allBtn = !totalWounded
        ? ''
        : all.n
          ? `<button class="m-btn olive big" data-act="treat-all">Treat ${all.n < totalWounded ? `${all.n} of ${totalWounded}` : all.n}, most urgent first ${payHtml(all.cost ? { scrap: all.cost } : {}, null)} <span class="m-k">Enter</span></button>`
          : `<button class="m-btn olive big off" data-act="treat-all" data-why="${free <= 0 ? 'No free beds' : `${all.full - (s.scrap | 0)} scrap short`}">Treat ${totalWounded}, most urgent first ${payHtml({ scrap: all.full }, s)} <span class="m-k">Enter</span></button>`;
    return `<div class="m-screen sheet-screen"><div class="m-paper solo hospital">
      <div class="dband">${icon('clinic', 'm-st')}<div><span class="m-cap">Outpost station</span><h1>Field hospital</h1></div><div class="beds"><b>${used} of ${HOSPITAL.beds} beds in use</b><span>${beds}</span></div>${escBtn('Close')}</div>
      ${this._tutNext()}
      <div class="m-scroll">${treating ? `<section><span class="m-cap ink">Being treated</span>${treating}</section>` : ''}
      <section><div class="sh"><span class="m-cap ink">Wounded troops</span><span>saved if treated in time</span></div>${groups || '<div class="m-empty">Nobody is wounded.</div>'}</section></div>
      <div class="foot"><div><b>Wounded troops are lost for good if nobody treats them in time.</b><small>Heroes are never wounded. You hold ${num(s.scrap | 0)} scrap.${gratis ? ' Your first treatment is on the house.' : ''}</small></div>
        ${allBtn}</div>
    </div></div>`;
  }

  // ---------------------------------------------------------------- 11 Reward Pool
  _pool() {
    const meta = this.g.meta,
      s = meta.s,
      info = meta.poolInfo(),
      ring = (info.progress * 100).toFixed(1),
      table = [...info.others.map((o) => ({ name: o.name, n: o.n })), { name: 'You', n: info.mine, me: true }]
        .sort((a, b) => b.n - a.n)
        .slice(0, 6),
      mineRow = table.some((r) => r.me) ? '' : `<div class="tr me"><span>You</span><b>${info.mine}</b></div>`,
      paid = s.pool.hist
        .slice(0, 4)
        .map((p) => `<div class="paid"><b>+${meth(p.eth)}</b><small>${p.relics} Relics \xB7 ${pct(p.share)} share</small></div>`)
        .join('');
    return `<div class="m-screen sheet-screen"><div class="m-paper solo pool">
      <div class="dband navy">${icon('pool_shrine', 'm-st')}<div><span class="m-cap">Outpost station</span><h1>Reward Pool</h1></div><span class="eth">${icon('item_eth')}<b>${meth(s.pool.earned)}</b></span>${escBtn('Close')}</div>
      <p class="intro">Everyone pools Relics. Every round the pool pays ETH by share.</p>
      <div class="round"><div class="m-ring" style="--p:${ring}%"><div><b>${fmtTime(info.left)}</b><span>to payout</span></div></div>
        <div class="mine"><p>${icon('res_err')}<b>${info.mine} Relics of yours are in</b></p><p class="share"><b>${pct(info.share)} share</b><span>about ${meth(info.meth / 1000)}</span></p>
          <small>The others keep putting Relics in until the round ends, so your share usually shrinks a little.</small>
          <button class="m-btn navy big ${info.held ? '' : 'off'}" data-act="pool-in" data-why="No Relics. Win them on expeditions">${info.held ? `Put in ${info.held} Relics ${icon('res_err')} <span class="m-k">Enter</span>` : 'No Relics. Win them on expeditions'}</button></div></div>
      <div class="tables"><div><span class="m-cap ink">This round</span>${table.map((r) => `<div class="tr ${r.me ? 'me' : ''}"><span>${escapeHtml(r.name)}</span><b>${r.n}</b></div>`).join('')}${mineRow}<small>${POOL.players + 1} players, you included \xB7 ${info.total} Relics so far</small></div>
        <div><span class="m-cap ink">Paid to you</span>${paid || '<small>Nothing yet: the first payout comes when a round with your Relics ends.</small>'}<small>${meth(s.pool.earned)} paid to you so far</small></div></div>
      <div class="disclaimer">${icon('item_eth')}<b>${escapeHtml(POOL.say)}</b></div>
    </div></div>`;
  }
  _payout() {
    const meta = this.g.meta,
      paid = meta.s.pool.paid,
      eth = paid.reduce((sum, p) => sum + p.eth, 0),
      last = paid[paid.length - 1] || { share: 0 };
    return `<div class="f-sheet narrow payout"><h2>The pool paid out</h2><p class="big">+${meth(eth)}</p><p>${paid.length > 1 ? `Your share in the last of ${paid.length} rounds` : 'Your share this round'}: ${pct(last.share)} of ${meth(POOL.pays)}</p>
      <div class="disclaimer">${escapeHtml(POOL.say)}</div><div class="f-foot"><span class="grow"></span><button class="m-btn olive" data-act="payout-ok">Continue <span class="m-k">Enter</span></button></div></div>`;
  }

  // ---------------------------------------------------------------- 12 gunsmith
  // A common 10-segment scale over all seven guns at level 5.
  _gunScale() {
    if (this._scale) return this._scale;
    const all = WEAPON_ORDER.map((id) => this._gunNums(weaponStats(id, WEAPON_UPGRADE.max, null, null)));
    const max = {};
    for (const key of ['dmg', 'rate', 'control', 'handling', 'range', 'mag']) max[key] = Math.max(...all.map((n) => n[key]));
    return (this._scale = max);
  }
  _gunNums(W) {
    const pattern = (W.recoil && W.recoil.pattern) || [],
      kick = pattern.length ? pattern.slice(0, 10).reduce((sum, step) => sum + Math.abs(step[0]) + Math.abs(step[1]) * 0.5, 0) / Math.min(10, pattern.length) : 0.3;
    return {
      dmg: W.dmg * (W.pellets || 1) + (W.blast ? W.blast[1] : 0),
      rate: W.rpm,
      control: 1 / (0.3 + kick),
      handling: 1 / Math.max(0.1, (W.handling ? W.handling[0] : 0.3) + (W.adsTime || 0.15)),
      range: W.range || 30,
      mag: W.kind === 'beam' ? 40 : W.mag,
    };
  }
  _gunsmith() {
    const meta = this.g.meta,
      s = meta.s,
      sel = this.gunSel,
      W0 = WEAPONS[sel],
      level = s.weapons[sel] || 0,
      tune = s.tunes[sel] || null,
      nextLevel = level ? level + 1 : 1,
      tuning = level && nextLevel === WEAPON_UPGRADE.tuneAt,
      now = weaponStats(sel, Math.max(1, level), tune, null),
      next = level && level < WEAPON_UPGRADE.max ? weaponStats(sel, nextLevel, tuning ? this.tunePick : tune, null) : null,
      scale = this._gunScale(),
      nNow = this._gunNums(now),
      nNext = next ? this._gunNums(next) : null,
      seg = (key) => Math.max(1, Math.round((nNow[key] / scale[key]) * 10)),
      segN = (key) => (nNext ? Math.max(1, Math.round((nNext[key] / scale[key]) * 10)) : seg(key)),
      fmt = {
        dmg: (n) => Math.round(n.dmg),
        rate: (n) => `${Math.round(n.rate)} rpm`,
        control: (n) => `${Math.round((n.control / scale.control) * 10)} / 10`,
        handling: (n) => `${Math.round((n.handling / scale.handling) * 10)} / 10`,
        range: (n) => `${Math.round(n.range)} m`,
        mag: (n) => (W0.kind === 'beam' ? 'charge' : `${n.mag}`),
      },
      statRows = [
        ['dmg', 'Damage'],
        ['rate', 'Rate'],
        ['control', 'Recoil control'],
        ['handling', 'Handling'],
        ['range', 'Range'],
        ['mag', 'Magazine'],
      ]
        .map(([key, name]) => {
          const a = seg(key),
            b = Math.max(a, segN(key)),
            vNow = fmt[key](nNow),
            vNext = nNext ? fmt[key](nNext) : vNow;
          return `<div class="srow"><b>${name}</b><span class="segs">${Array.from({ length: 10 }, (_, i) => `<i class="${i < a ? 'on' : i < b ? 'next' : ''}"></i>`).join('')}</span><span class="v">${vNow === vNext ? vNow : `${vNow} → ${vNext}`}</span></div>`;
        })
        .join(''),
      rail = WEAPON_ORDER.map((id) => {
        const W = WEAPONS[id],
          lv = s.weapons[id] || 0,
          slot = s.loadout.indexOf(id),
          short = !lv && !canAfford(W.cost, s),
          state = !lv
            ? `${W.cost.scrap} scrap${W.cost.shard ? ` + ${W.cost.shard} shards` : ''}${short ? ` \xB7 ${shortfall(W.cost, s)} short` : ''}`
            : id === 'revolver'
              ? `Always carried \xB7 level ${lv}`
              : `Level ${lv}${lv + 1 === WEAPON_UPGRADE.tuneAt ? ' \xB7 ready to tune' : ''}${slot < 0 ? ' \xB7 not carried' : ''}`;
        return `<button class="gun" data-state="${id === sel ? 'selected' : lv ? 'owned' : short ? 'short' : 'buy'}" data-act="gun-sel" data-arg="${id}"><span class="well">${icon(W.model, 'm-st')}${slot >= 0 ? `<b class="slotb">${slot + 1}</b>` : ''}</span><span class="t"><b>${escapeHtml(W.name)}</b>${lv ? `<span class="pips">${[1, 2, 3, 4, 5].map((p) => `<i class="${p <= lv ? 'on' : ''}"></i>`).join('')}</span>` : ''}<small>${state}</small></span></button>`;
      }).join(''),
      carry = [0, 1, 2]
        .map((slot) => {
          const id = s.loadout[slot];
          return `<button class="cslot ${slot && W0.slot === 'main' && level ? '' : 'fixed'} ${id === sel ? 'on' : ''}" ${slot && W0.slot === 'main' && level ? `data-act="hand" data-arg="${sel}:${slot}"` : ''} title="${slot ? `Press ${slot + 1} to carry the selected gun here` : 'The Peacemaker is always carried'}"><b>${slot + 1}</b>${id ? icon(WEAPONS[id].model) : ''}<span>${id ? escapeHtml(WEAPONS[id].name) : 'Empty'}</span></button>`;
        })
        .join(''),
      cost = !level ? W0.cost : meta.upgradeCost(sel),
      track = [1, 2, 3, 4, 5].map((n) => `<i class="${n <= level ? 'on' : n === nextLevel && level ? 'next' : ''}">${n}</i>`).join(''),
      card = (side) => {
        const T = W0.tune[side],
          picked = tuning ? this.tunePick === side : tune === side;
        return `<button class="tcard ${picked ? 'on' : ''} ${!tuning && tune !== side ? 'dim' : ''}" ${tuning ? `data-act="gun-tune" data-arg="${side}"` : ''}><span class="k">${side === 'a' ? 'Either' : 'Or'}${picked ? (tuning ? ' \xB7 picked' : ' \xB7 yours') : ''}</span><b>${escapeHtml(T.name)}</b><span>${escapeHtml(T.blurb)}</span></button>`;
      },
      actLabel = !level
        ? `Buy the ${escapeHtml(W0.name)}`
        : !cost
          ? 'Fully upgraded'
          : tuning
            ? this.tunePick
              ? `Tune to ${escapeHtml(W0.tune[this.tunePick].name)} \xB7 level 3`
              : 'Pick one tuning'
            : `Upgrade \xB7 level ${nextLevel}`,
      blocked = !cost ? 'Fully upgraded' : !canAfford(cost, s) ? `${shortfall(cost, s)} short` : tuning && !this.tunePick ? 'Pick one tuning first' : '';
    return `<div class="m-screen gun-screen">${this._head('Outpost station', 'Gunsmith', this._wallet(['scrap', 'shard']) + escBtn('Close'))}
      <div class="m-body"><nav class="rail">${rail}</nav>
        <section class="stage"><div class="lights"></div>${icon(W0.model, 'hero-gun')}
          <div class="ttl"><span class="m-cap">${W0.slot === 'side' ? 'Side arm \xB7 slot 1' : `Main gun${s.loadout.indexOf(sel) > 0 ? ` \xB7 slot ${s.loadout.indexOf(sel) + 1}` : ''}`}</span><h2>${escapeHtml(W0.name)}</h2><span>${escapeHtml(W0.blurb)}</span></div>
          <div class="chips"><span>${level ? `Level ${level} of ${WEAPON_UPGRADE.max}` : 'Not yours yet'}</span>${tune ? `<span>${escapeHtml(W0.tune[tune].name)}</span>` : ''}</div>
          <div class="carry"><span class="m-cap dim">You carry</span>${carry}<button class="m-btn ghost" data-act="range">Try on the range</button></div></section>
        <aside class="spanel m-paper"><div class="sec"><div class="sh"><span class="m-cap ink">Stats</span><span class="lg"><i></i>after the next level</span></div>${statRows}</div>
          <div class="sec"><div class="sh"><span class="m-cap ink">Upgrade</span><span class="m-track">${track}</span></div>
            ${level ? (tuning ? '<b class="tt">Level 3: pick one tuning. It stays for good.</b>' : tune ? '<b class="tt">Tuned at level 3</b>' : `<b class="tt">${nextLevel < WEAPON_UPGRADE.tuneAt ? 'Level 3 opens a choice of two tunings' : ''}</b>`) : '<b class="tt">Buy it to upgrade it</b>'}
            ${level ? `<div class="tcards">${card('a')}${card('b')}</div>` : ''}</div>
          <div class="foot"><div class="m-cost"><span>Cost</span>${cost ? payHtml(cost, s) : '<span>–</span>'}<small>+${Math.round(WEAPON_UPGRADE.dmg * 100)} % damage on every level</small></div>
            <button class="m-btn amber big ${blocked ? 'off' : ''}" data-act="gun-act" data-arg="${sel}" data-why="${escapeHtml(blocked)}">${actLabel} <span class="m-k">Enter</span></button>${blocked && cost ? `<span class="why">${escapeHtml(blocked)}</span>` : ''}</div></aside>
      </div></div>`;
  }

  // ---------------------------------------------------------------- quartermaster and shard forge
  // Full screens in field paper, like the muster post: a band, one row per item, digits to buy.
  _supplyWhy() {
    const meta = this.g.meta,
      s = meta.s;
    return ['medkit', 'nade'].every((kind) => (kind === 'medkit' ? s.medkits : s.nades) >= meta.carry(kind)) ? 'Your pockets are full' : 'Not enough scrap';
  }
  _supply() {
    const meta = this.g.meta,
      save = meta.s,
      row = (kind, have, i) => {
        const item = SUPPLIES[kind],
          full = have >= meta.carry(kind);
        return `<div class="mrow">${`<span class="ico">${icon(item.icon, 'm-st')}</span>`}<div class="txt"><div class="nm"><b>${escapeHtml(item.name)}</b><span class="m-k">${i + 1}</span></div><span>${escapeHtml(item.text)}</span><small>Carrying ${have} of ${meta.carry(kind)}</small></div>
          <div class="btns">${full ? '<span class="m-chip olive">Pockets full</span>' : `<button class="m-btn navy ${canAfford(item.cost, save) ? '' : 'off'}" data-act="supply" data-arg="${kind}" data-why="${shortfall(item.cost, save)} short">Buy one ${payHtml(item.cost, save)}</button>`}</div></div>`;
      };
    return `<div class="m-screen sheet-screen">${this._head('Outpost station', 'Quartermaster', this._wallet(['scrap']) + escBtn('Close'))}
      <div class="m-paper solo"><div class="band">${icon('pk_medkit', 'm-st')}<div><b>Supplies for the field</b><span>What you do not use comes home with you. The shard forge lets you carry more.</span></div></div>
      <div class="m-scroll">${row('medkit', save.medkits, 0)}${row('nade', save.nades, 1)}</div>
      <div class="foot"><span><span class="m-k">1</span> <span class="m-k">2</span> buy one \xB7 <span class="m-k">Esc</span> close</span><button class="m-btn olive" data-act="supply-fill">Fill your pockets <span class="m-k">Enter</span></button></div></div></div>`;
  }
  _forge() {
    const meta = this.g.meta,
      save = meta.s,
      keys = Object.keys(FORGE_UPGRADES),
      rows = keys
        .map((key, i) => {
          const upgrade = FORGE_UPGRADES[key],
            level = save.forge[key] || 0,
            cost = meta.forgeCost(key);
          return `<div class="mrow"><span class="ico">${icon(upgrade.icon, 'm-st')}</span><div class="txt"><div class="nm"><b>${escapeHtml(upgrade.name)}</b><span class="m-pips">${Array.from({ length: upgrade.max }, (_, j) => `<i class="${j < level ? 'on' : ''}"></i>`).join('')}</span><span class="m-k">${i + 1}</span></div><span>${escapeHtml(upgrade.text)}</span><small>Level ${level} of ${upgrade.max}</small></div>
            <div class="btns">${cost ? `<button class="m-btn navy ${canAfford(cost, save) ? '' : 'off'}" data-act="forge" data-arg="${key}" data-why="${shortfall(cost, save)} short">Forge ${payHtml(cost, save)}</button>` : '<span class="m-chip olive">Finished</span>'}</div></div>`;
        })
        .join('');
    return `<div class="m-screen sheet-screen">${this._head('Outpost station', 'Shard forge', this._wallet(['scrap', 'shard']) + escBtn('Close'))}
      <div class="m-paper solo compact"><div class="band">${icon('res_crystal', 'm-st')}<div><b>Tougher for good</b><span>Scrap pays for every piece; the better ones take shards too. Shards come from elites, lairs and hard camps.</span></div></div>
      <div class="m-scroll">${rows}</div>
      <div class="foot"><span><span class="m-k">1</span>–<span class="m-k">${keys.length}</span> forge a piece \xB7 <span class="m-k">Esc</span> close</span></div></div></div>`;
  }
  _perk(arg) {
    const run = this.g.run,
      cards = arg.picks
        .map((perkId, i) => {
          const perk = PERKS[perkId],
            have = (run && run.perks[perkId]) || 0;
          return `<div class="f-card pick f-perk" data-act="perk" data-arg="${perkId}"><span class="f-key">${i + 1}</span>${have ? `<span class="n">have ${have}</span>` : ''}${iconImg(perk.icon, '')}<h4>${escapeHtml(perk.name)}</h4><p>${escapeHtml(perk.text)}</p></div>`;
        })
        .join('');
    return `<div class="f-sheet"><h2>${escapeHtml(arg.title)}</h2><p>Pick one. It lasts until you are home.</p><div class="f-cards">${cards}</div>${arg.rerolls > 0 ? `<div class="f-foot"><button class="m-btn ink-ghost" data-act="perk" data-arg="@reroll">Roll again (${arg.rerolls} left)</button></div>` : ''}</div>`;
  }
  _pause() {
    const game = this.g,
      settings = game.meta.s.settings,
      run = game.run;
    return `<div class="f-sheet narrow">${escBtn('Back to it', 'resume')}<h2>Paused</h2><p>${run ? escapeHtml(run.stepText) : 'At the outpost'}</p>
      <div class="f-set"><span>Mouse speed</span><input type="range" min="0.3" max="2.5" step="0.05" value="${settings.sens}" data-set="sens"><b>${(+settings.sens).toFixed(2)}</b>
      <span>Field of view</span><input type="range" min="60" max="95" step="1" value="${settings.fov}" data-set="fov"><b>${settings.fov}</b></div>
      <div class="f-foot" style="justify-content:flex-start;flex-wrap:wrap"><button class="m-btn ink-ghost" data-act="toggle" data-arg="sfx">Sound: ${settings.sfx ? 'on' : 'off'}</button><button class="m-btn ink-ghost" data-act="toggle" data-arg="music">Music: ${settings.music ? 'on' : 'off'}</button><button class="m-btn ink-ghost" data-act="toggle" data-arg="post">Effects: ${settings.post !== false ? 'full' : 'light'}</button><button class="m-btn ink-ghost" data-act="toggle" data-arg="tabToggle">Tab map: ${settings.tabToggle ? 'toggle' : 'hold'}</button><button class="m-btn ink-ghost" data-act="toggle" data-arg="hideNumbers">Damage numbers: ${settings.hideNumbers ? 'off' : 'on'}</button></div>
      <div class="f-foot">${run ? '<button class="m-btn ink-ghost" data-act="abandon">Give up the expedition</button>' : '<button class="m-btn ink-ghost" data-act="wipe">Start over</button>'}<span class="grow"></span><button class="m-btn olive" data-act="resume">Back to it</button></div>
      ${run ? '<p class="m-price hide" id="give-up-price"></p>' : ''}
      <p class="m-dim">Progress is saved in this browser.${run ? ' Leaving the page mid-expedition counts as giving up.' : ''}</p></div>`;
  }
}
export { Panels, fmtTime };
