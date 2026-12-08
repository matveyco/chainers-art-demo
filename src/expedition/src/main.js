// load order = bundle order (see .work/tools/split.mjs)
import './world/engine.js';
import './core/util.js';
import './core/assets.js';
import './fps/config.js';
import './fps/fps-engine.js';
import './fps/input.js';
import './audio.js';
import './data/seasons.js';
import './world/seasons.js';
import './data/config.js';
import './world/avatar.js';
import './fps/meta.js';
import './fps/solids.js';
import './world/island.js';
import './fps/terrain.js';
import './fps/level.js';
import './fps/fx.js';
import './fps/player.js';
import './fps/shots.js';
import './fps/bake.js';
import './fps/mobs.js';
import './fps/arsenal.js';
import './fps/squad.js';
import './fps/run.js';
import './fps/hud.js';
import './fps/panels.js';
import './fps/game.js';
import { FpsEngine } from './fps/fps-engine.js';
import { SeasonController } from './world/seasons.js';
import { loadChainerTexmap, PortraitStudio } from './world/avatar.js';
import { Game } from './fps/game.js';
import { pick } from './core/util.js';
import { MetaProfile } from './fps/meta.js';
import { AudioManager } from './audio.js';
import { NAME_ADJECTIVES, NAME_NOUNS } from './fps/config.js';
import { InputManager } from './fps/input.js';
import './ui/style.css';
import './fps/fps.css';
import './fps/menus.css';
import './fps/hud.css';
var canvas = document.getElementById('app');
var engine = new FpsEngine(canvas);
var sfx = new AudioManager();
engine.start();
var seasons = (engine.seasons = new SeasonController(engine));
var randomUserName = () => `${pick(NAME_ADJECTIVES)}${pick(NAME_NOUNS)}_${String(Math.floor(1e3 + Math.random() * 9e3))}`;
var loginEl = document.getElementById('login');
var LOGO_HTML = '<div class="logo">Chainer&rsquo;s<small>EXPEDITION</small></div>';
var assetsReady = false;
var loadProgress = 0;
var pendingUser = null;
var POND_TILES = randomUserName();
function renderLogin() {
  const savedUsers = MetaProfile.listUsers().slice(0, 4);
  loginEl.innerHTML = `<div class="box">${LOGO_HTML}
    <p style="margin-top:14px">Beyond the City gate the beasts are waiting. Take a gun and go.</p>
    <div class="name"><b id="lg-name">${POND_TILES}</b><button class="btn ghost sm" id="lg-roll" aria-label="New random name">Reroll</button></div>
    <button class="btn green wide" id="lg-play">${assetsReady ? 'Play' : 'Loading\u2026'}</button>
    ${savedUsers.length ? `<div class="tiny">Continue as</div><div class="saved">${savedUsers.map((user) => `<button class="btn ghost sm" data-user="${user}">${user}</button>`).join('')}</div>` : ''}
    <div id="loading" class="${assetsReady ? 'hide' : ''}"><div class="bar"><i id="lg-bar" style="width:${loadProgress * 100}%"></i></div></div>
    <div class="tiny">A prototype for mouse and keyboard. Test login: a random name, progress saved in this browser.</div>
  </div>`;
  loginEl.querySelector('#lg-roll').onclick = () => {
    POND_TILES = randomUserName();
    sfx.play('click');
    renderLogin();
  };
  loginEl.querySelector('#lg-play').onclick = () => onPlay(POND_TILES);
  loginEl.querySelectorAll('[data-user]').forEach((btn) => {
    btn.onclick = () => onPlay(btn.dataset.user);
  });
}
function onPlay(user) {
  sfx.play('open');
  if (!assetsReady) {
    pendingUser = user;
    const playBtn = loginEl.querySelector('#lg-play');
    if (playBtn) {
      playBtn.textContent = 'Loading\u2026';
    }
    return;
  }
  startGame(user);
}
(async function () {
  let savedUser = null;
  try {
    savedUser = sessionStorage.getItem('chainers_fps_user');
  } catch {}
  if (savedUser) {
    loginEl.innerHTML = `<div class="box">${LOGO_HTML}<div id="loading"><div class="bar"><i id="lg-bar" style="width:0%"></i></div></div></div>`;
  } else {
    renderLogin();
  }
  await engine.loadManifest();
  sfx.list(engine.manifest.sfx);
  await Promise.all([
    engine.loadAssets((progress) => {
      loadProgress = progress;
      const bar = document.getElementById('lg-bar');
      if (bar) {
        bar.style.width = (progress * 100).toFixed(0) + '%';
      }
    }),
    loadChainerTexmap(),
  ]);
  assetsReady = true;
  if (savedUser) {
    startGame(savedUser);
  } else {
    if (pendingUser) {
      startGame(pendingUser);
    } else {
      renderLogin();
    }
  }
})();
let started = false;
function startGame(user) {
  // a second click on Play while the game is starting must not build a second Game
  if (started) return;
  started = true;
  try {
    sessionStorage.setItem('chainers_fps_user', user);
  } catch {}
  const meta = new MetaProfile(user).load(),
    studio = new PortraitStudio(160),
    input = new InputManager(canvas),
    game = new Game({
      engine: engine,
      seasons: seasons,
      input: input,
      sfx: sfx,
      meta: meta,
      studio: studio,
    });
  studio.load(engine.manifest.models.filter((model) => model === 'chainer' || model.startsWith('acc_'))).then(() => {
    game.hud.v.mates = null;
  });
  if (meta.s.settings.post !== false) {
    engine.postFx();
  } else {
    engine.app.graphicsDevice.maxPixelRatio = 1;
  }
  window.__fps = {
    game: game,
    engine: engine,
    meta: meta,
    input: input,
    sfx: sfx,
    seasons: seasons,
    get run() {
      return game.run;
    },
    get player() {
      return game.player;
    },
    get mobs() {
      return game.mobs;
    },
    get arsenal() {
      return game.arsenal;
    },
    get level() {
      return game.level;
    },
  };
  // the login card fades out first; the loading title waits for it (Game.loading)
  loginEl.classList.add('out');
  game.toOutpost(true);
  setTimeout(() => {
    loginEl.style.display = 'none';
  }, 600);
  // not under a card that wants the mouse (the result of an expedition left mid-way)
  setTimeout(() => {
    if (!game.panels.open) input.lock();
  }, 120);
}
