// Gallery: builds/disposes rooms on demand (current + next only), owns doors, seals,
// terminals, exhibit pedestals, the exterior, collision boxes and a fixed spotlight pool
// (constant light count => no shader recompiles when rooms change).
import * as THREE from 'three';
import { ROOM, DOOR } from './config.js';
import { ROOMS, ORGAN_GROUP } from './content.js';
import * as M from './materials.js';
import { V, UNIT, scaleUV, lathe, taperTube, bake, disposeTree } from './geo.js';
import { buildSpecimen, buildOrgans } from './specimens.js';
import { textTexture } from './textures.js';
import { toAr, easeOutCubic, easeInCubic, easeOutBounce } from './util.js';

const { W, D, H, WALL, DOOR_W, DOOR_H } = ROOM;
const HALF = WALL / 2;
const SLOTS = [[-4.4, 4.6], [4.4, 4.6], [-4.4, 12.6], [4.4, 12.6]];
const TERMINAL = [DOOR_W / 2 + 1.25, D - 1.1]; // quiz board stands beside the exit door
const hitMat = new THREE.MeshBasicMaterial({ visible: false });

// ---------- Shared architectural geometry ----------
const GEO = {};
function geo() {
  if (GEO.floor) return GEO;
  GEO.floor = scaleUV(new THREE.PlaneGeometry(W, D).rotateX(-Math.PI / 2), W / 4, D / 4);
  GEO.ceil = scaleUV(new THREE.PlaneGeometry(W, D).rotateX(Math.PI / 2), W / 5, D / 5);
  GEO.side = scaleUV(new THREE.BoxGeometry(WALL, H, D), D / 6, H / 6);
  const segW = (W - DOOR_W) / 2;
  GEO.endSeg = scaleUV(new THREE.BoxGeometry(segW, H, HALF), segW / 6, H / 6);
  GEO.endFull = scaleUV(new THREE.BoxGeometry(W, H, HALF), W / 6, H / 6);
  GEO.lintel = scaleUV(new THREE.BoxGeometry(DOOR_W, H - DOOR_H, HALF), DOOR_W / 6, (H - DOOR_H) / 6);
  GEO.leaf = new THREE.BoxGeometry(DOOR_W / 2, DOOR_H, 0.12);
  GEO.frameV = new THREE.BoxGeometry(0.22, DOOR_H + 0.22, WALL + 0.12);
  GEO.frameH = new THREE.BoxGeometry(DOOR_W + 0.44, 0.22, WALL + 0.12);
  GEO.shutter = scaleUV(new THREE.BoxGeometry(DOOR_W + 0.2, DOOR_H + 0.1, 0.08), 1, 3);
  GEO.strip = new THREE.BoxGeometry(0.05, 0.04, D - 0.6);
  GEO.pillar = new THREE.BoxGeometry(0.6, H, 0.6);
  GEO.pedestal = lathe([[0.5, 0], [0.52, 0.05], [0.42, 0.12], [0.38, 0.5], [0.4, 0.88], [0.5, 0.95], [0.5, 1.0], [0, 1.0]], { alongZ: false, segments: 48, samples: 30 });
  GEO.ring = new THREE.TorusGeometry(0.47, 0.015, 8, 64).rotateX(Math.PI / 2);
  GEO.disc = new THREE.CylinderGeometry(0.44, 0.44, 0.03, 48);
  GEO.lampHouse = new THREE.CylinderGeometry(0.18, 0.32, 0.3, 24, 1, true);
  GEO.lampDisc = new THREE.CircleGeometry(0.3, 24).rotateX(Math.PI / 2);
  GEO.beam = new THREE.CylinderGeometry(0.04, 0.04, 1, 8);
  GEO.plaque = new THREE.PlaneGeometry(0.72, 0.24);
  GEO.sign = new THREE.PlaneGeometry(5.2, 1.3);
  GEO.hitbox = new THREE.BoxGeometry(1.2, 2.2, 1.2);
  GEO.doorHit = new THREE.BoxGeometry(DOOR_W, DOOR_H, 0.4);
  GEO.rubble = new THREE.DodecahedronGeometry(1, 0);
  GEO.stripe = new THREE.PlaneGeometry(DOOR_W / 2 - 0.1, 0.12);
  GEO.lockLamp = new THREE.SphereGeometry(0.11, 16, 12);
  Object.values(GEO).forEach((g) => { g.userData.shared = true; });
  return GEO;
}

// Box collider helper (XZ AABB).
const box = (minX, maxX, minZ, maxZ, extra = {}) => ({ minX, maxX, minZ, maxZ, ...extra });

function addMesh(parent, g, mat, x, y, z, { cast = true, receive = true, shared = true } = {}) {
  const m = new THREE.Mesh(g, mat);
  m.position.set(x, y, z);
  m.castShadow = cast; m.receiveShadow = receive;
  if (shared) m.userData.sharedGeo = true;
  parent.add(m);
  return m;
}

function ownGlow(color, intensity) {
  return new THREE.MeshStandardMaterial({ color: 0x050505, emissive: new THREE.Color(color), emissiveIntensity: intensity, roughness: 0.4 });
}

// ---------- Room ----------
class Room {
  constructor(index, gallery) {
    this.index = index;
    this.def = ROOMS[index];
    this.z0 = -index * D;
    this.z1 = -(index + 1) * D;
    this.zc = (this.z0 + this.z1) / 2;
    this.group = new THREE.Group();
    this.group.name = 'room' + index;
    this.colliders = [];
    this.hits = [];
    this.exhibits = [];
    this.lamps = [];
    this.ownMats = [];
    this.last = index === ROOM.COUNT - 1;
    this._build(gallery);
  }

  own(m) { this.ownMats.push(m); return m; }

  _build(gallery) {
    const G = geo(), grp = this.group, z0 = this.z0, z1 = this.z1, zc = this.zc;
    const accent = this.def.accent;
    const wallM = M.wall(), floorM = M.floor();
    addMesh(grp, G.floor, floorM, 0, 0, zc, { cast: false });
    addMesh(grp, G.ceil, M.ceiling(), 0, H, zc, { cast: false });
    addMesh(grp, G.side, wallM, -W / 2 - HALF, H / 2, zc);
    addMesh(grp, G.side, wallM, W / 2 + HALF, H / 2, zc);
    this.colliders.push(box(-W / 2 - WALL, -W / 2, z1, z0, { wall: true }), box(W / 2, W / 2 + WALL, z1, z0, { wall: true }));

    // Near wall (solid in room 0, doorway elsewhere) + far wall with doorway.
    const segW = (W - DOOR_W) / 2, segX = DOOR_W / 2 + segW / 2;
    const nz = z0 - HALF / 2, fz = z1 + HALF / 2;
    {
      // Every room (including room 0, the gallery entrance) has a doorway + hidden shutter in its near wall.
      for (const s of [-1, 1]) addMesh(grp, G.endSeg, wallM, s * segX, H / 2, nz);
      addMesh(grp, G.lintel, wallM, 0, DOOR_H + (H - DOOR_H) / 2, nz);
      this.colliders.push(box(-W / 2, -DOOR_W / 2, z0 - HALF, z0 + HALF, { wall: true }), box(DOOR_W / 2, W / 2, z0 - HALF, z0 + HALF, { wall: true }));
      this._buildShutter(nz);
    }
    for (const s of [-1, 1]) addMesh(grp, G.endSeg, wallM, s * segX, H / 2, fz);
    addMesh(grp, G.lintel, wallM, 0, DOOR_H + (H - DOOR_H) / 2, fz);
    this.colliders.push(box(-W / 2, -DOOR_W / 2, z1 - HALF, z1 + HALF, { wall: true }), box(DOOR_W / 2, W / 2, z1 - HALF, z1 + HALF, { wall: true }));

    // Corner pillars, ceiling beams, floor guide strips (accent glow).
    const stripM = M.glow(accent, 0.8);
    for (const s of [-1, 1]) {
      for (const z of [z0 - 0.3, z1 + 0.3, zc]) addMesh(grp, G.pillar, M.metal(0x15181b, 0.5), s * (W / 2 - 0.3), H / 2, z);
      addMesh(grp, G.strip, stripM, s * (W / 2 - 0.05), 0.04, zc, { cast: false });
    }
    for (let k = 0; k < 4; k++) {
      const b = addMesh(grp, G.beam, M.metal(0x101214, 0.6), 0, H - 0.25, z0 - 2 - k * 4.6, { cast: false });
      b.rotation.z = Math.PI / 2; b.scale.set(3, W, 3);
    }

    this._buildDoor(fz);
    this._buildSign(fz);
    this._buildTerminal();
    this.def.exhibits.forEach((ex, i) => this._buildExhibit(ex, i));
    if (this.last) this._buildExitDecor(fz);
  }

  _buildShutter(nz) {
    const G = geo();
    this.shutter = addMesh(this.group, G.shutter, M.shutter(), 0, DOOR_H + 1.9, nz);
    this.sealed = false;
    this.sealT = 0;
    // Pre-built rubble pile (revealed on seal).
    const pile = new THREE.Group();
    for (let i = 0; i < 26; i++) {
      const r = 0.18 + Math.random() * 0.4;
      const m = new THREE.Mesh(G.rubble, M.rock());
      m.position.set((Math.random() - 0.5) * (DOOR_W + 1.6), r * 0.6 + Math.random() * Math.max(0, 1.2 - Math.abs(m.position.x)) * 0.8, nz - 0.3 - Math.random() * 1.4);
      m.scale.set(r, r * 0.75, r);
      m.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      m.castShadow = m.receiveShadow = true;
      m.userData.sharedGeo = true;
      pile.add(m);
    }
    pile.visible = false;
    pile.scale.y = 0.01;
    this.rubble = pile;
    this.group.add(pile);
  }

  _buildDoor(fz) {
    const G = geo(), grp = this.group;
    const frameM = M.metal(0x2a2f34, 0.3);
    for (const s of [-1, 1]) addMesh(grp, G.frameV, frameM, s * (DOOR_W / 2 + 0.11), DOOR_H / 2, this.z1);
    addMesh(grp, G.frameH, frameM, 0, DOOR_H + 0.11, this.z1);
    const leafM = this.last ? M.metal(0x3a2a1a, 0.38) : M.metal(0x30363c, 0.34);
    const stripeM = M.glow(0xffb000, 0.9);
    this.leaves = [];
    for (const s of [-1, 1]) {
      const leaf = new THREE.Group();
      leaf.position.set(s * DOOR_W / 4, DOOR_H / 2, this.z1 + 0.12);
      addMesh(leaf, G.leaf, leafM, 0, 0, 0);
      for (const y of [-1.1, 1.1]) { const st = addMesh(leaf, G.stripe, stripeM, 0, y, 0.065, { cast: false }); st.rotation.z = s * 0.0; }
      // rivets/handle
      addMesh(leaf, UNIT.cyl, M.brass(), -s * (DOOR_W / 4 - 0.15), 0, 0.08).scale.set(0.04, 0.6, 0.04);
      leaf.userData.base = s * DOOR_W / 4;
      grp.add(leaf);
      this.leaves.push(leaf);
    }
    this.lockMat = this.own(ownGlow(0xff2020, 3));
    this.lockLamp = addMesh(grp, G.lockLamp, this.lockMat, 0, DOOR_H + 0.42, this.z1 + 0.2, { cast: false });
    this.doorT = 0;
    this.doorState = 'locked'; // locked | opening | open | closed-sealed
    this.doorCollider = box(-DOOR_W / 2, DOOR_W / 2, this.z1 - 0.05, this.z1 + 0.22, { door: true });
    this.colliders.push(this.doorCollider);
    const hit = addMesh(grp, G.doorHit, hitMat, 0, DOOR_H / 2, this.z1 + 0.3, { cast: false });
    hit.userData.interact = { type: 'door', room: this };
    this.hits.push(hit);
  }

  _buildSign(fz) {
    const n = this.index + 1;
    const tex = textTexture([
      { text: this.last ? 'المخرج' : `الغرفة ${toAr(n)} من ${toAr(ROOM.COUNT)}`, size: 54, color: '#' + this.def.accent.toString(16).padStart(6, '0'), weight: 900 },
      { text: this.def.title, size: 72, weight: 900 },
    ], { w: 1024, h: 256, border: null, bg: 'rgba(4,6,8,0.85)' });
    const mat = this.own(new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.6, roughness: 0.6 }));
    mat.userData.ownTexture = tex;
    const sign = addMesh(this.group, geo().sign, mat, 0, DOOR_H + 1.35, fz + HALF / 2 + 0.02, { cast: false });
    sign.userData.sharedGeo = true;
  }

  _buildTerminal() {
    const grp = this.group, x = TERMINAL[0], z = this.z0 - TERMINAL[1];
    const t = new THREE.Group();
    t.position.set(x, 0, z);
    const kiosk = new THREE.Group();
    const body = lathe([[0.45, 0], [0.42, 0.08], [0.22, 0.2], [0.18, 0.9], [0.25, 1.0], [0, 1.0]], { alongZ: false, segments: 32 });
    kiosk.add(new THREE.Mesh(body, M.metal(0x1d2226, 0.35)));
    const head = new THREE.Mesh(UNIT.box, M.metal(0x23292e, 0.3));
    head.position.set(0, 1.25, 0); head.scale.set(1.0, 0.7, 0.12); head.rotation.x = -0.35;
    kiosk.add(head);
    const baked = bake(kiosk);
    t.add(baked);
    // Screen faces the entrance (+Z) and the exit (-Z): two-sided via two planes.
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
    grp.add(t);
    this.terminal = t;
    this.colliders.push(box(x - 0.55, x + 0.55, z - 0.55, z + 0.55));
    const hit = addMesh(t, geo().hitbox, hitMat, 0, 1.1, 0, { cast: false });
    hit.userData.interact = { type: 'terminal', room: this };
    this.hits.push(hit);
    this.quizState = 'locked'; // locked | ready | solved
    this.drawScreen();
  }

  drawScreen() {
    const g = this.screenCanvas.getContext('2d');
    const w = 512, h = 320;
    const viewed = this.exhibits.filter((e) => e.viewed).length, total = this.def.exhibits.length;
    const state = this.quizState;
    g.fillStyle = state === 'solved' ? '#062a18' : state === 'ready' ? '#2a1c04' : '#160608';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = state === 'solved' ? '#4dff9a' : state === 'ready' ? '#ffb547' : '#ff4d4d';
    g.lineWidth = 8; g.strokeRect(10, 10, w - 20, h - 20);
    g.direction = 'rtl'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#e8efe9';
    g.font = '900 40px Cairo, Tahoma, sans-serif';
    g.fillText('لوحة الأسئلة', w / 2, 70);
    g.font = '700 30px Cairo, Tahoma, sans-serif';
    g.fillStyle = g.strokeStyle;
    const msg = state === 'solved' ? '✔ تم فتح الباب' : state === 'ready' ? 'انقر لبدء الأسئلة' : `اطّلع على المعروضات ${toAr(viewed)}/${toAr(total)}`;
    g.fillText(msg, w / 2, 160);
    g.font = '400 24px Cairo, Tahoma, sans-serif';
    g.fillStyle = '#8fa39a';
    g.fillText(this.def.title, w / 2, 240, w - 60);
    if (this.screenTex) this.screenTex.needsUpdate = true;
  }

  _buildExhibit(def, i) {
    const G = geo(), grp = this.group;
    const [sx, sz] = SLOTS[i];
    const x = sx, z = this.z0 - sz;
    const ped = new THREE.Group();
    ped.position.set(x, 0, z);
    addMesh(ped, G.pedestal, M.marble(), 0, 0, 0);
    addMesh(ped, G.ring, M.glow(this.def.accent, 1.0), 0, 1.0, 0, { cast: false });
    const turntable = new THREE.Group();
    turntable.position.y = 1.0;
    addMesh(turntable, G.disc, M.metal(0x0e1012, 0.25), 0, 0.015, 0);
    const spec = buildSpecimen(def.kind, def.opts || {}, def.kind === 'board' ? 1 : def.kind === 'pupa' ? 0.95 : 1.25);
    spec.position.y = 0.03;
    turntable.add(spec);
    ped.add(turntable);
    // Name plaque angled toward the aisle.
    const tex = textTexture([{ text: def.name, size: 64, weight: 900 }, { text: def.group, size: 40, color: '#5ef0b6' }], { w: 768, h: 256, border: '#b08d57', bg: 'rgba(10,10,10,0.92)' });
    const pm = this.own(new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.18, roughness: 0.5, metalness: 0.2 }));
    pm.userData.ownTexture = tex;
    const plaque = addMesh(ped, G.plaque, pm, -Math.sign(x) * 0.0, 0.75, 0, { cast: false });
    const face = -Math.sign(x);
    plaque.position.set(face * 0.47, 0.72, 0);
    plaque.rotation.set(0, face * Math.PI / 2, 0);
    plaque.rotateX(-0.5);
    // Ceiling lamp housing
    const lampM = this.own(ownGlow(0xfff2d8, 3));
    const lamp = new THREE.Group();
    lamp.position.set(x + face * 1.2, H - 0.35, z + 0.8);
    addMesh(lamp, G.lampHouse, M.metal(0x111315, 0.5), 0, 0, 0, { cast: false });
    addMesh(lamp, G.lampDisc, lampM, 0, -0.14, 0, { cast: false });
    grp.add(lamp);
    this.lamps.push({ mat: lampM, base: 3, flicker: Math.random() < 0.35 });
    grp.add(ped);
    this.colliders.push(box(x - 0.6, x + 0.6, z - 0.6, z + 0.6));
    const hit = addMesh(ped, G.hitbox, hitMat, 0, 1.2, 0, { cast: false });
    spec.children.forEach((m) => { m.userData.orig = m.material; });
    const ex = { def, ped, turntable, spec, spin: def.kind !== 'board', viewed: false, light: lamp.position.clone(), target: V(x, 1.25, z), hit, layer: 0, organs: null, dissectable: def.kind !== 'board' };
    hit.userData.interact = { type: 'exhibit', room: this, exhibit: ex };
    this.hits.push(hit);
    this.exhibits.push(ex);
  }

  _buildExitDecor(fz) {
    // Green EXIT sign over the last door.
    const tex = textTexture([{ text: 'مَخرج ←', size: 90, color: '#4dff9a', weight: 900 }], { w: 512, h: 160, border: '#4dff9a', bg: 'rgba(0,20,8,0.95)' });
    const mat = this.own(new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    mat.userData.ownTexture = tex;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.44), mat);
    m.position.set(0, DOOR_H + 0.42, this.z1 + 0.3);
    this.group.add(m);
    this.lockLamp.position.x = 1.2;
  }

  // Dissection layers: 0 = exoskeleton, 1 = translucent shell + organs, 2 = organs only.
  setLayer(ex, layer) {
    if (!ex.dissectable) layer = 0;
    if (layer > 0 && !ex.organs) {
      ex.organs = buildOrgans(ex.spec.userData.spine, ex.spec.userData.size, ORGAN_GROUP[ex.def.kind] || 'insect');
      ex.organs.position.copy(ex.spec.position);
      ex.spec.parent.add(ex.organs);
    }
    const ghost = M.glass(0x9fe8ff, 0.12);
    ex.spec.children.forEach((m) => { m.material = layer === 0 ? m.userData.orig : ghost; m.visible = layer < 2; m.castShadow = layer === 0; });
    if (ex.organs) ex.organs.visible = layer > 0;
    ex.layer = layer;
  }
  setXray(on) { this.exhibits.forEach((e) => { if (e.layer !== 2) this.setLayer(e, on ? 1 : 0); }); }

  // ----- state changes -----
  markViewed(ex) {
    if (ex.viewed) return false;
    ex.viewed = true;
    if (this.exhibits.every((e) => e.viewed) && this.quizState === 'locked') this.quizState = 'ready';
    this.drawScreen();
    return true;
  }
  get allViewed() { return this.exhibits.every((e) => e.viewed); }
  setSolved() { this.quizState = 'solved'; this.drawScreen(); }
  resetQuiz() { if (this.quizState === 'solved') this.quizState = this.allViewed ? 'ready' : 'locked'; this.drawScreen(); }

  openDoor() { this.doorState = 'opening'; this.doorT = 0; this.lockMat.emissive.setHex(0xffb000); }
  closeDoorInstant() {
    this.doorState = 'locked'; this.doorT = 0; this.lockMat.emissive.setHex(0xff2020);
    this.leaves.forEach((l) => { l.position.x = l.userData.base; });
    if (!this.colliders.includes(this.doorCollider)) this.colliders.push(this.doorCollider);
  }
  slamDoor() { this.doorState = 'slam'; this.slamT = 0; }
  seal() { if (!this.shutter || this.sealed) return; this.sealed = true; this.sealT = 0; this.rubble.visible = true; this.colliders.push(box(-DOOR_W / 2, DOOR_W / 2, this.z0 - 0.6, this.z0 + 0.1, { seal: true })); }

  update(dt, t) {
    for (const e of this.exhibits) if (e.spin) e.turntable.rotation.y += dt * 0.25;
    for (const l of this.lamps) if (l.flicker) l.mat.emissiveIntensity = l.base * (Math.sin(t * 13 + this.index) > 0.93 || Math.sin(t * 2.7) > 0.985 ? 0.15 : 1);
    if (this.doorState === 'opening') {
      this.doorT = Math.min(1, this.doorT + dt / DOOR.OPEN_TIME);
      const k = easeOutCubic(this.doorT);
      this.leaves.forEach((l) => { l.position.x = l.userData.base + Math.sign(l.userData.base) * k * (DOOR_W / 2 + 0.05); });
      if (this.doorT > 0.8) { const i = this.colliders.indexOf(this.doorCollider); if (i >= 0) this.colliders.splice(i, 1); }
      if (this.doorT >= 1) { this.doorState = 'open'; this.lockMat.emissive.setHex(0x20ff60); }
    } else if (this.doorState === 'slam') {
      this.slamT = Math.min(1, this.slamT + dt / DOOR.SEAL_TIME);
      const k = easeInCubic(this.slamT);
      this.leaves.forEach((l) => { l.position.x = l.userData.base + Math.sign(l.userData.base) * (1 - k) * (DOOR_W / 2 + 0.05); });
      if (this.slamT >= 1) { this.doorState = 'sealed'; this.lockMat.emissive.setHex(0xff2020); if (!this.colliders.includes(this.doorCollider)) this.colliders.push(this.doorCollider); }
    }
    if (this.shutter && this.sealed && this.sealT < 1) {
      this.sealT = Math.min(1, this.sealT + dt / DOOR.SEAL_TIME);
      const k = easeOutBounce(this.sealT);
      this.shutter.position.y = lerpN(DOOR_H + 1.9, DOOR_H / 2 + 0.05, k);
      this.rubble.scale.y = Math.max(0.01, easeOutCubic(Math.min(1, this.sealT * 1.2)));
    }
  }

  dispose() {
    disposeTree(this.group);
    this.ownMats.forEach((m) => { if (m.userData.ownTexture) m.userData.ownTexture.dispose(); m.dispose(); });
    this.group.removeFromParent();
  }
}
const lerpN = (a, b, t) => a + (b - a) * t;

// ---------- Exterior (built for the final escape) ----------
class Exterior {
  // front=false: escape field behind the last room. front=true: approach field before the entrance.
  constructor(front = false) {
    this.front = front;
    this.group = new THREE.Group();
    this.z = front ? 0 : -ROOM.COUNT * D; // world z of the facade plane
    this.colliders = [];
    this.ownMats = [];
    this.collapsed = false;
    this._build();
  }
  _build() {
    const z = 0, grp = this.group; // built in local space (outside = -z), then placed/rotated
    const groundG = new THREE.PlaneGeometry(90, 70, 40, 30).rotateX(-Math.PI / 2);
    const pos = groundG.attributes.position;
    for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), zz = pos.getZ(i); const d = Math.hypot(x, zz + 35); pos.setY(i, d > 12 ? Math.sin(x * 0.3) * Math.cos(zz * 0.25) * 0.4 + (d - 12) * 0.02 : 0); }
    groundG.computeVertexNormals();
    scaleUV(groundG, 12, 10);
    const ground = new THREE.Mesh(groundG, M.ground());
    ground.position.set(0, -0.01, z - 35);
    ground.receiveShadow = true;
    grp.add(ground);
    // Path of stone slabs toward safety
    for (let i = 0; i < 14; i++) {
      const s = new THREE.Mesh(UNIT.box, M.rock());
      s.position.set(Math.sin(i * 0.6) * 0.4, 0.02, z - 2 - i * 1.6);
      s.scale.set(1.6, 0.06, 1.1); s.rotation.y = Math.sin(i) * 0.15; s.receiveShadow = true;
      s.userData.sharedGeo = true;
      grp.add(s);
    }
    // Facade (exterior face of the gallery) with a doorway.
    this.facade = new THREE.Group();
    const fw = 44, fh = 11, depth = 0.6;
    const facM = M.wall();
    const parts = [[-(fw / 2 + DOOR_W / 2) / 2 - 0.0, (fw / 2 - DOOR_W / 2)], [(fw / 2 + DOOR_W / 2) / 2, (fw / 2 - DOOR_W / 2)]];
    this.facadePieces = [];
    for (const [cx, w] of parts) {
      const m = new THREE.Mesh(scaleUV(new THREE.BoxGeometry(w, fh, depth), w / 6, fh / 6), facM);
      m.position.set(cx, fh / 2, z - depth / 2 - 0.0);
      m.castShadow = m.receiveShadow = true;
      this.facade.add(m); this.facadePieces.push(m);
    }
    const top = new THREE.Mesh(scaleUV(new THREE.BoxGeometry(DOOR_W, fh - DOOR_H, depth), 1, 1), facM);
    top.position.set(0, DOOR_H + (fh - DOOR_H) / 2, z - depth / 2);
    top.castShadow = true;
    this.facade.add(top); this.facadePieces.push(top);
    // Roof cornice + columns
    const corn = new THREE.Mesh(new THREE.BoxGeometry(fw + 1, 0.6, 1.4), M.metal(0x1a1d20, 0.6));
    corn.position.set(0, fh + 0.3, z - 0.5);
    this.facade.add(corn); this.facadePieces.push(corn);
    for (let i = -3; i <= 3; i++) {
      if (i === 0) continue;
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.4, fh, 20), M.marble());
      c.position.set(i * 3.2, fh / 2, z - depth - 0.4);
      c.castShadow = true;
      this.facade.add(c); this.facadePieces.push(c);
    }
    const tex = textTexture([{ text: 'معرض المفصليات', size: 110, weight: 900, color: '#e8efe9' }], { w: 1024, h: 200, bg: 'rgba(0,0,0,0)', border: null });
    const sm = new THREE.MeshStandardMaterial({ map: tex, transparent: true, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.25 });
    this.ownMats.push(sm); sm.userData.ownTexture = tex;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.75), sm);
    sign.position.set(0, fh - 1.6, z - depth - 0.02);
    sign.rotation.y = Math.PI;
    this.facade.add(sign); this.facadePieces.push(sign);
    grp.add(this.facade);
    // Dead trees (merged into a single mesh).
    const treeG = new THREE.Group(), bark = M.chitin(0x1a1410, { rough: 0.95, clear: 0, bump: 1.5 });
    const branch = (p, dir, len, r, depthN) => {
      const e = p.clone().addScaledVector(dir, len);
      const mid = p.clone().lerp(e, 0.5).add(V((Math.random() - 0.5) * 0.3, 0, (Math.random() - 0.5) * 0.3));
      treeG.add(new THREE.Mesh(taperTube([p, mid, e], (t) => r * (1 - t * 0.6), { tubular: 6, radial: 6 }), bark));
      if (depthN > 0) for (let k = 0; k < 2; k++) {
        const nd = dir.clone().add(V((Math.random() - 0.5) * 1.4, 0.3 + Math.random() * 0.3, (Math.random() - 0.5) * 1.4)).normalize();
        branch(e, nd, len * 0.68, r * 0.55, depthN - 1);
      }
    };
    [[-9, -8], [8, -12], [-14, -20], [12, -24], [-5, -30], [16, -6], [-18, -10]].forEach(([x, zz]) => branch(V(x, 0, z + zz), V(0, 1, 0), 2.6 + Math.random(), 0.22, 3));
    grp.add(bake(treeG));
    // Invisible bounds so the player stays on the escape field.
    this.colliders.push(box(-24, -22, z - 60, z), box(22, 24, z - 60, z), box(-24, 24, z - 62, z - 60));
    this.colliders.push(box(-22, -DOOR_W / 2, z - 0.7, z), box(DOOR_W / 2, 22, z - 0.7, z));
    // Place the field in the world and convert colliders to world space.
    this.group.position.z = this.z;
    if (this.front) this.group.rotation.y = Math.PI;
    this.colliders = this.colliders.map((c) => this.front
      ? box(-c.maxX, -c.minX, this.z - c.maxZ, this.z - c.minZ)
      : box(c.minX, c.maxX, c.minZ + this.z, c.maxZ + this.z));
    this.collapseT = -1;
  }
  startCollapse() { this.collapseT = 0; this.colliders.push(box(-DOOR_W / 2, DOOR_W / 2, this.z - 1.2, this.z, { seal: true })); }
  update(dt) {
    if (this.collapseT < 0 || this.collapseT > 6) return;
    this.collapseT += dt;
    const k = easeInCubic(Math.min(1, this.collapseT / 4));
    this.facadePieces.forEach((p, i) => {
      p.position.y -= dt * k * (3 + (i % 3)) ;
      p.rotation.x += dt * k * 0.12 * ((i % 2) ? 1 : -1);
      p.rotation.z += dt * k * 0.05 * ((i % 3) - 1);
    });
  }
  dispose() {
    disposeTree(this.group);
    this.ownMats.forEach((m) => { if (m.userData.ownTexture) m.userData.ownTexture.dispose(); m.dispose(); });
    this.group.removeFromParent();
  }
}

// ---------- Gallery manager ----------
export class Gallery {
  constructor(engine) {
    this.engine = engine;
    this.scene = engine.scene;
    this.rooms = new Map();
    this.exterior = null;
    // Fixed light rig.
    this.hemi = new THREE.HemisphereLight(0x8aa0b0, 0x1a1410, 0.1);
    this.scene.add(this.hemi);
    this.spots = [];
    for (let i = 0; i < 7; i++) {
      const s = new THREE.SpotLight(0xfff0dc, 0, 0, 0.42, 0.65, 2);
      s.shadow.bias = -0.0004; s.shadow.normalBias = 0.02;
      s.shadow.camera.near = 0.5; s.shadow.camera.far = 14;
      this.scene.add(s, s.target);
      this.spots.push(s);
    }
    this.alarm = new THREE.PointLight(0xff1010, 0, 22, 1.6);
    this.scene.add(this.alarm);
    this.moon = new THREE.DirectionalLight(0x9ab4ff, 0);
    this.moon.position.set(-30, 40, -200);
    this.moon.target.position.set(0, 0, -200);
    this.scene.add(this.moon, this.moon.target);
    this.current = 0;
  }

  applyQuality(q) {
    this.spots.forEach((s, i) => {
      s.castShadow = q.shadows && i < q.shadowSpots;
      s.shadow.mapSize.set(q.shadowSize / 2, q.shadowSize / 2);
      if (s.shadow.map) { s.shadow.map.dispose(); s.shadow.map = null; }
    });
  }

  room(i) { return this.rooms.get(i); }

  ensure(i) {
    if (i < 0) { if (!this.front) { this.front = new Exterior(true); this.scene.add(this.front.group); } return this.front; }
    if (i >= ROOM.COUNT) { if (!this.exterior) { this.exterior = new Exterior(); this.scene.add(this.exterior.group); } return this.exterior; }
    if (!this.rooms.has(i)) { const r = new Room(i, this); this.rooms.set(i, r); this.scene.add(r.group); }
    return this.rooms.get(i);
  }

  disposeRoom(i) {
    const r = this.rooms.get(i);
    if (r) { r.dispose(); this.rooms.delete(i); }
  }

  disposeFront() { if (this.front) { this.front.dispose(); this.front = null; } }

  // Moonlight over the active outdoor field (front approach or back escape).
  setMoon(intensity, front) {
    this.moon.intensity = intensity;
    const z = front ? 20 : -ROOM.COUNT * D - 20;
    this.moon.position.set(-30, 40, z + (front ? 40 : -20));
    this.moon.target.position.set(0, 0, z);
  }

  disposeAll() {
    this.disposeFront();
    [...this.rooms.keys()].forEach((k) => this.disposeRoom(k));
    if (this.exterior) { this.exterior.dispose(); this.exterior = null; }
  }

  // Point the spotlight pool at the current room's exhibits/terminal/door (+ spill into next).
  focus(i) {
    this.current = i;
    const r = this.rooms.get(i);
    this.spots.forEach((s) => { s.intensity = 0; });
    if (!r) return;
    let k = 0;
    const order = [...r.exhibits];
    order.forEach((e) => {
      const s = this.spots[k++];
      s.position.copy(e.light); s.target.position.copy(e.target);
      s.intensity = 42; s.angle = 0.36; s.color.setHex(0xfff0dc);
    });
    const tz = r.z0 - TERMINAL[1];
    let s = this.spots[k++];
    s.position.set(TERMINAL[0], H - 0.3, tz + 2.4); s.target.position.set(TERMINAL[0], 1.2, tz); s.intensity = 22; s.angle = 0.4; s.color.setHex(0xffd8a0);
    s = this.spots[k++];
    s.position.set(0, H - 0.4, r.z1 + 3.2); s.target.position.set(0, 1.4, r.z1); s.intensity = 32; s.angle = 0.5; s.color.setHex(0xcfe0ff);
    if (k < this.spots.length) {
      s = this.spots[k++];
      s.position.set(0, H - 0.4, r.z1 - 2); s.target.position.set(0, 0, r.z1 - 8); s.intensity = 14; s.angle = 0.7; s.color.setHex(0xa0c0ff);
    }
    this.alarm.position.set(0, H - 0.6, r.zc);
  }

  colliders() {
    const out = [];
    this.rooms.forEach((r) => out.push(...r.colliders));
    if (this.exterior) out.push(...this.exterior.colliders);
    if (this.front) out.push(...this.front.colliders);
    return out;
  }

  hits() {
    const r = this.rooms.get(this.current);
    return r ? r.hits : [];
  }

  update(dt, t) {
    this.rooms.forEach((r) => r.update(dt, t));
    this.exterior?.update(dt);
  }
}

export { TERMINAL, SLOTS };
