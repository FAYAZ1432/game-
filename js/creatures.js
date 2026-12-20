// One creature per chapter. Each one inherits the proven navigation of the arthropod (Monster: prowl,
// search, chase, context steering, stuck watchdog, colliders, burrow exits) and replaces its body, its
// animation and one behaviour rule taken from the biology of its chapter:
//   observer   (ch.1, observation)   : moves only while you are NOT looking at it
//   classifier (ch.2, classification): blind; hunts by the sounds you make (run = heard far away)
//   phage      (ch.3, viruses)       : bursts forward, then stops to "inject" (your window to run)
//   amoeba     (ch.4, protists)      : slow, engulfs, never loses your trail (chemotaxis)
//   fungal     (ch.5, fungi)         : blind, hears footsteps, sheds a cloud of spores
//   jelly      (ch.6, cnidarians)    : floats over obstacles, trailing stinging tentacles
//   worm       (ch.7, annelids)      : travels under the floor (a moving mound) and erupts near you
//   starfish   (ch.9, echinoderms)   : cartwheels on its arms on the straights, crawls flat when slow
// Bodies are built once and reused; instanced/merged parts keep each creature to a handful of draw calls.
import * as THREE from 'three';
import { Monster, MONSTER_LAYER } from './monster.js';
import { V, lerp, UNIT, taperTube, lathe } from './geo.js';
import * as M from './materials.js';
import { clamp } from './util.js';

const PI = Math.PI, TAU = PI * 2;
const _f = V(), _t = V(), _a = V(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _m = new THREE.Matrix4(), _s = V(1, 1, 1), _e = new THREE.Euler();
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const flesh = (c, o = {}) => M.chitin(c, { rough: 0.5, clear: 0.6, bump: 0.6, ...o });

export const CREATURE_INFO = {
  observer: { speed: 1.1, freeze: true, eye: 0x9fd8ff, step: 1.1 },
  classifier: { speed: 0.95, blind: true, eye: 0xffd040, step: 0.7 },
  phage: { speed: 1, burst: true, eye: 0xff8a3a, step: 0.8 },
  amoeba: { speed: 0.74, relentless: true, eye: 0x7affd8, step: 1.6 },
  fungal: { speed: 0.9, blind: true, spores: true, eye: 0xffb040, step: 1.0 },
  jelly: { speed: 0.85, float: 1.55, eye: 0xff6ad8, step: 2.0 },
  worm: { speed: 1.04, burrow: true, eye: 0xff4a2a, step: 0.9 },
  starfish: { speed: 1.12, eye: 0xff6a2a, step: 1.2 },
};

function tubeMesh(parent, pts, r, mat, o = { tubular: 12, radial: 8 }) {
  const m = new THREE.Mesh(taperTube(pts, r, o), mat); m.castShadow = true; parent.add(m); return m;
}
function part(parent, geo, mat, x = 0, y = 0, z = 0, sx = 1, sy = sx, sz = sx) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.castShadow = true; parent.add(m); return m;
}
// Two-bone leg (hip pivot -> knee -> foot) drawn as two scaled cylinders.
function leg(parent, mat, r = 0.05) {
  const g = new THREE.Group();
  const a = part(g, UNIT.cyl, mat, 0, 0, 0, r, 1, r), b = part(g, UNIT.cyl, mat, 0, 0, 0, r * 0.7, 1, r * 0.7);
  const k = part(g, UNIT.sphere, mat, 0, 0, 0, r * 1.3);
  parent.add(g);
  return { g, a, b, k };
}
const _up = V(0, 1, 0);
function bone(m, p, q, r) { // place a unit cylinder between p and q
  _t.subVectors(q, p); const L = _t.length();
  m.position.copy(p).addScaledVector(_t, 0.5);
  m.quaternion.setFromUnitVectors(_up, _t.divideScalar(Math.max(L, 1e-5)));
  m.scale.set(r, L, r);
}
function poseLeg(L, hip, foot, lift, out, r) { // knee bends up and outward
  _a.copy(hip).lerp(foot, 0.5); _a.y += lift; _a.addScaledVector(out, 0.25);
  bone(L.a, hip, _a, r); bone(L.b, _a, foot, r * 0.7); L.k.position.copy(_a);
}

const BUILD = {
  observer() {
    const steel = M.metal(0x2a3038, 0.4), enamel = M.paint(0x1d2a3a, 0.4, 0.4), lens = M.glow(0xbfe8ff, 2.2);
    const B = this.body;
    this.legs3 = [0, 1, 2].map(() => leg(B, steel, 0.045));
    part(B, UNIT.cyl, enamel, 0, 1.55, 0, 0.16, 1.1, 0.16);
    for (let k = 0; k < 5; k++) part(B, UNIT.ring, steel, 0, 1.08 + k * 0.22, 0, 0.18, 0.18, 0.26).rotation.x = PI / 2;
    part(B, UNIT.box, steel, 0, 1.02, 0, 0.6, 0.08, 0.6);
    this.arms = [-1, 1].map((s) => { const g = new THREE.Group(); g.position.set(s * 0.22, 2.0, 0); tubeMesh(g, [V(0, 0, 0), V(s * 0.12, -0.6, 0.1), V(s * 0.08, -1.25, 0.25), V(s * 0.02, -1.55, 0.35)], (t) => lerp(0.035, 0.02, t), steel); for (let c = 0; c < 3; c++) tubeMesh(g, [V(s * 0.02, -1.55, 0.35), V(s * 0.02 + Math.cos(c * 2.1) * 0.07, -1.68, 0.38 + Math.sin(c * 2.1) * 0.07)], 0.012, steel, { tubular: 2, radial: 5 }); B.add(g); return g; });
    const H = this.hd = new THREE.Group(); H.position.set(0, 2.25, 0); B.add(H);
    tubeMesh(H, [V(0, 0, -0.1), V(0, 0.12, 0.12), V(0, 0.18, 0.4)], 0.11, enamel, { tubular: 10, radial: 14 });
    part(H, UNIT.cyl, steel, 0, 0.05, -0.18, 0.13, 0.12, 0.13);
    part(H, UNIT.ring, steel, 0, 0.19, 0.42, 0.13, 0.13, 0.25);
    this.lens = part(H, UNIT.sphereHi, lens, 0, 0.19, 0.44, 0.085, 0.085, 0.03);
    part(H, UNIT.sphere, M.paint(0x050505, 0.2, 0), 0, 0.19, 0.465, 0.035, 0.035, 0.01);
    this.headLocal = V(0, 2.45, 0.45);
  },
  classifier() {
    const wood = M.wood(), brass = M.brass(), dark = M.paint(0x161210, 0.6, 0.2), eye = M.glow(0xffd040, 2.0);
    const B = this.body;
    const cab = this.cab = new THREE.Group(); B.add(cab);
    part(cab, UNIT.box, wood, 0, 0.95, 0, 1.0, 0.85, 1.7);
    for (let i = 0; i < 4; i++) for (const s of [-1, 1]) { part(cab, UNIT.box, dark, s * 0.505, 0.65 + i * 0.2, 0, 0.01, 0.16, 1.55); part(cab, UNIT.box, brass, s * 0.515, 0.73 + i * 0.2, 0.0, 0.02, 0.03, 0.12); }
    this.legs6 = [0, 1, 2, 3, 4, 5].map(() => leg(B, dark, 0.04));
    const N = this.neck = new THREE.Group(); N.position.set(0, 1.35, 0.8); B.add(N);
    tubeMesh(N, [V(0, 0, 0), V(0, 0.35, 0.15), V(0, 0.55, 0.35)], (t) => lerp(0.09, 0.06, t), dark);
    const H = this.hd = new THREE.Group(); H.position.set(0, 0.6, 0.38); N.add(H);
    part(H, UNIT.box, M.paint(0xe8dcc0, 0.8, 0), 0, 0, 0, 0.7, 0.42, 0.04);
    for (let k = 0; k < 4; k++) part(H, UNIT.box, eye, -0.24 + k * 0.16, 0.05 + (k % 2) * 0.06, 0.025, 0.1, 0.02, 0.01);
    for (let k = 0; k < 6; k++) part(H, UNIT.box, dark, 0, -0.14 + k * 0.035 - 0.05, 0.022, 0.55, 0.006, 0.005);
    this.arms = [-1, 1].map((s) => { const g = new THREE.Group(); g.position.set(s * 0.45, 1.25, 0.7); tubeMesh(g, [V(0, 0, 0), V(s * 0.3, -0.2, 0.4), V(s * 0.2, -0.6, 0.85)], (t) => lerp(0.035, 0.02, t), dark); part(g, UNIT.box, M.paint(0xe8dcc0, 0.8, 0), s * 0.2, -0.68, 0.9, 0.28, 0.18, 0.01); B.add(g); return g; });
    this.headLocal = V(0, 1.95, 1.2);
  },
  phage() {
    const prot = flesh(0xb8c8d8, { clear: 0.9, rough: 0.25 }), dark = flesh(0x3a4652), core = M.glow(0xff7a2a, 1.4);
    const B = this.body;
    const H = this.hd = new THREE.Group(); H.position.set(0, 2.35, 0); B.add(H);
    part(H, new THREE.IcosahedronGeometry(0.55, 0), M.glass(0xcfe8ff, 0.35));
    part(H, new THREE.IcosahedronGeometry(0.4, 1), core);
    part(H, UNIT.cyl, dark, 0, -0.6, 0, 0.16, 0.14, 0.16);
    const sh = this.sheath = new THREE.Group(); sh.position.set(0, 1.75, 0); B.add(sh);
    for (let i = 0; i < 9; i++) part(sh, UNIT.ring, prot, 0, -i * 0.07, 0, 0.13, 0.13, 0.28).rotation.x = PI / 2;
    part(sh, UNIT.cyl, dark, 0, -0.3, 0, 0.04, 0.7, 0.04);
    this.plate = part(B, new THREE.CylinderGeometry(0.26, 0.26, 0.07, 6), dark, 0, 1.08, 0);
    this.legs6 = [0, 1, 2, 3, 4, 5].map(() => leg(B, prot, 0.03));
    this.headLocal = V(0, 2.35, 0.3);
  },
  amoeba() {
    const geo = this.blobGeo = new THREE.SphereGeometry(1, 36, 22);
    this.blobBase = Float32Array.from(geo.attributes.position.array);
    const blob = this.blob = part(this.body, geo, M.glass(0xbfe8d8, 0.42), 0, 0.85, 0, 1.25, 0.85, 1.25);
    blob.castShadow = false;
    part(this.body, UNIT.sphereHi, M.glow(0x7a3ad8, 0.8), 0.1, 0.9, -0.1, 0.32);
    const bone = M.paint(0xd8ccb0, 0.7, 0);
    for (let k = 0; k < 6; k++) { const r = part(this.body, UNIT.ring, bone, -0.3, 0.75 + k * 0.08, 0.25, 0.22 - k * 0.012, 0.22 - k * 0.012, 0.1); r.rotation.set(PI / 2, 0, 0.3); }
    part(this.body, UNIT.sphere, bone, -0.3, 1.25, 0.4, 0.14);
    for (const [x, z] of [[0.5, 0.3], [-0.2, -0.5], [0.3, -0.4]]) part(this.body, UNIT.sphere, M.glass(0x8ad8ff, 0.6), x, 0.8, z, 0.14);
    this.headLocal = V(0, 0.9, 1.0);
  },
  fungal() {
    const stalk = flesh(0xd8ccb0, { clear: 0.2, rough: 0.8 }), cap = flesh(0x6a2a14, { clear: 0.6, rough: 0.4 }), gills = M.glow(0xffa040, 0.9), root = flesh(0x8a7a5a, { clear: 0.1 });
    const B = this.body;
    const T = this.torso = new THREE.Group(); B.add(T);
    tubeMesh(T, [V(0, 0.9, -0.1), V(0, 1.5, 0.05), V(0, 2.0, 0.25), V(0, 2.3, 0.45)], (t) => lerp(0.28, 0.16, t), stalk, { tubular: 16, radial: 12 });
    const C = this.hd = new THREE.Group(); C.position.set(0, 2.35, 0.5); C.rotation.x = 0.35; T.add(C);
    part(C, lathe([[0, 0.45], [0.4, 0.4], [0.85, 0.2], [1.0, 0.0], [0.95, -0.04], [0.2, 0.0]], { alongZ: false, segments: 36 }), cap);
    part(C, lathe([[0.95, -0.03], [0.6, -0.08], [0.2, -0.05], [0, -0.04]], { alongZ: false, segments: 36 }), gills);
    this.legs2 = [-1, 1].map(() => leg(B, root, 0.09));
    this.arms = [-1, 1].map((s) => { const g = new THREE.Group(); g.position.set(s * 0.25, 1.9, 0.3); for (let k = 0; k < 3; k++) tubeMesh(g, [V(0, 0, 0), V(s * (0.25 + k * 0.08), -0.5, 0.25), V(s * (0.2 + k * 0.1), -1.2, 0.35 + k * 0.05), V(s * (0.15 + k * 0.12), -1.7 - k * 0.1, 0.3)], (t) => lerp(0.05, 0.008, t), root, { tubular: 14, radial: 5 }); T.add(g); return g; });
    const n = 180, pos = new Float32Array(n * 3);
    this.sporeSeed = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { this.sporeSeed[i * 3] = Math.random() * TAU; this.sporeSeed[i * 3 + 1] = Math.random(); this.sporeSeed[i * 3 + 2] = 0.6 + Math.random() * 2.2; }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.spores = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffe0a0, size: 0.05, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.spores.frustumCulled = false;
    this.root.add(this.spores);
    this.headLocal = V(0, 2.3, 0.7);
  },
  jelly() {
    const bellM = M.glass(0xd8a8ff, 0.4), rim = M.glow(0xff6ad8, 1.6), arm = M.glass(0xffc8f0, 0.5);
    const B = this.body;
    const bell = this.bell = new THREE.Group(); bell.position.y = 1.6; B.add(bell);
    part(bell, lathe([[0, 0.55], [0.5, 0.48], [0.9, 0.2], [1.0, -0.05], [0.94, -0.06], [0.5, 0.15], [0, 0.18]], { alongZ: false, segments: 40 }), bellM).castShadow = false;
    part(bell, UNIT.ring, rim, 0, -0.05, 0, 0.97, 0.97, 0.12).rotation.x = PI / 2;
    for (let k = 0; k < 4; k++) { const a = k / 4 * TAU + 0.4; part(bell, UNIT.ring, M.glow(0xff9ae8, 1.0), Math.cos(a) * 0.3, 0.25, Math.sin(a) * 0.3, 0.16, 0.16, 0.18).rotation.x = PI / 2; }
    for (let k = 0; k < 4; k++) { const a = k / 4 * TAU, pts = []; for (let i = 0; i <= 8; i++) pts.push(V(Math.cos(a) * (0.1 + i * 0.02) + Math.sin(i + k) * 0.08, -i * 0.16, Math.sin(a) * (0.1 + i * 0.02))); tubeMesh(bell, pts, (t) => lerp(0.08, 0.02, t), arm, { tubular: 18, radial: 6 }).castShadow = false; }
    this.tN = 14; this.tB = 12;
    this.tent = new THREE.InstancedMesh(UNIT.sphere, M.glow(0xffd8ff, 0.7), this.tN * this.tB);
    this.tent.frustumCulled = false;
    this.root.add(this.tent);
    this.tentP = Array.from({ length: this.tN * this.tB }, () => V());
    this.headLocal = V(0, 1.6, 0);
  },
  worm() {
    const skin = flesh(0xa85a5a, { clear: 0.8, rough: 0.35, bump: 0.9 }), maw = M.glow(0xff3a1a, 1.4), tooth = M.paint(0xe8dcc0, 0.4, 0);
    this.wN = 30;
    this.wSeg = new THREE.InstancedMesh(UNIT.sphereHi, skin, this.wN);
    this.wSeg.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.wN * 3), 3);
    for (let i = 0; i < this.wN; i++) this.wSeg.setColorAt(i, new THREE.Color(i > 5 && i < 9 ? 0xffb090 : 0xffffff));
    this.wSeg.frustumCulled = false; this.wSeg.castShadow = true;
    this.root.add(this.wSeg);
    const H = this.hd = new THREE.Group(); this.root.add(H);
    part(H, UNIT.ring, flesh(0x7a3a3a), 0, 0, 0.2, 0.42, 0.42, 0.5);
    part(H, UNIT.sphere, maw, 0, 0, 0.12, 0.3, 0.3, 0.1);
    for (let k = 0; k < 14; k++) { const a = k / 14 * TAU, c = new THREE.Mesh(UNIT.cone, tooth); c.position.set(Math.cos(a) * 0.36, Math.sin(a) * 0.36, 0.28); c.scale.set(0.035, 0.18, 0.035); c.lookAt(0, 0, 0.9); c.rotateX(PI / 2); H.add(c); }
    this.mound = part(this.root, UNIT.sphere, M.paint(0x2a2018, 0.95, 0), 0, 0, 0, 0.9, 0.18, 1.3);
    this.mound.visible = false;
    this.under = 0;
    this.headLocal = null;   // head follows the chain
  },
  starfish() {
    const skin = flesh(0xc8541e, { clear: 0.3, bump: 1.4, rough: 0.6 }), spine = flesh(0xf2c88a), feet = M.glow(0xffb070, 0.6);
    const D = this.disc = new THREE.Group(); this.body.add(D);
    part(D, UNIT.sphereHi, skin, 0, 0, 0, 0.42, 0.22, 0.42);
    part(D, UNIT.sphere, M.glow(0xff3a1a, 1.2), 0, -0.2, 0, 0.12, 0.04, 0.12);
    this.armsS = [];
    for (let k = 0; k < 5; k++) {
      const a = k / 5 * TAU, g = new THREE.Group(); g.rotation.y = -a; D.add(g);
      const pts = []; for (let i = 0; i <= 7; i++) pts.push(V(i * 0.19, Math.sin(i * 0.5) * 0.04, 0));
      tubeMesh(g, pts, (t) => lerp(0.3, 0.05, t), skin, { tubular: 20, radial: 12 });
      for (let i = 1; i < 7; i++) { const c = new THREE.Mesh(UNIT.cone, spine); c.position.set(i * 0.19, lerp(0.26, 0.05, i / 7), 0); c.scale.set(0.03, 0.14, 0.03); g.add(c); for (const s of [-1, 1]) { const f = new THREE.Mesh(UNIT.sphere, feet); f.position.set(i * 0.19, -lerp(0.22, 0.04, i / 7), s * lerp(0.12, 0.03, i / 7)); f.scale.setScalar(0.035); g.add(f); } }
      this.armsS.push(g);
    }
    this.roll = 0; this.upK = 0;
    this.headLocal = null;
  },
};

const POSE = {
  observer(dt, target, dist, mv) {
    if (this.frozen > 0.5) return;     // perfectly still while watched
    const ph = this.gaitPh = (this.gaitPh || 0) + mv * 1.6;
    for (let k = 0; k < 3; k++) {
      const a = k / 3 * TAU + PI / 6, hip = V(Math.sin(a) * 0.18, 1.02, Math.cos(a) * 0.18);
      const sw = Math.sin(ph + k * TAU / 3), foot = V(Math.sin(a) * 0.75 + Math.sin(this.heading) * 0, 0.02 + Math.max(0, sw) * 0.18, Math.cos(a) * 0.75 + sw * 0.3);
      poseLeg(this.legs3[k], hip, foot, 0.25, V(Math.sin(a), 0, Math.cos(a)), 0.045);
    }
    this.arms.forEach((g, i) => { g.rotation.x = Math.sin(ph * 0.5 + i * PI) * 0.15 - 0.1; g.rotation.z = (i ? -1 : 1) * 0.05; });
    this.hd.rotation.y = damp(this.hd.rotation.y, clamp(this._yawTo(target), -1, 1), 5, dt);
    this.hd.rotation.x = Math.sin(this.time * 7.3) * 0.04 * (this.speed > 0.2 ? 1 : 0.2);
    this.lens.material.emissiveIntensity = 1.6 + Math.sin(this.time * 3) * 0.5;
  },
  classifier(dt, target, dist, mv) {
    const ph = this.gaitPh = (this.gaitPh || 0) + mv * 3.2;
    for (let k = 0; k < 6; k++) {
      const s = k < 3 ? -1 : 1, i = k % 3, hz = -0.6 + i * 0.6, hip = V(s * 0.5, 0.72, hz);
      const sw = Math.sin(ph + (i + (s > 0 ? 1 : 0)) * PI), foot = V(s * 1.05, Math.max(0, sw) * 0.2, hz + sw * 0.25);
      poseLeg(this.legs6[k], hip, foot, 0.35, V(s, 0, 0), 0.04);
    }
    this.cab.position.y = Math.abs(Math.sin(ph)) * 0.04;
    const scan = Math.sin(this.time * 1.7) * 0.7 * (this.state === 'search' ? 1.4 : 1);
    this.neck.rotation.y = damp(this.neck.rotation.y, this.state === 'chase' ? clamp(this._yawTo(target), -0.8, 0.8) : scan, 4, dt);
    this.hd.rotation.z = Math.sin(this.time * 2.3) * 0.15;
    this.arms.forEach((g, i) => { g.rotation.x = Math.sin(ph * 0.5 + i * PI) * 0.25; });
  },
  phage(dt, target, dist, mv) {
    const inj = this.injecting ? 1 : 0;
    this.injK = damp(this.injK || 0, inj, 6, dt);
    const lower = this.injK * 0.45;
    this.hd.position.y = 2.35 - lower; this.sheath.position.y = 1.75 - lower; this.sheath.scale.y = 1 - this.injK * 0.55; this.plate.position.y = 1.08 - lower * 0.6;
    this.hd.rotation.y += dt * (0.4 + (1 - this.injK) * 1.2);
    const ph = this.gaitPh = (this.gaitPh || 0) + mv * 2.6;
    for (let k = 0; k < 6; k++) {
      const a = k / 6 * TAU, d = V(Math.sin(a), 0, Math.cos(a)), hip = V(d.x * 0.24, 1.08 - lower * 0.6, d.z * 0.24);
      const sw = Math.sin(ph + (k % 2) * PI), spread = 1.15 - this.injK * 0.3;
      const foot = V(d.x * spread, Math.max(0, sw) * 0.25, d.z * spread + sw * 0.25);
      poseLeg(this.legs6[k], hip, foot, 0.5, d, 0.03);
    }
  },
  amoeba(dt, target, dist, mv) {
    const p = this.blobGeo.attributes.position, b = this.blobBase, t = this.time, fwd = clamp(this.speed / 3, 0, 1);
    for (let i = 0; i < p.count; i++) {
      const x = b[i * 3], y = b[i * 3 + 1], z = b[i * 3 + 2];
      const w = 1 + 0.12 * Math.sin(x * 3 + t * 1.7) * Math.cos(z * 2.5 + t * 1.3) + 0.08 * Math.sin(y * 4 + t * 2.1);
      const lobe = Math.max(0, z) ** 3 * (0.45 + 0.25 * Math.sin(t * 1.1 + x * 2)) * fwd + Math.max(0, Math.cos(Math.atan2(x, z) * 3 + t * 0.6)) ** 6 * 0.25;
      p.setXYZ(i, x * w, Math.max(-0.95, y * w), z * (w + lobe));
    }
    p.needsUpdate = true;
    this.blobGeo.computeVertexNormals();
    this.blob.scale.y = 0.85 + Math.sin(t * 2.2) * 0.04;
  },
  fungal(dt, target, dist, mv) {
    const ph = this.gaitPh = (this.gaitPh || 0) + mv * 1.4;
    this.torso.rotation.z = Math.sin(ph) * 0.12; this.torso.rotation.x = 0.06 + Math.abs(Math.sin(ph)) * 0.08;
    for (let k = 0; k < 2; k++) {
      const s = k ? 1 : -1, hip = V(s * 0.2, 1.0, -0.05), sw = Math.sin(ph + k * PI);
      poseLeg(this.legs2[k], hip, V(s * 0.4, Math.max(0, sw) * 0.25, sw * 0.55), 0.3, V(s, 0, 0.3), 0.09);
    }
    this.arms.forEach((g, i) => { g.rotation.x = Math.sin(ph + i) * 0.2 + 0.1; });
    this.hd.rotation.y = Math.sin(this.time * 0.9) * 0.3;
    const sp = this.spores.geometry.attributes.position, sd = this.sporeSeed, h = this.segs[0];
    for (let i = 0; i < sp.count; i++) {
      const a = sd[i * 3] + this.time * 0.25, life = (sd[i * 3 + 1] + this.time * 0.12) % 1, r = sd[i * 3 + 2] * (0.4 + life);
      sp.setXYZ(i, h.x + Math.cos(a) * r, this._gy0 + 2.2 + life * 1.2 - life * life * 2.2, h.z + Math.sin(a) * r);
    }
    sp.needsUpdate = true;
  },
  jelly(dt, target, dist, mv) {
    const t = this.time, pulse = Math.sin(t * 3.4);
    this.bell.scale.set(1 + pulse * 0.07, 1 - pulse * 0.1, 1 + pulse * 0.07);
    this.bell.position.y = this.beh.float + Math.sin(t * 1.3) * 0.18;
    this.bell.rotation.z = Math.sin(t * 0.8) * 0.08;
    const b = this.body, base = this._gy0, hx = b.position.x, hz = b.position.z, top = base + this.bell.position.y - 0.05;
    for (let k = 0; k < this.tN; k++) {
      const a = k / this.tN * TAU, rx = Math.cos(a) * 0.9, rz = Math.sin(a) * 0.9;
      for (let i = 0; i < this.tB; i++) {
        const j = k * this.tB + i, p = this.tentP[j];
        const tx = hx + rx * (1 - i * 0.03) - Math.sin(this.heading) * i * 0.06 * clamp(this.speed, 0, 3);
        const tz = hz + rz * (1 - i * 0.03) - Math.cos(this.heading) * i * 0.06 * clamp(this.speed, 0, 3);
        const ty = Math.max(base + 0.05, top - i * 0.15);
        if (!this._tentInit) p.set(tx, ty, tz);
        p.x = damp(p.x, tx + Math.sin(t * 1.6 + i * 0.6 + k) * 0.08 * i * 0.2, 9 - i * 0.6, dt); p.z = damp(p.z, tz + Math.cos(t * 1.4 + i * 0.5 + k) * 0.08 * i * 0.2, 9 - i * 0.6, dt); p.y = damp(p.y, ty, 10, dt);
        _m.compose(p, _q.identity(), _s.setScalar(0.03 - i * 0.0015));
        this.tent.setMatrixAt(j, _m);
      }
    }
    this._tentInit = true;
    this.tent.instanceMatrix.needsUpdate = true;
  },
  worm(dt, target, dist) {
    const B = this.beh, hunting = this.state === 'chase' || this.state === 'search' || this.state === 'prowl' || this.state === 'leave';
    const wantUnder = B.burrow && hunting && dist > 6.5 && this.state !== 'burrow';
    const was = this.under;
    this.under = damp(this.under, wantUnder ? 1 : 0, wantUnder ? 2.2 : 5, dt);
    if (was > 0.5 && this.under <= 0.5) this.events.push('erupt');
    const sink = this.under * 2.2, N = this.wN, segs = this.segs;
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1) * (segs.length - 1), i0 = Math.floor(u), i1 = Math.min(segs.length - 1, i0 + 1), f = u - i0;
      _a.copy(segs[i0]).lerp(segs[i1], f);
      const r = 0.55 * (i < 3 ? 0.8 + i * 0.07 : lerp(1, 0.45, (i - 3) / (N - 3)));
      const rear = i < 6 && this.state === 'chase' && dist < 4 ? (6 - i) * 0.18 : 0;
      _a.y = this._ground(_a.x, _a.z) + r * 0.85 - sink + rear + Math.sin(this.time * 6 - i * 0.6) * 0.05;
      if (i < N - 1) { const v = (i + 1) / (N - 1) * (segs.length - 1), j0 = Math.floor(v), j1 = Math.min(segs.length - 1, j0 + 1); _t.copy(segs[j0]).lerp(segs[j1], v - j0); }
      const yaw = Math.atan2(_a.x - _t.x, _a.z - _t.z);
      _m.compose(_a, _q.setFromEuler(_e.set(0, yaw, 0)), _s.set(r, r * 0.95, r * 0.75));
      this.wSeg.setMatrixAt(i, _m);
      if (i === 0) { this.hd.position.copy(_a); this.hd.rotation.set(-rear * 0.25, this.heading, 0); }
    }
    this.wSeg.instanceMatrix.needsUpdate = true;
    this.mound.visible = this.under > 0.4;
    if (this.mound.visible) { const h = segs[0]; this.mound.position.set(h.x, this._ground(h.x, h.z) + 0.02, h.z); this.mound.rotation.y = this.heading; this.mound.scale.y = 0.12 + Math.sin(this.time * 9) * 0.03; }
  },
  starfish(dt, target, dist, mv) {
    const rolling = this.speed > 2.4 && this.state !== 'prowl';
    this.upK = damp(this.upK, rolling ? 1 : 0, 3, dt);
    this.roll += mv / 1.25;
    const D = this.disc;
    // flat: disc normal up; upright: normal points sideways (perpendicular to heading), rolling about it
    _q.setFromEuler(_e.set(0, 0, 0));
    _q2.setFromEuler(_e.set(0, 0, PI / 2)).multiply(new THREE.Quaternion().setFromEuler(_e.set(0, -this.roll, 0)));
    D.quaternion.slerpQuaternions(_q, _q2, this.upK);
    D.position.set(0, lerp(0.32, 1.3, this.upK), 0);
    D.rotation.y += 0;
    this.armsS.forEach((g, k) => { g.rotation.z = (1 - this.upK) * Math.sin(this.time * 2.2 + k * 1.3) * 0.18 + this.upK * 0.05; });
  },
};

export class Creature extends Monster {
  constructor(scene, type) {
    super(scene);
    this.type = type;
    this.beh = CREATURE_INFO[type];
    this.body = new THREE.Group();
    this.root.add(this.body);
    BUILD[type].call(this);
    this.eyeLight.color.setHex(this.beh.eye);
    this.frozen = 0; this.noise = 0.4; this._dt = 1 / 60; this._gy0 = 0;
    this.root.traverse((o) => { if (o.isMesh || o.isPoints) o.layers.set(MONSTER_LAYER); });
  }
  // The arthropod's body is not built for these creatures.
  _buildBody() {}
  _buildTail() {}
  _buildHead() { this.head = new THREE.Group(); this.root.add(this.head); }

  _yawTo(p) {
    if (!p) return 0;
    const h = this.segs[0];
    let a = Math.atan2(p.x - h.x, p.z - h.z) - this.heading;
    return Math.atan2(Math.sin(a), Math.cos(a));
  }
  // Is the player's camera looking at it (and nothing in between)?
  _watched(player, colliders) {
    const cam = Creature.camera;
    if (!cam) return false;
    const h = this.segs[0];
    cam.getWorldDirection(_f);
    _t.set(h.x - cam.position.x, this._gy0 + 1.6 - cam.position.y, h.z - cam.position.z);
    const L = _t.length();
    if (L > 32) return false;
    _t.divideScalar(Math.max(L, 1e-4));
    if (_f.dot(_t) < 0.78) return false;
    return super.sees(player, colliders, false);
  }
  sees(p, colliders, low = false) {
    if (!this.beh.blind) return super.sees(p, colliders, low);
    const h = this.segs[0], d = Math.hypot(p.x - h.x, p.z - h.z), n = this.noise;
    if (d < 2.4) return true;                                   // it feels you
    if (n > 0.7) return d < 15;                                  // running / landing a jump: heard far away
    if (n > 0.3) return d < 6.5 && super.sees(p, colliders, low); // walking: heard close by
    return false;                                               // crouched / still: silent
  }
  lose(p) { if (this.beh.relentless) return; super.lose(p); }   // the amoeba follows your chemical trail
  spawn(pos, dir) {
    super.spawn(pos, dir);
    this.frozen = 0; this.injecting = false; this.burstT = 0; this.under = this.beh.burrow ? 1 : 0; this._tentInit = false;
    this.root.visible = true;
  }

  update(dt, player, colliders, vel = null) {
    if (this.state === 'hidden') return Infinity;
    this._dt = dt;
    const B = this.beh;
    let k = B.speed;
    if (B.freeze) {
      const w = (this.state === 'chase' || this.state === 'search' || this.state === 'prowl') && this._watched(player, colliders);
      this.frozen = w ? Math.min(1, this.frozen + dt * 10) : Math.max(0, this.frozen - dt * 3);
      if (this.frozen > 0.5) k = 0.0001;
    }
    if (B.burst) {
      this.burstT += dt;
      const c = this.burstT % 3.1;
      const inj = c > 2.0;
      if (inj && !this.injecting) this.events.push('inject');
      this.injecting = inj;
      k *= inj ? 0.1 : 1.4;
    }
    return super.update(dt * k, player, colliders, vel);
  }

  // Replaces the arthropod's segmented pose (super.update() calls it every frame).
  _pose(_dtScaled, target, dist = 10) {
    const dt = this._dt || 1 / 60, h = this.segs[0];
    const gy = this._gy0 = this._ground(h.x, h.z);
    const mv = this._px === undefined ? 0 : Math.hypot(h.x - this._px, h.z - this._pz);
    this._px = h.x; this._pz = h.z;
    this.gaitD = (this.gaitD || 0) + mv;
    if (this.gaitD > this.beh.step) { this.gaitD = 0; if (!(this.beh.burrow && this.under > 0.5)) this.footfalls++; }
    this.body.position.set(h.x, gy, h.z);
    this.body.rotation.y = this.heading;
    POSE[this.type].call(this, dt, target, dist, mv);
    if (this.headLocal) {
      this.body.updateMatrix();
      this.head.position.copy(this.headLocal).applyMatrix4(this.body.matrix);
    } else if (this.type === 'worm') this.head.position.copy(this.hd.position);
    else this.head.position.set(h.x, gy + (this.disc ? this.disc.position.y : 1), h.z);
    for (const p of this._rp) p.copy(this.head.position);
    if (this.mats?.eye) this.mouthOpen = 0;
  }
}

// One cached instance per type (built on first use, then shown/hidden like the arthropod).
const cache = new Map();
export function creatureFor(type, scene) {
  if (!CREATURE_INFO[type]) return null;
  if (!cache.has(type)) cache.set(type, new Creature(scene, type));
  return cache.get(type);
}
