// Atmosphere layer (all procedural, no image assets):
//  - Night sky dome: zenith/horizon gradient, sodium city glow, two-octave fBm clouds drifting with
//    the wind and silvered around the moon, stable twinkling stars, HDR moon disc (feeds bloom).
//    The horizon melts into the scene's FogExp2 colour so distant streets dissolve seamlessly.
//  - Volumetric light shafts that follow the spotlight pool indoors (additive cones, no extra lights).
//  - Light-reactive dust motes wrapped around the camera: they only glow where a spotlight or the
//    hand-held flashlight passes through them (8 cone tests per mote in the vertex shader).
//  - Two pre-filtered (PMREM) environments: a dim replica of the gallery hall for reflections indoors
//    and a night city outdoors.
import * as THREE from 'three';
import { ATMOS, ROOM, PLAYER } from './config.js';
import * as M from './materials.js';

const SKY_VS = /* glsl */`
  varying vec3 vDir;
  void main() {
    vDir = position;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_Position.z = gl_Position.w; // pinned to the far plane: never occludes geometry
  }`;
const SKY_FS = /* glsl */`
  uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uGlow;
  uniform vec3 uMoonDir; uniform vec3 uMoonCol;
  uniform float uTime; uniform float uCover;
  uniform vec3 fogColor;
  varying vec3 vDir;
  float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float h31(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
  float vn(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 6; i++) { v += a * vn(p); p = r * p * 2.03 + 3.1; a *= 0.5; }
    return v;
  }
  void main() {
    vec3 d = normalize(vDir);
    float h = d.y, hp = max(h, 0.0);
    vec3 col = mix(uHorizon, uZenith, pow(smoothstep(-0.05, 0.65, h), 0.75));
    col += uGlow * (exp(-hp * 7.0) * 0.85 + exp(-hp * 2.2) * 0.12);          // light pollution
    float md = max(dot(d, uMoonDir), 0.0);
    float disc = smoothstep(0.99955, 0.99972, md);
    float maria = 0.82 + 0.18 * vn(d.xy * 700.0 + d.z * 300.0);
    float halo = pow(md, 900.0) * 1.2 + pow(md, 64.0) * 0.16 + pow(md, 8.0) * 0.045;
    vec3 sp = d * 260.0; vec3 ci = floor(sp); vec3 cf = fract(sp) - 0.5;
    float sr = h31(ci);
    float star = sr > 0.9925 ? smoothstep(0.34, 0.0, length(cf)) * (0.55 + 0.45 * sin(uTime * (1.5 + sr * 7.0) + sr * 80.0)) * (sr - 0.9925) * 120.0 : 0.0;
    star *= smoothstep(0.05, 0.3, h);
    // Cloud deck projected on a curved layer, two octaves moving at different speeds.
    vec2 cuv = d.xz / (hp + 0.2);
    vec2 wind = vec2(uTime * 0.0065, uTime * 0.0024);
    float c1 = fbm(cuv * 1.1 + wind);
    float c2 = fbm(cuv * 2.7 - wind * 1.8 + 5.0);
    float dens = smoothstep(1.0 - uCover - 0.08, 1.0 - uCover + 0.34, c1 * 0.78 + c2 * 0.32) * smoothstep(-0.02, 0.12, h);
    float edge = smoothstep(0.8, 0.2, dens);
    vec3 cloud = mix(vec3(0.016, 0.018, 0.024), vec3(0.045, 0.047, 0.055), c2);
    cloud += uGlow * 0.6 * exp(-hp * 3.0);                                     // underside lit by the city
    cloud += uMoonCol * (pow(md, 28.0) * 0.55 + pow(md, 6.0) * 0.05) * (0.35 + edge * 1.8); // silver lining
    vec3 sky = col + uMoonCol * halo + vec3(star) * vec3(0.85, 0.9, 1.0) + uMoonCol * disc * maria * 2.4;
    col = mix(sky, cloud, dens * 0.93);
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    // Same space and order as three's fog_fragment, so the horizon equals the fogged geometry.
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, 1.0 - smoothstep(-0.01, 0.2, h));
  }`;

const DUST_VS = /* glsl */`
  uniform vec3 uCam; uniform vec3 uBox; uniform float uTime; uniform float uSize; uniform float uGain;
  uniform vec3 uLPos[8]; uniform vec3 uLDir[8]; uniform vec4 uLPar[8]; uniform vec3 uLCol[8];
  uniform float fogDensity;
  varying vec3 vCol;
  void main() {
    vec3 s = position;                                   // per-mote random seed in [0,1)^3
    vec3 drift = vec3(sin(uTime * 0.11 + s.y * 37.0) * 0.35,
                      sin(uTime * 0.07 + s.x * 23.0) * 0.25 - uTime * 0.018,
                      cos(uTime * 0.09 + s.z * 29.0) * 0.35);
    vec3 lo = uCam - uBox * 0.5;
    vec3 wp = lo + mod(s * uBox + drift - lo, uBox);      // wraps around the camera
    vec3 L = vec3(0.0);
    for (int i = 0; i < 8; i++) {
      vec3 tl = wp - uLPos[i];
      float dist = length(tl);
      float cone = smoothstep(uLPar[i].x, uLPar[i].y, dot(tl / max(dist, 1e-3), uLDir[i]));
      float att = uLPar[i].z / (1.0 + dist * dist) * (1.0 - smoothstep(uLPar[i].w * 0.7, uLPar[i].w, dist));
      L += uLCol[i] * cone * att;
    }
    vec4 mv = modelViewMatrix * vec4(wp, 1.0);
    float depth = max(-mv.z, 0.01);
    float fog = exp(-fogDensity * fogDensity * depth * depth);
    float tw = 0.55 + 0.45 * sin(uTime * (1.0 + s.x * 3.0) + s.z * 40.0); // glints as motes tumble
    vCol = L * uGain * tw * fog * smoothstep(0.2, 0.7, depth);
    gl_PointSize = clamp(uSize * (0.45 + s.y * 0.9) / depth, 1.0, 24.0);
    gl_Position = projectionMatrix * mv;
  }`;
const DUST_FS = /* glsl */`
  varying vec3 vCol;
  void main() {
    float a = smoothstep(0.5, 0.06, length(gl_PointCoord - 0.5));
    gl_FragColor = vec4(vCol * a, 1.0);
  }`;

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _q = new THREE.Quaternion();
const DOWN = new THREE.Vector3(0, -1, 0);

export class Atmos {
  constructor(engine, gallery, player) {
    this.engine = engine; this.gallery = gallery; this.player = player;
    this.outdoor = false;
    const scene = engine.scene;
    // ---- sky ----
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
        uZenith: { value: new THREE.Color(ATMOS.SKY_ZENITH) },
        uHorizon: { value: new THREE.Color(ATMOS.SKY_HORIZON) },
        uGlow: { value: new THREE.Color(ATMOS.SKY_GLOW) },
        uMoonDir: { value: new THREE.Vector3(...ATMOS.MOON_DIR).normalize() },
        uMoonCol: { value: new THREE.Color(0.75, 0.82, 1.0) },
        uTime: { value: 0 }, uCover: { value: ATMOS.CLOUD_COVER },
      }]),
      vertexShader: SKY_VS, fragmentShader: SKY_FS,
      side: THREE.BackSide, depthWrite: false, fog: true,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(120, 48, 24), this.skyMat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.sky.visible = false;
    scene.add(this.sky);
    // ---- dynamic shafts (one per pooled spotlight) ----
    const coneGeo = new THREE.ConeGeometry(1, 1, 28, 1, true).translate(0, -0.5, 0);
    this.shafts = gallery.spots.map(() => {
      const m = new THREE.Mesh(coneGeo, M.shaft(false).clone());
      m.frustumCulled = false; m.visible = false; m.renderOrder = 5;
      scene.add(m);
      return m;
    });
    // ---- dust motes ----
    this.dust = null;
    this.dustCount = 0;
    this.lights = Array.from({ length: 8 }, () => ({ p: new THREE.Vector3(), d: new THREE.Vector3(0, -1, 0), par: new THREE.Vector4(2, 2, 0, 1), c: new THREE.Color() }));
    this.useShafts = true;
  }

  applyQuality(q) {
    this.useShafts = q.shafts;
    if (this.dustCount === q.dust) return;
    if (this.dust) { this.dust.geometry.dispose(); this.dust.material.dispose(); this.dust.removeFromParent(); this.dust = null; }
    this.dustCount = q.dust;
    if (!q.dust) return;
    const pos = new Float32Array(q.dust * 3);
    for (let i = 0; i < pos.length; i++) pos[i] = Math.random();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const L = this.lights;
    const mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
        uCam: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(...ATMOS.DUST_BOX) },
        uTime: { value: 0 }, uSize: { value: 8 }, uGain: { value: ATMOS.DUST_GAIN },
        uLPos: { value: L.map((l) => l.p) }, uLDir: { value: L.map((l) => l.d) },
        uLPar: { value: L.map((l) => l.par) }, uLCol: { value: L.map((l) => l.c) },
      }]),
      vertexShader: DUST_VS, fragmentShader: DUST_FS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true,
    });
    // UniformsUtils.merge clones values: re-bind the live light arrays so per-frame writes reach the GPU.
    mat.uniforms.uLPos.value = L.map((l) => l.p); mat.uniforms.uLDir.value = L.map((l) => l.d);
    mat.uniforms.uLPar.value = L.map((l) => l.par); mat.uniforms.uLCol.value = L.map((l) => l.c);
    this.dust = new THREE.Points(g, mat);
    this.dust.frustumCulled = false;
    this.dust.renderOrder = 6;
    this.engine.scene.add(this.dust);
  }

  setOutdoor(on) { this.outdoor = on; this.sky.visible = on; }

  _packLight(i, light, worldPos, worldTarget) {
    const L = this.lights[i];
    L.p.copy(worldPos);
    L.d.subVectors(worldTarget, worldPos).normalize();
    const outer = Math.cos(light.angle), inner = Math.cos(light.angle * (1 - light.penumbra * 0.85));
    L.par.set(outer, Math.max(inner, outer + 1e-3), light.visible ? light.intensity : 0, light.distance || 30);
    L.c.copy(light.color);
  }

  update(dt, t) {
    const cam = this.engine.camera;
    this.skyMat.uniforms.uTime.value = t;
    if (this.sky.visible) this.sky.position.copy(cam.position);
    const spots = this.gallery.spots;
    // Shafts: indoors only (outdoors the town draws static instanced cones for every lamp).
    const showShafts = this.useShafts && !this.outdoor;
    spots.forEach((s, i) => {
      const m = this.shafts[i];
      if (!showShafts || s.intensity <= 0.01) { m.visible = false; return; }
      _a.subVectors(s.target.position, s.position).normalize();
      const len = _a.y < -0.05 ? Math.min(14, s.position.y / -_a.y) : 8;
      const rad = Math.tan(s.angle * 0.82) * len;
      m.visible = true;
      m.position.copy(s.position);
      m.quaternion.copy(_q.setFromUnitVectors(DOWN, _a));
      m.scale.set(rad, len, rad);
      const u = m.material.uniforms;
      u.uIntensity.value = ATMOS.SHAFT_GAIN * Math.min(2.2, s.intensity / 42);
      u.uColor.value.copy(s.color).multiplyScalar(0.9);
    });
    if (!this.dust) return;
    spots.forEach((s, i) => this._packLight(i, s, s.position, s.target.position));
    const fl = this.player.flash;
    fl.getWorldPosition(_a); fl.target.getWorldPosition(_b);
    this._packLight(7, fl, _a, _b);
    this.lights[7].par.z *= 1.6; // motes right in front of the lens read strongest
    const u = this.dust.material.uniforms;
    u.uCam.value.copy(cam.position);
    u.uTime.value = t;
    const h = this.engine.renderer.getDrawingBufferSize(_b).y;
    u.uSize.value = ATMOS.DUST_SIZE * h * 0.5 / Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2);
  }
}

// Pre-filtered night environment for reflections outdoors: dark blue zenith, sodium-lit horizon,
// warm window/shop emitters around the horizon, overhead lamp highlights and the moon.
// Same 256 px PMREM size as the indoor gallery env, so swapping them never recompiles shaders.
export function buildNightEnv(renderer) {
  const sc = new THREE.Scene();
  const moon = new THREE.Vector3(...ATMOS.MOON_DIR).normalize();
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { uMoon: { value: moon } },
    vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 uMoon; varying vec3 vD;
      void main(){ vec3 d = normalize(vD); float h = d.y;
        vec3 c = mix(vec3(0.06, 0.04, 0.025), vec3(0.004, 0.006, 0.013), smoothstep(-0.08, 0.55, h));
        c *= mix(0.3, 1.0, smoothstep(-0.35, 0.0, h));
        c += vec3(0.55, 0.62, 0.8) * pow(max(dot(d, uMoon), 0.0), 500.0) * 5.0;
        gl_FragColor = vec4(c, 1.0); }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), skyMat);
  sc.add(dome);
  const warm = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.05, 0.55) });
  const cool = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 0.65, 0.95) });
  const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(7, 5, 3) });
  const box = new THREE.BoxGeometry(1, 1, 1);
  let seed = 11;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 40; i++) {
    const a = rnd() * Math.PI * 2, r = 26 + rnd() * 8;
    const m = new THREE.Mesh(box, rnd() < 0.8 ? warm : cool);
    m.position.set(Math.cos(a) * r, -1.5 + rnd() * 7, Math.sin(a) * r);
    m.scale.set(1 + rnd() * 3.5, 0.5 + rnd() * 1.6, 0.2);
    m.lookAt(0, m.position.y, 0);
    sc.add(m);
  }
  for (let k = 0; k < 6; k++) {
    const m = new THREE.Mesh(box, lamp);
    const a = (k / 6) * Math.PI * 2;
    m.position.set(Math.cos(a) * 9, 9, Math.sin(a) * 9);
    m.scale.set(1.2, 0.15, 0.4);
    sc.add(m);
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(sc, 0.02).texture;
  pmrem.dispose();
  box.dispose(); dome.geometry.dispose(); skyMat.dispose(); warm.dispose(); cool.dispose(); lamp.dispose();
  return tex;
}

// Pre-filtered gallery environment: a dim replica of the real hall seen from eye height in its
// centre (black marble floor with the warm pools the exhibit spots throw, damask over walnut
// wainscot, warm cove lines under the cornice and their ceiling wash, picture-lit plates). Glossy
// marble, bronze, glass and chitin therefore reflect the room they stand in instead of a studio
// softbox. Compact emitters (spot lenses, door lamps, signs) are left out on purpose: baked at
// infinity they would mirror in the floor at the wrong place. The env is kept dim
// (GALLERY_ENV_GAIN); the gallery's hemisphere light supplies the diffuse fill the old studio env gave.
export function buildGalleryEnv(renderer) {
  const sc = new THREE.Scene();
  const K = ATMOS.GALLERY_ENV_GAIN;
  // Calibrated on the original 14 x 18 x 6 m hall: kept fixed so reflections keep their tuned brightness.
  const R = { W: 14, D: 18, H: 6 };
  const W = R.W / 2, D = R.D / 2, Y0 = -PLAYER.EYE, Y1 = R.H - PLAYER.EYE;
  const mats = [], geos = [];
  const mat = (opts) => { const m = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, ...opts }); mats.push(m); return m; };
  const flat = (r, g, b) => mat({ color: new THREE.Color(r * K, g * K, b * K) });
  const grad = mat({ vertexColors: true });
  const lin = (a, b, t) => a + (b - a) * t;
  // Plane of size w x h whose vertex colours follow fn(u, v) -> [r, g, b] (u across, v up).
  const quad = (w, h, segU, segV, fn, m = grad) => {
    const g = new THREE.PlaneGeometry(w, h, segU, segV);
    const pos = g.attributes.position, col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const c = fn(pos.getX(i) / w + 0.5, pos.getY(i) / h + 0.5);
      col[i * 3] = c[0] * K; col[i * 3 + 1] = c[1] * K; col[i * 3 + 2] = c[2] * K;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geos.push(g);
    return new THREE.Mesh(g, m);
  };
  const add = (o, x, y, z, rx = 0, ry = 0) => { o.position.set(x, y, z); o.rotation.set(rx, ry, 0); sc.add(o); return o; };
  // Radial pool (centre colour fading to black at the rim).
  const pool = (r, c) => {
    const g = new THREE.CircleGeometry(r, 32);
    const pos = g.attributes.position, col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const d = Math.min(1, Math.hypot(pos.getX(i), pos.getY(i)) / r), f = (1 - d * d) ** 2;
      col[i * 3] = c[0] * f * K; col[i * 3 + 1] = c[1] * f * K; col[i * 3 + 2] = c[2] * f * K;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geos.push(g);
    return new THREE.Mesh(g, mat({ vertexColors: true, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  };
  const box = new THREE.BoxGeometry(1, 1, 1); geos.push(box);
  const slab = (m, sx, sy, sz, x, y, z) => { const o = new THREE.Mesh(box, m); o.scale.set(sx, sy, sz); return add(o, x, y, z); };
  const HW = Y1 - Y0;                     // wall height
  const WAIN = 1.2 / HW, WASH = 1 - 1.6 / HW;
  // Side walls: walnut wainscot, damask, warm wash rising to the cove.
  const wall = (u, v) => {
    if (v < WAIN) return [0.03, 0.017, 0.009];
    if (v < WASH) return [0.018, 0.024, 0.022];
    const t = (v - WASH) / (1 - WASH);
    return [lin(0.02, 0.16, t * t), lin(0.03, 0.12, t * t), lin(0.027, 0.08, t * t)];
  };
  add(quad(R.D, HW, 1, 16, wall), -W, (Y0 + Y1) / 2, 0, 0, Math.PI / 2);
  add(quad(R.D, HW, 1, 16, wall), W, (Y0 + Y1) / 2, 0, 0, -Math.PI / 2);
  // End walls (same finish, door surround lit by the door spot).
  add(quad(R.W, HW, 1, 16, wall), 0, (Y0 + Y1) / 2, -D);
  add(quad(R.W, HW, 1, 16, wall), 0, (Y0 + Y1) / 2, D, 0, Math.PI);
  // Floor: polished black marble; ceiling: dark coffers with the cove wash along both long edges.
  add(quad(R.W, R.D, 1, 1, () => [0.011, 0.011, 0.012]), 0, Y0, 0, -Math.PI / 2);
  add(quad(R.W, R.D, 24, 1, (u) => {
    const e = Math.max(0, 1 - Math.min(u, 1 - u) * R.W / 2.2), t = e * e * e;
    return [lin(0.016, 0.14, t), lin(0.015, 0.1, t), lin(0.014, 0.065, t)];
  }), 0, Y1, 0, Math.PI / 2);
  // Cove lines (a touch less saturated than the real strip so the ambient stays near-neutral).
  const cove = flat(1.4, 1.0, 0.6);
  for (const sx of [-1, 1]) slab(cove, 0.04, 0.05, R.D, sx * (W - 0.12), Y1 - 0.285, 0);
  for (const sz of [-1, 1]) slab(cove, R.W, 0.05, 0.04, 0, Y1 - 0.285, sz * (D - 0.12));
  // Pools of light the exhibit spots throw on the floor around the plinths. The spot lenses
  // themselves are left out: a point emitter baked at infinity would mirror at the wrong place.
  for (const sx of [-1, 1]) for (const z of [-5.8, 2.2]) add(pool(1.5, [0.2, 0.17, 0.13]), sx * 4.4, Y0 + 0.01, z, -Math.PI / 2);
  // Picture-lit plates on the side walls.
  const plate = flat(0.3, 0.26, 0.2);
  for (const sx of [-1, 1]) for (const z of [-4.35, 4.35]) slab(plate, 0.02, 0.9, 0.72, sx * (W - 0.05), 2.05 - PLAYER.EYE, z);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(sc, 0.02).texture;
  pmrem.dispose();
  geos.forEach((g) => g.dispose()); mats.forEach((m) => m.dispose());
  return tex;
}
