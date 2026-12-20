// Phones and tablets: a virtual joystick (left thumb), drag-to-look (right side of the screen), and touch
// buttons for both hands, jump, crouch, run, torch, X-ray, phone and pause. Multi-touch: every finger is
// tracked by its pointerId, so you can walk, look and press a button at the same time. The buttons feed
// the same Input handlers as the keyboard and mouse, so the game logic is identical on every device.
// Landscape only (a "rotate your phone" card in portrait); safe-area insets keep the controls off notches.
export const isTouchDevice = () => /[?&]touch\b/.test(location.search)
  || (typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches && 'ontouchstart' in window);

const BTN = [
  // id, label, action, slot class
  ['t-left', '🖐', 'click', 'b-main'],       // left hand: interact / dissect / knife
  ['t-right', '🪝', 'rclick', 'b-hook'],     // right hand: hook / levers
  ['t-jump', '⤒', 'Space', 'b-jump'],
  ['t-crouch', '⤓', 'ControlLeft', 'b-crouch'],
  ['t-run', '🏃', 'run', 'b-run'],
  ['t-torch', '🔦', 'KeyQ', 'b-small'],
  ['t-xray', '🩻', 'KeyX', 'b-small'],
  ['t-phone', '📱', 'KeyF', 'b-small'],
  ['t-pause', '⏸', 'pause', 'b-small'],
];

export class TouchControls {
  constructor(input, root = document.body) {
    this.input = input;
    this.stick = { id: null, x0: 0, y0: 0, x: 0, y: 0 };
    this.look = { id: null, x: 0, y: 0 };
    this.run = false;
    this.lookGain = 1.9;
    const el = this.el = document.createElement('div');
    el.id = 'touch-ui';
    el.innerHTML = `<div id="t-stick-zone"><div id="t-stick"><div id="t-knob"></div></div></div>
      <div id="t-look-zone"></div>
      <div id="t-btns">${BTN.map(([id, label, , cls]) => `<button id="${id}" class="t-btn ${cls}" aria-label="${id}">${label}</button>`).join('')}</div>
      <div id="t-rotate"><div>↻</div><b>أدر الجهاز أفقياً</b><span>اللعبة مصممة للوضع الأفقي</span></div>`;
    root.appendChild(el);
    document.documentElement.classList.add('touch');
    this.knob = el.querySelector('#t-knob');
    this.stickEl = el.querySelector('#t-stick');
    this._bindStick(el.querySelector('#t-stick-zone'));
    this._bindLook(el.querySelector('#t-look-zone'));
    for (const [id, , act] of BTN) this._bindBtn(el.querySelector('#' + id), act);
    // No pointer lock on touch: "locked" simply means the game has the controls (fired async, like the
    // real pointerlockchange, so a panel that opens right after unlock() is already marked as the modal).
    input.lock = () => { if (input.locked) return; input.locked = true; this.show(true); setTimeout(() => input.handlers.lock.forEach((h) => h(true)), 0); };
    input.unlock = () => { if (!input.locked) return; input.locked = false; this._release(); this.show(false); setTimeout(() => input.handlers.lock.forEach((h) => h(false)), 0); };
    const axis = input.axis.bind(input);
    input.axis = () => {
      const a = axis(), s = this.stick;
      if (s.id === null) return { ...a, run: a.run || this.run };
      const x = s.x, z = -s.y, m = Math.hypot(x, z);
      return { x: a.x || x, z: a.z || z, run: a.run || this.run || m > 0.92 };
    };
    this.show(false);
  }
  show(on) { this.el.classList.toggle('active', on); }
  _release() { this.stick.id = null; this.stick.x = this.stick.y = 0; this.look.id = null; this.knob.style.transform = ''; this.stickEl.classList.remove('on'); }

  _bindStick(zone) {
    const s = this.stick, R = 52;
    zone.addEventListener('pointerdown', (e) => {
      if (s.id !== null) return;
      s.id = e.pointerId; s.x0 = e.clientX; s.y0 = e.clientY; s.x = s.y = 0;
      try { zone.setPointerCapture?.(e.pointerId); } catch (err) { /* synthetic or lost pointer */ }
      const r = zone.getBoundingClientRect();
      this.stickEl.style.left = `${e.clientX - r.left}px`; this.stickEl.style.top = `${e.clientY - r.top}px`;
      this.stickEl.classList.add('on');
      e.preventDefault();
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== s.id) return;
      let dx = e.clientX - s.x0, dy = e.clientY - s.y0;
      const m = Math.hypot(dx, dy);
      if (m > R) { dx *= R / m; dy *= R / m; }
      s.x = dx / R; s.y = dy / R;
      if (Math.abs(s.x) < 0.12) s.x = 0;
      if (Math.abs(s.y) < 0.12) s.y = 0;
      this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
      e.preventDefault();
    });
    const up = (e) => { if (e.pointerId !== s.id) return; s.id = null; s.x = s.y = 0; this.knob.style.transform = ''; this.stickEl.classList.remove('on'); };
    zone.addEventListener('pointerup', up); zone.addEventListener('pointercancel', up);
  }
  _bindLook(zone) {
    const L = this.look;
    zone.addEventListener('pointerdown', (e) => {
      if (L.id !== null) return;
      L.id = e.pointerId; L.x = e.clientX; L.y = e.clientY; L.t = performance.now(); L.moved = 0;
      try { zone.setPointerCapture?.(e.pointerId); } catch (err) { /* synthetic or lost pointer */ }
      e.preventDefault();
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== L.id) return;
      const dx = e.clientX - L.x, dy = e.clientY - L.y;
      L.x = e.clientX; L.y = e.clientY; L.moved += Math.abs(dx) + Math.abs(dy);
      if (this.input.locked) { this.input.lookX += dx * this.lookGain; this.input.lookY += dy * this.lookGain; }
      e.preventDefault();
    });
    const up = (e) => {
      if (e.pointerId !== L.id) return;
      L.id = null;
      // A short tap on the view (no drag) = left click: skip a line, take what you aim at.
      if (L.moved < 10 && performance.now() - L.t < 280) this._fire('click');
    };
    zone.addEventListener('pointerup', up); zone.addEventListener('pointercancel', up);
  }
  _bindBtn(b, act) {
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      b.classList.add('down');
      if (act === 'run') { this.run = !this.run; b.classList.toggle('on', this.run); this._key('ShiftLeft'); return; }
      this._fire(act);
    });
    const up = () => b.classList.remove('down');
    b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('pointerleave', up);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  _fire(act) {
    const I = this.input;
    if (act === 'pause') { I.unlock(); return; }
    if (act === 'click' || act === 'rclick') { I.handlers[act].forEach((h) => h({ button: act === 'click' ? 0 : 2, preventDefault() {} })); return; }
    this._key(act);
  }
  _key(code) { this.input.handlers.key.forEach((h) => h(code, { code, repeat: false, preventDefault() {} })); }
}
