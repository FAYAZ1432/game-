// Fully procedural audio (Web Audio API): no sound files.
// Graph: sources -> bus (sfx / amb / ui) -> master -> compressor -> destination.
//        sfx -> reverb send -> convolver (generated impulse: 'hall' gallery / 'street' facades) -> master.
// Spaces cross-fade the reverb and the ambience beds (gallery drone <-> night street: wind gusts,
// city rumble, sodium-lamp hum, crickets, distant passing cars). Footsteps follow the surface.

// Footstep timbres per surface: body (heel thump cutoff), click band, ring (hard floors), grit bursts.
const STEP = {
  tile:    { body: 380, click: 2600, q: 2.2, gain: 0.16, dur: 0.05, grit: 0, ring: 1850 },
  stone:   { body: 330, click: 1750, q: 1.6, gain: 0.15, dur: 0.06, grit: 1, ring: 0 },
  paver:   { body: 300, click: 1300, q: 1.0, gain: 0.13, dur: 0.07, grit: 3, ring: 0 },
  asphalt: { body: 260, click: 900,  q: 0.8, gain: 0.11, dur: 0.08, grit: 4, ring: 0 },
  carpet:  { body: 240, click: 700,  q: 0.6, gain: 0.05, dur: 0.09, grit: 0, ring: 0 },
};

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export class Audio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.volume = 0.8;
    this.loops = {};
  }

  // Must be called from a user gesture (autoplay policy).
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -14; this.comp.ratio.value = 4;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    // Master low-pass: wide open normally, closes for slow-motion / stunned moments.
    this.duck = ctx.createBiquadFilter(); this.duck.type = 'lowpass'; this.duck.frequency.value = 20000; this.duck.Q.value = 0.5;
    this.master.connect(this.duck).connect(this.comp).connect(ctx.destination);
    this.sfx = this._bus(1.0);
    this.amb = this._bus(0.55);
    this.ui = this._bus(0.6);
    this.space = 'hall';
    // Shared white-noise buffer (2 s).
    const len = ctx.sampleRate * 2;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // Distortion curve for the monster roar.
    this.curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = i / 512 - 1; this.curve[i] = Math.tanh(x * 4); }
    document.addEventListener('visibilitychange', () => { if (!document.hidden && this.ctx.state === 'suspended') this.ctx.resume(); });
    this._buildReverb();
    this.startAmbience();
    if (this.pendingSpace) this.setSpace(this.pendingSpace, true);
  }

  // ----- Space: reverb impulse responses generated from decaying, progressively darker noise -----
  _impulse(dur, decayPow, early) {
    const ctx = this.ctx, rate = ctx.sampleRate, len = Math.floor(rate * dur);
    const buf = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        lp += (Math.random() * 2 - 1 - lp) * (0.18 + 0.7 * (1 - t)); // air absorption: tail gets darker
        d[i] = lp * Math.pow(1 - t, decayPow);
      }
      // Discrete early reflections (street: facades on both sides, slightly different per ear).
      if (early) for (let k = 0; k < 7; k++) {
        const i = Math.floor(rate * (early + k * 0.019 + Math.random() * 0.008 + ch * 0.003));
        if (i < len) d[i] += (Math.random() < 0.5 ? -1 : 1) * (0.55 - k * 0.06);
      }
    }
    const conv = ctx.createConvolver(); conv.buffer = buf;
    const wet = ctx.createGain(); wet.gain.value = 0;
    conv.connect(wet).connect(this.master);
    return { conv, wet, on: false };
  }
  _buildReverb() {
    this.verbSend = this.ctx.createGain(); this.verbSend.gain.value = 0.32;
    this.sfx.connect(this.verbSend);
    this.verbs = { hall: this._impulse(2.6, 2.4, 0), street: this._impulse(1.0, 3.2, 0.022) };
    this.verbLevel = { hall: 0.9, street: 0.6 };
    this._routeVerb('hall', true);
  }
  _routeVerb(name, instant = false) {
    for (const [k, v] of Object.entries(this.verbs)) {
      const active = k === name;
      if (active && !v.on) { this.verbSend.connect(v.conv); v.on = true; }
      v.wet.gain.setTargetAtTime(active ? this.verbLevel[k] : 0, this.t, instant ? 0.01 : 0.45);
      // Disconnect the silent convolver once faded (saves audio-thread CPU).
      if (!active && v.on) setTimeout(() => { if (this.space !== k && v.on) { try { this.verbSend.disconnect(v.conv); } catch (e) { /* already */ } v.on = false; } }, 2500);
    }
  }
  // 'hall' = inside the gallery, 'street' = outdoors at night.
  setSpace(name, force = false) {
    if (!this.ctx) { this.pendingSpace = name; return; }
    if (this.space === name && !force) return;
    this.space = name;
    this._routeVerb(name);
    const out = name === 'street';
    if (out && !this.outBed) this._buildOutdoorBed();
    if (this.inMix) this.inMix.gain.setTargetAtTime(out ? 0.18 : 1, this.t, 0.8);
    if (this.outBed) this.outBed.gain.setTargetAtTime(out ? 1 : 0.0001, this.t, 0.8);
  }

  // Night street bed: gusting wind, distant city rumble, sodium-lamp hum + scheduled crickets / cars.
  _buildOutdoorBed() {
    const ctx = this.ctx;
    const bed = ctx.createGain(); bed.gain.value = 0.0001; bed.connect(this.amb);
    this.outBed = bed;
    const noise = () => { const n = ctx.createBufferSource(); n.buffer = this.noiseBuf; n.loop = true; n.start(0, Math.random() * 1.9); return n; };
    // Wind: band-passed noise, cutoff and level swept by two slow LFOs (gusts).
    const wf = ctx.createBiquadFilter(); wf.type = 'bandpass'; wf.frequency.value = 420; wf.Q.value = 0.6;
    const wg = ctx.createGain(); wg.gain.value = 0.16;
    const l1 = ctx.createOscillator(); l1.frequency.value = 0.07; const l1g = ctx.createGain(); l1g.gain.value = 260; l1.connect(l1g).connect(wf.frequency);
    const l2 = ctx.createOscillator(); l2.frequency.value = 0.113; const l2g = ctx.createGain(); l2g.gain.value = 0.08; l2.connect(l2g).connect(wg.gain);
    noise().connect(wf).connect(wg).connect(bed); l1.start(); l2.start();
    // City rumble.
    const rf = ctx.createBiquadFilter(); rf.type = 'lowpass'; rf.frequency.value = 150;
    const rg = ctx.createGain(); rg.gain.value = 0.22;
    noise().connect(rf).connect(rg).connect(bed);
    // Sodium lamp / transformer hum (mains 50 Hz harmonics), very low.
    [100, 200, 300].forEach((f, i) => { const o = ctx.createOscillator(); o.frequency.value = f; const g = ctx.createGain(); g.gain.value = [0.006, 0.003, 0.0015][i]; o.connect(g).connect(bed); o.start(); });
    const crickets = () => {
      if (this.space === 'street' && !this.muted) {
        const f = 4300 + Math.random() * 500, pan = (Math.random() - 0.5) * 1.6, n = 2 + Math.floor(Math.random() * 4);
        for (let c = 0; c < n; c++) for (let i = 0; i < 4; i++) this._tone(f, 0.025, { gain: 0.012 + Math.random() * 0.01, when: c * 0.32 + i * 0.042, out: bed, pan });
      }
      setTimeout(crickets, 700 + Math.random() * 2600);
    };
    const car = () => {
      if (this.space === 'street' && !this.muted) this._carPass(bed);
      setTimeout(car, 16000 + Math.random() * 20000);
    };
    setTimeout(crickets, 400);
    setTimeout(car, 6000 + Math.random() * 6000);
  }
  // Distant car passing on a parallel street: tyre/engine noise swelling and panning across.
  _carPass(out) {
    const ctx = this.ctx, t0 = this.t, dur = 5 + Math.random() * 2;
    const n = ctx.createBufferSource(); n.buffer = this.noiseBuf; n.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 0.7;
    f.frequency.setValueAtTime(260, t0); f.frequency.linearRampToValueAtTime(820, t0 + dur * 0.5); f.frequency.linearRampToValueAtTime(240, t0 + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.09, t0 + dur * 0.5); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    const p = ctx.createStereoPanner(); const dir = Math.random() < 0.5 ? 1 : -1;
    p.pan.setValueAtTime(-0.9 * dir, t0); p.pan.linearRampToValueAtTime(0.9 * dir, t0 + dur);
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(48, t0); o.frequency.linearRampToValueAtTime(58, t0 + dur * 0.5); o.frequency.linearRampToValueAtTime(44, t0 + dur);
    const og = ctx.createGain(); og.gain.value = 0.25; const of = ctx.createBiquadFilter(); of.type = 'lowpass'; of.frequency.value = 200;
    o.connect(of).connect(og).connect(g);
    n.connect(f).connect(g).connect(p).connect(out);
    n.start(t0); o.start(t0); n.stop(t0 + dur + 0.1); o.stop(t0 + dur + 0.1);
  }

  _bus(gain) { const g = this.ctx.createGain(); g.gain.value = gain; g.connect(this.master); return g; }
  get t() { return this.ctx.currentTime; }

  setMuted(m) {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : this.volume, this.t, 0.05);
  }
  setVolume(v) {
    this.volume = v;
    if (this.ctx && !this.muted) this.master.gain.setTargetAtTime(v, this.t, 0.05);
  }

  // ----- primitives -----
  _noise(dur, { type = 'bandpass', freq = 1000, q = 1, gain = 0.5, attack = 0.002, decay = dur, out = this.sfx, when = 0, pan = 0, sweepTo } = {}) {
    if (!this.ctx) return;
    const t0 = this.t + when;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true; // random start offset: loop so short and long bursts never run off the 2 s buffer
    const f = this.ctx.createBiquadFilter();
    f.type = type; f.frequency.setValueAtTime(freq, t0); f.Q.value = q;
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t0 + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + decay);
    let node = src.connect(f).connect(g);
    if (pan) { const p = this.ctx.createStereoPanner(); p.pan.value = pan; node = node.connect(p); }
    node.connect(out);
    src.start(t0, Math.random() * 1.5);
    src.stop(t0 + dur + 0.05);
  }
  _tone(freq, dur, { type = 'sine', gain = 0.3, attack = 0.005, out = this.sfx, when = 0, slideTo, detune = 0, pan = 0 } = {}) {
    if (!this.ctx) return;
    const t0 = this.t + when;
    const o = this.ctx.createOscillator();
    o.type = type; o.frequency.setValueAtTime(freq, t0); o.detune.value = detune;
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    let node = o.connect(g);
    if (pan) { const p = this.ctx.createStereoPanner(); p.pan.value = pan; node = node.connect(p); }
    node.connect(out);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }

  // ----- game sounds -----
  // Footstep: heel strike (body thump) + surface click, toe roll a moment later, surface grit and a
  // faint ring on hard floors. Level, pitch and timing are randomised so no two steps are identical.
  // gain < 1: crouched, rolling the foot heel to toe (near silent).
  step(run = false, surface = 'tile', pan = 0, speed = 3.4, gain = 1) {
    if (!this.ctx) return;
    const S = STEP[surface] || STEP.tile;
    const r = () => 0.88 + Math.random() * 0.24;
    const L = (run ? 1.0 : 0.6) * Math.min(1.25, 0.75 + speed / 12) * r() * gain;
    const toe = (run ? 0.05 : 0.085) * r();
    this._noise(run ? 0.1 : 0.085, { type: 'lowpass', freq: S.body * r(), q: 0.8, gain: 0.42 * L, decay: run ? 0.1 : 0.08, pan });
    this._tone((run ? 72 : 62) * r(), 0.07, { gain: 0.15 * L, slideTo: 38, pan });
    this._noise(S.dur, { type: 'bandpass', freq: S.click * r(), q: S.q, gain: S.gain * L, decay: S.dur, pan });
    this._noise(0.05, { type: 'bandpass', freq: S.click * 1.3 * r(), q: S.q * 0.8, gain: S.gain * 0.5 * L, decay: 0.05, when: toe, pan });
    for (let i = 0; i < S.grit + (run ? 1 : 0); i++) this._noise(0.014, { type: 'highpass', freq: 3500 + Math.random() * 3000, gain: (0.012 + Math.random() * 0.022) * L, decay: 0.014, when: Math.random() * 0.13, pan });
    if (S.ring) this._noise(0.22, { type: 'bandpass', freq: S.ring * r(), q: 14, gain: 0.045 * L, decay: 0.22, pan });
  }

  // One breath (inhale + exhale); k = effort 0..1.
  breath(k = 0.5) {
    const g = 0.035 + k * 0.1;
    this._noise(0.4, { type: 'bandpass', freq: 700 + Math.random() * 160, q: 0.8, gain: g, attack: 0.12, decay: 0.4, out: this.ui });
    this._noise(0.34, { type: 'bandpass', freq: 1200 + Math.random() * 220, q: 0.7, gain: g * 0.8, attack: 0.04, decay: 0.34, when: 0.46 - k * 0.12, out: this.ui });
  }

  phone(open) {
    this._tone(open ? 880 : 1320, 0.08, { out: this.ui, gain: 0.2, type: 'triangle' });
    this._tone(open ? 1320 : 880, 0.1, { out: this.ui, gain: 0.2, type: 'triangle', when: 0.08 });
  }
  click() { this._tone(1400, 0.05, { out: this.ui, gain: 0.12, type: 'square' }); }
  correct() { [523, 659, 784, 1046].forEach((f, i) => this._tone(f, 0.25, { out: this.ui, gain: 0.18, type: 'triangle', when: i * 0.07 })); }
  wrong() { this._tone(160, 0.35, { out: this.ui, gain: 0.25, type: 'sawtooth', slideTo: 90 }); this._tone(150, 0.35, { out: this.ui, gain: 0.2, type: 'square', detune: 30 }); }
  discover() { [660, 990].forEach((f, i) => this._tone(f, 0.18, { out: this.ui, gain: 0.16, type: 'sine', when: i * 0.09 })); }
  locked() { this._tone(220, 0.12, { out: this.ui, gain: 0.2, type: 'square' }); this._tone(180, 0.15, { out: this.ui, gain: 0.2, type: 'square', when: 0.12 }); }

  // ----- Alarm: electro-mechanical fire bell + graded siren, with a stairwell echo -----
  // The bell is synthesised offline once: a steel gong (5 inharmonic modes, integer Hz so the 1 s loop
  // is seamless) struck by a hammer at ~18 Hz with jittered force; modes ring across strikes like a real bell.
  _bellBuffer() {
    if (this.bellBuf) return this.bellBuf;
    const ctx = this.ctx, rate = ctx.sampleRate, len = rate, out = new Float32Array(len);
    const modes = [[874, 0.34, 1], [2027, 0.2, 0.55], [3712, 0.13, 0.34], [5791, 0.085, 0.2], [8190, 0.055, 0.1]];
    const strikes = [];
    for (let k = 0; k < 18; k++) strikes.push({ i: Math.max(0, Math.floor((k / 18) * len + (Math.random() - 0.5) * rate * 0.004)), a: 0.78 + Math.random() * 0.22 });
    for (const [f, tau, amp] of modes) {
      const w = (2 * Math.PI * f) / rate, r = Math.exp(-1 / (tau * rate)), cr = r * Math.cos(w), sr = r * Math.sin(w);
      let re = 0, im = 0;
      for (let pass = 0; pass < 2; pass++) {           // pass 0 settles the ring so the loop starts in steady state
        let si = 0;
        for (let i = 0; i < len; i++) {
          if (si < strikes.length && strikes[si].i === i) { re += amp * strikes[si].a; si++; }
          const nr = re * cr - im * sr; im = re * sr + im * cr; re = nr;
          if (pass) out[i] += im;
        }
      }
    }
    // Hammer tick on every strike (short bright noise burst).
    for (const st of strikes) for (let j = 0; j < 90; j++) { const i = st.i + j; if (i >= 0 && i < len) out[i] += (Math.random() * 2 - 1) * 0.35 * st.a * Math.exp(-j / 14); }
    let peak = 0; for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(out[i]));
    const buf = ctx.createBuffer(1, len, rate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (out[i] / peak) * 0.9;
    this.bellBuf = buf;
    return buf;
  }
  // Output stage shared by the alarm loop and one-shot rings: dry + feedback echo (darkening repeats) -> sfx bus (hall reverb).
  _alarmOut(level) {
    const ctx = this.ctx;
    const out = ctx.createGain(); out.gain.value = 0.0001;
    const dl = ctx.createDelay(1.2); dl.delayTime.value = 0.29;
    const fb = ctx.createGain(); fb.gain.value = 0.36;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2300;
    const wet = ctx.createGain(); wet.gain.value = 0.3;
    const pan = ctx.createStereoPanner(); pan.pan.value = 0.18;
    out.connect(pan).connect(this.sfx);
    out.connect(dl); dl.connect(lp).connect(fb).connect(dl); lp.connect(wet).connect(this.sfx);
    return { out, nodes: [out, dl, fb, lp, wet, pan], level };
  }
  alarmStart(level = 1) {
    if (!this.ctx) return;
    if (this.loops.alarm) { this.alarmLevel(level); return; }
    const ctx = this.ctx, t0 = this.t;
    const A = this._alarmOut(level);
    // Bell: swells in over ~1 s (graded), slightly saturated like a real loud bell.
    const bell = ctx.createBufferSource(); bell.buffer = this._bellBuffer(); bell.loop = true;
    const bg = ctx.createGain(); bg.gain.value = 0.0001; bg.gain.setTargetAtTime(0.42, t0, 0.35);
    const sat = ctx.createWaveShaper(); sat.curve = this.curve; sat.oversample = '2x';
    const pre = ctx.createGain(); pre.gain.value = 0.35;
    bell.connect(pre).connect(sat).connect(bg).connect(A.out);
    // Siren: slow wail through a horn formant, enters after the bell and keeps rising (graded).
    const sir = ctx.createOscillator(); sir.type = 'sawtooth'; sir.frequency.value = 760;
    const lfo = ctx.createOscillator(); lfo.type = 'triangle'; lfo.frequency.value = level > 1 ? 0.62 : 0.36;
    const lg = ctx.createGain(); lg.gain.value = 280; lfo.connect(lg).connect(sir.frequency);
    const hf = ctx.createBiquadFilter(); hf.type = 'bandpass'; hf.frequency.value = 1350; hf.Q.value = 0.9;
    const hl = ctx.createBiquadFilter(); hl.type = 'lowpass'; hl.frequency.value = 3600;
    const sg = ctx.createGain(); sg.gain.value = 0.0001;
    sg.gain.setValueAtTime(0.0001, t0 + 1.2); sg.gain.exponentialRampToValueAtTime(level > 1 ? 0.2 : 0.12, t0 + 5);
    sir.connect(hf).connect(hl).connect(sg).connect(A.out);
    A.out.gain.setTargetAtTime(level > 1 ? 0.62 : 0.5, t0, 0.2);
    bell.start(t0); sir.start(t0); lfo.start(t0);
    this.loops.alarm = {
      A, bg,
      stop: () => {
        const t = this.t;
        bg.gain.setTargetAtTime(0.0001, t, 0.05);   // hammer stops; the gong and the echo ring out
        sg.gain.setTargetAtTime(0.0001, t, 0.25);
        A.out.gain.setTargetAtTime(0.0001, t + 0.4, 0.3);
        setTimeout(() => { [bell, sir, lfo].forEach((o) => { try { o.stop(); } catch (e) { /* stopped */ } }); A.nodes.forEach((n) => n.disconnect()); }, 2600);
      },
    };
  }
  alarmLevel(k) {
    const L = this.loops.alarm;
    if (!L || Math.abs(k - (L.k ?? -1)) < 0.05) return; // called per frame: only reschedule on a real change
    L.k = k;
    L.A.out.gain.setTargetAtTime(0.32 + 0.3 * Math.min(1, k), this.t, 0.4);
  }
  alarmStop() { this.loops.alarm?.stop(); this.loops.alarm = null; }
  // One-shot ring (doors in the final hall, danger stings): a few hammer strikes that ring out with the echo.
  alarmRing(dur = 1.3) {
    if (!this.ctx) return;
    const ctx = this.ctx, t0 = this.t, A = this._alarmOut(1);
    const src = ctx.createBufferSource(); src.buffer = this._bellBuffer(); src.loop = true;
    const g = ctx.createGain(); g.gain.value = 0.38;
    src.connect(g).connect(A.out);
    A.out.gain.setTargetAtTime(0.45, t0, 0.04);
    g.gain.setTargetAtTime(0.0001, t0 + dur, 0.05);
    A.out.gain.setTargetAtTime(0.0001, t0 + dur + 0.6, 0.3);
    src.start(t0, Math.random() * 0.5); src.stop(t0 + dur + 2.2);
    setTimeout(() => A.nodes.forEach((n) => n.disconnect()), (dur + 2.6) * 1000);
  }

  // Door mechanisms (kind from doors.js): each has its own weight and sound. Default = the old vault slide.
  doorOpen(kind = 'slide') {
    if (!this.ctx) return;
    if (kind === 'heavy') {
      // Latch clack, a long low hinge groan, the leaves thud on their stops.
      this.metalHit(0, 0.3);
      this._tone(70, 2.6, { type: 'sawtooth', gain: 0.12, slideTo: 52, attack: 0.3, when: 0.15 });
      this._noise(2.6, { type: 'bandpass', freq: 260, q: 6, gain: 0.12, attack: 0.4, decay: 2.4, sweepTo: 420, when: 0.15 });
      for (let i = 0; i < 6; i++) this._tone(380 + Math.random() * 260, 0.18, { type: 'square', gain: 0.025, when: 0.4 + i * 0.32, slideTo: 300 });
      this._tone(48, 0.5, { gain: 0.3, when: 3.0 }); this.metalHit(3.0, 0.4);
    } else if (kind === 'security') {
      // Wheel ratchet, three bolts retract, hydraulic hiss, motor lift, end clunk.
      for (let i = 0; i < 9; i++) this._noise(0.03, { type: 'bandpass', freq: 3200, q: 4, gain: 0.08, when: i * 0.11 });
      for (let i = 0; i < 3; i++) { this.metalHit(1.0 + i * 0.12, 0.22); }
      this._noise(1.0, { type: 'highpass', freq: 2500, gain: 0.08, attack: 0.05, decay: 1.0, when: 1.3 });
      this._tone(90, 3.0, { type: 'sawtooth', gain: 0.1, slideTo: 140, attack: 0.3, when: 1.4 });
      this._noise(3.0, { type: 'bandpass', freq: 700, q: 3, gain: 0.08, attack: 0.3, decay: 3.0, when: 1.4 });
      this.metalHit(4.4, 0.45);
    } else if (kind === 'hook') {
      // Winch ratchet and chain rattle while the shutter climbs, a bang at the top.
      for (let i = 0; i < 28; i++) this._noise(0.025, { type: 'bandpass', freq: 1800 + Math.random() * 1600, q: 3, gain: 0.06 + Math.random() * 0.04, when: i * 0.13 });
      this._tone(60, 3.6, { type: 'sawtooth', gain: 0.1, slideTo: 85, attack: 0.2 });
      this._noise(3.6, { type: 'bandpass', freq: 500, q: 2, gain: 0.09, attack: 0.2, decay: 3.6 });
      this.metalHit(3.8, 0.4);
    } else {
      // slide / keypad: a relay clunk (keypad beep), stiction squeal, rollers rumbling on the rail, end bump.
      if (kind === 'gear') for (let i = 0; i < 24; i++) this._noise(0.02, { type: 'bandpass', freq: 900 + (i % 3) * 300, q: 5, gain: 0.07, when: 0.3 + i * 0.12 });
      if (kind === 'keypad') [988, 1319].forEach((f, i) => this._tone(f, 0.08, { gain: 0.06, type: 'sine', when: i * 0.1, out: this.ui }));
      this.metalHit(0.1, 0.2);
      this._tone(1200, 0.35, { type: 'square', gain: 0.025, slideTo: 700, when: 0.25 });
      this._tone(55, 2.2, { type: 'sawtooth', gain: 0.18, slideTo: 90, attack: 0.2, when: 0.25 });
      this._noise(2.2, { type: 'bandpass', freq: 400, q: 2, gain: 0.15, attack: 0.2, decay: 2.2, sweepTo: 900, when: 0.25 });
      this.metalHit(2.6, 0.35);
      this._noise(0.25, { type: 'highpass', freq: 5000, gain: 0.08, when: 0.3 });
    }
  }
  metalHit(when = 0, gain = 0.5) {
    [180, 410, 730, 1210].forEach((f, i) => this._tone(f, 0.9 - i * 0.15, { gain: gain * (0.6 - i * 0.1), when, type: 'sine' }));
    this._noise(0.15, { type: 'bandpass', freq: 2200, q: 1.5, gain: gain * 0.5, when });
  }
  slam() {
    this._tone(70, 0.6, { gain: 0.7, slideTo: 30 });
    this._noise(0.5, { type: 'lowpass', freq: 600, gain: 0.7, decay: 0.5 });
    this.metalHit(0, 0.6);
  }
  collapse(big = false) {
    const dur = big ? 5 : 2.6;
    this._noise(dur, { type: 'lowpass', freq: big ? 260 : 320, q: 0.8, gain: big ? 0.95 : 0.75, attack: 0.05, decay: dur, sweepTo: 80 });
    this._tone(42, dur, { gain: 0.5, slideTo: 25, attack: 0.05 });
    const n = big ? 26 : 12;
    for (let i = 0; i < n; i++) {
      const w = Math.random() * dur * 0.85;
      this._noise(0.2 + Math.random() * 0.3, { type: 'bandpass', freq: 500 + Math.random() * 2500, q: 1.2, gain: 0.25 + Math.random() * 0.35, when: w, pan: (Math.random() - 0.5) * 1.4 });
    }
  }
  burst() { // wall breach
    this._noise(1.2, { type: 'lowpass', freq: 900, gain: 0.9, decay: 1.2, sweepTo: 120 });
    this._tone(55, 1.0, { gain: 0.6, slideTo: 30 });
    for (let i = 0; i < 8; i++) this._noise(0.15, { type: 'bandpass', freq: 1500 + Math.random() * 2000, q: 2, gain: 0.3, when: 0.1 + Math.random() * 0.6 });
  }

  // Monster roar: detuned saws + noise through a sweeping formant, distorted.
  roar(gain = 0.8) {
    if (!this.ctx) return;
    const ctx = this.ctx, t0 = this.t, dur = 1.9;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, t0);
    out.gain.exponentialRampToValueAtTime(gain, t0 + 0.12);
    out.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    const shaper = ctx.createWaveShaper(); shaper.curve = this.curve;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 3;
    f.frequency.setValueAtTime(300, t0); f.frequency.exponentialRampToValueAtTime(900, t0 + 0.5); f.frequency.exponentialRampToValueAtTime(220, t0 + dur);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400;
    [62, 64.5, 93, 31].forEach((fr) => {
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(fr, t0); o.frequency.linearRampToValueAtTime(fr * 0.8, t0 + dur);
      const vib = ctx.createOscillator(); vib.frequency.value = 23; const vg = ctx.createGain(); vg.gain.value = fr * 0.08; vib.connect(vg).connect(o.frequency);
      o.connect(shaper); o.start(t0); vib.start(t0); o.stop(t0 + dur); vib.stop(t0 + dur);
    });
    const n = ctx.createBufferSource(); n.buffer = this.noiseBuf;
    const ng = ctx.createGain(); ng.gain.value = 0.6;
    n.connect(ng).connect(shaper); n.start(t0); n.stop(t0 + dur);
    shaper.connect(f).connect(lp).connect(out).connect(this.sfx);
  }

  // Skittering clicks from many legs; rate & level scale with speed and proximity.
  skitter(speed, dist, pan) {
    if (!this.ctx || speed <= 0.2) return;
    const near = Math.max(0.05, 1 - dist / 22);
    const n = 2 + Math.round(speed);
    for (let i = 0; i < n; i++) {
      this._noise(0.025, { type: 'bandpass', freq: 1800 + Math.random() * 2600, q: 4, gain: 0.12 * near, when: Math.random() * 0.1, decay: 0.025, pan });
    }
    if (Math.random() < 0.15) this._noise(0.35, { type: 'bandpass', freq: 3500, q: 1, gain: 0.05 * near, pan }); // hiss
  }

  heartbeat(rate = 1) {
    this._tone(55, 0.18, { gain: 0.45 * rate, slideTo: 38, out: this.amb });
    this._tone(50, 0.16, { gain: 0.32 * rate, slideTo: 36, when: 0.22, out: this.amb });
  }

  // Specimen voices.
  critter(kind) {
    switch (kind) {
      case 'cricket':
        for (let k = 0; k < 3; k++) for (let i = 0; i < 4; i++) this._tone(4600, 0.03, { gain: 0.08, when: k * 0.35 + i * 0.045, type: 'sine' });
        break;
      case 'buzz': this._buzz(210, 1.0, 0.15, 30); break;
      case 'whine': this._buzz(620, 1.2, 0.08, 6); break;
      case 'flutter': for (let i = 0; i < 10; i++) this._noise(0.06, { type: 'lowpass', freq: 600, gain: 0.12, when: i * 0.09 }); break;
      case 'hiss': this._noise(0.8, { type: 'highpass', freq: 3800, gain: 0.18, attack: 0.08, decay: 0.8 }); break;
      case 'chitter': for (let i = 0; i < 18; i++) this._noise(0.015, { type: 'bandpass', freq: 3000 + Math.random() * 2000, q: 5, gain: 0.22, when: i * 0.03 + Math.random() * 0.01 }); break;
      case 'rustle': this._noise(0.9, { type: 'bandpass', freq: 1200, q: 0.6, gain: 0.14, attack: 0.1, decay: 0.9 }); break;
      case 'skitter': for (let i = 0; i < 26; i++) this._noise(0.012, { type: 'bandpass', freq: 2500 + Math.random() * 1500, q: 6, gain: 0.2, when: i * 0.022 }); break;
      default: for (let i = 0; i < 6; i++) this._noise(0.02, { type: 'bandpass', freq: 1600, q: 3, gain: 0.25, when: i * 0.09 + Math.random() * 0.03 });
    }
  }
  _buzz(freq, dur, gain, tremHz) {
    if (!this.ctx) return;
    const ctx = this.ctx, t0 = this.t;
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = freq;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq * 3; f.Q.value = 1.5;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(gain, t0 + 0.1); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    const tr = ctx.createOscillator(); tr.frequency.value = tremHz; const tg = ctx.createGain(); tg.gain.value = freq * 0.04; tr.connect(tg).connect(o.frequency);
    o.connect(f).connect(g).connect(this.sfx);
    o.start(t0); tr.start(t0); o.stop(t0 + dur); tr.stop(t0 + dur);
  }

  // Low drone + hum + random creaks.
  startAmbience() {
    const ctx = this.ctx;
    const g = ctx.createGain(); g.gain.value = 0.0001;
    g.gain.exponentialRampToValueAtTime(0.35, this.t + 3);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 180;
    [48, 50.5, 97].forEach((f, i) => { const o = ctx.createOscillator(); o.type = i === 2 ? 'triangle' : 'sine'; o.frequency.value = f; const og = ctx.createGain(); og.gain.value = i === 2 ? 0.05 : 0.3; o.connect(og).connect(lp); o.start(); });
    const n = ctx.createBufferSource(); n.buffer = this.noiseBuf; n.loop = true;
    const nf = ctx.createBiquadFilter(); nf.type = 'lowpass'; nf.frequency.value = 120;
    const ng = ctx.createGain(); ng.gain.value = 0.25;
    n.connect(nf).connect(ng).connect(lp); n.start();
    this.inMix = ctx.createGain(); this.inMix.gain.value = this.space === 'street' ? 0.18 : 1;
    lp.connect(g).connect(this.inMix).connect(this.amb);
    this.ambGain = g;
    const creak = () => {
      if (!this.muted && Math.random() < 0.8) {
        const f0 = 180 + Math.random() * 300;
        this._tone(f0, 1.2 + Math.random(), { type: 'sawtooth', gain: 0.025, slideTo: f0 * (0.7 + Math.random() * 0.6), out: this.inMix, attack: 0.3 });
        if (Math.random() < 0.4) this._noise(0.05, { type: 'bandpass', freq: 2500, q: 3, gain: 0.05, out: this.inMix, when: 0.4 });
      }
      setTimeout(creak, 5000 + Math.random() * 9000);
    };
    setTimeout(creak, 4000);
  }
  setTension(k) { // 0 calm .. 1 chase: swell the drone
    if (this.ambGain) this.ambGain.gain.setTargetAtTime(0.35 + k * 0.4, this.t, 0.5);
  }

  // Proximity layer: a dissonant tremolo cluster whose level/brightness follows monster distance (0 far .. 1 touching).
  setProximity(k) {
    if (!this.ctx) return;
    if (!this.prox) {
      const ctx = this.ctx;
      const out = ctx.createGain(); out.gain.value = 0;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 300; lp.Q.value = 4;
      const trem = ctx.createOscillator(); trem.frequency.value = 5; const tg = ctx.createGain(); tg.gain.value = 0.4;
      const amp = ctx.createGain(); amp.gain.value = 0.6;
      trem.connect(tg).connect(amp.gain);
      [73.4, 77.8, 110, 116.5].forEach((f) => { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.connect(amp); o.start(); });
      amp.connect(lp).connect(out).connect(this.amb);
      trem.start();
      this.prox = { out, lp, trem };
    }
    const t = this.t, kk = Math.max(0, Math.min(1, k));
    this.prox.out.gain.setTargetAtTime(kk * kk * 0.22, t, 0.25);
    this.prox.lp.frequency.setTargetAtTime(250 + kk * 1600, t, 0.25);
    this.prox.trem.frequency.setTargetAtTime(4 + kk * 9, t, 0.25);
  }

  // Low guttural growl panned toward the monster.
  growl(near = 0.5, pan = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx, t0 = this.t, dur = 0.9 + Math.random() * 0.5;
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(48 + Math.random() * 10, t0); o.frequency.linearRampToValueAtTime(38, t0 + dur);
    const am = ctx.createOscillator(); am.frequency.value = 28; const amg = ctx.createGain(); amg.gain.value = 0.5;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.35 * near + 0.02, t0 + 0.15); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    const vca = ctx.createGain(); vca.gain.value = 0.5; am.connect(amg).connect(vca.gain);
    const sh = ctx.createWaveShaper(); sh.curve = this.curve;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700;
    const p = ctx.createStereoPanner(); p.pan.value = pan;
    o.connect(vca).connect(sh).connect(lp).connect(g).connect(p).connect(this.sfx);
    o.start(t0); am.start(t0); o.stop(t0 + dur); am.stop(t0 + dur);
  }

  // Exhausted breathing: a few filtered-noise inhale/exhale pairs.
  pant() {
    for (let i = 0; i < 4; i++) {
      this._noise(0.32, { type: 'bandpass', freq: 900, q: 0.9, gain: 0.16, attack: 0.08, decay: 0.32, when: i * 0.62, out: this.ui });
      this._noise(0.26, { type: 'bandpass', freq: 1500, q: 0.8, gain: 0.11, attack: 0.05, decay: 0.26, when: i * 0.62 + 0.33, out: this.ui });
    }
  }

  // ----- Powers / tools -----
  dash() {
    this._noise(0.6, { type: 'bandpass', freq: 400, q: 1.2, gain: 0.45, attack: 0.03, decay: 0.6, sweepTo: 3200 });
    this._tone(120, 0.4, { type: 'triangle', gain: 0.2, slideTo: 380 });
  }
  shield() {
    this.metalHit(0, 0.7);
    this._noise(0.5, { type: 'highpass', freq: 1800, gain: 0.4, decay: 0.5 });
    [880, 1320, 1760].forEach((f, i) => this._tone(f, 0.6, { type: 'triangle', gain: 0.12, when: 0.05 + i * 0.04 }));
  }
  flashClick(on) { this._tone(on ? 2200 : 1600, 0.025, { out: this.ui, gain: 0.15, type: 'square' }); this._noise(0.02, { type: 'highpass', freq: 4000, gain: 0.08, out: this.ui }); }
  xray(on) {
    this._tone(on ? 300 : 1200, 0.35, { out: this.ui, gain: 0.12, type: 'sine', slideTo: on ? 1200 : 300 });
    this._noise(0.3, { type: 'bandpass', freq: 3000, q: 2, gain: 0.06, out: this.ui });
  }
  scalpel() {
    this._noise(0.28, { type: 'bandpass', freq: 5000, q: 3, gain: 0.22, attack: 0.02, decay: 0.28, sweepTo: 2500, out: this.ui });
    this._noise(0.08, { type: 'lowpass', freq: 700, gain: 0.18, when: 0.22, out: this.ui });
  }
  power() { [392, 523, 659, 784, 1046].forEach((f, i) => this._tone(f, 0.3, { out: this.ui, gain: 0.14, type: 'triangle', when: i * 0.06 })); }
  // ----- Tools: dissection knife -----
  knifeDraw() { // blade sliding out of a leather sheath, then a faint steel ring
    this._noise(0.32, { type: 'bandpass', freq: 1800, q: 2.5, gain: 0.16, attack: 0.04, decay: 0.32, sweepTo: 6200 });
    [3150, 4720, 6930].forEach((f, i) => this._tone(f, 0.9 - i * 0.2, { gain: 0.035 - i * 0.008, when: 0.3, type: 'sine' }));
  }
  swish(pan = 0.15) { // air cut by the blade
    this._noise(0.2, { type: 'bandpass', freq: 700, q: 1.4, gain: 0.2, attack: 0.05, decay: 0.2, sweepTo: 2600, pan });
    this._noise(0.12, { type: 'highpass', freq: 3800, gain: 0.05, attack: 0.03, decay: 0.12, when: 0.04, pan });
  }
  cut() { // scalpel through cuticle: a crisp crack, a wet tear and a soft scrape
    this._noise(0.03, { type: 'bandpass', freq: 2600, q: 3, gain: 0.3, decay: 0.03 });
    this._noise(0.22, { type: 'bandpass', freq: 900, q: 0.9, gain: 0.16, attack: 0.02, decay: 0.22, when: 0.03, sweepTo: 420 });
    for (let i = 0; i < 5; i++) this._noise(0.012, { type: 'highpass', freq: 3000 + Math.random() * 2500, gain: 0.06, decay: 0.012, when: 0.05 + i * 0.03 });
    this._noise(0.3, { type: 'bandpass', freq: 4800, q: 4, gain: 0.07, attack: 0.05, decay: 0.3, when: 0.18, sweepTo: 2600 });
  }
  stab(weak = true) { // blade into the monster: weak membrane (wet, deep) or armour (dry crack)
    this._noise(0.05, { type: 'bandpass', freq: weak ? 1500 : 2800, q: 2, gain: 0.45, decay: 0.05 });
    this._tone(weak ? 120 : 220, 0.16, { gain: 0.3, slideTo: 60, type: 'triangle' });
    if (weak) this._noise(0.28, { type: 'lowpass', freq: 700, gain: 0.25, attack: 0.02, decay: 0.28, when: 0.03, sweepTo: 240 });
  }
  hitShell() { // glancing blow off thick chitin
    [2310, 3720, 5180].forEach((f, i) => this._tone(f, 0.18 - i * 0.04, { gain: 0.08 - i * 0.02, type: 'sine' }));
    this._noise(0.06, { type: 'highpass', freq: 2500, gain: 0.18, decay: 0.06 });
  }
  parry() { // blade meets claw at the right moment: bright clang + ring + shower of sparks
    this.metalHit(0, 0.55);
    [1760, 2640, 3960].forEach((f, i) => this._tone(f, 1.0 - i * 0.2, { gain: 0.07, when: 0.01 + i * 0.01, type: 'triangle' }));
    for (let i = 0; i < 9; i++) this._noise(0.015, { type: 'highpass', freq: 5000 + Math.random() * 3000, gain: 0.08, decay: 0.015, when: 0.03 + Math.random() * 0.25, pan: (Math.random() - 0.5) * 0.8 });
  }

  // ----- Tools: grappling hook -----
  hookFire() { // pneumatic launcher: compressed-air thump + trigger click
    this._tone(1900, 0.02, { type: 'square', gain: 0.08 });
    this._noise(0.25, { type: 'lowpass', freq: 900, gain: 0.5, attack: 0.004, decay: 0.25, sweepTo: 200 });
    this._tone(95, 0.22, { gain: 0.35, slideTo: 42 });
  }
  hookFly(t = 0.3) { // cable paying out of the spool
    this._noise(t + 0.05, { type: 'bandpass', freq: 3200, q: 1.6, gain: 0.1, attack: 0.01, decay: t + 0.05, sweepTo: 1300 });
    for (let i = 0, n = Math.max(3, Math.floor(t * 40)); i < n; i++) this._noise(0.008, { type: 'bandpass', freq: 2200, q: 5, gain: 0.04, decay: 0.008, when: (i / n) * t });
  }
  hookLatch() { // claws biting the steel ring
    this.metalHit(0, 0.3);
    this._noise(0.04, { type: 'bandpass', freq: 3600, q: 3, gain: 0.25, decay: 0.04, when: 0.02 });
  }
  reel(t = 1) { // geared motor winding the cable in, ratchet clicks slowing as it lands
    if (!this.ctx) return;
    const ctx = this.ctx, t0 = this.t;
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(130, t0); o.frequency.exponentialRampToValueAtTime(260, t0 + t * 0.4); o.frequency.exponentialRampToValueAtTime(170, t0 + t);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 1.1;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.09, t0 + 0.08); g.gain.setValueAtTime(0.09, t0 + t - 0.1); g.gain.exponentialRampToValueAtTime(0.0001, t0 + t + 0.05);
    o.connect(f).connect(g).connect(this.sfx); o.start(t0); o.stop(t0 + t + 0.1);
    for (let i = 0, n = Math.floor(t * 26); i < n; i++) this._noise(0.01, { type: 'bandpass', freq: 2800, q: 4, gain: 0.05, decay: 0.01, when: (i / n) * t });
    this._noise(t, { type: 'bandpass', freq: 600, q: 0.6, gain: 0.06, attack: 0.2, decay: t }); // rushing air
  }
  jump() { // push-off: a short scuff of the soles and a breath out
    if (!this.ctx) return;
    this._noise(0.06, { type: 'bandpass', freq: 1700, q: 1.2, gain: 0.08, decay: 0.06 });
    this._noise(0.18, { type: 'bandpass', freq: 900, q: 0.8, gain: 0.05, attack: 0.02, decay: 0.18, out: this.ui });
  }
  crouch(down) { // cloth rustle as the knees bend (or straighten)
    if (!this.ctx) return;
    this._noise(0.22, { type: 'bandpass', freq: down ? 1100 : 1400, q: 0.7, gain: 0.05, attack: 0.04, decay: 0.22, out: this.ui });
  }
  land() { // feet hit the floor, knees take it, coat rustles
    this._tone(68, 0.3, { gain: 0.45, slideTo: 36 });
    this._noise(0.2, { type: 'lowpass', freq: 500, gain: 0.45, decay: 0.2 });
    this._noise(0.35, { type: 'bandpass', freq: 1400, q: 0.6, gain: 0.07, attack: 0.03, decay: 0.35, when: 0.05 });
  }

  // ----- Gauntlets: the left hand on its cable, the hands docking, levers and the atrium gate -----
  reachOut() { // a lighter pneumatic puff and the thin cable whirring off the left spool
    this._noise(0.14, { type: 'lowpass', freq: 1400, gain: 0.22, decay: 0.14, sweepTo: 400, pan: -0.3 });
    this._noise(0.16, { type: 'bandpass', freq: 3600, q: 1.8, gain: 0.05, decay: 0.16, sweepTo: 1800, pan: -0.3 });
    this._tone(140, 0.1, { gain: 0.12, slideTo: 70, pan: -0.3 });
  }
  reachGrab() { // glove leather creaking shut and a small servo click
    this._noise(0.06, { type: 'bandpass', freq: 900, q: 1.2, gain: 0.12, decay: 0.06 });
    this._tone(2400, 0.02, { type: 'square', gain: 0.03, when: 0.02 });
  }
  dock(pan = 0) { // a hand snapping back onto its bracer nozzle
    this._noise(0.03, { type: 'bandpass', freq: 2600, q: 4, gain: 0.18, decay: 0.03, pan });
    this._tone(520, 0.08, { type: 'triangle', gain: 0.06, pan });
    this._tone(90, 0.08, { gain: 0.1, slideTo: 60, pan });
  }
  leverPull(pan = -0.2) { // a heavy iron lever ratcheting down, then the latch thrown
    for (let i = 0; i < 7; i++) this._noise(0.015, { type: 'bandpass', freq: 1700 - i * 90, q: 5, gain: 0.12, decay: 0.015, when: i * 0.07, pan });
    this._tone(160, 0.5, { type: 'sawtooth', gain: 0.04, attack: 0.05, slideTo: 110, pan });
    this._noise(0.12, { type: 'lowpass', freq: 500, gain: 0.35, decay: 0.12, when: 0.5, pan });
    this.metalHit(0.5, 0.25);
  }
  gateRise(dur = 3.2) { // the counterweights drop, chains rattle over the pulleys, the grille grinds up
    this._noise(dur, { type: 'bandpass', freq: 200, q: 0.8, gain: 0.3, attack: 0.2, decay: dur, sweepTo: 150 });
    this._tone(48, dur, { gain: 0.2, attack: 0.3 });
    for (let i = 0, n = Math.floor(dur * 14); i < n; i++) this._noise(0.02, { type: 'bandpass', freq: 2000 + Math.random() * 2500, q: 6, gain: 0.04 + Math.random() * 0.05, decay: 0.02, when: (i / n) * dur });
    this.metalHit(dur, 0.35);
  }
  gateDrop() { // the grille falls in its grooves and hits the stone sill
    this._noise(0.35, { type: 'highpass', freq: 2500, gain: 0.12, decay: 0.35 });
    for (let i = 0; i < 9; i++) this._noise(0.02, { type: 'bandpass', freq: 1800 + Math.random() * 2400, q: 6, gain: 0.08, decay: 0.02, when: i * 0.03 });
    this._tone(60, 0.7, { gain: 0.8, slideTo: 28, when: 0.3 });
    this._noise(0.6, { type: 'lowpass', freq: 500, gain: 0.75, decay: 0.6, when: 0.3 });
    this.metalHit(0.3, 0.7);
  }

  // ----- Key, PC, phone -----
  keyAppear() { // brass mechanism + glass bell lifting + a warm chime
    for (let i = 0; i < 6; i++) this._noise(0.02, { type: 'bandpass', freq: 1800 + i * 160, q: 6, gain: 0.08, decay: 0.02, when: i * 0.11 });
    this._noise(1.4, { type: 'bandpass', freq: 5200, q: 6, gain: 0.03, attack: 0.5, decay: 1.4, when: 0.6 });
    [523, 784, 1046, 1568].forEach((f, i) => this._tone(f, 1.6, { gain: 0.07, when: 0.9 + i * 0.12, type: 'sine' }));
  }
  keyPickup() { [1320, 1980, 2970].forEach((f, i) => this._tone(f, 0.35, { gain: 0.08, when: i * 0.05, type: 'triangle' })); this._noise(0.05, { type: 'highpass', freq: 4500, gain: 0.1, decay: 0.05 }); }
  pcOn() { // fan spin-up, relay click and the system chime
    this._noise(1.0, { type: 'bandpass', freq: 400, q: 0.7, gain: 0.05, attack: 0.5, decay: 1.0, sweepTo: 900, out: this.ui });
    this._tone(2200, 0.02, { type: 'square', gain: 0.05, out: this.ui });
    [659, 988, 1319].forEach((f, i) => this._tone(f, 0.4, { gain: 0.07, when: 0.25 + i * 0.09, type: 'sine', out: this.ui }));
  }
  keyClick() { this._noise(0.018, { type: 'bandpass', freq: 3200, q: 2, gain: 0.12, decay: 0.018, out: this.ui }); this._tone(180, 0.03, { gain: 0.05, out: this.ui }); }
  message() { this._tone(1175, 0.09, { gain: 0.1, type: 'sine', out: this.ui }); this._tone(1568, 0.14, { gain: 0.09, type: 'sine', when: 0.11, out: this.ui }); }

  // ----- The teacher -----
  // Speech under the subtitles: an old man's voice (jittered glottal buzz + breath through moving formants,
  // syllables at a natural rate). It carries tone and rhythm, not words.
  // radio: through the CCTV speaker (band-limited, slightly overdriven, crackling), panned to the camera.
  voice(dur = 2, urgent = false, radio = false, pan = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx, t0 = this.t;
    const f0 = urgent ? 150 : 112;
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f0, t0);
    const jit = ctx.createOscillator(); jit.frequency.value = 5.3; const jg = ctx.createGain(); jg.gain.value = f0 * 0.035; jit.connect(jg).connect(o.frequency);
    const n = ctx.createBufferSource(); n.buffer = this.noiseBuf; n.loop = true;
    const ng = ctx.createGain(); ng.gain.value = 0.25;
    const src = ctx.createGain(); o.connect(src); n.connect(ng).connect(src);
    const F1 = ctx.createBiquadFilter(); F1.type = 'bandpass'; F1.Q.value = 6;
    const F2 = ctx.createBiquadFilter(); F2.type = 'bandpass'; F2.Q.value = 9;
    const g1 = ctx.createGain(); g1.gain.value = 1; const g2 = ctx.createGain(); g2.gain.value = 0.55;
    const env = ctx.createGain(); env.gain.value = 0.0001;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = radio ? 3400 : 3000;
    src.connect(F1).connect(g1).connect(env); src.connect(F2).connect(g2).connect(env);
    if (radio) {
      if (!this._clip) { const n = 256, c = new Float32Array(n); for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(x * 2.4) / Math.tanh(2.4); } this._clip = c; }
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 480;
      const sh = ctx.createWaveShaper(); sh.curve = this._clip;
      const pk = ctx.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = 1900; pk.Q.value = 1.1; pk.gain.value = 7;
      const pn = ctx.createStereoPanner(); pn.pan.value = clamp(pan, -1, 1) * 0.7;
      const vg = ctx.createGain(); vg.gain.value = 0.85;
      env.connect(hp).connect(sh).connect(pk).connect(lp).connect(vg).connect(pn).connect(this.sfx);
      for (let k = 0, n = 3 + Math.floor(dur * 2); k < n; k++) this._noise(0.006 + Math.random() * 0.01, { type: 'highpass', freq: 2400, gain: 0.05 + Math.random() * 0.05, decay: 0.01, when: Math.random() * dur, pan: pan * 0.6 });
    } else env.connect(lp).connect(this.sfx);
    const V = [[730, 1090], [270, 2290], [570, 840], [440, 1020], [300, 870], [660, 1700], [490, 1350]];
    let t = t0; const end = t0 + dur;
    while (t < end) {
      const syl = 0.13 + Math.random() * 0.12, v = V[Math.floor(Math.random() * V.length)];
      F1.frequency.setTargetAtTime(v[0], t, 0.025); F2.frequency.setTargetAtTime(v[1], t, 0.03);
      const pk = (urgent ? 0.5 : 0.36) * (0.6 + Math.random() * 0.4);
      env.gain.setTargetAtTime(pk, t, 0.02); env.gain.setTargetAtTime(0.02, t + syl * 0.7, 0.03);
      o.frequency.setTargetAtTime(f0 * (0.9 + Math.random() * 0.22), t, 0.05);
      t += syl + (Math.random() < 0.16 ? 0.16 + Math.random() * 0.12 : 0.02); // pauses between words
    }
    env.gain.setTargetAtTime(0.0001, end, 0.05);
    o.start(t0); jit.start(t0); n.start(t0, Math.random()); [o, jit, n].forEach((x) => x.stop(end + 0.4));
  }
  // A short burst of radio static: the cue that a subtitle line arrived when no Arabic voice is installed.
  radioTick(pan = 0) {
    if (!this.ctx) return;
    this._noise(0.09, { type: 'bandpass', freq: 2100, q: 0.8, gain: 0.07, attack: 0.003, decay: 0.09, pan });
    this._tone(1400, 0.02, { gain: 0.03, type: 'square', when: 0.02, pan });
  }
  // A machine powering up: relay clack, a motor spinning up, a rising whine (lock mechanisms, zone entry).
  machineStart() {
    if (!this.ctx) return;
    this.metalHit(0, 0.25);
    this._tone(40, 1.8, { type: 'sawtooth', gain: 0.14, slideTo: 120, attack: 0.3, when: 0.05 });
    this._tone(220, 1.6, { type: 'sine', gain: 0.04, slideTo: 880, attack: 0.5, when: 0.2 });
    this._noise(1.6, { type: 'bandpass', freq: 600, q: 2, gain: 0.08, attack: 0.4, decay: 1.6, sweepTo: 1800, when: 0.1 });
  }
  // Motion-sensor door: a pneumatic hiss and a short motor run (open), a thud (close).
  pneumatic(open = true) {
    if (!this.ctx) return;
    this._noise(0.5, { type: 'highpass', freq: 2200, gain: 0.06, attack: 0.02, decay: 0.5 });
    this._tone(open ? 110 : 140, 0.7, { type: 'sawtooth', gain: 0.05, slideTo: open ? 160 : 90, attack: 0.05, when: 0.05 });
    this._tone(70, 0.2, { gain: 0.12, when: 0.85 });
  }
  // CCTV speaker keyed on: relay click, squelch and a breath of static (off: the tail of the squelch).
  cctvOn(pan = 0) {
    this._tone(2600, 0.012, { gain: 0.08, type: 'square', pan });
    this._noise(0.22, { type: 'bandpass', freq: 2300, q: 0.7, gain: 0.16, attack: 0.004, decay: 0.22, pan });
    this._tone(1150, 0.07, { gain: 0.04, type: 'sine', when: 0.03, pan });
  }
  cctvOff(pan = 0) {
    this._noise(0.12, { type: 'bandpass', freq: 1900, q: 0.9, gain: 0.12, decay: 0.12, pan });
    this._tone(1700, 0.015, { gain: 0.05, type: 'square', when: 0.1, pan });
  }
  servo(pan = 0) { // pan/tilt motor of a security camera
    this._tone(310, 0.32, { gain: 0.035, type: 'sawtooth', slideTo: 420, pan });
    this._noise(0.3, { type: 'bandpass', freq: 1400, q: 3, gain: 0.03, decay: 0.3, pan });
  }
  caseOpen() { // emergency case: two latches snap, a pneumatic strut hisses, the lid lands open
    [0, 0.09].forEach((w) => { this._noise(0.02, { type: 'bandpass', freq: 3600, q: 3, gain: 0.22, decay: 0.02, when: w }); this._tone(900, 0.03, { gain: 0.06, type: 'square', when: w }); });
    this._noise(0.5, { type: 'highpass', freq: 3000, gain: 0.12, attack: 0.03, decay: 0.5, when: 0.15 });
    this._tone(140, 0.18, { gain: 0.22, slideTo: 90, when: 0.62 });
    this._noise(0.08, { type: 'lowpass', freq: 900, gain: 0.25, decay: 0.08, when: 0.62 });
  }
  drawerOpen(pan = 0) { // a hidden lock clicks, then a wooden drawer slides out on its runners
    this._noise(0.015, { type: 'bandpass', freq: 4200, q: 4, gain: 0.25, decay: 0.015, pan });
    this._tone(1250, 0.05, { gain: 0.06, type: 'triangle', when: 0.01, pan });
    this._noise(1.1, { type: 'bandpass', freq: 520, q: 1.4, gain: 0.2, attack: 0.08, decay: 1.1, when: 0.2, pan, sweepTo: 380 });
    this._tone(95, 0.12, { gain: 0.18, when: 1.25, pan });
  }
  curtain(pan = 0) { // heavy velvet dragged along a brass rod: rings rattling, cloth swishing
    this._noise(0.9, { type: 'bandpass', freq: 2600, q: 0.7, gain: 0.16, attack: 0.05, decay: 0.9, pan, sweepTo: 1400 });
    this._noise(0.7, { type: 'lowpass', freq: 700, gain: 0.2, attack: 0.08, decay: 0.7, when: 0.05, pan });
    for (let i = 0; i < 7; i++) this._tone(2900 + Math.random() * 900, 0.05, { type: 'triangle', gain: 0.025, when: 0.04 + i * 0.1 + Math.random() * 0.03, pan });
  }
  hinge(pan = 0) { // an old hinge groaning as the painting swings into the dark
    this._noise(0.02, { type: 'bandpass', freq: 3200, q: 3, gain: 0.2, decay: 0.02, pan });
    this._tone(310, 1.2, { type: 'sawtooth', gain: 0.05, attack: 0.12, when: 0.05, slideTo: 520, detune: 12, pan });
    this._tone(470, 1.0, { type: 'square', gain: 0.018, attack: 0.15, when: 0.15, slideTo: 380, pan });
    this._noise(1.3, { type: 'bandpass', freq: 420, q: 1.2, gain: 0.14, attack: 0.1, decay: 1.3, when: 0.05, pan });
    this._tone(80, 0.25, { gain: 0.18, when: 1.35, pan });
  }
  grind(pan = 0) { // a loaded bookcase scraping across marble
    this._noise(1.7, { type: 'bandpass', freq: 240, q: 0.9, gain: 0.32, attack: 0.15, decay: 1.7, pan, sweepTo: 180 });
    this._noise(1.6, { type: 'highpass', freq: 3000, gain: 0.05, attack: 0.2, decay: 1.6, pan });
    this._tone(55, 1.6, { gain: 0.14, attack: 0.2, pan });
    this._tone(90, 0.2, { gain: 0.2, when: 1.7, pan });
  }
  secret() { // stepping into a hidden room: a low swell and a soft glassy chime
    this._tone(98, 1.8, { gain: 0.12, attack: 0.4 });
    this._tone(147, 1.6, { gain: 0.06, attack: 0.5, when: 0.1 });
    this._tone(880, 1.1, { type: 'triangle', gain: 0.04, attack: 0.02, when: 0.35 });
    this._tone(1320, 0.9, { type: 'triangle', gain: 0.025, attack: 0.02, when: 0.5 });
  }
  cry() { // the old man's cry as the jaws close on him: a strained, breaking "ah"
    if (!this.ctx) return;
    const ctx = this.ctx, t0 = this.t, d = 1.1;
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(240, t0); o.frequency.linearRampToValueAtTime(390, t0 + 0.25); o.frequency.linearRampToValueAtTime(300, t0 + d);
    const vib = ctx.createOscillator(); vib.frequency.value = 7; const vg = ctx.createGain(); vg.gain.value = 12; vib.connect(vg).connect(o.frequency);
    const f1 = ctx.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.value = 820; f1.Q.value = 5;
    const f2 = ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.value = 1250; f2.Q.value = 7;
    const env = ctx.createGain(); env.gain.setValueAtTime(0.0001, t0); env.gain.exponentialRampToValueAtTime(0.5, t0 + 0.06); env.gain.setTargetAtTime(0.0001, t0 + d * 0.75, 0.12);
    o.connect(f1).connect(env); o.connect(f2).connect(env); env.connect(this.sfx);
    o.start(t0); vib.start(t0); o.stop(t0 + d + 0.4); vib.stop(t0 + d + 0.4);
    this._noise(d, { type: 'bandpass', freq: 1500, q: 0.8, gain: 0.12, attack: 0.05, decay: d });
  }
  bodyFall() { // body hits the floor, the cane clatters and bounces
    this._tone(58, 0.4, { gain: 0.6, slideTo: 32 });
    this._noise(0.3, { type: 'lowpass', freq: 420, gain: 0.55, decay: 0.3 });
    [0.18, 0.34, 0.45, 0.52].forEach((w, i) => this._noise(0.03, { type: 'bandpass', freq: 1500 - i * 120, q: 4, gain: 0.2 - i * 0.04, decay: 0.03, when: w }));
  }
  beamCrash() { // a steel beam dropping from the roof
    this._tone(36, 2.2, { gain: 0.8, slideTo: 24, attack: 0.01 });
    this._noise(2.4, { type: 'lowpass', freq: 380, gain: 0.95, attack: 0.01, decay: 2.4, sweepTo: 70 });
    [190, 433, 761, 1240, 1990].forEach((f, i) => this._tone(f, 2.6 - i * 0.35, { gain: 0.28 - i * 0.04, type: 'sine' }));
    for (let i = 0; i < 16; i++) this._noise(0.25, { type: 'bandpass', freq: 600 + Math.random() * 2600, q: 1.2, gain: 0.3, when: 0.05 + Math.random() * 1.4, pan: (Math.random() - 0.5) * 1.4 });
  }
  // The whole building giving way: long sub rumble, cascading crashes, shattering glass.
  bigCollapse(dur = 9) {
    this._noise(dur, { type: 'lowpass', freq: 220, q: 0.7, gain: 0.9, attack: 0.3, decay: dur, sweepTo: 60 });
    this._tone(31, dur, { gain: 0.55, slideTo: 22, attack: 0.4 });
    for (let k = 0; k < 7; k++) { const w = 0.3 + k * (dur / 8) + Math.random() * 0.4; this.collapseAt(w, 0.6 + Math.random() * 0.4); }
    for (let i = 0; i < 14; i++) this._noise(0.4 + Math.random() * 0.5, { type: 'highpass', freq: 3500 + Math.random() * 3000, gain: 0.06 + Math.random() * 0.06, when: Math.random() * dur * 0.8, pan: (Math.random() - 0.5) * 1.6 });
  }
  collapseAt(when = 0, k = 1) {
    this._noise(1.6, { type: 'lowpass', freq: 500, gain: 0.7 * k, attack: 0.02, decay: 1.6, when, sweepTo: 90 });
    for (let i = 0; i < 8; i++) this._noise(0.2 + Math.random() * 0.3, { type: 'bandpass', freq: 400 + Math.random() * 2400, q: 1.2, gain: (0.2 + Math.random() * 0.3) * k, when: when + Math.random() * 0.9, pan: (Math.random() - 0.5) * 1.6 });
  }

  // ----- Monster: approach cues and the fight -----
  crack(pan = 0) { // masonry splitting from the inside
    for (let i = 0; i < 7; i++) this._noise(0.05, { type: 'bandpass', freq: 900 + Math.random() * 1800, q: 2, gain: 0.25, decay: 0.05, when: i * 0.07 + Math.random() * 0.05, pan });
    this._noise(0.9, { type: 'lowpass', freq: 260, gain: 0.35, attack: 0.1, decay: 0.9, pan });
  }
  rumble(k = 0.5, dur = 1.4) { // felt more than heard: sub-bass tremor
    this._noise(dur, { type: 'lowpass', freq: 90, q: 1, gain: 0.25 + 0.5 * k, attack: dur * 0.35, decay: dur, out: this.amb });
    this._tone(34 + Math.random() * 6, dur, { gain: 0.15 + 0.25 * k, attack: dur * 0.4, out: this.amb });
  }
  lightBuzz(k = 0.5) { // failing light: mains buzz + crackle
    this._tone(100, 0.18, { type: 'square', gain: 0.02 * k, out: this.amb });
    for (let i = 0; i < 4; i++) this._noise(0.01, { type: 'highpass', freq: 4000, gain: 0.05 * k, decay: 0.01, when: Math.random() * 0.15, out: this.amb });
  }
  distant(pan = 0) { // far away in the building: a heavy thud and a long groan through the walls
    this._noise(1.2, { type: 'lowpass', freq: 180, gain: 0.25, attack: 0.02, decay: 1.2, pan, out: this.amb });
    this._tone(44, 2.6, { type: 'sawtooth', gain: 0.03, slideTo: 30, attack: 0.6, pan, out: this.amb });
  }
  windup(pan = 0) { // rearing up: plates grinding, a rising hiss and rattling mandibles
    this._noise(0.9, { type: 'bandpass', freq: 2400, q: 0.8, gain: 0.22, attack: 0.5, decay: 0.9, sweepTo: 5200, pan });
    for (let i = 0; i < 16; i++) this._noise(0.015, { type: 'bandpass', freq: 2500 + Math.random() * 1500, q: 5, gain: 0.18, decay: 0.015, when: 0.1 + i * 0.045, pan });
    this._tone(70, 0.9, { type: 'sawtooth', gain: 0.08, slideTo: 110, attack: 0.3, pan });
  }
  senseThrum(k = 1, pan = 0) { // vibration felt through the floor (the sensing ability)
    this._tone(38, 0.5, { gain: 0.35 * k, attack: 0.02, out: this.ui, pan });
    this._tone(76, 0.3, { gain: 0.12 * k, attack: 0.02, when: 0.06, out: this.ui, pan });
  }
  bite() { // jaws snapping shut
    this._noise(0.04, { type: 'bandpass', freq: 1900, q: 2, gain: 0.5, decay: 0.04 });
    this._noise(0.18, { type: 'lowpass', freq: 600, gain: 0.4, decay: 0.18, when: 0.02 });
  }
  hurt() { this._noise(0.2, { type: 'lowpass', freq: 800, gain: 0.35, decay: 0.2, out: this.ui }); this._tone(140, 0.25, { gain: 0.18, slideTo: 70, out: this.ui }); }
  monsterHurt(k = 1) { // shriek: distorted saws through a formant sweeping up
    if (!this.ctx) return;
    const ctx = this.ctx, t0 = this.t, dur = 0.55;
    const sh = ctx.createWaveShaper(); sh.curve = this.curve;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 4;
    f.frequency.setValueAtTime(900, t0); f.frequency.exponentialRampToValueAtTime(2600, t0 + 0.12); f.frequency.exponentialRampToValueAtTime(700, t0 + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.35 * k, t0 + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    [180, 187, 271].forEach((fr) => { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(fr, t0); o.frequency.exponentialRampToValueAtTime(fr * 1.6, t0 + 0.1); o.frequency.exponentialRampToValueAtTime(fr * 0.7, t0 + dur); o.connect(sh); o.start(t0); o.stop(t0 + dur); });
    sh.connect(f).connect(g).connect(this.sfx);
  }
  monsterDie() { // long falling death roar, a gurgle and the body crashing down
    this.roar(1);
    this.monsterHurt(1.2);
    setTimeout(() => this.roar(0.7), 700);
    this._noise(1.6, { type: 'bandpass', freq: 400, q: 2, gain: 0.25, attack: 0.3, decay: 1.6, when: 1.2, sweepTo: 120 });
    this._tone(48, 1.2, { gain: 0.6, slideTo: 26, when: 2.2 });
    this._noise(0.8, { type: 'lowpass', freq: 500, gain: 0.7, decay: 0.8, when: 2.2 });
  }
  // Slow motion: everything muffles (master low-pass) and comes back.
  slowmo(on) { if (this.duck) this.duck.frequency.setTargetAtTime(on ? 650 : 20000, this.t, on ? 0.08 : 0.5); }
  ready() { this._tone(1175, 0.12, { out: this.ui, gain: 0.06, type: 'sine' }); this._tone(1568, 0.16, { out: this.ui, gain: 0.05, type: 'sine', when: 0.07 }); }
}
