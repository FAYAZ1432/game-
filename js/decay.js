// Decay layer: what years of neglect leave in a closed building (original, procedural, no image assets).
//  - Service pipes and a cable tray under the aisle ceilings, on riveted brackets (corridors only; the atrium
//    has no aisle ceilings).
//  - Water-leak streaks and grime running down the walls (high up, above every opening).
//  - Floor litter: loose papers, broken glass, dust and dirt patches, a few stains.
//  - Hazard tape on the floor in front of the upper door.
// Cost per section: 6 InstancedMeshes + 1 tape plane, all sharing 3 module-level materials and one atlas
// texture (never recompiled, never re-uploaded). Counts scale with the quality preset.
import * as THREE from 'three';
import { mulberry32 } from './runplan.js';

// ---------- One 1024x1024 atlas, 4 cells (2x2): leak streak, paper, dirt patch, glass shards ----------
let ATLAS = null;
function atlas() {
  if (ATLAS) return ATLAS;
  const S = 1024, H = S / 2, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), R = mulberry32(4242);
  // Cell 0 (top-left): rusty water streaks fading downward, transparent background.
  for (let i = 0; i < 9; i++) {
    const x = 40 + R() * (H - 80), w = 6 + R() * 26, l = H * (0.45 + R() * 0.55);
    const gr = g.createLinearGradient(0, 0, 0, l);
    gr.addColorStop(0, `rgba(${70 + R() * 30 | 0},${45 + R() * 15 | 0},${25 | 0},0.75)`);
    gr.addColorStop(0.5, 'rgba(60,44,30,0.35)'); gr.addColorStop(1, 'rgba(50,40,30,0)');
    g.fillStyle = gr; g.beginPath(); g.moveTo(x, 0);
    for (let y = 0; y <= l; y += 16) g.lineTo(x + Math.sin(y * 0.05 + i) * 3 + (R() - 0.5) * 2, y);
    g.lineTo(x + w, l); for (let y = l; y >= 0; y -= 16) g.lineTo(x + w + Math.sin(y * 0.04 + i) * 3, y); g.fill();
  }
  const top = g.createLinearGradient(0, 0, 0, 60); top.addColorStop(0, 'rgba(40,30,20,0.6)'); top.addColorStop(1, 'rgba(40,30,20,0)');
  g.fillStyle = top; g.fillRect(0, 0, H, 60);
  // Cell 1 (top-right): a sheet of paper, creased, printed lines, yellowed.
  g.save(); g.translate(H, 0);
  g.fillStyle = '#d9d2bf'; g.fillRect(70, 40, H - 140, H - 80);
  g.fillStyle = 'rgba(120,100,60,0.25)'; g.fillRect(70, 40, H - 140, H - 80);
  g.strokeStyle = 'rgba(40,40,40,0.55)'; g.lineWidth = 3;
  for (let y = 90; y < H - 70; y += 22) { g.beginPath(); g.moveTo(100, y); g.lineTo(100 + (H - 200) * (0.5 + R() * 0.5), y); g.stroke(); }
  g.strokeStyle = 'rgba(0,0,0,0.15)'; g.lineWidth = 2; g.beginPath(); g.moveTo(70, H / 2); g.lineTo(H - 70, H / 2 + 6); g.stroke();
  for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(90,70,40,${R() * 0.2})`; g.beginPath(); g.arc(70 + R() * (H - 140), 40 + R() * (H - 80), 4 + R() * 20, 0, 7); g.fill(); }
  g.restore();
  // Cell 2 (bottom-left): dirt / dust patch, soft-edged.
  g.save(); g.translate(0, H);
  for (let i = 0; i < 220; i++) { const a = R() * 7, r = R() * H * 0.42; g.fillStyle = `rgba(${40 + R() * 30 | 0},${34 + R() * 20 | 0},${26 + R() * 14 | 0},${0.04 + R() * 0.09})`; g.beginPath(); g.arc(H / 2 + Math.cos(a) * r, H / 2 + Math.sin(a) * r, 10 + R() * 50, 0, 7); g.fill(); }
  g.restore();
  // Cell 3 (bottom-right): glass shards (pale, sharp polygons).
  g.save(); g.translate(H, H);
  for (let i = 0; i < 26; i++) {
    const cx = 60 + R() * (H - 120), cy = 60 + R() * (H - 120), r = 8 + R() * 34;
    g.fillStyle = `rgba(200,225,230,${0.35 + R() * 0.35})`; g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 1.5;
    g.beginPath(); const n = 3 + (R() * 3 | 0); for (let k = 0; k < n; k++) { const a = (k / n) * 6.28 + R() * 0.8, rr = r * (0.4 + R() * 0.8); g[k ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); }
    g.closePath(); g.fill(); g.stroke();
  }
  g.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  ATLAS = t;
  return t;
}
// Plane geometry with UVs on one atlas cell (shared, never disposed).
const cellGeo = new Map();
function cellPlane(cell) {
  if (cellGeo.has(cell)) return cellGeo.get(cell);
  const g = new THREE.PlaneGeometry(1, 1), uv = g.attributes.uv, cx = cell % 2, cy = cell < 2 ? 1 : 0;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (cx + uv.getX(i)) / 2, (cy + uv.getY(i)) / 2);
  g.userData.shared = true;
  cellGeo.set(cell, g);
  return g;
}
let MATS = null;
function mats() {
  if (MATS) return MATS;
  const decal = new THREE.MeshStandardMaterial({ map: atlas(), transparent: true, depthWrite: false, roughness: 0.95, metalness: 0, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const glassDecal = new THREE.MeshStandardMaterial({ map: atlas(), transparent: true, depthWrite: false, roughness: 0.05, metalness: 0.3, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const pipe = new THREE.MeshStandardMaterial({ color: 0x4b4a45, roughness: 0.55, metalness: 0.8 });
  const tray = new THREE.MeshStandardMaterial({ color: 0x2c3034, roughness: 0.6, metalness: 0.7 });
  const tape = new THREE.MeshStandardMaterial({ color: 0xd9a514, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  MATS = { decal, glassDecal, pipe, tray, tape };
  return MATS;
}
const PIPE_GEO = new THREE.CylinderGeometry(1, 1, 1, 12, 1); PIPE_GEO.rotateX(Math.PI / 2); PIPE_GEO.userData.shared = true;
const BOX_GEO = new THREE.BoxGeometry(1, 1, 1); BOX_GEO.userData.shared = true;
export const DECAY_SHARED = [PIPE_GEO, BOX_GEO];

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _e = new THREE.Euler();
function inst(geo, mat, list, { cast = false, receive = true } = {}) {
  if (!list.length) return null;
  const m = new THREE.InstancedMesh(geo, mat, list.length);
  list.forEach((t, i) => { _e.set(t.rx || 0, t.ry || 0, t.rz || 0); _q.setFromEuler(_e); _p.set(t.x, t.y, t.z); _s.set(t.sx, t.sy, t.sz); m.setMatrixAt(i, _m.compose(_p, _q, _s)); });
  m.instanceMatrix.needsUpdate = true;
  m.castShadow = cast; m.receiveShadow = receive;
  m.computeBoundingSphere();
  m.userData.sharedGeo = true;
  return m;
}

// room: a gallery section. geom: { Z(d), GX, HG, ST, MZ, UP, D, TR, AL, ALC, DOOR_W, first }. q: 0.5 .. 1.
export function buildDecay(room, geom, seed, q = 1) {
  const R = mulberry32(seed), M_ = mats(), out = new THREE.Group();
  out.name = 'decay';
  const { Z, GX, HG, ST, MZ, UP, D, TR, AL, ALC, DOOR_W, first } = geom;
  const inGap = (d) => (d > TR[0] - 0.4 && d < TR[1] + 0.4) || (d > ALC[0] - 0.4 && d < ALC[1] + 0.4);
  // --- pipes + tray under the aisle ceilings ---
  const pipes = [], trays = [];
  if (!first) {
    for (const s of [-1, 1]) {
      const L = MZ - ST - 0.6, dc = (ST + MZ) / 2;
      const runs = [[GX - 0.32, HG - 0.28, 0.09], [GX - 0.55, HG - 0.24, 0.06], [GX - 0.78, HG - 0.3, 0.045]];
      for (const [x, y, r] of runs) pipes.push({ x: s * x, y, z: Z(dc), sx: r, sy: r, sz: L });
      // Flanged joints every ~3 m and brackets every ~2.4 m.
      for (let d = ST + 1.2; d < MZ - 0.6; d += 3.1) for (const [x, y, r] of runs) pipes.push({ x: s * x, y, z: Z(d), sx: r * 1.35, sy: r * 1.35, sz: 0.05 });
      for (let d = ST + 0.8; d < MZ - 0.4; d += 2.4) {
        trays.push({ x: s * (GX - 0.55), y: HG - 0.12, z: Z(d), sx: 0.7, sy: 0.04, sz: 0.06 });
        trays.push({ x: s * (GX - 0.06), y: HG - 0.3, z: Z(d), sx: 0.04, sy: 0.4, sz: 0.06 });
      }
      trays.push({ x: s * (GX - 1.15), y: HG - 0.18, z: Z(dc), sx: 0.36, sy: 0.05, sz: L });   // cable tray
    }
  }
  // --- leak streaks high on the aisle walls (above every opening) and on the nave colonnade side ---
  const leaks = [];
  const nLeak = Math.round(14 * q);
  for (let i = 0; i < nLeak; i++) {
    const s = R() < 0.5 ? -1 : 1, d = ST + 0.8 + R() * (MZ - ST - 1.6);
    if (inGap(d)) continue;
    const h = 1.2 + R() * 1.4, w = 0.5 + R() * 0.9, ytop = first ? 8.5 : HG - 0.05;
    leaks.push({ x: s * (GX - 0.012), y: ytop - h / 2, z: Z(d), sx: w, sy: h, sz: 1, ry: -s * Math.PI / 2 });
  }
  // Upper floor walls (beside the door), higher up.
  for (let i = 0; i < Math.round(4 * q); i++) {
    const s = R() < 0.5 ? -1 : 1, d = MZ + 1 + R() * (D - MZ - 2), h = 1.4 + R() * 1.6;
    leaks.push({ x: s * (GX - 0.012), y: 9 - 0.1 - h / 2, z: Z(d), sx: 0.6 + R() * 0.8, sy: h, sz: 1, ry: -s * Math.PI / 2 });
  }
  // --- floor litter ---
  const papers = [], dirt = [], glass = [];
  const floorAt = (d) => (d > MZ ? UP : 0) + 0.004;
  for (let i = 0; i < Math.round(26 * q); i++) {
    const d = ST + 0.4 + R() * (D - ST - 0.8), x = (R() - 0.5) * 2 * (d > MZ ? GX - 0.4 : GX - 0.3), sz = 0.22 + R() * 0.12;
    papers.push({ x, y: floorAt(d) + 0.002 + R() * 0.002, z: Z(d), sx: sz * 0.78, sy: sz, sz: 1, rx: -Math.PI / 2, rz: R() * 6.28 });
  }
  for (let i = 0; i < Math.round(18 * q); i++) {
    const d = ST + 0.2 + R() * (D - ST - 0.4), x = (R() - 0.5) * 2 * (GX - 0.2), sz = 1.2 + R() * 2.6;
    dirt.push({ x, y: floorAt(d), z: Z(d), sx: sz, sy: sz, sz: 1, rx: -Math.PI / 2, rz: R() * 6.28 });
  }
  for (let i = 0; i < Math.round(7 * q); i++) {
    const d = ST + 1 + R() * (MZ - ST - 2), x = (R() - 0.5) * 2 * (GX - 0.6), sz = 0.6 + R() * 0.7;
    glass.push({ x, y: 0.007, z: Z(d), sx: sz, sy: sz, sz: 1, rx: -Math.PI / 2, rz: R() * 6.28 });
  }
  const add = (m) => { if (m) out.add(m); };
  add(inst(PIPE_GEO, M_.pipe, pipes, { cast: q >= 1 }));
  add(inst(BOX_GEO, M_.tray, trays));
  add(inst(cellPlane(0), M_.decal, leaks, { receive: true }));
  add(inst(cellPlane(1), M_.decal, papers));
  add(inst(cellPlane(2), M_.decal, dirt));
  add(inst(cellPlane(3), M_.glassDecal, glass));
  // Hazard tape across the floor in front of the upper door.
  const tape = new THREE.Mesh(cellTape(), M_.tape);
  tape.rotation.x = -Math.PI / 2; tape.position.set(0, UP + 0.006, Z(D - 1.15));
  tape.scale.set(DOOR_W + 1.0, 0.1, 1); tape.userData.sharedGeo = true; tape.receiveShadow = true;
  out.add(tape);
  room.group.add(out);
  return out;
}
let TAPE = null;
function cellTape() { if (!TAPE) { TAPE = new THREE.PlaneGeometry(1, 1); TAPE.userData.shared = true; } return TAPE; }
