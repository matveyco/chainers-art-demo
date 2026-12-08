import { pc, ent } from '../world/engine.js';
import { Island } from '../world/island.js';
import { clamp, mulberry32, lerp } from '../core/util.js';
var GRID = 128;
var TILE = 2;
var HALF = (GRID * TILE) / 2;
var PLAY_RADIUS = 102;
var CHUNK_TILES = 32;
// The island's flat `outer` ground quad continues the floor beyond the map. It used to be a full
// 760 m quad at y = -0.04 that covered every hollow of the height field ("I go underground"). It
// is now a frame that starts 1 m inside the map edge, where the height field is >= 0, and sits
// below the lowest ground the edge can have.
var OUTER_PLANE = {
  y: -0.1,
  hole: HALF - 1,
};
// Dry ground never goes below this; water beds (-0.42) are carved afterwards.
var SOFT_FLOOR = 0.3;
var smoothstep = (edge0, edge1, value) => {
  const amount = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return amount * amount * (3 - 2 * amount);
};
// Leaves heights above 1 m alone and bends lower ones toward SOFT_FLOOR with matching value and
// slope at 1 m, so hollows become shallow bowls instead of flat cuts.
var softFloor = (height) => (height >= 1 ? height : SOFT_FLOOR + (1 - SOFT_FLOOR) * Math.exp((height - 1) / (1 - SOFT_FLOOR)));
class Terrain {
  constructor(engine) {
    this.engine = engine;
    this.h = new Float32Array((GRID + 1) * (GRID + 1));
    this.kind = new Array(GRID * GRID).fill('floor');
    this.shade = new Float32Array(GRID * GRID).fill(1);
    this.island = new Island(engine, {
      grid: GRID,
      margin: 0,
      seed: 1,
      outerY: OUTER_PLANE.y,
      outerHole: OUTER_PLANE.hole,
    });
    const ground = this.island.root.findByName('ground');
    if (ground) {
      ground.enabled = false;
    }
    this.node = ent('terrain');
    engine.app.root.addChild(this.node);
    this.heightAt = this.heightAt.bind(this);
  }
  shape(opts) {
    const seed = opts.seed >>> 0,
      rough = opts.rough ?? 1,
      rim = opts.rim ?? 15;
    this.seed = seed;
    const rand = mulberry32(seed * 7 + 3),
      makeNoise = (cell) => {
        const size = Math.ceil((HALF * 2) / cell) + 3,
          values = new Float32Array(size * size);
        for (let i = 0; i < values.length; i++) {
          values[i] = rand();
        }
        return {
          a: values,
          n: size,
          cell: cell,
        };
      },
      sampleNoise = (noise, worldX, worldZ) => {
        let gx = (worldX + HALF) / noise.cell,
          gz = (worldZ + HALF) / noise.cell,
          ix = Math.floor(gx),
          iz = Math.floor(gz),
          size = noise.n,
          values = noise.a,
          idx = iz * size + ix,
          fx = gx - ix,
          fz = gz - iz;
        fx = fx * fx * (3 - 2 * fx);
        fz = fz * fz * (3 - 2 * fz);
        return (
          values[idx] +
          (values[idx + 1] - values[idx]) * fx +
          (values[idx + size] - values[idx]) * fz +
          (values[idx] - values[idx + 1] - values[idx + size] + values[idx + size + 1]) * fx * fz
        );
      },
      noiseLarge = makeNoise(64),
      noiseMid = makeNoise(26),
      noiseFine = makeNoise(10),
      noiseRim = makeNoise(40),
      noiseWater = makeNoise(34),
      flats = opts.flatAt || [],
      paths = opts.paths || [],
      waterAmount = opts.water || 0;
    this.water = new Uint8Array(GRID * GRID);
    const rawHeight = (worldX, worldZ) => {
        let height = softFloor(
            ((sampleNoise(noiseLarge, worldX, worldZ) - 0.5) * 6.4 +
              (sampleNoise(noiseMid, worldX, worldZ) - 0.5) * 2.6 +
              (sampleNoise(noiseFine, worldX, worldZ) - 0.5) * 0.7) *
              rough +
              1.6,
          ),
          dist = Math.hypot(worldX, worldZ);
        if (dist > PLAY_RADIUS - 8) {
          height +=
            smoothstep(PLAY_RADIUS - 8, PLAY_RADIUS + 9, dist) *
            (1 - smoothstep(HALF - 12, HALF - 1, dist)) *
            rim *
            (0.65 + 0.7 * sampleNoise(noiseRim, worldX, worldZ));
        }
        if (dist > HALF - 12) {
          height *= 1 - smoothstep(HALF - 10, HALF, dist);
        }
        return height;
      },
      isWetSpot = (worldX, worldZ) =>
        waterAmount > 0 &&
        Math.hypot(worldX, worldZ) < PLAY_RADIUS - 12 &&
        sampleNoise(noiseWater, worldX, worldZ) < waterAmount * 1.9 &&
        rawHeight(worldX, worldZ) < 1.5;
    for (let row = 0; row <= GRID; row++) {
      for (let col = 0; col <= GRID; col++) {
        let worldX = col * TILE - HALF,
          worldZ = row * TILE - HALF,
          height = rawHeight(worldX, worldZ);
        for (const flat of flats) {
          const dist = Math.hypot(worldX - flat.x, worldZ - flat.z);
          if (dist < flat.r * 1.9) {
            height = lerp(height, flat.y ?? rawHeight(flat.x, flat.z), 1 - smoothstep(flat.r * 0.85, flat.r * 1.9, dist));
          }
        }
        for (const path of paths) {
          const dist = distToSegment(worldX, worldZ, path[0], path[1], path[2], path[3]);
          if (dist < path[4] * 2.4) {
            const along = segmentParam(worldX, worldZ, path[0], path[1], path[2], path[3]),
              pathHeight = lerp(rawHeight(path[0], path[1]), rawHeight(path[2], path[3]), along);
            height = lerp(height, lerp(height, pathHeight, 0.55) - 0.12, 1 - smoothstep(path[4] * 0.6, path[4] * 2.4, dist));
          }
        }
        this.h[row * (GRID + 1) + col] = height;
      }
    }
    if (waterAmount > 0) {
      const isKeptDry = (worldX, worldZ) =>
        flats.some((flat) => Math.hypot(worldX - flat.x, worldZ - flat.z) < flat.r * 1.25) ||
        paths.some((path) => distToSegment(worldX, worldZ, path[0], path[1], path[2], path[3]) < path[4] + 1.5);
      for (let row = 1; row < GRID - 1; row++) {
        for (let col = 1; col < GRID - 1; col++) {
          const worldX = (col + 0.5) * TILE - HALF,
            worldZ = (row + 0.5) * TILE - HALF;
          if (isWetSpot(worldX, worldZ) && !isKeptDry(worldX, worldZ)) {
            this.water[row * GRID + col] = 1;
          }
        }
      }
      for (let row = 1; row < GRID - 1; row++) {
        for (let col = 1; col < GRID - 1; col++) {
          if (!this.water[row * GRID + col]) continue;
          const wetNeighbours =
            this.water[row * GRID + col - 1] +
            this.water[row * GRID + col + 1] +
            this.water[(row - 1) * GRID + col] +
            this.water[(row + 1) * GRID + col];
          if (wetNeighbours === 0) {
            this.water[row * GRID + col] = 0;
          }
        }
      }
      for (let row = 0; row <= GRID; row++) {
        for (let col = 0; col <= GRID; col++) {
          let wetCount = 0,
            shore = 0;
          for (let dRow = -1; dRow <= 0; dRow++) {
            for (let dCol = -1; dCol <= 0; dCol++) {
              const tileCol = col + dCol,
                tileRow = row + dRow;
              if (tileCol >= 0 && tileRow >= 0 && tileCol < GRID && tileRow < GRID && this.water[tileRow * GRID + tileCol]) {
                wetCount++;
              }
            }
          }
          for (let dRow = -3; dRow <= 2; dRow++) {
            for (let dCol = -3; dCol <= 2; dCol++) {
              const tileCol = col + dCol,
                tileRow = row + dRow;
              if (tileCol >= 0 && tileRow >= 0 && tileCol < GRID && tileRow < GRID && this.water[tileRow * GRID + tileCol]) {
                shore = Math.max(shore, 1 - Math.hypot(dCol + 0.5, dRow + 0.5) / 3.6);
              }
            }
          }
          const vertex = row * (GRID + 1) + col;
          if (wetCount > 0) {
            this.h[vertex] = -0.42;
          } else {
            if (shore > 0) {
              this.h[vertex] = lerp(this.h[vertex], 0.22, clamp(shore * 1.3, 0, 1));
            }
          }
        }
      }
    }
    this._raw = rawHeight;
  }
  heightAt(x, z) {
    const gx = clamp((x + HALF) / TILE, 0, GRID - 1e-3),
      gz = clamp((z + HALF) / TILE, 0, GRID - 1e-3),
      ix = Math.floor(gx),
      iz = Math.floor(gz),
      fx = gx - ix,
      fz = gz - iz,
      idx = iz * (GRID + 1) + ix,
      heights = this.h;
    return fx + fz <= 1
      ? heights[idx] + (heights[idx + 1] - heights[idx]) * fx + (heights[idx + GRID + 1] - heights[idx]) * fz
      : heights[idx + GRID + 2] +
          (heights[idx + GRID + 1] - heights[idx + GRID + 2]) * (1 - fx) +
          (heights[idx + 1] - heights[idx + GRID + 2]) * (1 - fz);
  }
  slopeAt(x, z, step = 1.2) {
    return (
      Math.hypot(this.heightAt(x + step, z) - this.heightAt(x - step, z), this.heightAt(x, z + step) - this.heightAt(x, z - step)) /
      (2 * step)
    );
  }
  isWater(x, z) {
    const col = Math.floor((x + HALF) / TILE),
      row = Math.floor((z + HALF) / TILE);
    return col >= 0 && row >= 0 && col < GRID && row < GRID && this.water[row * GRID + col] === 1;
  }
  tileOf(x, z) {
    return {
      i: clamp(Math.floor((x + HALF) / TILE), 0, GRID - 1),
      j: clamp(Math.floor((z + HALF) / TILE), 0, GRID - 1),
    };
  }
  setKind(x, z, radius, kind) {
    const tile = this.tileOf(x, z),
      span = Math.ceil(radius / TILE);
    for (let j = tile.j - span; j <= tile.j + span; j++) {
      for (let i = tile.i - span; i <= tile.i + span; i++) {
        if (i < 0 || j < 0 || i >= GRID || j >= GRID) continue;
        const tileX = (i + 0.5) * TILE - HALF,
          tileZ = (j + 0.5) * TILE - HALF;
        if (Math.hypot(tileX - x, tileZ - z) <= radius) {
          this.kind[j * GRID + i] = kind;
        }
      }
    }
  }
  build() {
    const device = this.engine.app.graphicsDevice;
    for (const child of [...this.node.children]) {
      child.destroy();
    }
    const mat = this.island.groundMat,
      vertHeight = (col, row) => this.h[clamp(row, 0, GRID) * (GRID + 1) + clamp(col, 0, GRID)];
    for (let chunkRow = 0; chunkRow < GRID / CHUNK_TILES; chunkRow++) {
      for (let chunkCol = 0; chunkCol < GRID / CHUNK_TILES; chunkCol++) {
        const positions = [],
          normals = [],
          uvs = [],
          indices = [],
          stride = CHUNK_TILES + 1;
        for (let row = 0; row <= CHUNK_TILES; row++) {
          for (let col = 0; col <= CHUNK_TILES; col++) {
            const vertCol = chunkCol * CHUNK_TILES + col,
              vertRow = chunkRow * CHUNK_TILES + row,
              worldX = vertCol * TILE - HALF,
              worldZ = vertRow * TILE - HALF;
            positions.push(worldX, vertHeight(vertCol, vertRow), worldZ);
            const nx = vertHeight(vertCol - 1, vertRow) - vertHeight(vertCol + 1, vertRow),
              nz = vertHeight(vertCol, vertRow - 1) - vertHeight(vertCol, vertRow + 1),
              len = Math.hypot(nx, 2 * TILE, nz);
            normals.push(nx / len, (2 * TILE) / len, nz / len);
            uvs.push(vertCol / GRID, vertRow / GRID);
          }
        }
        for (let row = 0; row < CHUNK_TILES; row++) {
          for (let col = 0; col < CHUNK_TILES; col++) {
            const topLeft = row * stride + col,
              topRight = topLeft + 1,
              bottomLeft = topLeft + stride,
              bottomRight = bottomLeft + 1;
            indices.push(topLeft, bottomLeft, topRight, topRight, bottomLeft, bottomRight);
          }
        }
        const mesh = new pc.Mesh(device);
        mesh.setPositions(positions);
        mesh.setNormals(normals);
        mesh.setUvs(0, uvs);
        mesh.setIndices(new Uint16Array(indices));
        mesh.update(pc.PRIMITIVE_TRIANGLES);
        const chunk = ent('terrain_chunk');
        chunk.addComponent('render', {
          meshInstances: [new pc.MeshInstance(mesh, mat)],
          castShadows: false,
          receiveShadows: true,
        });
        this.node.addChild(chunk);
      }
    }
  }
  paint(seed) {
    this.island.seed = seed >>> 0;
    const kindAt = (col, row) =>
        col < 0 || row < 0 || col >= GRID || row >= GRID ? 'floor' : this.water[row * GRID + col] ? 'water' : this.kind[row * GRID + col],
      tintAt = (col, row) => {
        if (col < 0 || row < 0 || col >= GRID || row >= GRID) {
          return null;
        }
        const shade = this.shade[row * GRID + col];
        return shade === 1 ? null : [shade, shade, shade];
      };
    this.island.rebuild(kindAt, tintAt);
  }
  far(overrides = {}) {
    this.island.forest({
      radius: 300,
      cell: 6.2,
      inner: HALF - 3,
      near: 0,
      ...overrides,
    });
  }
}
function segmentParam(px, pz, ax, az, bx, bz) {
  const dx = bx - ax,
    dz = bz - az,
    lenSq = dx * dx + dz * dz;
  return lenSq < 1e-6 ? 0 : clamp(((px - ax) * dx + (pz - az) * dz) / lenSq, 0, 1);
}
function distToSegment(px, pz, ax, az, bx, bz) {
  const along = segmentParam(px, pz, ax, az, bx, bz);
  return Math.hypot(px - (ax + (bx - ax) * along), pz - (az + (bz - az) * along));
}
export { Terrain, HALF, GRID, TILE, distToSegment, PLAY_RADIUS, OUTER_PLANE };
