// Industrial doors: heavy, worn, mechanical doors for the museum's service wing feel (original design).
//
// Five kinds share one frame family (steel I-beam jambs with hazard chevrons, a riveted header beam with an
// Arabic warning plate, a warning lamp) and differ in leaves and motion:
//   slide    - two painted steel leaves on a top rail with rollers, slide apart (stiction, then roll, bump)
//   heavy    - two riveted blast leaves on fat hinges, swing away from the player with inertia
//   security - one armoured slab, a locking wheel spins and bolts retract, then it lifts on guide channels
//   keypad   - sliding leaves behind a keypad / card reader post (the quiz or a code opens it)
//   hook     - a ribbed shutter on a chain winch with a pull handle high on the jamb (right hand)
// API (drop-in for the old bronze door): industrialDoor(owner, zf, y0, opts) ->
//   { leaves, lockMat, lockLamp, collider, hit, kind, anim(k), lever? }
//   anim(k): poses every moving part for open fraction k in [0, 1] (the DoorMixin drives k over time).
// Performance: static parts go to the owner's baked architecture (one mesh per material); each leaf is
// baked to a few meshes; all materials and textures are module-cached (shared by every section).
import * as THREE from 'three';
import { UNIT, bake } from './geo.js';
import { ROOM } from './config.js';
import { textTexture } from './textures.js';

const { DOOR_W, DOOR_H, WALL } = ROOM;
const HALF = WALL / 2;
export const DOOR_KINDS = ['slide', 'heavy', 'security', 'keypad', 'hook'];   // + 'gear' (multi-lock doors)

// ---------- Procedural textures (seeded, made once) ----------
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function texOf(c, srgb = true, rep = [1, 1]) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep[0], rep[1]);
  t.anisotropy = 4;
  return t;
}
const texCache = new Map();
const tex = (key, make) => { if (!texCache.has(key)) texCache.set(key, make()); return texCache.get(key); };

// Painted steel: base coat, chipped edges showing primer and bare metal, rust blooms with run-off streaks,
// scratches, grime toward the bottom. Returns { map, rough, bump } built from the same random layout.
function wornPaint(base, seed) {
  return tex(`paint:${base}:${seed}`, () => {
    const W = 256, H = 512, R = rng(seed);
    const [c, g] = canvas(W, H), [cr, gr] = canvas(W, H), [cb, gb] = canvas(W, H);
    g.fillStyle = base; g.fillRect(0, 0, W, H);
    gr.fillStyle = '#7a7a7a'; gr.fillRect(0, 0, W, H);      // painted: medium-rough
    gb.fillStyle = '#808080'; gb.fillRect(0, 0, W, H);
    // Mottling of the coat.
    for (let i = 0; i < 900; i++) { const x = R() * W, y = R() * H, r = 2 + R() * 10; g.fillStyle = `rgba(${R() < 0.5 ? '0,0,0' : '255,255,255'},${0.02 + R() * 0.04})`; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
    // Grime gradient (dirt collects low).
    const gd = g.createLinearGradient(0, H * 0.55, 0, H); gd.addColorStop(0, 'rgba(30,22,14,0)'); gd.addColorStop(1, 'rgba(30,22,14,0.55)'); g.fillStyle = gd; g.fillRect(0, 0, W, H);
    // Rust blooms + streaks.
    for (let i = 0; i < 26; i++) {
      const x = R() * W, y = R() * H, r = 3 + R() * 16;
      for (let k = 0; k < 6; k++) {
        const rx = x + (R() - 0.5) * r, ry = y + (R() - 0.5) * r, rr = r * (0.3 + R() * 0.6);
        g.fillStyle = `rgba(${110 + R() * 50 | 0},${45 + R() * 25 | 0},${15 + R() * 10 | 0},${0.35 + R() * 0.4})`; g.beginPath(); g.arc(rx, ry, rr, 0, 7); g.fill();
        gr.fillStyle = '#e6e6e6'; gr.beginPath(); gr.arc(rx, ry, rr, 0, 7); gr.fill();
        gb.fillStyle = `rgba(${R() < 0.5 ? '40,40,40' : '200,200,200'},0.5)`; gb.beginPath(); gb.arc(rx, ry, rr * 0.7, 0, 7); gb.fill();
      }
      const sl = 20 + R() * 120, sg = g.createLinearGradient(0, y, 0, y + sl);
      sg.addColorStop(0, 'rgba(120,50,18,0.45)'); sg.addColorStop(1, 'rgba(120,50,18,0)');
      g.fillStyle = sg; g.fillRect(x - 1.5 - R() * 2, y, 2 + R() * 4, sl);
    }
    // Chips: primer (red-grey) ring around bare steel.
    for (let i = 0; i < 70; i++) {
      const x = R() * W, y = R() < 0.6 ? (R() < 0.5 ? R() * 18 : H - R() * 18) : R() * H, r = 1 + R() * 5;
      g.fillStyle = '#6b4a3e'; g.beginPath(); g.arc(x, y, r * 1.4, 0, 7); g.fill();
      g.fillStyle = '#8d9196'; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
      gr.fillStyle = '#3a3a3a'; gr.beginPath(); gr.arc(x, y, r, 0, 7); gr.fill();
      gb.fillStyle = '#505050'; gb.beginPath(); gb.arc(x, y, r * 1.3, 0, 7); gb.fill();
    }
    // Scratches.
    g.lineCap = 'round';
    for (let i = 0; i < 120; i++) {
      let x = R() * W, y = R() * H; const a = (R() - 0.5) * 0.9 + (R() < 0.5 ? 0 : Math.PI / 2), l = 6 + R() * 40;
      g.strokeStyle = `rgba(190,195,200,${0.15 + R() * 0.35})`; g.lineWidth = 0.6 + R(); gr.strokeStyle = '#4a4a4a'; gr.lineWidth = 1;
      g.beginPath(); g.moveTo(x, y); gr.beginPath(); gr.moveTo(x, y);
      x += Math.cos(a) * l; y += Math.sin(a) * l; g.lineTo(x, y); gr.lineTo(x, y); g.stroke(); gr.stroke();
    }
    return { map: texOf(c), rough: texOf(cr, false), bump: texOf(cb, false) };
  });
}
// Yellow / black chevrons, scuffed.
function hazardTex() {
  return tex('hazard', () => {
    const W = 256, H = 64, R = rng(7);
    const [c, g] = canvas(W, H);
    g.fillStyle = '#d9a514'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#111';
    for (let x = -H; x < W + H; x += 48) { g.beginPath(); g.moveTo(x, H); g.lineTo(x + 24, H); g.lineTo(x + 24 + H, 0); g.lineTo(x + H, 0); g.fill(); }
    for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(${R() < 0.5 ? '60,40,20' : '200,200,190'},${0.1 + R() * 0.3})`; g.fillRect(R() * W, R() * H, 1 + R() * 4, 1 + R() * 3); }
    return texOf(c, true, [1, 1]);
  });
}
// Warning plates (Arabic), one texture each, shared by every door.
const PLATES = {
  restricted: { lines: [{ text: '⚠ منطقة محظورة', size: 74, weight: 900, color: '#111' }, { text: 'للمصرّح لهم فقط', size: 46, weight: 700, color: '#111' }], bg: '#d9a514', border: '#111' },
  danger: { lines: [{ text: 'خطر', size: 96, weight: 900, color: '#fff' }, { text: 'آلية ثقيلة متحركة', size: 44, weight: 700, color: '#fff' }], bg: '#8c1010', border: '#fff' },
  lab: { lines: [{ text: 'مختبر الأحياء', size: 76, weight: 900, color: '#e8f4ee' }, { text: 'ارتدِ القفازات', size: 44, weight: 700, color: '#bfe8d2' }], bg: '#0f3a2e', border: '#bfe8d2' },
  winch: { lines: [{ text: 'رافعة يدوية', size: 76, weight: 900, color: '#111' }, { text: 'اسحب للأسفل', size: 46, weight: 700, color: '#111' }], bg: '#e0e0d6', border: '#111' },
  code: { lines: [{ text: 'باب برمز', size: 80, weight: 900, color: '#9ff5c8' }, { text: 'أدخل الإجابات الصحيحة', size: 42, weight: 700, color: '#9ff5c8' }], bg: '#06140e', border: '#9ff5c8' },
  exit: { lines: [{ text: 'مَخرج', size: 96, weight: 900, color: '#4dff9a' }], bg: '#00140a', border: '#4dff9a' },
};
function plateTex(key) { return tex(`plate:${key}`, () => { const p = PLATES[key]; const t = textTexture(p.lines, { w: 512, h: 192, bg: p.bg, border: p.border }); t.colorSpace = THREE.SRGBColorSpace; return t; }); }

// ---------- Shared materials ----------
const matCache = new Map();
const mat = (key, make) => { if (!matCache.has(key)) matCache.set(key, make()); return matCache.get(key); };
const PAINT = { slide: '#5d6b4f', heavy: '#4f5a63', security: '#3d4650', keypad: '#5a6470', hook: '#7a5a22', gear: '#5a2a22' };
function leafMat(kind) {
  return mat(`leaf:${kind}`, () => {
    const t = wornPaint(PAINT[kind], kind.length * 977 + kind.charCodeAt(0));
    return new THREE.MeshStandardMaterial({ map: t.map, roughnessMap: t.rough, bumpMap: t.bump, bumpScale: 1.2, roughness: 1, metalness: 0.35 });
  });
}
const steel = () => mat('steel', () => { const t = wornPaint('#2b2f33', 91); return new THREE.MeshStandardMaterial({ map: t.map, roughnessMap: t.rough, bumpMap: t.bump, bumpScale: 0.8, roughness: 1, metalness: 0.75 }); });
const bare = () => mat('bare', () => new THREE.MeshStandardMaterial({ color: 0x8a8f94, roughness: 0.42, metalness: 0.95 }));
const black = () => mat('black', () => new THREE.MeshStandardMaterial({ color: 0x0c0d0f, roughness: 0.75, metalness: 0.2 }));
const hazard = () => mat('hazard', () => new THREE.MeshStandardMaterial({ map: hazardTex(), roughness: 0.7, metalness: 0.1 }));
const glassM = () => mat('wired', () => new THREE.MeshStandardMaterial({ color: 0x0d1714, roughness: 0.12, metalness: 0.6, emissive: 0x020605 }));
const plateM = (k) => mat(`plateM:${k}`, () => new THREE.MeshStandardMaterial({ map: plateTex(k), roughness: 0.6, metalness: 0.15, emissive: 0xffffff, emissiveMap: plateTex(k), emissiveIntensity: 0.05 }));
const keyGlow = () => mat('keyGlow', () => new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 2.2, 1.1), toneMapped: false }));
const chainM = () => mat('chain', () => new THREE.MeshStandardMaterial({ color: 0x4a4038, roughness: 0.6, metalness: 0.9 }));

// ---------- Geometry helpers ----------
function P(g, m, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.scale.set(sx, sy, sz); o.rotation.set(rx, ry, rz); o.castShadow = o.receiveShadow = true; return o; }
const box = (m, x, y, z, sx, sy, sz, rx, ry, rz) => P(UNIT.box, m, x, y, z, sx, sy, sz, rx, ry, rz);
// Rivet facing +z (cylinder axis along z).
const rivet = (x, y, z, r = 0.018) => { const o = P(UNIT.cyl, bare(), x, y, z, r, 0.02, r, Math.PI / 2, 0, 0); o.castShadow = false; return o; };
function rivetRow(g, x0, y0, x1, y1, z, n, r) { for (let i = 0; i <= n; i++) { const t = i / n; g.add(rivet(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, z, r)); } }
// Box with face-proportional UVs (so the worn paint keeps a constant scale on any leaf size).
const slabCache = new Map();
function slab(w, h, d) {
  const k = `${w.toFixed(3)}:${h.toFixed(3)}:${d.toFixed(3)}`;
  if (!slabCache.has(k)) { const g = new THREE.BoxGeometry(w, h, d); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 1.3, uv.getY(i) * h / 3.4); g.userData.shared = true; slabCache.set(k, g); }
  return slabCache.get(k);
}

// One painted leaf (centre origin, front face toward +z): slab, perimeter frame, stamped ribs, rivets,
// hazard kick plate, optional wired-glass porthole and diagonal brace.
function buildLeaf(kind, w, h, { porthole = false, brace = false, ribs = 3, handle = 0 } = {}) {
  const g = new THREE.Group(), lm = leafMat(kind), st = steel(), d = 0.14, f = d / 2;
  g.add(new THREE.Mesh(slab(w, h, d), lm));
  const fw = 0.075;
  g.add(box(st, 0, h / 2 - fw / 2, f + 0.012, w, fw, 0.025), box(st, 0, -h / 2 + fw / 2, f + 0.012, w, fw, 0.025));
  g.add(box(st, -w / 2 + fw / 2, 0, f + 0.012, fw, h, 0.025), box(st, w / 2 - fw / 2, 0, f + 0.012, fw, h, 0.025));
  rivetRow(g, -w / 2 + 0.04, h / 2 - 0.04, w / 2 - 0.04, h / 2 - 0.04, f + 0.028, Math.max(4, Math.round(w / 0.14)), 0.014);
  rivetRow(g, -w / 2 + 0.04, -h / 2 + 0.04, w / 2 - 0.04, -h / 2 + 0.04, f + 0.028, Math.max(4, Math.round(w / 0.14)), 0.014);
  rivetRow(g, -w / 2 + 0.04, -h / 2 + 0.12, -w / 2 + 0.04, h / 2 - 0.12, f + 0.028, Math.round(h / 0.16), 0.014);
  rivetRow(g, w / 2 - 0.04, -h / 2 + 0.12, w / 2 - 0.04, h / 2 - 0.12, f + 0.028, Math.round(h / 0.16), 0.014);
  for (let i = 1; i <= ribs; i++) {
    const y = -h / 2 + (h * i) / (ribs + 1);
    g.add(box(lm, 0, y, f + 0.02, w - 0.2, 0.06, 0.04));
    g.add(box(st, 0, y - 0.04, f + 0.004, w - 0.18, 0.012, 0.01));
  }
  g.add(box(hazard(), 0, -h / 2 + 0.2, f + 0.016, w - 0.16, 0.26, 0.012));
  if (brace) { const L = Math.hypot(w - 0.3, h * 0.45); g.add(box(st, 0, h * 0.12, f + 0.04, 0.09, L, 0.04, 0, 0, Math.atan2(w - 0.3, h * 0.45))); }
  if (porthole) {
    const py = h * 0.22;
    g.add(P(UNIT.ring, st, 0, py, f + 0.03, 0.17, 0.17, 0.3));
    g.add(P(UNIT.cyl, glassM(), 0, py, f + 0.01, 0.16, 0.02, 0.16, Math.PI / 2, 0, 0));
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; g.add(rivet(Math.cos(a) * 0.2, py + Math.sin(a) * 0.2, f + 0.04, 0.012)); }
  }
  if (handle) {
    const hx = handle * (w / 2 - 0.16);
    g.add(box(bare(), hx, 0, f + 0.1, 0.035, 0.62, 0.035));
    g.add(box(st, hx, 0.3, f + 0.05, 0.05, 0.05, 0.09), box(st, hx, -0.3, f + 0.05, 0.05, 0.05, 0.09));
  }
  return bake(g, { keepSources: true, respectCast: true });
}

// ---------- The door ----------
// owner: a section / arena (group, arch, own(), colliders, hits); zf: wall plane; y0: floor height.
export function industrialDoor(owner, zf, y0, { kind = 'slide', exit = false, hitMat, ownGlow } = {}) {
  const grp = owner.group, a = owner.arch, st = steel(), zc = zf + HALF;  // zc: room-side face of the wall
  const W2 = DOOR_W / 2, yc = y0 + DOOR_H / 2;
  // Frame: I-beam jambs (flanges + web) with chevrons on the inner faces, header beam, base sill, bolts.
  for (const s of [-1, 1]) {
    const x = s * (W2 + 0.19);
    a.add(box(st, x, yc + 0.12, zc + 0.04, 0.38, DOOR_H + 0.24, 0.08));
    a.add(box(st, x, yc + 0.12, zf, 0.12, DOOR_H + 0.24, WALL + 0.1));
    a.add(box(hazard(), s * (W2 + 0.012), yc, zc - 0.02, 0.02, DOOR_H, 0.2, 0, s * Math.PI / 2, Math.PI / 2));
    a.add(box(hazard(), x, y0 + 0.55, zc + 0.085, 0.36, 1.0, 0.008, 0, 0, Math.PI / 2));
    for (let i = 0; i < 9; i++) a.add(rivet(x + s * 0.13, y0 + 0.3 + i * (DOOR_H - 0.3) / 8, zc + 0.09, 0.02));
  }
  a.add(box(st, 0, y0 + DOOR_H + 0.3, zc + 0.05, DOOR_W + 0.78, 0.36, 0.1));
  a.add(box(hazard(), 0, y0 + DOOR_H + 0.08, zc + 0.105, DOOR_W + 0.7, 0.08, 0.008));
  for (let i = 0; i <= 12; i++) a.add(rivet(-W2 - 0.3 + i * (DOOR_W + 0.6) / 12, y0 + DOOR_H + 0.43, zc + 0.11, 0.018));
  a.add(box(bare(), 0, y0 + 0.015, zf + 0.05, DOOR_W, 0.03, WALL + 0.3));
  // Warning plate over the header (left), lamp housing (right).
  const plateKey = exit ? 'exit' : { slide: 'restricted', heavy: 'danger', security: 'restricted', keypad: 'code', hook: 'winch', gear: 'danger' }[kind];
  a.add(box(plateM(plateKey), -0.55, y0 + DOOR_H + 0.3, zc + 0.11, 1.0, 0.36, 0.01));
  a.add(box(st, 1.15, y0 + DOOR_H + 0.3, zc + 0.12, 0.24, 0.24, 0.06));
  a.add(P(UNIT.ring, black(), 1.15, y0 + DOOR_H + 0.3, zc + 0.17, 0.09, 0.09, 0.4));
  const lockMat = owner.own(ownGlow(exit ? 0x20ff60 : 0xff2020, 3));
  const lockLamp = new THREE.Mesh(UNIT.sphere, lockMat);
  lockLamp.scale.set(0.075, 0.075, 0.05); lockLamp.position.set(1.15, y0 + DOOR_H + 0.3, zc + 0.16);
  grp.add(lockLamp);
  const leaves = [];
  let anim, lever = null;
  const zl = zf + 0.12;                                  // leaf plane (room side of the opening)
  const addLeaf = (mesh, x, y, z, base) => { const p = new THREE.Group(); p.position.set(x, y, z); p.add(mesh); p.userData.base = base; grp.add(p); leaves.push(p); return p; };
  // Mechanical profile: a stiction delay, a heavy roll, a small overshoot bump at the end.
  const mech = (k) => { const s = Math.max(0, (k - 0.06) / 0.94); return s < 1 ? 1 - Math.pow(1 - s, 2.4) + Math.sin(s * Math.PI) * 0.012 : 1; };

  if (kind === 'slide' || kind === 'keypad' || kind === 'gear') {
    // Top rail + roller trolleys (moving with the leaves).
    a.add(box(st, 0, y0 + DOOR_H + 0.05, zl + 0.13, DOOR_W * 2 + 0.6, 0.12, 0.1));
    a.add(box(bare(), 0, y0 + DOOR_H - 0.01, zl + 0.13, DOOR_W * 2 + 0.6, 0.02, 0.06));
    const lw = W2 + 0.04;
    for (const s of [-1, 1]) {
      const leaf = buildLeaf(kind, lw, DOOR_H - 0.04, { ribs: 3, handle: -s, porthole: kind === 'slide' });
      const p = addLeaf(leaf, s * lw / 2, yc - 0.02, zl, s * lw / 2);
      for (const rx of [-lw / 3, lw / 3]) { const r = P(UNIT.cyl, bare(), rx, DOOR_H / 2 + 0.02, 0.13, 0.05, 0.04, 0.05, Math.PI / 2, 0, 0); r.userData.roller = true; p.add(r); }
    }
    let gears = null, arms = null;
    if (kind === 'gear') {
      // Mechanical door: two big cogwheels on the header drive the leaves through toothed racks; two
      // hydraulic arms brace the leaves. Gears turn and arms swing with the opening.
      gears = [-1, 1].map((s) => {
        const g = new THREE.Group(), r = 0.62, n = 16;
        g.add(P(UNIT.cyl, st, 0, 0, 0, r * 0.84, 0.12, r * 0.84, Math.PI / 2, 0, 0));
        for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; g.add(box(st, Math.cos(a) * r * 0.92, Math.sin(a) * r * 0.92, 0, r * 0.2, r * 0.18, 0.12, 0, 0, a)); }
        for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; g.add(box(bare(), Math.cos(a) * r * 0.45, Math.sin(a) * r * 0.45, 0.07, r * 0.7, 0.06, 0.03, 0, 0, a)); }
        g.add(P(UNIT.cyl, bare(), 0, 0, 0.08, 0.12, 0.2, 0.12, Math.PI / 2, 0, 0));
        const m = new THREE.Group(); m.add(bake(g, { respectCast: true }));
        m.position.set(s * (W2 - 0.25), y0 + DOOR_H + 0.78, zl + 0.22);
        grp.add(m);
        a.add(box(hazard(), s * (W2 - 0.25), y0 + DOOR_H + 0.78, zl + 0.1, 1.45, 1.45, 0.02));
        return m;
      });
      a.add(box(st, 0, y0 + DOOR_H + 0.16, zl + 0.2, DOOR_W * 2, 0.09, 0.06));          // rack
      for (let i = 0; i < 40; i++) a.add(box(bare(), -DOOR_W + i * (DOOR_W * 2) / 40, y0 + DOOR_H + 0.23, zl + 0.2, 0.03, 0.05, 0.05));
      arms = [-1, 1].map((s) => {
        const arm = new THREE.Group();
        arm.add(P(UNIT.cyl, st, 0, -0.45, 0, 0.06, 0.9, 0.06));
        arm.add(P(UNIT.cyl, bare(), 0, -1.05, 0, 0.035, 0.6, 0.035));
        arm.position.set(s * (W2 + 0.35), y0 + DOOR_H + 0.1, zl + 0.3);
        grp.add(arm);
        return arm;
      });
    }
    if (kind === 'keypad') {
      // Keypad post beside the door: housing, 12 keys, a card slot, a status strip.
      const kx = W2 + 0.62, ky = y0 + 1.35, kz = zc + 0.12;
      a.add(box(st, kx, ky, kz, 0.3, 0.46, 0.1));
      a.add(box(black(), kx, ky + 0.12, kz + 0.055, 0.22, 0.1, 0.01));
      for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) a.add(box(bare(), kx - 0.07 + c * 0.07, ky + 0.02 - r * 0.06, kz + 0.06, 0.05, 0.04, 0.015));
      a.add(box(black(), kx, ky - 0.25, kz + 0.04, 0.16, 0.02, 0.03));
      a.add(box(keyGlow(), kx, ky + 0.12, kz + 0.061, 0.18, 0.03, 0.002));
    }
    anim = (k) => {
      const m = mech(k), dx = m * (lw + 0.05);
      for (const p of leaves) {
        p.position.x = p.userData.base + Math.sign(p.userData.base) * dx;
        p.position.y = yc - 0.02 + (k > 0.02 && k < 0.98 ? Math.sin(k * 90) * 0.003 : 0);   // rail chatter
        for (const c of p.children) if (c.userData.roller) c.rotation.y = dx * 12;
      }
      if (gears) gears.forEach((g, i) => { g.rotation.z = (i ? -1 : 1) * dx * 3.2; });
      if (arms) arms.forEach((r, i) => { r.rotation.z = (i ? 1 : -1) * (0.15 + m * 0.75); });
    };
  } else if (kind === 'heavy') {
    // Two blast leaves hinged at the jambs: fat barrel hinges, swing away (toward -z) with inertia.
    const lw = W2 - 0.02;
    for (const s of [-1, 1]) {
      const leaf = buildLeaf(kind, lw, DOOR_H - 0.04, { ribs: 2, brace: true, porthole: true, handle: -s });
      leaf.position.x = -s * lw / 2;
      const p = addLeaf(leaf, s * W2, yc - 0.02, zl - 0.02, s * W2);
      for (const hy of [-1.2, 0, 1.2]) {
        p.add(P(UNIT.cyl, bare(), 0, hy, 0.0, 0.05, 0.32, 0.05));
        a.add(box(st, s * (W2 + 0.07), yc - 0.02 + hy, zl + 0.02, 0.12, 0.2, 0.08));
      }
    }
    anim = (k) => {
      const m = mech(k);
      const ang = m * 1.62 + (k > 0.9 ? Math.sin((k - 0.9) * 31) * (1 - k) * 0.25 : 0);  // settles on the stop
      for (const p of leaves) p.rotation.y = Math.sign(p.userData.base) * ang;
    };
  } else if (kind === 'security' || kind === 'hook') {
    // One slab (security) or a ribbed shutter (hook) lifting into the header, in guide channels.
    for (const s of [-1, 1]) a.add(box(st, s * (W2 + 0.02), yc + 0.4, zl, 0.08, DOOR_H + 1.0, 0.24));
    const g = new THREE.Group();
    if (kind === 'security') {
      g.add(buildLeaf('security', DOOR_W + 0.04, DOOR_H - 0.02, { ribs: 4, brace: false }));
    } else {
      const lm = leafMat('hook'), n = 14, sh = (DOOR_H - 0.02) / n;
      for (let i = 0; i < n; i++) { g.add(box(lm, 0, -DOOR_H / 2 + sh * (i + 0.5), 0, DOOR_W + 0.04, sh - 0.012, 0.07)); g.add(box(steel(), 0, -DOOR_H / 2 + sh * (i + 1), 0.03, DOOR_W + 0.04, 0.02, 0.03)); }
      g.add(box(hazard(), 0, -DOOR_H / 2 + 0.15, 0.045, DOOR_W, 0.26, 0.01));
      g.add(box(bare(), 0, -DOOR_H / 2 + 0.5, 0.09, 0.7, 0.04, 0.04));
    }
    const leaf = bake(g, { respectCast: true });
    const p = addLeaf(leaf, 0, yc - 0.01, zl, 0);
    let wheel = null, bolts = [];
    if (kind === 'security') {
      wheel = new THREE.Group();
      wheel.add(P(UNIT.ring, bare(), 0, 0, 0, 0.26, 0.26, 0.5));
      for (let i = 0; i < 3; i++) wheel.add(box(bare(), 0, 0, 0, 0.5, 0.03, 0.03, 0, 0, (i * Math.PI) / 3));
      wheel.add(P(UNIT.cyl, steel(), 0, 0, -0.04, 0.07, 0.08, 0.07, Math.PI / 2, 0, 0));
      wheel.position.set(0, 0.1, 0.16); p.add(wheel);
      for (const s of [-1, 1]) for (const by of [-1, 0.2, 1.2]) { const b = box(bare(), s * (W2 - 0.02), by, 0.02, 0.24, 0.07, 0.07); b.userData.s = s; p.add(b); bolts.push(b); }
    } else {
      // Chain winch: drum in the header, chain down the jamb, a red pull handle the right hand can grab.
      const jx = -(W2 + 0.55);
      a.add(P(UNIT.cyl, steel(), jx, y0 + DOOR_H + 0.15, zc + 0.2, 0.16, 0.22, 0.16, 0, 0, Math.PI / 2));
      for (let i = 0; i < 16; i++) a.add(P(UNIT.ring, chainM(), jx, y0 + DOOR_H - 0.1 - i * 0.12, zc + 0.2, 0.05, 0.05, 0.25, 0, i % 2 ? Math.PI / 2 : 0, 0));
      const lv = new THREE.Group();
      lv.add(box(mat('red', () => new THREE.MeshStandardMaterial({ color: 0x9a1410, roughness: 0.5, metalness: 0.3 })), 0, 0, 0, 0.32, 0.05, 0.05));
      lv.add(box(bare(), 0, 0.1, 0, 0.025, 0.2, 0.025));
      lv.position.set(jx, y0 + DOOR_H - 2.05, zc + 0.2);
      grp.add(lv);
      lever = { mesh: lv, x: jx, y: lv.position.y, z: zc + 0.2 };
    }
    anim = (k) => {
      // Security: 0..0.25 the wheel spins and the bolts retract; then the slab lifts. Hook: the shutter rises
      // in steps (winch pulls), the pull handle travels down.
      if (kind === 'security') {
        const u = Math.min(1, k / 0.25), l = Math.max(0, (k - 0.25) / 0.75);
        if (wheel) wheel.rotation.z = -u * Math.PI * 2.5;
        for (const b of bolts) b.position.x = b.userData.s * (W2 - 0.02 - u * 0.16);
        p.position.y = yc - 0.01 + (1 - Math.pow(1 - l, 2)) * (DOOR_H + 0.05);
      } else {
        const stepped = k + Math.sin(k * Math.PI * 10) * 0.012;
        p.position.y = yc - 0.01 + Math.max(0, stepped) * (DOOR_H + 0.05);
        if (lever) lever.mesh.position.y = lever.y - Math.sin(Math.min(1, k * 1.2) * Math.PI) * 0.35;
      }
    };
  }

  const collider = { minX: -W2, maxX: W2, minZ: zf - 0.05, maxZ: zf + 0.22, door: true };
  owner.colliders.push(collider);
  const hit = new THREE.Mesh(new THREE.BoxGeometry(DOOR_W, DOOR_H, 0.4), hitMat);
  hit.position.set(0, yc, zf + 0.3);
  hit.userData.interact = { type: 'door', room: owner };
  grp.add(hit);
  owner.hits.push(hit);
  anim(0);
  return { leaves, lockMat, lockLamp, collider, hit, kind, anim, lever };
}

// Lock indicator: one lamp per lock of the door (+1 for the quiz), stacked on the right jamb. Red = still
// locked, green = solved. set(n) lights the first n. Materials are owned by the section (disposed with it).
export function lockLamps(owner, zf, y0, n, ownGlow) {
  const zc = zf + HALF, x = DOOR_W / 2 + 0.19 - 0.13, mats = [];
  for (let i = 0; i < n; i++) {
    const m = owner.own(ownGlow(0xff2020, 2.4));
    const lamp = new THREE.Mesh(UNIT.sphere, m);
    lamp.scale.set(0.045, 0.045, 0.03);
    lamp.position.set(x, y0 + 2.3 - i * 0.16, zc + 0.11);
    owner.group.add(lamp);
    const ring = new THREE.Mesh(UNIT.ring, black()); ring.scale.set(0.055, 0.055, 0.3); ring.position.copy(lamp.position); ring.position.z -= 0.005;
    owner.group.add(ring);
    mats.push(m);
  }
  return { set(k) { mats.forEach((m, i) => m.emissive.setHex(i < k ? 0x20ff60 : 0xff2020)); } };
}
