// First-person hands: two extendable gauntlets on the edges of the view.
//   LEFT  = the dissection gauntlet (iridescent chitin plates, teal glow, a scalpel that slides out of the
//           bracer): it touches, grabs, dissects and strikes (left button).
//   RIGHT = the hook gauntlet (copper plates, amber glow, claw fingertips, a cable spool on the bracer): the
//           hand itself flies out on its steel cable to anchor rings and levers (right button).
// A hand that flies out is hidden here and drawn in the world by hook.js (same builder, world materials);
// its cable leaves from the nozzle at the wrist (muzzleWorld). Rendered as an overlay pass (own scene +
// camera, depth cleared) so the hands never clip into walls, lit by a copy of the world's hemisphere fill +
// environment, a key light and the flashlight. Procedural animation: draw, idle breathing, gait bob, look
// lag, finger curl, slash, dissection cut, parry, launch recoil, docking snap, reel, lower.
import * as THREE from 'three';
import { V, taperTube, bake } from './geo.js';
import { clamp } from './util.js';

const smooth = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const ease = (a, b, u) => a + (b - a) * smooth(u);
const _v = new THREE.Vector3(), _s = new THREE.Vector3(), _m = new THREE.Matrix4();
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
// Strikes are keyed for a right hand; the scalpel is on the left, so they are mirrored (x, yaw, roll).
const mirror = (o) => ({ px: -(o.px || 0), py: o.py || 0, pz: o.pz || 0, rx: o.rx || 0, ry: -(o.ry || 0), rz: -(o.rz || 0) });
const SLASH = [[0, {}], [0.22, { px: 0.06, py: 0.07, pz: 0.03, rx: 0.55, ry: -0.55, rz: 0.7 }], [0.5, { px: -0.2, py: -0.07, pz: -0.1, rx: -0.45, ry: 0.95, rz: -1.05 }], [1, {}]];
const SLASH2 = [[0, {}], [0.22, { px: -0.12, py: 0.08, pz: 0.02, rx: 0.5, ry: 0.6, rz: -0.6 }], [0.5, { px: 0.12, py: -0.08, pz: -0.1, rx: -0.5, ry: -0.7, rz: 0.9 }], [1, {}]];
const CUT = [[0, {}], [0.2, { px: -0.06, py: -0.05, pz: -0.13, rx: -0.75, ry: 0.3 }], [0.4, { px: -0.1, py: -0.08, pz: -0.16, rx: -0.85, ry: 0.42 }], [0.6, { px: -0.04, py: -0.07, pz: -0.15, rx: -0.8, ry: 0.28 }], [0.78, { px: -0.1, py: -0.085, pz: -0.17, rx: -0.88, ry: 0.42 }], [1, {}]];
const PARRY = [[0, {}], [0.25, { px: -0.14, py: 0.09, pz: -0.06, rx: 0.2, ry: 1.15, rz: -1.45 }], [0.55, { px: -0.16, py: 0.12, pz: -0.1, rx: 0.32, ry: 1.25, rz: -1.5 }], [0.72, { px: -0.05, py: 0.16, pz: -0.04, rx: 0.6, ry: 0.7, rz: -0.9 }], [1, {}]];
// Launch recoil (the hand leaves the nozzle) and the snap when it docks again.
const FIRE = [[0, {}], [0.12, { pz: 0.08, py: 0.028, rx: 0.45 }], [1, {}]];
const DOCK = [[0, {}], [0.22, { pz: 0.04, py: -0.014, rx: -0.14 }], [1, {}]];

// ---------- Gauntlet parts (shared by the first-person arms and the hands that fly in the world) ----------
// Materials of one gauntlet; the world copies get their own instances (lit by the world's light rig).
export function gauntletMats(side) {
  const left = side < 0;
  return {
    glove: new THREE.MeshPhysicalMaterial({ color: 0x15130f, roughness: 0.6, sheen: 0.5, sheenColor: new THREE.Color(0x4a443c), sheenRoughness: 0.55 }),
    plate: left
      ? new THREE.MeshPhysicalMaterial({ color: 0x0f2a24, metalness: 0.35, roughness: 0.3, clearcoat: 0.7, clearcoatRoughness: 0.25, iridescence: 0.85, iridescenceIOR: 1.55, iridescenceThicknessRange: [220, 680] })
      : new THREE.MeshPhysicalMaterial({ color: 0x9a5a33, metalness: 1, roughness: 0.33, clearcoat: 0.25, clearcoatRoughness: 0.4 }),
    housing: left
      ? new THREE.MeshStandardMaterial({ color: 0x1d2326, metalness: 0.75, roughness: 0.42 })
      : new THREE.MeshStandardMaterial({ color: 0x3a2a20, metalness: 0.85, roughness: 0.38 }),
    steel: new THREE.MeshStandardMaterial({ color: 0xa3abb2, metalness: 1, roughness: 0.26 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x121314, roughness: 0.75 }),
    sleeve: new THREE.MeshStandardMaterial({ color: 0x2c3a2f, roughness: 0.92 }),
    blade: new THREE.MeshPhysicalMaterial({ color: 0xd4d9de, metalness: 1, roughness: 0.16, anisotropy: 0.75, clearcoat: 0.3 }),
    glow: new THREE.MeshBasicMaterial({ color: left ? 0x34ffd2 : 0xffa22e }),
    cable: new THREE.MeshStandardMaterial({ color: 0x1b1d20, metalness: 0.6, roughness: 0.42 }),
  };
}

// Geometry shared by every copy of the hands (built once, never disposed).
const HG = new Map();
function hg(key, make) {
  let g = HG.get(key);
  if (!g) { g = make(); HG.set(key, g); }
  return g;
}
// Fingers of a right hand, thumb side first: [x at the knuckle, [proximal, middle, distal] lengths, radius].
const FING = [
  [-0.026, [0.03, 0.021, 0.017], 0.0088],
  [-0.0088, [0.033, 0.023, 0.018], 0.009],
  [0.0088, [0.031, 0.022, 0.017], 0.0086],
  [0.025, [0.025, 0.018, 0.014], 0.0078],
];
const PALM_L = 0.082;
const VM_HAND = 1.3;   // first-person hands drawn a little larger than life so they read on the screen edges
const segG = (l, r) => hg(`seg:${l}:${r.toFixed(4)}`, () => new THREE.CapsuleGeometry(r, Math.max(0.001, l - r * 1.2), 4, 10).rotateX(Math.PI / 2).translate(0, 0, -l / 2));
const fplateG = (l) => hg(`fplate:${l}`, () => new THREE.BoxGeometry(0.0145, 0.0042, l * 0.78).translate(0, 0, -l / 2));

// One gauntlet hand: wrist at the origin, fingers toward -z, back of the hand up (+y). side -1 = left.
// Returns { root, fingers: [[j0, j1, j2] x 4], thumb, thumbTip, side, curl }.
export function buildGauntletHand(side, mats) {
  const root = new THREE.Group(), stat = new THREE.Group();
  // Padded palm, three overlapping chitin plates on the back (like the tergites of an arthropod), a steel
  // knuckle bar, the wrist collar that docks into the bracer nozzle and its glow ring.
  const palm = new THREE.Mesh(hg('palm', () => new THREE.SphereGeometry(1, 20, 14)), mats.glove);
  palm.scale.set(0.041, 0.017, 0.046); palm.position.set(0, -0.002, -0.042);
  stat.add(palm);
  const capG = hg('cap', () => new THREE.SphereGeometry(1, 20, 8, 0, Math.PI * 2, 0, Math.PI * 0.36));
  for (let k = 0; k < 3; k++) {
    const p = new THREE.Mesh(capG, mats.plate);
    p.scale.set(0.044 - k * 0.002, 0.022, 0.026);
    p.position.set(0, 0.002 - k * 0.0015, -0.018 - k * 0.024);
    p.rotation.x = -0.18;
    stat.add(p);
  }
  const knuckle = new THREE.Mesh(hg('knuckle', () => new THREE.CylinderGeometry(0.0075, 0.0075, 0.074, 12).rotateZ(Math.PI / 2)), mats.steel);
  knuckle.position.set(0, 0.006, -PALM_L + 0.004);
  const collar = new THREE.Mesh(hg('collar', () => new THREE.CylinderGeometry(0.03, 0.032, 0.022, 18).rotateX(Math.PI / 2)), mats.steel);
  collar.position.set(0, 0, -0.004);
  const ring = new THREE.Mesh(hg('glowRing', () => new THREE.TorusGeometry(0.031, 0.0022, 6, 24)), mats.glow);
  ring.position.set(0, 0, -0.016);
  stat.add(knuckle, collar, ring);
  root.add(bake(stat, { shadows: false }));
  // Fingers: three jointed phalanges each, an armour plate on every segment; claw tips on the hook hand.
  const fingers = [];
  FING.forEach(([fx, lens, r]) => {
    let parent = root;
    const chain = [];
    for (let k = 0; k < 3; k++) {
      const j = new THREE.Group();
      if (k === 0) j.position.set(fx * side, 0.001, -PALM_L);
      else j.position.set(0, 0, -lens[k - 1]);
      const rr = r * (1 - k * 0.08);
      const seg = new THREE.Mesh(segG(lens[k], rr), mats.glove);
      const pl = new THREE.Mesh(fplateG(lens[k]), mats.plate);
      pl.position.y = rr * 0.82;
      j.add(seg, pl);
      if (k === 2 && side > 0) {
        const tip = new THREE.Mesh(hg('claw', () => new THREE.ConeGeometry(0.0062, 0.016, 8).rotateX(-Math.PI / 2 - 0.5)), mats.steel);
        tip.position.set(0, -0.002, -lens[k] + 0.002);
        j.add(tip);
      }
      parent.add(j);
      chain.push(j);
      parent = j;
    }
    fingers.push(chain);
  });
  // Thumb: two segments, angled in toward the index finger.
  const thumb = new THREE.Group();
  thumb.position.set(-side * 0.036, -0.006, -0.026);
  thumb.rotation.set(0, -side * 0.75, -side * 0.35);
  const tp0 = new THREE.Mesh(fplateG(0.028), mats.plate);
  tp0.position.y = 0.0078;
  thumb.add(new THREE.Mesh(segG(0.028, 0.0095), mats.glove), tp0);
  const thumbTip = new THREE.Group();
  thumbTip.position.z = -0.028;
  thumbTip.add(new THREE.Mesh(segG(0.022, 0.0088), mats.glove));
  thumb.add(thumbTip);
  root.add(thumb);
  const h = { root, fingers, thumb, thumbTip, side, curl: 0 };
  setCurl(h, 0.3);
  return h;
}

// Finger pose: k = 0 open .. 1 fist; k < 0 spreads the fingers wide (the claw in flight).
export function setCurl(h, k) {
  const c = clamp(k, -0.3, 1.05), close = Math.max(0, c), spread = Math.max(0, -c);
  h.fingers.forEach((ch, i) => {
    const w = 1 + (i - 1.5) * 0.04;
    ch[0].rotation.x = -c * 1.05 * w;
    ch[0].rotation.y = -(i - 1.5) * spread * 0.16 * h.side;
    ch[1].rotation.x = -close * 1.35 * w + spread * 0.2;
    ch[2].rotation.x = -close * 0.95;
  });
  h.thumb.rotation.y = -h.side * (0.75 - close * 0.35 + spread * 0.4);
  h.thumbTip.rotation.x = -close * 0.7;
  h.curl = c;
}

// Bracer (forearm housing): wrist nozzle at the origin, toward the elbow (+z); segmented top plates, the
// cable spool on the outer side, a glow strip, a hose and the coat sleeve. The left one carries the
// scalpel rail on top.
function buildBracer(side, mats) {
  const group = new THREE.Group(), stat = new THREE.Group();
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.041, 0.05, 0.25, 22).rotateX(Math.PI / 2), mats.housing);
  tube.position.z = 0.135;
  const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.041, 0.03, 20).rotateX(Math.PI / 2), mats.steel);
  nozzle.position.z = 0.012;
  stat.add(tube, nozzle);
  for (const z of [0.045, 0.125, 0.205]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0445 + z * 0.02, 0.0042, 8, 28), mats.steel);
    ring.position.z = z;
    stat.add(ring);
  }
  const capG = new THREE.SphereGeometry(1, 20, 8, 0, Math.PI * 2, 0, Math.PI * 0.4);
  for (let k = 0; k < 4; k++) {
    const p = new THREE.Mesh(capG, mats.plate);
    p.scale.set(0.05 + k * 0.002, 0.03, 0.04);
    p.position.set(0, 0.026 + k * 0.001, 0.04 + k * 0.055);
    p.rotation.x = -0.12;
    stat.add(p);
  }
  const strip = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.006, 0.17), mats.glow);
  strip.position.set(-side * 0.043, 0.012, 0.13);
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.0045, 8, 6), mats.glow);
  led.position.set(side * 0.02, 0.05, 0.03);
  const hose = new THREE.Mesh(taperTube([V(side * 0.03, -0.03, 0.2), V(side * 0.055, -0.06, 0.3), V(side * 0.05, -0.07, 0.42)], 0.008, { tubular: 10, radial: 8 }), mats.rubber);
  const sleeve = new THREE.Mesh(taperTube([V(0, -0.004, 0.24), V(side * 0.012, -0.03, 0.4), V(side * 0.04, -0.08, 0.6)], (t) => 0.054 + t * 0.012, { tubular: 12, radial: 14 }), mats.sleeve);
  stat.add(strip, led, hose, sleeve);
  if (side < 0) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.012, 0.2), mats.housing);
    rail.position.set(0, 0.046, 0.1);
    stat.add(rail);
  }
  group.add(bake(stat, { shadows: false }));
  // Cable spool: spins while the cable pays out or reels in (the glowing tick shows it turning).
  const spool = new THREE.Group();
  spool.position.set(side * 0.058, -0.004, 0.11);
  spool.add(new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.026, 20).rotateZ(Math.PI / 2), mats.cable));
  for (const s of [-1, 1]) {
    const f = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.033, 0.004, 22).rotateZ(Math.PI / 2), mats.housing);
    f.position.x = s * 0.015;
    spool.add(f);
  }
  const tick = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.004, 0.006), mats.glow);
  tick.position.y = 0.03;
  spool.add(tick);
  group.add(spool);
  return { group, spool };
}

// Scalpel blade (spine up, edge down) on its slider; slides from inside the bracer out over the hand.
function buildBlade(mats) {
  const sh = new THREE.Shape();
  sh.moveTo(0, 0.009); sh.lineTo(0.12, 0.01); sh.quadraticCurveTo(0.155, 0.008, 0.175, 0.0);
  sh.quadraticCurveTo(0.14, -0.014, 0.09, -0.014); sh.lineTo(0, -0.011); sh.closePath();
  const bg = new THREE.ExtrudeGeometry(sh, { depth: 0.0022, bevelEnabled: true, bevelThickness: 0.001, bevelSize: 0.0014, bevelSegments: 2, curveSegments: 10 });
  bg.translate(0, 0, -0.0011).rotateY(Math.PI / 2);
  const slider = new THREE.Group();
  slider.add(new THREE.Mesh(bg, mats.blade));
  const tang = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.01, 0.05), mats.steel);
  tang.position.z = 0.024;
  slider.add(tang);
  slider.position.set(0, 0.047, 0.2);
  return slider;
}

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
    this.mats = { L: gauntletMats(-1), R: gauntletMats(1) };
    this.arms = { L: this._buildArm(-1), R: this._buildArm(1) };
    this.left = this.arms.L.group;
    this.right = this.arms.R.group;
    this.root.add(this.left, this.right);
    // Rest poses: both hands low on the edges of the view, pointing a little in toward the crosshair.
    this.R0 = { p: V(0.185, -0.16, -0.36), r: new THREE.Euler(0.16, 0.2, -0.16, 'YXZ') };
    this.L0 = { p: V(-0.185, -0.16, -0.36), r: new THREE.Euler(0.16, -0.2, 0.16, 'YXZ') };
    this.visible = false;
    this.root.visible = false;
    this.scene.visible = false; // the engine skips the overlay pass while hidden
    this.drawT = 1; this.act = null; this.actT = 0; this.lowerK = 0; this.lowerWant = 0;
    this.hitT = 1;
    this.lagX = 0; this.lagY = 0; this.slashAlt = false;
    this.bladeK = 0; this.bladeHold = 0;
    this.env = null;
  }

  _buildArm(side) {
    const m = this.mats[side < 0 ? 'L' : 'R'], group = new THREE.Group();
    const br = buildBracer(side, m);
    const hand = buildGauntletHand(side, m);
    group.add(br.group, hand.root);
    const arm = { side, group, hand, spool: br.spool, out: false, fireT: 1, dockT: 1, curl: 0.3, reeling: false, blade: null };
    if (side < 0) { arm.blade = buildBlade(m); group.add(arm.blade); }
    return arm;
  }
  _arm(side) { return side < 0 ? this.arms.L : this.arms.R; }

  // ----- actions -----
  give() { this.visible = true; this.root.visible = true; this.scene.visible = true; this.drawT = 0; this.act = null; this.lowerK = 0; this.bladeHold = 0.9; }
  hide() {
    this.visible = false; this.root.visible = false; this.scene.visible = false; this.act = null;
    for (const a of [this.arms.L, this.arms.R]) { a.out = false; a.reeling = false; a.hand.root.visible = true; }
  }
  get busy() { return this.act !== null; }
  slash() { this.slashAlt = !this.slashAlt; this._start(this.slashAlt ? 'slash2' : 'slash', 0.36); }
  cut() { this._start('cut', 0.78); }
  parry() { this._start('parry', 0.46); }
  hit() { this.hitT = 0; }
  // A hand leaves its nozzle (recoil) / comes back onto it (snap).
  launch(side = 1) { const a = this._arm(side); a.fireT = 0; a.out = true; }
  dock(side = 1) { const a = this._arm(side); if (!a.out) return; a.out = false; a.dockT = 0; }
  isOut(side) { return this._arm(side).out; }
  // Grapple compatibility: the right hand is the hook.
  fire() { this.launch(1); }
  retracted() { this.dock(1); }
  reel(on) { this.arms.R.reeling = on; }
  lower(on) { this.lowerWant = on ? 1 : 0; }
  _start(name, dur) { this.act = name; this.actT = 0; this.actDur = dur; }

  // World position of a bracer's nozzle (where the cable leaves), given the main camera. The overlay
  // camera sits at the origin, so overlay space is the main camera's view space.
  muzzleWorld(cam, out, side = 1) {
    const a = this._arm(side);
    a.group.updateWorldMatrix(true, false);
    _v.set(0, 0, -0.004).applyMatrix4(a.group.matrixWorld);
    return out.copy(_v).applyMatrix4(cam.matrixWorld);
  }
  // World pose of a docked hand (where a launched hand starts its flight).
  handWorld(cam, side, outPos, outQuat) {
    const a = this._arm(side);
    a.group.updateWorldMatrix(true, false);
    _m.multiplyMatrices(cam.matrixWorld, a.group.matrixWorld);
    _m.decompose(outPos, outQuat, _s);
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
    const L = this.arms.L, R = this.arms.R;
    this.drawT = Math.min(1, this.drawT + dt / 0.9);
    this.lowerK += (this.lowerWant - this.lowerK) * Math.min(1, dt * 7);
    if (this.act) { this.actT += dt / this.actDur; if (this.actT >= 1) this.act = null; }
    this.hitT = Math.min(1, this.hitT + dt / 0.35);
    for (const a of [L, R]) { a.fireT = Math.min(1, a.fireT + dt / 0.42); a.dockT = Math.min(1, a.dockT + dt / 0.3); }
    // Body motion from the player controller (gait phase, speed, look velocity).
    const g = player.gait, amp = player.vmAmp || 0, run = player.isRunning ? 1 : 0;
    this.lagX += (clamp(-player.yawVel * 0.035, -0.12, 0.12) - this.lagX) * Math.min(1, dt * 10);
    this.lagY += (clamp(player.pitchVel * 0.03, -0.1, 0.1) - this.lagY) * Math.min(1, dt * 10);
    const bobX = Math.sin(g) * 0.011 * amp, bobY = -Math.abs(Math.cos(g)) * 0.013 * amp - run * 0.02;
    const breath = Math.sin(t * 1.7) * 0.0028;
    const draw = 1 - smooth(this.drawT), low = this.lowerK;
    const hitJ = this.hitT < 1 ? Math.sin(this.hitT * Math.PI) * (1 - this.hitT) : 0;
    // Left: the dissection gauntlet (strikes mirrored from the right-handed keys), its launch / dock.
    let o = {};
    if (this.act === 'slash') o = track(SLASH, this.actT);
    else if (this.act === 'slash2') o = track(SLASH2, this.actT);
    else if (this.act === 'cut') o = track(CUT, this.actT);
    else if (this.act === 'parry') o = track(PARRY, this.actT);
    o = mirror(o);
    const fL = L.fireT < 1 ? track(FIRE, L.fireT) : {}, dL = L.dockT < 1 ? track(DOCK, L.dockT) : {};
    const P = this.L0;
    L.group.position.set(
      P.p.x - bobX * 0.8 + this.lagX * 0.6 + o.px - draw * 0.05,
      P.p.y + bobY * 1.05 + breath + this.lagY * 0.5 + o.py + (fL.py || 0) + (dL.py || 0) - draw * 0.34 - low * 0.38 - hitJ * 0.05,
      P.p.z + o.pz + (fL.pz || 0) + (dL.pz || 0) + draw * 0.06,
    );
    L.group.rotation.set(P.r.x + o.rx + (fL.rx || 0) + (dL.rx || 0) - draw * 1.0 - run * 0.16 + hitJ * 0.3, P.r.y + o.ry + this.lagX * 1.2, P.r.z + o.rz - Math.sin(g) * 0.025 * amp, 'YXZ');
    // Right: the hook gauntlet (shivers and lifts toward the anchor while the reel winds).
    const Q = this.R0, fR = R.fireT < 1 ? track(FIRE, R.fireT) : {}, dR = R.dockT < 1 ? track(DOCK, R.dockT) : {};
    const shake = R.reeling ? Math.sin(t * 63) * 0.0025 : 0;
    R.group.position.set(
      Q.p.x + bobX + this.lagX * 0.6 + shake + draw * 0.05,
      Q.p.y + bobY * 1.1 + breath * 0.8 + this.lagY * 0.5 + (fR.py || 0) + (dR.py || 0) - draw * 0.36 - low * 0.4 + (R.reeling ? 0.03 : 0) - hitJ * 0.04 + shake,
      Q.p.z + (fR.pz || 0) + (dR.pz || 0) + draw * 0.05,
    );
    R.group.rotation.set(Q.r.x + (fR.rx || 0) + (dR.rx || 0) - draw * 0.9 - run * 0.15 + (R.reeling ? 0.45 : 0), Q.r.y + this.lagX * 1.1 + (R.reeling ? -0.12 : 0), Q.r.z + Math.sin(g) * 0.02 * amp, 'YXZ');
    // Fingers: the left fist closes for a strike and relaxes after; the hook hand is a half-open claw,
    // clenched while the reel pulls.
    const wantL = this.act ? 0.92 : 0.32, wantR = R.reeling ? 0.95 : 0.26;
    L.curl += (wantL - L.curl) * Math.min(1, dt * 14);
    R.curl += (wantR - R.curl) * Math.min(1, dt * 14);
    setCurl(L.hand, L.curl + Math.sin(t * 1.3) * 0.015);
    setCurl(R.hand, R.curl + Math.sin(t * 1.3 + 1) * 0.015);
    // A launched hand is drawn in the world; docking pops it back in with a little overshoot.
    for (const a of [L, R]) {
      a.hand.root.visible = !a.out;
      a.hand.root.scale.setScalar(VM_HAND * (a.dockT < 1 ? 0.86 + 0.14 * smooth(a.dockT / 0.6) : 1));
      if (a.out || a.reeling) a.spool.rotation.x += dt * (a.reeling ? 40 : 26);
    }
    // Scalpel: out for every strike and cut (and once as the gauntlets come up), then back into the rail.
    if (this.act) this.bladeHold = 0.25;
    else this.bladeHold = Math.max(0, this.bladeHold - dt);
    const bw = this.act || this.bladeHold > 0 ? 1 : 0;
    this.bladeK += (bw - this.bladeK) * Math.min(1, dt * (bw ? 22 : 9));
    L.blade.position.z = 0.2 - this.bladeK * 0.23;
    L.blade.visible = this.bladeK > 0.02;
  }
}
