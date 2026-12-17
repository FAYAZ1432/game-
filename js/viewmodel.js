// First-person hands: the dissection knife (right hand) and the grappling-hook launcher (left hand).
// Rendered as an overlay pass (own scene + camera, depth cleared) so they never clip into walls, lit by
// a copy of the world's hemisphere fill + environment, a key light and the flashlight. Fully procedural
// animation: draw, idle breathing, gait bob, look lag, slash, dissection cut, parry, fire, reel, lower.
import * as THREE from 'three';
import { V, lathe, taperTube, bake } from './geo.js';
import { clamp } from './util.js';

const smooth = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const ease = (a, b, u) => a + (b - a) * smooth(u);
const _v = new THREE.Vector3();
// Keyframed offset track: [[u, {px,py,pz,rx,ry,rz}], ...] sampled with smoothstep between keys.
function track(keys, u) {
  if (u <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (u <= keys[i][0]) {
      const [u0, a] = keys[i - 1], [u1, b] = keys[i], k = (u - u0) / (u1 - u0), o = {};
      for (const n of ['px', 'py', 'pz', 'rx', 'ry', 'rz']) o[n] = ease(a[n] || 0, b[n] || 0, k);
      return o;
    }
  }
  return keys[keys.length - 1][1];
}
const SLASH = [[0, {}], [0.22, { px: 0.06, py: 0.07, pz: 0.03, rx: 0.55, ry: -0.55, rz: 0.7 }], [0.5, { px: -0.2, py: -0.07, pz: -0.1, rx: -0.45, ry: 0.95, rz: -1.05 }], [1, {}]];
const SLASH2 = [[0, {}], [0.22, { px: -0.12, py: 0.08, pz: 0.02, rx: 0.5, ry: 0.6, rz: -0.6 }], [0.5, { px: 0.12, py: -0.08, pz: -0.1, rx: -0.5, ry: -0.7, rz: 0.9 }], [1, {}]];
const CUT = [[0, {}], [0.2, { px: -0.06, py: -0.05, pz: -0.13, rx: -0.75, ry: 0.3 }], [0.4, { px: -0.1, py: -0.08, pz: -0.16, rx: -0.85, ry: 0.42 }], [0.6, { px: -0.04, py: -0.07, pz: -0.15, rx: -0.8, ry: 0.28 }], [0.78, { px: -0.1, py: -0.085, pz: -0.17, rx: -0.88, ry: 0.42 }], [1, {}]];
const PARRY = [[0, {}], [0.25, { px: -0.14, py: 0.09, pz: -0.06, rx: 0.2, ry: 1.15, rz: -1.45 }], [0.55, { px: -0.16, py: 0.12, pz: -0.1, rx: 0.32, ry: 1.25, rz: -1.5 }], [0.72, { px: -0.05, py: 0.16, pz: -0.04, rx: 0.6, ry: 0.7, rz: -0.9 }], [1, {}]];
const FIRE = [[0, {}], [0.12, { pz: 0.07, py: 0.025, rx: 0.42 }], [1, {}]];

export class ViewModel {
  constructor() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.01, 10);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
    this.key = new THREE.DirectionalLight(0xfff1dc, 1.1);
    this.key.position.set(0.6, 1.0, 0.4);
    this.flash = new THREE.DirectionalLight(0xdfe8ff, 0);
    this.flash.position.set(0.1, 0.25, 1);
    this.scene.add(this.hemi, this.key, this.flash);
    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.mats = {
      glove: new THREE.MeshPhysicalMaterial({ color: 0x1b1511, roughness: 0.55, sheen: 0.4, sheenColor: new THREE.Color(0x6a5a4a), sheenRoughness: 0.5 }),
      sleeve: new THREE.MeshStandardMaterial({ color: 0x2c3a2f, roughness: 0.92 }),
      cuff: new THREE.MeshStandardMaterial({ color: 0x1a221c, roughness: 0.95 }),
      blade: new THREE.MeshPhysicalMaterial({ color: 0xd4d9de, metalness: 1, roughness: 0.16, anisotropy: 0.75, clearcoat: 0.3 }),
      handle: new THREE.MeshStandardMaterial({ color: 0x1e2b23, roughness: 0.62 }),
      brass: new THREE.MeshStandardMaterial({ color: 0xb08d57, metalness: 1, roughness: 0.3 }),
      gun: new THREE.MeshStandardMaterial({ color: 0x2a2e33, metalness: 0.85, roughness: 0.36 }),
      orange: new THREE.MeshStandardMaterial({ color: 0xff6a1a, roughness: 0.45, metalness: 0.2 }),
      rope: new THREE.MeshStandardMaterial({ color: 0xcdbb8f, roughness: 0.95 }),
      steel: new THREE.MeshStandardMaterial({ color: 0x9aa2a8, metalness: 1, roughness: 0.28 }),
      led: new THREE.MeshBasicMaterial({ color: 0x40ff80 }),
    };
    this.right = this._buildKnifeArm();
    this.left = this._buildLauncherArm();
    this.root.add(this.right, this.left);
    this.R0 = { p: V(0.215, -0.185, -0.4), r: new THREE.Euler(0.42, 0.36, -0.22, 'YXZ') };
    this.L0 = { p: V(-0.235, -0.2, -0.43), r: new THREE.Euler(0.12, -0.2, 0.12, 'YXZ') };
    this.visible = false;
    this.root.visible = false;
    this.scene.visible = false; // the engine skips the overlay pass while hidden
    this.drawT = 1; this.act = null; this.actT = 0; this.lowerK = 0; this.lowerWant = 0;
    this.fireT = 1; this.reeling = false; this.headOut = false; this.hitT = 1;
    this.lagX = 0; this.lagY = 0; this.slashAlt = false;
    this.env = null;
  }

  _buildKnifeArm() {
    const m = this.mats, arm = new THREE.Group();
    // Knife: micarta handle with brass bolster and pommel, flat-ground blade (spine on top, edge below).
    const knife = new THREE.Group();
    const hg = new THREE.CylinderGeometry(0.0135, 0.015, 0.115, 16).rotateX(Math.PI / 2);
    const handle = new THREE.Mesh(hg, m.handle); handle.scale.set(0.8, 1, 1);
    const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.016, 14, 10), m.brass); pommel.position.z = 0.062; pommel.scale.set(0.85, 1, 0.7);
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.05, 0.012), m.brass); guard.position.set(0, -0.004, -0.062);
    const sh = new THREE.Shape();
    sh.moveTo(0, 0.011); sh.lineTo(0.13, 0.012); sh.quadraticCurveTo(0.165, 0.01, 0.185, 0.0);
    sh.quadraticCurveTo(0.15, -0.017, 0.1, -0.017); sh.lineTo(0, -0.013); sh.closePath();
    const bg = new THREE.ExtrudeGeometry(sh, { depth: 0.0024, bevelEnabled: true, bevelThickness: 0.0011, bevelSize: 0.0016, bevelSegments: 2, curveSegments: 10 });
    bg.translate(0, 0, -0.0012).rotateY(Math.PI / 2).translate(0, 0, -0.066);
    const blade = new THREE.Mesh(bg, m.blade);
    knife.add(handle, pommel, guard, blade);
    this.knife = knife;
    // Gloved fist wrapped around the handle (palm, four curled fingers, thumb), wrist, cuff and sleeve.
    const hand = new THREE.Group();
    const palm = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), m.glove);
    palm.scale.set(0.034, 0.04, 0.052); palm.position.set(0.018, -0.004, 0.006);
    hand.add(palm);
    const fg = new THREE.TorusGeometry(0.0205, 0.0098, 8, 16, 4.3);
    for (let k = 0; k < 4; k++) {
      const f = new THREE.Mesh(fg, m.glove);
      f.position.set(0.004, 0, -0.034 + k * 0.0225);
      f.rotation.z = 2.05; f.scale.setScalar(1 - k * 0.04);
      hand.add(f);
    }
    const th = new THREE.Mesh(taperTube([V(0.026, 0.012, 0.03), V(0.012, 0.024, 0.0), V(-0.006, 0.021, -0.028)], (t) => 0.0105 - t * 0.002, { tubular: 10, radial: 8 }), m.glove);
    hand.add(th);
    const wrist = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.033, 0.07, 14).rotateX(Math.PI / 2), m.glove);
    wrist.position.set(0.024, -0.006, 0.07);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.046, 0.05, 16).rotateX(Math.PI / 2), m.cuff);
    cuff.position.set(0.026, -0.008, 0.115);
    const sleeve = new THREE.Mesh(taperTube([V(0.026, -0.008, 0.12), V(0.04, -0.03, 0.3), V(0.07, -0.08, 0.5)], (t) => 0.047 + t * 0.012, { tubular: 12, radial: 14 }), m.sleeve);
    hand.add(wrist, cuff, sleeve);
    arm.add(bake(hand, { shadows: false }), knife);
    return arm;
  }

  _buildLauncherArm() {
    const m = this.mats, arm = new THREE.Group();
    const gun = new THREE.Group();
    // Body, barrel, rope spool under the body, orange safety accents, ready LED, folded 3-prong head.
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.066, 0.2), m.gun); body.position.set(0, 0.04, -0.07);
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.014, 0.16), m.gun); top.position.set(0, 0.079, -0.08);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.019, 0.12, 18).rotateX(Math.PI / 2), m.gun); barrel.position.set(0, 0.045, -0.225);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.02, 0.004, 8, 20), m.orange); ring.position.set(0, 0.045, -0.282);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.095, 0.042), m.gun); grip.position.set(0, -0.02, 0.0); grip.rotation.x = -0.28;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.01, 0.12), m.orange); stripe.position.set(0, 0.058, -0.08);
    const spool = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.044, 24).rotateZ(Math.PI / 2), m.rope); spool.position.set(0, 0.0, -0.1);
    const flanges = new THREE.Group();
    for (const s of [-1, 1]) { const f = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.004, 24).rotateZ(Math.PI / 2), m.gun); f.position.set(s * 0.024, 0, -0.1); flanges.add(f); }
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.004, 8, 6), m.led); led.position.set(0.012, 0.087, -0.03);
    const trig = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.026, 0.01), m.steel); trig.position.set(0, 0.0, -0.028); trig.rotation.x = 0.4;
    gun.add(bake(Object.assign(new THREE.Group(), {}).add(body, top, barrel, grip, flanges), { shadows: false }));
    gun.add(ring, stripe, led, trig);
    this.spool = spool; gun.add(spool);
    // Grapple head (hub + three prongs folded along the barrel). Hidden while it flies in the world.
    const head = new THREE.Group();
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, 0.05, 14).rotateX(Math.PI / 2), m.steel);
    head.add(hub);
    for (let k = 0; k < 3; k++) {
      const a = k * Math.PI * 2 / 3;
      const pr = new THREE.Mesh(taperTube([V(0, 0, -0.018), V(Math.cos(a) * 0.022, Math.sin(a) * 0.022, -0.008), V(Math.cos(a) * 0.03, Math.sin(a) * 0.03, 0.035)], (t) => 0.005 - t * 0.003, { tubular: 8, radial: 6 }), m.steel);
      head.add(pr);
    }
    head.position.set(0, 0.045, -0.3);
    this.headMesh = head;
    gun.add(head);
    this.gun = gun;
    // Left glove on the grip.
    const hand = new THREE.Group();
    const palm = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), m.glove);
    palm.scale.set(0.036, 0.046, 0.04); palm.position.set(-0.012, -0.022, 0.012);
    hand.add(palm);
    const fg = new THREE.TorusGeometry(0.021, 0.0095, 8, 14, 4.0);
    for (let k = 0; k < 3; k++) { const f = new THREE.Mesh(fg, m.glove); f.position.set(0.002, -0.006 - k * 0.022, 0.006 - k * 0.006); f.rotation.set(Math.PI / 2 - 0.28, 0, -1.2); hand.add(f); }
    const index = new THREE.Mesh(taperTube([V(-0.012, 0.012, 0.0), V(0.006, 0.006, -0.026), V(0.012, -0.004, -0.034)], 0.0085, { tubular: 8, radial: 8 }), m.glove);
    const thumb = new THREE.Mesh(taperTube([V(-0.03, 0.0, 0.02), V(-0.032, 0.03, -0.005), V(-0.026, 0.05, -0.03)], 0.0095, { tubular: 8, radial: 8 }), m.glove);
    const wrist = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.033, 0.07, 14).rotateX(Math.PI / 2 - 0.3), m.glove); wrist.position.set(-0.012, -0.05, 0.06);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.047, 0.05, 16).rotateX(Math.PI / 2 - 0.3), m.cuff); cuff.position.set(-0.014, -0.064, 0.1);
    const sleeve = new THREE.Mesh(taperTube([V(-0.014, -0.066, 0.105), V(-0.03, -0.1, 0.28), V(-0.06, -0.15, 0.48)], (t) => 0.048 + t * 0.012, { tubular: 12, radial: 14 }), m.sleeve);
    hand.add(index, thumb, wrist, cuff, sleeve);
    arm.add(gun, bake(hand, { shadows: false }));
    return arm;
  }

  // ----- actions -----
  give() { this.visible = true; this.root.visible = true; this.scene.visible = true; this.drawT = 0; this.act = null; this.lowerK = 0; }
  hide() { this.visible = false; this.root.visible = false; this.scene.visible = false; this.act = null; }
  get busy() { return this.act !== null; }
  slash() { this.slashAlt = !this.slashAlt; this._start(this.slashAlt ? 'slash2' : 'slash', 0.36); }
  cut() { this._start('cut', 0.78); }
  parry() { this._start('parry', 0.46); }
  hit() { this.hitT = 0; }
  fire() { this.fireT = 0; this.headOut = true; }
  reel(on) { this.reeling = on; }
  retracted() { this.headOut = false; }
  lower(on) { this.lowerWant = on ? 1 : 0; }
  _start(name, dur) { this.act = name; this.actT = 0; this.actDur = dur; }

  // World position of the launcher muzzle (for the rope), given the main camera.
  muzzleWorld(cam, out) {
    _v.set(0, 0.045, -0.3);
    this.gun.updateWorldMatrix(true, false);
    _v.applyMatrix4(this.gun.matrixWorld);   // camera space (vm camera sits at the origin)
    return out.copy(_v).applyMatrix4(cam.matrixWorld);
  }

  resize(aspect) { this.camera.aspect = aspect; this.camera.updateProjectionMatrix(); }

  // light: { hemi (THREE.HemisphereLight of the world), env, envIntensity, flashOn, outdoor, amb }
  update(dt, t, player, light) {
    if (!this.visible) return;
    if (light) {
      this.hemi.color.copy(light.hemi.color); this.hemi.groundColor.copy(light.hemi.groundColor);
      // amb: the world's ambient-occlusion field at the player (dark aisles, bays, alcoves) dims the hands too.
      const amb = light.amb ?? 1;
      this.hemi.intensity = light.hemi.intensity * 0.85 * amb;
      if (this.scene.environment !== light.env) this.scene.environment = light.env;
      this.scene.environmentIntensity = light.envIntensity * amb;
      this.key.intensity = light.outdoor ? 0.45 : 1.0;
      this.flash.intensity = light.flashOn ? 1.25 : 0;
    }
    this.drawT = Math.min(1, this.drawT + dt / 0.9);
    this.lowerK += (this.lowerWant - this.lowerK) * Math.min(1, dt * 7);
    if (this.act) { this.actT += dt / this.actDur; if (this.actT >= 1) this.act = null; }
    this.fireT = Math.min(1, this.fireT + dt / 0.42);
    this.hitT = Math.min(1, this.hitT + dt / 0.35);
    // Body motion from the player controller (gait phase, speed, look velocity).
    const g = player.gait, amp = player.vmAmp || 0, run = player.isRunning ? 1 : 0;
    this.lagX += (clamp(-player.yawVel * 0.035, -0.12, 0.12) - this.lagX) * Math.min(1, dt * 10);
    this.lagY += (clamp(player.pitchVel * 0.03, -0.1, 0.1) - this.lagY) * Math.min(1, dt * 10);
    const bobX = Math.sin(g) * 0.011 * amp, bobY = -Math.abs(Math.cos(g)) * 0.013 * amp - run * 0.02;
    const breath = Math.sin(t * 1.7) * 0.0028;
    const draw = 1 - smooth(this.drawT), low = this.lowerK;
    const hitJ = this.hitT < 1 ? Math.sin(this.hitT * Math.PI) * (1 - this.hitT) : 0;
    // Right: knife.
    const R = this.R0;
    let o = {};
    if (this.act === 'slash') o = track(SLASH, this.actT);
    else if (this.act === 'slash2') o = track(SLASH2, this.actT);
    else if (this.act === 'cut') o = track(CUT, this.actT);
    else if (this.act === 'parry') o = track(PARRY, this.actT);
    this.right.position.set(
      R.p.x + bobX + this.lagX * 0.6 + (o.px || 0) + draw * 0.05,
      R.p.y + bobY + breath + this.lagY * 0.5 + (o.py || 0) - draw * 0.34 - low * 0.38 - hitJ * 0.05,
      R.p.z + (o.pz || 0) + draw * 0.06,
    );
    this.right.rotation.set(R.r.x + (o.rx || 0) - draw * 1.1 - run * 0.18 + hitJ * 0.3, R.r.y + (o.ry || 0) + this.lagX * 1.2, R.r.z + (o.rz || 0) + Math.sin(g) * 0.025 * amp, 'YXZ');
    this.knife.rotation.z = draw * Math.PI * 1.6; // flips into the grip while drawing
    // Left: launcher.
    const L = this.L0, f = this.fireT < 1 ? track(FIRE, this.fireT) : {};
    const shake = this.reeling ? Math.sin(t * 63) * 0.0025 : 0;
    this.left.position.set(
      L.p.x - bobX * 0.8 + this.lagX * 0.6 + shake,
      L.p.y + bobY * 1.1 + breath * 0.8 + this.lagY * 0.5 + (f.py || 0) - draw * 0.36 - low * 0.4 + (this.reeling ? 0.035 : 0) - hitJ * 0.04 + shake,
      L.p.z + (f.pz || 0) + draw * 0.05,
    );
    this.left.rotation.set(L.r.x + (f.rx || 0) - draw * 0.9 - run * 0.15 + (this.reeling ? 0.5 : 0), L.r.y + this.lagX * 1.1 + (this.reeling ? 0.15 : 0), L.r.z - Math.sin(g) * 0.02 * amp, 'YXZ');
    if (this.reeling) this.spool.rotation.x += dt * 40;
    this.headMesh.visible = !this.headOut;
  }
}
