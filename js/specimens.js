// Procedural anatomical arthropod models. Convention: head toward +Z, ground at y=0,
// body length ~1 m (museum enlargement). Each builder returns a baked Group
// (one merged mesh per material) for minimal draw calls.
import * as THREE from 'three';
import { MeshSurfaceSampler } from 'three/addons/math/MeshSurfaceSampler.js';
import { V, lerp, UNIT, taperTube, lathe, segmented, normalizeUV, ridge, mesh, ball, ellipsoid, spike, limb, bake } from './geo.js';
import * as M from './materials.js';
import { textTexture } from './textures.js';

const PI = Math.PI;
const basisQ = (right, up, fwd) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, fwd));

// ---------- Shared anatomical parts ----------
function compoundEye(g, pos, r, mat = M.eye()) { mesh(g, UNIT.eye, mat, pos, r); }

function antenna(g, base, s, len, mat, { style = 'filiform', r0 = len * 0.016, sweep = 0.4, beads = 10 } = {}) {
  let pts;
  if (style === 'elbowed') {
    const e = base.clone().add(V(s * 0.06 * len, 0.38 * len, 0.1 * len));
    pts = [base, base.clone().lerp(e, 0.5), e, e.clone().add(V(s * 0.2 * len, 0.04 * len, 0.32 * len)), e.clone().add(V(s * 0.32 * len, -0.12 * len, 0.58 * len))];
  } else if (style === 'back') {
    pts = [base, base.clone().add(V(s * 0.12 * len, 0.06 * len, 0.12 * len)), base.clone().add(V(s * 0.35 * len, 0.1 * len, -0.1 * len)), base.clone().add(V(s * 0.55 * len, 0.05 * len, -0.5 * len)), base.clone().add(V(s * 0.7 * len, 0.02 * len, -0.95 * len))];
  } else {
    pts = [base, base.clone().add(V(s * 0.08 * len, 0.18 * len, 0.25 * len)), base.clone().add(V(s * sweep * 0.6 * len, 0.3 * len, 0.6 * len)), base.clone().add(V(s * sweep * len, 0.26 * len, 0.95 * len))];
  }
  const geo = taperTube(pts, (t) => lerp(r0, r0 * 0.4, t), { tubular: 48, radial: 6 });
  g.add(new THREE.Mesh(geo, mat));
  const c = geo.userData.curve;
  for (let k = 1; k < beads; k++) { const t = k / beads; ball(g, c.getPointAt(t), lerp(r0, r0 * 0.4, t) * 1.3, mat); }
  if (style === 'clubbed') ellipsoid(g, c.getPointAt(1), r0 * 2.6, r0 * 2.6, r0 * 4.5, mat);
  if (style === 'plumose') {
    for (let k = 2; k < 22; k++) {
      const p = c.getPointAt(k / 22);
      for (let a = 0; a < 4; a++) {
        const d = V(Math.cos(a * 1.57 + k), Math.sin(a * 1.57 + k), 0).multiplyScalar(len * 0.07);
        spike(g, p, p.clone().add(d), r0 * 0.25, mat);
      }
    }
  }
  return c;
}

function wingGeo(span, chord, { sweep = 0.1, round = 1 } = {}) {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(span * 0.3, chord * 0.2 * round, span * 0.85, chord * sweep, span, -chord * 0.3);
  s.bezierCurveTo(span * 1.04, -chord * 0.75, span * 0.55, -chord * 1.05, span * 0.18, -chord * 0.7);
  s.bezierCurveTo(span * 0.06, -chord * 0.45, 0, -chord * 0.2, 0, 0);
  const g = new THREE.ShapeGeometry(s, 28);
  normalizeUV(g);
  g.rotateX(PI / 2); // shape -y (back) -> -z
  return g;
}

function addWing(g, geo, mat, root, s, yaw, roll, pitch = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.copy(root);
  m.scale.x = s;
  m.rotation.set(pitch, -s * yaw, s * roll, 'YXZ');
  g.add(m);
  return m;
}

// Chela (pincer): palm + fixed finger + movable finger, with teeth.
function chela(g, base, dir, size, mat, s, open = 0.35, toothMat) {
  const d = dir.clone().normalize();
  const side = V(0, 1, 0).cross(d).normalize().multiplyScalar(s);
  const up = d.clone().cross(side).normalize().multiplyScalar(s);
  const palmC = base.clone().addScaledVector(d, size * 0.45);
  const m = new THREE.Mesh(UNIT.sphereHi, mat);
  m.position.copy(palmC);
  m.quaternion.copy(basisQ(side.clone().multiplyScalar(s), up.clone().multiplyScalar(s), d));
  m.scale.set(size * 0.32, size * 0.26, size * 0.55);
  g.add(m);
  const tip = palmC.clone().addScaledVector(d, size * 0.45);
  const fixed = [tip.clone().addScaledVector(side, -size * 0.1), tip.clone().addScaledVector(d, size * 0.35).addScaledVector(side, -size * 0.12), tip.clone().addScaledVector(d, size * 0.7).addScaledVector(side, -size * 0.02)];
  const movDir = d.clone().applyAxisAngle(up.clone().normalize(), s * open);
  const mov = [tip.clone().addScaledVector(side, size * 0.1), tip.clone().addScaledVector(movDir, size * 0.35).addScaledVector(side, size * 0.14), tip.clone().addScaledVector(movDir, size * 0.68).addScaledVector(side, size * 0.04)];
  g.add(new THREE.Mesh(taperTube(fixed, (t) => lerp(size * 0.13, size * 0.012, t), { tubular: 14, radial: 10 }), mat));
  g.add(new THREE.Mesh(taperTube(mov, (t) => lerp(size * 0.12, size * 0.012, t), { tubular: 14, radial: 10 }), mat));
  const tm = toothMat || mat;
  for (let i = 1; i < 5; i++) {
    const a = fixed[0].clone().lerp(fixed[2], i / 5);
    spike(g, a, a.clone().addScaledVector(side, size * 0.07), size * 0.018, tm);
    const b = mov[0].clone().lerp(mov[2], i / 5);
    spike(g, b, b.clone().addScaledVector(side, -size * 0.07), size * 0.018, tm);
  }
}

// Generic walking leg radiating from a hip at yaw (0 = +x side, + toward head).
function walkLeg(g, hip, s, L, yaw, r, mat, jmat, { lift = 0.22, drop = 0.05, spines = 1, segs = 5, tip } = {}) {
  const dir = V(s * Math.cos(yaw), 0, Math.sin(yaw));
  const coxa = hip.clone().addScaledVector(dir, L * 0.07); coxa.y -= L * 0.02;
  const knee = coxa.clone().addScaledVector(dir, L * 0.33); knee.y += L * lift;
  const ankle = knee.clone().addScaledVector(dir, L * 0.34); ankle.y = L * drop;
  const t1 = ankle.clone().addScaledVector(dir, L * 0.12); t1.y = L * 0.015;
  const foot = t1.clone().addScaledVector(dir, L * 0.1); foot.y = 0.004;
  const pts = segs >= 5 ? [hip, coxa, knee, ankle, t1, foot] : [hip, knee, ankle, foot];
  limb(g, pts, r, r * 0.35, mat, jmat, { spines, spineMat: jmat });
  if (tip) spike(g, foot, foot.clone().addScaledVector(dir, L * 0.06), r * 0.3, tip);
  return foot;
}

// ---------- INSECTS ----------
function insect(p) {
  const g = new THREE.Group();
  const body = p.mat, leg = p.legMat || body, joint = p.jointMat || leg;
  const h = p.h ?? 0.2;
  const tl = p.thorax ?? 0.24, tr = p.tr ?? 0.085;
  const hl = p.head ?? 0.15, hr = p.hr ?? 0.085;
  const al = p.abdomen ?? 0.5, ar = p.ar ?? 0.1;
  const zHead = tl / 2 + hl * 0.42;

  // Thorax (lathe) + optional pronotum shield.
  const th = lathe([[0, 0], [tr * 0.75, tl * 0.08], [tr, tl * 0.45], [tr * 0.9, tl * 0.85], [tr * 0.5, tl], [0, tl * 1.01]], { segments: 36 });
  th.translate(0, 0, -tl / 2); th.scale(1, p.thFlat ?? 0.92, 1);
  mesh(g, th, body, V(0, h, 0));
  if (p.pronotum) ellipsoid(g, V(0, h + tr * 0.18, tl * 0.12), tr * 1.18, tr * 1.05, tl * 0.5, p.pronotumMat || body);

  // Head + compound eyes + ocelli.
  ellipsoid(g, V(0, h + hr * 0.15, zHead), hr, hr * (p.headTall ?? 1.05), hl * 0.55, p.headMat || body);
  const es = p.eyeScale ?? 0.55;
  for (const s of [-1, 1]) compoundEye(g, V(s * hr * 0.78, h + hr * 0.42, zHead + hl * 0.08), hr * es, p.eyeMat || M.eye());
  for (const x of [-0.25, 0, 0.25]) ball(g, V(x * hr, h + hr * 1.0, zHead + hl * 0.18), hr * 0.07, M.eye(0x222222));

  // Antennae.
  const aBase = (s) => V(s * hr * 0.32, h + hr * 0.75, zHead + hl * 0.38);
  for (const s of [-1, 1]) antenna(g, aBase(s), s, p.antLen ?? 0.6, p.antMat || leg, { style: p.antStyle || 'filiform', sweep: p.antSweep ?? 0.45 });

  // Mouthparts.
  const mz = zHead + hl * 0.45, my = h - hr * 0.45;
  if (p.mouth === 'chew' || !p.mouth) {
    for (const s of [-1, 1]) {
      const pts = [V(s * hr * 0.4, my, mz - 0.01), V(s * hr * 0.5, my - 0.015, mz + hl * 0.18), V(s * hr * 0.1, my - 0.02, mz + hl * (p.mandible ?? 0.3))];
      g.add(new THREE.Mesh(taperTube(pts, (t) => lerp(hr * 0.16, hr * 0.03, t), { tubular: 10, radial: 8 }), p.mandMat || M.chitin(0x1a0f08, { rough: 0.3 })));
      // maxillary palps
      limb(g, [V(s * hr * 0.3, my, mz), V(s * hr * 0.55, my - 0.03, mz + 0.02), V(s * hr * 0.5, my - 0.06, mz + 0.04)], hr * 0.05, hr * 0.03, leg, joint, { tubular: 4, radial: 6 });
    }
  } else if (p.mouth === 'proboscis') {
    const pts = [];
    for (let i = 0; i <= 40; i++) { const t = i / 40, a = t * PI * 4.2, r = lerp(0.002, hr * 0.7, 1 - t * 0.85); pts.push(V(0, my - hr * 0.6 + Math.cos(a) * r, mz + 0.01 + Math.sin(a) * r)); }
    pts.reverse();
    g.add(new THREE.Mesh(taperTube(pts, (t) => lerp(0.006, 0.003, t), { tubular: 80, radial: 6 }), p.antMat || leg));
  } else if (p.mouth === 'piercing') {
    g.add(new THREE.Mesh(taperTube([V(0, my, mz), V(0, my - 0.06, mz + 0.12), V(0, my - 0.16, mz + 0.3)], (t) => lerp(0.008, 0.002, t), { tubular: 16, radial: 6 }), p.antMat || leg));
    for (const s of [-1, 1]) limb(g, [V(s * 0.01, my, mz), V(s * 0.02, my - 0.04, mz + 0.08), V(s * 0.02, my - 0.07, mz + 0.14)], 0.006, 0.004, leg, joint, { tubular: 4, radial: 5 });
  }

  // Waist (ant petiole) then abdomen.
  let zA = -tl / 2 + 0.02;
  if (p.petiole) {
    mesh(g, taperTube([V(0, h, zA + 0.01), V(0, h + 0.01, zA - 0.04)], 0.018, { tubular: 4, radial: 8 }), body);
    ellipsoid(g, V(0, h + 0.035, zA - 0.06), 0.035, 0.045, 0.03, body);
    zA -= 0.1;
  }
  const arf = (t) => ar * Math.pow(Math.sin(PI * (0.08 + 0.92 * t)), 0.55) * (1 - (p.aTaper ?? 0.3) * t);
  const ab = segmented(al, arf, p.aSegs ?? 8, { groove: p.groove ?? 0.12, flatten: p.aFlat ?? 0.9 });
  ab.rotateY(PI);
  const abM = mesh(g, ab, p.abMat || body, V(0, h + (p.aLift ?? 0.0), zA));
  abM.rotation.x = p.aTilt ?? -0.08;
  if (p.stripes) {
    const nS = p.aSegs ?? 8;
    for (let i = 1; i < nS; i += 2) {
      const pts = [];
      for (let k = 0; k <= 8; k++) { const t = (i + k / 8) / nS; pts.push(new THREE.Vector2(arf(t) * 1.012, t * al)); }
      const band = new THREE.LatheGeometry(pts, 32); band.rotateX(PI / 2); band.scale(1, p.aFlat ?? 0.9, 1); band.rotateY(PI);
      const bm = mesh(g, band, p.stripes, V(0, h + (p.aLift ?? 0), zA));
      bm.rotation.x = p.aTilt ?? -0.08;
    }
  }
  if (p.stinger) spike(g, V(0, h + (p.aLift ?? 0) + Math.sin(-(p.aTilt ?? -0.08)) * al, zA - al * 0.98), V(0, h + (p.aLift ?? 0) + 0.0, zA - al - 0.07), 0.008, M.chitin(0x111111));

  // Spiracles (respiratory pores) along the abdomen sides.
  for (let i = 1; i < 7; i++) {
    const t = i / 8, r = arf(t) * 0.96;
    for (const s of [-1, 1]) ball(g, V(s * r, h + (p.aLift ?? 0) + al * t * 0.08, zA - t * al), 0.006, M.chitin(0x0a0a0a));
  }

  // Legs.
  const L = p.legLen ?? 0.55, r = p.legR ?? 0.016;
  const hips = [tl * 0.3, 0.0, -tl * 0.32];
  const yaws = p.yaws || [0.75, 0.05, -0.65];
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const hip = V(s * tr * 0.55, h - tr * 0.55, hips[i]);
      if (i === 2 && p.jumper) {
        const S = L * 1.35;
        const knee = hip.clone().add(V(s * 0.12 * S, 0.2 * S, -0.55 * S));
        const ankle = knee.clone().add(V(s * 0.05 * S, -0.4 * S, 0.12 * S)); ankle.y = 0.03;
        const foot = ankle.clone().add(V(s * 0.03 * S, 0, -0.14 * S)); foot.y = 0.004;
        g.add(new THREE.Mesh(taperTube([hip, hip.clone().lerp(knee, 0.35).add(V(s * 0.012, 0.02, 0)), knee], (t) => r * (1.2 + 1.6 * Math.sin(PI * Math.min(1, t * 1.1))), { tubular: 18, radial: 12 }), leg));
        ball(g, knee, r * 1.15, joint);
        limb(g, [knee, ankle, foot], r * 0.95, r * 0.45, leg, joint, { spines: 5, spineMat: joint });
        // femur chevron ridges
        for (let k = 1; k < 7; k++) {
          const q = hip.clone().lerp(knee, k / 7);
          spike(g, q.clone().add(V(s * r * 1.6, 0, 0)), q.clone().add(V(s * r * 2.4, r * 0.8, -r)), r * 0.25, joint);
        }
      } else {
        walkLeg(g, hip, s, L * (i === 2 ? 1.15 : 1), yaws[i], r * (i === 2 ? 1.1 : 1), leg, joint, { lift: p.legLift ?? 0.22, spines: p.legSpines ?? 1 });
        if (p.pollen && i === 2) ball(g, hip.clone().add(V(s * L * 0.35, L * 0.1, -L * 0.2)), 0.03, M.chitin(0xffc21a, { rough: 0.8, clear: 0 }));
      }
    }
  }

  // Wings.
  const wy = h + tr * 0.75;
  if (p.wings === 'tegmina') {
    const wg = wingGeo(0.085, al * 1.15, { sweep: 0.05, round: 0.2 });
    for (const s of [-1, 1]) addWing(g, wg, p.wingMat, V(s * 0.015, wy + 0.01, tl * 0.25), s, 0.04, 0.5, 0.06);
  } else if (p.wings === 'membrane4') {
    const fw = wingGeo(0.42, 0.17), hw = wingGeo(0.3, 0.13);
    for (const s of [-1, 1]) {
      addWing(g, fw, M.wing(), V(s * tr * 0.5, wy, tl * 0.2), s, 0.55, 0.18);
      addWing(g, hw, M.wing(), V(s * tr * 0.5, wy - 0.01, -tl * 0.05), s, 0.75, 0.12);
    }
  } else if (p.wings === 'narrow2') {
    const fw = wingGeo(0.06, 0.5, { sweep: 0.02, round: 0.2 });
    for (const s of [-1, 1]) addWing(g, fw, M.wing(), V(s * 0.012, wy, tl * 0.2), s, 0.12, 0.25);
  } else if (p.wings === 'butterfly') {
    const fw = wingGeo(0.75, 0.42, { sweep: 0.25, round: 1.4 }), hw = wingGeo(0.55, 0.45, { sweep: -0.1, round: 1 });
    for (const s of [-1, 1]) {
      addWing(g, fw, M.butterflyWing(), V(s * tr * 0.4, wy, tl * 0.25), s, -0.25, 0.32);
      addWing(g, hw, M.butterflyWing(), V(s * tr * 0.4, wy - 0.01, -tl * 0.1), s, 0.35, 0.22);
    }
  } else if (p.wings === 'elytra') {
    const el = new THREE.SphereGeometry(1, 40, 20, 0, PI, 0, PI / 2);
    el.rotateY(PI / 2);
    for (const s of [-1, 1]) {
      const m = mesh(g, el, p.elytraMat, V(s * 0.002, h + 0.005, zA - al * 0.42), V(s * ar * 1.02, ar * 1.25, al * 0.55));
      m.rotation.x = -0.06;
    }
    // elytral suture ridge
    g.add(new THREE.Mesh(taperTube([V(0, h + ar * 1.24, zA - al * 0.05), V(0, h + ar * 1.2, zA - al * 0.5), V(0, h + ar * 0.5, zA - al * 0.95)], 0.004, { tubular: 20, radial: 6 }), M.chitin(0x050505)));
  } else if (p.wings === 'buds') {
    const wg = wingGeo(0.05, 0.12, { round: 0.4 });
    for (const s of [-1, 1]) addWing(g, wg, p.wingMat || body, V(s * tr * 0.55, wy - 0.01, -tl * 0.1), s, 0.1, 0.7);
  }
  g.userData.dims = { h, tl, tr, hl, hr, al, ar, zHead, zA };
  g.userData.spine = [V(0, h + hr * 0.2, zHead + hl * 0.2), V(0, h, tl * 0.3), V(0, h, -tl * 0.3), V(0, h + (p.aLift ?? 0), zA - al * 0.45), V(0, h + (p.aLift ?? 0), zA - al * 0.85)];
  return g;
}

const MAT = {
  green: () => M.chitin(0x5f8f2e, { rough: 0.45, clear: 0.6 }),
  greenLeg: () => M.chitin(0x6d9a35, { rough: 0.5, clear: 0.5 }),
  darkJoint: () => M.chitin(0x3b2a18, { rough: 0.5 }),
  brown: () => M.chitin(0x6b4423, { rough: 0.4 }),
  black: () => M.chitin(0x0d0c0b, { rough: 0.3, clear: 1 }),
  amber: () => M.chitin(0xc68a2e, { rough: 0.35 }),
  red: () => M.chitin(0xb8341b, { rough: 0.28, clear: 1, clearRough: 0.12 }),
  orange: () => M.chitin(0xe0662a, { rough: 0.35, clear: 0.9 }),
};

export function grasshopper(opt = {}) {
  return insect({
    mat: MAT.green(), legMat: MAT.greenLeg(), jointMat: MAT.darkJoint(),
    h: 0.17, thorax: 0.22, tr: 0.075, head: 0.17, hr: 0.085, headTall: 1.25, abdomen: 0.55, ar: 0.075, aSegs: 9,
    pronotum: true, jumper: true, wings: 'tegmina', wingMat: M.chitin(0x7a8f3a, { rough: 0.6, clear: 0.3, opacity: 0.92, side: THREE.DoubleSide }),
    antLen: 0.45, antSweep: 0.35, legLen: 0.42, legR: 0.014, eyeScale: 0.5, eyeMat: M.eye(0x2a1a0a),
    ...opt,
  });
}
export function nymph() {
  return insect({
    mat: M.chitin(0x8dbb4a, { rough: 0.5, clear: 0.5 }), legMat: M.chitin(0x9cc75a), jointMat: MAT.darkJoint(),
    h: 0.15, thorax: 0.18, tr: 0.068, head: 0.19, hr: 0.095, headTall: 1.25, abdomen: 0.36, ar: 0.07, aSegs: 8,
    pronotum: true, jumper: true, wings: 'buds', antLen: 0.32, legLen: 0.36, legR: 0.013, eyeScale: 0.48, eyeMat: M.eye(0x2a1a0a),
  });
}
export function bee() {
  const fuzz = M.chitin(0x8a5a1e, { rough: 0.95, clear: 0, sheen: 1, sheenColor: 0xffd27a, bump: 0.8 });
  return insect({
    mat: fuzz, headMat: M.chitin(0x1a1208, { rough: 0.7, sheen: 0.6, sheenColor: 0xd8a040 }), abMat: M.chitin(0xe8a317, { rough: 0.55, clear: 0.6, sheen: 0.5, sheenColor: 0xffe08a }),
    stripes: M.chitin(0x140d06, { rough: 0.6, sheen: 0.4, sheenColor: 0x806030 }), legMat: MAT.black(), jointMat: MAT.black(),
    h: 0.2, thorax: 0.24, tr: 0.11, head: 0.14, hr: 0.09, abdomen: 0.42, ar: 0.12, aSegs: 6, groove: 0.16, aTaper: 0.2,
    wings: 'membrane4', antStyle: 'elbowed', antLen: 0.3, antMat: MAT.black(), legLen: 0.42, legR: 0.013, stinger: true, pollen: true,
    eyeScale: 0.62, eyeMat: M.eye(0x120c06), mandible: 0.18,
  });
}
export function ant() {
  const m = M.chitin(0x2a0f08, { rough: 0.28, clear: 1, clearRough: 0.1 });
  return insect({
    mat: m, legMat: m, jointMat: M.chitin(0x4a1d10), h: 0.2, thorax: 0.3, tr: 0.06, thFlat: 0.8, head: 0.2, hr: 0.11,
    abdomen: 0.36, ar: 0.12, aSegs: 5, petiole: true, aLift: 0.03, antStyle: 'elbowed', antLen: 0.45, legLen: 0.6, legR: 0.012,
    yaws: [0.8, 0.1, -0.6], legLift: 0.28, mandible: 0.45, eyeScale: 0.35,
  });
}
export function mosquito() {
  const m = M.chitin(0x3a3530, { rough: 0.5, clear: 0.4 });
  return insect({
    mat: m, legMat: M.chitin(0x2a2622), jointMat: M.chitin(0xd8d0c0), h: 0.28, thorax: 0.18, tr: 0.065, head: 0.09, hr: 0.055,
    abdomen: 0.5, ar: 0.045, aSegs: 8, aTilt: -0.15, mouth: 'piercing', antStyle: 'plumose', antLen: 0.22, legLen: 0.95, legR: 0.007,
    legLift: 0.32, wings: 'narrow2', eyeScale: 0.75, eyeMat: M.eye(0x101010), legSpines: 0,
  });
}
export function butterfly() {
  const m = M.chitin(0x1c140e, { rough: 0.85, clear: 0, sheen: 1, sheenColor: 0x9a7a50, bump: 0.8 });
  return insect({
    mat: m, legMat: m, jointMat: m, h: 0.26, thorax: 0.2, tr: 0.05, head: 0.08, hr: 0.05, abdomen: 0.36, ar: 0.04, aSegs: 8,
    mouth: 'proboscis', antStyle: 'clubbed', antLen: 0.4, antSweep: 0.3, legLen: 0.34, legR: 0.007, wings: 'butterfly', legSpines: 0,
    eyeScale: 0.85, eyeMat: M.eye(0x2a2018),
  });
}
export function beetle() {
  const shell = M.chitin(0x0c3b23, { rough: 0.18, metal: 0.65, clear: 1, clearRough: 0.05, iri: 1, side: THREE.DoubleSide });
  const body = M.chitin(0x0a1f14, { rough: 0.25, metal: 0.5, clear: 1, iri: 0.6 });
  return insect({
    mat: body, legMat: body, jointMat: M.chitin(0x05100a), elytraMat: shell, h: 0.17, thorax: 0.2, tr: 0.11, pronotum: true, pronotumMat: shell,
    head: 0.13, hr: 0.085, abdomen: 0.5, ar: 0.14, aSegs: 5, wings: 'elytra', antStyle: 'clubbed', antLen: 0.22, legLen: 0.48, legR: 0.016,
    legSpines: 3, mandible: 0.4, eyeScale: 0.4, aFlat: 0.7,
  });
}

// Anatomical x-ray grasshopper: glass body with internal organ systems.
export function xray() {
  const shell = M.glass(0x9fe8ff, 0.14);
  const g = insect({
    mat: shell, legMat: shell, jointMat: shell, eyeMat: M.glass(0x9fe8ff, 0.3), mandMat: shell, antMat: shell, wingMat: shell,
    h: 0.2, thorax: 0.24, tr: 0.085, head: 0.17, hr: 0.09, headTall: 1.2, abdomen: 0.6, ar: 0.09, aSegs: 9,
    jumper: true, wings: 'none', antLen: 0.4, legLen: 0.42, legR: 0.014, aTilt: 0,
  });
  const d = g.userData.dims, y = d.h;
  const gut = M.glow(0xff8a2a, 0.9), heart = M.glow(0xff1e3c, 2.2), trach = M.glow(0xe8f6ff, 1.4), malp = M.glow(0xffe23a, 1.8), nerve = M.glow(0x2a7dff, 2.2);
  // Gut (crop -> midgut -> hindgut)
  g.add(new THREE.Mesh(taperTube([V(0, y - 0.03, d.zHead + 0.04), V(0, y - 0.01, d.tl * 0.3), V(0, y, -0.05), V(0, y + 0.005, d.zA - d.al * 0.5), V(0, y, d.zA - d.al * 0.95)], (t) => 0.018 + 0.02 * Math.sin(PI * t), { tubular: 60, radial: 10 }), gut));
  // Dorsal heart with ostia
  const hc = taperTube([V(0, y + d.ar * 0.7, d.zA - d.al * 0.9), V(0, y + d.ar * 0.75, d.zA - d.al * 0.4), V(0, y + d.tr * 0.7, 0.02), V(0, y + d.hr * 0.4, d.zHead - 0.02)], 0.009, { tubular: 50, radial: 8 });
  g.add(new THREE.Mesh(hc, heart));
  for (let i = 1; i < 8; i++) ball(g, hc.userData.curve.getPointAt(i / 14), 0.016, heart);
  // Tracheal trunks + branches to spiracles and organs
  for (const s of [-1, 1]) {
    const trunk = [V(s * 0.04, y + 0.02, d.zHead - 0.02), V(s * 0.055, y + 0.01, 0), V(s * 0.06, y + 0.01, d.zA - d.al * 0.4), V(s * 0.03, y + 0.01, d.zA - d.al * 0.9)];
    const tg = taperTube(trunk, 0.0055, { tubular: 50, radial: 6 });
    g.add(new THREE.Mesh(tg, trach));
    for (let i = 0; i < 10; i++) {
      const p = tg.userData.curve.getPointAt(0.08 + i * 0.09);
      g.add(new THREE.Mesh(taperTube([p, p.clone().add(V(s * 0.025, -0.01, 0.005)), p.clone().add(V(s * 0.04, -0.015, 0))], (t) => lerp(0.004, 0.0025, t), { tubular: 6, radial: 5 }), trach));
      g.add(new THREE.Mesh(taperTube([p, p.clone().add(V(-s * 0.02, 0.02, 0.01)), p.clone().add(V(-s * 0.04, 0.005, 0.02))], (t) => lerp(0.003, 0.0015, t), { tubular: 6, radial: 5 }), trach));
    }
  }
  // Malpighian tubules wrapping around the midgut/hindgut junction
  const zj = d.zA - d.al * 0.25;
  for (let k = 0; k < 10; k++) {
    const pts = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12, a = k * 0.63 + t * 5;
      pts.push(V(Math.cos(a) * (0.028 + t * 0.02), y + Math.sin(a) * (0.025 + t * 0.015), zj - t * 0.18 + Math.sin(t * 9 + k) * 0.01));
    }
    g.add(new THREE.Mesh(taperTube(pts, 0.0028, { tubular: 30, radial: 5 }), malp));
  }
  // Ventral nerve cord with ganglia + brain
  const nc = taperTube([V(0, y + d.hr * 0.5, d.zHead), V(0, y - d.hr * 0.4, d.zHead - 0.03), V(0, y - d.tr * 0.65, 0), V(0, y - d.ar * 0.6, d.zA - d.al * 0.6)], 0.004, { tubular: 40, radial: 6 });
  g.add(new THREE.Mesh(nc, nerve));
  for (let i = 1; i < 10; i++) ball(g, nc.userData.curve.getPointAt(i / 10), 0.01, nerve);
  ellipsoid(g, V(0, y + d.hr * 0.5, d.zHead), 0.03, 0.022, 0.025, M.glow(0xff7ad0, 1.6));
  return g;
}

// ---------- ARACHNIDS ----------
export function spider(opt = {}) {
  const g = new THREE.Group();
  const body = M.chitin(0x2a1d14, { rough: 0.6, clear: 0.35, sheen: 0.3, sheenColor: 0x6a4a2a, bump: 0.9 });
  const legM = M.chitin(0x2e2015, { rough: 0.6, clear: 0.35, sheen: 0.3, sheenColor: 0x7a5a3a, bump: 0.9 });
  const joint = M.chitin(0x120c08, { rough: 0.6 });
  const h = 0.2;
  ellipsoid(g, V(0, h, 0.1), 0.13, 0.085, 0.16, body);
  // fovea groove + radial striae
  for (let i = 0; i < 8; i++) { const a = (i / 8) * PI * 2; spike(g, V(Math.cos(a) * 0.1, h + 0.07, 0.1 + Math.sin(a) * 0.12), V(0, h + 0.088, 0.1), 0.006, joint); }
  mesh(g, taperTube([V(0, h, 0), V(0, h + 0.01, -0.05)], 0.03, { tubular: 4, radial: 8 }), joint);
  const abMat = opt.lungs ? M.glass(0xd9b38a, 0.22) : M.chitin(0x4a3220, { rough: 0.7, clear: 0.4, sheen: 0.9, sheenColor: 0xc8a070, bump: 0.9 });
  ellipsoid(g, V(0, h + 0.04, -0.22), 0.17, 0.15, 0.23, abMat);
  if (!opt.lungs) {
    // folium pattern
    for (let i = 0; i < 6; i++) for (const s of [-1, 1]) ellipsoid(g, V(s * (0.03 + i * 0.008), h + 0.17 - i * 0.012, -0.12 - i * 0.04), 0.022, 0.01, 0.014, M.chitin(0xd8c4a0, { rough: 0.6 }), false);
  } else {
    // Book lungs: stacks of glowing lamellae
    for (const s of [-1, 1]) for (let i = 0; i < 9; i++) mesh(g, UNIT.box, M.glow(0xff5a7a, 1.8), V(s * 0.06, h - 0.04 + i * 0.008, -0.1), V(0.06, 0.003, 0.05));
    ball(g, V(0, h + 0.1, -0.2), 0.03, M.glow(0xff1e3c, 1.5));
    g.add(new THREE.Mesh(taperTube([V(0, h + 0.1, -0.35), V(0, h + 0.12, -0.2), V(0, h + 0.07, 0.05)], 0.008, { tubular: 20, radial: 6 }), M.glow(0xff1e3c, 2)));
  }
  // Spinnerets
  for (const s of [-1, 0, 1]) spike(g, V(s * 0.02, h + 0.0, -0.43), V(s * 0.03, h - 0.02, -0.47), 0.012, joint);
  // Eyes (8)
  const eyeM = M.eye(0x050505);
  [[0.025, 0.07, 0.25, 0.022], [-0.025, 0.07, 0.25, 0.022], [0.055, 0.075, 0.235, 0.014], [-0.055, 0.075, 0.235, 0.014], [0.03, 0.09, 0.22, 0.012], [-0.03, 0.09, 0.22, 0.012], [0.075, 0.06, 0.22, 0.011], [-0.075, 0.06, 0.22, 0.011]]
    .forEach(([x, y, z, r]) => ball(g, V(x, h + y, z), r, eyeM, true));
  // Chelicerae with fangs
  for (const s of [-1, 1]) {
    g.add(new THREE.Mesh(taperTube([V(s * 0.03, h + 0.02, 0.24), V(s * 0.035, h - 0.04, 0.27), V(s * 0.025, h - 0.09, 0.26)], (t) => lerp(0.028, 0.02, t), { tubular: 10, radial: 10 }), body));
    spike(g, V(s * 0.025, h - 0.09, 0.26), V(0, h - 0.11, 0.24), 0.008, M.chitin(0x050505, { rough: 0.2 }));
    limb(g, [V(s * 0.06, h - 0.02, 0.22), V(s * 0.11, h + 0.04, 0.3), V(s * 0.12, h + 0.0, 0.37), V(s * 0.1, h - 0.05, 0.4)], 0.014, 0.012, legM, joint, { spines: 2 });
  }
  // 4 pairs of legs: arched
  const yaws = [1.0, 0.35, -0.3, -0.85], lens = [0.62, 0.55, 0.5, 0.6];
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) {
    const a = yaws[i], dir = V(s * Math.cos(a), 0, Math.sin(a)), L = lens[i];
    const hip = V(s * 0.1 * Math.cos(a), h - 0.02, 0.1 + 0.12 * Math.sin(a));
    const k1 = hip.clone().addScaledVector(dir, L * 0.3); k1.y += L * 0.32;
    const k2 = k1.clone().addScaledVector(dir, L * 0.32); k2.y += L * 0.02;
    const k3 = k2.clone().addScaledVector(dir, L * 0.22); k3.y = L * 0.08;
    const ft = k3.clone().addScaledVector(dir, L * 0.14); ft.y = 0.003;
    limb(g, [hip, k1, k2, k3, ft], 0.018, 0.007, legM, joint, { spines: 3, spineMat: joint, tubular: 8 });
  }
  g.userData.spine = [V(0, h + 0.02, 0.22), V(0, h, 0.1), V(0, h + 0.03, -0.15), V(0, h + 0.04, -0.36)];
  return g;
}

export function scorpion(opt = {}) {
  const g = new THREE.Group();
  const body = opt.uv
    ? M.chitin(0x0d2a26, { rough: 0.35, clear: 1, emissive: 0x19ffd0, emissiveIntensity: 0.55 })
    : M.chitin(0x5a3a18, { rough: 0.35, clear: 0.9 });
  const dark = opt.uv ? M.chitin(0x061a17, { emissive: 0x0fcfa6, emissiveIntensity: 0.4 }) : M.chitin(0x2a1a0a, { rough: 0.4 });
  const h = 0.13;
  // Prosoma
  const pro = lathe([[0, 0], [0.07, 0.02], [0.095, 0.1], [0.085, 0.18], [0.04, 0.22], [0, 0.222]], { segments: 36 });
  pro.scale(1, 0.5, 1);
  mesh(g, pro, body, V(0, h + 0.01, 0.1));
  // Mesosoma (7 segments)
  const meso = segmented(0.38, (t) => 0.1 * Math.pow(Math.sin(PI * (0.1 + 0.85 * t)), 0.5) * (1 - 0.35 * t), 7, { groove: 0.18, flatten: 0.48 });
  meso.rotateY(PI);
  mesh(g, meso, body, V(0, h + 0.01, 0.12));
  // Metasoma tail arching over the back + telson stinger
  const tail = new THREE.CatmullRomCurve3([V(0, h + 0.02, -0.22), V(0, h + 0.09, -0.38), V(0, h + 0.28, -0.46), V(0, h + 0.46, -0.36), V(0, h + 0.5, -0.17)]);
  const nT = 5;
  for (let i = 0; i < nT; i++) {
    const a = tail.getPointAt(i / nT), b = tail.getPointAt((i + 0.92) / nT);
    const r = lerp(0.04, 0.03, i / nT);
    g.add(new THREE.Mesh(taperTube([a, a.clone().lerp(b, 0.5), b], (t) => r * (0.85 + 0.25 * Math.sin(PI * t)), { tubular: 10, radial: 12 }), body));
    for (const s of [-1, 1]) { const q = a.clone().lerp(b, 0.5); spike(g, q.clone().add(V(s * r * 0.7, r * 0.6, 0)), q.clone().add(V(s * r * 0.9, r * 1.1, 0.01)), r * 0.12, dark); }
  }
  const tEnd = tail.getPointAt(1);
  ellipsoid(g, tEnd.clone().add(V(0, 0.0, 0.03)), 0.038, 0.034, 0.05, opt.uv ? M.chitin(0x103a30, { emissive: 0x2affc8, emissiveIntensity: 0.8 }) : M.chitin(0x8a5a22, { rough: 0.3 }));
  g.add(new THREE.Mesh(taperTube([tEnd.clone().add(V(0, 0, 0.07)), tEnd.clone().add(V(0, -0.03, 0.11)), tEnd.clone().add(V(0, -0.08, 0.1))], (t) => lerp(0.014, 0.001, t), { tubular: 12, radial: 8 }), M.chitin(0x120a04, { rough: 0.2 })));
  // Pedipalps with large chelae
  for (const s of [-1, 1]) {
    const pts = [V(s * 0.05, h, 0.3), V(s * 0.16, h + 0.04, 0.36), V(s * 0.19, h + 0.03, 0.47)];
    limb(g, pts, 0.026, 0.03, body, dark);
    chela(g, pts[2], V(s * 0.1, 0, 1), 0.2, body, s, 0.3, dark);
  }
  // Chelicerae
  for (const s of [-1, 1]) ellipsoid(g, V(s * 0.02, h + 0.01, 0.33), 0.016, 0.012, 0.025, dark);
  // Eyes: median pair + lateral clusters
  for (const s of [-1, 1]) { ball(g, V(s * 0.015, h + 0.055, 0.22), 0.011, M.eye(), true); for (let k = 0; k < 3; k++) ball(g, V(s * (0.06 + k * 0.006), h + 0.035, 0.3 - k * 0.008), 0.005, M.eye(), true); }
  // Pectines (sensory combs)
  for (const s of [-1, 1]) for (let k = 0; k < 8; k++) spike(g, V(s * 0.03, h - 0.03, 0.05 - k * 0.008), V(s * 0.06, h - 0.045, 0.05 - k * 0.008), 0.004, dark);
  // 4 pairs walking legs
  const yaws = [0.55, 0.15, -0.25, -0.65];
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) walkLeg(g, V(s * 0.06, h - 0.01, 0.26 - i * 0.055), s, 0.32, yaws[i], 0.014, body, dark, { lift: 0.3, spines: 1 });
  g.userData.spine = [V(0, h + 0.01, 0.3), V(0, h + 0.01, 0.1), V(0, h + 0.01, -0.15), tail.getPointAt(0.2), tail.getPointAt(0.55), tail.getPointAt(0.9)];
  return g;
}

export function tick() {
  const g = new THREE.Group();
  const body = M.chitin(0x6b2a18, { rough: 0.45, clear: 0.8 });
  const shield = M.chitin(0x2a120a, { rough: 0.3, clear: 1 });
  const h = 0.12;
  ellipsoid(g, V(0, h, -0.04), 0.2, 0.08, 0.26, body);
  ellipsoid(g, V(0, h + 0.03, 0.08), 0.14, 0.06, 0.13, shield);
  // festoons along rear margin
  for (let i = -5; i <= 5; i++) { const a = -PI / 2 + i * 0.22; ellipsoid(g, V(Math.cos(a) * 0.18, h - 0.01, -0.04 + Math.sin(a) * 0.24), 0.02, 0.014, 0.02, body, false); }
  // Capitulum: basis + palps + barbed hypostome
  ellipsoid(g, V(0, h, 0.24), 0.045, 0.025, 0.035, shield);
  for (const s of [-1, 1]) g.add(new THREE.Mesh(taperTube([V(s * 0.025, h, 0.25), V(s * 0.03, h - 0.005, 0.3), V(s * 0.018, h - 0.012, 0.33)], 0.012, { tubular: 8, radial: 8 }), shield));
  g.add(new THREE.Mesh(taperTube([V(0, h - 0.01, 0.25), V(0, h - 0.015, 0.34)], (t) => lerp(0.008, 0.002, t), { tubular: 8, radial: 6 }), shield));
  const yaws = [0.7, 0.25, -0.2, -0.6];
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) walkLeg(g, V(s * 0.1, h - 0.03, 0.16 - i * 0.06), s, 0.3, yaws[i], 0.014, body, shield, { lift: 0.25, spines: 1 });
  g.userData.spine = [V(0, h, 0.2), V(0, h, 0), V(0, h, -0.22)];
  return g;
}

export function horseshoe() {
  const g = new THREE.Group();
  const shell = M.chitin(0x5a4a2a, { rough: 0.32, clear: 1, clearRough: 0.15 });
  const dark = M.chitin(0x2a2214, { rough: 0.4 });
  const h = 0.05;
  const dome = new THREE.SphereGeometry(1, 56, 24, 0, PI * 2, 0, PI / 2);
  mesh(g, dome, shell, V(0, h, 0.1), V(0.34, 0.13, 0.3));
  // rim
  const rim = new THREE.TorusGeometry(1, 0.03, 8, 64); rim.rotateX(PI / 2);
  mesh(g, rim, dark, V(0, h, 0.1), V(0.34, 1, 0.3));
  // dorsal ridges
  g.add(new THREE.Mesh(taperTube([V(0, h + 0.05, 0.38), V(0, h + 0.13, 0.15), V(0, h + 0.1, -0.15)], 0.012, { tubular: 20, radial: 8 }), shell));
  for (const s of [-1, 1]) g.add(new THREE.Mesh(taperTube([V(s * 0.12, h + 0.04, 0.3), V(s * 0.15, h + 0.1, 0.1), V(s * 0.14, h + 0.07, -0.1)], 0.008, { tubular: 16, radial: 6 }), shell));
  // lateral compound eyes
  for (const s of [-1, 1]) mesh(g, UNIT.eye, M.eye(0x101010), V(s * 0.16, h + 0.09, 0.1), V(0.018, 0.012, 0.035));
  // opisthosoma: hexagonal plate
  const sh = new THREE.Shape();
  [[0.2, 0], [0.18, -0.12], [0.08, -0.22], [-0.08, -0.22], [-0.18, -0.12], [-0.2, 0]].forEach(([x, y], i) => (i ? sh.lineTo(x, y) : sh.moveTo(x, y)));
  sh.lineTo(0.2, 0);
  const ex = new THREE.ExtrudeGeometry(sh, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.02, bevelSegments: 4 });
  ex.rotateX(-PI / 2);
  mesh(g, ex, shell, V(0, h - 0.005, -0.14));
  for (const s of [-1, 1]) for (let k = 0; k < 6; k++) spike(g, V(s * (0.2 - k * 0.022), h + 0.02, -0.15 - k * 0.032), V(s * (0.25 - k * 0.022), h + 0.02, -0.17 - k * 0.032), 0.006, dark);
  // Telson
  g.add(new THREE.Mesh(taperTube([V(0, h + 0.02, -0.34), V(0, h + 0.03, -0.55), V(0, h + 0.01, -0.85)], (t) => lerp(0.02, 0.003, t), { tubular: 20, radial: 8 }), shell));
  // legs barely visible underneath
  for (const s of [-1, 1]) for (let i = 0; i < 5; i++) walkLeg(g, V(s * 0.06, h - 0.01, 0.2 - i * 0.06), s, 0.16, 0.3 - i * 0.2, 0.01, dark, dark, { lift: 0.1, spines: 0, segs: 4 });
  g.userData.spine = [V(0, h + 0.04, 0.3), V(0, h + 0.05, 0.1), V(0, h + 0.03, -0.25)];
  return g;
}

// ---------- CRUSTACEANS ----------
function crustacean(p) {
  const g = new THREE.Group();
  const body = p.mat, dark = p.dark, h = p.h ?? 0.16;
  // Carapace (cephalothorax)
  const cl = p.carLen ?? 0.36, cr = p.carR ?? 0.075;
  const car = lathe([[0, 0], [cr * 0.7, cl * 0.05], [cr, cl * 0.35], [cr * 0.95, cl * 0.7], [cr * 0.55, cl * 0.95], [0, cl]], { segments: 40 });
  car.scale(1, 0.88, 1);
  mesh(g, car, p.carMat || body, V(0, h, -0.02));
  // cervical groove
  const grv = new THREE.TorusGeometry(cr * 0.96, 0.004, 6, 40, PI); grv.rotateZ(0);
  mesh(g, grv, dark, V(0, h, -0.02 + cl * 0.55), V(1, 0.88, 1));
  // Rostrum (serrated in shrimp)
  const rEnd = V(0, h + 0.03, -0.02 + cl + (p.rostrum ?? 0.08));
  g.add(new THREE.Mesh(taperTube([V(0, h + 0.035, -0.02 + cl * 0.85), V(0, h + 0.04, -0.02 + cl), rEnd], (t) => lerp(0.012, 0.001, t), { tubular: 12, radial: 8 }), body));
  if (p.serrated) for (let k = 1; k < 7; k++) { const q = V(0, h + 0.04, -0.02 + cl * 0.85 + k * ((p.rostrum ?? 0.08) + cl * 0.15) / 7); spike(g, q, q.clone().add(V(0, 0.012, 0.004)), 0.003, body); }
  // Gills inside (visible through glass carapace)
  if (p.gills) {
    for (const s of [-1, 1]) for (let k = 0; k < 6; k++) {
      const base = V(s * cr * 0.5, h - cr * 0.4, cl * 0.15 + k * cl * 0.1);
      for (let f = 0; f < 6; f++) spike(g, base, base.clone().add(V(s * 0.02, 0.07, (f - 2.5) * 0.008)), 0.004, M.glow(0xff3a5a, 1.8));
      ball(g, base, 0.008, M.glow(0xff3a5a, 2));
    }
    ball(g, V(0, h + cr * 0.6, cl * 0.4), 0.018, M.glow(0xff1e3c, 2));
  }
  // Abdomen: overlapping tergite shells along a curl
  const curl = p.curl ?? 0.25, n = 6, segL = p.segL ?? 0.075;
  let pos = V(0, h + 0.005, -0.02), ang = 0;
  const abPts = [];
  for (let i = 0; i < n; i++) {
    const r = cr * (1 - i * 0.09);
    const dir = V(0, -Math.sin(ang), -Math.cos(ang));
    pos = pos.clone().addScaledVector(dir, segL * (i === 0 ? 0.5 : 1));
    abPts.push({ pos: pos.clone(), ang, r });
    const m = mesh(g, UNIT.sphereHi, body, pos, V(r * 1.02, r * 0.85, segL * 0.75));
    m.rotation.x = ang;
    // pleura flaps
    for (const s of [-1, 1]) { const fm = mesh(g, UNIT.sphere, body, pos.clone().add(V(s * r * 0.8, -r * 0.45, 0)), V(r * 0.25, r * 0.4, segL * 0.42)); fm.rotation.x = ang; }
    // swimmerets
    for (const s of [-1, 1]) {
      const b = pos.clone().add(V(s * r * 0.35, -r * 0.7, 0));
      g.add(new THREE.Mesh(taperTube([b, b.clone().add(V(s * 0.01, -0.04, -0.01)), b.clone().add(V(s * 0.02, -0.06, -0.025))], (t) => lerp(0.006, 0.002, t), { tubular: 6, radial: 5 }), dark));
    }
    ang += curl;
  }
  // Tail fan: telson + uropods
  const last = abPts[n - 1], tdir = V(0, -Math.sin(last.ang), -Math.cos(last.ang));
  const tc = last.pos.clone().addScaledVector(tdir, segL * 0.9);
  const tel = mesh(g, UNIT.sphereHi, body, tc, V(0.035, 0.008, 0.07)); tel.rotation.x = last.ang;
  for (const s of [-1, 1]) for (const k of [0.5, 1]) {
    const u = mesh(g, UNIT.sphereHi, body, tc.clone().add(V(s * 0.03 * k + s * 0.02, 0, 0.01)), V(0.03, 0.007, 0.07)); u.rotation.set(last.ang, s * 0.35 * k, 0);
  }
  // Eyes on stalks
  const ez = -0.02 + cl * 0.93;
  for (const s of [-1, 1]) {
    const tip = V(s * 0.04, h + 0.045, ez + 0.02);
    g.add(new THREE.Mesh(taperTube([V(s * 0.015, h + 0.02, ez), tip], 0.008, { tubular: 4, radial: 6 }), body));
    mesh(g, UNIT.eye, M.eye(0x080808), tip, 0.016);
  }
  // Antennae (long) + antennules (short, forked)
  for (const s of [-1, 1]) {
    const b = V(s * 0.03, h, -0.02 + cl * 0.98);
    antenna(g, b, s, p.antLen ?? 0.9, dark, { style: 'back', r0: 0.008, beads: 0 });
    for (const f of [-1, 1]) g.add(new THREE.Mesh(taperTube([b.clone().add(V(-s * 0.012, 0.01, 0)), b.clone().add(V(s * 0.02, 0.04, 0.08)), b.clone().add(V(s * 0.04 + f * 0.015, 0.06, 0.16))], (t) => lerp(0.005, 0.0015, t), { tubular: 10, radial: 5 }), dark));
  }
  // Chelipeds
  for (const s of [-1, 1]) {
    const base = V(s * cr * 0.7, h - cr * 0.4, -0.02 + cl * 0.75);
    const cs = p.claw ?? 0.25;
    const elbow = base.clone().add(V(s * cs * 0.35, cs * 0.25, cs * 0.25));
    const wrist = elbow.clone().add(V(s * cs * 0.05, -cs * 0.08, cs * 0.45));
    limb(g, [base, elbow, wrist], cs * 0.09, cs * 0.12, body, dark, { spines: p.claw > 0.2 ? 2 : 0, spineMat: dark });
    chela(g, wrist, V(-s * 0.15, 0, 1), cs, p.clawMat || body, s, 0.3, dark);
  }
  // Walking legs (4 pairs)
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) walkLeg(g, V(s * cr * 0.6, h - cr * 0.5, -0.02 + cl * (0.6 - i * 0.14)), s, p.legLen ?? 0.3, 0.3 - i * 0.28, 0.009, body, dark, { lift: 0.2, spines: 0 });
  g.userData.spine = [V(0, h, -0.02 + cl * 0.9), V(0, h, -0.02 + cl * 0.45), V(0, h, 0), ...abPts.map((a) => a.pos.clone())];
  return g;
}

export function lobster() {
  return crustacean({ mat: M.chitin(0x8a1f12, { rough: 0.3, clear: 1, clearRough: 0.1 }), clawMat: M.chitin(0x7a1a0e, { rough: 0.28, clear: 1 }), dark: M.chitin(0x3a0c06), claw: 0.34, curl: 0.12, antLen: 0.6, legLen: 0.32 });
}
export function shrimp(opt = {}) {
  const mat = M.chitin(0xf08a6a, { rough: 0.25, clear: 1, clearRough: 0.05, sheen: 0.6, sheenColor: 0xffd0c0 });
  return crustacean({
    mat, carMat: opt.gills ? M.glass(0xffb0a0, 0.25) : mat, dark: M.chitin(0xc0503a), claw: 0.09, curl: 0.42, carR: 0.065, carLen: 0.34,
    segL: 0.07, antLen: 0.55, rostrum: 0.16, serrated: true, gills: !!opt.gills, legLen: 0.28, h: 0.2,
  });
}

export function crab(opt = {}) {
  const g = new THREE.Group();
  const ghost = opt.ghost;
  const body = ghost ? M.chitin(0xe8c9a0, { rough: 0.4, clear: 0.6, opacity: 0.55, side: THREE.DoubleSide }) : MAT.red();
  const dark = ghost ? M.chitin(0xc8a880, { opacity: 0.6 }) : M.chitin(0x3a0c06, { rough: 0.35 });
  const tipM = ghost ? dark : M.chitin(0x120604, { rough: 0.2 });
  const h = 0.16;
  // Carapace (separate group so the exuvia lid can open)
  const lid = new THREE.Group();
  const shell = new THREE.SphereGeometry(1, 64, 32, 0, PI * 2, 0, PI * 0.62);
  mesh(lid, shell, body, V(0, 0, 0), V(0.27, 0.11, 0.2));
  for (let i = -4; i <= 4; i++) { const a = PI / 2 + i * 0.16; const p = V(Math.cos(a) * 0.27, 0.0, Math.sin(a) * 0.2); spike(lid, p, p.clone().add(V(Math.cos(a) * 0.03, 0.01, Math.sin(a) * 0.03)), 0.01, body); }
  // granular bumps
  for (let i = 0; i < 26; i++) { const a = i * 2.4, r = 0.3 + (i % 5) * 0.13; ball(lid, V(Math.cos(a) * 0.2 * r, 0.1 * Math.sqrt(1 - r * r * 0.6), Math.sin(a) * 0.15 * r), 0.008, body); }
  lid.position.set(0, h, 0);
  if (ghost) { lid.position.set(0, h + 0.05, -0.12); lid.rotation.x = -0.55; lid.translateZ(0.12); }
  g.add(lid);
  // underside plate
  ellipsoid(g, V(0, h - 0.01, 0), 0.24, 0.05, 0.17, dark);
  // Eye stalks
  for (const s of [-1, 1]) {
    const tip = V(s * 0.06, h + 0.07, 0.2);
    g.add(new THREE.Mesh(taperTube([V(s * 0.03, h + 0.02, 0.17), tip], 0.008, { tubular: 4, radial: 6 }), body));
    mesh(g, UNIT.eye, ghost ? dark : M.eye(), tip, 0.017);
  }
  // Chelipeds
  for (const s of [-1, 1]) {
    const base = V(s * 0.17, h - 0.02, 0.12);
    const elbow = V(s * 0.3, h + 0.03, 0.2);
    const wrist = V(s * 0.27, h + 0.04, 0.32);
    limb(g, [base, elbow, wrist], 0.03, 0.035, body, dark, { spines: 2, spineMat: dark });
    chela(g, wrist, V(-s * 0.5, 0, 1), 0.24, body, s, 0.25, tipM);
  }
  // Walking legs with pointed dactyls
  const yaws = [0.45, 0.12, -0.2, -0.55];
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) {
    const a = yaws[i], dir = V(s * Math.cos(a), 0, Math.sin(a)), L = 0.45;
    const hip = V(s * 0.2 * Math.cos(a * 0.6), h - 0.02, 0.06 - i * 0.065);
    const k1 = hip.clone().addScaledVector(dir, L * 0.35); k1.y += L * 0.18;
    const k2 = k1.clone().addScaledVector(dir, L * 0.3); k2.y = L * 0.12;
    const ft = k2.clone().addScaledVector(dir, L * 0.18); ft.y = 0.003;
    limb(g, [hip, k1, k2, ft], 0.017, 0.01, body, dark, { tubular: 8 });
    spike(g, ft, ft.clone().add(V(0, -0.002, 0)).addScaledVector(dir, 0.05), 0.006, tipM);
  }
  g.userData.spine = [V(0, h + 0.02, 0.15), V(0, h + 0.03, 0), V(0, h + 0.02, -0.13)];
  return g;
}
export const exuvia = () => crab({ ghost: true });

export function woodlouse() {
  const g = new THREE.Group();
  const shell = M.chitin(0x5a5c60, { rough: 0.55, clear: 0.5, bump: 0.9 });
  const dark = M.chitin(0x2a2b2e, { rough: 0.6 });
  const h = 0.05, n = 10;
  const half = new THREE.SphereGeometry(1, 36, 12, 0, PI * 2, 0, PI / 2);
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const w = 0.2 * Math.sqrt(1 - Math.pow(t * 2 - 1, 2) * 0.75);
    const z = 0.3 - t * 0.62;
    const m = mesh(g, half, i % 2 ? shell : M.chitin(0x6a6c70, { rough: 0.55, clear: 0.5, bump: 0.9 }), V(0, h, z), V(w, w * 0.55, 0.055));
    m.rotation.x = -0.12;
  }
  ellipsoid(g, V(0, h + 0.02, 0.33), 0.08, 0.04, 0.05, dark);
  for (const s of [-1, 1]) {
    mesh(g, UNIT.eye, M.eye(), V(s * 0.06, h + 0.04, 0.34), 0.012);
    antenna(g, V(s * 0.04, h + 0.03, 0.37), s, 0.3, dark, { r0: 0.007, sweep: 0.8, beads: 6 });
    // uropods
    g.add(new THREE.Mesh(taperTube([V(s * 0.03, h, -0.33), V(s * 0.05, h, -0.38), V(s * 0.06, h - 0.005, -0.42)], (t) => lerp(0.01, 0.003, t), { tubular: 8, radial: 6 }), dark));
    for (let i = 0; i < 7; i++) walkLeg(g, V(s * 0.1, h - 0.005, 0.22 - i * 0.07), s, 0.14, 0.4 - i * 0.13, 0.007, dark, dark, { lift: 0.1, spines: 0, segs: 4 });
  }
  g.userData.spine = [V(0, h + 0.03, 0.32), V(0, h + 0.04, 0), V(0, h + 0.03, -0.3)];
  return g;
}

export function barnacle() {
  const g = new THREE.Group();
  const rockM = M.rock();
  const plate = M.chitin(0xd9d2c2, { rough: 0.8, clear: 0.2, bump: 1.2 });
  const cirri = M.chitin(0x8a5a3a, { rough: 0.6, sheen: 0.6, sheenColor: 0xffc890 });
  const rk = new THREE.DodecahedronGeometry(1, 2);
  const pos = rk.attributes.position;
  for (let i = 0; i < pos.count; i++) { const f = 1 + 0.12 * Math.sin(pos.getX(i) * 7) * Math.cos(pos.getZ(i) * 5); pos.setXYZ(i, pos.getX(i) * f, pos.getY(i) * f, pos.getZ(i) * f); }
  rk.computeVertexNormals();
  mesh(g, rk, rockM, V(0, 0.08, 0), V(0.45, 0.16, 0.35));
  const spots = [[0, 0.2, 0, 1.2], [0.2, 0.17, 0.1, 0.9], [-0.18, 0.17, 0.08, 0.85], [0.05, 0.16, -0.2, 0.95], [-0.12, 0.15, -0.15, 0.7], [0.25, 0.12, -0.12, 0.6]];
  spots.forEach(([x, y, z, s], idx) => {
    const cone = lathe([[0.075, 0], [0.07, 0.03], [0.05, 0.08], [0.03, 0.11], [0.022, 0.115], [0.0, 0.112]], { alongZ: false, segments: 36 });
    ridge(cone, 6, 0.12);
    mesh(g, cone, plate, V(x, y, z), s);
    const top = V(x, y + 0.11 * s, z);
    ellipsoid(g, top, 0.018 * s, 0.006 * s, 0.01 * s, M.chitin(0x2a2420, { rough: 0.4 }), false);
    if (idx < 4) {
      for (let k = 0; k < 6; k++) {
        const pts = [];
        const a0 = k * 1.05 + idx;
        for (let i = 0; i <= 10; i++) { const t = i / 10, a = a0 + t * 0.5; pts.push(top.clone().add(V(Math.cos(a) * 0.05 * t * s, (0.12 * Math.sin(t * PI * 0.8) - 0.03 * t * t) * s, Math.sin(a) * 0.05 * t * s))); }
        const tg = taperTube(pts, (t) => lerp(0.005, 0.0015, t) * s, { tubular: 20, radial: 5 });
        g.add(new THREE.Mesh(tg, cirri));
        for (let f = 1; f < 8; f++) { const q = tg.userData.curve.getPointAt(f / 8); spike(g, q, q.clone().add(V(0, 0.015 * s, 0.006)), 0.0012 * s, cirri); }
      }
    }
  });
  return g;
}

// ---------- MYRIAPODS & LARVAE (chain along a curve) ----------
function chainBody(g, curve, n, { w, hgt, segFill = 0.75, mats, legs, legMat, jointMat, legPairs = 1, legLen, flat = 1, liftY }) {
  const up = V(0, 1, 0);
  const frames = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const p = curve.getPointAt(t), tan = curve.getTangentAt(t).normalize();
    const right = new THREE.Vector3().crossVectors(up, tan).normalize();
    const u = new THREE.Vector3().crossVectors(tan, right).normalize();
    const ww = typeof w === 'function' ? w(t) : w;
    const hh = typeof hgt === 'function' ? hgt(t) : hgt;
    p.y += liftY ?? hh;
    const segLen = curve.getLength() / n;
    const m = new THREE.Mesh(UNIT.sphereHi, mats[i % mats.length]);
    m.position.copy(p);
    m.quaternion.copy(basisQ(right, u, tan));
    m.scale.set(ww, hh * flat, segLen * segFill);
    m.userData.lifeAnchor = p.clone(); // body coordinate taken from the segment centre (legs inherit it)
    const first = g.children.length;
    g.add(m);
    frames.push({ p, tan, right, u, ww, hh, segLen });
    if (legs) {
      for (let k = 0; k < legPairs; k++) {
        const off = (k - (legPairs - 1) / 2) * segLen * 0.45;
        for (const s of [-1, 1]) {
          const hip = p.clone().addScaledVector(right, s * ww * 0.85).addScaledVector(tan, off); hip.y -= hh * 0.3;
          const L = typeof legLen === 'function' ? legLen(t) : legLen;
          const knee = hip.clone().addScaledVector(right, s * L * 0.45).addScaledVector(tan, L * 0.05); knee.y += L * 0.25;
          const foot = knee.clone().addScaledVector(right, s * L * 0.45).addScaledVector(tan, -L * 0.15); foot.y = 0.004;
          limb(g, [hip, knee, foot], Math.max(0.004, L * 0.06), Math.max(0.002, L * 0.025), legMat, jointMat, { tubular: 5, radial: 6 });
        }
      }
    }
    for (let c = first; c < g.children.length; c++) g.children[c].userData.lifeAnchor = p.clone();
  }
  return frames;
}

export function centipede() {
  const g = new THREE.Group();
  const a = M.chitin(0x8a2a10, { rough: 0.3, clear: 1 }), b = M.chitin(0x6a1e0a, { rough: 0.3, clear: 1 });
  const legM = M.chitin(0xe0a030, { rough: 0.4 }), jm = M.chitin(0x8a5a10);
  const curve = new THREE.CatmullRomCurve3([V(0.05, 0, 0.55), V(-0.12, 0, 0.3), V(0.1, 0, 0.0), V(-0.08, 0, -0.3), V(0.06, 0, -0.55)]);
  const n = 21;
  const fr = chainBody(g, curve, n, { w: (t) => 0.06 * (1 - 0.25 * Math.abs(t - 0.4)), hgt: 0.035, segFill: 0.72, flat: 0.9, mats: [a, b], legs: true, legMat: legM, jointMat: jm, legLen: (t) => (t > 0.94 ? 0.22 : 0.12), liftY: 0.05 });
  // head (at t=0 end) with forcipules + antennae
  const f0 = fr[0], head = f0.p.clone().addScaledVector(f0.tan, -f0.segLen * 0.8);
  const hm = new THREE.Mesh(UNIT.sphereHi, a); hm.position.copy(head); hm.quaternion.copy(basisQ(f0.right, f0.u, f0.tan)); hm.scale.set(0.055, 0.03, 0.05); g.add(hm);
  const fwd = f0.tan.clone().negate();
  for (const s of [-1, 1]) {
    const base = head.clone().addScaledVector(f0.right, s * 0.03).addScaledVector(fwd, 0.02);
    g.add(new THREE.Mesh(taperTube([base, base.clone().addScaledVector(fwd, 0.05).addScaledVector(f0.right, s * 0.03), base.clone().addScaledVector(fwd, 0.08).addScaledVector(f0.right, -s * 0.015)], (t) => lerp(0.012, 0.002, t), { tubular: 12, radial: 8 }), M.chitin(0x120604, { rough: 0.2 })));
    const ab = head.clone().addScaledVector(fwd, 0.04).addScaledVector(f0.right, s * 0.015); ab.y += 0.01;
    const pts = [ab, ab.clone().addScaledVector(fwd, 0.12).addScaledVector(f0.right, s * 0.06).add(V(0, 0.05, 0)), ab.clone().addScaledVector(fwd, 0.28).addScaledVector(f0.right, s * 0.15).add(V(0, 0.04, 0))];
    const tg = taperTube(pts, (t) => lerp(0.006, 0.002, t), { tubular: 24, radial: 5 }); g.add(new THREE.Mesh(tg, legM));
  }
  g.userData.spine = [head.clone(), ...fr.filter((_, i) => i % 3 === 0).map((f) => f.p.clone())];
  return g;
}

export function millipede() {
  const g = new THREE.Group();
  const a = M.chitin(0x1a1412, { rough: 0.22, clear: 1, clearRough: 0.05 }), b = M.chitin(0x2a1a12, { rough: 0.22, clear: 1 });
  const stripe = M.chitin(0xd06a1a, { rough: 0.3, clear: 1 });
  const legM = M.chitin(0xb08a6a, { rough: 0.5 });
  // body: straight front, coiling spiral rear
  const pts = [V(0, 0, 0.5), V(0.02, 0, 0.3), V(0, 0, 0.1)];
  for (let i = 0; i <= 14; i++) { const t = i / 14, ang = -PI / 2 + t * PI * 2.6, r = 0.28 - t * 0.17; pts.push(V(Math.cos(ang) * r + 0.0, 0, Math.sin(ang) * r - 0.18)); }
  const curve = new THREE.CatmullRomCurve3(pts);
  const n = 34;
  const fr = chainBody(g, curve, n, { w: (t) => 0.045 * (1 - 0.4 * t), hgt: (t) => 0.045 * (1 - 0.4 * t), segFill: 0.62, mats: [a, b], legs: true, legPairs: 2, legMat: legM, jointMat: legM, legLen: (t) => 0.06 * (1 - 0.4 * t) });
  // orange paranota stripes on each segment
  fr.forEach((f, i) => { if (i % 1 === 0) for (const s of [-1, 1]) { const m = new THREE.Mesh(UNIT.sphere, stripe); m.position.copy(f.p).addScaledVector(f.right, s * f.ww * 0.85); m.position.y += f.hh * 0.2; m.quaternion.copy(basisQ(f.right, f.u, f.tan)); m.scale.set(f.ww * 0.3, f.hh * 0.25, f.segLen * 0.4); g.add(m); } });
  const f0 = fr[0], fwd = f0.tan.clone().negate();
  const head = f0.p.clone().addScaledVector(fwd, f0.segLen * 0.7);
  ellipsoid(g, head, 0.045, 0.04, 0.035, a);
  for (const s of [-1, 1]) {
    ball(g, head.clone().addScaledVector(f0.right, s * 0.03).add(V(0, 0.015, 0.02)), 0.008, M.eye(), true);
    antenna(g, head.clone().addScaledVector(f0.right, s * 0.02).addScaledVector(fwd, 0.02), s, 0.14, legM, { r0: 0.006, sweep: 0.6, beads: 6 });
  }
  g.userData.spine = [head.clone(), ...fr.filter((_, i) => i % 2 === 0).map((f) => f.p.clone())];
  return g;
}

export function caterpillar() {
  const g = new THREE.Group();
  const green = M.chitin(0x6aa83a, { rough: 0.6, clear: 0.3, sheen: 0.5, sheenColor: 0xd8ff9a, bump: 0.6 });
  const band = M.chitin(0x1a1a10, { rough: 0.5 });
  const yellow = M.chitin(0xf0c020, { rough: 0.5 });
  const curve = new THREE.CatmullRomCurve3([V(0, 0, 0.42), V(0.06, 0, 0.22), V(-0.04, 0, 0.0), V(0.05, 0, -0.2), V(0, 0, -0.42)]);
  const n = 13;
  const fr = chainBody(g, curve, n, { w: (t) => 0.07 * (1 - 0.2 * Math.abs(t - 0.5)), hgt: (t) => 0.065 * (1 - 0.2 * Math.abs(t - 0.5)), segFill: 0.78, mats: [green], legs: false, liftY: 0.06 });
  fr.forEach((f, i) => {
    // dark band + yellow spots + spiracle
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.06, 8, 32), band);
    ring.position.copy(f.p); ring.quaternion.copy(basisQ(f.right, f.u, f.tan)); ring.scale.set(f.ww * 0.98, f.hh * 0.98, f.ww * 0.5); g.add(ring);
    for (const s of [-1, 1]) {
      ball(g, f.p.clone().addScaledVector(f.right, s * f.ww * 0.55).addScaledVector(f.u, f.hh * 0.75), 0.012, yellow);
      ball(g, f.p.clone().addScaledVector(f.right, s * f.ww * 0.95), 0.006, M.chitin(0x0a0a0a));
      // setae
      const q = f.p.clone().addScaledVector(f.right, s * f.ww * 0.3).addScaledVector(f.u, f.hh * 0.95);
      spike(g, q, q.clone().addScaledVector(f.u, 0.04).addScaledVector(f.right, s * 0.02), 0.003, band);
    }
    // true legs (first 3) and prolegs (mid + anal)
    const under = f.p.clone().addScaledVector(f.u, -f.hh * 0.85);
    if (i < 3) for (const s of [-1, 1]) { const hip = under.clone().addScaledVector(f.right, s * f.ww * 0.4); spike(g, hip, V(hip.x + s * 0.01, 0.003, hip.z), 0.009, band); }
    if ((i >= 5 && i <= 8) || i === n - 1) for (const s of [-1, 1]) { const hip = under.clone().addScaledVector(f.right, s * f.ww * 0.45); const m = mesh(g, UNIT.cyl, green, V(hip.x, (hip.y + 0.004) / 2, hip.z), V(0.016, Math.max(0.01, hip.y - 0.004), 0.016)); m.userData.x = 1; ball(g, V(hip.x, 0.006, hip.z), 0.017, band); }
  });
  const f0 = fr[0], fwd = f0.tan.clone().negate();
  const head = f0.p.clone().addScaledVector(fwd, f0.segLen * 0.7);
  ellipsoid(g, head, 0.06, 0.06, 0.05, M.chitin(0x3a5a1a, { rough: 0.35, clear: 0.8 }));
  for (const s of [-1, 1]) for (let k = 0; k < 6; k++) ball(g, head.clone().add(V(s * (0.035 + (k % 3) * 0.006), 0.005 + Math.floor(k / 3) * 0.012, 0.03)), 0.005, M.eye(), true);
  for (const s of [-1, 1]) spike(g, head.clone().add(V(s * 0.015, -0.035, 0.04)), head.clone().add(V(0, -0.05, 0.06)), 0.008, band);
  g.userData.spine = [head.clone(), ...fr.map((f) => f.p.clone())];
  return g;
}

export function pupa() {
  const g = new THREE.Group();
  const wood = M.chitin(0x4a3220, { rough: 0.9, clear: 0, bump: 1.4 });
  const jade = M.chitin(0x3fae6a, { rough: 0.15, clear: 1, clearRough: 0.05, sheen: 0.4, sheenColor: 0xbfffd0 });
  const gold = M.chitin(0xffd36a, { rough: 0.2, metal: 1, clear: 1, emissive: 0x6a4a00, emissiveIntensity: 0.6 });
  const top = 0.78;
  for (const x of [-0.3, 0.3]) g.add(new THREE.Mesh(taperTube([V(x, 0, 0), V(x * 0.98, top * 0.5, 0.01), V(x * 0.95, top, 0)], 0.02, { tubular: 10, radial: 10 }), wood));
  g.add(new THREE.Mesh(taperTube([V(-0.36, top, 0), V(-0.1, top + 0.03, 0.02), V(0.15, top - 0.01, -0.01), V(0.36, top + 0.01, 0)], 0.024, { tubular: 30, radial: 12 }), wood));
  g.add(new THREE.Mesh(taperTube([V(0, top - 0.02, 0), V(0, top - 0.06, 0)], 0.005, { tubular: 4, radial: 6 }), M.chitin(0x1a1a1a)));
  const body = lathe([[0.004, 0], [0.03, -0.03], [0.07, -0.1], [0.088, -0.17], [0.078, -0.24], [0.05, -0.3], [0.02, -0.34], [0, -0.35]], { alongZ: false, segments: 48 });
  mesh(g, body, jade, V(0, top - 0.06, 0));
  // gold crown dots + wing case lines
  for (let k = 0; k < 10; k++) { const a = (k / 10) * PI * 2; ball(g, V(Math.cos(a) * 0.072, top - 0.15, Math.sin(a) * 0.072), 0.007, gold); }
  for (const s of [-1, 1]) g.add(new THREE.Mesh(taperTube([V(s * 0.05, top - 0.12, 0.06), V(s * 0.07, top - 0.22, 0.05), V(s * 0.03, top - 0.32, 0.03)], 0.004, { tubular: 16, radial: 5 }), gold));
  g.userData.spine = [V(0, top - 0.1, 0), V(0, top - 0.2, 0), V(0, top - 0.35, 0)];
  return g;
}

export function trilobite() {
  const g = new THREE.Group();
  const stone = M.chitin(0x3a3632, { rough: 0.6, clear: 0.3, bump: 1.5 });
  const slab = M.rock();
  mesh(g, UNIT.box, slab, V(0, 0.05, 0), V(0.75, 0.1, 1.0));
  const y = 0.11;
  const ceph = new THREE.SphereGeometry(1, 48, 16, 0, PI * 2, 0, PI / 2);
  mesh(g, ceph, stone, V(0, y, 0.25), V(0.24, 0.07, 0.14));
  mesh(g, UNIT.sphereHi, stone, V(0, y + 0.05, 0.27), V(0.06, 0.04, 0.1));
  for (const s of [-1, 1]) {
    mesh(g, UNIT.eye, M.chitin(0x2a2622, { rough: 0.3, flat: true }), V(s * 0.1, y + 0.045, 0.24), V(0.03, 0.02, 0.04));
    g.add(new THREE.Mesh(taperTube([V(s * 0.22, y, 0.2), V(s * 0.26, y, 0.08), V(s * 0.25, y, -0.05)], (t) => lerp(0.015, 0.002, t), { tubular: 12, radial: 6 }), stone));
  }
  for (let i = 0; i < 11; i++) {
    const z = 0.1 - i * 0.032, k = 1 - i * 0.035;
    mesh(g, UNIT.sphereHi, stone, V(0, y + 0.03, z), V(0.055 * k, 0.035, 0.018));
    for (const s of [-1, 1]) {
      const m = mesh(g, UNIT.sphereHi, stone, V(s * 0.13 * k, y + 0.015, z), V(0.085 * k, 0.018, 0.016));
      m.rotation.y = s * 0.15;
      spike(g, V(s * 0.2 * k, y + 0.012, z), V(s * 0.24 * k, y + 0.01, z - 0.03), 0.006, stone);
    }
  }
  const pyg = new THREE.SphereGeometry(1, 32, 12, 0, PI * 2, 0, PI / 2);
  mesh(g, pyg, stone, V(0, y, -0.28), V(0.14, 0.04, 0.08));
  return g;
}

// Enlarged jointed appendage: segments with arthrodial membranes; femur cut-away shows muscle.
export function appendage() {
  const g = new THREE.Group();
  const seg = M.chitin(0x7a4a22, { rough: 0.35, clear: 1 });
  const memb = M.chitin(0xe8d8b0, { rough: 0.7, clear: 0.1 });
  const glassM = M.glass(0xffe0b0, 0.2);
  const muscle = M.glow(0xff3a3a, 0.6);
  mesh(g, UNIT.cyl, M.metal(0x1a1d20, 0.4), V(0, 0.03, 0), V(0.3, 0.06, 0.3));
  mesh(g, UNIT.cyl, M.brass(), V(0, 0.4, -0.15), V(0.02, 0.8, 0.02));
  const J = [V(0, 0.82, -0.15), V(0.0, 0.9, -0.02), V(0.05, 1.0, 0.05), V(0.12, 1.35, 0.2), V(0.2, 0.85, 0.33), V(0.24, 0.55, 0.42), V(0.25, 0.4, 0.5)];
  const radii = [0.07, 0.06, 0.055, 0.05, 0.035, 0.025, 0.02];
  for (let i = 0; i < J.length - 1; i++) {
    const a = J[i], b = J[i + 1];
    const mat = i === 2 ? glassM : seg;
    g.add(new THREE.Mesh(taperTube([a, a.clone().lerp(b, 0.5), b], (t) => lerp(radii[i], radii[i + 1], t) * (1 + 0.25 * Math.sin(PI * t)), { tubular: 16, radial: 18 }), mat));
    ball(g, b, radii[i + 1] * 1.1, memb, true);
    if (i === 2) {
      for (let k = 0; k < 6; k++) {
        const off = V(Math.cos(k) * 0.02, 0, Math.sin(k) * 0.02);
        g.add(new THREE.Mesh(taperTube([a.clone().add(off), a.clone().lerp(b, 0.5).add(off.clone().multiplyScalar(1.6)), b.clone().add(off.multiplyScalar(0.5))], (t) => 0.006 + 0.008 * Math.sin(PI * t), { tubular: 12, radial: 6 }), muscle));
      }
    }
    for (let s = 0; s < (i > 2 ? 4 : 0); s++) { const p = a.clone().lerp(b, (s + 1) / 5); spike(g, p, p.clone().add(V(0.04, 0.01, -0.02)), 0.006, M.chitin(0x2a1a0a)); }
  }
  spike(g, J[6], J[6].clone().add(V(0.01, -0.05, 0.08)), 0.012, M.chitin(0x120a04));
  ball(g, J[0], 0.08, memb, true);
  return g;
}

// Comparison board for the review room (own texture: disposed with its room).
export function board() {
  const g = new THREE.Group();
  const tex = textTexture([
    { text: 'مقارنة مجموعات المفصليات', size: 70, color: '#5ef0b6', weight: 900 },
    { text: 'القشريات: رأس صدري وبطن، زوجان من قرون الاستشعار، خياشيم', size: 46, weight: 700 },
    { text: 'العنكبيات: رأس صدري وبطن، ٤ أزواج أرجل، بلا قرون استشعار', size: 46, weight: 700 },
    { text: 'الحشرات: رأس وصدر وبطن، ٣ أزواج أرجل، قصبات هوائية', size: 46, weight: 700 },
    { text: 'ذوات الأرجل المئة: زوج أرجل لكل حلقة، مفترسة', size: 46, weight: 700 },
    { text: 'ذوات الأرجل الألف: زوجان لكل حلقة، عاشبة', size: 46, weight: 700 },
  ], { w: 1280, h: 800, border: '#ffb547', align: 'right', pad: 60 });
  const mat = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.55, roughness: 0.5 });
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.75), mat);
  panel.position.set(0, 0.75, 0);
  panel.userData.ownMaterial = true; panel.userData.ownTexture = true;
  g.add(panel);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.83, 0.04), M.brass());
  frame.position.set(0, 0.75, -0.025);
  g.add(frame);
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.36, 0.06), M.metal());
  post.position.set(0, 0.18, -0.03);
  g.add(post);
  g.userData.noBake = true;
  return g;
}

const BUILDERS = {
  grasshopper, nymph, bee, ant, mosquito, butterfly, beetle, xray,
  spider, scorpion, tick, horseshoe, lobster, shrimp, crab, exuvia, woodlouse, barnacle,
  centipede, millipede, caterpillar, pupa, trilobite, appendage, board,
};
// Other chapters register their own exhibit models here (lifeforms.js).
export function registerSpecimen(kind, fn) { BUILDERS[kind] = fn; }

// Setae (sensory bristles / pile) grown on the cuticle after baking: [count, colour, length factor].
// Area-weighted surface sampling, so dense where there is more cuticle; hairs lean posteriorly (-Z).
const SETAE = {
  bee: [2600, 0x6a4a1c, 1.6], spider: [2400, 0x2a1d14, 1.4], caterpillar: [1800, 0x3a2a10, 2.2],
  butterfly: [1100, 0x3d2c1a, 1.0], mosquito: [700, 0x2a2a2a, 0.7], grasshopper: [700, 0x3a3020, 0.6],
  nymph: [400, 0x3a3020, 0.5], ant: [500, 0x2a1a0e, 0.6], beetle: [300, 0x1a1208, 0.45],
  scorpion: [700, 0x3a2a10, 0.6], tick: [350, 0x2a1a10, 0.5], horseshoe: [250, 0x2a2418, 0.5],
  lobster: [500, 0x4a2a1a, 0.5], shrimp: [300, 0x5a4030, 0.45], crab: [800, 0x3a2414, 0.65],
  woodlouse: [300, 0x3a3630, 0.4], centipede: [600, 0x3a2410, 0.6], millipede: [400, 0x2a1a10, 0.45],
  appendage: [300, 0x3a2414, 0.6],
};
const _n = new THREE.Vector3(), _p = new THREE.Vector3(), _d = new THREE.Vector3(), _u = new THREE.Vector3(), _w = new THREE.Vector3();
function growSetae(baked, kind, size) {
  const spec = SETAE[kind];
  if (!spec) return;
  const hosts = baked.children.filter((m) => m.isMesh && m.material.userData?.hairOK);
  if (!hosts.length) return;
  const area = hosts.map((m) => {
    const g = m.geometry, p = g.attributes.position, idx = g.index;
    const n = idx ? idx.count : p.count;
    let a = 0;
    const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
    for (let i = 0; i < n; i += 3) {
      const i0 = idx ? idx.getX(i) : i, i1 = idx ? idx.getX(i + 1) : i + 1, i2 = idx ? idx.getX(i + 2) : i + 2;
      A.fromBufferAttribute(p, i0); B.fromBufferAttribute(p, i1); C.fromBufferAttribute(p, i2);
      a += B.sub(A).cross(C.sub(A)).length() * 0.5;
    }
    return a;
  });
  const total = area.reduce((x, y) => x + y, 0) || 1;
  const [count, color, lenK] = spec;
  const pos = [], nor = [], life = [];
  hosts.forEach((m, hi) => {
    const n = Math.round((count * area[hi]) / total);
    if (n < 1) return;
    const sampler = new MeshSurfaceSampler(m).build();
    const hl = m.geometry.attributes.aLifeU, hidx = m.geometry.index;
    for (let k = 0; k < n; k++) {
      const fi = sampler._sampleFaceIndex();
      sampler._sampleFace(fi, _p, _n);
      if (hl) { const u = hl.getX(hidx ? hidx.getX(fi * 3) : fi * 3); life.push(u, u, u, u, u, u, u, u, u); }
      const len = size * 0.016 * lenK * (0.55 + Math.random() * 0.9), r = len * 0.07;
      _d.copy(_n).multiplyScalar(0.62).add(_w.set((Math.random() - 0.5) * 0.35, (Math.random() - 0.5) * 0.2, -0.5)).normalize();
      _u.set(0, 1, 0); if (Math.abs(_d.y) > 0.9) _u.set(1, 0, 0);
      const e1 = new THREE.Vector3().crossVectors(_d, _u).normalize(), e2 = new THREE.Vector3().crossVectors(_d, e1);
      const base = _p.clone().addScaledVector(_n, -r);
      const tip = base.clone().addScaledVector(_d, len).addScaledVector(_n, len * 0.12); // slight curl
      const B = [0, 1, 2].map((j) => { const a = (j / 3) * Math.PI * 2; return base.clone().addScaledVector(e1, Math.cos(a) * r).addScaledVector(e2, Math.sin(a) * r); });
      for (let j = 0; j < 3; j++) {
        const a = B[j], b = B[(j + 1) % 3];
        const fn = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(tip, a)).normalize();
        pos.push(a.x, a.y, a.z, b.x, b.y, b.z, tip.x, tip.y, tip.z);
        for (let q = 0; q < 3; q++) nor.push(fn.x, fn.y, fn.z);
      }
    }
  });
  if (!pos.length) return;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  if (life.length === pos.length / 3) g.setAttribute('aLifeU', new THREE.Float32BufferAttribute(life, 1));
  g.computeBoundingSphere();
  const hair = new THREE.Mesh(g, M.hair(color));
  hair.castShadow = false; hair.receiveShadow = true;
  hair.userData.hair = true;
  baked.add(hair);
}

// Build + bake a specimen by kind. Result is centred on the turntable and sized to `size` metres.
export function buildSpecimen(kind, opts = {}, size = 1.0) {
  const make = BUILDERS[kind];
  if (!make) throw new Error('Unknown specimen ' + kind);
  const raw = make(opts);
  if (raw.userData.noBake) return raw;
  const alive = !!LIFE[kind];
  if (alive && raw.userData.spine) {
    // Anchored parts (chain segments + their legs) get their body coordinate from the anchor point.
    const sp = resampleSpine(raw.userData.spine);
    raw.traverse((o) => { if (o.isMesh && o.userData.lifeAnchor) o.userData.lifeU = projectU(o.userData.lifeAnchor, sp); });
  }
  const baked = bake(raw, { lifeTags: alive });
  const box = new THREE.Box3().setFromObject(baked);
  const ext = Math.max(box.max.x - box.min.x, box.max.z - box.min.z, box.max.y - box.min.y);
  const s = size / ext;
  const cx = (box.max.x + box.min.x) / 2, cz = (box.max.z + box.min.z) / 2;
  baked.children.forEach((m) => { m.geometry.translate(-cx, -box.min.y, -cz); m.geometry.scale(s, s, s); m.geometry.computeBoundingSphere(); });
  const spine = raw.userData.spine || [V(0, (box.max.y - box.min.y) * 0.4 + box.min.y, box.max.z), V(0, (box.max.y - box.min.y) * 0.4 + box.min.y, box.min.z)];
  baked.userData.spine = spine.map((p) => V((p.x - cx) * s, (p.y - box.min.y) * s, (p.z - cz) * s));
  baked.userData.size = size;
  if (alive) prepareLife(baked, kind);
  growSetae(baked, kind, size);
  return baked;
}

// ---------- LIFE: breathing, antennae, body & leg waves (vertex shader, zero CPU per frame) ----------
// Every vertex carries one float, its body coordinate u along the spine (0 head .. 1 tail, < 0 ahead of the
// head = antennae / palps, > 1 behind the tail). The shader rebuilds the local body axis from 16 spine
// samples and deforms around it: abdominal pumping, antenna sway, lateral body waves, peristaltic humps,
// metachronal leg waves, tail sway and slow wing breathing. Rates are per second; amplitudes x size.
export const LIFE_T = { value: 0 }; // shared clock, advanced by the gallery
const SP_N = 16;
const LIFE = {
  grasshopper: { b: 0.06, br: 0.5, zone: [0.42, 1], ant: 0.03, ar: 0.3 },
  nymph: { b: 0.06, br: 0.55, zone: [0.42, 1], ant: 0.03, ar: 0.35 },
  bee: { b: 0.08, br: 0.9, zone: [0.45, 1], ant: 0.025, ar: 0.5 },
  ant: { b: 0.05, br: 0.6, zone: [0.55, 1], ant: 0.04, ar: 0.6 },
  mosquito: { b: 0.05, br: 0.7, zone: [0.45, 1], ant: 0.02, ar: 0.4 },
  butterfly: { b: 0.04, br: 0.5, zone: [0.45, 1], ant: 0.025, ar: 0.3, wing: 0.05 },
  beetle: { b: 0.025, br: 0.4, zone: [0.45, 1], ant: 0.03, ar: 0.3 },
  spider: { b: 0.045, br: 0.35, zone: [0.5, 1], ant: 0.012, ar: 0.5 },
  scorpion: { b: 0.02, br: 0.3, zone: [0.2, 0.5], ant: 0.012, ar: 0.25, tail: 0.025, tail0: 0.55 },
  tick: { b: 0.035, br: 0.25, zone: [0.25, 1], ant: 0.01, ar: 0.6 },
  horseshoe: { b: 0.012, br: 0.3, zone: [0.5, 0.85], tail: 0.02, tail0: 0.9 },
  lobster: { b: 0.012, br: 0.35, zone: [0.1, 0.45], ant: 0.04, ar: 0.25, leg: 0.006, legK: 3, legR: 2.5 },
  shrimp: { b: 0.015, br: 0.4, zone: [0.1, 0.45], ant: 0.045, ar: 0.3, leg: 0.008, legK: 3, legR: 3.5 },
  crab: { b: 0.01, br: 0.35, zone: [0.2, 0.8], ant: 0.015, ar: 0.6 },
  woodlouse: { b: 0.012, br: 0.4, zone: [0.2, 0.9], ant: 0.03, ar: 0.5, leg: 0.008, legK: 2, legR: 1.6 },
  centipede: { ant: 0.04, ar: 0.55, wave: 0.012, waveK: 1.3, waveR: 0.6, leg: 0.014, legK: 3.5, legR: 1.4, tail: 0.02, tail0: 0.95 },
  millipede: { ant: 0.025, ar: 0.5, wave: 0.004, waveK: 1, waveR: 0.4, leg: 0.008, legK: 5, legR: 1.1 },
  caterpillar: { b: 0.015, br: 0.3, zone: [0.1, 1], ant: 0.008, ar: 0.5, hump: 0.02, waveR: 0.45, wave: 0.006, waveK: 0.8, leg: 0.004, legK: 2, legR: 0.9 },
  pupa: { b: 0.012, br: 0.2, zone: [0, 1], tail: 0.02, tail0: 0 },
};

function resampleSpine(pts) {
  const c = new THREE.CatmullRomCurve3(pts.map((p) => p.clone()), false, 'centripetal');
  return Array.from({ length: SP_N }, (_, i) => c.getPointAt(i / (SP_N - 1)));
}
// Body coordinate of a point: nearest point on the spine polyline (end segments extended).
function projectU(p, sp, px = p.x, py = p.y, pz = p.z) {
  let best = Infinity, bu = 0;
  for (let j = 0; j < SP_N - 1; j++) {
    const a = sp[j], b = sp[j + 1];
    const ex = b.x - a.x, ey = b.y - a.y, ez = b.z - a.z;
    const l2 = ex * ex + ey * ey + ez * ez || 1e-9;
    let t = ((px - a.x) * ex + (py - a.y) * ey + (pz - a.z) * ez) / l2;
    if (j > 0) t = Math.max(t, 0);
    if (j < SP_N - 2) t = Math.min(t, 1);
    const dx = px - (a.x + ex * t), dy = py - (a.y + ey * t), dz = pz - (a.z + ez * t);
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 < best) { best = d2; bu = (j + t) / (SP_N - 1); }
  }
  return bu;
}
// Resolve unknown body coordinates and estimate the body-wall radius (median distance to the axis
// inside the breathing zone) so the pumping stays on the body and spares the legs.
function prepareLife(baked, kind) {
  const L = LIFE[kind], sp = resampleSpine(baked.userData.spine);
  const [z0, z1] = L.zone || [0.1, 0.95];
  const rs = [];
  const A = new THREE.Vector3();
  baked.children.forEach((m) => {
    const g = m.geometry, pos = g.attributes.position, lu = g.attributes.aLifeU;
    if (!lu) return;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      let u = lu.getX(i);
      if (Number.isNaN(u)) { u = projectU(null, sp, x, y, z); lu.setX(i, u); }
      if (i % 3 === 0 && u > z0 + 0.1 && u < z1 - 0.02) {
        const f = Math.min(Math.max(u, 0), 1) * (SP_N - 1), j = Math.min(Math.floor(f), SP_N - 2);
        A.lerpVectors(sp[j], sp[j + 1], f - j);
        rs.push(Math.hypot(x - A.x, y - A.y, z - A.z));
      }
    }
  });
  rs.sort((a, b) => a - b);
  const size = baked.userData.size;
  const rad = rs.length ? rs[Math.floor(rs.length * 0.5)] : size * 0.06;
  baked.userData.lifeSpine = sp;
  baked.userData.lifeRad = Math.min(Math.max(rad, size * 0.015), size * 0.3);
}

const LIFE_GLSL = /* glsl */`
attribute float aLifeU;
uniform float uLifeT;
uniform vec3 uSp[${SP_N}];
uniform vec4 uL0; // pump amp, pump rate, zone start, zone end
uniform vec4 uL1; // antenna amp, antenna rate, wave amp, wave count
uniform vec4 uL2; // wave rate, hump amp, leg amp, leg wave count
uniform vec4 uL3; // leg rate, tail amp, body radius, size
uniform vec4 uL4; // phase, wing amp, tail start, unused
vec3 lifeDeform(vec3 p) {
  float u = aLifeU;
  float x = clamp(u, 0.0, 1.0) * ${SP_N - 1}.0;
  int i = int(min(floor(x), ${SP_N - 2}.0));
  float f = x - float(i);
  vec3 a = uSp[i], b = uSp[i + 1];
  vec3 T = b - a;
  vec3 A = mix(a, b, f) + T * (u - clamp(u, 0.0, 1.0)) * ${SP_N - 1}.0;
  T = normalize(T);
  vec3 R = cross(vec3(0.0, 1.0, 0.0), T);
  R = dot(R, R) < 0.04 ? vec3(1.0, 0.0, 0.0) : normalize(R);
  vec3 off = p - A;
  float r = length(off);
  float S = uL3.w, t = uLifeT + uL4.x;
  float side = dot(off, R) >= 0.0 ? 1.0 : -1.0;
  // 1) abdominal pumping around the body axis (quick inhale, slower exhale)
  float wz = smoothstep(uL0.z, uL0.z + 0.15, u) * (1.0 - smoothstep(uL0.w, uL0.w + 0.15, u));
  float wr = 1.0 - smoothstep(uL3.z, uL3.z * 2.0, r);
  float ph = uL0.y * t;
  p += off * (uL0.x * (sin(ph) + 0.35 * sin(2.0 * ph + 0.6)) * wz * wr);
  // 2) antennae / palps sway from their bases (grows with the distance ahead of the head)
  float wa = clamp(-u * 5.0, 0.0, 2.0); wa *= wa * 0.5;
  float at = uL1.y * t;
  p.x += uL1.x * S * wa * (sin(at + side * 1.7) + 0.4 * sin(at * 2.3 + side));
  p.y += uL1.x * S * 0.6 * wa * sin(at * 0.8 + side * 2.4 + 1.0);
  // 3) lateral body wave travelling head -> tail
  p += R * (uL1.z * S * sin(6.2831853 * uL1.w * u - uL2.x * t) * smoothstep(-0.1, 0.1, u));
  // 4) peristaltic hump travelling tail -> head
  float hw = max(sin(6.2831853 * 0.8 * u + uL2.x * t), 0.0);
  p.y += uL2.y * S * hw * hw * hw * hw * smoothstep(-0.05, 0.05, u) * (1.0 - smoothstep(1.0, 1.1, u));
  // 5) metachronal leg wave: appendages beyond the body wall swing fore-aft in sequence, left/right alternate
  float wl = smoothstep(uL3.z * 1.05, uL3.z * 1.9, r) * step(-0.03, u) * step(u, 1.03);
  float lp = 6.2831853 * uL2.w * u - uL3.x * t + (side > 0.0 ? 3.14159 : 0.0);
  p += T * (uL2.z * S * sin(lp) * wl);
  p.y += uL2.z * S * 0.5 * max(cos(lp), 0.0) * wl;
  // 6) tail / trailing appendages sway, 7) wings slowly open and close
  float wt = smoothstep(uL4.z, uL4.z + 0.3, u);
  p += R * (uL3.y * S * wt * wt * sin(t * 1.25 + 0.7));
  p.y += uL4.y * max(abs(dot(off, R)) - uL3.z * 1.5, 0.0) * (0.5 + 0.5 * sin(t * 0.9));
  return p;
}
`;

// Give a baked specimen its own life-animated material copies (registered with `own` for disposal).
// Copies share one GPU program per material type (constant cache key); uniforms are per specimen.
export function addLife(spec, kind, own = (m) => m) {
  const L = LIFE[kind];
  if (!L || !spec.userData.lifeSpine) return null;
  const TAU = PI * 2, [z0, z1] = L.zone || [0, 1];
  const U = {
    uLifeT: LIFE_T,
    uSp: { value: spec.userData.lifeSpine },
    uL0: { value: new THREE.Vector4(L.b ?? 0, (L.br ?? 0.4) * TAU, z0, z1) },
    uL1: { value: new THREE.Vector4(L.ant ?? 0, (L.ar ?? 0.4) * TAU, L.wave ?? 0, L.waveK ?? 1) },
    uL2: { value: new THREE.Vector4((L.waveR ?? 0.5) * TAU, L.hump ?? 0, L.leg ?? 0, L.legK ?? 3) },
    uL3: { value: new THREE.Vector4((L.legR ?? 1) * TAU, L.tail ?? 0, spec.userData.lifeRad, spec.userData.size) },
    uL4: { value: new THREE.Vector4(Math.random() * 100, L.wing ?? 0, L.tail0 ?? 1, 0) },
  };
  const inject = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + LIFE_GLSL)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = lifeDeform(transformed);');
  };
  const key = () => 'life1';
  spec.children.forEach((m) => {
    if (!m.isMesh || !m.geometry.attributes.aLifeU) return;
    const mat = own(m.material.clone());
    mat.onBeforeCompile = inject;
    mat.customProgramCacheKey = key;
    m.material = mat;
  });
  spec.userData.life = U;
  return U;
}

// Dorsal-view stipple samples for engraved wall plates: [x, y, ink] in 0..1 of a bw x bh box (aspect
// kept, head up). Ink follows a top-left light (darker where the cuticle turns away) plus contours.
export function stipplePoints(spec, bw, bh, max = 42000) {
  const Lx = -0.39, Ly = 0.86, Lz = 0.33;
  let total = 0;
  spec.children.forEach((m) => { if (m.isMesh) total += m.geometry.attributes.position.count; });
  const step = Math.max(1, Math.ceil(total / max));
  const pts = [];
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  spec.children.forEach((m) => {
    if (!m.isMesh) return;
    const p = m.geometry.attributes.position, n = m.geometry.attributes.normal;
    if (!n) return;
    const hair = !!m.userData.hair, faint = m.material.transparent;
    for (let i = 0; i < p.count; i += step) {
      const ny = n.getY(i);
      if (ny < -0.25 && !hair) continue; // underside is hidden in a dorsal view
      const lam = Math.max(0, n.getX(i) * Lx + ny * Ly + n.getZ(i) * Lz);
      let ink = 0.1 + 0.9 * Math.pow(1 - lam, 1.6);
      if (Math.abs(ny) < 0.22) ink += 0.5;
      if (hair) ink *= 0.6;
      if (faint) ink *= 0.4;
      const x = p.getX(i), y = -p.getZ(i);
      pts.push(x, y, ink);
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  });
  const sp = Math.min(bw / Math.max(1e-6, maxX - minX), bh / Math.max(1e-6, maxY - minY)) * 0.92;
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  const out = new Float32Array(pts.length);
  for (let j = 0; j < pts.length; j += 3) {
    out[j] = 0.5 + ((pts[j] - cx) * sp) / bw;
    out[j + 1] = 0.5 + ((pts[j + 1] - cy) * sp) / bh;
    out[j + 2] = pts[j + 2];
  }
  return out;
}

// Internal organ systems laid along the specimen's spine (head -> tail), for dissection layers.
export function buildOrgans(spine, size, group) {
  const g = new THREE.Group();
  if (!spine || spine.length < 2 || group === 'none') return g;
  const r = size * 0.014;
  const curve = new THREE.CatmullRomCurve3(spine, false, 'centripetal');
  const len = curve.getLength();
  const up = V(0, 1, 0);
  const at = (t, dy = 0, side = 0) => {
    const p = curve.getPointAt(t), tan = curve.getTangentAt(t);
    const right = new THREE.Vector3().crossVectors(up, tan).normalize();
    return p.add(V(0, dy, 0)).addScaledVector(right, side);
  };
  const sample = (fn, n = 24) => Array.from({ length: n + 1 }, (_, i) => fn(i / n));
  const gut = M.glow(0xff8a2a, 1.0), heart = M.glow(0xff1e3c, 2.0), nerve = M.glow(0x2a7dff, 2.0), malp = M.glow(0xffe23a, 1.8);
  // Gut
  g.add(new THREE.Mesh(taperTube(sample((t) => at(t * 0.96 + 0.02)), (t) => r * (1 + 0.8 * Math.sin(Math.PI * t)), { tubular: 60, radial: 8 }), gut));
  // Dorsal heart + ostia
  const hc = taperTube(sample((t) => at(0.1 + t * 0.85, r * 2.6)), r * 0.45, { tubular: 50, radial: 6 });
  g.add(new THREE.Mesh(hc, heart));
  for (let i = 1; i < 7; i++) ball(g, hc.userData.curve.getPointAt(i / 7), r * 0.9, heart);
  // Ventral nerve cord + ganglia + brain
  const nc = taperTube(sample((t) => at(0.04 + t * 0.9, -r * 2.2)), r * 0.3, { tubular: 50, radial: 6 });
  g.add(new THREE.Mesh(nc, nerve));
  for (let i = 1; i < 9; i++) ball(g, nc.userData.curve.getPointAt(i / 9), r * 0.7, nerve);
  ball(g, at(0.02, r * 1.2), r * 2, M.glow(0xff7ad0, 1.6));
  // Excretory organs
  if (group === 'crustacean') {
    for (const s of [-1, 1]) ball(g, at(0.06, 0, s * r * 2.5), r * 1.3, M.glow(0x3aff6a, 1.8));
  } else {
    for (let k = 0; k < 6; k++) {
      const pts = sample((t) => { const a = k + t * 6; return at(0.45 + t * 0.2, Math.sin(a) * r * 2, Math.cos(a) * r * 2); }, 16);
      g.add(new THREE.Mesh(taperTube(pts, r * 0.18, { tubular: 24, radial: 4 }), malp));
    }
  }
  // Respiratory system
  if (group === 'insect' || group === 'myriapod') {
    const trach = M.glow(0xe8f6ff, 1.4);
    const n = Math.max(6, Math.round(len / (size * 0.06)));
    for (const s of [-1, 1]) {
      g.add(new THREE.Mesh(taperTube(sample((t) => at(0.05 + t * 0.9, r * 0.5, s * r * 2.8)), r * 0.22, { tubular: 50, radial: 5 }), trach));
      for (let i = 0; i < n; i++) {
        const t = 0.08 + (i / n) * 0.84, a = at(t, r * 0.5, s * r * 2.8);
        g.add(new THREE.Mesh(taperTube([a, at(t, r * 0.2, s * r * 4.2), at(t + 0.01, -r * 0.4, s * r * 5)], r * 0.16, { tubular: 6, radial: 4 }), trach));
        ball(g, at(t, -r * 0.4, s * r * 5), r * 0.35, M.chitin(0x0a0a0a));
      }
    }
  } else if (group === 'arachnid') {
    const lung = M.glow(0xff5a9a, 1.8);
    for (const s of [-1, 1]) for (let i = 0; i < 8; i++) mesh(g, UNIT.box, lung, at(0.5, -r * 2.5 + i * r * 0.45, s * r * 3.5), V(r * 3, r * 0.15, r * 3));
  } else if (group === 'crustacean') {
    const gill = M.glow(0xff7a6a, 1.6);
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) {
      const b = at(0.12 + i * 0.05, -r * 1.5, s * r * 3.5);
      for (let f = 0; f < 5; f++) spike(g, b, b.clone().add(V(s * r * 0.8, r * 4, (f - 2) * r * 0.6)), r * 0.15, gill);
    }
  }
  return g;
}
