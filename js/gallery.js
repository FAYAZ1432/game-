// Gallery: builds/disposes sections on demand (current + next only), the final hall (arena), the two
// night-time districts (approach + escape), collision boxes and a fixed light rig (7 pooled spotlights,
// alarm, lantern, moon, hemisphere). The light count never changes, so moving between sections, the
// arena and the street never recompiles shaders.
//
// Section layout (x across, d = distance into the section, world z = z0 - d):
//   d 0..6.4     stair hall (14 m wide): 1.2 m landing at the upper-floor level (UP), carpeted flight down
//                (section 0: flat vestibule with the street entrance instead)
//   d 6.4..32.4  the great nave (8 m, 9 m high, coffered), fluted colonnades, a bronze arthropod at the
//                crossing; dim side aisles (to x = +-7) behind the columns; a transept bay on each side
//                (d 14.6..19.6, out to x = +-13) and a dark storage alcove at the far end of each aisle
//   four hidden rooms between the aisles and the outer walls (x 7.3..13): 3 exhibit rooms (specimen +
//                explanation board + engraved plate) and a PC room; the key is in a specimen cabinet in one
//                of them. No doors, codes or locks: every entrance is disguised (velvet curtain, hinged
//                painting, sliding bookcase, folding screen) among identical decoys, in the dark, and
//                found with the flashlight and Professor Youssef's hints over the CCTV
//   d 32.4..38.4 upper floor (mezzanine) reached only with the grappling hook (anchor ring over the
//                balustrade): bronze door at z1, quiz board, a second PC
// Section 0 is the central atrium of the facility: the nave and both aisles rise to a roof at HA with a
//   moonlit skylight, two high walkways run over the colonnades past the sealed doors of the wings, long
//   banners and a suspended fossil skeleton hang in the void, and an iron gate (raised by a high lever that
//   only the right gauntlet can reach) closes it off from the vestibule.
import * as THREE from 'three';
import { ROOM, DOOR, ATMOS, ARENA, FIGHT } from './config.js';
import { ROOMS, ORGAN_GROUP } from './content.js';
import * as M from './materials.js';
import { V, UNIT, scaleUV, lathe, ridge, bake, disposeTree } from './geo.js';
import { industrialDoor, DOOR_KINDS, lockLamps } from './doors.js';
import { clueLines } from './puzzles.js';
import { buildDecay } from './decay.js';
import { buildIndustry } from './industry.js';
import { subSeed, SOCKETS } from './runplan.js';
import { STORY } from './content.js';
import { WING_NAMES } from './curriculum.js';
import { roomsOf, chapterCount, chapter, isCampaign, CHAPTERS } from './chapters.js';
import { LIFEFORM_KINDS } from './lifeforms.js';
import { buildSpecimen, buildOrgans, addLife, LIFE_T, stipplePoints } from './specimens.js';
import { textTexture, plateAtlas } from './textures.js';
import { Town } from './town.js';
import { CameraRig } from './cctv.js';
import { setZones } from './ambient.js';
import { toAr, easeOutCubic, easeInCubic, easeOutBounce, clamp } from './util.js';

const { W, MW, D, H, HG, WALL, DOOR_W, DOOR_H, UP, ST, CW, HS, MZ } = ROOM;
const HALF = WALL / 2;
const HA = ROOM.HA;                             // section 0 (central atrium): roof over the nave and the walkways
const WK = HG + 0.22;                           // atrium walkway floor (slab on the aisle ceilings)
const LAND = 1.2;                               // landing depth at the top of a stair hall
const STEPS = 22;                               // risers per flight
// Ground floor plan (x across, d = depth into the section).
const CX = CW / 2;                              // 4.0   colonnade line (nave half width)
const GX = MW / 2;                              // 7.0   aisle outer wall = stair hall / upper floor half width
const OX = W / 2;                               // 13.0  outer wall
const RX0 = GX + WALL;                          // 7.3   hidden rooms: inner face on the aisle side
const RXC = (RX0 + OX) / 2;                     // 10.15 hidden rooms / bays / alcoves centre line
const AIS = CX + 0.32;                          // aisle starts past the architrave
const COL_H = HG - 0.62;                        // column height (up to the architrave)
const DW2 = 1.9, DH2 = 2.9, DH_LOW = 2.2;       // secret doorways (the passage behind a screen is low)
const MZF = MZ + 0.5;                           // walkable mezzanine starts here (front wall + balustrade)
const KEY_D = MZ - 1.6;                         // nave end (spot target while the key is hidden)
// Hidden room k = 0..3: [side, row] -> A (front left), B (front right), C (back left), D (back right).
const ROOM_SIDES = [[-1, 0], [1, 0], [-1, 1], [1, 1]];
const FACE_N = { bF: 1, bB: -1, aF: 1 };        // dressed face of that wall: +1 = toward +d, -1 = toward -d
// The two side entrances of section 0 (the main one is the street door): doorway spans (d) in the
// vestibule's west (s = -1, loading dock) and east (s = +1, maintenance tunnel) walls, and their height.
const SIDE_GAP = { [-1]: [4.75, 6.05], [1]: [2.6, 3.9] };
const SIDE_H = 2.75;
export const ENTRANCES = {
  front: { name: 'البوابة الرئيسية', sub: 'شارع المتحف · مطاردة في الشارع', n: 1 },
  dock: { name: 'رصيف الشحن', sub: 'الجهة الغربية · مستودع التحميل', n: 2, s: -1 },
  tunnel: { name: 'نفق الصيانة', sub: 'الجهة الشرقية · تحت الأرض', n: 3, s: 1 },
};
const ANCHOR = { y: H - 1.45, d: MZ + 0.15 };   // hook ring over the balustrade
const LANDING_D = MZ + 1.6;                     // where the hook sets the player down
// Floor plans. The transept and the storage alcoves move from one corridor to the next, so the four hidden
// rooms change place and size (short / long front rooms, long / short back rooms); the entrance spots on
// the aisle walls, the colonnade, the chandeliers, benches and sconces follow. Consecutive corridors never
// share a plan (PLAN_SEQ).
const PLANS = [
  { TR: [14.6, 19.6], AL: 27.8 },
  { TR: [11.9, 16.9], AL: 26.6 },
  { TR: [17.6, 22.6], AL: 28.4 },
  { TR: [13.2, 18.2], AL: 25.4 },
];
const PLAN_SEQ = [0, 2, 1, 3, 2, 0, 3, 1, 2, 3];
// Every candidate spot gets the same dressing; exactly one per room is the real entrance:
// 'g' = the aisle wall (curtain / painting), 'bF' / 'bB' = a transept bay wall, 'aF' = the alcove wall
// (bookcase / folding screen).
// The run plan (runplan.js, seeded per playthrough) chooses each corridor's floor plan, key room, door
// mechanism and locks. Without one (tests / preview) the fixed sequence below is used.
let RUN_PLAN = null;
export function setRunPlan(plan) { RUN_PLAN = plan; }
// Decay layer density (litter, leaks): set from the quality preset by main.js (applies to sections built after).
let DECAY_Q = 1;
export function setDecayQuality(name) { DECAY_Q = name === 'low' ? 0.45 : name === 'medium' ? 0.75 : 1; }
const secPlan = (index) => RUN_PLAN?.sections?.[index] || null;
function planLayout(index) {
  const P = PLANS[secPlan(index)?.plan ?? PLAN_SEQ[index % PLAN_SEQ.length]], TR = P.TR, AL = P.AL;
  const FRONT = [ST + WALL, TR[0] - HALF], BACK = [TR[1] + HALF, AL - HALF];
  // Aisle-wall spots in a span: three in a long room, two in a medium one, one in a short one.
  const gSpots = ([a, b]) => { const L = b - a; return L >= 10.4 ? [a + L / 6, a + L / 2, a + (5 * L) / 6] : L >= 6.8 ? [a + 1.75, b - 1.75] : [(a + b) / 2]; };
  const COL_D = [];
  for (let d = TR[0] - 2.95; d >= ST + 2.0; d -= 2.95) COL_D.unshift(d);
  COL_D.push(TR[0], TR[1]);
  for (let d = TR[1] + 3.0; d <= MZ - 3.2; d += 3.0) COL_D.push(d);
  return {
    TR, AL, FRONT, BACK, SPANS: [FRONT, BACK], COL_D,
    CROSS_D: (TR[0] + TR[1]) / 2,                            // the crossing: bronze centrepiece under spot 6
    ALC_DOOR: [AL + 0.8, Math.min(AL + 3.8, MZ - 0.5)],     // alcove opening in the aisle wall (d)
    CANDS: [
      [...gSpots(FRONT).map((d) => ({ w: 'g', d })), { w: 'bF' }],
      [{ w: 'bB' }, ...gSpots(BACK).map((d) => ({ w: 'g', d })), { w: 'aF' }],
    ],
    WALL_D: { bF: TR[0], bB: TR[1], aF: AL },
  };
}
const L0 = planLayout(0);
// Themed hidden rooms: the silk on the walls, the floor and a couple of pieces of furniture differ, so no
// two rooms of a corridor (or the same place in the next corridor) look alike.
const THEMES = [
  { wall: [[46, 8, 10], [118, 30, 28]], floor: 'parquet', rug: 0x3a0e10, near: 'credenza', far: 'globe' },   // crimson study
  { wall: [[10, 34, 24], [36, 92, 64]], floor: 'marble', rug: 0x1e3328, near: 'chest', far: 'palm' },        // emerald cabinet
  { wall: [[10, 16, 40], [36, 54, 110]], floor: 'rug', rug: 0x1b2440, near: 'armchair', far: 'chest' },      // navy salon
  { wall: [[44, 30, 8], [130, 96, 36]], floor: 'parquet', rug: 0x4a3010, near: 'chest', far: 'globe' },      // ochre archive
  { wall: [[30, 10, 36], [86, 38, 98]], floor: 'rug', rug: 0x2a1430, near: 'credenza', far: 'palm' },        // plum library
  { wall: null, floor: 'marble', rug: 0x2a2a26, near: 'armchair', far: 'palm' },                            // the house green
];
const shuffleR = (arr, R) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const TERMINAL = [DOOR_W / 2 + 1.25, D - 1.1];  // quiz board on the upper floor, beside the door
const PSH = H - 1.32;                           // pilaster shaft height
const STATUES = ['scorpion', 'lobster', 'beetle', 'crab', 'spider', 'horseshoe', 'centipede', 'grasshopper', 'trilobite', 'scorpion'];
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

// ---------- Hidden-entrance dressing (curtains, paintings, bookcases, screens) ----------
// Deterministic per-section randomness: where the entrances are and how the decoys look.
function mulberry(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Monumental naturalist oil paintings, PAINT_N canvases per section in one atlas: a varnished ground,
// a moody shore and a great arthropod in the foreground, craquelure, darkened varnish, brush grain.
const PAINT_N = 8;
function drawPainting(g, ox, w, h, R) {
  g.save(); g.translate(ox, 0);
  const pal = [['#2b2416', '#4c3f22', '#8a6d3b'], ['#1c2420', '#33433a', '#7a8a62'], ['#2a1a14', '#4e2e22', '#a0643c'], ['#161c24', '#2c3a46', '#6f8496']][Math.floor(R() * 4)];
  const sky = g.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, pal[1]); sky.addColorStop(0.52, pal[2]); sky.addColorStop(0.6, pal[0]); sky.addColorStop(1, '#0b0906');
  g.fillStyle = sky; g.fillRect(0, 0, w, h);
  const ph = R() * 6;
  g.fillStyle = 'rgba(18,14,9,0.6)';
  g.beginPath(); g.moveTo(0, h);
  for (let x = 0; x <= w; x += 6) g.lineTo(x, h * (0.6 - 0.05 * Math.sin(x * 0.021 + ph) - 0.025 * Math.sin(x * 0.075 + ph * 2)));
  g.lineTo(w, h); g.fill();
  // The subject: a segmented arthropod along a gentle curve, jointed legs, long antennae.
  const n = 6 + Math.floor(R() * 6), cx = w * (0.4 + R() * 0.2), cy = h * (0.7 + R() * 0.07), L = w * (0.6 + R() * 0.22);
  const ang = -0.28 + R() * 0.56, body = '#120c07', rim = pal[2];
  g.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1) - 0.5, x = cx + Math.cos(ang) * L * u, y = cy + Math.sin(ang) * L * u + Math.sin(u * 3) * 6;
    const r = (1 - Math.abs(u) * 1.25) * w * 0.068 + 4;
    g.strokeStyle = body; g.lineWidth = Math.max(1.5, r * 0.15);
    for (const sd of [-1, 1]) { g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + sd * r * 0.7, y + r * 1.3, x + sd * r * 1.35 + u * 12, y + r * 2.2); g.stroke(); }
    g.fillStyle = body; g.beginPath(); g.ellipse(x, y, r * 1.05, r * 0.78, ang, 0, Math.PI * 2); g.fill();
    g.strokeStyle = rim; g.globalAlpha = 0.32; g.lineWidth = 2; g.beginPath(); g.ellipse(x, y - 1, r * 0.92, r * 0.58, ang, Math.PI * 1.1, Math.PI * 1.9); g.stroke(); g.globalAlpha = 1;
  }
  const hx = cx - Math.cos(ang) * L * 0.5, hy = cy - Math.sin(ang) * L * 0.5;
  g.strokeStyle = body; g.lineWidth = 2.2;
  for (const sd of [-1, 1]) { g.beginPath(); g.moveTo(hx, hy); g.quadraticCurveTo(hx - w * 0.12, hy - h * 0.1 + sd * 8, hx - w * 0.22, hy - h * 0.17 + sd * 14); g.stroke(); }
  const vg = g.createRadialGradient(w * 0.5, h * 0.42, w * 0.1, w * 0.5, h * 0.5, h * 0.75);
  vg.addColorStop(0, 'rgba(255,214,140,0.12)'); vg.addColorStop(1, 'rgba(0,0,0,0.72)');
  g.fillStyle = vg; g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(0,0,0,0.22)'; g.lineWidth = 0.7;
  for (let i = 0; i < 70; i++) { let x = R() * w, y = R() * h; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 4; k++) { x += (R() - 0.5) * 26; y += (R() - 0.5) * 26; g.lineTo(x, y); } g.stroke(); }
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${R() < 0.5 ? '255,236,200' : '0,0,0'},${0.03 + R() * 0.04})`; g.fillRect(R() * w, R() * h, 2 + R() * 5, 1); }
  g.restore();
}
function paintingAtlas(seed) {
  const R = mulberry(seed), cw = 256, ch = 384;
  return canvasTex(cw * PAINT_N, ch, (g) => { g.direction = 'ltr'; for (let i = 0; i < PAINT_N; i++) drawPainting(g, i * cw, cw, ch, R); });
}
// Fresh scrape marks (a bookcase dragged over marble), only readable under a torch.
let SCRAPE = null;
function scrapeTex() {
  if (SCRAPE) return SCRAPE;
  const R = mulberry(77);
  SCRAPE = canvasTex(512, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    for (const y0 of [34, 94]) for (let i = 0; i < 26; i++) {
      const y = y0 + (R() - 0.5) * 18;
      g.strokeStyle = `rgba(255,250,240,${0.12 + R() * 0.3})`; g.lineWidth = 0.6 + R() * 1.6;
      g.beginPath(); g.moveTo(R() * 40, y); g.lineTo(w - R() * 60, y + (R() - 0.5) * 6); g.stroke();
    }
  });
  SCRAPE.userData.shared = true;
  return SCRAPE;
}
// Pleated velvet drape (2.5 x 3.35 m, top edge at y = 0, front = +z): deeper folds toward the hem.
const curtainG = () => simple('curtain', () => {
  const g = new THREE.PlaneGeometry(2.5, 3.35, 60, 8).translate(0, -3.35 / 2, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), k = 0.6 + 0.4 * (-y / 3.35);
    p.setZ(i, (0.055 * Math.sin(x * 15.1) + 0.02 * Math.sin(x * 37 + 1.3)) * k);
  }
  g.computeVertexNormals();
  return g;
});
// Shrouded statue: a dust sheet over a figure (lathe with cloth folds).
const sheetG = () => simple('sheet', () => ridge(lathe([[0.56, 0], [0.52, 0.12], [0.47, 0.6], [0.43, 1.25], [0.38, 1.62], [0.29, 1.9], [0.16, 2.08], [0, 2.14]], { alongZ: false, segments: 36, samples: 18 }), 9, 0.035));
// Fluted travertine column: moulded base, ridged shaft with entasis, echinus capital.
const colBaseG = () => simple('colBase', () => lathe([[0.42, 0], [0.42, 0.09], [0.37, 0.15], [0.39, 0.22], [0.32, 0.32], [0, 0.32]], { alongZ: false, segments: 32, samples: 10 }));
const colShaftG = () => simple('colShaft', () => ridge(lathe([[0.3, 0], [0.295, (COL_H - 0.98) * 0.4], [0.268, COL_H - 0.98], [0, COL_H - 0.98]], { alongZ: false, segments: 40, samples: 16 }), 18, 0.02));
const colCapG = () => simple('colCap', () => lathe([[0.29, 0], [0.31, 0.06], [0.27, 0.1], [0.29, 0.16], [0.4, 0.36], [0, 0.36]], { alongZ: false, segments: 32, samples: 10 }));
// Bookcase (2.1 x 2.95 x 0.42, front = local +z, back on z = 0): walnut carcass, five shelves of books
// in five bindings; a random arrangement per case so no two are alike.
const BOOK_COLS = [0x4a1410, 0x1d3a2a, 0x1a2440, 0x6a5232, 0x151210];
function bookcase(R) {
  const g = new THREE.Group(), wood = M.wood(), dark = M.paint(0x1b130d, 0.6, 0.05), mats = BOOK_COLS.map((c) => M.paint(c, 0.72, 0.04));
  const W2 = 2.1, Hb = 2.95, Db = 0.42;
  g.add(part(UNIT.box, dark, 0, Hb / 2, 0.02, W2, Hb, 0.04));
  for (const sx of [-1, 1]) g.add(part(UNIT.box, wood, sx * (W2 / 2 - 0.03), Hb / 2, Db / 2, 0.06, Hb, Db));
  g.add(part(UNIT.box, wood, 0, Hb - 0.04, Db / 2 + 0.01, W2 + 0.06, 0.08, Db + 0.04));
  g.add(part(UNIT.box, wood, 0, Hb + 0.03, Db / 2 + 0.03, W2 + 0.14, 0.06, Db + 0.08));
  g.add(part(UNIT.box, dark, 0, 0.06, Db / 2, W2, 0.12, Db));
  const shelves = [0.12, 0.66, 1.2, 1.74, 2.28];
  for (const y of shelves) {
    g.add(part(UNIT.box, wood, 0, y + 0.015, Db / 2, W2 - 0.12, 0.03, Db - 0.02));
    let x = -W2 / 2 + 0.08;
    while (x < W2 / 2 - 0.12) {
      if (R() < 0.06) { x += 0.08 + R() * 0.12; continue; }
      const bw = 0.03 + R() * 0.045, bh = 0.24 + R() * 0.2, bd = 0.22 + R() * 0.1;
      const b = part(UNIT.box, mats[Math.floor(R() * mats.length)], x + bw / 2, y + 0.03 + bh / 2, 0.04 + bd / 2, bw, bh, bd);
      if (R() < 0.05) { b.rotation.z = 0.25; b.position.y -= 0.02; }
      g.add(b);
      x += bw + 0.002;
    }
  }
  return g;
}
// Three-panel folding screen (2.4 m tall, front = local +z): lacquered frames, dark green velvet.
function foldingScreen() {
  const g = new THREE.Group(), lac = M.paint(0x24170e, 0.42, 0.08), cloth = M.velvet(0x1c2a22), brass = M.brass();
  const pw = 0.82, ph = 2.35;
  [-1, 0, 1].forEach((i) => {
    const p = new THREE.Group();
    p.position.set(i * pw * 0.93, 0, i === 0 ? 0.12 : -0.08);
    p.rotation.y = i * 0.42;
    p.add(part(UNIT.box, lac, 0, ph / 2 + 0.05, 0, pw, ph, 0.035));
    p.add(part(UNIT.box, cloth, 0, ph / 2 + 0.12, 0.02, pw - 0.12, ph - 0.3, 0.01));
    for (const sy of [0.5, ph - 0.25]) p.add(part(UNIT.box, brass, 0, sy, 0.026, pw - 0.1, 0.012, 0.006));
    for (const sx of [-1, 1]) p.add(part(UNIT.box, lac, sx * (pw / 2 - 0.03), 0.04, 0, 0.06, 0.08, 0.06));
    g.add(p);
  });
  return g;
}

// ---------- Atrium dressing (section 0): banner and plaque atlases ----------
// Plane whose UVs pick one cell of an atlas (cols x rows, row 0 at the top of the canvas).
function atlasPlane(w, h, col, cols, row, rows) {
  const g = new THREE.PlaneGeometry(w, h), uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (col + uv.getX(i)) / cols, (rows - 1 - row + uv.getY(i)) / rows);
  return g;
}
// Gold emblem of an arthropod group, drawn with a few strokes (centre cx, cy, size s).
function emblem(g, kind, cx, cy, s) {
  g.save();
  g.translate(cx, cy);
  g.strokeStyle = '#d9b25e'; g.fillStyle = '#d9b25e'; g.lineWidth = s * 0.045; g.lineCap = 'round';
  const ell = (x, y, rx, ry, rot = 0) => { g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); g.fill(); };
  const line = (pts) => { g.beginPath(); g.moveTo(pts[0] * s, pts[1] * s); for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i] * s, pts[i + 1] * s); g.stroke(); };
  if (kind === 'scorpion') {
    ell(0, s * 0.12, s * 0.16, s * 0.3);
    ell(0, -s * 0.22, s * 0.13, s * 0.1);
    for (const e of [-1, 1]) {
      line([e * 0.1, -0.3, e * 0.3, -0.5, e * 0.36, -0.62]);
      ell(e * s * 0.38, -s * 0.68, s * 0.08, s * 0.05, e * 0.6);
      for (let k = 0; k < 4; k++) line([e * 0.12, -0.05 + k * 0.1, e * 0.34, 0.0 + k * 0.12, e * 0.44, 0.1 + k * 0.13]);
    }
    g.beginPath(); g.moveTo(0, s * 0.4); g.quadraticCurveTo(s * 0.1, s * 0.75, s * 0.32, s * 0.62); g.quadraticCurveTo(s * 0.44, s * 0.5, s * 0.3, s * 0.4); g.stroke();
  } else if (kind === 'beetle') {
    ell(0, s * 0.1, s * 0.22, s * 0.34);
    ell(0, -s * 0.3, s * 0.12, s * 0.09);
    g.strokeStyle = '#3a0a10'; line([0, -0.2, 0, 0.44]); g.strokeStyle = '#d9b25e';
    for (const e of [-1, 1]) {
      line([e * 0.08, -0.38, e * 0.2, -0.56, e * 0.26, -0.62]);
      for (let k = 0; k < 3; k++) line([e * 0.18, -0.08 + k * 0.16, e * 0.36, -0.12 + k * 0.2, e * 0.42, k * 0.24]);
    }
  } else if (kind === 'spider') {
    ell(0, -s * 0.12, s * 0.14, s * 0.13);
    ell(0, s * 0.22, s * 0.2, s * 0.24);
    for (const e of [-1, 1]) for (let k = 0; k < 4; k++) {
      const a0 = -0.3 + k * 0.2;
      line([e * 0.1, -0.14 + k * 0.05, e * 0.34, a0 - 0.25, e * 0.52, a0 + 0.1]);
    }
  } else if (kind === 'crab') {
    ell(0, 0, s * 0.34, s * 0.22);
    for (const e of [-1, 1]) {
      line([e * 0.26, -0.12, e * 0.44, -0.36]);
      ell(e * s * 0.48, -s * 0.44, s * 0.11, s * 0.07, e * 0.7);
      line([e * 0.06, -0.2, e * 0.08, -0.32]);
      for (let k = 0; k < 4; k++) line([e * 0.28, -0.02 + k * 0.07, e * 0.46, 0.08 + k * 0.1, e * 0.5, 0.2 + k * 0.1]);
    }
  } else if (kind === 'centipede') {
    for (let k = 0; k < 11; k++) {
      const y = -0.55 + k * 0.1, x = Math.sin(k * 0.7) * 0.12;
      ell(x * s, y * s, s * 0.075, s * 0.045);
      for (const e of [-1, 1]) line([x + e * 0.06, y, x + e * 0.2, y + 0.04]);
    }
    for (const e of [-1, 1]) line([e * 0.03, -0.6, e * 0.14, -0.74]);
  } else {
    ell(0, 0, s * 0.3, s * 0.42);
    g.strokeStyle = '#3a0a10';
    line([-0.1, -0.3, -0.1, 0.4]); line([0.1, -0.3, 0.1, 0.4]);
    for (let k = 0; k < 7; k++) line([-0.28, -0.12 + k * 0.08, 0.28, -0.12 + k * 0.08]);
    g.beginPath(); g.arc(0, -s * 0.18, s * 0.27, Math.PI * 1.08, Math.PI * 1.92); g.stroke();
  }
  g.restore();
}
// Six cloth banners side by side: the group name, an emblem, one line about it, a fringe.
const BANNERS = [
  ['المفصليات', 'أكبر شعبة في المملكة الحيوانية', 'scorpion', '#3d0b10'],
  ['الحشرات', 'ثلاثة أزواج من الأرجل', 'beetle', '#0f2a24'],
  ['العنكبيات', 'أربعة أزواج من الأرجل', 'spider', '#3d0b10'],
  ['القشريات', 'زوجان من قرون الاستشعار', 'crab', '#0f2a24'],
  ['عديدات الأرجل', 'حلقات كثيرة وأرجل كثيرة', 'centipede', '#3d0b10'],
  ['ثلاثيات الفصوص', 'مفصليات بائدة من البحار القديمة', 'trilobite', '#0f2a24'],
];
function bannerAtlas() {
  const BW = 256, BH = 1024;
  return canvasTex(BW * BANNERS.length, BH, (g) => {
    BANNERS.forEach(([title, sub, kind, bg], i) => {
      const x0 = i * BW;
      const grd = g.createLinearGradient(x0, 0, x0 + BW, 0);
      grd.addColorStop(0, '#000000'); grd.addColorStop(0.12, bg); grd.addColorStop(0.88, bg); grd.addColorStop(1, '#000000');
      g.fillStyle = grd; g.fillRect(x0, 0, BW, BH);
      g.strokeStyle = '#b8914a'; g.lineWidth = 6; g.strokeRect(x0 + 14, 14, BW - 28, BH - 90);
      g.lineWidth = 2; g.strokeRect(x0 + 24, 24, BW - 48, BH - 110);
      g.fillStyle = '#e9d9b0'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = '900 46px Cairo, Tahoma, sans-serif';
      g.fillText(title, x0 + BW / 2, 110, BW - 60);
      g.fillStyle = '#b8914a'; g.fillRect(x0 + 60, 160, BW - 120, 3);
      emblem(g, kind, x0 + BW / 2, 470, 190);
      g.fillStyle = '#d8c79c'; g.font = '700 22px Cairo, Tahoma, sans-serif';
      const words = sub.split(' '), half = Math.ceil(words.length / 2);
      g.fillText(words.slice(0, half).join(' '), x0 + BW / 2, 790, BW - 50);
      g.fillText(words.slice(half).join(' '), x0 + BW / 2, 828, BW - 50);
      // Fringe: gold tassels along the bottom edge.
      g.fillStyle = '#b8914a';
      for (let k = 0; k < 9; k++) {
        const tx = x0 + 22 + k * ((BW - 44) / 8);
        g.beginPath(); g.moveTo(tx - 10, BH - 76); g.lineTo(tx + 10, BH - 76); g.lineTo(tx, BH - 20); g.closePath(); g.fill();
      }
    });
  });
}
// Bronze plaques (one per row): the sealed wings and the two big signs of the atrium.
// The six sealed wing doors carry the Biology 1 chapters (curriculum.js); the corridors are the arthropods.
// The six wing plaques name the other chapters' wings (reached by the freight lift from the hub).
const PLAQUES = [
  ...CHAPTERS.filter((c) => !c.campaign).slice(0, 6).map((c) => `الفصل ${toAr(c.id)} · ${c.wing}`),
  'القاعة المركزية · المنشأة الحيوية', 'إلى الأجنحة: الباب في الطابق العلوي، والمصعد للأجنحة الأخرى',
];
function plaqueAtlas() {
  const PW = 1024, PH = 192;
  return canvasTex(PW, PH * PLAQUES.length, (g) => {
    PLAQUES.forEach((text, i) => {
      const y0 = i * PH;
      const grd = g.createLinearGradient(0, y0, 0, y0 + PH);
      grd.addColorStop(0, '#3b2a17'); grd.addColorStop(0.5, '#24180c'); grd.addColorStop(1, '#3b2a17');
      g.fillStyle = grd; g.fillRect(0, y0, PW, PH);
      g.strokeStyle = '#c9a25a'; g.lineWidth = 8; g.strokeRect(10, y0 + 10, PW - 20, PH - 20);
      g.fillStyle = '#efe0bb'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = `900 ${i >= 6 ? 66 : 74}px Cairo, Tahoma, sans-serif`;
      g.fillText(text, PW / 2, y0 + PH / 2 + 4, PW - 80);
    });
  });
}
// Moonlit skylight glass: dark blue panes, a brighter haze where the moon is, iron mullions, a few dirty
// and cracked panes.
function skylightTex() {
  return canvasTex(512, 1024, (g, w, h) => {
    const grd = g.createRadialGradient(w * 0.62, h * 0.38, 20, w * 0.62, h * 0.38, h * 0.7);
    grd.addColorStop(0, '#9fb6d8'); grd.addColorStop(0.25, '#3c5476'); grd.addColorStop(1, '#0b1422');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
    const R = mulberry(77);
    for (let i = 0; i < 26; i++) { g.fillStyle = `rgba(10,14,20,${0.15 + R() * 0.35})`; g.fillRect(Math.floor(R() * 4) * (w / 4), Math.floor(R() * 10) * (h / 10), w / 4, h / 10); }
    g.strokeStyle = '#0a0c0f'; g.lineWidth = 14;
    for (let k = 0; k <= 4; k++) { g.beginPath(); g.moveTo((k * w) / 4, 0); g.lineTo((k * w) / 4, h); g.stroke(); }
    for (let k = 0; k <= 10; k++) { g.beginPath(); g.moveTo(0, (k * h) / 10); g.lineTo(w, (k * h) / 10); g.stroke(); }
    g.strokeStyle = 'rgba(220,235,255,0.35)'; g.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      let x = R() * w, y = R() * h;
      g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 5; k++) { x += (R() - 0.5) * 60; y += (R() - 0.5) * 60; g.lineTo(x, y); }
      g.stroke();
    }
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
// normal, y0: floor, y1: ceiling. low = wainscot + chair rail + skirting; top = crown + gilt lip (+ LED cove
// and the additive ceiling wash unless cove = false: the dim aisles and the dark stores have no lighting).
function wallRun(a, cx, cz, L, nx, nz, y0, y1, { low = true, top = true, wash = true, cove = true } = {}) {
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
    if (cove) put(TRIM.cove(L), M.cove(), 0.1, y1 - 0.285);
    if (cove && wash) put(TRIM.wash(L), M.coveWash(), 0.75, y1 - 0.012, { cast: false, receive: false });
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
  // Poses the door leaves for open fraction k (industrial doors animate their own mechanism).
  _poseDoor(k) {
    if (this.doorAnim) this.doorAnim(k);
    else this.leaves.forEach((l) => { l.position.x = l.userData.base + Math.sign(l.userData.base) * k * (DOOR_W / 2 + 0.05); });
  },
  closeDoorInstant() {
    this.doorState = 'locked'; this.doorT = 0; this.lockMat.emissive.setHex(0xff2020);
    this._poseDoor(0);
    if (!this.colliders.includes(this.doorCollider)) this.colliders.push(this.doorCollider);
  },
  slamDoor() { this.doorState = 'slam'; this.slamT = 0; },
  _updateDoor(dt) {
    if (this.doorState === 'opening') {
      this.doorT = Math.min(1, this.doorT + dt / (this.doorFast ? 0.55 : DOOR.OPEN_TIME));
      this._poseDoor(this.doorAnim ? this.doorT : easeOutCubic(this.doorT));
      if (this.doorT > DOOR.PASS_AT) { const i = this.colliders.indexOf(this.doorCollider); if (i >= 0) this.colliders.splice(i, 1); }
      if (this.doorT >= 1) { this.doorState = 'open'; this.lockMat.emissive.setHex(0x20ff60); }
    } else if (this.doorState === 'slam') {
      this.slamT = Math.min(1, this.slamT + dt / DOOR.SEAL_TIME);
      this._poseDoor(1 - easeInCubic(this.slamT));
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
  owner.colliders.push(box(x - hx, x + hx, z - hz, z + hz, { top: y + 0.78 }));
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

// ---------- Themed furniture for the hidden rooms ----------
// Each builder dresses the stretch [u, v] (depth d) of a hidden room's outer wall on side s, clear of the
// explanation board, plate, PC and cabinet. Shared geometry + shared materials; baked with the room.
// Low pieces get a collider `top`, so the player can jump onto them and the monster climbs over them.
const PROPS = {
  // Low credenza with specimen jars (pale preserved animals in glass) along the wall.
  credenza(room, a, s, u, v) {
    const L = Math.min(1.8, v - u), d = (u + v) / 2, x = s * (OX - 0.26), z = room.Z(d);
    const wood = M.wood(), dark = M.paint(0x1b130d, 0.6, 0.05), brass = M.brass(), glassM = M.glass(0xe6f4ea, 0.2), flesh = M.paint(0xcbb48a, 0.65, 0);
    addMesh(a, boxG(0.46, 0.08, L, 1), dark, x, 0.04, z);
    addMesh(a, boxG(0.44, 0.74, L - 0.04, 1), wood, x, 0.45, z);
    addMesh(a, boxG(0.5, 0.04, L + 0.04, 1), dark, x, 0.84, z, NC);
    const n = Math.max(2, Math.floor(L / 0.45));
    for (let i = 0; i < n; i++) {
      const zz = z + (i - (n - 1) / 2) * (L / n), r = 0.07 + ((i * 37) % 5) * 0.008, hgt = 0.22 + ((i * 53) % 4) * 0.03;
      addMesh(a, boxG(0.012, 0.6, L / n - 0.06, 1), dark, x - s * 0.226, 0.45, zz, NC);
      addMesh(a, boxG(0.03, 0.12, 0.02, 1), brass, x - s * 0.24, 0.55, zz, NC);
      addMesh(a, UNIT.cyl, glassM, x, 0.86 + hgt / 2, zz, NC).scale.set(r, hgt, r);
      addMesh(a, UNIT.cyl, brass, x, 0.872 + hgt, zz, NC).scale.set(r * 0.95, 0.024, r * 0.95);
      addMesh(a, UNIT.sphere, flesh, x, 0.86 + hgt * 0.45, zz, NC).scale.set(r * 0.55, hgt * 0.3, r * 0.6);
    }
    room.colliders.push(room.bx(s * (OX - 0.5), s * OX, d - L / 2, d + L / 2, { top: 0.86 }));
  },
  // Map chest: wide shallow drawers in walnut with brass pulls.
  chest(room, a, s, u, v) {
    const L = Math.min(1.3, v - u), d = (u + v) / 2, x = s * (OX - 0.32), z = room.Z(d);
    const wood = M.wood(), dark = M.paint(0x1b130d, 0.6, 0.05), brass = M.brass();
    addMesh(a, boxG(0.6, 0.94, L, 1), wood, x, 0.47, z);
    addMesh(a, boxG(0.64, 0.04, L + 0.04, 1), dark, x, 0.96, z, NC);
    for (let r = 0; r < 4; r++) {
      const y = 0.16 + r * 0.21;
      addMesh(a, boxG(0.012, 0.17, L - 0.08, 1), dark, x - s * 0.3, y, z, NC);
      for (const e of [-1, 1]) addMesh(a, boxG(0.03, 0.03, 0.1, 1), brass, x - s * 0.315, y, z + e * L * 0.28, NC);
    }
    room.colliders.push(room.bx(s * (OX - 0.64), s * OX, d - L / 2, d + L / 2, { top: 0.98 }));
  },
  // Leather armchair turned toward the room.
  armchair(room, a, s, u, v) {
    const d = (u + v) / 2, x = s * (OX - 0.62), z = room.Z(d), leather = M.paint(0x3a1a10, 0.5, 0.05), wood = M.wood();
    addMesh(a, boxG(0.72, 0.16, 0.74, 1), leather, x, 0.38, z);
    addMesh(a, boxG(0.16, 0.72, 0.74, 1), leather, x + s * 0.3, 0.76, z);
    for (const e of [-1, 1]) addMesh(a, boxG(0.72, 0.26, 0.12, 1), leather, x, 0.55, z + e * 0.37);
    for (const ex of [-1, 1]) for (const ez of [-1, 1]) addMesh(a, boxG(0.05, 0.3, 0.05, 1), wood, x + ex * 0.3, 0.15, z + ez * 0.32, NC);
    room.colliders.push(room.bx(s * (OX - 1.0), s * (OX - 0.24), d - 0.44, d + 0.44, { top: 0.5 }));
  },
  // Library globe on a turned stand.
  globe(room, a, s, u, v) {
    const d = (u + v) / 2, x = s * (OX - 0.55), z = room.Z(d), wood = M.wood(), brass = M.brass();
    addMesh(a, UNIT.cyl, wood, x, 0.45, z).scale.set(0.035, 0.9, 0.035);
    for (let k = 0; k < 3; k++) { const ang = k * 2.094, leg = addMesh(a, boxG(0.42, 0.04, 0.05, 1), wood, x + Math.cos(ang) * 0.17, 0.03, z + Math.sin(ang) * 0.17); leg.rotation.y = -ang; }
    addMesh(a, UNIT.sphere, M.paint(0x8a7a4e, 0.55, 0.05), x, 1.05, z).scale.setScalar(0.3);
    addMesh(a, simple('globeRing', () => new THREE.TorusGeometry(0.34, 0.012, 6, 40)), brass, x, 1.05, z, NC).rotation.set(0.4, 0, 0);
    room.colliders.push(room.bx(s * (OX - 0.85), s * (OX - 0.25), d - 0.3, d + 0.3, { top: 1.36 }));
  },
  // Potted palm: terracotta pot, slim trunk, arching fronds.
  palm(room, a, s, u, v) {
    const d = (u + v) / 2, x = s * (OX - 0.5), z = room.Z(d);
    addMesh(a, simple('potG', () => lathe([[0.16, 0], [0.2, 0.05], [0.24, 0.42], [0.26, 0.46], [0, 0.46]], { alongZ: false, segments: 20, samples: 8 })), M.paint(0x8a4a2a, 0.8, 0), x, 0, z);
    addMesh(a, UNIT.cyl, M.paint(0x3a2a1a, 0.9, 0), x, 0.85, z, NC).scale.set(0.035, 0.8, 0.035);
    const fg = simple('palmFrond', () => {
      const g = new THREE.PlaneGeometry(0.28, 1.05, 1, 4).translate(0, 0.52, 0), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setZ(i, -0.25 * (y / 1.05) ** 2); }
      g.computeVertexNormals();
      return g;
    });
    for (let k = 0; k < 7; k++) addMesh(a, fg, M.frond(), x, 1.22, z, NC).rotation.set(-0.9 - (k % 2) * 0.25, k * 0.9 + 0.3, 0, 'YXZ');
    room.colliders.push(room.bx(s * (OX - 0.78), s * (OX - 0.22), d - 0.28, d + 0.28));
  },
};

// ---------- Section ----------
class Room {
  constructor(index) {
    this.index = index;
    this.def = roomsOf()[index];
    this.chapter = chapter();
    this.z0 = -index * D;
    this.z1 = -(index + 1) * D;
    this.zc = (this.z0 + this.z1) / 2;
    this.first = index === 0;
    this.last = index === chapterCount() - 1;
    this.chapterEnd = this.last && !isCampaign();   // its door leads to the freight lift (end of the chapter)
    this.base = this.first ? 0 : UP;      // level of the near doorway / landing
    this.group = new THREE.Group();
    this.group.name = 'section' + index;
    this.colliders = [];
    this.hits = [];
    this.anchors = [];
    this.levers = [];                    // right-hand levers (section 0: the atrium gate)
    this.exhibits = [];
    this.lamps = [];
    this.pcs = [];
    this.ownMats = [];
    this.hidden = [];                    // the four hidden rooms { k, s, row, name, box, centre, found, secret }
    this.secrets = [];                   // their real entrances
    this.zones = [];                     // ambient occlusion volumes (dark aisles, bays, alcoves)
    this.keyState = 'hidden';            // hidden | rising | shown | taken
    this.keyT = 0;
    this.keyGlint = 0;                   // 0..1: the torch on the open drawer (set by main every frame)
    this.cabinets = [];                  // specimen cabinets (the real one + identical locked decoys)
    const sp = secPlan(index);
    this.rng = mulberry(sp?.roomSeed ?? index * 7919 + 31);
    this.L = planLayout(index);          // this corridor's floor plan
    // Door + locks of this run: puzzles (in order), clues and items found here, the winch lever.
    this.doorKind = sp?.doorKind || null;
    this.locks = sp?.locks || [];
    this.lockDone = this.locks.map(() => false);
    this.foundClues = new Set();
    this.items = new Set();
    this.lockHintT = 0; this.lockHintLvl = 0;
    this._build();
  }

  own(m) { this.ownMats.push(m); return m; }
  Z(d) { return this.z0 - d; }
  // Collider from section coordinates (any order).
  bx(x0, x1, d0, d1, extra = {}) { return box(Math.min(x0, x1), Math.max(x0, x1), this.Z(Math.max(d0, d1)), this.Z(Math.min(d0, d1)), extra); }

  _build() {
    const grp = this.group, Z = (d) => this.Z(d), z0 = this.z0, z1 = this.z1;
    const a = this.arch = new THREE.Group();
    const wallM = M.damask(), stone = M.travertine();
    const { TR, AL, FRONT, BACK, CROSS_D } = this.L;
    this._plan();
    // ---- floors, ceilings ----
    addMesh(a, floorG(MW, ST), M.marbleFloor(), 0, 0, Z(ST / 2), NC);
    addMesh(a, floorG(W, MZ - ST), M.marbleFloor(), 0, 0, Z((ST + MZ) / 2), NC);
    addMesh(a, floorG(MW, D - MZ), M.marbleFloor(), 0, UP, Z((MZ + D) / 2), NC);
    addMesh(a, ceilG(MW, ST), M.ceiling(), 0, H, Z(ST / 2), NC);
    if (!this.first) addMesh(a, ceilG(CW, MZ - ST), M.ceiling(), 0, H, Z((ST + MZ) / 2), NC);
    addMesh(a, ceilG(MW, D - MZ), M.ceiling(), 0, H, Z((MZ + D) / 2), NC);
    const aw = GX - AIS;
    for (const s of [-1, 1]) {
      addMesh(a, ceilG(aw, MZ - ST, 3), M.ceiling(), s * (AIS + aw / 2), HG, Z((ST + MZ) / 2), NC);
      addMesh(a, ceilG(OX - GX, TR[1] - TR[0] - WALL, 3), M.ceiling(), s * (GX + OX) / 2, HG, Z(CROSS_D), NC);
      for (const [r0, r1] of [FRONT, BACK, [AL + HALF, MZ]]) addMesh(a, ceilG(OX - RX0, r1 - r0, 3), M.ceiling(), s * (RX0 + OX) / 2, HS, Z((r0 + r1) / 2), NC);
    }
    if (!this.first) stairs(a, z0, MW);
    // ---- stair hall + upper floor side walls; near / far walls with their doorways ----
    for (const s of [-1, 1]) for (const [d0, d1] of [[0, ST], [MZ, D]]) {
      if (this.first && d0 === 0) {
        // Section 0: the vestibule's side walls have the doorways of the two other entrances (dock / tunnel).
        const [g0, g1] = SIDE_GAP[s];
        for (const [p0, p1] of [[d0, g0], [g1, d1]]) {
          addMesh(a, boxG(WALL, H, p1 - p0), wallM, s * (GX + HALF), H / 2, Z((p0 + p1) / 2), NC);
          this.colliders.push(this.bx(s * GX, s * (GX + WALL), p0, p1, { wall: true }));
        }
        addMesh(a, boxG(WALL, H - SIDE_H, g1 - g0), wallM, s * (GX + HALF), (H + SIDE_H) / 2, Z((g0 + g1) / 2), NC);
        continue;
      }
      addMesh(a, boxG(WALL, H, d1 - d0), wallM, s * (GX + HALF), H / 2, Z((d0 + d1) / 2), NC);
      this.colliders.push(this.bx(s * GX, s * (GX + WALL), d0, d1, { wall: true }));
    }
    const segW = (MW - DOOR_W) / 2, segX = DOOR_W / 2 + segW / 2;
    for (const [zf, y0] of [[z0 - HALF / 2, this.base], [z1 + HALF / 2, UP]]) {
      for (const s of [-1, 1]) addMesh(a, boxG(segW, H, HALF), wallM, s * segX, H / 2, zf, NC);
      addMesh(a, boxG(DOOR_W, H - y0 - DOOR_H, HALF), wallM, 0, (y0 + DOOR_H + H) / 2, zf, NC);
    }
    this.colliders.push(box(-GX, -DOOR_W / 2, z0 - HALF, z0 + HALF, { wall: true }), box(DOOR_W / 2, GX, z0 - HALF, z0 + HALF, { wall: true }));
    this.colliders.push(box(-GX, -DOOR_W / 2, z1 - HALF, z1 + HALF, { wall: true }), box(DOOR_W / 2, GX, z1 - HALF, z1 + HALF, { wall: true }));
    this._buildShutter(z0 - HALF / 2, this.base);
    // ---- ground floor: walls with the secret doorways cut, colonnades, clerestory ----
    this._groundFloor(a);
    // ---- upper floor: stone front wall over the nave, walls beside it, balustrade ----
    addMesh(a, boxG(CW, UP, WALL, 2), stone, 0, UP / 2, Z(MZ + HALF), NC);
    const mw = OX + WALL - CX;
    for (const s of [-1, 1]) addMesh(a, boxG(mw, H, WALL), wallM, s * (CX + mw / 2), H / 2, Z(MZ + HALF), NC);
    this.colliders.push(box(-OX - WALL, OX + WALL, Z(MZF), Z(MZ), { wall: true }));
    this._balustrade(a, Z(MZ + WALL + 0.1));
    this._finishes(a);
    this._coffers(a);
    this._zones();
    // ---- content ----
    this._buildDoor();
    if (this.chapterEnd) this._buildLift();
    this._buildSign();
    this._buildTerminal();
    this._buildHiddenRooms();
    this.def.exhibits.forEach((ex, i) => this._buildExhibit(ex, i));
    if (this.def.exhibits.length < 3) this._buildReadingRoom(...this.slotPos(2));
    this._buildPlates();
    this._buildPCRoom();
    buildPC(this, -4.6, UP, z1 + 0.62, 0, 'up');
    this._buildKey();
    this.hidden.forEach((h) => this._dressRoom(a, h));
    this._buildClues(a);
    this._buildNote(a);
    this._buildEntrances(a);
    this._buildNave(a);
    this._buildStores(a);
    this._buildAnchor();
    this._buildCameras(a);
    if (this.first) { this.serviceDoor = buildServiceDoor(this, -GX, this.Z(3.6)); this._buildToolCase(); this._buildAtrium(a); this._buildGate(a); this._buildSideEntrance(a, -1); this._buildSideEntrance(a, 1); }
    grp.add(bakeStatic(a));
    this.arch = null;
    // Years of neglect: pipes, leaks, litter (instanced, seeded by the run so it differs every playthrough).
    buildDecay(this, { Z: (d) => this.Z(d), GX, HG, ST, MZ, UP, D, TR, AL, ALC: this.L.ALC_DOOR, DOOR_W, first: this.first }, subSeed(RUN_PLAN?.seed ?? 1, 5000 + this.index), DECAY_Q);
    // The facility's bones and this zone's identity (ducts, fan, cabinets, freight elevator, landmark machines).
    this.industry = buildIndustry(this, { GX, H, ST, MZ, D, UP });
  }

  // Which candidate spot hides each room's entrance, and what disguises it (fixed per section).
  // Section 0 shows every disguise once; later sections draw them at random.
  // Also: which hidden room holds what (roles[j] = room of exhibit j = 0..2, roles[3] = the PC room),
  // where the key cabinet stands, and each room's theme. Section 0 keeps A, B, C + the PC in D.
  _plan() {
    const R = this.rng, CANDS = this.L.CANDS;
    const FIRST = [[0, 'curtain'], [1, 'painting'], [0, 'screen'], [3, 'shelf']];
    this.plan = ROOM_SIDES.map(([s, row], k) => {
      const cands = CANDS[row];
      let ci, type;
      if (this.first) [ci, type] = FIRST[k];
      else { ci = Math.floor(R() * cands.length); type = cands[ci].w === 'g' ? (R() < 0.5 ? 'curtain' : 'painting') : (R() < 0.5 ? 'shelf' : 'screen'); }
      return { k, s, row, cand: cands[ci], type };
    });
    this.roles = this.first ? [0, 1, 2, 3] : shuffleR([0, 1, 2, 3], R);
    this.keyK = secPlan(this.index)?.keyK ?? (this.index * 3 + 1) % 4;   // seeded per run
    const base = (this.index * 4) % THEMES.length, order = shuffleR([0, 1, 2, 3], R);
    this.themes = order.map((o) => THEMES[(base + o) % THEMES.length]);
  }
  roleOf(k) { return this.roles.indexOf(k); }
  // Centre of the room that plays role j (exhibit 0..2, 3 = PC), nudged along the room in long rooms.
  slotPos(j) {
    const k = this.roles[j], [s, row] = ROOM_SIDES[k], [r0, r1] = this.L.SPANS[row];
    const off = r1 - r0 > 7.2 ? ((this.index + k) % 3 - 1) * 0.55 : 0;
    return [s * RXC, (r0 + r1) / 2 + off];
  }
  planOf(s, row) { return this.plan.find((p) => p.s === s && p.row === row); }

  _groundFloor(a) {
    const wallM = M.damask(), stone = M.travertine();
    const { TR, AL, ALC_DOOR, COL_D } = this.L;
    // Solid block from section coordinates; walls below 1.8 m also collide.
    const blk = (x0, x1, d0, d1, y0, y1, mat = wallM, collide = true) => {
      const w = Math.abs(x1 - x0), l = Math.abs(d1 - d0);
      if (w < 0.01 || l < 0.01 || y1 - y0 < 0.01) return;
      addMesh(a, boxG(w, y1 - y0, l), mat, (x0 + x1) / 2, (y0 + y1) / 2, this.Z((d0 + d1) / 2), NC);
      if (collide && y0 < 1.8) this.colliders.push(this.bx(x0, x1, d0, d1, { wall: true }));
    };
    // Wall along d (x in [xa, xb]) / along x (d in [da, db]) with doorways [p0, p1, top] cut out.
    const wallD = (xa, xb, d0, d1, h, gaps = []) => {
      let d = d0;
      for (const [g0, g1, top] of [...gaps].sort((p, q) => p[0] - q[0])) { blk(xa, xb, d, g0, 0, h); blk(xa, xb, g0, g1, top, h, wallM, false); d = g1; }
      blk(xa, xb, d, d1, 0, h);
    };
    const wallX = (da, db, xa, xb, h, gaps = []) => {
      let x = Math.min(xa, xb);
      for (const [g0, g1, top] of gaps.map(([p, q, t]) => [Math.min(p, q), Math.max(p, q), t]).sort((p, q) => p[0] - q[0])) { blk(x, g0, da, db, 0, h); blk(g0, g1, da, db, top, h, wallM, false); x = g1; }
      blk(x, Math.max(xa, xb), da, db, 0, h);
    };
    this.gaps = { g: { [-1]: [], 1: [] }, x: {} };
    for (const s of [-1, 1]) {
      const A = this.planOf(s, 0), C = this.planOf(s, 1);
      const top = (p) => (p.type === 'screen' ? DH_LOW : DH2);
      const gD = (p) => (p.cand.w === 'g' ? [[p.cand.d - DW2 / 2, p.cand.d + DW2 / 2, top(p)]] : []);
      const gX = (p, w) => (p.cand.w === w ? [[s * (RXC - DW2 / 2), s * (RXC + DW2 / 2), top(p)]] : []);
      this.gaps.g[s] = [...gD(A), ...gD(C)];
      this.gaps.x[`bF${s}`] = gX(A, 'bF'); this.gaps.x[`bB${s}`] = gX(C, 'bB'); this.gaps.x[`aF${s}`] = gX(C, 'aF');
      // Stair-hall end wall, from the colonnade out to the outer wall.
      blk(s * CX, s * (OX + WALL), ST, ST + WALL, 0, H);
      // Aisle outer walls: rooms A/B, open across the transept, rooms C/D + the alcove door.
      wallD(s * GX, s * (GX + WALL), ST + WALL, TR[0] + HALF, HG, gD(A));
      wallD(s * GX, s * (GX + WALL), TR[1] - HALF, MZ, HG, [...gD(C), [ALC_DOOR[0], ALC_DOOR[1], 3.0]]);
      // Outer wall; transept bay walls and the alcove front wall (aisle wall to outer wall).
      blk(s * OX, s * (OX + WALL), ST + WALL, MZ, 0, HG);
      wallX(TR[0] - HALF, TR[0] + HALF, s * RX0, s * (OX + WALL), HG, gX(A, 'bF'));
      wallX(TR[1] - HALF, TR[1] + HALF, s * RX0, s * (OX + WALL), HG, gX(C, 'bB'));
      wallX(AL - HALF, AL + HALF, s * RX0, s * (OX + WALL), HG, gX(C, 'aF'));
      // Clerestory over the colonnade, its architrave, the fluted columns.
      if (!this.first) addMesh(a, boxG(WALL, H - HG, MZ - ST), wallM, s * CX, (HG + H) / 2, this.Z((ST + MZ) / 2), NC);
      addMesh(a, boxG(0.64, 0.62, MZ - ST, 2), stone, s * CX, HG - 0.31, this.Z((ST + MZ) / 2), NC);
      for (const d of COL_D) this._column(a, s * CX, d);
    }
  }
  _column(a, x, d) {
    const z = this.Z(d), tr = M.travertine();
    addMesh(a, boxG(0.86, 0.2, 0.86, 1), tr, x, 0.1, z);
    addMesh(a, colBaseG(), tr, x, 0.2, z);
    addMesh(a, colShaftG(), tr, x, 0.52, z);
    addMesh(a, colCapG(), tr, x, COL_H - 0.46, z);
    addMesh(a, boxG(0.84, 0.1, 0.84, 1), tr, x, COL_H - 0.05, z);
    this.colliders.push(box(x - 0.43, x + 0.43, z - 0.43, z + 0.43));
  }

  _balustrade(a, z) {
    const G = geo(), tr = M.travertine();
    addMesh(a, boxG(CW, 0.12, 0.26, 2), tr, 0, UP + 0.06, z);
    addMesh(a, boxG(CW, 0.1, 0.24, 2), tr, 0, UP + 0.97, z);
    addMesh(a, simple('hrail', () => new THREE.CylinderGeometry(0.035, 0.035, CW, 14).rotateZ(Math.PI / 2)), M.brass(), 0, UP + 1.05, z, NC);
    const n = Math.floor(CW / 0.26);
    for (let k = 0; k < n; k++) addMesh(a, G.baluster, tr, -CW / 2 + 0.13 + k * (CW - 0.26) / (n - 1), UP + 0.12, z);
  }

  // Dado, crown, gilt lip and LED cove on every visible face. Lit spaces get the cove (and the nave its
  // ceiling wash); the dim aisles keep crown + gilt only; bays and alcoves have no light at all.
  _finishes(a) {
    const Z = (d) => this.Z(d), y0 = this.base;
    const { TR, AL, FRONT, BACK, ALC_DOOR } = this.L;
    // face along d at x = c (normal n = +-1 in x) or along x at d = c (n = +1: deeper); gaps break the dado.
    const face = (along, c, p0, p1, n, y1, gaps = [], o = {}) => {
      const lo = Math.min(p0, p1), hi = Math.max(p0, p1);
      const run = (q0, q1, opts) => {
        if (q1 - q0 < 0.15) return;
        const m = (q0 + q1) / 2;
        if (along === 'd') wallRun(a, c, Z(m), q1 - q0, n, 0, 0, y1, opts);
        else wallRun(a, m, Z(c), q1 - q0, 0, -n, 0, y1, opts);
      };
      let q = lo;
      for (const [g0, g1] of gaps.map(([u, v]) => [Math.min(u, v), Math.max(u, v)]).filter(([u, v]) => v > lo && u < hi).sort((u, v) => u[0] - v[0])) { run(q, g0, { ...o, top: false }); q = g1; }
      run(q, hi, { ...o, top: false });
      if (o.top !== false) run(lo, hi, { ...o, low: false });
    };
    const LIT = { wash: false }, DIM = { cove: false }, DARK = { cove: false };
    // Stair hall: crown + cove on the side walls, dado on the near wall (at the landing level).
    for (const s of [-1, 1]) wallRun(a, s * GX, Z(ST / 2), ST, -s, 0, 0, H, { low: this.first });
    const segW = (MW - DOOR_W) / 2;
    for (const s of [-1, 1]) wallRun(a, s * (DOOR_W / 2 + segW / 2), this.z0 - HALF, segW, 0, -1, y0, H, { top: false });
    wallRun(a, 0, this.z0 - HALF, MW, 0, -1, y0, H, { low: false });
    architrave(a, this.z0 - HALF, -1, y0);
    for (const s of [-1, 1]) {
      const g = this.gaps.g[s], gx = (w) => this.gaps.x[`${w}${s}`];
      // Stair hall end walls (facing the stairs) and the nave clerestory (the nave's cove + wash).
      wallRun(a, s * (CX + (GX - CX) / 2), Z(ST), GX - CX, 0, 1, 0, H);
      if (!this.first) wallRun(a, s * (CX - HALF), Z((ST + MZ) / 2), MZ - ST, -s, 0, HG, H, { low: false });
      // Aisle: outer wall (curtains / paintings hang here), stair-hall end, mezzanine end.
      face('d', s * GX, ST + WALL, TR[0] + HALF, -s, HG, g, DIM);
      face('d', s * GX, TR[1] - HALF, MZ, -s, HG, [...g, ALC_DOOR], DIM);
      face('x', ST + WALL, s * AIS, s * GX, 1, HG, [], DIM);
      face('x', MZ, s * AIS, s * GX, -1, HG, [], DIM);
      // Hidden rooms A / C: aisle side, outer wall, near and far walls (a cut doorway breaks the dado).
      face('d', s * RX0, FRONT[0], FRONT[1], s, HS, g, LIT);
      face('d', s * RX0, BACK[0], BACK[1], s, HS, g, LIT);
      face('d', s * OX, FRONT[0], FRONT[1], -s, HS, [], LIT);
      face('d', s * OX, BACK[0], BACK[1], -s, HS, [], LIT);
      face('x', FRONT[0], s * RX0, s * OX, 1, HS, [], LIT);
      face('x', FRONT[1], s * RX0, s * OX, -1, HS, gx('bF'), LIT);
      face('x', BACK[0], s * RX0, s * OX, 1, HS, gx('bB'), LIT);
      face('x', BACK[1], s * RX0, s * OX, -1, HS, gx('aF'), LIT);
      // Transept bay (unlit): its two walls and the outer wall.
      face('x', TR[0] + HALF, s * RX0, s * OX, 1, HG, gx('bF'), DARK);
      face('x', TR[1] - HALF, s * RX0, s * OX, -1, HG, gx('bB'), DARK);
      face('d', s * OX, TR[0] + HALF, TR[1] - HALF, -s, HG, [], DARK);
      // Storage alcove (pitch dark).
      face('d', s * RX0, AL + HALF, MZ, s, HS, [ALC_DOOR], DARK);
      face('d', s * OX, AL + HALF, MZ, -s, HS, [], DARK);
      face('x', AL + HALF, s * RX0, s * OX, 1, HS, gx('aF'), DARK);
      face('x', MZ, s * RX0, s * OX, -1, HS, [], DARK);
      // Upper floor walls.
      wallRun(a, s * GX, Z((MZ + WALL + D) / 2), D - MZ - WALL, -s, 0, UP, H);
      wallRun(a, s * (CX + (GX - CX) / 2), Z(MZ + WALL), GX - CX, 0, -1, UP, H);
      wallRun(a, s * (DOOR_W / 2 + segW / 2), this.z1 + HALF, segW, 0, 1, UP, H, { top: false });
    }
    wallRun(a, 0, this.z1 + HALF, MW, 0, 1, UP, H, { low: false });
    architrave(a, this.z1 + HALF, 1, UP);
    // Brass handrails along the stair walls.
    if (!this.first) {
      const len = Math.hypot(UP, ST - LAND), ang = Math.atan2(UP, ST - LAND);
      const railG = simple('stairRail', () => new THREE.CylinderGeometry(0.03, 0.03, len, 12).rotateX(Math.PI / 2));
      for (const s of [-1, 1]) {
        const r = addMesh(a, railG, M.brass(), s * (GX - 0.09), UP / 2 + 0.92, Z((LAND + ST) / 2), NC);
        r.rotation.x = -ang;
      }
    }
  }

  // Coffered nave, stair hall and upper floor; timber beams across the aisles over every column.
  _coffers(a) {
    const crown = M.cofferWood(), gold = M.gilt(), Z = (d) => this.Z(d), COL_D = this.L.COL_D;
    const beam = (w, x, d) => {
      addMesh(a, boxG(w, 0.42, 0.36, 3), crown, x, H - 0.21, Z(d), NC);
      addMesh(a, boxG(w, 0.025, 0.3, 3), gold, x, H - 0.4325, Z(d), NC);
    };
    for (const d of [1.6, 4.8, MZ + 3.1, D - 0.5]) beam(MW, 0, d);
    if (!this.first) for (const d of [ST + 0.2, ...COL_D, MZ - 0.2]) beam(CW - WALL, 0, d);
    for (const x of [-1.6, 1.6]) for (const [d0, d1] of this.first ? [[0, ST], [MZ, D]] : [[0, ST], [ST, MZ], [MZ, D]]) {
      addMesh(a, boxG(0.36, 0.42, d1 - d0, 3), crown, x, H - 0.21, Z((d0 + d1) / 2), NC);
      addMesh(a, boxG(0.3, 0.025, d1 - d0, 3), gold, x, H - 0.4325, Z((d0 + d1) / 2), NC);
    }
    const aw = GX - AIS;
    for (const s of [-1, 1]) for (const d of COL_D) addMesh(a, boxG(aw, 0.22, 0.26, 2), crown, s * (AIS + aw / 2), HG - 0.11, Z(d), NC);
  }

  // Ambient occlusion volumes (world xz): the aisles fade into shadow toward their outer walls, the
  // transept bays fall dark a couple of metres past the aisle, the storage alcoves are pitch black.
  _zones() {
    const Z = (d) => this.Z(d), zs = this.zones, { TR, AL } = this.L;
    for (const s of [-1, 1]) {
      const fx = (inner, outer) => (s > 0 ? [inner, outer] : [outer, inner]);
      zs.push({ x0: s * AIS, x1: s * (GX + HALF), z0: Z(MZ), z1: Z(ST + WALL), k: 0.6, f: [...fx(2.3, 0.05), 0.05, 0.05] });
      zs.push({ x0: s * (GX - 1.1), x1: s * (OX + HALF), z0: Z(TR[1] - HALF), z1: Z(TR[0] + HALF), k: 0.9, f: [...fx(2.6, 0.05), 0.05, 0.05] });
      zs.push({ x0: s * (GX + HALF), x1: s * (OX + HALF), z0: Z(MZ + HALF), z1: Z(AL), k: 0.93, f: [0.05, 0.05, 0.05, 0.05] });
    }
  }

  // End of a chapter: beyond the last door, a freight lift cab (the way back to the hub).
  _buildLift() {
    const a = this.arch, Z = (d) => this.Z(d), y = UP, d0 = D, d1 = D + 4.4, w = 2.2, h = 3.6;
    const steel = M.metal(0x3a4046, 0.45), floorM = M.metal(0x2a2e32, 0.7), dm = (d0 + d1) / 2;
    addMesh(a, boxG(w * 2, 0.12, d1 - d0, 2), floorM, 0, y - 0.06, Z(dm), NC);
    addMesh(a, boxG(w * 2, 0.12, d1 - d0, 2), steel, 0, y + h, Z(dm), NC);
    for (const s of [-1, 1]) addMesh(a, boxG(0.12, h, d1 - d0, 2), steel, s * w, y + h / 2, Z(dm), NC);
    addMesh(a, boxG(w * 2, h, 0.12, 2), steel, 0, y + h / 2, Z(d1), NC);
    for (const s of [-1, 1]) for (let k = 0; k < 4; k++) addMesh(a, boxG(0.05, 0.05, d1 - d0 - 0.2, 1), M.metal(0x8a6a2a, 0.5), s * (w - 0.1), y + 0.5 + k * 0.8, Z(dm), NC);
    const lampM = this.own(ownGlow(0xffb040, 2.2));
    addMesh(this.group, boxG(0.6, 0.06, 0.6, 1), lampM, 0, y + h - 0.05, Z(dm), NC);
    this.colliders.push(this.bx(-w - 0.2, -w + 0.06, d0, d1 + 0.2, { wall: true }), this.bx(w - 0.06, w + 0.2, d0, d1 + 0.2, { wall: true }), this.bx(-w, w, d1 - 0.06, d1 + 0.3, { wall: true }));
  }

  _buildDoor() {
    // Industrial door; its kind comes from the run plan (seeded), else a fixed rotation by section.
    this.doorKind = this.doorKind || DOOR_KINDS[(this.index * 3 + 1) % DOOR_KINDS.length];
    if (this.locks.length >= 2 && !['hook', 'keypad'].includes(this.doorKind)) this.doorKind = 'gear';   // multi-lock: geared door
    const d = industrialDoor(this, this.z1, UP, { kind: this.doorKind, hitMat, ownGlow });
    Object.assign(this, { leaves: d.leaves, lockMat: d.lockMat, lockLamp: d.lockLamp, doorCollider: d.collider, doorAnim: d.anim, doorLever: d.lever });
    if (d.lever) this._buildWinch(d.lever);
    if (this.locks.length) { this.lockLampSet = lockLamps(this, this.z1, UP, this.locks.length + 1, ownGlow); this.updateLockLamps(); }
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
      { text: `الممر ${toAr(this.index + 1)} من ${toAr(chapterCount())}`, size: 54, color: hex(this.def.accent), weight: 900 },
      { text: this.def.title, size: 70, weight: 900 },
    ], { w: 1024, h: 256, border: '#b08d57', bg: 'rgba(4,6,8,0.88)' });
    const mat = this.own(new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.6, roughness: 0.6 }));
    mat.userData.ownTexture = tex;
    addMesh(this.group, geo().sign, mat, 0, 3.05, this.Z(MZ) + 0.02, NC);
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

  // ---- Run-plan locks: clue plates and items in the hidden rooms' sockets, the door winch ----
  // Socket (k, w): hidden room k, near (w = 0, entrance side) or far (w = 1) cross wall, on the aisle half of
  // the wall (the outer half has the cabinets, the PC desk and the themed furniture).
  socketPos(sk) {
    const h = this.hidden[sk.k], b = h.box, s = h.s;
    const x = s * (RX0 + 1.05), z = sk.w === 0 ? b.z1 - 0.02 : b.z0 + 0.02;   // box = inner wall faces
    return { x, z, face: sk.w === 0 ? -1 : 1, room: h };
  }
  _buildClues(a) {
    if (!this.locks.length) return;
    const grp = this.group, steelM = M.metal(0x2a2f34, 0.5), brass = M.brass();
    for (const L of this.locks) {
      for (const c of L.clues) {
        const p = this.socketPos(c.socket), ry = p.face > 0 ? 0 : Math.PI;
        // Enamel plate on a riveted steel backing, readable in the torch beam (faint self-light).
        const tex = textTexture(clueLines(c), { w: 512, h: 320, bg: 'rgba(14,18,16,0.96)', border: c.kind === 'rule' ? '#9ff5c8' : '#ffcf5a' });
        const mat = this.own(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, metalness: 0.1, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.16 }));
        mat.userData.ownTexture = tex;
        const back = addMesh(a, boxG(0.74, 0.5, 0.03, 1), steelM, p.x, 1.72, p.z + p.face * 0.015, NC);
        back.rotation.y = ry;
        const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.42), mat);
        plate.position.set(p.x, 1.72, p.z + p.face * 0.034); plate.rotation.y = ry;
        plate.userData.ownMaterial = true; plate.userData.ownTexture = true;
        plate.userData.interact = { type: 'clue', room: this, clue: c, lock: L };
        grp.add(plate); this.hits.push(plate);
        for (const [dx, dy] of [[-0.33, 0.21], [0.33, 0.21], [-0.33, -0.21], [0.33, -0.21]]) addMesh(a, UNIT.sphere, brass, p.x + dx * (p.face > 0 ? 1 : -1), 1.72 + dy, p.z + p.face * 0.04, NC).scale.setScalar(0.012);
      }
      for (const it of L.items) {
        const p = this.socketPos(it.socket), ry = p.face > 0 ? 0 : Math.PI;
        // A small steel wall shelf with the item on it (fuse: glass cartridge with brass caps; crank: handle).
        const shelf = addMesh(a, boxG(0.5, 0.04, 0.22, 1), steelM, p.x, 1.2, p.z + p.face * 0.11, NC);
        shelf.rotation.y = ry;
        const g = new THREE.Group();
        if (it.kind === 'fuse') {
          const gl = new THREE.Mesh(UNIT.cyl, M.glass(0xffe9a8, 0.5)); gl.scale.set(0.035, 0.16, 0.035); g.add(gl);
          for (const y of [-0.09, 0.09]) { const c = new THREE.Mesh(UNIT.cyl, brass); c.scale.set(0.04, 0.035, 0.04); c.position.y = y; g.add(c); }
          const glowM = M.basicGlow(0xffb000); const w = new THREE.Mesh(UNIT.cyl, glowM); w.scale.set(0.006, 0.15, 0.006); g.add(w);
          g.rotation.z = Math.PI / 2;
        } else {
          const r = new THREE.Mesh(UNIT.box, M.metal(0x8a8f94, 0.35)); r.scale.set(0.3, 0.035, 0.035); g.add(r);
          const k = new THREE.Mesh(UNIT.box, M.metal(0x8a8f94, 0.35)); k.scale.set(0.035, 0.18, 0.035); k.position.set(0.15, 0.07, 0); g.add(k);
          const grip = new THREE.Mesh(UNIT.cyl, M.paint(0x9a1410, 0.5, 0.2)); grip.scale.set(0.03, 0.12, 0.03); grip.rotation.z = Math.PI / 2; grip.position.set(0.21, 0.16, 0); g.add(grip);
        }
        g.traverse((o) => { if (o.isMesh) { o.userData.sharedGeo = true; o.castShadow = true; } });
        g.position.set(p.x, 1.3, p.z + p.face * 0.12);
        g.rotation.y = ry;
        grp.add(g);
        const hit = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.35, 0.35), hitMat);
        hit.position.copy(g.position);
        hit.userData.interact = { type: 'pickup', room: this, item: it, mesh: g };
        grp.add(hit); this.hits.push(hit);
        it._hit = hit;
      }
    }
  }
  // ---- Side entrances of section 0 ----
  // A room beyond the vestibule wall (x from GX + WALL outward), joined by a motion-sensor sliding door.
  // s = -1: loading dock (concrete, a jammed roll-up shutter showing the night, pallets, amber dock lamps).
  // s = +1: maintenance tunnel (low ceiling, pipe runs, green emergency lamps, grating, the ladder down
  // from the manhole the player came through).
  _buildSideEntrance(a, s) {
    const [g0, g1] = SIDE_GAP[s], x0 = s * (GX + WALL), L = 7, x1 = s * (GX + WALL + L), xm = (x0 + x1) / 2;
    const dock = s < 0, d0 = dock ? 0.35 : 1.5, d1 = dock ? 6.3 : 5.2, h = dock ? 4.4 : 3.0, dm = (d0 + d1) / 2;
    const Z = (d) => this.Z(d), conc = M.concrete(), dark = M.paint(0x16181b, 0.7, 0.4), steelM = M.metal(0x3a3e43, 0.5);
    const blk = (xa, xb, da, db, ya, yb, mat, collide = true) => {
      addMesh(a, boxG(Math.abs(xb - xa), yb - ya, Math.abs(db - da), 2), mat, (xa + xb) / 2, (ya + yb) / 2, Z((da + db) / 2), NC);
      if (collide) this.colliders.push(this.bx(xa, xb, da, db, { wall: true }));
    };
    // Shell: floor, ceiling, two long walls (along x), the outer wall, the strips of the vestibule wall around
    // the doorway that face this room (the vestibule wall itself is built by the caller).
    addMesh(a, boxG(L, 0.1, d1 - d0, 2), conc, xm, -0.05, Z(dm), NC);
    addMesh(a, boxG(L, 0.1, d1 - d0, 2), dark, xm, h + 0.05, Z(dm), NC);
    blk(x0, x1, d0 - WALL, d0, 0, h, conc); blk(x0, x1, d1, d1 + WALL, 0, h, conc);
    blk(x1, x1 + s * WALL, d0 - WALL, d1 + WALL, 0, h, conc);
    // Motion-sensor door: a steel leaf sliding along the room's inner wall face, hazard frame, status lamp.
    const zc = Z((g0 + g1) / 2), w = g1 - g0, xf = x0 + s * 0.06;
    for (const e of [g0, g1]) addMesh(a, boxG(0.18, SIDE_H + 0.1, 0.14, 1), steelM, x0 + s * 0.09, SIDE_H / 2, Z(e), NC);
    addMesh(a, boxG(0.2, 0.2, w + 0.3, 1), steelM, x0 + s * 0.1, SIDE_H + 0.1, zc, NC);
    addMesh(a, boxG(0.012, 0.1, w + 0.2, 1), M.stripes(), x0 + s * 0.205, SIDE_H + 0.1, zc, NC);
    const leaf = new THREE.Group();
    leaf.add(part(UNIT.box, M.paint(dock ? 0x6e5424 : 0x2c5a50, 0.6, 0.4), 0, SIDE_H / 2, 0, 0.07, SIDE_H - 0.02, w + 0.04));
    leaf.add(part(UNIT.box, M.stripes(), s * 0.04, 0.22, 0, 0.01, 0.26, w));
    leaf.add(part(UNIT.box, M.metal(0x8a8f94, 0.35), s * 0.05, 1.2, (dock ? 1 : -1) * (w / 2 - 0.18), 0.03, 0.5, 0.04));
    leaf.position.set(xf + s * 0.05, 0, zc);
    this.group.add(leaf);
    const lampM = this.own(ownGlow(0x20ff60, 2.5));
    addMesh(this.group, UNIT.sphere, lampM, x0 + s * 0.22, SIDE_H + 0.32, zc, NC).scale.set(0.06, 0.06, 0.06);
    const col = this.bx(x0, x0 + s * 0.2, g0, g1, { door: true });
    this.colliders.push(col);
    // Entrance plate over the door (inside the room) and on the vestibule side.
    const E = ENTRANCES[dock ? 'dock' : 'tunnel'];
    const tex = textTexture([{ text: `المدخل ${toAr(E.n)} · ${E.name}`, size: 62, weight: 900, color: '#111' }], { w: 768, h: 128, border: '#111', bg: '#d9a514' });
    const pm = this.own(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.15 })); pm.userData.ownTexture = tex;
    for (const side of [1, -1]) {
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.3), pm);
      pl.position.set(x0 + (side > 0 ? s * 0.215 : -s * (WALL + 0.012)), SIDE_H + 0.55, zc);
      pl.rotation.y = (side > 0 ? 1 : -1) * (s > 0 ? Math.PI / 2 : -Math.PI / 2);
      this.group.add(pl);
    }
    if (dock) {
      // Jammed roll-up shutter on the outer wall: slats down to 1.1 m, the night below it (cannot be passed).
      const sx = x1 - s * 0.05;
      addMesh(a, boxG(0.06, h - 1.1 - 0.2, 3.6, 1), M.shutter(), sx, (1.1 + h - 0.2) / 2, Z(dm), NC);
      addMesh(a, boxG(0.02, 1.1, 3.6, 1), M.basicGlow(0x0b1424), sx + s * 0.03, 0.55, Z(dm), NC);
      addMesh(a, boxG(0.3, 0.012, 3.8, 1), M.stripes(), sx - s * 0.6, 0.006, Z(dm), NC);
      for (const e of [-1, 1]) addMesh(a, boxG(0.25, h, 0.25, 1), steelM, sx - s * 0.12, h / 2, Z(dm) + e * 1.95, NC);
      // Pallets with crates (colliders), bollards, dock lamps (emissive), a hand truck.
      const pine = M.paint(0x6b5536, 0.9, 0);
      for (const [px, pd, hh] of [[0.35, 1.2, 1.2], [0.45, 5.4, 0.8], [0.7, 5.3, 1.6]]) {
        const X = x0 + s * L * px;
        addMesh(a, boxG(1.2, 0.14, 1.0, 1), pine, X, 0.07, Z(pd));
        addMesh(a, boxG(1.1, hh, 0.9, 1), pine, X, 0.14 + hh / 2, Z(pd));
        this.colliders.push(this.bx(X - 0.6, X + 0.6, pd - 0.5, pd + 0.5, { top: 0.14 + hh }));
      }
      for (const pd of [2.2, 4.2]) { addMesh(a, UNIT.cyl, M.paint(0xd9a514, 0.6, 0.2), x1 - s * 1.1, 0.5, Z(pd)).scale.set(0.12, 1.0, 0.12); this.colliders.push(this.bx(x1 - s * 1.25, x1 - s * 0.95, pd - 0.15, pd + 0.15)); }
      for (const pd of [1.2, 5.4]) addMesh(a, boxG(0.12, 0.18, 0.5, 1), M.amberLamp(), x0 + s * 0.12, h - 0.5, Z(pd), NC);
      this.sideSpawn = this.sideSpawn || {};
      this.sideSpawn[s] = { x: x1 - s * 1.7, z: Z(3.2), yaw: s < 0 ? -Math.PI / 2 : Math.PI / 2 };
    } else {
      // Pipe runs along both long walls, emergency lamps, grating stripes, the ladder and the manhole above.
      for (const [dd, yy, r] of [[d0 + 0.25, 2.5, 0.09], [d0 + 0.22, 2.15, 0.06], [d1 - 0.25, 2.45, 0.11], [d1 - 0.22, 1.9, 0.05]]) {
        const pm2 = addMesh(a, UNIT.cyl, M.metal(0x4b4a45, 0.55), xm, yy, Z(dd)); pm2.scale.set(r, L, r); pm2.rotation.z = Math.PI / 2;
      }
      for (let k = 0; k < 9; k++) addMesh(a, boxG(0.06, 0.012, d1 - d0 - 0.2, 1), M.paint(0x0c0d0f, 0.6, 0.6), x0 + s * (0.5 + k * 0.72), 0.006, Z(dm), NC);
      for (const xx of [0.25, 0.75]) addMesh(a, boxG(0.3, 0.1, 0.12, 1), M.basicGlow(0x2aff7a), x0 + s * L * xx, h - 0.15, Z(d1 - 0.1), NC);
      const lx = x1 - s * 0.45;
      for (const e of [-0.25, 0.25]) addMesh(a, boxG(0.05, h, 0.05, 1), steelM, lx, h / 2, Z(dm) + e, NC);
      for (let k = 0; k < 8; k++) addMesh(a, boxG(0.04, 0.04, 0.5, 1), steelM, lx, 0.35 + k * 0.33, Z(dm), NC);
      addMesh(a, UNIT.cyl, M.basicGlow(0x1a2a44), lx, h + 0.04, Z(dm), NC).scale.set(0.45, 0.02, 0.45);
      this.colliders.push(this.bx(lx - 0.1, lx + 0.1, dm - 0.3, dm + 0.3));
      const puddle = addMesh(a, UNIT.cyl, M.paint(0x050607, 0.04, 0.2), xm + s * 0.8, 0.004, Z(dm + 0.4), NC); puddle.scale.set(0.9, 0.004, 0.6);
      this.sideSpawn = this.sideSpawn || {};
      this.sideSpawn[s] = { x: lx - s * 0.9, z: Z(dm), yaw: s < 0 ? -Math.PI / 2 : Math.PI / 2 };
    }
    this.sideDoors = this.sideDoors || [];
    this.sideDoors.push({ s, leaf, col, lamp: lampM, zc, xd: x0, w, t: 0, want: 0, dock });
  }
  // Motion-sensor doors: open while the player is within 2.6 m of the doorway, close when away.
  updateSideDoors(dt, px, pz, audio) {
    for (const sd of this.sideDoors || []) {
      const near = Math.abs(px - sd.xd) < 2.6 && Math.abs(pz - sd.zc) < 2.2;
      const want = near ? 1 : 0;
      if (want !== sd.want) { sd.want = want; audio?.pneumatic?.(want); }
      const sp = dt / 0.9;
      sd.t = sd.want ? Math.min(1, sd.t + sp) : Math.max(0, sd.t - sp);
      const k = sd.t * sd.t * (3 - 2 * sd.t);
      sd.leaf.position.z = sd.zc + (sd.dock ? 1 : -1) * k * (sd.w + 0.1);   // slides along the room wall
      const i = this.colliders.indexOf(sd.col);
      if (k > 0.6 && i >= 0) this.colliders.splice(i, 1);
      else if (k < 0.4 && i < 0) this.colliders.push(sd.col);
    }
  }
  sideInside(px) { return Math.abs(px) > GX + WALL * 0.5; }

  // Story document: a clipboard on the wall of a free socket (one not used by this corridor's locks).
  _buildNote(a) {
    const note = STORY.notes?.[this.index];
    if (!note) return;
    const used = new Set(this.locks.flatMap((L) => [...L.clues, ...L.items]).map((c) => c.socket.k + ':' + c.socket.w));
    const free = SOCKETS.filter((sk) => !used.has(sk.k + ':' + sk.w));
    if (!free.length) return;
    const sk = free[Math.floor(this.rng() * free.length)], p = this.socketPos(sk), ry = p.face > 0 ? 0 : Math.PI;
    const board = addMesh(a, boxG(0.34, 0.46, 0.02, 1), M.paint(0x5a4026, 0.8, 0), p.x, 1.45, p.z + p.face * 0.012, NC);
    board.rotation.y = ry;
    const clip = addMesh(a, boxG(0.14, 0.05, 0.03, 1), M.metal(0x8a8f94, 0.35), p.x, 1.66, p.z + p.face * 0.03, NC);
    clip.rotation.y = ry;
    const paper = new THREE.Mesh(new THREE.PlaneGeometry(0.29, 0.38), M.paint(0xd9d2bf, 0.95, 0));
    paper.position.set(p.x, 1.43, p.z + p.face * 0.024); paper.rotation.set(0, ry, 0.03);
    paper.userData.interact = { type: 'note', room: this, note };
    this.group.add(paper); this.hits.push(paper);
  }
  // The hook door's winch: a lever the right hand can tug (like the atrium gate lever).
  _buildWinch(lv) {
    const lever = {
      room: this, k: 0, done: false, winch: true,
      grip: (k, out) => out.set(lv.x, lv.y - k * 0.45, lv.z + 0.05),
      set: (k) => { lever.k = k; lv.mesh.position.y = lv.y - k * 0.45; },
    };
    this.winch = lever;
    const hit = new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 6), hitMat);
    hit.position.set(lv.x, lv.y, lv.z + 0.2);
    hit.userData.lever = lever;
    this.group.add(hit);
    this.levers.push(hit);
  }
  // Lock state helpers for main.js.
  get nextLock() { const i = this.lockDone.indexOf(false); return i < 0 ? null : { i, lock: this.locks[i] }; }
  get locksDone() { return this.lockDone.every(Boolean); }
  updateLockLamps() { this.lockLampSet?.set(this.lockDone.filter(Boolean).length + (this.quizState === 'solved' ? 1 : 0)); }
  cluesOf(L) { return L.clues.filter((c) => this.foundClues.has(c)); }
  // Where the player still has to look for lock L (the hidden room of a missing clue / item), or null.
  missingRoomOf(L) {
    const miss = [...L.clues.filter((c) => !this.foundClues.has(c)), ...L.items.filter((it) => !this.items.has(it.kind))][0];
    return miss ? this.hidden[miss.socket.k] : null;
  }

  // The four hidden rooms: interior boxes (to notice when you walk in) and the names he uses for them.
  _buildHiddenRooms() {
    const ex = this.def.exhibits;
    this.hidden = this.plan.map((p) => {
      const span = this.L.SPANS[p.row], s = p.s, xa = s * RX0, xb = s * OX, j = this.roleOf(p.k);
      const name = j < 3 ? (ex[j] ? `غرفة ${ex[j].name}` : 'قاعة القراءة') : 'غرفة الحاسوب';
      return {
        k: p.k, s, row: p.row, name, role: j, theme: this.themes[p.k], found: false, plan: p, secret: null, cabinet: false,
        box: { x0: Math.min(xa, xb), x1: Math.max(xa, xb), z0: this.Z(span[1]), z1: this.Z(span[0]) },
        centre: V(s * RXC, 0, this.Z((span[0] + span[1]) / 2)),
      };
    });
  }
  roomAt(x, z) { return this.hidden.find((h) => x > h.box.x0 + 0.35 && x < h.box.x1 - 0.35 && z > h.box.z0 + 0.35 && z < h.box.z1 - 0.35) || null; }

  // Themed hidden room: its own silk on the walls (between the dado and the cornice, cut around the
  // doorways), its floor (parquet, a rug or the marble) and a piece of furniture at each end of the outer
  // wall (never in front of the board, the plate, the PC or a cabinet).
  _dressRoom(a, h) {
    const T = h.theme, s = h.s, [r0, r1] = this.L.SPANS[h.row], c = (r0 + r1) / 2, Z = (d) => this.Z(d);
    const w = OX - RX0, len = r1 - r0, xc = s * RXC;
    if (T.wall) {
      const mat = M.damaskTint(T.wall), y0 = 1.25, y1 = HS - 0.68, gx = (k) => this.gaps.x[`${k}${s}`] || [];
      const g = this.gaps.g[s].filter(([u, v]) => v > r0 && u < r1);
      this._skin(a, mat, 'd', s * (RX0 + 0.008), r0, r1, s, g, y0, y1);
      this._skin(a, mat, 'd', s * (OX - 0.008), r0, r1, -s, [], y0, y1);
      this._skin(a, mat, 'x', r0 + 0.008, s * RX0, s * OX, 1, h.row === 1 ? gx('bB') : [], y0, y1);
      this._skin(a, mat, 'x', r1 - 0.008, s * RX0, s * OX, -1, h.row === 0 ? gx('bF') : gx('aF'), y0, y1);
    }
    if (T.floor === 'parquet') {
      const fw = w - 0.1, fl = len - 0.1;
      addMesh(a, scaleUV(new THREE.PlaneGeometry(fw, fl).rotateX(-Math.PI / 2), fw / 1.2, fl / 1.2), M.wood(), xc, 0.004, Z(c), NC);
    } else if (T.floor === 'rug') {
      const rw = w - 1.4, rl = len - 1.6, band = M.paint(0x9a7434, 0.6, 0.35);
      addMesh(a, boxG(rw, 0.012, rl, 2), M.paint(T.rug, 0.95, 0), xc, 0.006, Z(c), NC);
      for (const e of [-1, 1]) {
        addMesh(a, boxG(0.08, 0.014, rl - 0.2, 2), band, xc + e * (rw / 2 - 0.16), 0.008, Z(c), NC);
        addMesh(a, boxG(rw - 0.24, 0.014, 0.08, 2), band, xc, 0.008, Z(c) + e * (rl / 2 - 0.16), NC);
      }
    }
    const put = (kind, u, v) => { if (v - u >= 0.95) PROPS[kind]?.(this, a, s, u, v); };
    put(T.near, r0 + 0.35, c - 1.5);
    put(T.far, c + 1.5, r1 - (h.cabinet ? 0.8 : 0.35));
  }
  // Wallpaper skin on a straight wall face (along d at x = c, or along x at d = c; n = facing), split
  // around doorway gaps [p0, p1, top] (filled above a doorway up to y1).
  _skin(a, mat, along, c, p0, p1, n, gaps, y0, y1) {
    const lo = Math.min(p0, p1), hi = Math.max(p0, p1);
    const put = (q0, q1, ya, yb) => {
      if (q1 - q0 < 0.05 || yb - ya < 0.05) return;
      const L = q1 - q0, Hh = yb - ya, m = (q0 + q1) / 2;
      const o = addMesh(a, scaleUV(new THREE.PlaneGeometry(L, Hh), L / 6, Hh / 6), mat, along === 'd' ? c : m, (ya + yb) / 2, this.Z(along === 'd' ? m : c), NC);
      o.rotation.y = along === 'd' ? (n > 0 ? Math.PI / 2 : -Math.PI / 2) : (n > 0 ? Math.PI : 0);
    };
    let q = lo;
    for (const [g0, g1, top] of gaps.map(([u, v, t]) => [Math.min(u, v), Math.max(u, v), t]).filter(([u, v]) => v > lo && u < hi).sort((u, v) => u[0] - v[0])) {
      put(q, Math.max(lo, g0), y0, y1);
      if (top < y1) put(Math.max(lo, g0), Math.min(hi, g1), Math.max(y0, top), y1);
      q = Math.min(hi, g1);
    }
    put(q, hi, y0, y1);
  }

  // Exhibit room: marble plinth + turntable specimen under its own ceiling lamp, explanation board on the
  // outer wall (also clickable), name plaque on the plinth.
  _buildExhibit(def, i) {
    const G = geo(), grp = this.group, accent = this.def.accent;
    const [x, d] = this.slotPos(i), z = this.Z(d), s = Math.sign(x), face = -s;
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
    const ex = { def, ped, turntable, spec, spin: def.kind !== 'board', viewed: false, light, target: V(x, 1.25, z), hit, layer: 0, organs: null, dissectable: def.kind !== 'board', slot: i, room: this.roles[i] };
    hit.userData.interact = { type: 'exhibit', room: this, exhibit: ex };
    this.hits.push(hit);
    // Explanation board on the outer wall, gilt frame, brass picture light.
    const btex = boardTexture(def, accent);
    const bm = this.own(new THREE.MeshStandardMaterial({ map: btex, emissive: 0xffffff, emissiveMap: btex, emissiveIntensity: 0.32, roughness: 0.6 }));
    bm.userData.ownTexture = btex;
    // The board hangs centred on the outer wall, wherever the pedestal stands in the room.
    const wx = s * OX, [r0, r1] = this.L.SPANS[ROOM_SIDES[this.roles[i]][1]], zb = this.Z((r0 + r1) / 2);
    const board = addMesh(grp, G.board, bm, wx - s * 0.045, 2.08, zb, NC);
    board.rotation.y = s < 0 ? Math.PI / 2 : -Math.PI / 2;
    addMesh(this.arch, G.boardFrame, M.gilt(), wx - s * 0.01, 2.08, zb, NC);   // gilt backing, 7 cm border
    addMesh(this.arch, G.picBar, M.brass(), wx - s * 0.2, 3.02, zb, NC).scale.set(1, 1, 3.2);
    addMesh(this.arch, G.picGlow, M.cove(), wx - s * 0.2, 2.995, zb, NC).scale.set(1, 1, 3.4);
    const bhit = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.7, 2.5), hitMat);
    bhit.position.set(wx - s * 0.2, 2.08, zb);
    bhit.userData.interact = { type: 'exhibit', room: this, exhibit: ex, board: true };
    grp.add(bhit);
    this.hits.push(bhit);
    this.exhibits.push(ex);
  }

  // Two-exhibit sections: room C is a reading room (bench + group comparison poster).
  _buildReadingRoom(x, d) {
    const z = this.Z(d), s = Math.sign(x), a = this.arch;
    const tex = posterTexture();
    const mat = this.own(new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.25, roughness: 0.8 }));
    mat.userData.ownTexture = tex;
    const p = addMesh(this.group, new THREE.PlaneGeometry(2.6, 1.62), mat, s * (OX - 0.05), 2.1, z, NC);
    p.rotation.y = s < 0 ? Math.PI / 2 : -Math.PI / 2;
    addMesh(a, geo().boardFrame, M.gilt(), s * (OX - 0.01), 2.1, z, NC).scale.set(1, 1, 1.08);
    const wood = M.wood(), steel = M.metal(0x2a2e32, 0.4);
    addMesh(a, boxG(0.5, 0.06, 1.9, 1), wood, x, 0.46, z);
    for (const sz of [-0.8, 0.8]) addMesh(a, boxG(0.44, 0.43, 0.06, 1), steel, x, 0.215, z + sz);
    this.colliders.push(box(x - 0.3, x + 0.3, z - 1.0, z + 1.0, { top: 0.5 }));
    const lampM = this.own(ownGlow(0xfff2d8, 2.6));
    addMesh(a, geo().lampHouse, M.metal(0x111315, 0.5), x, HS - 0.18, z, NC);
    addMesh(this.group, geo().lampDisc, lampM, x, HS - 0.32, z, NC);
    this.lamps.push({ mat: lampM, base: 2.6, flicker: false });
  }

  // Engraved plates (stippled dorsal views) in gilt frames, one per exhibit room on its near wall
  // (toward the outer wall, clear of any doorway cut in that wall).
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
      const [s, ri] = ROOM_SIDES[ex.room], row = this.L.SPANS[ri];
      const x = s * (OX - 1.1), wz = this.Z(row[0]), yc = 2.2;
      const g = new THREE.PlaneGeometry(0.88, 1.1);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, (k + uv.getX(i)) / n);
      const pl = addMesh(a, g, mat, x, yc, wz - 0.026, NC);
      pl.rotation.y = Math.PI;
      const rot = (o) => { o.rotation.y = Math.PI / 2; return o; };
      rot(addMesh(a, G.plateMat, matM, x, yc, wz - 0.012, NC));
      for (const fx of [-1, 1]) rot(addMesh(a, G.frV, gold, x + fx * 0.57, yc, wz - 0.03, NC));
      for (const sy of [-1, 1]) rot(addMesh(a, G.frH, gold, x, yc + sy * 0.68, wz - 0.03, NC));
      rot(addMesh(a, G.picArm, brass, x, yc + 0.86, wz - 0.08, NC));
      rot(addMesh(a, G.picBar, brass, x, yc + 0.86, wz - 0.17, NC));
      rot(addMesh(a, G.picGlow, glowM, x, yc + 0.832, wz - 0.17, NC));
    });
  }

  // The PC room (whichever hidden room has that role): the PC on a desk against the outer wall, the
  // classification poster beside it.
  _buildPCRoom() {
    const k = this.roles[3], [s, row] = ROOM_SIDES[k], [r0, r1] = this.L.SPANS[row], z = this.Z((r0 + r1) / 2);
    buildPC(this, s * (OX - 0.62), 0, z, s > 0 ? -Math.PI / 2 : Math.PI / 2, 'down');
    const tex = posterTexture();
    const mat = this.own(new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.22, roughness: 0.8 }));
    mat.userData.ownTexture = tex;
    const p = addMesh(this.group, new THREE.PlaneGeometry(2.3, 1.44), mat, s * (OX - 0.05), 2.35, z + 1.6, NC);
    p.rotation.y = s > 0 ? -Math.PI / 2 : Math.PI / 2;
    addMesh(this.arch, geo().boardFrame, M.gilt(), s * (OX - 0.01), 2.35, z + 1.6, NC).scale.set(1, 0.9, 0.96);
    const lampM = this.own(ownGlow(0xfff2d8, 2.6));
    addMesh(this.arch, geo().lampHouse, M.metal(0x111315, 0.5), s * RXC, HS - 0.18, z, NC);
    addMesh(this.group, geo().lampDisc, lampM, s * RXC, HS - 0.32, z, NC);
    this.lamps.push({ mat: lampM, base: 2.6, flicker: true });
  }
  updatePCs(n, total) { this.pcs.forEach((pc) => drawPC(pc, n, total)); }

  // The key is hidden in a specimen cabinet in one of the four hidden rooms (a different one in every
  // section), and two other hidden rooms have identical cabinets with locked, empty drawers. Nothing gives
  // the right one away: until every explanation has been read all three are locked; then only the real
  // middle drawer clicks open and slides out, a faint glow inside that only shines up when your torch
  // finds the brass key. You have to go and look.
  _buildKey() {
    const room = this.hidden[this.keyK];
    this.keyRoom = room;
    this.keyRoomName = room.name;
    const [r0, r1] = this.L.SPANS[room.row];
    this.keyRoomPos = V(room.s * RXC, 0, this.Z((r0 + r1) / 2));
    this._cabinet(room, true);
    for (const k of [(this.keyK + 1) % 4, (this.keyK + 2) % 4]) this._cabinet(this.hidden[k], false);
  }
  // Specimen cabinet in the far corner of hidden room h, against the outer wall, facing into the room.
  _cabinet(h, real) {
    const s = h.s, [, r1] = this.L.SPANS[h.row];
    const a = this.arch, grp = this.group, x = s * (OX - 0.72), z = this.Z(r1 - 0.3);
    h.cabinet = true;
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
    this.colliders.push(box(x - 0.53, x + 0.53, z - 0.28, z + 0.28, { top: 1.4 }));
    const hit = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.4, 0.6), hitMat);
    hit.position.set(x, 0.62, z + 0.5);
    grp.add(hit);
    this.hits.push(hit);
    this.cabinets.push({ x, z, real, hit });
    if (!real) {
      // Decoy: the same middle drawer, fixed shut.
      addMesh(a, boxG(0.9, 0.24, 0.025, 1), wood, x, 0.53, z + 0.262);
      addMesh(a, boxG(0.16, 0.022, 0.03, 1), brass, x, 0.53, z + 0.285, NC);
      addMesh(a, boxG(0.12, 0.05, 0.006, 1), brass, x, 0.605, z + 0.278, NC);
      hit.userData.interact = { type: 'cabinet', room: this };
      return;
    }
    this.keyPos = V(x, 0.95, z + 0.42);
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
    hit.userData.interact = { type: 'key', room: this };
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

  // ---------- Hidden entrances: the real one per room + identical decoys at every other spot ----------
  _buildEntrances(a) {
    const R = this.rng;
    this.paintMat = this.own(new THREE.MeshStandardMaterial({ map: paintingAtlas(this.index * 131 + 7), roughness: 0.55, metalness: 0, emissive: 0xffffff, emissiveIntensity: 0.025 }));
    this.paintMat.emissiveMap = this.paintMat.map;
    this.paintMat.userData.ownTexture = this.paintMat.map;
    this.leakMat = this.own(new THREE.MeshBasicMaterial({ map: M.lightPool().map, color: 0xffb06a, transparent: true, opacity: 0.26, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    this.scrapeMat = this.own(new THREE.MeshStandardMaterial({ map: scrapeTex(), color: 0xe8e0d2, roughness: 0.9, metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    this.paintCell = 0;
    for (const s of [-1, 1]) for (const row of [0, 1]) {
      const p = this.planOf(s, row);
      for (const c of this.L.CANDS[row]) {
        const real = p.cand === c;
        if (c.w === 'g') this._aisleDressing(a, s, c.d, real ? p.type : (R() < 0.5 ? 'curtain' : 'painting'), real ? p : null);
        else this._wallDressing(a, s, c.w, real ? p.type : (R() < 0.5 ? 'shelf' : 'screen'), real ? p : null);
      }
    }
  }
  // Register the real entrance of room p: blocker in the doorway, interaction box, hint data.
  _secret(p, kind, o) {
    const room = this.hidden[p.k], s = p.s, w = p.cand.w;
    const side = s < 0 ? 'الأيسر' : 'الأيمن';
    const place = w === 'g' ? `الرواق ${side}` : w === 'aF' ? `المخزن المظلم ${side}` : `الجناح العرضي ${side}`;
    const sec = { kind, k: p.k, s, w, d: p.cand.d ?? this.L.WALL_D[w], room, place, open: false, t: 0, ph: Math.random() * 6, ...o };
    if (sec.blocker) this.colliders.push(sec.blocker);
    if (sec.hit) { sec.hit.userData.interact = { type: 'secret', room: this, secret: sec }; this.hits.push(sec.hit); }
    room.secret = sec;
    this.secrets.push(sec);
    return sec;
  }

  // Aisle wall spot (centre d): a velvet curtain on a brass rod under a gilt pelmet, or a monumental
  // painting in a deep gilt frame. Real entrances: the curtain hides a doorway and breathes in the draught
  // (warm light seeps under its hem); the painting is a hinged door, a hair ajar, light under it.
  _aisleDressing(a, s, d, type, p) {
    const grp = this.group, z = this.Z(d), xf = s * GX, ry = -s * Math.PI / 2;
    const real = !!p;
    if (type === 'curtain') {
      addMesh(a, boxG(0.16, 0.34, 2.9, 1), M.gilt(), xf - s * 0.08, DH2 + 0.72, z, NC);
      addMesh(a, simple('rod', () => new THREE.CylinderGeometry(0.022, 0.022, 2.8, 10).rotateX(Math.PI / 2)), M.brass(), xf - s * 0.16, DH2 + 0.5, z, NC);
      for (const e of [-1, 1]) addMesh(a, UNIT.sphere, M.brass(), xf - s * 0.16, DH2 + 0.5, z + e * 1.42, NC).scale.setScalar(0.045);
      const hang = new THREE.Group();
      hang.position.set(xf - s * 0.16, DH2 + 0.48, z);
      hang.rotation.set(0, ry, 0, 'YXZ');
      const pivot = new THREE.Group();
      pivot.position.x = -1.25;
      const cur = new THREE.Mesh(curtainG(), M.velvet());
      cur.position.x = 1.25;
      cur.castShadow = true; cur.receiveShadow = true;
      cur.userData.sharedGeo = true;
      pivot.add(cur); hang.add(pivot);
      if (!real) { a.add(hang); return; }
      grp.add(hang);
      const leak = addMesh(grp, simple('leakG', () => new THREE.PlaneGeometry(2.3, 0.7).rotateX(-Math.PI / 2)), this.leakMat, xf - s * 0.32, 0.012, z, NC);
      leak.rotation.y = ry;
      const hit = new THREE.Mesh(new THREE.BoxGeometry(0.5, 2.9, 2.5), hitMat);
      hit.position.set(xf - s * 0.3, 1.5, z);
      grp.add(hit);
      this._secret(p, 'curtain', { hang, pivot, leak, hit, look: V(xf, 1.3, z), blocker: this.bx(s * GX, s * (GX + WALL), d - DW2 / 2, d + DW2 / 2, { wall: true }) });
      return;
    }
    // Painting: fixed outer frame on the wall; the canvas (+ backing) is the moving leaf.
    const gold = M.gilt(), FW = 2.3, FH = 3.12, IW = DW2, IH = 2.82, y0 = 0.14;
    const fr = (w, h, x, y) => addMesh(a, boxG(0.12, h, w, 1), gold, xf - s * 0.06, y, z + x, NC);
    fr(FW, 0.16, 0, y0 + IH + 0.08); fr(FW, 0.16, 0, y0 - 0.06);
    for (const e of [-1, 1]) fr(0.2, FH, e * (IW / 2 + 0.1), y0 + IH / 2);
    addMesh(a, boxG(0.05, 0.12, 0.5, 1), M.brass(), xf - s * 0.13, y0 - 0.05, z, NC);
    const cell = this.paintCell++ % PAINT_N;
    const cg = new THREE.PlaneGeometry(IW, IH);
    const uv = cg.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, (cell + uv.getX(i)) / PAINT_N);
    const leafG = new THREE.Group();
    const canvas = new THREE.Mesh(cg, this.paintMat);
    canvas.rotation.y = ry;
    const back = part(UNIT.box, M.wood(), s * 0.03, 0, 0, 0.05, IH, IW);
    leafG.add(canvas, back);
    if (!real) { leafG.position.set(xf - s * 0.005, y0 + IH / 2, z); a.add(leafG); return; }
    // Hinge on the near jamb (aisle face); the leaf swings into the room.
    const pivot = new THREE.Group();
    pivot.position.set(xf - s * 0.005, y0 + IH / 2, this.Z(d - IW / 2));
    leafG.position.set(0, 0, -IW / 2);
    pivot.add(leafG);
    pivot.rotation.y = -s * 0.035;
    grp.add(pivot);
    const leak = addMesh(grp, simple('leakG', () => new THREE.PlaneGeometry(2.3, 0.7).rotateX(-Math.PI / 2)), this.leakMat, xf - s * 0.32, 0.012, z, NC);
    leak.rotation.y = ry;
    const hit = new THREE.Mesh(new THREE.BoxGeometry(0.5, 2.9, 2.4), hitMat);
    hit.position.set(xf - s * 0.3, 1.5, z);
    grp.add(hit);
    this._secret(p, 'painting', { pivot, leak, hit, look: V(xf, 1.5, z), hingeD: d - IW / 2, blocker: this.bx(s * GX, s * (GX + WALL), d - DW2 / 2, d + DW2 / 2, { wall: true }) });
  }

  // Bay / alcove wall spot: a library bookcase or a three-panel folding screen against the wall. Real
  // ones: the bookcase covers a doorway (scrape marks fan out on the marble, light seeps at its sides)
  // and slides aside; the screen stands in front of a low open passage.
  _wallDressing(a, s, w, type, p) {
    const n = FACE_N[w], df = this.L.WALL_D[w] + n * HALF, x = s * RXC, grp = this.group, R = this.rng;
    const ry = n > 0 ? Math.PI : 0;   // dressing front (local +z) faces the open side
    if (type === 'shelf') {
      const bc = bake(bookcase(R));
      bc.position.set(x, 0, this.Z(df));
      bc.rotation.y = ry;
      const col = this.bx(x - 1.08, x + 1.08, df, df + n * 0.46);
      this.colliders.push(col);
      if (!p) { a.add(bc); return; }
      grp.add(bc);
      const scr = addMesh(grp, simple('scrapeG', () => new THREE.PlaneGeometry(2.6, 0.7).rotateX(-Math.PI / 2)), this.scrapeMat, x - s * 1.05, 0.006, this.Z(df + n * 0.3), NC);
      const leaks = [-1, 1].map((e) => addMesh(grp, simple('leakV', () => new THREE.PlaneGeometry(0.05, 2.6)), this.leakMat, x + e * 1.09, 1.35, this.Z(df + n * 0.05), NC));
      leaks.forEach((l) => { l.rotation.y = ry; });
      const hit = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.7, 0.7), hitMat);
      hit.position.set(0, 1.4, 0.35);
      bc.add(hit);
      this._secret(p, 'shelf', { node: bc, x0: x, collider: col, leaks, scrape: scr, hit, look: V(x, 1.4, this.Z(df)) });
      return;
    }
    // Folding screen 1.3 m off the wall: room to slip behind it from either end.
    const fs = foldingScreen();
    fs.position.set(x, 0, this.Z(df + n * 1.3));
    fs.rotation.y = ry;
    a.add(fs);
    this.colliders.push(this.bx(x - 1.25, x + 1.25, df + n * 1.1, df + n * 1.5));
    if (!p) return;
    // The real one: lamplight from the room behind spills out across the floor between screen and wall.
    const leak = addMesh(this.group, simple('leakS', () => new THREE.PlaneGeometry(2.2, 1.0).rotateX(-Math.PI / 2)), this.leakMat, x, 0.012, this.Z(df + n * 0.55), NC);
    leak.renderOrder = 3;
    this._secret(p, 'screen', { leak, look: V(x, 1.2, this.Z(df)) });
  }
  openSecret(sec) {
    if (!sec || sec.open || sec.kind === 'screen') return false;
    sec.open = true; sec.t = 0;
    const i = this.hits.indexOf(sec.hit);
    if (i >= 0) this.hits.splice(i, 1);
    return true;
  }
  _unblock(sec) {
    if (!sec.blocker) return;
    const i = this.colliders.indexOf(sec.blocker);
    if (i >= 0) this.colliders.splice(i, 1);
    sec.blocker = null;
  }
  _updateSecrets(dt, t) {
    for (const sec of this.secrets) {
      if (sec.kind === 'curtain') {
        if (!sec.open) {
          // The draught: a slow breathing sway, now and then a gust lifting the hem.
          const gust = Math.max(0, Math.sin(t * 0.37 + sec.ph)) ** 6;
          // (negative = the hem lifts out into the aisle, pushed by air from the room behind)
          sec.hang.rotation.x = 0.016 * Math.sin(t * 1.6 + sec.ph) + 0.008 * Math.sin(t * 4.1 + sec.ph * 2) - 0.075 * gust;
          sec.leak.material.opacity = 0.2 + 0.08 * Math.sin(t * 2.3 + sec.ph);
        } else if (sec.t < 1) {
          sec.t = Math.min(1, sec.t + dt / 0.9);
          const k = easeOutCubic(sec.t);
          sec.pivot.scale.set(1 - 0.8 * k, 1, 1 + 1.4 * k);
          sec.hang.rotation.x *= 1 - k;
          if (sec.t > 0.45) this._unblock(sec);
        }
      } else if (sec.kind === 'painting') {
        if (sec.open && sec.t < 1) {
          sec.t = Math.min(1, sec.t + dt / 1.4);
          sec.pivot.rotation.y = -sec.s * (0.035 + 1.6 * easeOutCubic(sec.t));
          if (sec.t > 0.35) this._unblock(sec);
          if (sec.t >= 1) this.colliders.push(this.bx(sec.s * GX, sec.s * (GX + DW2 + 0.05), sec.hingeD - 0.06, sec.hingeD + 0.06));
        }
      } else if (sec.kind === 'shelf') {
        if (!sec.open) sec.leaks.forEach((l, i) => { l.material.opacity = 0.18 + 0.06 * Math.sin(t * 1.9 + i); });
        else if (sec.t < 1) {
          sec.t = Math.min(1, sec.t + dt / 1.7);
          const off = 2.05 * (sec.t < 0.5 ? 2 * sec.t * sec.t : 1 - (-2 * sec.t + 2) ** 2 / 2);
          const x = sec.x0 - sec.s * off;
          sec.node.position.x = x;
          sec.collider.minX = x - 1.08; sec.collider.maxX = x + 1.08;
          sec.leaks.forEach((l, i) => { l.position.x = x + (i ? 1 : -1) * 1.09; });
        }
      }
    }
  }

  // ---------- The nave: bronze centrepiece at the crossing, red runners, chandeliers, benches, sconces ----------
  _buildNave(a) {
    const { CROSS_D, CANDS } = this.L, Z = (d) => this.Z(d), tr = M.travertine(), pz = Z(CROSS_D);
    // A monumental bronze arthropod (a different animal in every section) on a stepped travertine plinth,
    // lit by spot 6 from the clerestory.
    addMesh(a, boxG(2.6, 0.14, 4.1, 2), tr, 0, 0.07, pz);
    addMesh(a, boxG(2.3, 0.6, 3.8, 2), tr, 0, 0.44, pz);
    addMesh(a, boxG(2.44, 0.07, 3.94, 2), tr, 0, 0.775, pz);
    const sk = isCampaign() ? STATUES : [...new Set(this.chapter.rooms.flatMap((r) => r.exhibits.map((e) => e.kind)))].filter((k) => !['taxboard', 'flask', 'microscope'].includes(k));
    const raw = buildSpecimen(sk[this.index % sk.length], {}, 3.2);
    raw.children.filter((m) => m.userData.hair).forEach((m) => { raw.remove(m); m.geometry.dispose(); });
    raw.children.forEach((m) => { m.material = M.bronze(); m.castShadow = true; });
    const fit = new THREE.Box3().setFromObject(raw);
    const k = Math.min(2.1 / (fit.max.x - fit.min.x), 3.5 / (fit.max.z - fit.min.z), 1.7 / (fit.max.y - fit.min.y));
    raw.scale.setScalar(k);
    raw.position.set(0, 0.81, pz);
    a.add(raw);
    this.colliders.push(box(-1.3, 1.3, pz - 2.05, pz + 2.05));
    this.statue = V(0, 1.6, pz);
    // Red wool runners with gilt borders (the crossing is left bare around the plinth).
    const carpet = M.paint(0x5a0e15, 0.95, 0), band = M.paint(0x9a7434, 0.6, 0.35);
    for (const [d0, d1] of [[ST + 0.6, CROSS_D - 2.5], [CROSS_D + 2.5, MZ - 0.6]]) {
      const L = d1 - d0, zc = Z((d0 + d1) / 2);
      addMesh(a, boxG(2.6, 0.012, L, 2), carpet, 0, 0.006, zc, NC);
      for (const sx of [-1, 1]) addMesh(a, boxG(0.07, 0.016, L, 2), band, sx * 1.17, 0.008, zc, NC);
    }
    // Two brass chandeliers (their bulbs glow; the pool of light under each is painted on the floor).
    this.bulbM = this.own(ownGlow(0xffd49a, 2.6));
    this.lamps.push({ mat: this.bulbM, base: 2.6, flicker: false });
    // One chandelier over the middle of each nave span (between the stair hall, the crossing and the
    // upper floor), so they move with the transept.
    for (const d of [(ST + CROSS_D - 2.5) / 2, (CROSS_D + 2.5 + MZ) / 2]) this._chandelier(a, d);
    // Benches facing the statue, on whichever side of the crossing has the room.
    const wood = M.wood(), steel = M.metal(0x2a2e32, 0.4);
    const bd = CROSS_D + 5.2 <= MZ - 2.4 ? CROSS_D + 5.2 : CROSS_D - 5.2, zb = Z(bd);
    for (const sx of [-1, 1]) {
      const x = sx * 2.35;
      addMesh(a, boxG(0.52, 0.06, 1.9, 1), wood, x, 0.46, zb);
      addMesh(a, boxG(0.5, 0.03, 1.86, 1), M.paint(0x2a0a0d, 0.9, 0), x, 0.505, zb, NC);
      for (const sz of [-0.78, 0.78]) addMesh(a, boxG(0.46, 0.43, 0.06, 1), steel, x, 0.215, zb + sz);
      this.colliders.push(box(x - 0.3, x + 0.3, zb - 1.0, zb + 1.0, { top: 0.52 }));
    }
    // Aisle sconces: frosted tulips on brass arms, flickering, a soft halo on the damask around them.
    this.sconceM = this.own(ownGlow(0xffc27a, 1.5));
    this.lamps.push({ mat: this.sconceM, base: 1.5, flicker: true });
    const brass = M.brass(), frost = M.glass(0xfff0d8, 0.55);
    const shadeG = simple('sconceShade', () => lathe([[0.03, 0], [0.06, 0.03], [0.085, 0.12], [0.07, 0.2], [0, 0.2]], { alongZ: false, segments: 20, samples: 10 }));
    const haloG = simple('sconceHalo', () => new THREE.PlaneGeometry(1.5, 1.9));
    // Sconces on the aisle walls, between the entrance spots (never over a curtain or a painting).
    // (Only along the room spans: the aisle wall is open across the transept.)
    const sconceD = [];
    this.L.SPANS.forEach(([r0, r1], row) => {
      const spots = CANDS[row].filter((c) => c.w === 'g').map((c) => c.d);
      if (spots.length > 1) for (let i = 0; i + 1 < spots.length; i++) sconceD.push((spots[i] + spots[i + 1]) / 2);
      else if ((r1 - r0) / 2 - 1.45 >= 0.9) sconceD.push(r0 + 0.6, r1 - 0.6);
    });
    for (const s of [-1, 1]) for (const d of sconceD) {
      const z = Z(d), xw = s * GX;
      addMesh(a, boxG(0.03, 0.3, 0.14, 1), brass, xw - s * 0.015, 2.55, z, NC);
      addMesh(a, boxG(0.22, 0.025, 0.025, 1), brass, xw - s * 0.12, 2.6, z, NC);
      addMesh(a, shadeG, frost, xw - s * 0.24, 2.55, z, NC);
      addMesh(a, UNIT.sphere, this.sconceM, xw - s * 0.24, 2.63, z, NC).scale.setScalar(0.035);
      const h = addMesh(this.group, haloG, M.lightPool(), xw - s * 0.006, 2.7, z, NC);
      h.rotation.y = -s * Math.PI / 2;
      h.renderOrder = 3;
    }
  }
  // Brass chandelier at depth d: ceiling rose, chain, cast vase body, a ring of twelve candle bulbs with
  // drip cups, crystal drops.
  _chandelier(a, d) {
    const z = this.Z(d), brass = M.brass(), wax = M.paint(0xf2ead8, 0.6, 0), crystal = M.glass(0xffffff, 0.3);
    // In the atrium they hang on long chains from the roof trusses (top = the underside of a truss).
    const top = this.first ? HA - 0.6 : H, y = this.first ? 7.4 : H - 2.9, g = new THREE.Group();
    g.position.set(0, 0, z);
    g.add(part(UNIT.cyl, brass, 0, top - 0.05, 0, 0.3, 0.1, 0.3));
    g.add(part(UNIT.cyl, brass, 0, (top - 0.1 + y + 0.62) / 2, 0, 0.022, top - 0.1 - y - 0.62, 0.022));
    g.add(part(simple('chandBody', () => lathe([[0.02, 0], [0.12, 0.08], [0.2, 0.22], [0.09, 0.38], [0.06, 0.5], [0.1, 0.58], [0.03, 0.64], [0, 0.64]], { alongZ: false, segments: 28, samples: 20 })), brass, 0, y, 0, 1, 1, 1));
    const ring = new THREE.Mesh(simple('chandRing', () => new THREE.TorusGeometry(0.95, 0.024, 8, 64).rotateX(Math.PI / 2)), brass);
    ring.position.y = y + 0.12;
    g.add(ring);
    const N = 12;
    for (let i = 0; i < N; i++) {
      const ang = (i / N) * Math.PI * 2, cx = Math.cos(ang), cz = Math.sin(ang);
      const arm = part(UNIT.box, brass, cx * 0.52, y + 0.16, cz * 0.52, 0.86, 0.022, 0.022);
      arm.rotation.y = -ang;
      g.add(arm);
      g.add(part(UNIT.cyl, brass, cx * 0.95, y + 0.17, cz * 0.95, 0.05, 0.03, 0.05));
      g.add(part(UNIT.cyl, wax, cx * 0.95, y + 0.27, cz * 0.95, 0.022, 0.18, 0.022));
      const bulb = part(UNIT.sphere, this.bulbM, cx * 0.95, y + 0.4, cz * 0.95, 0.032, 0.05, 0.032);
      g.add(bulb);
      if (i % 2 === 0) g.add(part(simple('drop', () => new THREE.OctahedronGeometry(1, 0)), crystal, cx * 0.8, y - 0.06, cz * 0.8, 0.03, 0.07, 0.03));
    }
    g.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
    a.add(g);
    const pool = addMesh(this.group, simple('chandPool', () => new THREE.PlaneGeometry(4.2, 4.2).rotateX(-Math.PI / 2)), M.lightPool(), 0, 0.016, z, NC);
    pool.renderOrder = 3;
  }

  // Storage: the transept bays and the alcoves keep what is not on show: a statue under a dust sheet,
  // picture frames leaning on the wall, packing crates, a vitrine under a sheet.
  _buildStores(a) {
    const { TR, CROSS_D } = this.L;
    const Z = (d) => this.Z(d), sheet = M.dustSheet(), gilt = M.gilt(), canvasBack = M.paint(0x3a3226, 0.95, 0);
    const pine = M.paint(0x6b5536, 0.9, 0), batten = M.paint(0x4a3a24, 0.9, 0);
    const crate = (x, y, d, w, h, l, top = y + h) => {
      addMesh(a, boxG(w, h, l, 1), pine, x, y + h / 2, Z(d));
      for (const e of [-1, 1]) {
        addMesh(a, boxG(w + 0.02, 0.08, 0.03, 1), batten, x, y + 0.1, Z(d) + e * (l / 2 + 0.01), NC);
        addMesh(a, boxG(w + 0.02, 0.08, 0.03, 1), batten, x, y + h - 0.1, Z(d) + e * (l / 2 + 0.01), NC);
      }
      if (y < 0.1) this.colliders.push(this.bx(x - w / 2, x + w / 2, d - l / 2, d + l / 2, { top }));
    };
    const leaning = (s, d, w, h) => {
      const f = new THREE.Group();
      f.position.set(s * (OX - 0.36), 0.02, Z(d));
      f.rotation.z = -s * 0.13;
      f.add(part(UNIT.box, canvasBack, 0, h / 2, 0, 0.03, h - 0.1, w - 0.1));
      for (const e of [-1, 1]) {
        f.add(part(UNIT.box, gilt, 0, h / 2, e * (w / 2 - 0.05), 0.08, h, 0.1));
        f.add(part(UNIT.box, gilt, 0, e > 0 ? h - 0.05 : 0.05, 0, 0.08, 0.1, w));
      }
      a.add(f);
      this.colliders.push(this.bx(s * (OX - 0.55), s * OX, d - w / 2, d + w / 2));
    };
    for (const s of [-1, 1]) {
      // Transept bay: shrouded statue on a low plinth, frames against the outer wall.
      const sx = s * 11.95, sz = Z(CROSS_D);
      addMesh(a, boxG(1.3, 0.2, 1.3, 1), M.travertine(), sx, 0.1, sz);
      addMesh(a, sheetG(), sheet, sx, 0.2, sz);
      this.colliders.push(box(sx - 0.66, sx + 0.66, sz - 0.66, sz + 0.66));
      leaning(s, TR[0] + 0.95, 1.3, 1.7);
      leaning(s, TR[1] - 0.85, 1.1, 1.45);
      // Storage alcove: crates in the far corner, a sheeted vitrine along the far wall.
      crate(s * 12.25, 0, MZ - 0.75, 1.2, 0.9, 1.0, 1.5);
      crate(s * 12.2, 0.9, MZ - 0.8, 0.8, 0.6, 0.75);
      crate(s * 12.3, 0, MZ - 2.05, 0.9, 0.75, 0.9);
      const vx = s * 9.5, vd = MZ - 0.55;
      addMesh(a, boxG(1.7, 1.02, 0.72, 1), sheet, vx, 0.51, Z(vd));
      addMesh(a, boxG(1.8, 0.06, 0.82, 1), sheet, vx, 1.0, Z(vd), NC);
      this.colliders.push(this.bx(vx - 0.9, vx + 0.9, vd - 0.42, vd + 0.42, { top: 1.06 }));
    }
  }

  // CCTV, fifteen cameras: stair hall, nave, both aisles (front + back), the transept bays, the storage
  // alcoves, the four hidden rooms and the upper floor. Every real entrance is in view of one of them:
  // the camera Professor Youssef turns toward it when he drops a hint.
  _buildCameras(a) {
    const { TR, AL, CROSS_D, SPANS } = this.L;
    const Z = (d) => this.Z(d), at = Math.atan2, yHall = this.first ? 3.7 : H - 1.7;
    const zone = (xa, xb, da, db, y0) => ({ x0: Math.min(xa, xb), x1: Math.max(xa, xb), z0: Z(Math.max(da, db)), z1: Z(Math.min(da, db)), ...(y0 === undefined ? {} : { y0 }) });
    const mounts = [
      { x: GX - 0.6, y: yHall, z: this.z0 - HALF - 0.36, yaw: at(-0.45, -1), nx: 0, nz: -1, zone: { x0: -GX, x1: GX, z0: Z(ST), z1: this.z0 + 1 } },
      { x: CX - 0.9, y: UP - 0.8, z: Z(MZ) + 0.36, yaw: at(-0.3, 1), nx: 0, nz: 1, zone: zone(-CX, CX, ST, MZ) },
    ];
    const push = (m) => mounts.push(m) - 1;
    const idx = this.camIdx = { aisleF: {}, aisleB: {}, bay: {}, alc: {} };
    for (const s of [-1, 1]) {
      // Aisle cameras sit at the colonnade end of the end walls and look diagonally down the aisle at its
      // outer wall, so a curtain or a painting there is seen at an angle, not edge-on.
      idx.aisleF[s] = push({ x: s * (AIS + 0.35), y: HG - 0.6, z: Z(ST + WALL) - 0.36, yaw: at(s * 0.35, -1), nx: 0, nz: -1, zone: zone(s * CX, s * GX, ST, CROSS_D) });
      idx.aisleB[s] = push({ x: s * (AIS + 0.35), y: HG - 0.6, z: Z(MZ) + 0.36, yaw: at(s * 0.35, 1), nx: 0, nz: 1, zone: zone(s * CX, s * GX, CROSS_D, MZ) });
      idx.bay[s] = push({ x: s * (OX - 0.36), y: HG - 0.6, z: Z(CROSS_D), yaw: -s * Math.PI / 2, nx: -s, nz: 0, zone: zone(s * GX, s * OX, TR[0] + HALF, TR[1] - HALF) });
      idx.alc[s] = push({ x: s * (OX - 0.36), y: HS - 0.5, z: Z((AL + MZ) / 2), yaw: -s * Math.PI / 2, nx: -s, nz: 0, zone: zone(s * RX0, s * OX, AL + HALF, MZ) });
    }
    for (const h of this.hidden) {
      const [r0, r1] = SPANS[h.row], s = h.s;
      h.cam = push({ x: s * (OX - 0.36), y: HS - 0.5, z: Z(r1) + 0.55, yaw: at(-s * 0.9, 1), nx: -s, nz: 0, zone: zone(s * RX0, s * OX, r0, r1) });
    }
    push({ x: -(GX - 0.6), y: H - 1.7, z: this.z1 + HALF + 0.36, yaw: at(0.45, 1), nx: 0, nz: 1, zone: { x0: -GX, x1: GX, z0: this.z1, z1: Z(MZ), y0: UP - 1 } });
    // The camera that has each real entrance in view.
    for (const sec of this.secrets) sec.cam = sec.w === 'g' ? (sec.d < CROSS_D ? idx.aisleF : idx.aisleB)[sec.s] : sec.w === 'aF' ? idx.alc[sec.s] : idx.bay[sec.s];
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
    // The two gauntlets in their foam cut-outs: the dissection gauntlet (graphite, teal glow) on the left,
    // the hook gauntlet (copper, amber glow, claw fingertips) on the right.
    const glove = M.paint(0x15130f, 0.6, 0.05), steel = M.metal(0xa3abb2, 0.26);
    [[-0.2, M.metal(0x1d2326, 0.42), M.basicGlow(0x34ffd2), false], [0.2, M.metal(0x6b4026, 0.36), M.basicGlow(0xffa22e), true]].forEach(([gx, shell, glowM, claws]) => {
      const br = part(UNIT.cyl, shell, gx, 0.03, 0.07, 0.045, 0.24, 0.045);
      br.rotation.x = Math.PI / 2;
      props.add(br);
      props.add(part(UNIT.box, glowM, gx - Math.sign(gx) * 0.044, 0.05, 0.07, 0.006, 0.006, 0.17));
      props.add(part(UNIT.sphere, glove, gx, 0.02, -0.1, 0.042, 0.018, 0.05));
      for (let k = 0; k < 4; k++) {
        props.add(part(UNIT.box, glove, gx - 0.027 + k * 0.018, 0.016, -0.18, 0.012, 0.012, 0.07));
        if (claws) { const c = part(UNIT.cone, steel, gx - 0.027 + k * 0.018, 0.016, -0.214, 0.006, 0.016, 0.006); c.rotation.x = -Math.PI / 2; props.add(c); }
      }
    });
    grp.add(props);
    this.toolCase = { lid, props, t: 0, open: false };
    this.colliders.push(box(x - 0.45, x + 0.45, z - 0.28, z + 0.28, { top: 0.94 }));
  }
  openCase() { if (this.toolCase) this.toolCase.open = true; }
  emptyCase() { if (this.toolCase) this.toolCase.props.visible = false; }

  // ---- Section 0: the central atrium ----
  // The nave and both aisles rise to a roof at HA with a moonlit skylight. The aisle ceilings carry two high
  // walkways (iron railings over the colonnades); their back walls hold the sealed doors of the wings under
  // bronze plaques, between tall pilasters. Long banners hang from the roof trusses, a giant fossil
  // millipede is suspended over the crossing and two vitrines flank the bronze centrepiece. All static
  // parts go into the baked architecture; only the banners sway (one material, six meshes).
  _buildAtrium(a) {
    const Z = (d) => this.Z(d), grp = this.group, wallM = M.damask(), stone = M.travertine();
    const iron = M.metal(0x1f2226, 0.48), brass = M.brass(), gold = M.gilt(), dark = M.paint(0x060606, 0.9, 0);
    const { CROSS_D } = this.L, L0 = ST + WALL, LEN = MZ - L0, mid = (L0 + MZ) / 2;
    const chD = [(ST + CROSS_D - 2.5) / 2, (CROSS_D + 2.5 + MZ) / 2];        // chandeliers (see _buildNave)
    // Upper walls: behind the walkways (x = +-GX, HG..HA) and over the stair hall / the mezzanine opening.
    for (const s of [-1, 1]) {
      addMesh(a, boxG(WALL, HA - HG, MZ - ST), wallM, s * (GX + HALF), (HG + HA) / 2, Z((ST + MZ) / 2), NC);
      wallRun(a, s * GX, Z(mid), LEN, -s, 0, WK, HA);
    }
    addMesh(a, boxG(MW + 2 * WALL, HA - H, WALL), wallM, 0, (H + HA) / 2, Z(ST + HALF), NC);
    addMesh(a, boxG(MW + 2 * WALL, HA - H, WALL), wallM, 0, (H + HA) / 2, Z(MZ + HALF), NC);
    wallRun(a, 0, Z(ST + WALL), MW, 0, -1, H, HA, { low: false });
    wallRun(a, 0, Z(MZ), MW, 0, 1, H, HA, { low: false });
    // Walkways: a stone slab on each aisle ceiling, a marble floor, a gilt fascia toward the void and an
    // iron railing (posts every 16 cm, newels every few metres, brass handrail).
    const deckX0 = CX - 0.32, deckW = GX - deckX0;
    const post = simple('atrPost', () => new THREE.BoxGeometry(0.018, 0.98, 0.018));
    const newel = simple('atrNewel', () => new THREE.BoxGeometry(0.09, 1.14, 0.09));
    const hand = simple(`atrRail:${f3(LEN)}`, () => new THREE.CylinderGeometry(0.035, 0.035, LEN, 12).rotateX(Math.PI / 2));
    for (const s of [-1, 1]) {
      const xc = s * (deckX0 + deckW / 2), rx = s * (CX - 0.2);
      addMesh(a, boxG(deckW, 0.22, LEN, 2), stone, xc, HG + 0.11, Z(mid), NC);
      addMesh(a, floorG(deckW - 0.02, LEN), M.marbleFloor(), xc, WK + 0.003, Z(mid), NC);
      addMesh(a, boxG(0.04, 0.3, LEN, 2), gold, s * (deckX0 - 0.02), HG + 0.06, Z(mid), NC);
      addMesh(a, boxG(0.05, 0.05, LEN, 2), iron, rx, WK + 0.06, Z(mid), NC);
      addMesh(a, hand, brass, rx, WK + 1.05, Z(mid), NC);
      const n = Math.floor(LEN / 0.16);
      for (let k = 0; k <= n; k++) addMesh(a, post, iron, rx, WK + 0.55, Z(L0 + (k / n) * LEN), NC);
      for (let k = 0; k <= 8; k++) addMesh(a, newel, iron, rx, WK + 0.57, Z(L0 + (k / 8) * LEN), NC);
    }
    // Wing doors (sealed: chained, red lock lamp) under their plaques, between tall pilasters.
    const plaqueM = this.own(new THREE.MeshBasicMaterial({ map: plaqueAtlas(), color: new THREE.Color(0.85, 0.82, 0.76) }));
    plaqueM.userData.ownTexture = plaqueM.map;
    const lockM = this.own(ownGlow(0xff2a1a, 2.2));
    const pShaft = simple('atrPil', () => scaleUV(new THREE.BoxGeometry(0.3, HA - WK - 1.45, 0.62), 0.5, 3));
    const pCapG = simple('atrPilCap', () => new THREE.BoxGeometry(0.38, 0.3, 0.78));
    const lampG = simple('wingLamp', () => new THREE.SphereGeometry(0.07, 12, 8));
    let row = 0;
    for (const s of [-1, 1]) {
      const xf = s * GX;
      for (const f of [0.04, 0.34, 0.66, 0.96]) {
        const z = Z(L0 + f * LEN);
        addMesh(a, pCapG, stone, xf - s * 0.19, WK + 0.15, z, NC);
        addMesh(a, pShaft, stone, xf - s * 0.15, WK + 0.3 + (HA - WK - 1.45) / 2, z, NC);
        addMesh(a, pCapG, stone, xf - s * 0.19, HA - 1.0, z, NC);
      }
      for (const f of [0.19, 0.5, 0.81]) {
        const z = Z(L0 + f * LEN);
        addMesh(a, boxG(0.05, 3.5, 2.5, 1), dark, xf - s * 0.025, WK + 1.75, z, NC);
        for (const e of [-1, 1]) {
          addMesh(a, boxG(0.09, 3.2, 1.0, 1), M.bronze(), xf - s * 0.07, WK + 1.6, z + e * 0.51, NC);
          addMesh(a, boxG(0.18, 3.5, 0.2, 1), stone, xf - s * 0.09, WK + 1.75, z + e * 1.15, NC);
          addMesh(a, boxG(0.05, 0.36, 0.05, 1), brass, xf - s * 0.13, WK + 1.55, z + e * 0.12, NC);
        }
        addMesh(a, boxG(0.22, 0.3, 2.5, 1), stone, xf - s * 0.11, WK + 3.62, z, NC);
        addMesh(a, boxG(0.03, 0.05, 1.3, 1), iron, xf - s * 0.15, WK + 1.48, z, NC);
        addMesh(a, boxG(0.08, 0.14, 0.1, 1), brass, xf - s * 0.17, WK + 1.4, z, NC);
        addMesh(a, lampG, lockM, xf - s * 0.12, WK + 4.0, z, NC);
        const sign = addMesh(a, atlasPlane(1.9, 0.36, 0, 1, row++, PLAQUES.length), plaqueM, xf - s * 0.14, WK + 4.38, z, NC);
        sign.rotation.y = -s * Math.PI / 2;
      }
    }
    // The two big plaques on the end walls, above the gate and above the mezzanine opening.
    addMesh(a, atlasPlane(5.0, 0.94, 0, 1, 6, PLAQUES.length), plaqueM, 0, H + 1.6, Z(ST + WALL) - 0.03, NC).rotation.y = Math.PI;
    addMesh(a, atlasPlane(5.0, 0.94, 0, 1, 7, PLAQUES.length), plaqueM, 0, H + 1.6, Z(MZ) + 0.03, NC);
    // Roof: ceiling around a long skylight (a lightwell up to the moonlit glass), iron trusses.
    const SKX = 3.0, SK0 = L0 + 3.2, SK1 = MZ - 3.2, SKY = HA + 0.8;
    for (const s of [-1, 1]) addMesh(a, ceilG(GX - SKX, MZ - ST), M.ceiling(), s * (SKX + (GX - SKX) / 2), HA, Z((ST + MZ) / 2), NC);
    for (const [d0, d1] of [[ST, SK0], [SK1, MZ]]) addMesh(a, ceilG(2 * SKX, d1 - d0), M.ceiling(), 0, HA, Z((d0 + d1) / 2), NC);
    for (const s of [-1, 1]) addMesh(a, boxG(0.12, SKY - HA, SK1 - SK0, 2), stone, s * (SKX + 0.06), (HA + SKY) / 2, Z((SK0 + SK1) / 2), NC);
    for (const d of [SK0, SK1]) addMesh(a, boxG(2 * SKX + 0.24, SKY - HA, 0.12, 2), stone, 0, (HA + SKY) / 2, Z(d), NC);
    const skyM = this.own(new THREE.MeshBasicMaterial({ map: skylightTex(), color: new THREE.Color(0.55, 0.62, 0.8) }));
    skyM.userData.ownTexture = skyM.map;
    addMesh(a, new THREE.PlaneGeometry(2 * SKX, SK1 - SK0).rotateX(Math.PI / 2), skyM, 0, SKY - 0.01, Z((SK0 + SK1) / 2), NC);
    const trussD = [L0 + 1.4, chD[0], CROSS_D, chD[1], MZ - 1.4];
    for (const d of trussD) {
      addMesh(a, boxG(MW, 0.5, 0.26, 2), iron, 0, HA - 0.35, Z(d), NC);
      addMesh(a, boxG(MW, 0.04, 0.3, 2), gold, 0, HA - 0.62, Z(d), NC);
      for (const s of [-1, 1]) addMesh(a, boxG(0.3, 1.2, 0.26, 1), iron, s * (GX - 0.15), HA - 1.0, Z(d), NC);
    }
    // Banners: from the three middle trusses, over the colonnade lines on both sides.
    const banM = this.own(new THREE.MeshStandardMaterial({ map: bannerAtlas(), roughness: 0.92, side: THREE.DoubleSide }));
    banM.userData.ownTexture = banM.map;
    this.banners = [];
    let bi = 0;
    for (const d of [chD[0], CROSS_D, chD[1]]) for (const s of [-1, 1]) {
      const piv = new THREE.Group();
      piv.position.set(s * 3.3, HA - 0.62, Z(d));
      const b = new THREE.Mesh(atlasPlane(1.6, 6.4, bi, BANNERS.length, 0, 1), banM);
      b.position.y = -3.2;
      b.rotation.y = s * 0.25;   // turned a little toward the middle of the hall
      piv.add(b);
      addMesh(a, boxG(1.75, 0.06, 0.06, 1), brass, s * 3.3, HA - 0.65, Z(d), NC);
      grp.add(piv);
      this.banners.push(piv);
      bi++;
    }
    // A giant fossil centipede cast (eight metres, its body in an S) on steel cables over the crossing.
    const bone = this.own(new THREE.MeshPhysicalMaterial({ color: 0xcdbf9f, roughness: 0.72, metalness: 0, sheen: 0.25, sheenColor: new THREE.Color(0xfff1d0) }));
    const sk = buildSpecimen('centipede', {}, 2);
    sk.children.filter((m) => m.userData.hair).forEach((m) => { sk.remove(m); m.geometry.dispose(); });
    sk.traverse((m) => { if (m.isMesh) { m.material = bone; m.castShadow = false; } });
    const fit = new THREE.Box3().setFromObject(sk);
    sk.scale.setScalar(8 / Math.max(0.01, fit.max.z - fit.min.z));
    sk.position.set(0, 11.2, Z(CROSS_D));
    sk.rotation.set(0.05, 0.14, 0.04);
    a.add(sk);
    const cableG = simple('atrCable', () => new THREE.CylinderGeometry(0.012, 0.012, 1, 6));
    for (const [x, dd] of [[-0.5, -2.6], [0.5, -2.6], [-0.5, 2.6], [0.5, 2.6]]) {
      const c = addMesh(a, cableG, iron, x, (HA - 0.6 + 11.6) / 2, Z(CROSS_D + dd), NC);
      c.scale.y = HA - 0.6 - 11.6;
    }
    // Two vitrines flanking the bronze centrepiece: a fossil trilobite and a horseshoe crab cast.
    const glassM = M.glass(0xe8f6ff, 0.12);
    [[-1, 'trilobite', bone], [1, 'horseshoe', M.bronze()]].forEach(([s, kind, mat]) => {
      const x = s * 3.0, z = Z(CROSS_D);
      addMesh(a, boxG(0.95, 0.9, 1.35, 1), stone, x, 0.45, z);
      addMesh(a, boxG(0.99, 0.05, 1.39, 1), gold, x, 0.925, z, NC);
      addMesh(a, boxG(0.9, 0.04, 1.3, 1), M.velvet(0x2a0a10), x, 0.97, z, NC);
      addMesh(a, boxG(0.88, 0.95, 1.28, 1), glassM, x, 1.47, z, NC);
      for (const ex of [-1, 1]) for (const ez of [-1, 1]) addMesh(a, boxG(0.03, 0.95, 0.03, 1), brass, x + ex * 0.44, 1.47, z + ez * 0.64, NC);
      const sp = buildSpecimen(kind, {}, 1);
      sp.children.filter((m) => m.userData.hair).forEach((m) => { sp.remove(m); m.geometry.dispose(); });
      sp.traverse((m) => { if (m.isMesh) { m.material = mat; m.castShadow = false; } });
      const bb = new THREE.Box3().setFromObject(sp);
      sp.scale.setScalar(Math.min(0.7 / Math.max(0.01, bb.max.x - bb.min.x), 1.0 / Math.max(0.01, bb.max.z - bb.min.z), 0.5 / Math.max(0.01, bb.max.y - bb.min.y)));
      sp.position.set(x, 1.0, z);
      sp.rotation.y = s * 0.5;
      a.add(sp);
      this.colliders.push(box(x - 0.5, x + 0.5, z - 0.7, z + 0.7));
    });
  }

  // Section 0: the iron gate between the vestibule and the atrium. It starts raised (the film flies through
  // it) and drops when the tremor at the end of the film shakes it loose. Its lever is high on the wall
  // beside it, out of reach of a hand: only the right gauntlet's cable can drag it down.
  _buildGate(a) {
    const grp = this.group, zg = this.Z(ST) + 0.2, iron = M.metal(0x1d2024, 0.45), brass = M.brass();
    const W2 = CX + 0.12, GH = H - 0.05;
    const src = new THREE.Group();
    const barG = new THREE.CylinderGeometry(0.028, 0.028, GH, 8);
    const spikeG = new THREE.ConeGeometry(0.045, 0.2, 8).rotateX(Math.PI);
    const n = Math.round((2 * W2) / 0.24);
    for (let i = 0; i <= n; i++) {
      const x = -W2 + (i / n) * 2 * W2;
      src.add(part(barG, iron, x, GH / 2, 0, 1, 1, 1), part(spikeG, iron, x, -0.08, 0, 1, 1, 1));
    }
    const bandG = new THREE.BoxGeometry(2 * W2 + 0.1, 0.1, 0.07);
    for (const y of [0.18, 2.3, 4.5, 6.7, GH - 0.12]) src.add(part(bandG, iron, 0, y, 0, 1, 1, 1));
    // Medallion: a brass ring with an eight-legged emblem.
    const medal = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.05, 10, 40), brass);
    medal.position.set(0, 4.5, 0.06);
    src.add(medal);
    const spokeG = new THREE.BoxGeometry(1.0, 0.045, 0.04);
    for (let k = 0; k < 4; k++) { const sp = part(spokeG, brass, 0, 4.5, 0.06, 1, 1, 1); sp.rotation.z = (k * Math.PI) / 4; src.add(sp); }
    src.add(part(new THREE.SphereGeometry(0.16, 16, 12), brass, 0, 4.5, 0.08, 1, 1, 0.6));
    src.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    const g = new THREE.Group();
    g.add(bakeStatic(src));
    g.position.set(0, GH + 0.2, zg);
    grp.add(g);
    // Guide channels on the wall ends (static).
    for (const s of [-1, 1]) addMesh(a, boxG(0.16, H, 0.14, 1), iron, s * (CX + 0.1), H / 2, zg, NC);
    this.gate = { g, y: GH + 0.2, top: GH + 0.2, mode: 'up', t: 1, v: 0, closed: false, collider: box(-W2, W2, zg - 0.14, zg + 0.14, { wall: true }) };
    // Lever: on the vestibule face of the stair-hall end wall, left of the gate, 6.4 m up. Backplate,
    // brass quadrant, pivot hub; the arm swings out toward you and down (rotation about x).
    const lx = -(CX + 1.6), ly = H - 2.6, lz = this.Z(ST) + 0.06;
    addMesh(a, boxG(0.72, 1.4, 0.06, 1), iron, lx, ly, lz, NC);
    const quad = addMesh(a, simple('leverQuad', () => new THREE.TorusGeometry(0.62, 0.02, 6, 28, 1.9)), brass, lx + 0.06, ly, lz + 0.14, NC);
    quad.rotation.set(0, Math.PI / 2, Math.PI / 2);
    addMesh(a, simple('leverHub', () => new THREE.CylinderGeometry(0.08, 0.08, 0.2, 16).rotateZ(Math.PI / 2)), iron, lx, ly, lz + 0.14, NC);
    const arm = new THREE.Group();
    arm.position.set(lx, ly, lz + 0.14);
    const red = this.own(new THREE.MeshStandardMaterial({ color: 0x8a1410, roughness: 0.45, metalness: 0.2 }));
    arm.add(part(UNIT.box, iron, 0, 0.42, 0, 0.06, 0.84, 0.06));
    const gripM = new THREE.Mesh(simple('leverGrip', () => new THREE.CylinderGeometry(0.045, 0.045, 0.26, 14).rotateZ(Math.PI / 2)), red);
    gripM.position.y = 0.86;
    const ringM = new THREE.Mesh(simple('leverRing', () => new THREE.TorusGeometry(0.09, 0.018, 8, 20)), brass);
    ringM.position.set(0, 0.98, 0); ringM.rotation.y = Math.PI / 2;
    gripM.userData.sharedGeo = true; ringM.userData.sharedGeo = true;   // cached geometry: never disposed
    arm.add(gripM, ringM);
    grp.add(arm);
    this.leverLamp = this.own(ownGlow(0x40ff80, 2.4));
    addMesh(grp, simple('leverLamp', () => new THREE.SphereGeometry(0.06, 12, 8)), this.leverLamp, lx + 0.5, ly + 0.55, lz + 0.08, NC);
    const lever = {
      room: this, k: 1, done: true, arm,
      // Handle position at progress k (0 = up, 1 = pulled down toward you).
      grip: (k, out) => { const th = k * 1.9; return out.set(lx, ly + Math.cos(th) * 0.98, lz + 0.14 + Math.sin(th) * 0.98); },
      set: (k) => { lever.k = k; arm.rotation.x = k * 1.9; },
    };
    lever.set(1);
    this.lever = lever;
    const hit = addMesh(grp, geo().anchorHit, hitMat, lx, ly + 0.45, lz + 0.35, NC);
    hit.userData.lever = lever;
    this.levers.push(hit);
  }
  // The tremor shakes the gate loose: it falls in its grooves, the lever snaps back up, its lamp goes red.
  dropGate() {
    const G = this.gate;
    if (!G || G.closed) return false;
    G.mode = 'down'; G.y = 0; G.g.position.y = 0;
    G.closed = true;
    this.colliders.push(G.collider);
    this.lever.done = false; this.lever.set(0);
    this.leverLamp.emissive.setHex(0xff2a1a);
    return true;
  }
  // Lever pulled: the counterweights drop and the gate grinds up into the ceiling.
  openGate() {
    const G = this.gate;
    if (!G || G.mode !== 'down') return false;
    G.mode = 'rise'; G.t = 0;
    this.leverLamp.emissive.setHex(0x40ff80);
    return true;
  }
  get gateClosed() { return !!this.gate?.closed; }
  _updateAtrium(dt, t) {
    const G = this.gate;
    if (G && G.mode === 'rise') {
      G.t = Math.min(1, G.t + dt / 3.2);
      const k = G.t < 0.5 ? 4 * G.t * G.t * G.t : 1 - Math.pow(-2 * G.t + 2, 3) / 2;
      G.y = G.top * k;
      G.g.position.y = G.y;
      if (G.closed && G.y > 2.4) {
        G.closed = false;
        const i = this.colliders.indexOf(G.collider);
        if (i >= 0) this.colliders.splice(i, 1);
      }
      if (G.t >= 1) G.mode = 'up';
    }
    if (this.banners) this.banners.forEach((b, i) => { b.rotation.y = Math.sin(t * 0.37 + i * 1.7) * 0.05; b.rotation.z = Math.sin(t * 0.29 + i) * 0.012; });
  }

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
      ex.organs = buildOrgans(ex.spec.userData.spine, ex.spec.userData.size, ORGAN_GROUP[ex.def.kind] || (LIFEFORM_KINDS.has(ex.def.kind) ? 'none' : 'insect'));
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
  setSolved() { this.quizState = 'solved'; this.drawScreen(); this.updateLockLamps?.(); }
  resetQuiz() { if (this.quizState === 'solved') this.quizState = this.allViewed ? 'ready' : 'locked'; this.drawScreen(); }

  update(dt, t) {
    this.industry?.update(dt, t);
    for (const e of this.exhibits) if (e.spin) e.turntable.rotation.y += dt * 0.25;
    for (const l of this.lamps) if (l.flicker) l.mat.emissiveIntensity = l.base * (Math.sin(t * 13 + this.index) > 0.93 || Math.sin(t * 2.7) > 0.985 ? 0.15 : 1);
    this._updateDoor(dt);
    this._updateSeal(dt);
    this._updateSecrets(dt, t);
    // Key reveal: the drawer unlocks and slides out, glowing; the key gleams on its velvet tray.
    // Kept faint on purpose: it only gleams when the torch beam finds it (keyGlint, from main).
    if (this.keyState === 'rising') {
      this.keyT = Math.min(1, this.keyT + dt / 1.5);
      const k = easeOutCubic(this.keyT);
      this.drawer.position.z = this.drawerZ + 0.34 * k;
      this.keyGlow.opacity = (0.05 + 0.3 * this.keyGlint) * k; this.drawerGlow.opacity = (0.1 + 0.35 * this.keyGlint) * k;
      if (this.keyT >= 1) this.keyState = 'shown';
    } else if (this.keyState === 'shown') {
      this.keyGlow.opacity = 0.05 + this.keyGlint * (0.3 + 0.1 * Math.sin(t * 3.4));
      this.drawerGlow.opacity = 0.1 + this.keyGlint * (0.32 + 0.08 * Math.sin(t * 2.1));
    } else if (this.keyState === 'taken') this.drawerGlow.opacity = Math.max(0.06, this.drawerGlow.opacity - dt * 0.5);
    this.ringGlow.opacity = this.keyState === 'taken' ? 0.4 + 0.3 * Math.sin(t * 4) : 0.18 + 0.08 * Math.sin(t * 2);
    const tc = this.toolCase;
    if (tc?.open && tc.t < 1) { tc.t = Math.min(1, tc.t + dt / 0.6); tc.lid.rotation.x = -1.95 * easeOutCubic(tc.t); }
    updateServiceDoor(this.serviceDoor, dt);
    if (this.first) this._updateAtrium(dt, t);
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
    // Fluted load-bearing columns with bronze bands holding the hook rings (facing the hall centre). Each
    // one is its own group: the monster's lunges crack them and bring them down (base + stump stay, the
    // shaft breaks into drums on the floor, its ring is lost), and in the end it has destroyed them all.
    const colG = simple('arenaCol', () => ridge(lathe([[0.66, 0], [0.62, AH * 0.5], [0.56, AH - 0.9]], { alongZ: false, segments: 40, samples: 12 }), 20, 0.035));
    const capG = simple('arenaCap', () => lathe([[0.56, 0], [0.7, 0.4], [0.85, 0.7], [0.85, 0.9]], { alongZ: false, segments: 32, samples: 8 }));
    const baseG = simple('arenaBase', () => lathe([[0.95, 0], [0.95, 0.3], [0.78, 0.42], [0.74, 0.6], [0.66, 0.66]], { alongZ: false, segments: 32, samples: 10 }));
    const bandG = simple('arenaBand', () => new THREE.CylinderGeometry(0.66, 0.66, 0.28, 32));
    // Broken: a jagged stump and fallen drums.
    const stumpG = simple('arenaStump', () => {
      const g = ridge(lathe([[0.66, 0], [0.64, 2.2], [0.63, 2.6], [0, 2.6]], { alongZ: false, segments: 40, samples: 8 }), 20, 0.035), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) if (p.getY(i) > 2.3) p.setY(i, 2.3 + 0.5 * Math.abs(Math.sin(Math.atan2(p.getZ(i), p.getX(i)) * 3.7 + p.getX(i) * 4)));
      g.computeVertexNormals();
      return g;
    });
    const drumG = simple('arenaDrum', () => ridge(lathe([[0.6, 0], [0.6, 1.1], [0, 1.1]], { alongZ: false, segments: 28, samples: 4 }), 20, 0.03));
    this.columns = [];
    COLS.forEach(([x, d], ci) => {
      const z = Z(d), cg = new THREE.Group();
      cg.position.set(x, 0, z);
      addMesh(cg, baseG, stone, 0, 0, 0);
      const top = new THREE.Group();               // everything above the stump: tilts, then falls
      top.add(addMesh(new THREE.Group(), colG, stone, 0, 0.66, 0), addMesh(new THREE.Group(), capG, stone, 0, AH - 0.9, 0), addMesh(new THREE.Group(), bandG, M.bronze(), 0, 6.3, 0, NC));
      cg.add(top);
      const stump = addMesh(cg, stumpG, stone, 0, 0.66, 0);
      stump.visible = false;
      const drums = [];
      for (let k = 0; k < 4; k++) {
        const dm = addMesh(grp, drumG, stone, 0, 0, 0);
        dm.visible = false;
        drums.push(dm);
      }
      grp.add(cg);
      const collider = box(x - 0.85, x + 0.85, z - 0.85, z + 0.85);
      this.colliders.push(collider);
      const s = -Math.sign(x), rx = x + s * 0.86;
      const ring = addMesh(grp, geo().ringAnchor, M.brass(), rx, 6.5, z, NC);
      ring.rotation.y = Math.PI / 2;
      const glow = this.own(new THREE.MeshBasicMaterial({ color: 0x6bff9a, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false }));
      const halo = addMesh(grp, simple('ringHalo', () => new THREE.TorusGeometry(0.3, 0.1, 8, 32)), glow, rx, 6.5, z, NC);
      halo.rotation.y = Math.PI / 2;
      const arm = addMesh(grp, boxG(0.5, 0.12, 0.12, 1), M.bronze(), x + s * 0.55, 6.5, z, NC);
      this.lamps.push({ glow });
      const hit = addMesh(grp, geo().anchorHit, hitMat, rx, 6.5, z, NC);
      this.columns.push({ i: ci, x, z, s, group: cg, top, stump, drums, collider, hits: 0, state: 'ok', t: 0, ring, halo, arm, hit, glow, tilt: 0, fallDir: 0, debris: [] });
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
    });
    // Fallen ceiling debris around the skylight.
    const rock = M.rock();
    for (let i = 0; i < 18; i++) {
      const r = 0.2 + Math.random() * 0.55, m = addMesh(a, geo().rubble, rock, (Math.random() - 0.5) * 12, r * 0.5, Z(13 + Math.random() * 8));
      m.scale.set(r * 1.3, r * 0.7, r); m.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    }
    // Exit door (to the street) + green exit sign.
    this.doorKind = 'security';
    const d = industrialDoor(this, z1, 0, { kind: 'security', exit: true, hitMat, ownGlow });
    Object.assign(this, { leaves: d.leaves, lockMat: d.lockMat, lockLamp: d.lockLamp, doorCollider: d.collider, doorAnim: d.anim });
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

  // ----- Load-bearing columns -----
  // Nearest standing column within r of (x, z), or null.
  columnNear(x, z, r) {
    let best = null, bd = r * r;
    for (const c of this.columns) {
      if (c.state === 'broken' || c.state === 'falling') continue;
      const d2 = (c.x - x) ** 2 + (c.z - z) ** 2;
      if (d2 < bd) { bd = d2; best = c; }
    }
    return best;
  }
  get standingColumns() { return this.columns.filter((c) => c.state === 'ok' || c.state === 'cracked').length; }
  // A blow to a column: the first one cracks it (it leans, dust pours), the next brings it down.
  // Returns 'cracked' | 'broken' | null.
  hitColumn(c, hits = FIGHT.COL_HITS) {
    if (!c || c.state === 'broken' || c.state === 'falling') return null;
    c.hits++;
    if (c.hits < hits) { c.state = 'cracked'; c.tilt = 0.035 + 0.02 * Math.random(); c.t = 0; return 'cracked'; }
    c.state = 'falling'; c.t = 0;
    c.fallDir = Math.atan2(c.s * 0.3 + (Math.random() - 0.5) * 0.6, Math.random() < 0.5 ? -1 : 1); // into the hall, along z
    // Its hook ring goes with it.
    const i = this.anchors.indexOf(c.hit);
    if (i >= 0) this.anchors.splice(i, 1);
    c.ring.visible = c.halo.visible = c.arm.visible = false;
    return 'broken';
  }
  _updateColumns(dt) {
    for (const c of this.columns) {
      if (c.state === 'cracked') {
        c.t = Math.min(1, c.t + dt * 3);
        c.top.rotation.set(Math.sin(c.fallDir || 0.6) * c.tilt * c.t, 0, c.s * c.tilt * c.t);
      } else if (c.state === 'falling') {
        // The shaft above the stump topples (pivot at the stump), then is replaced by drums on the floor.
        c.t += dt;
        const k = Math.min(1, c.t / 1.05), e = k * k;
        const ax = Math.cos(c.fallDir), az = Math.sin(c.fallDir);
        c.top.rotation.set(az * e * 1.35, 0, -ax * e * 1.35);
        c.top.position.y = -0.6 * e;
        if (k >= 1) {
          c.state = 'broken';
          c.top.visible = false; c.stump.visible = true;
          c.drums.forEach((dm, k2) => {
            const dist = 1.6 + k2 * 1.25, side = (k2 % 2 ? 1 : -1) * 0.35;
            const px = c.x + Math.sin(c.fallDir) * dist + Math.cos(c.fallDir) * side, pz = c.z + Math.cos(c.fallDir) * dist - Math.sin(c.fallDir) * side;
            dm.position.set(px, 0.6, pz);
            dm.rotation.set(Math.PI / 2, c.fallDir + (Math.random() - 0.5) * 0.5, 0, 'YXZ');
            dm.rotation.z = 0;
            dm.visible = true;
            const col = box(px - 0.62, px + 0.62, pz - 0.62, pz + 0.62, { top: 1.2 });
            this.colliders.push(col);
            c.debris.push(col);
          });
        }
      }
    }
  }
  get beamLanded() { return this.beam.t >= 1; }

  openService(on) { this.serviceDoor.want = on ? 1 : 0; }

  update(dt, t) {
    this._updateDoor(dt);
    this._updateSeal(dt);
    updateServiceDoor(this.serviceDoor, dt);
    this._updateColumns(dt);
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
    if (i < ROOM.COUNT && i >= chapterCount()) return null;        // past the last room of a short chapter
    if (i === ROOM.COUNT && !isCampaign()) return null;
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
    setZones([]);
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

  // Point the spotlight pool at the current section: 3 exhibit rooms, quiz board, door, key, centrepiece;
  // and hand its dark zones (aisles, transept bays, storage alcoves) to the ambient-occlusion field.
  focus(i) {
    this.current = i;
    const r = this.rooms.get(i);
    this.spots.forEach((s) => { s.intensity = 0; s.userData.base = 0; s.distance = 18; s.penumbra = 0.65; s.decay = 2; });
    if (!r || r.arena) { setZones([]); if (r) r.focusSpots(this.spots, this.alarm); return; }
    setZones(r.zones);
    const Z = (d) => r.Z(d);
    const set = (k, p, t, i, ang, col) => { const s = this.spots[k]; s.position.copy(p); s.target.position.copy(t); s.userData.base = s.intensity = i; s.angle = ang; s.color.setHex(col); };
    for (let k = 0; k < 3; k++) {
      const e = r.exhibits[k];
      if (e) set(k, e.light, e.target, 30, 0.44, 0xfff0dc);
      else { const [x, d] = r.slotPos(k); set(k, V(x, HS - 0.3, Z(d)), V(x * 1.3, 0, Z(d)), 18, 0.7, 0xffe2c0); }
    }
    const tz = Z(TERMINAL[1]);
    set(3, V(TERMINAL[0], H - 0.4, tz + 2.2), V(TERMINAL[0], UP + 1.2, tz), 22, 0.4, 0xffd8a0);
    set(4, V(0, H - 0.4, r.z1 + 3.0), V(0, UP + 1.4, r.z1), 32, 0.5, 0xcfe0ff);
    this.aimKeySpot(r);
    // Spot 6: the bronze centrepiece at the crossing, from high in the clerestory (in the atrium: a cold
    // moonbeam through the skylight, its shaft crossing the whole height of the hall).
    if (r.first) { set(6, V(0, HA - 0.6, Z(r.L.CROSS_D - 3.2)), V(0, 1.3, Z(r.L.CROSS_D)), 120, 0.34, 0xcfdcff); this.spots[6].distance = 26; }
    else set(6, V(0, H - 0.4, Z(r.L.CROSS_D - 4.5)), V(0, 1.3, Z(r.L.CROSS_D)), 34, 0.36, 0xffe8c8);
    this.alarm.position.set(0, H - 0.6, Z(MZ + 3));
  }
  // Spot 5: a dim pool at the far end of the nave while the key is hidden or waiting in its open drawer
  // (it never points at the drawer: the player has to find it), the anchor ring once it is taken.
  aimKeySpot(r = this.rooms.get(this.current)) {
    if (!r || r.arena) return;
    const s = this.spots[5], ks = r.keyState;
    s.distance = 18; s.penumbra = 0.65; s.decay = 2;
    if (ks === 'taken') {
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
    if (i >= chapterCount() && !isCampaign()) return UP;          // the freight lift beyond a chapter's last door
    return i < ROOM.COUNT ? sectionGround(i, x, z) : arenaGround(x, z);
  }
  surfaceAt(x, z) {
    for (const t of [this.front, this.exterior]) if (t && t.contains(x, z)) return t.surfaceAt(x, z);
    const i = Math.floor(-z / D), d = -z - Math.min(i, ROOM.COUNT) * D;
    if (i > 0 && d > LAND * 0.3 && d < ST && Math.abs(x) < 1.2) return 'carpet';
    const cross = (this.rooms.get(i)?.L || L0).CROSS_D;
    if (i < ROOM.COUNT && Math.abs(x) < 1.3 && d > ST + 0.6 && d < MZ - 0.6 && Math.abs(d - cross) > 2.5) return 'carpet';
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
  levers() { const r = this.rooms.get(this.current); return r?.levers || []; }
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

export const LAYOUT = { TERMINAL, KEY_D, ANCHOR, LANDING_D, MZ, MZF, ST, LAND, CX, GX, OX, RXC, CROSS_D: L0.CROSS_D, UP, AH, AD, COLS, HS, HA, WK, HG };
