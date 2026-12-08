// v2 is the expedition loop (heroes, troops, camps). v1 saves are converted on load (MetaProfile.migrate).
var SAVE_PREFIX = 'chainers_fps_v2_';
var OLD_SAVE_PREFIX = 'chainers_fps_v1_';
var NAME_ADJECTIVES = ['Brave', 'Dusty', 'Lucky', 'Quick', 'Rusty', 'Sly', 'Bold', 'Merry', 'Grim', 'Wild', 'Swift', 'Salty'];
var NAME_NOUNS = ['Ranger', 'Scout', 'Hunter', 'Drifter', 'Outrider', 'Tracker', 'Gunner', 'Warden', 'Nomad', 'Marshal'];
var VIEW = {
  fov: 72,
  fovSprint: 79,
  eye: 1.62,
  eyeCrouch: 1.05,
  gunFov: 50,
  hip: [0.17, -0.165, -0.5],
  adsBack: 0.3,
  sens: 22e-4,
  // First-person gun: springs are [angular frequency rad/s, damping ratio], integrated analytically.
  gun: {
    kickSpring: [26, 0.62],
    partSpring: [55, 0.8],
    swaySpring: [14, 0.75],
    sway: [0.0006, 2.2],
    sprint: [-0.1, -0.09, 38, -14, 16],
    sprintBlend: 10,
    sprintOut: 0.35,
    // Seconds after a shot during which the player may not start sprinting again.
    sprintBlock: 0.35,
    flashFrames: 3,
    flashTime: 0.05,
    clickBuffer: 0.2,
    hitPad: 0.05,
    tracerSpeed: 720,
  },
};
var PLAYER = {
  hp: 100,
  shield: 40,
  shieldDelay: 4.5,
  shieldRate: 14,
  radius: 0.38,
  height: 1.8,
  // the one step threshold, shared by the floor test and the push-out (on the ground / in the air)
  step: 0.5,
  airStep: 0.3,
  // target speeds (m/s). Sprint is reached now; fast hunters (wolves 8.4, blight wolves 8.8)
  // still close in on a sprinting player, heavies (boars, bears 5.4-5.6) only on a walking one.
  walk: 5.4,
  sprint: 7.8,
  crouch: 2.8,
  ads: 3.4,
  // ground: Source-style, speed gained per second = accel x target speed; full walk speed in ~0.3 s
  accel: 7.5,
  airAccel: 16,
  friction: 6,
  // below this speed friction acts as if moving at it, so stops are crisp
  stopSpeed: 2,
  gravity: 23,
  maxFall: 40,
  jump: 7.6,
  coyote: 0.12,
  jumpBuffer: 0.12,
  // every landing pays this many seconds of ground friction (no free bunny hops)
  landFriction: 0.025,
  // after a fall landing faster than `from` m/s: up to `cut` slower for up to `time` s
  landSlow: {
    from: 9,
    time: 0.35,
    cut: 0.45,
  },
  // slope = rise over run; uphill above `from` is slower, above slopeMax you slide back down
  slopeSlow: {
    from: 0.25,
    cut: 0.45,
  },
  slopeMax: 0.9,
  dash: {
    speed: 24,
    time: 0.17,
    cooldown: 2.4,
    charges: 1,
    iframes: 0.22,
  },
  slide: {
    speed: 11,
    // no slide, slide-jump or chain of them goes faster than this
    max: 12.5,
    jumpBoost: 1.06,
    time: 0.75,
    friction: 5.5,
    cooldown: 0.4,
  },
  melee: {
    dmg: 45,
    range: 2.5,
    arc: 0.6,
    time: 0.42,
    knock: 7,
  },
  medkit: {
    heal: 55,
    time: 0.9,
    carry: 2,
  },
  grenade: {
    carry: 2,
    dmg: 160,
    radius: 6,
    fuse: 1.8,
    speed: 19,
  },
  interact: 2.8,
  pickup: 2.2,
};
// Expands key shots of a spray into one [up, right] step (degrees) per shot index, linear between the keys.
// A key is [shotIndex, up, right]; the list is what the gun adds to the aim after that shot. Learnable on purpose:
// the same gun always climbs the same way, only a few hundredths of a degree of jitter are added at fire time.
function recoilPattern(keys) {
  const steps = [];
  for (let k = 0; k < keys.length - 1; k++) {
    const [i0, up0, right0] = keys[k],
      [i1, up1, right1] = keys[k + 1];
    for (let i = i0; i < i1; i++) {
      const t = (i - i0) / (i1 - i0);
      steps.push([+(up0 + (up1 - up0) * t).toFixed(3), +(right0 + (right1 - right0) * t).toFixed(3)]);
    }
  }
  const last = keys[keys.length - 1];
  steps.push([last[1], last[2]]);
  return steps;
}
/*
  WEAPONS — how the seven guns are tuned (gun-feel pass, Counter-Strike as the bar)

  Model (arsenal.js reads every field below):
  - Timing: `rpm` is exact at any frame rate (the cooldown carries its remainder, several shots may leave in one long
    frame). Each gun keeps its own cooldown. `handling` = [draw s, holster s]: light guns come up fast, heavy ones slow.
  - Recoil: `recoil.pattern` is added to the aim after each shot (the view and the bullets move together; the player
    pulls the mouse down against it). The shot index resets after `recoil.reset` s without firing; the aim drifts back
    after `recoil.delay` s at `recoil.rate` = [exponential 1/s, linear deg/s]. `recoil.ads` scales it while aimed.
    Separately `punch` = [pitch, yaw, roll] degrees of view-only punch and `fov` degrees of FOV punch per shot (instant,
    returns by itself), `shake` = camera trauma, `kick` = [back m, up deg, roll deg] of view-model kick, `kickSpring`
    (optional) = [rad/s, damping] of that kick's return (heavy guns settle slower; default VIEW.gun.kickSpring).
  - Spread: `spread` = [still, walking, airborne] cone half-angle in degrees. Walking scales with real ground speed
    above a 1.6 m/s dead zone (0 below it, so a counter-strafe gives a few accurate frames, 1 at walk speed 5.4 m/s,
    more when sprinting or sliding); airborne is added on top. `adsSpread` multiplies only the still cone and the
    bloom: aiming never makes running or jumping accurate (scoped Longshot included). A 0.8 crouch factor multiplies
    the sum. `bloom` = [deg per shot, max deg, recovery delay s, recovery deg/s]: one shot recovers in delay +
    add/rate, kept at 1.5-2x the fire interval for the semi-autos, so spamming opens the cone and paced taps cost
    nothing. `fixedMag` keeps the magazine at its modelled size (no upgrade or perk bonus). Shots are centre-weighted (radius = cone × random,
    as Counter-Strike does), so the crosshair gap shows the true edge and most rounds land well inside it.
  - Damage: `dmg` per bullet/pellet/bolt, `falloff` = [start m, end m, floor], `head` multiplies the head zone, `weak`
    multiplies the 2.4 weak-spot factor (HIT_ZONES), `knock` is the shove per trigger pull (all pellets together).

  Targets at level 1 / threat 1 (wolf 70 hp, boar 170 hp with a ×2.4 rump, bear 520 hp elite); TTK counts the
  intervals between the shots needed, reloads included when the magazine runs out. Checked by tools/tests/ttk.mjs.
  - Peacemaker (sidearm, 38 / ×2.0 head, 200 rpm): wolf 2 body or 1 head (0.30 s / instant); boar 5 body or 3 head
    (1.2 s / 0.6 s); bear 14 body ≈ 6.9 s with two reloads, 7 head ≈ 3.3 s. A precise tapper: 0.12° first shot
    standing still, the cone opens fast when it is spammed, so the reward is for paced head shots.
  - Nailer (13 / ×1.8, 750 rpm, 40): wolf 6 (0.40 s), boar 14 (1.0 s), bear 40 = one magazine (3.1 s). The pattern
    climbs ~5° in the first 10 nails, then swings right, left, right: learn it or burst-fire (3–5 nails, 0.25 s gap
    resets bloom and pattern).
  - Boomstick (10 × 17, 170 rpm, 2 shells; counted with 8 of 10 pellets landing): wolf 1 shell within 8 m; boar
    2 shells (0.35 s), 1 if every pellet lands point blank; bear 4 shells ≈ 2.8 s with one reload. Pellets fly
    in a fixed ring pattern (centre, inner ring, outer ring) turned at random, so damage at a given range is
    consistent; one marker, one number, one shove per shell.
  - Longshot (130 / ×2.6, 52 rpm, bolt): wolf 1; boar 2 body, 1 head or rump; bear 4 body / 2 head (≈ 3.5 s).
    Hip-fired it is a shotgun of one (1.2° still, +5° walking); scoped and still it is 0.05°.
  - Shard Caster (30 + 14 blast, 330 rpm): wolf 2 bolts (0.18 s), boar 4 (0.55 s), bear 12 (2.0 s). Bolts start at
    the eye when the muzzle is behind cover, and live for range / speed.
  - Thumper (150 + 150 blast, lob): wolf 1, boar 1 direct, bear 2 direct (1.8 s: the reload is the cycle). The jar
    is aimed ballistically, so it lands on the crosshair at any range it can reach.
  - Arc Coil (95/s beam, chains ×0.6): wolf 0.75 s, boar 1.8 s, bear 5.5 s alone, but every tick also chains to three
    more beasts; it pays for crowds, not for a single big target.
  Upgrades add 14 % damage per level (WEAPON_UPGRADE); threat scales beast health up to ×2.4.
*/
var WEAPONS = {
  revolver: {
    name: 'Peacemaker',
    blurb: 'Six heavy shots. Never runs dry.',
    model: 'gun_revolver',
    slot: 'side',
    kind: 'bullet',
    dmg: 38,
    head: 2,
    rpm: 200,
    auto: false,
    mag: 6,
    reserve: 1 / 0,
    reload: 1.5,
    handling: [0.24, 0.12],
    spread: [0.12, 2.4, 6],
    adsSpread: 0.45,
    // One shot's bloom takes 0.2 + 1.1 / 4.4 = 0.45 s to recover, 1.5x the 0.30 s fire interval: spamming opens
    // the cone ~0.66 degrees a shot, a tap every half second keeps the 0.12 degree first shot.
    bloom: [1.1, 4.5, 0.2, 4.4],
    // Six chambers: upgrades and perks never add a seventh.
    fixedMag: true,
    recoil: {
      pattern: recoilPattern([
        [0, 2.4, 0.15],
        [1, 2.6, -0.3],
        [2, 2.8, 0.4],
        [3, 2.9, -0.45],
        [4, 3, 0.5],
        [5, 3, -0.5],
      ]),
      reset: 0.42,
      delay: 0.06,
      rate: [9, 2.5],
      ads: 0.8,
      jitter: 0.06,
    },
    punch: [1.6, 0.5, 1.4],
    fov: 1.4,
    shake: 0.12,
    kick: [0.075, 9, 3],
    kickSpring: [20, 0.6],
    range: 80,
    falloff: [22, 60, 0.55],
    knock: 2,
    adsFov: 52,
    adsTime: 0.14,
    tracer: '#ffe9a8',
    sfx: 'shot_revolver',
    cost: null,
    tune: {
      a: {
        name: 'Fan the hammer',
        blurb: 'Hold the trigger to fan all six. The aim climbs and the cone opens: fan it up close',
        set: {
          auto: true,
          rpm: 400,
          bloom: [2, 6, 0.12, 6],
        },
      },
      b: {
        name: 'Dead eye',
        blurb: 'Heads and weak spots take triple damage',
        set: {
          head: 3,
          weak: 1.25,
        },
      },
    },
  },
  nailer: {
    name: 'Nailer',
    blurb: 'A nail gun that forgot to stop.',
    model: 'gun_nailer',
    slot: 'main',
    kind: 'bullet',
    dmg: 13,
    head: 1.8,
    rpm: 750,
    auto: true,
    mag: 40,
    reserve: 240,
    reload: 1.9,
    handling: [0.42, 0.18],
    spread: [0.55, 2.4, 6],
    adsSpread: 0.6,
    bloom: [0.16, 3, 0.1, 8],
    recoil: {
      pattern: recoilPattern([
        [0, 0.5, 0],
        [6, 0.58, 0.05],
        [10, 0.32, 0.22],
        [16, 0.12, 0.36],
        [17, 0.1, -0.42],
        [24, 0.06, -0.44],
        [25, 0.05, 0.4],
        [32, 0.05, 0.4],
        [33, 0.04, -0.35],
        [39, 0.04, -0.35],
      ]),
      reset: 0.3,
      delay: 0.1,
      rate: [7, 2],
      ads: 0.75,
      jitter: 0.04,
    },
    punch: [0.45, 0.25, 0.5],
    fov: 0.4,
    shake: 0.035,
    kick: [0.028, 2.4, 1.2],
    range: 60,
    falloff: [16, 45, 0.5],
    knock: 0.8,
    adsFov: 56,
    adsTime: 0.16,
    tracer: '#fff3c4',
    sfx: 'shot_nailer',
    cost: {
      scrap: 150,
    },
    tune: {
      a: {
        name: 'Long strip',
        blurb: '+60% magazine',
        set: {
          magK: 1.6,
        },
      },
      b: {
        name: 'Hot nails',
        blurb: 'Nails set what they hit on fire',
        set: {
          burn: 8,
        },
      },
    },
  },
  shotgun: {
    name: 'Boomstick',
    blurb: 'Two barrels. Stand close.',
    model: 'gun_shotgun',
    slot: 'main',
    kind: 'bullet',
    dmg: 17,
    pellets: 10,
    head: 1.5,
    rpm: 170,
    auto: false,
    mag: 2,
    reserve: 36,
    reload: 1.75,
    handling: [0.5, 0.2],
    spread: [4.2, 1.2, 3],
    adsSpread: 0.85,
    // One shell's bloom recovers in 0.3 + 0.8 / 2.7 = 0.6 s, 1.7x the 0.35 s interval: a quick second barrel is wider.
    bloom: [0.8, 1.6, 0.3, 2.7],
    recoil: {
      pattern: [
        [4.5, 0.6],
        [5, -0.8],
      ],
      reset: 0.6,
      delay: 0.08,
      rate: [6, 3],
      ads: 0.85,
      jitter: 0.2,
    },
    punch: [3.5, 1, 3],
    fov: 4,
    shake: 0.32,
    kick: [0.15, 14, 5],
    // Heavy guns settle visibly slower than the Nailer's default [26, 0.62].
    kickSpring: [15, 0.68],
    range: 34,
    falloff: [8, 26, 0.3],
    knock: 7,
    adsFov: 60,
    adsTime: 0.18,
    tracer: '#ffd9a0',
    sfx: 'shot_shotgun',
    cost: {
      scrap: 170,
    },
    tune: {
      a: {
        name: 'Both barrels',
        blurb: 'Right mouse fires both shells at once. No aiming down the barrels',
        set: {
          both: true,
        },
      },
      b: {
        name: 'Slug',
        blurb: 'One heavy slug: long range, pierces',
        set: {
          pellets: 1,
          dmg: 150,
          spread: [0.35, 2.4, 6],
          adsSpread: 0.4,
          range: 70,
          falloff: [30, 70, 0.6],
          pierce: 2,
          knock: 6,
        },
      },
    },
  },
  rifle: {
    name: 'Longshot',
    blurb: 'One shot, one very far beast.',
    model: 'gun_rifle',
    slot: 'main',
    hip: [0.2, -0.2, -0.56],
    kind: 'bullet',
    dmg: 130,
    head: 2.6,
    rpm: 52,
    auto: false,
    mag: 5,
    // The modelled five-round box: upgrades and perks never change it.
    fixedMag: true,
    reserve: 40,
    reload: 2.3,
    handling: [0.62, 0.22],
    pierce: 2,
    spread: [1.2, 5, 10],
    adsSpread: 0.04,
    bloom: [2.5, 5, 0.2, 10],
    recoil: {
      pattern: [
        [5, 0.4],
        [5.2, -0.5],
        [5.2, 0.5],
        [5.2, -0.5],
        [5.2, 0.5],
      ],
      reset: 0.8,
      delay: 0.1,
      rate: [5, 3],
      ads: 0.7,
      jitter: 0.15,
    },
    punch: [3, 0.6, 2],
    fov: 2.5,
    shake: 0.24,
    kick: [0.13, 10, 3],
    kickSpring: [15, 0.7],
    range: 220,
    falloff: [120, 220, 0.8],
    knock: 4,
    adsFov: 20,
    adsTime: 0.22,
    scope: true,
    tracer: '#fffbe8',
    sfx: 'shot_rifle',
    cost: {
      scrap: 420,
      shard: 1,
    },
    tune: {
      a: {
        name: 'Hunter',
        blurb: 'A kill refunds the round and reloads faster',
        set: {
          refund: true,
          reloadK: 0.75,
        },
      },
      b: {
        name: 'Splinter round',
        blurb: 'The shot bursts for area damage',
        set: {
          blast: [3.2, 60],
        },
      },
    },
  },
  caster: {
    name: 'Shard Caster',
    blurb: 'Bolts of angry crystal light.',
    model: 'gun_caster',
    slot: 'main',
    kind: 'bolt',
    dmg: 30,
    head: 1.6,
    rpm: 330,
    auto: true,
    mag: 24,
    reserve: 144,
    reload: 2,
    handling: [0.5, 0.2],
    spread: [0.45, 1.6, 4],
    adsSpread: 0.6,
    // One bolt's bloom recovers in 0.2 + 0.25 / 2.5 = 0.3 s, 1.65x the 0.18 s interval: a held trigger opens the cone.
    bloom: [0.25, 2.5, 0.2, 2.5],
    recoil: {
      pattern: recoilPattern([
        [0, 0.7, 0.1],
        [6, 0.6, 0.15],
        [12, 0.25, -0.35],
        [18, 0.2, 0.35],
        [23, 0.2, -0.3],
      ]),
      reset: 0.4,
      delay: 0.14,
      rate: [6, 2],
      ads: 0.8,
      jitter: 0.05,
    },
    punch: [0.6, 0.3, 0.6],
    fov: 0.5,
    shake: 0.05,
    kick: [0.04, 3, 1.5],
    speed: 70,
    blast: [1.6, 14],
    range: 90,
    adsFov: 54,
    adsTime: 0.16,
    tracer: '#3fe0d0',
    sfx: 'shot_caster',
    cost: {
      scrap: 680,
      shard: 4,
    },
    tune: {
      a: {
        name: 'Overcharge',
        blurb: 'Hold to charge one huge bolt; it leaves when you let go',
        set: {
          charge: true,
        },
      },
      b: {
        name: 'Seeker',
        blurb: 'Bolts bend towards beasts',
        set: {
          homing: 5,
        },
      },
    },
  },
  launcher: {
    name: 'Thumper',
    blurb: 'Lobs a jar of trouble.',
    model: 'gun_launcher',
    slot: 'main',
    kind: 'lob',
    dmg: 150,
    head: 1,
    rpm: 60,
    auto: false,
    mag: 1,
    reserve: 14,
    reload: 1.55,
    handling: [0.66, 0.24],
    spread: [0.5, 1.2, 3],
    adsSpread: 0.5,
    bloom: [0, 0, 0, 1],
    recoil: {
      pattern: [[6, 0.8]],
      reset: 0.8,
      delay: 0.1,
      rate: [5, 3],
      ads: 0.85,
      jitter: 0.3,
    },
    punch: [3.5, 1, 3],
    fov: 5,
    shake: 0.36,
    kick: [0.17, 12, 4],
    kickSpring: [14, 0.7],
    speed: 30,
    gravity: 15,
    blast: [5.5, 150],
    range: 80,
    adsFov: 62,
    adsTime: 0.18,
    tracer: '#b06bff',
    sfx: 'shot_launcher',
    cost: {
      scrap: 600,
      shard: 3,
    },
    tune: {
      a: {
        name: 'Cluster',
        blurb: 'The jar splits into four',
        set: {
          cluster: 4,
        },
      },
      b: {
        name: 'Tar jar',
        blurb: 'The blast sets beasts burning and slows them',
        set: {
          pool: 6,
        },
      },
    },
  },
  arc: {
    name: 'Arc Coil',
    blurb: 'Lightning that jumps from beast to beast.',
    model: 'gun_arc',
    slot: 'main',
    kind: 'beam',
    dmg: 95,
    head: 1,
    rpm: 600,
    auto: true,
    mag: 100,
    reserve: 1 / 0,
    reload: 0,
    handling: [0.55, 0.2],
    drain: 20,
    regen: 26,
    regenDelay: 0.9,
    spread: [0, 0, 0],
    adsSpread: 1,
    bloom: [0, 0, 0, 1],
    recoil: {
      pattern: recoilPattern([
        [0, 0.06, 0.03],
        [10, 0.04, -0.05],
        [20, 0.03, 0.05],
      ]),
      reset: 0.4,
      delay: 0.12,
      rate: [6, 1],
      ads: 0.8,
      jitter: 0.03,
    },
    punch: [0.12, 0.15, 0.3],
    fov: 0,
    shake: 0.02,
    kick: [0.008, 0.6, 0.8],
    range: 17,
    chain: [3, 7, 0.6],
    adsFov: 62,
    adsTime: 0.16,
    tracer: '#c98bff',
    sfx: 'shot_arc',
    cost: {
      scrap: 900,
      shard: 6,
    },
    tune: {
      a: {
        name: 'Storm',
        blurb: 'Jumps to two more beasts',
        set: {
          chain: [5, 8, 0.65],
        },
      },
      b: {
        name: 'Stun',
        blurb: 'Beasts in the arc stay frozen while you hold it on them',
        set: {
          stun: 0.5,
        },
      },
    },
  },
};
var WEAPON_ORDER = ['revolver', 'nailer', 'shotgun', 'rifle', 'caster', 'launcher', 'arc'];
var WEAPON_UPGRADE = {
  max: 5,
  dmg: 0.14,
  cost: [
    null,
    {
      scrap: 140,
    },
    {
      scrap: 280,
      shard: 1,
    },
    {
      scrap: 460,
      shard: 2,
    },
    {
      scrap: 720,
      shard: 4,
    },
  ],
  tuneAt: 3,
};
// Bestiary. Every land has the same five roles so a composer can build readable groups:
//   fodder (cheap, big enough to hit, runs straight, never faster than a sprinting player),
//   ranged (keeps its distance, but has a close-range answer), bruiser (tanky melee with a
//   readable big move), elite (pack leader) and boss. `role` drives the spawn composer.
// Timings: bites stop tracking the target at half the wind-up (mobs.js BITE_LOCK), so a
// wind-up of 0.5 s leaves 0.25 s to step out of the jaws after the snarl (about 1.2 m walking).
// `scale` multiplies the model (and so its hit volumes); `size` is the box at scale 1 used
// for the placeholder model, the centre of mass and height tests. Hit registration itself
// comes from the model's part nodes (see mobs.js, "Hit volumes").
var MOBS = {
  wolf: {
    name: 'Frontier Wolf',
    model: 'fmob_wolf',
    zone: 'woods',
    role: 'fodder',
    hp: 55,
    speed: 6.4,
    turn: 340,
    r: 0.55,
    size: [0.4, 1.1, 0.95],
    xp: 6,
    scrap: [2, 5],
    cost: 2,
    attacks: [
      {
        kind: 'bite',
        dmg: 12,
        reach: 2,
        windup: 0.5,
        cool: 1.5,
        lunge: 4,
      },
    ],
    pack: [3, 5],
    circle: 5,
  },
  boar: {
    name: 'War Boar',
    model: 'fmob_boar',
    zone: 'woods',
    role: 'bruiser',
    hp: 170,
    speed: 5.4,
    turn: 220,
    r: 0.75,
    size: [0.5, 1.3, 1.2],
    xp: 14,
    scrap: [5, 9],
    cost: 5,
    attacks: [
      {
        kind: 'charge',
        dmg: 26,
        reach: 22,
        min: 6,
        windup: 0.85,
        speed: 15,
        time: 1.4,
        cool: 3.6,
        stun: 1.8,
      },
      {
        kind: 'bite',
        dmg: 14,
        reach: 2.2,
        windup: 0.55,
        cool: 1.6,
      },
    ],
    pack: [1, 2],
  },
  quill: {
    name: 'Quillback',
    model: 'fmob_quill',
    zone: 'woods',
    role: 'ranged',
    hp: 85,
    speed: 4.4,
    turn: 260,
    r: 0.65,
    size: [0.5, 1.4, 0.95],
    xp: 12,
    scrap: [4, 8],
    cost: 4,
    attacks: [
      {
        kind: 'quill',
        dmg: 11,
        reach: 34,
        min: 3,
        windup: 0.7,
        cool: 2.8,
        count: 3,
        gap: 0.14,
        speed: 30,
      },
      // Close-range answer: a tail swipe that reaches past the quills' minimum (no dead band).
      {
        kind: 'bite',
        dmg: 12,
        reach: 2.8,
        windup: 0.55,
        cool: 1.8,
        lunge: 3,
      },
    ],
    pack: [1, 2],
    keep: 14,
  },
  bear: {
    name: 'Frontier Bear',
    title: 'Scarred old bruin',
    model: 'fmob_bear',
    zone: 'woods',
    role: 'elite',
    hp: 520,
    speed: 5.4,
    turn: 170,
    r: 1.3,
    size: [0.8, 2.2, 1.75],
    xp: 40,
    scrap: [18, 28],
    cost: 14,
    elite: true,
    attacks: [
      {
        kind: 'slam',
        dmg: 30,
        reach: 5.2,
        radius: 5.5,
        windup: 0.95,
        cool: 3.8,
      },
      {
        kind: 'bite',
        dmg: 22,
        reach: 3,
        windup: 0.6,
        cool: 1.6,
        lunge: 4,
      },
    ],
    pack: [1, 1],
  },
  tusker: {
    name: 'The Tusker',
    title: 'Old war boar of the Amber Woods',
    model: 'fmob_tusker',
    zone: 'woods',
    role: 'boss',
    hp: 2600,
    speed: 4.8,
    turn: 120,
    r: 2,
    size: [1.3, 3.2, 2.3],
    xp: 300,
    scrap: [140, 180],
    shard: [3, 4],
    cost: 60,
    boss: true,
    // The head node carries the tusks: only the skull, snout and crown count as head; the tusks
    // (outside the cheeks, and their roots under them) are body boxes that hug them, so the air
    // beside and between them is nothing (model space, scale 1; mobs.js, "Hit volumes").
    hitBoxes: {
      head: [
        [-0.78, 1.1, 0.8, 0.78, 2.25, 1.6],
        [-0.5, 0.86, 0.8, 0.5, 1.1, 1.6],
        [-0.6, 0.86, 1.6, 0.6, 2.25, 2.4],
        [-0.92, 2.2, 0.8, 0.92, 2.66, 1.5],
        { clip: [0.8, 0.5, 0.5, 1.6, 2.7, 3], kind: 'body', max: 6 },
        { clip: [-1.6, 0.5, 0.5, -0.8, 2.7, 3], kind: 'body', max: 6 },
        { clip: [0.45, 0.5, 1.62, 0.8, 1.25, 3], kind: 'body', max: 3 },
        { clip: [-0.8, 0.5, 1.62, -0.45, 1.25, 3], kind: 'body', max: 3 },
      ],
    },
    attacks: [
      {
        kind: 'charge',
        dmg: 42,
        reach: 40,
        min: 7,
        windup: 1.2,
        speed: 19,
        time: 2.2,
        cool: 5,
        stun: 2.6,
      },
      {
        kind: 'slam',
        dmg: 34,
        reach: 7.5,
        radius: 8,
        windup: 1.05,
        cool: 4.5,
      },
      {
        kind: 'summon',
        what: 'wolf',
        count: 3,
        cool: 16,
        windup: 1.2,
      },
    ],
  },
  crab: {
    name: 'Bog Crab',
    model: 'fmob_crab',
    zone: 'marsh',
    role: 'fodder',
    hp: 60,
    speed: 4.8,
    turn: 260,
    r: 0.95,
    size: [0.9, 1.1, 0.7],
    xp: 6,
    scrap: [2, 5],
    cost: 2,
    strafe: true,
    attacks: [
      {
        kind: 'bite',
        dmg: 14,
        reach: 2.4,
        windup: 0.55,
        cool: 1.7,
      },
    ],
    pack: [3, 5],
  },
  newt: {
    name: 'Fire Newt',
    model: 'fmob_newt',
    zone: 'marsh',
    role: 'ranged',
    scale: 1.3,
    hp: 90,
    speed: 5,
    turn: 300,
    r: 0.6,
    size: [0.4, 0.62, 1],
    xp: 12,
    scrap: [4, 8],
    cost: 4,
    attacks: [
      {
        kind: 'spit',
        dmg: 16,
        reach: 30,
        min: 2.8,
        windup: 0.75,
        cool: 2.8,
        speed: 17,
        radius: 2.6,
        burn: 5,
        color: '#ff8a2e',
      },
      // Close-range answer: a burning snap that reaches past the spit's minimum.
      {
        kind: 'bite',
        dmg: 11,
        reach: 2.5,
        lunge: 2.5,
        windup: 0.5,
        cool: 1.8,
        burn: 5,
      },
    ],
    pack: [1, 3],
    keep: 13,
  },
  toad: {
    name: 'Marsh Toad',
    model: 'fmob_toad',
    zone: 'marsh',
    role: 'bruiser',
    hp: 190,
    speed: 3.4,
    turn: 240,
    r: 0.9,
    size: [0.85, 1.25, 1],
    xp: 16,
    scrap: [6, 10],
    cost: 5,
    attacks: [
      {
        kind: 'leap',
        dmg: 24,
        reach: 17,
        min: 5,
        windup: 0.8,
        cool: 3.4,
        radius: 3.4,
      },
      {
        kind: 'bite',
        dmg: 16,
        reach: 2.4,
        windup: 0.55,
        cool: 1.7,
      },
    ],
    pack: [1, 2],
  },
  croc: {
    name: 'Mud Croc',
    title: 'Something under the water',
    model: 'fmob_croc',
    zone: 'marsh',
    role: 'elite',
    hp: 420,
    speed: 4.6,
    turn: 150,
    r: 1,
    size: [0.58, 0.74, 1.9],
    xp: 34,
    scrap: [15, 24],
    cost: 12,
    elite: true,
    attacks: [
      {
        kind: 'charge',
        dmg: 34,
        reach: 13,
        min: 6,
        windup: 0.8,
        speed: 16,
        time: 0.9,
        cool: 3.2,
        stun: 1,
      },
      {
        kind: 'bite',
        dmg: 28,
        reach: 3,
        windup: 0.6,
        cool: 1.5,
      },
    ],
    pack: [1, 1],
  },
  snapper: {
    name: 'The Snapper',
    title: 'A walking island of the Greenmarsh',
    model: 'fmob_snapper',
    zone: 'marsh',
    role: 'boss',
    hp: 3600,
    speed: 3,
    turn: 80,
    r: 2.3,
    size: [1.8, 3.4, 2.3],
    xp: 420,
    scrap: [190, 240],
    shard: [5, 6],
    cost: 80,
    boss: true,
    attacks: [
      {
        kind: 'mortar',
        dmg: 30,
        reach: 60,
        min: 8,
        windup: 1,
        cool: 3.6,
        count: 3,
        gap: 0.3,
        radius: 4.2,
        color: '#8a9a3a',
      },
      {
        kind: 'bite',
        dmg: 40,
        reach: 4.6,
        windup: 0.7,
        cool: 2,
      },
      {
        kind: 'slam',
        dmg: 36,
        reach: 6,
        radius: 9,
        windup: 1.2,
        cool: 6,
      },
      {
        kind: 'summon',
        what: 'crab',
        count: 3,
        cool: 18,
        windup: 1.2,
      },
    ],
  },
  shardling: {
    name: 'Shardling',
    model: 'fmob_shardling',
    zone: 'shard',
    role: 'fodder',
    // A walking bomb: 1.8 times the old size (the new model is built at that size, so scale 1),
    // slower than a walking player, runs straight at you screaming (the `kamikaze` cue), the sac
    // is most of its back.
    scale: 1,
    hp: 30,
    speed: 5.2,
    turn: 300,
    r: 0.75,
    size: [0.5, 1.1, 0.8],
    xp: 5,
    scrap: [1, 3],
    cost: 1.5,
    kamikaze: true,
    weakMin: 0.42,
    attacks: [
      {
        kind: 'burst',
        dmg: 28,
        reach: 2.4,
        radius: 4,
        windup: 0.6,
        cool: 9,
        color: '#3fe0d0',
      },
    ],
    pack: [4, 6],
    // Death blast [radius, damage]; damage is scaled by threat like every other attack.
    boom: [3.4, 24],
  },
  shard_wolf: {
    name: 'Blight Wolf',
    model: 'fmob_shard_wolf',
    zone: 'shard',
    role: 'bruiser',
    hp: 150,
    speed: 7.2,
    turn: 360,
    r: 0.6,
    size: [0.3, 1.4, 0.9],
    xp: 16,
    scrap: [6, 10],
    cost: 5,
    // Teleport [min distance, cool-down]: announced by 0.5 s of flaring spine crystals.
    blink: [7, 9],
    attacks: [
      {
        kind: 'bite',
        dmg: 20,
        reach: 2.2,
        windup: 0.5,
        cool: 1.4,
        lunge: 5,
      },
    ],
    pack: [1, 3],
    circle: 7,
  },
  shard_toad: {
    name: 'Mortar Toad',
    model: 'fmob_shard_toad',
    zone: 'shard',
    role: 'ranged',
    hp: 180,
    speed: 3.2,
    turn: 220,
    r: 0.9,
    size: [0.62, 1.2, 0.68],
    xp: 18,
    scrap: [7, 11],
    cost: 6,
    attacks: [
      {
        kind: 'mortar',
        dmg: 24,
        reach: 46,
        min: 7,
        windup: 0.9,
        cool: 3.4,
        count: 2,
        gap: 0.35,
        radius: 3.6,
        color: '#b06bff',
      },
      // Close-range answers: a belly flop at your feet, and a hop onto you between that and
      // the mortar's minimum (the landing ring is up for the whole flight).
      {
        kind: 'slam',
        dmg: 18,
        reach: 3.6,
        radius: 3.6,
        windup: 0.75,
        cool: 3,
      },
      {
        kind: 'leap',
        dmg: 18,
        reach: 8,
        min: 3,
        radius: 2.8,
        windup: 0.8,
        cool: 3.6,
      },
    ],
    pack: [1, 2],
    keep: 20,
  },
  shard_bear: {
    name: 'Blight Bear',
    title: 'Crystal in its chest',
    model: 'fmob_shard_bear',
    zone: 'shard',
    role: 'elite',
    hp: 900,
    speed: 5.6,
    turn: 170,
    r: 1.25,
    size: [0.76, 2.2, 1.5],
    xp: 70,
    scrap: [30, 42],
    shard: [1, 1],
    cost: 20,
    elite: true,
    attacks: [
      {
        kind: 'slam',
        dmg: 34,
        reach: 5.6,
        radius: 6.5,
        windup: 0.9,
        cool: 3.4,
      },
      {
        kind: 'charge',
        dmg: 30,
        reach: 18,
        min: 7,
        windup: 0.85,
        speed: 15,
        time: 1.3,
        cool: 4.5,
        stun: 1.4,
      },
      {
        kind: 'bite',
        dmg: 26,
        reach: 3.2,
        windup: 0.55,
        cool: 1.5,
        lunge: 4,
      },
    ],
    pack: [1, 1],
  },
  spire: {
    name: 'Shard Spire',
    model: 'fmob_spire',
    zone: 'shard',
    role: 'turret',
    hp: 420,
    speed: 0,
    // Turns slowly so its core faces the player it shoots at.
    turn: 50,
    r: 1.1,
    size: [0.9, 3.4, 0.9],
    xp: 30,
    scrap: [12, 18],
    cost: 8,
    still: true,
    attacks: [
      {
        kind: 'beam',
        dmg: 22,
        reach: 38,
        min: 0,
        windup: 1.3,
        cool: 3.2,
        color: '#b06bff',
      },
    ],
  },
  golem: {
    name: 'The Shard Golem',
    title: 'Where the crystal came down',
    model: 'fmob_golem',
    zone: 'shard',
    role: 'boss',
    // The last boss stands a head over everything in its land (5.2 m; the Blight Bear is 2.2 m) and
    // reads from 30 m: hit volumes, reach and radius scale with it.
    scale: 1.3,
    hp: 5200,
    speed: 3.6,
    turn: 100,
    r: 1.7,
    size: [1.4, 4, 1],
    xp: 600,
    scrap: [260, 320],
    shard: [8, 10],
    cost: 120,
    boss: true,
    biped: true,
    attacks: [
      {
        kind: 'slam',
        dmg: 44,
        reach: 6.5,
        radius: 10,
        windup: 1.1,
        cool: 4.6,
      },
      {
        kind: 'beam',
        dmg: 34,
        reach: 60,
        min: 8,
        windup: 1.4,
        cool: 5.2,
        color: '#b06bff',
      },
      {
        kind: 'mortar',
        dmg: 28,
        reach: 60,
        min: 10,
        windup: 1,
        cool: 6.5,
        count: 5,
        gap: 0.22,
        radius: 4,
        color: '#3fe0d0',
      },
      {
        kind: 'summon',
        what: 'shardling',
        count: 4,
        cool: 16,
        windup: 1.2,
      },
    ],
  },
  nest: {
    name: 'Shard Nest',
    model: 'fp_nest',
    zone: 'any',
    role: 'turret',
    hp: 520,
    speed: 0,
    turn: 0,
    r: 1.5,
    size: [1.2, 2.4, 1.2],
    xp: 30,
    scrap: [14, 20],
    shard: [0, 1],
    cost: 0,
    still: true,
    nest: true,
    attacks: [
      {
        kind: 'summon',
        // '@zone': the nest's `summons` type, set by the run to the land's fodder.
        what: '@zone',
        count: 2,
        cool: 10,
        windup: 1,
        always: true,
      },
    ],
  },
};
// Hit-zone rules. head: unused (the head multiplier is the weapon's `head`).
// weakMin / weakMinBoss: smallest weak-spot sphere radius in metres, so sores are honest targets.
// armorHp: plate health = max(20, maxHp × armorHp); the body takes `armor` of a plate hit.
var HIT_ZONES = {
  head: 1,
  weak: 2.4,
  armor: 0.25,
  armorHp: 0.14,
  weakMin: 0.25,
  weakMinBoss: 0.4,
};
// look: the land's light in data/seasons.js (sun, sky, fog colour, ambient, grade). fog: its fog range in metres,
// start to end (the outpost's is in its look, `autumn`).
var ZONES = {
  woods: {
    name: 'Amber Woods',
    blurb: 'Old maples and older beasts',
    look: 'amber',
    icon: 'ui_season_autumn',
    tier: 1,
    fog: [16, 150],
    trees: 1,
    water: 0.012,
    boss: 'tusker',
    elite: 'bear',
    fodder: 'wolf',
    mobs: [
      ['wolf', 6],
      ['boar', 2.5],
      ['quill', 2.5],
    ],
    // Colours of what spills when a beast of this land is hit or dies.
    gore: ['#5a1e14', '#3e140e', '#7a2a1a', '#2c0f0a'],
    music: 'music_woods',
    amb: 'amb_autumn',
    unlock: null,
  },
  marsh: {
    name: 'Greenmarsh',
    blurb: 'Still water, things under it',
    look: 'greenmarsh',
    icon: 'ui_season_summer',
    tier: 2,
    fog: [12, 100],
    trees: 0.7,
    water: 0.16,
    boss: 'snapper',
    elite: 'croc',
    fodder: 'crab',
    mobs: [
      ['crab', 6],
      ['newt', 3],
      ['toad', 2.5],
    ],
    gore: ['#3a3a18', '#23240f', '#55562a', '#16170a'],
    music: 'music_marsh',
    amb: 'amb_summer',
    unlock: {
      zone: 'woods',
      boss: true,
    },
  },
  shard: {
    name: 'Shardfall',
    blurb: 'Where the crystal came down',
    look: 'shardfall',
    icon: 'ui_season_winter',
    tier: 3,
    fog: [14, 128],
    trees: 0.55,
    water: 0.02,
    boss: 'golem',
    elite: 'shard_bear',
    fodder: 'shardling',
    mobs: [
      ['shardling', 6],
      ['shard_wolf', 3],
      ['shard_toad', 2.5],
      ['spire', 1],
    ],
    gore: ['#3fe0d0', '#2a9e94', '#8ff5e6', '#1d5c58'],
    music: 'music_shard',
    amb: 'amb_winter',
    unlock: {
      zone: 'marsh',
      boss: true,
    },
  },
};
var ZONE_ORDER = ['woods', 'marsh', 'shard'];
var JOBS = {
  hunt: {
    name: 'Hunt',
    icon: 'item_sword',
    verb: 'Hunt down the pack leader',
    steps: ['Find the den', 'Kill the pack leader', 'Light the beacon', 'Hold out', 'Board the wagon'],
  },
  purge: {
    name: 'Purge',
    icon: 'item_bolt',
    verb: 'Smash the shard nests',
    steps: ['Destroy the shard nests', 'Light the beacon', 'Hold out', 'Board the wagon'],
    nests: 3,
  },
  rescue: {
    name: 'Rescue',
    icon: 'item_heart',
    verb: 'Free the captured Chainer',
    steps: ['Find the cage', 'Break the lock', 'Light the beacon', 'Hold out', 'Board the wagon'],
  },
  boss: {
    name: 'Great Hunt',
    icon: 'item_trophy',
    verb: 'Bring down the zone\u2019s monster',
    steps: ['Track the monster', 'Bring it down', 'Light the beacon', 'Hold out', 'Board the wagon'],
  },
};
// Per-threat tables, index = threat 1..5.
// pack/every: roaming packs (fewer, bigger than before). wave/waveGap/holdCap: the beacon
// hold-out, where the horde comes in announced waves. maxAlive caps *awake* beasts for packs
// and summons (idle guards elsewhere on the map do not count).
// waveWait: from threat 4 a wave that is due waits until no more than this many beasts are awake
// (the last wave never waits), so waves land, are fought, then breathe. fodderCap: the most of the
// land's fodder a hold-out wave tops the field up to (a Shardling is a 28 + 24 blast).
var THREAT = {
  guard: [0, 9, 13, 18, 24, 31],
  pack: [0, 8, 11, 15, 19, 24],
  every: [0, 58, 50, 44, 38, 33],
  hp: [0, 1, 1.25, 1.55, 1.95, 2.4],
  dmg: [0, 1, 1.15, 1.32, 1.52, 1.75],
  scrap: [0, 1, 1.3, 1.65, 2.1, 2.6],
  xp: [0, 1, 1.2, 1.45, 1.7, 2],
  reward: [0, 60, 110, 180, 270, 380],
  shard: [0, 0, 1, 2, 3, 5],
  holdout: [0, 30, 34, 38, 42, 46],
  maxAlive: [0, 16, 19, 22, 25, 28],
  wave: [0, 13, 18, 24, 30, 36],
  waveGap: [0, 9.5, 9, 8.5, 8, 7.5],
  holdCap: [0, 20, 24, 27, 30, 32],
  waveWait: [0, 0, 0, 0, 13, 14],
  fodderCap: [0, 0, 0, 0, 10, 10],
};
var SOLO_BONUS = {
  scrap: 1.5,
  xp: 1.4,
};
var FAIL_KEEP = 0.4;
var xpToNext = (level) => Math.round(22 + level * 16 + level * level * 3);
var PERKS = {
  hot: {
    name: 'Hot Loads',
    icon: 'item_bolt',
    text: '+18% weapon damage',
    max: 5,
  },
  hands: {
    name: 'Quick Hands',
    icon: 'item_feather',
    text: 'Reload 22% faster',
    max: 3,
  },
  trigger: {
    name: 'Light Trigger',
    icon: 'item_hourglass',
    text: '+14% fire rate',
    max: 4,
  },
  pockets: {
    name: 'Deep Pockets',
    icon: 'item_backpack',
    text: '+30% magazine',
    max: 3,
  },
  hide: {
    name: 'Thick Hide',
    icon: 'item_heart',
    text: '+25 health, and heal 25 now',
    max: 5,
  },
  plating: {
    name: 'Shard Plating',
    icon: 'res_crystal',
    text: '+25 shield, refills sooner',
    max: 4,
  },
  leech: {
    name: 'Leech Rounds',
    icon: 'item_food_bowl',
    text: 'A kill heals 4 health',
    max: 3,
  },
  eye: {
    name: 'Hunter\u2019s Eye',
    icon: 'item_compass',
    text: '+35% weak-spot damage',
    max: 4,
  },
  ricochet: {
    name: 'Ricochet',
    icon: 'item_clover',
    text: 'Bullets jump to a second beast',
    max: 2,
  },
  burst: {
    name: 'Shard Burst',
    icon: 'res_crystal',
    text: 'Slain beasts blow up',
    max: 3,
  },
  tar: {
    name: 'Tar Rounds',
    icon: 'item_lock',
    text: 'Hits slow beasts',
    max: 2,
  },
  legs: {
    name: 'Outrider',
    icon: 'item_flag',
    text: '+10% speed, dash refills 30% faster',
    max: 3,
  },
  jump: {
    name: 'Spring Heels',
    icon: 'item_star',
    text: 'Jump again in the air',
    max: 1,
  },
  dash: {
    name: 'Second Dash',
    icon: 'item_bolt',
    text: '+1 dash charge',
    max: 2,
  },
  bando: {
    name: 'Bandolier',
    icon: 'pk_nade',
    text: '+1 grenade now and carried',
    max: 3,
  },
  leader: {
    name: 'Pack Leader',
    icon: 'item_trophy',
    text: 'Your squad hits 30% harder',
    max: 3,
    squad: true,
  },
  lucky: {
    name: 'Lucky Shot',
    icon: 'item_clover',
    text: '+12% chance of a double-damage hit',
    max: 4,
  },
  surge: {
    name: 'Dash Surge',
    icon: 'item_dumbbell',
    text: 'First shot after a dash hits twice as hard',
    max: 1,
  },
  frenzy: {
    name: 'Frenzy',
    icon: 'item_sword',
    text: 'Each kill: +5% fire rate for 4 s (stacks)',
    max: 2,
  },
  scav: {
    name: 'Scavenger',
    icon: 'pk_scrap',
    text: '+30% scrap, more ammo drops',
    max: 3,
  },
  wind: {
    name: 'Second Wind',
    icon: 'item_heart',
    text: 'Once: get back up at half health',
    max: 1,
  },
  stomp: {
    name: 'Slide Kick',
    icon: 'item_dumbbell',
    text: 'Sliding into beasts knocks them flying',
    max: 1,
  },
};
var FORGE_UPGRADES = {
  hp: {
    name: 'Reinforced vest',
    icon: 'item_heart',
    text: '+12 health',
    max: 5,
    cost: (level) => ({
      scrap: 120 + level * 90,
      shard: level >= 2 ? level - 1 : 0,
    }),
  },
  shield: {
    name: 'Shard plating',
    icon: 'res_crystal',
    text: '+10 shield',
    max: 5,
    cost: (level) => ({
      scrap: 140 + level * 100,
      shard: 1 + Math.floor(level / 2),
    }),
  },
  medkit: {
    name: 'Field pouch',
    icon: 'pk_medkit',
    text: '+1 medkit carried',
    max: 2,
    cost: (level) => ({
      scrap: 200 + level * 220,
      shard: 1 + level,
    }),
  },
  nade: {
    name: 'Bandolier',
    icon: 'pk_nade',
    text: '+1 grenade carried',
    max: 2,
    cost: (level) => ({
      scrap: 200 + level * 220,
      shard: 1 + level,
    }),
  },
  dash: {
    name: 'Spring boots',
    icon: 'item_feather',
    text: 'Dash refills 15% faster',
    max: 3,
    cost: (level) => ({
      scrap: 180 + level * 160,
      shard: 1 + level,
    }),
  },
  ammo: {
    name: 'Ammo satchel',
    icon: 'pk_ammo',
    text: '+20% spare ammo',
    max: 3,
    cost: (level) => ({
      scrap: 160 + level * 140,
      shard: level,
    }),
  },
  reroll: {
    name: 'Loaded dice',
    icon: 'item_clover',
    text: '+1 reroll of field perks per expedition',
    max: 2,
    cost: (level) => ({
      scrap: 300 + level * 300,
      shard: 2 + level * 2,
    }),
  },
};
var SUPPLIES = {
  medkit: {
    name: 'Medkit',
    icon: 'pk_medkit',
    text: 'Heals 55 health',
    cost: {
      scrap: 35,
    },
  },
  nade: {
    name: 'Jar grenade',
    icon: 'pk_nade',
    text: 'Clears a den mouth',
    cost: {
      scrap: 30,
    },
  },
};
// The squad mates' roles: a hero's class picks one (HERO_CLASSES.role). `scout` also serves the freed prisoner.
var SQUAD_ROLES = {
  scout: {
    name: 'Scout',
    weapon: 'revolver',
    hp: 110,
    text: 'Fast; spots and marks beasts',
    dmgK: 0.7,
    range: 22,
    keep: 7,
    speedK: 1.15,
    marks: true,
  },
  breach: {
    name: 'Breacher',
    weapon: 'shotgun',
    hp: 190,
    text: 'Gets close and stays there',
    dmgK: 0.6,
    range: 9,
    keep: 4,
  },
  sharp: {
    name: 'Sharpshooter',
    weapon: 'rifle',
    hp: 100,
    text: 'Slow, heavy shots from far back',
    dmgK: 0.75,
    range: 48,
    keep: 18,
  },
};
var SQUAD_RULES = {
  max: 3,
  // Mates support the player and do not replace him: they take on the player's target, beasts that
  // go for the player or for them, and beasts within `guard` m of the player; they keep out of an
  // elite's or boss's slam (its radius + `slamSpare` m) and step out of telegraphs.
  guard: 8,
  slamSpare: 1,
  // Hero damage when the squad far outguns the camp: x clamp(easy / (power / enemy), easyMin, 1).
  easy: 1.5,
  easyMin: 0.4,
  // seconds of holding E to get a downed hero up
  revive: 3.2,
  follow: 5.5,
  leash: 30,
};
// Names for the Chainer freed on a Rescue job (not a hero: comes along for that mission only).
var RECRUIT_NAMES = [
  'Biscuit',
  'Juno',
  'Pickle',
  'Mako',
  'Tansy',
  'Bram',
  'Olli',
  'Fennel',
  'Sable',
  'Wick',
  'Nettle',
  'Dobby',
  'Pip',
  'Roan',
  'Maple',
  'Flint',
  'Hazel',
  'Moss',
  'Ember',
];

/*
  THE EXPEDITION LOOP, mirrored from Chainers City (study: city-expedition-loop.md, option A "Mirror").
  City's tables, ids and words: camps camp1..camp8 with City's power ladder and loot, the six heroes with their seeds
  and power formula, troops inf / arc / cav with City's power and carry, the odds words, the loss formula and the
  Reward Pool. What changes is the clock: City counts seconds, a session game counts expeditions.
*/
// City's tier names (C:4247): tier = ceil(level / 2).
var CAMP_TIERS = ['Meadow raiders', 'The deep-woods pack', 'The marsh brood', 'The blight'];
// City: power = round(60 x 1.48^(level - 1)) (C:4316). A lair takes the level one past the camp it follows.
var campPower = (level) => Math.round(60 * Math.pow(1.48, level - 1));
var CAMP_RULES = {
  // a cleared camp is back after this many expeditions (City: 240 s)
  back: 2,
  // guaranteed on a win (City C:4317): Relics 3 + 2L, Hero XP 10 + 10L
  relics: (level) => 3 + 2 * level,
  xp: (level) => 10 + 10 * level,
  // up to: the camp's stash of scrap, carried home on a win by the haul (City's goods, limited by carry). Sized to
  // the old job pay (60-380 scrap by threat): the haul is the main scrap income besides pickups.
  stash: (level) => 60 + 40 * level,
  // chance: [probability, fragments]. A camp: one fragment of a random hero, 3 % (City). A Rescue frees a Chainer who
  // brings three, 30 % of the time. A lair always gives five of a hero you do not have yet.
  frag: { camp: [0.03, 1], rescue: [0.3, 3], lair: [1, 5] },
  // one-way leg of the march in seconds before the cavalry and Brann (City: 12 + 1.6 per tile; here by level)
  leg: (level) => Math.round(4 + 1.2 * level),
  legMin: 6,
  // Troops a squad must take along (the heroes alone cannot hold a beast camp past the first three): none up to
  // level 3, then two per level. Camps 1-3 stay open to heroes alone, so a squad can always ride out.
  minTroops: (level) => Math.max(0, 2 * (level - 3)),
};
// The map table: eight camps, one of each level, and three boss lairs. `map` = position on the paper sheet in %.
// `threat` maps the camp level onto the mission generator (zone + threat + seed), which stays as it was.
// `place` tells two camps of one tier apart ("Meadow raiders of Fox Hollow").
var CAMPS = [
  { id: 'camp1', kind: 'camp', lvl: 1, zone: 'woods', type: 'hunt', threat: 1, map: [21, 72], place: 'Fox Hollow' },
  { id: 'camp2', kind: 'camp', lvl: 2, zone: 'woods', type: 'rescue', threat: 1, map: [29, 51], place: 'The Old Mill' },
  { id: 'camp3', kind: 'camp', lvl: 3, zone: 'woods', type: 'purge', threat: 2, map: [14, 37], place: 'Bramble Ridge' },
  { id: 'camp4', kind: 'camp', lvl: 4, zone: 'woods', type: 'hunt', threat: 2, map: [33, 31], place: 'Stag Crossing' },
  { id: 'lair_tusker', kind: 'lair', lvl: 5, zone: 'woods', type: 'boss', threat: 3, map: [31, 12], after: 'camp4' },
  { id: 'camp5', kind: 'camp', lvl: 5, zone: 'marsh', type: 'rescue', threat: 2, map: [51, 66], place: 'Reed Ford' },
  { id: 'camp6', kind: 'camp', lvl: 6, zone: 'marsh', type: 'hunt', threat: 3, map: [62, 40], place: 'The Sunken Causeway' },
  { id: 'lair_snapper', kind: 'lair', lvl: 7, zone: 'marsh', type: 'boss', threat: 4, map: [54, 16], after: 'camp6' },
  { id: 'camp7', kind: 'camp', lvl: 7, zone: 'shard', type: 'purge', threat: 3, map: [80, 68], place: 'Glass Hollow' },
  { id: 'camp8', kind: 'camp', lvl: 8, zone: 'shard', type: 'rescue', threat: 4, map: [90, 42], place: 'The Shattered Gate' },
  { id: 'lair_golem', kind: 'lair', lvl: 9, zone: 'shard', type: 'boss', threat: 5, map: [84, 16], after: 'camp8' },
];
// The outpost on the map sheet and the lands' bands (left edge in %).
var MAP_OUTPOST = [9, 87];
var MAP_LANDS = { woods: [0, 42], marsh: [42, 70], shard: [70, 100] };
// City's odds (C:4322) and its two wordings: the squad sheet's and the short tags of the list.
var ODDS = [
  { id: 'easy', at: 1.5, say: 'Looks easy', tag: 'Easy', color: '#6c7b25' },
  { id: 'win', at: 1, say: 'You should win', tag: 'Fair', color: '#f2a93b' },
  { id: 'risky', at: 0.75, say: 'Just short: add troops or raise a hero', tag: 'Risky', color: '#c8321c' },
  { id: 'lose', at: 0, say: 'Far too strong', tag: 'Deadly', color: '#0e0905' },
];
// City's loss rule (C:4323): win ? clamp(0.3 x (camp / squad)^1.6, 0.03, 0.4) : 0.6. Events in the fight move the
// share inside the same limits: each stand used, a hero going down, a hero left down, a beast at the beacon. A fight
// with none of them (clean play) ends at the floor.
var WOUNDS = {
  min: 0.03,
  max: 0.4,
  defeat: 0.6,
  stand: 0.07,
  heroDown: 0.02,
  leftDown: 0.06,
  breach: 0.015,
  // a downed hero bleeds out in this many seconds, then stays down until the wagon
  bleed: 30,
  // metres from the beacon that count as a beast reaching it
  breachR: 5,
};

var RARITY = {
  rare: { name: 'Rare', k: 1, frags: 10, color: '#4d5a8c' },
  epic: { name: 'Epic', k: 1.25, frags: 20, color: '#7b3fa0' },
  legend: { name: 'Legendary', k: 1.55, frags: 40, color: '#c97a14' },
};
// The class decides the slot, the troops a hero leads and the squad-mate role in first person.
var HERO_CLASSES = {
  inf: { name: 'Infantry', role: 'breach', icon: 'troop_infantry' },
  arc: { name: 'Archer', role: 'sharp', icon: 'troop_ranged' },
  cav: { name: 'Cavalry', role: 'scout', icon: 'troop_cavalry' },
};
// City's six heroes (C:4087-4178): the seeds give the same Chainer as in City. `base` is health / attack / defense
// before the rarity factor, so Tor at level 1 reads 238 / 11.3 / 10 and power 102, as in City.
var HEROES = {
  rook: {
    name: 'Rook',
    cls: 'inf',
    rarity: 'rare',
    look: 2202,
    base: [170, 8, 6],
    line: 'Guide, builder, and the first one at the gate.',
    skill: { name: 'Shield wall', troop: 0.08, stand: 0.1, text: 'Each stand gets you up with 10% more health per skill level' },
    joins: 'With you from the start',
  },
  vela: {
    name: 'Vela',
    cls: 'arc',
    rarity: 'rare',
    look: 48813,
    base: [115, 12, 3],
    line: 'Never misses. Says so herself.',
    skill: { name: 'Volley', troop: 0.08, volley: 0.08, text: 'The called volley hits 8% harder per skill level' },
    joins: 'The first camp you clear brings her 10 fragments',
  },
  brann: {
    name: 'Brann',
    cls: 'cav',
    rarity: 'rare',
    look: 91247,
    base: [145, 10, 5],
    line: 'Came with the horses. Stayed for the stew.',
    skill: { name: 'Forced march', troop: 0, march: 0.06, text: 'The march and the hold-out are 6% shorter per skill level' },
    joins: 'Joins when you clear camp 3',
    // comes with a camp, not with fragments
    camp: 'camp3',
  },
  tor: {
    name: 'Tor',
    cls: 'inf',
    rarity: 'epic',
    look: 13370,
    base: [190, 9, 8],
    line: 'A wall with a beard.',
    skill: { name: 'Hold the line', troop: 0.1, stand: 0.12, text: 'Each stand gets you up with 12% more health per skill level' },
    joins: '20 fragments',
  },
  ilsa: {
    name: 'Ilsa',
    cls: 'arc',
    rarity: 'epic',
    look: 27461,
    base: [125, 14, 4],
    line: 'Counts arrows. Counts everything.',
    skill: { name: 'Piercing shot', troop: 0.1, volley: 0.1, text: 'The called volley hits 10% harder per skill level' },
    joins: '20 fragments',
  },
  nyx: {
    name: 'Nyx',
    cls: 'cav',
    rarity: 'legend',
    look: 66001,
    base: [165, 13, 7],
    line: 'Nobody has seen her horse stand still.',
    skill: { name: 'Spoils of war', troop: 0, haul: 0.08, text: 'The squad carries 8% more home per skill level' },
    joins: '40 fragments',
  },
};
var HERO_ORDER = ['rook', 'vela', 'brann', 'tor', 'ilsa', 'nyx'];
var HERO_RULES = {
  maxLevel: 30,
  // City (C:5441): a level costs round(18 x level^1.35) Hero XP
  levelCost: (level) => Math.round(18 * Math.pow(level, 1.35)),
  // fragments for stars 1..5 (City C:4072-4076)
  starFrags: [10, 20, 30, 50, 80],
  // a hero's skill level is 1 + stars here (City buys skill levels with Gold, which Expedition does not have)
  maxSkill: 5,
  // City: the bonus of a hero to troops of the same class is 0.05 x (1 + stars) + the skill's troop share
  lead: 0.05,
};

// City's troops (C:4026-4066). Recruited for scrap at the muster post; the tier is the muster post's level.
var TROOPS = {
  inf: {
    name: 'Infantry',
    icon: 'troop_infantry',
    power: 10,
    carry: 6,
    cost: 8,
    line: 'Tough. They stand in front.',
    fp: 'Every 5 are one stand: when you fall, they carry you back up.',
  },
  arc: {
    name: 'Archers',
    icon: 'troop_ranged',
    power: 11,
    carry: 4,
    cost: 12,
    line: 'Hit hard from behind the others.',
    fp: 'Every 5 are one volley: press Z on a spot and arrows rain on it.',
  },
  cav: {
    name: 'Cavalry',
    icon: 'troop_cavalry',
    power: 14,
    carry: 12,
    cost: 18,
    line: 'A squad of only riders marches twice as fast. They carry the most.',
    // {carry} is filled in with the carry of the current tier (TROOPS.cav.carry x tierK)
    fp: 'Each brings {carry} scrap home. An all-rider squad shortens the hold-out.',
  },
};
var TROOP_ORDER = ['inf', 'arc', 'cav'];
// City: 1 + 0.4 x (tier - 1) on health, attack and power; here also on what a support does.
var tierK = (tier) => 1 + 0.4 * (tier - 1);
var MUSTER = {
  max: 5,
  // upgrade from level n to n + 1
  cost: [null, { scrap: 220, shard: 1 }, { scrap: 420, shard: 2 }, { scrap: 700, shard: 4 }, { scrap: 1100, shard: 6 }],
  // City: a building keeps 10 + 10 x level troops
  keep: (level) => 10 + 10 * level,
  batch: [1, 5, 10],
  // City's cap: 6 + 2 x City level + 4 x Lodge level + hero levels; here 6 + 4 x muster level + hero levels
  capBase: 6,
  capPerLevel: 4,
};
// What the troops mean in first person (study 8.3): every 5 Infantry are a stand, every 5 Archers a volley; Cavalry
// and heroes carry the camp's stash home (City's carry numbers), times the tier.
var SUPPORTS = {
  per: 5,
  stand: { hp: 0.4, invuln: 2.5, down: 3.2 },
  volley: { delay: 1.4, radius: 6.5, dmg: 34, pulses: 4, gap: 0.2 },
  // each hero carries this much (City's carry is per unit; here heroes carry a pack mule's worth)
  heroCarry: 40,
  // an all-Cavalry squad: hold-out x this (City halves the march)
  cavHold: 0.6,
};
var HOSPITAL = {
  beds: 8,
  // City: 3 + 2 x tier Biopoints and 2 + tier seconds each; here scrap
  cost: (tier) => 3 + 2 * tier,
  secs: (tier) => 2 + tier,
  // wounded are lost when this many expeditions have ended without treatment
  keep: 2,
};
// City's Reward Pool (C:4326): a 600 s round pays 0.01 ETH by share among 24 simulated players.
var POOL = {
  round: 600,
  pays: 0.01,
  players: 24,
  most: 40,
  keepHist: 8,
  say: 'A prototype: the other players and the ETH are simulated. Nothing here is real money.',
};

var OUTPOST_UNLOCKS = [
  {
    at: 0,
    what: 'map',
    say: 'The map table. Pick a beast camp, form a squad, attack.',
  },
  {
    at: 0,
    what: 'heroes',
    say: 'The hero hall: your heroes, their levels and stars.',
  },
  {
    at: 0,
    what: 'muster',
    say: 'The muster post recruits Infantry, Archers and Cavalry.',
  },
  {
    at: 1,
    what: 'hospital',
    say: 'The field hospital treats wounded troops before they are lost.',
  },
  {
    at: 1,
    what: 'pool',
    say: 'The Reward Pool takes your Relics for a share of the payout.',
  },
  {
    at: 1,
    what: 'gunsmith',
    say: 'The gunsmith is in. Spend scrap on a second gun.',
  },
  {
    at: 2,
    what: 'supply',
    say: 'The quartermaster has medkits and jar grenades.',
  },
  {
    at: 4,
    what: 'forge',
    say: 'The shard forge is lit. Scrap and shards make you tougher for good.',
  },
];
var FRESH_SAVE = {
  scrap: 0,
  shard: 0,
  weapons: {
    revolver: 1,
  },
  loadout: ['revolver', null, null],
  // the City sends five Infantry with Rook, as City's first squad is
  troops: { inf: 5, arc: 0, cav: 0 },
};
export {
  VIEW,
  PLAYER,
  SAVE_PREFIX,
  OLD_SAVE_PREFIX,
  FRESH_SAVE,
  OUTPOST_UNLOCKS,
  ZONES,
  ZONE_ORDER,
  THREAT,
  WEAPONS,
  WEAPON_UPGRADE,
  FORGE_UPGRADES,
  SUPPLIES,
  SQUAD_ROLES,
  RECRUIT_NAMES,
  SQUAD_RULES,
  FAIL_KEEP,
  SOLO_BONUS,
  JOBS,
  MOBS,
  HIT_ZONES,
  xpToNext,
  PERKS,
  WEAPON_ORDER,
  NAME_ADJECTIVES,
  NAME_NOUNS,
  CAMP_TIERS,
  campPower,
  CAMP_RULES,
  CAMPS,
  MAP_OUTPOST,
  MAP_LANDS,
  ODDS,
  WOUNDS,
  RARITY,
  HERO_CLASSES,
  HEROES,
  HERO_ORDER,
  HERO_RULES,
  TROOPS,
  TROOP_ORDER,
  tierK,
  MUSTER,
  SUPPORTS,
  HOSPITAL,
  POOL,
};
