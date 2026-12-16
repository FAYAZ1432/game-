// Geometry kit: tapered tubes, smooth lathes, segmented bodies, and a baker that
// merges a whole specimen into one mesh per material (few draw calls, high detail).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const lerp = (a, b, t) => a + (b - a) * t;
const _p = new THREE.Vector3();
const _v = new THREE.Vector3();

// Shared unit primitives (scaled by the mesh transform, cloned only when baking).
export const UNIT = {
  sphere: new THREE.SphereGeometry(1, 20, 14),
  sphereHi: new THREE.SphereGeometry(1, 40, 28),
  cone: new THREE.ConeGeometry(1, 1, 10).translate(0, 0.5, 0),
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 24),
  eye: new THREE.SphereGeometry(1, 40, 28),       // UV-mapped: hexagonal facet normal map tiles over it
  ring: new THREE.TorusGeometry(1, 0.24, 6, 18),  // arthrodial (joint) membrane collar
};

// Tube along a Catmull-Rom curve with radius(t) taper.
export function taperTube(points, radius, { tubular = 20, radial = 10 } = {}) {
  const pts = points.map((p) => (p.isVector3 ? p : V(...p)));
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  const g = new THREE.TubeGeometry(curve, tubular, 1, radial, false);
  const rf = typeof radius === 'function' ? radius : () => radius;
  const pos = g.attributes.position;
  for (let i = 0; i <= tubular; i++) {
    const t = i / tubular;
    curve.getPointAt(t, _p);
    const r = Math.max(rf(t), 0.0005);
    for (let j = 0; j <= radial; j++) {
      const k = i * (radial + 1) + j;
      _v.fromBufferAttribute(pos, k).sub(_p).multiplyScalar(r).add(_p);
      pos.setXYZ(k, _v.x, _v.y, _v.z);
    }
  }
  pos.needsUpdate = true;
  g.userData.curve = curve;
  return g;
}

// Smooth lathe from sparse [r, y] control points, revolved and laid along +Z.
export function lathe(profile, { segments = 32, samples = 40, alongZ = true, phiStart = 0, phiLength = Math.PI * 2 } = {}) {
  const spline = new THREE.SplineCurve(profile.map(([r, y]) => new THREE.Vector2(r, y)));
  const pts = spline.getPoints(samples).map((p) => new THREE.Vector2(Math.max(0, p.x), p.y));
  const g = new THREE.LatheGeometry(pts, segments, phiStart, phiLength);
  if (alongZ) g.rotateX(Math.PI / 2); // lathe Y axis -> +Z
  return g;
}

// Segmented body: radius rf(t) along length with imbricated (telescoping) segments: each tergite
// swells toward its posterior margin and overlaps the next one, separated by a fine intersegmental groove.
export function segmented(length, rf, nSeg, { groove = 0.14, samplesPer = 14, segments = 36, flatten = 1 } = {}) {
  const N = nSeg * samplesPer, pts = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const local = (t * nSeg) % 1;
    const lip = Math.pow(local, 2.4);                                // posterior margin bulge
    const dip = Math.pow(Math.abs(Math.cos(local * Math.PI)), 30);   // intersegmental membrane
    const k = 1 - groove * 0.55 * (1 - lip) - groove * 0.45 * dip;
    pts.push(new THREE.Vector2(Math.max(0, rf(t) * k), t * length));
  }
  const g = new THREE.LatheGeometry(pts, segments);
  g.rotateX(Math.PI / 2);
  if (flatten !== 1) g.scale(1, flatten, 1);
  return g;
}

// Remap ShapeGeometry UVs to 0..1 of its bounding box.
export function normalizeUV(g) {
  g.computeBoundingBox();
  const b = g.boundingBox, uv = g.attributes.uv, pos = g.attributes.position;
  const sx = b.max.x - b.min.x || 1, sy = b.max.y - b.min.y || 1;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (pos.getX(i) - b.min.x) / sx, (pos.getY(i) - b.min.y) / sy);
  return g;
}

// Multiply UVs (for world-scaled tiling on shared textures).
export function scaleUV(g, su, sv) {
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  return g;
}

// Radial ridges on a lathe revolved around Y (barnacle plates, shells).
export function ridge(g, count, amount) {
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const a = Math.atan2(z, x), f = 1 + amount * Math.sin(a * count);
    pos.setX(i, x * f); pos.setZ(i, z * f);
  }
  g.computeVertexNormals();
  return g;
}

// ---------- Mesh helpers (add to a group) ----------
export function mesh(group, geo, mat, pos, scale, rot) {
  const m = new THREE.Mesh(geo, mat);
  if (pos) m.position.copy(pos);
  if (scale !== undefined) typeof scale === 'number' ? m.scale.setScalar(scale) : m.scale.copy(scale);
  if (rot) m.rotation.set(rot.x, rot.y, rot.z);
  group.add(m);
  return m;
}
export const ball = (group, pos, r, mat, hi = false) => mesh(group, hi ? UNIT.sphereHi : UNIT.sphere, mat, pos, typeof r === 'number' ? r : r);
export const ellipsoid = (group, pos, rx, ry, rz, mat, hi = true) => mesh(group, hi ? UNIT.sphereHi : UNIT.sphere, mat, pos, V(rx, ry, rz));

// Cone pointing from a toward b.
const _up = V(0, 1, 0), _q = new THREE.Quaternion();
export function spike(group, a, b, r, mat) {
  const dir = _v.copy(b).sub(a);
  const len = dir.length();
  const m = new THREE.Mesh(UNIT.cone, mat);
  m.position.copy(a);
  m.quaternion.copy(_q.setFromUnitVectors(_up, dir.normalize()));
  m.scale.set(r, len, r);
  group.add(m);
  return m;
}

// Jointed limb: tapered segments (podomeres) with flared distal rims, joint knobs, pale
// arthrodial membrane collars at each articulation, and optional spines.
const _ax = V(0, 0, 1);
function collar(group, p, dir, r, mat) {
  const m = new THREE.Mesh(UNIT.ring, mat);
  m.position.copy(p);
  m.quaternion.setFromUnitVectors(_ax, dir);
  m.scale.setScalar(r);
  group.add(m);
}
export function limb(group, joints, r0, r1, mat, jointMat, { radial = 10, tubular = 8, spines = 0, spineMat, knob = 1.18, membrane = true } = {}) {
  const n = joints.length - 1;
  const memM = membrane ? membraneMat() : null;
  for (let i = 0; i < n; i++) {
    const a = joints[i], b = joints[i + 1];
    const ra = lerp(r0, r1, i / n), rb = lerp(r0, r1, (i + 1) / n);
    const mid = a.clone().lerp(b, 0.5);
    // Podomere: slight mid swell + flared rim just before the next joint (sclerite margin).
    const geo = taperTube([a, mid, b], (t) => lerp(ra, rb, t) * (1 + 0.2 * Math.sin(Math.PI * t) + 0.16 * Math.pow(t, 10)), { tubular, radial });
    group.add(new THREE.Mesh(geo, mat));
    ball(group, b, rb * knob, jointMat || mat);
    if (memM && i < n - 1) collar(group, b, _v.copy(joints[i + 2]).sub(a).normalize().clone(), rb * knob * 1.02, memM);
    for (let s = 0; s < spines; s++) {
      const t = (s + 1) / (spines + 1);
      const p = a.clone().lerp(b, t);
      const out = V(Math.sin(s * 2.3 + i), 0.6, Math.cos(s * 2.3 + i)).normalize().multiplyScalar(ra * 2.2);
      spike(group, p, p.clone().add(out), ra * 0.25, spineMat || mat);
    }
  }
  ball(group, joints[0], r0 * knob, jointMat || mat);
}

// Pale, soft intersegmental membrane (shared).
let _mem = null;
function membraneMat() {
  if (!_mem) _mem = new THREE.MeshPhysicalMaterial({ color: 0xb8a588, roughness: 0.62, clearcoat: 0.3, clearcoatRoughness: 0.4, sheen: 0.5, sheenColor: new THREE.Color(0xe8d8c0) });
  return _mem;
}

// ---------- Baker ----------
const _m = new THREE.Matrix4();
function flipWinding(g) {
  if (g.index) {
    const idx = g.index.array;
    for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
    g.index.needsUpdate = true;
  } else {
    for (const name of Object.keys(g.attributes)) {
      const a = g.attributes[name], s = a.itemSize, arr = a.array;
      for (let i = 0; i < a.count; i += 3) {
        for (let k = 0; k < s; k++) {
          const i1 = (i + 1) * s + k, i2 = (i + 2) * s + k;
          const t = arr[i1]; arr[i1] = arr[i2]; arr[i2] = t;
        }
      }
      a.needsUpdate = true;
    }
  }
}

// Merge every mesh under `group` into one mesh per material. Returns a new Group.
// lifeTags: also write a per-vertex 'aLifeU' attribute (body coordinate used by the specimen life shader)
// from each part's userData.lifeU (NaN = unknown, resolved later by projection onto the spine).
// respectCast: keep each part's castShadow flag (parts are bucketed per material + flag), so floors,
// ceilings and wall trims stay out of the shadow passes.
export function bake(group, { shadows = true, keepSources = false, lifeTags = false, respectCast = false } = {}) {
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const buckets = new Map();
  group.traverse((o) => {
    if (!o.isMesh) return;
    _m.multiplyMatrices(inv, o.matrixWorld);
    const g = o.geometry.clone();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (lifeTags) g.setAttribute('aLifeU', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(o.userData.lifeU ?? NaN), 1));
    g.morphAttributes = {};
    g.clearGroups();
    g.applyMatrix4(_m);
    if (_m.determinant() < 0) flipWinding(g);
    const key = respectCast ? o.material.uuid + (o.castShadow ? ':c' : ':n') : o.material;
    if (!buckets.has(key)) buckets.set(key, { mat: o.material, cast: !respectCast || o.castShadow, geos: [] });
    buckets.get(key).geos.push(g);
  });
  const out = new THREE.Group();
  for (const { mat, cast, geos } of buckets.values()) {
    const anyNon = geos.some((g) => !g.index);
    const list = anyNon ? geos.map((g) => (g.index ? g.toNonIndexed() : g)) : geos;
    const merged = mergeGeometries(list, false);
    geos.forEach((g) => g.dispose());
    list.forEach((g) => g.dispose());
    merged.computeBoundingSphere();
    const m = new THREE.Mesh(merged, mat);
    const transparent = mat.transparent;
    m.castShadow = shadows && !transparent && cast;
    m.receiveShadow = !transparent;
    if (transparent) m.renderOrder = 2;
    out.add(m);
  }
  // Dispose the per-part temp geometries that are not shared unit primitives (unless the caller
  // merged shared/reused geometries, e.g. room architecture built from a common geometry kit).
  if (!keepSources) {
    const shared = new Set(Object.values(UNIT));
    group.traverse((o) => { if (o.isMesh && !shared.has(o.geometry)) o.geometry.dispose(); });
  }
  return out;
}

// Dispose geometries (not shared materials) of an object tree.
export function disposeTree(obj) {
  const shared = new Set(Object.values(UNIT));
  obj.traverse((o) => {
    if (o.geometry && !shared.has(o.geometry) && !o.userData.sharedGeo) o.geometry.dispose();
    if (o.material && o.userData.ownMaterial) {
      const mats = [].concat(o.material);
      mats.forEach((m) => { if (m.map && o.userData.ownTexture) m.map.dispose(); m.dispose(); });
    }
  });
}
