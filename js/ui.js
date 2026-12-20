// DOM UI: HUD (objectives, tools, hints, stamina), subtitles + cinematic bars, final-fight HUD
// (boss bar, health, abilities, vibration ring), the modern phone (discoveries with their Biology 1
// properties, messages from the teacher, abilities only during the final fight), the PC database
// window, dissection panel, quiz panel and menus. DOM writes are quantised so nothing churns per frame.
import { POWERS_INFO, POWER_ORDER, groupFacts, TEACHER } from './content.js';
import { roomsOf, chapterCount, chapter, isCampaign } from './chapters.js';
import { ROOM } from './config.js';
import { toAr, shuffle, clamp } from './util.js';

const $ = (id) => document.getElementById(id);
const LETTERS = ['أ', 'ب', 'ج', 'د'];
const clock = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const timecode = () => new Date().toTimeString().slice(0, 8);

export class UI {
  constructor(audio) {
    this.audio = audio;
    this.modal = null; // 'info' | 'quiz' | 'pc' | 'phone' | 'settings' | 'pause' | 'dead' | 'win' | 'title'
    this.phoneOpen = false;
    this._toastT = 0;
    this.discovered = new Set();
    this.setChapter();
    this.order = [];          // discovery order (newest last)
    this.msgs = []; this.unread = 0;
    this.tab = 'found';
    this._stam = -1; this._tens = -1; this._hp = -1; this._boss = -1; this._ab = {};
    this._renderPhone();
    $('phone-tabs').addEventListener('click', (e) => { const t = e.target.closest('button')?.dataset.tab; if (t) { this.audio.click(); this.phoneTab(t); } });
    $('phone-list').addEventListener('click', (e) => { const li = e.target.closest('li[data-id]'); if (li) { this.audio.keyClick(); this._detail(li.dataset.id); } });
    $('phone-back').onclick = () => { this.audio.click(); this.phoneTab('found'); };
    setInterval(() => { $('phone-clock').textContent = clock(); }, 1000);
    $('phone-clock').textContent = clock();
  }

  // The exhibits catalogue (phone, PCs) follows the chapter being played.
  setChapter() {
    this.allExhibits = roomsOf().flatMap((r, ri) => r.exhibits.map((e) => ({ ...e, room: ri })));
    this.byId = new Map(this.allExhibits.map((e) => [e.id, e]));
    this.discovered.clear(); this.order = [];
  }

  show(id) { $(id).classList.remove('hidden'); }
  hide(id) { $(id).classList.add('hidden'); }

  // ----- HUD -----
  setRoom(i) {
    let num, title;
    if (i < 0) { num = 'أمام المعرض'; title = 'المطاردة الافتتاحية'; }
    else if (i === 0) { num = `${isCampaign() ? 'القاعة المركزية' : chapter().wing} · ${toAr(1)} / ${toAr(chapterCount())}`; title = roomsOf()[0].title; }
    else if (i < chapterCount()) { num = `الفصل ${toAr(chapter().id)} · الممر ${toAr(i + 1)} / ${toAr(chapterCount())}`; title = roomsOf()[i].title; }
    else if (i < ROOM.COUNT) { num = chapter().wing; title = 'مصعد الشحن'; }
    else if (i === ROOM.COUNT) { num = 'القاعة الكبرى'; title = 'المواجهة الأخيرة'; }
    else { num = 'خارج المعرض'; title = 'النجاة'; }
    $('room-num').textContent = num;
    $('room-title').textContent = title;
  }
  setObjectives(list) { $('objectives').innerHTML = list.map((o) => `<li class="${o.state}">${o.text}</li>`).join(''); }
  hint(text) {
    if (text === this._hintText) return;
    this._hintText = text;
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
  // Alarm lighting cue (red pulse at the screen edges): no text, the room itself warns you.
  chase(on) { $('alarm-overlay').classList.toggle('on', on); }
  flash(alpha = 0.6) {
    const f = $('flash');
    f.style.transition = 'none'; f.style.opacity = alpha;
    requestAnimationFrame(() => { f.style.transition = 'opacity 0.6s'; f.style.opacity = 0; });
  }
  hurtFlash(alpha = 0.8) {
    const f = $('hurt');
    f.style.transition = 'none'; f.style.opacity = alpha;
    requestAnimationFrame(() => { f.style.transition = 'opacity 0.9s'; f.style.opacity = 0; });
  }
  setMuteIcon(m) { $('btn-mute').textContent = m ? '🔇' : '🔊'; $('btn-pause-mute').textContent = m ? 'تشغيل الصوت' : 'كتم الصوت'; }
  fps(v, dpr) { $('fps').textContent = `${v.toFixed(0)} FPS${dpr ? ` · ×${dpr.toFixed(2)}` : ''}`; }

  stamina(k, exhausted, dashing) {
    const v = Math.round(k * 200) / 200;
    const bar = $('stamina');
    if (v !== this._stam) { this._stam = v; bar.firstElementChild.style.width = `${v * 100}%`; }
    bar.classList.toggle('exhausted', exhausted);
    bar.classList.toggle('dash', dashing);
    bar.classList.toggle('full', v >= 1 && !dashing);
  }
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
  crouch(on) { $('chip-crouch').classList.toggle('on', on); document.body.classList.toggle('crouched', on); }
  // Stealth meter while it prowls the corridor: k = its awareness of you (0..1);
  // mode: null (hidden) | 'calm' | 'suspect' | 'hunt' | 'lost' | 'camo' (final fight: camouflaged).
  stealth(k, mode) {
    const el = $('stealth');
    if (!mode) { if (this._stM) { el.classList.add('hidden'); this._stM = null; } return; }
    const v = Math.round(clamp(k, 0, 1) * 40) / 40;
    if (mode !== this._stM) {
      this._stM = mode;
      el.classList.remove('hidden');
      el.dataset.mode = mode;
      $('stealth-t').textContent = '';   // no words: the eye, its colour and the bar say it all
    }
    if (v !== this._stK) { this._stK = v; el.style.setProperty('--k', v.toFixed(3)); }
  }
  tools({ knife = false, hook = false, key = false } = {}) {
    $('chip-knife').classList.toggle('hidden', !knife);
    $('chip-hook').classList.toggle('hidden', !hook);
    $('chip-key').classList.toggle('hidden', !key);
  }

  // ----- Dialogue & cinematics -----
  subtitle(name, text, { skip = true, urgent = false } = {}) {
    const el = $('subtitle');
    if (!text) { el.classList.add('hidden'); return; }
    $('sub-name').textContent = name || '';
    $('sub-text').textContent = text;
    $('sub-skip').classList.toggle('hidden', !skip);
    el.classList.toggle('urgent', urgent);
    el.classList.remove('hidden');
    el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
  }
  letterbox(on) { $('letterbox').classList.toggle('on', on); document.body.classList.toggle('cine', on); }
  // Cinematic caption (lower letterbox bar) and a cut through black.
  caption(text) {
    const el = $('cine-cap');
    if (!text) { el.classList.remove('on'); return; }
    el.textContent = text;
    el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
  }
  dip(secs = 0.5) {
    const f = $('fade');
    f.style.transitionDuration = '0s'; f.style.opacity = 1;
    void f.offsetWidth;
    f.style.transitionDuration = `${secs}s`; f.style.opacity = 0;
  }

  // ----- CCTV feed frame (the 3D feed itself is drawn by the engine inside cctvRect()) -----
  cctv(on, label = '') {
    const el = $('cctv');
    if (label) $('cc-cam').textContent = label;
    clearTimeout(this._ccT);
    if (on) {
      el.classList.add('on'); el.classList.remove('live');
      el.setAttribute('aria-hidden', 'false');
      this._ccT = setTimeout(() => el.classList.add('live'), 280);   // static clears: picture comes up
      $('cc-time').textContent = timecode();
      if (!this._ccClock) this._ccClock = setInterval(() => { $('cc-time').textContent = timecode(); }, 250);
    } else {
      el.classList.remove('live', 'talk');
      el.setAttribute('aria-hidden', 'true');
      this._ccT = setTimeout(() => el.classList.remove('on'), 220);
      clearInterval(this._ccClock); this._ccClock = null;
    }
  }
  cctvTalk(on) { $('cctv').classList.toggle('talk', on); }
  // Night vision: the feed shows one of the gallery cameras instead of the security room.
  cctvIR(on, name = '') {
    $('cctv').classList.toggle('ir', on);
    const n = document.querySelector('#cctv .cc-name');
    if (n) n.textContent = on ? name : `📹 ${TEACHER} · غرفة المراقبة`;
  }
  cctvRect() {
    const r = $('cctv-view').getBoundingClientRect();
    return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
  }
  fade(alpha, secs = 1.2) { const f = $('fade'); f.style.transitionDuration = `${secs}s`; f.style.opacity = alpha; }

  // ----- Final fight HUD -----
  fightHUD(on) {
    ['boss', 'hp', 'abilities'].forEach((id) => $(id).classList.toggle('hidden', !on));
    $('tab-powers').classList.toggle('hidden', !on);
    this._hp = -1; this._boss = -1;
  }
  boss(k, hit = false) {
    const v = Math.round(Math.max(0, k) * 200) / 200;
    if (v !== this._boss) { this._boss = v; $('boss').querySelector('.boss-bar div').style.width = `${v * 100}%`; }
    if (hit) { const b = $('boss'); b.classList.remove('hit'); void b.offsetWidth; b.classList.add('hit'); }
  }
  hp(k) {
    const v = Math.round(Math.max(0, k) * 200) / 200;
    if (v === this._hp) return;
    this._hp = v;
    $('hp').firstElementChild.style.width = `${v * 100}%`;
    $('hp').classList.toggle('low', v < 0.3);
  }
  // Abilities: hidden until the final fight starts, then listed (HUD side panel + phone tab).
  renderAbilities(levels) {
    this._ab = {};
    const row = (type) => {
      const info = POWERS_INFO[type], lv = levels[type] || 0;
      return `<li data-type="${type}" class="${lv ? 'on' : 'off'}"><span class="ai">${info.icon}</span><div><b>${info.name}${lv > 1 ? ` <em>×${toAr(lv)}</em>` : ''}</b><small>${info.desc}</small></div><i class="st">${lv ? 'جاهزة' : '—'}</i></li>`;
    };
    // The side panel lists only the abilities you earned (compact rows when there are many).
    const owned = POWER_ORDER.filter((t) => levels[t] > 0);
    $('ability-list').innerHTML = owned.length ? owned.map(row).join('') : '<li class="off"><div><b>لم تكتسب قدرات</b><small>شرّح العينات في الممرات لتكتسبها.</small></div></li>';
    $('abilities').classList.toggle('compact', owned.length > 6);
    $('phone-powers').innerHTML = POWER_ORDER.map((type) => {
      const info = POWERS_INFO[type], lv = levels[type] || 0;
      return `<li class="${lv ? '' : 'off'}"><span class="ai">${info.icon}</span><div><b>${info.name}${lv > 1 ? ` (×${toAr(lv)})` : ''}</b><small>${info.desc}</small></div></li>`;
    }).join('');
  }
  // state: { type: { k: recharge fraction 0..1, text } }
  updateAbilities(state) {
    for (const type of POWER_ORDER) {
      const s = state[type]; if (!s) continue;
      const key = `${Math.round(s.k * 40)}:${s.text}`;
      if (this._ab[type] === key) continue;
      this._ab[type] = key;
      const li = document.querySelector(`#ability-list li[data-type="${type}"]`);
      if (!li) continue;
      li.style.setProperty('--cd', s.k.toFixed(3));
      li.querySelector('.st').textContent = s.text;
    }
  }
  pulseAbility(type) {
    const li = document.querySelector(`#ability-list li[data-type="${type}"]`);
    if (!li) return;
    li.classList.remove('fire'); void li.offsetWidth; li.classList.add('fire');
  }
  // Vibration sensing: a red arc around the crosshair pointing where the lunge comes from (deg, 0 = ahead, clockwise).
  sense(deg) {
    const el = $('sense');
    el.style.setProperty('--a', `${deg}deg`);
    el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
    clearTimeout(this._senseT);
    this._senseT = setTimeout(() => el.classList.remove('on'), 1100);
  }

  // ----- Phone -----
  discover(ex) {
    if (this.discovered.has(ex.id)) return false;
    this.discovered.add(ex.id);
    this.order.push(ex.id);
    this._renderPhone(ex.id);
    this._ping(`📱 أُضيف إلى السجل: ${ex.name}`, 'سجل المفصليات · الآن');
    return true;
  }
  resetDiscoveries() {
    this.discovered.clear(); this.order = [];
    this.msgs = []; this.unread = 0;
    $('phone-msgs').innerHTML = '';
    this._badge();
    this.phoneTab('found');
    this._renderPhone();
  }
  get discoveredDefs() { return this.order.map((id) => this.byId.get(id)).filter(Boolean); }
  _renderPhone(newId) {
    const total = this.allExhibits.length, n = this.discovered.size;
    $('phone-count').textContent = `${toAr(n)} من ${toAr(total)} مكتشف`;
    $('phone-progress').firstElementChild.style.width = `${(n / total) * 100}%`;
    const found = this.discoveredDefs.slice().reverse();
    const lockedN = total - n;
    $('phone-list').innerHTML = [
      ...found.map((e) => `<li data-id="${e.id}" class="${e.id === newId ? 'new' : ''}"><div class="badge">${e.icon}</div><div><div class="nm">${e.name}</div><div class="gp">${e.group} · الممر ${toAr(e.room + 1)}</div></div><span class="chev">‹</span></li>`),
      ...(lockedN ? [`<li class="locked"><div class="badge">❔</div><div><div class="nm">${toAr(lockedN)} غير مكتشف</div><div class="gp">شرّح العينات في الغرف الجانبية</div></div></li>`] : []),
    ].join('');
  }
  _detail(id) {
    const e = this.byId.get(id); if (!e) return;
    const facts = groupFacts(e.group);
    $('phone-detail').innerHTML = `
      <div class="ph-hero"><div class="badge">${e.icon}</div><div><h4>${e.name}</h4><div class="sci">${e.sci || ''}</div><span class="ph-chip">${e.group}</span></div></div>
      <div class="ph-card"><h5>الخصائص</h5><ul>${e.points.map((p) => `<li>${p}</li>`).join('')}</ul></div>
      <div class="ph-card"><h5>صفات ${e.group} (أحياء ١)</h5><ul>${facts.map((p) => `<li>${p}</li>`).join('')}</ul></div>`;
    this.phoneTab('detail');
  }
  phoneTab(tab) {
    this.tab = tab;
    const pages = { found: 'phone-list', detail: 'phone-detail', msgs: 'phone-msgs', powers: 'phone-powers' };
    Object.entries(pages).forEach(([k, id]) => $(id).classList.toggle('hidden', k !== tab));
    [...$('phone-tabs').children].forEach((b) => b.classList.toggle('on', b.dataset.tab === tab || (tab === 'detail' && b.dataset.tab === 'found')));
    $('phone-back').classList.toggle('hidden', tab !== 'detail');
    $('phone-title').textContent = tab === 'msgs' ? 'الرسائل' : tab === 'powers' ? 'القدرات العلمية' : 'سجل المفصليات';
    if (tab === 'msgs') { this.unread = 0; this._badge(); }
  }
  // A message from the teacher arrives on the phone (notification + unread badge). silent: just logged
  // (what he said over the CCTV, kept for re-reading).
  message(text, silent = false) {
    this.msgs.push({ text, time: clock() });
    $('phone-msgs').insertAdjacentHTML('beforeend', `<li><b>${TEACHER}</b>${text}<time>${clock()}</time></li>`);
    if (!(this.phoneOpen && this.tab === 'msgs')) { this.unread++; this._badge(); }
    if (silent) return;
    this._ping(`💬 ${TEACHER}: ${text.length > 60 ? text.slice(0, 58) + '…' : text}`, 'رسالة جديدة · اضغط F');
    this.audio.message();
  }
  _badge() { const b = $('msg-badge'); b.textContent = toAr(this.unread); b.classList.toggle('hidden', !this.unread); }
  _ping(text, sub) {
    const ping = $('phone-ping');
    ping.innerHTML = `${text}<small>${sub}</small>`;
    ping.classList.remove('hidden');
    ping.style.animation = 'none'; void ping.offsetWidth; ping.style.animation = '';
    clearTimeout(this._pingT);
    this._pingT = setTimeout(() => ping.classList.add('hidden'), 3200);
  }
  togglePhone(force) {
    this.phoneOpen = force ?? !this.phoneOpen;
    $('phone').classList.toggle('open', this.phoneOpen);
    $('phone').setAttribute('aria-hidden', String(!this.phoneOpen));
    this.audio.phone(this.phoneOpen);
    if (this.phoneOpen) {
      $('phone-ping').classList.add('hidden');
      if (this.tab === 'msgs') { this.unread = 0; this._badge(); }
    }
  }

  // ----- PC database window -----
  // list: discovered exhibit defs; onSelect(def) -> whether the inside view is available; onInside(on).
  openPC(list, { onSelect, onInside, onClose }) {
    this.modal = 'pc';
    const items = list.slice().reverse(); // newest first
    $('pc-count').textContent = `المكتشفات: ${toAr(items.length)} من ${toAr(this.allExhibits.length)}`;
    $('pc-empty').classList.toggle('hidden', items.length > 0);
    const inside = $('btn-pc-inside');
    let on = false;
    const select = (i) => {
      const e = items[i];
      [...$('pc-list').children].forEach((li, k) => li.classList.toggle('on', k === i));
      const facts = groupFacts(e.group);
      $('pc-info').innerHTML = `<h3>${e.icon} ${e.name}</h3><div class="sci">${e.sci || ''}</div><span class="tag">${e.group} · الممر ${toAr(e.room + 1)}</span>
        <h4>الخصائص</h4><ul>${e.points.map((p) => `<li>${p}</li>`).join('')}</ul>
        <h4>صفات المجموعة في أحياء ١</h4><ul>${facts.map((p) => `<li>${p}</li>`).join('')}</ul>`;
      on = false; inside.classList.remove('on');
      inside.disabled = !onSelect(e);
      this.audio.keyClick();
    };
    $('pc-list').innerHTML = items.map((e) => `<li><span>${e.icon}</span><div>${e.name}<small>${e.group}</small></div></li>`).join('');
    [...$('pc-list').children].forEach((li, k) => { li.onclick = () => select(k); });
    inside.onclick = () => { if (inside.disabled) return; on = !on; inside.classList.toggle('on', on); onInside(on); this.audio.scalpel(); };
    $('btn-pc-close').onclick = () => { this.audio.click(); this.hide('screen-pc'); this.modal = null; onClose(); };
    this.show('screen-pc');
    if (items.length) select(0); else { $('pc-info').innerHTML = ''; inside.disabled = true; }
  }

  // ----- Dissection panel: layered stepper -----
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
      onStep?.(i);
      render();
    };
    $('btn-info-close').onclick = () => { this.audio.click(); this.explainStop?.(); this.hide('screen-info'); this.modal = null; onClose(true); };
    // Professor Youssef reads the current step aloud (Arabic voice), on request: never forced on the player.
    const vb = $('btn-info-voice');
    if (vb) {
      vb.classList.toggle('hidden', !this.explain);
      vb.onclick = () => { const t = $('info-body').innerText.replace(/\s+/g, ' ').trim(); if (t) this.explain?.(`${ex.name}. ${t}`); };
    }
    render();
    this.show('screen-info');
  }

  // ----- Quiz -----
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

  // ----- Victory summary (Arabic, RTL) -----
  winSummary({ time, acc, deaths, found, total, dissected, answered, abilities, fight, memorial }) {
    $('win-memorial').textContent = memorial || '';
    $('win-stats').innerHTML = `
      <div><b>${time}</b>الزمن</div>
      <div><b>${toAr(acc)}٪</b>دقة الإجابات</div>
      <div><b>${toAr(answered)}</b>إجابات</div>
      <div><b>${toAr(found)}/${toAr(total)}</b>المكتشفات</div>
      <div><b>${toAr(dissected)}</b>عينات مشرّحة</div>
      <div><b>${toAr(deaths)}</b>مرات الإمساك بك</div>
      <div><b>${toAr(fight.hits)}</b>طعنات أصابت الوحش</div>
      <div><b>${toAr(fight.parries)}</b>صدّات ناجحة</div>
      <div><b>${acc >= 85 ? '🏅' : acc >= 60 ? '🥈' : '📘'}</b>${acc >= 85 ? 'عالم مفصليات' : acc >= 60 ? 'مستكشف جيد' : 'راجع الفصل'}</div>`;
    $('win-abilities').innerHTML = abilities.length
      ? abilities.map((a) => `<span title="${a.why}">${POWERS_INFO[a.type].icon} ${a.name}</span>`).join('')
      : '<span class="muted">لم تكتسب قدرات هذه المرة.</span>';
  }
}
