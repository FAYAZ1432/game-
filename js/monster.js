// The giant arthropod: a rearing centipede/scorpion hybrid with pincers, mandibles,
// glowing compound eyes and 2 legs per segment. Built once and reused (shown/hidden).
// Body plates and legs are InstancedMeshes => ~12 draw calls for the whole creature.
import * as THREE from 'three';
import { V, lerp, UNIT, taperTube, lathe, bake, ball, ellipsoid, spike, mesh } from './geo.js';
import * as M from './materials.js';
import { MONSTER, PLAYER } from './config.js';

const PI = Math.PI;
const _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _s = new THREE.Vector3(), _d = new THREE.Vector3();
const UP = V(0, 1, 0);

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
      joint: M.chitin(0x7a3a18, { rough: 0.5 }),
      fang: M.chitin(0x0a0503, { rough: 0.18, clear: 1, emissive: 0x200000 }),
      eye: M.eye(0x100000, 0xff1a0a),
      glowVein: M.glow(0xff3a10, 1.6),
    };
    this._buildBody();
    this._buildHead();
    this._buildTail();
    this.eyeLight = new THREE.PointLight(0xff2a10, 0, 7, 2);
    this.head.add(this.eyeLight);
    this.eyeLight.position.set(0, 0.1, 0.6);
    this.mouthOpen = 0;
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
    const seamGeo = new THREE.TorusGeometry(1, 0.025, 6, 40, PI); // glowing rim between plates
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
      for (let k = 1; k < 22; k++) { const t = k / 22; ball(ag, c.getPointAt(t), lerp(0.035, 0.006, t) * 1.38, this.mats.joint); }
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
    this._pose(0);
  }

  // ----- Player powers -----
  stun(t) { this.stunT = Math.max(this.stunT, t); }
  slow(t, k) { this.slowT = Math.max(this.slowT, t); this.slowK = k; }
  confuse(t) { this.confuseT = Math.max(this.confuseT, t); this.confuseDir = this.heading + Math.PI + (Math.random() - 0.5) * 1.2; }
  get disabled() { return this.stunT > 0; }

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

  // Steering with simple obstacle avoidance; returns distance to player.
  update(dt, player, colliders) {
    if (this.state === 'hidden') return Infinity;
    this.time += dt;
    this.stateT += dt;
    const head = this.segs[0];
    const toP = _d.set(player.x - head.x, 0, player.z - head.z);
    const dist = toP.length();

    if (this.state === 'emerge') {
      this.speed = 2.2;
      if (this.stateT > MONSTER.ROAR_TIME) { this.state = 'chase'; this.speed = MONSTER.START_SPEED; }
    } else if (this.state === 'chase') {
      this.stunT = Math.max(0, this.stunT - dt);
      this.slowT = Math.max(0, this.slowT - dt);
      this.confuseT = Math.max(0, this.confuseT - dt);
      this.speed = Math.min(MONSTER.MAX_SPEED, this.speed + MONSTER.RAMP * dt);
      if (this.stunT > 0) this.speed = Math.max(0, this.speed - 20 * dt);
      else if (this.slowT > 0) this.speed = Math.min(this.speed, MONSTER.MAX_SPEED * this.slowK);
      let desired = this.confuseT > 0 ? this.confuseDir : Math.atan2(toP.x, toP.z);
      // Probe ahead; if the probe sits in an obstacle, bend the heading around it.
      const probe = V(head.x + Math.sin(this.heading) * 1.6, 0, head.z + Math.cos(this.heading) * 1.6);
      for (const c of colliders) {
        if (c.wall) continue;
        if (probe.x > c.minX - 0.6 && probe.x < c.maxX + 0.6 && probe.z > c.minZ - 0.6 && probe.z < c.maxZ + 0.6) {
          const cx = (c.minX + c.maxX) / 2, cz = (c.minZ + c.maxZ) / 2;
          const side = Math.sign((cx - head.x) * Math.cos(this.heading) - (cz - head.z) * Math.sin(this.heading)) || 1;
          desired = this.heading + side * 1.2;
          break;
        }
      }
      let diff = Math.atan2(Math.sin(desired - this.heading), Math.cos(desired - this.heading));
      const turn = MONSTER.TURN * (dist < 4 ? 1.6 : 1) * dt;
      this.heading += Math.max(-turn, Math.min(turn, diff));
    } else if (this.state === 'pinned') {
      this.speed = Math.max(0, this.speed - 12 * dt);
    }

    if (this.state !== 'pinned') {
      head.x += Math.sin(this.heading) * this.speed * dt;
      head.z += Math.cos(this.heading) * this.speed * dt;
      if (this.state === 'chase') this._collide(head, 0.55, colliders);
    }
    // Follow-the-leader chain.
    for (let i = 1; i < this.N; i++) {
      const a = this.segs[i - 1], b = this.segs[i];
      _d.set(b.x - a.x, 0, b.z - a.z);
      const l = _d.length();
      if (l > MONSTER.SPACING) { _d.multiplyScalar(MONSTER.SPACING / l); b.x = a.x + _d.x; b.z = a.z + _d.z; }
    }
    this._pose(dt, player, dist);
    return dist;
  }

  _collide(p, r, colliders) {
    for (const c of colliders) {
      const cx = Math.max(c.minX, Math.min(p.x, c.maxX)), cz = Math.max(c.minZ, Math.min(p.z, c.maxZ));
      const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
      if (d2 < r * r) {
        const d = Math.sqrt(d2) || 0.0001;
        p.x = cx + (dx / d) * r; p.z = cz + (dz / d) * r;
      }
    }
  }

  // Write segment transforms + IK legs into the instanced meshes.
  _pose(dt, player, dist = 10) {
    const N = this.N, t = this.time;
    const gait = this.speed * 1.6 + 2;
    const writhe = this.state === 'pinned' || this.stunT > 0 ? Math.sin(t * 25) * 0.15 : 0;
    let li = 0, ki = 0;
    for (let i = 0; i < N; i++) {
      const p = this.segs[i];
      const prev = i === 0 ? V(p.x + Math.sin(this.heading), p.y, p.z + Math.cos(this.heading)) : this.segs[i - 1];
      const fwd = V(prev.x - p.x, 0, prev.z - p.z).normalize();
      const right = V().crossVectors(UP, fwd).normalize();
      const y = this.segH[i] + Math.sin(t * gait * 0.5 + i * 0.7) * 0.03 + writhe * (i % 2 ? 1 : -1);
      const w = this.segW[i];
      const pos = V(p.x, y, p.z);
      // Body tilt: rear segments follow the rising front.
      const nextH = i === 0 ? y + 0.3 : this.segH[i - 1];
      const pitch = Math.atan2(nextH - y, MONSTER.SPACING) * 0.6;
      const f2 = fwd.clone().applyAxisAngle(right, -pitch);
      const up = V().crossVectors(f2, right).normalize();
      _q.setFromRotationMatrix(_m.makeBasis(right, up, f2));
      _s.set(w, w * 0.9, MONSTER.SPACING * 1.25);
      _m.compose(pos, _q, _s); this.plates.setMatrixAt(i, _m);
      _s.set(w, w * 0.9, MONSTER.SPACING * 1.2);
      _m.compose(pos, _q, _s); this.unders.setMatrixAt(i, _m);
      const sq = _q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), 0));
      _s.set(w * 0.98, w * 0.52, w);
      _m.compose(pos.clone().addScaledVector(f2, -MONSTER.SPACING * 0.55), sq, _s); this.seams.setMatrixAt(i, _m);

      // Legs (skip the reared head segment's pair; it holds the pincers)
      for (const s of [-1, 1]) {
        const phase = t * gait + i * 0.9 + (s > 0 ? PI : 0);
        const stride = Math.min(0.5, this.speed * 0.09);
        const lift = Math.max(0, Math.cos(phase)) * (0.12 + stride * 0.3);
        const hip = pos.clone().addScaledVector(right, s * w * 0.85).addScaledVector(up, -w * 0.15);
        const reach = 1.25 * (0.6 + w);
        const foot = V(p.x, 0, p.z).addScaledVector(right, s * reach).addScaledVector(fwd, Math.sin(phase) * stride);
        foot.y = i < 2 ? 0.35 + lift : lift + 0.02;
        if (i < 2) foot.addScaledVector(fwd, 0.5);
        // two-bone IK: knee lifted up/out from hip-foot midpoint
        const L1 = reach * 0.62, L2 = reach * 0.72;
        const hf = V().subVectors(foot, hip), d = Math.min(hf.length(), L1 + L2 - 0.01);
        const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d);
        const hgt = Math.sqrt(Math.max(0.001, L1 * L1 - a * a));
        const dirHF = hf.normalize();
        const bend = V().crossVectors(dirHF, fwd).normalize().multiplyScalar(-s);
        if (bend.y < 0) bend.negate();
        const knee = hip.clone().addScaledVector(dirHF, a).addScaledVector(bend, hgt);
        const ankle = knee.clone().lerp(foot, 0.78);
        this._bone(this.femur, li, hip, knee, w * 0.11);
        this._bone(this.tibia, li, knee, ankle, w * 0.08);
        this._bone(this.tarsus, li, ankle, foot, w * 0.06);
        _m.compose(knee, _q.identity(), _s.setScalar(w * 0.12)); this.knees.setMatrixAt(ki++, _m);
        _m.compose(ankle, _q, _s.setScalar(w * 0.08)); this.knees.setMatrixAt(ki++, _m);
        li++;
      }
      if (i === 0) {
        // Head sits ahead of segment 0, pitched to look at the player.
        const hp = pos.clone().addScaledVector(fwd, 0.55);
        hp.y += 0.15;
        this.head.position.copy(hp);
        let look = 0;
        if (player) look = Math.atan2(PLAYER.EYE - hp.y, Math.max(1, dist)) * 0.8;
        this.head.rotation.set(-look + writhe, this.heading, Math.sin(t * 3) * 0.05, 'YXZ');
      }
      if (i === N - 1) {
        this.tail.position.copy(pos);
        this.tail.quaternion.copy(_q);
        this.tail.rotateX(Math.sin(t * 2.5) * 0.12);
      }
    }
    for (const im of [this.plates, this.seams, this.unders, this.femur, this.tibia, this.tarsus, this.knees]) im.instanceMatrix.needsUpdate = true;

    // Mouthparts / claws / antennae animation (faster snapping when close).
    const close = dist < 4 ? 1 : 0;
    const snap = (Math.sin(t * (close ? 14 : 5)) * 0.5 + 0.5);
    for (const m of this.mandibles) m.rotation.y = m.userData.side * (0.15 + snap * 0.45);
    for (const c of this.claws) {
      c.finger.rotation.y = c.side * (0.1 + (Math.sin(t * (close ? 10 : 3) + c.side) * 0.5 + 0.5) * 0.6);
      c.base.rotation.x = -0.15 + Math.sin(t * 2 + c.side) * 0.12 - close * 0.3;
    }
    this.antennae.forEach((a, k) => { a.rotation.set(Math.sin(t * 2.2 + k) * 0.2, Math.sin(t * 1.7 + k * 2) * 0.25, 0); });
    this.eyeLight.intensity = this.stunT > 0 ? 0.6 : 2.5 + Math.sin(t * 9) * 0.8;
  }

  _bone(im, i, a, b, r) {
    _d.subVectors(b, a);
    const len = _d.length();
    _q.setFromUnitVectors(UP, _d.normalize());
    _s.set(r, len, r);
    _m.compose(a, _q, _s);
    im.setMatrixAt(i, _m);
  }
}
