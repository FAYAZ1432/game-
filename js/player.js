// First-person controller: delta-time movement with acceleration, circle-vs-AABB collision, a jump
// (Space) with gravity that clears and lands on low obstacles (benches, crates, desks, car roofs: colliders
// with an absolute `top`), a crouch (Ctrl toggles it: lower eye, slower, near-silent steps, a small dark
// silhouette for the monster), biomechanical camera (gait phase drives heel-strike dip, mid-stance rise,
// lateral weight shift, roll and nod; strafe lean; acceleration pitch; idle breathing that deepens with
// fatigue; curb steps; landing dip), smoothed mouse look, a hand-held flashlight that lags and sways with
// the body, surface-aware stereo footsteps, breathing, run/dash FOV, and trauma-based camera shake.
// `noise` (0..1) tells the monster how conspicuous you are: still + crouched ~0, sprinting / landing 1.
import * as THREE from 'three';
import { PLAYER } from './config.js';
import { clamp } from './util.js';

const STEP = PLAYER.STEP_UP;

export class Player {
  constructor(camera, input, audio) {
    this.camera = camera;
    this.input = input;
    this.audio = audio;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0; this.pitch = 0;
    this.gait = 0; this.foot = 0;               // gait phase (footfall every PI) + foot parity
    this.y = 0;                                 // feet height (physics: ground, obstacle tops, jumps)
    this.vy = 0;                                // vertical speed (m/s)
    this.air = false;                           // airborne (jumping / falling off a ledge)
    this.coyote = 0;                            // a jump still counts just after walking off an edge
    this.jumpBuf = 0;                           // ...and when pressed just before landing
    this.gy = 0;                                // smoothed feet height (camera base; stairs / curbs ease in)
    this.landK = 0;                             // landing dip of the camera
    this.crouched = false;                      // Ctrl toggles
    this.crouchK = 0;                           // 0 standing .. 1 crouched (eye height / bob blend)
    this.noise = 0;                             // how conspicuous the player is to the monster (0..1)
    this.noiseKick = 0;                         // short spikes (jump, landing)
    this.yawVel = 0; this.pitchVel = 0;         // smoothed look velocities (flashlight lag)
    this.fwdSpeed = 0; this.accFwd = 0;         // forward speed + smoothed acceleration
    this.lean = 0; this.breathT = 0; this.idleT = 0;
    this.groundAt = null; this.surfaceAt = null; // world hooks (set by main)
    this.trauma = 0; this.shakeT = 0; this.shakeScale = 1;
    this.enabled = false;
    this.tYaw = 0; this.tPitch = 0;          // smoothed look targets
    this.staminaMax = PLAYER.STAMINA;
    this.stamina = PLAYER.STAMINA;
    this.regenMul = 1;
    this.exhausted = false;
    this.sinceRun = 0;
    this.dashT = 0;
    this.carry = null;                       // hook pull: feet position driven by the grapple
    this.push = new THREE.Vector3();         // knockback impulse (decays)
    this.drainMul = 1;                       // sprint stamina drain multiplier (stability ability)
    this.vmAmp = 0;                          // gait amplitude for the first-person hands
    this.dodgeDir = null;
    this.lockMove = false;                   // look around but stay put (dialogue)
    this.flashOn = true;
    this.flashBase = 16;
    this.flash = new THREE.SpotLight(0xdfe8ff, 16, 22, 0.52, 0.7, 2);
    this.flash.position.set(0.15, -0.12, 0);
    this.flash.target.position.set(0, -0.15, -1);
    this.flash.shadow.radius = 4;
    camera.add(this.flash, this.flash.target);
  }

  spawn(x, z, yaw = 0) {
    this.pos.set(x, 0, z);
    this.y = this.gy = this.groundAt ? this.groundAt(x, z) : 0;
    this.vy = 0; this.air = false; this.coyote = 0; this.jumpBuf = 0; this.landK = 0;
    this.crouched = false; this.crouchK = 0; this.noise = 0; this.noiseKick = 0;
    this.gait = 0; this.yawVel = 0; this.pitchVel = 0; this.accFwd = 0; this.lean = 0;
    this.vel.set(0, 0, 0);
    this.yaw = this.tYaw = yaw; this.pitch = this.tPitch = 0;
    this.trauma = 0;
    this.stamina = this.staminaMax;
    this.exhausted = false;
    this.dashT = 0;
    this.carry = null; this.push.set(0, 0, 0); this.dodgeDir = null;
  }
  // Feet put down at height y (end of a hook swing, cutscenes).
  placeFeet(y) { this.y = this.gy = y; this.vy = 0; this.air = false; }

  setLook(yaw, pitch) { this.yaw = this.tYaw = yaw; this.pitch = this.tPitch = pitch; }
  dash(k = 1) { this.dashT = PLAYER.DASH_TIME * k; }
  // Short evasive burst along the current input direction (backwards when standing still).
  dodge(time) {
    const a = this.input.axis();
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw), rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    let x = fx * a.z + rx * a.x, z = fz * a.z + rz * a.x;
    if (x * x + z * z < 0.01) { x = -fx; z = -fz; }
    const l = Math.hypot(x, z);
    this.dodgeDir = new THREE.Vector3(x / l, 0, z / l);
    this.dashT = time;
    this.crouched = false;
  }
  knock(x, z) { this.push.x += x; this.push.z += z; }
  toggleFlash() { this.flashOn = !this.flashOn; this.flash.intensity = this.flashOn ? this.flashBase : 0; return this.flashOn; }
  // Space: jump (from the ground, or a moment after leaving it). Crouched, Space stands you up instead.
  jump() {
    if (!this.enabled || this.lockMove || this.carry) return false;
    if (this.crouched) { this.crouched = false; return false; }
    this.jumpBuf = 0.15;
    return true;
  }
  // Ctrl: crouch / stand (toggle).
  toggleCrouch() {
    if (!this.enabled || this.carry) return this.crouched;
    this.crouched = !this.crouched;
    return this.crouched;
  }
  // Passive respiratory perk: bigger, faster-refilling stamina bar.
  addLungs() { this.staminaMax += 1.2; this.regenMul += 0.15; this.stamina = this.staminaMax; }
  get staminaK() { return this.stamina / this.staminaMax; }
  get eyeHeight() { return PLAYER.EYE + (PLAYER.CROUCH_EYE - PLAYER.EYE) * this.crouchK; }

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
    const a = this.enabled && !this.lockMove ? this.input.axis() : { x: 0, z: 0, run: false };
    // Stamina: sprinting drains, resting refills after a short delay; empty bar = exhausted until 30 %.
    const moving = a.x !== 0 || a.z !== 0;
    if (this.crouched && a.run && moving) this.crouched = false;   // sprinting stands you up
    let canRun = a.run && moving && !this.exhausted && !this.crouched;
    if (this.dashT > 0) this.dashT -= dt;
    if (canRun && this.dashT <= 0) {
      this.stamina = Math.max(0, this.stamina - dt * this.drainMul);
      this.sinceRun = 0;
      if (this.stamina <= 0) { this.exhausted = true; canRun = false; this.audio.pant?.(true); }
    } else {
      this.sinceRun += dt;
      if (this.sinceRun > PLAYER.STAMINA_DELAY) this.stamina = Math.min(this.staminaMax, this.stamina + PLAYER.STAMINA_REGEN * this.regenMul * dt);
      if (this.exhausted && this.stamina > this.staminaMax * 0.3) this.exhausted = false;
    }
    this.isRunning = canRun || this.dashT > 0;
    this.crouchK += ((this.crouched ? 1 : 0) - this.crouchK) * Math.min(1, dt * 9);
    const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const wish = fwd.multiplyScalar(a.z).add(right.multiplyScalar(a.x));
    if (wish.lengthSq() > 1) wish.normalize();
    // Sprint works in every direction (slightly slower backwards) so the player can look back while fleeing.
    const walk = PLAYER.WALK * (1 + (PLAYER.CROUCH_SPEED - 1) * this.crouchK);
    const max = this.dashT > 0 ? PLAYER.DASH_SPEED : canRun ? PLAYER.RUN * (a.z < 0 ? PLAYER.BACK_RUN : 1) : walk;
    const target = this.dodgeDir && this.dashT > 0 ? this.dodgeDir.clone().multiplyScalar(PLAYER.DASH_SPEED * 1.25) : wish.multiplyScalar(max);
    if (this.dashT <= 0) this.dodgeDir = null;
    const k = 1 - Math.exp(-PLAYER.ACCEL * (this.dodgeDir ? 2.5 : 1) * (this.air ? PLAYER.AIR_CONTROL : 1) * dt);
    if (this.carry) {
      // Hook pull: the grapple drives the feet along its path; no walking, no collisions.
      this.vel.set(0, 0, 0); this.push.set(0, 0, 0);
      this.pos.x = this.carry.x; this.pos.z = this.carry.z;
    } else {
      this.vel.x += (target.x - this.vel.x) * k;
      this.vel.z += (target.z - this.vel.z) * k;
      const kp = Math.exp(-7 * dt);
      this.push.multiplyScalar(kp);
      const vx = this.vel.x + this.push.x, vz = this.vel.z + this.push.z;
      // Sub-stepped move + collide (prevents tunnelling through thin walls when sprinting).
      const steps = Math.ceil((Math.hypot(vx, vz) * dt) / 0.15) || 1;
      for (let i = 0; i < steps; i++) {
        this.pos.x += (vx * dt) / steps;
        this.pos.z += (vz * dt) / steps;
        this._collide(colliders);
      }
    }
    // ---------- Vertical: gravity, jumps, ledges, landing on low obstacles ----------
    this.jumpBuf = Math.max(0, this.jumpBuf - dt);
    this.noiseKick = Math.max(0, this.noiseKick - dt * 1.3);
    if (this.carry) { this.y = this.carry.y; this.vy = 0; this.air = false; this.jumpBuf = 0; }
    else {
      const floor = this._support(colliders);
      if (!this.air) {
        if (floor < this.y - STEP) { this.air = true; this.vy = 0; this.coyote = 0.12; }  // walked off an edge
        else this.y = floor;
      } else this.coyote = Math.max(0, this.coyote - dt);
      if (this.jumpBuf > 0 && (!this.air || this.coyote > 0)) {
        this.jumpBuf = 0; this.coyote = 0;
        this.air = true; this.vy = PLAYER.JUMP_V;
        this.noiseKick = Math.max(this.noiseKick, 0.45);
        this.audio.jump?.();
      }
      if (this.air) {
        this.vy -= PLAYER.GRAVITY * dt;
        this.y += this.vy * dt;
        if (this.y <= floor && this.vy <= 0) {
          const impact = -this.vy;
          this.y = floor; this.vy = 0; this.air = false;
          if (impact > 2) {
            this.landK = Math.min(1, impact / 8);
            this.noiseKick = Math.max(this.noiseKick, clamp(impact / 7, 0.35, 1) * (this.crouched ? 0.5 : 1));
            const surf = this.surfaceAt ? this.surfaceAt(this.pos.x, this.pos.z) : 'tile';
            this.audio.step(true, surf, 0, 4 + impact, this.crouched ? 0.45 : 1);
            if (impact > 6) this.addTrauma(0.12);
          }
        }
      }
    }
    // ---------- Gait: phase advances with distance; one footfall every PI ----------
    const sp = this.speed;
    const run = this.isRunning && sp > PLAYER.WALK + 0.2;
    const moving2 = sp > 0.35 && !this.air;
    const stride = this.dashT > 0 ? 1.9 : run ? 1.55 : this.crouched ? 0.72 : 1.05;
    if (moving2) {
      const before = Math.floor(this.gait / Math.PI);
      this.gait += (sp * dt / stride) * Math.PI;
      if (Math.floor(this.gait / Math.PI) !== before) {
        this.foot ^= 1;
        const surf = this.surfaceAt ? this.surfaceAt(this.pos.x, this.pos.z) : 'tile';
        this.audio.step(run, surf, this.foot ? 0.22 : -0.22, sp, this.crouched ? 0.28 : 1);
      }
      this.idleT = 0;
    } else {
      // Settle the phase on the nearest double-support pose (feet together).
      this.gait += (Math.round(this.gait / Math.PI) * Math.PI - this.gait) * Math.min(1, dt * 5);
      this.idleT += dt;
    }
    // How conspicuous you are: crouched and still almost nothing, a sprint (or a landing) the most.
    const still = sp < 0.35;
    const base = this.air ? 0.55 : this.crouched ? (still ? 0.03 : 0.16) : still ? 0.28 : run ? 1 : 0.58;
    this.noise = Math.max(base, this.noiseKick);
    const amp = moving2 ? Math.min(1, sp / PLAYER.WALK) * (1 - 0.45 * this.crouchK) : 0;
    this.vmAmp += (amp - this.vmAmp) * Math.min(1, dt * 8);
    const ampY = (run ? 0.062 : 0.034) * amp, ampX = (run ? 0.03 : 0.022) * amp;
    const g = this.gait;
    const bobY = ampY * (0.5 - 0.5 * Math.cos(2 * (g - 0.18))) - ampY * 0.5;   // dip at heel strike, rise mid-stance
    const swayX = ampX * Math.sin(g);                                            // weight shifts onto the stance foot
    const roll = (run ? 0.012 : 0.008) * amp * Math.sin(g);
    const nod = (run ? 0.012 : 0.006) * amp * Math.cos(2 * (g - 0.1));
    // Body dynamics: strafe lean + forward-acceleration pitch.
    const fwdNow = this.vel.x * -Math.sin(this.yaw) + this.vel.z * -Math.cos(this.yaw);
    const sideNow = this.vel.x * Math.cos(this.yaw) + this.vel.z * -Math.sin(this.yaw);
    if (dt > 0) {
      this.accFwd += ((fwdNow - this.fwdSpeed) / dt - this.accFwd) * Math.min(1, dt * 6);
      this.fwdSpeed = fwdNow;
      this.lean += (-sideNow * 0.0055 - this.lean) * Math.min(1, dt * 6);
    }
    const accPitch = clamp(-this.accFwd * 0.0032, -0.045, 0.045);
    // Idle breathing (deeper and faster when exhausted).
    const fatigue = 1 - this.staminaK;
    const br = this.shakeT * (1.5 + fatigue * 1.4);
    const breathY = Math.sin(br) * 0.006 * (1 + fatigue * 2.5) * (moving2 ? 0.4 : 1);
    const breathP = Math.sin(br + 0.7) * 0.0022 * (1 + fatigue * 3);
    if (this.isRunning || fatigue > 0.45) {
      this.breathT -= dt;
      if (this.breathT <= 0) { this.breathT = clamp(1.9 - fatigue * 1.2 - (run ? 0.3 : 0), 0.55, 2.2); this.audio.breath?.(clamp(fatigue * 0.8 + (run ? 0.35 : 0), 0.15, 1)); }
    }
    // Camera base: follows the feet; on the ground it eases over stair steps and curbs (step up: dip then recover).
    if (this.carry) this.gy = this.carry.y;
    else if (this.air) this.gy = this.y;
    else this.gy += (this.y - this.gy) * Math.min(1, dt * (Math.abs(this.y - this.gy) > 1.5 ? 4 : 11));
    this.landK = Math.max(0, this.landK - dt * 3.2);
    const landDip = Math.sin(Math.min(1, this.landK) * Math.PI) * 0.16 * Math.min(1, this.landK * 2);
    // ---------- Camera ----------
    this.shakeT += dt;
    this.trauma = Math.max(0, this.trauma - dt * 0.9);
    const sh = this.trauma * this.trauma * this.shakeScale;
    const k6 = this.shakeScale > 0 ? 1 : 0.35; // "reduce motion" keeps a little natural motion
    const cam = this.camera;
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw); // camera right (world) for lateral sway
    cam.position.set(
      this.pos.x + rx * swayX * k6 + Math.sin(this.shakeT * 37) * sh * 0.08,
      this.gy + this.eyeHeight - landDip + (bobY + breathY) * k6 + Math.sin(this.shakeT * 43) * sh * 0.08,
      this.pos.z + rz * swayX * k6,
    );
    cam.rotation.set(
      this.pitch + (nod + accPitch + breathP) * k6 + Math.sin(this.shakeT * 29) * sh * 0.03,
      this.yaw + Math.sin(this.shakeT * 31) * sh * 0.03,
      (roll + this.lean) * k6 + Math.sin(this.shakeT * 23) * sh * 0.04,
      'YXZ',
    );
    const fov = this.dashT > 0 ? PLAYER.FOV_RUN + 7 : run ? PLAYER.FOV_RUN : PLAYER.FOV;
    cam.fov += (fov - cam.fov) * Math.min(1, dt * 5);
    cam.updateProjectionMatrix();
    // ---------- Flashlight: hand lags behind fast turns and swings with the stride ----------
    if (dt > 0) {
      const yv = (this.yaw - (this._lastYaw ?? this.yaw)) / dt, pv = (this.pitch - (this._lastPitch ?? this.pitch)) / dt;
      this.yawVel += (yv - this.yawVel) * Math.min(1, dt * 10);
      this.pitchVel += (pv - this.pitchVel) * Math.min(1, dt * 10);
    }
    this._lastYaw = this.yaw; this._lastPitch = this.pitch;
    const lagX = clamp(this.yawVel * 0.05, -0.28, 0.28), lagY = clamp(-this.pitchVel * 0.05, -0.2, 0.2);
    const handX = Math.sin(g) * 0.025 * amp, handY = Math.abs(Math.cos(g)) * 0.02 * amp;
    this.flash.position.set(0.15 + handX * 0.4, -0.12 - handY * 0.4, 0);
    this.flash.target.position.set(lagX + handX, -0.15 + lagY - handY + breathP * 2, -1);
  }

  // Highest surface under the feet: the floor (stairs, curbs, upper floor) or the top of a low obstacle
  // within stepping reach (jumped onto, or stepped off onto another one).
  _support(colliders) {
    const p = this.pos, r = PLAYER.RADIUS * 0.6, reach = this.y + STEP;
    let g = this.groundAt ? this.groundAt(p.x, p.z) : 0;
    for (const c of colliders) {
      if (c.top === undefined || c.top <= g || c.top > reach) continue;
      if (p.x > c.minX - r && p.x < c.maxX + r && p.z > c.minZ - r && p.z < c.maxZ + r) g = c.top;
    }
    return g;
  }

  // Circle vs AABB. A low obstacle stops blocking once the feet are (almost) level with its top, so you
  // can jump over or onto it.
  _collide(colliders) {
    const r = PLAYER.RADIUS, p = this.pos, feet = this.y + STEP;
    for (const c of colliders) {
      if (c.top !== undefined && feet >= c.top) continue;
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
