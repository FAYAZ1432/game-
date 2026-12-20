// Renderer, scene, image-based lighting (indoor gallery PMREM + procedural night PMREM), ACES filmic
// tone mapping, soft PCF shadows, optional bloom + film grain, smooth indoor/outdoor atmosphere
// transitions, live quality switching and an adaptive pixel ratio (capped at min(devicePixelRatio, 2)).
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { QUALITY, PLAYER, ATMOS } from './config.js';
import { buildNightEnv, buildGalleryEnv } from './atmos.js';
import * as M from './materials.js';
import { patchAmbient, suspendZones, resumeZones } from './ambient.js';

// Dark zones (world-space ambient occlusion) are patched into the lit shaders before anything compiles.
patchAmbient();

// CCTV night-vision blit (high quality only): the gallery is rendered through a section camera into a
// small linear HDR target with the same program variants as the composer's, then exposed, ACES-filmic
// tone mapped and sRGB encoded into the picture-in-picture box. No main-scene program is ever compiled
// for a second output format.
const IRBlitShader = {
  uniforms: { tMap: { value: null }, uExp: { value: 1.9 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `uniform sampler2D tMap; uniform float uExp; varying vec2 vUv;
    vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
    void main(){
      vec3 c = aces(texture2D(tMap, vUv).rgb * uExp * 0.6);
      gl_FragColor = vec4(pow(c, vec3(1.0 / 2.2)), 1.0);
    }`,
};

// Texture slots uploaded ahead of time by prewarm() (one texture per frame).
const onTexDispose = (e) => { e.target.userData.dead = true; };
const TEX_KEYS = ['map', 'emissiveMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'alphaMap', 'bumpMap', 'sheenColorMap', 'clearcoatNormalMap'];

// Camera finish, applied after tone mapping (display space): lens chromatic aberration toward the
// edges, a filmic grade (cool shadows, warm highlights, gentle S-curve), animated grain and vignette.
const GrainShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uAmount: { value: 0.03 }, uVignette: { value: 0.28 }, uCA: { value: 0.006 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uAmount, uVignette, uCA; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec2 q = vUv - 0.5;
      float r2 = dot(q, q);
      vec2 off = q * r2 * uCA * 4.0;
      vec4 base = texture2D(tDiffuse, vUv);
      vec3 c = vec3(texture2D(tDiffuse, vUv + off).r, base.g, texture2D(tDiffuse, vUv - off).b);
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c += vec3(-0.012, 0.003, 0.016) * (1.0 - smoothstep(0.0, 0.42, l)) + vec3(0.018, 0.006, -0.016) * smoothstep(0.5, 1.0, l);
      c = mix(c, c * c * (3.0 - 2.0 * c), 0.16);
      c = mix(vec3(l), c, 1.06);
      float n = h(vUv * vec2(1931.0, 1171.0) + fract(uTime * 7.31)) - 0.5;
      c += n * uAmount * (1.0 - l * 0.7);
      c *= 1.0 - r2 * uVignette * 2.0;
      gl_FragColor = vec4(c, base.a);
    }`,
};

export class Engine {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = ATMOS.EXPOSURE_IN;
    this.renderer.shadowMap.enabled = true;
    // r187 removed PCFSoftShadowMap (it now warns and falls back). PCFShadowMap *is* the soft filter:
    // a Vogel-disk PCF whose blur follows each light's shadow.radius (set per light).
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x020304);
    this.scene.fog = new THREE.FogExp2(ATMOS.FOG_IN, ATMOS.DENSITY_IN);

    // Image-based lighting (PMREMGenerator): a dim replica of the gallery hall indoors, a procedural
    // night city outdoors. Both are 256 px PMREM cube-UV textures => swapping them is a uniform
    // change, not a recompile.
    this.envIndoor = buildGalleryEnv(this.renderer);
    this.envNight = buildNightEnv(this.renderer);
    this.scene.environment = this.envIndoor;

    this.camera = new THREE.PerspectiveCamera(PLAYER.FOV, window.innerWidth / window.innerHeight, 0.05, 160);
    this.camera.layers.enable(1); // layer 1: the monster (kept out of the moon's cached shadow map)
    this.scene.add(this.camera);

    // Atmosphere transition targets.
    this.outdoor = false;
    this.fogTarget = new THREE.Color(ATMOS.FOG_IN);
    this.densityTarget = ATMOS.DENSITY_IN;
    this.exposureTarget = ATMOS.EXPOSURE_IN;
    this.brightness = 1;      // player setting (السطوع): scales the exposure, keeps the dark/light contrast
    this.envTarget = 0.25;

    this.composer = null;
    this.overlay = null;      // first-person hands: { scene, camera, pass }
    this.pip = null;          // CCTV picture-in-picture: { scene, camera, rect: {x, y, w, h} (CSS px), active, ir }
    this._irRT = null;        // night-vision target + blit (created on first use)
    this.quality = null;
    this._warmQ = [];         // textures waiting to be uploaded (prewarm)
    this.dpr = 1;
    this._low = 0; this._high = 0;
    window.addEventListener('resize', () => this.resize());
  }

  get dprCap() { return Math.min(window.devicePixelRatio || 1, 2, this.quality?.pixelRatio ?? 2); }

  setQuality(name) {
    const q = QUALITY[name] || QUALITY.medium;
    const shadowChange = !this.quality || this.quality.shadows !== q.shadows;
    this.qualityName = name;
    this.quality = q;
    this.dpr = this.dprCap;
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.shadowMap.enabled = q.shadows;
    this.envTarget = this.outdoor ? q.envOut : q.envIntensity;
    this.scene.environmentIntensity = this.envTarget;
    if (shadowChange) {
      M.forEachMaterial((m) => { m.needsUpdate = true; });
      this.scene.traverse((o) => { if (o.material) [].concat(o.material).forEach((m) => { m.needsUpdate = true; }); });
    }
    if (q.bloom && !this.composer) this._buildComposer();
    if (this.grain) this.grain.enabled = !!q.grain;
    this.resize();
    this.onQuality?.(q);
  }

  _buildComposer() {
    const size = new THREE.Vector2(window.innerWidth, window.innerHeight);
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    if (this.overlay) this._overlayPass();
    this.bloom = new UnrealBloomPass(size, 0.55, 0.45, 0.82);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.grain = new ShaderPass(GrainShader);
    this.grain.enabled = !!this.quality?.grain;
    this.composer.addPass(this.grain);
  }

  // Overlay scene (first-person hands) drawn after the world with a cleared depth buffer.
  setOverlay(scene, camera) {
    this.overlay = { scene, camera, pass: null };
    if (this.composer) this._overlayPass();
  }
  _overlayPass() {
    const p = new RenderPass(this.overlay.scene, this.overlay.camera);
    p.clear = false; p.clearDepth = true;
    this.overlay.pass = p;
    this.composer.insertPass(p, 1);
  }

  // Indoor (gallery) <-> outdoor (night street) atmosphere. Fog, exposure and env intensity glide.
  setOutdoor(on, instant = false) {
    this.outdoor = on;
    this.scene.environment = on ? this.envNight : this.envIndoor;
    this.fogTarget.setHex(on ? ATMOS.FOG_OUT : ATMOS.FOG_IN);
    this.densityTarget = on ? ATMOS.DENSITY_OUT : ATMOS.DENSITY_IN;
    this.exposureTarget = on ? ATMOS.EXPOSURE_OUT : ATMOS.EXPOSURE_IN;
    this.envTarget = on ? this.quality.envOut : this.quality.envIntensity;
    if (instant) {
      this.scene.fog.color.copy(this.fogTarget);
      this.scene.fog.density = this.densityTarget;
      this.renderer.toneMappingExposure = this.exposureTarget * this.brightness;
      this.scene.environmentIntensity = this.envTarget;
    }
  }

  update(dt, t) {
    const k = 1 - Math.exp(-dt * 1.6);
    const f = this.scene.fog;
    f.color.lerp(this.fogTarget, k);
    f.density += (this.densityTarget - f.density) * k;
    this.renderer.toneMappingExposure += (this.exposureTarget * this.brightness - this.renderer.toneMappingExposure) * k;
    this.scene.environmentIntensity += (this.envTarget - this.scene.environmentIntensity) * k;
    if (this.grain) this.grain.uniforms.uTime.value = t;
  }

  // Called once per second with the measured frame rate: trades resolution for smoothness and
  // climbs back when there is headroom (hysteresis avoids oscillating).
  adapt(fps) {
    const cap = this.dprCap;
    if (fps < 42 && this.dpr > 1) {
      this._high = 0;
      if (++this._low >= 2) { this._low = 0; this.dpr = Math.max(1, +(this.dpr - 0.25).toFixed(2)); this._applyDpr(); }
    } else if (fps > 57 && this.dpr < cap) {
      this._low = 0;
      if (++this._high >= 6) { this._high = 0; this.dpr = Math.min(cap, +(this.dpr + 0.25).toFixed(2)); this._applyDpr(); }
    } else { this._low = 0; this._high = 0; }
  }

  _applyDpr() { this.renderer.setPixelRatio(this.dpr); this.resize(); }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.overlay) { this.overlay.camera.aspect = w / h; this.overlay.camera.updateProjectionMatrix(); }
    this.renderer.setSize(w, h);
    if (this.composer) {
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(w, h);
    }
  }

  setPip(pip) { this.pip = pip; }

  // Freshly built object (the next section, the arena, the street outside): its shader programs are
  // compiled in the background (KHR_parallel_shader_compile through compileAsync) and its textures are
  // uploaded one per frame, so nothing compiles or uploads on the frame its door opens or the monster
  // bursts in. With bloom on, programs are prepared for the composer's half-float target (the current render
  // target only matters for the synchronous part of compileAsync, so it is restored right away).
  // now = true: everything at once (used behind a full-screen panel, where a hitch cannot be seen).
  prewarm(object, now = false) {
    if (!object) return Promise.resolve();
    const r = this.renderer, rt = r.getRenderTarget();
    let p = null;
    try {
      if (this.quality?.bloom && this.composer) r.setRenderTarget(this.composer.readBuffer);
      p = r.compileAsync(object, this.camera, this.scene);
    } catch (e) { p = null; }
    r.setRenderTarget(rt);
    const tex = new Set();
    object.traverse((o) => {
      if (!o.material) return;
      for (const m of [].concat(o.material)) {
        for (const k of TEX_KEYS) { const t = m[k]; if (t && t.isTexture && !t.userData.warm) tex.add(t); }
      }
    });
    tex.forEach((t) => { if (!t.userData.watch) { t.userData.watch = true; t.addEventListener('dispose', onTexDispose); } });
    if (now) tex.forEach((t) => this._upload(t));
    else this._warmQ.push(...tex);
    return p ? p.catch(() => {}) : Promise.resolve();
  }
  _upload(t) {
    if (t.userData.warm || t.userData.dead) return;
    t.userData.warm = true;
    try { this.renderer.initTexture(t); } catch (e) { /* disposed meanwhile */ }
  }

  render() {
    if (this._warmQ.length) this._upload(this._warmQ.shift());
    const ov = this.overlay, show = ov && ov.scene.visible;
    if (this.quality?.bloom && this.composer) {
      if (ov?.pass) ov.pass.enabled = !!show;
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
      if (show) {
        const r = this.renderer;
        r.autoClear = false;
        r.clearDepth();
        r.render(ov.scene, ov.camera);
        r.autoClear = true;
      }
    }
    if (this.pip?.active && this.pip.rect) this._renderPip();
  }

  // The CCTV feed: drawn straight onto the canvas inside a scissor box under its DOM frame
  // (same context and shader cache as the game; the clear is confined to the box).
  // ir: the gallery itself through one of the section's cameras, in night vision: the dark zones are
  // lifted and the exposure pushed for this one render; the shadow maps of the main render are reused.
  _renderPip() {
    const r = this.renderer, { scene, camera, rect, ir } = this.pip, H = window.innerHeight;
    const y = H - rect.y - rect.h;
    const box = () => { r.setScissorTest(true); r.setScissor(rect.x, y, rect.w, rect.h); r.setViewport(rect.x, y, rect.w, rect.h); };
    if (ir) {
      const autoShadows = r.shadowMap.autoUpdate, exposure = r.toneMappingExposure;
      r.shadowMap.autoUpdate = false;
      suspendZones();
      if (this.quality?.bloom && this.composer) {
        const rt = this._pipTarget(rect);
        r.setRenderTarget(rt);
        r.render(scene, camera);
        r.setRenderTarget(null);
        this._blit.mat.uniforms.uExp.value = exposure * 2.4;
        box();
        r.render(this._blit.scene, this._blit.camera);
      } else {
        r.toneMappingExposure = exposure * 2.4;
        r.setRenderTarget(null);
        box();
        r.render(scene, camera);
        r.toneMappingExposure = exposure;
      }
      resumeZones();
      r.shadowMap.autoUpdate = autoShadows;
    } else {
      r.setRenderTarget(null);
      box();
      r.render(scene, camera);
    }
    r.setScissorTest(false);
    r.setViewport(0, 0, window.innerWidth, H);
  }
  _pipTarget(rect) {
    const w = Math.max(16, Math.round(rect.w * this.dpr)), h = Math.max(16, Math.round(rect.h * this.dpr));
    if (!this._irRT) {
      this._irRT = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType });
      const mat = new THREE.ShaderMaterial({ ...IRBlitShader, uniforms: THREE.UniformsUtils.clone(IRBlitShader.uniforms), depthTest: false, depthWrite: false, toneMapped: false });
      mat.uniforms.tMap.value = this._irRT.texture;
      const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
      quad.frustumCulled = false;
      const s = new THREE.Scene();
      s.add(quad);
      this._blit = { scene: s, camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), mat };
    } else if (this._irRT.width !== w || this._irRT.height !== h) this._irRT.setSize(w, h);
    return this._irRT;
  }
}
