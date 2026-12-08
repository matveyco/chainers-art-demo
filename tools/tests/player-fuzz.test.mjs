// Fuzz test: random input on generated maps full of props; counts the times the player ends up
// inside a prop (centre inside its footprint with the feet below its top) and frames with the feet
// below the height field.
//   node tests/player-fuzz.test.mjs [--minutes 4] [--maps 6] [--fps 10,30,60,144] [--centre-y0] [--src <dir>]
import { loadGame, arg } from './lib/load.mjs';
import { makeLevel, makePlayer, rng } from './lib/rig.mjs';
import { makeTerrain, scatterProps, insideFootprint } from './lib/maps.mjs';

const src = arg('src');
const minutes = Number(arg('minutes', 4));
const maps = Number(arg('maps', 6));
const rates = arg('fps', '10,30,60,144').split(',').map(Number);
// props bottomed at the ground under their centre, as the shipped level placed them
const centreY0 = process.argv.includes('--centre-y0');
const game = await loadGame(src);

function fuzzMap(mapIndex, fps) {
  const terrain = makeTerrain(game);
  terrain.shape({ seed: 1000 + mapIndex, rough: mapIndex % 2 ? 1.25 : 1, rim: 16 });
  const level = makeLevel(game, terrain.heightAt);
  scatterProps(level.solids, terrain.heightAt, 77 + mapIndex, 1500, 99, centreY0);
  const rig = makePlayer(game, level, { x: 0, z: 0 });
  const { player, input } = rig;
  const rand = rng(mapIndex * 7919 + fps);
  const dt = 1 / fps;
  const frames = Math.round(minutes * 60 * fps);
  const keys = ['forward', 'back', 'left', 'right', 'sprint'];
  let nextChange = 0,
    inside = null,
    events = 0,
    framesInside = 0,
    below = 0,
    lastX = player.pos.x,
    lastZ = player.pos.z,
    worstJump = 0,
    travelled = 0,
    airborne = 0;
  for (let i = 0; i < frames; i++) {
    const t = i * dt;
    if (t >= nextChange) {
      nextChange = t + 0.2 + rand() * 1.3;
      for (const k of keys) input.set(k, rand() < (k === 'forward' ? 0.6 : k === 'sprint' ? 0.5 : 0.25));
    }
    input.dx = (rand() - 0.5) * 40;
    if (rand() < 1.2 * dt) input.tap('jump');
    if (rand() < 0.25 * dt) input.tap('dash');
    if (rand() < 0.3 * dt) input.tap('crouch');
    if (rand() < 0.08 * dt) {
      const a = rand() * Math.PI * 2,
        k = 3 + rand() * 6;
      player.push(Math.sin(a) * k, 2 + rand() * 5, Math.cos(a) * k);
    }
    const dashing = player.dashT > 0;
    player.update(dt);
    rig.engine.app.fire('prerender');
    input.endFrame();
    const p = player.pos;
    if (p.y < terrain.heightAt(p.x, p.z) - 1e-4) below++;
    let now = null;
    level.solids.near(p.x, p.z, 0.1, (s) => {
      if (!now && insideFootprint(s, p.x, p.z, 0.02) && p.y < s.y1 - 0.05 && p.y + 1.1 > s.y0) now = s;
    });
    if (t > 0.5) {
      if (now && now !== inside) events++;
      if (now) framesInside++;
      // a sideways jump far beyond what the velocity explains is an ejection (dash frames aside)
      const moved = Math.hypot(p.x - lastX, p.z - lastZ) - Math.hypot(player.vel.x, player.vel.z) * dt;
      if (!dashing && player.dashT <= 0) worstJump = Math.max(worstJump, moved);
      travelled += Math.hypot(p.x - lastX, p.z - lastZ);
      if (!player.onGround) airborne += dt;
    }
    inside = now;
    lastX = p.x;
    lastZ = p.z;
  }
  return { events, framesInside, below, worstJump, travelled, airborne };
}

console.log(`\nEmbedding fuzz (${src || 'this worktree'}): ${maps} maps x ${minutes} min per frame rate, 1500 props per map${centreY0 ? ', props bottomed at the centre' : ''}`);
let failed = false;
for (const fps of rates) {
  const total = { events: 0, framesInside: 0, below: 0, worstJump: 0, travelled: 0, airborne: 0 };
  for (let m = 0; m < maps; m++) {
    const r = fuzzMap(m, fps);
    total.events += r.events;
    total.framesInside += r.framesInside;
    total.below += r.below;
    total.travelled += r.travelled;
    total.airborne += r.airborne;
    total.worstJump = Math.max(total.worstJump, r.worstJump);
  }
  console.log(
    `  ${String(fps).padStart(3)} fps: ${total.events} embedding events, ${total.framesInside} frames inside a prop, ` +
      `${total.below} frames below the ground, largest unexplained sideways move ${total.worstJump.toFixed(2)} m ` +
      `(${(total.travelled / 1000).toFixed(1)} km walked, ${((total.airborne / (maps * minutes * 60)) * 100).toFixed(0)} % airborne)`,
  );
  if (!src && (total.below > 0 || (fps >= 30 && total.events > 0))) failed = true;
}
if (!src) {
  console.log(failed ? '\nFAIL' : '\nOK');
  if (failed) process.exit(1);
}
