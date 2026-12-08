// Generated terrain and prop fields for headless tests.
import { rng } from './rig.mjs';

// A Terrain without its Island/meshes: only the height field and water mask.
export function makeTerrain(game) {
  const { Terrain, GRID } = game.terrainModule;
  const terrain = Object.create(Terrain.prototype);
  terrain.h = new Float32Array((GRID + 1) * (GRID + 1));
  terrain.kind = new Array(GRID * GRID).fill('floor');
  terrain.shade = new Float32Array(GRID * GRID).fill(1);
  terrain.water = new Uint8Array(GRID * GRID);
  terrain.heightAt = terrain.heightAt.bind(terrain);
  return terrain;
}

// Props shaped like the shipped ones (see exp-collision-player.md section 8): flat top at the
// ground under the centre + height, walkable below 2.4 / 3.2 m. The bottom y0 is 0.5 m under the
// lowest ground below the footprint (as Level._solidFor does now), or with `centreY0` under the
// ground at the centre (as the shipped level did, which leaves gaps under props on slopes).
export function scatterProps(solids, heightAt, seed, count = 1500, radius = 99, centreY0 = false) {
  const bottom = (x, z, reach, ground) => {
    if (centreY0) return ground - 0.5;
    let low = ground;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      low = Math.min(low, heightAt(x + Math.sin(a) * reach, z + Math.cos(a) * reach));
    }
    return low - 0.5;
  };
  const rand = rng(seed);
  for (let i = 0; i < count; i++) {
    const a = rand() * Math.PI * 2,
      d = Math.sqrt(rand()) * radius,
      x = Math.sin(a) * d,
      z = Math.cos(a) * d,
      ground = heightAt(x, z),
      kind = rand();
    if (kind < 0.35) {
      // trees, posts, barrels, stumps, campfires
      const tree = rand() < 0.5,
        r = tree ? 0.4 + rand() * 0.4 : 0.15 + rand() * 0.5,
        h = tree ? 7 + rand() * 2 : 0.35 + rand() * 2;
      solids.add({ kind: 'cyl', x, z, r, y0: bottom(x, z, r, ground), y1: ground + h, walk: h < 2.4 });
    } else {
      // rocks, crates, covers, walls, fences
      const yaw = rand() * Math.PI * 2,
        big = rand() < 0.3,
        hx = big ? 0.8 + rand() * 1.7 : 0.14 + rand() * 1.2,
        hz = big ? 0.6 + rand() * 1.3 : 0.14 + rand() * 0.8,
        top = big ? 1.2 + rand() * 2.6 : 0.3 + rand() * 1.4;
      solids.add({
        kind: 'box',
        x,
        z,
        hx,
        hz,
        c: Math.cos(yaw),
        s: -Math.sin(yaw),
        y0: bottom(x, z, Math.hypot(hx, hz), ground),
        y1: ground + top,
        walk: top < 3.2,
      });
    }
  }
}

// True when the point is inside the solid's footprint (not grown).
export function insideFootprint(solid, x, z, shrink = 0) {
  if (solid.kind === 'cyl') {
    return (x - solid.x) ** 2 + (z - solid.z) ** 2 < (solid.r - shrink) ** 2;
  }
  const rx = x - solid.x,
    rz = z - solid.z,
    lx = rx * solid.c + rz * solid.s,
    lz = -rx * solid.s + rz * solid.c;
  return Math.abs(lx) < solid.hx - shrink && Math.abs(lz) < solid.hz - shrink;
}
