// Shared material library. Every material is created once and reused (key-cached),
// so rooms and specimens share GPU programs and textures.
import * as THREE from 'three';
import * as TX from './textures.js';

const cache = new Map();
const once = (key, make) => {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key);
};

// Chitin: physical material with clearcoat lacquer + micro-bump normal map.
export function chitin(color, o = {}) {
  const key = `chitin:${color}:${JSON.stringify(o)}`;
  return once(key, () => {
    const m = new THREE.MeshPhysicalMaterial({
      color,
      roughness: o.rough ?? 0.42,
      metalness: o.metal ?? 0.05,
      clearcoat: o.clear ?? 0.85,
      clearcoatRoughness: o.clearRough ?? 0.22,
      normalMap: TX.chitinNormal(),
      normalScale: new THREE.Vector2(o.bump ?? 0.35, o.bump ?? 0.35),
      sheen: o.sheen ?? 0,
      sheenColor: new THREE.Color(o.sheenColor ?? 0xffffff),
      sheenRoughness: 0.6,
      iridescence: o.iri ?? 0,
      iridescenceIOR: 1.6,
      iridescenceThicknessMinimum: 180, iridescenceThicknessMaximum: 620,
      emissive: new THREE.Color(o.emissive ?? 0x000000),
      emissiveIntensity: o.emissiveIntensity ?? 1,
      transparent: !!o.opacity,
      opacity: o.opacity ?? 1,
      depthWrite: o.opacity ? false : true,
      side: o.side ?? THREE.FrontSide,
      flatShading: !!o.flat,
    });
    return m;
  });
}

// Compound eye: faceted dark glossy with iridescent sheen.
export const eye = (color = 0x0a0a0a, glow = 0x000000) => once(`eye:${color}:${glow}`, () => new THREE.MeshPhysicalMaterial({
  color, roughness: 0.18, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.05,
  iridescence: 0.8, iridescenceIOR: 1.8, flatShading: true,
  emissive: new THREE.Color(glow), emissiveIntensity: glow ? 2.2 : 0,
}));

export const wing = () => once('wing', () => new THREE.MeshPhysicalMaterial({
  map: TX.wingTexture(), transparent: true, side: THREE.DoubleSide, depthWrite: false,
  roughness: 0.15, metalness: 0, iridescence: 1, iridescenceIOR: 1.5, iridescenceThicknessMinimum: 250, iridescenceThicknessMaximum: 700,
  clearcoat: 0.6, opacity: 1,
}));

export const butterflyWing = () => once('bfwing', () => new THREE.MeshPhysicalMaterial({
  map: TX.butterflyTexture(), side: THREE.DoubleSide, roughness: 0.55, sheen: 1, sheenColor: new THREE.Color(0xffd090),
  sheenRoughness: 0.4,
}));

export const membrane = () => chitin(0xc9b79c, { rough: 0.7, clear: 0.1 });

// Glass shell used in x-ray / anatomical specimens.
export const glass = (tint = 0x9fe8ff, opacity = 0.16) => once(`glass:${tint}:${opacity}`, () => new THREE.MeshPhysicalMaterial({
  color: tint, roughness: 0.05, metalness: 0, clearcoat: 1, transparent: true, opacity,
  depthWrite: false, side: THREE.DoubleSide, iridescence: 0.3,
}));

export const glow = (color, intensity = 2) => once(`glow:${color}:${intensity}`, () => new THREE.MeshStandardMaterial({
  color: 0x000000, emissive: new THREE.Color(color), emissiveIntensity: intensity, roughness: 0.6,
}));

export const basicGlow = (color) => once(`bglow:${color}`, () => new THREE.MeshBasicMaterial({ color, toneMapped: false }));

// ---------- Architecture ----------
export function floor() {
  return once('floor', () => {
    const t = TX.floorMaps();
    return new THREE.MeshStandardMaterial({
      map: t.map, roughnessMap: t.roughnessMap, normalMap: t.normalMap,
      normalScale: new THREE.Vector2(0.6, 0.6), roughness: 1, metalness: 0.05,
    });
  });
}
export function wall() {
  return once('wall', () => {
    const t = TX.wallMaps();
    return new THREE.MeshStandardMaterial({
      map: t.map, roughnessMap: t.roughnessMap, normalMap: t.normalMap,
      normalScale: new THREE.Vector2(1, 1), roughness: 1, metalness: 0,
    });
  });
}
export function ceiling() {
  return once('ceiling', () => {
    const t = TX.wallMaps();
    return new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normalMap, color: 0x5a5a5a, roughness: 0.95 });
  });
}
export function rock() {
  return once('rock', () => {
    const t = TX.rockMaps();
    return new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normalMap, roughness: 0.95, metalness: 0 });
  });
}
export function shutter() {
  return once('shutter', () => {
    const t = TX.shutterMaps();
    return new THREE.MeshStandardMaterial({
      map: t.map, normalMap: t.normalMap, roughnessMap: t.roughnessMap, metalness: 0.85, roughness: 1,
    });
  });
}
export const metal = (color = 0x2a3036, rough = 0.32) => once(`metal:${color}:${rough}`, () => new THREE.MeshStandardMaterial({
  color, metalness: 0.92, roughness: rough,
}));
export const brass = () => once('brass', () => new THREE.MeshPhysicalMaterial({
  color: 0xb08d57, metalness: 1, roughness: 0.28, clearcoat: 0.4,
}));
export const marble = () => once('marble', () => new THREE.MeshPhysicalMaterial({
  color: 0x17191b, roughness: 0.22, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.08,
}));
export const rubber = () => once('rubber', () => new THREE.MeshStandardMaterial({ color: 0x0b0c0d, roughness: 0.9 }));
export const ground = () => once('ground', () => {
  const t = TX.rockMaps();
  const m = new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normalMap, color: 0x4a5a48, roughness: 1 });
  return m;
});

// Apply a callback to every cached material (used when toggling shadows live).
export function forEachMaterial(fn) {
  cache.forEach((m) => fn(m));
}
