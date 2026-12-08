import { pc, EngineBase, ent, walkTree } from '../world/engine.js';
import { VIEW } from './config.js';
class FpsEngine extends EngineBase {
  constructor(canvas) {
    super(canvas);
    const sunLight = this.sun.light;
    sunLight.shadowDistance = 62;
    sunLight.numCascades = 3;
    sunLight.cascadeDistribution = 0.55;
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
    this.fogNear = 34;
    this.fogFar = 210;
  }
  _updateCamera() {
    const camPos = this.camera.getPosition();
    this.rig.cur.set(camPos.x, Math.max(0, camPos.y - VIEW.eye), camPos.z);
    this.sky.setPosition(camPos.x, 0, camPos.z);
    const fog = this.app.scene.fog;
    fog.start = this.fogNear;
    fog.end = this.fogFar;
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
        frame.bloom.intensity = 0.045;
        if ('blurLevel' in frame.bloom) {
          frame.bloom.blurLevel = 7;
        }
        if ('enabled' in frame.bloom) {
          frame.bloom.enabled = true;
        }
      }
      if (frame.vignette) {
        frame.vignette.intensity = 0.42;
        frame.vignette.inner = 0.42;
        frame.vignette.outer = 1.05;
        frame.vignette.curvature = 0.6;
        if ('enabled' in frame.vignette) {
          frame.vignette.enabled = true;
        }
      }
      frame.update();
      this.frame = frame;
      return true;
    } catch (err) {
      console.warn('[fps] no post effects', err);
      this.frame = null;
      return false;
    }
  }
  toViewLayer(root) {
    walkTree(root, (node) => {
      if (node.render) {
        node.render.layers = [this.viewLayer.id];
        node.render.castShadows = false;
        node.render.receiveShadows = false;
      }
    });
  }
}
export { FpsEngine };
