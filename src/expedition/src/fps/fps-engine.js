import { pc, EngineBase, ent, walkTree } from '../world/engine.js';
import { VIEW } from './config.js';
var GRADE_LEN = 20;
var LUT_N = 16;
var LUT_W = LUT_N * LUT_N;
var clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
var lumaOf = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
// The display-space part of a grade (g as in FpsEngine.setGrade) written into an RGBA8 colour table: saturation
// around luma, the darks and the lights leaned towards their colours, then an S-curve on brightness alone for
// contrast (black and white stay put; per channel it would push orange leaves to salmon). A neutral grade writes
// the identity.
function fillGradeLut(out, g) {
  const contrast = g[12],
    sat = g[13],
    c = [0, 0, 0],
    v = [0, 0, 0];
  for (let b = 0; b < LUT_N; b++) {
    for (let gr = 0; gr < LUT_N; gr++) {
      for (let r = 0; r < LUT_N; r++) {
        c[0] = r / (LUT_N - 1);
        c[1] = gr / (LUT_N - 1);
        c[2] = b / (LUT_N - 1);
        const luma = lumaOf(c),
          dark = (1 - luma) * (1 - luma),
          light = luma * luma,
          i = (gr * LUT_W + b * LUT_N + r) * 4;
        for (let k = 0; k < 3; k++) {
          v[k] = clamp(luma + (c[k] - luma) * sat + g[14 + k] * dark + g[17 + k] * light, 0, 1);
        }
        const l = lumaOf(v),
          lift = contrast * (l * l * (3 - 2 * l) - l);
        for (let k = 0; k < 3; k++) {
          out[i + k] = Math.round(clamp(v[k] + lift, 0, 1) * 255);
        }
        out[i + 3] = 255;
      }
    }
  }
  return out;
}
class FpsEngine extends EngineBase {
  constructor(canvas) {
    super(canvas);
    const sunLight = this.sun.light;
    // Two cascades over 50 m: a third cascade drew most casters once more, and the shadow passes
    // were 60-85% of all draw calls (beasts' shadows are budgeted in mobs.js _shadowLod).
    sunLight.shadowDistance = 50;
    sunLight.numCascades = 2;
    sunLight.cascadeDistribution = 0.6;
    sunLight.shadowResolution = 2048;
    sunLight.shadowBias = 0.18;
    sunLight.normalOffsetBias = 0.05;
    this.app.graphicsDevice.maxPixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
    this.frameFns = /* @__PURE__ */ new Set();
    this.app.on('update', (dt) => {
      for (const fn of this.frameFns) {
        fn(Math.min(dt, 0.1));
      }
    });
    this.slow = 1;
  }
  onFrame(fn) {
    this.frameFns.add(fn);
    return () => this.frameFns.delete(fn);
  }
  _setupCamera() {
    const app = this.app,
      worldLayer = app.scene.layers.getLayerByName('World'),
      viewLayer = new pc.Layer({
        name: 'Viewmodel',
        clearDepthBuffer: true,
      }),
      layers = app.scene.layers,
      uiLayer = layers.getLayerByName('UI'),
      immediateLayer = layers.getLayerByName('Immediate'),
      insertAt = layers.getTransparentIndex(immediateLayer || uiLayer);
    layers.insertOpaque(viewLayer, insertAt >= 0 ? insertAt : layers.layerList.length);
    layers.insertTransparent(viewLayer, insertAt >= 0 ? insertAt + 1 : layers.layerList.length);
    this.viewLayer = viewLayer;
    this.worldLayer = worldLayer;
    const camera = ent('camera');
    camera.addComponent('camera', {
      fov: VIEW.fov,
      nearClip: 0.06,
      farClip: 1300,
      clearColor: new pc.Color(0.93, 0.8, 0.62),
    });
    camera.camera.layers = [...camera.camera.layers, viewLayer.id];
    camera.camera.gammaCorrection = pc.GAMMA_SRGB;
    camera.camera.toneMapping = pc.TONEMAP_NEUTRAL;
    app.root.addChild(camera);
    this.camera = camera;
    this.sun.light.layers = [...this.sun.light.layers, viewLayer.id];
    // A fill on the gun and hands only (view layer), from above and in front: it gives back the light a land's
    // look takes away, so the grade darkens the world and not the weapon (setViewFill; off at the outpost).
    const viewFill = ent('viewfill');
    viewFill.addComponent('light', {
      type: 'directional',
      color: new pc.Color(1, 0.95, 0.88),
      intensity: 0,
      castShadows: false,
      layers: [viewLayer.id],
    });
    viewFill.setLocalEulerAngles(55, -20, 0);
    camera.addChild(viewFill);
    this.viewFill = viewFill;
    this.rig = {
      cur: new pc.Vec3(),
      target: new pc.Vec3(),
      origin: new pc.Vec3(),
      curDist: 16,
      dist: 16,
      curYaw: 0,
      yaw: 0,
      curPitch: 0,
      pitch: 0,
      shake: 0,
      locked: true,
      bounds: 1e6,
      minDist: 1,
      maxDist: 100,
    };
    // The level sets fogNear/fogFar from ZONES[zone].fog; a look with a fog range of its own (the outpost's
    // evening, which the level builds with the woods' fog) overrides it through lookFog.
    this.fogNear = 34;
    this.fogFar = 210;
    this.lookFog = null;
  }
  _updateCamera() {
    const camPos = this.camera.getPosition();
    this.rig.cur.set(camPos.x, Math.max(0, camPos.y - VIEW.eye), camPos.z);
    this.sky.setPosition(camPos.x, 0, camPos.z);
    const fog = this.app.scene.fog,
      look = this.lookFog;
    fog.start = look ? look[0] : this.fogNear;
    fog.end = look ? look[1] : this.fogFar;
  }
  _setupInput() {
    this.input = {
      onTap: null,
      hover: {
        x: 0,
        y: 0,
      },
    };
  }
  shake(amount = 0.5) {
    this.rig.shake = Math.max(this.rig.shake, amount);
  }
  postFx() {
    try {
      if (!pc.CameraFrame) {
        return false;
      }
      const frame = new pc.CameraFrame(this.app, this.camera.camera);
      frame.rendering.samples = 4;
      frame.rendering.toneMapping = pc.TONEMAP_NEUTRAL;
      frame.rendering.sharpness = 0.25;
      if (frame.bloom) {
        if ('blurLevel' in frame.bloom) {
          frame.bloom.blurLevel = 7;
        }
        if ('enabled' in frame.bloom) {
          frame.bloom.enabled = true;
        }
      }
      if (frame.vignette) {
        frame.vignette.curvature = 0.6;
        if ('enabled' in frame.vignette) {
          frame.vignette.enabled = true;
        }
      }
      // Grading and the colour table stay on in every land (the outpost's are neutral), so a change of land never
      // recompiles the composite shader.
      if (frame.grading) {
        frame.grading.enabled = true;
      }
      if (frame.colorLUT) {
        frame.colorLUT.texture = this._lut();
        frame.colorLUT.intensity = 1;
      }
      this.frame = frame;
      this._applyGrade();
      return true;
    } catch (err) {
      console.warn('[fps] no post effects', err);
      this.frame = null;
      return false;
    }
  }
  // The land's camera grade, flat as the season controller blends it (data/seasons.js GRADE explains each):
  //   0-1 bloom intensity, threshold; 2-4 vignette intensity, inner, outer; 5-7 vignette colour;
  //   8 exposure; 9-11 tint; 12 contrast; 13 saturation; 14-16 shadows; 17-19 highlights.
  // Kept when post effects are off and applied when they come on.
  setGrade(g) {
    const cur = this.grade || (this.grade = new Float32Array(GRADE_LEN).fill(NaN));
    let same = true;
    for (let i = 0; i < GRADE_LEN; i++) {
      same = same && Math.abs(cur[i] - g[i]) < 1e-4;
      cur[i] = g[i];
    }
    if (!same) {
      this._applyGrade();
    }
  }
  _applyGrade() {
    const frame = this.frame,
      g = this.grade;
    if (!frame || !g) {
      return;
    }
    if (frame.bloom) {
      frame.bloom.intensity = g[0];
      if ('threshold' in frame.bloom) {
        frame.bloom.threshold = g[1];
      }
    }
    if (frame.vignette) {
      frame.vignette.intensity = g[2];
      frame.vignette.inner = g[3];
      frame.vignette.outer = g[4];
      if (frame.vignette.color) {
        frame.vignette.color.set(g[5], g[6], g[7]);
      }
    }
    const grading = frame.grading;
    if (grading) {
      grading.brightness = g[8];
      grading.tint.set(g[9], g[10], g[11]);
    }
    if (frame.colorLUT && this._lutTex) {
      const px = this._lutTex.lock();
      fillGradeLut(px, g);
      this._lutTex.unlock();
    }
    frame.update();
  }
  // One 16x16x16 colour table (a 256x16 strip, Unreal layout), refilled in place when the land changes.
  _lut() {
    if (!this._lutTex) {
      this._lutTex = new pc.Texture(this.app.graphicsDevice, {
        name: 'gradeLut',
        width: LUT_W,
        height: LUT_N,
        format: pc.PIXELFORMAT_SRGBA8,
        mipmaps: false,
        minFilter: pc.FILTER_LINEAR,
        magFilter: pc.FILTER_LINEAR,
        addressU: pc.ADDRESS_CLAMP_TO_EDGE,
        addressV: pc.ADDRESS_CLAMP_TO_EDGE,
      });
    }
    return this._lutTex;
  }
  // How strong the view fill is and its colour (rgb 0-1), set by the season controller from the land's light.
  setViewFill(intensity, color) {
    const light = this.viewFill && this.viewFill.light;
    if (!light) {
      return;
    }
    light.intensity = intensity;
    if (color) {
      light.color = (this._fillCol || (this._fillCol = new pc.Color())).set(color[0], color[1], color[2]);
    }
  }
  // Moves a model onto the view layer. Its mesh instances are flagged (uViewModel = 1, the world's materials say 0),
  // so the shaders it shares with the world can tell the gun and hands apart (no snow settles on them).
  toViewLayer(root) {
    walkTree(root, (node) => {
      if (node.render) {
        node.render.layers = [this.viewLayer.id];
        node.render.castShadows = false;
        node.render.receiveShadows = false;
        for (const mi of node.render.meshInstances || []) {
          mi.setParameter('uViewModel', 1);
        }
      }
    });
  }
}
export { FpsEngine, fillGradeLut, GRADE_LEN };
