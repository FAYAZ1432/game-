// Professor Youssef: a procedural old curator in a lab coat (bald crown with white hair, full white
// beard, round glasses, walking cane, brass lantern). Hierarchical rig of baked parts animated in code:
// breathing, head look-at, talking jaw, gestures (give the tools, raise the lantern, point, push),
// old-man walk with cane taps, run, fall and a dying pose. Lantern light = a pooled PointLight.
import * as THREE from 'three';
import { V, lathe, taperTube, bake, UNIT } from './geo.js';
import * as M from './materials.js';
import { clamp } from './util.js';

const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const _v = new THREE.Vector3(), _w = new THREE.Vector3();

function mats() {
  return {
    coat: new THREE.MeshPhysicalMaterial({ color: 0xe4e0d4, roughness: 0.82, sheen: 0.6, sheenColor: new THREE.Color(0xffffff), sheenRoughness: 0.7 }),
    coatDark: new THREE.MeshPhysicalMaterial({ color: 0xc9c4b6, roughness: 0.85, sheen: 0.4, sheenColor: new THREE.Color(0xffffff) }),
    shirt: new THREE.MeshStandardMaterial({ color: 0x8fa0b2, roughness: 0.8 }),
    tie: new THREE.MeshStandardMaterial({ color: 0x5a1a1a, roughness: 0.6 }),
    trousers: new THREE.MeshStandardMaterial({ color: 0x2b2e33, roughness: 0.86 }),
    shoes: new THREE.MeshPhysicalMaterial({ color: 0x2a1a10, roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.3 }),
    skin: new THREE.MeshPhysicalMaterial({ color: 0xc69676, roughness: 0.55, sheen: 0.3, sheenColor: new THREE.Color(0xffb595), sheenRoughness: 0.6 }),
    hair: new THREE.MeshStandardMaterial({ color: 0xe9e6df, roughness: 0.92 }),
    iris: new THREE.MeshStandardMaterial({ color: 0x2a1c12, roughness: 0.15 }),
    white: new THREE.MeshStandardMaterial({ color: 0xeeeae2, roughness: 0.3 }),
    frame: new THREE.MeshStandardMaterial({ color: 0x8a6f3a, metalness: 1, roughness: 0.32 }),
    lens: new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.02, transmission: 0, transparent: true, opacity: 0.18, depthWrite: false }),
    wood: new THREE.MeshStandardMaterial({ color: 0x4a2c16, roughness: 0.45 }),
    brass: new THREE.MeshStandardMaterial({ color: 0xb08d57, metalness: 1, roughness: 0.32 }),
    flame: new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 1.9, 0.8) }),
    glassL: new THREE.MeshPhysicalMaterial({ color: 0xffe0b0, roughness: 0.1, transparent: true, opacity: 0.35, emissive: new THREE.Color(0xffa040), emissiveIntensity: 0.6, depthWrite: false }),
    blade: new THREE.MeshStandardMaterial({ color: 0xcfd4d8, metalness: 1, roughness: 0.2 }),
  };
}

const mk = (g, m, p, s, r) => { const o = new THREE.Mesh(g, m); if (p) o.position.copy(p); if (s) o.scale.copy(s); if (r) o.rotation.set(r[0], r[1], r[2]); return o; };
const pivot = (parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };

export class Teacher {
  constructor(scene, lanternLight) {
    this.scene = scene;
    this.light = lanternLight;
    this.m = mats();
    this.root = new THREE.Group();
    this.root.visible = false;
    scene.add(this.root);
    this._build();
    this.target = new THREE.Vector3();
    this.lookK = 1;
    this.walk = null; this.speed = 0; this.phase = 0; this.yaw = 0;
    this.talkT = 0; this.gest = null; this.gestT = 0; this.gestDur = 1;
    this.fallT = -1; this.fallSide = 1; this.dead = false; this.dimT = -1;
    this.lanternK = 1;
    this.hold = null;  // held pose: 'lantern' (raised to the face) | 'brace' (cane jammed into the jaws)
  }

  _build() {
    const m = this.m, S = UNIT.sphereHi, C = UNIT.cyl;
    const hips = this.hips = pivot(this.root, 0, 0.93, 0);
    // Pelvis + coat skirt (flared to the knees).
    const pel = new THREE.Group();
    pel.add(mk(S, m.trousers, V(0, 0, 0), V(0.17, 0.11, 0.12)));
    pel.add(mk(lathe([[0.19, 0.08], [0.215, -0.2], [0.245, -0.46], [0.25, -0.48]], { alongZ: false, segments: 28, samples: 10 }), m.coat, V(0, 0, 0), V(1, 1, 0.78)));
    hips.add(bake(pel));
    // Torso (slightly stooped), shirt + tie in the V, lapels, pockets with pens.
    const spine = this.spine = pivot(hips, 0, 0.06, 0);
    spine.rotation.x = 0.16;
    const chest = this.chest = pivot(spine, 0, 0.0, 0);
    const tor = new THREE.Group();
    tor.add(mk(lathe([[0.165, 0], [0.185, 0.16], [0.2, 0.32], [0.19, 0.42], [0.13, 0.5], [0.07, 0.53]], { alongZ: false, segments: 30, samples: 16 }), m.coat, V(0, 0, 0), V(1, 1, 0.74)));
    tor.add(mk(new THREE.PlaneGeometry(0.11, 0.3), m.shirt, V(0, 0.36, 0.142), null, [-0.12, 0, 0]));
    tor.add(mk(UNIT.box, m.tie, V(0, 0.34, 0.147), V(0.035, 0.24, 0.01), [-0.12, 0, 0]));
    for (const s of [-1, 1]) {
      tor.add(mk(UNIT.box, m.coatDark, V(s * 0.06, 0.37, 0.142), V(0.05, 0.26, 0.012), [-0.12, 0, s * 0.32]));
      tor.add(mk(UNIT.box, m.coatDark, V(s * 0.1, 0.12, 0.14), V(0.09, 0.08, 0.01), [-0.05, 0, 0]));
    }
    tor.add(mk(C, m.brass, V(-0.12, 0.17, 0.148), V(0.006, 0.08, 0.006)));
    tor.add(mk(C, m.tie, V(-0.105, 0.17, 0.148), V(0.006, 0.07, 0.006)));
    chest.add(bake(tor));
    // Neck + head (bald crown, white hair around the back and sides, beard, moustache, brows, glasses).
    const neck = this.neck = pivot(chest, 0, 0.5, 0.01);
    neck.add(mk(C, m.skin, V(0, 0.05, 0), V(0.05, 0.1, 0.05)));
    const head = this.head = pivot(neck, 0, 0.16, 0.02);
    const hg = new THREE.Group();
    hg.add(mk(S, m.skin, V(0, 0.02, 0), V(0.093, 0.112, 0.103)));
    hg.add(mk(UNIT.cone, m.skin, V(0, 0.0, 0.098), V(0.018, 0.045, 0.02), [Math.PI / 2 + 0.4, 0, 0]));
    for (const s of [-1, 1]) {
      hg.add(mk(S, m.skin, V(s * 0.093, 0.01, -0.005), V(0.016, 0.032, 0.022)));
      hg.add(mk(S, m.white, V(s * 0.034, 0.03, 0.088), V(0.014, 0.01, 0.008)));
      hg.add(mk(S, m.iris, V(s * 0.034, 0.03, 0.094), V(0.0065, 0.0065, 0.004)));
      hg.add(mk(UNIT.box, m.hair, V(s * 0.036, 0.058, 0.094), V(0.04, 0.012, 0.014), [0, 0, -s * 0.12]));
      // Round glasses.
      hg.add(mk(new THREE.TorusGeometry(0.022, 0.0025, 6, 24), m.frame, V(s * 0.035, 0.03, 0.104)));
      hg.add(mk(new THREE.CircleGeometry(0.021, 20), m.lens, V(s * 0.035, 0.03, 0.105)));
      hg.add(mk(UNIT.box, m.frame, V(s * 0.078, 0.032, 0.05), V(0.003, 0.003, 0.1)));
    }
    hg.add(mk(UNIT.box, m.frame, V(0, 0.034, 0.106), V(0.026, 0.003, 0.003)));
    // White hair: a horseshoe band around the back of the skull + tufts over the ears.
    hg.add(mk(new THREE.TorusGeometry(0.09, 0.03, 10, 30, Math.PI * 1.25), m.hair, V(0, 0.05, -0.012), V(1.04, 1.0, 1.08), [Math.PI / 2, 0, Math.PI * 0.125 + Math.PI]));
    for (const s of [-1, 1]) hg.add(mk(S, m.hair, V(s * 0.088, 0.045, -0.03), V(0.026, 0.035, 0.045)));
    // Moustache.
    for (const s of [-1, 1]) hg.add(mk(S, m.hair, V(s * 0.022, -0.038, 0.094), V(0.03, 0.012, 0.016), [0, 0, s * 0.25]));
    head.add(bake(hg));
    // Jaw + beard (moves when he talks).
    const jaw = this.jaw = pivot(head, 0, -0.02, 0.02);
    const jg = new THREE.Group();
    jg.add(mk(S, m.skin, V(0, -0.045, 0.035), V(0.07, 0.04, 0.065)));
    jg.add(mk(S, m.hair, V(0, -0.07, 0.04), V(0.085, 0.075, 0.075)));
    jg.add(mk(UNIT.cone, m.hair, V(0, -0.15, 0.055), V(0.05, 0.08, 0.04), [Math.PI, 0, 0]));
    jaw.add(bake(jg));
    // Arms (coat sleeves, skin hands). Right: cane. Left: lantern.
    this.arms = [];
    for (const s of [-1, 1]) {
      const sh = pivot(chest, s * 0.2, 0.43, 0);
      const ua = new THREE.Group();
      ua.add(mk(S, m.coat, V(0, 0, 0), V(0.07, 0.065, 0.07)));
      ua.add(mk(taperTube([V(0, 0, 0), V(0, -0.15, 0.01), V(0, -0.29, 0)], (t) => 0.058 - t * 0.008, { tubular: 8, radial: 12 }), m.coat));
      sh.add(bake(ua));
      const el = pivot(sh, 0, -0.29, 0);
      const fa = new THREE.Group();
      fa.add(mk(taperTube([V(0, 0, 0), V(0, -0.13, 0.005), V(0, -0.25, 0)], (t) => 0.05 - t * 0.008, { tubular: 8, radial: 12 }), m.coat));
      fa.add(mk(C, m.coatDark, V(0, -0.24, 0), V(0.048, 0.03, 0.048)));
      el.add(bake(fa));
      const hand = pivot(el, 0, -0.29, 0);
      const hgp = new THREE.Group();
      hgp.add(mk(S, m.skin, V(0, -0.02, 0), V(0.028, 0.055, 0.042)));
      hgp.add(mk(S, m.skin, V(0, -0.005, 0.04), V(0.014, 0.03, 0.014), [0.6, 0, 0]));
      hand.add(bake(hgp));
      this.arms.push({ sh, el, hand, s });
    }
    const [L, R] = [this.arms[0], this.arms[1]];
    // Cane in the right hand.
    const cane = new THREE.Group();
    cane.add(mk(C, m.wood, V(0, -0.42, 0.02), V(0.012, 0.86, 0.012)));
    cane.add(mk(new THREE.TorusGeometry(0.04, 0.012, 8, 16, Math.PI), m.wood, V(0, 0.0, 0.06), null, [0, Math.PI / 2, 0]));
    cane.add(mk(C, m.brass, V(0, -0.84, 0.02), V(0.014, 0.03, 0.014)));
    this.cane = bake(cane);
    this.cane.position.set(0, -0.02, 0);
    R.hand.add(this.cane);
    // Knife shown in his palm while handing over the tools.
    const kn = new THREE.Group();
    kn.add(mk(C, m.wood, V(0, 0, 0), V(0.012, 0.1, 0.012)));
    kn.add(mk(UNIT.box, m.blade, V(0, 0.11, 0), V(0.006, 0.13, 0.025)));
    this.knifeProp = bake(kn);
    this.knifeProp.position.set(0, -0.05, 0.05); this.knifeProp.rotation.x = Math.PI / 2;
    this.knifeProp.visible = false;
    R.hand.add(this.knifeProp);
    // Brass lantern in the left hand (frame, glass chimney, flame).
    const lan = new THREE.Group();
    lan.add(mk(new THREE.TorusGeometry(0.035, 0.005, 6, 16, Math.PI), m.brass, V(0, -0.02, 0), null, [0, 0, Math.PI]));
    lan.add(mk(UNIT.cone, m.brass, V(0, -0.1, 0), V(0.07, 0.06, 0.07)));
    lan.add(mk(C, m.brass, V(0, -0.29, 0), V(0.075, 0.025, 0.075)));
    for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + Math.PI / 4; lan.add(mk(C, m.brass, V(Math.cos(a) * 0.06, -0.19, Math.sin(a) * 0.06), V(0.005, 0.16, 0.005))); }
    lan.add(mk(C, m.glassL, V(0, -0.19, 0), V(0.052, 0.15, 0.052)));
    const lanBaked = bake(lan);
    const flame = mk(S, m.flame, V(0, -0.2, 0), V(0.016, 0.034, 0.016));
    this.flame = flame;
    this.lantern = new THREE.Group();
    this.lantern.add(lanBaked, flame);
    this.lantern.position.set(0, -0.05, 0);
    L.hand.add(this.lantern);
    // Legs (trousers, shoes).
    this.legs = [];
    for (const s of [-1, 1]) {
      const hp = pivot(hips, s * 0.09, -0.02, 0);
      hp.add(mk(taperTube([V(0, 0, 0), V(0, -0.22, 0.01), V(0, -0.43, 0)], (t) => 0.07 - t * 0.015, { tubular: 8, radial: 12 }), m.trousers));
      const kn2 = pivot(hp, 0, -0.43, 0);
      kn2.add(mk(taperTube([V(0, 0, 0), V(0, -0.2, -0.005), V(0, -0.41, 0)], (t) => 0.055 - t * 0.012, { tubular: 8, radial: 12 }), m.trousers));
      const an = pivot(kn2, 0, -0.42, 0);
      an.add(mk(S, m.shoes, V(0, -0.03, 0.045), V(0.05, 0.035, 0.12)));
      this.legs.push({ hp, kn: kn2, an, s });
    }
    this.root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.lantern.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  }

  // ----- control -----
  place(x, y, z, yaw = 0) { this.root.position.set(x, y, z); this.yaw = yaw; this.root.rotation.set(0, yaw, 0); this.walk = null; this.speed = 0; }
  show(on) {
    this.root.visible = on;
    if (!on) this.light.intensity = 0;
    if (on) { this.dead = false; this.fallT = -1; this.dimT = -1; this.lanternK = 1; this.hold = null; this.root.rotation.set(0, this.yaw, 0); this.hips.position.y = 0.93; this.gest = null; this.knifeProp.visible = false; this.cane.visible = true; this.flame.visible = true; }
  }
  get visible() { return this.root.visible; }
  get pos() { return this.root.position; }
  lookAt(v) { this.target.copy(v); }
  walkTo(x, z, speed = 1.1, onArrive = null) { this.walk = { x, z, speed, onArrive }; }
  say(dur) { this.talkT = Math.max(this.talkT, dur); }
  gesture(name, dur = 1.6) { this.gest = name; this.gestT = 0; this.gestDur = dur; if (name === 'give') { this.knifeProp.visible = true; this.cane.visible = false; } }
  fall(side = 1) { this.fallT = 0; this.fallSide = side; this.walk = null; this.speed = 0; this.gest = null; this.hold = null; }
  dim() { this.dimT = 0; this.dead = true; }
  get collider() {
    if (!this.root.visible || this.fallT >= 0) return null;
    const p = this.root.position;
    return { minX: p.x - 0.28, maxX: p.x + 0.28, minZ: p.z - 0.28, maxZ: p.z + 0.28 };
  }

  update(dt, t, groundAt) {
    if (!this.root.visible) return;
    const p = this.root.position;
    // Walking: turn toward the goal, old-man gait (or a desperate run when fast).
    let moving = false;
    if (this.walk) {
      const dx = this.walk.x - p.x, dz = this.walk.z - p.z, d = Math.hypot(dx, dz);
      if (d < 0.12) { const cb = this.walk.onArrive; this.walk = null; cb?.(); }
      else {
        moving = true;
        this.speed = damp(this.speed, this.walk.speed, 4, dt);
        const step = Math.min(d, this.speed * dt);
        p.x += (dx / d) * step; p.z += (dz / d) * step;
        this.yaw += wrap(Math.atan2(dx, dz) - this.yaw) * Math.min(1, dt * 6);
      }
    }
    if (!moving) this.speed = damp(this.speed, 0, 6, dt);
    if (groundAt && this.fallT < 0) p.y = damp(p.y, groundAt(p.x, p.z), 10, dt);
    const run = this.speed > 1.8;
    const stride = run ? 1.25 : 0.62;
    this.phase += (this.speed * dt / stride) * Math.PI;
    const amp = clamp(this.speed / (run ? 3 : 1.1), 0, 1);
    const sw = Math.sin(this.phase);
    // Legs.
    for (const L of this.legs) {
      const ph = L.s < 0 ? sw : -sw;
      L.hp.rotation.x = -ph * (run ? 0.75 : 0.38) * amp;
      L.kn.rotation.x = Math.max(0, Math.sin(this.phase + (L.s < 0 ? 0 : Math.PI) + 0.6)) * (run ? 1.1 : 0.55) * amp;
      L.an.rotation.x = -L.kn.rotation.x * 0.3;
    }
    // Body: bob, stoop, breathing.
    const breath = Math.sin(t * 1.5) * 0.012;
    this.hips.position.y = this.fallT >= 0 ? this.hips.position.y : 0.93 - Math.abs(Math.cos(this.phase)) * 0.03 * amp;
    this.spine.rotation.x = 0.16 + (run ? 0.25 : 0) * amp + breath * 0.5;
    this.chest.scale.set(1 + breath * 0.6, 1 + breath, 1 + breath * 0.8);
    // Arms: rest pose (cane planted / lantern held up a little) + counter swing + gestures.
    const [Lt, Rt] = this.arms;
    let lsx = -0.55 + sw * 0.12 * amp, lel = -0.9, rsx = -0.25 - sw * 0.2 * amp, rel = -0.35, rsz = 0.08, lsz = -0.12;
    if (run) { lsx = -0.3 + sw * 0.6; rsx = -0.3 - sw * 0.6; lel = -1.2; rel = -1.2; }
    if (this.hold === 'lantern') { lsx = -1.42; lel = -1.25; lsz = -0.18; }
    else if (this.hold === 'brace') {      // both arms up and forward, straining (trembling)
      const tr = Math.sin(t * 31) * 0.04;
      lsx = rsx = -1.75 + tr; lel = rel = -0.4; lsz = 0.14; rsz = -0.14;
    }
    if (this.gest) {
      this.gestT += dt;
      const u = clamp(this.gestT / this.gestDur, 0, 1), k = Math.sin(Math.PI * Math.min(1, u * 1.15)) ** 0.7;
      if (this.gest === 'give') { rsx = -0.25 - 1.15 * k; rel = -0.35 - 0.5 * k; rsz = 0.08 - 0.2 * k; }
      else if (this.gest === 'lantern') { lsx = -0.55 - 0.9 * k; lel = -0.9 - 0.4 * k; }
      else if (this.gest === 'point') { rsx = -0.25 - 1.35 * k; rel = -0.35 + 0.3 * k; }
      else if (this.gest === 'push') { rsx = -1.45 * k; lsx = -1.45 * k; rel = -0.1; lel = -0.1; lsz = 0.05; rsz = -0.05; }
      else if (this.gest === 'explain') { rsx = -0.25 - 0.5 * k * (0.6 + 0.4 * Math.sin(t * 3)); rel = -0.35 - 0.7 * k; }
      if (u >= 1) { if (this.gest === 'give') { this.knifeProp.visible = false; this.cane.visible = true; } this.gest = null; }
    }
    Lt.sh.rotation.set(lsx, 0, lsz); Lt.el.rotation.x = lel;
    Rt.sh.rotation.set(rsx, 0, rsz); Rt.el.rotation.x = rel;
    this.lantern.rotation.x = -(lsx + lel) + Math.sin(t * 2.1) * 0.05; // lantern hangs plumb, sways
    this.cane.rotation.x = this.hold === 'brace' ? -(rsx + rel) - 2.2 : -(rsx + rel) * (this.gest ? 0.2 : 1) + sw * 0.25 * amp;
    // Head look-at (yaw/pitch toward the target, limited like an old neck).
    this.root.rotation.y = this.yaw;
    if (this.fallT < 0) {
      this.head.getWorldPosition(_v);
      _w.subVectors(this.target, _v);
      const yawT = clamp(wrap(Math.atan2(_w.x, _w.z) - this.yaw), -1.1, 1.1) * this.lookK;
      const pitchT = clamp(-Math.atan2(_w.y, Math.hypot(_w.x, _w.z)) - 0.16, -0.5, 0.6) * this.lookK;
      this.neck.rotation.y = damp(this.neck.rotation.y, yawT * 0.45, 5, dt);
      this.head.rotation.y = damp(this.head.rotation.y, yawT * 0.55, 6, dt);
      this.head.rotation.x = damp(this.head.rotation.x, pitchT, 5, dt);
      if (!moving && Math.abs(yawT) > 0.9) this.yaw += Math.sign(yawT) * dt * 1.2; // turn the body to face
    }
    // Talking jaw.
    this.talkT = Math.max(0, this.talkT - dt);
    // Lip sync: the clip's loudness envelope when he really speaks, otherwise a generic jaw flap.
    const lv = Teacher.levelFn ? Teacher.levelFn() : null;
    const talk = lv !== null && lv !== undefined ? 0.02 + lv * 0.2 : this.talkT > 0 ? 0.08 + 0.09 * Math.abs(Math.sin(t * 17) * Math.sin(t * 5.3 + 1)) : 0;
    this.jaw.rotation.x = damp(this.jaw.rotation.x, talk, 20, dt);
    // Fall (crushed / collapsed): topple sideways onto the floor, head toward the player.
    if (this.fallT >= 0) {
      this.fallT += dt;
      const k = Math.min(1, this.fallT / 0.45), e = k * k;
      this.root.rotation.set(0, this.yaw, this.fallSide * e * (Math.PI / 2 - 0.08));
      this.hips.position.y = 0.93 - e * 0.74;
      Lt.sh.rotation.set(-1.0 * e, 0, -0.6 * e); Rt.sh.rotation.set(-0.4 * e, 0, 0.9 * e);
      for (const L of this.legs) { L.hp.rotation.x = -0.25 * e * L.s; L.kn.rotation.x = 0.4 * e; }
      if (!this.dead) {
        this.head.getWorldPosition(_v);
        _w.subVectors(this.target, _v);
        this.head.rotation.y = damp(this.head.rotation.y, clamp(_w.x * 0.2, -0.6, 0.6), 3, dt);
        this.head.rotation.x = damp(this.head.rotation.x, -0.3, 3, dt);
      } else this.head.rotation.x = damp(this.head.rotation.x, 0.35, 2, dt);
    }
    // Lantern light (flicker; fades out when he dies).
    if (this.dimT >= 0) { this.dimT += dt; this.lanternK = Math.max(0, 1 - this.dimT / 2.5); if (this.lanternK === 0) this.flame.visible = false; }
    const fl = 0.85 + 0.15 * Math.sin(t * 23) * Math.sin(t * 7.1 + 2);
    this.flame.getWorldPosition(this.light.position);
    this.light.intensity = 2.6 * fl * this.lanternK;
    this.flame.scale.set(0.016, 0.034 * (0.9 + 0.2 * fl), 0.016);
  }

  dispose() {
    this.root.traverse((o) => { if (o.isMesh && !Object.values(UNIT).includes(o.geometry)) o.geometry.dispose(); });
    Object.values(this.m).forEach((mm) => mm.dispose());
    this.root.removeFromParent();
    this.light.intensity = 0;
  }
}
