// Gallery: builds/disposes rooms on demand (current + next only), owns doors, seals,
// terminals, exhibit pedestals, the two night-time districts (approach + escape), collision boxes
// and a fixed light rig: 7 pooled spotlights, alarm, moon, hemisphere. The light count never
// changes, so moving between rooms and the street never recompiles shaders: outdoors the pooled
// spotlights are re-assigned to the nearest street lamps (cross-faded), the facade floodlight and
// the lit gallery entrance.
import * as THREE from 'three';
import { ROOM, DOOR, ATMOS } from './config.js';
import { ROOMS, ORGAN_GROUP } from './content.js';
import * as M from './materials.js';
import { V, UNIT, scaleUV, lathe, taperTube, bake, disposeTree } from './geo.js';
import { buildSpecimen, buildOrgans, addLife, LIFE_T, stipplePoints } from './specimens.js';
import { textTexture, plateAtlas } from './textures.js';
import { Town } from './town.js';
import { toAr, easeOutCubic, easeInCubic, easeOutBounce } from './util.js';

const { W, D, H, WALL, DOOR_W, DOOR_H } = ROOM;
const HALF = WALL / 2;
const SLOTS = [[-4.4, 4.6], [4.4, 4.6], [-4.4, 12.6], [4.4, 12.6]];
const TERMINAL = [DOOR_W / 2 + 1.25, D - 1.1]; // quiz board stands beside the exit door
const PSH = H - 1.32;                          // pilaster shaft height (plinth + base below, capital above)
// Indoor bounce fill: calibrated so diffuse surfaces keep the brightness the old studio env gave.
const HEMI_IN = { sky: 0xfffaf3, ground: 0x665950, intensity: 1.0 };
const BEAMS_Z = [2.0, 5.6, 9.0, 12.4, 16.0];   // coffer cross-beams (clear of the exhibit lamps)
const PLATES = [[-1, 4.65], [1, 4.65], [-1, 13.35], [1, 13.35]]; // wall plates behind each exhibit slot
const part = (g, m, x, y, z, sx, sy, sz) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.scale.set(sx, sy, sz); return o; };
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
  GEO.base = new THREE.BoxGeometry(0.05, 0.2, D);                         // skirting board
  GEO.baseEnd = new THREE.BoxGeometry((W - DOOR_W) / 2, 0.2, 0.05);
  GEO.crown = new THREE.BoxGeometry(0.12, 0.3, D);                        // crown fascia
  GEO.crownLip = new THREE.BoxGeometry(0.24, 0.06, D);
  // --- Luxury interior kit (all merged into the room's static mesh) ---
  GEO.crownEnd = new THREE.BoxGeometry(W, 0.3, 0.12);
  GEO.crownLipEnd = new THREE.BoxGeometry(W, 0.06, 0.24);
  GEO.wainSide = scaleUV(new THREE.BoxGeometry(0.04, 1.2, D), D, 1);       // walnut panels: 1 module per metre
  GEO.wainEnd = scaleUV(new THREE.BoxGeometry(segW, 1.2, 0.04), segW, 1);
  GEO.railSide = new THREE.BoxGeometry(0.07, 0.07, D);                       // chair rail
  GEO.railEnd = new THREE.BoxGeometry(segW, 0.07, 0.07);
  GEO.pPlinth = scaleUV(new THREE.BoxGeometry(0.36, 0.34, 0.74), 0.5, 0.3);  // travertine pilaster: plinth,
  GEO.pTorus = new THREE.BoxGeometry(0.32, 0.08, 0.66);                      // base moulding,
  GEO.pShaft = scaleUV(new THREE.BoxGeometry(0.28, PSH, 0.56), 0.5, PSH / 2); // shaft,
  GEO.pNeck = new THREE.BoxGeometry(0.31, 0.1, 0.62);                        // necking,
  GEO.pCap = scaleUV(new THREE.BoxGeometry(0.36, 0.18, 0.78), 0.5, 0.2);     // capital / abacus
  GEO.cofX = scaleUV(new THREE.BoxGeometry(W, 0.42, 0.36), W / 3, 0.2);     // coffered ceiling beams
  GEO.cofZ = scaleUV(new THREE.BoxGeometry(0.36, 0.42, D), 0.2, D / 3);
  GEO.filX = new THREE.BoxGeometry(W, 0.025, 0.3);                           // gilt fillets under the beams
  GEO.filZ = new THREE.BoxGeometry(0.3, 0.025, D);
  GEO.cove = new THREE.BoxGeometry(0.04, 0.03, D - 0.4);                     // hidden LED cove line
  GEO.coveEnd = new THREE.BoxGeometry(W - 0.4, 0.03, 0.04);
  GEO.wash = new THREE.PlaneGeometry(1.5, D - 0.4).rotateX(Math.PI / 2);     // ceiling wash (faces down, u=0 at -x)
  GEO.jamb = scaleUV(new THREE.BoxGeometry(0.34, DOOR_H + 0.05, 0.12), 0.4, 2);
  GEO.plinthB = new THREE.BoxGeometry(0.42, 0.42, 0.16);
  GEO.frieze = scaleUV(new THREE.BoxGeometry(DOOR_W + 0.68, 0.44, 0.12), 2, 0.3);
  GEO.cornice = new THREE.BoxGeometry(DOOR_W + 1.04, 0.1, 0.24);
  GEO.corniceTop = new THREE.BoxGeometry(DOOR_W + 1.16, 0.06, 0.28);
  GEO.bezel = new THREE.TorusGeometry(0.15, 0.025, 8, 32);
  GEO.plateMat = new THREE.BoxGeometry(0.02, 1.26, 1.04);                    // passe-partout behind a plate
  GEO.frV = new THREE.BoxGeometry(0.06, 1.46, 0.1);                          // gilt frame bars
  GEO.frH = new THREE.BoxGeometry(0.06, 0.1, 1.24);
  GEO.picBar = new THREE.CylinderGeometry(0.025, 0.025, 0.72, 12).rotateX(Math.PI / 2); // picture light
  GEO.picArm = new THREE.BoxGeometry(0.16, 0.025, 0.025);
  GEO.picGlow = new THREE.BoxGeometry(0.02, 0.01, 0.62);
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
    // Static architecture is collected here and merged into one mesh per material at the end
    // (walls, floor, ceiling, pillars, beams, trims, frames, pedestals, lamp housings: ~45 meshes -> ~10).
    const arch = this.arch = new THREE.Group();
    const accent = this.def.accent;
    const wallM = M.damask(), floorM = M.marbleFloor();
    addMesh(arch, G.floor, floorM, 0, 0, zc, { cast: false });
    addMesh(arch, G.ceil, M.ceiling(), 0, H, zc, { cast: false });
    addMesh(arch, G.side, wallM, -W / 2 - HALF, H / 2, zc, { cast: false });
    addMesh(arch, G.side, wallM, W / 2 + HALF, H / 2, zc, { cast: false });
    this.colliders.push(box(-W / 2 - WALL, -W / 2, z1, z0, { wall: true }), box(W / 2, W / 2 + WALL, z1, z0, { wall: true }));

    // Near wall (solid in room 0, doorway elsewhere) + far wall with doorway.
    const segW = (W - DOOR_W) / 2, segX = DOOR_W / 2 + segW / 2;
    const nz = z0 - HALF / 2, fz = z1 + HALF / 2;
    {
      // Every room (including room 0, the gallery entrance) has a doorway + hidden shutter in its near wall.
      for (const s of [-1, 1]) addMesh(arch, G.endSeg, wallM, s * segX, H / 2, nz, { cast: false });
      addMesh(arch, G.lintel, wallM, 0, DOOR_H + (H - DOOR_H) / 2, nz, { cast: false });
      this.colliders.push(box(-W / 2, -DOOR_W / 2, z0 - HALF, z0 + HALF, { wall: true }), box(DOOR_W / 2, W / 2, z0 - HALF, z0 + HALF, { wall: true }));
      this._buildShutter(nz);
    }
    for (const s of [-1, 1]) addMesh(arch, G.endSeg, wallM, s * segX, H / 2, fz, { cast: false });
    addMesh(arch, G.lintel, wallM, 0, DOOR_H + (H - DOOR_H) / 2, fz, { cast: false });
    this.colliders.push(box(-W / 2, -DOOR_W / 2, z1 - HALF, z1 + HALF, { wall: true }), box(DOOR_W / 2, W / 2, z1 - HALF, z1 + HALF, { wall: true }));

    // Travertine pilasters (plinth, base moulding, shaft, necking, capital) frame the wall bays.
    const stripM = M.glow(accent, 0.8);
    for (const s of [-1, 1]) {
      for (const z of [z0 - 0.38, zc, z1 + 0.38]) this._pilaster(arch, s, z);
      addMesh(arch, G.strip, stripM, s * (W / 2 - 0.07), 0.04, zc, { cast: false });
    }
    // Walnut raised-panel wainscot + chair rail + skirting; crown fascia with a gilt lip and a hidden
    // warm LED cove on top washing the ceiling (emissive line + additive wash, no extra lights).
    const panel = M.wainscot(), rail = M.paint(0x2a1a10, 0.38, 0.0), skirt = M.paint(0x0c0a09, 0.35, 0.1);
    const crown = M.cofferWood(), gold = M.gilt(), coveM = M.cove();
    for (const s of [-1, 1]) {
      addMesh(arch, G.wainSide, panel, s * (W / 2 - 0.02), 0.6, zc, { cast: false });
      addMesh(arch, G.railSide, rail, s * (W / 2 - 0.035), 1.215, zc, { cast: false });
      addMesh(arch, G.base, skirt, s * (W / 2 - 0.045), 0.1, zc, { cast: false });
      addMesh(arch, G.crown, crown, s * (W / 2 - 0.06), H - 0.45, zc, { cast: false });
      addMesh(arch, G.crownLip, gold, s * (W / 2 - 0.12), H - 0.63, zc, { cast: false });
      addMesh(arch, G.cove, coveM, s * (W / 2 - 0.1), H - 0.285, zc, { cast: false });
      const wash = addMesh(arch, G.wash, M.coveWash(), s * (W / 2 - 0.75), H - 0.012, zc, { cast: false, receive: false });
      if (s > 0) wash.rotation.y = Math.PI;
      for (const [z, dir] of [[z0 - HALF, -1], [z1 + HALF, 1]]) {
        addMesh(arch, G.wainEnd, panel, s * segX, 0.6, z + dir * 0.02, { cast: false });
        addMesh(arch, G.railEnd, rail, s * segX, 1.215, z + dir * 0.035, { cast: false });
        addMesh(arch, G.baseEnd, skirt, s * segX, 0.1, z + dir * 0.065, { cast: false });
      }
    }
    for (const [z, dir] of [[z0 - HALF, -1], [z1 + HALF, 1]]) {
      addMesh(arch, G.crownEnd, crown, 0, H - 0.45, z + dir * 0.06, { cast: false });
      addMesh(arch, G.crownLipEnd, gold, 0, H - 0.63, z + dir * 0.12, { cast: false });
      addMesh(arch, G.coveEnd, coveM, 0, H - 0.285, z + dir * 0.1, { cast: false });
      this._architrave(z, dir);
    }
    // Coffered ceiling: dark stained beams on a grid with gilt fillets (beams rest on the crown).
    for (const zz of BEAMS_Z) {
      addMesh(arch, G.cofX, crown, 0, H - 0.21, z0 - zz, { cast: false });
      addMesh(arch, G.filX, gold, 0, H - 0.4325, z0 - zz, { cast: false });
    }
    for (const x of [-2, 2]) {
      addMesh(arch, G.cofZ, crown, x, H - 0.21, zc, { cast: false });
      addMesh(arch, G.filZ, gold, x, H - 0.4325, zc, { cast: false });
    }

    this._buildDoor(fz);
    this._buildSign(fz);
    this._buildTerminal();
    this.def.exhibits.forEach((ex, i) => this._buildExhibit(ex, i));
    this._buildPlates();
    if (this.last) this._buildExitDecor(fz);
    grp.add(bake(arch, { keepSources: true, respectCast: true }));
    this.arch = null;
  }

  _pilaster(arch, s, z) {
    const G = geo(), tr = M.travertine(), w = W / 2;
    addMesh(arch, G.pPlinth, tr, s * (w - 0.18), 0.17, z);
    addMesh(arch, G.pTorus, tr, s * (w - 0.16), 0.38, z);
    addMesh(arch, G.pShaft, tr, s * (w - 0.14), 0.42 + PSH / 2, z);
    addMesh(arch, G.pNeck, tr, s * (w - 0.155), 0.47 + PSH, z);
    addMesh(arch, G.pCap, tr, s * (w - 0.18), 0.61 + PSH, z);
    this.colliders.push(s < 0 ? box(-w, -w + 0.36, z - 0.37, z + 0.37, { wall: true }) : box(w - 0.36, w, z - 0.37, z + 0.37, { wall: true }));
  }

  // Stone door surround on a wall face zf (dir = into the room): jambs on plinth blocks, frieze, cornice.
  _architrave(zf, dir) {
    const G = geo(), tr = M.travertine(), a = this.arch, d = (k) => zf + dir * k;
    for (const s of [-1, 1]) {
      addMesh(a, G.jamb, tr, s * (DOOR_W / 2 + 0.17), (DOOR_H + 0.05) / 2, d(0.06));
      addMesh(a, G.plinthB, tr, s * (DOOR_W / 2 + 0.17), 0.21, d(0.08));
    }
    addMesh(a, G.frieze, tr, 0, DOOR_H + 0.27, d(0.06));
    addMesh(a, G.cornice, tr, 0, DOOR_H + 0.54, d(0.12));
    addMesh(a, G.corniceTop, M.gilt(), 0, DOOR_H + 0.62, d(0.14), { cast: false });
  }

  // Engraved plates in gilt frames behind each exhibit slot: stippled dorsal views of this room's own
  // specimens (one atlas texture + one material per room), each under a brass picture light.
  _buildPlates() {
    const specs = this.exhibits.filter((e) => e.def.kind !== 'board' && e.spec.userData.size);
    if (!specs.length) return;
    const cw = 384, ch = 480, bw = cw - 68, bh = ch - 150;
    const tex = plateAtlas(specs.map((e, k) => ({ pts: stipplePoints(e.spec, bw, bh), name: e.def.name, group: e.def.group, sci: e.def.sci, num: toAr(this.index * 3 + k + 1) })), { cw, ch });
    const mat = this.own(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.88, metalness: 0, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.16 }));
    mat.userData.ownTexture = tex;
    const G = geo(), a = this.arch, gold = M.gilt(), brass = M.brass(), matM = M.paint(0x14201c, 0.85, 0.0), glowM = M.cove();
    const n = specs.length;
    PLATES.forEach(([s, dz], j) => {
      const ex = this.exhibits[j] && specs.includes(this.exhibits[j]) ? this.exhibits[j] : specs[j % n];
      const k = specs.indexOf(ex), z = this.z0 - dz, wx = s * (W / 2), yc = 2.55, inward = -s;
      const g = new THREE.PlaneGeometry(0.88, 1.1);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, (k + uv.getX(i)) / n);
      const pl = addMesh(a, g, mat, wx + inward * 0.026, yc, z, { cast: false, shared: false });
      pl.rotation.y = s < 0 ? Math.PI / 2 : -Math.PI / 2;
      addMesh(a, G.plateMat, matM, wx + inward * 0.012, yc, z, { cast: false });
      for (const sz of [-1, 1]) addMesh(a, G.frV, gold, wx + inward * 0.03, yc, z + sz * 0.57, { cast: false });
      for (const sy of [-1, 1]) addMesh(a, G.frH, gold, wx + inward * 0.03, yc + sy * 0.68, z, { cast: false });
      addMesh(a, G.picArm, brass, wx + inward * 0.08, yc + 0.86, z, { cast: false });
      addMesh(a, G.picBar, brass, wx + inward * 0.17, yc + 0.86, z, { cast: false });
      addMesh(a, G.picGlow, glowM, wx + inward * 0.17, yc + 0.832, z, { cast: false });
    });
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
    const bz = M.bronze(), br = M.brass();
    for (const s of [-1, 1]) addMesh(this.arch, G.frameV, bz, s * (DOOR_W / 2 + 0.11), DOOR_H / 2, this.z1);
    addMesh(this.arch, G.frameH, bz, 0, DOOR_H + 0.11, this.z1);
    // Bronze leaves: two inset fields with bolection mouldings, brass kick plate, rail band and pull bar.
    // Each leaf is baked to one mesh per material (the group slides as a unit).
    const LW = DOOR_W / 2, pw = LW - 0.32;
    this.leaves = [];
    for (const s of [-1, 1]) {
      const leaf = new THREE.Group();
      leaf.position.set(s * DOOR_W / 4, DOOR_H / 2, this.z1 + 0.12);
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
      this.leaves.push(leaf);
    }
    this.lockMat = this.own(ownGlow(0xff2020, 3));
    // Lock lamp: a jewel set in the stone frieze, in a gilt bezel.
    this.lockLamp = addMesh(grp, G.lockLamp, this.lockMat, 0, DOOR_H + 0.27, this.z1 + HALF + 0.17, { cast: false });
    addMesh(this.arch, G.bezel, M.gilt(), 0, DOOR_H + 0.27, this.z1 + HALF + 0.19, { cast: false });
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
    addMesh(this.arch, G.pedestal, M.marble(), x, 0, z);
    addMesh(this.arch, G.ring, M.glow(this.def.accent, 1.0), x, 1.0, z, { cast: false });
    const turntable = new THREE.Group();
    turntable.position.y = 1.0;
    addMesh(turntable, G.disc, M.metal(0x0e1012, 0.25), 0, 0.015, 0);
    const spec = buildSpecimen(def.kind, def.opts || {}, def.kind === 'board' ? 1 : def.kind === 'pupa' ? 0.95 : 1.25);
    addLife(spec, def.kind, (m) => this.own(m)); // breathing / antennae / body waves (GPU)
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
    addMesh(this.arch, G.lampHouse, M.metal(0x111315, 0.5), lamp.position.x, lamp.position.y, lamp.position.z, { cast: false });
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
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.4), mat);
    m.position.set(0, DOOR_H + 0.27, this.z1 + HALF + 0.24); // over the frieze, in front of the bezel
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
    ex.spec.children.forEach((m) => { m.material = layer === 0 ? m.userData.orig : ghost; m.visible = m.userData.hair ? layer === 0 : layer < 2; m.castShadow = layer === 0 && !m.userData.hair; });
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
const HEART = M.glow(0xff1e3c, 2.0); // shared with buildOrgans' heart + ostia

// ---------- Gallery manager ----------
const MOON_DIR = new THREE.Vector3(...ATMOS.MOON_DIR).normalize();
export class Gallery {
  constructor(engine) {
    this.engine = engine;
    this.scene = engine.scene;
    this.rooms = new Map();
    this.front = null;        // approach district (in front of the entrance)
    this.exterior = null;     // escape district (behind the last room)
    this.outdoorTown = null;  // district whose lamps currently own the spotlight pool
    this.quality = null;
    // Fixed light rig.
    // Indoors the hemisphere light is the bounce fill (the gallery PMREM is kept dim so glossy
    // marble/bronze mirror a dark hall); outdoors it is the night-sky fill.
    this.hemi = new THREE.HemisphereLight(HEMI_IN.sky, HEMI_IN.ground, HEMI_IN.intensity);
    this.scene.add(this.hemi);
    this.spots = [];
    for (let i = 0; i < 7; i++) {
      const s = new THREE.SpotLight(0xfff0dc, 0, 18, 0.42, 0.65, 2);
      s.shadow.bias = -0.0004; s.shadow.normalBias = 0.02;
      s.shadow.camera.near = 0.3;
      s.shadow.radius = 3.5;          // soft PCF penumbra (Vogel disk)
      s.userData = { want: null, lamp: null, k: 0 };
      this.scene.add(s, s.target);
      this.spots.push(s);
    }
    this.alarm = new THREE.PointLight(0xff1010, 0, 22, 1.6);
    this.scene.add(this.alarm);
    // Moonlight: cool key light outdoors; its shadow frustum follows the player (high preset only).
    this.moon = new THREE.DirectionalLight(0x9db4ff, 0);
    const sc = this.moon.shadow.camera;
    sc.left = -34; sc.right = 34; sc.top = 34; sc.bottom = -34; sc.near = 1; sc.far = 150;
    this.moon.shadow.bias = -0.0004; this.moon.shadow.normalBias = 0.05; this.moon.shadow.radius = 2.5;
    // Moon shadow pass draws layer 0 only (the static street): the monster (layer 1) casts from the
    // lamps and the flashlight, so the big moon map stays cached during the chase. Layer 2 is a flag
    // that makes three.js use these shadow-camera layers instead of the main camera's.
    this.moon.shadow.camera.layers.set(0); this.moon.shadow.camera.layers.enable(2);
    this.scene.add(this.moon, this.moon.target);
    this.current = 0;
    this.assignT = 0;
    this.casters = null;      // monster segment positions while it is out (set by main each frame)
    this.debris = false;      // rock debris still moving (set by main each frame)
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

  ensure(i) {
    if (i < 0) { if (!this.front) { this.front = new Town(true); this.scene.add(this.front.group); } return this.front; }
    if (i >= ROOM.COUNT) { if (!this.exterior) { this.exterior = new Town(false); this.scene.add(this.exterior.group); } return this.exterior; }
    if (!this.rooms.has(i)) { const r = new Room(i, this); this.rooms.set(i, r); this.scene.add(r.group); }
    return this.rooms.get(i);
  }

  disposeRoom(i) {
    const r = this.rooms.get(i);
    if (r) { r.dispose(); this.rooms.delete(i); }
  }

  disposeFront() {
    if (!this.front) return;
    if (this.outdoorTown === this.front) this.outdoorTown = null;
    this.front.dispose(); this.front = null;
  }

  // Night street lighting: moon + sky fill on, spot pool handed to the nearest lamps.
  setOutdoor(town) {
    this.outdoorTown = town;
    this.hemi.color.setHex(0x3a4560); this.hemi.groundColor.setHex(0x1a1410); this.hemi.intensity = 0.32;
    this.moon.intensity = 0.55;
    this.moon.shadow.autoUpdate = true;
    this.alarm.intensity = 0;
    this.spots.forEach((s) => { s.intensity = 0; s.userData.want = null; s.userData.lamp = null; s.userData.k = 0; });
    this.assignT = 0;
  }
  // Back inside: gallery fill, moon off (its shadow map stops updating), spots back on exhibits.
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

  // Point the spotlight pool at the current room's exhibits/terminal/door (+ spill into next).
  focus(i) {
    this.current = i;
    const r = this.rooms.get(i);
    this.spots.forEach((s) => { s.intensity = 0; s.distance = 18; s.penumbra = 0.65; s.decay = 2; });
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
      // Sodium-lamp shimmer: a slight per-lamp mains flicker.
      const fl = 0.96 + 0.04 * Math.sin(t * 50 + i * 1.7) * Math.sin(t * 3.1 + i);
      s.intensity = u.lamp !== null ? ATMOS.LAMP_INTENSITY * u.k * fl : 0;
    }
    // Facade floodlight (warm grazing light up the museum front).
    const f = this.spots[N], F = town.facadeLightWorld;
    f.position.copy(F.p); f.target.position.copy(F.t);
    f.intensity = town.collapseT >= 0 ? Math.max(0, 160 * (1 - town.collapseT / 2.5)) : 160;
    f.angle = 0.62; f.penumbra = 0.55; f.distance = 40; f.decay = 2; f.color.setHex(0xffd6a6);
    // Lit gallery entrance seen through the open door during the approach.
    if (town.front && N + 1 < this.spots.length) {
      const e = this.spots[N + 1];
      e.position.set(0, H - 0.4, -2.6); e.target.position.set(0, 0, -7.5);
      e.intensity = 30; e.angle = 0.8; e.penumbra = 0.6; e.distance = 18; e.decay = 2; e.color.setHex(0xcfe0ff);
    }
    // Moon shadow frustum tracks the player (snapped to 2 m to avoid shimmering edges).
    const mx = Math.round(p.x / 2) * 2, mz = Math.round(p.z / 2) * 2;
    const moonMoved = mx !== this.moon.target.position.x || mz !== this.moon.target.position.z;
    this.moon.target.position.set(mx, 0, mz);
    this.moon.position.set(mx, 0, mz).addScaledVector(MOON_DIR, 70);
    this._shadowCache(N, town, moonMoved);
  }

  // Shadow-map caching on the night street. Buildings, cars and lamps never move, so a lamp's
  // shadow map is re-rendered only when the spot was handed to another lamp or a moving caster
  // (the monster's body, falling debris, the collapsing facade) is inside its pool; the moon's map
  // (which never sees the monster's layer) only when its frustum snaps or debris falls. Otherwise
  // last frame's map is reused: a full shadow pass per light per frame saved. Indoors: auto-update.
  _shadowCache(N, town, moonMoved) {
    this._shadowFrame = (this._shadowFrame || 0) + 1;
    const f = this._shadowFrame, segs = this.casters, busy = this.debris || (town.collapseT >= 0 && town.collapseT <= 7.5);
    for (let i = 0; i < this.spots.length; i++) {
      const s = this.spots[i], sh = s.shadow, u = s.userData;
      if (!s.castShadow) { u.moved = false; continue; }
      sh.autoUpdate = false;
      let need = busy || !sh.map || u.moved || i >= N; // facade / entrance spots: keep live
      // Monster inside this lamp's pool: refresh on alternate frames, staggered between lamps
      // (a one-frame-old creature shadow is invisible, the halved cost is not).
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

  // Ground height / surface type under a world position (sidewalk curbs, plaza, gallery tiles).
  groundAt(x, z) {
    for (const t of [this.front, this.exterior]) if (t && t.contains(x, z)) return t.heightAt(x, z);
    return 0;
  }
  surfaceAt(x, z) {
    for (const t of [this.front, this.exterior]) if (t && t.contains(x, z)) return t.surfaceAt(x, z);
    return 'tile';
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

  // Occlusion by design: only the current room (+ the previous one while it is being torn down, + the
  // next one once its door opens) and the district you can actually see are drawn / cast shadows.
  _cull() {
    const c = this.current, cur = this.rooms.get(c);
    const doorOpen = !!cur && cur.doorState !== 'locked';
    this.rooms.forEach((r, i) => { r.group.visible = i === c || i === c - 1 || (i === c + 1 && doorOpen); });
    if (this.exterior) this.exterior.group.visible = c >= ROOM.COUNT || (c === ROOM.COUNT - 1 && doorOpen);
    if (this.front) this.front.group.visible = c <= 0;
  }

  update(dt, t, playerPos) {
    LIFE_T.value = t;
    // Dissection layers: the dorsal heart beats (lub-dub) in every opened specimen.
    const beat = Math.pow(Math.max(0, Math.sin(t * 7.2)), 10) + 0.55 * Math.pow(Math.max(0, Math.sin(t * 7.2 - 0.8)), 10);
    HEART.emissiveIntensity = 1.2 + 2.2 * beat;
    this._cull();
    this.rooms.forEach((r) => r.update(dt, t));
    this.front?.update(dt, t);
    this.exterior?.update(dt, t);
    if (this.outdoorTown && playerPos) this._updateOutdoor(dt, t, playerPos);
  }
}

export { TERMINAL, SLOTS };
