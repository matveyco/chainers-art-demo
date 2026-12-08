import { pc, ent, walkTree } from '../world/engine.js';
import { clamp, lerp, easeOutBack } from '../core/util.js';
import { WEAPONS, WEAPON_UPGRADE, VIEW, PLAYER } from './config.js';
import { SWING as ARM_SWING, attachArms, poseTrigger } from './viewarms.js';
import { metalMaterials, viewLook } from './viewenv.js';

// Live stats of one gun: the table entry, its tuning from level 3, upgrade level and the player's perks.
function weaponStats(id, level = 1, tune = null, playerStats = null) {
  const base = WEAPONS[id],
    stats = {
      ...base,
      id: id,
      level: level,
    };
  if (tune && level >= WEAPON_UPGRADE.tuneAt && base.tune[tune]) {
    Object.assign(stats, base.tune[tune].set);
  }
  stats.dmg = stats.dmg * (1 + WEAPON_UPGRADE.dmg * (level - 1)) * (playerStats ? playerStats.dmg : 1);
  stats.mag = Math.max(
    1,
    Math.round(stats.mag * (stats.magK || 1) * (playerStats ? playerStats.mag : 1) * (level >= 2 ? 1.1 : 1) * (level >= 4 ? 1.1 : 1)),
  );
  // Break actions, the beam's charge and the modelled magazines (six chambers, the five-round box) keep their size.
  if (base.mag === 1 || base.mag === 2 || base.kind === 'beam' || base.fixedMag) {
    stats.mag = Math.round(base.mag * (stats.magK || 1));
  }
  stats.rpm = stats.rpm * (playerStats ? playerStats.rate : 1);
  stats.reload = stats.reload * (stats.reloadK || 1) * (playerStats ? playerStats.reload : 1);
  stats.reserve = base.reserve === 1 / 0 ? 1 / 0 : Math.round(base.reserve * (playerStats ? playerStats.ammo : 1));
  stats.weak = stats.weak || 1;
  stats.handling = stats.handling || [0.3, 0.15];
  if (stats.blast) {
    stats.blast = [stats.blast[0], stats.blast[1] * (1 + WEAPON_UPGRADE.dmg * (level - 1)) * (playerStats ? playerStats.dmg : 1)];
  }
  return stats;
}

var DEG2RAD = Math.PI / 180;
var GUN = VIEW.gun;
var RECOIL_STEP = 1 / 240;
// Ground speed (m/s) below which the movement spread is zero: about 30 % of walk speed, as Counter-Strike does.
var MOVE_DEADZONE = 1.6;
var tmpA = new pc.Vec3();
var tmpB = new pc.Vec3();
var tmpRight = new pc.Vec3();
var tmpUp = new pc.Vec3();
var tmpEye = new pc.Vec3();
var tmpAim = new pc.Vec3();
var tmpMuzzle = new pc.Vec3();
var tmpDir = new pc.Vec3();
var smoothstep = (edge0, edge1, x) => {
  const k = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return k * k * (3 - 2 * k);
};
// 0 → 1 → 0 over [a, b] … [c, d], smooth at both ends.
var bump = (k, a, b, c, d) => (k < a || k > d ? 0 : k < b ? smoothstep(a, b, k) : k <= c ? 1 : 1 - smoothstep(c, d, k));

// A damped spring towards 0, stepped in closed form so the motion is the same at any frame rate and never
// explodes on a long frame. omega in rad/s, zeta the damping ratio (< 1 overshoots a little).
function springStep(s, omega, zeta, dt) {
  const x = s.x,
    v = s.v;
  if (Math.abs(x) < 1e-6 && Math.abs(v) < 1e-5) {
    s.x = 0;
    s.v = 0;
    return;
  }
  if (zeta >= 0.999) {
    const e = Math.exp(-omega * dt),
      c = v + omega * x;
    s.x = (x + c * dt) * e;
    s.v = (v - omega * c * dt) * e;
    return;
  }
  const wd = omega * Math.sqrt(1 - zeta * zeta),
    e = Math.exp(-zeta * omega * dt),
    cos = Math.cos(wd * dt),
    sin = Math.sin(wd * dt),
    b = (v + zeta * omega * x) / wd;
  s.x = e * (x * cos + b * sin);
  // derivative of e·(x cos + b sin): e·(−x·wd·sin + b·wd·cos) − zeta·omega·x(t)
  s.v = e * (-x * wd * sin + b * wd * cos) - zeta * omega * s.x;
}
var spring = () => ({ x: 0, v: 0 });
// Frame-rate independent "move a fraction towards": the share left after dt is exp(−rate·dt).
var approach = (from, to, rate, dt) => to + (from - to) * Math.exp(-rate * dt);

// Step `i` of a recoil pattern; past its end the last stretch repeats, so long magazines keep swaying.
function patternStep(pattern, i) {
  if (i < pattern.length) return pattern[i];
  const tail = Math.min(pattern.length, 16);
  return pattern[pattern.length - tail + ((i - pattern.length) % tail)];
}

// Pellet layout of a shotgun shell as [radius share of the cone, angle]: one in the middle, an inner ring and an
// outer ring. The whole layout is turned at random per shell and each pellet jitters a little, so a shell always
// throws the same density at the same range.
function pelletSlot(i, count) {
  if (count <= 1) return null;
  const inner = Math.max(1, Math.round((count - 1) * 0.42));
  if (i === 0) return [0.12, 0];
  if (i <= inner) return [0.5, ((i - 1) / inner) * Math.PI * 2];
  const outer = count - 1 - inner;
  return [0.93, ((i - 1 - inner) / outer) * Math.PI * 2 + Math.PI / outer];
}

// How far each named gun part moves (metres back or down, degrees for break and spin).
var VIEW_PART_TRAVEL = {
  default: {
    slide: 0.035,
    pump: 0.075,
    mag: 0.17,
    break: 38,
    spin: 60,
  },
  revolver: {
    slide: 0.02,
    spin: 60,
  },
  // The driver block's travel; at 35 mm its guide rods just meet the collar (artist-checked).
  nailer: {
    slide: 0.035,
    mag: 0.16,
    spin: 45,
  },
  // The knuckle turns on the pin without a gap up to about 35-40 degrees.
  shotgun: {
    break: 35,
  },
  // 7 cm of bolt travel clears the scope with the handle lifted.
  rifle: {
    pump: 0.07,
    mag: 0.14,
  },
  caster: {
    mag: 0.14,
    spin: 60,
  },
  launcher: {
    break: 35,
  },
  arc: {
    slide: 0.03,
    spin: 40,
  },
};
// Gun nodes the view model drives (see the art hand-off: .work/art/INTEGRATION.md).
var PART_NAMES = [
  'slide',
  'spin',
  'mag',
  'break',
  'pump',
  'muzzle',
  'eject',
  'sight',
  'trigger',
  'hammer',
  'hammer_l',
  'hammer_r',
  'latch',
  'shell',
  'shell_l',
  'shell_r',
];
// Trigger pull (degrees about the blade's local X), and the latch: [axis 'x' | 'y', degrees open].
var TRIGGER_PULL = { revolver: 18, shotgun: 12, nailer: 18, rifle: 14, caster: 16, launcher: 12, arc: 16 };
var LATCH_OPEN = { shotgun: ['y', 22], launcher: ['x', -14], caster: ['y', 65] };
// Hip framing per gun, in camera space after the gun-FOV scale: hip [right, up, forward(-)] in metres and turn
// [yaw (muzzle to the left +), pitch (muzzle up +), roll] in degrees. Both fade out as the gun comes up to the
// sight, so aiming still lines up each gun's `sight` node on the axis. Checked at the game camera: the gun reads
// bigger than the hands, its side shows, and nothing reaches the near plane. As in Counter-Strike the muzzle ends
// in the lower-right third, at least ~7.5 % of the screen height below and right of the crosshair (checked at
// 800 x 450 at rest and on the kick's peak), so the target, and the ground a lobbed jar lands on, stay in view.
// `ads` [right, up, forward(-)] moves the aimed pose off the sight and `adsTurn` [yaw, pitch, roll] turns it (both
// faded in with the aim): further out, lower and tipped up about the grip so the front post still meets the
// line while the frame behind it drops away and a beast at 10 m stays readable over the barrel.
var VIEW_FIT = {
  default: { hip: null, turn: [0, 0, 0] },
  revolver: { hip: [0.15, -0.15, -0.52], turn: [10, 3, -4], ads: [0, -0.03, -0.16], adsTurn: [0, 6, 0] },
  nailer: { hip: [0.16, -0.17, -0.58], turn: [12, 3, -3] },
  shotgun: { hip: [0.2, -0.218, -0.58], turn: [5, 3, -3], ads: [0, -0.045, -0.3], adsTurn: [0, 5, 0] },
  // higher and tipped muzzle-down about the grip, so the right hand shows on the grip under the scope
  rifle: { hip: [0.19, -0.135, -0.54], turn: [7, -4, -3] },
  caster: { hip: [0.205, -0.225, -0.72], turn: [5, 3, -3] },
  launcher: { hip: [0.22, -0.262, -0.7], turn: [5, 3, -3] },
  arc: { hip: [0.235, -0.232, -0.6], turn: [1, 3, -3] },
};
var NO_OFFSET = [0, 0, 0];
// First-person sleeve colour against the Chainer's shirt (the third-person body keeps the full colour).
var SLEEVE_SHADE = 0.75;
// Muzzle flash size per gun (the heavies flash big) and per rendered frame: [overall, cross / cone length,
// cone width]. The shot frame is the biggest; after it the hot gas pushes out and thins.
var FLASH_SIZE = { revolver: 1.2, nailer: 0.85, shotgun: 2.0, rifle: 1.5, launcher: 1.75 };
var FLASH_FRAMES = [
  [1, 1, 1],
  [0.8, 1.25, 0.8],
  [0.55, 1.5, 0.6],
];
// The screen shape VIEW_FIT is framed for (width / height).
var HIP_ASPECT = 16 / 9;
// How far (metres) the kick may push an aimed gun back towards the eye from its ADS position.
var ADS_KICK_ROOM = 0.03;
var partTravel = (weaponId, part) =>
  VIEW_PART_TRAVEL[weaponId] && VIEW_PART_TRAVEL[weaponId][part] !== void 0
    ? VIEW_PART_TRAVEL[weaponId][part]
    : VIEW_PART_TRAVEL.default[part];

// Reload choreography as key frames (share of the reload time). `seat` is the frame the rounds are visibly in
// the gun: that is when the ammo counter fills. Sounds are played on the key frames by Game (`rl_<sound>`).
var RELOAD_KEYS = {
  mag: [
    { at: 0.16, sound: 'mag_out' },
    { at: 0.6, sound: 'mag_in', seat: true },
    { at: 0.8, sound: 'rack', rack: true },
  ],
  cylinder: [
    { at: 0.1, sound: 'cyl_open' },
    { at: 0.2, eject: true },
    { at: 0.36, sound: 'shell_in' },
    { at: 0.46, sound: 'shell_in' },
    { at: 0.56, sound: 'shell_in' },
    { at: 0.74, sound: 'cyl_close', seat: true },
  ],
  break: [
    { at: 0.1, sound: 'break_open' },
    { at: 0.22, eject: true },
    { at: 0.46, sound: 'shell_in' },
    { at: 0.6, sound: 'shell_in', seat: true },
    { at: 0.8, sound: 'break_close' },
  ],
  jar: [
    { at: 0.1, sound: 'break_open' },
    { at: 0.24, eject: true },
    { at: 0.56, sound: 'shell_in', seat: true },
    { at: 0.8, sound: 'break_close' },
  ],
};
var reloadStyle = (view, id) =>
  view.parts.break ? (id === 'launcher' ? 'jar' : 'break') : view.parts.mag ? 'mag' : id === 'revolver' ? 'cylinder' : 'mag';

// The blood decal of a beast: its land (woods, marsh, shard); nests and anything else are shard.
var splatFamily = (mob) => {
  const zone = mob.def && mob.def.zone;
  return zone === 'woods' || zone === 'marsh' ? zone : 'shard';
};
// Casings: [half size x, y, z] in metres and colour.
var CASINGS = {
  brass: { size: [0.007, 0.007, 0.018], color: '#d8a83a', fx: ['#d8a83a', '#c4922a', '#e6c05a'] },
  shell: { size: [0.012, 0.012, 0.032], color: '#c8321c', fx: ['#c8321c', '#a02818'] },
  jar: { size: [0.03, 0.03, 0.05], color: '#6c7b25', fx: ['#6c7b25', '#4f5a1c'] },
};

// Until player.js grows the aim-offset API (aimOffsetP/Y, viewPunch, fovPunch), map it onto the old fields.
// With the new player this does nothing.
function legacyPlayer(player) {
  if (player._gunLegacy !== void 0) return player._gunLegacy;
  const legacy = typeof player.viewPunch !== 'function';
  player._gunLegacy = legacy;
  if (player.aimOffsetP === void 0) player.aimOffsetP = 0;
  if (player.aimOffsetY === void 0) player.aimOffsetY = 0;
  if (legacy) {
    player.viewPunch = (pitch, yaw, roll) => {
      player.punchP = (player.punchP || 0) + pitch;
      player.punchR = (player.punchR || 0) + roll;
    };
    player.fovPunch = (deg) => {
      player.fovKick = Math.max(player.fovKick || 0, deg);
    };
  }
  return legacy;
}

class ViewModel {
  constructor(engine, weaponId, colors) {
    this.id = weaponId;
    this.engine = engine;
    const def = WEAPONS[weaponId],
      holder = (this.holder = ent('view_' + weaponId)),
      hasModel = engine.hasModel(def.model),
      gun = (this.gun = engine.model(def.model, {
        batch: false,
        castShadows: false,
        size: [0.07, 0.12, 0.55],
        color: '#4a4c50',
      }));
    gun.setLocalEulerAngles(0, 180, 0);
    if (!hasModel && gun.children[0]) {
      gun.children[0].setLocalPosition(0, 0.03, 0.22);
    }
    holder.addChild(gun);
    this.parts = {};
    this.rest = {};
    // The hands: fp_arms on the gun's grip (right) and grip_l (left), posed for this gun (viewarms.js).
    let gripL = null;
    walkTree(gun, (node) => {
      if (node.name === 'grip_l') gripL = node;
    });
    this.arms = hasModel ? attachArms(engine, weaponId, gun, gripL) : null;
    walkTree(gun, (node) => {
      const nodeName = node.name || '';
      if (PART_NAMES.includes(nodeName)) {
        this.parts[nodeName] = node;
        this.rest[nodeName] = {
          p: node.getLocalPosition().clone(),
          r: node.getLocalEulerAngles().clone(),
        };
      }
      if (nodeName === 'glow_vents') {
        // The caster's vents keep their own heat (ventHeat), not the shared glow.
        this.ventMats = [];
        engine.glowOf(node, this.ventMats);
      } else if (nodeName.startsWith('glow_')) {
        (this.glow || (this.glow = [])).push(node);
      }
      if (node.render) {
        for (const meshInstance of node.render.meshInstances) {
          const matName = (meshInstance.material && meshInstance.material.name) || '';
          if (!matName.startsWith('tint_')) continue;
          const tinted = meshInstance.material.clone(),
            color = matName.startsWith('tint_sleeve')
              ? colors.sleeve
              : matName.startsWith('tint_cuff')
                ? colors.cuff
                : matName.startsWith('tint_skin_dark')
                  ? colors.skinDark
                  : colors.skin;
          tinted.diffuse = new pc.Color().fromString(color);
          // The sleeve and its cuff sit in the gun's shadow, nearest the eye: a step darker than the shirt, so the
          // hands and the gun lead the eye (cuff = shirt x 0.7 from Game, then this).
          if (matName.startsWith('tint_sleeve') || matName.startsWith('tint_cuff')) tinted.diffuse.mulScalar(SLEEVE_SHADE);
          tinted.gloss = 0.1;
          tinted.update();
          meshInstance.material = tinted;
        }
      }
    });
    if (viewLook.metal && engine.app) metalMaterials(engine.app, gun);
    this.glowMats = [];
    if (this.glow) {
      const mats = [];
      for (const glowNode of this.glow) {
        engine.glowOf(glowNode, mats);
      }
      this.glowMats = mats;
    }
    const sightPos = this.parts.sight ? this.parts.sight.getLocalPosition() : new pc.Vec3(0, 0.12, 0);
    // The aimed pose: the sight on the axis, moved and turned by the gun's VIEW_FIT ads / adsTurn (re-equip after
    // live-tuning them).
    const fit = VIEW_FIT[weaponId] || VIEW_FIT.default,
      adsOff = fit.ads || NO_OFFSET;
    this.adsPos = new pc.Vec3(sightPos.x + adsOff[0], -sightPos.y + adsOff[1], -VIEW.adsBack + sightPos.z + adsOff[2]);
    this.adsTurn = fit.adsTurn || NO_OFFSET;
    this.muzzleLocal = this.parts.muzzle ? null : new pc.Vec3(0, 0.05, 0.5);
    this._buildFlash(def);
    engine.toViewLayer(holder);
    holder.enabled = false;
    // Per-gun moving parts. Springs are stepped by Arsenal._animate.
    this.slide = spring();
    this.spinA = 0;
    this.spinTo = 0;
    this.boltT = 1;
    this.flashT = 0;
    this.flashN = 0;
    this.heat = 0;
    this.boltCase = false;
    // Seconds since the last shot, the trigger (0 rest … 1 pulled), the shotgun's two hammers and chambers
    // (fired = down / spent until the action opens), the caster's slow vent heat.
    this.shotT = 9;
    this.trigK = 0;
    this.hammer = { l: 0, r: 0 };
    this.fired = { l: false, r: false };
    this.reloadFired = { l: false, r: false };
    this.ventHeat = 0;
  }
  // The muzzle flash lives on the view-model layer so the gun cannot hide it: a white-hot core, a three-petal star
  // of flame and a forward tongue, all additive. Scaled, turned and stretched at random on every shot.
  _buildFlash(def) {
    const sheet = this.engine.tex && this.engine.tex('muzzle');
    if (sheet && (def.kind === 'bullet' || def.kind === 'lob')) {
      this._buildFlashCards(sheet);
      return;
    }
    const energy = def.kind !== 'bullet',
      mat = (hex, intensity, opacity = 0) => {
        const m = new pc.StandardMaterial();
        m.useLighting = false;
        m.useFog = false;
        m.diffuse = new pc.Color(0, 0, 0);
        m.emissive = new pc.Color().fromString(hex);
        m.emissiveIntensity = intensity;
        // The flame is blended over the scene (additive orange on a blue sky turns pink); the core adds light.
        if (opacity > 0) {
          m.blendType = pc.BLEND_NORMAL;
          m.opacity = opacity;
        } else {
          m.blendType = pc.BLEND_ADDITIVE;
        }
        m.depthWrite = false;
        m.cull = pc.CULLFACE_NONE;
        m.update();
        return m;
      },
      // Moderate intensities: additive emissive above ~2 clips to white under the post stack and reads pale.
      hot = mat(energy ? '#e8fffb' : '#ffe08a', 2.2),
      flame = mat(energy ? def.tracer : '#ff8418', energy ? 1.7 : 1.35, energy ? 0 : 0.9),
      flash = (this.flash = ent('flash')),
      piece = (material, sx, sy, sz, x, y, z, roll = 0) => {
        const node = ent('flash_p');
        node.addComponent('render', {
          type: 'box',
          material: material,
          castShadows: false,
          receiveShadows: false,
        });
        node.setLocalScale(sx, sy, sz);
        node.setLocalEulerAngles(0, 0, roll);
        node.setLocalPosition(x, y, z);
        flash.addChild(node);
        return node;
      };
    this.flashTongue = ent('flash_tongue');
    flash.addChild(this.flashTongue);
    piece(hot, 0.04, 0.04, 0.03, 0, 0, 0.012);
    for (let i = 0; i < 3; i++) {
      piece(flame, 0.2, 0.05, 0.01, 0, 0, 0.026, i * 60 + 30);
    }
    for (let i = 0; i < 4; i++) {
      // short side prongs, splayed forward
      const prong = piece(flame, 0.016, 0.016, 0.08, Math.cos(i * 1.571 + 0.785) * 0.035, Math.sin(i * 1.571 + 0.785) * 0.035, 0.05);
      prong.setLocalEulerAngles(Math.sin(i * 1.571 + 0.785) * -28, Math.cos(i * 1.571 + 0.785) * 28, 0);
    }
    const tongue = piece(flame, 0.04, 0.04, 0.26, 0, 0, 0.15),
      core = piece(hot, 0.02, 0.02, 0.15, 0, 0, 0.08);
    flash.removeChild(tongue);
    flash.removeChild(core);
    this.flashTongue.addChild(tongue);
    this.flashTongue.addChild(core);
    (this.parts.muzzle || this.gun).addChild(flash);
    if (!this.parts.muzzle) {
      flash.setLocalPosition(this.muzzleLocal);
    }
    flash.enabled = false;
  }
  // The painted flash (textures/muzzle.png, 4 frames of 64 px): facing back down the barrel a cross of four flame
  // petals round a small white-hot core (the star frames 0 and 1, shrunk), and along the barrel a cone of hot gas,
  // two crossed side cones (frames 2 and 3, u = 0 at the muzzle). Alpha-tested and unlit on the view-model layer,
  // drawn over the gun; the variants are picked at random on every shot and play out over three frames (see
  // Arsenal._animate).
  _buildFlashCards(sheet) {
    sheet.addressU = pc.ADDRESS_CLAMP_TO_EDGE;
    sheet.addressV = pc.ADDRESS_CLAMP_TO_EDGE;
    sheet.minFilter = pc.FILTER_NEAREST_MIPMAP_NEAREST;
    sheet.magFilter = pc.FILTER_NEAREST;
    const device = this.engine.app.graphicsDevice,
      flash = (this.flash = ent('flash')),
      mat = this.engine._flashMat || (this.engine._flashMat = (() => {
        const m = new pc.StandardMaterial();
        m.name = 'muzzle_card';
        m.useLighting = false;
        m.useFog = false;
        m.diffuse = new pc.Color(0, 0, 0);
        m.emissive = new pc.Color(1, 1, 1);
        m.emissiveMap = sheet;
        // An alpha-tested opaque card keeps the painted colours (additive orange on a blue sky turns pink);
        // bright enough for the bloom to catch it (art hand-off: x1.5-3).
        m.emissiveIntensity = 1.8;
        m.opacityMap = sheet;
        m.opacityMapChannel = 'a';
        m.alphaTest = 0.5;
        // Drawn over the gun: no depth test, and in the layer's transparent pass (after the opaque gun and hands),
        // so an aimed nailer or the launcher's tube cannot hide its own flash.
        m.blendType = pc.BLEND_NORMAL;
        m.depthTest = false;
        m.depthWrite = false;
        m.cull = pc.CULLFACE_NONE;
        m.update();
        return m;
      })()),
      card = (frame, corners) => {
        const u0 = frame / 4,
          u1 = (frame + 1) / 4,
          geometry = new pc.Geometry();
        geometry.positions = [];
        geometry.uvs = [];
        // corners: [x, y, z, u (0..1 within the frame), v]
        for (const c of corners) {
          geometry.positions.push(c[0], c[1], c[2]);
          geometry.uvs.push(u0 + (u1 - u0) * c[3], c[4]);
        }
        geometry.indices = [0, 1, 2, 0, 2, 3];
        const quad = pc.Mesh.fromGeometry(device, geometry),
          node = ent('flash_card');
        node.addComponent('render', { type: 'asset', meshInstances: [new pc.MeshInstance(quad, mat, node)], castShadows: false, receiveShadows: false });
        flash.addChild(node);
        node.enabled = false;
        return node;
      },
      F = 0.034,
      L = 0.24,
      W = 0.06,
      P = 0.12,
      PW = 0.046;
    // The front: a cross of four flame petals (the side-cone frames, u = 0 at the bore) in the plane across the
    // bore, each tipped a little forward so the cross opens like a cone, round a small white-hot core (the star
    // frame, shrunk). Two variants, the petals of unequal length so no two shots look alike.
    this.flashFront = [
      [2, [1, 0.72, 0.92, 0.66]],
      [3, [0.78, 1, 0.7, 0.95]],
    ].map(([frame, lengths], variant) => {
      const set = ent('flash_cross');
      flash.addChild(set);
      const core = card(variant, [[-F, -F, 0.004, 0, 0], [F, -F, 0.004, 1, 0], [F, F, 0.004, 1, 1], [-F, F, 0.004, 0, 1]]);
      core.reparent(set);
      core.enabled = true;
      lengths.forEach((k, i) => {
        const a = (i * Math.PI) / 2,
          ux = Math.cos(a),
          uy = Math.sin(a),
          vx = -uy,
          vy = ux,
          len = P * k,
          tip = 0.004 + len * 0.35,
          petal = card(frame, [
            [-vx * PW, -vy * PW, 0.006, 0, 0],
            [ux * len - vx * PW, uy * len - vy * PW, tip, 1, 0],
            [ux * len + vx * PW, uy * len + vy * PW, tip, 1, 1],
            [vx * PW, vy * PW, 0.006, 0, 1],
          ]);
        petal.reparent(set);
        petal.enabled = true;
      });
      set.enabled = false;
      return set;
    });
    // side cones: one card in the bore's vertical plane, one in its horizontal plane
    this.flashSide = [2, 3].map((frame) => {
      const holder = ent('flash_side');
      flash.addChild(holder);
      for (const flat of [false, true]) {
        const c = card(frame, flat
          ? [[-W, 0, 0, 0, 0], [-W, 0, L, 1, 0], [W, 0, L, 1, 1], [W, 0, 0, 0, 1]]
          : [[0, -W, 0, 0, 0], [0, -W, L, 1, 0], [0, W, L, 1, 1], [0, W, 0, 0, 1]]);
        c.reparent(holder);
        c.enabled = true;
      }
      holder.enabled = false;
      return holder;
    });
    this.flashTongue = null;
    (this.parts.muzzle || this.gun).addChild(flash);
    if (!this.parts.muzzle) {
      flash.setLocalPosition(this.muzzleLocal);
    }
    flash.enabled = false;
  }
  muzzle(out) {
    return this.parts.muzzle
      ? out.copy(this.parts.muzzle.getPosition())
      : this.gun.getWorldTransform().transformPoint(this.muzzleLocal, out);
  }
  // Where casings leave: the ejection port, or for the revolver the cylinder (it has no port).
  eject(out) {
    if (this.parts.eject) return out.copy(this.parts.eject.getPosition());
    if (this.parts.spin) return out.copy(this.parts.spin.getPosition());
    return this.muzzle(out);
  }
}

// Spent casings: drawn on the view-model layer for their first fraction of a second (so the gun never hides them),
// then handed to the world particle system to fall, bounce and tinkle.
class CasingPool {
  constructor(engine, fx) {
    this.engine = engine;
    this.fx = fx;
    this.list = [];
    this.mats = {};
  }
  _take(kind) {
    let c = this.list.find((item) => !item.on && item.kind === kind);
    if (!c) {
      if (this.list.length > 18) {
        c = this.list.find((item) => item.kind === kind) || null;
      }
      if (!c) {
        const look = CASINGS[kind],
          e = ent('casing');
        e.addComponent('render', {
          type: 'box',
          material: this.engine.flatMaterial(look.color),
          castShadows: false,
          receiveShadows: false,
        });
        e.setLocalScale(look.size[0] * 2, look.size[1] * 2, look.size[2] * 2);
        this.engine.toViewLayer(e);
        this.engine.app && this.engine.app.root.addChild(e);
        c = { e, kind, on: false, p: new pc.Vec3(), v: new pc.Vec3(), r: new pc.Vec3(), w: new pc.Vec3(), t: 0 };
        this.list.push(c);
      }
    }
    return c;
  }
  // pos: world position; vel: world velocity
  eject(kind, pos, vel) {
    const c = this._take(kind);
    c.on = true;
    c.t = 0;
    c.p.copy(pos);
    c.v.copy(vel);
    c.r.set(Math.random() * 360, Math.random() * 360, Math.random() * 360);
    c.w.set((Math.random() - 0.5) * 1800, (Math.random() - 0.5) * 900, (Math.random() - 0.5) * 1400);
    c.e.enabled = true;
    c.e.setPosition(c.p);
  }
  update(dt) {
    for (const c of this.list) {
      if (!c.on) continue;
      c.t += dt;
      c.v.y -= 17 * dt;
      c.p.x += c.v.x * dt;
      c.p.y += c.v.y * dt;
      c.p.z += c.v.z * dt;
      c.r.x += c.w.x * dt;
      c.r.y += c.w.y * dt;
      c.r.z += c.w.z * dt;
      if (c.t > 0.32) {
        c.on = false;
        c.e.enabled = false;
        const look = CASINGS[c.kind];
        this.fx.burst('shell', c.p.x, c.p.y, c.p.z, 1, (look.size[2] * 2) / 0.04, {
          colors: look.fx,
          dir: [c.v.x, c.v.y, c.v.z],
          angle: 0,
          speed: 0.001,
          flat: true,
          vel: [c.v.x, c.v.y, c.v.z],
        });
        continue;
      }
      c.e.setPosition(c.p);
      c.e.setEulerAngles(c.r.x, c.r.y, c.r.z);
    }
  }
  clear() {
    for (const c of this.list) {
      c.on = false;
      c.e.enabled = false;
    }
  }
}

class Arsenal {
  constructor(engine, input, player, level, fx, shots, mobs) {
    this.engine = engine;
    this.input = input;
    this.player = player;
    this.level = level;
    this.fx = fx;
    this.shots = shots;
    this.mobs = mobs;
    this.views = {};
    this.slots = [null, null, null];
    this.levels = {};
    this.tunes = {};
    this.ammo = {};
    this.cur = 0;
    this.last = 0;
    this.next = -1;
    this.state = 'ready';
    this.t = 0;
    this.reloadT = 1;
    // Per-gun fire clock: seconds until that gun may fire again. It carries the remainder between shots.
    this.cds = {};
    this.bloom = 0;
    this.ads = 0;
    // Click buffers (seconds left): a press is never lost while the gun is busy for a moment.
    this.want = 0;
    this.wantAlt = 0;
    this.charge = 0;
    this.beamAcc = 0;
    this.beamOn = false;
    this.sinceBeam = {};
    this.idle = 0;
    this.nades = 0;
    this.medkits = 0;
    this.free = false;
    // Recoil the player has to fight: degrees up and right, the index into the gun's pattern, time since a shot.
    this.rec = { p: 0, y: 0, i: 0, t: 9, acc: 0 };
    this.sinceShot = 9;
    this.emptyHeld = 0;
    this.dryT = 0;
    this.spent = {};
    // View-model motion: kick (metres back, degrees up/roll/yaw) and mouse sway (degrees).
    this.kick = { z: spring(), p: spring(), r: spring(), y: spring() };
    this.sway = { x: spring(), y: spring() };
    this.cb = {
      shot: null,
      hit: null,
      miss: null,
      reload: null,
      dry: null,
      swap: null,
      melee: null,
      throw: null,
      heal: null,
      sfx: null,
      need: null,
      key: null,
      volley: null,
      impact: null,
      beam: null,
    };
    this.colors = {
      sleeve: '#c8362f',
      cuff: '#8c241f',
      skin: '#ffd400',
      skinDark: '#c7a300',
    };
    this.frenzy = 0;
    this.frenzyT = 0;
    this._stats = new Map();
    this._knock = new Map();
    this._struck = new Set();
    this._killed = [];
    this._run = 0;
    this.casings = new CasingPool(engine, fx);
    // Live-tunable from the console (__fps.arsenal.viewFit.<gun>.hip / .turn).
    this.viewFit = VIEW_FIT;
    // ... and the left forearm swings (__fps.arsenal.armSwing.<gun>_l = [z, x], then re-equip).
    this.armSwing = ARM_SWING;
    this.viewLook = viewLook;
  }
  setColors(colors) {
    Object.assign(this.colors, colors);
  }
  equip(slots, levels = {}, tunes = {}) {
    for (const view of Object.values(this.views)) {
      view.holder.destroy();
    }
    this.views = {};
    this.slots = slots.slice();
    this.levels = {
      ...levels,
    };
    this.tunes = {
      ...tunes,
    };
    this._stats.clear();
    if (!this.viewRoot) {
      this.viewRoot = ent('viewroot');
      this.engine.camera.addChild(this.viewRoot);
      const fill = ent('gunfill');
      fill.addComponent('light', {
        type: 'directional',
        color: new pc.Color(1, 0.94, 0.84),
        intensity: 0.75,
        castShadows: false,
        layers: [this.engine.viewLayer.id],
      });
      fill.setLocalEulerAngles(38, 150, 0);
      this.engine.camera.addChild(fill);
    }
    for (const weaponId of slots) {
      if (!weaponId) continue;
      const view = new ViewModel(this.engine, weaponId, this.colors);
      this.viewRoot.addChild(view.holder);
      this.views[weaponId] = view;
      const stats = this.stats(weaponId);
      this.ammo[weaponId] = {
        mag: stats.mag,
        reserve: stats.reserve,
      };
      this.cds[weaponId] = 0;
      this.spent[weaponId] = 0;
    }
    this.cur = this.slots[1] ? 1 : 0;
    this.last = 0;
    this._show();
    this.state = 'draw';
    this.t = 0;
    this.want = 0;
    this.wantAlt = 0;
    this.bloom = 0;
    this.casings.clear();
  }
  // Stats are rebuilt once per frame at most (they depend on perks that change during a run).
  stats(weaponId) {
    let stats = this._stats.get(weaponId);
    if (!stats) {
      stats = weaponStats(weaponId, this.levels[weaponId] || 1, this.tunes[weaponId] || null, this.player.stats);
      this._stats.set(weaponId, stats);
    }
    return stats;
  }
  get id() {
    return this.slots[this.cur];
  }
  get W() {
    return this.id ? this.stats(this.id) : null;
  }
  get view() {
    return this.views[this.id];
  }
  refill(fraction = 1) {
    let changed = false;
    for (const weaponId of this.slots) {
      if (!weaponId) continue;
      const stats = this.stats(weaponId),
        ammo = this.ammo[weaponId];
      if (stats.reserve !== 1 / 0 && ammo.reserve < stats.reserve) {
        ammo.reserve = Math.min(stats.reserve, ammo.reserve + Math.ceil(stats.reserve * fraction));
        changed = true;
      }
    }
    return changed;
  }
  needsAmmo() {
    for (const weaponId of this.slots) {
      if (!weaponId) continue;
      const stats = this.stats(weaponId);
      if (stats.reserve !== 1 / 0 && this.ammo[weaponId].reserve < stats.reserve) return true;
    }
    return false;
  }
  _show() {
    for (const [weaponId, view] of Object.entries(this.views)) {
      view.holder.enabled = weaponId === this.id;
    }
  }
  swapTo(slot) {
    if (slot === this.cur || !this.slots[slot] || this.state === 'holster') return;
    this.next = slot;
    this.state = 'holster';
    this.t = 0;
    this.want = 0;
    this.wantAlt = 0;
    this._setBeam(false);
    this.charge = 0;
  }
  update(dt) {
    const input = this.input,
      player = this.player;
    this._stats.clear();
    let weapon = this.W,
      view = this.view;
    if (!weapon || !view) {
      return;
    }
    const legacy = legacyPlayer(player);
    if (legacy) this._syncLegacy();
    const canAct = input.live && !player.frozen && !player.dead;
    this.t += dt;
    this.idle += dt;
    this.sinceShot += dt;
    this.dryT -= dt;
    this.frenzyT -= dt;
    if (this.frenzyT <= 0) {
      this.frenzy = 0;
    }
    // Holstered guns: their clocks run down and the arc recharges in the holster too.
    for (const weaponId of this.slots) {
      if (!weaponId || weaponId === this.id) continue;
      this.cds[weaponId] = Math.max(0, (this.cds[weaponId] || 0) - dt);
      this._beamRegen(weaponId, dt);
    }
    if (canAct) {
      if (input.hit.slot1) {
        this.swapTo(0);
      } else if (input.hit.slot2) {
        this.swapTo(1);
      } else if (input.hit.slot3) {
        this.swapTo(2);
      } else if (input.hit.swap && this.slots[this.last]) {
        this.swapTo(this.last);
      } else if (input.wheel) {
        const filled = [0, 1, 2].filter((slot) => this.slots[slot]),
          curIdx = filled.indexOf(this.cur);
        this.swapTo(filled[(curIdx + (input.wheel > 0 ? 1 : filled.length - 1)) % filled.length]);
      }
    }
    if (this.state === 'holster' && this.t >= weapon.handling[1]) {
      // The new gun is posed in this same frame (no frame at the camera origin, P22).
      this.last = this.cur;
      this.cur = this.next;
      this._show();
      this.state = 'draw';
      this.t = 0;
      this.bloom = 0;
      if (this.cb.swap) {
        this.cb.swap(this.id);
      }
      weapon = this.W;
      view = this.view;
    }
    if (this.state === 'draw' && this.t >= weapon.handling[0]) {
      this.state = 'ready';
    }
    const ammo = this.ammo[this.id],
      doubleBarrel = !!(weapon.both && weapon.id === 'shotgun'),
      wantAds =
        canAct &&
        input.down.aim &&
        !doubleBarrel &&
        this.state !== 'reload' &&
        this.state !== 'holster' &&
        this.state !== 'heal' &&
        this.state !== 'throw' &&
        !player.sprinting;
    this.ads = clamp(this.ads + ((wantAds ? 1 : -1) * dt) / weapon.adsTime, 0, 1);
    player.ads = this.ads;
    player.adsFov = weapon.adsFov;
    if (canAct && this.state === 'ready') {
      if (input.hit.reload && ammo.mag < weapon.mag && ammo.reserve > 0 && weapon.kind !== 'beam') {
        this._reload(weapon);
      } else if (input.hit.melee) {
        this.state = 'melee';
        this.t = 0;
        this.hitDone = false;
        if (this.cb.melee) {
          this.cb.melee();
        }
      } else if (input.hit.grenade) {
        if (this.nades > 0 || this.free) {
          this.state = 'throw';
          this.t = 0;
          this.hitDone = false;
        } else if (this.cb.need) {
          this.cb.need('grenade');
        }
      } else if (input.hit.heal) {
        if (this.medkits > 0 && player.hp < player.stats.hp) {
          this.state = 'heal';
          this.t = 0;
          this.hitDone = false;
        } else if (this.cb.need) {
          this.cb.need(this.medkits > 0 ? 'full' : 'medkit');
        }
      }
    }
    this._states(dt, weapon, ammo, view);
    // Recovery runs up to the moment the first shot of this frame is due, the shot leaves along that aim, and the
    // rest of the frame recovers after it (a long frame must not let a held spray drift back before it fires).
    const wantsNow =
        canAct &&
        weapon.kind !== 'beam' &&
        !weapon.charge &&
        (input.hit.fire || this.want > 0 || this.wantAlt > 0 || (weapon.auto && input.down.fire)),
      beforeShot = wantsNow ? clamp(this.cds[weapon.id] || 0, 0, dt) : dt;
    this._recover(beforeShot, weapon);
    this._applyAim();
    this._trigger(dt, weapon, ammo, canAct, doubleBarrel);
    this._recover(dt - beforeShot, weapon);
    this._applyAim();
    // Firing, charging, beaming or reloading holds the sprint off. player.update reads this next frame
    // (player.blockSprint); until the new player does, only the gun pose lowers.
    this.blockSprint =
      canAct &&
      (this.sinceShot < GUN.sprintBlock ||
        this.beamOn ||
        this.charge > 0 ||
        this.state === 'reload' ||
        (!!input.down.fire && this.state === 'ready'));
    player.blockSprint = this.blockSprint;
    // player.update posed the camera before this frame's shot; re-pose it so the kick shows on the shot frame.
    if (typeof player.poseCamera === 'function') player.poseCamera();
    this._animate(dt, weapon, view);
    this.casings.update(dt);
  }
  // Timed states: reload key frames, melee, throw, medkit.
  _states(dt, weapon, ammo, view) {
    const player = this.player;
    if (this.state === 'reload') {
      const k = clamp(this.t / this.reloadT, 0, 1),
        prev = this._reloadK;
      for (const key of RELOAD_KEYS[this._reloadStyle] || RELOAD_KEYS.mag) {
        if (prev < key.at && k >= key.at) {
          this._reloadKey(key, weapon, ammo, view);
        }
      }
      this._reloadK = k;
      if (k >= 1) {
        if (!this.hitDone) this._seat(weapon, ammo);
        this.spent[weapon.id] = 0;
        this.state = 'ready';
      }
    } else if (this.state === 'melee') {
      if (!this.hitDone && this.t >= PLAYER.melee.time * 0.34) {
        this.hitDone = true;
        this._melee();
      }
      if (this.t >= PLAYER.melee.time) {
        this.state = 'ready';
      }
    } else if (this.state === 'throw') {
      if (!this.hitDone && this.t >= 0.2) {
        this.hitDone = true;
        this._throw();
      }
      if (this.t >= 0.5) {
        this.state = 'ready';
      }
    } else if (this.state === 'heal') {
      if (!this.hitDone && this.t >= PLAYER.medkit.time * 0.8) {
        this.hitDone = true;
        this.medkits--;
        const healed = player.heal(PLAYER.medkit.heal);
        if (this.cb.heal) {
          this.cb.heal(healed);
        }
        const pos = player.pos;
        this.fx.burst('heal', pos.x, pos.y + 1, pos.z, 16, 1.2, {
          radius: 0.5,
        });
      }
      if (this.t >= PLAYER.medkit.time) {
        this.state = 'ready';
      }
    }
  }
  _reloadKey(key, weapon, ammo, view) {
    if (key.sound && this.cb.key) {
      this.cb.key(key.sound, weapon.id, !!key.seat);
    }
    if (key.eject) {
      const spent = this.spent[weapon.id] || 0;
      if (spent > 0) {
        this._ejectSpent(view, weapon, spent);
      }
      this.spent[weapon.id] = 0;
    }
    if (key.seat && !this.hitDone) {
      this._seat(weapon, ammo);
    }
    if (key.rack) {
      view.slide.x = 1;
      view.slide.v = 0;
      if (weapon.id === 'rifle') view.boltT = 0.2;
    }
  }
  // The rounds are in: fill the magazine from the reserve.
  _seat(weapon, ammo) {
    this.hitDone = true;
    const needed = weapon.mag - ammo.mag,
      loaded = ammo.reserve === 1 / 0 ? needed : Math.min(needed, ammo.reserve);
    ammo.mag += loaded;
    if (ammo.reserve !== 1 / 0) {
      ammo.reserve -= loaded;
    }
  }
  _trigger(dt, weapon, ammo, canAct, doubleBarrel) {
    const input = this.input,
      player = this.player,
      held = canAct && !!input.down.fire;
    // No shot is ever buffered past death or a pause (P30).
    if (!canAct) {
      this.want = 0;
      this.wantAlt = 0;
    }
    if (canAct && input.hit.fire) {
      this.want = GUN.clickBuffer;
    }
    if (canAct && doubleBarrel && input.hit.aim) {
      this.wantAlt = GUN.clickBuffer;
    }
    this.beamOn = false;
    if (weapon.kind === 'beam') {
      this._beam(dt, weapon, ammo, held && this.state === 'ready');
      this.want = 0;
      this.cds[weapon.id] = 0;
      return;
    }
    this._setBeam(false);
    if (weapon.charge) {
      this._charged(dt, weapon, ammo, canAct, input);
      this.want = 0;
      return;
    }
    let cd = (this.cds[weapon.id] || 0) - dt,
      fired = 0,
      wants = () => (weapon.auto && held) || this.want > 0 || this.wantAlt > 0;
    if (wants() && player.sprinting) {
      // Firing ends a sprint; the gun comes up first (sprintOut of the sprint pose).
      player.sprinting = false;
    }
    const raised = this._run < GUN.sprintOut;
    while (wants() && this.state === 'ready' && raised && cd <= 0 && fired < 8) {
      if (ammo.mag > 0 || this.free) {
        const both = this.wantAlt > 0 && doubleBarrel;
        if (both) {
          this.wantAlt = 0;
        } else {
          this.want = 0;
        }
        this._fire(weapon, ammo, both ? 2 : 1);
        cd += 60 / (weapon.rpm * (1 + this.frenzy * 0.05 * player.stats.frenzy));
        fired++;
      } else {
        // Empty: a dry click on the press, and again every so often while the trigger stays down.
        if (this.dryT <= 0 && (this.want > 0 || this.wantAlt > 0 || held) && this.cb.dry) {
          this.cb.dry();
          this.dryT = 0.32;
        }
        this.want = 0;
        this.wantAlt = 0;
        if (input.hit.fire && ammo.reserve <= 0) {
          const fallbackSlot = [1, 2, 0].find(
            (slot) =>
              slot !== this.cur && this.slots[slot] && (this.ammo[this.slots[slot]].mag > 0 || this.ammo[this.slots[slot]].reserve > 0),
          );
          if (fallbackSlot !== void 0) {
            this.swapTo(fallbackSlot);
            if (this.cb.need) {
              this.cb.need('ammo');
            }
          }
        }
        break;
      }
    }
    // Idle time is not banked: only a running burst carries its remainder into the next frame.
    this.cds[weapon.id] = fired ? cd : Math.max(0, cd);
    this.want -= dt;
    this.wantAlt -= dt;
    if (player.sprinting && this.state === 'reload') {
      player.sprinting = false;
    }
    // Empty magazine: reload once the trigger is let go (or after holding it on the dry click for a moment).
    const empty = this.state === 'ready' && ammo.mag <= 0 && ammo.reserve > 0 && !this.free;
    this.emptyHeld = empty && held ? this.emptyHeld + dt : 0;
    if (empty && ((!held && this.sinceShot > 0.22) || this.emptyHeld > 0.45)) {
      this._reload(weapon);
    }
  }
  _reload(weapon) {
    this.state = 'reload';
    this.t = 0;
    this.hitDone = false;
    this.reloadT = Math.max(0.2, weapon.reload);
    this._reloadK = 0;
    this._reloadStyle = reloadStyle(this.view, weapon.id);
    // Which chambers the opened action shows spent (the shotgun's shells come out, fresh ones go in).
    const view = this.view;
    view.reloadFired.l = view.fired.l || weapon.id !== 'shotgun';
    view.reloadFired.r = view.fired.r || weapon.id !== 'shotgun';
    this.want = 0;
    this.wantAlt = 0;
    if (this.cb.reload) {
      this.cb.reload(weapon.id, this.reloadT);
    }
  }
  // Cone half-angle in degrees for the next shot (the HUD draws exactly this).
  // Aiming tightens only the still cone and the bloom; moving and jumping are added after it, so a scoped or
  // aimed shot on the move is as wild as from the hip (Counter-Strike's AWP: stop to shoot). Below MOVE_DEADZONE
  // the player counts as standing, so a counter-strafe gives a few accurate frames, not one.
  _spread(weapon) {
    const player = this.player,
      acc = weapon.spread,
      speed = player.sliding > 0 ? Math.max(player.speed, PLAYER.walk * 1.4) : player.speed,
      walkK = clamp((speed - MOVE_DEADZONE) / (PLAYER.walk - MOVE_DEADZONE), 0, 1.5);
    let move = acc[1] * walkK;
    if (!player.onGround) {
      move += acc[2] * (0.6 + 0.4 * Math.min(1, walkK));
    }
    let cone = (acc[0] + this.bloom) * lerp(1, weapon.adsSpread ?? 0.5, this.ads) + move;
    if (player.crouching && player.sliding <= 0) {
      cone *= 0.8;
    }
    return cone;
  }
  get spread() {
    const weapon = this.W;
    return weapon ? this._spread(weapon) : 1;
  }
  // A direction inside the cone: radius = cone × r (r in 0..1), so shots crowd the centre as in Counter-Strike.
  _dir(spreadDeg, out, slot = null, turn = 0) {
    const aim = this.player.aim(out);
    if (spreadDeg <= 0) {
      return aim;
    }
    let radiusK, around;
    if (slot) {
      radiusK = clamp(slot[0] + (Math.random() - 0.5) * 0.16, 0, 1);
      around = slot[1] + turn + (Math.random() - 0.5) * 0.3;
    } else {
      radiusK = Math.random();
      around = Math.random() * Math.PI * 2;
    }
    const tilt = radiusK * spreadDeg * DEG2RAD;
    tmpA.set(0, 1, 0);
    tmpRight.cross(aim, tmpA).normalize();
    tmpUp.cross(tmpRight, aim).normalize();
    const rightK = Math.cos(around) * Math.sin(tilt),
      upK = Math.sin(around) * Math.sin(tilt),
      fwdK = Math.cos(tilt),
      ax = aim.x,
      ay = aim.y,
      az = aim.z;
    return out.set(
      ax * fwdK + tmpRight.x * rightK + tmpUp.x * upK,
      ay * fwdK + tmpRight.y * rightK + tmpUp.y * upK,
      az * fwdK + tmpRight.z * rightK + tmpUp.z * upK,
    );
  }
  // ---- recoil: a learnable pattern accumulated into the aim, recovering after a short delay
  _recoilShot(weapon, rounds, boost = 1) {
    const R = weapon.recoil,
      rec = this.rec,
      k = lerp(1, R.ads ?? 0.8, this.ads) * (rounds > 1 ? 1.5 : 1) * boost,
      step = patternStep(R.pattern, rec.i),
      jitter = R.jitter || 0;
    rec.p = Math.min(16, rec.p + step[0] * k + (Math.random() - 0.5) * jitter);
    rec.y = clamp(rec.y + step[1] * k + (Math.random() - 0.5) * 2 * jitter, -10, 10);
    rec.i++;
    rec.t = 0;
    // Applied at once, so a second shot in the same long frame already leaves along the kicked aim.
    this._applyAim();
  }
  // Fixed 240 Hz steps, so the drift back (and the pattern reset) does not depend on the frame rate.
  _recover(dt, weapon) {
    const R = weapon.recoil,
      rec = this.rec,
      [rate, linear] = R.rate,
      decay = Math.exp(-rate * RECOIL_STEP),
      bloom = weapon.bloom;
    rec.acc += dt;
    while (rec.acc >= RECOIL_STEP) {
      rec.acc -= RECOIL_STEP;
      rec.t += RECOIL_STEP;
      if (rec.t > R.delay) {
        rec.p *= decay;
        rec.y *= decay;
        const len = Math.hypot(rec.p, rec.y);
        if (len > 1e-4) {
          const cut = Math.min(len, linear * RECOIL_STEP) / len;
          rec.p -= rec.p * cut;
          rec.y -= rec.y * cut;
        }
      }
      if (rec.t > R.reset) {
        rec.i = 0;
      }
      if (rec.t > bloom[2]) {
        this.bloom = Math.max(0, this.bloom - bloom[3] * RECOIL_STEP);
      }
    }
  }
  // The recoil moves both the view and the bullets (player.aimOffsetP/Y; yaw is positive to the left).
  _applyAim() {
    const player = this.player;
    player.aimOffsetP = this.rec.p;
    player.aimOffsetY = -this.rec.y;
    if (player._gunLegacy) this._syncLegacy();
  }
  _syncLegacy() {
    const player = this.player;
    player.recoilP = player.aimOffsetP;
    player.recoilY = player.aimOffsetY;
    player.recoilVP = 0;
    player.recoilVY = 0;
  }
  // ---- one trigger pull
  _fire(weapon, ammo, rounds = 1, boost = 1) {
    const player = this.player,
      view = this.view,
      fx = this.fx,
      playerStats = player.stats;
    rounds = this.free ? rounds : Math.min(rounds, ammo.mag);
    if (!this.free) {
      ammo.mag -= rounds;
    }
    this.spent[weapon.id] = (this.spent[weapon.id] || 0) + rounds;
    const eye = player.eyePos(tmpEye),
      muzzle = view.muzzle(tmpMuzzle),
      surgeK = player.surge > 0 ? 2 : 1;
    player.surge = 0;
    const spread = this._spread(weapon);
    let hits = 0,
      kills = 0;
    this._knock.clear();
    this._killed.length = 0;
    if (this.cb.volley) this.cb.volley(true);
    for (let n = 0; n < rounds; n++) {
      if (weapon.kind === 'bullet') {
        const pellets = weapon.pellets || 1,
          turn = Math.random() * Math.PI * 2;
        for (let j = 0; j < pellets; j++) {
          const dir = this._dir(spread, tmpDir, pelletSlot(j, pellets), turn),
            result = this._bullet(weapon, eye, muzzle, dir, surgeK, j, pellets);
          hits += result.hits;
          kills += result.kills;
        }
      } else {
        this._projectile(weapon, eye, muzzle, spread, surgeK);
      }
    }
    this._applyKnock(weapon);
    if (this.cb.volley) this.cb.volley(false);
    // Kill splats on the ground under the beasts that died to this pull.
    for (const mob of this._killed) {
      const groundY = this.level.heightAt ? this.level.heightAt(mob.x, mob.z) : mob.y;
      fx.decal && fx.decal('splat', mob.x, groundY, mob.z, 0, 1, 0, clamp(mob.r * 0.9, 0.4, 1.1), mob.colors, splatFamily(mob));
    }
    // ---- feel: everything starts on this frame
    const doubleK = rounds > 1 ? 1.5 : 1;
    this._recoilShot(weapon, rounds, boost);
    this.bloom = Math.min(weapon.bloom[1], this.bloom + weapon.bloom[0] * rounds);
    this.sinceShot = 0;
    const kick = weapon.kick,
      kickK = doubleK * boost,
      side = Math.random() < 0.5 ? -1 : 1;
    this.kick.z.x = Math.min(kick[0] * 2.4, this.kick.z.x + kick[0] * kickK);
    this.kick.p.x = Math.min(kick[1] * 2.4, this.kick.p.x + kick[1] * kickK);
    this.kick.r.x = clamp(this.kick.r.x + side * kick[2] * kickK, -kick[2] * 2.5, kick[2] * 2.5);
    this.kick.y.x = clamp(this.kick.y.x + side * kick[2] * 0.35 * kickK, -kick[2], kick[2]);
    view.slide.x = 1;
    view.slide.v = 0;
    view.spinTo += partTravel(weapon.id, 'spin');
    view.flashT = GUN.flashTime;
    view.flashN = GUN.flashFrames;
    view.heat = Math.min(1, view.heat + 0.12);
    view.shotT = 0;
    view.ventHeat = Math.min(1.5, view.ventHeat + 0.06);
    if (weapon.id === 'shotgun') {
      // Shot one drops the right hammer, shot two the left; both barrels drop both.
      for (let n = 0; n < rounds; n++) {
        const side = !view.fired.r ? 'r' : 'l';
        view.fired[side] = true;
      }
    }
    if (weapon.id === 'rifle') {
      view.boltT = 0;
      view.boltCase = true;
    }
    const punch = weapon.punch;
    player.viewPunch(punch[0] * doubleK * boost * lerp(1, 0.7, this.ads), punch[1] * side, punch[2] * -side * doubleK);
    if (weapon.fov) {
      player.fovPunch(weapon.fov * doubleK * boost * (this.scoped ? 0.3 : 1));
    }
    fx.shake(weapon.shake * doubleK * boost);
    const aim = player.aim(tmpAim);
    if (weapon.kind === 'bullet') {
      const heavy = weapon.pellets > 1 || weapon.id === 'rifle';
      // Through the scope the muzzle sits at the eye: its voxel burst and puff would fill the zoomed view as big
      // pale blocks, so a scoped shot shows only the flash light and the scope kick.
      if (!this.scoped) fx.burst('muzzle', muzzle.x, muzzle.y, muzzle.z, heavy ? 10 : 5, heavy ? 1.6 : 1.1, {
        dir: [aim.x, aim.y, aim.z],
        angle: 24,
        flat: true,
      });
      // An automatic leaves a thin wisp now and then; a full puff every shot would pile up over the target.
      if (!this.scoped && (!weapon.auto || Math.random() < 0.35)) {
        fx.burst('gunsmoke', muzzle.x + aim.x * 0.3, muzzle.y + aim.y * 0.3 + 0.03, muzzle.z + aim.z * 0.3, heavy ? 5 : weapon.auto ? 1 : 3, heavy ? 2 : weapon.auto ? 0.8 : 1.5, {
          dir: [aim.x * 0.5, aim.y * 0.5 + 0.6, aim.z * 0.5],
          angle: 28,
          speed: 0.6,
        });
      }
      // The flash light sits half a metre out so it lights the world and only grazes the gun; a second, short one
      // just behind the muzzle pulses on the gun and the hands.
      fx.flash(muzzle.x + aim.x * 0.5, muzzle.y + aim.y * 0.5, muzzle.z + aim.z * 0.5, '#ffb35a', heavy ? 6 : weapon.auto ? 2.4 : 3.8, 12, 0.07);
      if (!this.scoped) fx.flash(muzzle.x - aim.x * 0.08, muzzle.y + 0.04, muzzle.z - aim.z * 0.08, '#ffc070', heavy ? 2.6 : weapon.auto ? 1 : 1.8, 0.9, 0.05);
      if (weapon.id === 'nailer') {
        this._ejectCasing(view, 'brass');
      }
    } else {
      fx.burst('energy', muzzle.x, muzzle.y, muzzle.z, 8, 1.1, {
        colors: [weapon.tracer, '#fffbe8'],
        dir: [aim.x, aim.y, aim.z],
        angle: 30,
      });
      fx.flash(muzzle.x + aim.x * 0.5, muzzle.y + aim.y * 0.5, muzzle.z + aim.z * 0.5, weapon.tracer, 3.5, 11, 0.08);
      if (weapon.kind === 'lob') {
        fx.flash(muzzle.x - aim.x * 0.08, muzzle.y + 0.04, muzzle.z - aim.z * 0.08, '#ffc070', 2.6, 0.9, 0.06);
        fx.burst('gunsmoke', muzzle.x + aim.x * 0.5, muzzle.y + aim.y * 0.5, muzzle.z + aim.z * 0.5, 5, 2.2, {
          dir: [aim.x, aim.y + 0.3, aim.z],
          angle: 30,
          speed: 0.5,
        });
      }
    }
    this.mobs.hear(player.pos.x, player.pos.z, weapon.id === 'arc' ? 25 : 55);
    if (this.cb.shot) {
      this.cb.shot(weapon, rounds, hits, kills, false, doubleK * boost);
    }
  }
  // One hitscan ray from the eye along the true aim: pierces beasts (never the same one twice), stops at the world.
  _bullet(weapon, eye, muzzle, dir, dmgK, pellet, pellets) {
    const fx = this.fx,
      level = this.level,
      playerStats = this.player.stats,
      solidHit = level.solids.ray(eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, weapon.range, 'shot'),
      maxDist = solidHit ? solidHit.t : weapon.range,
      worldHit = solidHit
        ? {
            x: solidHit.x,
            y: solidHit.y,
            z: solidHit.z,
            nx: solidHit.nx,
            ny: solidHit.ny,
            nz: solidHit.nz,
            solid: solidHit.solid,
            ground: solidHit.ground,
          }
        : null,
      struck = this._struck,
      first = pellet === 0;
    struck.clear();
    let endDist = maxDist,
      pierceLeft = 1 + (weapon.pierce || 0),
      start = 0,
      skipMob = null,
      hits = 0,
      kills = 0,
      guard = 0;
    while (pierceLeft > 0 && guard++ < 24) {
      const mobHit = this.mobs.rayHit(
        eye.x + dir.x * start,
        eye.y + dir.y * start,
        eye.z + dir.z * start,
        dir.x,
        dir.y,
        dir.z,
        maxDist - start,
        GUN.hitPad,
        skipMob,
      );
      if (!mobHit) break;
      const mob = mobHit.mob,
        dist = start + mobHit.t;
      if (struck.has(mob)) {
        // Still inside a beast this bullet already went through: step on past it (P26).
        start = dist + 0.08;
        skipMob = mob;
        continue;
      }
      const hitX = mobHit.x,
        hitY = mobHit.y,
        hitZ = mobHit.z,
        zone = mobHit.zone,
        part = mobHit.part,
        falloffK = weapon.falloff ? lerp(1, weapon.falloff[2], smoothstep(weapon.falloff[0], weapon.falloff[1], dist)) : 1,
        crit = playerStats.crit > 0 && Math.random() < playerStats.crit,
        result = this.mobs.damage(mob, weapon.dmg * falloffK * dmgK * (hits ? 0.7 : 1) * (crit ? 2 : 1), {
          zone: zone,
          part: part,
          headK: weapon.head * playerStats.weak,
          weakK: weapon.weak * playerStats.weak,
          x: hitX,
          y: hitY,
          z: hitZ,
          dx: dir.x,
          dz: dir.z,
          owner: this.player,
          knock: 0,
          crit: crit,
          weapon: weapon.id,
          burn: weapon.burn || 0,
          slow: playerStats.tar ? 1.6 + playerStats.tar : 0,
        });
      struck.add(mob);
      hits++;
      // Knock-back is summed over the pellets and applied once per pull, capped (P33).
      const knock = this._knock.get(mob);
      const share = ((weapon.knock || 1) / pellets) * falloffK;
      if (knock) {
        knock.k += share;
      } else {
        this._knock.set(mob, { k: share, dx: dir.x, dz: dir.z });
      }
      if (result.killed) {
        kills++;
        this._killed.push(mob);
      }
      fx.burst(result.crit ? 'crit' : 'hit', hitX, hitY, hitZ, pellets > 1 ? 2 : result.crit ? 7 : 4, 1, {
        dir: [-dir.x, 0.4, -dir.z],
        angle: 55,
      });
      if (mob.colors && mob.colors.length) {
        fx.burst('gib', hitX, hitY, hitZ, pellets > 1 ? 1 : 2, 0.45, {
          colors: fx.meat ? fx.meat(mob.colors, mob.gore) : mob.colors,
          dir: [-dir.x, 0.6, -dir.z],
          angle: 50,
          speed: 0.6,
        });
        // A splat on whatever is right behind the beast.
        if (hits === 1 && Math.random() < (pellets > 1 ? 0.2 : 0.6)) {
          const behind = level.solids.ray(hitX, hitY, hitZ, dir.x, dir.y - 0.25, dir.z, 3, 'shot');
          if (behind && fx.decal) {
            fx.decal('splat', behind.x, behind.y, behind.z, behind.nx, behind.ny, behind.nz, 0.28 + Math.random() * 0.25, mob.colors, splatFamily(mob));
          }
        }
      }
      if (this.cb.hit) {
        this.cb.hit(mob, result, mobHit);
      }
      if (result.killed && weapon.refund && !this.free) {
        const ammo = this.ammo[weapon.id];
        ammo.mag = Math.min(weapon.mag, ammo.mag + 1);
      }
      if (hits === 1 && playerStats.ricochet > 0) {
        this._ricochet(mob, hitX, hitY, hitZ, weapon, playerStats.ricochet);
      }
      if (weapon.blast && weapon.kind === 'bullet') {
        this.mobs.blast(hitX, hitY, hitZ, weapon.blast[0], weapon.blast[1], {
          owner: this.player,
          skip: mob,
          weapon: weapon.id,
        });
        fx.explode(hitX, hitY, hitZ, weapon.blast[0] * 0.8);
        if (this.cb.sfx) this.cb.sfx('explode', hitX, hitZ);
      }
      pierceLeft--;
      start = dist + 0.05;
      skipMob = mob;
      endDist = pierceLeft > 0 ? maxDist : dist;
    }
    if ((pierceLeft > 0 || hits === 0) && worldHit) {
      endDist = maxDist;
      const water = worldHit.ground && level.terrain.isWater(worldHit.x, worldHit.z),
        surf = worldHit.ground ? (water ? 'water' : 'ground') : (worldHit.solid && worldHit.solid.surf) || 'wood';
      fx.impact(surf, worldHit.x, worldHit.y, worldHit.z, worldHit.nx, worldHit.ny, worldHit.nz, pellets > 1 ? 0.5 : 1);
      // Bullet holes stay on terrain and fixed solids (not on water or on props that break).
      const breakable = worldHit.solid && worldHit.solid.ref && worldHit.solid.ref.hurt;
      if (!water && !breakable && fx.decal) {
        fx.decal('hole', worldHit.x, worldHit.y, worldHit.z, worldHit.nx, worldHit.ny, worldHit.nz, (pellets > 1 ? 0.07 : 0.1) * (surf === 'ground' ? 1.3 : 1), surf);
      }
      if (pellet < 2 && this.cb.impact) {
        this.cb.impact(surf, worldHit.x, worldHit.y, worldHit.z);
      }
      if (breakable) {
        worldHit.solid.ref.hurt(weapon.dmg * dmgK, {
          owner: this.player,
          x: worldHit.x,
          y: worldHit.y,
          z: worldHit.z,
          dx: dir.x,
          dz: dir.z,
          weapon: weapon.id,
        });
      }
      if (weapon.blast && weapon.kind === 'bullet' && hits === 0) {
        this.mobs.blast(worldHit.x, worldHit.y, worldHit.z, weapon.blast[0], weapon.blast[1], {
          owner: this.player,
          weapon: weapon.id,
        });
        fx.explode(worldHit.x, worldHit.y, worldHit.z, weapon.blast[0] * 0.8);
        if (this.cb.sfx) this.cb.sfx('explode', worldHit.x, worldHit.z);
      }
    }
    // Tracer from the muzzle to the point the eye ray really hit; it leaves on this frame.
    if (first || Math.random() < 0.35) {
      fx.tracer(
        muzzle.x,
        muzzle.y,
        muzzle.z,
        eye.x + dir.x * endDist,
        eye.y + dir.y * endDist,
        eye.z + dir.z * endDist,
        weapon.tracer,
        pellets > 1 ? 0.022 : weapon.id === 'rifle' ? 0.05 : 0.032,
        GUN.tracerSpeed,
        weapon.id === 'rifle' ? 14 : pellets > 1 ? 4 : 8,
      );
    }
    return {
      hits: hits,
      kills: kills,
    };
  }
  // One shove per beast per pull: the pellets' shares summed, never more than the gun's knock.
  _applyKnock(weapon) {
    for (const [mob, knock] of this._knock) {
      if (!mob.alive || mob.def.boss || mob.def.still) continue;
      const len = Math.hypot(knock.dx, knock.dz) || 1,
        k = Math.min(knock.k, weapon.knock || 1) / (mob.def.elite ? 3 : 1) / Math.max(0.6, mob.r);
      mob.vx += (knock.dx / len) * k;
      mob.vz += (knock.dz / len) * k;
    }
    this._knock.clear();
  }
  _projectile(weapon, eye, muzzle, spread, surgeK) {
    const dir = this._dir(spread, tmpDir),
      solids = this.level.solids;
    let dist = 60;
    const solidHit = solids.ray(eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, 120, 'shot');
    if (solidHit) {
      dist = solidHit.t;
    }
    const mobHit = this.mobs.rayHit(eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, 120);
    if (mobHit && mobHit.t < dist) {
      dist = mobHit.t;
    }
    dist = Math.max(dist, 4);
    // Spawn at the muzzle only if nothing is between it and the eye (P25), else at the eye.
    const toX = muzzle.x - eye.x,
      toY = muzzle.y - eye.y,
      toZ = muzzle.z - eye.z,
      toLen = Math.hypot(toX, toY, toZ) || 1,
      blocked = solids.ray(eye.x, eye.y, eye.z, toX / toLen, toY / toLen, toZ / toLen, toLen + 0.15, 'shot'),
      from = blocked ? tmpB.set(eye.x + dir.x * 0.25, eye.y + dir.y * 0.25 - 0.05, eye.z + dir.z * 0.25) : tmpB.copy(muzzle),
      aimX = eye.x + dir.x * dist,
      aimY = eye.y + dir.y * dist,
      aimZ = eye.z + dir.z * dist,
      cluster = weapon.cluster || 1;
    let vx, vy, vz;
    const speed = weapon.speed,
      dx = aimX - from.x,
      dy = aimY - from.y,
      dz = aimZ - from.z;
    if (weapon.kind === 'lob' && weapon.gravity) {
      // Ballistic: the low arc that lands on the crosshair point; out of reach → 45°.
      const flat = Math.hypot(dx, dz) || 1e-3,
        g = weapon.gravity,
        v2 = speed * speed,
        disc = v2 * v2 - g * (g * flat * flat + 2 * dy * v2),
        angle = disc >= 0 ? Math.atan2(v2 - Math.sqrt(disc), g * flat) : Math.PI / 4;
      vx = (dx / flat) * Math.cos(angle) * speed;
      vz = (dz / flat) * Math.cos(angle) * speed;
      vy = Math.sin(angle) * speed;
    } else {
      const len = Math.hypot(dx, dy, dz) || 1;
      vx = (dx / len) * speed;
      vy = (dy / len) * speed;
      vz = (dz / len) * speed;
    }
    for (let k = 0; k < cluster; k++) {
      const jitterX = cluster > 1 ? (Math.random() - 0.5) * 0.16 * speed : 0,
        jitterZ = cluster > 1 ? (Math.random() - 0.5) * 0.16 * speed : 0;
      this.shots.fire({
        x: from.x,
        y: from.y,
        z: from.z,
        vx: vx + jitterX,
        vy: vy,
        vz: vz + jitterZ,
        grav: weapon.gravity || 0,
        look: weapon.kind === 'lob' ? 'jar' : 'bolt',
        color: weapon.tracer,
        owner: 'player',
        dmg: weapon.dmg * surgeK * (cluster > 1 ? 0.5 : 1),
        blast: weapon.blast ? [weapon.blast[0] * (cluster > 1 ? 0.75 : 1), weapon.blast[1] * surgeK * (cluster > 1 ? 0.5 : 1)] : null,
        life: weapon.kind === 'lob' ? 4 : clamp((weapon.range || 90) / speed, 0.6, 5),
        homing: weapon.homing || 0,
        W: weapon,
        radius: weapon.kind === 'lob' ? 0.2 : 0.14,
        pool: weapon.pool || 0,
      });
    }
  }
  _ricochet(fromMob, fromX, fromY, fromZ, weapon, bounces) {
    let prevMob = fromMob;
    const struck = new Set([fromMob]);
    for (let i = 0; i < bounces; i++) {
      const mob = this.mobs.nearest(prevMob.x, prevMob.z, 8, (candidate) => !struck.has(candidate));
      if (!mob) {
        return;
      }
      const centre = this.mobs.centre(mob, tmpA);
      if (!this.level.solids.sees(fromX, fromY, fromZ, centre.x, centre.y, centre.z)) {
        return;
      }
      this.fx.tracer(fromX, fromY, fromZ, centre.x, centre.y, centre.z, '#ffe9a8', 0.03, 400, 4);
      const result = this.mobs.damage(mob, weapon.dmg * 0.5, {
        zone: 'body',
        owner: this.player,
        weapon: weapon.id,
        x: centre.x,
        y: centre.y,
        z: centre.z,
      });
      if (this.cb.hit) {
        this.cb.hit(mob, result, {
          x: centre.x,
          y: centre.y,
          z: centre.z,
        });
      }
      struck.add(mob);
      prevMob = mob;
      fromX = centre.x;
      fromY = centre.y;
      fromZ = centre.z;
    }
  }
  _charged(dt, weapon, ammo, canAct, input) {
    const view = this.view,
      cd = (this.cds[weapon.id] = Math.max(0, (this.cds[weapon.id] || 0) - dt));
    // A charge held at death, a pause or a swap is dropped, never released (P30).
    if (this.state !== 'ready' || !canAct) {
      this.charge = 0;
      return;
    }
    if (input.down.fire && (ammo.mag > 0 || this.free) && cd <= 0) {
      if (this.charge <= 0 && this.cb.sfx) this.cb.sfx('charge_up');
      this.charge = Math.min(1, this.charge + dt / 1.1);
      view.heat = this.charge;
      if (Math.random() < dt * 40 * this.charge) {
        const muzzlePos = view.muzzle(tmpA);
        this.fx.burst('energy', muzzlePos.x, muzzlePos.y, muzzlePos.z, 1, 0.6 + this.charge, {
          colors: [weapon.tracer, '#fffbe8'],
          speed: 0.4,
        });
      }
    } else if (this.charge > 0) {
      const charge = this.charge;
      this.charge = 0;
      const spent = this.free ? 0 : Math.min(ammo.mag, 1 + Math.round(charge * 3)),
        boosted = {
          ...weapon,
          dmg: weapon.dmg * (1 + charge * 4.5),
          blast: [weapon.blast[0] * (1 + charge * 1.6), weapon.blast[1] * (1 + charge * 4)],
        };
      ammo.mag -= Math.max(0, spent - 1);
      this._fire(boosted, ammo, 1, 1 + charge * 2);
      this.cds[weapon.id] = 60 / weapon.rpm;
    } else if (ammo.mag <= 0 && ammo.reserve > 0 && canAct && input.hit.fire) {
      if (this.cb.dry) this.cb.dry();
      this._reload(weapon);
    }
  }
  // The hum is kept alive every frame the beam is on, so it also stops when the game pauses mid-beam.
  _setBeam(on) {
    if (on || this._beamSound) {
      this._beamSound = on;
      if (this.cb.beam) this.cb.beam(on);
    }
  }
  _beamRegen(weaponId, dt) {
    const stats = this.stats(weaponId);
    if (stats.kind !== 'beam') return;
    const ammo = this.ammo[weaponId];
    this.sinceBeam[weaponId] = (this.sinceBeam[weaponId] || 0) + dt;
    if (this.sinceBeam[weaponId] > stats.regenDelay) {
      ammo.mag = Math.min(stats.mag, ammo.mag + stats.regen * dt);
    }
  }
  _beam(dt, weapon, ammo, firing) {
    const player = this.player,
      view = this.view,
      fx = this.fx,
      playerStats = player.stats;
    if (!firing || ammo.mag <= 0) {
      this._setBeam(false);
      this._beamRegen(weapon.id, dt);
      view.heat = Math.max(0, view.heat - dt * 2);
      if (firing && ammo.mag <= 0 && this.input.hit.fire && this.cb.dry) {
        this.cb.dry();
      }
      return;
    }
    this.sinceBeam[weapon.id] = 0;
    this.beamOn = true;
    this._setBeam(true);
    if (!this.free) {
      ammo.mag = Math.max(0, ammo.mag - weapon.drain * dt);
    }
    view.heat = 1;
    view.spinTo += 720 * dt;
    this.beamAcc += dt;
    const tick = 0.08;
    // Ticks on a fixed clock: a long frame runs the ticks it owes (at most three).
    let ticks = 0;
    while (this.beamAcc >= tick && ticks < 3) {
      this.beamAcc -= tick;
      ticks++;
      this._beamTick(weapon, tick, playerStats);
    }
    if (this.beamAcc > tick) this.beamAcc = tick;
  }
  _beamTick(weapon, tick, playerStats) {
    const player = this.player,
      view = this.view,
      fx = this.fx,
      eye = player.eyePos(tmpEye),
      aim = player.aim(tmpAim),
      muzzle = view.muzzle(tmpMuzzle),
      targetPos = tmpB,
      mobHit = this.mobs.rayHit(eye.x, eye.y, eye.z, aim.x, aim.y, aim.z, weapon.range, 0.25),
      mobT = mobHit ? mobHit.t : 1 / 0,
      mobRef = mobHit ? mobHit.mob : null,
      mobX = mobHit ? mobHit.x : 0,
      mobY = mobHit ? mobHit.y : 0,
      mobZ = mobHit ? mobHit.z : 0,
      // The collision grid returns one shared result: copy it before any other ray runs (P23).
      wallRaw = this.level.solids.ray(eye.x, eye.y, eye.z, aim.x, aim.y, aim.z, weapon.range, 'shot'),
      wall = wallRaw
        ? { t: wallRaw.t, x: wallRaw.x, y: wallRaw.y, z: wallRaw.z, nx: wallRaw.nx, ny: wallRaw.ny, nz: wallRaw.nz, solid: wallRaw.solid }
        : null;
    let target = null;
    if (mobRef && (!wall || mobT < wall.t)) {
      target = mobRef;
      targetPos.set(mobX, mobY, mobZ);
    } else {
      let bestDot = 0.965;
      for (const mob of this.mobs.list) {
        if (!mob.alive) continue;
        const centre = this.mobs.centre(mob, tmpA),
          dx = centre.x - eye.x,
          dy = centre.y - eye.y,
          dz = centre.z - eye.z,
          dist = Math.hypot(dx, dy, dz);
        if (dist > weapon.range) continue;
        const dot = (dx * aim.x + dy * aim.y + dz * aim.z) / dist;
        if (dot > bestDot && this.level.solids.sees(eye.x, eye.y, eye.z, centre.x, centre.y, centre.z)) {
          bestDot = dot;
          target = mob;
          targetPos.copy(centre);
        }
      }
    }
    const tickDmg = weapon.dmg * tick;
    if (this.cb.volley) this.cb.volley(true);
    if (target) {
      let fromX = muzzle.x,
        fromY = muzzle.y,
        fromZ = muzzle.z,
        chainMob = target,
        dmgK = 1;
      const struck = new Set();
      for (let link = 0; link <= weapon.chain[0] && chainMob; link++) {
        const pos = link === 0 ? targetPos : this.mobs.centre(chainMob, tmpA),
          px = pos.x,
          py = pos.y,
          pz = pos.z;
        fx.bolt(fromX, fromY, fromZ, px, py, pz, link ? weapon.tracer : '#fffbe8', link ? 0.05 : 0.07, 0.09, 0.3);
        if (link === 0) {
          fx.bolt(fromX, fromY, fromZ, px, py, pz, weapon.tracer, 0.12, 0.07, 0.4);
        }
        const result = this.mobs.damage(chainMob, tickDmg * dmgK, {
          zone: 'body',
          owner: player,
          weapon: weapon.id,
          x: px,
          y: py,
          z: pz,
          stun: weapon.stun || 0,
          slow: playerStats.tar ? 1.6 : 0,
          quiet: true,
        });
        if (Math.random() < 0.5) {
          fx.burst('energy', px, py, pz, 2, 0.9, {
            colors: [weapon.tracer, '#fffbe8'],
          });
        }
        if (this.cb.hit) {
          this.cb.hit(chainMob, result, { x: px, y: py, z: pz }, true);
        }
        struck.add(chainMob);
        fromX = px;
        fromY = py;
        fromZ = pz;
        dmgK *= weapon.chain[2];
        chainMob = this.mobs.nearest(chainMob.x, chainMob.z, weapon.chain[1], (mob) => !struck.has(mob));
      }
    } else {
      const dist = wall ? wall.t : weapon.range,
        endX = eye.x + aim.x * dist,
        endY = eye.y + aim.y * dist,
        endZ = eye.z + aim.z * dist;
      fx.bolt(muzzle.x, muzzle.y, muzzle.z, endX, endY, endZ, weapon.tracer, 0.05, 0.08, 0.5);
      if (wall) {
        fx.burst('spark', endX, endY, endZ, 3, 1, {
          dir: [wall.nx, wall.ny + 0.3, wall.nz],
          angle: 60,
        });
        if (Math.random() < 0.25 && fx.decal && !(wall.solid && wall.solid.ref)) {
          fx.decal('scorch', endX, endY, endZ, wall.nx, wall.ny, wall.nz, 0.18, null);
        }
        if (wall.solid && wall.solid.ref && wall.solid.ref.hurt) {
          wall.solid.ref.hurt(tickDmg, {
            owner: player,
            quiet: true,
            x: endX,
            y: endY,
            z: endZ,
            weapon: weapon.id,
          });
        }
      }
    }
    if (this.cb.volley) this.cb.volley(false);
    fx.flash(muzzle.x, muzzle.y, muzzle.z, weapon.tracer, 2.2, 8, 0.1);
    this._recoilShot(weapon, 1);
    this.sinceShot = 0;
    const kick = weapon.kick;
    this.kick.z.x = Math.min(kick[0] * 3, this.kick.z.x + kick[0]);
    this.kick.r.x += (Math.random() - 0.5) * kick[2] * 2;
    if (Math.random() < 0.4) player.viewPunch(weapon.punch[0], (Math.random() - 0.5) * weapon.punch[1] * 2, (Math.random() - 0.5) * weapon.punch[2] * 2);
    this.fx.shake(weapon.shake);
    this.mobs.hear(player.pos.x, player.pos.z, 25);
    if (this.cb.shot) {
      this.cb.shot(weapon, 0, target ? 1 : 0, 0, true);
    }
  }
  _melee() {
    let player = this.player,
      melee = PLAYER.melee,
      eye = player.eyePos(new pc.Vec3()),
      aim = player.aim(new pc.Vec3()),
      landed = false;
    if (this.cb.volley) this.cb.volley(true);
    // A copy: a kill removes the beast from the live list (P24).
    for (const mob of this.mobs.list.slice()) {
      if (!mob.alive) continue;
      const centre = this.mobs.centre(mob, tmpRight),
        dx = centre.x - eye.x,
        dy = centre.y - eye.y,
        dz = centre.z - eye.z,
        dist = Math.hypot(dx, dy, dz);
      if (dist - mob.r > melee.range || (dx * aim.x + dy * aim.y + dz * aim.z) / dist < melee.arc) continue;
      if (!this.level.solids.sees(eye.x, eye.y, eye.z, centre.x, centre.y, centre.z)) continue;
      const result = this.mobs.damage(mob, melee.dmg * player.stats.dmg, {
        zone: 'body',
        owner: player,
        weapon: 'melee',
        x: centre.x,
        y: centre.y,
        z: centre.z,
        dx: aim.x,
        dz: aim.z,
        knock: melee.knock,
        stun: 0.35,
      });
      this.fx.burst('hit', centre.x, centre.y, centre.z, 6, 1.3);
      if (this.cb.hit) {
        this.cb.hit(mob, result, {
          x: centre.x,
          y: centre.y,
          z: centre.z,
        });
      }
      landed = true;
    }
    if (this.cb.volley) this.cb.volley(false);
    const solidHit = this.level.solids.ray(eye.x, eye.y, eye.z, aim.x, aim.y, aim.z, melee.range, 'shot');
    if (solidHit && solidHit.solid) {
      const hit = { ...solidHit };
      this.fx.impact(hit.solid.surf || 'wood', hit.x, hit.y, hit.z, hit.nx, hit.ny, hit.nz, 1.2);
      if (hit.solid.ref && hit.solid.ref.hurt) {
        hit.solid.ref.hurt(melee.dmg, {
          owner: player,
          x: hit.x,
          y: hit.y,
          z: hit.z,
          weapon: 'melee',
        });
      }
      landed = true;
    }
    if (landed) {
      this.fx.shake(0.22);
      player.viewPunch(-1.5, 0, 2);
      if (this.cb.sfx) {
        this.cb.sfx('melee_hit');
      }
    }
  }
  _throw() {
    const player = this.player,
      nade = PLAYER.grenade,
      eye = player.eyePos(new pc.Vec3()),
      aim = player.aim(new pc.Vec3());
    if (!this.free) {
      this.nades--;
    }
    tmpA.set(-0.25, -0.1, 0);
    this.engine.camera.getWorldTransform().transformVector(tmpA, tmpA);
    this.shots.fire({
      x: eye.x + tmpA.x + aim.x * 0.5,
      y: eye.y + tmpA.y + aim.y * 0.5,
      z: eye.z + tmpA.z + aim.z * 0.5,
      vx: aim.x * nade.speed + player.vel.x * 0.5,
      vy: aim.y * nade.speed + 4.2,
      vz: aim.z * nade.speed + player.vel.z * 0.5,
      grav: 17,
      look: 'jar',
      color: '#b06bff',
      owner: 'player',
      dmg: 0,
      blast: [nade.radius, nade.dmg * player.stats.dmg],
      life: 4,
      radius: 0.2,
      W: {
        id: 'nade',
      },
    });
    if (this.cb.throw) {
      this.cb.throw();
    }
  }
  // ---- casings
  _ejectCasing(view, kind, k = 1) {
    if (!this.engine.app) return;
    const pos = view.eject(tmpA),
      camera = this.engine.camera.getWorldTransform(),
      player = this.player;
    // Out to the right, up and a little back, in camera space; plus the player's own velocity.
    tmpRight.set(0.75 + Math.random() * 0.5, 1.5 + Math.random() * 0.5, 0.2 + Math.random() * 0.3).mulScalar(k);
    camera.transformVector(tmpRight, tmpRight);
    tmpRight.x += player.vel.x;
    tmpRight.y += player.vel.y;
    tmpRight.z += player.vel.z;
    this.casings.eject(kind, pos, tmpRight);
  }
  // Spent rounds leave at the reload's eject key frame: brass from the revolver's cylinder, red shells from the
  // shotgun, the jar's casing from the launcher (P27).
  _ejectSpent(view, weapon, count) {
    const kind = weapon.id === 'shotgun' ? 'shell' : weapon.id === 'launcher' ? 'jar' : 'brass';
    // They tinkle when they land (FxSystem.onTink).
    for (let i = 0; i < Math.min(count, 6); i++) {
      this._ejectCasing(view, kind, 0.35 + Math.random() * 0.3);
    }
  }
  // ---- the action: trigger and trigger finger, hammers, latch and the rounds in an open breech
  _animateAction(dt, weapon, view, reloadK) {
    const parts = view.parts,
      rest = view.rest,
      id = weapon.id,
      input = this.input;
    view.shotT += dt;
    // The finger stays on a pulled trigger while the button is held (and through a beam or a charge).
    const held = !!input.down.fire && input.live && this.state === 'ready',
      want = held || this.beamOn || this.charge > 0 || view.shotT < 0.05 ? 1 : 0;
    view.trigK = approach(view.trigK, want, want > view.trigK ? 70 : 24, dt);
    const trig = Math.round(view.trigK * 40) / 40;
    if (parts.trigger) {
      const r = rest.trigger.r;
      parts.trigger.setLocalEulerAngles(r.x + (TRIGGER_PULL[id] || 15) * trig, r.y, r.z);
    }
    poseTrigger(view.arms, trig);
    // Revolver: the hammer falls on the shot (modelled cocked) and is thumbed back before the next one.
    if (parts.hammer) {
      const interval = 60 / weapon.rpm,
        t = view.shotT,
        fall = t < 0.025 ? t / 0.025 : 1 - smoothstep(interval * 0.3, interval * 0.8, t),
        r = rest.hammer.r;
      parts.hammer.setLocalEulerAngles(r.x + 45 * fall, r.y, r.z);
    }
    // Shotgun: a fired barrel's hammer stays down until the action opens (reload 20-35 %); in the outpost, where
    // nothing is spent, they cock again after a moment.
    if (parts.hammer_l || parts.hammer_r) {
      if (reloadK >= 0.2 || (this.free && view.shotT > 0.45)) {
        view.fired.l = view.fired.r = false;
      }
      for (const side of ['l', 'r']) {
        const node = parts['hammer_' + side];
        if (!node) continue;
        const target = view.fired[side] ? 1 : 0,
          r = rest['hammer_' + side].r;
        view.hammer[side] = approach(view.hammer[side], target, target > view.hammer[side] ? 110 : 16, dt);
        node.setLocalEulerAngles(r.x + 40 * view.hammer[side], r.y, r.z);
      }
    }
    // Top lever / side gate: open before the action opens, shut after it closes.
    if (parts.latch && LATCH_OPEN[id]) {
      const [axis, deg] = LATCH_OPEN[id],
        open = reloadK < 0 ? 0 : id === 'caster' ? bump(reloadK, 0.01, 0.12, 0.62, 0.74) : bump(reloadK, 0, 0.07, 0.8, 0.88),
        r = rest.latch.r;
      parts.latch.setLocalEulerAngles(r.x + (axis === 'x' ? deg * open : 0), r.y + (axis === 'y' ? deg * open : 0), r.z);
    }
    // Rounds in the breech: spent ones slide out and vanish at the eject key, fresh ones slide in before the seat.
    const chamber = (node, restP, spent, travel, out, gone, load) => {
      let z = 0,
        show = true;
      if (reloadK >= 0 && spent) {
        if (reloadK < out[0]) z = 0;
        else if (reloadK < out[1]) z = -travel * smoothstep(out[0], out[1], reloadK);
        else if (reloadK < load[0]) show = reloadK < gone;
        else z = -travel * (1 - smoothstep(load[0], load[1], reloadK));
      }
      node.setLocalPosition(restP.x, restP.y, restP.z + z);
      if (node.enabled !== show) node.enabled = show;
    };
    if (parts.shell_r) chamber(parts.shell_r, rest.shell_r.p, view.reloadFired.r, 0.08, [0.18, 0.23], 0.23, [0.38, 0.47]);
    if (parts.shell_l) chamber(parts.shell_l, rest.shell_l.p, view.reloadFired.l, 0.08, [0.18, 0.23], 0.23, [0.52, 0.61]);
    if (parts.shell) chamber(parts.shell, rest.shell.p, true, 0.15, [0.17, 0.25], 0.25, [0.42, 0.55]);
  }
  // ---- the first-person gun: every motion is computed from state and springs here
  _animate(dt, weapon, view) {
    const player = this.player,
      input = this.input,
      parts = view.parts,
      rest = view.rest,
      fovK = Math.tan(player.fovBase * 0.5 * DEG2RAD) / Math.tan(VIEW.gunFov * 0.5 * DEG2RAD),
      // Heavy guns carry their own slower, softer return (config WEAPONS.<id>.kickSpring).
      kickSpring = weapon.kickSpring || GUN.kickSpring,
      partSpring = GUN.partSpring;
    if (fovK !== this._K) {
      this._K = fovK;
      this.viewRoot.setLocalScale(fovK, fovK, 1);
    }
    const kick = this.kick;
    springStep(kick.z, kickSpring[0], kickSpring[1], dt);
    springStep(kick.p, kickSpring[0] * 0.85, kickSpring[1], dt);
    springStep(kick.r, kickSpring[0] * 0.75, kickSpring[1] * 0.9, dt);
    springStep(kick.y, kickSpring[0] * 0.75, kickSpring[1], dt);
    // Mouse sway: the gun lags the turn (degrees of yaw/pitch), by the turn rate in px/s, not by pixels per frame.
    const canLook = input.live && !player.frozen,
      rate = dt > 1e-4 ? 1 / dt : 60,
      [swayK, swayMax] = GUN.sway,
      swayTX = canLook ? clamp(input.dx * rate * swayK, -swayMax, swayMax) : 0,
      swayTY = canLook ? clamp(input.dy * rate * swayK, -swayMax, swayMax) : 0,
      sway = this.sway;
    sway.x.x -= swayTX;
    sway.y.x -= swayTY;
    springStep(sway.x, GUN.swaySpring[0], GUN.swaySpring[1], dt);
    springStep(sway.y, GUN.swaySpring[0], GUN.swaySpring[1], dt);
    sway.x.x += swayTX;
    sway.y.x += swayTY;
    const hipK = 1 - this.ads * 0.88,
      bobW = player.bob * hipK,
      bobPhase = player.bobT;
    const fit = VIEW_FIT[weapon.id] || VIEW_FIT.default,
      fitK = 1 - this.ads;
    // VIEW_FIT is framed for a 16:9 screen. Narrower screens (4:3, portrait windows) see less to each side at the
    // same depth: bring the gun in towards the centre and a little further out, so the scope and stock stay on screen.
    const device = this.engine.app && this.engine.app.graphicsDevice,
      aspect = device && device.height > 0 ? device.width / device.height : HIP_ASPECT,
      narrow = clamp(aspect / HIP_ASPECT, 0.6, 1),
      hip = fit.hip || weapon.hip || VIEW.hip;
    const adsX = view.adsPos.x,
      adsY = view.adsPos.y,
      adsZ = view.adsPos.z;
    let x = lerp(hip[0] * narrow, adsX, this.ads),
      posY = lerp(hip[1], adsY, this.ads),
      posZ = lerp(hip[2] * (1 + (1 - narrow) * 0.5), adsZ, this.ads),
      adsTurn = view.adsTurn,
      pitch = fit.turn[1] * fitK + adsTurn[1] * this.ads,
      yaw = fit.turn[0] * fitK + adsTurn[0] * this.ads,
      roll = fit.turn[2] * fitK + adsTurn[2] * this.ads;
    x += Math.cos(bobPhase) * 0.014 * bobW - sway.x.x * 0.003 * hipK;
    posY +=
      Math.sin(bobPhase * 2) * 0.012 * bobW +
      Math.sin(this.idle * 1.3) * 25e-4 * hipK +
      sway.y.x * 0.003 * hipK +
      player.dip * 0.02 -
      (player.onGround ? 0 : clamp(player.vel.y * 6e-3, -0.04, 0.04));
    yaw += sway.x.x * lerp(1, 0.25, this.ads);
    pitch += sway.y.x * lerp(1, 0.25, this.ads);
    roll -= sway.x.x * 0.8 * hipK + player.roll * 0.8;
    // Kick: back, up, a roll and a twitch sideways, all at full size on the shot frame.
    // Aimed, the gun sits a hand's width from the eye (the shotgun's sight is only 15 cm out): the push back is
    // a third of the hip kick and never brings the sight closer than ADS_KICK_ROOM, so nothing reaches the near
    // plane on the shot frame.
    const kickZ = kick.z.x * lerp(1, 0.3, this.ads);
    posZ += kickZ;
    posY += kickZ * 0.18;
    if (this.ads > 0) posZ = Math.min(posZ, adsZ + ADS_KICK_ROOM + (1 - this.ads) * 0.5);
    pitch += kick.p.x * lerp(1, 0.4, this.ads);
    roll += kick.r.x;
    yaw += kick.y.x;
    // Sprint pose: lowered and turned in; the gun has to come back up before it can fire.
    const sprintPose = GUN.sprint,
      run = (this._run = approach(this._run || 0, player.sprinting && this.state === 'ready' ? 1 : 0, GUN.sprintBlend, dt));
    x += run * sprintPose[0];
    posY += run * sprintPose[1];
    yaw += run * sprintPose[2];
    pitch += run * sprintPose[3];
    roll += run * sprintPose[4];
    if (player.sliding > 0) {
      roll -= 14;
    }
    let magK = 0,
      breakK = 0,
      armK = 0;
    const handling = weapon.handling,
      reloadK = this.state === 'reload' ? clamp(this.t / this.reloadT, 0, 1) : -1;
    if (this.state === 'draw') {
      const k = clamp(this.t / handling[0], 0, 1),
        drop = 1 - easeOutBack(k);
      posY -= drop * 0.42;
      pitch -= drop * 55;
      roll += drop * 24;
      x += drop * 0.06;
    } else if (this.state === 'holster') {
      const k = clamp(this.t / handling[1], 0, 1);
      posY -= k * k * 0.45;
      pitch -= k * 45;
      roll += k * 20;
    } else if (this.state === 'reload') {
      const k = clamp(this.t / this.reloadT, 0, 1),
        style = this._reloadStyle,
        swing = bump(k, 0, 0.12, 0.85, 1);
      if (style === 'mag') {
        // Tilt the gun to show the magazine well, push it up when the new one seats.
        magK = k < 0.14 ? 0 : k < 0.26 ? smoothstep(0.14, 0.26, k) * 1.6 : k < 0.44 ? 1.6 : k < 0.6 ? 1.6 - smoothstep(0.44, 0.6, k) * 1.6 : 0;
        armK = clamp(magK, 0, 1.3);
        const seat = bump(k, 0.56, 0.6, 0.6, 0.68);
        posY -= swing * 0.05 - seat * 0.025;
        pitch += swing * 10 + seat * 3;
        roll += swing * 24;
        yaw -= swing * 10;
      } else if (style === 'cylinder') {
        roll -= swing * 38;
        pitch += swing * 16;
        posY -= swing * 0.03;
        x -= swing * 0.05;
        if (k > 0.2 && k < 0.72) view.spinTo += 300 * dt;
        const flick = bump(k, 0.7, 0.74, 0.74, 0.8);
        roll += flick * 20;
      } else {
        breakK = bump(k, 0.08, 0.18, 0.74, 0.82);
        armK = breakK * 0.4;
        const eject = bump(k, 0.18, 0.22, 0.22, 0.3),
          close = bump(k, 0.78, 0.8, 0.8, 0.88);
        posY -= swing * 0.06;
        pitch += swing * 14 + eject * 12 - close * 6;
        roll += swing * 16;
        yaw -= swing * 8;
      }
    } else if (this.state === 'melee') {
      const k = clamp(this.t / PLAYER.melee.time, 0, 1),
        swing = Math.sin(Math.min(1, k * 2.4) * Math.PI);
      posZ -= swing * 0.34;
      x -= swing * 0.16;
      roll += swing * 62;
      pitch -= swing * 14;
      yaw += swing * 24;
    } else if (this.state === 'throw') {
      const k = clamp(this.t / 0.5, 0, 1),
        swing = Math.sin(k * Math.PI);
      posY -= swing * 0.1;
      roll -= swing * 14;
      x += swing * 0.04;
    } else if (this.state === 'heal') {
      const k = clamp(this.t / PLAYER.medkit.time, 0, 1),
        swing = Math.sin(k * Math.PI);
      posY -= swing * 0.36;
      pitch -= swing * 30;
    }
    view.holder.setLocalPosition(x, posY, posZ);
    view.holder.setLocalEulerAngles(pitch, yaw, roll);
    const scoped = !!weapon.scope && this.ads > 0.92;
    this.scoped = scoped;
    view.gun.enabled = !scoped;
    // Parts: slide / bolt / hammer snap back on the shot and spring home; cylinder steps; bolt-action cycle.
    springStep(view.slide, partSpring[0], partSpring[1], dt);
    if (parts.slide) {
      parts.slide.setLocalPosition(rest.slide.p.x, rest.slide.p.y, rest.slide.p.z - partTravel(weapon.id, 'slide') * clamp(view.slide.x, -0.2, 1.2));
    }
    if (view.boltT < 1) {
      const before = view.boltT;
      view.boltT = Math.min(1, view.boltT + dt / 0.62);
      if (before < 0.42 && view.boltT >= 0.42) {
        // The spent case leaves at the bolt pull, not at the shot.
        if (view.boltCase) {
          view.boltCase = false;
          this._ejectCasing(view, 'brass', 0.8);
        }
        if (this.cb.key) this.cb.key('bolt_back', weapon.id);
      }
      if (before < 0.76 && view.boltT >= 0.76 && this.cb.key) {
        this.cb.key('bolt_fwd', weapon.id);
      }
    }
    if (parts.pump) {
      const bolt = bump(view.boltT, 0.28, 0.42, 0.6, 0.76);
      parts.pump.setLocalPosition(rest.pump.p.x, rest.pump.p.y, rest.pump.p.z - partTravel(weapon.id, 'pump') * bolt);
      parts.pump.setLocalEulerAngles(rest.pump.r.x, rest.pump.r.y, rest.pump.r.z + bump(view.boltT, 0.18, 0.28, 0.76, 0.86) * 60);
    }
    view.spinA = approach(view.spinA, view.spinTo, 28, dt);
    if (parts.spin) {
      parts.spin.setLocalEulerAngles(rest.spin.r.x, rest.spin.r.y, rest.spin.r.z + view.spinA);
    }
    if (parts.mag) {
      parts.mag.setLocalPosition(rest.mag.p.x, rest.mag.p.y - partTravel(weapon.id, 'mag') * magK, rest.mag.p.z + magK * 0.02);
      const hide = magK > 1.25;
      if (parts.mag.enabled === hide) parts.mag.enabled = !hide;
    }
    if (parts.break) {
      parts.break.setLocalEulerAngles(rest.break.r.x + partTravel(weapon.id, 'break') * breakK, rest.break.r.y, rest.break.r.z);
    }
    this._animateAction(dt, weapon, view, reloadK);
    // The left hand lets go of the fore-end to fetch a magazine, and to throw.
    const leftArm = view.arms && view.arms.l;
    if (leftArm) {
      const drop = 0.12 * armK + (this.state === 'throw' ? Math.sin(clamp(this.t / 0.5, 0, 1) * Math.PI) * 0.3 : 0);
      if (drop !== leftArm.drop) {
        leftArm.drop = drop;
        leftArm.root.setLocalPosition(leftArm.rest.x, leftArm.rest.y - drop, leftArm.rest.z);
      }
    }
    view.heat = Math.max(0, view.heat - dt * 0.9);
    const ammo = this.ammo[this.id],
      glow = weapon.kind === 'beam' ? 0.5 + 0.5 * (ammo.mag / weapon.mag) + view.heat * 0.8 : 0.75 + view.heat * 1.4 + this.charge * 1.5;
    for (const glowSet of view.glowMats) {
      const intensity = glow * (0.92 + 0.08 * Math.sin(this.idle * 5 + glowSet.ph));
      if (Math.abs(intensity - glowSet.k) > 0.03) {
        glowSet.k = intensity;
        for (const entry of glowSet.mis) {
          entry.m.emissiveIntensity = entry.base * intensity;
          entry.m.update();
        }
      }
    }
    // Caster vents: a slow heat that builds over a long burst and stays lit after it (+0.06 a shot, 0.25/s).
    if (view.ventMats) {
      view.ventHeat = Math.max(0, view.ventHeat - dt * 0.25);
      const vent = 0.1 + 1.3 * view.ventHeat;
      for (const glowSet of view.ventMats) {
        if (Math.abs(vent - glowSet.k) > 0.02) {
          glowSet.k = vent;
          for (const entry of glowSet.mis) {
            entry.m.emissiveIntensity = entry.base * vent;
            entry.m.update();
          }
        }
      }
    }
    // Muzzle flash: GUN.flashFrames rendered frames (at least), sized per gun. The shot frame is full size; then the
    // core shrinks while the cross and the gas cone stretch out and thin (FLASH_FRAMES), the way a flash blooms.
    view.flashT -= dt;
    const flashOn = (view.flashT > 0 || view.flashN > 0) && !scoped;
    if (view.flash.enabled !== flashOn) {
      view.flash.enabled = flashOn;
    }
    if (flashOn) {
      const firstFrame = view.flashN >= GUN.flashFrames,
        frame = FLASH_FRAMES[Math.min(FLASH_FRAMES.length - 1, GUN.flashFrames - view.flashN)];
      if (firstFrame) view.flashJit = 0.88 + Math.random() * 0.28;
      const scale = (FLASH_SIZE[weapon.id] || (weapon.kind === 'bullet' ? 1.1 : 0.9)) * (view.flashJit || 1) * frame[0];
      view.flash.setLocalScale(scale, scale, scale);
      if (view.flashFront) {
        // Painted cards: a new cross and side cone on the shot frame, the cross square to the screen give or take
        // a few degrees.
        if (firstFrame) {
          const front = Math.random() < 0.5 ? 0 : 1,
            side = Math.random() < 0.5 ? 0 : 1;
          view.flashFront.forEach((c, i) => (c.enabled = i === front));
          view.flashSide.forEach((c, i) => (c.enabled = i === side));
          view.flashFront[front].setLocalEulerAngles(0, 0, ((Math.random() * 4) | 0) * 90 + (Math.random() - 0.5) * 24);
          view.flashSide[side].setLocalEulerAngles(0, 0, Math.random() * 90);
          view.flashSideK = 0.85 + Math.random() * 0.45;
        }
        for (const c of view.flashFront) if (c.enabled) c.setLocalScale(frame[1], frame[1], 1);
        for (const c of view.flashSide) if (c.enabled) c.setLocalScale(frame[2] * 0.85, frame[2] * 0.85, (view.flashSideK || 1) * frame[1]);
      } else {
        view.flash.setLocalEulerAngles(0, 0, Math.random() * 360);
        view.flashTongue.setLocalScale(1, 1, 0.7 + Math.random() * 0.7);
      }
    }
    view.flashN = Math.max(0, view.flashN - 1);
  }
}
export { weaponStats, Arsenal, springStep, patternStep, pelletSlot };
