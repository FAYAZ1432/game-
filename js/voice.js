// Professor Youssef's voice: Arabic text-to-speech through the browser's Web Speech API. It picks an Arabic
// system voice (Saudi Arabic first, then any ar-* voice: Windows "Naayf"/"Hamed", macOS "Majed", Android
// Google TTS, Edge's natural voices). Without an Arabic voice nothing is spoken and the game keeps its radio
// murmur under the Arabic subtitles. Emoji are stripped and key names are read out in Arabic.
const KEY_WORDS = [
  [/\bCtrl\b/g, 'كنترول'],
  [/\bShift\b/g, 'شِفت'],
  [/\bSpace\b/g, 'المسافة'],
  [/\bQ\b/g, 'كيو'],
  [/\bF\b/g, 'إف'],
  [/\bX\b/g, 'إكس'],
  [/\bM\b/g, 'إم'],
];
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu;

export class Voice {
  constructor() {
    this.synth = typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;
    this.voice = null;
    this.volume = 0.8;
    this.muted = false;
    this._u = null;          // the utterance being spoken (stale callbacks from cancelled ones are ignored)
    this._paused = false;
    if (!this.synth) return;
    const pick = () => {
      const all = this.synth.getVoices() || [];
      const ar = all.filter((v) => /^ar([-_]|$)/i.test(v.lang || ''));
      const male = /naayf|hamed|majed|maged|fahed|tarik|shakir|male/i;
      this.voice = ar.find((v) => /^ar[-_]SA/i.test(v.lang) && male.test(v.name))
        || ar.find((v) => /^ar[-_]SA/i.test(v.lang))
        || ar.find((v) => male.test(v.name))
        || ar[0] || null;
    };
    pick();
    if (this.synth.addEventListener) this.synth.addEventListener('voiceschanged', pick);
    else this.synth.onvoiceschanged = pick;
  }

  get available() { return !!(this.synth && this.voice); }
  get speaking() { return !!this._u; }

  // Speaks one line; onEnd fires once when it finishes (or fails). Returns false when nothing is spoken.
  speak(text, { urgent = false, onEnd = null } = {}) {
    if (!this.available || this.muted || this.volume <= 0.01) return false;
    this.stop();
    let t = String(text).replace(EMOJI, '');
    for (const [re, w] of KEY_WORDS) t = t.replace(re, w);
    t = t.replace(/\s+/g, ' ').trim();
    if (!t) return false;
    const u = new SpeechSynthesisUtterance(t);
    u.voice = this.voice;
    u.lang = this.voice.lang;
    u.rate = urgent ? 1.05 : 0.93;
    u.pitch = urgent ? 0.9 : 0.82;
    u.volume = Math.max(0, Math.min(1, this.volume));
    const done = () => { if (this._u !== u) return; this._u = null; onEnd?.(); };
    u.onend = done;
    u.onerror = done;
    this._u = u;
    this._paused = false;
    try {
      this.synth.resume();            // a paused engine would queue the line silently
      this.synth.speak(u);
    } catch (e) { this._u = null; return false; }
    return true;
  }

  stop() {
    if (!this.synth) return;
    this._u = null;
    this._paused = false;
    try { this.synth.cancel(); } catch (e) { /* ignore */ }
  }
  // Menus / phone / dissection panel open: the line waits with the game.
  pause(on) {
    if (!this.synth || on === this._paused || !this._u) return;
    this._paused = on;
    try { if (on) this.synth.pause(); else this.synth.resume(); } catch (e) { /* ignore */ }
  }
  setMuted(m) { this.muted = m; if (m) this.stop(); }
  setVolume(v) { this.volume = v; }
}
