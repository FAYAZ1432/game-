// Pooled collapse effects: falling rock debris (one InstancedMesh) and dust (one Points).
import * as THREE from 'three';
import * as M from './materials.js';
import { dustSprite } from './textures.js';

const MAX_ROCKS = 220, MAX_DUST = 700;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();

export class FX {
  constructor(scene) {
    const geo = new THREE.DodecahedronGeometry(1, 0);
    this.rocks = new THREE.InstancedMesh(geo, M.rock(), MAX_ROCKS);
    this.rocks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.rocks.castShadow = true; this.rocks.receiveShadow = true;
    this.rocks.frustumCulled = false;
    this.rocks.count = 0;
    scene.add(this.rocks);
    this.r = [];
    const dg = new THREE.BufferGeometry();
    this.dPos = new Float32Array(MAX_DUST * 3);
    this.dAlpha = new Float32Array(MAX_DUST);
    dg.setAttribute('position', new THREE.BufferAttribute(this.dPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.dustMat = new THREE.PointsMaterial({ map: dustSprite(), size: 1.4, color: 0x8a8478, transparent: true, opacity: 0.55, depthWrite: false, sizeAttenuation: true });
    this.dust = new THREE.Points(dg, this.dustMat);
    this.dust.frustumCulled = false;
    scene.add(this.dust);
    this.d = [];
    this.collapseZones = [];
    this.groundAt = null; // floor height hook (stairs, upper floors), set by main
  }

  // Rock rain inside an XZ rectangle, from height y.
  rockfall(cx, cz, w, d, n, { y = 5.8, big = 0.35, burst = 0, dir = null } = {}) {
    for (let i = 0; i < n; i++) {
      if (this.r.length >= MAX_ROCKS) this.r.shift();
      const size = 0.08 + Math.random() * big;
      const rock = {
        p: new THREE.Vector3(cx + (Math.random() - 0.5) * w, y - Math.random() * 0.5, cz + (Math.random() - 0.5) * d),
        v: new THREE.Vector3((Math.random() - 0.5) * burst, -Math.random() * 2, (Math.random() - 0.5) * burst),
        rot: new THREE.Vector3(Math.random() * 6, Math.random() * 6, Math.random() * 6),
        spin: new THREE.Vector3(Math.random() * 6 - 3, Math.random() * 6 - 3, Math.random() * 6 - 3),
        s: size, life: 6 + Math.random() * 3, rest: false,
      };
      if (dir) rock.v.addScaledVector(dir, 3 + Math.random() * 5);
      this.r.push(rock);
    }
    const g0 = this.groundAt ? this.groundAt(cx, cz) : 0;
    this.puff(cx, g0 + Math.max(0.2, (y - g0) * 0.2), cz, Math.min(40, n * 2), Math.max(w, d) * 0.5);
  }

  puff(x, y, z, n, spread = 1) {
    for (let i = 0; i < n; i++) {
      if (this.d.length >= MAX_DUST) this.d.shift();
      this.d.push({
        p: new THREE.Vector3(x + (Math.random() - 0.5) * spread * 2, y + Math.random() * 1.5, z + (Math.random() - 0.5) * spread * 2),
        v: new THREE.Vector3((Math.random() - 0.5) * 1.6, 0.2 + Math.random() * 0.8, (Math.random() - 0.5) * 1.6),
        life: 2 + Math.random() * 2.5,
      });
    }
  }

  // A moving band of falling ceiling behind the player (final escape).
  addZone(zone) { this.collapseZones.push(zone); }

  clear() { this.r.length = 0; this.d.length = 0; this.collapseZones.length = 0; this.rocks.count = 0; }

  // True while any debris is still falling/bouncing or sinking away (outdoor shadow maps must follow).
  get moving() {
    if (this.collapseZones.length) return true;
    for (const r of this.r) if (!r.rest || r.life < 1) return true;
    return false;
  }

  update(dt) {
    for (const zn of this.collapseZones) {
      zn.acc = (zn.acc || 0) + dt * zn.rate;
      while (zn.acc > 1) { zn.acc -= 1; this.rockfall(zn.x(), zn.z(), zn.w, 1.5, 1, { big: 0.45 }); }
    }
    let n = 0;
    for (let i = this.r.length - 1; i >= 0; i--) {
      const r = this.r[i];
      r.life -= dt;
      if (r.life <= 0) { this.r.splice(i, 1); continue; }
      if (!r.rest) {
        r.v.y -= 18 * dt;
        r.p.addScaledVector(r.v, dt);
        r.rot.addScaledVector(r.spin, dt);
        const gy = this.groundAt ? this.groundAt(r.p.x, r.p.z) : 0;
        if (r.p.y < gy + r.s * 0.6) {
          r.p.y = gy + r.s * 0.6;
          if (Math.abs(r.v.y) < 1.2) { r.rest = true; r.v.set(0, 0, 0); }
          else { r.v.y *= -0.3; r.v.x *= 0.6; r.v.z *= 0.6; r.spin.multiplyScalar(0.5); }
        }
      }
    }
    for (const r of this.r) {
      const sink = r.life < 1 ? (1 - r.life) * r.s : 0;
      _p.copy(r.p); _p.y -= sink;
      _q.setFromEuler(_e.set(r.rot.x, r.rot.y, r.rot.z));
      _s.set(r.s, r.s * 0.8, r.s * 1.1);
      _m.compose(_p, _q, _s);
      this.rocks.setMatrixAt(n++, _m);
    }
    this.rocks.count = n;
    this.rocks.instanceMatrix.needsUpdate = true;

    let k = 0;
    for (let i = this.d.length - 1; i >= 0; i--) {
      const d = this.d[i];
      d.life -= dt;
      if (d.life <= 0) { this.d.splice(i, 1); continue; }
      d.v.multiplyScalar(1 - dt * 0.8);
      d.p.addScaledVector(d.v, dt);
    }
    for (const d of this.d) { this.dPos[k * 3] = d.p.x; this.dPos[k * 3 + 1] = d.p.y; this.dPos[k * 3 + 2] = d.p.z; k++; }
    this.dust.geometry.setDrawRange(0, k);
    this.dust.geometry.attributes.position.needsUpdate = true;
  }
}
