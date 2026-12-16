// The giant arthropod: a rearing centipede/scorpion hybrid with pincers, mandibles,
// glowing compound eyes and 2 legs per segment. Built once and reused (shown/hidden).
// Body plates and legs are InstancedMeshes => ~12 draw calls for the whole creature.
import * as THREE from 'three';
import { V, lerp, UNIT, taperTube, lathe, bake, ball, ellipsoid, spike, mesh } from './geo.js';
import * as M from './materials.js';
import { MONSTER, PLAYER, FIGHT } from './config.js';
import { clamp } from './util.js';

export const MONSTER_LAYER = 1;
const PI = Math.PI;
const _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _s = new THREE.Vector3(), _d = new THREE.Vector3();
const _hip = V(), _rest = V(), _tgt = V(), _foot = V(), _ank = V(), _knee = V(), _dir = V(), _bend = V(), _rh = V(), _t = V();
const _bx = V(), _by = V(), _bz = V();
const UP = V(0, 1, 0);
const SIDES = [-1, 1];
// Final-hall fight states (corridor chases use emerge -> chase -> pinned).
// lure / grapple: the teacher's sacrifice (it charges him, then holds him in its jaws, rearing up).
const FIGHT_STATES = new Set(['stalk', 'windup', 'lunge', 'recover', 'stunned', 'lure', 'grapple', 'dying', 'dead']);
const GAIT = {
  WAVE: 0.13,      // retrograde metachronal wave: phase lag per segment (cycles), left/right in antiphase
  FOOT_Y: 0.02,    // claw tip clearance above the ground
};
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const frac = (x) => x - Math.floor(x);
const smooth = (x) => x * x * (3 - 2 * x);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

function bakeGeo(build) {
  const g = new THREE.Group();
  build(g);
  const b = bake(g, { shadows: true });
  const geos = b.children.map((m) => m.geometry);
  return geos[0];
}

export class Monster {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.root.visible = false;
    scene.add(this.root);
    this.N = MONSTER.SEGMENTS;
    this.state = 'hidden';
    this.time = 0;
    this.speed = 0;
    this.heading = 0;
    this.segs = Array.from({ length: this.N }, () => V());
    this.segH = Array.from({ length: this.N }, (_, i) => (i === 0 ? 1.45 : i === 1 ? 1.15 : i === 2 ? 0.9 : 0.72 - i * 0.012));
    this.segW = Array.from({ length: this.N }, (_, i) => lerp(0.62, 0.3, Math.pow(i / (this.N - 1), 1.3)));
    this.mats = {
      shell: M.chitin(0x1a0c07, { rough: 0.3, clear: 1, clearRough: 0.12, bump: 0.8, sheen: 0.3, sheenColor: 0x7a2a10 }),
      under: M.chitin(0x4a2a18, { rough: 0.55, clear: 0.4 }),
      leg: M.chitin(0x241208, { rough: 0.35, clear: 1, bump: 0.9 }),
      joint: M.chitin(0x52261a, { rough: 0.5 }),   // pale-ish arthrodial membrane at the joints
      fang: M.chitin(0x0a0503, { rough: 0.18, clear: 1, emissive: 0x200000 }),
      eye: M.eye(0x0c0101, 0xc0140a).clone(),       // dark glossy ommatidia, deep inner glow
      glowVein: M.glow(0xff3a10, 1.6).clone(), // own copy: its glow pulses with the breathing
    };
    this.mats.eye.emissiveIntensity = 0.5;
    this._buildBody();
    this._buildHead();
    this._buildTail();
    this.eyeLight = new THREE.PointLight(0xff2a10, 0, 7, 2);
    this.head.add(this.eyeLight);
    this.eyeLight.position.set(0, -0.15, 1.15); // ahead of the jaws: lights the prey/floor, not its own face
    this.mouthOpen = 0;
    this.groundAt = null; // world height hook (curbs / plaza outdoors), set by main
    // Rendered spine (chain + undulation) and per-segment frames, preallocated (no per-frame garbage).
    const vecs = () => Array.from({ length: this.N }, () => V());
    this._rp = vecs(); this._hf = vecs(); this._fw = vecs(); this._rt = vecs(); this._up = vecs();
    this._qs = Array.from({ length: this.N }, () => new THREE.Quaternion());
    // World-space footholds: each leg stays planted until the gait wave lifts it into a swing arc.
    this.legs = Array.from({ length: this.N * 2 }, (_, k) => ({
      foot: V(), from: V(), t: -1, dur: 0.1, lift: 0.1, stance: true, jit: (((k * 7919) % 97) / 97 - 0.5) * 0.06,
    }));
    this.antSt = [0, 1].map(() => ({ x: 0, y: 0, vx: 0, vy: 0 }));
    this.turnRate = 0; this.headYaw = 0; this.headPitch = 0; this.flail = 0; this.closeK = 0;
    this.gaitPh = 0; this.wavePh = 0; this.breathPh = 0; this.prevDesired = null;
    this.footfalls = 0;
    // Fight: health, rear-up before a lunge, death collapse, hit flash, weak-point glow (eye ability).
    this.hp = 0; this.maxHp = FIGHT.HP; this.rearK = 0; this.down = 0; this.hurtT = 0; this.weakGlow = 0;
    this.orbit = 1; this.nextAttack = 2; this.windupT = FIGHT.WINDUP; this.events = [];
    // Own render layer: the camera, the flashlight and the lamp spots see it, while the moon's large
    // cached shadow map (static street only) does not have to be re-rendered every chase frame.
    this.root.traverse((o) => { if (o.isMesh) o.layers.set(MONSTER_LAYER); });
  }

  _buildBody() {
    const N = this.N;
    // Tergite: dorsal dome with an overlapping (imbricated) posterior lip, a median keel, scattered
    // tubercles, sensory bristles and spines; glowing seams; underside (sternite) separate.
    const plateGeo = bakeGeo((g) => {
      const sh = this.mats.shell;
      mesh(g, new THREE.SphereGeometry(1, 40, 16, 0, PI * 2, 0, PI / 2), sh, V(0, 0, 0), V(1, 0.55, 0.62));
      const onDome = (u, v) => { // u: around (0 = +x), v: 0 rim .. 1 top
        const y = 0.55 * Math.sin(v * PI / 2), rr = Math.cos(v * PI / 2);
        return { p: V(Math.cos(u) * rr, y, Math.sin(u) * rr * 0.62), n: V(Math.cos(u) * rr / 1, y / 0.3, Math.sin(u) * rr / 0.38).normalize() };
      };
      // Posterior lip: thick rolled margin overhanging the next plate.
      const lip = [];
      for (let k = 0; k <= 16; k++) { const u = PI * 1.04 + (k / 16) * PI * 0.92; const q = onDome(u, 0.2).p; lip.push(V(q.x * 1.02, q.y - 0.02, q.z * 1.06)); }
      g.add(new THREE.Mesh(taperTube(lip, (t) => 0.05 + 0.025 * Math.sin(PI * t), { tubular: 32, radial: 8 }), sh));
      // Median keel.
      g.add(new THREE.Mesh(taperTube([V(0, 0.5, 0.5), V(0, 0.565, 0.1), V(0, 0.55, -0.3), V(0, 0.42, -0.55)], (t) => 0.035 * Math.sin(PI * t) + 0.01, { tubular: 20, radial: 6 }), sh));
      // Tubercles (low warty bumps) + bristles.
      const bump = new THREE.SphereGeometry(1, 10, 6);
      let seed = 3;
      const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
      for (let k = 0; k < 14; k++) {
        const d = onDome(rnd() * PI * 2, 0.25 + rnd() * 0.6);
        const r = 0.035 + rnd() * 0.04;
        mesh(g, bump, sh, d.p.clone().addScaledVector(d.n, -r * 0.35), V(r, r * 0.6, r));
      }
      for (let k = 0; k < 30; k++) {
        const d = onDome(rnd() * PI * 2, 0.15 + rnd() * 0.75);
        const tip = d.p.clone().addScaledVector(d.n, 0.13 + rnd() * 0.1).add(V(0, 0, -0.06));
        spike(g, d.p, tip, 0.008 + rnd() * 0.006, sh);
      }
      spike(g, V(0, 0.48, -0.1), V(0, 0.95, -0.45), 0.09, sh);
      for (const s of [-1, 1]) {
        spike(g, V(s * 0.85, 0.12, 0), V(s * 1.45, 0.3, -0.3), 0.08, sh);
        spike(g, V(s * 0.45, 0.42, 0), V(s * 0.6, 0.75, -0.25), 0.05, sh);
      }
    });
    const seamGeo = new THREE.TorusGeometry(1, 0.03, 6, 40, PI); // faint glowing intersegmental membrane
    const underGeo = bakeGeo((g) => mesh(g, new THREE.SphereGeometry(1, 28, 10, 0, PI * 2, PI / 2, PI / 2), this.mats.under, V(0, 0, 0), V(0.95, 0.4, 0.58)));
    this.plates = new THREE.InstancedMesh(plateGeo, this.mats.shell, N);
    this.seams = new THREE.InstancedMesh(seamGeo, this.mats.glowVein, N);
    this.unders = new THREE.InstancedMesh(underGeo, this.mats.under, N);
    // Legs: femur / tibia / tarsus unit geometries along +Y (0..1), spines baked in.
    const seg = (spines) => bakeGeo((g) => {
      // Podomere with a flared distal rim (sclerite margin) + spines + a ring of fine setae.
      mesh(g, lathe([[0, -0.02], [0.9, 0.04], [1.15, 0.35], [0.85, 0.8], [0.95, 0.93], [0.6, 1.0], [0, 1.02]], { alongZ: false, segments: 14, samples: 20 }), this.mats.leg);
      for (let i = 0; i < spines; i++) { const y = 0.2 + i * 0.18; spike(g, V(0.8, y, 0), V(1.9, y + 0.15, 0), 0.18, this.mats.leg); }
      for (let k = 0; k < 14; k++) {
        const a = k * 2.4, y = 0.12 + (k / 14) * 0.75, r = 1.02 - Math.abs(y - 0.35) * 0.3;
        spike(g, V(Math.cos(a) * r, y, Math.sin(a) * r), V(Math.cos(a) * (r + 0.9), y + 0.12, Math.sin(a) * (r + 0.9)), 0.06, this.mats.leg);
      }
    });
    const tarsus = bakeGeo((g) => mesh(g, lathe([[0, 0], [0.8, 0.05], [0.6, 0.6], [0.15, 1.0], [0, 1.0]], { alongZ: false, segments: 10, samples: 12 }), this.mats.leg));
    const LEGS = N * 2;
    this.femur = new THREE.InstancedMesh(seg(4), this.mats.leg, LEGS);
    this.tibia = new THREE.InstancedMesh(seg(3), this.mats.leg, LEGS);
    this.tarsus = new THREE.InstancedMesh(tarsus, this.mats.leg, LEGS);
    this.knees = new THREE.InstancedMesh(UNIT.sphere, this.mats.joint, LEGS * 2);
    for (const im of [this.plates, this.seams, this.unders, this.femur, this.tibia, this.tarsus, this.knees]) {
      im.frustumCulled = false; // positions are world-space; bounds change every frame
      im.castShadow = im !== this.seams;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.root.add(im);
    }
  }

  _buildHead() {
    const head = new THREE.Group();
    const sh = this.mats.shell;
    const g = new THREE.Group();
    // Head capsule
    mesh(g, lathe([[0, -0.45], [0.35, -0.38], [0.55, -0.1], [0.52, 0.25], [0.3, 0.5], [0, 0.56]], { segments: 40 }), sh, V(0, 0, 0), V(1, 0.7, 1));
    // Crown horns
    for (const s of [-1, 1]) {
      g.add(new THREE.Mesh(taperTube([V(s * 0.25, 0.2, 0.05), V(s * 0.45, 0.55, -0.15), V(s * 0.5, 0.85, -0.5)], (t) => lerp(0.08, 0.005, t), { tubular: 16, radial: 10 }), sh));
      // Compound eyes (big faceted, glowing)
      mesh(g, UNIT.eye, this.mats.eye, V(s * 0.38, 0.14, 0.3), V(0.2, 0.17, 0.22));
      for (let k = 0; k < 3; k++) ball(g, V(s * (0.12 + k * 0.06), 0.33 - k * 0.03, 0.42), 0.035, this.mats.eye, true);
      // Pedipalp arms (static part)
      g.add(new THREE.Mesh(taperTube([V(s * 0.42, -0.2, 0.25), V(s * 0.95, -0.05, 0.55), V(s * 0.9, -0.15, 1.05)], (t) => lerp(0.12, 0.09, t), { tubular: 16, radial: 12 }), sh));
      ball(g, V(s * 0.95, -0.05, 0.55), 0.13, this.mats.joint);
      for (let k = 0; k < 4; k++) spike(g, V(s * (0.6 + k * 0.1), -0.05 + k * 0.03, 0.4 + k * 0.08), V(s * (0.7 + k * 0.1), 0.15, 0.35 + k * 0.08), 0.03, sh);
    }
    // Ventral seam glow
    g.add(new THREE.Mesh(taperTube([V(0, -0.3, -0.35), V(0, -0.36, 0.1), V(0, -0.3, 0.45)], 0.02, { tubular: 12, radial: 6 }), this.mats.glowVein));
    const baked = bake(g);
    head.add(baked);

    // Movable parts: mandibles + claw fingers + antennae
    this.mandibles = [];
    for (const s of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(s * 0.2, -0.22, 0.48);
      const mg = new THREE.Group();
      mg.add(new THREE.Mesh(taperTube([V(0, 0, 0), V(s * 0.12, -0.05, 0.25), V(-s * 0.12, -0.08, 0.45)], (t) => lerp(0.075, 0.008, t), { tubular: 16, radial: 10 }), this.mats.fang));
      for (let k = 1; k < 5; k++) spike(mg, V(s * 0.06 * (1 - k * 0.25), -0.05, 0.08 * k), V(-s * 0.05, -0.06, 0.08 * k + 0.02), 0.02, this.mats.fang);
      pivot.add(bake(mg));
      pivot.userData.side = s;
      head.add(pivot);
      this.mandibles.push(pivot);
    }
    this.claws = [];
    for (const s of [-1, 1]) {
      const base = new THREE.Group();
      base.position.set(s * 0.9, -0.15, 1.05);
      const palm = new THREE.Group();
      mesh(palm, UNIT.sphereHi, sh, V(0, 0, 0.18), V(0.2, 0.17, 0.32));
      palm.add(new THREE.Mesh(taperTube([V(-s * 0.06, 0, 0.42), V(-s * 0.1, 0, 0.7), V(-s * 0.02, -0.02, 0.95)], (t) => lerp(0.09, 0.01, t), { tubular: 14, radial: 10 }), sh));
      for (let k = 1; k < 5; k++) spike(palm, V(-s * 0.08, 0, 0.42 + k * 0.1), V(s * 0.02, 0, 0.44 + k * 0.1), 0.02, this.mats.fang);
      base.add(bake(palm));
      const finger = new THREE.Group();
      finger.position.set(s * 0.08, 0, 0.42);
      const fg = new THREE.Group();
      fg.add(new THREE.Mesh(taperTube([V(0, 0, 0), V(s * 0.08, 0, 0.28), V(-s * 0.02, -0.02, 0.52)], (t) => lerp(0.085, 0.01, t), { tubular: 14, radial: 10 }), sh));
      for (let k = 1; k < 5; k++) spike(fg, V(s * 0.02, 0, k * 0.1), V(-s * 0.06, 0, k * 0.1 + 0.02), 0.02, this.mats.fang);
      finger.add(bake(fg));
      finger.userData.side = s;
      base.add(finger);
      head.add(base);
      this.claws.push({ base, finger, side: s });
    }
    // Antennae: bead-like flagellomeres (annuli) on a tapering shaft, baked to one mesh each.
    this.antennae = [];
    for (const s of [-1, 1]) {
      const piv = new THREE.Group();
      piv.position.set(s * 0.15, 0.3, 0.42);
      const ag = new THREE.Group();
      const geo = taperTube([V(0, 0, 0), V(s * 0.4, 0.6, 0.6), V(s * 0.9, 0.9, 0.9), V(s * 1.5, 0.7, 1.1)], (t) => lerp(0.035, 0.006, t), { tubular: 40, radial: 8 });
      ag.add(new THREE.Mesh(geo, this.mats.leg));
      const c = geo.userData.curve;
      for (let k = 1; k < 26; k++) { const t = k / 26; ball(ag, c.getPointAt(t), lerp(0.035, 0.006, t) * 1.22, this.mats.leg); } // flagellomeres
      ball(ag, V(0, 0, 0), 0.06, this.mats.joint); // scape socket
      piv.add(bake(ag));
      head.add(piv);
      this.antennae.push(piv);
    }
    head.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });
    this.head = head;
    this.root.add(head);
  }

  _buildTail() {
    const g = new THREE.Group();
    const pts = [V(0, 0, 0), V(0, 0.35, -0.4), V(0, 1.0, -0.55), V(0, 1.5, -0.2), V(0, 1.55, 0.25)];
    const curve = new THREE.CatmullRomCurve3(pts);
    for (let i = 0; i < 5; i++) {
      const a = curve.getPointAt(i / 5), b = curve.getPointAt((i + 0.9) / 5);
      g.add(new THREE.Mesh(taperTube([a, a.clone().lerp(b, 0.5), b], (t) => lerp(0.2, 0.14, i / 5) * (0.85 + 0.25 * Math.sin(PI * t)), { tubular: 10, radial: 14 }), this.mats.shell));
      ball(g, b, lerp(0.18, 0.12, i / 5), this.mats.joint);
    }
    const e = curve.getPointAt(1);
    ellipsoid(g, e.clone().add(V(0, 0, 0.1)), 0.18, 0.16, 0.24, M.chitin(0x3a0a04, { rough: 0.25, clear: 1, emissive: 0x400800, emissiveIntensity: 1 }));
    g.add(new THREE.Mesh(taperTube([e.clone().add(V(0, 0, 0.3)), e.clone().add(V(0, -0.15, 0.55)), e.clone().add(V(0, -0.45, 0.6))], (t) => lerp(0.07, 0.004, t), { tubular: 14, radial: 10 }), this.mats.fang));
    this.tail = bake(g);
    this.root.add(this.tail);
  }

  // Place the body in a straight line from `pos` back along -dir (so it can emerge from a wall).
  spawn(pos, dir) {
    this.heading = Math.atan2(dir.x, dir.z);
    for (let i = 0; i < this.N; i++) this.segs[i].copy(pos).addScaledVector(dir, -i * MONSTER.SPACING);
    this.state = 'emerge';
    this.stateT = 0;
    this.speed = 0;
    this.root.visible = true;
    this.eyeLight.intensity = 3;
    this.pinned = 0;
    this.stunT = 0; this.slowT = 0; this.confuseT = 0; this.slowK = 1;
    this.opening = false;
    this.rearK = 0; this.down = 0; this.hurtT = 0; this.events.length = 0;
    this.hp = this.maxHp = FIGHT.HP;
    this.mats.shell.emissive.setRGB(0, 0, 0);
    this.turnRate = 0; this.headYaw = 0; this.headPitch = 0; this.flail = 0; this.closeK = 0;
    this.gaitPh = Math.random(); this.wavePh = Math.random() * 6; this.breathPh = 0; this.prevDesired = null;
    for (const a of this.antSt) { a.x = a.y = a.vx = a.vy = 0; }
    this._plant = true; // first pose drops every foot straight onto its neutral foothold
    this._pose(0);
  }

  // ----- Player actions -----
  stun(t) {
    this.stunT = Math.max(this.stunT, t);
    if (FIGHT_STATES.has(this.state) && this.state !== 'dying' && this.state !== 'dead') { this.state = 'stunned'; this.stateT = 0; }
  }
  get disabled() { return this.stunT > 0 || this.state === 'dying' || this.state === 'dead'; }
  get fighting() { return FIGHT_STATES.has(this.state); }
  get alive() { return this.state !== 'hidden' && this.state !== 'dying' && this.state !== 'dead'; }

  // Final hall: circle the prey, rear up, lunge, recover. Health drops with knife hits.
  startFight() {
    this.hp = this.maxHp = FIGHT.HP;
    this.state = 'stalk'; this.stateT = 0;
    this.nextAttack = 2.2 + Math.random();
    this.stunT = 0; this.down = 0; this.rearK = 0; this.orbit = Math.random() < 0.5 ? -1 : 1;
  }
  // The teacher draws it away: it charges `target` (a live position) and seizes him on contact.
  lure(target) {
    if (!this.alive) return;
    this.lureT = target;
    this.state = 'lure'; this.stateT = 0; this.stunT = 0; this.prevDesired = null;
  }
  // Returns the remaining health; at 0 the monster thrashes, then dies.
  hurt(dmg) {
    if (!this.alive) return this.hp;
    this.hp = Math.max(0, this.hp - dmg);
    this.hurtT = 0.22;
    if (this.hp <= 0) { this.state = 'dying'; this.stateT = 0; this.speed = Math.min(this.speed, 3); this.events.push('dying'); }
    return this.hp;
  }
  // Knife test: nearest body part inside the slash cone. Head = armoured; body rings = soft membranes.
  hitTest(origin, dir, range, arc) {
    if (this.state === 'hidden' || this.state === 'dead') return null;
    let best = null, bestScore = Infinity;
    const test = (p, r, seg) => {
      _t.subVectors(p, origin);
      const d = _t.length();
      if (d > range + r || d < 1e-4) return;
      const ang = Math.acos(clamp(_t.dot(dir) / d, -1, 1));
      if (ang > arc + Math.atan2(r, d)) return;
      const score = d + ang * 2;
      if (score < bestScore) { bestScore = score; best = { seg, weak: seg > 0 || this.state === 'grapple', point: p.clone(), dist: d }; }
    };
    test(this.head.position, 0.55, 0);
    for (let i = 1; i < this.N; i++) test(this._rp[i], this.segW[i] * 0.9, i);
    return best;
  }

  hide() {
    this.state = 'hidden';
    this.root.visible = false;
    this.eyeLight.intensity = 0;
  }

  pin() { // crushed by collapse / door
    if (this.state === 'hidden') return;
    this.state = 'pinned';
    this.stateT = 0;
  }

  get headPos() { return this.segs[0]; }

  _ground(x, z) { return this.groundAt ? this.groundAt(x, z) : 0; }

  // Steering with obstacle avoidance; returns distance to player. The heading is driven through a
  // damped turn rate (proportional + bearing feed-forward) so it arcs smoothly instead of snapping,
  // with the same top turn speed as before (MONSTER.TURN) so the chase balance is unchanged.
  update(dt, player, colliders, vel = null) {
    if (this.state === 'hidden') return Infinity;
    this.time += dt;
    this.stateT += dt;
    const head = this.segs[0];
    const tpx = player.x - head.x, tpz = player.z - head.z;
    const dist = Math.hypot(tpx, tpz);

    if (this.state === 'emerge') {
      this.speed = 2.2;
      this.turnRate = damp(this.turnRate, 0, 8, dt);
      if (this.stateT > MONSTER.ROAR_TIME) { this.state = 'chase'; this.speed = MONSTER.START_SPEED; }
    } else if (this.state === 'chase') {
      this.stunT = Math.max(0, this.stunT - dt);
      this.slowT = Math.max(0, this.slowT - dt);
      this.confuseT = Math.max(0, this.confuseT - dt);
      // Fair pursuit: closes in from far away, eases off a little once on your heels, always below a
      // sprint (PLAYER.RUN). It aims slightly ahead of your motion, so cutting around pedestals works.
      const cap = dist > MONSTER.FAR ? MONSTER.CATCHUP : dist < MONSTER.NEAR ? MONSTER.CLOSE_SPEED : MONSTER.MAX_SPEED;
      this.speed = this.speed > cap ? Math.max(cap, this.speed - 3 * dt) : Math.min(cap, this.speed + MONSTER.RAMP * dt);
      if (this.stunT > 0) this.speed = Math.max(0, this.speed - 20 * dt);
      else if (this.slowT > 0) {
        const cap = MONSTER.MAX_SPEED * this.slowK; // webbed legs: brakes hard (not instantly) to the cap
        if (this.speed > cap) this.speed = Math.max(cap, this.speed - 16 * dt);
      }
      let ax = tpx, az = tpz;
      if (vel && dist > 2) { const lead = Math.min(MONSTER.LEAD, dist / Math.max(1, this.speed) * 0.5); ax += vel.x * lead; az += vel.z * lead; }
      this._steer(dt, Math.atan2(ax, az), MONSTER.TURN * (dist < 4 ? 1.6 : 1) * (this.stunT > 0 ? 0.3 : 1), colliders);
    } else if (FIGHT_STATES.has(this.state)) {
      this._fight(dt, player, tpx, tpz, dist, colliders);
    } else if (this.state === 'pinned') {
      this.speed = Math.max(0, this.speed - 12 * dt);
      this.turnRate = damp(this.turnRate, 0, 6, dt);
    }

    if (this.state !== 'pinned' && this.state !== 'dead') {
      head.x += Math.sin(this.heading) * this.speed * dt;
      head.z += Math.cos(this.heading) * this.speed * dt;
      if (this.state === 'chase' || FIGHT_STATES.has(this.state)) {
        const hit = this._collide(head, 0.55, colliders);
        // A lunge that slams into a column or wall leaves it dazed.
        if (hit && this.state === 'lunge' && this.stateT > 0.12) { this.stun(1.4); this.events.push('crash'); }
      }
    }
    // Follow-the-leader chain: pulled taut behind the head, never telescoping below 72 % spacing.
    const SP = MONSTER.SPACING, MIN = SP * 0.72;
    for (let i = 1; i < this.N; i++) {
      const a = this.segs[i - 1], b = this.segs[i];
      _d.set(b.x - a.x, 0, b.z - a.z);
      const l = _d.length();
      if (l > SP) { _d.multiplyScalar(SP / l); b.x = a.x + _d.x; b.z = a.z + _d.z; }
      else if (l < MIN && l > 1e-5) { _d.multiplyScalar(MIN / l); b.x = a.x + _d.x; b.z = a.z + _d.z; }
    }
    this._pose(dt, player, dist);
    return dist;
  }

  _collide(p, r, colliders) {
    let hit = false;
    for (const c of colliders) {
      if (c.soft) continue;
      const cx = Math.max(c.minX, Math.min(p.x, c.maxX)), cz = Math.max(c.minZ, Math.min(p.z, c.maxZ));
      const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
      if (d2 < r * r) {
        const d = Math.sqrt(d2) || 0.0001;
        p.x = cx + (dx / d) * r; p.z = cz + (dz / d) * r;
        hit = true;
      }
    }
    return hit;
  }

  // Heading control: probe ahead and bend around obstacles, then a damped turn rate (proportional +
  // bearing feed-forward) so it arcs smoothly instead of snapping.
  _steer(dt, desired, maxTurn, colliders, avoid = true) {
    const head = this.segs[0];
    let avoiding = false;
    if (avoid) {
      const prx = head.x + Math.sin(this.heading) * 1.6, prz = head.z + Math.cos(this.heading) * 1.6;
      for (const c of colliders) {
        if (c.wall || c.soft) continue;
        if (prx > c.minX - 0.6 && prx < c.maxX + 0.6 && prz > c.minZ - 0.6 && prz < c.maxZ + 0.6) {
          const cx = (c.minX + c.maxX) / 2, cz = (c.minZ + c.maxZ) / 2;
          const side = Math.sign((cx - head.x) * Math.cos(this.heading) - (cz - head.z) * Math.sin(this.heading)) || 1;
          desired = this.heading + side * 1.2;
          avoiding = true;
          break;
        }
      }
    }
    let ff = 0;
    if (!avoiding && this.prevDesired !== null && dt > 0) ff = clamp(wrap(desired - this.prevDesired) / dt, -maxTurn, maxTurn);
    this.prevDesired = avoiding ? null : desired;
    const want = clamp(wrap(desired - this.heading) * 7 + ff, -maxTurn, maxTurn);
    this.turnRate = damp(this.turnRate, want, 14, dt);
    this.heading += this.turnRate * dt;
  }

  // Fight AI. stalk: circle at ~4.6 m; windup: rear up (the tell); lunge: straight charge; recover:
  // slow and exposed; stunned (parry / crash): flails; dying: thrashes, then lies still.
  _fight(dt, player, tpx, tpz, dist, colliders) {
    const head = this.segs[0], bearing = Math.atan2(tpx, tpz);
    this.stunT = Math.max(0, this.stunT - dt);
    let target = 0;
    switch (this.state) {
      case 'stalk': {
        const R = 4.6, ang = Math.atan2(-tpx, -tpz) + this.orbit * 0.6;
        const gx = player.x + Math.sin(ang) * R, gz = player.z + Math.cos(ang) * R;
        const dx = gx - head.x, dz = gz - head.z, dd = Math.hypot(dx, dz);
        this._steer(dt, Math.atan2(dx, dz), MONSTER.TURN * 1.3, colliders);
        target = clamp(dd * 1.3, 1.4, 4.4);
        if (Math.random() < dt * 0.22) this.orbit *= -1;
        this.nextAttack -= dt;
        if ((this.nextAttack <= 0 && dist < 9) || dist < 2.3) {
          this.state = 'windup'; this.stateT = 0;
          this.windupT = dist < 2.3 ? 0.62 : FIGHT.WINDUP;
          this.events.push('windup');
        }
        break;
      }
      case 'windup':
        this._steer(dt, bearing, MONSTER.TURN * 1.8, colliders, false);
        target = 0;
        if (this.stateT >= this.windupT) {
          this.state = 'lunge'; this.stateT = 0;
          this.heading = bearing; this.turnRate = 0; this.prevDesired = null;
          this.speed = FIGHT.LUNGE_SPEED;
          this.events.push('lunge');
        }
        break;
      case 'lunge':
        this._steer(dt, bearing, 0.5, colliders, false); // commits to the charge: barely tracks
        target = FIGHT.LUNGE_SPEED;
        if (this.stateT >= FIGHT.LUNGE_TIME) { this.state = 'recover'; this.stateT = 0; }
        break;
      case 'recover':
        this._steer(dt, bearing, MONSTER.TURN * 0.5, colliders);
        target = 0.7;
        if (this.stateT >= FIGHT.RECOVER) { this.state = 'stalk'; this.stateT = 0; this.nextAttack = 1.6 + Math.random() * 1.8; }
        break;
      case 'stunned':
        this.turnRate = damp(this.turnRate, 0, 6, dt);
        target = 0;
        if (this.stunT <= 0) { this.state = 'recover'; this.stateT = FIGHT.RECOVER * 0.4; }
        break;
      case 'lure': { // charging the teacher
        const L = this.lureT, dx = L.x - head.x, dz = L.z - head.z, dd = Math.hypot(dx, dz);
        this._steer(dt, Math.atan2(dx, dz), MONSTER.TURN * 2.2, colliders);
        target = dd > 3 ? 7.5 : 3.5;
        if (dd < 1.85) { this.state = 'grapple'; this.stateT = 0; this.speed = 0; this.events.push('grab'); }
        break;
      }
      case 'grapple': { // holding him: rears over him, thrashing, its soft underside exposed
        const L = this.lureT;
        this._steer(dt, Math.atan2(L.x - head.x, L.z - head.z), 1.5, colliders, false);
        target = 0;
        break;
      }
      case 'dying':
        this.turnRate = damp(this.turnRate, Math.sin(this.time * 7) * 1.5, 5, dt);
        this.heading += this.turnRate * dt;
        target = 0;
        if (this.stateT > 2.6) { this.state = 'dead'; this.stateT = 0; this.events.push('dead'); }
        break;
      default: target = 0;
    }
    this.speed = this.state === 'lunge' ? target : damp(this.speed, target, this.state === 'stunned' ? 8 : 4, dt);
  }

  // Write segment transforms + legs into the instanced meshes.
  //  * Spine: the follow-the-leader chain plus a lateral undulation wave travelling head -> tail whose
  //    amplitude grows with speed (as in fast centipedes), a raised, swaying fore-body, gait bob and breathing.
  //  * Legs: real footholds. Each foot stays planted in world space during stance and is lifted along a
  //    swing arc to a predicted foothold when the retrograde metachronal wave reaches it, so the feet never
  //    slide. Cadence = speed / step length; overstretched legs take an emergency step.
  //  * 3-bone legs: femur/tibia solved by two-bone IK to an ankle held above the claw, knees up.
  _pose(dt, player, dist = 10) {
    const N = this.N, t = this.time, spd = this.speed, SP = MONSTER.SPACING;
    const sp = clamp(spd / MONSTER.MAX_SPEED, 0, 1);
    const agit = this.state === 'pinned' || this.stunT > 0 || this.state === 'dying' || this.state === 'grapple';
    const st = this.state;
    this.flail = damp(this.flail, agit ? 1 : 0, 5, dt);
    this.closeK = damp(this.closeK, st === 'windup' || st === 'grapple' || ((st === 'chase' || st === 'stalk' || st === 'recover') && !agit && dist < 4) ? 1 : 0, 4, dt);
    this.rearK = damp(this.rearK, st === 'windup' ? 1 : st === 'grapple' ? 0.8 : st === 'lunge' ? 0.45 : 0, st === 'windup' || st === 'grapple' ? 3.2 : 6, dt);
    this.down = st === 'dying' ? Math.min(0.7, this.down + dt * 0.25) : st === 'dead' ? damp(this.down, 1, 3, dt) : 0;
    this.hurtT = Math.max(0, this.hurtT - dt);
    const stepLen = clamp(0.3 + spd * 0.13, 0.3, 1.0);
    const freq = Math.max(0.8, spd / stepLen);
    const duty = 0.72 - 0.22 * sp;                // stance fraction drops when running
    this.gaitPh += dt * freq;
    this.wavePh += dt * (1.0 + spd * 1.25);
    this.breathPh += dt * (agit ? 5.5 : this.state === 'chase' ? 2.2 + sp * 1.6 : 1.4);
    const und = 0.03 + 0.16 * sp * sp;
    const writhe = agit ? Math.sin(t * 25) * 0.12 * this.flail : 0;
    const sinH = Math.sin(this.heading), cosH = Math.cos(this.heading);

    // 1) Rendered spine.
    for (let i = 0; i < N; i++) {
      const p = this.segs[i], f = this._hf[i];
      if (i === 0) f.set(sinH, 0, cosH);
      else {
        f.set(this.segs[i - 1].x - p.x, 0, this.segs[i - 1].z - p.z);
        const l = f.length();
        if (l > 1e-5) f.multiplyScalar(1 / l); else f.copy(this._hf[i - 1]);
      }
      const env = smooth(clamp(i / 3, 0, 1)); // the reared head stays steady, aimed at the prey
      const lat = und * env * Math.sin(this.wavePh - i * 0.62)
        + (i < 2 ? (1 - i * 0.5) * 0.07 * Math.sin(t * 0.9) * (1 - sp * 0.6) : 0);
      const rear = (i === 0 ? 0.18 * this.closeK + 0.05 * Math.sin(t * 1.3) : i === 1 ? 0.09 * this.closeK : 0)
        + this.rearK * (i === 0 ? 1.15 : i === 1 ? 0.7 : i === 2 ? 0.32 : i === 3 ? 0.1 : 0);
      const bob = 0.022 * Math.sin(this.gaitPh * PI * 4 - i * 0.8) * (0.3 + sp);
      const br = 0.012 * Math.sin(this.breathPh - i * 0.35);
      const x = p.x + f.z * lat, z = p.z - f.x * lat;
      this._rp[i].set(x, this._ground(x, z) + (this.segH[i] + rear + bob + br) * (1 - 0.72 * this.down) + writhe * (i % 2 ? 1 : -1), z);
    }

    // 2) Segment frames (plates follow the wave, the rise of the fore-body and bank into turns).
    const bank = clamp(-this.turnRate * spd * 0.05, -0.22, 0.22);
    for (let i = 0; i < N; i++) {
      const pos = this._rp[i], fw = this._fw[i], rt = this._rt[i], up = this._up[i];
      let hx, hz, dy, hl;
      if (i === 0) { hx = sinH; hz = cosH; dy = 0.3; hl = SP; }
      else { const a = this._rp[i - 1]; hx = a.x - pos.x; hz = a.z - pos.z; dy = a.y - pos.y; hl = Math.hypot(hx, hz) || 1e-5; hx /= hl; hz /= hl; }
      const pitch = Math.atan2(dy, hl) * 0.6, cp = Math.cos(pitch);
      fw.set(hx * cp, Math.sin(pitch), hz * cp);
      rt.set(hz, 0, -hx);                                  // cross(UP, fw) for a horizontal fw
      up.crossVectors(fw, rt).normalize();
      const b = bank * smooth(clamp(i / 2, 0, 1)), cb = Math.cos(b), sb = Math.sin(b);
      _t.copy(rt).multiplyScalar(cb).addScaledVector(up, sb);
      up.multiplyScalar(cb).addScaledVector(rt, -sb);
      rt.copy(_t);
      const q = this._qs[i].setFromRotationMatrix(_m.makeBasis(rt, up, fw));
      const w = this.segW[i], brs = Math.sin(this.breathPh - i * 0.35);
      _s.set(w * (1 + 0.025 * brs), w * 0.9 * (1 + 0.045 * brs), SP * 1.25);
      _m.compose(pos, q, _s); this.plates.setMatrixAt(i, _m);
      _s.set(w * (1 + 0.03 * brs), w * 0.9 * (1 + 0.05 * brs), SP * 1.2);
      _m.compose(pos, q, _s); this.unders.setMatrixAt(i, _m);
      const wg = this.weakGlow;
      _s.set(w * 0.74 * (1 + 0.18 * wg), w * 0.38 * (1 + 0.5 * wg), w * 0.8);  // hugs the dome cross-section at the posterior margin
      _t.copy(pos).addScaledVector(fw, -SP * 0.55);
      _m.compose(_t, q, _s); this.seams.setMatrixAt(i, _m);
    }

    // 3) Legs.
    let li = 0, ki = 0;
    const vx = sinH * spd, vz = cosH * spd, plant = this._plant;
    for (let i = 0; i < N; i++) {
      const pos = this._rp[i], hf = this._hf[i], fw = this._fw[i], rt = this._rt[i], up = this._up[i];
      const w = this.segW[i], reach = 1.25 * (0.6 + w);
      const L1 = reach * 0.5, L2 = reach * 0.6, L3 = reach * 0.24; // femur / tibia / tarsus
      _rh.set(hf.z, 0, -hf.x);                             // horizontal right
      const splay = (0.14 - 0.32 * (i / (N - 1))) * reach; // front legs reach forward, rear legs trail
      for (const s of SIDES) {
        const leg = this.legs[li];
        _hip.copy(pos).addScaledVector(rt, s * w * 0.85).addScaledVector(up, -w * 0.15);
        _rest.set(pos.x, 0, pos.z).addScaledVector(_rh, s * reach * 1.3).addScaledVector(hf, splay); // sprawled
        if (i < 2) {
          // Raised fore-legs: grope and paw in the air toward the prey (no footholds).
          const paw = t * (3 + sp * 4) + s * 1.3 + i * 0.8;
          leg.foot.copy(_rest).addScaledVector(hf, 0.5 + 0.16 * Math.sin(paw) + 0.25 * this.closeK);
          leg.foot.y = this._ground(_rest.x, _rest.z) + 0.35 + 0.13 * Math.max(0, Math.cos(paw)) + 0.3 * this.closeK;
          leg.t = -1;
        } else if (plant) {
          leg.foot.copy(_rest); leg.foot.y = this._ground(_rest.x, _rest.z) + GAIT.FOOT_Y;
          leg.t = -1; leg.stance = true;
        } else {
          const u = frac(this.gaitPh - i * GAIT.WAVE - (s > 0 ? 0.5 : 0) + leg.jit);
          const inSwing = u < 1 - duty;
          if (leg.t < 0) {
            const dx = leg.foot.x - _hip.x, dz = leg.foot.z - _hip.z;
            const over = dx * dx + dz * dz > (reach * 1.6) ** 2;
            if ((inSwing && leg.stance) || over) {
              const lead = (1 - duty) / freq + (duty / freq) * 0.5;
              const ex = _rest.x + vx * lead - leg.foot.x, ez = _rest.z + vz * lead - leg.foot.z;
              const d = Math.hypot(ex, ez);
              if (d > 0.05 || over) {
                leg.from.copy(leg.foot);
                leg.t = 0;
                leg.dur = over ? 0.12 : clamp((1 - duty) / freq, 0.06, 0.35);
                leg.lift = clamp(0.06 + d * 0.35, 0.06, 0.34);
              }
            }
          }
          leg.stance = !inSwing;
          if (leg.t >= 0) {
            leg.t = Math.min(1, leg.t + (dt > 0 ? dt / leg.dur : 0));
            const remain = (1 - leg.t) * leg.dur + (duty / freq) * 0.5; // land so mid-stance sits under the hip
            _tgt.copy(_rest); _tgt.x += vx * remain; _tgt.z += vz * remain;
            _tgt.y = this._ground(_tgt.x, _tgt.z) + GAIT.FOOT_Y;
            const e = smooth(leg.t), arc = Math.sin(PI * leg.t);
            leg.foot.lerpVectors(leg.from, _tgt, e);
            leg.foot.y += arc * leg.lift;
            leg.foot.addScaledVector(_rh, s * arc * 0.06);   // swing out around the body wall
            if (leg.t >= 1) { leg.t = -1; leg.foot.copy(_tgt); this.footfalls++; }
          }
        }
        // Pinned / stunned: legs scrabble and convulse around their footholds.
        _foot.copy(leg.foot);
        if (this.flail > 0.001 && i >= 2) {
          const k = li * 1.9;
          _t.copy(_rest).addScaledVector(hf, 0.3 * Math.sin(t * 14 + k));
          _t.y = this._ground(_rest.x, _rest.z) + 0.22 + 0.3 * Math.max(0, Math.sin(t * 19 + k * 1.4));
          _foot.lerp(_t, this.flail);
        }
        // Dead: legs curl up under the body.
        if (this.down > 0.01) {
          _t.copy(_hip).addScaledVector(_rh, s * reach * 0.35); _t.y = _hip.y - 0.05;
          _foot.lerp(_t, this.down * (this.state === 'dead' ? 0.8 : 0.35));
        }
        // Tarsus stands on its claw: ankle above the foot, leaning toward the body.
        _ank.set(_hip.x - _foot.x, 0, _hip.z - _foot.z).normalize().multiplyScalar(0.38);
        _ank.y = 1;
        _ank.normalize().multiplyScalar(L3).add(_foot);
        // Two-bone IK hip -> ankle, knee bent upward (orthogonal to the leg line, in the vertical plane).
        _dir.subVectors(_ank, _hip);
        const dl = _dir.length() || 1e-5;
        _dir.multiplyScalar(1 / dl);
        const d = clamp(dl, Math.abs(L1 - L2) + 0.01, L1 + L2 - 0.01);
        const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d);
        const h = Math.sqrt(Math.max(1e-4, L1 * L1 - a * a));
        _bend.copy(UP).addScaledVector(_dir, -_dir.y);
        if (_bend.lengthSq() < 1e-6) _bend.copy(_rh).multiplyScalar(s);
        _bend.normalize().addScaledVector(_rh, s * 0.25).normalize(); // knees splay slightly outward
        _knee.copy(_hip).addScaledVector(_dir, a).addScaledVector(_bend, h);
        _ank.copy(_hip).addScaledVector(_dir, d);                     // reached ankle (== target unless overstretched)
        this._bone(this.femur, li, _hip, _knee, w * 0.11, fw);
        this._bone(this.tibia, li, _knee, _ank, w * 0.08, fw);
        this._bone(this.tarsus, li, _ank, _foot, w * 0.06, fw);
        _m.compose(_knee, _q.identity(), _s.setScalar(w * 0.12)); this.knees.setMatrixAt(ki++, _m);
        _m.compose(_ank, _q, _s.setScalar(w * 0.08)); this.knees.setMatrixAt(ki++, _m);
        li++;
      }
    }
    this._plant = false;
    for (const im of [this.plates, this.seams, this.unders, this.femur, this.tibia, this.tarsus, this.knees]) im.instanceMatrix.needsUpdate = true;

    // 4) Head: ahead of segment 0, yawing toward the prey ahead of the body and pitching to look at it,
    //    with short threat jabs when close (visual only; the catch test uses segs[0]).
    const p0 = this._rp[0], f0 = this._fw[0];
    const jab = this.closeK * Math.pow(Math.max(0, Math.sin(t * 5.5)), 6) * 0.15 * clamp((dist - 1.6) / 1.0, 0, 1);
    const hp = this.head.position.copy(p0).addScaledVector(f0, 0.55 + jab);
    hp.y += 0.15;
    const bearing = player ? Math.atan2(player.x - hp.x, player.z - hp.z) : this.heading;
    this.headYaw = damp(this.headYaw, this.state === 'chase' && !agit ? clamp(wrap(bearing - this.heading), -0.6, 0.6) : 0, 6, dt);
    const look = player ? Math.atan2(PLAYER.EYE - hp.y, Math.max(1, dist)) * 0.8 : 0;
    this.headPitch = damp(this.headPitch, look, 5, dt);
    this.head.rotation.set(-this.headPitch + writhe + 0.03 * Math.sin(this.breathPh), this.heading + this.headYaw, Math.sin(t * 3) * 0.05 + bank * 0.5, 'YXZ');

    // 5) Tail: continues the body wave; arches forward over the back and jabs when the prey is close.
    const pt = this._rp[N - 1];
    this.tail.position.copy(pt);
    this.tail.quaternion.copy(this._qs[N - 1]);
    this.tail.rotateY(und * 1.8 * Math.sin(this.wavePh - N * 0.62));
    this.tail.rotateX(Math.sin(t * 2.5) * 0.12 + this.closeK * (0.25 + Math.pow(Math.max(0, Math.sin(t * 4 + 1)), 8) * 0.4));

    // 6) Mouthparts / claws (faster snapping when close) and spring-damped antennae (sniffing sweeps,
    //    lag behind head turns).
    const close = dist < 4 ? 1 : 0;
    const snap = (Math.sin(t * (close ? 14 : 5)) * 0.5 + 0.5);
    for (const m of this.mandibles) m.rotation.y = m.userData.side * (0.15 + snap * 0.45);
    for (const c of this.claws) {
      c.finger.rotation.y = c.side * (0.1 + (Math.sin(t * (close ? 10 : 3) + c.side) * 0.5 + 0.5) * 0.6);
      c.base.rotation.x = -0.15 + Math.sin(t * 2 + c.side) * 0.12 - this.closeK * 0.3;
    }
    for (let k = 0; k < 2; k++) {
      const st = this.antSt[k], sd = k ? 1 : -1;
      const tx = 0.18 * Math.sin(t * 1.9 + k * 1.7) + 0.08 * Math.sin(t * 4.3 + k) - this.closeK * 0.25;
      const ty = 0.22 * Math.sin(t * 1.3 + k * 2.1) - this.turnRate * 0.22 - this.headYaw * 0.3 + sd * this.flail * 0.2 * Math.sin(t * 21 + k);
      if (dt > 0) {
        st.vx += ((tx - st.x) * 70 - st.vx * 9) * dt; st.x += st.vx * dt;
        st.vy += ((ty - st.y) * 70 - st.vy * 9) * dt; st.y += st.vy * dt;
      }
      this.antennae[k].rotation.set(st.x, st.y, 0);
    }
    const dead = st === 'dead' || st === 'dying';
    this.eyeLight.intensity = dead ? Math.max(0, 0.5 * (1 - this.down)) : this.stunT > 0 ? 0.5 : 1.7 + Math.sin(t * 9) * 0.5;
    this.mats.glowVein.emissiveIntensity = dead ? 0.05 + 0.4 * (1 - this.down)
      : (agit ? 0.4 : 0.6) + 0.4 * (0.5 + 0.5 * Math.sin(this.breathPh)) + this.weakGlow * (1.6 + 0.9 * Math.sin(t * 6));
    const hk = this.hurtT / 0.22;
    this.mats.shell.emissive.setRGB(0.55 * hk, 0.04 * hk, 0.01 * hk);
  }

  // Oriented podomere: +Y along the bone, spines (+X) facing backward along the body.
  _bone(im, i, a, b, r, fw) {
    _by.subVectors(b, a);
    const len = _by.length() || 1e-5;
    _by.multiplyScalar(1 / len);
    _bx.copy(fw).addScaledVector(_by, -fw.dot(_by)).negate();
    if (_bx.lengthSq() < 1e-6) _bx.set(1, 0, 0);
    _bx.normalize();
    _bz.crossVectors(_bx, _by);
    _m.makeBasis(_bx, _by, _bz).scale(_s.set(r, len, r)).setPosition(a);
    im.setMatrixAt(i, _m);
  }
}
