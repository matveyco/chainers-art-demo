// Paste into the page (or run through the browser tools) to drive the HUD from script: logs in, bot input,
// and helpers to start a mission of any land and type, aim, freeze, magnify a region for a screenshot, and
// measure what the HUD costs per frame.
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 60 && !window.__fps; i++) {
    const play = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Play');
    if (play) play.click();
    await sleep(300);
  }
  await sleep(1200);
  const f = window.__fps;
  f.input.bot = true;
  window.__sleep = sleep;
  // __mission('marsh', 'boss', 2): a mission of that land, job and threat, started at once, all guns owned.
  window.__mission = async (zone = 'woods', type = 'hunt', threat = 2, seed = 4242) => {
    const s = f.meta.s;
    for (const w of ['nailer', 'shotgun', 'rifle', 'caster', 'launcher', 'arc']) s.weapons[w] = 2;
    s.loadout = ['revolver', 'nailer', 'shotgun'];
    s.medkits = 2;
    s.nades = 1;
    f.game.offer = { id: 'test', zone, type, threat, seed, reward: 100, shard: 1 };
    f.game.depart();
    await sleep(400);
    f.player.invuln = 1e9;
    return f.game.mode;
  };
  // Picks the first card of any perk sheet that opened (level-ups pause the game).
  window.__perks = async () => {
    const p = f.game.panels;
    for (let n = 0; p.open === 'perk' && n < 6; n++) {
      const b = document.querySelector('#f-panel [data-act="perk"]');
      if (b) b.click();
      await sleep(120);
    }
  };
  window.__aimAt = (m, dy0 = 0) => {
    const c = f.mobs.centre(m),
      e = f.player.eyePos(),
      dx = c.x - e.x,
      dy = c.y + dy0 - e.y,
      dz = c.z - e.z;
    f.player.yaw = Math.atan2(-dx, -dz);
    f.player.pitch = Math.atan2(dy, Math.hypot(dx, dz));
  };
  // A beast held still in front of the player.
  window.__dummy = async (type, dist = 10, side = 0) => {
    const p = f.player.pos,
      fw = f.player.aim();
    const mob = f.mobs.spawn(type, p.x + fw.x * dist - fw.z * side, p.z + fw.z * dist + fw.x * side, { yaw: 90 });
    await sleep(700);
    mob.stunT = 1e9;
    f.mobs._set(mob, 'stun');
    return mob;
  };
  // Magnifies the page round (x, y) with a CSS transform (layout untouched) so a small pane shows detail.
  window.__mag = (x, y, k = 3) => {
    const r = document.documentElement;
    r.style.transformOrigin = `${x}px ${y}px`;
    r.style.transform = `scale(${k})`;
  };
  window.__unmag = () => (document.documentElement.style.transform = '');
  // Average cost of Hud.frame in ms over n frames (wraps the method while it runs).
  window.__hudCost = async (n = 300) => {
    const hud = f.game.hud,
      orig = hud.frame;
    let sum = 0,
      k = 0,
      worst = 0;
    hud.frame = function (dt) {
      const t0 = performance.now();
      orig.call(this, dt);
      const t = performance.now() - t0;
      sum += t;
      worst = Math.max(worst, t);
      k++;
    };
    while (k < n) await sleep(50);
    hud.frame = orig;
    return { avg: +(sum / k).toFixed(3), worst: +worst.toFixed(2), frames: k };
  };
  // CPU cost of whole frames driven by hand: engine tick (game, HUD writes) plus a forced style and layout flush,
  // so the HUD's DOM work is counted even when the pane is hidden and requestAnimationFrame does not run.
  window.__tickCost = async (n = 300) => {
    const app = f.engine.app,
      times = [];
    if (window.__pump) clearInterval(window.__pump);
    for (let i = 0; i < n; i++) {
      const t0 = performance.now();
      app.tick(t0);
      void document.body.offsetHeight;
      times.push(performance.now() - t0);
      if (i % 20 === 19) await sleep(0);
    }
    times.sort((a, b) => a - b);
    return {
      avg: +(times.reduce((a, b) => a + b, 0) / n).toFixed(2),
      p50: +times[n >> 1].toFixed(2),
      p95: +times[Math.floor(n * 0.95)].toFixed(2),
    };
  };
  // Hidden pane: drive the engine from a timer.
  window.__pumpOn = () => {
    if (window.__pump) clearInterval(window.__pump);
    window.__pump = setInterval(() => f.engine.app.tick(performance.now()), 16);
  };
  // Average whole-frame time (requestAnimationFrame deltas) over n frames.
  window.__frameTime = (n = 240) =>
    new Promise((r) => {
      const ts = [];
      const tick = (t) => {
        ts.push(t);
        if (ts.length > n) {
          const d = ts
            .slice(1)
            .map((v, i) => v - ts[i])
            .sort((a, b) => a - b);
          r({ avg: +(d.reduce((a, b) => a + b, 0) / d.length).toFixed(2), p95: +d[Math.floor(d.length * 0.95)].toFixed(2) });
        } else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  return 'ready';
})();
