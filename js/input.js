// Input: WASD movement (physical key codes => works on Arabic keyboard layouts), Shift to run, Space to
// jump, Ctrl to crouch (a toggle: tap it once to crouch, again to stand, so it is never held together
// with a movement key - Ctrl+W would close the browser tab), F phone, M mute, Q flashlight, X X-ray.
// Mouse: left button = interaction / knife, right button = grappling hook; pointer-lock look.
// Arrow keys are intentionally ignored.
const MOVE = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight']);
const GAME = new Set(['Space', 'ControlLeft', 'ControlRight', 'KeyQ', 'KeyX', 'KeyF', 'KeyM']);
const typing = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '') || e.target?.isContentEditable;

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.lookX = 0; this.lookY = 0;
    this.sensitivity = 1;
    this.locked = false;
    this.handlers = { click: [], rclick: [], key: [], lock: [] };
    window.addEventListener('keydown', (e) => {
      if (typing(e)) return;
      if (MOVE.has(e.code)) { this.keys.add(e.code); e.preventDefault(); }
      // Space must never scroll the page or re-press a focused menu button; Ctrl+S / Ctrl+D / Ctrl+A
      // (Ctrl still down while a movement key is pressed) must not open browser dialogs mid-game.
      if (GAME.has(e.code) || (e.ctrlKey && MOVE.has(e.code))) e.preventDefault();
      if (!e.repeat) this.handlers.key.forEach((h) => h(e.code, e));
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (e.code === 'Space' && !typing(e)) e.preventDefault();
    });
    window.addEventListener('blur', () => this.keys.clear());
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.lookX += e.movementX; this.lookY += e.movementY;
    });
    canvas.addEventListener('mousedown', (e) => {
      if (e.button === 0) this.handlers.click.forEach((h) => h(e));        // left: interact / knife
      else if (e.button === 2) this.handlers.rclick.forEach((h) => h(e));  // right: grappling hook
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
