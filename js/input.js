// Input: WASD movement (physical key codes => works on Arabic keyboard layouts),
// Shift to run, F phone, M mute, left mouse button only for interaction, pointer-lock look.
// Arrow keys are intentionally ignored.
export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.lookX = 0; this.lookY = 0;
    this.sensitivity = 1;
    this.locked = false;
    this.handlers = { click: [], key: [], lock: [] };
    const MOVE = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight']);
    window.addEventListener('keydown', (e) => {
      if (MOVE.has(e.code)) { this.keys.add(e.code); e.preventDefault(); }
      if (!e.repeat) this.handlers.key.forEach((h) => h(e.code, e));
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.lookX += e.movementX; this.lookY += e.movementY;
    });
    canvas.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return; // left button only
      this.handlers.click.forEach((h) => h(e));
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockerror', () => { this.locked = false; this.handlers.lock.forEach((h) => h(false)); });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (!this.locked) this.keys.clear();
      this.handlers.lock.forEach((h) => h(this.locked));
    });
  }
  on(type, fn) { this.handlers[type].push(fn); }
  lock() {
    try { const p = this.canvas.requestPointerLock({ unadjustedMovement: true }); if (p?.catch) p.catch(() => this.canvas.requestPointerLock()?.catch?.(() => {})); }
    catch (e) { /* not available */ }
  }
  unlock() { if (document.pointerLockElement) document.exitPointerLock(); }
  consumeLook() { const x = this.lookX, y = this.lookY; this.lookX = this.lookY = 0; return [x, y]; }
  axis() {
    const k = this.keys;
    return {
      x: (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0),
      z: (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0),
      run: k.has('ShiftLeft') || k.has('ShiftRight'),
    };
  }
}
