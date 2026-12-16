// Gallery: builds/disposes sections on demand (current + next only), the final hall (arena), the two
// night-time districts (approach + escape), collision boxes and a fixed light rig (7 pooled spotlights,
// alarm, lantern, moon, hemisphere). The light count never changes, so moving between sections, the
// arena and the street never recompiles shaders.
//
// Section layout (d = distance into the section, world z = z0 - d):
//   d 0..6.4    stair hall: 1.2 m landing at the upper-floor level (UP), carpeted flight down
//               (section 0: flat vestibule with the street entrance instead)
//   d 6.4..19   tall corridor (nave) with four ground-floor side rooms: 3 exhibit rooms
//               (specimen + explanation board + engraved plate) and a PC room; the key is hidden in a
//               specimen cabinet in one of the side rooms; CCTV cameras watch every space
//   d 19..25    upper floor (mezzanine) reached only with the grappling hook (anchor ring over the
//               balustrade): bronze door at z1, quiz board, a second PC
import * as THREE from 'three';
import { ROOM, DOOR, ATMOS, ARENA } from './config.js';
import { ROOMS, ORGAN_GROUP } from './content.js';
import * as M from './materials.js';
import { V, UNIT, scaleUV, lathe, ridge, bake, disposeTree } from './geo.js';
import { buildSpecimen, buildOrgans, addLife, LIFE_T, stipplePoints } from './specimens.js';
import { textTexture, plateAtlas } from './textures.js';
import { Town } from './town.js';
import { CameraRig } from './cctv.js';
import { toAr, easeOutCubic, easeInCubic, easeOutBounce, clamp } from './util.js';

const { W, D, H, WALL, DOOR_W, DOOR_H, UP, ST, CW, HS, MZ } = ROOM;
const HALF = WALL / 2;
const LAND = 1.2;                               // landing depth at the top of a stair hall
const STEPS = 22;                               // risers per flight
const CX = CW / 2;                              // corridor half width
const SX0 = CX + WALL;                          // side-room inner face (x)
const SXC = (SX0 + W / 2) / 2;                  // side-room centre line (x)
const ROWS = [[ST + WALL, 12.7], [13.0, MZ]];   // side-room rows along d
const ROWC = ROWS.map(([a, b]) => (a + b) / 2);
const DW2 = 1.9, DH2 = 2.9;                     // side-room doorways
const MZF = MZ + 0.5;                           // walkable mezzanine starts here (front wall + balustrade)
const KEY_D = 17.4;                             // corridor end (spot target before the key is found)
// Side rooms that can hide the key cabinet: [side, row] and how the teacher names them.
const KEY_ROOMS = [[-1, 0], [1, 0], [-1, 1], [1, 1]];
const KEY_NAMES = ['الغرفة اليسرى الأولى', 'الغرفة اليمنى الأولى', 'الغرفة اليسرى الثانية', 'غرفة الحاسوب'];
const ANCHOR = { y: H - 1.45, d: MZ + 0.15 };   // hook ring over the balustrade
const LANDING_D = MZ + 1.6;                     // where the hook sets the player down
const SLOTS = [[-SXC, ROWC[0]], [SXC, ROWC[0]], [-SXC, ROWC[1]]]; // exhibit rooms L1, R1, L2 (R2 = PC room)
const TERMINAL = [DOOR_W / 2 + 1.25, D - 1.1];  // quiz board on the upper floor, beside the door
const PSH = H - 1.32;                           // pilaster shaft height
// Indoor bounce fill: calibrated so diffuse surfaces keep the brightness the old studio env gave.
const HEMI_IN = { sky: 0xfffaf3, ground: 0x665950, intensity: 1.0 };
const NC = { cast: false };
const part = (g, m, x, y, z, sx, sy, sz) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.scale.set(sx, sy, sz); return o; };
const hitMat = new THREE.MeshBasicMaterial({ visible: false });
const lerpN = (a, b, t) => a + (b - a) * t;

// ---------- Shared geometry cache (identical in every section, never disposed) ----------
const GEO = {};
const SHARED = new Set(Object.values(UNIT));
function cached(key, make) {
  let g = GEO[key];
  if (!g) { g = GEO[key] = make(); g.userData.shared = true; SHARED.add(g); }
  return g;
}
const f3 = (v) => v.toFixed(3);
// Box with world-scaled UVs (texture repeats every `tile` metres on every face).
function boxUV(w, h, d, tile) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv, n = g.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i));
    const su = nx > 0.5 ? d : w, sv = ny > 0.5 ? d : h;
    uv.setXY(i, (uv.getX(i) * su) / tile, (uv.getY(i) * sv) / tile);
  }
  return g;
}
const boxG = (w, h, d, tile = 6) => cached(`box:${f3(w)}:${f3(h)}:${f3(d)}:${tile}`, () => boxUV(w, h, d, tile));
const floorG = (w, d) => cached(`floor:${f3(w)}:${f3(d)}`, () => scaleUV(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), w / 4, d / 4));
const ceilG = (w, d, tile = 5) => cached(`ceil:${f3(w)}:${f3(d)}`, () => scaleUV(new THREE.PlaneGeometry(w, d).rotateX(Math.PI / 2), w / tile, d / tile));
const simple = (key, make) => cached(key, make);
// Wall-run trims (built along +z, inward normal +x; rotated into place).
const TRIM = {
  wain: (L) => simple(`wain:${f3(L)}`, () => scaleUV(new THREE.BoxGeometry(0.04, 1.2, L), L, 1)),
  rail: (L) => simple(`rail:${f3(L)}`, () => new THREE.BoxGeometry(0.07, 0.07, L)),
  base: (L) => simple(`skirt:${f3(L)}`, () => new THREE.BoxGeometry(0.05, 0.2, L)),
  crown: (L) => simple(`crown:${f3(L)}`, () => new THREE.BoxGeometry(0.12, 0.3, L)),
  lip: (L) => simple(`lip:${f3(L)}`, () => new THREE.BoxGeometry(0.24, 0.06, L)),
  cove: (L) => simple(`cove:${f3(L)}`, () => new THREE.BoxGeometry(0.04, 0.03, Math.max(0.1, L - 0.4))),
  wash: (L) => simple(`wash:${f3(L)}`, () => new THREE.PlaneGeometry(1.5, Math.max(0.1, L - 0.4)).rotateX(Math.PI / 2)),
};
function geo() {
  if (GEO.ready) return GEO;
  GEO.ready = true;
  const g = (k, v) => { GEO[k] = v; v.userData.shared = true; SHARED.add(v); };
  g('leafFrameV', new THREE.BoxGeometry(0.22, DOOR_H + 0.22, WALL + 0.12));
  g('leafFrameH', new THREE.BoxGeometry(DOOR_W + 0.44, 0.22, WALL + 0.12));
  g('shutter', scaleUV(new THREE.BoxGeometry(DOOR_W + 0.2, DOOR_H + 0.1, 0.08), 1, 3));
  g('pedestal', lathe([[0.5, 0], [0.52, 0.05], [0.42, 0.12], [0.38, 0.5], [0.4, 0.88], [0.5, 0.95], [0.5, 1.0], [0, 1.0]], { alongZ: false, segments: 48, samples: 30 }));
  g('ring', new THREE.TorusGeometry(0.47, 0.015, 8, 64).rotateX(Math.PI / 2));
  g('disc', new THREE.CylinderGeometry(0.44, 0.44, 0.03, 48));
  g('lampHouse', new THREE.CylinderGeometry(0.18, 0.32, 0.3, 24, 1, true));
  g('lampDisc', new THREE.CircleGeometry(0.3, 24).rotateX(Math.PI / 2));
  g('plaque', new THREE.PlaneGeometry(0.72, 0.24));
  g('hitbox', new THREE.BoxGeometry(1.2, 2.2, 1.2));
  g('doorHit', new THREE.BoxGeometry(DOOR_W, DOOR_H, 0.4));
  g('rubble', new THREE.DodecahedronGeometry(1, 0));
  g('lockLamp', new THREE.SphereGeometry(0.11, 16, 12));
  g('pPlinth', scaleUV(new THREE.BoxGeometry(0.36, 0.34, 0.74), 0.5, 0.3));
  g('pTorus', new THREE.BoxGeometry(0.32, 0.08, 0.66));
  g('pShaft', scaleUV(new THREE.BoxGeometry(0.28, PSH, 0.56), 0.5, PSH / 2));
  g('pNeck', new THREE.BoxGeometry(0.31, 0.1, 0.62));
  g('pCap', scaleUV(new THREE.BoxGeometry(0.36, 0.18, 0.78), 0.5, 0.2));
  g('jamb', scaleUV(new THREE.BoxGeometry(0.34, DOOR_H + 0.05, 0.12), 0.4, 2));
  g('plinthB', new THREE.BoxGeometry(0.42, 0.42, 0.16));
  g('frieze', scaleUV(new THREE.BoxGeometry(DOOR_W + 0.68, 0.44, 0.12), 2, 0.3));
  g('cornice', new THREE.BoxGeometry(DOOR_W + 1.04, 0.1, 0.24));
  g('corniceTop', new THREE.BoxGeometry(DOOR_W + 1.16, 0.06, 0.28));
  g('bezel', new THREE.TorusGeometry(0.15, 0.025, 8, 32));
  g('plateMat', new THREE.BoxGeometry(0.02, 1.26, 1.04));
  g('frV', new THREE.BoxGeometry(0.06, 1.46, 0.1));
  g('frH', new THREE.BoxGeometry(0.06, 0.1, 1.24));
  g('picBar', new THREE.CylinderGeometry(0.025, 0.025, 0.72, 12).rotateX(Math.PI / 2));
  g('picArm', new THREE.BoxGeometry(0.16, 0.025, 0.025));
  g('picGlow', new THREE.BoxGeometry(0.02, 0.01, 0.62));
  g('baluster', lathe([[0.05, 0], [0.055, 0.06], [0.03, 0.14], [0.065, 0.42], [0.03, 0.7], [0.045, 0.76], [0.05, 0.8], [0, 0.8]], { alongZ: false, segments: 14, samples: 16 }));
  g('rod', new THREE.CylinderGeometry(0.012, 0.012, 2.5, 8).rotateZ(Math.PI / 2));
  g('ringAnchor', new THREE.TorusGeometry(0.3, 0.045, 12, 40));
  g('anchorHit', new THREE.SphereGeometry(0.85, 10, 8));
  g('clamp', new THREE.CylinderGeometry(0.16, 0.2, 0.34, 20));
  g('jar', new THREE.SphereGeometry(0.34, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2));
  g('jarWall', new THREE.CylinderGeometry(0.34, 0.34, 0.4, 32, 1, true));
  g('keyPed', lathe([[0.36, 0], [0.38, 0.06], [0.28, 0.14], [0.24, 0.8], [0.3, 0.9], [0.4, 0.96], [0.4, 1.0], [0, 1.0]], { alongZ: false, segments: 40, samples: 24 }));
  g('cushion', new THREE.CylinderGeometry(0.26, 0.29, 0.07, 32));
  g('sign', new THREE.PlaneGeometry(3.6, 0.9));
  g('dsign', new THREE.PlaneGeometry(1.7, 0.42));
  g('board', new THREE.PlaneGeometry(2.4, 1.62));
  g('boardFrame', new THREE.BoxGeometry(0.06, 1.76, 2.54));
  g('screen', new THREE.PlaneGeometry(0.58, 0.34));
  g('pcHit', new THREE.BoxGeometry(1.5, 1.6, 1.1));
  return GEO;
}

// Box collider helper (XZ AABB).
const box = (minX, maxX, minZ, maxZ, extra = {}) => ({ minX, maxX, minZ, maxZ, ...extra });

function addMesh(parent, g, mat, x, y, z, { cast = true, receive = true } = {}) {
  const m = new THREE.Mesh(g, mat);
  m.position.set(x, y, z);
  m.castShadow = cast; m.receiveShadow = receive;
  if (g.userData.shared) m.userData.sharedGeo = true;
  parent.add(m);
  return m;
}
function ownGlow(color, intensity) {
  return new THREE.MeshStandardMaterial({ color: 0x050505, emissive: new THREE.Color(color), emissiveIntensity: intensity, roughness: 0.4 });
}
// Bake a static group (one mesh per material) and free the temporary (non-cached) source geometries.
function bakeStatic(group) {
  const out = bake(group, { keepSources: true, respectCast: true });
  group.traverse((o) => { if (o.isMesh && !SHARED.has(o.geometry)) o.geometry.dispose(); });
  return out;
}

// ---------- Canvas textures ----------
const plain = (html) => html.replace(/<[^>]+>/g, '');
function wrapLines(g, text, maxW) {
  const words = text.split(/\s+/), lines = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (g.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t;
  }
  if (cur) lines.push(cur);
  return lines;
}
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.direction = 'rtl';
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
const hex = (c) => '#' + c.toString(16).padStart(6, '0');
// Explanation board of a side room: name, group, scientific name and the curriculum points.
function boardTexture(def, accent) {
  return canvasTex(1024, 692, (g, w, h) => {
    const bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#0d1513'); bg.addColorStop(1, '#070b0a');
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#b08d57'; g.lineWidth = 6; g.strokeRect(14, 14, w - 28, h - 28);
    g.strokeStyle = 'rgba(176,141,87,0.35)'; g.lineWidth = 2; g.strokeRect(28, 28, w - 56, h - 56);
    g.textAlign = 'right'; g.textBaseline = 'top';
    g.fillStyle = hex(accent); g.font = '700 30px Cairo, Tahoma, sans-serif';
    g.fillText(`${def.group} · شرح علمي`, w - 60, 50);
    g.fillStyle = '#f2ead6'; g.font = '900 60px Cairo, Tahoma, sans-serif';
    g.fillText(def.name, w - 60, 88);
    g.textAlign = 'left'; g.fillStyle = '#8fa39a'; g.font = 'italic 400 28px Georgia, serif';
    g.fillText(def.sci || '', 60, 112);
    g.fillStyle = '#b08d57'; g.fillRect(60, 172, w - 120, 3);
    g.textAlign = 'right'; g.font = '600 30px Cairo, Tahoma, sans-serif';
    let y = 200;
    for (const p of def.points) {
      const lines = wrapLines(g, plain(p), w - 170);
      g.fillStyle = hex(accent); g.beginPath(); g.arc(w - 72, y + 21, 8, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#e8efe9';
      for (const l of lines) { if (y > h - 70) break; g.fillText(l, w - 96, y); y += 44; }
      y += 12;
    }
    g.fillStyle = 'rgba(232,239,233,0.45)'; g.font = '600 24px Cairo, Tahoma, sans-serif'; g.textAlign = 'center';
    g.fillText('انقر على العينة أو اللوحة لتشريحها بالسكين وقراءة الشرح كاملاً', w / 2, h - 58);
  });
}
// Poster in the PC room: the four classes compared.
function posterTexture() {
  return canvasTex(1024, 640, (g, w, h) => {
    g.fillStyle = '#efe6d2'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#6b4a22'; g.lineWidth = 10; g.strokeRect(10, 10, w - 20, h - 20);
    g.textAlign = 'center'; g.textBaseline = 'top'; g.fillStyle = '#2a1a0a';
    g.font = '900 54px Cairo, Tahoma, sans-serif'; g.fillText('تصنيف المفصليات', w / 2, 30);
    const cols = [
      ['القشريات', ['رأس صدري وبطن', 'قرنا استشعار ×٢', 'خياشيم', 'غدد خضراء']],
      ['العنكبيات', ['رأس صدري وبطن', '٤ أزواج أرجل', 'بلا قرون استشعار', 'رئات كتابية']],
      ['الحشرات', ['رأس وصدر وبطن', '٣ أزواج أرجل', 'قرنا استشعار', 'قصبات هوائية']],
      ['المئة والألف', ['حلقات كثيرة', 'زوج/زوجان لكل حلقة', 'مفترسة/عاشبة', 'قصبات هوائية']],
    ];
    const cw = (w - 80) / 4;
    cols.forEach(([t, items], i) => {
      const x = w - 40 - cw * i - cw / 2;
      g.fillStyle = ['#7a2a14', '#4a2a6a', '#6a5a10', '#7a1a1a'][i];
      g.fillRect(x - cw / 2 + 8, 120, cw - 16, 70);
      g.fillStyle = '#fff'; g.font = '900 34px Cairo, Tahoma, sans-serif'; g.fillText(t, x, 132);
      g.fillStyle = '#2a1a0a'; g.font = '700 27px Cairo, Tahoma, sans-serif';
      items.forEach((s, k) => g.fillText(s, x, 220 + k * 92));
    });
  });
}

// ---------- Shared builders (sections + arena) ----------
// Stone door surround on a wall face zf (dir = into the room): jambs on plinth blocks, frieze, cornice.
function architrave(a, zf, dir, y0) {
  const G = geo(), tr = M.travertine(), d = (k) => zf + dir * k;
  for (const s of [-1, 1]) {
    addMesh(a, G.jamb, tr, s * (DOOR_W / 2 + 0.17), y0 + (DOOR_H + 0.05) / 2, d(0.06));
    addMesh(a, G.plinthB, tr, s * (DOOR_W / 2 + 0.17), y0 + 0.21, d(0.08));
  }
  addMesh(a, G.frieze, tr, 0, y0 + DOOR_H + 0.27, d(0.06));
  addMesh(a, G.cornice, tr, 0, y0 + DOOR_H + 0.54, d(0.12));
  addMesh(a, G.corniceTop, M.gilt(), 0, y0 + DOOR_H + 0.62, d(0.14), NC);
}
// Wall finish along a straight wall face. (cx, cz): centre of the face, L: its length, (nx, nz): inward
// normal, y0: floor, y1: ceiling. low = wainscot + chair rail + skirting; top = crown + gilt lip + LED cove
// (+ the additive ceiling wash).
function wallRun(a, cx, cz, L, nx, nz, y0, y1, { low = true, top = true, wash = true } = {}) {
  if (L < 0.12) return;
  const ry = Math.atan2(-nz, nx);
  const put = (g, m, off, y, opts = NC) => { const o = addMesh(a, g, m, cx + nx * off, y, cz + nz * off, opts); o.rotation.y = ry; return o; };
  if (low) {
    put(TRIM.wain(L), M.wainscot(), 0.02, y0 + 0.6);
    put(TRIM.rail(L), M.paint(0x2a1a10, 0.38, 0.0), 0.035, y0 + 1.215);
    put(TRIM.base(L), M.paint(0x0c0a09, 0.35, 0.1), 0.045, y0 + 0.1);
  }
  if (top) {
    put(TRIM.crown(L), M.cofferWood(), 0.06, y1 - 0.45);
    put(TRIM.lip(L), M.gilt(), 0.12, y1 - 0.63);
    put(TRIM.cove(L), M.cove(), 0.1, y1 - 0.285);
    if (wash) put(TRIM.wash(L), M.coveWash(), 0.75, y1 - 0.012, { cast: false, receive: false });
  }
}
// Travertine pilaster against a wall face at x = wx (inward normal sx = +-1), at z.
function pilaster(a, colliders, wx, sx, z, y0 = 0) {
  const G = geo(), tr = M.travertine();
  addMesh(a, G.pPlinth, tr, wx + sx * 0.18, y0 + 0.17, z);
  addMesh(a, G.pTorus, tr, wx + sx * 0.16, y0 + 0.38, z);
  addMesh(a, G.pShaft, tr, wx + sx * 0.14, y0 + 0.42 + PSH / 2, z);
  addMesh(a, G.pNeck, tr, wx + sx * 0.155, y0 + 0.47 + PSH, z);
  addMesh(a, G.pCap, tr, wx + sx * 0.18, y0 + 0.61 + PSH, z);
  colliders.push(sx > 0 ? box(wx, wx + 0.36, z - 0.37, z + 0.37, { wall: true }) : box(wx - 0.36, wx, z - 0.37, z + 0.37, { wall: true }));
}
// Carpeted stair flight across the full width `w`: a landing at UP for d < LAND, then STEPS risers down
// to the floor at d = ST. Solid travertine blocks, red wool runner held by brass stair rods.
function stairs(a, z0, w) {
  const rise = UP / STEPS, run = (ST - LAND) / (STEPS - 1), Z = (d) => z0 - d;
  const tr = M.travertine(), carpet = M.paint(0x5a0e15, 0.95, 0), brass = M.brass();
  addMesh(a, boxG(w, UP, LAND, 2), tr, 0, UP / 2, Z(LAND / 2));
  addMesh(a, boxG(2.4, 0.012, LAND - 0.05, 2), carpet, 0, UP + 0.006, Z(LAND / 2 + 0.025), NC);
  for (let k = 0; k < STEPS - 1; k++) {
    const top = UP - (k + 1) * rise, d0 = LAND + k * run;
    addMesh(a, boxG(w, top, run, 2), tr, 0, top / 2, Z(d0 + run / 2));
    addMesh(a, boxG(2.4, 0.012, run, 2), carpet, 0, top + 0.006, Z(d0 + run / 2), NC);
    addMesh(a, boxG(2.4, rise, 0.012, 2), carpet, 0, top + rise / 2, Z(d0 + 0.006), NC);
    addMesh(a, geo().rod, brass, 0, top + 0.02, Z(d0 + 0.03), NC);
  }
}
const stairGround = (d) => (d < LAND ? UP : d < ST ? UP * (1 - (d - LAND) / (ST - LAND)) : 0);
// Ground height inside a section (pure geometry: valid even if the section is not built).
export function sectionGround(i, x, z) {
  const d = -i * D - z;
  if (i > 0 && d < ST) return stairGround(d);
  return d >= MZ + 0.25 ? UP : 0;
}
function arenaGround(x, z) { return stairGround(-ROOM.COUNT * D - z); }

// Bronze vault door at plane zf (opening toward -z), bottom at y0. Returns { leaves, lockMat, lockLamp, collider, hit }.
function bronzeDoor(owner, zf, y0, { exit = false } = {}) {
  const G = geo(), grp = owner.group, a = owner.arch;
  const bz = M.bronze(), br = M.brass();
  for (const s of [-1, 1]) addMesh(a, G.leafFrameV, bz, s * (DOOR_W / 2 + 0.11), y0 + DOOR_H / 2, zf);
  addMesh(a, G.leafFrameH, bz, 0, y0 + DOOR_H + 0.11, zf);
  const LW = DOOR_W / 2, pw = LW - 0.32, leaves = [];
  for (const s of [-1, 1]) {
    const leaf = new THREE.Group();
    leaf.position.set(s * DOOR_W / 4, y0 + DOOR_H / 2, zf + 0.12);
    const p = new THREE.Group();
    p.add(part(UNIT.box, bz, 0, 0, 0, LW, DOOR_H, 0.12));
    for (const [cy, ph] of [[0.55, 1.55], [-0.95, 0.85]]) {
      p.add(part(UNIT.box, bz, 0, cy, 0.068, pw - 0.1, ph - 0.1, 0.016));
      for (const sy of [-1, 1]) p.add(part(UNIT.box, bz, 0, cy + sy * ph / 2, 0.072, pw + 0.06, 0.05, 0.026));
      for (const sx of [-1, 1]) p.add(part(UNIT.box, bz, sx * pw / 2, cy, 0.072, 0.05, ph + 0.06, 0.026));
    }
    p.add(part(UNIT.box, br, 0, -DOOR_H / 2 + 0.14, 0.064, LW - 0.06, 0.2, 0.008));
    p.add(part(UNIT.box, br, 0, -0.375, 0.064, LW, 0.04, 0.01));
    p.add(part(UNIT.cyl, br, -s * (LW / 2 - 0.13), 0.1, 0.1, 0.028, 0.8, 0.028));
    for (const sy of [-0.28, 0.48]) p.add(part(UNIT.box, br, -s * (LW / 2 - 0.13), sy, 0.08, 0.03, 0.03, 0.05));
    leaf.add(bake(p));
    leaf.userData.base = s * DOOR_W / 4;
    grp.add(leaf);
    leaves.push(leaf);
  }
  const lockMat = owner.own(ownGlow(exit ? 0x20ff60 : 0xff2020, 3));
  const lockLamp = addMesh(grp, G.lockLamp, lockMat, exit ? 1.2 : 0, y0 + DOOR_H + 0.27, zf + HALF + 0.17, NC);
  addMesh(a, G.bezel, M.gilt(), lockLamp.position.x, y0 + DOOR_H + 0.27, zf + HALF + 0.19, NC);
  const collider = box(-DOOR_W / 2, DOOR_W / 2, zf - 0.05, zf + 0.22, { door: true });
  owner.colliders.push(collider);
  const hit = addMesh(grp, G.doorHit, hitMat, 0, y0 + DOOR_H / 2, zf + 0.3, NC);
  hit.userData.interact = { type: 'door', room: owner };
  owner.hits.push(hit);
  return { leaves, lockMat, lockLamp, collider, hit };
}
// Door state machine shared by sections and the arena exit.
const DoorMixin = {
  openDoor(fast = false) { this.doorState = 'opening'; this.doorT = 0; this.doorFast = fast; this.lockMat.emissive.setHex(0xffb000); },
  closeDoorInstant() {
    this.doorState = 'locked'; this.doorT = 0; this.lockMat.emissive.setHex(0xff2020);
    this.leaves.forEach((l) => { l.position.x = l.userData.base; });
    if (!this.colliders.includes(this.doorCollider)) this.colliders.push(this.doorCollider);
  },
  slamDoor() { this.doorState = 'slam'; this.slamT = 0; },
  _updateDoor(dt) {
    if (this.doorState === 'opening') {
      this.doorT = Math.min(1, this.doorT + dt / (this.doorFast ? 0.55 : DOOR.OPEN_TIME));
      const k = easeOutCubic(this.doorT);
      this.leaves.forEach((l) => { l.position.x = l.userData.base + Math.sign(l.userData.base) * k * (DOOR_W / 2 + 0.05); });
      if (this.doorT > DOOR.PASS_AT) { const i = this.colliders.indexOf(this.doorCollider); if (i >= 0) this.colliders.splice(i, 1); }
      if (this.doorT >= 1) { this.doorState = 'open'; this.lockMat.emissive.setHex(0x20ff60); }
    } else if (this.doorState === 'slam') {
      this.slamT = Math.min(1, this.slamT + dt / DOOR.SEAL_TIME);
      const k = easeInCubic(this.slamT);
      this.leaves.forEach((l) => { l.position.x = l.userData.base + Math.sign(l.userData.base) * (1 - k) * (DOOR_W / 2 + 0.05); });
      if (this.slamT >= 1) { this.doorState = 'sealed'; this.lockMat.emissive.setHex(0xff2020); if (!this.colliders.includes(this.doorCollider)) this.colliders.push(this.doorCollider); }
    }
  },
  // Emergency shutter in the near doorway (+ rubble pile), dropped once the player is through.
  _buildShutter(nz, y0) {
    const G = geo();
    this.shutterY = [y0 + DOOR_H + 1.9, y0 + DOOR_H / 2 + 0.05];
    this.shutter = addMesh(this.group, G.shutter, M.shutter(), 0, this.shutterY[0], nz);
    this.sealed = false; this.sealT = 0;
    const pile = new THREE.Group();
    for (let i = 0; i < 26; i++) {
      const r = 0.18 + Math.random() * 0.4;
      const m = new THREE.Mesh(G.rubble, M.rock());
      const x = (Math.random() - 0.5) * (DOOR_W + 1.6);
      m.position.set(x, y0 + r * 0.6 + Math.random() * Math.max(0, 1.2 - Math.abs(x)) * 0.8, nz - 0.3 - Math.random() * Math.min(1.0, LAND - 0.2));
      m.scale.set(r, r * 0.75, r);
      m.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      m.castShadow = m.receiveShadow = true;
      m.userData.sharedGeo = true;
      pile.add(m);
    }
    pile.visible = false; pile.scale.y = 0.01;
    pile.position.y = 0;
    this.rubble = pile;
    this.group.add(pile);
  },
  seal() {
    if (!this.shutter || this.sealed) return;
    this.sealed = true; this.sealT = 0; this.rubble.visible = true;
    this.colliders.push(box(-DOOR_W / 2, DOOR_W / 2, this.z0 - 0.6, this.z0 + 0.1, { seal: true }));
  },
  _updateSeal(dt) {
    if (this.shutter && this.sealed && this.sealT < 1) {
      this.sealT = Math.min(1, this.sealT + dt / DOOR.SEAL_TIME);
      this.shutter.position.y = lerpN(this.shutterY[0], this.shutterY[1], easeOutBounce(this.sealT));
      this.rubble.scale.y = Math.max(0.01, easeOutCubic(Math.min(1, this.sealT * 1.2)));
    }
  },
};

// "Staff only" door in a left wall (x < 0): the teacher's way through the building.
function buildServiceDoor(owner, x, z) {
  const frame = M.paint(0x2a1a10, 0.5, 0.1), a = owner.arch;
  addMesh(a, boxG(0.12, 2.36, 0.1, 1), frame, x + 0.05, 1.18, z - 0.56, NC);
  addMesh(a, boxG(0.12, 2.36, 0.1, 1), frame, x + 0.05, 1.18, z + 0.56, NC);
  addMesh(a, boxG(0.12, 0.1, 1.22, 1), frame, x + 0.05, 2.36, z, NC);
  const voidG = new THREE.PlaneGeometry(1.0, 2.28).rotateY(Math.PI / 2);
  addMesh(a, voidG, M.basicGlow(0x020202), x + 0.006, 1.14, z, NC);
  const pivot = new THREE.Group();
  pivot.position.set(x + 0.04, 0, z + 0.52);
  const leaf = new THREE.Mesh(UNIT.box, M.wood());
  leaf.scale.set(0.05, 2.28, 1.02); leaf.position.set(0, 1.14, -0.51);
  const knob = new THREE.Mesh(UNIT.sphere, M.brass()); knob.scale.setScalar(0.035); knob.position.set(0.05, 1.0, -0.92);
  pivot.add(leaf, knob);
  const tex = textTexture([{ text: 'للموظفين فقط', size: 70, weight: 900, color: '#f2ead6' }], { w: 512, h: 128, border: null, bg: 'rgba(60,10,10,0.95)' });
  const sm = owner.own(new THREE.MeshBasicMaterial({ map: tex })); sm.userData.ownTexture = tex;
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.15), sm);
  sign.position.set(0.03, 1.7, -0.51); sign.rotation.y = Math.PI / 2;
  pivot.add(sign);
  owner.group.add(pivot);
  return { pivot, t: 0, want: 0, pos: V(x + 0.6, 0, z), out: V(x - 1.2, 0, z) };
}
function updateServiceDoor(sd, dt) {
  if (!sd || sd.t === sd.want) return;
  sd.t = sd.want > sd.t ? Math.min(1, sd.t + dt * 1.6) : Math.max(0, sd.t - dt * 2.2);
  sd.pivot.rotation.y = -easeOutCubic(sd.t) * 1.7;
}

// Procedural office PC (walnut desk, monitor with a live canvas screen, keyboard, tower with LED strip,
// desk lamp, office chair). Static parts go into the owner's baked architecture; returns the screen.
function buildPC(owner, x, y, z, ry, tag) {
  const g = new THREE.Group();
  g.position.set(x, y, z); g.rotation.y = ry;
  const wood = M.wood(), steel = M.metal(0x8a9096, 0.35), plastic = M.paint(0x0b0c0e, 0.42, 0.15), dark = M.paint(0x1a1c1f, 0.55, 0.1);
  const B = UNIT.box;
  g.add(part(B, wood, 0, 0.74, 0, 1.4, 0.04, 0.72));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(part(B, steel, sx * 0.66, 0.36, sz * 0.32, 0.04, 0.72, 0.04));
  g.add(part(B, wood, 0, 0.47, -0.33, 1.3, 0.42, 0.02));
  g.add(part(B, plastic, 0, 1.12, -0.18, 0.62, 0.38, 0.03));
  g.add(part(B, plastic, 0, 0.9, -0.21, 0.05, 0.26, 0.04));
  g.add(part(B, steel, 0, 0.768, -0.2, 0.26, 0.012, 0.17));
  g.add(part(B, dark, 0, 0.772, 0.07, 0.44, 0.02, 0.14));
  g.add(part(B, plastic, 0, 0.784, 0.07, 0.41, 0.006, 0.115));
  g.add(part(UNIT.sphere, dark, 0.32, 0.772, 0.08, 0.035, 0.018, 0.055));
  g.add(part(B, plastic, 0.5, 0.23, -0.05, 0.2, 0.44, 0.42));
  g.add(part(B, owner.own(ownGlow(0x3aa8ff, 2.2)), 0.5, 0.23, 0.166, 0.012, 0.36, 0.004));
  // Desk lamp: weighted base, two-part arm, warm shade.
  const brass = M.brass();
  g.add(part(UNIT.cyl, brass, -0.55, 0.77, -0.15, 0.08, 0.02, 0.08));
  const arm1 = part(UNIT.cyl, brass, -0.55, 0.93, -0.15, 0.012, 0.32, 0.012); arm1.rotation.z = 0.25; g.add(arm1);
  const arm2 = part(UNIT.cyl, brass, -0.46, 1.1, -0.1, 0.01, 0.26, 0.01); arm2.rotation.set(0.9, 0, -0.9); g.add(arm2);
  g.add(part(UNIT.cone, M.paint(0x14301e, 0.5, 0.3), -0.36, 1.16, 0.0, 0.1, 0.14, 0.1));
  g.add(part(UNIT.sphere, M.glow(0xffd9a0, 2.4), -0.36, 1.16, 0.0, 0.05, 0.03, 0.05));
  // Office chair.
  g.add(part(B, dark, 0, 0.48, 0.58, 0.5, 0.08, 0.48));
  g.add(part(B, dark, 0, 0.86, 0.83, 0.48, 0.62, 0.06));
  g.add(part(UNIT.cyl, steel, 0, 0.27, 0.58, 0.03, 0.38, 0.03));
  for (let k = 0; k < 5; k++) { const a = k * Math.PI * 0.4, leg = part(B, steel, Math.sin(a) * 0.17, 0.06, 0.58 + Math.cos(a) * 0.17, 0.04, 0.03, 0.34); leg.rotation.y = a; g.add(leg); }
  owner.arch.add(g);
  // Live screen (own canvas material, updated when the discoveries change).
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 300;
  const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace;
  const mat = owner.own(new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
  mat.userData.ownTexture = tex;
  const live = new THREE.Group();
  live.position.copy(g.position); live.rotation.y = ry;
  const scr = new THREE.Mesh(geo().screen, mat);
  scr.position.set(0, 1.12, -0.163); scr.userData.sharedGeo = true;
  live.add(scr);
  const hit = new THREE.Mesh(geo().pcHit, hitMat);
  hit.position.set(0, 0.95, 0.05); hit.userData.sharedGeo = true;
  hit.userData.interact = { type: 'pc', room: owner, tag };
  live.add(hit);
  owner.group.add(live);
  owner.hits.push(hit);
  // Collider (desk + chair footprint, axis aligned for ry in 0 / +-PI/2).
  const across = Math.abs(Math.sin(ry)) > 0.5;
  const hx = across ? 0.62 : 0.74, hz = across ? 0.74 : 0.62;
  owner.colliders.push(box(x - hx, x + hx, z - hz, z + hz));
  const pc = { canvas, tex, tag, n: -1 };
  owner.pcs.push(pc);
  return pc;
}
function drawPC(pc, n, total) {
  if (pc.n === n) return;
  pc.n = n;
  const g = pc.canvas.getContext('2d'), w = 512, h = 300;
  const bg = g.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#04161a'); bg.addColorStop(1, '#0a2a22');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.fillStyle = '#0f3d32'; g.fillRect(0, 0, w, 44);
  g.direction = 'rtl'; g.textAlign = 'right'; g.textBaseline = 'middle';
  g.fillStyle = '#5ef0b6'; g.font = '900 24px Cairo, Tahoma, sans-serif';
  g.fillText('🧬 قاعدة بيانات المفصليات', w - 18, 23);
  g.textAlign = 'center'; g.fillStyle = '#e8efe9'; g.font = '900 64px Cairo, Tahoma, sans-serif';
  g.fillText(`${toAr(n)} / ${toAr(total)}`, w / 2, 130);
  g.font = '700 22px Cairo, Tahoma, sans-serif'; g.fillStyle = '#8fd8bc';
  g.fillText('مفصليات مكتشفة · عرض ثلاثي الأبعاد', w / 2, 190);
  g.fillStyle = 'rgba(94,240,182,0.18)'; g.fillRect(40, 222, w - 80, 10);
  g.fillStyle = '#5ef0b6'; g.fillRect(w - 40 - (w - 80) * (total ? n / total : 0), 222, (w - 80) * (total ? n / total : 0), 10);
  g.fillStyle = '#ffb547'; g.font = '700 20px Cairo, Tahoma, sans-serif';
  g.fillText('انقر بالزر الأيسر لفتح الجهاز', w / 2, 266);
  pc.tex.needsUpdate = true;
}

// ---------- Section ----------
class Room {
  constructor(index) {
    this.index = index;
    this.def = ROOMS[index];
    this.z0 = -index * D;
    this.z1 = -(index + 1) * D;
    this.zc = (this.z0 + this.z1) / 2;
    this.first = index === 0;
    this.last = index === ROOM.COUNT - 1;
    this.base = this.first ? 0 : UP;      // level of the near doorway / landing
    this.group = new THREE.Group();
    this.group.name = 'section' + index;
    this.colliders = [];
    this.hits = [];
    this.anchors = [];
    this.exhibits = [];
    this.lamps = [];
    this.pcs = [];
    this.ownMats = [];
    this.keyState = 'hidden';            // hidden | rising | shown | taken
    this.keyT = 0;
    this._build();
  }

  own(m) { this.ownMats.push(m); return m; }
  Z(d) { return this.z0 - d; }

  _build() {
    const G = geo(), grp = this.group, Z = (d) => this.Z(d), z0 = this.z0, z1 = this.z1;
    const a = this.arch = new THREE.Group();
    const wallM = M.damask(), stone = M.travertine(), accent = this.def.accent;
    // ---- floors, ceilings ----
    addMesh(a, floorG(W, MZ), M.marbleFloor(), 0, 0, Z(MZ / 2), NC);
    addMesh(a, floorG(W, D - MZ), M.marbleFloor(), 0, UP, Z((MZ + D) / 2), NC);
    addMesh(a, ceilG(W, D), M.ceiling(), 0, H, this.zc, NC);
    for (const [r0, r1] of ROWS) for (const s of [-1, 1]) addMesh(a, ceilG(W / 2 - SX0, r1 - r0, 3), M.ceiling(), s * SXC, HS, Z((r0 + r1) / 2), NC);
    if (!this.first) stairs(a, z0, W);
    // ---- outer walls ----
    for (const s of [-1, 1]) addMesh(a, boxG(WALL, H, D), wallM, s * (W / 2 + HALF), H / 2, this.zc, NC);
    this.colliders.push(box(-W / 2 - WALL, -W / 2, z1, z0, { wall: true }), box(W / 2, W / 2 + WALL, z1, z0, { wall: true }));
    // ---- near wall (doorway at the landing level) + shutter; far wall (doorway on the upper floor) ----
    const segW = (W - DOOR_W) / 2, segX = DOOR_W / 2 + segW / 2;
    for (const [zf, y0] of [[z0 - HALF / 2, this.base], [z1 + HALF / 2, UP]]) {
      for (const s of [-1, 1]) addMesh(a, boxG(segW, H, HALF), wallM, s * segX, H / 2, zf, NC);
      addMesh(a, boxG(DOOR_W, H - y0 - DOOR_H, HALF), wallM, 0, (y0 + DOOR_H + H) / 2, zf, NC);
    }
    this.colliders.push(box(-W / 2, -DOOR_W / 2, z0 - HALF, z0 + HALF, { wall: true }), box(DOOR_W / 2, W / 2, z0 - HALF, z0 + HALF, { wall: true }));
    this.colliders.push(box(-W / 2, -DOOR_W / 2, z1 - HALF, z1 + HALF, { wall: true }), box(DOOR_W / 2, W / 2, z1 - HALF, z1 + HALF, { wall: true }));
    this._buildShutter(z0 - HALF / 2, this.base);
    // ---- stair hall end walls (the corridor starts at d = ST) ----
    const ew = W / 2 - CX;
    for (const s of [-1, 1]) addMesh(a, boxG(ew, H, WALL), wallM, s * (CX + ew / 2), H / 2, Z(ST + HALF), NC);
    for (const s of [-1, 1]) this.colliders.push(s < 0 ? box(-W / 2, -CX, Z(ST + WALL), Z(ST), { wall: true }) : box(CX, W / 2, Z(ST + WALL), Z(ST), { wall: true }));
    // ---- corridor walls with the four side-room doorways ----
    const gaps = [ST, ROWC[0] - DW2 / 2, ROWC[0] + DW2 / 2, ROWC[1] - DW2 / 2, ROWC[1] + DW2 / 2, MZ];
    for (const s of [-1, 1]) {
      const wx = s * (CX + HALF);
      for (let k = 0; k < gaps.length; k += 2) {
        const d0 = gaps[k], d1 = gaps[k + 1], L = d1 - d0;
        addMesh(a, boxG(WALL, H, L), wallM, wx, H / 2, Z((d0 + d1) / 2), NC);
        this.colliders.push(box(Math.min(s * CX, s * SX0), Math.max(s * CX, s * SX0), Z(d1), Z(d0), { wall: true }));
      }
      for (const dc of ROWC) addMesh(a, boxG(WALL, H - DH2, DW2), wallM, wx, (DH2 + H) / 2, Z(dc), NC);
    }
    // ---- side-room partitions ----
    for (const s of [-1, 1]) {
      addMesh(a, boxG(W / 2 - SX0, HS, WALL), wallM, s * SXC, HS / 2, Z(ROWS[0][1] + HALF), NC);
      this.colliders.push(box(s < 0 ? -W / 2 : SX0, s < 0 ? -SX0 : W / 2, Z(ROWS[1][0]), Z(ROWS[0][1]), { wall: true }));
    }
    // ---- upper floor: front wall (stone), side walls above it, balustrade over the corridor ----
    addMesh(a, boxG(CW, UP, WALL, 2), stone, 0, UP / 2, Z(MZ + HALF), NC);
    for (const s of [-1, 1]) addMesh(a, boxG(ew, H, WALL), wallM, s * (CX + ew / 2), H / 2, Z(MZ + HALF), NC);
    this.colliders.push(box(-W / 2, W / 2, Z(MZF), Z(MZ), { wall: true }));
    this._balustrade(a, Z(MZ + WALL + 0.1));
    // ---- luxury finishes ----
    this._finishes(a);
    // ---- coffered nave ceiling ----
    const crown = M.cofferWood(), gold = M.gilt();
    for (const d of [1.6, 4.8, ST + 0.1, ROWC[0], ROWS[0][1] + HALF, ROWC[1], MZ + 3.1, D - 0.5]) {
      const full = d < ST + 0.5 || d > MZ + 1;
      addMesh(a, boxG(full ? W : CW, 0.42, 0.36, 3), crown, 0, H - 0.21, Z(d), NC);
      addMesh(a, boxG(full ? W : CW, 0.025, 0.3, 3), gold, 0, H - 0.4325, Z(d), NC);
    }
    for (const x of [-1.3, 1.3]) {
      addMesh(a, boxG(0.36, 0.42, D, 3), crown, x, H - 0.21, this.zc, NC);
      addMesh(a, boxG(0.3, 0.025, D, 3), gold, x, H - 0.4325, this.zc, NC);
    }
    // ---- content ----
    this._buildDoor();
    this._buildSign();
    this._buildTerminal();
    this.def.exhibits.forEach((ex, i) => this._buildExhibit(ex, i));
    if (this.def.exhibits.length < 3) this._buildReadingRoom(...SLOTS[2]);
    this._buildPlates();
    this._buildDoorSigns();
    this._buildPCRoom();
    buildPC(this, -4.6, UP, z1 + 0.62, 0, 'up');
    this._buildKey();
    this._buildAnchor();
    this._buildCameras(a);
    if (this.first) { this.serviceDoor = buildServiceDoor(this, -W / 2, this.Z(3.6)); this._buildToolCase(); }
    grp.add(bakeStatic(a));
    this.arch = null;
  }

  _balustrade(a, z) {
    const G = geo(), tr = M.travertine();
    addMesh(a, boxG(CW, 0.12, 0.26, 2), tr, 0, UP + 0.06, z);
    addMesh(a, boxG(CW, 0.1, 0.24, 2), tr, 0, UP + 0.97, z);
    addMesh(a, simple('hrail', () => new THREE.CylinderGeometry(0.035, 0.035, CW, 14).rotateZ(Math.PI / 2)), M.brass(), 0, UP + 1.05, z, NC);
    const n = Math.floor(CW / 0.26);
    for (let k = 0; k < n; k++) addMesh(a, G.baluster, tr, -CW / 2 + 0.13 + k * (CW - 0.26) / (n - 1), UP + 0.12, z);
  }

  _finishes(a) {
    const Z = (d) => this.Z(d), y0 = this.base;
    // Stair hall: crown + cove on the side walls, dado on the near wall (at the landing level).
    for (const s of [-1, 1]) wallRun(a, s * W / 2, Z(ST / 2), ST, -s, 0, 0, H, { low: this.first });
    const segW = (W - DOOR_W) / 2;
    for (const s of [-1, 1]) wallRun(a, s * (DOOR_W / 2 + segW / 2), this.z0 - HALF, segW, 0, -1, y0, H, { top: false });
    wallRun(a, 0, this.z0 - HALF, W, 0, -1, y0, H, { low: false });
    architrave(a, this.z0 - HALF, -1, y0);
    // Stair hall end walls (face the stairs, toward +z).
    for (const s of [-1, 1]) wallRun(a, s * (CX + (W / 2 - CX) / 2), Z(ST), W / 2 - CX, 0, 1, 0, H);
    // Corridor: dado split around the doorways, crown + cove + wash along the full nave.
    const gaps = [ST, ROWC[0] - DW2 / 2, ROWC[0] + DW2 / 2, ROWC[1] - DW2 / 2, ROWC[1] + DW2 / 2, MZ];
    for (const s of [-1, 1]) {
      for (let k = 0; k < gaps.length; k += 2) wallRun(a, s * CX, Z((gaps[k] + gaps[k + 1]) / 2), gaps[k + 1] - gaps[k], -s, 0, 0, H, { top: false });
      wallRun(a, s * CX, Z((ST + MZ) / 2), MZ - ST, -s, 0, 0, H, { low: false });
      for (const d of [ST + 0.4, ROWS[0][1] + HALF, MZ - 0.4]) pilaster(a, this.colliders, s * CX, -s, Z(d));
      // Side rooms: four walls each (dado, crown, LED cove; no wash under the low ceiling).
      for (const [r0, r1] of ROWS) {
        const L = r1 - r0, dc = (r0 + r1) / 2;
        wallRun(a, s * W / 2, Z(dc), L, -s, 0, 0, HS, { wash: false });
        wallRun(a, s * SXC, Z(r0), W / 2 - SX0, 0, -1, 0, HS, { wash: false });
        wallRun(a, s * SXC, Z(r1), W / 2 - SX0, 0, 1, 0, HS, { wash: false });
        const half = (L - DW2) / 2;
        for (const sd of [-1, 1]) wallRun(a, s * SX0, Z(dc + sd * (DW2 / 2 + half / 2)), half, s, 0, 0, HS, { wash: false });
        wallRun(a, s * SX0, Z(dc), L, s, 0, 0, HS, { low: false, wash: false });
      }
      // Upper floor walls.
      wallRun(a, s * W / 2, Z((MZ + WALL + D) / 2), D - MZ - WALL, -s, 0, UP, H);
      wallRun(a, s * (CX + (W / 2 - CX) / 2), Z(MZ + WALL), W / 2 - CX, 0, -1, UP, H);
      wallRun(a, s * (DOOR_W / 2 + segW / 2), this.z1 + HALF, segW, 0, 1, UP, H, { top: false });
    }
    wallRun(a, 0, this.z1 + HALF, W, 0, 1, UP, H, { low: false });
    architrave(a, this.z1 + HALF, 1, UP);
    // Brass handrails along the stair walls.
    if (!this.first) {
      const len = Math.hypot(UP, ST - LAND), ang = Math.atan2(UP, ST - LAND);
      const railG = simple('stairRail', () => new THREE.CylinderGeometry(0.03, 0.03, len, 12).rotateX(Math.PI / 2));
      for (const s of [-1, 1]) {
        const r = addMesh(a, railG, M.brass(), s * (W / 2 - 0.09), UP / 2 + 0.92, Z((LAND + ST) / 2), NC);
        r.rotation.x = -ang;
      }
    }
  }

  _buildDoor() {
    const d = bronzeDoor(this, this.z1, UP);
    Object.assign(this, { leaves: d.leaves, lockMat: d.lockMat, lockLamp: d.lockLamp, doorCollider: d.collider });
    this.doorT = 0;
    this.doorState = 'locked'; // locked | opening | open | slam | sealed
    if (this.last) {
      const tex = textTexture([{ text: 'القاعة الكبرى', size: 80, color: '#ff6b5a', weight: 900 }], { w: 512, h: 160, border: '#ff6b5a', bg: 'rgba(20,4,2,0.95)' });
      const mat = this.own(new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
      mat.userData.ownTexture = tex;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.44), mat);
      m.position.set(0, UP + DOOR_H + 0.27, this.z1 + HALF + 0.24);
      this.group.add(m);
      this.lockLamp.position.x = 1.2;
    }
  }

  // Section title on the stone face of the upper floor, over the key pedestal.
  _buildSign() {
    const tex = textTexture([
      { text: `الممر ${toAr(this.index + 1)} من ${toAr(ROOM.COUNT)}`, size: 54, color: hex(this.def.accent), weight: 900 },
      { text: this.def.title, size: 70, weight: 900 },
    ], { w: 1024, h: 256, border: '#b08d57', bg: 'rgba(4,6,8,0.88)' });
    const mat = this.own(new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.6, roughness: 0.6 }));
    mat.userData.ownTexture = tex;
    addMesh(this.group, geo().sign, mat, 0, 3.05, this.Z(MZ) + 0.02, NC);
  }

  // Small gilt-edged name boards over each side-room doorway (in the corridor).
  _buildDoorSigns() {
    const labels = [0, 1, 2].map((i) => this.def.exhibits[i] ? [this.def.exhibits[i].name, this.def.exhibits[i].group] : ['قاعة القراءة', 'شروحات المجموعات']);
    labels.push(['حاسوب المعرض', 'قاعدة بيانات المكتشفات']);
    [[-1, 0], [1, 0], [-1, 1], [1, 1]].forEach(([s, r], k) => {
      const [t1, t2] = labels[k];
      const tex = textTexture([{ text: t1, size: 64, weight: 900, color: '#f2ead6' }, { text: t2, size: 40, color: hex(this.def.accent) }], { w: 768, h: 190, border: '#b08d57', bg: 'rgba(6,8,8,0.92)' });
      const mat = this.own(new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.45, roughness: 0.5 }));
      mat.userData.ownTexture = tex;
      const m = addMesh(this.group, geo().dsign, mat, s * (CX - 0.012), DH2 + 0.42, this.Z(ROWC[r]), NC);
      m.rotation.y = s < 0 ? Math.PI / 2 : -Math.PI / 2;
    });
  }

  _buildTerminal() {
    const x = TERMINAL[0], z = this.Z(TERMINAL[1]);
    const t = new THREE.Group();
    t.position.set(x, UP, z);
    const kiosk = new THREE.Group();
    kiosk.add(new THREE.Mesh(lathe([[0.45, 0], [0.42, 0.08], [0.22, 0.2], [0.18, 0.9], [0.25, 1.0], [0, 1.0]], { alongZ: false, segments: 32 }), M.metal(0x1d2226, 0.35)));
    const head = new THREE.Mesh(UNIT.box, M.metal(0x23292e, 0.3));
    head.position.set(0, 1.25, 0); head.scale.set(1.0, 0.7, 0.12); head.rotation.x = -0.35;
    kiosk.add(head);
    t.add(bake(kiosk));
    this.screenCanvas = document.createElement('canvas');
    this.screenCanvas.width = 512; this.screenCanvas.height = 320;
    this.screenTex = new THREE.CanvasTexture(this.screenCanvas);
    this.screenTex.colorSpace = THREE.SRGBColorSpace;
    const sm = this.own(new THREE.MeshBasicMaterial({ map: this.screenTex, toneMapped: false }));
    sm.userData.ownTexture = this.screenTex;
    for (const side of [1, -1]) {
      const sc = new THREE.Mesh(new THREE.PlaneGeometry(0.88, 0.55), sm);
      sc.position.set(0, 1.25, side * 0.065);
      sc.rotation.set(-0.35 * side, side < 0 ? Math.PI : 0, 0);
      t.add(sc);
    }
    this.group.add(t);
    this.terminal = t;
    this.colliders.push(box(x - 0.55, x + 0.55, z - 0.55, z + 0.55));
    const hit = addMesh(t, geo().hitbox, hitMat, 0, 1.1, 0, NC);
    hit.userData.interact = { type: 'terminal', room: this };
    this.hits.push(hit);
    this.quizState = 'locked'; // locked | ready | solved
    this.drawScreen();
  }

  drawScreen() {
    const g = this.screenCanvas.getContext('2d'), w = 512, h = 320;
    const viewed = this.exhibits.filter((e) => e.viewed).length, total = this.exhibits.length;
    const state = this.quizState;
    g.fillStyle = state === 'solved' ? '#062a18' : state === 'ready' ? '#2a1c04' : '#160608';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = state === 'solved' ? '#4dff9a' : state === 'ready' ? '#ffb547' : '#ff4d4d';
    g.lineWidth = 8; g.strokeRect(10, 10, w - 20, h - 20);
    g.direction = 'rtl'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#e8efe9'; g.font = '900 40px Cairo, Tahoma, sans-serif';
    g.fillText('لوحة الأسئلة', w / 2, 70);
    g.font = '700 30px Cairo, Tahoma, sans-serif'; g.fillStyle = g.strokeStyle;
    const msg = state === 'solved' ? '✔ تم فتح الباب' : state === 'ready' ? 'انقر لبدء الأسئلة' : `شرّح العينات ${toAr(viewed)}/${toAr(total)}`;
    g.fillText(msg, w / 2, 160);
    g.font = '400 24px Cairo, Tahoma, sans-serif'; g.fillStyle = '#8fa39a';
    g.fillText(this.def.title, w / 2, 240, w - 60);
    if (this.screenTex) this.screenTex.needsUpdate = true;
  }

  // Exhibit side room: marble plinth + turntable specimen under its own ceiling lamp, explanation board
  // on the outer wall (also clickable), name plaque angled toward the doorway.
  _buildExhibit(def, i) {
    const G = geo(), grp = this.group, accent = this.def.accent;
    const [x, d] = SLOTS[i], z = this.Z(d), s = Math.sign(x), face = -s;
    const ped = new THREE.Group();
    ped.position.set(x, 0, z);
    addMesh(this.arch, G.pedestal, M.marble(), x, 0, z);
    addMesh(this.arch, G.ring, M.glow(accent, 1.0), x, 1.0, z, NC);
    const turntable = new THREE.Group();
    turntable.position.y = 1.0;
    addMesh(turntable, G.disc, M.metal(0x0e1012, 0.25), 0, 0.015, 0);
    const spec = buildSpecimen(def.kind, def.opts || {}, def.kind === 'board' ? 1 : def.kind === 'pupa' ? 0.95 : 1.25);
    addLife(spec, def.kind, (m) => this.own(m));
    spec.position.y = 0.03;
    turntable.add(spec);
    ped.add(turntable);
    const tex = textTexture([{ text: def.name, size: 64, weight: 900 }, { text: def.group, size: 40, color: '#5ef0b6' }], { w: 768, h: 256, border: '#b08d57', bg: 'rgba(10,10,10,0.92)' });
    const pm = this.own(new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.18, roughness: 0.5, metalness: 0.2 }));
    pm.userData.ownTexture = tex;
    const plaque = addMesh(ped, G.plaque, pm, face * 0.47, 0.72, 0, NC);
    plaque.rotation.set(0, face * Math.PI / 2, 0);
    plaque.rotateX(-0.5);
    // Ceiling lamp housing (its disc glows; the pooled spot sits at the lens).
    const lampM = this.own(ownGlow(0xfff2d8, 3));
    const lamp = new THREE.Group();
    lamp.position.set(x + face * 1.0, HS - 0.18, z + 0.7);
    addMesh(this.arch, G.lampHouse, M.metal(0x111315, 0.5), lamp.position.x, lamp.position.y, lamp.position.z, NC);
    addMesh(lamp, G.lampDisc, lampM, 0, -0.14, 0, NC);
    grp.add(lamp);
    this.lamps.push({ mat: lampM, base: 3, flicker: Math.random() < 0.35 });
    grp.add(ped);
    this.colliders.push(box(x - 0.6, x + 0.6, z - 0.6, z + 0.6));
    const hit = addMesh(ped, G.hitbox, hitMat, 0, 1.2, 0, NC);
    spec.children.forEach((m) => { m.userData.orig = m.material; });
    const light = lamp.position.clone(); light.y -= 0.16;
    const ex = { def, ped, turntable, spec, spin: def.kind !== 'board', viewed: false, light, target: V(x, 1.25, z), hit, layer: 0, organs: null, dissectable: def.kind !== 'board', slot: i };
    hit.userData.interact = { type: 'exhibit', room: this, exhibit: ex };
    this.hits.push(hit);
    // Explanation board on the outer wall, gilt frame, brass picture light.
    const btex = boardTexture(def, accent);
    const bm = this.own(new THREE.MeshStandardMaterial({ map: btex, emissive: 0xffffff, emissiveMap: btex, emissiveIntensity: 0.32, roughness: 0.6 }));
    bm.userData.ownTexture = btex;
    const wx = s * W / 2;
    const board = addMesh(grp, G.board, bm, wx - s * 0.035, 2.08, z, NC);
    board.rotation.y = s < 0 ? Math.PI / 2 : -Math.PI / 2;
    addMesh(this.arch, G.boardFrame, M.gilt(), wx - s * 0.02, 2.08, z, NC);
    addMesh(this.arch, G.picBar, M.brass(), wx - s * 0.2, 3.02, z, NC).scale.set(1, 1, 3.2);
    addMesh(this.arch, G.picGlow, M.cove(), wx - s * 0.2, 2.995, z, NC).scale.set(1, 1, 3.4);
    const bhit = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.7, 2.5), hitMat);
    bhit.position.set(wx - s * 0.2, 2.08, z);
    bhit.userData.interact = { type: 'exhibit', room: this, exhibit: ex, board: true };
    grp.add(bhit);
    this.hits.push(bhit);
    this.exhibits.push(ex);
  }

  // Two-exhibit sections: the third side room is a reading room (bench + group comparison poster).
  _buildReadingRoom(x, d) {
    const z = this.Z(d), s = Math.sign(x), a = this.arch;
    const tex = posterTexture();
    const mat = this.own(new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.25, roughness: 0.8 }));
    mat.userData.ownTexture = tex;
    const p = addMesh(this.group, new THREE.PlaneGeometry(2.6, 1.62), mat, s * (W / 2 - 0.03), 2.1, z, NC);
    p.rotation.y = s < 0 ? Math.PI / 2 : -Math.PI / 2;
    addMesh(a, geo().boardFrame, M.gilt(), s * (W / 2 - 0.015), 2.1, z, NC).scale.set(1, 1, 1.08);
    const wood = M.wood(), steel = M.metal(0x2a2e32, 0.4);
    addMesh(a, boxG(0.5, 0.06, 1.9, 1), wood, x, 0.46, z);
    for (const sz of [-0.8, 0.8]) addMesh(a, boxG(0.44, 0.43, 0.06, 1), steel, x, 0.215, z + sz);
    this.colliders.push(box(x - 0.3, x + 0.3, z - 1.0, z + 1.0));
  }

  // Engraved plates (stippled dorsal views) in gilt frames, one per exhibit room on its near wall.
  _buildPlates() {
    const specs = this.exhibits.filter((e) => e.def.kind !== 'board' && e.spec.userData.size);
    if (!specs.length) return;
    const cw = 384, ch = 480, bw = cw - 68, bh = ch - 150;
    const tex = plateAtlas(specs.map((e) => ({ pts: stipplePoints(e.spec, bw, bh), name: e.def.name, group: e.def.group, sci: e.def.sci, num: toAr(this.index * 3 + e.slot + 1) })), { cw, ch });
    const mat = this.own(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.88, metalness: 0, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.16 }));
    mat.userData.ownTexture = tex;
    const G = geo(), a = this.arch, gold = M.gilt(), brass = M.brass(), matM = M.paint(0x14201c, 0.85, 0.0), glowM = M.cove();
    const n = specs.length;
    specs.forEach((ex, k) => {
      const [x, d] = SLOTS[ex.slot], row = ROWS[d < ROWS[1][0] ? 0 : 1];
      const zf = this.Z(row[0]), yc = 2.2, wz = zf - 0.0;
      const g = new THREE.PlaneGeometry(0.88, 1.1);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, (k + uv.getX(i)) / n);
      const pl = addMesh(a, g, mat, x, yc, wz - 0.026, NC);
      pl.rotation.y = Math.PI;
      const rot = (o) => { o.rotation.y = Math.PI / 2; return o; };
      rot(addMesh(a, G.plateMat, matM, x, yc, wz - 0.012, NC));
      for (const sx of [-1, 1]) rot(addMesh(a, G.frV, gold, x + sx * 0.57, yc, wz - 0.03, NC));
      for (const sy of [-1, 1]) rot(addMesh(a, G.frH, gold, x, yc + sy * 0.68, wz - 0.03, NC));
      rot(addMesh(a, G.picArm, brass, x, yc + 0.86, wz - 0.08, NC));
      rot(addMesh(a, G.picBar, brass, x, yc + 0.86, wz - 0.17, NC));
      rot(addMesh(a, G.picGlow, glowM, x, yc + 0.832, wz - 0.17, NC));
    });
  }

  // Ground-floor PC room (R2): desk against the outer wall, classification poster above it.
  _buildPCRoom() {
    const z = this.Z(ROWC[1]);
    buildPC(this, W / 2 - 0.62, 0, z, -Math.PI / 2, 'down');
    const tex = posterTexture();
    const mat = this.own(new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.22, roughness: 0.8 }));
    mat.userData.ownTexture = tex;
    const p = addMesh(this.group, new THREE.PlaneGeometry(2.3, 1.44), mat, W / 2 - 0.03, 2.35, z + 1.6, NC);
    p.rotation.y = -Math.PI / 2;
    addMesh(this.arch, geo().boardFrame, M.gilt(), W / 2 - 0.015, 2.35, z + 1.6, NC).scale.set(1, 0.9, 0.96);
  }
  updatePCs(n, total) { this.pcs.forEach((pc) => drawPC(pc, n, total)); }

  // The key is hidden in a specimen cabinet in one of the four side rooms (a different one in every
  // section). Nothing gives it away until every explanation has been read: then the middle drawer
  // unlocks with a click and slides out, lit from inside, the brass key lying on a velvet tray.
  _buildKey() {
    const slot = (this.index * 3 + 1) % 4, [s, row] = KEY_ROOMS[slot], [r0, r1] = ROWS[row];
    const a = this.arch, grp = this.group, x = s * (W / 2 - 0.72), z = this.Z(r1 - 0.3);
    this.keyRoomName = KEY_NAMES[slot];
    this.keyRoomPos = V(s * SXC, 0, this.Z((r0 + r1) / 2));
    this.keyPos = V(x, 0.95, z + 0.42);
    const wood = M.wood(), dark = M.paint(0x1b130d, 0.6, 0.05), brass = M.brass(), felt = M.paint(0x1d3326, 0.95, 0);
    // Carcass: plinth, body, cornice, the two fixed drawer fronts with brass pulls and label holders.
    addMesh(a, boxG(1.04, 0.08, 0.54, 1), dark, x, 0.04, z);
    addMesh(a, boxG(1.0, 0.9, 0.5, 1), wood, x, 0.53, z);
    addMesh(a, boxG(1.06, 0.05, 0.56, 1), dark, x, 1.005, z);
    for (const y of [0.25, 0.81]) {
      addMesh(a, boxG(0.9, 0.24, 0.025, 1), wood, x, y, z + 0.262);
      addMesh(a, boxG(0.16, 0.022, 0.03, 1), brass, x, y, z + 0.285, NC);
      addMesh(a, boxG(0.12, 0.05, 0.006, 1), brass, x, y + 0.075, z + 0.278, NC);
    }
    // Glass display top: pinned beetles on green felt under a brass-framed glass lid.
    addMesh(a, boxG(0.94, 0.02, 0.44, 1), felt, x, 1.04, z, NC);
    const beetle = M.paint(0x2a1408, 0.28, 0.15);
    for (let i = 0; i < 6; i++) addMesh(a, UNIT.sphere, beetle, x - 0.3 + (i % 3) * 0.3, 1.058, z - 0.09 + Math.floor(i / 3) * 0.18, NC).scale.set(0.034, 0.013, 0.05);
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) addMesh(a, boxG(0.02, 0.34, 0.02, 1), brass, x + sx * 0.47, 1.2, z + sz * 0.22, NC);
    addMesh(a, boxG(0.96, 0.02, 0.46, 1), brass, x, 1.38, z, NC);
    addMesh(grp, boxG(0.92, 0.32, 0.42, 1), M.glass(0xdff4ff, 0.1), x, 1.2, z, NC);
    this.colliders.push(box(x - 0.53, x + 0.53, z - 0.28, z + 0.28));
    // The moving middle drawer: front, pull, box, velvet tray, inner glow and the key.
    const drawer = new THREE.Group();
    drawer.position.set(x, 0.53, z);
    const dz = 0.262;
    drawer.add(part(UNIT.box, wood, 0, 0, dz, 0.9, 0.24, 0.025));
    drawer.add(part(UNIT.box, brass, 0, 0, dz + 0.023, 0.16, 0.022, 0.03));
    drawer.add(part(UNIT.box, brass, 0, 0.075, dz + 0.016, 0.12, 0.05, 0.006));
    drawer.add(part(UNIT.box, dark, 0, -0.1, 0.03, 0.86, 0.02, 0.44));
    for (const sx of [-1, 1]) drawer.add(part(UNIT.box, dark, sx * 0.43, -0.04, 0.03, 0.02, 0.13, 0.44));
    drawer.add(part(UNIT.box, M.paint(0x4a0c12, 0.95, 0), 0, -0.085, 0.05, 0.7, 0.012, 0.3));
    this.drawerGlow = this.own(new THREE.MeshBasicMaterial({ color: 0xffb860, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    const dg = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.36).rotateX(-Math.PI / 2), this.drawerGlow);
    dg.position.set(0, -0.07, 0.05);
    drawer.add(dg);
    const k = new THREE.Group(), kg = new THREE.Group();
    kg.add(part(new THREE.TorusGeometry(0.07, 0.016, 10, 28), brass, 0, 0.2, 0, 1, 1, 1));
    for (let q = 0; q < 4; q++) { const ang = q * Math.PI / 2; kg.add(part(new THREE.TorusGeometry(0.03, 0.009, 8, 18), brass, Math.cos(ang) * 0.07, 0.2 + Math.sin(ang) * 0.07, 0, 1, 1, 1)); }
    kg.add(part(UNIT.cyl, brass, 0, 0.0, 0, 0.014, 0.3, 0.014));
    kg.add(part(UNIT.cyl, brass, 0, 0.12, 0, 0.024, 0.03, 0.024));
    kg.add(part(UNIT.box, brass, 0.035, -0.11, 0, 0.06, 0.05, 0.012));
    kg.add(part(UNIT.box, brass, 0.03, -0.05, 0, 0.05, 0.025, 0.012));
    k.add(bake(kg));
    this.keyGlow = this.own(new THREE.MeshBasicMaterial({ color: 0xffc870, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    const halo = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 12), this.keyGlow);
    halo.position.y = 0.06;
    k.add(halo);
    k.scale.setScalar(0.9);
    k.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
    k.position.set(0, -0.06, 0.06);
    k.visible = false;
    drawer.add(k);
    grp.add(drawer);
    this.drawer = drawer; this.drawerZ = z; this.key = k;
    // Its hit box only joins the interactive set once the drawer opens (no hint gives it away before).
    const hit = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.4, 0.6), hitMat);
    hit.position.set(x, 0.62, z + 0.5);
    hit.userData.interact = { type: 'key', room: this };
    grp.add(hit);
    this.keyHit = hit;
  }
  revealKey() {
    if (this.keyState !== 'hidden') return;
    this.keyState = 'rising'; this.keyT = 0; this.key.visible = true;
    if (!this.hits.includes(this.keyHit)) this.hits.push(this.keyHit);
  }
  takeKey() {
    if (this.keyState !== 'shown') return false;
    this.keyState = 'taken'; this.key.visible = false; this.keyGlow.opacity = 0;
    this.anchorMat.emissive.setHex(0x20ff60); this.anchorMat.emissiveIntensity = 3;
    this.ringGlow.color.setHex(0x6bff9a);
    return true;
  }

  // CCTV: stair hall, corridor, the four side rooms and the upper floor (Professor Youssef watches).
  _buildCameras(a) {
    const Z = (d) => this.Z(d), y0 = this.first ? 3.7 : H - 1.7;
    const mounts = [
      { x: W / 2 - 0.6, y: y0, z: this.z0 - HALF - 0.36, yaw: Math.atan2(-0.45, -1), nx: 0, nz: -1, zone: { x0: -W / 2, x1: W / 2, z0: Z(ST), z1: this.z0 + 1 } },
      { x: CX - 0.55, y: UP - 0.8, z: Z(MZ) + 0.36, yaw: Math.atan2(-0.3, 1), nx: 0, nz: 1, zone: { x0: -CX, x1: CX, z0: Z(MZ), z1: Z(ST) } },
    ];
    for (const [s, row] of KEY_ROOMS) {
      const [r0, r1] = ROWS[row];
      mounts.push({ x: s * (W / 2 - 0.36), y: HS - 0.5, z: Z(r1) + 0.55, yaw: Math.atan2(-s * 0.9, 1), nx: -s, nz: 0, zone: { x0: s < 0 ? -W / 2 : SX0, x1: s < 0 ? -SX0 : W / 2, z0: Z(r1), z1: Z(r0) } });
    }
    mounts.push({ x: -(W / 2 - 0.6), y: H - 1.7, z: this.z1 + HALF + 0.36, yaw: Math.atan2(0.45, 1), nx: 0, nz: 1, zone: { x0: -W / 2, x1: W / 2, z0: this.z1, z1: Z(MZ), y0: UP - 1 } });
    this.cams = new CameraRig(this.group, a, mounts);
  }

  // Section 0: the emergency case on a stand in the vestibule. It pops open as you come in and the
  // dissection knife and the hook launcher come out of the foam into your hands.
  _buildToolCase() {
    const x = 1.9, z = this.Z(2.6), a = this.arch, grp = this.group;
    const alu = M.metal(0x9aa2a8, 0.34), black = M.paint(0x111214, 0.7, 0.1), foam = M.paint(0x232527, 0.98, 0), red = M.paint(0x8a1414, 0.5, 0.1);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) addMesh(a, boxG(0.03, 0.78, 0.03, 1), black, x + sx * 0.36, 0.39, z + sz * 0.2, NC);
    addMesh(a, boxG(0.8, 0.03, 0.5, 1), black, x, 0.78, z, NC);
    addMesh(a, boxG(0.86, 0.14, 0.52, 1), alu, x, 0.865, z);
    addMesh(a, boxG(0.87, 0.03, 0.53, 1), red, x, 0.86, z, NC);
    addMesh(a, boxG(0.8, 0.012, 0.46, 1), foam, x, 0.94, z, NC);
    const lid = new THREE.Group();
    lid.position.set(x, 0.935, z - 0.26);
    lid.add(part(UNIT.box, alu, 0, 0.04, 0.26, 0.86, 0.08, 0.52));
    lid.add(part(UNIT.box, red, 0, 0.04, 0.26, 0.87, 0.02, 0.53));
    lid.add(part(UNIT.box, foam, 0, -0.002, 0.26, 0.8, 0.012, 0.46));
    grp.add(lid);
    const props = new THREE.Group();
    props.position.set(x, 0.955, z);
    const steel = M.metal(0xcfd4d8, 0.2), wood = M.wood(), gun = M.metal(0x2c3136, 0.4);
    props.add(part(UNIT.box, steel, -0.22, 0, 0.12, 0.2, 0.006, 0.032));
    props.add(part(UNIT.box, wood, -0.22, 0, -0.03, 0.03, 0.02, 0.13));
    const barrel = part(UNIT.cyl, gun, 0.12, 0.01, 0, 0.045, 0.34, 0.045); barrel.rotation.x = Math.PI / 2;
    const claw = part(UNIT.cone, steel, 0.12, 0.01, -0.2, 0.05, 0.08, 0.05); claw.rotation.x = -Math.PI / 2;
    props.add(barrel, claw, part(UNIT.box, gun, 0.12, 0, 0.13, 0.05, 0.03, 0.1));
    grp.add(props);
    this.toolCase = { lid, props, t: 0, open: false };
    this.colliders.push(box(x - 0.45, x + 0.45, z - 0.28, z + 0.28));
  }
  openCase() { if (this.toolCase) this.toolCase.open = true; }
  emptyCase() { if (this.toolCase) this.toolCase.props.visible = false; }

  // Hook anchor: a steel cross-beam over the balustrade with a hanging ring in an electromagnetic clamp
  // (red lamp = locked until the key is taken).
  _buildAnchor() {
    const G = geo(), z = this.Z(ANCHOR.d), y = ANCHOR.y, grp = this.group;
    const steel = M.metal(0x2c3136, 0.38);
    addMesh(this.arch, boxG(CW, 0.34, 0.26, 2), steel, 0, H - 0.9, z, NC);
    addMesh(this.arch, boxG(0.06, H - 0.9 - y - 0.2, 0.06, 1), steel, 0, (H - 0.9 + y + 0.2) / 2, z, NC);
    addMesh(this.arch, G.clamp, steel, 0, y + 0.42, z, NC);
    this.anchorMat = this.own(ownGlow(0xff2020, 2.5));
    addMesh(grp, simple('clampLamp', () => new THREE.SphereGeometry(0.055, 12, 8)), this.anchorMat, 0, y + 0.42, z + 0.19, NC);
    const ring = addMesh(grp, G.ringAnchor, M.brass(), 0, y, z, NC);
    ring.rotation.y = Math.PI / 2;
    this.ringGlow = this.own(new THREE.MeshBasicMaterial({ color: 0xff5040, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
    const halo = addMesh(grp, simple('ringHalo', () => new THREE.TorusGeometry(0.3, 0.1, 8, 32)), this.ringGlow, 0, y, z, NC);
    halo.rotation.y = Math.PI / 2;
    const hit = addMesh(grp, G.anchorHit, hitMat, 0, y, z, NC);
    const room = this;
    hit.userData.anchor = {
      room, ring: V(0, y, z),
      ready: () => room.keyState === 'taken',
      // Swing path: up over the balustrade, down onto the upper floor.
      path: (from) => ({ ctrl: V(from.x * 0.3, H - 0.6, z - 0.15), end: V(0, UP, room.Z(LANDING_D)) }),
      canFire: (p) => Math.abs(p.x) < CX - 0.2 && -p.z + room.z0 > ST && -p.z + room.z0 < MZ,
    };
    this.anchors.push(hit);
  }

  openService(on) { if (this.serviceDoor) this.serviceDoor.want = on ? 1 : 0; }

  // Dissection layers: 0 = exoskeleton, 1 = translucent shell + organs, 2 = organs only.
  setLayer(ex, layer) {
    if (!ex.dissectable) layer = 0;
    if (layer > 0 && !ex.organs) {
      ex.organs = buildOrgans(ex.spec.userData.spine, ex.spec.userData.size, ORGAN_GROUP[ex.def.kind] || 'insect');
      ex.organs.position.copy(ex.spec.position);
      ex.spec.parent.add(ex.organs);
    }
    const ghost = M.glass(0x9fe8ff, 0.12);
    ex.spec.children.forEach((m) => { m.material = layer === 0 ? m.userData.orig : ghost; m.visible = m.userData.hair ? layer === 0 : layer < 2; m.castShadow = layer === 0 && !m.userData.hair; });
    if (ex.organs) ex.organs.visible = layer > 0;
    ex.layer = layer;
  }
  setXray(on) { this.exhibits.forEach((e) => { if (e.layer !== 2) this.setLayer(e, on ? 1 : 0); }); }

  // ----- state -----
  markViewed(ex) {
    if (ex.viewed) return false;
    ex.viewed = true;
    if (this.allViewed && this.quizState === 'locked') this.quizState = 'ready';
    this.drawScreen();
    return true;
  }
  get allViewed() { return this.exhibits.every((e) => e.viewed); }
  get viewedCount() { return this.exhibits.filter((e) => e.viewed).length; }
  setSolved() { this.quizState = 'solved'; this.drawScreen(); }
  resetQuiz() { if (this.quizState === 'solved') this.quizState = this.allViewed ? 'ready' : 'locked'; this.drawScreen(); }

  update(dt, t) {
    for (const e of this.exhibits) if (e.spin) e.turntable.rotation.y += dt * 0.25;
    for (const l of this.lamps) if (l.flicker) l.mat.emissiveIntensity = l.base * (Math.sin(t * 13 + this.index) > 0.93 || Math.sin(t * 2.7) > 0.985 ? 0.15 : 1);
    this._updateDoor(dt);
    this._updateSeal(dt);
    // Key reveal: the drawer unlocks and slides out, glowing; the key gleams on its velvet tray.
    if (this.keyState === 'rising') {
      this.keyT = Math.min(1, this.keyT + dt / 1.5);
      const k = easeOutCubic(this.keyT);
      this.drawer.position.z = this.drawerZ + 0.34 * k;
      this.keyGlow.opacity = 0.5 * k; this.drawerGlow.opacity = 0.8 * k;
      if (this.keyT >= 1) this.keyState = 'shown';
    } else if (this.keyState === 'shown') {
      this.keyGlow.opacity = 0.38 + 0.14 * Math.sin(t * 3.4);
      this.drawerGlow.opacity = 0.65 + 0.15 * Math.sin(t * 2.1);
    } else if (this.keyState === 'taken') this.drawerGlow.opacity = Math.max(0.18, this.drawerGlow.opacity - dt * 0.5);
    this.ringGlow.opacity = this.keyState === 'taken' ? 0.4 + 0.3 * Math.sin(t * 4) : 0.18 + 0.08 * Math.sin(t * 2);
    const tc = this.toolCase;
    if (tc?.open && tc.t < 1) { tc.t = Math.min(1, tc.t + dt / 0.6); tc.lid.rotation.x = -1.95 * easeOutCubic(tc.t); }
    updateServiceDoor(this.serviceDoor, dt);
  }

  dispose() {
    this.cams?.dispose();
    disposeTree(this.group);
    this.ownMats.forEach((m) => { if (m.userData.ownTexture) m.userData.ownTexture.dispose(); m.dispose(); });
    this.group.removeFromParent();
  }
}
Object.assign(Room.prototype, DoorMixin);

// ---------- Final hall (arena) ----------
// A 28 x 34 m great hall, 12 m high: grand stair down from the last upper floor, four fluted columns
// with hook rings, a broken skylight letting a moonbeam in, the exit door to the street at the far end.
const AW = ARENA.W, AD = ARENA.D, AH = ARENA.H;
const COLS = [[-6.5, 14], [6.5, 14], [-6.5, 26], [6.5, 26]];
class Arena {
  constructor() {
    this.index = ROOM.COUNT;
    this.arena = true;
    this.z0 = -ROOM.COUNT * D;
    this.z1 = this.z0 - AD;
    this.zc = (this.z0 + this.z1) / 2;
    this.base = UP;
    this.group = new THREE.Group();
    this.group.name = 'arena';
    this.colliders = []; this.hits = []; this.anchors = []; this.exhibits = []; this.lamps = []; this.ownMats = []; this.pcs = [];
    this.def = { title: 'القاعة الكبرى', accent: 0xff6b5a, exhibits: [] };
    this._build();
  }
  own(m) { this.ownMats.push(m); return m; }
  Z(d) { return this.z0 - d; }

  _build() {
    const a = this.arch = new THREE.Group(), Z = (d) => this.Z(d), z0 = this.z0, z1 = this.z1, grp = this.group;
    const wallM = M.damask(), stone = M.travertine();
    addMesh(a, floorG(AW, AD), M.marbleFloor(), 0, 0, this.zc, NC);
    stairs(a, z0, AW);
    // Ceiling with a broken skylight (frame + night sky + hanging shards).
    const sk = [-5, 5, 12, 22];
    addMesh(a, ceilG(AW, sk[2]), M.ceiling(), 0, AH, Z(sk[2] / 2), NC);
    addMesh(a, ceilG(AW, AD - sk[3]), M.ceiling(), 0, AH, Z((sk[3] + AD) / 2), NC);
    for (const s of [-1, 1]) addMesh(a, ceilG(AW / 2 - 5, sk[3] - sk[2]), M.ceiling(), s * (5 + (AW / 2 - 5) / 2), AH, Z((sk[2] + sk[3]) / 2), NC);
    const skyM = this.own(new THREE.MeshBasicMaterial({ color: new THREE.Color(0.05, 0.07, 0.13) }));
    addMesh(a, new THREE.PlaneGeometry(10, 10).rotateX(Math.PI / 2), skyM, 0, AH + 1.2, Z(17), NC);
    const steel = M.metal(0x1c1f22, 0.45);
    for (const x of [-5, -1.7, 1.7, 5]) addMesh(a, boxG(0.18, 0.3, 10, 2), steel, x, AH + 0.1, Z(17), NC);
    for (const d of [12, 15.3, 18.7, 22]) addMesh(a, boxG(10, 0.3, 0.18, 2), steel, 0, AH + 0.1, Z(d), NC);
    for (const s of [-1, 1]) addMesh(a, boxG(0.3, 1.4, 10.3, 2), stone, s * 5.15, AH + 0.6, Z(17), NC);
    for (const s of [-1, 1]) addMesh(a, boxG(10.3, 1.4, 0.3, 2), stone, 0, AH + 0.6, Z(s < 0 ? 11.85 : 22.15), NC);
    const shardM = M.glass(0xbfdfff, 0.22);
    for (let i = 0; i < 9; i++) {
      const g = new THREE.BufferGeometry();
      const L = 0.5 + Math.random() * 1.1, w = 0.25 + Math.random() * 0.4;
      g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, w, 0, 0, w * 0.4, -L, 0], 3));
      g.computeVertexNormals();
      const m = addMesh(a, g, shardM, -4 + Math.random() * 8, AH - 0.05, Z(12.6 + Math.random() * 8.8), NC);
      m.rotation.set(0, Math.random() * Math.PI, (Math.random() - 0.5) * 0.4);
    }
    // Walls.
    for (const s of [-1, 1]) addMesh(a, boxG(WALL, AH, AD), wallM, s * (AW / 2 + HALF), AH / 2, this.zc, NC);
    this.colliders.push(box(-AW / 2 - WALL, -AW / 2, z1, z0, { wall: true }), box(AW / 2, AW / 2 + WALL, z1, z0, { wall: true }));
    const segW = (AW - DOOR_W) / 2, segX = DOOR_W / 2 + segW / 2;
    for (const [zf, y0] of [[z0 - HALF / 2, UP], [z1 + HALF / 2, 0]]) {
      for (const s of [-1, 1]) addMesh(a, boxG(segW, AH, HALF), wallM, s * segX, AH / 2, zf, NC);
      addMesh(a, boxG(DOOR_W, AH - y0 - DOOR_H, HALF), wallM, 0, (y0 + DOOR_H + AH) / 2, zf, NC);
    }
    for (const zz of [z0, z1]) this.colliders.push(box(-AW / 2, -DOOR_W / 2, zz - HALF, zz + HALF, { wall: true }), box(DOOR_W / 2, AW / 2, zz - HALF, zz + HALF, { wall: true }));
    this._buildShutter(z0 - HALF / 2, UP);
    // Finishes: dado, crown, cove, pilasters every 4 m.
    for (const s of [-1, 1]) {
      wallRun(a, s * AW / 2, Z((ST + AD) / 2), AD - ST, -s, 0, 0, AH, { top: false });
      wallRun(a, s * AW / 2, this.zc, AD, -s, 0, 0, AH, { low: false });
      for (let d = ST + 1.5; d < AD - 1; d += 4) pilaster(a, this.colliders, s * AW / 2, -s, Z(d));
      wallRun(a, s * (DOOR_W / 2 + segW / 2), z1 + HALF, segW, 0, 1, 0, AH, { top: false });
      wallRun(a, s * (DOOR_W / 2 + segW / 2), z0 - HALF, segW, 0, -1, UP, AH, { top: false });
    }
    wallRun(a, 0, z1 + HALF, AW, 0, 1, 0, AH, { low: false });
    wallRun(a, 0, z0 - HALF, AW, 0, -1, UP, AH, { low: false });
    architrave(a, z1 + HALF, 1, 0);
    architrave(a, z0 - HALF, -1, UP);
    // Fluted columns with bronze bands holding the hook rings (facing the hall centre).
    const colG = simple('arenaCol', () => ridge(lathe([[0.66, 0], [0.62, AH * 0.5], [0.56, AH - 0.9]], { alongZ: false, segments: 40, samples: 12 }), 20, 0.035));
    const capG = simple('arenaCap', () => lathe([[0.56, 0], [0.7, 0.4], [0.85, 0.7], [0.85, 0.9]], { alongZ: false, segments: 32, samples: 8 }));
    const baseG = simple('arenaBase', () => lathe([[0.95, 0], [0.95, 0.3], [0.78, 0.42], [0.74, 0.6], [0.66, 0.66]], { alongZ: false, segments: 32, samples: 10 }));
    const bandG = simple('arenaBand', () => new THREE.CylinderGeometry(0.66, 0.66, 0.28, 32));
    for (const [x, d] of COLS) {
      const z = Z(d);
      addMesh(a, baseG, stone, x, 0, z);
      addMesh(a, colG, stone, x, 0.66, z);
      addMesh(a, capG, stone, x, AH - 0.9 + 0.66 - 0.66, z).position.y = AH - 0.9;
      addMesh(a, bandG, M.bronze(), x, 6.3, z, NC);
      this.colliders.push(box(x - 0.85, x + 0.85, z - 0.85, z + 0.85));
      const s = -Math.sign(x), rx = x + s * 0.86;
      const ring = addMesh(grp, geo().ringAnchor, M.brass(), rx, 6.5, z, NC);
      ring.rotation.y = Math.PI / 2;
      const glow = this.own(new THREE.MeshBasicMaterial({ color: 0x6bff9a, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false }));
      addMesh(grp, simple('ringHalo', () => new THREE.TorusGeometry(0.3, 0.1, 8, 32)), glow, rx, 6.5, z, NC).rotation.y = Math.PI / 2;
      addMesh(this.arch, boxG(0.5, 0.12, 0.12, 1), M.bronze(), x + s * 0.55, 6.5, z, NC);
      this.lamps.push({ glow });
      const hit = addMesh(grp, geo().anchorHit, hitMat, rx, 6.5, z, NC);
      const col = V(x, 0, z);
      hit.userData.anchor = {
        room: this, ring: V(rx, 6.5, z), ready: () => true, canFire: () => true,
        // Swing to the column: land beside it on the side facing the player.
        path: (from) => {
          const dir = V(from.x - col.x, 0, from.z - col.z);
          if (dir.lengthSq() < 0.01) dir.set(s, 0, 0);
          dir.normalize();
          const end = col.clone().addScaledVector(dir, 1.6);
          return { ctrl: V((from.x + rx) / 2, 4.6, (from.z + z) / 2), end };
        },
      };
      this.anchors.push(hit);
    }
    // Fallen ceiling debris around the skylight.
    const rock = M.rock();
    for (let i = 0; i < 18; i++) {
      const r = 0.2 + Math.random() * 0.55, m = addMesh(a, geo().rubble, rock, (Math.random() - 0.5) * 12, r * 0.5, Z(13 + Math.random() * 8));
      m.scale.set(r * 1.3, r * 0.7, r); m.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    }
    // Exit door (to the street) + green exit sign.
    const d = bronzeDoor(this, z1, 0, { exit: true });
    Object.assign(this, { leaves: d.leaves, lockMat: d.lockMat, lockLamp: d.lockLamp, doorCollider: d.collider });
    this.lockMat.emissive.setHex(0xff2020);
    this.doorT = 0; this.doorState = 'locked';
    const tex = textTexture([{ text: 'مَخرج ←', size: 90, color: '#4dff9a', weight: 900 }], { w: 512, h: 160, border: '#4dff9a', bg: 'rgba(0,20,8,0.95)' });
    const em = this.own(new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })); em.userData.ownTexture = tex;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.44), em);
    sign.position.set(0, DOOR_H + 0.27, z1 + HALF + 0.24);
    grp.add(sign);
    // Steel beam held in the roof: drops during the collapse (the teacher's death).
    const beam = new THREE.Group();
    const bm = new THREE.Group();
    const rust = M.metal(0x3a2a20, 0.6);
    bm.add(part(UNIT.box, rust, 0, 0, 0, 0.16, 0.6, 6.5), part(UNIT.box, rust, 0, 0.27, 0, 0.42, 0.06, 6.5), part(UNIT.box, rust, 0, -0.27, 0, 0.42, 0.06, 6.5));
    beam.add(bake(bm));
    beam.visible = false;
    grp.add(beam);
    this.beam = { obj: beam, t: -1 };
    // The teacher's service door (left wall, between the columns) and the hall's CCTV cameras.
    this.serviceDoor = buildServiceDoor(this, -AW / 2, Z(21.9));
    const camY = 7.6, cx = AW / 2 - 0.36;
    this.cams = new CameraRig(grp, a, [
      { x: -cx, y: camY, z: Z(4), yaw: Math.atan2(0.8, -1), nx: 1, nz: 0 },
      { x: cx, y: camY, z: Z(4), yaw: Math.atan2(-0.8, -1), nx: -1, nz: 0 },
      { x: -cx, y: camY, z: Z(AD - 4), yaw: Math.atan2(0.8, 1), nx: 1, nz: 0 },
      { x: cx, y: camY, z: Z(AD - 4), yaw: Math.atan2(-0.8, 1), nx: -1, nz: 0 },
    ]);
    grp.add(bakeStatic(a));
    this.arch = null;
  }

  // Spotlight pool for the hall: moonbeam through the skylight (shadow caster), column pools, exit, stairs.
  focusSpots(spots, alarm) {
    const Z = (d) => this.Z(d);
    const set = (s, p, t, i, ang, col, dist = 34) => { s.position.copy(p); s.target.position.copy(t); s.userData.base = s.intensity = i; s.angle = ang; s.color.setHex(col); s.distance = dist; s.penumbra = 0.6; s.decay = 2; };
    set(spots[0], V(0, AH + 1, Z(17)), V(0.6, 0, Z(17.6)), 95, 0.4, 0x9db4ff);
    COLS.forEach(([x, d], k) => set(spots[1 + k], V(x * 0.45, AH - 0.4, Z(d) + 2.6), V(x, 3.4, Z(d)), 70, 0.42, 0xffd9a8));
    set(spots[5], V(0, AH - 0.5, this.z1 + 5), V(0, 1.5, this.z1), 55, 0.45, 0xcfe0ff);
    set(spots[6], V(0, AH - 0.5, Z(1.5)), V(0, 0, Z(9)), 45, 0.75, 0xffe2b8);
    alarm.position.set(0, AH - 1, Z(17));
  }

  dropBeam(x, z) { const b = this.beam; b.obj.visible = true; b.t = 0; b.x = x; b.z = z; b.obj.position.set(x, AH - 0.3, z); b.obj.rotation.set(0, 0.5, 0); }
  get beamLanded() { return this.beam.t >= 1; }

  openService(on) { this.serviceDoor.want = on ? 1 : 0; }

  update(dt, t) {
    this._updateDoor(dt);
    this._updateSeal(dt);
    updateServiceDoor(this.serviceDoor, dt);
    for (const l of this.lamps) l.glow.opacity = 0.35 + 0.2 * Math.sin(t * 3 + l.glow.id);
    const b = this.beam;
    if (b.t >= 0 && b.t < 1) {
      b.t = Math.min(1, b.t + dt / 0.62);
      const k = b.t * b.t;
      b.obj.position.y = lerpN(AH - 0.3, 0.34, k);
      b.obj.rotation.z = 0.45 * k;
      b.obj.rotation.x = 0.12 * k;
    }
  }

  dispose() {
    this.cams.dispose();
    disposeTree(this.group);
    this.ownMats.forEach((m) => { if (m.userData.ownTexture) m.userData.ownTexture.dispose(); m.dispose(); });
    this.group.removeFromParent();
  }
}
Object.assign(Arena.prototype, DoorMixin);

const HEART = M.glow(0xff1e3c, 2.0); // shared with buildOrgans' heart + ostia

// ---------- Gallery manager ----------
const MOON_DIR = new THREE.Vector3(...ATMOS.MOON_DIR).normalize();
export class Gallery {
  constructor(engine) {
    this.engine = engine;
    this.scene = engine.scene;
    this.rooms = new Map();    // sections 0..COUNT-1 + the arena at COUNT
    this.front = null;         // approach district (in front of the entrance)
    this.exterior = null;      // escape district (behind the arena)
    this.outdoorTown = null;   // district whose lamps currently own the spotlight pool
    this.quality = null;
    this.hemi = new THREE.HemisphereLight(HEMI_IN.sky, HEMI_IN.ground, HEMI_IN.intensity);
    this.scene.add(this.hemi);
    this.spots = [];
    for (let i = 0; i < 7; i++) {
      const s = new THREE.SpotLight(0xfff0dc, 0, 18, 0.42, 0.65, 2);
      s.shadow.bias = -0.0004; s.shadow.normalBias = 0.02;
      s.shadow.camera.near = 0.3;
      s.shadow.radius = 3.5;
      s.userData = { want: null, lamp: null, k: 0, base: 0 };
      this.scene.add(s, s.target);
      this.spots.push(s);
    }
    this.alarm = new THREE.PointLight(0xff1010, 0, 22, 1.6);
    this.scene.add(this.alarm);
    // The teacher's lantern (part of the fixed rig so its appearance never recompiles shaders).
    this.lantern = new THREE.PointLight(0xffb066, 0, 7, 2);
    this.scene.add(this.lantern);
    this.moon = new THREE.DirectionalLight(0x9db4ff, 0);
    const sc = this.moon.shadow.camera;
    sc.left = -34; sc.right = 34; sc.top = 34; sc.bottom = -34; sc.near = 1; sc.far = 150;
    this.moon.shadow.bias = -0.0004; this.moon.shadow.normalBias = 0.05; this.moon.shadow.radius = 2.5;
    this.moon.shadow.camera.layers.set(0); this.moon.shadow.camera.layers.enable(2);
    this.scene.add(this.moon, this.moon.target);
    this.current = 0;
    this.assignT = 0;
    this.casters = null;      // monster segment positions while it is out (set by main each frame)
    this.debris = false;      // rock debris still moving (set by main each frame)
    this.flicker = 0;         // 0..1: lights stutter as the monster draws near (indoors)
  }

  applyQuality(q) {
    this.quality = q;
    this.spots.forEach((s, i) => {
      s.castShadow = q.shadows && i < q.shadowSpots;
      s.shadow.mapSize.set(q.shadowSize / 2, q.shadowSize / 2);
      if (s.shadow.map) { s.shadow.map.dispose(); s.shadow.map = null; }
    });
    this.moon.castShadow = q.shadows && q.moonShadow;
    this.moon.shadow.mapSize.set(q.shadowSize, q.shadowSize);
    if (this.moon.shadow.map) { this.moon.shadow.map.dispose(); this.moon.shadow.map = null; }
    this.moon.shadow.autoUpdate = !!this.outdoorTown;
  }

  room(i) { return this.rooms.get(i); }
  get arena() { return this.rooms.get(ROOM.COUNT); }

  ensure(i) {
    if (i < 0) { if (!this.front) { this.front = new Town(true); this.scene.add(this.front.group); } return this.front; }
    if (i > ROOM.COUNT) { if (!this.exterior) { this.exterior = new Town(false); this.scene.add(this.exterior.group); } return this.exterior; }
    if (!this.rooms.has(i)) { const r = i === ROOM.COUNT ? new Arena() : new Room(i); this.rooms.set(i, r); this.scene.add(r.group); }
    return this.rooms.get(i);
  }

  disposeRoom(i) { const r = this.rooms.get(i); if (r) { r.dispose(); this.rooms.delete(i); } }
  disposeFront() {
    if (!this.front) return;
    if (this.outdoorTown === this.front) this.outdoorTown = null;
    this.front.dispose(); this.front = null;
  }

  setOutdoor(town) {
    this.outdoorTown = town;
    this.hemi.color.setHex(0x3a4560); this.hemi.groundColor.setHex(0x1a1410); this.hemi.intensity = 0.32;
    this.moon.intensity = 0.55;
    this.moon.shadow.autoUpdate = true;
    this.alarm.intensity = 0;
    this.spots.forEach((s) => { s.intensity = 0; s.userData.want = null; s.userData.lamp = null; s.userData.k = 0; });
    this.assignT = 0;
  }
  setIndoor(i) {
    this.outdoorTown = null;
    this.hemi.color.setHex(HEMI_IN.sky); this.hemi.groundColor.setHex(HEMI_IN.ground); this.hemi.intensity = HEMI_IN.intensity;
    this.moon.intensity = 0;
    this.moon.shadow.autoUpdate = false;
    this.spots.forEach((s) => { s.shadow.autoUpdate = true; });
    this.focus(i);
  }

  disposeAll({ keepFront = false } = {}) {
    if (!keepFront) this.disposeFront();
    [...this.rooms.keys()].forEach((k) => this.disposeRoom(k));
    if (this.exterior) { this.exterior.dispose(); this.exterior = null; }
    this.outdoorTown = null;
  }

  // Point the spotlight pool at the current section: 3 exhibit rooms, quiz board, door, key, corridor.
  focus(i) {
    this.current = i;
    const r = this.rooms.get(i);
    this.spots.forEach((s) => { s.intensity = 0; s.userData.base = 0; s.distance = 18; s.penumbra = 0.65; s.decay = 2; });
    if (!r) return;
    if (r.arena) { r.focusSpots(this.spots, this.alarm); return; }
    const Z = (d) => r.Z(d);
    const set = (k, p, t, i, ang, col) => { const s = this.spots[k]; s.position.copy(p); s.target.position.copy(t); s.userData.base = s.intensity = i; s.angle = ang; s.color.setHex(col); };
    for (let k = 0; k < 3; k++) {
      const e = r.exhibits[k];
      if (e) set(k, e.light, e.target, 30, 0.44, 0xfff0dc);
      else set(k, V(SLOTS[k][0], HS - 0.3, Z(SLOTS[k][1])), V(SLOTS[k][0] * 1.3, 0, Z(SLOTS[k][1])), 18, 0.7, 0xffe2c0);
    }
    const tz = Z(TERMINAL[1]);
    set(3, V(TERMINAL[0], H - 0.4, tz + 2.2), V(TERMINAL[0], UP + 1.2, tz), 22, 0.4, 0xffd8a0);
    set(4, V(0, H - 0.4, r.z1 + 3.0), V(0, UP + 1.4, r.z1), 32, 0.5, 0xcfe0ff);
    this.aimKeySpot(r);
    set(6, V(0, H - 0.5, Z(Math.max(1, ST - 1.5))), V(0, 0, Z(ST + 6)), 26, 0.72, 0xffe8c8);
    this.alarm.position.set(0, H - 0.6, Z(22));
  }
  // Spot 5 follows the key: the far end of the corridor while it is hidden, the open cabinet drawer once
  // it is revealed, the anchor ring after it is taken.
  aimKeySpot(r = this.rooms.get(this.current)) {
    if (!r || r.arena) return;
    const s = this.spots[5], ks = r.keyState;
    s.distance = 18; s.penumbra = 0.65; s.decay = 2;
    if (ks === 'rising' || ks === 'shown') {
      const p = r.keyPos;
      s.position.set(p.x * 0.72, HS - 0.25, p.z + 1.3); s.target.position.copy(p);
      s.angle = 0.42; s.userData.base = 34; s.color.setHex(0xffe6b0);
    } else if (ks === 'taken') {
      s.position.set(0, H - 0.4, r.Z(KEY_D - 2.4)); s.target.position.set(0, ANCHOR.y, r.Z(ANCHOR.d));
      s.angle = 0.3; s.userData.base = 30; s.color.setHex(0xc8ffd8);
    } else {
      s.position.set(0, H - 0.4, r.Z(KEY_D - 2.4)); s.target.position.set(0, 1.0, r.Z(KEY_D));
      s.angle = 0.32; s.userData.base = 9; s.color.setHex(0xffe6b0);
    }
  }
  rig() { return this.rooms.get(this.current)?.cams || null; }

  // Outdoors: keep lamps that stay among the nearest, hand freed spots to newly-near lamps.
  _assignLamps(p) {
    const town = this.outdoorTown, N = ATMOS.LAMP_SPOTS + (town.front ? 0 : 1);
    const near = town.lampsWorld.map((l, i) => [i, (l.p.x - p.x) ** 2 + (l.p.z - p.z) ** 2]).sort((a, b) => a[1] - b[1]).slice(0, N).map((e) => e[0]);
    const want = new Set(near), free = [];
    for (let i = 0; i < N; i++) {
      const u = this.spots[i].userData;
      if (u.want !== null && want.has(u.want)) want.delete(u.want); else free.push(u);
    }
    const rest = [...want];
    free.forEach((u, j) => { u.want = rest[j] ?? null; });
  }

  _updateOutdoor(dt, t, p) {
    const town = this.outdoorTown, N = ATMOS.LAMP_SPOTS + (town.front ? 0 : 1);
    this.assignT -= dt;
    if (this.assignT <= 0) { this.assignT = 0.25; this._assignLamps(p); }
    for (let i = 0; i < N; i++) {
      const s = this.spots[i], u = s.userData;
      if (u.lamp !== u.want) {
        u.k = Math.max(0, u.k - dt * 5);
        if (u.k === 0) {
          u.lamp = u.want;
          const L = u.lamp !== null ? town.lampsWorld[u.lamp] : null;
          if (L) { s.position.copy(L.p); s.target.position.copy(L.t); }
          s.angle = 0.98; s.penumbra = 0.8; s.distance = 30; s.decay = 2; s.color.setHex(0xffc58c);
          u.moved = true;
        }
      } else if (u.lamp !== null) u.k = Math.min(1, u.k + dt * 3);
      const fl = 0.96 + 0.04 * Math.sin(t * 50 + i * 1.7) * Math.sin(t * 3.1 + i);
      s.intensity = u.lamp !== null ? ATMOS.LAMP_INTENSITY * u.k * fl : 0;
    }
    const f = this.spots[N], F = town.facadeLightWorld;
    f.position.copy(F.p); f.target.position.copy(F.t);
    f.intensity = town.collapseT >= 0 ? Math.max(0, 160 * (1 - town.collapseT / 2.5)) : 160;
    f.angle = 0.62; f.penumbra = 0.55; f.distance = 40; f.decay = 2; f.color.setHex(0xffd6a6);
    if (town.front && N + 1 < this.spots.length) {
      const e = this.spots[N + 1];
      e.position.set(0, 4.6, -2.6); e.target.position.set(0, 0, -7.5);
      e.intensity = 30; e.angle = 0.8; e.penumbra = 0.6; e.distance = 18; e.decay = 2; e.color.setHex(0xcfe0ff);
    }
    const mx = Math.round(p.x / 2) * 2, mz = Math.round(p.z / 2) * 2;
    const moonMoved = mx !== this.moon.target.position.x || mz !== this.moon.target.position.z;
    this.moon.target.position.set(mx, 0, mz);
    this.moon.position.set(mx, 0, mz).addScaledVector(MOON_DIR, 70);
    this._shadowCache(N, town, moonMoved);
  }

  // Shadow-map caching on the night street (see v4): a lamp's map is re-rendered only when it was
  // handed to another lamp or a moving caster is inside its pool; the moon's only on frustum snaps / debris.
  _shadowCache(N, town, moonMoved) {
    this._shadowFrame = (this._shadowFrame || 0) + 1;
    const f = this._shadowFrame, segs = this.casters, busy = this.debris || (town.collapseT >= 0 && town.collapseT <= 7.5);
    for (let i = 0; i < this.spots.length; i++) {
      const s = this.spots[i], sh = s.shadow, u = s.userData;
      if (!s.castShadow) { u.moved = false; continue; }
      sh.autoUpdate = false;
      let need = busy || !sh.map || u.moved || i >= N;
      if (!need && segs && s.intensity > 0 && ((f + i) & 1) === 0) {
        const r2 = (Math.tan(s.angle) * Math.max(1, s.position.y) + 3) ** 2, tx = s.target.position.x, tz = s.target.position.z;
        for (let k = 0; k < segs.length && !need; k += 2) need = (segs[k].x - tx) ** 2 + (segs[k].z - tz) ** 2 < r2;
      }
      if (need) sh.needsUpdate = true;
      u.moved = false;
    }
    const ms = this.moon.shadow;
    if (this.moon.castShadow) {
      ms.autoUpdate = false;
      if (!ms.map || moonMoved || (busy && (f & 1) === 0)) ms.needsUpdate = true;
    }
  }

  // Ground height / surface under a world position (street curbs, stairs, the upper floor).
  groundAt(x, z) {
    for (const t of [this.front, this.exterior]) if (t && t.contains(x, z)) return t.heightAt(x, z);
    if (z > 0) return 0;
    const i = Math.floor(-z / D);
    return i < ROOM.COUNT ? sectionGround(i, x, z) : arenaGround(x, z);
  }
  surfaceAt(x, z) {
    for (const t of [this.front, this.exterior]) if (t && t.contains(x, z)) return t.surfaceAt(x, z);
    const i = Math.floor(-z / D), d = -z - Math.min(i, ROOM.COUNT) * D;
    if (i > 0 && d > LAND * 0.3 && d < ST && Math.abs(x) < 1.2) return 'carpet';
    return 'tile';
  }

  colliders() {
    const out = [];
    this.rooms.forEach((r) => out.push(...r.colliders));
    if (this.exterior) out.push(...this.exterior.colliders);
    if (this.front) out.push(...this.front.colliders);
    return out;
  }
  hits() { const r = this.rooms.get(this.current); return r ? r.hits : []; }
  anchors() { const r = this.rooms.get(this.current); return r ? r.anchors : []; }
  updatePCs(n, total) { this.rooms.forEach((r) => r.updatePCs?.(n, total)); }

  // Only the current section (+ the previous one while it is torn down, + the next one once its door
  // opens) and the district you can actually see are drawn.
  _cull() {
    const c = this.current, cur = this.rooms.get(c);
    const doorOpen = !!cur && cur.doorState !== 'locked';
    this.rooms.forEach((r, i) => { r.group.visible = i === c || i === c - 1 || (i === c + 1 && doorOpen); });
    if (this.exterior) this.exterior.group.visible = c > ROOM.COUNT || (c === ROOM.COUNT && doorOpen);
    if (this.front) this.front.group.visible = c <= 0;
  }

  update(dt, t, playerPos) {
    LIFE_T.value = t;
    const beat = Math.pow(Math.max(0, Math.sin(t * 7.2)), 10) + 0.55 * Math.pow(Math.max(0, Math.sin(t * 7.2 - 0.8)), 10);
    HEART.emissiveIntensity = 1.2 + 2.2 * beat;
    this._cull();
    this.rooms.forEach((r) => r.update(dt, t));
    this.front?.update(dt, t);
    this.exterior?.update(dt, t);
    if (this.outdoorTown && playerPos) this._updateOutdoor(dt, t, playerPos);
    else if (!this.outdoorTown) {
      // Indoors: ease the key spot to its target, and let the lights stutter as the monster nears.
      const fk = this.flicker;
      this.spots.forEach((s, i) => {
        let k = 1;
        if (fk > 0.02) {
          const n = Math.sin(t * 37 + i * 3.1) * Math.sin(t * 23.7 + i * 1.3) * Math.sin(t * 5.3 + i);
          if (n > 1 - fk * 0.85) k = 0.12 + 0.3 * Math.random();
          else k = 1 - fk * 0.25 * Math.random();
        }
        const want = s.userData.base * k;
        s.intensity = i === 5 && fk <= 0.02 ? s.intensity + (want - s.intensity) * Math.min(1, dt * 2.5) : want;
      });
    }
  }
}

export const LAYOUT = { TERMINAL, SLOTS, KEY_D, ANCHOR, LANDING_D, MZ, MZF, ST, LAND, CX, ROWC, UP, AH, AD, COLS };
