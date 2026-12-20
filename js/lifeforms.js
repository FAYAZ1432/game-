// Procedural exhibit models for the non-arthropod chapters of Biology 1 (cells, the scientific method,
// classification, bacteria and viruses, protists, fungi, sponges and cnidarians, worms and molluscs,
// echinoderms and invertebrate chordates). Same convention as specimens.js: ground at y = 0, front
// toward +Z, any size (buildSpecimen() normalises it). Registered into the specimens builder table, so
// rooms, the dissection panel, the PC viewer and the X-ray work with them unchanged. All shared
// materials (cached by key), merged per material by bake() => one draw call per material per exhibit.
import * as THREE from 'three';
import { V, lerp, UNIT, taperTube, lathe, mesh, ball, ellipsoid, spike } from './geo.js';
import * as M from './materials.js';
import { textTexture } from './textures.js';
import { registerSpecimen } from './specimens.js';

const PI = Math.PI, TAU = PI * 2;
const R = (seed) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
// Organic materials (physical, shared): soft tissue, translucent membranes, cell walls, shells.
const flesh = (c, o = {}) => M.chitin(c, { rough: 0.55, clear: 0.35, bump: 0.25, ...o });
const jelly = (c, op = 0.32) => M.glass(c, op);
const tube = (g, pts, r, mat, o) => { const m = new THREE.Mesh(taperTube(pts.map((p) => (p.isVector3 ? p : V(...p))), r, o), mat); g.add(m); return m; };
const latheY = (prof, seg = 32) => lathe(prof, { alongZ: false, segments: seg });
function stand(g, r = 0.42, h = 0.08) { // dark plinth disc every exhibit sits on
  mesh(g, UNIT.cyl, M.metal(), V(0, h / 2, 0), V(r, h, r));
}

// ---------- Chapter 1: the study of life ----------
function cell() { // animal cell cut-away: membrane, nucleus + nucleolus, mitochondria, ER, vesicles
  const g = new THREE.Group(), r = R(11);
  stand(g, 0.5);
  const c = V(0, 0.55, 0);
  mesh(g, new THREE.SphereGeometry(0.46, 48, 32, 0, TAU * 0.78), jelly(0x9fe0ff, 0.28), c);
  ball(g, c.clone().add(V(0.04, 0.02, -0.04)), 0.17, flesh(0x6a2c8a), true);
  ball(g, c.clone().add(V(0.08, 0.06, 0.04)), 0.06, flesh(0x2a0f3a));
  for (let i = 0; i < 7; i++) {
    const a = r() * TAU, e = (r() - 0.5) * 1.4, d = 0.26 + r() * 0.12;
    const p = c.clone().add(V(Math.cos(a) * Math.cos(e) * d, Math.sin(e) * d, Math.sin(a) * Math.cos(e) * d));
    const m = ellipsoid(g, p, 0.07, 0.035, 0.035, flesh(0xd2562a));
    m.rotation.set(r() * PI, r() * PI, 0);
  }
  for (let k = 0; k < 3; k++) { // rough ER folds around the nucleus
    const pts = []; for (let i = 0; i <= 10; i++) { const a = i / 10 * PI * 1.3 + k; pts.push(c.clone().add(V(Math.cos(a) * (0.22 + k * 0.03), 0.04 * Math.sin(i * 1.7) + (k - 1) * 0.05, Math.sin(a) * (0.22 + k * 0.03)))); }
    tube(g, pts, 0.012, flesh(0x4a7ad8), { tubular: 40, radial: 5 });
  }
  for (let i = 0; i < 14; i++) { const a = r() * TAU, d = 0.12 + r() * 0.3; ball(g, c.clone().add(V(Math.cos(a) * d, (r() - 0.5) * 0.5, Math.sin(a) * d)), 0.018 + r() * 0.02, flesh(0xe8d070)); }
  return g;
}
function sprout() { // growth and development: pot, seedling, cotyledons, true leaves, roots in a glass pot
  const g = new THREE.Group();
  mesh(g, latheY([[0.2, 0], [0.24, 0.05], [0.27, 0.34], [0.29, 0.36], [0.0, 0.36]]), jelly(0xbfe8ff, 0.22));
  mesh(g, UNIT.cyl, M.rock ? M.rock() : flesh(0x3a2a1a), V(0, 0.16, 0), V(0.25, 0.3, 0.25));
  for (let k = 0; k < 6; k++) { const a = k / 6 * TAU; tube(g, [V(0, 0.3, 0), V(Math.cos(a) * 0.08, 0.2, Math.sin(a) * 0.08), V(Math.cos(a) * 0.16, 0.06, Math.sin(a) * 0.16)], (t) => lerp(0.012, 0.003, t), flesh(0xd8c8a0), { tubular: 10, radial: 5 }); }
  const st = flesh(0x5c8a2a);
  tube(g, [V(0, 0.32, 0), V(0.02, 0.55, 0), V(-0.02, 0.8, 0.02), V(0, 0.98, 0)], (t) => lerp(0.022, 0.012, t), st, { tubular: 16, radial: 8 });
  const leaf = new THREE.SphereGeometry(1, 16, 8);
  for (const [y, s, a] of [[0.66, 0.1, 0], [0.66, 0.1, PI], [0.9, 0.15, PI / 2], [0.9, 0.15, -PI / 2]]) {
    const m = mesh(g, leaf, flesh(0x6fb03a, { clear: 0.6 }), V(Math.cos(a) * s * 0.9, y, Math.sin(a) * s * 0.9), V(s, 0.012, s * 0.45));
    m.rotation.set(0, -a, 0.35);
  }
  return g;
}
function dna() { // inheritance: double helix with base-pair rungs on a stand
  const g = new THREE.Group();
  stand(g, 0.3);
  const H = 1.1, turns = 2.2, n = 26, a1 = [], a2 = [];
  for (let i = 0; i <= 60; i++) { const t = i / 60, a = t * turns * TAU, y = 0.12 + t * H; a1.push(V(Math.cos(a) * 0.16, y, Math.sin(a) * 0.16)); a2.push(V(Math.cos(a + PI) * 0.16, y, Math.sin(a + PI) * 0.16)); }
  tube(g, a1, 0.022, flesh(0x3a7ad8), { tubular: 120, radial: 8 });
  tube(g, a2, 0.022, flesh(0xd8463a), { tubular: 120, radial: 8 });
  const cols = [0xe8c84a, 0x5ad88a, 0xe87ad8, 0x7ad8e8];
  for (let i = 1; i < n; i++) {
    const t = i / n, a = t * turns * TAU, y = 0.12 + t * H;
    const p = V(Math.cos(a) * 0.15, y, Math.sin(a) * 0.15), q = V(Math.cos(a + PI) * 0.15, y, Math.sin(a + PI) * 0.15), m = p.clone().lerp(q, 0.5);
    tube(g, [p, m], 0.01, flesh(cols[i % 4]), { tubular: 2, radial: 5 });
    tube(g, [m, q], 0.01, flesh(cols[(i + 2) % 4]), { tubular: 2, radial: 5 });
  }
  return g;
}
function microscope() { // compound light microscope: base, arm, stage, objective turret, eyepiece
  const g = new THREE.Group(), body = M.paint ? M.paint(0x1d2a3a) : M.metal(), steel = M.metal(), glass = jelly(0xcfefff, 0.5);
  mesh(g, UNIT.box, body, V(0, 0.04, 0), V(0.42, 0.08, 0.5));
  tube(g, [V(0, 0.08, -0.17), V(0, 0.4, -0.2), V(0, 0.7, -0.08), V(0, 0.84, 0.04)], (t) => lerp(0.06, 0.045, t), body, { tubular: 16, radial: 10 });
  mesh(g, UNIT.box, steel, V(0, 0.34, 0.05), V(0.3, 0.02, 0.26));
  mesh(g, UNIT.cyl, M.glow(0xfff2c8, 1.4), V(0, 0.12, 0.05), V(0.04, 0.03, 0.04));
  mesh(g, UNIT.cyl, steel, V(0, 0.76, 0.07), V(0.08, 0.06, 0.08));
  for (let k = 0; k < 3; k++) { const a = k / 3 * TAU; tube(g, [V(Math.cos(a) * 0.05, 0.74, 0.07 + Math.sin(a) * 0.05), V(Math.cos(a) * 0.035, 0.6 + k * 0.03, 0.07 + Math.sin(a) * 0.035)], (t) => lerp(0.022, 0.014, t), steel, { tubular: 2, radial: 8 }); }
  tube(g, [V(0, 0.82, 0.06), V(0, 0.98, 0.0), V(0, 1.08, -0.06)], 0.03, body, { tubular: 6, radial: 10 });
  ball(g, V(0, 1.09, -0.065), 0.028, glass);
  for (const s of [-1, 1]) mesh(g, UNIT.cyl, steel, V(s * 0.08, 0.45, -0.18), V(0.05, 0.02, 0.05)).rotation.set(0, 0, PI / 2);
  return g;
}
function flask() { // the scientific method bench: Erlenmeyer flask, beaker with scale, test-tube rack
  const g = new THREE.Group(), gl = jelly(0xd8f4ff, 0.3);
  mesh(g, UNIT.box, M.wood(), V(0, 0.03, 0), V(0.9, 0.06, 0.4));
  mesh(g, latheY([[0.16, 0], [0.17, 0.02], [0.13, 0.22], [0.05, 0.36], [0.045, 0.48], [0.05, 0.5]]), gl, V(-0.22, 0.06, 0));
  mesh(g, latheY([[0.15, 0], [0.16, 0.02], [0.11, 0.18], [0.0, 0.18]]), M.glow(0x3af0a0, 0.6), V(-0.22, 0.065, 0));
  mesh(g, latheY([[0.12, 0], [0.13, 0.32], [0.14, 0.33]]), gl, V(0.12, 0.06, 0.02));
  mesh(g, UNIT.cyl, M.glow(0x4a8aff, 0.5), V(0.12, 0.16, 0.02), V(0.115, 0.2, 0.115));
  mesh(g, UNIT.box, M.wood(), V(0.36, 0.14, 0), V(0.16, 0.02, 0.1));
  for (let i = 0; i < 4; i++) {
    const x = 0.3 + i * 0.04;
    mesh(g, UNIT.cyl, gl, V(x, 0.2, 0), V(0.014, 0.26, 0.014));
    mesh(g, UNIT.cyl, M.glow([0xff5a3a, 0xffd23a, 0x3aff8a, 0x3ab8ff][i], 0.5), V(x, 0.12, 0), V(0.012, 0.08 + i * 0.03, 0.012));
  }
  return g;
}

// ---------- Chapter 2: organizing the diversity of life ----------
const RANKS = ['المملكة', 'الشعبة', 'الطائفة', 'الرتبة', 'الفصيلة', 'الجنس', 'النوع'];
function taxboard() { // the seven classification ranks, widest at the base
  const g = new THREE.Group();
  for (let i = 0; i < RANKS.length; i++) {
    const w = lerp(1.2, 0.35, i / (RANKS.length - 1)), y = 0.08 + i * 0.16;
    const tex = textTexture([{ text: RANKS[i], size: 64, weight: 900, color: '#f2ead6' }], { w: 512, h: 96, bg: '#1b2a24', border: '#5ef0b6' });
    const mat = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.35, roughness: 0.6 });
    mat.userData.ownTexture = tex;
    mesh(g, UNIT.box, M.metal(), V(0, y, -0.02), V(w + 0.03, 0.14, 0.05));
    mesh(g, new THREE.PlaneGeometry(w, 0.12), mat, V(0, y, 0.006));
  }
  return g;
}
function cladogram() { // branching tree of life (shared ancestors at the nodes)
  const g = new THREE.Group(), br = flesh(0x8a6a3a, { clear: 0.2 }), node = M.glow(0x5ef0b6, 1.1);
  stand(g, 0.45);
  const grow = (p, dir, len, depth) => {
    const q = p.clone().addScaledVector(dir, len);
    tube(g, [p, p.clone().lerp(q, 0.5).add(V(0, 0.02, 0)), q], (t) => lerp(0.03, 0.02, t) * (1 - depth * 0.15), br, { tubular: 6, radial: 6 });
    ball(g, q, 0.03, node);
    if (depth >= 3) return;
    for (const s of [-1, 1]) grow(q, V(dir.x + s * 0.55, 1, dir.z + s * 0.2 * (depth % 2 ? 1 : -1)).normalize(), len * 0.72, depth + 1);
  };
  grow(V(0, 0.08, 0), V(0, 1, 0), 0.34, 0);
  return g;
}

// ---------- Chapter 3: bacteria and viruses ----------
function bacillus(opts = {}) { // rod-shaped prokaryote: capsule, cell wall, flagella, pili, nucleoid
  const g = new THREE.Group(), r = R(23);
  stand(g, 0.45);
  const y = 0.42;
  mesh(g, new THREE.CapsuleGeometry(0.15, 0.6, 10, 24), jelly(0xb8ffd0, 0.35), V(0, y, 0)).rotation.set(PI / 2, 0, 0);
  mesh(g, new THREE.CapsuleGeometry(0.12, 0.56, 8, 20), flesh(0x5aa86a, { clear: 0.6 }), V(0, y, 0)).rotation.set(PI / 2, 0, 0);
  const pts = []; for (let i = 0; i < 14; i++) pts.push(V((r() - 0.5) * 0.12, y + (r() - 0.5) * 0.1, (i / 13 - 0.5) * 0.5));
  tube(g, pts, 0.014, flesh(0xe8d26a), { tubular: 60, radial: 5 }); // nucleoid DNA
  for (let k = 0; k < (opts.flagella ?? 3); k++) {
    const a = r() * TAU, f = [];
    for (let i = 0; i <= 12; i++) f.push(V(Math.cos(a) * 0.05 + Math.sin(i * 1.3) * 0.06, y + Math.sin(a) * 0.05 + Math.cos(i * 1.3) * 0.05, -0.42 - i * 0.06));
    tube(g, f, 0.008, flesh(0xc8e8c8), { tubular: 40, radial: 4 });
  }
  for (let i = 0; i < 26; i++) { const a = r() * TAU, z = (r() - 0.5) * 0.6, n = V(Math.cos(a), Math.sin(a), 0); spike(g, V(n.x * 0.15, y + n.y * 0.15, z), V(n.x * 0.24, y + n.y * 0.24, z), 0.006, flesh(0xc8e8c8)); }
  return g;
}
function coccus() { // spherical bacteria in a grape-like cluster (staphylococci)
  const g = new THREE.Group(), r = R(5);
  stand(g, 0.4);
  const m = flesh(0x8ad86a, { clear: 0.6 }), cap = jelly(0xd8ffd0, 0.25);
  for (let i = 0; i < 18; i++) {
    const a = r() * TAU, e = r() * 1.2, d = 0.2 * Math.sqrt(r());
    const p = V(Math.cos(a) * d, 0.4 + Math.sin(e) * 0.18 - 0.05, Math.sin(a) * d);
    ball(g, p, 0.075, m, true); ball(g, p, 0.085, cap);
  }
  return g;
}
function phage() { // bacteriophage: icosahedral capsid with DNA, collar, contractile sheath, base plate, tail fibres
  const g = new THREE.Group(), prot = flesh(0xb8c8d8, { clear: 0.8, rough: 0.3 }), dark = flesh(0x4a5868);
  mesh(g, new THREE.IcosahedronGeometry(0.2, 0), M.glass(0xcfe8ff, 0.4), V(0, 1.02, 0));
  ball(g, V(0, 1.02, 0), 0.12, M.glow(0xff8a3a, 0.7));
  mesh(g, UNIT.cyl, dark, V(0, 0.8, 0), V(0.06, 0.06, 0.06));
  for (let i = 0; i < 9; i++) mesh(g, UNIT.ring, prot, V(0, 0.48 + i * 0.033, 0), V(0.05, 0.05, 0.11)).rotation.set(PI / 2, 0, 0);
  mesh(g, UNIT.cyl, dark, V(0, 0.32, 0), V(0.012, 0.35, 0.012));
  mesh(g, new THREE.CylinderGeometry(0.09, 0.09, 0.03, 6), dark, V(0, 0.45, 0));
  for (let k = 0; k < 6; k++) {
    const a = k / 6 * TAU, c = Math.cos(a), s = Math.sin(a);
    tube(g, [V(c * 0.08, 0.45, s * 0.08), V(c * 0.3, 0.38, s * 0.3), V(c * 0.4, 0.02, s * 0.4)], 0.01, prot, { tubular: 12, radial: 5 });
  }
  return g;
}
function virus() { // enveloped virus: lipid envelope with glycoprotein spikes around a capsid
  const g = new THREE.Group(), r = R(9);
  stand(g, 0.35);
  const c = V(0, 0.55, 0);
  mesh(g, new THREE.SphereGeometry(0.3, 40, 28, 0, TAU * 0.8), flesh(0xc86a8a, { clear: 0.7 }), c);
  mesh(g, new THREE.IcosahedronGeometry(0.16, 1), flesh(0x7a3a8a), c);
  const sp = flesh(0xe8a83a);
  for (let i = 0; i < 70; i++) {
    const u = r() * 2 - 1, a = r() * TAU, s = Math.sqrt(1 - u * u), n = V(s * Math.cos(a), u, s * Math.sin(a));
    if (Math.atan2(n.z, n.x) < -PI * 0.6 && Math.atan2(n.z, n.x) > -PI * 0.98) continue;
    const p = c.clone().addScaledVector(n, 0.3), q = c.clone().addScaledVector(n, 0.38);
    tube(g, [p, q], 0.008, sp, { tubular: 2, radial: 4 }); ball(g, q, 0.022, sp);
  }
  return g;
}

// ---------- Chapter 4: protists ----------
function amoeba() { // pseudopods, nucleus, contractile and food vacuoles
  const g = new THREE.Group();
  const geo = new THREE.SphereGeometry(0.42, 64, 32), p = geo.attributes.position, v = V();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const a = Math.atan2(v.z, v.x), lobes = Math.max(0, Math.cos(a * 3 + 0.4)) ** 3 * 0.55 + Math.max(0, Math.cos(a * 2 - 1.1)) ** 4 * 0.35;
    v.x *= 1 + lobes; v.z *= 1 + lobes; v.y *= 0.32 + 0.1 * Math.sin(a * 5);
    p.setXYZ(i, v.x, v.y + 0.15, v.z);
  }
  geo.computeVertexNormals();
  mesh(g, geo, jelly(0xc8e8ff, 0.4));
  ball(g, V(0.02, 0.17, 0), 0.08, flesh(0x5a3a8a), true);
  ball(g, V(-0.18, 0.18, 0.1), 0.05, jelly(0x9fd8ff, 0.6));
  for (const [x, z] of [[0.15, -0.1], [0.1, 0.16], [-0.08, -0.18]]) ball(g, V(x, 0.16, z), 0.035, flesh(0xc8a04a));
  return g;
}
function paramecium() { // slipper shape, cilia, oral groove, macro/micronucleus, contractile vacuoles
  const g = new THREE.Group(), r = R(31);
  stand(g, 0.38);
  const y = 0.38;
  const body = mesh(g, new THREE.SphereGeometry(1, 40, 24), jelly(0xd8ffe0, 0.38), V(0, y, 0), V(0.16, 0.13, 0.48));
  body.rotation.set(0, 0, 0.1);
  ball(g, V(0, y, 0.02), 0.07, flesh(0x6a3a9a), true);
  ball(g, V(0.04, y + 0.03, 0.1), 0.025, flesh(0x3a1a5a));
  for (const z of [-0.26, 0.26]) for (let k = 0; k < 6; k++) { const a = k / 6 * TAU; tube(g, [V(0, y + 0.02, z), V(Math.cos(a) * 0.06, y + 0.02 + Math.sin(a) * 0.04, z + Math.sin(a) * 0.04)], 0.006, jelly(0x8ac8ff, 0.7), { tubular: 2, radial: 4 }); }
  tube(g, [V(0.12, y + 0.02, 0.3), V(0.1, y, 0.12), V(0.04, y - 0.02, 0.02)], (t) => lerp(0.03, 0.012, t), flesh(0x9ac89a), { tubular: 10, radial: 6 });
  const cil = flesh(0xd8f0d8);
  for (let i = 0; i < 110; i++) {
    const t = r() * TAU, u = r() * PI, n = V(Math.sin(u) * Math.cos(t), Math.cos(u), Math.sin(u) * Math.sin(t));
    const p = V(n.x * 0.16, y + n.y * 0.13, n.z * 0.48), q = V(n.x * 0.2, y + n.y * 0.17, n.z * 0.5 - 0.03);
    spike(g, p, q, 0.004, cil);
  }
  return g;
}
function euglena() { // spindle cell: flagellum, red eyespot, chloroplasts (autotroph + heterotroph)
  const g = new THREE.Group(), r = R(41);
  stand(g, 0.34);
  const y = 0.36;
  mesh(g, latheY([[0, -0.45], [0.06, -0.38], [0.13, -0.1], [0.12, 0.2], [0.05, 0.4], [0, 0.44]]), jelly(0xc8ffb8, 0.4), V(0, y, 0)).rotation.set(PI / 2, 0, 0);
  ball(g, V(0.02, y + 0.06, 0.32), 0.022, M.glow(0xff2a1a, 1.3));
  ball(g, V(0, y, -0.02), 0.05, flesh(0x5a3a7a));
  for (let i = 0; i < 16; i++) ellipsoid(g, V((r() - 0.5) * 0.14, y + (r() - 0.5) * 0.12, (r() - 0.5) * 0.55), 0.03, 0.018, 0.045, flesh(0x3aa83a, { clear: 0.5 }));
  const f = []; for (let i = 0; i <= 14; i++) f.push(V(Math.sin(i * 0.9) * 0.05, y + 0.04 + Math.cos(i * 0.9) * 0.03, 0.42 + i * 0.045));
  tube(g, f, 0.006, flesh(0xd8f0c8), { tubular: 50, radial: 4 });
  return g;
}
function diatom() { // glass shell (silica frustule) in two halves, radial ornament
  const g = new THREE.Group(), gl = jelly(0xe8f8ff, 0.5), orn = flesh(0xc8b88a, { clear: 1, rough: 0.2 });
  stand(g, 0.4);
  for (const [y, s] of [[0.18, 1], [0.3, -1]]) mesh(g, new THREE.CylinderGeometry(0.34, 0.36, 0.1, 48), gl, V(0, y, 0)).scale.y = s;
  for (let k = 0; k < 24; k++) { const a = k / 24 * TAU; tube(g, [V(Math.cos(a) * 0.05, 0.36, Math.sin(a) * 0.05), V(Math.cos(a) * 0.33, 0.355, Math.sin(a) * 0.33)], 0.008, orn, { tubular: 3, radial: 4 }); }
  mesh(g, UNIT.ring, orn, V(0, 0.36, 0), V(0.2, 0.2, 0.06)).rotation.set(PI / 2, 0, 0);
  return g;
}

// ---------- Chapter 5: fungi ----------
function mushroom() { // basidiocarp: cap, radial gills (basidia), ring, stalk, underground mycelium
  const g = new THREE.Group(), r = R(51);
  mesh(g, UNIT.cyl, flesh(0x3a2a1a, { clear: 0 }), V(0, 0.03, 0), V(0.45, 0.06, 0.45));
  const hy = flesh(0xe8e0c8, { clear: 0.2 });
  for (let k = 0; k < 16; k++) { const a = r() * TAU, d = 0.15 + r() * 0.28; tube(g, [V(0, 0.06, 0), V(Math.cos(a) * d * 0.5, 0.05 + r() * 0.02, Math.sin(a) * d * 0.5), V(Math.cos(a + 0.4) * d, 0.065, Math.sin(a + 0.4) * d)], 0.006, hy, { tubular: 8, radial: 4 }); }
  mesh(g, latheY([[0.07, 0.04], [0.06, 0.3], [0.05, 0.6], [0.055, 0.64]]), flesh(0xe8dcc0, { clear: 0.2 }));
  mesh(g, latheY([[0.06, 0.48], [0.11, 0.45], [0.1, 0.47], [0.06, 0.5]]), flesh(0xd8ccb0));
  mesh(g, latheY([[0, 0.8], [0.12, 0.79], [0.27, 0.72], [0.34, 0.62], [0.33, 0.6], [0.05, 0.62]]), flesh(0x9a3a1a, { clear: 0.5, rough: 0.4 }));
  for (let k = 0; k < 48; k++) { const a = k / 48 * TAU; mesh(g, UNIT.box, flesh(0xe8d4b0), V(Math.cos(a) * 0.18, 0.62, Math.sin(a) * 0.18), V(0.26, 0.04, 0.003)).rotation.set(0, -a, 0); }
  for (let i = 0; i < 9; i++) { const a = r() * TAU, d = r() * 0.24; ball(g, V(Math.cos(a) * d, 0.78 - d * 0.45, Math.sin(a) * d), 0.022, flesh(0xf2ead6)); }
  return g;
}
function mold() { // bread mould: stolons, rhizoids, sporangiophores with black sporangia
  const g = new THREE.Group(), r = R(61);
  mesh(g, UNIT.box, flesh(0xc8945a, { clear: 0, bump: 0.8 }), V(0, 0.08, 0), V(0.8, 0.16, 0.55));
  const hy = flesh(0xe8f0e0, { clear: 0.2 }), sp = flesh(0x141414, { clear: 0.6 });
  for (let i = 0; i < 26; i++) {
    const x = (r() - 0.5) * 0.7, z = (r() - 0.5) * 0.45, h = 0.12 + r() * 0.2;
    tube(g, [V(x, 0.16, z), V(x + (r() - 0.5) * 0.03, 0.16 + h * 0.6, z), V(x, 0.16 + h, z)], 0.004, hy, { tubular: 6, radial: 4 });
    ball(g, V(x, 0.16 + h + 0.018, z), 0.02, sp);
  }
  for (let i = 0; i < 10; i++) { const x = (r() - 0.5) * 0.7, z = (r() - 0.5) * 0.45; tube(g, [V(x, 0.165, z), V(x + 0.08, 0.2, z + 0.02), V(x + 0.16, 0.165, z)], 0.004, hy, { tubular: 8, radial: 4 }); }
  return g;
}
function yeast() { // unicellular fungus reproducing by budding
  const g = new THREE.Group(), r = R(71), m = flesh(0xe8d8a0, { clear: 0.6 });
  stand(g, 0.36);
  const parts = [[0, 0.4, 0, 0.13], [0.16, 0.48, 0.02, 0.07], [-0.14, 0.32, 0.08, 0.11], [-0.24, 0.3, 0.12, 0.05], [0.05, 0.25, -0.15, 0.1], [0.12, 0.2, -0.24, 0.045]];
  for (const [x, y, z, s] of parts) { const e = ellipsoid(g, V(x, y, z), s, s * 1.15, s, m); e.rotation.z = r(); ball(g, V(x, y, z), s * 0.35, flesh(0x8a6a3a)); }
  return g;
}
function lichen() { // mutualism: fungus + photosynthetic partner crusting a rock
  const g = new THREE.Group(), r = R(81);
  const geo = new THREE.IcosahedronGeometry(0.38, 3), p = geo.attributes.position, v = V();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const n = 1 + Math.sin(v.x * 9) * 0.05 + Math.cos(v.z * 11) * 0.05; p.setXYZ(i, v.x * n * 1.3, Math.max(-0.05, v.y * n * 0.7) + 0.24, v.z * n); }
  geo.computeVertexNormals();
  mesh(g, geo, flesh(0x6a6a62, { clear: 0, bump: 1 }));
  for (let i = 0; i < 40; i++) {
    const a = r() * TAU, u = r() * 0.9, n = V(Math.cos(a) * Math.sin(u + 0.4), Math.cos(u + 0.4), Math.sin(a) * Math.sin(u + 0.4));
    const m = ellipsoid(g, V(n.x * 0.5, 0.24 + n.y * 0.27, n.z * 0.38), 0.05 + r() * 0.04, 0.01, 0.05 + r() * 0.04, flesh([0xc8c84a, 0x9ab84a, 0xd8a83a][i % 3], { clear: 0 }));
    m.lookAt(V(n.x * 2, 0.24 + n.y * 2, n.z * 2)); m.rotateX(PI / 2);
  }
  return g;
}

// ---------- Chapter 6: introduction to animals (sponges, cnidarians) ----------
function sponge() { // vase sponge: pores (ostia), central cavity, osculum on top; asymmetric, sessile
  const g = new THREE.Group(), r = R(91);
  mesh(g, UNIT.cyl, flesh(0x3a3a32, { clear: 0 }), V(0, 0.03, 0), V(0.35, 0.06, 0.35));
  mesh(g, latheY([[0.1, 0.05], [0.18, 0.3], [0.26, 0.7], [0.24, 0.95], [0.18, 0.98], [0.15, 0.6], [0.06, 0.08]], 36), flesh(0xd8963a, { clear: 0.1, bump: 1.2, rough: 0.9 }));
  const pore = flesh(0x3a1a08, { clear: 0 });
  for (let i = 0; i < 60; i++) { const y = 0.12 + r() * 0.8, a = r() * TAU, rad = lerp(0.12, 0.26, (y - 0.05) / 0.7) + 0.005; ellipsoid(g, V(Math.cos(a) * Math.min(rad, 0.26), y, Math.sin(a) * Math.min(rad, 0.26)), 0.018, 0.018, 0.018, pore, false); }
  return g;
}
function jellyfish() { // medusa: bell (mesoglea), radial canals, oral arms, stinging tentacles; radial symmetry
  const g = new THREE.Group(), r = R(101);
  mesh(g, UNIT.cyl, M.metal(), V(0, 0.02, 0), V(0.3, 0.04, 0.3));
  mesh(g, UNIT.cyl, M.metal(), V(0, 0.4, 0), V(0.008, 0.76, 0.008));
  const y = 1.0;
  mesh(g, latheY([[0, y + 0.22], [0.18, y + 0.19], [0.3, y + 0.06], [0.33, y - 0.04], [0.31, y - 0.04], [0.15, y + 0.06], [0, y + 0.08]], 40), jelly(0xd8b8ff, 0.42));
  for (let k = 0; k < 4; k++) { const a = k / 4 * TAU + 0.4; mesh(g, UNIT.ring, M.glow(0xff7ad8, 0.8), V(Math.cos(a) * 0.1, y + 0.1, Math.sin(a) * 0.1), V(0.05, 0.05, 0.06)).rotation.set(PI / 2, 0, 0); }
  for (let k = 0; k < 4; k++) { const a = k / 4 * TAU, pts = []; for (let i = 0; i <= 8; i++) pts.push(V(Math.cos(a) * (0.04 + i * 0.006) + Math.sin(i + k) * 0.03, y - i * 0.07, Math.sin(a) * (0.04 + i * 0.006))); tube(g, pts, (t) => lerp(0.03, 0.008, t), jelly(0xffc8f0, 0.55), { tubular: 20, radial: 6 }); }
  const tm = jelly(0xffe8ff, 0.6);
  for (let k = 0; k < 16; k++) { const a = k / 16 * TAU, pts = []; for (let i = 0; i <= 10; i++) pts.push(V(Math.cos(a) * 0.31 + Math.sin(i * 0.7 + k) * 0.03, y - 0.04 - i * 0.085, Math.sin(a) * 0.31 + Math.cos(i * 0.6 + k) * 0.03)); tube(g, pts, 0.004, tm, { tubular: 30, radial: 3 }); }
  return g;
}
function hydra() { // freshwater polyp: tentacles with cnidocytes, mouth, gastrovascular cavity, asexual bud
  const g = new THREE.Group(), body = flesh(0xa8d88a, { clear: 0.6 }), r = R(111);
  mesh(g, UNIT.cyl, flesh(0x3a3a2a, { clear: 0 }), V(0, 0.03, 0), V(0.25, 0.06, 0.25));
  tube(g, [V(0, 0.06, 0), V(0.02, 0.3, 0), V(-0.01, 0.55, 0.01), V(0, 0.7, 0)], (t) => lerp(0.04, 0.06, t), body, { tubular: 20, radial: 12 });
  for (let k = 0; k < 7; k++) { const a = k / 7 * TAU, pts = []; for (let i = 0; i <= 6; i++) pts.push(V(Math.cos(a) * (0.04 + i * 0.04), 0.7 + Math.sin(i * 0.5) * 0.08 - i * i * 0.004, Math.sin(a) * (0.04 + i * 0.04))); tube(g, pts, (t) => lerp(0.012, 0.004, t), body, { tubular: 16, radial: 5 }); for (let i = 1; i < 6; i++) ball(g, pts[i], 0.011, flesh(0xe8f8c8)); }
  tube(g, [V(0.02, 0.32, 0), V(0.1, 0.36, 0.02), V(0.14, 0.42, 0.03)], (t) => lerp(0.03, 0.02, t), body, { tubular: 8, radial: 8 });
  for (let k = 0; k < 4; k++) { const a = k / 4 * TAU; tube(g, [V(0.14, 0.42, 0.03), V(0.14 + Math.cos(a) * 0.04, 0.46, 0.03 + Math.sin(a) * 0.04)], 0.005, body, { tubular: 2, radial: 4 }); }
  return g;
}
function coral() { // colonial cnidarian polyps on a calcium carbonate skeleton
  const g = new THREE.Group(), sk = flesh(0xe8c8b0, { clear: 0, bump: 1 }), pol = M.glow(0xff8a6a, 0.5), r = R(121);
  mesh(g, UNIT.cyl, M.rock ? M.rock() : flesh(0x5a5a52), V(0, 0.04, 0), V(0.42, 0.08, 0.42));
  const grow = (p, dir, len, d) => {
    const q = p.clone().addScaledVector(dir, len);
    tube(g, [p, q], (t) => lerp(0.045, 0.035, t) * (1 - d * 0.18), sk, { tubular: 4, radial: 8 });
    if (d >= 3) { ball(g, q, 0.03, pol); return; }
    for (let k = 0; k < 2 + (d === 0 ? 1 : 0); k++) { const a = r() * TAU; grow(q, V(dir.x + Math.cos(a) * 0.6, 1, dir.z + Math.sin(a) * 0.6).normalize(), len * 0.78, d + 1); }
  };
  grow(V(0, 0.08, 0), V(0, 1, 0), 0.25, 0);
  return g;
}

// ---------- Chapter 7: worms and molluscs ----------
function planaria() { // flatworm: flat body, eyespots, auricles, pharynx; bilateral, no body cavity
  const g = new THREE.Group();
  stand(g, 0.4);
  const s = new THREE.Shape();
  s.moveTo(0, 0.48); s.bezierCurveTo(0.1, 0.5, 0.16, 0.42, 0.11, 0.36); s.bezierCurveTo(0.13, 0.1, 0.12, -0.2, 0.05, -0.44); s.lineTo(-0.05, -0.44);
  s.bezierCurveTo(-0.12, -0.2, -0.13, 0.1, -0.11, 0.36); s.bezierCurveTo(-0.16, 0.42, -0.1, 0.5, 0, 0.48);
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 3, curveSegments: 24 });
  geo.rotateX(-PI / 2);
  mesh(g, geo, flesh(0x6a5a4a, { clear: 0.5 }), V(0, 0.1, 0));
  for (const x of [-0.035, 0.035]) { ball(g, V(x, 0.135, -0.38), 0.018, flesh(0xf2ead6)); ball(g, V(x * 1.1, 0.145, -0.382), 0.009, flesh(0x0a0a0a)); }
  tube(g, [V(0, 0.1, 0.04), V(0, 0.06, -0.02), V(0, 0.02, -0.08)], 0.022, flesh(0xc8a89a), { tubular: 6, radial: 8 });
  return g;
}
function roundworm() { // nematode: long cylindrical tapered body, pseudocoelom, complete gut (mouth + anus)
  const g = new THREE.Group();
  stand(g, 0.45);
  const pts = []; for (let i = 0; i <= 16; i++) { const t = i / 16, a = t * TAU * 1.3; pts.push(V(Math.cos(a) * (0.3 - t * 0.12), 0.12 + Math.sin(t * PI) * 0.06, Math.sin(a) * (0.3 - t * 0.12))); }
  tube(g, pts, (t) => 0.04 * Math.sin(Math.min(1, t * 1.05) * PI * 0.94 + 0.12) + 0.008, flesh(0xe8d8c8, { clear: 0.8 }), { tubular: 120, radial: 12 });
  return g;
}
function earthworm() { // annelid: repeated segments, clitellum, setae; true coelom, closed circulation
  const g = new THREE.Group();
  stand(g, 0.5);
  const n = 40, segM = flesh(0xb86a6a, { clear: 0.7 }), cl = flesh(0xd88a6a, { clear: 0.7 });
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), a = t * PI * 1.1 - 0.5, p = V(Math.sin(a) * 0.35, 0.13, Math.cos(a) * 0.32 - 0.05);
    const rr = 0.045 * (0.6 + Math.sin(Math.min(1, t * 1.2) * PI) * 0.45);
    const m = mesh(g, UNIT.sphere, i > 7 && i < 12 ? cl : segM, p, V(rr * (i > 7 && i < 12 ? 1.25 : 1), rr, rr * 0.9));
    m.rotation.y = a + PI / 2;
  }
  return g;
}
function snail() { // gastropod: coiled shell (mantle), muscular foot, head with eye tentacles; radula
  const g = new THREE.Group();
  stand(g, 0.4);
  const foot = flesh(0xb8a08a, { clear: 0.8 });
  mesh(g, UNIT.sphereHi, foot, V(0, 0.12, 0), V(0.13, 0.05, 0.42));
  tube(g, [V(0, 0.13, 0.32), V(0, 0.2, 0.4), V(0, 0.24, 0.44)], (t) => lerp(0.06, 0.05, t), foot, { tubular: 6, radial: 10 });
  for (const s of [-1, 1]) { tube(g, [V(s * 0.03, 0.26, 0.45), V(s * 0.07, 0.36, 0.5), V(s * 0.09, 0.42, 0.52)], (t) => lerp(0.014, 0.008, t), foot, { tubular: 8, radial: 5 }); ball(g, V(s * 0.09, 0.425, 0.52), 0.014, flesh(0x1a1a1a)); }
  const pts = []; for (let i = 0; i <= 80; i++) { const t = i / 80, a = t * TAU * 3.2, rr = 0.2 * Math.exp(-t * 1.6); pts.push(V(0, 0.32 + Math.cos(a) * rr + t * 0.1, -0.05 + Math.sin(a) * rr)); }
  tube(g, pts, (t) => 0.13 * Math.exp(-t * 1.8), flesh(0x8a5a2a, { clear: 1, rough: 0.25 }), { tubular: 160, radial: 16 });
  return g;
}
function clam() { // bivalve: two hinged shells, siphons, foot; filter feeder
  const g = new THREE.Group();
  stand(g, 0.4);
  const half = new THREE.SphereGeometry(0.3, 32, 16, 0, TAU, 0, PI / 2);
  for (const s of [-1, 1]) { const m = mesh(g, half, flesh(0xd8c8a8, { clear: 1, rough: 0.3, bump: 1 }), V(0, 0.22, -0.08), V(1, 0.4, 0.85)); m.rotation.set(s > 0 ? 0.3 : PI - 0.3, 0, 0); }
  mesh(g, UNIT.sphereHi, flesh(0xe8b8a0, { clear: 0.6 }), V(0, 0.2, 0.02), V(0.2, 0.08, 0.22));
  for (const x of [-0.03, 0.03]) tube(g, [V(x, 0.22, -0.3), V(x, 0.26, -0.42)], 0.025, flesh(0xc89a8a), { tubular: 3, radial: 8 });
  tube(g, [V(0, 0.18, 0.2), V(0, 0.12, 0.32), V(0, 0.1, 0.38)], (t) => lerp(0.05, 0.02, t), flesh(0xe89a7a), { tubular: 6, radial: 8 });
  return g;
}
function octopus() { // cephalopod: head-foot, eight arms with suckers, siphon; closed circulation, big brain
  const g = new THREE.Group(), sk = flesh(0xa84a3a, { clear: 0.8, rough: 0.35 }), suck = flesh(0xe8b8a0), r = R(131);
  mesh(g, latheY([[0, 0.35], [0.14, 0.4], [0.2, 0.55], [0.17, 0.72], [0.08, 0.8], [0, 0.81]]), sk);
  for (const s of [-1, 1]) { ball(g, V(s * 0.1, 0.4, 0.12), 0.04, flesh(0xe8d8a0)); ball(g, V(s * 0.1, 0.4, 0.155), 0.018, flesh(0x0a0a0a)); }
  for (let k = 0; k < 8; k++) {
    const a = k / 8 * TAU + 0.2, pts = [];
    for (let i = 0; i <= 10; i++) { const d = 0.08 + i * 0.065, c = Math.sin(i * 0.5 + k) * 0.12 * (i / 10); pts.push(V(Math.cos(a + c) * d, 0.36 - Math.min(0.32, i * 0.07) + (i > 6 ? (i - 6) * 0.03 : 0), Math.sin(a + c) * d)); }
    tube(g, pts, (t) => lerp(0.045, 0.006, t), sk, { tubular: 30, radial: 8 });
    for (let i = 1; i < 9; i++) ball(g, pts[i].clone().add(V(0, -0.02, 0)), lerp(0.016, 0.006, i / 9), suck);
  }
  return g;
}

// ---------- Chapter 9: echinoderms and invertebrate chordates ----------
function starfish() { // five arms, tube feet (water-vascular system), spines; radial symmetry as adults
  const g = new THREE.Group(), sk = flesh(0xd8642a, { clear: 0.3, bump: 1.2 }), r = R(141);
  stand(g, 0.45);
  ellipsoid(g, V(0, 0.12, 0), 0.12, 0.05, 0.12, sk);
  for (let k = 0; k < 5; k++) {
    const a = k / 5 * TAU, d = V(Math.cos(a), 0, Math.sin(a)), pts = [];
    for (let i = 0; i <= 6; i++) pts.push(V(d.x * i * 0.07, 0.12 + Math.sin(i * 0.6) * 0.02, d.z * i * 0.07));
    tube(g, pts, (t) => lerp(0.06, 0.012, t), sk, { tubular: 18, radial: 10 });
    for (let i = 1; i < 6; i++) { const p = pts[i]; spike(g, p.clone().add(V(0, 0.03, 0)), p.clone().add(V(0, 0.06, 0)), 0.008, flesh(0xf2c88a)); for (const s of [-1, 1]) ball(g, p.clone().add(V(-d.z * s * 0.02, -0.04, d.x * s * 0.02)), 0.008, flesh(0xf2d8b0)); }
  }
  ball(g, V(0.02, 0.17, 0.03), 0.015, flesh(0xe8c84a)); // madreporite
  return g;
}
function urchin() { // sea urchin: round test covered by long movable spines and tube feet
  const g = new THREE.Group(), r = R(151);
  stand(g, 0.38);
  const c = V(0, 0.32, 0);
  ellipsoid(g, c, 0.2, 0.15, 0.2, flesh(0x3a1a3a, { clear: 0.5 }));
  const sp = flesh(0x5a2a5a, { clear: 1, rough: 0.2 });
  for (let i = 0; i < 120; i++) {
    const u = r() * 1.7 - 0.7, a = r() * TAU, s = Math.sqrt(1 - Math.min(0.99, u * u)), n = V(s * Math.cos(a), u, s * Math.sin(a));
    const p = c.clone().add(V(n.x * 0.19, n.y * 0.14, n.z * 0.19));
    spike(g, p, p.clone().addScaledVector(n, 0.22 + r() * 0.1), 0.007, sp);
  }
  return g;
}
function seacucumber() { // soft elongated echinoderm with tube feet and feeding tentacles
  const g = new THREE.Group(), r = R(161), sk = flesh(0x6a4a2a, { clear: 0.4, bump: 1.4 });
  stand(g, 0.45);
  tube(g, [V(0, 0.12, -0.42), V(0.02, 0.15, -0.15), V(-0.02, 0.16, 0.15), V(0, 0.14, 0.38)], (t) => 0.09 * Math.sin(Math.min(1, t * 1.1 + 0.06) * PI * 0.9 + 0.2) + 0.02, sk, { tubular: 30, radial: 14 });
  for (let k = 0; k < 10; k++) { const a = k / 10 * TAU; tube(g, [V(0, 0.14, 0.4), V(Math.cos(a) * 0.06, 0.14 + Math.sin(a) * 0.06, 0.48), V(Math.cos(a) * 0.1, 0.14 + Math.sin(a) * 0.1, 0.5)], 0.008, flesh(0xe8c8a0), { tubular: 5, radial: 4 }); }
  for (let i = 0; i < 30; i++) { const z = (r() - 0.5) * 0.7, a = r() * TAU; spike(g, V(Math.cos(a) * 0.08, 0.15 + Math.sin(a) * 0.08, z), V(Math.cos(a) * 0.12, 0.15 + Math.sin(a) * 0.12, z), 0.01, flesh(0x8a6a4a)); }
  return g;
}
function lancelet() { // invertebrate chordate: notochord, dorsal nerve cord, pharyngeal slits, post-anal tail
  const g = new THREE.Group();
  stand(g, 0.45);
  mesh(g, UNIT.sphereHi, jelly(0xf2e8d8, 0.4), V(0, 0.22, 0), V(0.035, 0.07, 0.46));
  tube(g, [V(0, 0.23, -0.45), V(0, 0.23, 0.45)], 0.012, M.glow(0x5ef0b6, 0.8), { tubular: 4, radial: 6 });
  tube(g, [V(0, 0.262, -0.4), V(0, 0.262, 0.42)], 0.007, M.glow(0xffd23a, 0.9), { tubular: 4, radial: 5 });
  for (let i = 0; i < 12; i++) mesh(g, UNIT.box, flesh(0xc85a5a, { clear: 0.6 }), V(0, 0.2, 0.3 - i * 0.025), V(0.075, 0.05, 0.006));
  for (let i = 0; i < 16; i++) mesh(g, UNIT.box, jelly(0xd8c8b8, 0.5), V(0, 0.22, -0.4 + i * 0.05), V(0.072, 0.13, 0.004)).rotation.set(0.35, 0, 0);
  return g;
}
function tunicate() { // sea squirt: sac-like adult with two siphons (larva has the chordate features)
  const g = new THREE.Group();
  mesh(g, UNIT.cyl, M.rock ? M.rock() : flesh(0x4a4a42), V(0, 0.04, 0), V(0.35, 0.08, 0.35));
  mesh(g, latheY([[0.08, 0.08], [0.2, 0.25], [0.22, 0.5], [0.15, 0.68], [0.0, 0.72]], 32), jelly(0xffc8a0, 0.5));
  ball(g, V(0, 0.4, 0), 0.1, flesh(0xd86a3a, { clear: 0.5 }));
  for (const [x, z, h] of [[0.05, 0, 0.82], [-0.08, 0.05, 0.74]]) tube(g, [V(x * 0.5, 0.66, z * 0.5), V(x, h, z)], (t) => lerp(0.05, 0.035, t), jelly(0xffd8b0, 0.6), { tubular: 4, radial: 12 });
  return g;
}

export const LIFEFORMS = {
  cell, sprout, dna, microscope, flask, taxboard, cladogram,
  bacillus, coccus, phage, virus, amoeba, paramecium, euglena, diatom,
  mushroom, mold, yeast, lichen, sponge, jellyfish, hydra, coral,
  planaria, roundworm, earthworm, snail, clam, octopus,
  starfish, urchin, seacucumber, lancelet, tunicate,
};
export const LIFEFORM_KINDS = new Set(Object.keys(LIFEFORMS));
for (const [k, fn] of Object.entries(LIFEFORMS)) registerSpecimen(k, fn);
