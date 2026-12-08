class CollisionWorld {
  constructor(half, heightAt) {
    this.half = half;
    this.heightAt = heightAt;
    this.n = Math.ceil((half * 2) / 8);
    this.cells = new Array(this.n * this.n);
    this.all = /* @__PURE__ */ new Set();
    this._stamp = 1;
    this.floorSolid = null;
    this._hit = {
      t: 0,
      x: 0,
      y: 0,
      z: 0,
      nx: 0,
      ny: 1,
      nz: 0,
      solid: null,
      ground: false,
    };
  }
  _ci(coord) {
    const cell = Math.floor((coord + this.half) / 8);
    return cell < 0 ? 0 : cell >= this.n ? this.n - 1 : cell;
  }
  _span(solid) {
    const reach = solid.kind === 'cyl' ? solid.r : Math.hypot(solid.hx, solid.hz);
    return [this._ci(solid.x - reach), this._ci(solid.x + reach), this._ci(solid.z - reach), this._ci(solid.z + reach)];
  }
  add(solid) {
    if (solid.kind === 'box' && solid.c === void 0) {
      solid.c = Math.cos(solid.yaw || 0);
      solid.s = Math.sin(solid.yaw || 0);
    }
    if (solid.walk === void 0) {
      solid.walk = true;
    }
    if (solid.shot === void 0) {
      solid.shot = true;
    }
    if (solid.sight === void 0) {
      solid.sight = solid.y1 - solid.y0 > 1.3;
    }
    solid._st = 0;
    const [minCol, maxCol, minRow, maxRow] = this._span(solid);
    for (let row = minRow; row <= maxRow; row++) {
      for (let col = minCol; col <= maxCol; col++) {
        const idx = row * this.n + col;
        (this.cells[idx] || (this.cells[idx] = [])).push(solid);
      }
    }
    this.all.add(solid);
    return solid;
  }
  remove(solid) {
    if (!this.all.delete(solid)) {
      return;
    }
    const [minCol, maxCol, minRow, maxRow] = this._span(solid);
    for (let row = minRow; row <= maxRow; row++) {
      for (let col = minCol; col <= maxCol; col++) {
        const bucket = this.cells[row * this.n + col];
        if (bucket) {
          const idx = bucket.indexOf(solid);
          if (idx >= 0) {
            bucket.splice(idx, 1);
          }
        }
      }
    }
  }
  clear() {
    this.cells = new Array(this.n * this.n);
    this.all.clear();
  }
  near(x, z, radius, visit) {
    const stamp = ++this._stamp,
      minCol = this._ci(x - radius),
      maxCol = this._ci(x + radius),
      minRow = this._ci(z - radius),
      maxRow = this._ci(z + radius);
    for (let row = minRow; row <= maxRow; row++) {
      for (let col = minCol; col <= maxCol; col++) {
        const bucket = this.cells[row * this.n + col];
        if (bucket) {
          for (let i = 0; i < bucket.length; i++) {
            const solid = bucket[i];
            if (solid._st !== stamp) {
              solid._st = stamp;
              visit(solid);
            }
          }
        }
      }
    }
  }
  // Highest walkable top under (x, z) that is at most `stepUp` above `y`, else the terrain.
  // The player passes the feet height from before its vertical move, which makes the test swept:
  // every top it fell past this step qualifies. With `anyTop`, tops of non-walkable solids count
  // too, but only from above (top <= y): something to land on and slip off, never to step onto.
  // The chosen solid is left in `floorSolid`.
  floor(x, z, y, stepUp = 0.5, radius = 0.2, anyTop = false) {
    let top = this.heightAt(x, z),
      found = null;
    this.near(x, z, radius + 0.1, (solid) => {
      if (solid.y1 <= top || solid.y1 > y + (solid.walk ? stepUp : 0)) return;
      if (!solid.walk && !anyTop) return;
      if (solid.kind === 'cyl') {
        if ((x - solid.x) ** 2 + (z - solid.z) ** 2 <= (solid.r + radius * 0.5) ** 2) {
          top = solid.y1;
          found = solid;
        }
      } else {
        const relX = x - solid.x,
          relZ = z - solid.z,
          localX = relX * solid.c + relZ * solid.s,
          localZ = -relX * solid.s + relZ * solid.c;
        if (Math.abs(localX) <= solid.hx + radius * 0.5 && Math.abs(localZ) <= solid.hz + radius * 0.5) {
          top = solid.y1;
          found = solid;
        }
      }
    });
    this.floorSolid = found;
    return top;
  }
  // Pushes a vertical cylinder out of solids, horizontally. Walkable solids whose top is within
  // `step` of the feet are left alone (floor() steps onto them, with the same threshold).
  // Non-walkable ones block unless they are entirely below the feet: they are never "air".
  // `contact` (optional) gets the last push in nx/nz/solid and every push normal in
  // normals[0..2*count).
  resolve(pos, radius, baseY, height, step = 0.5, contact = null) {
    let moved = false;
    if (contact) {
      contact.count = 0;
      contact.normals || (contact.normals = []);
    }
    for (let pass = 0; pass < 2; pass++) {
      let pushed = false;
      this.near(pos.x, pos.z, radius + 0.1, (solid) => {
        if (solid.pass || solid.y1 <= baseY + (solid.walk === false ? 0 : step) || solid.y0 >= baseY + height) {
          return;
        }
        let pushX = 0,
          pushZ = 0;
        if (solid.kind === 'cyl') {
          const relX = pos.x - solid.x,
            relZ = pos.z - solid.z,
            distSq = relX * relX + relZ * relZ,
            reach = radius + solid.r;
          if (distSq >= reach * reach) {
            return;
          }
          const dist = Math.sqrt(distSq);
          if (dist < 1e-4) {
            // dead centre: any direction is fine, but it must not be zero
            pushX = reach;
            pushZ = 0;
          } else {
            pushX = (relX / dist) * (reach - dist);
            pushZ = (relZ / dist) * (reach - dist);
          }
        } else {
          let relX = pos.x - solid.x,
            relZ = pos.z - solid.z,
            localX = relX * solid.c + relZ * solid.s,
            localZ = -relX * solid.s + relZ * solid.c,
            nearestX = Math.max(-solid.hx, Math.min(solid.hx, localX)),
            nearestZ = Math.max(-solid.hz, Math.min(solid.hz, localZ)),
            offX = localX - nearestX,
            offZ = localZ - nearestZ,
            distSq = offX * offX + offZ * offZ;
          if (distSq >= radius * radius) {
            return;
          }
          let scale;
          if (distSq > 1e-8) {
            const dist = Math.sqrt(distSq);
            scale = (radius - dist) / dist;
            offX *= scale;
            offZ *= scale;
          } else {
            const penX = solid.hx - Math.abs(localX),
              penZ = solid.hz - Math.abs(localZ);
            if (penX < penZ) {
              offX = (localX < 0 ? -1 : 1) * (penX + radius);
              offZ = 0;
            } else {
              offZ = (localZ < 0 ? -1 : 1) * (penZ + radius);
              offX = 0;
            }
          }
          pushX = offX * solid.c - offZ * solid.s;
          pushZ = offX * solid.s + offZ * solid.c;
        }
        pos.x += pushX;
        pos.z += pushZ;
        moved = true;
        pushed = true;
        if (contact) {
          const len = Math.hypot(pushX, pushZ) || 1;
          contact.nx = pushX / len;
          contact.nz = pushZ / len;
          contact.solid = solid;
          if (contact.count < 8) {
            contact.normals[contact.count * 2] = contact.nx;
            contact.normals[contact.count * 2 + 1] = contact.nz;
            contact.count++;
          }
        }
      });
      if (!pushed) break;
    }
    return moved;
  }
  ray(ox, oy, oz, dirX, dirY, dirZ, maxDist, mode = 'shot', ignore = null) {
    let hit = this._hit,
      best = maxDist,
      hitSolid = null,
      hitNx = 0,
      hitNy = 1,
      hitNz = 0,
      onGround = false;
    {
      let prevDist = 0,
        above = oy - this.heightAt(ox, oz);
      if (above < 0) {
        best = 0;
        onGround = true;
      } else {
        for (let march = 0.9; march <= maxDist + 0.9; march += 0.9) {
          const dist = Math.min(march, maxDist),
            aboveNext = oy + dirY * dist - this.heightAt(ox + dirX * dist, oz + dirZ * dist);
          if (aboveNext < 0) {
            let lo = prevDist,
              hi = dist;
            for (let iter = 0; iter < 6; iter++) {
              const mid = (lo + hi) / 2;
              if (oy + dirY * mid - this.heightAt(ox + dirX * mid, oz + dirZ * mid) < 0) {
                hi = mid;
              } else {
                lo = mid;
              }
            }
            best = lo;
            onGround = true;
            break;
          }
          prevDist = dist;
          above = aboveNext;
          if (dist >= maxDist || (dirY >= 0 && aboveNext > 40)) break;
        }
      }
    }
    let stamp = ++this._stamp,
      size = this.n,
      half = this.half,
      cellX = Math.floor((ox + half) / 8),
      cellZ = Math.floor((oz + half) / 8),
      stepX = dirX > 0 ? 1 : -1,
      stepZ = dirZ > 0 ? 1 : -1,
      deltaX = Math.abs(dirX) > 1e-9 ? 8 / Math.abs(dirX) : 1 / 0,
      deltaZ = Math.abs(dirZ) > 1e-9 ? 8 / Math.abs(dirZ) : 1 / 0,
      nextX = Math.abs(dirX) > 1e-9 ? ((cellX + (dirX > 0 ? 1 : 0)) * 8 - half - ox) / dirX : 1 / 0,
      nextZ = Math.abs(dirZ) > 1e-9 ? ((cellZ + (dirZ > 0 ? 1 : 0)) * 8 - half - oz) / dirZ : 1 / 0,
      travelled = 0;
    for (let steps = 0; steps < 96 && !(travelled > best); steps++) {
      if (cellX >= 0 && cellZ >= 0 && cellX < size && cellZ < size) {
        const bucket = this.cells[cellZ * size + cellX];
        if (bucket) {
          for (let i = 0; i < bucket.length; i++) {
            const solid = bucket[i];
            if (solid._st === stamp || ((solid._st = stamp), solid === ignore || (mode === 'shot' ? !solid.shot : !solid.sight))) continue;
            const dist =
              solid.kind === 'cyl'
                ? rayVsCylinder(solid, ox, oy, oz, dirX, dirY, dirZ, best)
                : rayVsBoxSolid(solid, ox, oy, oz, dirX, dirY, dirZ, best);
            if (dist >= 0 && dist < best) {
              best = dist;
              hitSolid = solid;
              onGround = false;
              hitNx = hitNormal[0];
              hitNy = hitNormal[1];
              hitNz = hitNormal[2];
            }
          }
        }
      }
      if (nextX < nextZ) {
        travelled = nextX;
        nextX += deltaX;
        cellX += stepX;
      } else {
        travelled = nextZ;
        nextZ += deltaZ;
        cellZ += stepZ;
      }
      if (travelled === 1 / 0) break;
    }
    if (best >= maxDist) {
      return null;
    }
    hit.t = best;
    hit.x = ox + dirX * best;
    hit.y = oy + dirY * best;
    hit.z = oz + dirZ * best;
    hit.solid = hitSolid;
    hit.ground = onGround;
    if (onGround) {
      const slopeX = this.heightAt(hit.x + 0.6, hit.z) - this.heightAt(hit.x - 0.6, hit.z),
        slopeZ = this.heightAt(hit.x, hit.z + 0.6) - this.heightAt(hit.x, hit.z - 0.6),
        len = Math.hypot(slopeX, 2 * 0.6, slopeZ);
      hit.nx = -slopeX / len;
      hit.ny = (2 * 0.6) / len;
      hit.nz = -slopeZ / len;
    } else {
      hit.nx = hitNx;
      hit.ny = hitNy;
      hit.nz = hitNz;
    }
    return hit;
  }
  sees(x0, y0, z0, x1, y1, z1) {
    const dx = x1 - x0,
      dy = y1 - y0,
      dz = z1 - z0,
      dist = Math.hypot(dx, dy, dz);
    return dist < 0.01 ? true : !this.ray(x0, y0, z0, dx / dist, dy / dist, dz / dist, dist - 0.05, 'sight');
  }
}
var hitNormal = [0, 1, 0];
function rayVsCylinder(solid, ox, oy, oz, dirX, dirY, dirZ, maxDist) {
  const relX = ox - solid.x,
    relZ = oz - solid.z,
    quadA = dirX * dirX + dirZ * dirZ,
    quadB = 2 * (relX * dirX + relZ * dirZ),
    quadC = relX * relX + relZ * relZ - solid.r * solid.r,
    none = -1;
  if (quadA > 1e-9) {
    const disc = quadB * quadB - 4 * quadA * quadC;
    if (disc < 0) {
      return -1;
    }
    const root = Math.sqrt(disc),
      tEnter = (-quadB - root) / (2 * quadA),
      tExit = (-quadB + root) / (2 * quadA);
    if (tExit < 0) {
      return -1;
    }
    if (tEnter >= 0) {
      const hitY = oy + dirY * tEnter;
      if (hitY >= solid.y0 && hitY <= solid.y1) {
        return tEnter > maxDist
          ? -1
          : ((hitNormal[0] = (relX + dirX * tEnter) / solid.r),
            (hitNormal[1] = 0),
            (hitNormal[2] = (relZ + dirZ * tEnter) / solid.r),
            tEnter);
      }
    }
    if (dirY < -1e-9) {
      const tTop = (solid.y1 - oy) / dirY;
      if (tTop >= Math.max(0, tEnter) && tTop <= tExit && tTop <= maxDist) {
        hitNormal[0] = 0;
        hitNormal[1] = 1;
        hitNormal[2] = 0;
        return tTop;
      }
    }
    return none;
  }
  if (quadC > 0) {
    return -1;
  }
  if (dirY < 0 && oy > solid.y1) {
    const tTop = (solid.y1 - oy) / dirY;
    if (tTop <= maxDist) {
      hitNormal[0] = 0;
      hitNormal[1] = 1;
      hitNormal[2] = 0;
      return tTop;
    }
  }
  return -1;
}
function rayVsBoxSolid(solid, ox, oy, oz, dirX, dirY, dirZ, maxDist) {
  let relX = ox - solid.x,
    relZ = oz - solid.z,
    localX = relX * solid.c + relZ * solid.s,
    localZ = -relX * solid.s + relZ * solid.c,
    localDirX = dirX * solid.c + dirZ * solid.s,
    localDirZ = -dirX * solid.s + dirZ * solid.c,
    tNear = 0,
    tFar = maxDist,
    axis = -1,
    sign = 0;
  if (Math.abs(localDirX) < 1e-9) {
    if (Math.abs(localX) > solid.hx) {
      return -1;
    }
  } else {
    let t0 = (-solid.hx - localX) / localDirX,
      t1 = (solid.hx - localX) / localDirX,
      side = -1;
    if (t0 > t1) {
      const swap = t0;
      t0 = t1;
      t1 = swap;
      side = 1;
    }
    if (t0 > tNear) {
      tNear = t0;
      axis = 0;
      sign = side;
    }
    if (t1 < tFar) {
      tFar = t1;
    }
    if (tNear > tFar) {
      return -1;
    }
  }
  if (Math.abs(localDirZ) < 1e-9) {
    if (Math.abs(localZ) > solid.hz) {
      return -1;
    }
  } else {
    let t0 = (-solid.hz - localZ) / localDirZ,
      t1 = (solid.hz - localZ) / localDirZ,
      side = -1;
    if (t0 > t1) {
      const swap = t0;
      t0 = t1;
      t1 = swap;
      side = 1;
    }
    if (t0 > tNear) {
      tNear = t0;
      axis = 2;
      sign = side;
    }
    if (t1 < tFar) {
      tFar = t1;
    }
    if (tNear > tFar) {
      return -1;
    }
  }
  if (Math.abs(dirY) < 1e-9) {
    if (oy < solid.y0 || oy > solid.y1) {
      return -1;
    }
  } else {
    let t0 = (solid.y0 - oy) / dirY,
      t1 = (solid.y1 - oy) / dirY,
      side = -1;
    if (t0 > t1) {
      const swap = t0;
      t0 = t1;
      t1 = swap;
      side = 1;
    }
    if (t0 > tNear) {
      tNear = t0;
      axis = 1;
      sign = side;
    }
    if (t1 < tFar) {
      tFar = t1;
    }
    if (tNear > tFar) {
      return -1;
    }
  }
  return axis < 0
    ? -1
    : (axis === 1
        ? ((hitNormal[0] = 0), (hitNormal[1] = sign), (hitNormal[2] = 0))
        : axis === 0
          ? ((hitNormal[0] = sign * solid.c), (hitNormal[1] = 0), (hitNormal[2] = sign * solid.s))
          : ((hitNormal[0] = -sign * solid.s), (hitNormal[1] = 0), (hitNormal[2] = sign * solid.c)),
      tNear);
}
function rayVsSphere(ox, oy, oz, dirX, dirY, dirZ, cx, cy, cz, radius, maxDist) {
  const toX = cx - ox,
    toY = cy - oy,
    toZ = cz - oz,
    along = toX * dirX + toY * dirY + toZ * dirZ,
    perpSq = toX * toX + toY * toY + toZ * toZ - along * along;
  if (perpSq > radius * radius) {
    return -1;
  }
  const halfChord = Math.sqrt(radius * radius - perpSq),
    dist = along - halfChord;
  return dist > maxDist ? -1 : dist >= 0 ? dist : along + halfChord >= 0 ? 0 : -1;
}
function rayVsOrientedBox(ox, oy, oz, dirX, dirY, dirZ, cx, cy, cz, hx, hy, hz, cos, sin, maxDist) {
  let relX = ox - cx,
    relZ = oz - cz,
    localX = relX * cos + relZ * sin,
    localZ = -relX * sin + relZ * cos,
    localY = oy - cy,
    localDirX = dirX * cos + dirZ * sin,
    localDirZ = -dirX * sin + dirZ * cos,
    tNear = 0,
    tFar = maxDist,
    slab = (offset, dir, halfExtent) => {
      if (Math.abs(dir) < 1e-9) {
        return Math.abs(offset) <= halfExtent;
      }
      let t0 = (-halfExtent - offset) / dir,
        t1 = (halfExtent - offset) / dir;
      if (t0 > t1) {
        const swap = t0;
        t0 = t1;
        t1 = swap;
      }
      if (t0 > tNear) {
        tNear = t0;
      }
      if (t1 < tFar) {
        tFar = t1;
      }
      return tNear <= tFar;
    };
  return !slab(localX, localDirX, hx) || !slab(localY, dirY, hy) || !slab(localZ, localDirZ, hz) ? -1 : tNear;
}
export { CollisionWorld, rayVsSphere, rayVsOrientedBox };
