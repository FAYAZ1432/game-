// Grappling hook: aim at an anchor ring and left click. The grapple head flies out on its steel cable,
// latches with a clank, then the reel pulls the player along a curved path (up over the balustrade onto
// the upper floor, or across the final hall to a column) and sets them down with a thud.
import * as THREE from 'three';
import { HOOK } from './config.js';
import { V, taperTube, bake } from './geo.js';
import * as M from './materials.js';
import { clamp } from './util.js';

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion();
const UPV = new THREE.Vector3(0, 1, 0);
const smooth = (x) => x * x * (3 - 2 * x);
function bezier(out, p0, p1, p2, t) {
  const u = 1 - t;
  return out.set(
    u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
    u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y,
    u * u * p0.z + 2 * u * t * p1.z + t * t * p2.z,
  );
}

export class Grapple {
  constructor(scene, vm, audio) {
    this.vm = vm; this.audio = audio;
    const cable = new THREE.CylinderGeometry(0.009, 0.009, 1, 6, 1, true).translate(0, 0.5, 0);
    this.rope = new THREE.Mesh(cable, M.metal(0x6f767c, 0.4));
    this.rope.frustumCulled = false; this.rope.visible = false; this.rope.castShadow = true;
    const g = new THREE.Group();
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.024, 0.08, 12).rotateX(Math.PI / 2), M.metal(0x9aa2a8, 0.28)));
    for (let k = 0; k < 3; k++) {
      const a = k * Math.PI * 2 / 3;
      g.add(new THREE.Mesh(taperTube([V(0, 0, -0.03), V(Math.cos(a) * 0.06, Math.sin(a) * 0.06, -0.05), V(Math.cos(a) * 0.09, Math.sin(a) * 0.09, 0.02)], (t) => 0.009 - t * 0.005, { tubular: 8, radial: 6 }), M.metal(0x9aa2a8, 0.28)));
    }
    this.head = bake(g);
    this.head.visible = false;
    scene.add(this.rope, this.head);
    this.state = 'idle';
    this.p0 = V(); this.p1 = V(); this.p2 = V(); this.ring = V(); this.muzzle = V();
    this.carry = V();
  }

  get active() { return this.state !== 'idle'; }
  get pulling() { return this.state === 'pull'; }

  fire(anchor, player, camera) {
    if (this.state !== 'idle') return false;
    this.anchor = anchor;
    this.ring.copy(anchor.ring);
    this.vm.muzzleWorld(camera, this.muzzle);
    this.head.position.copy(this.muzzle);
    this.head.visible = true; this.rope.visible = true;
    this.state = 'fly';
    this.t = 0;
    this.flyT = Math.max(0.12, this.muzzle.distanceTo(this.ring) / HOOK.SPEED);
    this.vm.fire();
    this.audio.hookFire?.();
    this.audio.hookFly?.(this.flyT);
    this.onLand = null;
    return true;
  }

  cancel(player) {
    if (player) player.carry = null;
    this.state = 'idle';
    this.rope.visible = false; this.head.visible = false;
    this.vm.reel(false); this.vm.retracted();
  }

  // Returns true while the grapple owns the player's movement.
  update(dt, player, camera) {
    if (this.state === 'idle') return false;
    this.vm.muzzleWorld(camera, this.muzzle);
    this.t += dt;
    if (this.state === 'fly') {
      const k = Math.min(1, this.t / this.flyT);
      this.head.position.lerpVectors(this.muzzle, this.ring, k);
      _d.subVectors(this.ring, this.muzzle).normalize();
      this.head.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), _d);
      if (k >= 1) {
        this.state = 'pull'; this.t = 0;
        this.audio.hookLatch?.();
        this.p0.set(player.pos.x, player.gy, player.pos.z);
        const path = this.anchor.path(this.p0);
        this.p1.copy(path.ctrl); this.p2.copy(path.end);
        const len = this.p0.distanceTo(this.p1) * 0.6 + this.p1.distanceTo(this.p2) * 0.6 + this.p0.distanceTo(this.p2) * 0.4;
        this.pullT = clamp(len / HOOK.PULL, HOOK.MIN_T, HOOK.MAX_T);
        this.vm.reel(true);
        this.audio.reel?.(this.pullT);
        player.addTrauma(0.18);
      }
    } else if (this.state === 'pull') {
      const k = Math.min(1, this.t / this.pullT);
      bezier(this.carry, this.p0, this.p1, this.p2, smooth(k));
      player.carry = this.carry;
      if (k >= 1) {
        player.carry = null;
        player.pos.set(this.p2.x, 0, this.p2.z);
        player.placeFeet(this.p2.y);
        player.addTrauma(0.32);
        this.audio.land?.();
        this.vm.reel(false);
        this.state = 'back'; this.t = 0;
        this.onLand?.();
      }
    } else if (this.state === 'back') {
      const k = Math.min(1, this.t / 0.28);
      this.head.position.lerpVectors(this.ring, this.muzzle, k * k);
      if (k >= 1) { this.state = 'idle'; this.head.visible = false; this.rope.visible = false; this.vm.retracted(); return false; }
    }
    // Cable from the launcher muzzle to the grapple head.
    _a.copy(this.muzzle); _b.copy(this.head.position);
    _d.subVectors(_b, _a);
    const L = _d.length();
    if (L > 1e-3) {
      this.rope.position.copy(_a);
      this.rope.quaternion.copy(_q.setFromUnitVectors(UPV, _d.multiplyScalar(1 / L)));
      this.rope.scale.set(1, L, 1);
    }
    return this.state === 'pull' || this.state === 'fly';
  }
}
