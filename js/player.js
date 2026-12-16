// First-person controller: delta-time movement with acceleration, circle-vs-AABB
// collision, head bob, run FOV kick, footstep events, and trauma-based camera shake.
import * as THREE from 'three';
import { PLAYER } from './config.js';
import { clamp } from './util.js';

export class Player {
  constructor(camera, input, audio) {
    this.camera = camera;
    this.input = input;
    this.audio = audio;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0; this.pitch = 0;
    this.bob = 0; this.stepAcc = 0;
    this.trauma = 0; this.shakeT = 0; this.shakeScale = 1;
    this.enabled = false;
    this.tYaw = 0; this.tPitch = 0;          // smoothed look targets
    this.staminaMax = PLAYER.STAMINA;
    this.stamina = PLAYER.STAMINA;
    this.regenMul = 1;
    this.exhausted = false;
    this.sinceRun = 0;
    this.dashT = 0;
    this.flashOn = true;
    this.flashBase = 16;
    this.flash = new THREE.SpotLight(0xdfe8ff, 16, 22, 0.52, 0.7, 2);
    this.flash.position.set(0.15, -0.12, 0);
    this.flash.target.position.set(0, -0.15, -1);
    camera.add(this.flash, this.flash.target);
  }

  spawn(x, z, yaw = 0) {
    this.pos.set(x, 0, z);
    this.vel.set(0, 0, 0);
    this.yaw = this.tYaw = yaw; this.pitch = this.tPitch = 0;
    this.trauma = 0;
    this.stamina = this.staminaMax;
    this.exhausted = false;
    this.dashT = 0;
  }

  setLook(yaw, pitch) { this.yaw = this.tYaw = yaw; this.pitch = this.tPitch = pitch; }
  dash() { this.dashT = PLAYER.DASH_TIME; }
  toggleFlash() { this.flashOn = !this.flashOn; this.flash.intensity = this.flashOn ? this.flashBase : 0; return this.flashOn; }
  // Passive respiratory perk: bigger, faster-refilling stamina bar.
  addLungs() { this.staminaMax += 1.2; this.regenMul += 0.15; this.stamina = this.staminaMax; }
  get staminaK() { return this.stamina / this.staminaMax; }

  addTrauma(a) { this.trauma = Math.min(1, this.trauma + a); }

  get speed() { return Math.hypot(this.vel.x, this.vel.z); }
  get running() { return this.isRunning && this.speed > PLAYER.WALK + 0.2; }

  update(dt, colliders) {
    const [mx, my] = this.input.consumeLook();
    if (this.enabled) {
      const s = 0.0022 * this.input.sensitivity;
      this.tYaw -= mx * s;
      this.tPitch = clamp(this.tPitch - my * s, -1.4, 1.4);
    } else { this.tYaw = this.yaw; this.tPitch = this.pitch; }
    // Exponential smoothing: removes jitter yet stays responsive, so whipping around to look back is fluid.
    const ks = 1 - Math.exp(-PLAYER.LOOK_SMOOTH * dt);
    this.yaw += (this.tYaw - this.yaw) * ks;
    this.pitch += (this.tPitch - this.pitch) * ks;
    const a = this.enabled ? this.input.axis() : { x: 0, z: 0, run: false };
    // Stamina: sprinting drains, resting refills after a short delay; empty bar = exhausted until 30 %.
    const moving = a.x !== 0 || a.z !== 0;
    let canRun = a.run && moving && !this.exhausted;
    if (this.dashT > 0) this.dashT -= dt;
    if (canRun && this.dashT <= 0) {
      this.stamina = Math.max(0, this.stamina - dt);
      this.sinceRun = 0;
      if (this.stamina <= 0) { this.exhausted = true; canRun = false; this.audio.pant?.(true); }
    } else {
      this.sinceRun += dt;
      if (this.sinceRun > PLAYER.STAMINA_DELAY) this.stamina = Math.min(this.staminaMax, this.stamina + PLAYER.STAMINA_REGEN * this.regenMul * dt);
      if (this.exhausted && this.stamina > this.staminaMax * 0.3) this.exhausted = false;
    }
    this.isRunning = canRun || this.dashT > 0;
    const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const wish = fwd.multiplyScalar(a.z).add(right.multiplyScalar(a.x));
    if (wish.lengthSq() > 1) wish.normalize();
    // Sprint works in every direction (slightly slower backwards) so the player can look back while fleeing.
    const max = this.dashT > 0 ? PLAYER.DASH_SPEED : canRun ? PLAYER.RUN * (a.z < 0 ? PLAYER.BACK_RUN : 1) : PLAYER.WALK;
    const target = wish.multiplyScalar(max);
    const k = 1 - Math.exp(-PLAYER.ACCEL * dt);
    this.vel.x += (target.x - this.vel.x) * k;
    this.vel.z += (target.z - this.vel.z) * k;
    // Sub-stepped move + collide (prevents tunnelling through thin walls when sprinting).
    const steps = Math.ceil((this.speed * dt) / 0.15) || 1;
    for (let i = 0; i < steps; i++) {
      this.pos.x += (this.vel.x * dt) / steps;
      this.pos.z += (this.vel.z * dt) / steps;
      this._collide(colliders);
    }
    // Footsteps + head bob from distance travelled.
    const sp = this.speed;
    const run = this.isRunning && sp > PLAYER.WALK + 0.2;
    if (sp > 0.4) {
      this.bob += dt * sp * (run ? 2.3 : 2.6);
      this.stepAcc += sp * dt;
      const stride = run ? 1.05 : 0.75;
      if (this.stepAcc > stride) { this.stepAcc = 0; this.audio.step(run); }
    } else {
      this.bob += (Math.round(this.bob / Math.PI) * Math.PI - this.bob) * Math.min(1, dt * 6);
    }
    // Camera
    const bobAmt = sp > 0.4 ? (run ? 0.07 : 0.04) : 0;
    this.shakeT += dt;
    this.trauma = Math.max(0, this.trauma - dt * 0.9);
    const sh = this.trauma * this.trauma * this.shakeScale;
    const cam = this.camera;
    cam.position.set(
      this.pos.x + Math.cos(this.bob * 0.5) * bobAmt * 0.5 + Math.sin(this.shakeT * 37) * sh * 0.08,
      PLAYER.EYE + Math.abs(Math.sin(this.bob)) * bobAmt + Math.sin(this.shakeT * 43) * sh * 0.08,
      this.pos.z,
    );
    cam.rotation.set(this.pitch + Math.sin(this.shakeT * 29) * sh * 0.03, this.yaw + Math.sin(this.shakeT * 31) * sh * 0.03, Math.sin(this.shakeT * 23) * sh * 0.04, 'YXZ');
    const fov = run ? PLAYER.FOV_RUN : PLAYER.FOV;
    cam.fov += (fov - cam.fov) * Math.min(1, dt * 5);
    cam.updateProjectionMatrix();
  }

  _collide(colliders) {
    const r = PLAYER.RADIUS, p = this.pos;
    for (const c of colliders) {
      const cx = Math.max(c.minX, Math.min(p.x, c.maxX));
      const cz = Math.max(c.minZ, Math.min(p.z, c.maxZ));
      const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
      if (d2 < r * r) {
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          p.x = cx + (dx / d) * r; p.z = cz + (dz / d) * r;
        } else {
          // Centre inside the box: push out along the shallowest axis.
          const l = p.x - c.minX, rr = c.maxX - p.x, b = p.z - c.minZ, f = c.maxZ - p.z;
          const m = Math.min(l, rr, b, f);
          if (m === l) p.x = c.minX - r; else if (m === rr) p.x = c.maxX + r; else if (m === b) p.z = c.minZ - r; else p.z = c.maxZ + r;
        }
      }
    }
  }
}
