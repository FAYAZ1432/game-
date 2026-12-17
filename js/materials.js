// Shared material library. Every material is created once and reused (key-cached),
// so rooms and specimens share GPU programs and textures.
import * as THREE from 'three';
import * as TX from './textures.js';

const cache = new Map();
const once = (key, make) => {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key);
};

// Chitin: physical material with clearcoat lacquer, punctate micro-relief normal map and a
// roughness-variation map (breaks up highlights like real cuticle wax / wear).
export function chitin(color, o = {}) {
  const key = `chitin:${color}:${JSON.stringify(o)}`;
  return once(key, () => {
    const t = TX.chitinMaps();
    const m = new THREE.MeshPhysicalMaterial({
      color,
      roughness: o.rough ?? 0.42,
      roughnessMap: t.roughnessMap,
      metalness: o.metal ?? 0.05,
      clearcoat: o.clear ?? 0.85,
      clearcoatRoughness: o.clearRough ?? 0.22,
      normalMap: t.normalMap,
      normalScale: new THREE.Vector2((o.bump ?? 0.35) * 1.4, (o.bump ?? 0.35) * 1.4),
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
    m.userData.hairOK = !o.opacity; // setae may be grown on opaque cuticle
    return m;
  });
}

// Compound eye: thousands of hexagonal ommatidia (facet normal map), wet clearcoat and thin-film sheen.
export const eye = (color = 0x0a0a0a, glow = 0x000000) => once(`eye:${color}:${glow}`, () => {
  const t = TX.facetMaps();
  return new THREE.MeshPhysicalMaterial({
    color, roughness: 1, roughnessMap: t.roughnessMap, metalness: 0.15,
    normalMap: t.normalMap, normalScale: new THREE.Vector2(1.1, 1.1),
    clearcoat: 1, clearcoatRoughness: 0.04,
    iridescence: 0.7, iridescenceIOR: 1.75, iridescenceThicknessMinimum: 200, iridescenceThicknessMaximum: 520,
    emissive: new THREE.Color(glow), emissiveIntensity: glow ? 2.2 : 0,
  });
});

// Setae (bristles / hairs) on the cuticle.
export const hair = (color = 0x2a1a0e) => once(`hair:${color}`, () => new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0 }));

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
// ---------- Gallery interior (luxury) ----------
// Mirror-polished marble with brass inlay: packed roughness/metalness map + clearcoat lacquer.
export const marbleFloor = () => once('marbleFloor', () => {
  const t = TX.marbleFloorMaps();
  return new THREE.MeshPhysicalMaterial({
    map: t.map, roughnessMap: t.roughnessMap, metalnessMap: t.metalnessMap, normalMap: t.normalMap,
    normalScale: new THREE.Vector2(0.5, 0.5), roughness: 1, metalness: 1, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.1,
  });
});
// Silk damask: matte ground, glossy ornament, a cool silk sheen at grazing angles.
export const damask = () => once('damask', () => {
  const t = TX.damaskMaps();
  return new THREE.MeshPhysicalMaterial({
    map: t.map, roughnessMap: t.roughnessMap, normalMap: t.normalMap, normalScale: new THREE.Vector2(0.6, 0.6),
    roughness: 1, metalness: 0, sheen: 0.55, sheenRoughness: 0.45, sheenColor: new THREE.Color(0x5f857a),
  });
});
// Themed hidden rooms: the same damask in another colour (same program as damask: no shader compile).
export const damaskTint = (pal) => once(`damaskTint:${pal.flat().join(',')}`, () => {
  const m = damask().clone();
  m.map = TX.damaskTint(pal);
  m.sheenColor = new THREE.Color(pal[1][0] / 255, pal[1][1] / 255, pal[1][2] / 255).multiplyScalar(1.6);
  return m;
});
export const wainscot = () => once('wainscot', () => {
  const t = TX.panelMaps();
  return new THREE.MeshPhysicalMaterial({
    map: t.map, roughnessMap: t.roughnessMap, normalMap: t.normalMap, normalScale: new THREE.Vector2(1, 1),
    roughness: 1, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.22,
  });
});
export const travertine = () => pbr('travertine', TX.travertineMaps, { normalScale: new THREE.Vector2(0.8, 0.8) });
export const bronze = () => once('bronze', () => {
  const t = TX.brushedMaps();
  return new THREE.MeshPhysicalMaterial({
    // Statuary (patinated) bronze: part metal, part dark-brown patina, so the door reads warm under
    // its spot even in the dim gallery environment.
    color: 0x6e4c2e, metalness: 0.72, roughness: 0.72, roughnessMap: t.roughnessMap, normalMap: t.normalMap,
    normalScale: new THREE.Vector2(0.12, 0.12), clearcoat: 0.45, clearcoatRoughness: 0.18,
  });
});
export const gilt = () => once('gilt', () => {
  const t = TX.brushedMaps();
  return new THREE.MeshPhysicalMaterial({ color: 0xcf9f48, metalness: 0.82, roughness: 0.62, roughnessMap: t.roughnessMap, clearcoat: 0.35, clearcoatRoughness: 0.2 });
});
export const cofferWood = () => pbr('cofferWood', TX.woodMaps, { color: 0x4a3626, normalScale: new THREE.Vector2(0.5, 0.5) });
export const cove = () => once('cove', () => new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 0.95, 0.45) }));
export const coveWash = () => once('coveWash', () => new THREE.MeshBasicMaterial({
  map: TX.washTexture(), color: 0xffc98e, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
}));

export const rubber = () => once('rubber', () => new THREE.MeshStandardMaterial({ color: 0x0b0c0d, roughness: 0.9 }));
export const ground = () => once('ground', () => {
  const t = TX.rockMaps();
  const m = new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normalMap, color: 0x4a5a48, roughness: 1 });
  return m;
});

// ---------- Town / exterior ----------
const pbr = (key, maps, extra = {}) => once(key, () => {
  const t = maps();
  return new THREE.MeshStandardMaterial({ map: t.map, roughnessMap: t.roughnessMap, normalMap: t.normalMap, roughness: 1, metalness: 0, ...extra });
});
export const asphalt = () => pbr('asphalt', TX.asphaltMaps, { normalScale: new THREE.Vector2(0.9, 0.9) });
export const pavers = () => pbr('pavers', TX.paverMaps, { normalScale: new THREE.Vector2(1, 1) });
export const slabs = () => pbr('slabs', TX.slabMaps, { normalScale: new THREE.Vector2(0.8, 0.8) });
export const plaster = () => pbr('plaster', TX.plasterMaps, { vertexColors: true, normalScale: new THREE.Vector2(0.9, 0.9) });
export const concrete = () => pbr('concrete', TX.plasterMaps, { color: 0x8f8d86, normalScale: new THREE.Vector2(1.2, 1.2) });
export const stoneBlocks = () => pbr('stoneBlocks', TX.stoneBlockMaps, { normalScale: new THREE.Vector2(1, 1) });
export const granite = () => once('granite', () => {
  const t = TX.slabMaps();
  return new THREE.MeshPhysicalMaterial({ map: t.map, normalMap: t.normalMap, color: 0x3a3836, roughness: 0.35, clearcoat: 0.4, clearcoatRoughness: 0.2 });
});
export const wood = () => pbr('wood', TX.woodMaps, { normalScale: new THREE.Vector2(0.6, 0.6) });
export const bark = () => pbr('bark', TX.barkMaps, { normalScale: new THREE.Vector2(1.2, 1.2) });
export const frond = () => once('frond', () => new THREE.MeshStandardMaterial({ map: TX.frondTexture(), alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.7 }));
// Heavy velvet drape: dense pile (sheen) over a deep dyed base, fully rough.
export const velvet = (color = 0x4a0710) => once(`velvet:${color}`, () => new THREE.MeshPhysicalMaterial({
  color, roughness: 0.92, metalness: 0, sheen: 1, sheenColor: new THREE.Color(0xff5a6e), sheenRoughness: 0.42, side: THREE.DoubleSide,
}));
// Linen dust sheets over stored statues and cases.
export const dustSheet = () => once('dustSheet', () => new THREE.MeshPhysicalMaterial({
  color: 0xc9c2b2, roughness: 0.96, metalness: 0, sheen: 0.35, sheenColor: new THREE.Color(0xffffff), sheenRoughness: 0.8,
}));
export const paint = (color, rough = 0.55, metal = 0.3) => once(`paint:${color}:${rough}:${metal}`, () => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal }));
export const vertexPaint = (rough = 0.6) => once(`vpaint:${rough}`, () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: 0.1 }));
export const carPaint = () => once('carPaint', () => new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: 0.55, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.05 }));
export const tintedGlass = () => once('tintedGlass', () => new THREE.MeshPhysicalMaterial({ color: 0x0b0f14, roughness: 0.04, metalness: 0.1, envMapIntensity: 1.6 }));
export const windowDark = () => once('winDark', () => new THREE.MeshPhysicalMaterial({ color: 0x0d1218, roughness: 0.06, metalness: 0.05, envMapIntensity: 1.5, specularIntensity: 1 }));
export const windowLit = () => once('winLit', () => new THREE.MeshBasicMaterial({ map: TX.windowLitTexture(), color: 0xffffff }));
export const shopGlass = () => once('shopGlass', () => new THREE.MeshPhysicalMaterial({ color: 0x9fb6bf, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.16, depthWrite: false, envMapIntensity: 2.2 }));
// Shop stock: unlit like the lit backdrop; per-face shading lives in vertex colours, variety in instance colours.
export const shopStock = () => once('shopStock', () => new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(0.7, 0.67, 0.62) }));
export const signalOff = (color) => once(`sigOff:${color}`, () => new THREE.MeshBasicMaterial({ color }));
export const shopInterior = () => once('shopInt', () => new THREE.MeshBasicMaterial({ map: TX.shopAtlas(), color: new THREE.Color(0.66, 0.63, 0.58) }));
export const signFace = () => once('signFace', () => new THREE.MeshBasicMaterial({ map: TX.signAtlas(), color: new THREE.Color(1.5, 1.5, 1.5) }));
export const lampLens = () => once('lampLens', () => new THREE.MeshBasicMaterial({ color: new THREE.Color(7, 5.4, 3.6) }));
export const amberLamp = () => once('amberLamp', () => new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 1.8, 0.2) }));
export const tailLight = () => once('tailLight', () => new THREE.MeshBasicMaterial({ color: new THREE.Color(0.9, 0.05, 0.03) }));
export const headLight = () => once('headLight', () => new THREE.MeshPhysicalMaterial({ color: 0xdde6ee, roughness: 0.05, clearcoat: 1, transmission: 0, envMapIntensity: 2 }));
export const markings = () => once('markings', () => new THREE.MeshStandardMaterial({ color: 0xd6d3c4, roughness: 0.62, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
export const lightPool = () => once('lightPool', () => new THREE.MeshBasicMaterial({ map: TX.lightPoolTexture(), color: 0xffc58a, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
export const mashrabiya = () => once('mash', () => new THREE.MeshStandardMaterial({ alphaMap: TX.mashrabiyaTexture(), alphaTest: 0.5, color: 0x7a4a26, roughness: 0.7, side: THREE.DoubleSide }));
export const stripes = () => once('stripes', () => new THREE.MeshStandardMaterial({ map: TX.stripeTexture(), roughness: 0.5 }));
export const banner = () => once('banner', () => new THREE.MeshStandardMaterial({ map: TX.bannerTexture(), roughness: 0.92, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: TX.bannerTexture(), emissiveIntensity: 0.06 }));

export const limestone = () => pbr('limestone', TX.plasterMaps, { color: 0xd8ccb2, normalScale: new THREE.Vector2(0.7, 0.7) });

// Volumetric light shaft: additive open cone (apex at the origin, extends to y = -1 in geometry
// space). Brightest along the axis facing the viewer, fades with length, near the apex, close to
// the camera and with FogExp2 distance (manual, so additive light never turns into fog colour).
const SHAFT_VS = /* glsl */`
  varying float vH; varying vec3 vN; varying vec3 vV; varying float vDepth;
  void main() {
    vec4 p = vec4(position, 1.0);
    vec3 n = normal;
    #ifdef USE_INSTANCING
      p = instanceMatrix * p;
      n = mat3(instanceMatrix) * n;
    #endif
    vH = -position.y;
    vec4 mv = modelViewMatrix * p;
    vN = normalize(normalMatrix * n);
    vV = normalize(-mv.xyz);
    vDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }`;
const SHAFT_FS = /* glsl */`
  uniform vec3 uColor; uniform float uIntensity; uniform float fogDensity;
  varying float vH; varying vec3 vN; varying vec3 vV; varying float vDepth;
  void main() {
    float facing = abs(dot(normalize(vN), normalize(vV)));
    float edge = pow(facing, 2.2);
    float len = pow(clamp(1.0 - vH, 0.0, 1.0), 1.6) * smoothstep(0.0, 0.06, vH);
    float nearFade = smoothstep(0.4, 2.6, vDepth);
    float fog = exp(-fogDensity * fogDensity * vDepth * vDepth);
    float a = uIntensity * edge * len * nearFade * fog;
    gl_FragColor = vec4(uColor * a, 1.0);
  }`;
export const shaft = (instanced = false) => once(`shaft:${instanced}`, () => new THREE.ShaderMaterial({
  uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
    uColor: { value: new THREE.Color(1.0, 0.74, 0.46) },
    uIntensity: { value: instanced ? 0.075 : 0.1 },
  }]),
  vertexShader: SHAFT_VS, fragmentShader: SHAFT_FS,
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: true,
}));

// Soft glow sprites around street-lamp lenses (bloom stand-in on lower presets).
export const halo = () => once('halo', () => new THREE.PointsMaterial({
  map: TX.dustSprite(), size: 1.7, color: 0xffc890, sizeAttenuation: true,
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.85,
}));

// Apply a callback to every cached material (used when toggling shadows live).
export function forEachMaterial(fn) {
  cache.forEach((m) => fn(m));
}
