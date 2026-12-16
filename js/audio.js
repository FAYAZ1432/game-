// Fully procedural audio (Web Audio API): no sound files.
// Graph: sources -> bus (sfx / amb / ui) -> master -> compressor -> destination.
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
    this.master.connect(this.comp).connect(ctx.destination);
    this.sfx = this._bus(1.0);
    this.amb = this._bus(0.55);
    this.ui = this._bus(0.6);
    // Shared white-noise buffer (2 s).
    const len = ctx.sampleRate * 2;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // Distortion curve for the monster roar.
    this.curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = i / 512 - 1; this.curve[i] = Math.tanh(x * 4); }
    document.addEventListener('visibilitychange', () => { if (!document.hidden && this.ctx.state === 'suspended') this.ctx.resume(); });
    this.startAmbience();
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
    src.loop = dur > 1.9;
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
  _tone(freq, dur, { type = 'sine', gain = 0.3, attack = 0.005, out = this.sfx, when = 0, slideTo, detune = 0 } = {}) {
    if (!this.ctx) return;
    const t0 = this.t + when;
    const o = this.ctx.createOscillator();
    o.type = type; o.frequency.setValueAtTime(freq, t0); o.detune.value = detune;
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(out);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }

  // ----- game sounds -----
  step(run) {
    const pan = (Math.random() - 0.5) * 0.3;
    this._noise(run ? 0.12 : 0.09, { type: 'lowpass', freq: run ? 420 : 300, q: 0.7, gain: run ? 0.5 : 0.32, decay: run ? 0.12 : 0.09, pan });
    this._noise(0.04, { type: 'highpass', freq: 3000, gain: run ? 0.06 : 0.035, decay: 0.04, pan });
    this._tone(run ? 70 : 60, 0.08, { gain: run ? 0.25 : 0.15, slideTo: 40 });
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

  // Electro-mechanical fire bell: inharmonic partials hammered at ~16 Hz + horn.
  alarmStart() {
    if (!this.ctx || this.loops.alarm) return;
    const ctx = this.ctx, t0 = this.t;
    const bell = ctx.createGain(); bell.gain.value = 0;
    const lfo = ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 16;
    const lfoG = ctx.createGain(); lfoG.gain.value = 0.22;
    lfo.connect(lfoG).connect(bell.gain);
    const out = ctx.createGain(); out.gain.value = 0.0001;
    out.gain.exponentialRampToValueAtTime(0.55, t0 + 0.05);
    const oscs = [1, 2.76, 5.4, 8.93].map((r, i) => {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 820 * r;
      const g = ctx.createGain(); g.gain.value = [0.6, 0.35, 0.2, 0.1][i];
      o.connect(g).connect(bell); o.start(); return o;
    });
    bell.connect(out);
    // two-tone horn
    const horn = ctx.createOscillator(); horn.type = 'sawtooth';
    const hf = ctx.createBiquadFilter(); hf.type = 'lowpass'; hf.frequency.value = 1400;
    const hg = ctx.createGain(); hg.gain.value = 0.12;
    for (let i = 0; i < 40; i++) horn.frequency.setValueAtTime(i % 2 ? 554 : 440, t0 + i * 0.5);
    horn.connect(hf).connect(hg).connect(out);
    out.connect(this.sfx);
    lfo.start(); horn.start();
    this.loops.alarm = { stop: () => { const t = this.t; out.gain.setTargetAtTime(0.0001, t, 0.15); setTimeout(() => { [...oscs, lfo, horn].forEach((o) => { try { o.stop(); } catch (e) {} }); out.disconnect(); }, 900); } };
  }
  alarmStop() { this.loops.alarm?.stop(); this.loops.alarm = null; }

  doorOpen() {
    this._tone(55, 2.2, { type: 'sawtooth', gain: 0.18, slideTo: 90, attack: 0.2 });
    this._noise(2.2, { type: 'bandpass', freq: 400, q: 2, gain: 0.15, attack: 0.2, decay: 2.2, sweepTo: 900 });
    this.metalHit(2.3, 0.35);
    this._noise(0.25, { type: 'highpass', freq: 5000, gain: 0.08, when: 0.05 });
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
    lp.connect(g).connect(this.amb);
    this.ambGain = g;
    const creak = () => {
      if (!this.muted && Math.random() < 0.8) {
        const f0 = 180 + Math.random() * 300;
        this._tone(f0, 1.2 + Math.random(), { type: 'sawtooth', gain: 0.025, slideTo: f0 * (0.7 + Math.random() * 0.6), out: this.amb, attack: 0.3 });
        if (Math.random() < 0.4) this._noise(0.05, { type: 'bandpass', freq: 2500, q: 3, gain: 0.05, out: this.amb, when: 0.4 });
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
  web() {
    for (let i = 0; i < 6; i++) this._noise(0.12, { type: 'bandpass', freq: 600 + i * 150, q: 6, gain: 0.25, when: i * 0.05, sweepTo: 300 });
    this._tone(900, 0.5, { type: 'sine', gain: 0.1, slideTo: 2400, when: 0.05 });
  }
  sting() {
    this._tone(2400, 0.08, { type: 'square', gain: 0.2, slideTo: 600 });
    this._noise(0.4, { type: 'highpass', freq: 2500, gain: 0.3, decay: 0.4, when: 0.03 });
    for (let i = 0; i < 10; i++) this._tone(3000 + Math.random() * 2000, 0.03, { type: 'square', gain: 0.06, when: 0.05 + i * 0.03 });
  }
  cloud() {
    this._noise(1.6, { type: 'bandpass', freq: 2500, q: 0.5, gain: 0.35, attack: 0.05, decay: 1.6, sweepTo: 600 });
    this._noise(0.9, { type: 'lowpass', freq: 400, gain: 0.25, attack: 0.1, decay: 0.9 });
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
}
