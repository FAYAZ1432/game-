// Procedural, tileable textures generated once on canvases (no image downloads).
import * as THREE from 'three';

// ---------- Periodic value noise (tileable) ----------
function hash(x, y, seed) {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function vnoise(x, y, period, seed) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const m = (n) => ((n % period) + period) % period;
  const a = hash(m(xi), m(yi), seed), b = hash(m(xi + 1), m(yi), seed);
  const c = hash(m(xi), m(yi + 1), seed), d = hash(m(xi + 1), m(yi + 1), seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, y, basePeriod, octaves = 4, seed = 1) {
  let amp = 0.5, sum = 0, norm = 0, p = basePeriod, f = 1;
  for (let o = 0; o < octaves; o++) {
    sum += amp * vnoise(x * f, y * f, p, seed + o * 17);
    norm += amp; amp *= 0.5; f *= 2; p *= 2;
  }
  return sum / norm;
}

function canvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}

// Build colour / roughness / normal maps from a height function h(u,v) in [0,1].
function buildMaps(size, heightFn, colorFn, roughFn, normalStrength = 2.0) {
  const H = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) H[y * size + x] = heightFn(x / size, y / size, x, y);

  const cc = canvas(size), rc = canvas(size), nc = canvas(size);
  const ci = cc.getContext('2d').createImageData(size, size);
  const ri = rc.getContext('2d').createImageData(size, size);
  const ni = nc.getContext('2d').createImageData(size, size);
  const at = (x, y) => H[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4, h = at(x, y);
      const [r, g, b] = colorFn(h, x / size, y / size);
      ci.data[i] = r; ci.data[i + 1] = g; ci.data[i + 2] = b; ci.data[i + 3] = 255;
      const ro = Math.max(0, Math.min(255, roughFn(h, x / size, y / size) * 255));
      ri.data[i] = ri.data[i + 1] = ri.data[i + 2] = ro; ri.data[i + 3] = 255;
      const dx = (at(x + 1, y) - at(x - 1, y)) * normalStrength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * normalStrength;
      const len = Math.hypot(dx, dy, 1);
      ni.data[i] = (-dx / len * 0.5 + 0.5) * 255;
      ni.data[i + 1] = (dy / len * 0.5 + 0.5) * 255;
      ni.data[i + 2] = (1 / len * 0.5 + 0.5) * 255;
      ni.data[i + 3] = 255;
    }
  }
  cc.getContext('2d').putImageData(ci, 0, 0);
  rc.getContext('2d').putImageData(ri, 0, 0);
  nc.getContext('2d').putImageData(ni, 0, 0);
  const wrap = (c, srgb) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return { map: wrap(cc, true), roughnessMap: wrap(rc, false), normalMap: wrap(nc, false) };
}

const cache = {};

// Polished dark stone tiles, 4 tiles per texture.
export function floorMaps() {
  if (cache.floor) return cache.floor;
  const S = 512, tiles = 4;
  cache.floor = buildMaps(S,
    (u, v) => {
      const tu = (u * tiles) % 1, tv = (v * tiles) % 1;
      const edge = Math.min(tu, 1 - tu, tv, 1 - tv);
      const grout = edge < 0.012 ? 0 : edge < 0.02 ? (edge - 0.012) / 0.008 : 1;
      return grout * (0.75 + 0.25 * fbm(u * 8, v * 8, 8, 4, 3));
    },
    (h, u, v) => {
      const tile = Math.floor(u * tiles) + Math.floor(v * tiles) * 7;
      const tint = 0.85 + 0.15 * hash(tile, 3, 9);
      const veins = Math.pow(Math.abs(Math.sin((u * 6 + fbm(u * 4, v * 4, 4, 5, 11) * 3) * Math.PI)), 18);
      const base = 22 + 22 * h * tint + veins * 30;
      return [base * 0.9, base, base * 0.95];
    },
    (h) => 0.18 + (1 - h) * 0.7,
    3.0);
  return cache.floor;
}

// Stained plaster / concrete walls.
export function wallMaps() {
  if (cache.wall) return cache.wall;
  const S = 512;
  cache.wall = buildMaps(S,
    (u, v) => fbm(u * 6, v * 6, 6, 5, 21) * 0.8 + fbm(u * 24, v * 24, 24, 2, 5) * 0.2,
    (h, u, v) => {
      const stain = fbm(u * 3, v * 3 + 0.3, 3, 4, 41);
      const drip = Math.pow(fbm(u * 18, v * 1.5, 18, 3, 7), 3) * 50;
      const b = 38 + h * 30 - stain * 18 - drip * 0.3;
      return [b * 0.82, b * 0.92, b * 0.88];
    },
    (h) => 0.75 + h * 0.2,
    2.0);
  return cache.wall;
}

// Rough rock for rubble / debris.
export function rockMaps() {
  if (cache.rock) return cache.rock;
  cache.rock = buildMaps(256,
    (u, v) => fbm(u * 8, v * 8, 8, 5, 77),
    (h) => { const b = 40 + h * 60; return [b, b * 0.95, b * 0.88]; },
    () => 0.92, 4.0);
  return cache.rock;
}

// Corrugated steel shutter.
export function shutterMaps() {
  if (cache.shutter) return cache.shutter;
  cache.shutter = buildMaps(256,
    (u, v) => 0.5 + 0.5 * Math.sin(v * Math.PI * 2 * 8) + fbm(u * 8, v * 8, 8, 3, 13) * 0.1,
    (h, u, v) => { const r = fbm(u * 4, v * 4, 4, 4, 99); const b = 70 + h * 40; return [b + r * 60, b * 0.9 + r * 20, b * 0.85]; },
    (h, u, v) => 0.4 + fbm(u * 4, v * 4, 4, 4, 99) * 0.5, 3.0);
  return cache.shutter;
}

// Fine organic micro-bumps for chitin (normal map only).
export function chitinNormal() {
  if (cache.chitin) return cache.chitin;
  cache.chitin = buildMaps(256,
    (u, v) => fbm(u * 16, v * 16, 16, 3, 55) * 0.6 + Math.pow(fbm(u * 32, v * 32, 32, 2, 66), 2) * 0.4,
    () => [128, 128, 128], () => 0.5, 1.5).normalMap;
  return cache.chitin;
}

// Insect wing: transparent membrane with veins (alpha in the colour map).
export function wingTexture() {
  if (cache.wing) return cache.wing;
  const S = 256, c = canvas(S), g = c.getContext('2d');
  g.fillStyle = 'rgba(210,230,255,0.35)';
  g.fillRect(0, 0, S, S);
  g.strokeStyle = 'rgba(40,30,20,0.95)';
  for (let i = 0; i < 9; i++) {
    g.lineWidth = i === 0 ? 5 : 2;
    g.beginPath();
    g.moveTo(0, S * (0.1 + i * 0.02));
    g.bezierCurveTo(S * 0.3, S * (0.1 + i * 0.09), S * 0.6, S * (0.2 + i * 0.09), S, S * (0.15 + i * 0.1));
    g.stroke();
  }
  g.lineWidth = 1.2;
  for (let i = 0; i < 26; i++) {
    const x = (i / 26) * S;
    g.beginPath(); g.moveTo(x, 0); g.quadraticCurveTo(x + 18, S * 0.5, x + 6, S); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  cache.wing = t;
  return t;
}

// Original butterfly wing pattern (amber with dark veins and pale spots).
export function butterflyTexture() {
  if (cache.bfly) return cache.bfly;
  const S = 512, c = canvas(S), g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, S, S);
  grd.addColorStop(0, '#2a1206'); grd.addColorStop(0.25, '#e8740f'); grd.addColorStop(0.7, '#ffb02e'); grd.addColorStop(1, '#1a0b05');
  g.fillStyle = grd; g.fillRect(0, 0, S, S);
  g.strokeStyle = '#140804'; g.lineCap = 'round';
  for (let i = 0; i < 8; i++) {
    g.lineWidth = 7 - i * 0.4;
    g.beginPath(); g.moveTo(0, 0);
    const a = 0.12 + i * 0.18;
    g.quadraticCurveTo(S * Math.cos(a) * 0.5, S * Math.sin(a) * 0.4, S * Math.cos(a), S * Math.sin(a));
    g.stroke();
  }
  g.lineWidth = 34; g.strokeStyle = '#120703';
  g.beginPath(); g.arc(0, 0, S * 1.02, 0, Math.PI / 2); g.stroke();
  g.fillStyle = '#fff3dc';
  for (let i = 0; i < 9; i++) {
    const a = 0.1 + i * 0.17;
    g.beginPath(); g.arc(Math.cos(a) * S * 0.93, Math.sin(a) * S * 0.93, 9, 0, Math.PI * 2); g.fill();
  }
  g.fillStyle = 'rgba(20,10,5,0.9)';
  g.beginPath(); g.ellipse(S * 0.45, S * 0.3, 40, 26, 0.6, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(120,200,255,0.9)';
  g.beginPath(); g.ellipse(S * 0.45, S * 0.3, 16, 10, 0.6, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  cache.bfly = t;
  return t;
}

// Soft round sprite for dust / particles.
export function dustSprite() {
  if (cache.dust) return cache.dust;
  const S = 64, c = canvas(S), g = c.getContext('2d');
  const grd = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grd.addColorStop(0, 'rgba(255,255,255,0.9)');
  grd.addColorStop(0.4, 'rgba(255,255,255,0.35)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, S, S);
  cache.dust = new THREE.CanvasTexture(c);
  return cache.dust;
}

// Arabic text panel (RTL) rendered to a texture. Lines: [{text, size, color, weight}]
export function textTexture(lines, { w = 1024, h = 256, bg = 'rgba(8,12,14,0.92)', border = '#5ef0b6', align = 'center', pad = 40 } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  if (bg) {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    if (border) { g.strokeStyle = border; g.lineWidth = 6; g.strokeRect(8, 8, w - 16, h - 16); }
  }
  g.direction = 'rtl';
  g.textAlign = align;
  g.textBaseline = 'middle';
  const total = lines.reduce((s, l) => s + (l.size || 48) * 1.35, 0);
  let y = (h - total) / 2;
  for (const l of lines) {
    const size = l.size || 48;
    y += size * 0.675;
    g.font = `${l.weight || 700} ${size}px Cairo, Tahoma, sans-serif`;
    g.fillStyle = l.color || '#e8efe9';
    const x = align === 'center' ? w / 2 : align === 'right' ? w - pad : pad;
    g.fillText(l.text, x, y, w - pad * 2);
    y += size * 0.675;
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
