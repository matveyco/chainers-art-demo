var el = typeof document < 'u' ? document.documentElement : null;
var V = el && el.dataset.assetsVersion ? '?v=' + el.dataset.assetsVersion : '';
var AUDIO = (el && el.dataset.audioDir) || 'assets/sfx/';
var asset = (path) => `assets/${path}${V}`;
var iconUrl = (name) => `assets/icons/${name}.png${V}`;
var audioUrl = (name) => `${AUDIO}${name}.mp3${V}`;
export { asset, audioUrl, iconUrl };
