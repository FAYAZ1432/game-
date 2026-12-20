// Industrial layer: turns each corridor into part of one huge abandoned facility (original design).
// Zones (by section): 0 = the central atrium (left as it is), 1-3 = archives & stores, 4-6 = bio-labs,
// 7-9 = machine halls. Each zone has its own colour language (warning paint, LED colour, stencils) and its
// own landmark machines; all corridors share the facility's bones:
//   - two big rectangular ventilation ducts under the nave ceiling (flanged segments, hangers, grilles)
//   - an exhaust fan in the upper floor wall (blades turn), a bank of electrical cabinets with blinking LEDs
//   - a freight elevator on the upper floor (cage gate, call panel, "out of order")
//   - zone stencils high on the stair hall walls
//   - a landmark pair at the head of the aisles: crate stacks / specimen tanks / gear presses (with colliders)
// Static parts are baked into one mesh per material and added to the section group (disposed with it);
// materials are module-cached; the few moving parts are updated by update(dt, t).
import * as THREE from 'three';
import { UNIT, bake } from './geo.js';
import { textTexture } from './textures.js';

export const ZONES = [
  { id: 'atrium', name: 'القاعة المركزية', led: 0xffd27a, paint: 0x4a4a46 },
  { id: 'archive', name: 'الأرشيف والمخازن', led: 0xffaa22, paint: 0x6e5424 },
  { id: 'lab', name: 'المختبرات الحيوية', led: 0x33ffb0, paint: 0x2c5a50 },
  { id: 'machine', name: 'غرف الآلات', led: 0xff3a24, paint: 0x5e2620 },
];
export const zoneOf = (i) => (i <= 0 ? 0 : i <= 3 ? 1 : i <= 6 ? 2 : 3);

// ---------- shared materials ----------
const cache = new Map();
const once = (k, f) => { if (!cache.has(k)) cache.set(k, f()); return cache.get(k); };
const galv = () => once('galv', () => new THREE.MeshStandardMaterial({ color: 0x7c8186, roughness: 0.48, metalness: 0.85 }));
const dark = () => once('dark', () => new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.7, metalness: 0.4 }));
const steel = () => once('steelI', () => new THREE.MeshStandardMaterial({ color: 0x3a3e43, roughness: 0.55, metalness: 0.8 }));
const rust = () => once('rustI', () => new THREE.MeshStandardMaterial({ color: 0x5a3a26, roughness: 0.9, metalness: 0.35 }));
const paint = (c) => once(`paintI:${c}`, () => new THREE.MeshStandardMaterial({ color: c, roughness: 0.62, metalness: 0.35 }));
const wood = () => once('crateW', () => new THREE.MeshStandardMaterial({ color: 0x6b5536, roughness: 0.9, metalness: 0 }));
const glassT = () => once('tankGlass', () => new THREE.MeshPhysicalMaterial({ color: 0xbfe8e0, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.18, depthWrite: false }));
const liquid = (c) => once(`liquid:${c}`, () => new THREE.MeshStandardMaterial({ color: 0x06140f, emissive: c, emissiveIntensity: 0.55, transparent: true, opacity: 0.55, roughness: 0.2, depthWrite: false }));
const led = (c) => once(`led:${c}`, () => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(2.2), toneMapped: false }));
const hazard = () => once('hazI', () => {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const g = c.getContext('2d');
  g.fillStyle = '#d9a514'; g.fillRect(0, 0, 256, 64); g.fillStyle = '#111';
  for (let x = -64; x < 320; x += 48) { g.beginPath(); g.moveTo(x, 64); g.lineTo(x + 24, 64); g.lineTo(x + 88, 0); g.lineTo(x + 64, 0); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.7 });
});
const stencil = (text, color) => once(`stencil:${text}:${color}`, () => {
  const t = textTexture([{ text, size: 92, weight: 900, color }], { w: 1024, h: 192, bg: null, border: null });
  t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map: t, transparent: true, depthWrite: false, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
});
const plate = (lines, bg, border) => once(`iplate:${lines.map((l) => l.text).join('|')}`, () => {
  const t = textTexture(lines, { w: 512, h: 192, bg, border }); t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.6, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.12 });
});

// ---------- part helpers ----------
function P(g, m, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0, cast = true) {
  const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.scale.set(sx, sy, sz); o.rotation.set(rx, ry, rz);
  o.castShadow = cast; o.receiveShadow = true; return o;
}
const B = (m, x, y, z, sx, sy, sz, rx, ry, rz, cast) => P(UNIT.box, m, x, y, z, sx, sy, sz, rx, ry, rz, cast);
const C = (m, x, y, z, r, h, rx = 0, ry = 0, rz = 0) => P(UNIT.cyl, m, x, y, z, r, h, r, rx, ry, rz);

// A gear (teeth around a disc + hub), axis along z, radius r. Returned as one baked group.
function gear(r, teeth, m, hubM) {
  const g = new THREE.Group();
  g.add(C(m, 0, 0, 0, r * 0.86, 0.12, Math.PI / 2));
  for (let i = 0; i < teeth; i++) { const a = (i / teeth) * Math.PI * 2; g.add(B(m, Math.cos(a) * r * 0.93, Math.sin(a) * r * 0.93, 0, r * 0.18, r * 0.2, 0.12, 0, 0, a)); }
  g.add(C(hubM, 0, 0, 0.04, r * 0.22, 0.2, Math.PI / 2));
  for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; g.add(C(hubM, Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.5, 0.02, r * 0.12, 0.16, Math.PI / 2)); }
  return bake(g, { keepSources: true });
}

// room: a gallery section (group, colliders, index, Z(), bx()). L: { GX, HG, H, ST, MZ, D, UP, CW, TR, AL }.
export function buildIndustry(room, L) {
  const zi = zoneOf(room.index), Zn = ZONES[zi];
  if (zi === 0) return null;
  const { GX, H, ST, MZ, D, UP } = L;
  const Z = (d) => room.Z(d), st = new THREE.Group(), movers = [];
  const ledM = led(Zn.led), zoneM = paint(Zn.paint);

  // --- 1. ventilation ducts under the nave ceiling ---
  for (const s of [-1, 1]) {
    const x = s * 3.05, y = H - 1.05, d0 = ST + 0.6, d1 = MZ - 0.6, seg = 2.4;
    for (let d = d0; d < d1 - 0.1; d += seg) {
      const l = Math.min(seg, d1 - d), dc = d + l / 2;
      st.add(B(galv(), x, y, Z(dc), 0.78, 0.52, l - 0.02));
      st.add(B(steel(), x, y, Z(d + 0.02), 0.86, 0.6, 0.05));                         // flange
      st.add(B(steel(), x, y + 0.5, Z(dc), 0.03, 0.5, 0.03, 0, 0, 0, false));           // hanger
      if (Math.round((d - d0) / seg) % 2 === 1) {                                      // grille underneath
        st.add(B(dark(), x, y - 0.27, Z(dc), 0.6, 0.02, 0.8, 0, 0, 0, false));
        for (let k = -3; k <= 3; k++) st.add(B(steel(), x, y - 0.285, Z(dc) + k * 0.11, 0.6, 0.02, 0.025, 0, 0, 0, false));
      }
    }
  }
  // --- 2. upper floor: exhaust fan (+x wall), electrical cabinets, freight elevator (-x wall) ---
  {
    const x = GX - 0.02, dF = (MZ + D) / 2 + 0.8, y = UP + 2.6, z = Z(dF);
    st.add(P(UNIT.ring, steel(), x - 0.12, y, z, 0.95, 0.95, 0.9, 0, Math.PI / 2, 0));
    st.add(C(dark(), x - 0.02, y, z, 0.92, 0.04, 0, 0, Math.PI / 2));
    for (let k = -4; k <= 4; k++) st.add(B(steel(), x - 0.2, y + k * 0.2, z, 0.02, 0.025, 1.8 * Math.sqrt(Math.max(0, 1 - (k / 4.6) ** 2)), 0, 0, 0, false));
    const blades = new THREE.Group();
    for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; blades.add(B(galv(), 0, Math.cos(a) * 0.42, Math.sin(a) * 0.42, 0.02, 0.24, 0.8, a, 0, 0)); }
    blades.add(C(steel(), 0, 0, 0, 0.12, 0.1, 0, 0, Math.PI / 2));
    blades.position.set(x - 0.1, y, z);
    room.group.add(blades);
    movers.push((dt) => { blades.rotation.x += dt * (zi === 3 ? 7 : 3.5); });
    // Electrical cabinets with LED rows and a hazard plate.
    for (let i = 0; i < 3; i++) {
      const dc = dF - 2.2 - i * 0.7, zc = Z(dc);
      st.add(B(zoneM, x - 0.22, UP + 0.95, zc, 0.4, 1.9, 0.64));
      st.add(B(steel(), x - 0.43, UP + 1.0, zc, 0.02, 1.6, 0.5, 0, 0, 0, false));
      st.add(B(steel(), x - 0.45, UP + 1.1, zc + 0.18, 0.04, 0.2, 0.04, 0, 0, 0, false));
      for (let k = 0; k < 4; k++) st.add(B(ledM, x - 0.445, UP + 1.65 + k * 0.05, zc - 0.15, 0.01, 0.025, 0.04, 0, 0, 0, false));
      st.add(B(hazard(), x - 0.445, UP + 0.25, zc, 0.01, 0.12, 0.6, 0, 0, 0, false));
    }
    room.colliders.push(room.bx(GX - 0.45, GX, dF - 3.8, dF - 1.85));
    // Freight elevator on the opposite wall: frame, dark shaft, folding cage gate, call panel, plate.
    const xe = -GX + 0.02, de = MZ + 2.7, ze = Z(de), w = 2.2, h = 2.9;
    st.add(B(dark(), xe + 0.01, UP + h / 2, ze, 0.02, h, w));
    for (const e of [-1, 1]) st.add(B(zoneM, xe + 0.12, UP + h / 2 + 0.1, ze + e * (w / 2 + 0.12), 0.24, h + 0.2, 0.24));
    st.add(B(zoneM, xe + 0.12, UP + h + 0.25, ze, 0.24, 0.3, w + 0.48));
    st.add(B(hazard(), xe + 0.245, UP + h + 0.25, ze, 0.01, 0.16, w + 0.4, 0, 0, 0, false));
    for (let k = 0; k <= 14; k++) st.add(B(galv(), xe + 0.2, UP + h / 2, ze - w / 2 + (k * w) / 14, 0.025, h - 0.1, 0.025, 0, 0, 0, false));
    for (let k = 0; k < 7; k++) { const zz = ze - w / 2 + ((k + 0.5) * w) / 7; st.add(B(galv(), xe + 0.21, UP + h / 2, zz, 0.02, h - 0.3, 0.02, 0, 0, k % 2 ? 0.32 : -0.32, false)); }
    st.add(B(galv(), xe + 0.22, UP + 0.08, ze, 0.04, 0.05, w, 0, 0, 0, false));
    st.add(B(galv(), xe + 0.22, UP + h - 0.05, ze, 0.04, 0.05, w, 0, 0, 0, false));
    st.add(B(steel(), xe + 0.08, UP + 1.3, ze + w / 2 + 0.55, 0.06, 0.4, 0.22));
    st.add(C(led(0xff2a1a), xe + 0.12, UP + 1.38, ze + w / 2 + 0.55, 0.03, 0.03, 0, 0, Math.PI / 2));
    const em = plate([{ text: 'مصعد الشحن', size: 70, weight: 900, color: '#111' }, { text: 'معطّل · لا تستخدمه', size: 44, weight: 700, color: '#8c1010' }], '#d9d2bf', '#111');
    const pl = B(em, xe + 0.255, UP + h + 0.62, ze, 0.01, 0.34, 0.9, 0, 0, 0, false); st.add(pl);
    room.colliders.push(room.bx(-GX, -GX + 0.36, de - w / 2 - 0.3, de + w / 2 + 0.3));
  }
  // --- 3. zone stencils high on the stair hall walls ---
  for (const s of [-1, 1]) {
    const m = stencil(`المنطقة ${['', '١', '٢', '٣'][zi]} · ${Zn.name}`, '#' + new THREE.Color(Zn.led).getHexString());
    const pl = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 0.86), m);
    pl.position.set(s * (GX - 0.015), 6.6, Z(ST / 2)); pl.rotation.y = -s * Math.PI / 2;
    room.group.add(pl);
    st.add(B(hazard(), s * (GX - 0.012), 6.0, Z(ST / 2), 0.01, 0.12, 4.6, 0, 0, 0, false));
  }
  // --- 4. landmark pair at the head of the aisles ---
  for (const s of [-1, 1]) {
    const x = s * 5.55, d = ST + 1.55, z = Z(d);
    if (zi === 1) {
      // Crate stack on a pallet, stencilled.
      st.add(B(wood(), x, 0.07, z, 1.2, 0.14, 1.0));
      st.add(B(wood(), x, 0.55, z, 1.1, 0.8, 0.9));
      st.add(B(wood(), x + s * 0.1, 1.33, z, 0.8, 0.75, 0.7, 0, 0.12, 0));
      for (const yy of [0.25, 0.85]) st.add(B(steel(), x, yy, z, 1.12, 0.04, 0.92, 0, 0, 0, false));
      const sm = stencil('عيّنات · قابل للكسر', '#1a1208');
      const p2 = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.17), sm); p2.position.set(x, 0.6, z + 0.452); room.group.add(p2);
      room.colliders.push(room.bx(x - 0.6, x + 0.6, d - 0.5, d + 0.5, { top: 1.7 }));
    } else if (zi === 2) {
      // Specimen tank: steel base and cap, glass cylinder, glowing preservative, a dark curled shape inside.
      st.add(C(steel(), x, 0.2, z, 0.55, 0.4));
      st.add(C(steel(), x, 2.35, z, 0.55, 0.22));
      for (let k = 0; k < 4; k++) { const a = (k / 4) * Math.PI * 2 + 0.4; st.add(C(galv(), x + Math.cos(a) * 0.5, 1.28, z + Math.sin(a) * 0.5, 0.025, 1.9)); }
      st.add(C(liquid(Zn.led), x, 1.25, z, 0.46, 1.7));
      st.add(C(glassT(), x, 1.3, z, 0.5, 1.92));
      const thing = P(UNIT.sphere, dark(), x, 1.25, z, 0.22, 0.5, 0.16, 0.3, 0.4, 0.2); st.add(thing);
      st.add(C(rust(), x - s * 0.62, 2.0, z, 0.05, 1.0, 0, 0, Math.PI / 2));
      room.colliders.push(room.bx(x - 0.58, x + 0.58, d - 0.58, d + 0.58, { top: 2.5 }));
    } else {
      // Gear press: housing, two meshing gears (turn), a piston that strokes, warning paint.
      st.add(B(zoneM, x, 0.9, z, 1.2, 1.8, 0.8));
      st.add(B(steel(), x, 1.85, z, 1.3, 0.1, 0.9));
      st.add(B(hazard(), x, 0.15, z + 0.405, 1.2, 0.2, 0.01, 0, 0, 0, false));
      const g1 = gear(0.42, 14, steel(), galv()), g2 = gear(0.28, 10, steel(), galv());
      g1.position.set(x - 0.22, 1.2, z + 0.47); g2.position.set(x + 0.4, 1.38, z + 0.47);
      room.group.add(g1, g2);
      const piston = new THREE.Group();
      piston.add(C(galv(), 0, 0, 0, 0.07, 0.9));
      piston.add(B(steel(), 0, -0.48, 0, 0.5, 0.08, 0.4));
      piston.position.set(x, 2.35, z);
      room.group.add(piston);
      st.add(B(steel(), x, 2.9, z, 0.36, 0.18, 0.36));
      const ph = Math.random() * 6;
      movers.push((dt, t) => { g1.rotation.z += dt * 1.2; g2.rotation.z -= dt * 1.2 * (14 / 10); piston.position.y = 2.35 + Math.sin(t * 1.6 + ph) * 0.12; });
      room.colliders.push(room.bx(x - 0.65, x + 0.65, d - 0.5, d + 0.55, { top: 2.0 }));
    }
  }
  const baked = bake(st, { respectCast: true });
  baked.name = 'industry';
  room.group.add(baked);
  // LEDs blink as one (shared material: one uniform write per frame for the whole zone).
  const ledOn = new THREE.Color(Zn.led).multiplyScalar(2.2), ledOff = new THREE.Color(Zn.led).multiplyScalar(0.35);
  return {
    zone: zi,
    update(dt, t) {
      for (const f of movers) f(dt, t);
      ledM.color.copy(Math.sin(t * 5.1) > 0.2 ? ledOn : ledOff);
    },
  };
}
