// DOM UI: HUD, toast, phone (discoveries log), info panel, quiz panel, menus.
import { ROOMS } from './content.js';
import { ROOM } from './config.js';
import { toAr, shuffle } from './util.js';

const $ = (id) => document.getElementById(id);
const LETTERS = ['أ', 'ب', 'ج', 'د'];

export class UI {
  constructor(audio) {
    this.audio = audio;
    this.modal = null; // 'info' | 'quiz' | 'settings' | 'pause' | 'dead' | 'win' | 'title'
    this.phoneOpen = false;
    this._toastT = 0;
    this.allExhibits = ROOMS.flatMap((r, ri) => r.exhibits.map((e) => ({ ...e, room: ri })));
    this.discovered = new Set();
    this._renderPhone();
    setInterval(() => { const d = new Date(); $('phone-clock').textContent = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }, 1000);
  }

  show(id) { $(id).classList.remove('hidden'); }
  hide(id) { $(id).classList.add('hidden'); }

  // ----- HUD -----
  setRoom(i, room) {
    const last = i >= ROOM.COUNT;
    $('room-num').textContent = last ? 'خارج المعرض' : `الغرفة ${toAr(i + 1)} / ${toAr(ROOM.COUNT)}`;
    $('room-title').textContent = last ? 'اهرب بعيداً!' : ROOMS[i].title;
  }
  setObjectives(list) {
    $('objectives').innerHTML = list.map((o) => `<li class="${o.state}">${o.text}</li>`).join('');
  }
  hint(text) {
    const h = $('interact-hint');
    if (text) { h.textContent = text; h.classList.add('show'); $('crosshair').classList.add('active'); }
    else { h.classList.remove('show'); $('crosshair').classList.remove('active'); }
  }
  toast(text, ms = 2600) {
    const t = $('toast');
    t.textContent = text;
    t.classList.add('show');
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => t.classList.remove('show'), ms);
  }
  chase(on) {
    $('alarm-overlay').classList.toggle('on', on);
    $('chase-banner').classList.toggle('hidden', !on);
  }
  flash(alpha = 0.6) {
    const f = $('flash');
    f.style.transition = 'none'; f.style.opacity = alpha;
    requestAnimationFrame(() => { f.style.transition = 'opacity 0.6s'; f.style.opacity = 0; });
  }
  setMuteIcon(m) { $('btn-mute').textContent = m ? '🔇' : '🔊'; $('btn-pause-mute').textContent = m ? 'تشغيل الصوت' : 'كتم الصوت'; }
  fps(v) { $('fps').textContent = `${v.toFixed(0)} FPS`; }

  // ----- Phone -----
  discover(ex) {
    if (this.discovered.has(ex.id)) return false;
    this.discovered.add(ex.id);
    this._renderPhone(ex.id);
    const ping = $('phone-ping');
    ping.textContent = `📱 أُضيف إلى السجل: ${ex.name}`;
    ping.classList.remove('hidden');
    clearTimeout(this._pingT);
    this._pingT = setTimeout(() => ping.classList.add('hidden'), 2600);
    return true;
  }
  resetDiscoveries() { this.discovered.clear(); this._renderPhone(); }
  _renderPhone(newId) {
    const total = this.allExhibits.length, n = this.discovered.size;
    $('phone-count').textContent = `${toAr(n)} / ${toAr(total)}`;
    $('phone-progress').firstElementChild.style.width = `${(n / total) * 100}%`;
    const found = this.allExhibits.filter((e) => this.discovered.has(e.id));
    const locked = this.allExhibits.filter((e) => !this.discovered.has(e.id));
    $('phone-list').innerHTML = [
      ...found.reverse().map((e) => `<li class="${e.id === newId ? 'new' : ''}"><div class="badge">${e.icon}</div><div><div class="nm">${e.name}</div><div class="gp">${e.group} · الغرفة ${toAr(e.room + 1)}</div></div></li>`),
      ...locked.map((e) => `<li class="locked"><div class="badge">❔</div><div><div class="nm">غير مكتشف</div><div class="gp">الغرفة ${toAr(e.room + 1)}</div></div></li>`),
    ].join('');
  }
  togglePhone(force) {
    this.phoneOpen = force ?? !this.phoneOpen;
    $('phone').classList.toggle('open', this.phoneOpen);
    $('phone').setAttribute('aria-hidden', String(!this.phoneOpen));
    this.audio.phone(this.phoneOpen);
    if (this.phoneOpen) $('phone-ping').classList.add('hidden');
  }

  // ----- Info panel -----
  openInfo(ex, onClose) {
    this.modal = 'info';
    $('info-tag').textContent = ex.group;
    $('info-title').textContent = ex.name;
    $('info-sci').textContent = ex.sci || '';
    $('info-points').innerHTML = ex.points.map((p) => `<li>${p}</li>`).join('');
    this.show('screen-info');
    $('btn-info-close').onclick = () => { this.audio.click(); this.hide('screen-info'); this.modal = null; onClose(); };
  }

  // ----- Quiz -----
  // questions: [{q,o,a,e}] (correct option at index a). Options are reshuffled on each show.
  openQuiz(title, questions, { onDone, onClose, stats }) {
    this.modal = 'quiz';
    const queue = questions.map((q, i) => ({ ...q, id: i, tries: 0 }));
    const total = queue.length;
    let solved = 0;
    $('quiz-room').textContent = title;
    const dots = () => { $('quiz-dots').innerHTML = Array.from({ length: total }, (_, i) => `<i class="${i < solved ? 'ok' : i === solved ? 'cur' : ''}"></i>`).join(''); };
    const render = () => {
      const cur = queue[0];
      dots();
      $('quiz-progress').textContent = `سؤال ${toAr(solved + 1)} من ${toAr(total)}`;
      $('quiz-question').textContent = cur.q;
      const opts = shuffle(cur.o.map((text, i) => ({ text, correct: i === cur.a })));
      $('quiz-options').innerHTML = '';
      $('quiz-feedback').className = 'hidden';
      $('btn-quiz-next').classList.add('hidden');
      opts.forEach((o, i) => {
        const b = document.createElement('button');
        b.className = 'opt';
        b.innerHTML = `<span class="key">${LETTERS[i]}</span><span>${o.text}</span>`;
        b.onclick = () => answer(o, b, opts);
        $('quiz-options').appendChild(b);
      });
    };
    const answer = (o, btn, opts) => {
      const cur = queue[0];
      [...$('quiz-options').children].forEach((b, i) => { b.disabled = true; if (opts[i].correct) b.classList.add('correct'); });
      const fb = $('quiz-feedback');
      stats.answered++;
      if (o.correct) {
        if (cur.tries === 0) stats.firstTry++;
        this.audio.correct();
        fb.className = 'good';
        fb.innerHTML = `✔ إجابة صحيحة. ${cur.e}`;
        queue.shift();
        solved++;
      } else {
        cur.tries++;
        this.audio.wrong();
        btn.classList.add('wrong');
        fb.className = 'bad';
        fb.innerHTML = `✘ إجابة غير صحيحة. ${cur.e}<br><small>سيعود هذا السؤال لاحقاً.</small>`;
        queue.push(queue.shift());
      }
      const nb = $('btn-quiz-next');
      nb.textContent = queue.length ? 'السؤال التالي' : 'افتح الباب 🔓';
      nb.classList.remove('hidden');
      nb.onclick = () => {
        this.audio.click();
        if (!queue.length) { this.hide('screen-quiz'); this.modal = null; onDone(); }
        else render();
      };
    };
    $('btn-quiz-close').onclick = () => { this.audio.click(); this.hide('screen-quiz'); this.modal = null; onClose(); };
    render();
    this.show('screen-quiz');
  }
}
