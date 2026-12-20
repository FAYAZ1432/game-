// Professor Youssef's voice: Arabic (فصحى) speech behind a swappable engine layer.
//
//  Voice (the game-facing API, unchanged: speak / stop / pause / setMuted / setVolume / available / speaking)
//    └─ engine: any object with { name, ready: Promise<bool>, available, lang, voiceName, list(),
//                                  speak(text, {rate, pitch, volume}) -> Promise<'end'|'error'|'cancel'>,
//                                  cancel(), pause(), resume() }
//       BrowserTTS (default) - Web Speech API with an Arabic system voice only (ar-SA first, then any ar-*,
//                              natural/online voices preferred). It never reads Arabic with a non-Arabic
//                              voice: without one it reports unavailable and the game shows subtitles only.
//       A future engine (pre-recorded clips, a local TTS server...) only has to implement the same shape and
//       be passed to `voice.setEngine(engine)`; main.js does not change. No paid service, no keys.
//
// Speech quality: the line is split into sentences / clauses and spoken one by one (Chrome cuts long
// utterances off after ~15 s) with natural pauses; emoji are stripped, key names, digits and symbols are
// read as Arabic words. Two tones: calm and serious (default) and tense (urgent / danger).
// Failure handling: an error or a stall (no 'end' within a generous time per character) cancels the line and
// ends it cleanly; after 3 consecutive failures the voice switches itself off for the session (subtitles stay).

const KEY_WORDS = [
  [/\bCtrl\b/g, 'كنترول'],
  [/\bShift\b/g, 'شِفت'],
  [/\bSpace\b/g, 'المسافة'],
  [/\bWASD\b/g, 'مفاتيح الحركة'],
  [/\bQ\b/g, 'كيو'],
  [/\bF\b/g, 'إف'],
  [/\bX\b/g, 'إكس'],
  [/\bM\b/g, 'إم'],
  [/\bE\b/g, 'إي'],
  [/\bCCTV\b/gi, 'كاميرات المراقبة'],
];
const SYMBOLS = [
  [/[«»"“”()[\]{}]/g, ' '],
  [/[·•|]/g, '، '],
  [/\s*[-–—]\s*/g, '، '],
  [/%|٪/g, ' بالمئة'],
  [/\//g, ' من '],
  [/…|\.{3}/g, '، '],
];
const DIGITS = '٠١٢٣٤٥٦٧٨٩';
const ONES = ['صفر', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة', 'عشرة'];
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}\u{20E3}]/gu;

// Arabic-Indic digits -> Latin, then small numbers -> words (larger ones are left to the engine).
function normalize(text) {
  let t = String(text).replace(EMOJI, '');
  t = t.replace(/[٠-٩]/g, (d) => String(DIGITS.indexOf(d)));
  for (const [re, w] of KEY_WORDS) t = t.replace(re, w);
  for (const [re, w] of SYMBOLS) t = t.replace(re, w);
  t = t.replace(/\b(\d{1,2})\b/g, (m, n) => (+n <= 10 ? ONES[+n] : m));
  return t.replace(/\s+/g, ' ').replace(/\s+([،.؟!:؛])/g, '$1').replace(/(،\s*){2,}/g, '، ').trim();
}

// Sentences first; a sentence longer than ~140 chars is split again at commas.
function chunk(text) {
  const out = [];
  const sentences = text.split(/(?<=[.؟!؛:])\s+/);
  for (const s of sentences) {
    if (!s.trim()) continue;
    if (s.length <= 140) { out.push({ text: s.trim(), pause: /[؟!]$/.test(s) ? 320 : 260 }); continue; }
    let buf = '';
    for (const part of s.split(/(?<=،)\s*/)) {
      if (buf && (buf + part).length > 140) { out.push({ text: buf.trim(), pause: 170 }); buf = ''; }
      buf += part + ' ';
    }
    if (buf.trim()) out.push({ text: buf.trim(), pause: 260 });
  }
  // A fragment of one or two words ("هنا:", "الآن!") is merged into its neighbour: said alone it sounds
  // clipped and unclear.
  for (let i = 0; i < out.length; i++) {
    if (out.length < 2 || out[i].text.length >= 12) continue;
    if (i < out.length - 1) { out[i + 1].text = `${out[i].text} ${out[i + 1].text}`; out.splice(i, 1); i--; }
    else { out[i - 1].text = `${out[i - 1].text} ${out[i].text}`; out[i - 1].pause = out[i].pause; out.splice(i, 1); }
  }
  return out;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Default engine: the browser's Web Speech API, Arabic voices only ----------
export class BrowserTTS {
  constructor() {
    this.name = 'browser';
    this.synth = typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;
    this.voice = null;
    this._all = [];
    this._cur = null;
    this.ready = this._init();
  }
  get available() { return !!(this.synth && this.voice); }
  get lang() { return this.voice?.lang || 'ar-SA'; }
  get voiceName() { return this.voice?.name || ''; }
  list() { return this._all.filter((v) => /^ar([-_]|$)/i.test(v.lang || '')).map((v) => ({ name: v.name, lang: v.lang, local: v.localService, chosen: v === this.voice })); }

  // Voices load late (Chrome fires 'voiceschanged', Safari sometimes never does): poll as well, 3 s max.
  _init() {
    if (!this.synth) return Promise.resolve(false);
    return new Promise((resolve) => {
      let done = false;
      const finish = () => { if (done) return; if (this._pick() || Date.now() - t0 > 3000) { done = true; clearInterval(iv); resolve(this.available); } };
      const t0 = Date.now();
      const iv = setInterval(finish, 150);
      if (this.synth.addEventListener) this.synth.addEventListener('voiceschanged', () => { this._pick(); finish(); });
      else this.synth.onvoiceschanged = () => { this._pick(); finish(); };
      finish();
    });
  }
  // Score Arabic voices: Saudi > Gulf > any Arabic; natural / online (Edge, Google) > local; male names
  // (an old professor) get a small bonus. Non-Arabic voices are never candidates.
  _pick() {
    this._all = this.synth.getVoices() || [];
    const ar = this._all.filter((v) => /^ar([-_]|$)/i.test(v.lang || ''));
    if (!ar.length) { this.voice = null; return false; }
    const score = (v) => {
      let s = 0;
      if (/^ar[-_]SA/i.test(v.lang)) s += 40;
      else if (/^ar[-_](AE|KW|QA|BH|OM)/i.test(v.lang)) s += 25;
      else if (/^ar[-_](EG|JO|LB|SY)/i.test(v.lang)) s += 12;
      if (/natural|online|neural|google|premium|enhanced/i.test(v.name)) s += 30;
      if (/hamed|naayf|majed|maged|fahed|tarik|shakir|omar|male/i.test(v.name)) s += 8;
      if (v.localService) s += 2;
      return s;
    };
    this.voice = ar.slice().sort((a, b) => score(b) - score(a))[0];
    return true;
  }

  speak(text, { rate = 0.9, pitch = 0.85, volume = 0.8 } = {}) {
    if (!this.available) return Promise.resolve('error');
    return new Promise((resolve) => {
      const u = new SpeechSynthesisUtterance(text);
      u.voice = this.voice; u.lang = this.voice.lang;
      u.rate = rate; u.pitch = pitch; u.volume = volume;
      let settled = false;
      // Stall guard: ~110 ms per character at rate 1, plus slack (some engines never fire onend).
      const guard = setTimeout(() => fin('error'), 2500 + (text.length * 110) / rate);
      const fin = (r) => { if (settled) return; settled = true; clearTimeout(guard); if (this._cur === u) this._cur = null; resolve(r); };
      u.onend = () => fin('end');
      u.onerror = (e) => fin(e && (e.error === 'interrupted' || e.error === 'canceled') ? 'cancel' : 'error');
      this._cur = u;
      try { this.synth.resume(); this.synth.speak(u); } catch (e) { fin('error'); }
    });
  }
  cancel() { this._cur = null; try { this.synth?.cancel(); } catch (e) { /* ignore */ } }
  pause() { try { this.synth?.pause(); } catch (e) { /* ignore */ } }
  resume() { try { this.synth?.resume(); } catch (e) { /* ignore */ } }
}

// ---------- Pre-recorded engine: natural Arabic clips rendered offline (tools/gen-voice.py, Piper) ----------
// audio/voice/manifest.json maps a hash of each normalised sentence to { f: file, d: seconds, e: mouth
// envelope (25 values per second, 0..9) }. Played with an <audio> element: no keys, no service, offline.
export const speechKey = (text) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
};
export class ClipTTS {
  constructor(base = './audio/voice/') {
    this.name = 'clips';
    this.base = base;
    this.map = null;
    this.el = typeof Audio !== 'undefined' ? new Audio() : null;
    if (this.el) this.el.preload = 'auto';
    this._cur = null; this._env = null;
    this.ready = fetch(base + 'manifest.json').then((r) => (r.ok ? r.json() : null)).then((m) => { this.map = m?.clips || null; this.voiceName = m?.voice || 'تسجيلات'; return !!this.map; }).catch(() => false);
  }
  get available() { return !!(this.map && this.el); }
  get lang() { return 'ar'; }
  list() { return this.available ? [{ name: this.voiceName, lang: 'ar', local: true, chosen: true }] : []; }
  has(text) { return !!this.map?.[speechKey(text)]; }
  speak(text, { volume = 0.8, rate = 1 } = {}) {
    const c = this.map?.[speechKey(text)];
    if (!c) return Promise.resolve('error');
    return new Promise((resolve) => {
      const el = this.el;
      let done = false;
      const fin = (r) => { if (done) return; done = true; clearTimeout(guard); el.onended = el.onerror = null; if (this._cur === fin) { this._cur = null; this._env = null; } resolve(r); };
      const guard = setTimeout(() => fin('error'), (c.d / rate + 4) * 1000);
      this._cur = fin; this._env = c.e || null;
      el.onended = () => fin('end'); el.onerror = () => fin('error');
      el.src = this.base + c.f; el.volume = Math.min(1, volume); el.playbackRate = rate;
      const pr = el.play(); if (pr?.catch) pr.catch(() => fin('error'));
    });
  }
  // Mouth opening 0..1 now (from the clip's envelope), or null when nothing plays.
  level() {
    if (!this._cur || !this._env || this.el.paused) return null;
    const v = this._env.charCodeAt(Math.min(this._env.length - 1, Math.floor(this.el.currentTime * 25))) - 48;
    return Math.max(0, Math.min(9, v)) / 9;
  }
  cancel() { const f = this._cur; try { this.el?.pause(); } catch (e) { /* ignore */ } if (f) f('cancel'); }
  pause() { try { this.el?.pause(); } catch (e) { /* ignore */ } }
  resume() { if (this._cur) { const p = this.el.play(); if (p?.catch) p.catch(() => {}); } }
}
// Clips first (natural recorded voice), the browser's Arabic system voice for any sentence not recorded
// (lines built at run time). A sentence neither can say makes the whole line subtitles-only.
export class HybridTTS {
  constructor() {
    this.name = 'hybrid';
    this.clips = new ClipTTS();
    this.browser = new BrowserTTS();
    this.synth = this.browser.synth;
    this.ready = Promise.all([this.clips.ready, this.browser.ready]).then(([a, b]) => a || b);
    this._on = null;
  }
  get available() { return this.clips.available || this.browser.available; }
  get lang() { return 'ar'; }
  get voiceName() { return this.clips.available ? `${this.clips.voiceName}${this.browser.available ? ' + ' + this.browser.voiceName : ''}` : this.browser.voiceName; }
  list() { return [...this.clips.list(), ...this.browser.list()]; }
  canSay(text) { return this.clips.has(text) || this.browser.available; }
  speak(text, o) { this._on = this.clips.has(text) ? this.clips : this.browser; this._bT = performance.now(); return this._on.speak(text, o); }
  level() {
    if (this._on === this.clips) return this.clips.level();
    if (this._on === this.browser && this.browser._cur) { const t = (performance.now() - this._bT) / 1000; return 0.35 + 0.5 * Math.abs(Math.sin(t * 15) * Math.sin(t * 4.7 + 1)); }
    return null;
  }
  cancel() { this.clips.cancel(); this.browser.cancel(); this._on = null; }
  pause() { this._on?.pause(); }
  resume() { this._on?.resume(); }
}

// ---------- The game-facing voice ----------
export class Voice {
  constructor(engine = new HybridTTS()) {
    this.volume = 0.8;
    this.muted = false;
    this.failed = false;       // switched off after repeated engine failures (subtitles only)
    this._fails = 0;
    this._line = 0;            // id of the line being spoken; stale chunks / callbacks are dropped
    this._speaking = false;
    this._paused = false;
    this.setEngine(engine);
    // Autoplay policies: some browsers drop speech until the first user gesture. Prime the engine once.
    if (typeof window !== 'undefined') {
      const unlock = () => {
        window.removeEventListener('pointerdown', unlock, true); window.removeEventListener('keydown', unlock, true);
        const c = this.engine.clips;
        if (c?.el && !c._cur) { try { c.el.src = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA='; const p = c.el.play(); if (p?.catch) p.catch(() => {}); } catch (e) { /* ignore */ } }
        if (this.engine.synth && (this.engine.browser || this.engine).available) { try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; u.lang = 'ar-SA'; this.engine.synth.speak(u); } catch (e) { /* ignore */ } }
      };
      window.addEventListener('pointerdown', unlock, true); window.addEventListener('keydown', unlock, true);
    }
  }
  setEngine(engine) {
    this.stop();
    this.engine = engine;
    this._readyDone = false;
    this.ready = Promise.resolve(engine.ready).then((ok) => { this._readyDone = true; return !!ok; });
  }

  get available() { return !this.failed && !!this.engine?.available; }
  get speaking() { return this._speaking; }
  get voiceName() { return this.engine?.voiceName || ''; }
  // For the settings panel / test page: 'ok' | 'loading' | 'none' (no Arabic voice) | 'failed' | 'unsupported'
  status() {
    if (this.failed) return 'failed';
    if (!this.engine) return 'unsupported';
    if (this.engine.name === 'browser' && !this.engine.synth) return 'unsupported';
    if (this.engine.name === 'hybrid' && !this.engine.synth && !this.engine.clips.available && this._readyDone) return 'unsupported';
    if (this.engine.available) return 'ok';
    return this._readyDone ? 'none' : 'loading';
  }
  voices() { return this.engine?.list?.() || []; }

  // Speaks one line; onEnd fires once when it finishes, fails or is cut. Returns false when nothing will be
  // spoken (no Arabic voice, muted, failed): the caller then shows the subtitle for its reading time.
  speak(text, { urgent = false, onEnd = null } = {}) {
    if (!this.available || this.muted || this.volume <= 0.01) return false;
    const t = normalize(text);
    const parts = chunk(t);
    if (!parts.length) return false;
    if (this.engine.canSay && !parts.every((p) => this.engine.canSay(p.text))) return false;
    this.stop();
    const id = ++this._line;
    this._speaking = true;
    // Calm, grave professor by default; faster and a little higher, with shorter pauses, in danger.
    const rate = urgent ? 1.04 : 0.9, pitch = urgent ? 0.95 : 0.82, pk = urgent ? 0.55 : 1;
    (async () => {
      let ok = true;
      for (let i = 0; i < parts.length; i++) {
        if (id !== this._line) return;
        while (this._paused && id === this._line) await sleep(100);
        const r = await this.engine.speak(parts[i].text, { rate, pitch, volume: Math.min(1, this.volume) });
        if (id !== this._line || r === 'cancel') return;
        if (r === 'error') { ok = false; break; }
        if (i < parts.length - 1) await sleep(parts[i].pause * pk);
      }
      if (id !== this._line) return;
      if (ok) this._fails = 0;
      else {
        this.engine.cancel();
        if (++this._fails >= 3) { this.failed = true; console.warn('[voice] Arabic speech keeps failing: subtitles only for this session.'); }
      }
      this._speaking = false;
      onEnd?.();
    })();
    return true;
  }

  stop() {
    this._line++;
    this._speaking = false;
    this._paused = false;
    this.engine?.cancel();
  }
  // Menus / phone / dissection panel open: the line waits with the game.
  pause(on) {
    if (on === this._paused || !this._speaking) return;
    this._paused = on;
    if (on) this.engine.pause(); else this.engine.resume();
  }
  setMuted(m) { this.muted = m; if (m) this.stop(); }
  // Mouth opening 0..1 of the line being spoken (lip sync), or null.
  level() { return this._speaking && !this._paused ? (this.engine.level?.() ?? null) : null; }
  setVolume(v) { this.volume = v; }
}

export const VOICE_TEST_LINE = 'مرحباً بك في المتحف. استمع إليّ جيداً، فهناك الكثير من الأسرار التي يجب أن تكتشفها قبل أن تتمكن من الخروج.';
export { normalize as normalizeSpeech, chunk as chunkSpeech };
