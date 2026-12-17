// CCTV: Professor Youssef guides the player from the security room.
//  * CameraRig - the pan/tilt security cameras of one section (or of the final hall), drawn as three
//    InstancedMeshes (housing, lens glass, tally LED) however many there are. Each camera watches a
//    zone; the one that sees the player tracks his head and blinks its tally while the teacher talks,
//    the others sweep slowly. When he points something out, he turns one camera toward it (focus) and
//    its night-vision picture goes on the feed (viewFrom). The wall brackets are baked into the
//    section's static architecture.
//  * Feed - the live picture-in-picture of the security room: a second Teacher rig at his desk with his
//    lantern raised, a gooseneck microphone and a wall of monitors behind him. It is rendered into a
//    corner of the main canvas through a scissor viewport (no second WebGL context); the DOM frame over
//    it adds the CRT look (scanlines, grain, REC, timecode).
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Teacher } from './teacher.js';
import { UNIT, V, bake, taperTube } from './geo.js';
import * as M from './materials.js';
import { toAr } from './util.js';

const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _p = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1), _c = new THREE.Color();

// ---------- Shared camera parts (built once; sections never dispose them) ----------
let PARTS = null;
function parts() {
  if (PARTS) return PARTS;
  const paint = M.paint(0xd9dbd5, 0.42, 0.12);
  const g = new THREE.Group();
  const add = (geo, x, y, z, sx, sy, sz, rx = 0) => { const o = new THREE.Mesh(geo, paint); o.position.set(x, y, z); o.scale.set(sx, sy, sz); o.rotation.x = rx; g.add(o); };
  add(UNIT.box, 0, 0, 0.05, 0.13, 0.115, 0.3);                     // housing (local +z = view direction)
  add(UNIT.cyl, 0, 0, 0.205, 0.064, 0.025, 0.064, Math.PI / 2);    // front bezel
  add(UNIT.box, 0, 0.074, 0.08, 0.165, 0.01, 0.38);                // sun shield
  add(UNIT.cyl, 0, 0.1, 0, 0.022, 0.05, 0.022);                    // swivel neck up to the knuckle
  add(UNIT.box, 0, -0.01, -0.115, 0.08, 0.05, 0.04);               // rear cable boot
  const housing = bake(g).children[0].geometry;
  PARTS = {
    paint, housing,
    lens: new THREE.CylinderGeometry(0.046, 0.05, 0.03, 24).rotateX(Math.PI / 2).translate(0, 0, 0.222),
    led: new THREE.SphereGeometry(0.011, 10, 8).translate(0.048, 0.044, 0.2),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x040507, roughness: 0.04, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 2 }),
    tally: new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
  };
  return PARTS;
}

// mounts: [{ x, y, z, yaw, nx, nz, zone: { x0, x1, z0, z1, y0? } }]
//   (x, y, z) = tilt axis of the head, yaw = resting view direction, (nx, nz) = wall normal (into the room).
export class CameraRig {
  constructor(parent, arch, mounts) {
    const P = parts(), n = mounts.length;
    this.cams = mounts.map((m, i) => ({ ...m, pan: 0, tilt: 0.42, ph: i * 1.7 }));
    const mk = (geo, mat) => {
      const im = new THREE.InstancedMesh(geo, mat, n);
      im.userData.sharedGeo = true;
      im.castShadow = false; im.receiveShadow = false;
      parent.add(im);
      return im;
    };
    this.housing = mk(P.housing, P.paint);
    this.lens = mk(P.lens, P.glass);
    this.led = mk(P.led, P.tally);
    for (let i = 0; i < n; i++) this.led.setColorAt(i, _c.setRGB(0.4, 0.02, 0.02));
    // Wall brackets: plate, arm out to the knuckle above the head (static => baked with the section).
    for (const m of mounts) {
      const ax = Math.abs(m.nx) > 0.5;
      const plate = new THREE.Mesh(UNIT.box, P.paint);
      plate.scale.set(ax ? 0.025 : 0.16, 0.22, ax ? 0.16 : 0.025);
      plate.position.set(m.x - m.nx * 0.36, m.y + 0.13, m.z - m.nz * 0.36);
      const arm = new THREE.Mesh(UNIT.box, P.paint);
      arm.scale.set(ax ? 0.36 : 0.04, 0.04, ax ? 0.04 : 0.36);
      arm.position.set(m.x - m.nx * 0.18, m.y + 0.13, m.z - m.nz * 0.18);
      const knuckle = new THREE.Mesh(UNIT.sphere, P.paint);
      knuckle.scale.setScalar(0.035);
      knuckle.position.set(m.x, m.y + 0.13, m.z);
      for (const o of [plate, arm, knuckle]) { o.castShadow = false; arch.add(o); }
    }
    this.active = -1;
    this.turnSpeed = 0;
    this.focusI = -1;          // camera turned toward a point of interest (a hint), or -1
    this.focusP = new THREE.Vector3();
    this._write(0, false);
    for (const im of [this.housing, this.lens, this.led]) im.computeBoundingSphere();
  }

  // The camera whose zone holds the player, else the nearest one.
  pick(p) {
    let best = -1, bd = Infinity;
    this.cams.forEach((c, i) => {
      const z = c.zone;
      const inside = z && p.x >= z.x0 && p.x <= z.x1 && p.z >= z.z0 && p.z <= z.z1 && (z.y0 === undefined || p.y >= z.y0);
      const d = Math.hypot(p.x - c.x, p.z - c.z) - (inside ? 1000 : 0);
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  }
  get activeCam() { return this.cams[this.active] || null; }
  // Turn camera i toward target (world) until focus(-1).
  focus(i, target) {
    this.focusI = i >= 0 && i < this.cams.length ? i : -1;
    if (target) this.focusP.copy(target);
  }
  // Put `cam` (a PerspectiveCamera) in camera i's lens, looking where the head looks.
  viewFrom(i, cam) {
    const c = this.cams[i]; if (!c) return;
    _e.set(c.tilt, c.yaw + c.pan, 0, 'YXZ');
    _q.setFromEuler(_e);
    const dir = _p.set(0, 0, 1).applyQuaternion(_q);
    cam.position.set(c.x + dir.x * 0.24, c.y + dir.y * 0.24, c.z + dir.z * 0.24);
    cam.lookAt(c.x + dir.x * 10, c.y + dir.y * 10, c.z + dir.z * 10);
    cam.updateMatrixWorld();
  }

  update(dt, t, p, talking) {
    const a = this.pick(p);
    this.switched = a !== this.active;
    this.active = a;
    let turn = 0;
    this.cams.forEach((c, i) => {
      let panT, tiltT, k;
      if (i === this.focusI) {
        const f = this.focusP, dx = f.x - c.x, dy = f.y - c.y, dz = f.z - c.z;
        panT = clamp(wrap(Math.atan2(dx, dz) - c.yaw), -1.6, 1.6);
        tiltT = clamp(Math.atan2(-dy, Math.hypot(dx, dz)), -0.4, 1.2);
        k = 2.6;
      } else if (i === a) {
        const dx = p.x - c.x, dy = p.y + 1.55 - c.y, dz = p.z - c.z;
        panT = clamp(wrap(Math.atan2(dx, dz) - c.yaw), -1.5, 1.5);
        tiltT = clamp(Math.atan2(-dy, Math.hypot(dx, dz)), -0.3, 1.1);
        k = 4;
      } else {
        c.ph += dt * 0.32;
        panT = Math.sin(c.ph) * 0.65; tiltT = 0.45; k = 1.2;
      }
      const np = damp(c.pan, panT, k, dt), nt = damp(c.tilt, tiltT, k, dt);
      if (i === a && dt > 0) turn = Math.abs(np - c.pan) / dt;
      c.pan = np; c.tilt = nt;
    });
    this.turnSpeed = turn;
    this._write(t, talking);
  }

  _write(t, talking) {
    this.cams.forEach((c, i) => {
      _e.set(c.tilt, c.yaw + c.pan, 0, 'YXZ');
      _m.compose(_p.set(c.x, c.y, c.z), _q.setFromEuler(_e), _one);
      this.housing.setMatrixAt(i, _m); this.lens.setMatrixAt(i, _m); this.led.setMatrixAt(i, _m);
      let r;
      if (i === this.focusI) r = Math.sin(t * 22) > 0 ? 8 : 0.8;                         // pointed out: fast blink
      else if (i === this.active) r = talking ? (Math.sin(t * 16) > -0.2 ? 7 : 0.6) : 3.2;   // live: rapid blink
      else r = Math.sin(t * 2 + i * 1.3) > 0.96 ? 2.4 : 0.32;                          // standby: slow wink
      this.led.setColorAt(i, _c.setRGB(r, r * 0.04, r * 0.03));
    });
    for (const im of [this.housing, this.lens, this.led]) im.instanceMatrix.needsUpdate = true;
    this.led.instanceColor.needsUpdate = true;
  }

  dispose() { for (const im of [this.housing, this.lens, this.led]) { im.removeFromParent(); im.dispose(); } }
}

// ---------- The security room feed ----------
export class Feed {
  constructor(renderer) {
    const s = this.scene = new THREE.Scene();
    s.background = new THREE.Color(0x030405);
    const pm = new THREE.PMREMGenerator(renderer);
    this.env = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    pm.dispose();
    s.environment = this.env;
    s.environmentIntensity = 0.16;
    this.camera = new THREE.PerspectiveCamera(31, 300 / 176, 0.05, 12);
    this.base = V(0.34, 1.6, 1.32);
    this.look = V(0, 1.47, 0);
    // Lights: his raised lantern (warm, driven by the rig), the monitor wall (cool rim), a dim fill.
    this.lanternLight = new THREE.PointLight(0xffa25a, 0, 5, 2);
    s.add(this.lanternLight);
    const rim = new THREE.SpotLight(0x7fc2ff, 14, 7, 0.85, 0.7, 1.6);
    rim.position.set(-0.4, 1.8, -1.0); rim.target.position.set(0.1, 1.45, 0.1);
    s.add(rim, rim.target);
    const fill = new THREE.PointLight(0x9ab6ff, 1.3, 6, 2);
    fill.position.set(0.9, 1.9, 1.4);
    s.add(fill, new THREE.HemisphereLight(0x6c7c8c, 0x140e0a, 0.22));
    this._buildRoom();
    this.teacher = new Teacher(s, this.lanternLight);
    this.teacher.show(true);
    this.teacher.place(0, 0, 0, 0);
    this.teacher.hold = 'lantern';
    this.active = false;
    this.talkT = 0; this.redrawT = 0;
    this.label = 'كاميرا ٠١';
  }

  _buildRoom() {
    const s = this.scene, add = (g, m, x, y, z, sx = 1, sy = 1, sz = 1) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.scale.set(sx, sy, sz); s.add(o); return o; };
    const wall = M.paint(0x1a1d1f, 0.85, 0.05);
    add(new THREE.PlaneGeometry(4, 3), wall, 0, 1.5, -1.3);
    add(new THREE.PlaneGeometry(3, 3), wall, -1.5, 1.5, 0).rotation.y = Math.PI / 2;
    // Monitor wall: a 3 x 2 bank of CRTs showing the gallery cameras (canvas, redrawn while live).
    this.mon = document.createElement('canvas');
    this.mon.width = 512; this.mon.height = 256;
    this.ctx = this.mon.getContext('2d');
    this.monTex = new THREE.CanvasTexture(this.mon);
    this.monTex.colorSpace = THREE.SRGBColorSpace;
    add(new THREE.PlaneGeometry(2.1, 1.05), new THREE.MeshBasicMaterial({ map: this.monTex, color: new THREE.Color(1.35, 1.35, 1.35) }), -0.05, 1.62, -1.2);
    add(UNIT.box, M.paint(0x0c0d0e, 0.5, 0.4), -0.05, 1.62, -1.27, 2.2, 1.15, 0.1);
    // Desk, keyboard, papers, mug, gooseneck microphone.
    const wood = M.wood(), dark = M.paint(0x141618, 0.55, 0.3), paper = M.paint(0xe8e4da, 0.92, 0);
    add(UNIT.box, wood, 0, 0.78, 0.42, 1.8, 0.05, 0.62);
    add(UNIT.box, wood, 0, 0.39, 0.72, 1.8, 0.74, 0.04);
    add(UNIT.box, dark, 0.14, 0.815, 0.52, 0.44, 0.02, 0.15);
    add(UNIT.box, paper, -0.3, 0.807, 0.46, 0.21, 0.004, 0.3).rotation.y = 0.2;
    add(UNIT.box, paper, -0.36, 0.811, 0.5, 0.21, 0.004, 0.3).rotation.y = -0.15;
    add(UNIT.cyl, M.paint(0x7a1c1c, 0.4, 0), -0.6, 0.85, 0.5, 0.04, 0.09, 0.04);
    add(UNIT.cyl, dark, 0.2, 0.815, 0.34, 0.06, 0.02, 0.06);
    add(taperTube([V(0.2, 0.82, 0.34), V(0.2, 1.05, 0.3), V(0.14, 1.28, 0.24), V(0.07, 1.36, 0.19)], () => 0.008, { tubular: 24, radial: 8 }), dark, 0, 0, 0);
    add(UNIT.sphere, M.paint(0x0a0a0a, 0.95, 0), 0.06, 1.37, 0.18, 0.03, 0.03, 0.035);
  }

  setLabel(text) { this.label = text; }
  setAspect(a) { this.camera.aspect = a; this.camera.updateProjectionMatrix(); }
  show(on) { this.active = on; if (on) this.redrawT = 0; }
  say(dur, urgent = false) {
    this.teacher.say(dur * 0.85);
    this.talkT = Math.max(this.talkT, dur);
    if (Math.random() < (urgent ? 0.8 : 0.45)) this.teacher.gesture(urgent ? 'point' : 'explain', Math.min(3.2, dur));
  }

  update(dt, t) {
    if (!this.active) return;
    this.talkT = Math.max(0, this.talkT - dt);
    const c = this.camera;
    c.position.set(this.base.x + Math.sin(t * 0.21) * 0.03, this.base.y + Math.sin(t * 0.33) * 0.015, this.base.z);
    c.fov = damp(c.fov, this.talkT > 0 ? 27 : 31, 0.8, dt);
    c.updateProjectionMatrix();
    c.lookAt(this.look);
    this.teacher.lookAt(c.position);
    this.teacher.update(dt, t, null);
    this.redrawT -= dt;
    if (this.redrawT <= 0) { this.redrawT = 0.12; this._drawMonitors(t); }
  }

  // Six grainy camera views of the empty gallery (one of them now and then shows a dark shape moving).
  _drawMonitors(t) {
    const g = this.ctx, W = 512, H = 256, cw = W / 3, ch = H / 2;
    g.fillStyle = '#050606'; g.fillRect(0, 0, W, H);
    for (let k = 0; k < 6; k++) {
      const x0 = (k % 3) * cw + 5, y0 = Math.floor(k / 3) * ch + 5, w = cw - 10, h = ch - 10;
      const lum = 26 + ((k * 37) % 18) + Math.random() * 6;
      const grd = g.createLinearGradient(x0, y0, x0, y0 + h);
      grd.addColorStop(0, `rgb(${lum * 0.55},${lum * 0.75},${lum * 0.68})`);
      grd.addColorStop(1, `rgb(${lum * 0.2},${lum * 0.3},${lum * 0.28})`);
      g.fillStyle = grd; g.fillRect(x0, y0, w, h);
      // Corridor in perspective: floor/ceiling lines to a vanishing point, door rectangle.
      const vx = x0 + w * (0.4 + 0.2 * ((k * 0.37) % 1)), vy = y0 + h * 0.45;
      g.strokeStyle = 'rgba(190,230,210,0.35)'; g.lineWidth = 1;
      g.beginPath();
      for (const [cx, cy] of [[x0, y0], [x0 + w, y0], [x0, y0 + h], [x0 + w, y0 + h]]) { g.moveTo(cx, cy); g.lineTo(vx + (cx - vx) * 0.18, vy + (cy - vy) * 0.18); }
      g.rect(vx - w * 0.09, vy - h * 0.09, w * 0.18, h * 0.18);
      g.stroke();
      if (k === 4 && Math.sin(t * 0.7) > 0.55) { // something crossing the far end
        g.fillStyle = 'rgba(0,0,0,0.75)';
        g.beginPath(); g.ellipse(vx + Math.sin(t * 1.9) * w * 0.12, vy + h * 0.06, w * 0.08, h * 0.045, 0, 0, Math.PI * 2); g.fill();
      }
      for (let n = 0; n < 14; n++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.12})`; g.fillRect(x0, y0 + Math.random() * h, w, 1); }
      g.fillStyle = 'rgba(210,255,230,0.85)'; g.font = 'bold 11px Cairo, Tahoma, sans-serif';
      g.fillText(k === 0 ? this.label : `كاميرا ${toAr(String(k + 1).padStart(2, '0'))}`, x0 + 5, y0 + 13);
      if (Math.sin(t * 3 + k) > 0) { g.fillStyle = '#ff3b30'; g.beginPath(); g.arc(x0 + w - 10, y0 + 9, 3.5, 0, Math.PI * 2); g.fill(); }
    }
    this.monTex.needsUpdate = true;
  }
}
