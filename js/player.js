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
    this.flash = new THREE.SpotLight(0xdfe8ff, 16, 22, 0.52, 0.7, 2);
    this.flash.position.set(0.15, -0.12, 0);
    this.flash.target.position.set(0, -0.15, -1);
    camera.add(this.flash, this.flash.target);
  }

  spawn(x, z, yaw = 0) {
    this.pos.set(x, 0, z);
    this.vel.set(0, 0, 0);
    this.yaw = yaw; this.pitch = 0;
    this.trauma = 0;
  }

  addTrauma(a) { this.trauma = Math.min(1, this.trauma + a); }

  get speed() { return Math.hypot(this.vel.x, this.vel.z); }
  get running() { return this.input.axis().run && this.speed > PLAYER.WALK + 0.2; }

  update(dt, colliders) {
    const [mx, my] = this.input.consumeLook();
    if (this.enabled) {
      const s = 0.0022 * this.input.sensitivity;
      this.yaw -= mx * s;
      this.pitch = clamp(this.pitch - my * s, -1.35, 1.35);
    }
    const a = this.enabled ? this.input.axis() : { x: 0, z: 0, run: false };
    const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const wish = fwd.multiplyScalar(a.z).add(right.multiplyScalar(a.x));
    if (wish.lengthSq() > 1) wish.normalize();
    const max = a.run && a.z >= 0 ? PLAYER.RUN : PLAYER.WALK;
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
    const run = a.run && sp > PLAYER.WALK + 0.2;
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
