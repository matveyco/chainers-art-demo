import { clamp } from '../core/util.js';
import { iconUrl } from '../core/assets.js';
import { WEAPONS, xpToNext, PERKS } from './config.js';
import { KEY_LABELS } from './input.js';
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
var DEG = Math.PI / 180;
// Hit markers: one shape and colour per kind; a stronger kind is never overwritten by a weaker one landing in the
// same moment (pellets, pierce, blasts). Driven from script, so it still shows when the OS asks for reduced motion.
var MARKER_KIND = { '': 'body', body: 'body', hit: 'body', crit: 'head', head: 'head', weak: 'head', armor: 'armor', kill: 'kill' };
var MARKER_RANK = { body: 0, armor: 1, head: 2, kill: 3 };
var MARKER_TIME = { body: 0.16, armor: 0.2, head: 0.24, kill: 0.46 };
var NUMBER_RANK = { '': 0, armor: 1, crit: 2, kill: 3 };
class Hud {
  constructor(game) {
    this.g = game;
    const uiRoot = document.getElementById('ui'),
      root = (this.el = document.createElement('div'));
    root.className = 'f-hud';
    root.innerHTML = `
      <div id="f-pain" class="f-keep"></div><div id="f-scope"></div><div id="f-marks"></div><div id="f-nums"></div><div id="f-arcs"></div>
      <div id="f-cross"><i></i><i></i><i></i><i></i><i></i><u></u></div><div id="f-hitm"><i></i><i></i><i></i><i></i><b></b></div>
      <div id="f-tgt" class="hide"><span></span><div class="f-bar"><i></i></div></div>
      <div id="f-combo" class="hide"><b></b><small>streak</small><div class="f-bar"><i></i></div></div>
      <div id="f-squad"></div>
      <div id="f-top"><div id="f-compass"></div><div id="f-goal" class="hide"></div><div id="f-boss" class="hide"><span></span><div class="f-bar"><i></i></div></div></div>
      <div id="f-res"><div class="f-mini" id="f-scrap">${iconImg('pk_scrap', '')}<b>0</b></div><div class="f-mini" id="f-shard">${iconImg('pk_shard', '')}<b>0</b></div><div id="f-xp" class="hide"><span>Level <b>1</b></span><div class="f-bar"><i></i></div></div><div id="f-perks"></div></div>
      <div id="f-vital">
        <div class="f-row"><div class="f-pips" id="f-dash"></div><span class="f-key" style="opacity:.9">Q</span></div>
        <div class="f-bars">${iconImg('item_heart', '')}<div class="f-bar sh"><i></i></div><span class="f-num sm" id="f-shn">0</span><div class="f-bar" id="f-hpb"><u></u><i></i></div><span class="f-num" id="f-hpn">100</span></div>
        <div class="f-row"><div class="f-mini" id="f-med">${iconImg('pk_medkit', '')}<b>0</b>${keyCap('heal')}</div><div class="f-mini" id="f-nade">${iconImg('pk_nade', '')}<b>0</b>${keyCap('grenade')}</div></div>
      </div>
      <div id="f-gun"><div class="f-slots" id="f-slots"></div><div class="f-ammo" id="f-ammo"><img alt=""><div><div class="nm"></div><div class="mag"><span>0</span><small></small></div><div class="f-bar"><i></i></div></div></div></div>
      <div id="f-prompt" class="hide"></div><div id="f-toasts"></div><div id="f-banner"><b></b><small></small></div><div id="f-hint" class="hide"></div>`;
    uiRoot.appendChild(root);
    const pick = (sel) => root.querySelector(sel);
    this.d = {
      cross: pick('#f-cross'),
      hitm: pick('#f-hitm'),
      pain: pick('#f-pain'),
      scope: pick('#f-scope'),
      marks: pick('#f-marks'),
      nums: pick('#f-nums'),
      arcs: pick('#f-arcs'),
      squad: pick('#f-squad'),
      compass: pick('#f-compass'),
      goal: pick('#f-goal'),
      boss: pick('#f-boss'),
      scrap: pick('#f-scrap'),
      shard: pick('#f-shard'),
      xp: pick('#f-xp'),
      perks: pick('#f-perks'),
      dash: pick('#f-dash'),
      sh: pick('.f-bar.sh > i'),
      shn: pick('#f-shn'),
      hpb: pick('#f-hpb'),
      hpn: pick('#f-hpn'),
      med: pick('#f-med'),
      nade: pick('#f-nade'),
      slots: pick('#f-slots'),
      ammo: pick('#f-ammo'),
      tgt: pick('#f-tgt'),
      combo: pick('#f-combo'),
      prompt: pick('#f-prompt'),
      toasts: pick('#f-toasts'),
      banner: pick('#f-banner'),
      hint: pick('#f-hint'),
    };
    this.v = {};
    this.nums = [];
    this.numPool = [];
    this.markEls = [];
    this.painT = 0;
    this.bossMob = null;
    this.hintQ = null;
    this._compassTicks();
  }
  _set(key, value, apply) {
    if (this.v[key] !== value) {
      this.v[key] = value;
      apply(value);
    }
  }
  _compassTicks() {
    let compass = this.d.compass,
      labels = ['N', '', '', 'E', '', '', 'S', '', '', 'W', '', ''],
      html = '';
    for (let i = 0; i < 12; i++) {
      html += labels[i] ? `<b data-a="${i * 30}">${labels[i]}</b>` : `<b class="tick" data-a="${i * 30}"></b>`;
    }
    compass.innerHTML = html;
    this.ticks = [...compass.querySelectorAll('b')].map((el) => ({
      e: el,
      a: +el.dataset.a,
    }));
    this.cmarks = [];
  }
  frame(dt) {
    const game = this.g,
      player = game.player,
      arsenal = game.arsenal,
      dom = this.d,
      run = game.run,
      engine = game.engine,
      live = game.mode !== 'boot';
    this._set('off', !live || game.cinematic, (off) => this.el.classList.toggle('off', off));
    if (!live) {
      return;
    }
    const weapon = arsenal.W;
    if (weapon) {
      const fov = engine.camera.camera.fov,
        gap = (Math.tan(arsenal.spread * DEG) / Math.tan(fov * 0.5 * DEG)) * (window.innerHeight / 2);
      this._set('gap', Math.round(clamp(gap, 3, 90)), (px) => dom.cross.style.setProperty('--gap', px + 'px'));
      this._set('scoped', !!arsenal.scoped, (on) => {
        dom.scope.classList.toggle('on', on);
        dom.cross.classList.toggle('gone', on);
      });
      this._set('lines', arsenal.ads > 0.6 && !(weapon.pellets > 1) && weapon.kind !== 'beam', (hide) =>
        dom.cross.classList.toggle('hide-lines', hide),
      );
      // A shotgun's cone reads better as a ring than as four far-apart ticks.
      this._set('ring', weapon.pellets > 1, (on) => dom.cross.classList.toggle('ring', on));
      const onTarget = !!this.tgtMob && this.tgtMob.alive && this.tgtT > 1.05;
      this._set('ontgt', onTarget, (on) => dom.cross.classList.toggle('on', on));
    }
    this._hitm(dt);
    const stats = player.stats,
      hp = Math.max(0, Math.ceil(player.hp));
    this._set('hp', hp, (value) => {
      dom.hpn.textContent = value;
    });
    this._set('hpw', Math.round((player.hp / stats.hp) * 200), (w) => {
      const pct = w / 2 + '%';
      dom.hpb.querySelector('i').style.width = pct;
      dom.hpb.querySelector('u').style.width = pct;
    });
    this._set('low', player.hp < stats.hp * 0.3 && !player.dead, (low) => {
      dom.hpb.classList.toggle('low', low);
      dom.pain.classList.toggle('low', low);
    });
    this._set('sh', Math.ceil(player.shield), (value) => {
      dom.shn.textContent = value;
    });
    this._set('shw', stats.shield > 0 ? Math.round((player.shield / stats.shield) * 200) : 0, (width) => {
      dom.sh.style.width = width / 2 + '%';
    });
    this._set('dashN', stats.dashCharges, (count) => {
      dom.dash.innerHTML = '<b><i></i></b>'.repeat(count);
    });
    const pips = dom.dash.children;
    for (let i = 0; i < pips.length; i++) {
      const fill = i < player.dashCharges ? 1 : i === player.dashCharges ? clamp(1 - player.dashCool / 2.4, 0, 1) : 0,
        steps = Math.round(fill * 20);
      if (pips[i]._k !== steps) {
        pips[i]._k = steps;
        pips[i].firstChild.style.transform = `scaleX(${steps / 20})`;
      }
    }
    this._set('med', arsenal.medkits, (count) => {
      dom.med.querySelector('b').textContent = count;
      dom.med.classList.toggle('none', count <= 0);
    });
    this._set('nade', arsenal.nades, (count) => {
      dom.nade.querySelector('b').textContent = count;
      dom.nade.classList.toggle('none', count <= 0);
    });
    if (weapon) {
      const ammo = arsenal.ammo[weapon.id];
      this._set('gun', weapon.id, () => {
        dom.ammo.querySelector('img').src = iconUrl(weapon.model);
        dom.ammo.querySelector('.nm').textContent = weapon.name;
      });
      const mag = weapon.kind === 'beam' ? Math.round(ammo.mag) + '%' : arsenal.free ? '\u221E' : ammo.mag;
      this._set('mag', mag, (text) => {
        dom.ammo.querySelector('.mag span').textContent = text;
      });
      this._set('res', weapon.kind === 'beam' || arsenal.free ? '' : ammo.reserve === 1 / 0 ? '/ \u221E' : '/ ' + ammo.reserve, (text) => {
        dom.ammo.querySelector('small').textContent = text;
      });
      this._set('alow', !arsenal.free && ammo.mag <= weapon.mag * 0.25, (low) => dom.ammo.classList.toggle('low', low));
      const reloading = arsenal.state === 'reload';
      this._set('re', reloading, (on) => dom.ammo.classList.toggle('re', on));
      const bar = reloading ? clamp(arsenal.t / arsenal.reloadT, 0, 1) : weapon.kind === 'beam' ? ammo.mag / weapon.mag : 0;
      this._set('rebar', Math.round(bar * 50), (width) => {
        dom.ammo.querySelector('.f-bar').style.visibility = width > 0 ? 'visible' : 'hidden';
        dom.ammo.querySelector('.f-bar > i').style.width = width * 2 + '%';
      });
      this._set('slots', arsenal.slots.join('|') + arsenal.cur, () => {
        dom.slots.innerHTML = arsenal.slots
          .map((weaponId, slot) =>
            weaponId
              ? `<div class="f-slot ${slot === arsenal.cur ? 'on' : ''}"><span class="f-key">${slot + 1}</span>${iconImg(WEAPONS[weaponId].model, '')}</div>`
              : '',
          )
          .join('');
      });
    }
    this._set('scrap', (run ? run.scrap : game.meta.s.scrap) | 0, (value) => {
      dom.scrap.querySelector('b').textContent = value;
    });
    this._set('shard', run ? run.shard : game.meta.s.shard, (value) => {
      dom.shard.querySelector('b').textContent = value;
    });
    this._set('xpon', !!run, (on) => dom.xp.classList.toggle('hide', !on));
    if (run) {
      this._set('lvl', run.level, (value) => {
        dom.xp.querySelector('b').textContent = value;
      });
      this._set('xpw', Math.round((run.xp / xpToNext(run.level)) * 50), (width) => {
        dom.xp.querySelector('.f-bar > i').style.width = width * 2 + '%';
      });
      this._set(
        'perks',
        Object.entries(run.perks)
          .map(([id, stacks]) => id + stacks)
          .join(','),
        () => {
          dom.perks.innerHTML = Object.keys(run.perks)
            .map((id) => iconImg(PERKS[id].icon, ''))
            .join('');
        },
      );
    } else {
      this._set('perks', '', () => {
        dom.perks.innerHTML = '';
      });
    }
    const goal = run ? run.stepText : game.goalText(),
      nearest = this._nearestGoal();
    this._set('goal', goal + '|' + (nearest ? Math.round(nearest.d / 5) : ''), () => {
      dom.goal.classList.toggle('hide', !goal);
      dom.goal.innerHTML = `<i></i><span>${escapeHtml(goal)}</span>${nearest ? `<small>${Math.round(nearest.d)} m</small>` : ''}`;
    });
    this._compass();
    this._marks();
    this._squad();
    this._boss();
    this._target(dt);
    const combo = run && run.combo >= 3 ? run.combo : 0;
    this._set('combo', combo, (count) => {
      dom.combo.classList.toggle('hide', !count);
      if (count) {
        dom.combo.querySelector('b').textContent = '\xD7' + count;
        dom.combo.classList.toggle('hot', count >= 5);
        dom.combo.classList.remove('pop');
        dom.combo.offsetWidth;
        dom.combo.classList.add('pop');
      }
    });
    if (combo) {
      this._set('combow', Math.round(clamp(run.comboT / 3.5, 0, 1) * 50), (width) => {
        dom.combo.querySelector('.f-bar > i').style.width = width * 2 + '%';
      });
    }
    this._nums(dt);
    if (this.painT > 0) {
      this.painT -= dt;
      if (this.painT <= 0) {
        dom.pain.classList.remove('hit', 'shield');
      }
    }
  }
  _nearestGoal() {
    let game = this.g,
      player = game.player,
      marks = game.marks(),
      best = null;
    for (const mark of marks) {
      if (mark.kind !== 'goal') continue;
      const dist = Math.hypot(mark.x - player.pos.x, mark.z - player.pos.z);
      if (!best || dist < best.d) {
        best = {
          m: mark,
          d: dist,
        };
      }
    }
    return best;
  }
  _compass() {
    const game = this.g,
      player = game.player,
      compass = this.d.compass,
      width = compass.clientWidth || 520,
      heading = (((-player.yaw / DEG) % 360) + 360) % 360,
      span = 150;
    for (const tick of this.ticks) {
      const delta = ((tick.a - heading + 540) % 360) - 180,
        px = Math.round(width / 2 + (delta / span) * width);
      if (tick._x !== px) {
        tick._x = px;
        tick.e.style.left = px + 'px';
        tick.e.style.display = Math.abs(delta) > span / 2 + 6 ? 'none' : '';
      }
    }
    let marks = game.marks(),
      mobs = game.mobs.list,
      used = 0,
      place = (x, z, cls) => {
        let el = this.cmarks[used];
        if (!el) {
          el = document.createElement('div');
          compass.appendChild(el);
          this.cmarks.push(el);
        }
        const bearing = (Math.atan2(x - player.pos.x, -(z - player.pos.z)) / DEG + 360) % 360,
          delta = ((bearing - heading + 540) % 360) - 180;
        el.className = 'm ' + cls;
        el.style.display = '';
        el.style.left = Math.round(width / 2 + (clamp(delta, -span / 2, span / 2) / span) * width) + 'px';
        used++;
      };
    for (const mark of marks) {
      place(mark.x, mark.z, mark.kind === 'goal' ? 'goal' : 'side');
    }
    let foes = 0;
    for (const mob of mobs) {
      if (foes >= 8) break;
      if (!mob.alive || mob.state === 'idle' || (mob.x - player.pos.x) ** 2 + (mob.z - player.pos.z) ** 2 > 1600) continue;
      place(mob.x, mob.z, 'foe');
      foes++;
    }
    for (let i = used; i < this.cmarks.length; i++) {
      if (this.cmarks[i].style.display !== 'none') {
        this.cmarks[i].style.display = 'none';
      }
    }
  }
  _marks() {
    let game = this.g,
      engine = game.engine,
      player = game.player,
      marks = game.marks(),
      layer = this.d.marks,
      vw = window.innerWidth,
      vh = window.innerHeight,
      used = 0;
    for (const mark of marks) {
      const dist = Math.hypot(mark.x - player.pos.x, mark.z - player.pos.z);
      if ((mark.kind !== 'goal' && mark.kind !== 'focus' && dist > 46) || (dist < 4 && mark.kind !== 'focus')) continue;
      let el = this.markEls[used];
      if (!el) {
        el = document.createElement('div');
        el.innerHTML = '<i></i><span></span>';
        layer.appendChild(el);
        this.markEls.push(el);
      }
      let wy = mark.wy !== void 0 ? mark.wy : game.level.heightAt(mark.x, mark.z) + (mark.y || 2),
        scr = engine.toScreen(mark.x, wy, mark.z),
        edge = false,
        sx,
        sy;
      if (scr && scr.x > 30 && scr.x < vw - 30 && scr.y > 60 && scr.y < vh - 110) {
        sx = scr.x;
        sy = scr.y;
      } else if (mark.kind === 'goal') {
        const ang = Math.atan2(mark.x - player.pos.x, -(mark.z - player.pos.z)) + player.yaw,
          rad = Math.min(vw, vh) * 0.42;
        sx = vw / 2 + Math.sin(ang) * rad * (vw / vh) * 0.9;
        sy = vh / 2 - Math.cos(ang) * rad;
        sx = clamp(sx, 40, vw - 40);
        sy = clamp(sy, 90, vh - 140);
        edge = true;
      } else continue;
      el.className =
        'f-mark ' +
        (mark.kind === 'goal' ? '' : mark.kind === 'mate' ? 'mate' : mark.kind === 'focus' ? 'focus' : 'side') +
        (edge ? ' edge' : '');
      el.style.display = '';
      el.style.left = Math.round(sx) + 'px';
      el.style.top = Math.round(sy) + 'px';
      const text = mark.kind === 'focus' ? '' : (mark.label ? mark.label + ' \xB7 ' : '') + Math.round(dist) + ' m';
      if (el._t !== text) {
        el._t = text;
        el.lastChild.textContent = text;
      }
      used++;
    }
    for (let i = used; i < this.markEls.length; i++) {
      if (this.markEls[i].style.display !== 'none') {
        this.markEls[i].style.display = 'none';
      }
    }
  }
  _squad() {
    const game = this.g,
      mates = game.squad.mates.filter((mate) => !mate.caged),
      box = this.d.squad;
    this._set('mates', mates.map((mate) => mate.chainer.id + (mate.down ? 'd' : '')).join(',') + game.squad.order, () => {
      box.innerHTML =
        mates
          .map(
            (mate) =>
              `<div class="f-mate ${mate.down ? 'down' : ''}" data-id="${mate.chainer.id}"><img src="${game.portrait(mate.chainer)}" alt=""><span>${escapeHtml(mate.name)} <small>${mate.down ? 'down' : mate.role.name}</small></span><div class="f-bar"><i></i></div></div>`,
          )
          .join('') +
        (mates.length
          ? `<div id="f-order">${keyCap('order')} ${game.squad.order === 'hold' ? 'Holding here' : 'Following you'}</div>`
          : '');
      this.mateBars = [...box.querySelectorAll('.f-mate .f-bar > i')];
    });
    if (this.mateBars) {
      mates.forEach((mate, i) => {
        const bar = this.mateBars[i];
        if (!bar) {
          return;
        }
        const width = Math.round((mate.hp / mate.maxHp) * 50);
        if (bar._w !== width) {
          bar._w = width;
          bar.style.width = width * 2 + '%';
        }
      });
    }
  }
  boss(mob) {
    this.bossMob = mob;
  }
  target(mob) {
    if (mob) {
      this.tgtMob = mob;
      this.tgtT = 1.2;
    }
  }
  _target(dt) {
    const box = this.d.tgt;
    this.tgtT = (this.tgtT || 0) - dt;
    const mob = this.tgtMob,
      show = !!mob && mob.alive && this.tgtT > 0;
    this._set('tgton', show ? mob.id : 0, (id) => {
      box.classList.toggle('hide', !id);
      if (id) {
        box.querySelector('span').textContent = (mob.alpha ? 'Pack leader \xB7 ' : '') + mob.def.name;
        box.classList.toggle('elite', !!(mob.def.elite || mob.alpha));
      }
    });
    if (show) {
      this._set('tgtw', Math.round((mob.hp / mob.maxHp) * 100), (pct) => {
        box.querySelector('.f-bar > i').style.width = pct + '%';
      });
    }
  }
  _boss() {
    const mob = this.bossMob,
      box = this.d.boss,
      show = !!mob && mob.hp > 0;
    this._set('bosson', show ? mob.id : 0, (id) => {
      box.classList.toggle('hide', !id);
      if (id) {
        box.querySelector('span').textContent = mob.def.name;
      }
    });
    if (show) {
      this._set('bossw', Math.round((mob.hp / mob.maxHp) * 200), (width) => {
        box.querySelector('.f-bar > i').style.width = width / 2 + '%';
      });
    }
  }
  // kind: 'body' ('' or 'hit'), 'head' ('crit'), 'armor', 'kill'.
  hitmarker(kind = '') {
    kind = MARKER_KIND[kind] || 'body';
    const cur = this.hm;
    if (cur && cur.t < 0.05 && MARKER_RANK[cur.kind] > MARKER_RANK[kind]) return;
    this.hm = { kind, t: 0, dur: MARKER_TIME[kind] };
    if (this.d.hitm.className !== kind) this.d.hitm.className = kind;
  }
  _hitm(dt) {
    const hm = this.hm,
      el = this.d.hitm;
    if (!hm) return;
    hm.t += dt;
    const k = hm.t / hm.dur;
    if (k >= 1) {
      this.hm = null;
      el.style.opacity = '0';
      return;
    }
    // Pops out on the hit frame and snaps in; a kill starts larger, holds, then fades.
    const kill = hm.kind === 'kill',
      snap = Math.min(1, hm.t / (kill ? 0.09 : 0.06)),
      from = kill ? 1.9 : hm.kind === 'head' ? 1.55 : 1.35,
      to = kill ? 1.1 : 1,
      scale = from + (to - from) * (1 - (1 - snap) * (1 - snap)),
      hold = kill ? 0.6 : 0.45;
    el.style.transform = `scale(${scale.toFixed(3)})`;
    el.style.opacity = k < hold ? '1' : (1 - (k - hold) / (1 - hold)).toFixed(3);
  }
  // Floating damage. Hits on the same target (key) or the same spot within 0.45 s grow one number instead of
  // stacking new ones: one number per beast per burst.
  number(x, y, z, value, kind = '', key = null) {
    for (const num of this.nums) {
      if (num.t > 0.45) continue;
      const same = key ? num.key === key : !num.key && Math.hypot(num.x0 - x, num.y0 - y, num.z0 - z) < 0.8;
      if (!same) continue;
      num.v += value;
      num.e.textContent = Math.round(num.v);
      // Re-anchor on the latest hit (a beast moves while it is sprayed) and rise again, so a long burst never
      // lets the number fall through the ground.
      const rise = clamp(num.y - num.y0, 0.2, 0.7);
      num.x += x - num.x0;
      num.z += z - num.z0;
      num.x0 = x;
      num.y0 = y;
      num.z0 = z;
      num.y = y + rise;
      num.vy = Math.max(num.vy, 0.9);
      if ((NUMBER_RANK[kind] || 0) > (NUMBER_RANK[num.kind] || 0)) {
        num.kind = kind;
        num.e.className = 'f-dn ' + kind;
      }
      num.pop = 0;
      num.t = Math.min(num.t, 0.15);
      num.life = kind === 'kill' ? 1.1 : num.life;
      return;
    }
    let el = this.numPool.pop();
    if (!el) {
      el = document.createElement('div');
      this.d.nums.appendChild(el);
    }
    el.className = 'f-dn ' + kind;
    el.textContent = Math.round(value);
    el.style.display = '';
    this.nums.push({
      e: el,
      key: key,
      kind: kind,
      v: value,
      x0: x,
      y0: y,
      z0: z,
      x: x + (Math.random() - 0.5) * 0.3,
      y: y + 0.2,
      z: z + (Math.random() - 0.5) * 0.3,
      t: 0,
      pop: 0,
      life: kind === 'kill' ? 1.1 : 0.8,
      vy: 1.4 + Math.random() * 0.5,
      vx: (Math.random() - 0.5) * 0.8,
    });
    if (this.nums.length > 26) {
      const oldest = this.nums.shift();
      oldest.e.style.display = 'none';
      this.numPool.push(oldest.e);
    }
  }
  _nums(dt) {
    const engine = this.g.engine;
    for (let i = this.nums.length - 1; i >= 0; i--) {
      const num = this.nums[i];
      num.t += dt;
      num.pop += dt;
      num.vy -= 2.2 * dt;
      num.y = Math.max(num.y0, num.y + num.vy * dt);
      const scr = num.t < num.life ? engine.toScreen(num.x, num.y, num.z) : null;
      if (!scr) {
        num.e.style.display = 'none';
        this.numPool.push(num.e);
        this.nums.splice(i, 1);
        continue;
      }
      const scale = num.pop < 0.08 ? 1.6 - (num.pop / 0.08) * 0.6 : 1,
        fadeFrom = num.life - 0.25;
      num.e.style.transform = `translate(${Math.round(scr.x + num.vx * num.t * 30)}px, ${Math.round(scr.y)}px) translate(-50%, -50%) scale(${scale.toFixed(2)})`;
      num.e.style.opacity = num.t > fadeFrom ? String(Math.max(0, 1 - (num.t - fadeFrom) / 0.25)) : '1';
    }
  }
  hurt(angle, onShield) {
    const dom = this.d;
    dom.pain.classList.remove('hit', 'shield');
    dom.pain.offsetWidth;
    dom.pain.classList.add(onShield ? 'shield' : 'hit');
    this.painT = 0.14;
    if (angle == null) {
      return;
    }
    const arc = document.createElement('div');
    arc.className = 'f-arc';
    arc.style.transform = `rotate(${(angle / DEG).toFixed(0)}deg)`;
    dom.arcs.appendChild(arc);
    setTimeout(() => arc.remove(), 1150);
  }
  toast(text, kind = '') {
    const el = document.createElement('div');
    el.className = 'f-toast ' + kind;
    el.textContent = text;
    this.d.toasts.prepend(el);
    for (; this.d.toasts.children.length > 4; ) {
      this.d.toasts.lastChild.remove();
    }
    setTimeout(() => el.remove(), 2700);
  }
  banner(title, sub = '') {
    const el = this.d.banner;
    el.querySelector('b').textContent = title;
    el.querySelector('small').textContent = sub;
    el.classList.remove('go');
    el.offsetWidth;
    el.classList.add('go');
  }
  gain(what) {
    const el = what === 'shard' ? this.d.shard : this.d.scrap;
    el.classList.remove('pop');
    el.offsetWidth;
    el.classList.add('pop');
  }
  prompt(use, progress = 0, blocked = null) {
    const el = this.d.prompt,
      key = use ? use.label + '|' + (blocked || '') : '';
    this._set('prompt', key, () => {
      el.classList.toggle('hide', !use);
      el.classList.toggle('no', !!blocked);
      if (use) {
        el.innerHTML = blocked
          ? escapeHtml(blocked)
          : `${keyCap('use')}<span>${escapeHtml(use.label)}</span>${use.hold > 0.45 ? '<div class="f-bar"><i></i></div>' : ''}`;
      }
    });
    if (use && !blocked) {
      const bar = el.querySelector('.f-bar > i');
      if (bar) {
        bar.style.width = Math.round(progress * 100) + '%';
      }
    }
  }
  hint(text) {
    const el = this.d.hint;
    this._set('hint', text || '', (html) => {
      el.classList.toggle('hide', !html);
      el.innerHTML = html;
    });
  }
}
export { iconImg, keyCap, escapeHtml, Hud };
