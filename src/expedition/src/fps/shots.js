import { pc, ent } from '../world/engine.js';
var SHOT_LOOKS = {
  bolt: {
    size: [0.09, 0.09, 0.5],
    trail: 'energy',
    glow: true,
  },
  jar: {
    size: [0.2, 0.26, 0.2],
    trail: 'gunsmoke',
    glow: false,
    spin: 520,
    model: 'pk_nade',
  },
  quill: {
    size: [0.05, 0.05, 0.75],
    trail: null,
    glow: false,
  },
  glob: {
    size: [0.3, 0.3, 0.3],
    trail: 'fire',
    glow: true,
    spin: 200,
  },
  mortar: {
    size: [0.34, 0.34, 0.5],
    trail: 'energy',
    glow: true,
    spin: 300,
  },
  mud: {
    size: [0.4, 0.4, 0.4],
    trail: 'goo',
    glow: false,
    spin: 200,
  },
};
class Projectiles {
  constructor(engine, level, fx) {
    this.engine = engine;
    this.level = level;
    this.fx = fx;
    this.list = [];
    this.pool = [];
    this.root = ent('shots');
    engine.app.root.addChild(this.root);
    this.mobs = null;
    this.actors = () => [];
    this.onBlast = null;
    this.onHitMob = null;
    this.onHitActor = null;
  }
  _body(look, color) {
    let style = SHOT_LOOKS[look] || SHOT_LOOKS.bolt,
      entity = this.pool.pop();
    if (!entity) {
      entity = ent('shot');
      entity.addComponent('render', {
        type: 'box',
        castShadows: false,
        receiveShadows: false,
      });
      this.root.addChild(entity);
    }
    entity.render.material = this.engine.flatMaterial(
      color,
      style.glow
        ? {
            unlit: true,
          }
        : {},
    );
    entity.setLocalScale(style.size[0], style.size[1], style.size[2]);
    entity.enabled = true;
    return entity;
  }
  fire(opts) {
    const shot = {
      grav: 0,
      look: 'bolt',
      color: '#3fe0d0',
      owner: 'player',
      dmg: 0,
      blast: null,
      life: 5,
      radius: 0.12,
      homing: 0,
      t: 0,
      ...opts,
    };
    shot.e = this._body(shot.look, shot.color);
    shot.e.setPosition(shot.x, shot.y, shot.z);
    shot.trailAcc = 0;
    shot.roll = 0;
    this.list.push(shot);
    return shot;
  }
  clear() {
    for (const shot of this.list) {
      shot.e.enabled = false;
      this.pool.push(shot.e);
    }
    this.list.length = 0;
  }
  // dt is real time. The player's own bolts and jars keep it; everything else runs on the hit-stop clock.
  update(realDt) {
    const worldK = this.fx && this.fx.worldScale !== void 0 ? this.fx.worldScale : 1;
    const level = this.level,
      list = this.list;
    for (let i = list.length - 1; i >= 0; i--) {
      const shot = list[i],
        style = SHOT_LOOKS[shot.look] || SHOT_LOOKS.bolt,
        dt = shot.owner === 'player' ? realDt : realDt * worldK;
      shot.t += dt;
      if (shot.homing && this.mobs) {
        const target = this.mobs.nearest(shot.x, shot.z, 26, (mob) => mob.alive);
        if (target) {
          const speedNow = Math.hypot(shot.vx, shot.vy, shot.vz),
            toX = target.x - shot.x,
            toY = target.y + target.def.size[1] * 0.55 - shot.y,
            toZ = target.z - shot.z,
            toDist = Math.hypot(toX, toY, toZ) || 1,
            steer = Math.min(1, shot.homing * dt);
          shot.vx += ((toX / toDist) * speedNow - shot.vx) * steer;
          shot.vy += ((toY / toDist) * speedNow - shot.vy) * steer;
          shot.vz += ((toZ / toDist) * speedNow - shot.vz) * steer;
        }
      }
      shot.vy -= shot.grav * dt;
      let speed = Math.hypot(shot.vx, shot.vy, shot.vz),
        step = speed * dt,
        dirX = shot.vx / (speed || 1),
        dirY = shot.vy / (speed || 1),
        dirZ = shot.vz / (speed || 1),
        hitDist = step + 1e-3,
        hitKind = null,
        hit = null,
        _ = level.solids.ray(shot.x, shot.y, shot.z, dirX, dirY, dirZ, step + 0.05, 'shot');
      if (_) {
        hitDist = _.t;
        hitKind = 'world';
        hit = {
          x: _.x,
          y: _.y,
          z: _.z,
          nx: _.nx,
          ny: _.ny,
          nz: _.nz,
          solid: _.solid,
          ground: _.ground,
        };
      }
      if (shot.owner !== 'mob' && this.mobs) {
        const mobHit = this.mobs.rayHit(shot.x, shot.y, shot.z, dirX, dirY, dirZ, Math.min(hitDist, step + 0.05), shot.radius);
        if (mobHit) {
          hitDist = mobHit.t;
          hitKind = 'mob';
          hit = mobHit;
        }
      } else if (shot.owner === 'mob') {
        for (const actor of this.actors()) {
          if (!actor.alive) continue;
          const actorDist = segmentNearSphere(
            shot.x,
            shot.y,
            shot.z,
            dirX,
            dirY,
            dirZ,
            actor.pos.x,
            actor.pos.y + actor.height * 0.5,
            actor.pos.z,
            actor.radius + shot.radius + 0.25,
            Math.min(hitDist, step),
          );
          if (actorDist >= 0 && actorDist < hitDist) {
            hitDist = actorDist;
            hitKind = 'actor';
            hit = actor;
          }
        }
      }
      if (hitKind || shot.t >= shot.life) {
        const endX = shot.x + dirX * Math.min(hitDist, step),
          endY = shot.y + dirY * Math.min(hitDist, step),
          endZ = shot.z + dirZ * Math.min(hitDist, step);
        if (hitKind === 'mob' && this.onHitMob) {
          this.onHitMob(shot, hit, endX, endY, endZ);
        } else {
          if (hitKind === 'actor' && this.onHitActor) {
            this.onHitActor(shot, hit, endX, endY, endZ);
          } else {
            if (hitKind === 'world' && !shot.blast) {
              this.fx.impact(
                hit.ground ? (level.terrain.isWater(endX, endZ) ? 'water' : 'ground') : (hit.solid && hit.solid.surf) || 'wood',
                endX,
                endY,
                endZ,
                hit.nx,
                hit.ny,
                hit.nz,
                0.7,
              );
            }
          }
        }
        if (shot.blast && this.onBlast) {
          this.onBlast(shot, endX, endY + (hitKind === 'world' ? 0.15 : 0), endZ, hitKind === 'world' && hit.solid ? hit.solid : null);
        }
        if (hitKind === 'world' && hit.solid && hit.solid.ref && hit.solid.ref.hurt) {
          hit.solid.ref.hurt(shot.dmg || 20, shot);
        }
        shot.e.enabled = false;
        this.pool.push(shot.e);
        list[i] = list[list.length - 1];
        list.pop();
        continue;
      }
      shot.x += shot.vx * dt;
      shot.y += shot.vy * dt;
      shot.z += shot.vz * dt;
      shot.e.setPosition(shot.x, shot.y, shot.z);
      if (style.spin) {
        shot.roll += style.spin * dt;
        shot.e.setEulerAngles(shot.roll, shot.roll * 0.7, 0);
      } else {
        _tmpLook.set(shot.x + dirX, shot.y + dirY, shot.z + dirZ);
        shot.e.lookAt(_tmpLook);
      }
      if (style.trail) {
        for (shot.trailAcc += dt * 46; shot.trailAcc >= 1; ) {
          shot.trailAcc -= 1;
          this.fx.burst(style.trail, shot.x, shot.y, shot.z, 1, style.trail === 'fire' ? 0.8 : 0.9, {
            colors: style.trail === 'energy' || style.trail === 'goo' ? [shot.color, '#fffbe8'] : void 0,
            speed: 0.3,
            life: 0.6,
          });
        }
      }
    }
  }
}
var _tmpLook = new pc.Vec3();
function segmentNearSphere(ox, oy, oz, dirX, dirY, dirZ, cx, cy, cz, radius, maxDist) {
  const toX = cx - ox,
    toY = cy - oy,
    toZ = cz - oz,
    along = Math.max(0, Math.min(maxDist, toX * dirX + toY * dirY + toZ * dirZ)),
    _ = ox + dirX * along - cx,
    offY = oy + dirY * along - cy,
    offZ = oz + dirZ * along - cz;
  return _ * _ + offY * offY + offZ * offZ <= radius * radius ? along : -1;
}
function ballisticVelocity(fromX, fromY, fromZ, toX, toY, toZ, grav, time) {
  return [(toX - fromX) / time, (toY - fromY) / time + 0.5 * grav * time, (toZ - fromZ) / time];
}
export { ballisticVelocity, Projectiles };
