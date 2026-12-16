// PC database viewer: a small second WebGL renderer that shows one discovered arthropod on a lit
// turntable (studio IBL from RoomEnvironment, soft key light with contact shadow, cool rim light).
// Drag to rotate, wheel to zoom, optional "inside" view (translucent cuticle + organ systems).
// Created on first use; the render loop only runs while the PC window is open.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildSpecimen, buildOrgans, addLife } from './specimens.js';
import { ORGAN_GROUP } from './content.js';
import { disposeTree } from './geo.js';
import * as M from './materials.js';
import { clamp } from './util.js';

export class Preview {
  constructor(canvas) {
    this.canvas = canvas;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    this.scene = new THREE.Scene();
    const pm = new THREE.PMREMGenerator(r);
    this.env = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    pm.dispose();
    this.scene.environment = this.env;
    this.scene.environmentIntensity = 0.6;
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.05, 40);
    const key = new THREE.DirectionalLight(0xfff1de, 2.4);
    key.position.set(1.8, 3.2, 1.6);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { near: 0.5, far: 8, left: -1.2, right: 1.2, top: 1.2, bottom: -1.2 });
    key.shadow.radius = 5; key.shadow.bias = -0.0005; key.shadow.normalBias = 0.01;
    const rim = new THREE.DirectionalLight(0x9fc8ff, 1.4);
    rim.position.set(-2.4, 1.4, -2.2);
    this.scene.add(key, rim, new THREE.HemisphereLight(0xfff6ea, 0x1a1410, 0.3));
    // Turntable: lacquered disc + thin glowing rim.
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.7, 0.05, 72), new THREE.MeshPhysicalMaterial({ color: 0x0c0e10, roughness: 0.28, metalness: 0.5, clearcoat: 1, clearcoatRoughness: 0.15 }));
    disc.position.y = -0.026; disc.receiveShadow = true;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.682, 0.005, 8, 120), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.35, 2.0, 1.35) }));
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.0;
    this.stage = new THREE.Group();
    this.stage.add(disc, ring);
    this.scene.add(this.stage);
    this.spin = new THREE.Group();
    this.scene.add(this.spin);
    this.spec = null; this.organs = null; this.own = []; this.inside = false;
    this.yaw = 0.7; this.pitch = 0.3; this.dist = 2.4; this.drag = null; this.idle = 0;
    this.running = false; this._last = 0;
    canvas.addEventListener('pointerdown', (e) => { this.drag = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.drag) return;
      this.yaw -= (e.clientX - this.drag.x) * 0.008;
      this.pitch = clamp(this.pitch + (e.clientY - this.drag.y) * 0.006, -0.15, 1.2);
      this.drag.x = e.clientX; this.drag.y = e.clientY; this.idle = 0;
    });
    const end = () => { this.drag = null; };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.dist = clamp(this.dist * (1 + Math.sign(e.deltaY) * 0.08), 1.3, 4); }, { passive: false });
  }

  // Show one exhibit definition (from content ROOMS).
  show(def) {
    this._clear();
    let spec;
    try { spec = buildSpecimen(def.kind, def.opts || {}, 1.15); } catch (e) { return; }
    addLife(spec, def.kind, (m) => { this.own.push(m); return m; });
    spec.traverse((o) => { if (o.isMesh) { o.castShadow = !o.userData.hair; o.receiveShadow = true; o.userData.orig = o.material; } });
    this.spin.add(spec);
    this.spec = spec; this.def = def;
    this.inside = false;
    this.dist = 2.4; this.pitch = 0.3; this.idle = 0;
    return this.canInside;
  }
  get canInside() { return !!this.spec && (ORGAN_GROUP[this.def.kind] || 'none') !== 'none' && !!this.spec.userData.spine; }

  // Inside view: translucent cuticle with the organ systems (same colour code as the dissection panel).
  setInside(on) {
    if (!this.canInside) return false;
    this.inside = on;
    if (on && !this.organs) {
      this.organs = buildOrgans(this.spec.userData.spine, this.spec.userData.size, ORGAN_GROUP[this.def.kind]);
      this.spin.add(this.organs);
    }
    if (this.organs) this.organs.visible = on;
    const ghost = M.glass(0x9fe8ff, 0.12);
    this.spec.traverse((o) => { if (o.isMesh) { o.material = on ? ghost : o.userData.orig; o.visible = o.userData.hair ? !on : true; o.castShadow = !on && !o.userData.hair; } });
    return on;
  }

  _clear() {
    if (this.spec) { disposeTree(this.spec); this.spec.removeFromParent(); this.spec = null; }
    if (this.organs) { disposeTree(this.organs); this.organs.removeFromParent(); this.organs = null; }
    this.own.forEach((m) => m.dispose());
    this.own = [];
  }

  start() {
    if (this.running) return;
    this.running = true;
    this._last = performance.now();
    const loop = (now) => {
      if (!this.running) return;
      const dt = Math.min(0.05, (now - this._last) / 1000);
      this._last = now;
      this._render(dt);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
  stop() { this.running = false; this._clear(); }

  _render(dt) {
    const c = this.canvas, w = c.clientWidth | 0, h = c.clientHeight | 0;
    if (!w || !h) return;
    if (c.width !== Math.floor(w * this.renderer.getPixelRatio()) || c.height !== Math.floor(h * this.renderer.getPixelRatio())) {
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    }
    this.idle += dt;
    if (!this.drag && this.idle > 1.2) this.spin.rotation.y += dt * 0.35; // slow turntable when untouched
    const cp = Math.cos(this.pitch);
    this.camera.position.set(Math.sin(this.yaw) * cp * this.dist, 0.42 + Math.sin(this.pitch) * this.dist, Math.cos(this.yaw) * cp * this.dist);
    this.camera.lookAt(0, 0.3, 0);
    this.renderer.render(this.scene, this.camera);
  }
}
