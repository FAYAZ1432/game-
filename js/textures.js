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

export const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

// Seeded PRNG (mulberry32) for deterministic layouts.
export function prng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Cached tileable fBm fields (computed once, sampled by many textures => fast generation).
const fields = new Map();
export function noiseField(S, period, oct, seed) {
  const key = `${S}:${period}:${oct}:${seed}`;
  let F = fields.get(key);
  if (F) return F;
  F = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) F[y * S + x] = fbm((x / S) * period, (y / S) * period, period, oct, seed);
  fields.set(key, F);
  return F;
}
// Anisotropic tileable fBm (different periods along x / y): rain streaks, fibres, microsculpture.
function vnoiseA(x, y, px, py, seed) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const mx = (n) => ((n % px) + px) % px, my = (n) => ((n % py) + py) % py;
  const a = hash(mx(xi), my(yi), seed), b = hash(mx(xi + 1), my(yi), seed);
  const c = hash(mx(xi), my(yi + 1), seed), d = hash(mx(xi + 1), my(yi + 1), seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function streakField(S, px, py, oct, seed) {
  const key = `A${S}:${px}:${py}:${oct}:${seed}`;
  let F = fields.get(key);
  if (F) return F;
  F = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let amp = 0.5, sum = 0, norm = 0;
    for (let o = 0; o < oct; o++) { const f = 1 << o; sum += amp * vnoiseA((x / S) * px * f, (y / S) * py * f, px * f, py * f, seed + o * 13); norm += amp; amp *= 0.5; }
    F[y * S + x] = sum / norm;
  }
  fields.set(key, F);
  return F;
}
// Bilinear, wrapping lookup of a field at texture coords (u, v).
export function samp(F, S, u, v) {
  const x = u * S - 0.5, y = v * S - 0.5;
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const X0 = ((x0 % S) + S) % S, X1 = (X0 + 1) % S, Y0 = (((y0 % S) + S) % S) * S, Y1 = ((((y0 + 1) % S) + S) % S) * S;
  const a = F[Y0 + X0], b = F[Y0 + X1], c = F[Y1 + X0], d = F[Y1 + X1];
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

// Colour (RGB bytes) + roughness (0..1) + height (0..1) arrays -> three tileable textures.
function wrapTex(c, srgb, repeat) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  return t;
}
function mapsFromArrays(S, H, C, R, strength, { repeat } = {}) {
  const cc = canvas(S), rc = canvas(S), nc = canvas(S);
  const ci = cc.getContext('2d').createImageData(S, S), ri = rc.getContext('2d').createImageData(S, S), ni = nc.getContext('2d').createImageData(S, S);
  for (let y = 0; y < S; y++) {
    const ym = ((y - 1 + S) % S) * S, yp = ((y + 1) % S) * S, yr = y * S;
    for (let x = 0; x < S; x++) {
      const i = yr + x, o = i * 4;
      ci.data[o] = C[i * 3]; ci.data[o + 1] = C[i * 3 + 1]; ci.data[o + 2] = C[i * 3 + 2]; ci.data[o + 3] = 255;
      const r = Math.max(0, Math.min(255, R[i] * 255));
      ri.data[o] = ri.data[o + 1] = ri.data[o + 2] = r; ri.data[o + 3] = 255;
      const dx = (H[yr + ((x + 1) % S)] - H[yr + ((x - 1 + S) % S)]) * strength;
      const dy = (H[yp + x] - H[ym + x]) * strength;
      const len = Math.hypot(dx, dy, 1);
      ni.data[o] = (-dx / len * 0.5 + 0.5) * 255;
      ni.data[o + 1] = (dy / len * 0.5 + 0.5) * 255;
      ni.data[o + 2] = (1 / len * 0.5 + 0.5) * 255;
      ni.data[o + 3] = 255;
    }
  }
  cc.getContext('2d').putImageData(ci, 0, 0); rc.getContext('2d').putImageData(ri, 0, 0); nc.getContext('2d').putImageData(ni, 0, 0);
  return { map: wrapTex(cc, true, repeat), roughnessMap: wrapTex(rc, false, repeat), normalMap: wrapTex(nc, false, repeat) };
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

// Chitin cuticle: micro-bumps + punctate pits + fine microsculpture ridges (normal + roughness).
export function chitinMaps() {
  if (cache.chitinMaps) return cache.chitinMaps;
  const S = 512, fine = noiseField(512, 48, 3, 601), mid = noiseField(256, 8, 3, 602), sculpt = streakField(256, 64, 6, 2, 603);
  const H = new Float32Array(S * S), C = new Uint8ClampedArray(S * S * 3), R = new Float32Array(S * S);
  const CELL = 16;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x, u = x / S, v = y / S;
    // One pit per jittered cell (punctures of setae sockets / sensilla).
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
    const px = (cx + 0.2 + 0.6 * hash(cx, cy, 611)) * CELL, py = (cy + 0.2 + 0.6 * hash(cx, cy, 612)) * CELL;
    const pr = 1.6 + hash(cx, cy, 613) * 2.8;
    const d = Math.hypot(x - px, y - py);
    const pit = d < pr ? 1 - (d / pr) * (d / pr) : 0;
    H[i] = 0.5 + (fine[i] - 0.5) * 0.35 + (samp(sculpt, 256, u, v) - 0.5) * 0.2 - pit * 0.5;
    C[i * 3] = C[i * 3 + 1] = C[i * 3 + 2] = 128;
    R[i] = 0.72 + samp(mid, 256, u, v) * 0.26 + pit * 0.12;
  }
  cache.chitinMaps = mapsFromArrays(S, H, C, R, 2.2);
  return cache.chitinMaps;
}
export function chitinNormal() { return chitinMaps().normalMap; }

// Compound eye: hexagonal ommatidia, each a tiny convex lens (normal + roughness).
export function facetMaps() {
  if (cache.facets) return cache.facets;
  const S = 256, NC = 16, NR = 18, cw = S / NC, rh = S / NR, Rad = cw * 0.58;
  const H = new Float32Array(S * S), C = new Uint8ClampedArray(S * S * 3), Rg = new Float32Array(S * S);
  const wrapD = (a, n) => { const d = Math.abs(a) % n; return Math.min(d, n - d); };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const r0 = Math.floor(y / rh);
    let d1 = 1e9, d2 = 1e9;
    for (let dr = -1; dr <= 1; dr++) {
      const r = r0 + dr, rr = ((r % NR) + NR) % NR, cy = (r + 0.5) * rh;
      const off = (rr % 2) * 0.5;
      const c0 = Math.floor(x / cw - off);
      for (let dc = -1; dc <= 1; dc++) {
        const cx = (c0 + dc + 0.5 + off) * cw;
        const d = Math.hypot(wrapD(x - cx, S), wrapD(y - cy, S));
        if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
      }
    }
    const i = y * S + x;
    const dome = Math.max(0, 1 - (d1 / Rad) * (d1 / Rad));
    const border = smooth(0, 2.2, d2 - d1);
    H[i] = Math.sqrt(dome) * 0.85 * border + 0.05;
    C[i * 3] = C[i * 3 + 1] = C[i * 3 + 2] = 128;
    Rg[i] = 0.05 + (1 - border) * 0.45 + (1 - dome) * 0.12;
  }
  cache.facets = mapsFromArrays(S, H, C, Rg, 5.0, { repeat: [10, 5] });
  return cache.facets;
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

// =====================================================================
// Town / exterior textures (street, sidewalks, plaster, stone, wood, glass, signs)
// =====================================================================
function canvas2(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function canvasTex(c, { srgb = true, repeat, wrap = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = 8;
  return t;
}

// Random-walk crack network drawn with wrap-around (tileable mask 0..1).
function crackMask(S, seed, count) {
  const c = canvas(S), g = c.getContext('2d'), R = prng(seed);
  g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
  g.lineCap = 'round'; g.lineJoin = 'round';
  const walk = (x, y, ang, len, w, depth) => {
    const pts = [[x, y]];
    for (let i = 0; i < len; i++) {
      ang += (R() - 0.5) * 0.9;
      x += Math.cos(ang) * 6; y += Math.sin(ang) * 6;
      pts.push([x, y]);
      if (depth < 2 && R() < 0.05) walk(x, y, ang + (R() < 0.5 ? 1 : -1) * (0.6 + R() * 0.6), (len * 0.5) | 0, w * 0.6, depth + 1);
    }
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      g.beginPath();
      g.moveTo(pts[0][0] + ox, pts[0][1] + oy);
      for (const p of pts) g.lineTo(p[0] + ox, p[1] + oy);
      g.lineWidth = w * 2.2; g.strokeStyle = 'rgba(255,255,255,0.25)'; g.stroke();
      g.lineWidth = w; g.strokeStyle = 'rgba(255,255,255,0.95)'; g.stroke();
    }
  };
  for (let i = 0; i < count; i++) walk(R() * S, R() * S, R() * Math.PI * 2, 30 + ((R() * 60) | 0), 1.0 + R() * 1.8, 0);
  const d = g.getImageData(0, 0, S, S).data, M = new Float32Array(S * S);
  for (let i = 0; i < S * S; i++) M[i] = d[i * 4] / 255;
  return M;
}

// Asphalt (8 m tile): exposed aggregate, tar variation, cracks, repairs and rain puddles (mirror-smooth).
export function asphaltMaps() {
  if (cache.asphalt) return cache.asphalt;
  const S = 1024;
  const fine = noiseField(1024, 96, 2, 301), mid = noiseField(256, 12, 4, 302), low = noiseField(256, 3, 4, 303);
  const crack = crackMask(S, 305, 9);
  const H = new Float32Array(S * S), C = new Uint8ClampedArray(S * S * 3), R = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x, u = x / S, v = y / S;
    const grit = hash(x, y, 307) - 0.5;
    const m = samp(mid, 256, u, v), w = samp(low, 256, u, v);
    const stone = smooth(0.6, 0.7, fine[i]);
    const wet = smooth(0.6, 0.66, w);
    const patch = smooth(0.71, 0.75, samp(low, 256, u * 0.5 + 0.31, v * 0.5 + 0.17)) * (1 - wet); // rare, large repairs
    const cr = crack[i] * (1 - patch);
    let h = 0.45 + stone * 0.3 + grit * 0.22 - cr * 0.5;
    h = mix(h, 0.5 + grit * 0.05, patch * 0.7);
    h = mix(h, 0.42, wet * 0.9);
    H[i] = h;
    let b = 30 + m * 16 + stone * 30 + grit * 14;
    b = mix(b, b * 0.8 + grit * 4, patch * 0.8);
    b *= (1 - 0.45 * cr) * (1 - 0.32 * wet);
    C[i * 3] = b * 0.97; C[i * 3 + 1] = b; C[i * 3 + 2] = b * 1.05;
    R[i] = mix(mix(0.86 - stone * 0.12 + cr * 0.1, 0.7, patch), 0.04, wet);
  }
  cache.asphalt = mapsFromArrays(S, H, C, R, 3.0);
  return cache.asphalt;
}

// Concrete pavers, running bond (2 m tile = 10 x 20 pavers), bevelled, slightly uneven, dirty joints.
export function paverMaps() {
  if (cache.pavers) return cache.pavers;
  const S = 512, NX = 10, NY = 20, bw = S / NX, bh = S / NY;
  const n = noiseField(256, 16, 3, 401), dirt = noiseField(256, 4, 3, 402);
  const PAL = [[128, 126, 120], [150, 138, 116], [104, 102, 98], [140, 116, 104], [136, 132, 124]];
  const H = new Float32Array(S * S), C = new Uint8ClampedArray(S * S * 3), R = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x, u = x / S, v = y / S;
    const row = Math.floor(v * NY), off = (row % 2) * 0.5;
    const cu = u * NX + off, col = Math.floor(cu), fu = cu - col, fv = v * NY - row;
    const e = Math.min(Math.min(fu, 1 - fu) * bw, Math.min(fv, 1 - fv) * bh);
    const id = (((col % NX) + NX) % NX) + row * 31;
    const nn = samp(n, 256, u, v), dd = samp(dirt, 256, u, v);
    if (e < 1.5) {
      H[i] = 0.04; const b = 34 + dd * 18;
      C[i * 3] = b; C[i * 3 + 1] = b * 0.95; C[i * 3 + 2] = b * 0.85; R[i] = 0.97;
      continue;
    }
    const bevel = smooth(1.5, 5, e);
    const tilt = (hash(id, 1, 41) - 0.5) * 0.12 * (fu - 0.5) + (hash(id, 2, 41) - 0.5) * 0.12 * (fv - 0.5);
    H[i] = 0.5 + bevel * 0.35 + tilt + (nn - 0.5) * 0.12;
    const p = PAL[Math.floor(hash(id, 3, 41) * PAL.length)], k = (0.82 + nn * 0.3) * (1 - dd * 0.28) * (0.92 + hash(id, 4, 41) * 0.12);
    C[i * 3] = p[0] * k; C[i * 3 + 1] = p[1] * k; C[i * 3 + 2] = p[2] * k;
    R[i] = 0.8 + (1 - bevel) * 0.12 + nn * 0.06;
  }
  cache.pavers = mapsFromArrays(S, H, C, R, 2.6);
  return cache.pavers;
}

// Honed limestone slabs for the museum plaza (4 m tile = 4 x 4 slabs), pores and soft veins.
export function slabMaps() {
  if (cache.slabs) return cache.slabs;
  const S = 512, N = 4, cs = S / N;
  const n = noiseField(256, 8, 4, 451), pore = noiseField(512, 64, 2, 452), vein = noiseField(256, 4, 5, 453);
  const H = new Float32Array(S * S), C = new Uint8ClampedArray(S * S * 3), R = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x, u = x / S, v = y / S;
    const fx = (x % cs), fy = (y % cs), e = Math.min(fx, cs - fx, fy, cs - fy);
    const id = Math.floor(x / cs) + Math.floor(y / cs) * 7;
    const nn = samp(n, 256, u, v), vv = Math.pow(1 - Math.abs(samp(vein, 256, u, v) * 2 - 1), 10);
    const pr = smooth(0.66, 0.76, pore[i]);
    const joint = e < 1.6;
    H[i] = joint ? 0.05 : 0.6 + smooth(1.6, 4, e) * 0.3 - pr * 0.25 + (nn - 0.5) * 0.06;
    const t = 0.9 + hash(id, 5, 45) * 0.14;
    const b = joint ? 70 : (182 + nn * 22 - vv * 26 - pr * 40) * t;
    C[i * 3] = b; C[i * 3 + 1] = b * 0.94; C[i * 3 + 2] = b * 0.84;
    R[i] = joint ? 0.95 : 0.5 + nn * 0.18 + pr * 0.25;
  }
  cache.slabs = mapsFromArrays(S, H, C, R, 2.4);
  return cache.slabs;
}

// Exterior stucco/plaster (3 m tile): sand grain, trowel swirls, vertical rain grime. Near-white: tinted by vertex colour.
export function plasterMaps() {
  if (cache.plaster) return cache.plaster;
  const S = 512, grain = noiseField(512, 128, 2, 501), trowel = noiseField(256, 6, 4, 502), streak = streakField(256, 24, 2, 3, 503);
  const H = new Float32Array(S * S), C = new Uint8ClampedArray(S * S * 3), R = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x, u = x / S, v = y / S;
    const tr = samp(trowel, 256, u, v), st = Math.pow(samp(streak, 256, u, v), 3);
    H[i] = 0.5 + (grain[i] - 0.5) * 0.6 + (tr - 0.5) * 0.35;
    const b = 232 * (0.93 + tr * 0.09) - st * 46 - (grain[i] - 0.5) * 10;
    C[i * 3] = b; C[i * 3 + 1] = b * 0.985; C[i * 3 + 2] = b * 0.955;
    R[i] = 0.86 + grain[i] * 0.1;
  }
  cache.plaster = mapsFromArrays(S, H, C, R, 2.0);
  return cache.plaster;
}

// Sandstone ashlar for the museum facade (3 m tile: 5 courses x 2 blocks, running bond), pitted faces.
export function stoneBlockMaps() {
  if (cache.blocks) return cache.blocks;
  const S = 512, ROWS = 5, PER = 2, rh = S / ROWS, bw = S / PER;
  const n = noiseField(256, 8, 4, 551), fine = noiseField(512, 96, 2, 552), streak = streakField(256, 16, 2, 3, 553);
  const H = new Float32Array(S * S), C = new Uint8ClampedArray(S * S * 3), R = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x, u = x / S, v = y / S;
    const row = Math.floor(y / rh), off = (row % 2) * bw / 2;
    const xx = (x + off) % S, col = Math.floor(xx / bw);
    const fx = xx - col * bw, fy = y - row * rh, e = Math.min(fx, bw - fx, fy, rh - fy);
    const id = col + row * 17;
    const nn = samp(n, 256, u, v), st = Math.pow(samp(streak, 256, u, v), 3);
    const pit = smooth(0.7, 0.8, fine[i]);
    if (e < 2.5) { H[i] = 0.05; const b = 92; C[i * 3] = b; C[i * 3 + 1] = b * 0.92; C[i * 3 + 2] = b * 0.82; R[i] = 0.95; continue; }
    H[i] = 0.55 + smooth(2.5, 9, e) * 0.3 + (nn - 0.5) * 0.15 - pit * 0.3;
    const t = 0.88 + hash(id, 9, 55) * 0.16;
    const b = (196 + nn * 26 - pit * 50 - st * 40) * t;
    C[i * 3] = b; C[i * 3 + 1] = b * 0.9; C[i * 3 + 2] = b * 0.75;
    R[i] = 0.78 + pit * 0.15 + nn * 0.05;
  }
  cache.blocks = mapsFromArrays(S, H, C, R, 2.6);
  return cache.blocks;
}

// Varnished hardwood (doors, benches, mashrabiya frames).
export function woodMaps() {
  if (cache.wood) return cache.wood;
  const S = 256, warp = noiseField(256, 4, 4, 601), fine = streakField(256, 64, 2, 2, 602);
  const H = new Float32Array(S * S), C = new Uint8ClampedArray(S * S * 3), R = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x, u = x / S, v = y / S;
    const ring = 0.5 + 0.5 * Math.sin((u * 18 + warp[i] * 3.0) * Math.PI * 2);
    const f = samp(fine, 256, u, v);
    H[i] = ring * 0.4 + f * 0.3;
    const b = 62 + ring * 34 + f * 14;
    C[i * 3] = b * 1.12; C[i * 3 + 1] = b * 0.7; C[i * 3 + 2] = b * 0.42;
    R[i] = 0.38 + f * 0.18;
  }
  cache.wood = mapsFromArrays(S, H, C, R, 1.4);
  return cache.wood;
}

// Date-palm trunk: diamond leaf-base scars + fibres (tile repeated along the trunk).
export function barkMaps() {
  if (cache.bark) return cache.bark;
  const S = 256, fib = streakField(256, 32, 4, 3, 651), n = noiseField(256, 8, 3, 652);
  const H = new Float32Array(S * S), C = new Uint8ClampedArray(S * S * 3), R = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x, u = x / S, v = y / S;
    const a = u * 6, b = v * 6;
    const d1 = Math.abs(((a + b) % 1 + 1) % 1 - 0.5) * 2, d2 = Math.abs(((a - b) % 1 + 1) % 1 - 0.5) * 2;
    const scar = Math.min(d1, d2);
    const f = fib[i], nn = n[i];
    H[i] = smooth(0.05, 0.5, scar) * 0.6 + f * 0.25 + nn * 0.15;
    const k = 0.65 + smooth(0.05, 0.4, scar) * 0.35;
    const g = (86 + nn * 30 + f * 20) * k;
    C[i * 3] = g; C[i * 3 + 1] = g * 0.86; C[i * 3 + 2] = g * 0.68;
    R[i] = 0.9;
  }
  cache.bark = mapsFromArrays(S, H, C, R, 3.2);
  return cache.bark;
}

// Pinnate palm frond (alpha-tested): midrib along +x, leaflets angled toward the tip.
export function frondTexture() {
  if (cache.frond) return cache.frond;
  const W = 512, Hh = 128, c = canvas2(W, Hh), g = c.getContext('2d'), R = prng(701);
  g.clearRect(0, 0, W, Hh);
  g.lineCap = 'round';
  for (let i = 0; i < 64; i++) {
    const x = 10 + i * 7.8, t = x / W, len = 60 * Math.pow(1 - t, 0.55) + 6;
    for (const s of [-1, 1]) {
      const a = 0.62 + R() * 0.2;
      const tone = R();
      g.strokeStyle = tone < 0.08 ? '#8b8a42' : tone < 0.5 ? '#3c5a26' : tone < 0.85 ? '#4f6c2e' : '#2f4a20';
      g.lineWidth = 3.4 - t * 1.6;
      g.beginPath();
      g.moveTo(x, Hh / 2);
      g.quadraticCurveTo(x + Math.cos(a) * len * 0.5, Hh / 2 + s * Math.sin(a) * len * 0.55, x + Math.cos(a) * len, Hh / 2 + s * Math.sin(a) * len * 0.9);
      g.stroke();
    }
  }
  g.strokeStyle = '#5a6a32'; g.lineWidth = 5;
  g.beginPath(); g.moveTo(0, Hh / 2); g.lineTo(W, Hh / 2); g.stroke();
  cache.frond = canvasTex(c, { wrap: false });
  return cache.frond;
}

// Warm lit window interior (curtains, ceiling lamp falloff). Tinted per instance.
export function windowLitTexture() {
  if (cache.winLit) return cache.winLit;
  const W = 256, Hh = 320, c = canvas2(W, Hh), g = c.getContext('2d');
  const grd = g.createRadialGradient(W * 0.5, Hh * 0.18, 10, W * 0.5, Hh * 0.45, Hh * 0.75);
  grd.addColorStop(0, '#fff2cf'); grd.addColorStop(0.35, '#f3c987'); grd.addColorStop(1, '#6e4524');
  g.fillStyle = grd; g.fillRect(0, 0, W, Hh);
  // Interior hints: ceiling line, back wall, a shelf silhouette.
  g.fillStyle = 'rgba(60,35,20,0.35)'; g.fillRect(0, Hh * 0.72, W, Hh * 0.28);
  g.fillStyle = 'rgba(40,25,15,0.45)'; g.fillRect(W * 0.58, Hh * 0.45, W * 0.3, Hh * 0.3);
  // Curtains with folds.
  for (const s of [0, 1]) {
    const x0 = s ? W * 0.74 : 0, w = W * 0.26;
    for (let k = 0; k < w; k += 2) {
      const f = 0.5 + 0.5 * Math.sin(k * 0.35);
      g.fillStyle = `rgba(${150 + f * 50},${70 + f * 30},${40 + f * 20},0.82)`;
      g.fillRect(x0 + k, 0, 2, Hh);
    }
  }
  cache.winLit = canvasTex(c, { wrap: false });
  return cache.winLit;
}

// Four shop interiors in one atlas (2 x 2): pharmacy, bakery, grocery, cafe. Emissive backdrops behind glass.
export function shopAtlas() {
  if (cache.shops) return cache.shops;
  const CW = 512, CH = 256, c = canvas2(CW * 2, CH * 2), g = c.getContext('2d'), R = prng(801);
  const shelves = (x0, y0, bg, colors, rows = 4) => {
    g.fillStyle = bg; g.fillRect(x0, y0, CW, CH);
    for (let r = 0; r < rows; r++) {
      const y = y0 + 30 + r * 46;
      g.fillStyle = 'rgba(80,70,60,0.8)'; g.fillRect(x0 + 20, y + 34, CW - 40, 5);
      for (let x = x0 + 24; x < x0 + CW - 30; x += 10 + R() * 12) {
        const h = 14 + R() * 18;
        g.fillStyle = colors[Math.floor(R() * colors.length)];
        g.fillRect(x, y + 34 - h, 7 + R() * 6, h);
      }
    }
  };
  // Pharmacy (bright white-green)
  shelves(0, 0, '#e9f6f1', ['#2f9e6a', '#ffffff', '#3d7bd9', '#e25555', '#f0c040']);
  g.fillStyle = '#1fbf6a'; g.fillRect(CW / 2 - 14, 8, 28, 70); g.fillRect(CW / 2 - 35, 29, 70, 28);
  g.fillStyle = 'rgba(255,255,255,0.7)'; g.fillRect(40, CH - 46, CW - 80, 40);
  // Bakery (warm)
  const bk = g.createLinearGradient(CW, 0, CW, CH); bk.addColorStop(0, '#ffd98f'); bk.addColorStop(1, '#a8652c');
  g.fillStyle = bk; g.fillRect(CW, 0, CW, CH);
  for (let r = 0; r < 3; r++) {
    g.fillStyle = '#6b3d1c'; g.fillRect(CW + 30, 50 + r * 55, CW - 60, 6);
    for (let k = 0; k < 13; k++) { g.fillStyle = R() < 0.5 ? '#c07a32' : '#d89a4a'; g.beginPath(); g.ellipse(CW + 50 + k * 34, 40 + r * 55, 15, 10, 0, 0, Math.PI * 2); g.fill(); }
  }
  g.fillStyle = 'rgba(255,240,210,0.55)'; g.fillRect(CW + 30, CH - 50, CW - 60, 44);
  // Grocery (colourful shelves + fridge glow)
  shelves(0, CH, '#f2f0e2', ['#e2412f', '#f2b02a', '#2f7fe0', '#3fb04a', '#ffffff', '#8a3fd0'], 5);
  const fr = g.createLinearGradient(CW - 120, CH, CW - 20, CH); fr.addColorStop(0, '#cfe8ff'); fr.addColorStop(1, '#ffffff');
  g.fillStyle = fr; g.fillRect(CW - 120, CH + 10, 100, CH - 20);
  // Cafe (dim warm, pendant lights, counter, menu board)
  g.fillStyle = '#4a2a16'; g.fillRect(CW, CH, CW, CH);
  g.fillStyle = '#1d1410'; g.fillRect(CW + 300, CH + 20, 170, 90);
  g.strokeStyle = 'rgba(240,230,210,0.7)'; g.lineWidth = 2;
  for (let k = 0; k < 5; k++) { g.beginPath(); g.moveTo(CW + 312, CH + 40 + k * 15); g.lineTo(CW + 312 + 60 + R() * 80, CH + 40 + k * 15); g.stroke(); }
  for (let k = 0; k < 4; k++) {
    const x = CW + 60 + k * 70;
    const lg = g.createRadialGradient(x, CH + 50, 2, x, CH + 50, 46); lg.addColorStop(0, 'rgba(255,230,170,1)'); lg.addColorStop(1, 'rgba(255,200,120,0)');
    g.fillStyle = lg; g.fillRect(x - 46, CH + 4, 92, 92);
    g.fillStyle = '#fff0c8'; g.beginPath(); g.arc(x, CH + 50, 7, 0, Math.PI * 2); g.fill();
  }
  g.fillStyle = '#7a4a24'; g.fillRect(CW + 20, CH + CH - 70, CW - 40, 64);
  g.fillStyle = '#b8b8b8'; g.fillRect(CW + 60, CH + CH - 100, 50, 32);
  cache.shops = canvasTex(c, { wrap: false });
  return cache.shops;
}

// Illuminated shop signs in one atlas (8 rows). Generic names only.
export const SHOP_SIGNS = [
  { text: 'صيدلية الشفاء', bg: '#063a22', fg: '#6dffb0', edge: '#1fbf6a', shop: 0 },
  { text: 'مخبز الأصالة', bg: '#3a1c06', fg: '#ffd27a', edge: '#ff9a2a', shop: 1 },
  { text: 'بقالة الحي', bg: '#0b1f3a', fg: '#ffffff', edge: '#3d8bff', shop: 2 },
  { text: 'مقهى الركن', bg: '#2a1408', fg: '#ffcf9a', edge: '#ff7a3a', shop: 3 },
  { text: 'مكتبة المعرفة', bg: '#1a0a2a', fg: '#e6c8ff', edge: '#a05aff', shop: 2 },
  { text: 'حلاق الأناقة', bg: '#2a0606', fg: '#ffffff', edge: '#ff3a3a', shop: 3 },
  { text: 'مطعم البيت', bg: '#2a2006', fg: '#fff0a0', edge: '#ffd02a', shop: 1 },
  { text: 'خياط الحي', bg: '#06262a', fg: '#a0fff4', edge: '#2adcd0', shop: 2 },
];
export function signAtlas() {
  if (cache.signs) return cache.signs;
  const W = 1024, RH = 128, c = canvas2(W, RH * SHOP_SIGNS.length), g = c.getContext('2d');
  SHOP_SIGNS.forEach((s, i) => {
    const y = i * RH;
    g.fillStyle = s.bg; g.fillRect(0, y, W, RH);
    g.strokeStyle = s.edge; g.lineWidth = 6; g.strokeRect(10, y + 10, W - 20, RH - 20);
    g.direction = 'rtl'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '900 76px Cairo, Tahoma, sans-serif';
    g.shadowColor = s.edge; g.shadowBlur = 18;
    g.fillStyle = s.fg; g.fillText(s.text, W / 2, y + RH / 2 + 4, W - 80);
    g.shadowBlur = 0;
  });
  cache.signs = canvasTex(c, { wrap: false });
  return cache.signs;
}

// Soft radial pool used for fake light on the ground (additive).
export function lightPoolTexture() {
  if (cache.pool) return cache.pool;
  const S = 128, c = canvas(S), g = c.getContext('2d');
  const grd = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.35, 'rgba(255,255,255,0.55)'); grd.addColorStop(0.7, 'rgba(255,255,255,0.15)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, S, S);
  cache.pool = canvasTex(c, { wrap: false, srgb: false });
  return cache.pool;
}

// Mashrabiya lattice (alpha-tested wood screen).
export function mashrabiyaTexture() {
  if (cache.mash) return cache.mash;
  const S = 256, c = canvas(S), g = c.getContext('2d'), n = 8, st = S / n;
  g.clearRect(0, 0, S, S);
  g.strokeStyle = '#ffffff'; g.fillStyle = '#ffffff'; g.lineWidth = 5;
  for (let k = -n; k <= n * 2; k++) {
    g.beginPath(); g.moveTo(k * st, 0); g.lineTo(k * st + S, S); g.stroke();
    g.beginPath(); g.moveTo(k * st, 0); g.lineTo(k * st - S, S); g.stroke();
  }
  for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) { g.beginPath(); g.arc(x * st, y * st, 7, 0, Math.PI * 2); g.fill(); }
  g.lineWidth = 10; g.strokeRect(0, 0, S, S);
  cache.mash = canvasTex(c, { srgb: false });
  return cache.mash;
}

// Red/white barrier stripes.
export function stripeTexture() {
  if (cache.stripes) return cache.stripes;
  const c = canvas2(256, 64), g = c.getContext('2d');
  g.fillStyle = '#f2f2f2'; g.fillRect(0, 0, 256, 64);
  g.fillStyle = '#c81e1e';
  for (let x = -64; x < 320; x += 64) { g.beginPath(); g.moveTo(x, 64); g.lineTo(x + 32, 64); g.lineTo(x + 64, 0); g.lineTo(x + 32, 0); g.closePath(); g.fill(); }
  cache.stripes = canvasTex(c, { repeat: [1, 1] });
  return cache.stripes;
}

// Exhibition banner (fabric): title + stylised arthropod silhouette (original artwork).
export function bannerTexture() {
  if (cache.banner) return cache.banner;
  const W = 512, Hh = 1536, c = canvas2(W, Hh), g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 0, Hh); grd.addColorStop(0, '#0f3a33'); grd.addColorStop(1, '#06201c');
  g.fillStyle = grd; g.fillRect(0, 0, W, Hh);
  g.strokeStyle = '#c9a45a'; g.lineWidth = 10; g.strokeRect(24, 24, W - 48, Hh - 48);
  g.direction = 'rtl'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#f1e6c8';
  g.font = '900 120px Cairo, Tahoma, sans-serif'; g.fillText('معرض', W / 2, 190);
  g.font = '900 104px Cairo, Tahoma, sans-serif'; g.fillText('المفصليات', W / 2, 330, W - 70);
  // Silhouette: segmented body, 8 legs, pedipalps, curled tail.
  g.save(); g.translate(W / 2, 820); g.fillStyle = '#e8c878'; g.strokeStyle = '#e8c878'; g.lineCap = 'round';
  for (let i = 0; i < 6; i++) { g.beginPath(); g.ellipse(0, -120 + i * 44, 64 - i * 6, 26, 0, 0, Math.PI * 2); g.fill(); }
  for (const s of [-1, 1]) for (let k = 0; k < 4; k++) {
    g.lineWidth = 12; g.beginPath(); g.moveTo(s * 40, -80 + k * 40); g.lineTo(s * 130, -120 + k * 40); g.lineTo(s * 175, -40 + k * 42); g.stroke();
  }
  for (const s of [-1, 1]) { g.lineWidth = 16; g.beginPath(); g.moveTo(s * 30, -140); g.quadraticCurveTo(s * 110, -230, s * 90, -300); g.stroke(); g.beginPath(); g.ellipse(s * 90, -320, 30, 40, 0, 0, Math.PI * 2); g.fill(); }
  g.lineWidth = 22; g.beginPath(); g.moveTo(0, 130); g.quadraticCurveTo(0, 300, -90, 330); g.quadraticCurveTo(-170, 340, -150, 250); g.stroke();
  g.restore();
  g.fillStyle = '#c9a45a'; g.font = '700 64px Cairo, Tahoma, sans-serif'; g.fillText('الطبيعة المدرّعة', W / 2, 1290, W - 80);
  g.fillStyle = '#9fc9bd'; g.font = '400 46px Cairo, Tahoma, sans-serif'; g.fillText('معرض علمي دائم', W / 2, 1390);
  cache.banner = canvasTex(c, { wrap: false });
  return cache.banner;
}
