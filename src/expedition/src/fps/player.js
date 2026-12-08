import { clamp, lerp } from '../core/util.js';
import { makeBaseStats } from './meta.js';
import { VIEW, PLAYER } from './config.js';
import { pc } from '../world/engine.js';
var DEG2RAD2 = Math.PI / 180;
var tmpVec = new pc.Vec3();
var yawQuat = new pc.Quat();
var pitchRollQuat = new pc.Quat();
class PlayerController {
  constructor(engine, input, level, fx) {
    this.engine = engine;
    this.input = input;
    this.level = level;
    this.fx = fx;
    this.cam = engine.camera;
    this.pos = new pc.Vec3();
    this.vel = new pc.Vec3();
    this.yaw = 0;
    this.pitch = 0;
    this.eye = VIEW.eye;
    this.stats = makeBaseStats();
    this.reset();
    this.cb = {
      hurt: null,
      die: null,
      step: null,
      land: null,
      jump: null,
      dash: null,
      slide: null,
    };
    this.frozen = false;
    this.fovBase = VIEW.fov;
    this.ads = 0;
    this.adsFov = 55;
  }
  reset() {
    const stats = this.stats;
    this.hp = stats.hp;
    this.shield = stats.shield;
    this.sinceHit = 99;
    this.vel.set(0, 0, 0);
    this.onGround = true;
    this.airTime = 0;
    this.jumpsLeft = stats.jumps;
    this.jumpBuf = 0;
    this.crouching = false;
    this.sliding = 0;
    this.slideCool = 0;
    this.slideDir = [0, 0];
    this.dashT = 0;
    this.dashCharges = stats.dashCharges;
    this.dashCool = 0;
    this.dashDir = [0, 0];
    this.invuln = 0;
    this.sprinting = false;
    this.speed = 0;
    this.dead = false;
    this.burn = 0;
    this.burnT = 0;
    this.bobT = 0;
    this.bob = 0;
    this.dip = 0;
    this.dipV = 0;
    this.roll = 0;
    this.fovKick = 0;
    this.recoilP = 0;
    this.recoilY = 0;
    this.recoilVP = 0;
    this.recoilVY = 0;
    this.punchP = 0;
    this.punchR = 0;
    this.stepAcc = 0;
    this.wade = false;
    this.downed = 0;
  }
  place(x, z, yawDeg = 0) {
    this.pos.set(x, this.level.heightAt(x, z), z);
    this.vel.set(0, 0, 0);
    this.yaw = yawDeg * DEG2RAD2;
    this.pitch = 0;
    this.onGround = true;
    this._camera(0);
  }
  eyePos(out = new pc.Vec3()) {
    return out.set(this.pos.x, this.pos.y + this.eye, this.pos.z);
  }
  aim(out = new pc.Vec3()) {
    const pitch = this.pitch + this.recoilP * DEG2RAD2,
      yaw = this.yaw + this.recoilY * DEG2RAD2,
      cosPitch = Math.cos(pitch);
    return out.set(-Math.sin(yaw) * cosPitch, Math.sin(pitch), -Math.cos(yaw) * cosPitch);
  }
  get moving() {
    return this.speed > 0.6;
  }
  hurt(dmg, srcX, srcZ, kind = 'hit') {
    if (this.dead || this.invuln > 0 || dmg <= 0) {
      return 0;
    }
    dmg *= this.stats.taken;
    this.sinceHit = 0;
    let toHp = dmg;
    if (this.shield > 0) {
      const absorbed = Math.min(this.shield, toHp);
      this.shield -= absorbed;
      toHp -= absorbed;
      if (this.shield <= 0 && this.cb.shieldBreak) {
        this.cb.shieldBreak();
      }
    }
    this.hp -= toHp;
    this.punchP += clamp(dmg * 0.22, 1, 7) * (Math.random() < 0.5 ? -1 : 1) * 0.6;
    this.punchR += clamp(dmg * 0.3, 1.5, 9) * (Math.random() < 0.5 ? -1 : 1);
    this.fx.shake(clamp(dmg * 0.022, 0.12, 0.8));
    let hitAngle = null;
    if (srcX != null) {
      const srcYaw = Math.atan2(-(srcX - this.pos.x), -(srcZ - this.pos.z));
      hitAngle = ((((this.yaw - srcYaw) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    }
    if (this.cb.hurt) {
      this.cb.hurt(dmg, hitAngle, kind, toHp > 0);
    }
    if (this.hp <= 0) {
      if (this.stats.secondWind > 0) {
        this.stats.secondWind--;
        this.hp = this.stats.hp * 0.5;
        this.invuln = 2;
        if (this.cb.secondWind) {
          this.cb.secondWind();
        }
      } else {
        this.hp = 0;
        this.dead = true;
        if (this.cb.die) {
          this.cb.die();
        }
      }
    }
    return dmg;
  }
  heal(amount) {
    const before = this.hp;
    this.hp = Math.min(this.stats.hp, this.hp + amount);
    return this.hp - before;
  }
  kick(pitch, yaw) {
    this.recoilVP += pitch * 26;
    this.recoilVY += yaw * 26;
  }
  push(x, y, z) {
    this.vel.x += x;
    this.vel.y += y;
    this.vel.z += z;
    if (y > 0.5) {
      this.onGround = false;
    }
  }
  update(dt) {
    const input = this.input,
      cfg = PLAYER,
      stats = this.stats,
      level = this.level;
    if (this.dead) {
      this.downed += dt;
      this.eye = lerp(this.eye, 0.45, Math.min(1, dt * 5));
      this.vel.x *= 0.9;
      this.vel.z *= 0.9;
      this._fall(dt);
      this._camera(dt);
      return;
    }
    const control = input.live && !this.frozen;
    if (control) {
      const sens = VIEW.sens * input.sens * lerp(1, this.adsFov / this.fovBase, this.ads);
      this.yaw -= input.dx * sens;
      this.pitch = clamp(this.pitch - input.dy * sens, -1.5, 1.5);
    }
    let moveF = 0,
      moveR = 0;
    if (control) {
      moveF = (input.down.forward ? 1 : 0) - (input.down.back ? 1 : 0);
      moveR = (input.down.right ? 1 : 0) - (input.down.left ? 1 : 0);
    }
    let sinYaw = Math.sin(this.yaw),
      cosYaw = Math.cos(this.yaw),
      wishX = -sinYaw * moveF + cosYaw * moveR,
      wishZ = -cosYaw * moveF - sinYaw * moveR,
      wishLen = Math.hypot(wishX, wishZ);
    if (wishLen > 1e-3) {
      wishX /= wishLen;
      wishZ /= wishLen;
    }
    const wantSprint = control && input.down.sprint && moveF > 0 && !this.crouching && this.ads < 0.3;
    this.sprinting = wantSprint && this.onGround && wishLen > 0;
    this.slideCool -= dt;
    if (control && input.hit.crouch) {
      if (this.onGround && this.speed > cfg.walk * 1.15 && this.slideCool <= 0 && this.sliding <= 0) {
        this._slide(wishLen > 0 ? wishX : -sinYaw, wishLen > 0 ? wishZ : -cosYaw);
      } else {
        this.crouching = !this.crouching;
      }
    }
    if (this.sliding > 0) {
      this.sliding -= dt;
      if (this.sliding <= 0 || this.speed < 3.2) {
        this.sliding = 0;
        this.crouching = control && !!input.down.crouch;
        this.slideCool = cfg.slide.cooldown;
      }
    }
    if (this.crouching && control && (input.hit.jump || input.hit.sprint)) {
      this.crouching = false;
    }
    this.dashCool -= dt * stats.dashRate;
    if (this.dashCharges < stats.dashCharges && this.dashCool <= 0) {
      this.dashCharges++;
      this.dashCool = this.dashCharges < stats.dashCharges ? cfg.dash.cooldown : 0;
      if (this.cb.dashReady) {
        this.cb.dashReady();
      }
    }
    if (control && input.hit.dash && this.dashCharges > 0 && this.dashT <= 0) {
      if (this.dashCharges === stats.dashCharges) {
        this.dashCool = cfg.dash.cooldown;
      }
      this.dashCharges--;
      this.dashT = cfg.dash.time;
      this.invuln = Math.max(this.invuln, cfg.dash.iframes);
      this.dashDir = wishLen > 0 ? [wishX, wishZ] : [-sinYaw, -cosYaw];
      this.sliding = 0;
      this.crouching = false;
      this.fovKick = 9;
      this.surge = stats.surge ? 2 : 0;
      if (this.cb.dash) {
        this.cb.dash(this.dashDir);
      }
    }
    this.invuln -= dt;
    this.surge = Math.max(0, (this.surge || 0) - dt);
    this.jumpBuf -= dt;
    if (control && input.hit.jump) {
      this.jumpBuf = cfg.jumpBuffer;
    }
    if (this.jumpBuf > 0) {
      const grounded = this.onGround || this.airTime < cfg.coyote;
      if (grounded || this.jumpsLeft > 0) {
        if (!grounded) {
          this.jumpsLeft--;
        }
        const slideBoost = this.sliding > 0 ? 1.08 : 1;
        this.vel.y = cfg.jump * (grounded ? 1 : 0.92);
        if (this.sliding > 0) {
          this.vel.x *= slideBoost;
          this.vel.z *= slideBoost;
          this.sliding = 0;
          this.slideCool = cfg.slide.cooldown;
        }
        this.onGround = false;
        this.airTime = cfg.coyote;
        this.jumpBuf = 0;
        this.crouching = false;
        if (!grounded) {
          this.fx.burst('dust', this.pos.x, this.pos.y, this.pos.z, 6, 0.8);
        }
        if (this.cb.jump) {
          this.cb.jump(!grounded);
        }
      }
    }
    const wading = level.terrain.isWater(this.pos.x, this.pos.z) && this.pos.y < 0.1;
    this.wade = wading;
    const targetSpeed =
      (this.sprinting ? cfg.sprint : this.crouching ? cfg.crouch : lerp(cfg.walk, cfg.ads, this.ads)) *
      stats.speed *
      (wading ? 0.72 : 1) *
      (this.slow > 0 ? 0.6 : 1);
    this.slow = Math.max(0, (this.slow || 0) - dt);
    if (this.dashT > 0) {
      this.dashT -= dt;
      const dashSpeed = cfg.dash.speed;
      this.vel.x = this.dashDir[0] * dashSpeed;
      this.vel.z = this.dashDir[1] * dashSpeed;
      if (this.vel.y < 0) {
        this.vel.y *= 0.5;
      }
      if (this.dashT <= 0) {
        const exitScale = (cfg.sprint * stats.speed * 1.1) / dashSpeed;
        this.vel.x *= exitScale;
        this.vel.z *= exitScale;
      }
      if (Math.random() < 0.6) {
        this.fx.burst('trail', this.pos.x, this.pos.y + 0.9, this.pos.z, 1, 2.4, {
          colors: ['#fffbe8', '#ffe9a8'],
          radius: 0.4,
          ball: true,
        });
      }
    } else if (this.sliding > 0) {
      const drag = Math.max(0, 1 - cfg.slide.friction * 0.2 * dt);
      this.vel.x *= drag;
      this.vel.z *= drag;
      this.vel.x += wishX * 6 * dt;
      this.vel.z += wishZ * 6 * dt;
      if (Math.random() < 0.5) {
        this.fx.burst('dust', this.pos.x, this.pos.y + 0.1, this.pos.z, 1, 1, {
          dir: [-this.vel.x, 2, -this.vel.z],
          angle: 40,
          speed: 0.5,
        });
      }
    } else if (this.onGround) {
      const hSpeed = Math.hypot(this.vel.x, this.vel.z);
      if (hSpeed > 0.01) {
        const drop = Math.max(hSpeed, 2.2) * cfg.friction * dt,
          keep = Math.max(0, hSpeed - drop) / hSpeed;
        this.vel.x *= keep;
        this.vel.z *= keep;
      }
      accelerate(this.vel, wishX, wishZ, targetSpeed, cfg.accel * dt);
    } else {
      accelerate(this.vel, wishX, wishZ, Math.max(targetSpeed * 0.9, 2), cfg.airAccel * dt);
    }
    const startY = this.pos.y,
      subSteps = Math.max(1, Math.ceil((Math.hypot(this.vel.x, this.vel.z) * dt) / 0.3));
    for (let subStep = 0; subStep < subSteps; subStep++) {
      this.pos.x += (this.vel.x * dt) / subSteps;
      this.pos.z += (this.vel.z * dt) / subSteps;
      const hit = this._hitOut || (this._hitOut = {});
      if (
        level.solids.resolve(
          this.pos,
          cfg.radius,
          this.pos.y,
          this.crouching || this.sliding > 0 ? 1.1 : cfg.height,
          this.onGround ? cfg.step : 0.25,
          hit,
        )
      ) {
        const into = this.vel.x * hit.nx + this.vel.z * hit.nz;
        if (into < 0) {
          this.vel.x -= hit.nx * into;
          this.vel.z -= hit.nz * into;
        }
      }
    }
    const dist = Math.hypot(this.pos.x, this.pos.z),
      bounds = level.bounds || 100;
    if (dist > bounds) {
      const pull = bounds / dist;
      this.pos.x *= pull;
      this.pos.z *= pull;
      const nx = this.pos.x / bounds,
        nz = this.pos.z / bounds,
        outward = this.vel.x * nx + this.vel.z * nz;
      if (outward > 0) {
        this.vel.x -= nx * outward;
        this.vel.z -= nz * outward;
      }
      this.atEdge = 0.5;
    }
    this.atEdge = Math.max(0, (this.atEdge || 0) - dt);
    this._fall(dt);
    this.speed = Math.hypot(this.vel.x, this.vel.z);
    this.sinceHit += dt;
    if (this.sinceHit > PLAYER.shieldDelay * stats.shieldDelay && this.shield < stats.shield) {
      this.shield = Math.min(stats.shield, this.shield + PLAYER.shieldRate * dt);
    }
    if (this.burn > 0 && ((this.burn -= dt), (this.burnT -= dt), this.burnT <= 0)) {
      this.burnT = 0.5;
      const prevSinceHit = this.sinceHit;
      this.hurt(this.burnDmg * 0.5, null, null, 'burn');
      this.sinceHit = Math.min(prevSinceHit, 1);
    }
    if (this.onGround && this.speed > 1.5 && this.sliding <= 0) {
      this.stepAcc += this.speed * dt;
      const stride = this.sprinting ? 2.5 : 1.9;
      if (this.stepAcc > stride) {
        this.stepAcc = 0;
        if (this.cb.step) {
          this.cb.step(wading, this.sprinting);
        }
        if (wading) {
          this.fx.burst('splash', this.pos.x, 0.05, this.pos.z, 4, 0.8);
        } else {
          if (this.sprinting) {
            this.fx.burst('dust', this.pos.x, this.pos.y + 0.05, this.pos.z, 2, 0.7);
          }
        }
      }
    }
    this.eye = lerp(this.eye, this.crouching || this.sliding > 0 ? VIEW.eyeCrouch : VIEW.eye, Math.min(1, dt * 14));
    this._camera(dt);
  }
  _slide(dirX, dirZ) {
    const cfg = PLAYER;
    this.sliding = cfg.slide.time;
    this.crouching = true;
    const speed = Math.max(this.speed * 1.12, cfg.slide.speed * this.stats.speed);
    this.vel.x = dirX * speed;
    this.vel.z = dirZ * speed;
    this.slideDir = [dirX, dirZ];
    this.fovKick = Math.max(this.fovKick, 5);
    if (this.cb.slide) {
      this.cb.slide();
    }
  }
  _fall(dt) {
    const cfg = PLAYER,
      level = this.level;
    this.vel.y -= cfg.gravity * dt;
    this.pos.y += this.vel.y * dt;
    const floorY = level.solids.floor(
        this.pos.x,
        this.pos.z,
        this.onGround ? this.pos.y + 0.02 : this.pos.y,
        this.onGround ? cfg.step : 0.3,
        cfg.radius,
      ),
      wasGrounded = this.onGround;
    if (this.pos.y <= floorY + 1e-3 || (wasGrounded && this.vel.y <= 0 && this.pos.y - floorY < 0.55)) {
      const impact = -this.vel.y;
      if (!wasGrounded && impact > 5) {
        this.dipV -= clamp(impact * 0.38, 1.5, 7);
        if (this.cb.land) {
          this.cb.land(impact);
        }
        if (impact > 9) {
          this.fx.burst('dust', this.pos.x, floorY + 0.05, this.pos.z, 8, 1);
        }
      }
      this.pos.y = floorY;
      this.vel.y = 0;
      this.onGround = true;
      this.airTime = 0;
      this.jumpsLeft = this.stats.jumps;
    } else {
      this.onGround = false;
      this.airTime += dt;
    }
  }
  _camera(dt) {
    const engine = this.engine,
      rig = engine.rig;
    if (dt > 0) {
      const spring = (value, vel, stiffness, damping) => {
        vel += (-value * stiffness - vel * damping) * dt;
        return [value + vel * dt, vel];
      };
      [this.recoilP, this.recoilVP] = spring(this.recoilP, this.recoilVP, 95, 15);
      [this.recoilY, this.recoilVY] = spring(this.recoilY, this.recoilVY, 95, 15);
      [this.dip, this.dipV] = spring(this.dip, this.dipV, 160, 17);
      this.punchP *= Math.exp(-dt * 9);
      this.punchR *= Math.exp(-dt * 8);
      this.fovKick *= Math.exp(-dt * 6);
      const walking = this.onGround && this.speed > 0.5 && this.sliding <= 0;
      this.bobT += dt * (walking ? clamp(this.speed, 2, 9) * 1.45 : 0);
      this.bob = lerp(this.bob, walking ? 1 : 0, Math.min(1, dt * 8));
      const sinY = Math.sin(this.yaw),
        cosY = Math.cos(this.yaw),
        sideVel = this.vel.x * cosY - this.vel.z * sinY,
        targetRoll = clamp(-sideVel * 0.32, -3, 3) + (this.sliding > 0 ? -5 : 0);
      this.roll = lerp(this.roll, targetRoll, Math.min(1, dt * 9));
    }
    let bobScale = 1 - this.ads * 0.8,
      bobY = Math.sin(this.bobT * 2) * 0.035 * this.bob * bobScale,
      bobX = Math.cos(this.bobT) * 0.028 * this.bob * bobScale,
      shakeP = 0,
      shakeY = 0,
      shakeR = 0;
    if (rig.shake > 2e-3) {
      const shake = rig.shake * 2.6;
      shakeP = (Math.random() - 0.5) * shake;
      shakeY = (Math.random() - 0.5) * shake;
      shakeR = (Math.random() - 0.5) * shake * 1.4;
      if (dt > 0) {
        rig.shake *= Math.exp(-dt * 7.5);
      }
    }
    const pitchDeg = this.pitch / DEG2RAD2 + this.recoilP + this.punchP + shakeP,
      yawDeg = this.yaw / DEG2RAD2 + this.recoilY + shakeY,
      cosYaw = Math.cos(this.yaw),
      sinYaw = Math.sin(this.yaw);
    this.cam.setPosition(this.pos.x + cosYaw * bobX, this.pos.y + this.eye + bobY + this.dip * 0.06, this.pos.z - sinYaw * bobX);
    yawQuat.setFromEulerAngles(0, yawDeg, 0);
    pitchRollQuat.setFromEulerAngles(pitchDeg, 0, this.roll + this.punchR + shakeR);
    this.cam.setRotation(yawQuat.mul(pitchRollQuat));
    const targetFov =
        lerp(this.fovBase + (this.sprinting ? VIEW.fovSprint - VIEW.fov : 0) + (this.sliding > 0 ? 4 : 0), this.adsFov, this.ads) +
        this.fovKick,
      fov = this.cam.camera.fov;
    this.cam.camera.fov = dt > 0 ? lerp(fov, targetFov, Math.min(1, dt * 12)) : targetFov;
  }
}
function accelerate(vel, dirX, dirZ, wishSpeed, accel) {
  const current = vel.x * dirX + vel.z * dirZ,
    add = wishSpeed - current;
  if (add <= 0) {
    return;
  }
  const gain = Math.min(accel, add);
  vel.x += dirX * gain;
  vel.z += dirZ * gain;
}
export { PlayerController };
