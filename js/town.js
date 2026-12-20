// Night-time district around the museum: plaza, cross street, main street with sidewalks and
// curbs, houses (Najdi parapets, balconies, mashrabiya, AC units, roof tanks), shops (lit
// interiors behind glass, illuminated Arabic signs, awnings, shutters), street lamps, palms,
// parked cars, barricades and the museum facade. Used for the opening chase (front) and the
// final escape (back).
// Static geometry is merged per material and repeated props are InstancedMeshes, so the whole
// district costs ~45 draw calls. Built in local space (facade plane z = 0, street toward -z),
// then placed (front: rotated PI at z = 0; back: behind the final hall at z = -(COUNT * D + ARENA.D)).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ROOM, ARENA } from './config.js';
import * as M from './materials.js';
import { SHOP_SIGNS, textTexture, prng, streetSignTexture } from './textures.js';
import { V, taperTube, lathe, ridge, bake, disposeTree } from './geo.js';
import { easeInCubic } from './util.js';
import { BRAND } from './brand.js';

const { D, DOOR_W, DOOR_H } = ROOM;
const PI = Math.PI;

// Layout in local metres.
export const TOWN = {
  ROAD: 4.5,        // half width of the main road
  FRONT: 7.9,       // building frontage |x| (3.4 m sidewalks)
  PLAZA: -10,       // plaza / museum-side sidewalk edge
  CROSS: -19,       // far edge of the cross street
  BLOCK: -22.4,     // first lots behind the far sidewalk
  END: -84,         // road closed (barricades)
  CURB: 0.12,       // sidewalk height
  BOUND_X: 22.4,    // barricades across the cross street
};
const FH = 3.3;     // storey height
const T = TOWN;

// ---------- small helpers ----------
const mtx = (x, y, z, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) =>
  new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), V(sx, sy, sz));
const mul = (a, b) => new THREE.Matrix4().multiplyMatrices(a, b);
const col = (hex) => new THREE.Color(hex);

// Box with world-scaled UVs (texture repeats every `tile` metres on every face).
function boxUV(w, h, d, tile = 3) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv, n = g.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i));
    const su = nx > 0.5 ? d : w, sv = ny > 0.5 ? d : h;
    uv.setXY(i, (uv.getX(i) * su) / tile, (uv.getY(i) * sv) / tile);
  }
  return g;
}
// Flat ground slab (top at y = 0 of the geometry) with world UVs.
function slab(w, d, tile, th = 0.3) { const g = boxUV(w, th, d, tile); g.translate(0, -th / 2, 0); return g; }
function planeUV(w, h, u0 = 0, v0 = 0, u1 = 1, v1 = 1) {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
  return g;
}
function mergeParts(parts) {
  const list = parts.map(([g, m]) => { const c = g.index ? g.toNonIndexed() : g.clone(); g.dispose(); if (m) c.applyMatrix4(m); for (const k of Object.keys(c.attributes)) if (!['position', 'normal', 'uv'].includes(k)) c.deleteAttribute(k); return c; });
  const out = mergeGeometries(list, false);
  list.forEach((g) => g.dispose());
  return out;
}

// Accumulates geometries per material, merged into one mesh each at the end.
class Batch {
  constructor() { this.groups = new Map(); }
  add(mat, geo, matrix, color) {
    let g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (matrix) g.applyMatrix4(matrix);
    if (mat.vertexColors) {
      const n = g.attributes.position.count, arr = new Float32Array(n * 3), c = color || col(0xffffff);
      for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
      g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    }
    if (!this.groups.has(mat)) this.groups.set(mat, []);
    this.groups.get(mat).push(g);
  }
  build(parent, noCast = new Set()) {
    for (const [mat, list] of this.groups) {
      const merged = mergeGeometries(list, false);
      list.forEach((g) => g.dispose());
      merged.computeBoundingSphere();
      const m = new THREE.Mesh(merged, mat);
      m.castShadow = !mat.transparent && !noCast.has(mat) && !mat.blending;
      m.receiveShadow = !mat.transparent;
      if (mat.transparent) m.renderOrder = 3;
      parent.add(m);
    }
    this.groups.clear();
  }
}

// Instanced prop collector.
class Inst {
  constructor(geo, mat, { cast = false, receive = true, colors = false } = {}) { Object.assign(this, { geo, mat, cast, receive }); this.m = []; this.c = colors ? [] : null; }
  push(matrix, color) { this.m.push(matrix); if (this.c) this.c.push(color || col(0xffffff)); }
  build(parent) {
    if (!this.m.length) { this.geo.dispose(); return null; }
    const im = new THREE.InstancedMesh(this.geo, this.mat, this.m.length);
    this.m.forEach((mm, i) => im.setMatrixAt(i, mm));
    if (this.c) this.c.forEach((c, i) => im.setColorAt(i, c));
    im.castShadow = this.cast; im.receiveShadow = this.receive;
    im.computeBoundingSphere();
    parent.add(im);
    return im;
  }
}

// ---------- unit prop geometries (built once per town) ----------
// Shop stock is drawn with an unlit material (like the lit backdrop behind it); per-face shading is
// baked into vertex colours so boxes still read as solid objects under the shop lights.
function shaded(g) {
  const n = g.attributes.normal, c = new Float32Array(n.count * 3);
  for (let i = 0; i < n.count; i++) {
    const ny = n.getY(i), nz = n.getZ(i), nx = n.getX(i);
    const k = ny > 0.5 ? 1.0 : ny < -0.5 ? 0.42 : 0.62 + 0.24 * Math.max(0, nz) + 0.06 * nx;
    c[i * 3] = c[i * 3 + 1] = c[i * 3 + 2] = k;
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}
// Traffic signal: pole + 3-aspect head with visors and a backplate (head faces +z, lenses added apart).
function signalGeo() {
  const parts = [
    [new THREE.CylinderGeometry(0.075, 0.09, 3.3, 12), mtx(0, 1.65, 0)],
    [new THREE.CylinderGeometry(0.14, 0.16, 0.12, 12), mtx(0, 0.06, 0)],
    [new THREE.BoxGeometry(0.34, 0.98, 0.26), mtx(0, 3.05, 0.2)],
    [new THREE.BoxGeometry(0.56, 1.18, 0.02), mtx(0, 3.05, 0.06)],
    [new THREE.BoxGeometry(0.1, 0.1, 0.24), mtx(0, 3.05, 0.04)],
  ];
  for (const y of [3.37, 3.05, 2.73]) parts.push([new THREE.CylinderGeometry(0.13, 0.13, 0.2, 14, 1, true, PI * 0.5, PI), mtx(0, y + 0.02, 0.4, 0, 1, 1, 1, PI / 2)]);
  return mergeParts(parts);
}
function hydrantGeo() {
  return mergeParts([
    [new THREE.CylinderGeometry(0.11, 0.13, 0.55, 14), mtx(0, 0.275, 0)],
    [new THREE.CylinderGeometry(0.15, 0.15, 0.05, 14), mtx(0, 0.06, 0)],
    [new THREE.SphereGeometry(0.115, 14, 8, 0, PI * 2, 0, PI / 2), mtx(0, 0.55, 0)],
    [new THREE.CylinderGeometry(0.03, 0.03, 0.06, 8), mtx(0, 0.68, 0)],
    [new THREE.CylinderGeometry(0.045, 0.045, 0.12, 10), mtx(0.13, 0.38, 0, 0, 1, 1, 1, 0, PI / 2)],
    [new THREE.CylinderGeometry(0.045, 0.045, 0.12, 10), mtx(-0.13, 0.38, 0, 0, 1, 1, 1, 0, PI / 2)],
    [new THREE.CylinderGeometry(0.06, 0.06, 0.1, 10), mtx(0, 0.38, 0.12, 0, 1, 1, 1, PI / 2)],
  ]);
}
function windowFrameGeo() {
  const w = 1.25, h = 1.5, t = 0.07, dp = 0.12;
  return mergeParts([
    [new THREE.BoxGeometry(w + 2 * t, t, dp), mtx(0, h / 2 + t / 2, dp / 2)],
    [new THREE.BoxGeometry(w + 2 * t, t, dp), mtx(0, -h / 2 - t / 2, dp / 2)],
    [new THREE.BoxGeometry(t, h, dp), mtx(-w / 2 - t / 2, 0, dp / 2)],
    [new THREE.BoxGeometry(t, h, dp), mtx(w / 2 + t / 2, 0, dp / 2)],
    [new THREE.BoxGeometry(t * 0.6, h, dp * 0.5), mtx(0, 0, dp * 0.25)],
    [new THREE.BoxGeometry(w + 0.32, 0.06, 0.24), mtx(0, -h / 2 - t - 0.03, 0.12)],
    [new THREE.BoxGeometry(w + 0.36, 0.12, 0.08), mtx(0, h / 2 + t + 0.06, 0.04)],
  ]);
}
function acGeo() {
  const parts = [[new THREE.BoxGeometry(0.7, 0.45, 0.5), mtx(0, 0, 0.25)]];
  for (let k = 0; k < 6; k++) parts.push([new THREE.BoxGeometry(0.6, 0.018, 0.02), mtx(0, -0.15 + k * 0.06, 0.505)]);
  parts.push([new THREE.BoxGeometry(0.05, 0.05, 0.3), mtx(-0.25, -0.25, 0.15)], [new THREE.BoxGeometry(0.05, 0.05, 0.3), mtx(0.25, -0.25, 0.15)]);
  return mergeParts(parts);
}
function railingGeo() {
  const parts = [], W = 2.3, Dp = 1.0, Hh = 1.0;
  parts.push([new THREE.BoxGeometry(W, 0.05, 0.06), mtx(0, Hh, Dp)], [new THREE.BoxGeometry(W, 0.04, 0.04), mtx(0, 0.12, Dp)]);
  for (const s of [-1, 1]) parts.push([new THREE.BoxGeometry(0.06, 0.05, Dp), mtx(s * W / 2, Hh, Dp / 2)], [new THREE.BoxGeometry(0.04, 0.04, Dp), mtx(s * W / 2, 0.12, Dp / 2)]);
  for (let k = 0; k <= 11; k++) parts.push([new THREE.BoxGeometry(0.025, Hh - 0.12, 0.025), mtx(-W / 2 + (k * W) / 11, (Hh + 0.12) / 2, Dp)]);
  for (const s of [-1, 1]) for (let k = 1; k < 4; k++) parts.push([new THREE.BoxGeometry(0.025, Hh - 0.12, 0.025), mtx(s * W / 2, (Hh + 0.12) / 2, (k * Dp) / 4)]);
  return mergeParts(parts);
}
function tankGeo() {
  return mergeParts([[new THREE.CylinderGeometry(0.55, 0.55, 1.25, 20), mtx(0, 0.62 + 0.55, 0)], [new THREE.CylinderGeometry(0.26, 0.26, 0.08, 16), mtx(0, 1.29 + 0.55, 0)], [new THREE.TorusGeometry(0.55, 0.025, 6, 24), mtx(0, 0.9 + 0.55, 0, 0, 1, 1, 1, PI / 2)]]);
}
function standGeo() {
  const parts = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push([new THREE.BoxGeometry(0.06, 0.55, 0.06), mtx(sx * 0.42, 0.275, sz * 0.42)]);
  parts.push([new THREE.BoxGeometry(0.95, 0.05, 0.95), mtx(0, 0.55, 0)]);
  return mergeParts(parts);
}
function dishGeo() {
  const dish = lathe([[0.02, 0], [0.18, 0.02], [0.34, 0.07], [0.45, 0.13], [0.455, 0.135]], { alongZ: false, segments: 24, samples: 10 });
  dish.rotateX(-PI / 2 + 0.6);
  return mergeParts([[dish, mtx(0, 0.9, 0)], [new THREE.CylinderGeometry(0.03, 0.03, 0.9, 6), mtx(0, 0.45, -0.05)], [new THREE.CylinderGeometry(0.012, 0.012, 0.55, 5), mtx(0, 1.05, 0.22, 0, 1, 1, 1, -0.9)], [new THREE.BoxGeometry(0.07, 0.07, 0.1), mtx(0, 1.22, 0.42)]]);
}
function condenserGeo() { return mergeParts([[new THREE.BoxGeometry(0.9, 0.7, 0.5), mtx(0, 0.35, 0)], [new THREE.CylinderGeometry(0.3, 0.3, 0.02, 20), mtx(0, 0.36, 0.255, 0, 1, 1, 1, PI / 2)]]); }
function lampGeo() {
  const pole = lathe([[0.18, 0], [0.17, 0.12], [0.11, 0.2], [0.1, 0.55], [0.085, 0.62], [0.07, 6.9], [0.06, 7.0], [0, 7.02]], { alongZ: false, segments: 14, samples: 24 });
  const arm = taperTube([V(0, 6.85, 0), V(0.5, 7.2, 0), V(1.2, 7.3, 0), V(1.62, 7.28, 0)], (t) => 0.05 - t * 0.012, { tubular: 14, radial: 7 });
  const head = lathe([[0, -0.08], [0.14, -0.07], [0.17, 0], [0.13, 0.06], [0, 0.08]], { alongZ: false, segments: 16, samples: 10 });
  head.scale(2.3, 1, 1.0);
  return mergeParts([[pole, null], [arm, null], [head, mtx(1.85, 7.25, 0)]]);
}
function bollardGeo() { return lathe([[0.13, 0], [0.13, 0.75], [0.15, 0.78], [0.15, 0.84], [0.1, 0.9], [0, 0.92]], { alongZ: false, segments: 16, samples: 12 }); }
function barrierGeo() {
  const g = boxUV(1.9, 0.82, 0.45, 1);
  const uv = g.attributes.uv; // stripe texture along the length on the long faces
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 1.9, uv.getY(i) / 0.82);
  g.translate(0, 0.41, 0);
  return g;
}
function merlonGeo() {
  const s = new THREE.Shape(); s.moveTo(-0.2, 0); s.lineTo(0.2, 0); s.lineTo(0, 0.42); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.22, bevelEnabled: false });
  g.translate(0, 0, -0.11);
  return g;
}

// Sedan body (side profile extrusion with wheel arches), length along +x, front at x = 0.
function carGeos() {
  const s = new THREE.Shape();
  const P = [[0.0, 0.42], [0.02, 0.72], [0.25, 0.86], [1.3, 0.98], [3.72, 1.0], [4.42, 0.96], [4.5, 0.78], [4.48, 0.42]];
  s.moveTo(P[0][0], P[0][1]);
  for (const [x, y] of P.slice(1)) s.lineTo(x, y);
  s.lineTo(3.55 + 0.46, 0.42); s.absarc(3.55, 0.36, 0.46, 0, PI, false);
  s.lineTo(0.92 + 0.46, 0.42); s.absarc(0.92, 0.36, 0.46, 0, PI, false);
  s.lineTo(0, 0.42);
  const body = new THREE.ExtrudeGeometry(s, { depth: 1.7, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.05, bevelSegments: 3, curveSegments: 10 });
  body.translate(0, 0, -0.85);
  const gs = new THREE.Shape();
  gs.moveTo(1.3, 0.97); gs.lineTo(2.0, 1.37); gs.lineTo(3.02, 1.4); gs.lineTo(3.72, 0.99); gs.closePath();
  const glass = new THREE.ExtrudeGeometry(gs, { depth: 1.5, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 2 });
  glass.translate(0, 0, -0.75);
  const trimParts = [[new THREE.BoxGeometry(1.12, 0.06, 1.52), mtx(2.5, 1.415, 0)]];
  for (const z of [-0.74, 0.74]) {
    trimParts.push([taperTube([V(1.32, 0.99, z), V(2.0, 1.38, z * 0.96)], 0.035, { tubular: 4, radial: 5 }), null]);
    trimParts.push([taperTube([V(3.02, 1.4, z * 0.96), V(3.7, 1.0, z)], 0.04, { tubular: 4, radial: 5 }), null]);
    trimParts.push([new THREE.BoxGeometry(0.08, 0.42, 0.04), mtx(2.55, 1.18, z * 0.99)]);
    trimParts.push([new THREE.BoxGeometry(0.12, 0.08, 0.16), mtx(1.45, 1.02, z * 1.22)]); // mirrors
  }
  const trim = mergeParts(trimParts);
  const dark = mergeParts([
    [new THREE.BoxGeometry(0.06, 0.18, 1.0), mtx(0.0, 0.62, 0)],                 // grille
    [new THREE.BoxGeometry(0.04, 0.12, 0.5), mtx(-0.01, 0.42, 0)],               // front plate holder
    [new THREE.BoxGeometry(4.3, 0.1, 1.72), mtx(2.25, 0.32, 0)],                 // underbody
  ]);
  const plates = mergeParts([[new THREE.BoxGeometry(0.02, 0.11, 0.48), mtx(-0.03, 0.44, 0)], [new THREE.BoxGeometry(0.02, 0.11, 0.48), mtx(4.53, 0.6, 0)]]);
  const heads = mergeParts([[new THREE.BoxGeometry(0.08, 0.1, 0.36), mtx(0.06, 0.76, -0.58)], [new THREE.BoxGeometry(0.08, 0.1, 0.36), mtx(0.06, 0.76, 0.58)]]);
  const tails = mergeParts([[new THREE.BoxGeometry(0.06, 0.12, 0.34), mtx(4.47, 0.84, -0.62)], [new THREE.BoxGeometry(0.06, 0.12, 0.34), mtx(4.47, 0.84, 0.62)]]);
  const tire = new THREE.CylinderGeometry(0.36, 0.36, 0.24, 22).rotateX(PI / 2);
  const rim = mergeParts([[new THREE.CylinderGeometry(0.22, 0.22, 0.25, 16), mtx(0, 0, 0, 0, 1, 1, 1, PI / 2)], [new THREE.CylinderGeometry(0.06, 0.06, 0.27, 8), mtx(0, 0, 0, 0, 1, 1, 1, PI / 2)]]);
  return { body, glass, trim, dark, plates, heads, tails, tire, rim };
}

// ---------- Town ----------

// Shop goods per SHOP_SIGNS row: palette, item size ranges [min, max] in metres (w, h, d), share of
// round items (bottles, jars, cans) and how many flat items are stacked per slot (folded fabric,
// loaves, boxes). Books pack tight. Everything still goes into the same 3 instanced meshes.
const GOODS = [0xd23a2a, 0x2a62c8, 0xf2c230, 0xf4f1ea, 0x2f9a4c, 0xe0782a, 0x8a3ab8, 0x1a1a1a, 0x3ab4c8, 0xc8c8c0];
const STOCK = [
  { pal: [0xf4f4f0, 0xe4eef4, 0x9ad0e8, 0x7ac89a, 0xf0d0d8, 0xd8e8f8], w: [0.05, 0.12], h: [0.06, 0.16], d: [0.06, 0.12], round: 0.35, stack: [1, 2] },               // pharmacy
  { pal: [0xc8884a, 0xb87838, 0xd8a060, 0x9a5a28, 0xe8c080], w: [0.14, 0.26], h: [0.06, 0.1], d: [0.1, 0.16], round: 0.1, stack: [1, 3] },                              // bakery
  { pal: GOODS, w: [0.07, 0.22], h: [0.1, 0.34], d: [0.1, 0.26], round: 0.3, stack: [1, 1] },                                                                        // grocery
  { pal: [0x5a3a22, 0x8a5a32, 0x2a1a10, 0xc8a070, 0xe8e0d0, 0x6a2a1a], w: [0.08, 0.14], h: [0.1, 0.2], d: [0.08, 0.12], round: 0.5, stack: [1, 1] },                // cafe
  { pal: [0x7a1a1a, 0x1a3a6a, 0x2a5a2a, 0x6a4a1a, 0x1a1a1a, 0xd8c8a0, 0x5a1a4a, 0x8a6a2a], w: [0.025, 0.055], h: [0.17, 0.3], d: [0.14, 0.2], round: 0, stack: [1, 1], tight: true }, // books
  { pal: [0x2a4a8a, 0xf4f4f4, 0xc83a3a, 0x3a8ab4, 0x1a1a1a, 0xd8c890], w: [0.05, 0.09], h: [0.12, 0.24], d: [0.05, 0.09], round: 0.7, stack: [1, 1] },               // barber
  { pal: [0xc8a030, 0xd84a2a, 0x3a7a3a, 0xf0e8d0, 0x8a2a1a], w: [0.08, 0.14], h: [0.1, 0.18], d: [0.08, 0.14], round: 0.6, stack: [1, 1] },                        // restaurant
  { pal: [0x8a1a2a, 0x1a3a7a, 0x2a6a4a, 0xc8a050, 0x5a2a6a, 0xe8e0d0, 0x3a3a3a, 0xb05a2a], w: [0.3, 0.42], h: [0.05, 0.08], d: [0.24, 0.3], round: 0, stack: [2, 5] }, // tailor (fabric)
];

export class Town {
  constructor(front = false) {
    this.front = front;
    this.group = new THREE.Group();
    this.group.name = front ? 'town-front' : 'town-back';
    this.z = front ? 0 : -(ROOM.COUNT * D + ARENA.D);
    this.rand = prng(front ? 7 : 31);
    this.colliders = [];
    this.ownMats = [];
    this.lamps = [];          // local { p: light position, t: target }
    this.blinkers = [];
    this.craters = [];
    this.collapsed = false;
    this.collapseT = -1;
    this.batch = new Batch();
    this.inst = {};
    this._build();
  }

  own(m) { this.ownMats.push(m); return m; }

  // ---- coordinate conversion (world <-> local) ----
  toLocal(wx, wz) { return this.front ? [-wx, -(wz - this.z)] : [wx, wz - this.z]; }
  toWorld(v) { return this.front ? V(-v.x, v.y, this.z - v.z) : V(v.x, v.y, v.z + this.z); }
  contains(wx, wz) { const [, lz] = this.toLocal(wx, wz); return lz < 0.2 && lz > T.END - 6; }
  heightAt(wx, wz) {
    const [x, z] = this.toLocal(wx, wz);
    if (z > 0.05) return 0;                         // inside the museum
    if (z > T.PLAZA) return T.CURB;                 // plaza
    if (z > T.CROSS) return 0;                      // cross street
    return Math.abs(x) > T.ROAD ? T.CURB : 0;       // sidewalks / main road
  }
  surfaceAt(wx, wz) {
    const [x, z] = this.toLocal(wx, wz);
    if (z > 0.05) return 'tile';
    if (z > T.PLAZA) return 'stone';
    if (z > T.CROSS) return 'asphalt';
    return Math.abs(x) > T.ROAD ? 'paver' : 'asphalt';
  }

  _build() {
    this.inst = {
      winLit: new Inst(new THREE.PlaneGeometry(1.25, 1.5), M.windowLit(), { colors: true, receive: false }),
      winDark: new Inst(new THREE.PlaneGeometry(1.25, 1.5), M.windowDark()),
      frame: new Inst(windowFrameGeo(), M.paint(0xd9d6cf, 0.45, 0.25), { cast: true }),
      ac: new Inst(acGeo(), M.paint(0xdedcd4, 0.55, 0.05), { cast: true }),
      mash: new Inst(new THREE.BoxGeometry(1.5, 1.9, 0.5), M.mashrabiya(), { cast: true }),
      rail: new Inst(railingGeo(), M.paint(0x1e2226, 0.4, 0.7), { cast: true }),
      tank: new Inst(tankGeo(), M.paint(0xe4e2da, 0.42, 0.0), { cast: true }),
      stand: new Inst(standGeo(), M.paint(0x5d6166, 0.5, 0.6), { cast: true }),
      dish: new Inst(dishGeo(), M.paint(0xd6d6d6, 0.38, 0.35), { cast: true }),
      cond: new Inst(condenserGeo(), M.paint(0xcfcdc6, 0.5, 0.2), { cast: true }),
      wallLamp: new Inst(new THREE.BoxGeometry(0.16, 0.26, 0.12), M.lampLens(), { receive: false }),
      lamp: new Inst(lampGeo(), M.paint(0x262a2f, 0.45, 0.65), { cast: true }),
      lens: new Inst(new THREE.PlaneGeometry(0.62, 0.26).rotateX(PI / 2), M.lampLens(), { receive: false }),
      pool: new Inst(new THREE.PlaneGeometry(1, 1).rotateX(-PI / 2), M.lightPool(), { receive: false }),
      cone: new Inst(new THREE.ConeGeometry(1, 1, 24, 1, true).translate(0, -0.5, 0), M.shaft(true), { receive: false }),
      bollard: new Inst(bollardGeo(), M.concrete(), { cast: true }),
      barrier: new Inst(barrierGeo(), M.stripes(), { cast: true }),
      blink: new Inst(new THREE.SphereGeometry(0.09, 10, 8), M.amberLamp(), { receive: false }),
      mark: new Inst(new THREE.PlaneGeometry(1, 1).rotateX(-PI / 2), M.markings()),
      manhole: new Inst(new THREE.CylinderGeometry(0.34, 0.34, 0.02, 24), M.metal(0x2a2b2c, 0.6)),
      // Shop stock (unlit, fake-shaded, instance-coloured): shelving, boxed goods, bottles / cans.
      shelf: new Inst(shaded(new THREE.BoxGeometry(1, 1, 1)), M.shopStock(), { colors: true, receive: false }),
      prod: new Inst(shaded(new THREE.BoxGeometry(1, 1, 1)), M.shopStock(), { colors: true, receive: false }),
      can: new Inst(shaded(new THREE.CylinderGeometry(0.5, 0.5, 1, 10)), M.shopStock(), { colors: true, receive: false }),
      // Street furniture: signal poles + lenses, fire hydrants, gutter grates.
      signal: new Inst(signalGeo(), M.paint(0x16181a, 0.45, 0.6), { cast: true }),
      sigRed: new Inst(new THREE.CircleGeometry(0.1, 16), M.signalOff(0x3a0604), { receive: false }),
      sigGreen: new Inst(new THREE.CircleGeometry(0.1, 16), M.signalOff(0x032a12), { receive: false }),
      sigAmber: new Inst(new THREE.CircleGeometry(0.1, 16), this.own(new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 1.5, 0.12) })), { receive: false }),
      hydrant: new Inst(hydrantGeo(), M.paint(0xb3221b, 0.42, 0.25), { cast: true }),
      grate: new Inst(new THREE.BoxGeometry(0.62, 0.02, 0.34), M.metal(0x1c1d1e, 0.55)),
      tire: null, rim: null,
    };
    this._ground();
    this._lots();
    this._lampsAndFurniture();
    this._palms();
    this._cars();
    this._barricades();
    this._markings();
    this._streetDetails();
    this._facade();
    // Materials that should not cast shadows when merged.
    this.batch.build(this.group, new Set([M.shopInterior(), M.signFace(), M.lampLens(), M.markings()]));
    for (const k of Object.keys(this.inst)) if (this.inst[k]) this.inst[k].build(this.group);
    this._halos();
    // Place in the world, convert colliders + lamps.
    this.group.position.z = this.z;
    if (this.front) this.group.rotation.y = PI;
    this.colliders = this.colliders.map((c) => (this.front
      ? { ...c, minX: -c.maxX, maxX: -c.minX, minZ: this.z - c.maxZ, maxZ: this.z - c.minZ }
      : { ...c, minZ: c.minZ + this.z, maxZ: c.maxZ + this.z }));
    this.lampsWorld = this.lamps.map((l) => ({ p: this.toWorld(l.p), t: this.toWorld(l.t) }));
    this.facadeLightWorld = { p: this.toWorld(V(0, 0.3, -9)), t: this.toWorld(V(0, 6.5, -0.6)) };
    this.group.updateMatrixWorld(true);
  }

  box(minX, maxX, minZ, maxZ, extra = {}) { this.colliders.push({ minX, maxX, minZ, maxZ, ...extra }); }

  // ---------- ground: plaza, roads, sidewalks, curbs ----------
  _ground() {
    const B = this.batch, C = T.CURB;
    B.add(M.ground(), slab(240, 240, 6, 0.3), mtx(0, -0.03, -60));
    // Plaza (museum forecourt) + museum-side sidewalks.
    B.add(M.slabs(), slab(48, 10, 4), mtx(0, C, -5));
    for (const s of [-1, 1]) B.add(M.pavers(), slab(36, 3.4, 2), mtx(s * 42, C, -8.3));
    // Cross street + main street asphalt.
    B.add(M.asphalt(), slab(120, 9, 8), mtx(0, 0, (T.PLAZA + T.CROSS) / 2));
    const mainLen = T.CROSS - T.END;
    B.add(M.asphalt(), slab(T.ROAD * 2, mainLen, 8), mtx(0, 0, (T.CROSS + T.END) / 2));
    // Sidewalks: far side of the cross street + both sides of the main street.
    for (const s of [-1, 1]) {
      B.add(M.pavers(), slab(60 - T.ROAD, T.CROSS - T.BLOCK, 2), mtx(s * (T.ROAD + (60 - T.ROAD) / 2), C, (T.CROSS + T.BLOCK) / 2));
      B.add(M.pavers(), slab(T.FRONT - T.ROAD, T.BLOCK - T.END, 2), mtx(s * (T.ROAD + T.FRONT) / 2, C, (T.BLOCK + T.END) / 2));
      // Curbs (concrete), slightly proud of the pavers.
      B.add(M.concrete(), boxUV(0.18, C + 0.02, T.CROSS - T.END, 1), mtx(s * (T.ROAD + 0.09), (C + 0.02) / 2, (T.CROSS + T.END) / 2));
      B.add(M.concrete(), boxUV(60 - T.ROAD, C + 0.02, 0.18, 1), mtx(s * (T.ROAD + (60 - T.ROAD) / 2), (C + 0.02) / 2, T.CROSS - 0.09));
    }
    B.add(M.concrete(), boxUV(120, C + 0.02, 0.18, 1), mtx(0, (C + 0.02) / 2, T.PLAZA + 0.09));
    // Storm drains along the curbs.
    for (const s of [-1, 1]) for (let z = -28; z > T.END; z -= 17) B.add(M.metal(0x1c1d1e, 0.7), new THREE.BoxGeometry(0.4, 0.02, 0.9), mtx(s * (T.ROAD - 0.25), 0.005, z));
    // Manholes.
    for (const [x, z] of [[1.2, -36], [-1.4, -58], [0.6, -14.5], [-1.0, -74]]) this.inst.manhole.push(mtx(x, 0.006, z));
    // Player bounds.
    this.box(-T.BOUND_X - 1.6, -T.BOUND_X, T.BLOCK, 0, { wall: true });
    this.box(T.BOUND_X, T.BOUND_X + 1.6, T.BLOCK, 0, { wall: true });
    this.box(-T.FRONT - 30, -T.FRONT, T.END - 6, T.BLOCK, { wall: true });
    this.box(T.FRONT, T.FRONT + 30, T.END - 6, T.BLOCK, { wall: true });
    this.box(-T.FRONT, T.FRONT, T.END - 6, T.END + 0.4, { wall: true });
  }

  // ---------- buildings ----------
  _lots() {
    const R = this.rand;
    const TINTS = [0xe9dcc4, 0xdcc9a8, 0xeee6d6, 0xd6c7ae, 0xc9b79a, 0xe2d6c2, 0xbfb5a6, 0xd9cdb8];
    const lot = (w, m, i, opts = {}) => {
      const kind = opts.kind || (R() < 0.45 ? 'shop' : 'house');
      this._building({
        w, d: opts.d ?? 10 + R() * 3, floors: opts.floors ?? (2 + Math.floor(R() * 2.2)), kind, m,
        tint: col(TINTS[Math.floor(R() * TINTS.length)]).multiplyScalar(0.92 + R() * 0.1),
        najdi: R() < 0.55, balconies: R() < 0.6, sign: (i + (this.front ? 0 : 3)) % SHOP_SIGNS.length,
        sideL: opts.sideL, sideR: opts.sideR,
      });
    };
    // Main street, both sides (left faces +x, right faces -x).
    let i = 0;
    for (const s of [-1, 1]) {
      let z = T.BLOCK;
      let first = true;
      while (z > T.END - 4) {
        const w = 8 + R() * 4;
        const m = s < 0 ? mtx(-T.FRONT, 0, z, PI / 2) : mtx(T.FRONT, 0, z - w, -PI / 2);
        lot(w, m, i++, { kind: first ? 'shop' : undefined, sideL: first && s < 0, sideR: first && s > 0 });
        first = false;
        z -= w;
      }
    }
    // Far side of the cross street (face +z), beyond the corner lots.
    for (const s of [-1, 1]) {
      let x = 21;
      for (let k = 0; k < 3; k++) {
        const w = 9 + R() * 3;
        const m = s > 0 ? mtx(x, 0, T.BLOCK) : mtx(-x - w, 0, T.BLOCK);
        lot(w, m, i++);
        x += w;
      }
    }
    // Museum side of the cross street, beyond the plaza (face -z).
    for (const s of [-1, 1]) {
      let x = 24.5;
      for (let k = 0; k < 3; k++) {
        const w = 9 + R() * 3;
        const m = s > 0 ? mtx(x + w, 0, -6.6, PI) : mtx(-x, 0, -6.6, PI);
        lot(w, m, i++, { d: 12 });
        x += w;
      }
    }
  }

  _building(L) {
    const { w, d, floors, kind, m, tint } = L, R = this.rand, B = this.batch, I = this.inst;
    const at = (x, y, z, ry = 0, sx = 1, sy = 1, sz = 1) => mul(m, mtx(x, y, z, ry, sx, sy, sz));
    const H = floors * FH, PL = M.plaster();
    const trim = tint.clone().multiplyScalar(1.1), base = tint.clone().multiplyScalar(0.7);
    const GF = 3.4; // ground-floor height
    // Shell (a shop has a 1.6 m deep recess on the ground floor for its storefront).
    if (kind === 'shop') {
      B.add(PL, boxUV(w, H + 0.1 - GF, d, 3), at(w / 2, GF + (H + 0.1 - GF) / 2, -d / 2), tint);
      B.add(PL, boxUV(w, GF, d - 1.6, 3), at(w / 2, GF / 2, -1.6 - (d - 1.6) / 2), tint);
      for (const x of [0.25, w - 0.25]) B.add(M.granite(), boxUV(0.5, GF, 1.62, 1), at(x, GF / 2, -0.8));
      B.add(M.granite(), boxUV(w, 0.06, 1.6, 1), at(w / 2, GF - 0.03, -0.8));
    } else {
      B.add(PL, boxUV(w, H + 0.1, d, 3), at(w / 2, (H + 0.1) / 2, -d / 2), tint);
    }
    // Parapet ring + Najdi crenellations.
    B.add(PL, boxUV(w, 0.9, 0.22, 3), at(w / 2, H + 0.55, -0.11), trim);
    B.add(PL, boxUV(w, 0.9, 0.22, 3), at(w / 2, H + 0.55, -d + 0.11), trim);
    B.add(PL, boxUV(0.22, 0.9, d, 3), at(0.11, H + 0.55, -d / 2), trim);
    B.add(PL, boxUV(0.22, 0.9, d, 3), at(w - 0.11, H + 0.55, -d / 2), trim);
    if (L.najdi) for (let x = 0.32; x < w - 0.2; x += 0.62) B.add(PL, merlonGeo(), at(x, H + 1.0, -0.11), trim);
    // Storey bands + plinth.
    for (let f = 1; f < floors; f++) B.add(PL, boxUV(w + 0.1, 0.16, 0.12, 3), at(w / 2, f * FH + 0.05, 0.04), trim);
    if (kind !== 'shop') B.add(PL, boxUV(w + 0.04, 0.55, 0.08, 3), at(w / 2, 0.275, 0.02), base);
    // Ground floor.
    if (kind === 'shop') this._shopFront(L, at, GF); else this._houseFront(L, at);
    // Upper floors.
    const cols = Math.max(1, Math.floor((w - 0.8) / 2.5)), sp = w / cols;
    for (let f = 1; f < floors; f++) for (let c = 0; c < cols; c++) {
      const x = sp * (c + 0.5), y = f * FH;
      if (L.balconies && f >= 1 && (c + f) % 2 === 0 && R() < 0.75) this._balcony(at, x, y);
      else this._window(at, x, y + 1.25, kind === 'house' && R() < 0.16);
    }
    // Side facades of corner lots (face the cross street): windows on upper floors.
    for (const [flag, xf, ry] of [[L.sideL, -0.012, -PI / 2], [L.sideR, w + 0.012, PI / 2]]) {
      if (!flag) continue;
      const n = Math.max(1, Math.floor((d - 1) / 2.6));
      for (let f = 1; f < floors; f++) for (let k = 0; k < n; k++) {
        const zz = -((k + 0.5) * d) / n;
        this._windowAt(mul(m, mtx(xf, f * FH + 1.25, zz, ry)), R() < 0.4);
      }
      const lp = mul(m, mtx(xf, 2.0, -d * 0.5, ry));
      I.winLit.push(mul(lp, mtx(0, 0, 0, 0, 2.2, 1.6, 1)), col(0xffd9a0).multiplyScalar(1.3));
      I.frame.push(mul(lp, mtx(0, 0, 0, 0, 1.76, 1.07, 1)));
    }
    // Roof props.
    const nT = 1 + Math.floor(R() * 2.4);
    for (let k = 0; k < nT; k++) {
      const p = at(0.9 + R() * (w - 1.8), H + 0.1, -1.5 - R() * (d - 3));
      I.stand.push(p); I.tank.push(p);
    }
    if (R() < 0.6) I.dish.push(at(0.8 + R() * (w - 1.6), H + 0.1, -0.9, R() * 0.8 - 0.4));
    for (let k = 0; k < 2; k++) if (R() < 0.6) I.cond.push(at(1 + R() * (w - 2), H + 0.1, -3 - R() * (d - 5)));
  }

  _windowAt(mat, lit) {
    const I = this.inst, R = this.rand;
    if (lit) {
      const t = R();
      const c = t < 0.6 ? col(0xffd29a) : t < 0.85 ? col(0xfff1dc) : col(0x9fc4ff);
      I.winLit.push(mat, c.multiplyScalar(0.9 + R() * 0.6));
    } else I.winDark.push(mat);
    I.frame.push(mat);
  }
  _window(at, x, y, mash) {
    const R = this.rand, lit = mash ? R() < 0.7 : R() < 0.33;
    this._windowAt(at(x, y, 0.012), lit);
    if (mash) this.inst.mash.push(at(x, y - 0.05, 0.25));
    else if (R() < 0.3) this.inst.ac.push(at(x + 0.22, y - 0.45, 0.02));
  }
  _balcony(at, x, y) {
    const R = this.rand, B = this.batch, I = this.inst;
    B.add(M.concrete(), boxUV(2.4, 0.14, 1.05, 1), at(x, y + 0.07, 0.52));
    I.rail.push(at(x, y + 0.14, 0.02));
    const lit = R() < 0.4;
    const m = at(x, y + 1.25, 0.012, 0, 0.88, 1.47, 1);
    if (lit) I.winLit.push(m, col(0xffcf96).multiplyScalar(1 + R() * 0.4)); else I.winDark.push(m);
    I.frame.push(m);
  }

  _houseFront(L, at) {
    const { w } = L, R = this.rand, B = this.batch, I = this.inst;
    const dx = Math.min(w - 1.6, 1.6 + R() * (w * 0.35));
    // Door + stone surround + canopy + wall lamp + house number.
    B.add(M.wood(), boxUV(1.1, 2.25, 0.08, 1), at(dx, 1.125, 0.04));
    B.add(M.concrete(), boxUV(1.42, 0.16, 0.18, 1), at(dx, 2.33, 0.09));
    for (const s of [-1, 1]) B.add(M.concrete(), boxUV(0.16, 2.3, 0.16, 1), at(dx + s * 0.63, 1.15, 0.08));
    B.add(M.concrete(), boxUV(1.8, 0.1, 0.8, 1), at(dx, 2.62, 0.4));
    B.add(M.brass(), new THREE.BoxGeometry(0.04, 0.22, 0.06), at(dx + 0.38, 1.05, 0.1));
    I.wallLamp.push(at(dx + 0.95, 2.15, 0.07));
    B.add(M.paint(0x1f4f8a, 0.4, 0.2), new THREE.BoxGeometry(0.34, 0.22, 0.03), at(dx - 0.95, 2.0, 0.02));
    // Garage roller door on wide plots.
    if (w > 9.6) B.add(M.shutter(), boxUV(2.9, 2.5, 0.08, 1), at(w - 2.0, 1.25, 0.04));
    // High, small ground-floor windows (privacy).
    const gx = w > 9.6 ? [dx + 1.9] : [dx + 1.9, dx - 1.9];
    for (const x of gx) if (x > 0.9 && x < w - 0.9) { const m = at(x, 2.0, 0.012, 0, 0.75, 0.5, 1); if (R() < 0.3) I.winLit.push(m, col(0xffd9a0)); else I.winDark.push(m); I.frame.push(m); }
  }

  _shopFront(L, at, GF) {
    const { w } = L, R = this.rand, B = this.batch, I = this.inst;
    const sign = SHOP_SIGNS[L.sign], cell = sign.shop;
    const gw = w - 1.0, gh = GF - 0.45;
    const u0 = (cell % 2) * 0.5, v0 = cell < 2 ? 0.5 : 0;
    // Lit interior backdrop on the recess back wall + shopfront glass + mullions.
    B.add(M.shopInterior(), planeUV(gw, gh, u0, v0, u0 + 0.5, v0 + 0.5), at(w / 2, 0.08 + gh / 2, -1.58));
    B.add(M.shopGlass(), new THREE.PlaneGeometry(gw, gh), at(w / 2, 0.08 + gh / 2, -0.05));
    const mul_ = M.paint(0x2a2d31, 0.35, 0.8);
    const nm = Math.max(2, Math.round(gw / 1.6));
    for (let k = 0; k <= nm; k++) B.add(mul_, new THREE.BoxGeometry(0.07, gh, 0.1), at(0.5 + (k * gw) / nm, 0.08 + gh / 2, -0.04));
    B.add(mul_, new THREE.BoxGeometry(gw, 0.08, 0.12), at(w / 2, 0.08 + gh, -0.04));
    B.add(mul_, new THREE.BoxGeometry(gw, 0.08, 0.12), at(w / 2, 0.08, -0.04));
    // Shop floor inside the recess.
    B.add(M.granite(), boxUV(gw, 0.04, 1.55, 1), at(w / 2, T.CURB > 0 ? 0.02 : 0.02, -0.8));
    // 3D gondola shelving against the back wall, stocked with boxed goods and bottles, plus a counter:
    // real parallax behind the glass (all instanced => 3 draw calls for every shop in the district).
    const ST = STOCK[L.sign % STOCK.length], pal = ST.pal;
    const R2 = prng(Math.floor(w * 977) + L.sign * 31 + (this.front ? 1 : 2)); // own stream: layout stays put
    const rr = (r) => r[0] + R2() * (r[1] - r[0]);
    const UW = 1.2, UD = 0.36, pitch = 1.35, units = Math.max(1, Math.floor((gw - 0.5) / pitch));
    const sx0 = w / 2 - ((units - 1) * pitch) / 2, zs = -1.36;
    for (let k = 0; k < units; k++) {
      const ux = sx0 + k * pitch;
      for (const e of [-1, 1]) I.shelf.push(at(ux + e * (UW / 2 - 0.02), 0.08 + 1.06, zs, 0, 0.04, 2.12, UD), col(0x8e8c86));
      I.shelf.push(at(ux, 0.08 + 1.06, zs - UD / 2 + 0.01, 0, UW, 2.12, 0.02), col(0x6e6c68));
      for (const by of [0.24, 0.72, 1.2, 1.68, 2.1]) {
        I.shelf.push(at(ux, 0.08 + by, zs, 0, UW - 0.04, 0.03, UD), col(0xbab8b0));
        if (by > 2) continue;
        let px = ux - UW / 2 + 0.07;
        for (;;) {
          const pw = rr(ST.w), pd = rr(ST.d);
          if (px + pw > ux + UW / 2 - 0.05) break;
          // One slot: a single item, or a stack of folded/flat goods (fabric, bread, boxes).
          const round = R2() < ST.round, layers = round ? 1 : Math.round(rr(ST.stack));
          let y = 0.08 + by + 0.015;
          for (let j = 0; j < layers; j++) {
            const ph = rr(ST.h), jw = j ? (R2() - 0.5) * 0.03 : 0;
            const c = col(pal[Math.floor(R2() * pal.length)]).multiplyScalar(0.65 + R2() * 0.45);
            (round ? I.can : I.prod).push(at(px + pw / 2 + jw, y + ph / 2, zs + UD / 2 - pd / 2 - 0.02, 0, pw, ph, pd), c);
            y += ph + 0.002;
          }
          px += pw + (ST.tight ? 0.002 + R2() * 0.005 : 0.01 + R2() * 0.035);
        }
      }
    }
    I.shelf.push(at(0.95, 0.08 + 0.48, -0.75, 0, 0.55, 0.96, 1.15), col(0x5a4636));          // counter
    I.shelf.push(at(0.95, 0.08 + 0.975, -0.75, 0, 0.6, 0.03, 1.2), col(0xd8d4c8));          // counter top
    for (let k = 0; k < 3; k++) I.prod.push(at(0.9 + (R2() - 0.5) * 0.3, 0.08 + 0.99 + 0.06, -1.1 + k * 0.32, R2(), 0.14, 0.12, 0.12), col(pal[Math.floor(R2() * pal.length)]));
    // Half-closed roller shutter on some shops.
    if (R() < 0.25) B.add(M.shutter(), boxUV(gw, gh * 0.45, 0.06, 1), at(w / 2, 0.08 + gh - gh * 0.225, -0.12));
    // Sign box + illuminated face.
    B.add(M.paint(0x15171a, 0.4, 0.6), new THREE.BoxGeometry(w - 0.5, 0.95, 0.22), at(w / 2, GF + 0.62, 0.11));
    const r0 = L.sign;
    B.add(M.signFace(), planeUV(w - 0.75, 0.78, 0, 1 - (r0 + 1) / SHOP_SIGNS.length, 1, 1 - r0 / SHOP_SIGNS.length), at(w / 2, GF + 0.62, 0.225));
    // Fabric awning (sloped) on some shops.
    if (R() < 0.55) {
      const aw = new THREE.PlaneGeometry(w - 0.9, 1.35).rotateX(-PI / 2 + 0.42);
      B.add(M.vertexPaint(0.9), aw, at(w / 2, GF - 0.32, 0.62), col(sign.edge).multiplyScalar(0.55));
    }
  }

  // ---------- lamps, bollards, benches, bins ----------
  _lampsAndFurniture() {
    const I = this.inst, B = this.batch, C = T.CURB;
    const addLamp = (x, z, dx, dz, h0 = C) => {
      const ang = Math.atan2(-dz, dx);
      I.lamp.push(mtx(x, h0, z, ang));
      const lx = x + dx * 1.85, lz = z + dz * 1.85;
      I.lens.push(mtx(lx, h0 + 7.15, lz, ang));
      I.pool.push(mtx(lx, 0.012, lz, 0, 10, 1, 10));
      I.cone.push(mtx(lx, h0 + 7.12, lz, 0, 2.7, 7.1, 2.7));
      this.lamps.push({ p: V(lx, h0 + 7.08, lz), t: V(lx + dx * 0.4, 0, lz + dz * 0.4) });
      this.box(x - 0.18, x + 0.18, z - 0.18, z + 0.18);
    };
    // Main street: staggered on both sides, arms over the road.
    for (let z = -27; z > T.END + 2; z -= 14) addLamp(-(T.ROAD + 0.55), z, 1, 0);
    for (let z = -34; z > T.END + 2; z -= 14) addLamp(T.ROAD + 0.55, z, -1, 0);
    // Cross street (far side) and plaza edge.
    for (const x of [-27, -13, 13, 27]) addLamp(x, T.CROSS - 0.6, 0, 1);
    for (const x of [-15, 15]) addLamp(x, T.PLAZA + 0.6, 0, -1);
    // Bollards along the plaza edge (gap in the middle for the walkway).
    for (let x = 5.5; x < 21; x += 2.3) for (const s of [-1, 1]) {
      I.bollard.push(mtx(s * x, C, T.PLAZA + 0.55));
      this.box(s * x - 0.14, s * x + 0.14, T.PLAZA + 0.41, T.PLAZA + 0.69, { top: C + 0.9 });
    }
    // Benches + bins on the plaza.
    for (const s of [-1, 1]) {
      const bx = s * 9.5, bz = -6.2;
      for (let k = 0; k < 3; k++) B.add(M.wood(), boxUV(1.9, 0.05, 0.12, 1), mtx(bx, C + 0.46, bz - 0.16 + k * 0.16));
      for (let k = 0; k < 2; k++) B.add(M.wood(), boxUV(1.9, 0.12, 0.04, 1), mtx(bx, C + 0.68 + k * 0.16, bz + 0.26, 0, 1, 1, 1, 0.15));
      for (const e of [-0.8, 0.8]) B.add(M.paint(0x1c1f22, 0.4, 0.7), new THREE.BoxGeometry(0.06, 0.45, 0.5), mtx(bx + e, C + 0.225, bz + 0.05));
      this.box(bx - 1.0, bx + 1.0, bz - 0.35, bz + 0.35, { top: C + 0.5 });
      B.add(M.paint(0x234a32, 0.5, 0.5), new THREE.CylinderGeometry(0.28, 0.25, 0.9, 16), mtx(bx + s * 1.6, C + 0.45, bz));
      B.add(M.paint(0x182a20, 0.5, 0.5), new THREE.CylinderGeometry(0.3, 0.3, 0.05, 16), mtx(bx + s * 1.6, C + 0.92, bz));
      this.box(bx + s * 1.6 - 0.3, bx + s * 1.6 + 0.3, bz - 0.3, bz + 0.3, { top: C + 0.95 });
    }
    // Facade floodlight fixture on the plaza.
    B.add(M.metal(0x222426, 0.4), new THREE.BoxGeometry(0.5, 0.25, 0.4), mtx(0, C + 0.12, -9, 0, 1, 1, 1, -0.5));
  }

  // ---------- date palms ----------
  _palms() {
    const B = this.batch, R = this.rand, C = T.CURB;
    const spots = [[-12, -3.5], [12, -3.5], [-18.5, -7.5], [18.5, -7.5], [-9.5, T.CROSS - 1.8], [9.5, T.CROSS - 1.8], [-18, T.CROSS - 1.8], [18, T.CROSS - 1.8]];
    for (let z = -40; z > T.END + 4; z -= 14) { spots.push([-(T.ROAD + 2.2), z]); spots.push([T.ROAD + 2.2, z - 7]); }
    for (const [x, z] of spots) {
      const h = 6.5 + R() * 2.5, lean = (R() - 0.5) * 1.2;
      const pts = [V(0, 0, 0), V(lean * 0.25, h * 0.35, lean * 0.05), V(lean * 0.7, h * 0.72, lean * 0.12), V(lean, h, lean * 0.18)];
      const trunk = taperTube(pts, (t) => 0.27 - t * 0.08 + Math.max(0, 0.16 - t * 0.9), { tubular: 26, radial: 12 });
      const uv = trunk.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (h / 0.9), uv.getY(i) * 2);
      const base = mtx(x, C, z, R() * PI * 2);
      B.add(M.bark(), trunk, base);
      const top = pts[3];
      // Leaf boots (old frond bases) + crown.
      for (let k = 0; k < 12; k++) {
        const a = k * 2.39;
        const cone = new THREE.ConeGeometry(0.09, 0.7, 6).translate(0, 0.35, 0);
        B.add(M.bark(), cone, mul(base, mtx(top.x + Math.cos(a) * 0.18, top.y - 0.6 + (k % 3) * 0.2, top.z + Math.sin(a) * 0.18, a, 1, 1, 1, 0.9)));
      }
      for (let k = 0; k < 22; k++) {
        const yaw = k * 2.39996 + R() * 0.2;
        const ring = k < 7 ? 0.55 : k < 15 ? 0.08 : -0.42;
        const len = 2.8 + R() * 0.9;
        const g = new THREE.PlaneGeometry(len, 0.95, 12, 2).rotateX(-PI / 2).translate(len / 2, 0, 0);
        const p = g.attributes.position;
        for (let i = 0; i < p.count; i++) {
          const t = p.getX(i) / len, zz = p.getZ(i);
          p.setY(i, p.getY(i) - t * t * len * (0.42 + R() * 0.02) + Math.abs(zz) * 0.55 * (1 - t * 0.5));
          p.setZ(i, zz * (1 - t * 0.55));
        }
        g.computeVertexNormals();
        B.add(M.frond(), g, mul(base, mtx(top.x, top.y + 0.05, top.z, yaw, 1, 1, 1, 0, ring + (R() - 0.5) * 0.25)));
      }
      // Date clusters.
      for (let c = 0; c < 3; c++) {
        const a = c * 2.1 + R();
        for (let k = 0; k < 18; k++) {
          const dr = R() * 0.32, dy = -R() * 0.9;
          B.add(M.paint(0x9c4a16, 0.32, 0.0), new THREE.IcosahedronGeometry(0.05, 0), mul(base, mtx(top.x + Math.cos(a) * (0.35 + dr), top.y - 0.35 + dy, top.z + Math.sin(a) * (0.35 + dr))));
        }
      }
      this.box(x - 0.3, x + 0.3, z - 0.3, z + 0.3);
    }
  }

  // ---------- parked cars ----------
  _cars() {
    const g = carGeos(), B = this.batch, R = this.rand;
    this.inst.tire = new Inst(g.tire, M.rubber(), { cast: true });
    this.inst.rim = new Inst(g.rim, M.metal(0xb9bec4, 0.25), { cast: true });
    const PAINTS = [0xe8e8e6, 0x9aa0a6, 0x121416, 0x1d2f4f, 0x7a1414, 0xc9b896, 0x3a3d40];
    const spots = [[-1, -31], [-1, -45.5], [-1, -66.5], [1, -38], [1, -58.5], [1, -73]];
    spots.forEach(([s, z], k) => {
      const suv = R() < 0.4;
      const yaw = s < 0 ? -PI / 2 : PI / 2; // parked facing traffic on each side
      const x = s * (T.ROAD - 1.18);
      const base = mul(mtx(x, 0, z, yaw), mtx(-2.25, 0, 0, 0, 1, suv ? 1.14 : 1, suv ? 1.06 : 1));
      const paint = col(PAINTS[k % PAINTS.length]);
      B.add(M.carPaint(), g.body.clone(), base, paint);
      B.add(M.tintedGlass(), g.glass.clone(), base);
      B.add(M.carPaint(), g.trim.clone(), base, paint);
      B.add(M.rubber(), g.dark.clone(), base);
      B.add(M.paint(0xf2f2ea, 0.4, 0.0), g.plates.clone(), base);
      B.add(M.headLight(), g.heads.clone(), base);
      B.add(M.tailLight(), g.tails.clone(), base);
      for (const wx of [0.92, 3.55]) for (const wz of [-0.8, 0.8]) {
        const wm = mul(base, mtx(wx, 0.36, wz));
        this.inst.tire.push(wm); this.inst.rim.push(wm);
      }
      this.box(x - 0.95, x + 0.95, z - 2.3, z + 2.3, { top: suv ? 1.25 : 1.15 });
    });
    for (const k of Object.keys(g)) if (!['tire', 'rim'].includes(k)) g[k].dispose();
  }

  // ---------- barricades + "road closed" ----------
  _barricades() {
    const I = this.inst;
    for (const s of [-1, 1]) for (let z = T.PLAZA - 0.9; z > T.CROSS; z -= 2.0) {
      I.barrier.push(mtx(s * (T.BOUND_X + 0.3), 0, z, PI / 2));
      if (Math.round(z) % 2 === 0) I.blink.push(mtx(s * (T.BOUND_X + 0.3), 0.92, z));
    }
    for (let x = -T.FRONT + 1; x < T.FRONT; x += 2.0) {
      I.barrier.push(mtx(x, x > T.ROAD || x < -T.ROAD ? T.CURB : 0, T.END + 0.2));
      I.blink.push(mtx(x, 0.92 + (Math.abs(x) > T.ROAD ? T.CURB : 0), T.END + 0.2));
    }
    const tex = textTexture([{ text: 'الطريق مغلق', size: 92, weight: 900, color: '#c81e1e' }, { text: 'أعمال صيانة', size: 52, color: '#222' }], { w: 768, h: 384, bg: '#f4f1e6', border: '#c81e1e' });
    const sm = this.own(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.12 }));
    sm.userData.ownTexture = tex;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.2), sm);
    sign.position.set(0, 1.9, T.END + 0.5);
    this.group.add(sign);
    this.batch.add(M.paint(0x8a8d90, 0.4, 0.8), new THREE.BoxGeometry(0.08, 1.4, 0.08), mtx(-0.9, 0.7, T.END + 0.45));
    this.batch.add(M.paint(0x8a8d90, 0.4, 0.8), new THREE.BoxGeometry(0.08, 1.4, 0.08), mtx(0.9, 0.7, T.END + 0.45));
  }

  // ---------- traffic signals, street-name signs, hydrants, gutter grates ----------
  _streetDetails() {
    const I = this.inst, B = this.batch, C = T.CURB;
    // Night operation: signals flash amber (one shared material blinks), red / green aspects dark.
    const head = (m) => {
      I.signal.push(m);
      I.sigRed.push(mul(m, mtx(0, 3.39, 0.335)));
      I.sigAmber.push(mul(m, mtx(0, 3.07, 0.335)));
      I.sigGreen.push(mul(m, mtx(0, 2.75, 0.335)));
    };
    const tex = streetSignTexture();
    const sm = this.own(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45, metalness: 0.2, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.32 }));
    sm.userData.ownTexture = tex;
    const corners = [[-1, T.CROSS - 0.75], [1, T.CROSS - 0.75], [-1, T.PLAZA + 0.75], [1, T.PLAZA + 0.75]];
    corners.forEach(([s, z]) => {
      const x = s * (T.ROAD + 0.75);
      head(mtx(x, C, z, z < T.CROSS ? PI : 0));          // faces the main street / the plaza
      head(mtx(x, C, z, s < 0 ? -PI / 2 : PI / 2));      // faces the cross street
      this.box(x - 0.16, x + 0.16, z - 0.16, z + 0.16);
      // Street-name blades (two-sided): museum street along z, palm street along x.
        for (const [ry, r] of [[PI / 2, 0], [0, 1]]) for (const flip of [0, PI]) {
        B.add(sm, planeUV(1.0, 0.26, 0, r ? 0 : 0.5, 1, r ? 0.5 : 1), mtx(x, C + 2.45 + r * 0.3, z, ry + flip));
      }
    });
    // Fire hydrants on both sidewalks + gutter grates along the curbs of the main street.
    for (const s of [-1, 1]) {
      for (let z = T.BLOCK - 6 - (s > 0 ? 7 : 0); z > T.END + 6; z -= 17) {
        const x = s * (T.ROAD + 0.45);
        I.hydrant.push(mtx(x, C, z, s < 0 ? PI / 2 : -PI / 2));
        this.box(x - 0.16, x + 0.16, z - 0.16, z + 0.16, { top: C + 0.8 });
      }
      for (let z = T.CROSS - 4; z > T.END + 3; z -= 11) I.grate.push(mtx(s * (T.ROAD - 0.22), 0.012, z, PI / 2));
    }
  }

  // ---------- road markings ----------
  _markings() {
    const I = this.inst, y = 0.004;
    for (let z = T.BLOCK - 2; z > T.END + 3; z -= 6) I.mark.push(mtx(0, y, z, 0, 0.14, 1, 3));
    for (const s of [-1, 1]) I.mark.push(mtx(s * (T.ROAD - 2.35), y, (T.BLOCK - 3 + T.END) / 2, 0, 0.1, 1, T.BLOCK - 3 - T.END));
    I.mark.push(mtx(-T.ROAD / 2, y, T.CROSS - 0.6, 0, T.ROAD - 0.2, 1, 0.35));
    for (let z = T.PLAZA - 1.2; z > T.CROSS + 0.8; z -= 1.0) I.mark.push(mtx(0, y, z, 0, 4.2, 1, 0.5));
    for (let x = -T.ROAD + 0.6; x < T.ROAD - 0.3; x += 1.0) I.mark.push(mtx(x, y, T.BLOCK - 1.2, 0, 0.5, 1, 2.6));
    for (const x of [-40, -30, 30, 40]) I.mark.push(mtx(x, y, (T.PLAZA + T.CROSS) / 2, 0, 3, 1, 0.14));
  }

  // ---------- museum facade (pieces fall during the final collapse) ----------
  _facade() {
    this.facade = new THREE.Group();
    this.facadePieces = [];
    const F = this.facade, fw = 44, fh = 11, depth = 0.6;
    const add = (geo, mat, x, y, z, { cast = true, ry = 0 } = {}) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z); m.rotation.y = ry;
      m.castShadow = cast; m.receiveShadow = true;
      F.add(m); this.facadePieces.push(m);
      return m;
    };
    const SB = M.stoneBlocks(), LS = M.limestone();
    const sideW = fw / 2 - DOOR_W / 2;
    for (const s of [-1, 1]) add(boxUV(sideW, fh, depth, 3), SB, s * (DOOR_W / 2 + sideW / 2), fh / 2, -depth / 2);
    add(boxUV(DOOR_W, fh - DOOR_H, depth, 3), SB, 0, DOOR_H + (fh - DOOR_H) / 2, -depth / 2);
    // Return walls (the museum body seen past the facade edges).
    for (const s of [-1, 1]) add(boxUV(0.6, fh, 22, 3), SB, s * (fw / 2 - 0.3), fh / 2, 11);
    // Plinth, entablature, cornice.
    add(boxUV(fw + 0.4, 0.9, 0.3, 2), M.granite(), 0, 0.45, -depth - 0.15);
    add(boxUV(fw + 0.6, 1.0, 0.5, 2), LS, 0, fh - 1.4, -depth - 0.25);
    add(boxUV(fw + 1.2, 0.5, 1.3, 2), LS, 0, fh + 0.05, -0.55);
    add(boxUV(fw + 1.6, 0.22, 1.6, 2), M.metal(0x1b1d1f, 0.5), 0, fh + 0.4, -0.6);
    // Pediment over the central portico.
    const ps = new THREE.Shape(); ps.moveTo(-10.6, 0); ps.lineTo(10.6, 0); ps.lineTo(0, 3.1); ps.closePath();
    const ped = new THREE.ExtrudeGeometry(ps, { depth: 1.1, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.08, bevelSegments: 2 });
    const pu = ped.attributes.uv; for (let i = 0; i < pu.count; i++) pu.setXY(i, pu.getX(i) / 3, pu.getY(i) / 3);
    add(ped, SB, 0, fh + 0.5, -1.25);
    // Fluted columns with bases and capitals.
    const colGeo = () => {
      const shaft = ridge(lathe([[0.4, 0], [0.38, 4.5], [0.34, 9.2]], { alongZ: false, segments: 40, samples: 12 }), 20, 0.035);
      const b = lathe([[0.62, 0], [0.62, 0.25], [0.5, 0.32], [0.48, 0.5], [0.4, 0.55]], { alongZ: false, segments: 32, samples: 10 });
      const cap = lathe([[0.34, 0], [0.46, 0.25], [0.56, 0.45]], { alongZ: false, segments: 32, samples: 8 });
      return mergeParts([[b, null], [shaft, mtx(0, 0.5, 0)], [cap, mtx(0, 9.7, 0)], [new THREE.BoxGeometry(1.2, 0.22, 1.2), mtx(0, 10.26, 0)]]);
    };
    for (let i = -3; i <= 3; i++) if (i !== 0) add(colGeo(), LS, i * 3.2, 0, -depth - 0.75);
    // Tall windows between the columns (dark glass, a few faintly lit from inside).
    const fr = windowFrameGeo();
    for (const x of [-8, -4.8, 4.8, 8, -14, 14, -18, 18]) {
      const lit = Math.abs(x) === 8;
      const glass = new THREE.PlaneGeometry(1.25, 1.5);
      const gm = add(glass, lit ? this.own(new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 0.32, 0.22) })) : M.windowDark(), x, 4.6, -depth - 0.012, { cast: false });
      gm.rotation.y = PI; gm.scale.set(1.4, 3.0, 1);
      const fm = add(fr.clone(), M.limestone(), x, 4.6, -depth - 0.012);
      fm.rotation.y = PI; fm.scale.set(1.4, 3.0, 1.4);
    }
    fr.dispose();
    // Door surround (brass) + the illuminated name board + banners.
    const surround = mergeParts([[new THREE.BoxGeometry(0.22, DOOR_H + 0.3, 0.3), mtx(-DOOR_W / 2 - 0.11, (DOOR_H + 0.3) / 2, 0)], [new THREE.BoxGeometry(0.22, DOOR_H + 0.3, 0.3), mtx(DOOR_W / 2 + 0.11, (DOOR_H + 0.3) / 2, 0)], [new THREE.BoxGeometry(DOOR_W + 0.44, 0.24, 0.3), mtx(0, DOOR_H + 0.18, 0)]]);
    add(surround, M.brass(), 0, 0, -depth - 0.15);
    const tex = textTexture([{ text: BRAND.sign, size: 120, weight: 900, color: '#f2ead6' }, { text: BRAND.signSub, size: 52, weight: 700, color: '#c9a45a' }], { w: 1280, h: 320, bg: 'rgba(0,0,0,0)', border: null });
    const sm = this.own(new THREE.MeshStandardMaterial({ map: tex, transparent: true, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.55, roughness: 0.5 }));
    sm.userData.ownTexture = tex;
    const sign = add(new THREE.PlaneGeometry(10, 2.5), sm, 0, fh - 1.45, -depth - 0.52, { cast: false });
    sign.rotation.y = PI;
    for (const s of [-1, 1]) {
      const b = add(new THREE.PlaneGeometry(2.1, 6.3), M.banner(), s * 11.2, 6.4, -depth - 0.05, { cast: false });
      b.rotation.y = PI;
      add(new THREE.CylinderGeometry(0.04, 0.04, 2.4, 8).rotateZ(PI / 2), M.brass(), s * 11.2, 9.6, -depth - 0.08);
    }
    // Uplights at each column base + soft wash planes on the columns.
    const wash = this.own(new THREE.MeshBasicMaterial({ map: M.lightPool().map, color: 0xffc78f, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false }));
    for (let i = -3; i <= 3; i++) {
      if (i === 0) continue;
      const x = i * 3.2;
      add(new THREE.BoxGeometry(0.3, 0.12, 0.3), M.lampLens(), x, 0.06 + T.CURB, -depth - 1.6, { cast: false });
      const w = add(new THREE.PlaneGeometry(2.4, 9), wash, x, 4.5, -depth - 1.27, { cast: false });
      w.rotation.y = PI; w.renderOrder = 4;
    }
    // The approach facade never collapses: merge it into one mesh per material (~40 fewer draw calls).
    if (this.front) { this.group.add(bake(F)); this.facadePieces = []; } else this.group.add(F);
    // Facade colliders (door gap stays open until the collapse seals it).
    this.box(-22, -DOOR_W / 2, -1.0, 0, { wall: true });
    this.box(DOOR_W / 2, 22, -1.0, 0, { wall: true });
    for (let i = -3; i <= 3; i++) if (i !== 0) this.box(i * 3.2 - 0.62, i * 3.2 + 0.62, -depth - 1.4, -depth - 0.1);
  }

  // Glow sprites around lamp lenses (reads as light even without bloom).
  _halos() {
    const pos = new Float32Array(this.lamps.length * 3);
    this.lamps.forEach((l, i) => { pos[i * 3] = l.p.x; pos[i * 3 + 1] = l.p.y + 0.06; pos[i * 3 + 2] = l.p.z; });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(g, M.halo());
    pts.frustumCulled = false;
    this.group.add(pts);
  }

  // Monster bursts out of the road: jagged hole + heaved asphalt slabs.
  addCrater(wx, wz) {
    const [x, z] = this.toLocal(wx, wz);
    const hole = new THREE.CircleGeometry(1.7, 20).rotateX(-PI / 2);
    const hp = hole.attributes.position;
    for (let i = 1; i < hp.count; i++) { const f = 0.65 + Math.random() * 0.55; hp.setX(i, hp.getX(i) * f); hp.setZ(i, hp.getZ(i) * f); }
    const hm = new THREE.Mesh(hole, M.basicGlow(0x020202));
    hm.position.set(x, 0.016, z);
    this.group.add(hm);
    this.craters.push(hm);
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * PI * 2 + Math.random() * 0.3, r = 1.6 + Math.random() * 0.7;
      const s = new THREE.Mesh(boxUV(0.5 + Math.random() * 0.7, 0.14, 0.4 + Math.random() * 0.5, 8), M.asphalt());
      s.position.set(x + Math.cos(a) * r, 0.1 + Math.random() * 0.15, z + Math.sin(a) * r);
      s.rotation.set((Math.random() - 0.5) * 0.9, a, (Math.random() - 0.5) * 0.9);
      s.castShadow = s.receiveShadow = true;
      this.group.add(s);
      this.craters.push(s);
    }
  }
  clearCraters() { this.craters.forEach((m) => { m.geometry.dispose(); m.removeFromParent(); }); this.craters = []; }

  startCollapse() {
    this.collapseT = 0;
    this.colliders.push(this.front
      ? { minX: -DOOR_W / 2, maxX: DOOR_W / 2, minZ: this.z, maxZ: this.z + 1.2, seal: true }
      : { minX: -DOOR_W / 2, maxX: DOOR_W / 2, minZ: this.z - 1.2, maxZ: this.z, seal: true });
  }

  update(dt, t) {
    // Amber barricade blinkers (shared material => one uniform change).
    const on = Math.sin(t * 6.3) > 0;
    M.amberLamp().color.setRGB(on ? 4 : 0.25, on ? 1.8 : 0.1, on ? 0.2 : 0.02);
    const sig = (t % 1.2) < 0.6; // flashing-amber night mode, 50 flashes / min
    this.inst.sigAmber.mat.color.setRGB(sig ? 3.2 : 0.12, sig ? 1.5 : 0.05, sig ? 0.12 : 0.01);
    if (this.collapseT < 0 || this.collapseT > 7) return;
    this.collapseT += dt;
    const k = easeInCubic(Math.min(1, this.collapseT / 4));
    this.facadePieces.forEach((p, i) => {
      p.position.y -= dt * k * (3 + (i % 3));
      p.rotation.x += dt * k * 0.12 * (i % 2 ? 1 : -1);
      p.rotation.z += dt * k * 0.05 * ((i % 3) - 1);
    });
  }

  dispose() {
    disposeTree(this.group);
    this.ownMats.forEach((m) => { if (m.userData.ownTexture) m.userData.ownTexture.dispose(); m.dispose(); });
    this.group.removeFromParent();
  }
}
