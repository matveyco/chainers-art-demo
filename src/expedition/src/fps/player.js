import { clamp, lerp } from '../core/util.js';
import { makeBaseStats } from './meta.js';
import { VIEW, PLAYER } from './config.js';
import { pc } from '../world/engine.js';
var DEG2RAD2 = Math.PI / 180;
var yawQuat = new pc.Quat();
var pitchQuat = new pc.Quat();
var rollQuat = new pc.Quat();
// Movement runs on a fixed 120 Hz step so jump height, landings and step-ups are the same at
// any frame rate; the camera shows the body interpolated between the last two steps.
var STEP = 1 / 120;
var MAX_STEPS = 15;
// Springs of the view are integrated in slices no longer than this (stable and frame-rate free).
var SPRING_SLICE = 1 / 240;

// ---------------------------------------------------------------------------------------------
// Camera API for the weapon code (gun feel)
//
//   player.aimOffsetP, player.aimOffsetY   degrees, set by the weapon code every frame.
//       Recoil offset of the aim. Added to the view AND to aim(), so the crosshair (screen centre)
//       always shows where bullets go. The player never changes them; it is the weapon's job to
//       climb and recover them. (The old recoilP/recoilY springs are gone; recoilP/recoilY still
//       read these values.)
//   player.viewPunch(pitchDeg, yawDeg, rollDeg)
//       Instant visual punch of the camera that returns with a critically damped spring
//       (about 100 ms). View only: aim() never sees it.
//   player.fovPunch(deg)
//       FOV kick (positive widens) applied through the camera projection, not camera.fov, so the
//       shadow cascades do not resize. Decays fast (half-life about 60 ms).
//   player.kick(pitch, yaw)
//       Legacy shim for the old recoil impulse: now only a small viewPunch. Remove the calls once
//       the weapon code drives aimOffsetP/aimOffsetY.
//
// Damage (hurt) punches view and aim together (hurtP/hurtY, clamped), so the crosshair stays true.
// Screen shake (engine.shake / fx.shake) is trauma-based, smooth, and view only.
// ---------------------------------------------------------------------------------------------
class PlayerController {
  constructor(engine, input, level, fx) {
    this.engine = engine;
    this.input = input;
    this.level = level;
    this.fx = fx;
    this.cam = engine.camera;
    this.pos = new pc.Vec3();
    this.vel = new pc.Vec3();
    this.prevPos = new pc.Vec3();
    this.renderPos = new pc.Vec3();
    this.yaw = 0;
    this.pitch = 0;
    this.eye = VIEW.eye;
    this.eyeV = 0;
    this.stats = makeBaseStats();
    this.aimOffsetP = 0;
    this.aimOffsetY = 0;
    this.fovBase = VIEW.fov;
    this.ads = 0;
    this.adsFov = 55;
    this.frozen = false;
    // set by the game: something with a `list` of beasts ({ alive, x, y, z, r, sc, def.size })
    this.beasts = null;
    this._acc = 0;
    this._hits = {};
    this._contact = { nx: 0, nz: 0, solid: null, count: 0, normals: [] };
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
    // FOV kicks go through the projection so shadow cascades (built from camera.fov) stay put.
    const camComp = this.cam && this.cam.camera;
    if (camComp) {
      camComp.calculateProjection = (mat) => {
        const fov = camComp.fov + this.fovKick + this.fovPunchDeg,
          f = 1 / Math.tan(fov * 0.5 * DEG2RAD2),
          aspect = camComp.aspectRatio || 1;
        if (camComp.horizontalFov) {
          mat.data[0] = f;
          mat.data[5] = f * aspect;
        } else {
          mat.data[0] = f / aspect;
          mat.data[5] = f;
        }
      };
    }
    // Pose the camera again right before rendering, so offsets the weapon code sets later in the
    // frame (aimOffset, viewPunch) show this frame and not the next one.
    // Beasts move after the player in a frame (a bite lunges the body forward): push the body
    // out of them again here, so the frame never shows the inside of a beast.
    if (engine.app && engine.app.on) {
      engine.app.on('prerender', () => {
        this._latePush();
        this._pose();
      });
    }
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
    this.downed = 0;
    this.wade = false;
    this.slow = 0;
    this.landT = 0;
    this.steep = false;
    this.slopeX = 0;
    this.slopeZ = 0;
    this.support = null;
    this.moved = 0;
    // camera state
    this.bobT = 0;
    this.bob = 0;
    this.stepPhase = 0;
    this.dip = 0;
    this.landY = 0;
    this.landV = 0;
    this.stepY = 0;
    this.stepV = 0;
    this.roll = 0;
    this.fovKick = 0;
    this.fovPunchDeg = 0;
    this.punchVP = 0;
    this.punchVY = 0;
    this.punchVR = 0;
    this.punchVPv = 0;
    this.punchVYv = 0;
    this.punchVRv = 0;
    this.hurtP = 0;
    this.hurtY = 0;
    this.hurtPv = 0;
    this.hurtYv = 0;
    this.trauma = 0;
    this.shakeT = 0;
  }
  // Old names, read-only: what the aim is offset by (recoil) and the pitch of the damage punch.
  get recoilP() {
    return this.aimOffsetP;
  }
  get recoilY() {
    return this.aimOffsetY;
  }
  get punchP() {
    return this.hurtP + this.punchVP;
  }
  get punchR() {
    return this.punchVR;
  }
  // Teleport. Stands on a walkable top under the point (within a step) and is pushed out of
  // anything taller, so a spawn point next to or inside a prop is safe.
  place(x, z, yawDeg = 0) {
    const level = this.level,
      solids = level.solids,
      cfg = PLAYER;
    this.pos.set(x, level.heightAt(x, z), z);
    if (solids) {
      for (let i = 0; i < 4; i++) {
        this.pos.y = solids.floor(this.pos.x, this.pos.z, level.heightAt(this.pos.x, this.pos.z), cfg.step, cfg.radius);
        if (!solids.resolve(this.pos, cfg.radius, this.pos.y, cfg.height, cfg.step)) break;
      }
      this.pos.y = solids.floor(this.pos.x, this.pos.z, level.heightAt(this.pos.x, this.pos.z), cfg.step, cfg.radius);
      this.support = solids.floorSolid || null;
    }
    this.prevPos.copy(this.pos);
    this.renderPos.copy(this.pos);
    this.vel.set(0, 0, 0);
    this.yaw = yawDeg * DEG2RAD2;
    this.pitch = 0;
    this.onGround = true;
    this.airTime = 0;
    this._acc = 0;
    this._hits = {};
    this.eye = this.dead ? this.eye : VIEW.eye;
    this.eyeV = 0;
    this.stepY = this.stepV = 0;
    this.landY = this.landV = 0;
    this._camera(0);
  }
  // Eye of the body as drawn this frame (interpolated, steps smoothed; no bob, dip or shake).
  // Origin of every shot, so bullets start where the camera is.
  eyePos(out = new pc.Vec3()) {
    return out.set(this.renderPos.x, this.renderPos.y + this.eye + this.stepY, this.renderPos.z);
  }
  // Unit aim direction: view angles plus the weapon's recoil offset and the damage punch.
  aim(out = new pc.Vec3()) {
    const pitch = clamp(this.pitch + (this.aimOffsetP + this.hurtP) * DEG2RAD2, -1.55, 1.55),
      yaw = this.yaw + (this.aimOffsetY + this.hurtY) * DEG2RAD2,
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
    // Flinch: view and aim move together (crosshair stays true), clamped so hits don't stack up.
    const flinch = clamp(dmg * 0.12, 0.6, 3.2);
    this.hurtP = clamp(this.hurtP + flinch, -5, 5);
    this.hurtY = clamp(this.hurtY + flinch * 0.5 * (Math.random() < 0.5 ? -1 : 1), -3, 3);
    this.viewPunch(0, 0, clamp(dmg * 0.25, 1, 6) * (Math.random() < 0.5 ? -1 : 1));
    this.fx.shake(clamp(dmg * 0.02, 0.12, 0.6));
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
  viewPunch(pitchDeg = 0, yawDeg = 0, rollDeg = 0) {
    this.punchVP = clamp(this.punchVP + pitchDeg, -12, 12);
    this.punchVY = clamp(this.punchVY + yawDeg, -12, 12);
    this.punchVR = clamp(this.punchVR + rollDeg, -15, 15);
  }
  fovPunch(deg) {
    this.fovPunchDeg = clamp(this.fovPunchDeg + deg, -10, 10);
  }
  kick(pitch, yaw) {
    this.viewPunch(pitch * 0.9, yaw * 0.9, 0);
  }
  push(x, y, z) {
    this.vel.x += x;
    this.vel.y += y;
    this.vel.z += z;
    if (y > 0.5) {
      this.onGround = false;
    }
  }
  // Called once per rendered frame with the (slow-motion scaled) frame time.
  update(dt) {
    if (!(dt > 0)) {
      return;
    }
    const input = this.input,
      hits = this._hits;
    if (!this.dead && input.live && !this.frozen) {
      // mouse look is per frame: it is not physics and should not wait for a step
      const sens = VIEW.sens * input.sens * lerp(1, this.adsFov / this.fovBase, this.ads);
      this.yaw -= input.dx * sens;
      this.pitch = clamp(this.pitch - input.dy * sens, -1.5, 1.5);
    }
    // one-frame presses wait for the next physics step (there may be none this frame)
    for (const key of ['jump', 'crouch', 'dash', 'sprint']) {
      if (input.hit[key]) hits[key] = true;
    }
    this._acc = Math.min(this._acc + dt, STEP * MAX_STEPS);
    while (this._acc >= STEP) {
      this._acc -= STEP;
      this.prevPos.copy(this.pos);
      this._step(STEP, hits);
      for (const key in hits) hits[key] = false;
    }
    this._camera(dt);
  }
  _step(h, hits) {
    const input = this.input,
      cfg = PLAYER,
      stats = this.stats,
      level = this.level;
    if (this.dead) {
      this.downed += h;
      const damp = Math.exp(-6.3 * h);
      this.vel.x *= damp;
      this.vel.z *= damp;
      this._vertical(h);
      this.speed = 0;
      return;
    }
    const control = input.live && !this.frozen;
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
    } else {
      wishX = wishZ = wishLen = 0;
    }
    // the weapon code sets blockSprint while firing, reloading or aiming (arsenal.js)
    const wantSprint = control && input.down.sprint && moveF > 0 && !this.crouching && this.ads < 0.3 && !this.blockSprint;
    this.sprinting = wantSprint && this.onGround && wishLen > 0;
    const hSpeed = Math.hypot(this.vel.x, this.vel.z);
    this.slideCool -= h;
    if (control && hits.crouch) {
      if (this.onGround && hSpeed > cfg.walk * stats.speed * 1.15 && this.slideCool <= 0 && this.sliding <= 0) {
        this._slide(wishLen > 0 ? wishX : -sinYaw, wishLen > 0 ? wishZ : -cosYaw);
      } else {
        this.crouching = !this.crouching;
      }
    }
    if (this.sliding > 0) {
      this.sliding -= h;
      if (this.sliding <= 0 || hSpeed < 3.2) {
        this.sliding = 0;
        this.crouching = control && !!input.down.crouch;
        this.slideCool = cfg.slide.cooldown;
      }
    }
    if (this.crouching && control && (hits.jump || hits.sprint)) {
      this.crouching = false;
    }
    this.dashCool -= h * stats.dashRate;
    if (this.dashCharges < stats.dashCharges && this.dashCool <= 0) {
      this.dashCharges++;
      this.dashCool = this.dashCharges < stats.dashCharges ? cfg.dash.cooldown : 0;
      if (this.cb.dashReady) {
        this.cb.dashReady();
      }
    }
    if (control && hits.dash && this.dashCharges > 0 && this.dashT <= 0) {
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
    this.invuln -= h;
    this.surge = Math.max(0, (this.surge || 0) - h);
    this.jumpBuf -= h;
    if (control && hits.jump) {
      this.jumpBuf = cfg.jumpBuffer;
    }
    const wading = level.terrain.isWater(this.pos.x, this.pos.z) && this.pos.y < 0.1;
    this.wade = wading;
    this.landT = Math.max(0, this.landT - h);
    let targetSpeed =
      (this.sprinting ? cfg.sprint : this.crouching ? cfg.crouch : lerp(cfg.walk, cfg.ads, this.ads)) *
      stats.speed *
      (wading ? 0.72 : 1) *
      (this.slow > 0 ? 0.6 : 1) *
      (this.landT > 0 ? 1 - cfg.landSlow.cut * (this.landT / cfg.landSlow.time) : 1);
    this.slow = Math.max(0, (this.slow || 0) - h);
    // Slopes: uphill is slower; too steep and the wish cannot push up it at all.
    const slope = Math.hypot(this.slopeX, this.slopeZ);
    if (this.onGround && slope > 1e-3 && wishLen > 0) {
      const up = (wishX * this.slopeX + wishZ * this.slopeZ) / slope,
        climb = up * slope;
      if (this.steep && up > 0) {
        wishX -= (this.slopeX / slope) * up;
        wishZ -= (this.slopeZ / slope) * up;
      } else if (climb > cfg.slopeSlow.from) {
        targetSpeed *= 1 - cfg.slopeSlow.cut * clamp((climb - cfg.slopeSlow.from) / (cfg.slopeMax - cfg.slopeSlow.from), 0, 1);
      }
    }
    if (this.dashT > 0) {
      this.dashT -= h;
      const dashSpeed = cfg.dash.speed;
      this.vel.x = this.dashDir[0] * dashSpeed;
      this.vel.z = this.dashDir[1] * dashSpeed;
      if (this.vel.y < 0) {
        this.vel.y *= Math.exp(-40 * h);
      }
      if (this.dashT <= 0) {
        const exitScale = (cfg.sprint * stats.speed * 1.1) / dashSpeed;
        this.vel.x *= exitScale;
        this.vel.z *= exitScale;
      }
      if (Math.random() < 0.3) {
        this.fx.burst('trail', this.pos.x, this.pos.y + 0.9, this.pos.z, 1, 2.4, {
          colors: ['#fffbe8', '#ffe9a8'],
          radius: 0.4,
          ball: true,
        });
      }
    } else if (this.sliding > 0) {
      const drag = Math.exp(-cfg.slide.friction * 0.2 * h);
      this.vel.x = this.vel.x * drag + wishX * 6 * h;
      this.vel.z = this.vel.z * drag + wishZ * 6 * h;
      capSpeed(this.vel, cfg.slide.max * stats.speed);
      if (Math.random() < 0.25) {
        this.fx.burst('dust', this.pos.x, this.pos.y + 0.1, this.pos.z, 1, 1, {
          dir: [-this.vel.x, 2, -this.vel.z],
          angle: 40,
          speed: 0.5,
        });
      }
    } else if (this.onGround) {
      // Source-style ground move: friction, then acceleration proportional to the wish speed,
      // so every target speed (walk, sprint, crouch) is reached exactly.
      applyFriction(this.vel, cfg.friction * (this.steep ? 0.15 : 1), cfg.stopSpeed, h);
      accelerate(this.vel, wishX, wishZ, targetSpeed, cfg.accel * targetSpeed * h);
      if (this.steep) {
        // slide down: gravity along the slope
        const pull = cfg.gravity / Math.sqrt(1 + slope * slope);
        this.vel.x -= this.slopeX * pull * h;
        this.vel.z -= this.slopeZ * pull * h;
      }
    } else {
      // Air control steers but never adds speed beyond max(current, air target): no strafe gain.
      const before = Math.hypot(this.vel.x, this.vel.z),
        airTarget = Math.max(targetSpeed * 0.9, 2);
      accelerate(this.vel, wishX, wishZ, airTarget, cfg.airAccel * h);
      capSpeed(this.vel, Math.max(before, airTarget));
    }
    // Jump after the ground move, so a jump buffered before landing still pays a step of friction.
    if (this.jumpBuf > 0) {
      const grounded = (this.onGround && !this.steep) || this.airTime < cfg.coyote;
      if (grounded || this.jumpsLeft > 0) {
        if (!grounded) {
          this.jumpsLeft--;
        }
        this.vel.y = cfg.jump * (grounded ? 1 : 0.92);
        if (this.sliding > 0) {
          this.vel.x *= cfg.slide.jumpBoost;
          this.vel.z *= cfg.slide.jumpBoost;
          capSpeed(this.vel, cfg.slide.max * stats.speed);
          this.sliding = 0;
          this.slideCool = cfg.slide.cooldown;
        }
        this.onGround = false;
        this.airTime = cfg.coyote;
        this.jumpBuf = 0;
        this.crouching = false;
        this.support = null;
        if (!grounded) {
          this.fx.burst('dust', this.pos.x, this.pos.y, this.pos.z, 6, 0.8);
        }
        if (this.cb.jump) {
          this.cb.jump(!grounded);
        }
      }
    }
    this._move(h);
    this._vertical(h);
    this.speed = Math.min(Math.hypot(this.vel.x, this.vel.z), this.moved / h);
    this.sinceHit += h;
    if (this.sinceHit > PLAYER.shieldDelay * stats.shieldDelay && this.shield < stats.shield) {
      this.shield = Math.min(stats.shield, this.shield + PLAYER.shieldRate * h);
    }
    if (this.burn > 0 && ((this.burn -= h), (this.burnT -= h), this.burnT <= 0)) {
      this.burnT = 0.5;
      const prevSinceHit = this.sinceHit;
      this.hurt(this.burnDmg * 0.5, null, null, 'burn');
      this.sinceHit = Math.min(prevSinceHit, 1);
    }
    // Footsteps and head bob share one clock: distance walked. One bob cycle per footstep.
    if (this.onGround && this.sliding <= 0 && this.speed > 0.5) {
      const stride = this.sprinting ? 2.5 : this.crouching ? 1.4 : 1.9,
        before = Math.floor(this.stepPhase);
      this.stepPhase += this.moved / stride;
      if (Math.floor(this.stepPhase) !== before && this.speed > 1.5) {
        if (this.cb.step) {
          this.cb.step(wading, this.sprinting);
        }
        if (wading) {
          this.fx.burst('splash', this.pos.x, 0.05, this.pos.z, 4, 0.8);
        } else if (this.sprinting) {
          this.fx.burst('dust', this.pos.x, this.pos.y + 0.05, this.pos.z, 2, 0.7);
        }
      }
    }
    this.bobT = this.stepPhase * Math.PI;
  }
  // Horizontal move in short sub-steps, pushed out of solids and beasts, clamped to the map.
  _move(h) {
    const cfg = PLAYER,
      level = this.level,
      solids = level.solids,
      contact = this._contact,
      height = this.crouching || this.sliding > 0 ? 1.1 : cfg.height,
      startX = this.pos.x,
      startZ = this.pos.z,
      subSteps = Math.max(1, Math.ceil((Math.hypot(this.vel.x, this.vel.z) * h) / 0.25));
    for (let subStep = 0; subStep < subSteps; subStep++) {
      this.pos.x += (this.vel.x * h) / subSteps;
      this.pos.z += (this.vel.z * h) / subSteps;
      if (this.onGround && !this.support) {
        // keep the feet on the terrain while moving, so the step gate below uses the real height
        this.pos.y = Math.max(this.pos.y, level.heightAt(this.pos.x, this.pos.z));
      }
      this._pushFromBeasts(height);
      if (solids.resolve(this.pos, cfg.radius, this.pos.y, height, this.onGround ? cfg.step : cfg.airStep, contact)) {
        this._clip(contact);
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
    this.atEdge = Math.max(0, (this.atEdge || 0) - h);
    this.moved = Math.hypot(this.pos.x - startX, this.pos.z - startZ);
  }
  // Remove the velocity going into every surface that pushed us (inside corners included).
  _clip(contact) {
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < contact.count; i++) {
        const nx = contact.normals[i * 2],
          nz = contact.normals[i * 2 + 1],
          into = this.vel.x * nx + this.vel.z * nz;
        if (into < 0) {
          this.vel.x -= nx * into;
          this.vel.z -= nz * into;
        }
      }
    }
  }
  // Beasts block the body (and so the camera); they are not pushed by it. The block is the beast's
  // own body seen from above: a box with rounded corners around its parts, turning with its
  // facing, plus BEAST_SKIN, so the camera stays clear of the snout, the flanks and a
  // lunging head. A beast charging in is blocked by its old circle until the hit lands (the
  // charge hit is tested at mob.r + 0.73 m from its centre, inside the snout of most chargers).
  _pushFromBeasts(height) {
    const list = this.beasts && this.beasts.list;
    if (!list) return;
    for (const beast of list) {
      if (!beast.alive || !(beast.r > 0)) continue;
      const foot = beastFootprint(beast);
      if (beast.y + foot.top <= this.pos.y + 0.05 || beast.y >= this.pos.y + height) continue;
      const dx = this.pos.x - beast.x,
        dz = this.pos.z - beast.z;
      let nx, nz, gap;
      if (foot.circle || (beast.state === 'attack' && beast.atk && beast.atk.kind === 'charge' && !beast.hitDone)) {
        const reach = beast.r * 0.85 + PLAYER.radius,
          distSq = dx * dx + dz * dz;
        if (distSq >= reach * reach) continue;
        const dist = Math.sqrt(distSq);
        nx = dist > 1e-4 ? dx / dist : Math.sin(this.yaw);
        nz = dist > 1e-4 ? dz / dist : Math.cos(this.yaw);
        gap = reach - dist;
      } else {
        // the body as drawn slides forward in a bite (lunge) and when shoved (mobs.js animate)
        const shift = Math.max(0, (beast.lunge || 0) * 0.5 * (beast.sc || 1) + (beast.shove || 0)),
          bound = foot.bound + shift;
        if (dx * dx + dz * dz >= bound * bound) continue;
        // world -> beast frame (+z is where it faces)
        const yawRad = (beast.yaw || 0) * DEG2RAD2,
          cos = Math.cos(yawRad),
          sin = Math.sin(yawRad),
          lx = dx * cos - dz * sin - foot.cx,
          lz = dx * sin + dz * cos - foot.cz - shift,
          qx = clamp(lx, -foot.ax, foot.ax),
          qz = clamp(lz, -foot.az, foot.az),
          ox = lx - qx,
          oz = lz - qz,
          dist = Math.hypot(ox, oz),
          reach = foot.rho + BEAST_SKIN;
        if (dist >= reach) continue;
        let ux, uz;
        gap = reach - dist;
        if (dist > 1e-4) {
          ux = ox / dist;
          uz = oz / dist;
        } else if (foot.ax - Math.abs(lx) < foot.az - Math.abs(lz)) {
          // deep inside (a beast landed on us): out of the nearer side
          ux = lx < 0 ? -1 : 1;
          uz = 0;
          gap += foot.ax - Math.abs(lx);
        } else {
          ux = 0;
          uz = lz < 0 ? -1 : 1;
          gap += foot.az - Math.abs(lz);
        }
        // beast frame -> world
        nx = ux * cos + uz * sin;
        nz = -ux * sin + uz * cos;
      }
      this.pos.x += nx * gap;
      this.pos.z += nz * gap;
      const into = this.vel.x * nx + this.vel.z * nz;
      if (into < 0) {
        this.vel.x -= nx * into;
        this.vel.z -= nz * into;
      }
    }
  }
  // The beast push of a step, once more after the beasts have moved this frame; the drawn body
  // (prevPos, renderPos) moves with it.
  _latePush() {
    if (!this.beasts || !this.level.solids) return;
    const cfg = PLAYER,
      height = this.crouching || this.sliding > 0 ? 1.1 : cfg.height,
      x = this.pos.x,
      z = this.pos.z;
    this._pushFromBeasts(height);
    if (this.pos.x === x && this.pos.z === z) return;
    if (this.level.solids.resolve(this.pos, cfg.radius, this.pos.y, height, this.onGround ? cfg.step : cfg.airStep, this._contact)) {
      this._clip(this._contact);
    }
    const dx = this.pos.x - x,
      dz = this.pos.z - z;
    this.prevPos.x += dx;
    this.prevPos.z += dz;
    this.renderPos.x += dx;
    this.renderPos.z += dz;
  }
  // Gravity and floor. The floor test is swept: any walkable top between the feet before and after
  // this step (or up to one step above them) is landed on, so fast falls never skip a top.
  _vertical(h) {
    const cfg = PLAYER,
      level = this.level,
      solids = level.solids,
      prevFeet = this.pos.y,
      wasGround = this.onGround,
      lastSupport = this.support;
    let floorY,
      landed = false,
      impact = 0;
    if (wasGround && this.vel.y <= 0) {
      floorY = solids.floor(this.pos.x, this.pos.z, prevFeet, cfg.step, cfg.radius, true);
      if (floorY >= prevFeet - cfg.step) {
        landed = true;
      } else {
        // walked off an edge higher than a step: start falling
        this.vel.y = -cfg.gravity * h;
        this.pos.y = prevFeet + this.vel.y * h;
      }
    } else {
      this.vel.y = Math.max(this.vel.y - cfg.gravity * h, -cfg.maxFall);
      const newY = prevFeet + this.vel.y * h;
      if (this.vel.y <= 0) {
        floorY = solids.floor(this.pos.x, this.pos.z, prevFeet, cfg.airStep, cfg.radius, true);
        if (newY <= floorY) {
          landed = true;
          impact = -this.vel.y;
        } else {
          this.pos.y = newY;
        }
      } else {
        // Rising. The push-out let us over any walkable top within airStep of the feet, so if
        // we are over one and below it, climb onto it (a small mantle) instead of rising inside it.
        floorY = solids.floor(this.pos.x, this.pos.z, newY, cfg.airStep, cfg.radius);
        if (solids.floorSolid && floorY > newY) {
          landed = true;
        } else {
          this.pos.y = Math.max(newY, level.heightAt(this.pos.x, this.pos.z));
        }
      }
    }
    if (landed) {
      const support = solids.floorSolid || null;
      if (!wasGround) {
        if (impact > 5) {
          // camera dip: a downward kick of the landing spring, a few cm, more for bigger falls
          this.landV -= clamp((impact - 4) * 0.3, 0.3, 3.6);
          if (this.cb.land) {
            this.cb.land(impact);
          }
          if (impact > 9) {
            this.fx.burst('dust', this.pos.x, floorY + 0.05, this.pos.z, 8, 1);
          }
        }
        // every landing costs some speed; a big fall also slows you for a moment
        applyFriction(this.vel, cfg.friction, cfg.stopSpeed, cfg.landFriction);
        const hard = clamp((impact - cfg.landSlow.from) / 8, 0, 1);
        if (hard > 0) {
          this.landT = Math.max(this.landT, cfg.landSlow.time * (0.4 + 0.6 * hard));
          this.vel.x *= 1 - 0.35 * hard;
          this.vel.z *= 1 - 0.35 * hard;
        }
      }
      // Vertical jumps of the body (steps, ledges, prop tops) are smoothed by the camera's step
      // spring; terrain following stays rigid.
      const rise = wasGround ? floorY - prevFeet : Math.max(0, floorY - prevFeet);
      if ((support || lastSupport) && Math.abs(rise) > 0.01) {
        const absorbed = clamp(this.stepY - rise, -0.7, 0.7) - this.stepY;
        this.stepY += absorbed;
        // the interpolated body must not show the jump either
        this.prevPos.y -= absorbed;
      }
      this.pos.y = floorY;
      this.vel.y = 0;
      this.onGround = true;
      this.airTime = 0;
      this.jumpsLeft = this.stats.jumps;
      this.support = support;
    } else {
      this.onGround = false;
      this.airTime += h;
      this.support = null;
    }
    // Slope under the feet. Walkable prop tops are flat; the top of a non-walkable solid (a big
    // rock, a tree stump of a column) is treated as too steep, so you slip off its nearest edge.
    if (this.onGround && !this.support) {
      const e = 0.35,
        x = this.pos.x,
        z = this.pos.z;
      this.slopeX = (level.heightAt(x + e, z) - level.heightAt(x - e, z)) / (2 * e);
      this.slopeZ = (level.heightAt(x, z + e) - level.heightAt(x, z - e)) / (2 * e);
      this.steep = Math.hypot(this.slopeX, this.slopeZ) > cfg.slopeMax;
    } else if (this.onGround && !this.support.walk) {
      const [outX, outZ] = edgeDirection(this.support, this.pos.x, this.pos.z, this.yaw);
      // "uphill" points inward, so the slide pulls outward
      this.slopeX = -outX * 1.5;
      this.slopeZ = -outZ * 1.5;
      this.steep = true;
    } else {
      this.slopeX = this.slopeZ = 0;
      this.steep = false;
    }
    if (this.steep) {
      this.airTime = cfg.coyote;
    }
    // A new feet height can put the body into a solid that was below the feet before (falling
    // past a non-walkable top, stepping down beside a wall): push out right away.
    if (this.pos.y !== prevFeet) {
      const height = this.crouching || this.sliding > 0 ? 1.1 : cfg.height;
      if (solids.resolve(this.pos, cfg.radius, this.pos.y, height, this.onGround ? cfg.step : cfg.airStep, this._contact)) {
        this._clip(this._contact);
        // the push moved us sideways: the ground there may be higher
        const ground = level.heightAt(this.pos.x, this.pos.z);
        if (this.pos.y < ground) {
          this.pos.y = ground;
          if (this.vel.y < 0) {
            this.vel.y = 0;
            this.onGround = true;
            this.airTime = 0;
            this.support = null;
          }
        }
      }
    }
  }
  _slide(dirX, dirZ) {
    const cfg = PLAYER;
    this.sliding = cfg.slide.time;
    this.crouching = true;
    const speed = Math.min(
      Math.max(Math.hypot(this.vel.x, this.vel.z) * 1.1, cfg.slide.speed * this.stats.speed),
      cfg.slide.max * this.stats.speed,
    );
    this.vel.x = dirX * speed;
    this.vel.z = dirZ * speed;
    this.slideDir = [dirX, dirZ];
    this.fovKick = Math.max(this.fovKick, 5);
    if (this.cb.slide) {
      this.cb.slide();
    }
  }
  // Advances the view springs by the frame time and poses the camera.
  _camera(dt) {
    const alpha = clamp(this._acc / STEP, 0, 1);
    this.renderPos.lerp(this.prevPos, this.pos, alpha);
    const rig = this.engine.rig;
    if (rig && rig.shake > 0) {
      // engine.shake() requests are trauma; the view shake is trauma squared
      this.trauma = Math.min(1, Math.max(this.trauma, rig.shake));
      rig.shake = 0;
    }
    if (dt > 0) {
      const eyeTarget = this.dead ? 0.45 : this.crouching || this.sliding > 0 ? VIEW.eyeCrouch : VIEW.eye;
      for (let left = dt; left > 1e-6; left -= SPRING_SLICE) {
        const s = Math.min(SPRING_SLICE, left);
        [this.eye, this.eyeV] = springTo(this.eye, this.eyeV, eyeTarget, this.dead ? 5 : 15, 1, s);
        [this.stepY, this.stepV] = springTo(this.stepY, this.stepV, 0, 17, 1, s);
        [this.landY, this.landV] = springTo(this.landY, this.landV, 0, 12, 0.6, s);
        [this.punchVP, this.punchVPv] = springTo(this.punchVP, this.punchVPv, 0, 42, 1, s);
        [this.punchVY, this.punchVYv] = springTo(this.punchVY, this.punchVYv, 0, 42, 1, s);
        [this.punchVR, this.punchVRv] = springTo(this.punchVR, this.punchVRv, 0, 30, 1, s);
        [this.hurtP, this.hurtPv] = springTo(this.hurtP, this.hurtPv, 0, 14, 1, s);
        [this.hurtY, this.hurtYv] = springTo(this.hurtY, this.hurtYv, 0, 14, 1, s);
      }
      this.fovKick *= Math.exp(-dt * 6);
      this.fovPunchDeg *= Math.exp(-dt * 11);
      this.trauma = Math.max(0, this.trauma - dt * 1.4);
      this.shakeT += dt;
      const walking = this.onGround && this.speed > 0.5 && this.sliding <= 0;
      this.bob = lerp(this.bob, walking ? 1 : 0, 1 - Math.exp(-dt * 8));
      const sinY = Math.sin(this.yaw),
        cosY = Math.cos(this.yaw),
        sideVel = this.vel.x * cosY - this.vel.z * sinY,
        targetRoll = clamp(-sideVel * 0.22, -2, 2) + (this.sliding > 0 ? -4 : 0);
      this.roll = lerp(this.roll, targetRoll, 1 - Math.exp(-dt * 9));
      const fovTarget = lerp(
          this.fovBase + (this.sprinting ? VIEW.fovSprint - VIEW.fov : 0) + (this.sliding > 0 ? 4 : 0),
          this.adsFov,
          this.ads,
        ),
        camComp = this.cam.camera;
      camComp.fov = lerp(camComp.fov, fovTarget, 1 - Math.exp(-dt * 12));
    } else {
      this.cam.camera.fov = lerp(this.fovBase, this.adsFov, this.ads);
    }
    // legacy: the view-model reads `dip` (old spring units, about 0.2 for a normal landing)
    this.dip = this.landY * 5;
    this._pose();
  }
  // Puts the camera where the body and every view offset say; no state is advanced.
  _pose() {
    const bobScale = 1 - this.ads * 0.8,
      bobAmp = (0.022 + 0.0025 * clamp(this.speed, 0, 9)) * this.bob * bobScale,
      // bobT advances pi per footstep: one dip per step, one sway left-right per two steps
      bobY = -Math.cos(this.bobT * 2) * bobAmp * 0.5 - bobAmp * 0.5,
      bobX = Math.cos(this.bobT) * 0.6 * bobAmp,
      shake = this.trauma * this.trauma,
      t = this.shakeT,
      shakeP = shake * 2.2 * (valueNoise(t * 17) * 2 - 1),
      shakeY = shake * 1.6 * (valueNoise(t * 17 + 37.1) * 2 - 1),
      shakeR = shake * 3 * (valueNoise(t * 13 + 71.3) * 2 - 1),
      pitchDeg = clamp(this.pitch / DEG2RAD2 + this.aimOffsetP + this.hurtP + this.punchVP + shakeP, -89, 89),
      yawDeg = this.yaw / DEG2RAD2 + this.aimOffsetY + this.hurtY + this.punchVY + shakeY,
      cosYaw = Math.cos(this.yaw),
      sinYaw = Math.sin(this.yaw),
      p = this.renderPos;
    this.cam.setPosition(p.x + cosYaw * bobX, p.y + this.eye + this.stepY + this.landY + bobY, p.z - sinYaw * bobX);
    yawQuat.setFromEulerAngles(0, yawDeg, 0);
    // roll turns about the view axis (applied last), so it never moves the crosshair
    pitchQuat.setFromEulerAngles(pitchDeg, 0, 0);
    rollQuat.setFromEulerAngles(0, 0, this.roll + this.punchVR + shakeR);
    this.cam.setRotation(yawQuat.mul(pitchQuat).mul(rollQuat));
  }
}
// Room the player's centre keeps from a beast's body (the old circle used the full body radius,
// 0.38 m, but around the circle, not the body). It covers the near plane, the view bob and a
// lunging head.
var BEAST_SKIN = 0.32;
var _footInv = new pc.Mat4();
var _footVec = new pc.Vec3();
// A beast's outline from above, in its own frame (+z = facing), measured once from its hit
// volumes as they stand after spawn: a rounded box with centre (cx, cz), straight half-lengths
// (ax, az) and corner radius rho; `top` above its feet; `bound` is a broad-phase
// radius around its origin. Also sets beast.front: how far ahead of its origin the player's
// centre is held (mobs.js stops a chase there, so a beast does not shove the player).
function beastFootprint(beast) {
  if (beast._foot) return beast._foot;
  const size = beast.def && beast.def.size,
    top = size ? size[1] * (beast.sc || 1) : 1.5,
    vols = beast.parts && beast.parts.vols;
  let foot = null;
  if (vols && vols.length && beast.e && beast.e.getWorldTransform) {
    _footInv.copy(beast.e.getWorldTransform()).invert();
    let minX = 1e9,
      maxX = -1e9,
      minZ = 1e9,
      maxZ = -1e9,
      maxY = 0;
    for (const vol of [...vols, ...(beast.parts.armor || [])]) {
      const world = vol.n.getWorldTransform();
      for (let c = 0; c < 8; c++) {
        _footVec.set(c & 1 ? vol.max[0] : vol.min[0], c & 2 ? vol.max[1] : vol.min[1], c & 4 ? vol.max[2] : vol.min[2]);
        world.transformPoint(_footVec, _footVec);
        _footInv.transformPoint(_footVec, _footVec);
        minX = Math.min(minX, _footVec.x);
        maxX = Math.max(maxX, _footVec.x);
        minZ = Math.min(minZ, _footVec.z);
        maxZ = Math.max(maxZ, _footVec.z);
        maxY = Math.max(maxY, _footVec.y);
      }
    }
    if (maxX > minX && maxZ > minZ) {
      const hx = (maxX - minX) / 2,
        hz = (maxZ - minZ) / 2,
        // corners rounded by half the shorter side: a full stadium left the Snapper's shell
        // corners uncovered
        rho = Math.min(hx, hz) * 0.5,
        cx = (maxX + minX) / 2,
        cz = (maxZ + minZ) / 2;
      foot = {
        circle: false,
        cx,
        cz,
        ax: hx - rho,
        az: hz - rho,
        rho,
        top: Math.max(top, maxY),
        bound: Math.hypot(cx, cz) + Math.max(hx, hz) + BEAST_SKIN + 0.05,
      };
      beast.front = cz + foot.az + rho + BEAST_SKIN;
    }
  }
  // a beast without hit volumes (a test rig's) keeps the old circle
  beast._foot = foot || { circle: true, top };
  return beast._foot;
}
function accelerate(vel, dirX, dirZ, wishSpeed, gain) {
  const current = vel.x * dirX + vel.z * dirZ,
    add = wishSpeed - current;
  if (add <= 0) {
    return;
  }
  const step = Math.min(gain, add);
  vel.x += dirX * step;
  vel.z += dirZ * step;
}
// Quake/Source friction: loses friction x max(speed, stopSpeed) per second, never reverses.
function applyFriction(vel, friction, stopSpeed, h) {
  const speed = Math.hypot(vel.x, vel.z);
  if (speed < 1e-4) {
    vel.x = vel.z = 0;
    return;
  }
  const keep = Math.max(0, speed - Math.max(speed, stopSpeed) * friction * h) / speed;
  vel.x *= keep;
  vel.z *= keep;
}
// Unit direction from a point on a solid's top toward its nearest edge.
function edgeDirection(solid, x, z, yaw) {
  const relX = x - solid.x,
    relZ = z - solid.z;
  if (solid.kind === 'cyl') {
    const d = Math.hypot(relX, relZ);
    return d > 1e-4 ? [relX / d, relZ / d] : [Math.sin(yaw), Math.cos(yaw)];
  }
  const localX = relX * solid.c + relZ * solid.s,
    localZ = -relX * solid.s + relZ * solid.c;
  let lx = 0,
    lz = 0;
  if (solid.hx - Math.abs(localX) < solid.hz - Math.abs(localZ)) {
    lx = localX < 0 ? -1 : 1;
  } else {
    lz = localZ < 0 ? -1 : 1;
  }
  // local -> world (inverse of the rotation above)
  return [lx * solid.c - lz * solid.s, lx * solid.s + lz * solid.c];
}
function capSpeed(vel, max) {
  const speed = Math.hypot(vel.x, vel.z);
  if (speed > max) {
    vel.x *= max / speed;
    vel.z *= max / speed;
  }
}
// Damped spring toward `target` (omega in rad/s, zeta 1 = critically damped), one small slice.
function springTo(value, vel, target, omega, zeta, h) {
  vel += (-(value - target) * omega * omega - 2 * zeta * omega * vel) * h;
  return [value + vel * h, vel];
}
// Smooth 1D value noise in [0, 1].
function valueNoise(x) {
  const i = Math.floor(x),
    f = x - i,
    u = f * f * (3 - 2 * f);
  return lerp(hash1(i), hash1(i + 1), u);
}
function hash1(i) {
  const s = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}
export { PlayerController, STEP as PLAYER_STEP };
