// DOM UI: HUD, toast, phone (discoveries log), info panel, quiz panel, menus.
import { ROOMS, POWERS_INFO } from './content.js';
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
    this.abilities = [];  // [{name, type, why, icon, from}]
    this.powers = { dash: 0, web: 0, sting: 0, cloud: 0, shell: 0 };
    this._stam = -1; this._tens = -1;
    this._renderPhone();
    this.renderPowers(this.powers, this.abilities);
    setInterval(() => { const d = new Date(); $('phone-clock').textContent = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }, 1000);
  }

  show(id) { $(id).classList.remove('hidden'); }
  hide(id) { $(id).classList.add('hidden'); }

  // ----- HUD -----
  setRoom(i, room) {
    if (i < 0) { $('room-num').textContent = 'أمام المعرض'; $('room-title').textContent = 'المطاردة الافتتاحية'; return; }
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
  fps(v, dpr) { $('fps').textContent = `${v.toFixed(0)} FPS${dpr ? ` · ×${dpr.toFixed(2)}` : ''}`; }

  // Sprint stamina bar (k = 0..1). Turns red while exhausted; DOM writes only on visible change.
  stamina(k, exhausted, dashing) {
    const v = Math.round(k * 200) / 200;
    const bar = $('stamina');
    if (v !== this._stam) { this._stam = v; bar.firstElementChild.style.width = `${v * 100}%`; }
    bar.classList.toggle('exhausted', exhausted);
    bar.classList.toggle('dash', dashing);
    bar.classList.toggle('full', v >= 1 && !dashing);
  }
  // Monster-proximity tension (0..1): red heartbeat vignette + desaturating edge.
  tension(k) {
    const v = Math.round(k * 50) / 50;
    if (v === this._tens) return;
    this._tens = v;
    const el = $('tension');
    el.style.opacity = v;
    el.classList.toggle('beat', v > 0.55);
  }
  chips(flash, xray) {
    $('chip-flash').classList.toggle('on', flash);
    $('chip-xray').classList.toggle('on', xray);
  }

  // Permanent ability slots (HUD) + "always-active abilities" section (phone). Levels, not counts:
  // an owned ability is never consumed; actives show a recharge sweep, passives are always on.
  renderPowers(levels, abilities) {
    this.powers = levels; this.abilities = abilities;
    this._cd = {};
    const slot = (type) => {
      const info = POWERS_INFO[type], lv = levels[type] || 0;
      const passive = type === 'lung';
      return `<div class="pslot ${lv ? 'owned ready' : 'empty'} ${passive ? 'passive' : ''}" data-type="${type}" title="${info.name}: ${info.desc}${lv ? ' (قدرة دائمة)' : ''}">
        <span class="pkey">${info.key}</span><span class="picon">${info.icon}</span>
        ${lv ? `<span class="pperm">∞</span>${lv > 1 ? `<span class="pnum">${toAr(lv)}</span>` : ''}` : ''}<span class="pcd"></span></div>`;
    };
    $('powers').innerHTML = ['dash', 'web', 'sting', 'cloud', 'shell', 'lung'].map(slot).join('');
    $('phone-power-grid').innerHTML = ['dash', 'web', 'sting', 'cloud', 'shell', 'lung'].map((type) => {
      const info = POWERS_INFO[type], lv = levels[type] || 0;
      const state = !lv ? 'غير مكتسبة' : type === 'lung' ? 'مفعّلة دائماً ✓' : type === 'shell' ? 'تلقائية دائماً ✓' : 'مفعّلة دائماً ✓';
      return `<div class="ppw ${lv ? 'owned' : 'empty'}" data-type="${type}"><b>${info.icon}${lv > 1 ? ` <em>م${toAr(lv)}</em>` : ''}</b><span>${info.name}</span><small>${info.key}</small><i class="pstate">${state}</i></div>`;
    }).join('');
    $('phone-abilities').innerHTML = abilities.length
      ? abilities.slice().reverse().map((a) => `<li><span class="badge">${POWERS_INFO[a.type].icon}</span><div><div class="nm">${a.name} <span class="perm-tag">دائمة</span></div><div class="gp">من ${a.from}: ${a.why}</div></div></li>`).join('')
      : '<li class="locked"><div class="gp">شرّح المعروضات بالنقر عليها لتكسب قدرات دائمة.</div></li>';
  }
  // Per-frame recharge display (quantised so the DOM is touched only when something visibly changes).
  updateCooldowns(levels, cd, cdMax, force = false) {
    for (const type of ['dash', 'web', 'sting', 'cloud', 'shell']) {
      if (!levels[type]) continue;
      const k = cd[type] > 0 ? Math.min(1, cd[type] / cdMax(type)) : 0;
      const secs = Math.ceil(cd[type]);
      const key = Math.round(k * 72) + ':' + secs;
      if (!force && this._cd[type] === key) continue;
      this._cd[type] = key;
      const el = document.querySelector(`#powers .pslot[data-type="${type}"]`);
      if (el) {
        el.style.setProperty('--cd', k.toFixed(3));
        el.classList.toggle('ready', k === 0);
        el.querySelector('.pcd').textContent = k > 0 ? toAr(secs) : '';
      }
      const ph = document.querySelector(`#phone-power-grid .ppw[data-type="${type}"] .pstate`);
      if (ph) ph.textContent = k > 0 ? `تُشحن ${toAr(secs)} ث` : type === 'shell' ? 'تلقائية دائماً ✓' : 'مفعّلة دائماً ✓';
    }
  }
  pulsePower(type) {
    const el = document.querySelector(`#powers .pslot[data-type="${type}"]`);
    if (!el) return;
    el.classList.remove('fire'); void el.offsetWidth; el.classList.add('fire');
  }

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

  // ----- Info panel: layered dissection stepper -----
  // steps: [{ title, icon, html }]; onStep(i) is called when a layer is revealed; onClose(completed) at the end.
  openInfo(ex, { steps, onStep, onClose }) {
    this.modal = 'info';
    $('info-tag').textContent = ex.group;
    $('info-title').textContent = ex.name;
    $('info-sci').textContent = ex.sci || '';
    let i = 0;
    const render = () => {
      $('info-steps').innerHTML = steps.map((st, k) => `<li class="${k < i ? 'done' : k === i ? 'cur' : ''}"><span>${st.icon}</span>${st.title}</li>`).join('');
      $('info-steps').classList.toggle('hidden', steps.length < 2);
      $('info-body').innerHTML = steps[i].html;
      const last = i === steps.length - 1;
      const next = $('btn-info-next');
      next.classList.toggle('hidden', last);
      if (!last) next.textContent = `🔪 ${steps[i + 1].title}`;
      $('btn-info-close').classList.toggle('hidden', !last);
    };
    $('btn-info-next').onclick = () => {
      if (i >= steps.length - 1) return;
      i++;
      this.audio.scalpel();
      onStep?.(i);
      render();
    };
    $('btn-info-close').onclick = () => { this.audio.click(); this.hide('screen-info'); this.modal = null; onClose(true); };
    render();
    this.show('screen-info');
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

  // ----- Victory summary -----
  winSummary({ time, acc, deaths, found, total, dissected, powersUsed, answered, abilities }) {
    $('win-stats').innerHTML = `
      <div><b>${time}</b>الزمن</div>
      <div><b>${toAr(acc)}٪</b>دقة الإجابات</div>
      <div><b>${toAr(answered)}</b>إجابات</div>
      <div><b>${toAr(deaths)}</b>مرات الإمساك بك</div>
      <div><b>${toAr(found)}/${toAr(total)}</b>المكتشفات</div>
      <div><b>${toAr(dissected)}</b>عينات مشرّحة</div>
      <div><b>${toAr(powersUsed)}</b>قدرات استُخدمت</div>
      <div><b>${toAr(abilities.length)}</b>قدرات مكتسبة</div>
      <div><b>${acc >= 85 ? '🏅' : acc >= 60 ? '🥈' : '📘'}</b>${acc >= 85 ? 'عالم مفصليات' : acc >= 60 ? 'مستكشف جيد' : 'راجع الفصل'}</div>`;
    $('win-abilities').innerHTML = abilities.length
      ? abilities.map((a) => `<span title="${a.why}">${POWERS_INFO[a.type].icon} ${a.name}</span>`).join('')
      : '<span class="muted">لم تكتسب قدرات هذه المرة: شرّح العينات في المحاولة القادمة.</span>';
  }
}
