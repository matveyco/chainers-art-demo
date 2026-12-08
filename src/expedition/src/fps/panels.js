import { weaponStats } from './arsenal.js';
import { iconImg, keyCap, escapeHtml } from './hud.js';
import {
  ZONES,
  JOBS,
  WEAPON_ORDER,
  WEAPONS,
  WEAPON_UPGRADE,
  SUPPLIES,
  FORGE_UPGRADES,
  SQUAD_ROLES,
  SOLO_BONUS,
  FAIL_KEEP,
  PERKS,
} from './config.js';
var payHtml = (cost, wallet) => {
  const kinds = Object.keys(cost || {}).filter((kind) => cost[kind] > 0);
  return kinds.length
    ? `<span class="f-pay">${kinds.map((kind) => `<span class="${wallet && (wallet[kind] || 0) < cost[kind] ? 'no' : ''}">${iconImg(kind === 'scrap' ? 'pk_scrap' : 'pk_shard', '')}${cost[kind]}</span>`).join('')}</span>`
    : '<span class="f-pay"><span>Free</span></span>';
};
var canAfford2 = (cost, wallet) => Object.keys(cost || {}).every((kind) => (wallet[kind] || 0) >= cost[kind]);
var threatSkulls = (threat) =>
  `<span class="f-skulls">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= threat ? 'on' : ''}"></i>`).join('')}</span>`;
var walletHtml = (wallet) =>
  `<div class="f-wallet"><span>${iconImg('pk_scrap', '')}${wallet.scrap | 0}</span><span>${iconImg('pk_shard', '')}${wallet.shard}</span></div>`;
var fmtClock = (secs) => `${Math.floor(secs / 60)}:${String(Math.floor(secs % 60)).padStart(2, '0')}`;
class Panels {
  constructor(game) {
    this.g = game;
    this.host = document.createElement('div');
    this.host.id = 'f-panel';
    this.host.className = 'hide';
    document.getElementById('ui').appendChild(this.host);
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
    this.host.addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-act]');
      if (!btn || btn.disabled || btn.classList.contains('off')) return;
      this.act(btn.dataset.act, btn.dataset.arg, btn);
    });
    this.host.addEventListener('input', (ev) => {
      const field = ev.target;
      if (field.dataset && field.dataset.set) {
        this.g.setting(field.dataset.set, +field.value, true);
      }
      const readout = field.parentElement && field.nextElementSibling;
      if (readout && readout.tagName === 'B') {
        readout.textContent = field.dataset.set === 'fov' ? Math.round(field.value) : (+field.value).toFixed(2);
      }
    });
  }
  show(panel, arg = null) {
    this.open = panel;
    this.arg = arg;
    this.host.classList.remove('hide');
    this.render();
    this.g.onPanel(true);
  }
  close(relock = true) {
    if (this.open) {
      this.open = null;
      this.onPick = null;
      this.host.classList.add('hide');
      this.host.innerHTML = '';
      this.g.onPanel(false, relock);
    }
  }
  lockCard(show, first = false) {
    this.lock.classList.toggle('hide', !show);
    if (!show || this._lockHtml === first) return;
    this._lockHtml = first;
    this.lock.innerHTML = `<div class="card"><h2>${first ? 'Chainers Expedition' : 'Paused'}</h2><p>Click to take the mouse and play</p><div class="f-keys">
      <span><span class="f-key">W</span><span class="f-key">A</span><span class="f-key">S</span><span class="f-key">D</span> Move</span><span><span class="f-key">Mouse</span> Look \xB7 fire \xB7 aim</span>
      <span>${keyCap('sprint')} Sprint</span><span>${keyCap('jump')} Jump</span><span>${keyCap('crouch')} Crouch \xB7 slide when sprinting</span><span>${keyCap('dash')} Dash</span>
      <span>${keyCap('reload')} Reload</span><span><span class="f-key">1</span><span class="f-key">2</span><span class="f-key">3</span> Guns</span><span>${keyCap('melee')} Rifle butt</span><span>${keyCap('grenade')} Jar grenade</span>
      <span>${keyCap('heal')} Medkit</span><span>${keyCap('use')} Use</span><span>${keyCap('order')} Squad: follow / hold</span><span><span class="f-key">Esc</span> Menu</span></div></div>`;
  }
  render() {
    const draw = this['_' + this.open];
    this.host.innerHTML = draw ? draw.call(this, this.arg) : '';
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
      };
    switch (action) {
      case 'close':
        game.sfx.play('close');
        this.close();
        break;
      case 'offer':
        game.sfx.play('select');
        game.pickOffer(arg);
        this.close();
        break;
      case 'buy':
        settle(meta.buyWeapon(arg));
        break;
      case 'up': {
        const result = meta.upgradeWeapon(arg);
        if (result.needTune) {
          game.sfx.play('open');
          this.show('tune', arg);
        } else {
          settle(result, 'upgrade');
        }
        break;
      }
      case 'tune': {
        const [weaponId, tune] = arg.split(':'),
          result = meta.upgradeWeapon(weaponId, tune);
        this.open = 'gunsmith';
        settle(result, 'upgrade');
        break;
      }
      case 'hand': {
        const [weaponId, slot] = arg.split(':'),
          held = meta.s.loadout[+slot] === weaponId;
        settle(meta.equip(+slot, held ? null : weaponId), 'click');
        break;
      }
      case 'supply':
        settle(meta.buySupply(arg));
        break;
      case 'forge':
        settle(meta.buyForge(arg), 'upgrade');
        break;
      case 'hire':
        settle(meta.hire(arg));
        break;
      case 'slot':
        settle(meta.buySlot(), 'upgrade');
        break;
      case 'party':
        settle(meta.toggleParty(arg), 'click');
        break;
      case 'depart':
        game.sfx.play('open');
        this.close(false);
        game.input.lock();
        game.depart();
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
            game.run.end(false);
          }
        } else {
          btn.dataset.sure = '1';
          btn.textContent = 'Really leave? Tap again';
        }
        break;
      case 'toggle':
        game.setting(arg, !meta.s.settings[arg]);
        this.render();
        break;
      case 'home':
        game.sfx.play('click');
        this.close(false);
        game.input.lock();
        game.toOutpost();
        break;
      case 'wipe':
        if (btn.dataset.sure) {
          meta.wipe();
          location.reload();
        } else {
          btn.dataset.sure = '1';
          btn.textContent = 'Erase everything? Tap again';
        }
        break;
      default:
        break;
    }
  }
  _board() {
    const meta = this.g.meta,
      save = meta.s,
      chosen = this.g.offer,
      cards = save.offers
        .map((offer) => {
          const zone = ZONES[offer.zone],
            job = JOBS[offer.type],
            picked = chosen && chosen.id === offer.id;
          return `<div class="f-card"><span class="tag ${offer.type === 'boss' ? 'red' : ''}">${job.name}</span><h4>${escapeHtml(zone.name)}</h4><p>${escapeHtml(job.verb)}</p>
        <div class="f-row" style="gap:10px"><p>Threat</p>${threatSkulls(offer.threat)}</div>
        <div class="f-pay"><span>${iconImg('pk_scrap', '')}${offer.reward}</span>${offer.shard ? `<span>${iconImg('pk_shard', '')}${offer.shard}</span>` : ''}</div>
        <button class="btn ${picked ? 'ghost' : ''}" data-act="offer" data-arg="${offer.id}">${picked ? 'Chosen' : 'Take this job'}</button></div>`;
        })
        .join(''),
      next = meta.nextUnlock(),
      lockedZone = Object.keys(ZONES).filter((zoneId) => !meta.zoneOpen(zoneId))[0];
    return `<div class="f-sheet"><button class="f-x" data-act="close" aria-label="Close">\u2715</button><h2>Expedition board</h2><p>${save.runs === 0 ? 'Your first job. Take it, then board the wagon outside the gate.' : 'Pick one job. Harder jobs pay more.'}</p>
      <div class="f-cards">${cards}</div>
      ${lockedZone ? `<div class="f-note">${iconImg('item_lock', '')}<span>${escapeHtml(ZONES[lockedZone].name)}: ${escapeHtml(meta.zoneWhy(lockedZone) || '')}</span></div>` : ''}
      ${next ? `<div class="f-note" style="background:var(--olive)">${iconImg('item_gift', '')}<span>${next.left === 1 ? 'After your next expedition' : `After ${next.left} more expeditions`}: ${escapeHtml(next.say.split('.')[0])}.</span></div>` : ''}</div>`;
  }
  _gunsmith() {
    const meta = this.g.meta,
      save = meta.s,
      rows = WEAPON_ORDER.map((id) => {
        let weapon = WEAPONS[id],
          level = save.weapons[id] || 0,
          stats = weaponStats(id, Math.max(1, level), save.tunes[id] || null, null),
          statsHtml = `<div class="f-stats"><span>Damage <b>${Math.round(stats.dmg * (stats.pellets || 1))}</b></span><span>Rate <b>${Math.round(stats.rpm)}</b></span><span>${weapon.kind === 'beam' ? 'Charge' : 'Magazine'} <b>${stats.mag}</b></span></div>`,
          actHtml;
        if (!level) {
          actHtml = `${payHtml(weapon.cost, save)}<button class="btn ${canAfford2(weapon.cost, save) ? '' : 'off'}" data-act="buy" data-arg="${id}">Buy</button>`;
        } else {
          const cost = meta.upgradeCost(id);
          actHtml = `${weapon.slot === 'main' ? `<div class="hands">${[1, 2].map((slot) => `<button class="f-hand ${save.loadout[slot] === id ? 'on' : ''}" data-act="hand" data-arg="${id}:${slot}">Slot ${slot + 1}</button>`).join('')}</div>` : '<div class="f-why" style="color:var(--ink-2)">Always carried</div>'}${cost ? `${payHtml(cost, save)}<button class="btn ${canAfford2(cost, save) ? '' : 'off'}" data-act="up" data-arg="${id}">${level + 1 === WEAPON_UPGRADE.tuneAt ? 'Tune it' : 'Upgrade'}</button>` : '<div class="f-why" style="color:var(--olive)">Fully upgraded</div>'}`;
        }
        const tuneHtml = save.tunes[id] ? ` \xB7 <b>${escapeHtml(weapon.tune[save.tunes[id]].name)}</b>` : '';
        return `<div class="f-item">${iconImg(weapon.model, '')}<div><h4>${escapeHtml(weapon.name)}</h4><p>${escapeHtml(weapon.blurb)}${tuneHtml}</p>${statsHtml}${level ? `<div class="lv">${[1, 2, 3, 4, 5].map((pip) => `<i class="${pip <= level ? 'on' : ''}"></i>`).join('')}</div>` : ''}</div><div class="act">${actHtml}</div></div>`;
      }).join('');
    return `<div class="f-sheet wide"><button class="f-x" data-act="close" aria-label="Close">\u2715</button>${walletHtml(save)}<h2>Gunsmith</h2><p>Buy a gun, make one better, choose which two you carry beside the Peacemaker.</p><div class="f-list">${rows}</div></div>`;
  }
  _tune(weaponId) {
    const weapon = WEAPONS[weaponId],
      save = this.g.meta.s,
      cost = this.g.meta.upgradeCost(weaponId),
      card = (side) =>
        `<div class="f-card pick" data-act="tune" data-arg="${weaponId}:${side}"><span class="tag olive">${side === 'a' ? 'Either' : 'Or'}</span><h4>${escapeHtml(weapon.tune[side].name)}</h4><p>${escapeHtml(weapon.tune[side].blurb)}</p></div>`;
    return `<div class="f-sheet narrow"><button class="f-x" data-act="close" aria-label="Close">\u2715</button><h2>Tune the ${escapeHtml(weapon.name)}</h2><p>Pick one. It stays for good. ${payHtml(cost, save)}</p><div class="f-cards">${card('a')}${card('b')}</div></div>`;
  }
  _supply() {
    const meta = this.g.meta,
      save = meta.s,
      row = (kind, have) => {
        const item = SUPPLIES[kind],
          full = have >= meta.carry(kind);
        return `<div class="f-item sm">${iconImg(item.icon, '')}<div><h4>${item.name}</h4><p>${item.text} \xB7 carrying ${have} of ${meta.carry(kind)}</p></div><div class="act">${full ? '<div class="f-why" style="color:var(--olive)">Pockets full</div>' : `${payHtml(item.cost, save)}<button class="btn ${canAfford2(item.cost, save) ? '' : 'off'}" data-act="supply" data-arg="${kind}">Buy</button>`}</div></div>`;
      };
    return `<div class="f-sheet narrow"><button class="f-x" data-act="close" aria-label="Close">\u2715</button>${walletHtml(save)}<h2>Quartermaster</h2><p>What you do not use comes home with you.</p><div class="f-list">${row('medkit', save.medkits)}${row('nade', save.nades)}</div></div>`;
  }
  _forge() {
    const meta = this.g.meta,
      save = meta.s,
      rows = Object.keys(FORGE_UPGRADES)
        .map((key) => {
          const upgrade = FORGE_UPGRADES[key],
            level = save.forge[key] || 0,
            cost = meta.forgeCost(key);
          return `<div class="f-item sm">${iconImg(upgrade.icon, '')}<div><h4>${upgrade.name}</h4><p>${upgrade.text}</p><div class="lv">${Array.from(
            {
              length: upgrade.max,
            },
            (_, i) => `<i class="${i < level ? 'on' : ''}"></i>`,
          ).join(
            '',
          )}</div></div><div class="act">${cost ? `${payHtml(cost, save)}<button class="btn ${canAfford2(cost, save) ? '' : 'off'}" data-act="forge" data-arg="${key}">Forge</button>` : '<div class="f-why" style="color:var(--olive)">Finished</div>'}</div></div>`;
        })
        .join('');
    return `<div class="f-sheet"><button class="f-x" data-act="close" aria-label="Close">\u2715</button>${walletHtml(save)}<h2>Shard forge</h2><p>Shards make you tougher for good. They come from elites, monsters and hard jobs.</p><div class="f-list">${rows}</div></div>`;
  }
  _tent() {
    const game = this.g,
      meta = game.meta,
      save = meta.s,
      squadHtml = save.squad
        .map((mate) => {
          const coming = save.party.includes(mate.id),
            role = SQUAD_ROLES[mate.role];
          return `<div class="f-item sm"><img class="face" src="${game.portrait(mate)}" alt=""><div><h4>${escapeHtml(mate.name)} <small style="font-size:13px;color:var(--ink-2)">${role.name} \xB7 level ${mate.lvl}</small></h4><p>${role.text}. Carries the ${WEAPONS[role.weapon].name}.</p></div><div class="act"><button class="btn ${coming ? 'green' : 'ghost'}" data-act="party" data-arg="${mate.id}">${coming ? 'Coming along' : 'Staying home'}</button></div></div>`;
        })
        .join(''),
      hireCost = meta.hireCost(),
      recruitHtml = hireCost
        ? meta
            .recruits()
            .map((recruit) => {
              const role = SQUAD_ROLES[recruit.role];
              return `<div class="f-item sm"><img class="face" src="${game.portrait(recruit)}" alt=""><div><h4>${escapeHtml(recruit.name)} <small style="font-size:13px;color:var(--ink-2)">${role.name}</small></h4><p>${role.text}. Carries the ${WEAPONS[role.weapon].name}.</p></div><div class="act">${payHtml(hireCost, save)}<button class="btn ${canAfford2(hireCost, save) ? '' : 'off'}" data-act="hire" data-arg="${recruit.id}">Hire</button></div></div>`;
            })
            .join('')
        : '',
      slotCost = meta.slotCost();
    return `<div class="f-sheet"><button class="f-x" data-act="close" aria-label="Close">\u2715</button>${walletHtml(save)}<h2>Squad tent</h2><p>Up to ${save.slots} ${save.slots === 1 ? 'Chainer comes' : 'Chainers come'} with you. Going alone pays ${Math.round((SOLO_BONUS.scrap - 1) * 100)}% more scrap.</p>
      ${squadHtml ? `<h3>Your squad</h3><div class="f-list">${squadHtml}</div>` : ''}
      ${recruitHtml ? `<h3>Looking for work</h3><div class="f-list">${recruitHtml}</div>` : ''}
      ${slotCost ? `<div class="f-foot"><span class="grow">A second and a third Chainer can come once there is room for them.</span>${payHtml(slotCost, save)}<button class="btn ${canAfford2(slotCost, save) ? '' : 'off'}" data-act="slot">Add a place</button></div>` : ''}</div>`;
  }
  _wagon() {
    const game = this.g,
      meta = game.meta,
      save = meta.s,
      offer = game.offer;
    if (!offer) {
      return '<div class="f-sheet narrow"><button class="f-x" data-act="close" aria-label="Close">\u2715</button><h2>The wagon is ready</h2><p>Pick a job at the expedition board first: it is the big board across the yard.</p></div>';
    }
    const zone = ZONES[offer.zone],
      job = JOBS[offer.type],
      party = meta.party(),
      guns = save.loadout
        .filter(Boolean)
        .map((id) => `<span class="f-mini">${iconImg(WEAPONS[id].model, '')}${escapeHtml(WEAPONS[id].name)}</span>`)
        .join('');
    return `<div class="f-sheet narrow"><button class="f-x" data-act="close" aria-label="Close">\u2715</button><h2>${escapeHtml(job.name)}: ${escapeHtml(zone.name)}</h2><p class="f-row" style="gap:10px;flex-wrap:wrap">${escapeHtml(job.verb)} \xB7 threat ${threatSkulls(offer.threat)}</p>
      <h3>You carry</h3><div class="f-row" style="flex-wrap:wrap">${guns}<span class="f-mini">${iconImg('pk_medkit', '')}${save.medkits}</span><span class="f-mini">${iconImg('pk_nade', '')}${save.nades}</span></div>
      <h3>With you</h3><div class="f-row" style="flex-wrap:wrap">${party.length ? party.map((mate) => `<span class="f-mini"><img src="${game.portrait(mate)}" style="border-radius:8px;transform:none" alt="">${escapeHtml(mate.name)}</span>`).join('') : `<span class="f-mini">Nobody: alone, +${Math.round((SOLO_BONUS.scrap - 1) * 100)}% scrap</span>`}</div>
      <div class="f-foot"><span class="grow">If you fall you keep ${Math.round(FAIL_KEEP * 100)}% of the scrap you found, and no reward.</span><button class="btn green" data-act="depart">Set out</button></div></div>`;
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
    return `<div class="f-sheet"><h2>${escapeHtml(arg.title)}</h2><p>Pick one. It lasts until you are home.</p><div class="f-cards">${cards}</div>${arg.rerolls > 0 ? `<div class="f-foot"><button class="btn ghost" data-act="perk" data-arg="@reroll">Roll again (${arg.rerolls} left)</button></div>` : ''}</div>`;
  }
  _pause() {
    const game = this.g,
      settings = game.meta.s.settings,
      run = game.run;
    return `<div class="f-sheet narrow"><button class="f-x" data-act="resume" aria-label="Close">\u2715</button><h2>Paused</h2><p>${run ? escapeHtml(run.stepText) : 'At the outpost'}</p>
      <div class="f-set"><span>Mouse speed</span><input type="range" min="0.3" max="2.5" step="0.05" value="${settings.sens}" data-set="sens"><b>${(+settings.sens).toFixed(2)}</b>
      <span>Field of view</span><input type="range" min="60" max="95" step="1" value="${settings.fov}" data-set="fov"><b>${settings.fov}</b></div>
      <div class="f-foot" style="justify-content:flex-start;flex-wrap:wrap"><button class="btn ghost" data-act="toggle" data-arg="sfx">Sound: ${settings.sfx ? 'on' : 'off'}</button><button class="btn ghost" data-act="toggle" data-arg="music">Music: ${settings.music ? 'on' : 'off'}</button><button class="btn ghost" data-act="toggle" data-arg="post">Effects: ${settings.post !== false ? 'full' : 'light'}</button><button class="btn ghost" data-act="toggle" data-arg="tabToggle">Tab map: ${settings.tabToggle ? 'toggle' : 'hold'}</button><button class="btn ghost" data-act="toggle" data-arg="hideNumbers">Damage numbers: ${settings.hideNumbers ? 'off' : 'on'}</button></div>
      <div class="f-foot">${run ? '<button class="btn ghost" data-act="abandon">Give up the expedition</button>' : '<button class="btn ghost" data-act="wipe">Start over</button>'}<span class="grow"></span><button class="btn green" data-act="resume">Back to it</button></div></div>`;
  }
  _result(result) {
    const offer = result.offer,
      zone = ZONES[offer.zone],
      job = JOBS[offer.type],
      bank = result.bank,
      notes = [
        ...bank.unlocks.map(
          (unlock) =>
            `<div class="f-note" style="background:var(--olive)">${iconImg('item_gift', '')}<span>${escapeHtml(unlock.say)}</span></div>`,
        ),
        bank.zoneOpened
          ? `<div class="f-note">${iconImg('item_map', '')}<span>A new land is open: ${escapeHtml(ZONES[bank.zoneOpened].name)}.</span></div>`
          : '',
      ].join('');
    return `<div class="f-sheet narrow"><h2>${result.won ? 'Home safe' : 'Carried home'}</h2><p>${escapeHtml(job.name)} in ${escapeHtml(zone.name)} \xB7 ${fmtClock(result.time)} \xB7 ${result.kills} beasts${result.level > 1 ? ` \xB7 level ${result.level}` : ''}</p>
      <div class="f-table">
        <span>Scrap found</span><b>${result.scrap | 0}</b>
        ${result.won ? `<span>Job reward${bank.lone ? ' (alone: +' + Math.round((SOLO_BONUS.scrap - 1) * 100) + '%)' : ''}</span><b>+${bank.pay}</b>` : `<span>Lost on the way back</span><b>\u2212${bank.lost | 0}</b>`}
        ${bank.shards ? `<span>Shards</span><b>+${bank.shards}</b>` : ''}
        <span class="tot">Banked</span><b>${iconImg('pk_scrap')} ${bank.loot + bank.pay}</b>
      </div>${notes}
      <div class="f-foot"><span class="grow">${result.won ? '' : `You keep ${Math.round(FAIL_KEEP * 100)}% of what you found. A squad can get you back on your feet.`}</span><button class="btn green" data-act="home">Back to the outpost</button></div></div>`;
  }
}
export { Panels };
