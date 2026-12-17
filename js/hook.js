// The two cables of the gauntlets.
// RIGHT hand (Grapple): aim at an anchor ring or a lever and press the right button. The claw hand flies out
//   on its steel cable and closes on the ring with a clank; the reel then pulls the player along a curved
//   path (up over the balustrade onto the upper floor, or across the final hall to a column). On a lever it
//   grabs the handle, the cable snaps taut and the lever is dragged down along its arc.
// LEFT hand (Reach): what you click (a key, a drawer, a curtain, a terminal, a PC, a door) is grabbed by the
//   left hand on its cable; the action happens as the fingers close, then the hand reels back onto the
//   bracer (carrying the key, when it fetched the key).
import * as THREE from 'three';
import { HOOK } from './config.js';
import { V } from './geo.js';
import { clamp } from './util.js';
import { buildGauntletHand, gauntletMats, setCurl } from './viewmodel.js';

const _a = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();
const _mtx = new THREE.Matrix4();
const UPV = new THREE.Vector3(0, 1, 0), FWD = new THREE.Vector3(0, 0, -1);
const smooth = (x) => x * x * (3 - 2 * x);
function bezier(out, p0, p1, p2, t) {
  const u = 1 - t;
  return out.set(
    u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
    u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y,
    u * u * p0.z + 2 * u * t * p1.z + t * t * p2.z,
  );
}
// Turn a flying hand so its fingers point along its travel.
function face(obj, from, to) {
  _d.subVectors(to, from);
  if (_d.lengthSq() > 1e-6) obj.quaternion.setFromUnitVectors(FWD, _d.normalize());
}

// Cable: an instanced chain of short open cylinders along a sagging curve (one draw call, no shadow).
export class Cable {
  constructor(scene, mat, { radius = 0.0075, seg = 16 } = {}) {
    const g = new THREE.CylinderGeometry(radius, radius, 1, 6, 1, true).translate(0, 0.5, 0);
    this.mesh = new THREE.InstancedMesh(g, mat, seg);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.castShadow = false;
    this.seg = seg;
    this.pts = Array.from({ length: seg + 1 }, () => new THREE.Vector3());
    scene.add(this.mesh);
  }
  show(on) { this.mesh.visible = on; }
  // a -> b, drooping by sag (m) at mid-span; wobble = a sideways shiver while it pays out.
  set(a, b, sag = 0, wobble = 0, t = 0) {
    const n = this.seg, P = this.pts;
    for (let i = 0; i <= n; i++) {
      const u = i / n, s = 4 * u * (1 - u);
      P[i].lerpVectors(a, b, u);
      P[i].y -= sag * s;
      if (wobble) { P[i].x += Math.sin(t * 31 + u * 11) * wobble * s; P[i].z += Math.cos(t * 27 + u * 9) * wobble * s; }
    }
    for (let i = 0; i < n; i++) {
      _d.subVectors(P[i + 1], P[i]);
      const L = _d.length();
      if (L < 1e-5) _q.identity(); else _q.setFromUnitVectors(UPV, _d.multiplyScalar(1 / L));
      _s.set(1, Math.max(L, 1e-5), 1);
      _mtx.compose(P[i], _q, _s);
      this.mesh.setMatrixAt(i, _mtx);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

// A small brass key riding back in the left hand's fingers.
function keyProp() {
  const brass = new THREE.MeshStandardMaterial({ color: 0xc89a4a, metalness: 1, roughness: 0.3 });
  const g = new THREE.Group();
  const bow = new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.004, 8, 18), brass);
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.006, 0.06), brass);
  shaft.position.z = -0.042;
  const bit = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.016, 0.012), brass);
  bit.position.set(0, -0.009, -0.066);
  g.add(bow, shaft, bit);
  g.position.set(0, -0.022, -0.1);
  g.rotation.set(0.2, 0, Math.PI / 2);
  return g;
}

export class Grapple {
  constructor(scene, vm, audio) {
    this.vm = vm; this.audio = audio;
    const mats = gauntletMats(1);
    this.hand = buildGauntletHand(1, mats);
    this.head = this.hand.root;               // the claw hand is the grapple head
    this.head.scale.setScalar(HOOK.HAND_SCALE);
    this.head.visible = false;
    scene.add(this.head);
    this.cable = new Cable(scene, mats.cable);
    this.rope = this.cable.mesh;
    this.state = 'idle';
    this.p0 = V(); this.p1 = V(); this.p2 = V(); this.ring = V(); this.muzzle = V(); this.from = V();
    this.carry = V(); this.q0 = new THREE.Quaternion();
    this.lever = null; this.anchor = null; this.onLand = null; this.onPulled = null;
    this.t = 0; this.clock = 0;
  }

  get active() { return this.state !== 'idle'; }
  get pulling() { return this.state === 'pull'; }

  _launch(target, camera) {
    camera.updateMatrixWorld();
    this.vm.handWorld(camera, 1, this.from, this.q0);
    this.vm.muzzleWorld(camera, this.muzzle, 1);
    this.head.position.copy(this.from);
    this.head.quaternion.copy(this.q0);
    this.ring.copy(target);
    this.head.visible = true;
    this.cable.show(true);
    this.t = 0;
    this.flyT = Math.max(0.12, this.from.distanceTo(this.ring) / HOOK.SPEED);
    setCurl(this.hand, -0.25);
    this.vm.launch(1);
    this.audio.hookFire?.();
    this.audio.hookFly?.(this.flyT);
    this._cable();
  }

  fire(anchor, player, camera) {
    if (this.state !== 'idle') return false;
    this.anchor = anchor; this.lever = null;
    this.onLand = null;
    this._launch(anchor.ring, camera);
    this.state = 'fly';
    return true;
  }

  // Right hand on a lever: fly to its handle, grab it, drag it down along its arc, let go.
  tug(lever, camera, onPulled) {
    if (this.state !== 'idle' || lever.done) return false;
    this.anchor = null; this.lever = lever; this.onPulled = onPulled;
    this._launch(lever.grip(0, _a), camera);
    this.state = 'fly';
    return true;
  }

  cancel(player) {
    if (player) player.carry = null;
    if (this.lever && !this.lever.done) this.lever.set(0);
    this.state = 'idle';
    this.lever = null; this.anchor = null;
    this.cable.show(false); this.head.visible = false;
    this.vm.reel(false); this.vm.dock(1);
  }

  // Returns true while the grapple owns the player's movement.
  update(dt, player, camera) {
    if (this.state === 'idle') return false;
    this.vm.muzzleWorld(camera, this.muzzle, 1);
    this.t += dt; this.clock += dt;
    if (this.state === 'fly') {
      const k = Math.min(1, this.t / this.flyT);
      if (this.lever) this.lever.grip(this.lever.k, this.ring);
      this.head.position.lerpVectors(this.muzzle, this.ring, k);
      face(this.head, this.muzzle, this.ring);
      if (k >= 1) {
        this.audio.hookLatch?.();
        setCurl(this.hand, 1);
        if (this.lever) {
          this.state = 'tug'; this.t = 0;
          this.vm.reel(true);
          this.audio.leverPull?.();
          player.addTrauma(0.1);
        } else {
          this.state = 'pull'; this.t = 0;
          this.p0.set(player.pos.x, player.gy, player.pos.z);
          const path = this.anchor.path(this.p0);
          this.p1.copy(path.ctrl); this.p2.copy(path.end);
          const len = this.p0.distanceTo(this.p1) * 0.6 + this.p1.distanceTo(this.p2) * 0.6 + this.p0.distanceTo(this.p2) * 0.4;
          this.pullT = clamp(len / HOOK.PULL, HOOK.MIN_T, HOOK.MAX_T);
          this.vm.reel(true);
          this.audio.reel?.(this.pullT);
          player.addTrauma(0.18);
        }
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
        setCurl(this.hand, 0.2);
        this.onLand?.();
      }
    } else if (this.state === 'tug') {
      // The cable is taut: the handle is dragged down its arc and the hand rides on it.
      const L = this.lever, k = Math.min(1, this.t / HOOK.TUG_T);
      L.set(smooth(k));
      L.grip(L.k, this.ring);
      this.head.position.copy(this.ring);
      face(this.head, this.muzzle, this.ring);
      if (k >= 1) {
        L.done = true;
        this.vm.reel(false);
        this.state = 'back'; this.t = 0;
        setCurl(this.hand, 0.2);
        const cb = this.onPulled;
        this.onPulled = null;
        cb?.(L);
      }
    } else if (this.state === 'back') {
      const k = Math.min(1, this.t / 0.3);
      this.head.position.lerpVectors(this.ring, this.muzzle, k * k);
      if (k >= 1) {
        this.state = 'idle'; this.lever = null;
        this.head.visible = false; this.cable.show(false);
        this.vm.dock(1);
        this.audio.dock?.(0.4);
        return false;
      }
    }
    this._cable();
    return this.state === 'pull' || this.state === 'fly';
  }

  // Lay the cable from the nozzle to the hand: a light droop while it pays out, taut while it pulls,
  // slack while it winds back in.
  _cable() {
    const L = this.muzzle.distanceTo(this.head.position);
    let sag = 0, wob = 0;
    if (this.state === 'fly') { const k = Math.min(1, this.t / this.flyT); sag = Math.min(0.5, 0.035 * L) * (0.4 + 0.6 * (1 - k)); wob = 0.02; }
    else if (this.state === 'pull' || this.state === 'tug') { sag = 0.01; wob = 0.003; }
    else if (this.state === 'back') { sag = Math.min(0.7, 0.05 * L) * Math.min(1, this.t / 0.3); wob = 0.012; }
    this.cable.set(this.muzzle, this.head.position, sag, wob, this.clock);
  }
  // After the hands are posed for this frame: the cable leaves exactly from the drawn nozzle.
  sync(camera) {
    if (this.state === 'idle') return;
    camera.updateMatrixWorld();
    this.vm.muzzleWorld(camera, this.muzzle, 1);
    this._cable();
  }
}

export class Reach {
  constructor(scene, vm, audio) {
    this.vm = vm; this.audio = audio;
    const mats = gauntletMats(-1);
    this.hand = buildGauntletHand(-1, mats);
    this.head = this.hand.root;
    this.head.scale.setScalar(HOOK.HAND_SCALE);
    this.head.visible = false;
    this.key = keyProp();
    this.key.visible = false;
    this.head.add(this.key);
    scene.add(this.head);
    this.cable = new Cable(scene, mats.cable, { radius: 0.0065, seg: 12 });
    this.state = 'idle';
    this.muzzle = V(); this.target = V();
    this.t = 0; this.clock = 0; this.flyT = 0.1;
    this.onGrab = null; this.carryKey = false;
  }
  get active() { return this.state !== 'idle'; }

  // Send the left hand to point; onGrab runs as the fingers close on it.
  go(point, camera, onGrab, { carry = false } = {}) {
    if (this.state !== 'idle') return false;
    camera.updateMatrixWorld();
    this.vm.muzzleWorld(camera, this.muzzle, -1);
    this.target.copy(point);
    this.onGrab = onGrab; this.carryKey = carry;
    this.flyT = clamp(this.muzzle.distanceTo(point) / HOOK.REACH_SPEED, 0.08, 0.3);
    this.state = 'fly'; this.t = 0;
    this.head.position.copy(this.muzzle);
    face(this.head, this.muzzle, this.target);
    this.head.visible = true; this.key.visible = false;
    this.cable.show(true);
    setCurl(this.hand, -0.15);
    this.vm.launch(-1);
    this.audio.reachOut?.();
    this._cable();
    return true;
  }
  // Straight back onto the bracer (a panel opened, a cinematic started, the player died).
  snap() {
    if (this.state === 'idle') return;
    this.state = 'idle';
    this.onGrab = null;
    this.head.visible = false; this.key.visible = false;
    this.cable.show(false);
    this.vm.dock(-1);
  }
  update(dt, camera) {
    if (this.state === 'idle') return;
    this.vm.muzzleWorld(camera, this.muzzle, -1);
    this.t += dt; this.clock += dt;
    if (this.state === 'fly') {
      const k = Math.min(1, this.t / this.flyT);
      this.head.position.lerpVectors(this.muzzle, this.target, smooth(k));
      face(this.head, this.muzzle, this.target);
      if (k >= 1) { this.state = 'grab'; this.t = 0; setCurl(this.hand, 0.85); this.audio.reachGrab?.(); }
    } else if (this.state === 'grab') {
      if (this.onGrab) {
        const cb = this.onGrab;
        this.onGrab = null;
        if (this.carryKey) this.key.visible = true;
        cb();
        if (this.state === 'idle') return;
      }
      if (this.t >= 0.12) { this.state = 'back'; this.t = 0; }
    } else if (this.state === 'back') {
      const k = Math.min(1, this.t / 0.2);
      this.head.position.lerpVectors(this.target, this.muzzle, k * k);
      if (k >= 1) { this.snap(); this.audio.dock?.(-0.4); return; }
    }
    this._cable();
  }
  _cable() {
    const L = this.muzzle.distanceTo(this.head.position);
    const sag = this.state === 'back' ? Math.min(0.35, 0.05 * L) * Math.min(1, this.t / 0.2) : this.state === 'grab' ? 0.008 : Math.min(0.2, 0.03 * L);
    this.cable.set(this.muzzle, this.head.position, sag, this.state === 'fly' ? 0.012 : 0, this.clock);
  }
  sync(camera) {
    if (this.state === 'idle') return;
    camera.updateMatrixWorld();
    this.vm.muzzleWorld(camera, this.muzzle, -1);
    this._cable();
  }
}
