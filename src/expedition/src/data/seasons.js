var DEFAULT_SEASON = 'autumn';
var __sep7_0 = 0;
var SEASONS = {
  spring: {
    name: 'Spring',
    icon: 'ui_season_spring',
    blurb: 'First green, a few trees in blossom',
    sun: {
      color: [1, 0.9, 0.74],
      intensity: 1.75,
      pitch: 52,
      shadow: 0.74,
    },
    ambient: [0.47, 0.44, 0.42],
    sky: ['#7aa3c6', '#b3cbd6', '#f2e2c4', '#f6d9b2', '#efc49c', '#dcaa82'],
    cloud: ['#fff5e8', '#ffe8d2', '#ffeadb', '#f6d2b6'],
    ground: {
      dirt: 'dirt_spring',
      floor: 'floor_spring',
      grass: 'grass_spring',
      sand: 'sand_spring',
      stone: 'rock',
      soil: 'soil',
      water: 'floor_spring',
    },
    worn: '#5f544f',
    fallen: {
      amount: 0.55,
      big: false,
      colors: [
        ['#d2b2bc', '#e3e0da'],
        ['#dae2d8', '#e3e8e0'],
      ],
    },
    lip: '#f4e2c8',
    water: 'water',
    grass: 0.55,
    leaf: {
      shade: '#3a3f1c',
      glow: 0.9,
      russet: ['#bd8c82', '#dcbaa8'],
      orange: ['#567030', '#7e9850'],
      gold: ['#6c7a30', '#94a04c'],
      green: ['#4a6428', '#6f883c'],
    },
    tuft: ['#7f8636', '#989a48', '#687228'],
    snow: 0,
    weather: 'petals',
    wind: 0.8,
    burst: ['#6c7b25', '#8a9a3a', '#d9a295', '#4a5f18'],
    litter: {
      floor: [
        ['fern', 0.05],
        ['flowers_a', 0.03],
        ['flowers_b', 0.025],
        ['petal_litter_a', 0.03],
        ['petal_litter_b', 0.03],
        ['grass_tuft', 0.03],
      ],
      dirt: [
        ['petal_litter_a', 0.03],
        ['petal_litter_b', 0.03],
        ['grass_tuft', 0.03],
        ['flowers_b', 0.012],
      ],
      grass: [
        ['flowers_a', 0.05],
        ['flowers_b', 0.04],
        ['grass_tuft', 0.05],
        ['petal_litter_b', 0.03],
      ],
      sand: [['petal_litter_b', 0.04]],
    },
  },
  summer: {
    name: 'Summer',
    icon: 'ui_season_summer',
    blurb: 'Deep olive shade, long golden evenings, fireflies',
    sun: {
      color: [1, 0.87, 0.67],
      intensity: 1.8,
      pitch: 49,
      shadow: 0.8,
    },
    ambient: [0.46, 0.43, 0.4],
    sky: ['#5f93c2', '#a3c4d6', '#f3e2b6', '#f7d79c', '#f0c283', '#dba868'],
    cloud: ['#fff4e0', '#ffe6c2', '#ffe9cc', '#f6cf9e'],
    ground: {
      dirt: 'dirt_summer',
      floor: 'floor_summer',
      grass: 'grass_summer',
      sand: 'sand_summer',
      stone: 'rock',
      soil: 'soil',
      water: 'floor_summer',
    },
    worn: '#756c62',
    fallen: {
      amount: 0.3,
      big: false,
      colors: [
        ['#857c4f', '#a09762'],
        ['#5c7c3f', '#7b9154'],
      ],
    },
    lip: '#f4e2c8',
    water: 'water',
    grass: 0.46,
    leaf: {
      shade: '#232c12',
      glow: 0.6,
      russet: ['#2f4a2a', '#4a693a'],
      orange: ['#3f5c2c', '#668544'],
      gold: ['#666c2c', '#94964a'],
      green: ['#3a5426', '#587638'],
    },
    tuft: ['#9a8a3c', '#b39f4e', '#7f7430'],
    snow: 0,
    weather: 'motes',
    wind: 0.15,
    burst: ['#4a5f18', '#62782a', '#8a9a3a', '#a3963a'],
    litter: {
      floor: [
        ['fern', 0.09],
        ['grass_tuft', 0.05],
        ['flowers_a', 0.02],
        ['flowers_b', 0.02],
        ['mushrooms', 0.025],
      ],
      dirt: [
        ['grass_tuft', 0.05],
        ['flowers_b', 0.012],
      ],
      grass: [
        ['grass_tuft', 0.08],
        ['flowers_a', 0.03],
        ['fern', 0.03],
      ],
      sand: [],
    },
  },
  autumn: {
    name: 'Autumn',
    icon: 'ui_season_autumn',
    blurb: 'Golden maples and falling leaves',
    sun: {
      color: [1, 0.88, 0.7],
      intensity: 1.75,
      pitch: 54,
      shadow: 0.78,
    },
    ambient: [0.5, 0.42, 0.4],
    sky: ['#6f9cc4', '#a9c6da', '#f1dcba', '#f6d3a4', '#eebd8c', '#d9a070'],
    cloud: ['#fff4e4', '#ffe6c8', '#ffe9d2', '#f6cfa6'],
    // The outpost's fog range, as it always was (the level builds the outpost with the woods' fog, now a closer
    // haze). A look without one keeps the level's ZONES[zone].fog.
    fog: [34, 215],
    ground: {
      dirt: 'dirt',
      floor: 'floor',
      grass: 'grass',
      sand: 'sand',
      stone: 'rock',
      soil: 'soil',
      water: 'floor',
    },
    worn: '#6e645e',
    fallen: {
      amount: 1,
      colors: [
        ['#af7529', '#c5913a'],
        ['#a06129', '#b67835'],
        ['#bfa136', '#d7b846'],
        ['#856349', '#9a724e'],
      ],
    },
    lip: '#f4e2c8',
    water: 'water',
    grass: 0.6,
    leaf: null,
    tuft: ['#b8742c', '#c98a3c', '#a5621f'],
    snow: 0,
    weather: 'leaves',
    wind: 1.2,
    burst: ['#d5761a', '#dfa126', '#b85c14', '#62782a'],
    litter: {
      floor: [
        ['leaf_litter_a', 0.07],
        ['leaf_litter_b', 0.07],
        ['leaf_litter_c', 0.06],
        ['fern', 0.05],
        ['grass_tuft', 0.03],
      ],
      dirt: [
        ['leaf_litter_a', 0.045],
        ['leaf_litter_b', 0.045],
        ['leaf_litter_c', 0.04],
        ['grass_tuft', 0.025],
      ],
      grass: [
        ['leaf_litter_b', 0.1],
        ['grass_tuft', 0.06],
      ],
      sand: [['leaf_litter_b', 0.1]],
    },
  },
  winter: {
    name: 'Winter',
    icon: 'ui_season_winter',
    blurb: 'First snow on the last leaves, frozen ponds',
    sun: {
      color: [1, 0.91, 0.75],
      intensity: 1.6,
      pitch: 43,
      shadow: 0.76,
    },
    ambient: [0.4, 0.43, 0.56],
    sky: ['#8496bc', '#b8bfd4', '#f0dcc8', '#f4cfae', '#e9b89c', '#cfa294'],
    cloud: ['#fbeee2', '#f6dcc8', '#f1e2dc', '#e2c8c4'],
    ground: {
      dirt: 'snow',
      floor: 'snow_floor',
      grass: 'snow_grass',
      sand: 'snow_path',
      stone: 'rock_snow',
      soil: 'soil',
      water: 'snow_floor',
    },
    worn: null,
    fallen: {
      amount: 0.4,
      colors: [
        ['#6b5e59', '#857264'],
        ['#7b7262', '#958b71'],
      ],
    },
    lip: '#f4e2c8',
    water: 'ice',
    grass: 0.52,
    leaf: {
      shade: '#2e2428',
      glow: 0.6,
      snow: 0.29,
      russet: ['#5e3e2e', '#7c5943'],
      orange: ['#6e5540', '#957c58'],
      gold: ['#7f7352', '#a89c74'],
      green: ['#2c4230', '#42593c'],
    },
    tuft: ['#9a8256', '#b39a6a', '#836c44'],
    snow: 0.78,
    weather: 'snow',
    wind: 0.55,
    burst: ['#957c58', '#8f5a3a', '#e6e5e4', '#42593c'],
    litter: {
      floor: [
        ['snow_drift_a', 0.05],
        ['snow_drift_b', 0.05],
        ['leaf_litter_a', 0.04],
        ['leaf_litter_c', 0.04],
        ['grass_tuft', 0.03],
      ],
      dirt: [
        ['snow_drift_a', 0.03],
        ['snow_drift_b', 0.03],
        ['leaf_litter_b', 0.03],
        ['grass_tuft', 0.03],
      ],
      grass: [
        ['grass_tuft', 0.07],
        ['snow_drift_b', 0.03],
      ],
      sand: [],
    },
    snowman: true,
  },
};
var SNOW = {
  color: '#dcdde2',
  shade: '#c6c9d8',
};
// The camera grade every look starts from: the Homestead evening the outpost keeps, untouched.
//   bloom: [intensity 0-0.1, threshold in linear HDR (0 lets everything glow a little; higher, only the bright)]
//   vignette: [intensity, inner, outer] and vignetteColor (what the corners fall to)
//   exposure and tint: before tone mapping (white balance)
//   after tone mapping, as a colour table: contrast (an S-curve around mid grey, 0 = none, 0.3 = strong),
//   saturation (1 = as is), shadows and highlights (rgb offsets that lean the darks and the lights towards a colour)
var GRADE = {
  bloom: [0.045, 0],
  vignette: [0.42, 0.42, 1.05],
  vignetteColor: [0, 0, 0],
  exposure: 1,
  tint: [1, 1, 1],
  contrast: 0,
  saturation: 1,
  shadows: [0, 0, 0],
  highlights: [0, 0, 0],
};
// The three lands of the first-person game. Each starts from the season it shares ground, leaves and litter with,
// and gets its own light: out there it is never the outpost's warm evening. Only the look changes here (sun, sky,
// fog colour, ambient, grade, snow and water tints; the fog range is ZONES[zone].fog in fps/config.js); the
// outpost keeps `autumn` as it is.
var land = (base, look) => ({
  ...SEASONS[base],
  fog: null,
  ...look,
  sun: { ...SEASONS[base].sun, ...look.sun },
  grade: { ...GRADE, ...look.grade },
});
// Late afternoon: a low amber sun rakes across the woods and leaves long blue-brown shadows; the far woods drown
// in a dusty amber haze, so whatever stands between you and it is a dark shape.
SEASONS.amber = land('autumn', {
  name: 'Amber Woods',
  // (a redder or stronger sun clips the orange leaves to salmon pink through the tone mapper)
  sun: { color: [1, 0.85, 0.62], intensity: 1.55, pitch: 30, yaw: 236, shadow: 0.88 },
  ambient: [0.3, 0.29, 0.37],
  sky: ['#4f6888', '#8f939a', '#d2a26c', '#c48d56', '#9a6a40', '#6c472c'],
  cloud: ['#f3d2a8', '#e8b47c', '#d99e6a', '#b87a4e'],
  grade: {
    bloom: [0.05, 0.6],
    vignette: [0.55, 0.34, 1.0],
    vignetteColor: [0.05, 0.04, 0.07],
    exposure: 1.02,
    // (white balance only takes blue out: less green turns the orange leaves red)
    tint: [1, 1, 0.96],
    contrast: 0.22,
    saturation: 0.92,
    shadows: [-0.01, 0, 0.035],
    highlights: [0.02, 0.015, -0.015],
  },
  // the woods' rare pools: brown-green under the trees, not the bright blue of the outpost
  waterTint: '#9a917a',
  wind: 1.4,
});
// Overcast green-grey: the sun is a smear behind cloud, shadows are soft, the fog sits low and close and the
// water is cold and dark.
SEASONS.greenmarsh = land('summer', {
  name: 'Greenmarsh',
  sun: { color: [0.82, 0.9, 0.86], intensity: 1.2, pitch: 62, yaw: 200, shadow: 0.45 },
  ambient: [0.38, 0.44, 0.42],
  sky: ['#5f6d6c', '#87938d', '#9ba896', '#8f9b88', '#6f7b69', '#4b5547'],
  cloud: ['#b9c2bb', '#a7b1a8', '#9aa59b', '#848f84'],
  grade: {
    bloom: [0.04, 0.5],
    vignette: [0.5, 0.36, 1.0],
    vignetteColor: [0.03, 0.05, 0.04],
    exposure: 1,
    tint: [0.96, 1, 0.98],
    contrast: 0.2,
    // (any greyer and the green crabs and the croc sink into the green-grey ground)
    saturation: 0.8,
    shadows: [-0.01, 0.012, 0.01],
    highlights: [0, 0.005, 0.005],
  },
  // Murky olive-brown water: the blue texture gives only its ripples (waterMurk), the tint the colour; the
  // grey-green sky and fog lie on it as a dull reflection (waterGlow, the fog colour), with still patches of scum.
  waterTint: '#6e5632',
  waterMurk: 1,
  waterGlow: '#9ba896',
  waterGlowI: 0.2,
  waterScum: 0.38,
  waterScumColor: '#8e9a46',
  weather: 'murk',
  wind: 0.25,
});
// Cold blue dusk: the sun is down to the treeline and the colour has gone out of the snow; the crystals are the
// brightest thing left and bloom teal.
SEASONS.shardfall = land('winter', {
  name: 'Shardfall',
  sun: { color: [0.66, 0.76, 1], intensity: 1.1, pitch: 17, yaw: 250, shadow: 0.72 },
  ambient: [0.27, 0.31, 0.46],
  sky: ['#1f283c', '#3b4a68', '#6a7b98', '#6f7b97', '#4a536e', '#2a2f44'],
  cloud: ['#7c88aa', '#6a7698', '#5d6888', '#4a5372'],
  grade: {
    bloom: [0.085, 0.45],
    vignette: [0.6, 0.3, 0.98],
    vignetteColor: [0.01, 0.03, 0.09],
    exposure: 1.06,
    tint: [0.94, 0.98, 1.05],
    contrast: 0.2,
    saturation: 0.94,
    shadows: [-0.01, 0.005, 0.04],
    highlights: [-0.01, 0.01, 0.02],
  },
  snowColor: '#b7bfd2',
  snowShade: '#949db7',
  weather: 'dusksnow',
  wind: 0.8,
});
var WEATHER_KINDS = {
  petals: {
    count: 40,
    colors: ['#e0aca0', '#f0d2c2', '#faefdf'],
    size: [0.2, 0.32],
    flat: true,
    fall: [0.5, 0.95],
    drift: 0.9,
    spin: 110,
    glow: 0.25,
  },
  motes: {
    count: 30,
    colors: ['#ffe9a0', '#ffd874', '#fff0c0'],
    size: [0.13, 0.2],
    flat: false,
    fall: [-0.12, 0.12],
    drift: 0.45,
    spin: 0,
    glow: 1.8,
    low: true,
  },
  // Greenmarsh: pale specks of marsh gas drifting low, barely lit; not fireflies.
  murk: {
    count: 34,
    colors: ['#b8c2a4', '#9fae94', '#c9cfb4'],
    size: [0.08, 0.14],
    flat: false,
    fall: [-0.08, 0.08],
    drift: 0.3,
    spin: 0,
    glow: 0.35,
    low: true,
  },
  leaves: {
    count: 40,
    colors: ['#d5761a', '#dfa126', '#b85c14', '#c8321c'],
    size: [0.3, 0.44],
    flat: true,
    fall: [0.8, 1.4],
    drift: 1.3,
    spin: 240,
    glow: 0.15,
  },
  snow: {
    count: 110,
    colors: ['#f6efe2', '#e6e4e6'],
    size: [0.14, 0.26],
    flat: false,
    fall: [1, 1.9],
    drift: 0.5,
    spin: 0,
    glow: 0.45,
  },
  // Shardfall at dusk: small white and pale-blue flakes, see-through, a little lit from within so the dusk does
  // not turn them into grey dust (more glow, or bigger, and they read as stars).
  dusksnow: {
    count: 140,
    colors: ['#f4f7ff', '#d6e2fa'],
    alpha: [0.55, 0.85],
    size: [0.045, 0.1],
    flat: false,
    fall: [1.1, 2],
    drift: 0.6,
    spin: 0,
    glow: 0.5,
  },
};
export { SNOW, GRADE, WEATHER_KINDS, DEFAULT_SEASON, SEASONS };
