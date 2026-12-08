// Paste into the page (or run through the browser tools) to drive Chainers Expedition from script:
// logs in, switches input to bot mode, puts the player on the outpost range and adds small helpers on window.
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 40 && !window.__fps; i++) {
    const play = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Play');
    if (play) play.click();
    await sleep(300);
  }
  await sleep(1500);
  const f = window.__fps;
  f.input.bot = true;
  f.player.place(30, -6, -90);
  f.player.invuln = 1e9;
  f.arsenal.free = true;
  window.__frames = (n) =>
    new Promise((r) => {
      let k = 0;
      const h = () => {
        if (++k >= n) {
          f.engine.app.off('update', h);
          r();
        }
      };
      f.engine.app.on('update', h);
      setTimeout(() => {
        f.engine.app.off('update', h);
        r();
      }, 4000);
    });
  window.__aimAt = (x, y, z) => {
    const e = f.player.eyePos(),
      dx = x - e.x,
      dy = y - e.y,
      dz = z - e.z;
    f.player.yaw = Math.atan2(-dx, -dz);
    f.player.pitch = Math.atan2(dy, Math.hypot(dx, dz));
  };
  // Fires and then slows the whole app to 2 % so the shot frame can be captured.
  window.__slowShot = async (frames = 2) => {
    f.input.set('fire', true);
    await window.__frames(frames);
    f.engine.app.timeScale = 0.02;
    f.input.set('fire', false);
  };
  // A beast held still in front of the player.
  window.__dummy = async (type, dist = 8) => {
    const p = f.player.pos,
      fw = f.player.aim();
    const mob = f.mobs.spawn(type, p.x + fw.x * dist, p.z + fw.z * dist, { yaw: 90 });
    await window.__frames(60);
    mob.stunT = 1e9;
    f.mobs._set && f.mobs._set(mob, 'stun');
    return mob;
  };
  return 'ready';
})();
