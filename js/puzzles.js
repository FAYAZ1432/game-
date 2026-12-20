// Door puzzles (DOM panel, Arabic RTL): code keypad, circuit board, science ordering, lever sequence.
// The world part (clue plates, fuse, crank, winch lever) lives in gallery.js; the plan in runplan.js.
// open(lock, ctx): ctx = { title, clues: [{kind, ...found}] (what the player has found in this section),
//   hasItem(kind), audio, onSolved(), onClose() }. The panel never reveals a solution: without the clues it
// can be tried (and fails) but not deduced.
import { SYMBOLS, LEVER_COLORS, RULES, tileOpen, boardPowered } from './runplan.js';
import { toAr } from './util.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const NAMES = { code: 'لوحة الرمز', circuit: 'صندوق الدائرة الكهربائية', symbols: 'لوحة التصنيف', levers: 'لوحة الرافعات' };

export class Puzzles {
  constructor(ui) { this.ui = ui; this.open_ = null; $('btn-puzzle-close')?.addEventListener('click', () => this.close()); }
  get active() { return !!this.open_; }

  open(lock, ctx) {
    this.ui.modal = 'puzzle';
    this.open_ = { lock, ctx };
    $('puzzle-title').textContent = `${ctx.title} · ${NAMES[lock.type] || ''}`;
    $('puzzle-feedback').className = 'hidden';
    this._clues(lock, ctx);
    const body = $('puzzle-body');
    body.innerHTML = '';
    if (lock.type === 'code') this._code(body, lock);
    else if (lock.type === 'circuit') this._circuit(body, lock, ctx);
    else if (lock.type === 'symbols') this._symbols(body, lock, ctx);
    else if (lock.type === 'levers') this._levers(body, lock);
    this.ui.show('screen-puzzle');
  }
  close(solved = false) {
    if (!this.open_) return;
    const { ctx } = this.open_;
    this.open_ = null;
    this.ui.hide('screen-puzzle');
    this.ui.modal = null;
    if (solved) ctx.onSolved?.(); else ctx.onClose?.();
  }
  _feedback(ok, text) { const f = $('puzzle-feedback'); f.className = ok ? 'good' : 'bad'; f.textContent = text; }
  _win(text) {
    const { ctx } = this.open_;
    ctx.audio?.correct?.();
    this._feedback(true, text);
    $('puzzle-body').querySelectorAll('button, input').forEach((b) => { b.disabled = true; });
    setTimeout(() => this.close(true), 1100);
  }
  _fail(text) { this.open_.ctx.audio?.wrong?.(); this._feedback(false, text); }

  // The clue notebook beside the puzzle: only what has been found (missing ones show as unknown).
  _clues(lock, ctx) {
    const box = $('puzzle-clues');
    const found = (c) => ctx.clues.some((f) => f === c);
    let html = '<h3>دفتر الأدلة</h3>';
    if (lock.type === 'code') html += lock.clues.map((c) => found(c) ? `<div class="clue"><b>${esc(c.sym)}</b> = <span class="dig">${toAr(c.digit)}</span></div>` : '<div class="clue missing">لوحة رقم لم تجدها بعد…</div>').join('');
    else if (lock.type === 'levers') html += lock.clues.map((c) => found(c) ? `<div class="clue">${c.part === 0 ? 'أولاً' : 'ثم'}: ${c.seq.map((k) => `<span class="sw" style="background:${LEVER_COLORS[k][1]}"></span>${LEVER_COLORS[k][0]}`).join(' ← ')}</div>` : '<div class="clue missing">نصف تسلسل لم تجده بعد…</div>').join('');
    else if (lock.type === 'symbols') { const c = lock.clues[0], r = RULES.find((x) => x.id === lock.rule); html += found(c) ? `<div class="clue">${esc(r.text)}</div>` : '<div class="clue missing">لوحة القاعدة في إحدى الغرف المخفية…</div>'; }
    else if (lock.type === 'circuit') html += ctx.hasItem('fuse') ? '<div class="clue">✔ معك المصهر</div>' : '<div class="clue missing">ينقص الصندوق مصهر… ابحث عنه.</div>';
    box.innerHTML = html;
  }

  // ---- 4-digit keypad: the panel shows the symbol order; digits come from the plates ----
  _code(body, L) {
    let entry = '';
    body.innerHTML = `<div class="kp-order">${L.order.map((i) => `<span>${esc(L.syms[i])}</span>`).join('<i>·</i>')}</div>
      <div class="kp-screen" id="kp-screen">_ _ _ _</div>
      <div class="kp-grid">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 'C', 0, '✓'].map((k) => `<button data-k="${k}">${typeof k === 'number' ? toAr(k) : k}</button>`).join('')}</div>`;
    const show = () => { $('kp-screen').textContent = [0, 1, 2, 3].map((i) => (entry[i] !== undefined ? toAr(+entry[i]) : '_')).join(' '); };
    body.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.k;
      this.open_.ctx.audio?.keyClick?.();
      if (k === 'C') entry = '';
      else if (k === '✓') { if (entry === L.code) return this._win('✔ الرمز صحيح. الآلية تتحرر.'); this._fail('✖ رمز خاطئ. طابق كل رمز بالرقم المكتوب على لوحته.'); entry = ''; }
      else if (entry.length < 4) entry += k;
      show();
    }));
  }

  // ---- circuit: rotate tiles until the current flows from the left contact to the right one ----
  _circuit(body, L, ctx) {
    if (!ctx.hasItem('fuse')) { body.innerHTML = '<div class="pz-empty">مقبس المصهر فارغ. لا يمكن تشغيل الدائرة بدونه.</div>'; return; }
    const b = L.board;
    const draw = () => {
      const svgTile = (c) => {
        const o = tileOpen(c.t, c.rot), seg = { N: 'M50 50 L50 0', S: 'M50 50 L50 100', E: 'M50 50 L100 50', W: 'M50 50 L0 50' };
        return `<svg viewBox="0 0 100 100"><path d="${o.map((d) => seg[d]).join(' ')}" stroke="currentColor" stroke-width="16" stroke-linecap="round" fill="none"/></svg>`;
      };
      const on = boardPowered(b);
      body.innerHTML = `<div class="cb ${on ? 'on' : ''}" style="grid-template-columns: 26px repeat(${b.w}, 64px) 26px">${Array.from({ length: b.h }, (_, y) =>
        `<span class="cb-pin ${y === b.start ? 'src' : ''}"></span>${b.grid[y].map((c, x) => `<button class="cb-t" data-x="${x}" data-y="${y}">${svgTile(c)}</button>`).join('')}<span class="cb-pin ${y === b.end ? 'dst' : ''}"></span>`).join('')}</div>
        <p class="muted">انقر قطعة لتدويرها. وصّل التيار من القطب الأيسر المضيء إلى القطب الأيمن.</p>`;
      body.querySelectorAll('.cb-t').forEach((t) => t.addEventListener('click', () => {
        const c = b.grid[+t.dataset.y][+t.dataset.x]; c.rot = (c.rot + 1) % 4; this.open_.ctx.audio?.keyClick?.();
        draw();
        if (boardPowered(b)) this._win('✔ اكتملت الدائرة. التيار يصل إلى محرك الباب.');
      }));
    };
    draw();
  }

  // ---- science ordering: tap the cards in the order the rule asks ----
  _symbols(body, L) {
    const r = RULES.find((x) => x.id === L.rule);
    let picked = [];
    const draw = () => {
      body.innerHTML = `<div class="sy-slots">${r.items.map((_, i) => `<span class="sy-slot">${picked[i] !== undefined ? esc(r.items[picked[i]][0]) : toAr(i + 1)}</span>`).join('')}</div>
        <div class="sy-cards">${L.deal.map((i) => `<button data-i="${i}" ${picked.includes(i) ? 'disabled' : ''}>${esc(r.items[i][0])}</button>`).join('')}</div>
        <p><button class="btn ghost" id="sy-reset">إعادة الترتيب</button></p>`;
      body.querySelectorAll('.sy-cards button').forEach((bt) => bt.addEventListener('click', () => {
        picked.push(+bt.dataset.i); this.open_.ctx.audio?.keyClick?.();
        if (picked.length === r.items.length) {
          const vals = picked.map((i) => r.items[i][1]);
          if (vals.every((v, k) => k === 0 || v > vals[k - 1])) return this._win(`✔ ترتيب صحيح: ${picked.map((i) => `${r.items[i][0]} (${r.items[i][2]})`).join('، ')}.`);
          this._fail('✖ الترتيب غير صحيح. راجع قاعدة اللوحة وما تعلّمته عن هذه الطوائف.');
          picked = [];
        }
        draw();
      }));
      $('sy-reset').addEventListener('click', () => { picked = []; draw(); });
    };
    draw();
  }

  // ---- lever sequence: pull the four coloured levers in the order of the two plates ----
  _levers(body, L) {
    let k = 0;
    const draw = () => {
      body.innerHTML = `<div class="lv-row">${LEVER_COLORS.map(([n, c], i) => `<button class="lv" data-i="${i}" style="--c:${c}"><span class="lv-arm"></span><b>${n}</b></button>`).join('')}</div>
        <div class="lv-lamps">${L.seq.map((_, i) => `<i class="${i < k ? 'on' : ''}"></i>`).join('')}</div>`;
      body.querySelectorAll('.lv').forEach((b) => b.addEventListener('click', () => {
        const i = +b.dataset.i; b.classList.add('down'); this.open_.ctx.audio?.leverPull?.();
        if (i === L.seq[k]) { k++; if (k === L.seq.length) return this._win('✔ التسلسل صحيح. الأقفال الكهربائية تنفتح.'); }
        else { k = 0; this._fail('✖ تسلسل خاطئ. عادت الرافعات إلى وضعها الأول.'); }
        setTimeout(draw, 260);
      }));
    };
    draw();
  }
}

// Text of a clue plate in the world (gallery.js draws it on a canvas).
export function clueLines(c) {
  if (c.kind === 'digit') return [{ text: c.sym, size: 64, weight: 900, color: '#f2ead6' }, { text: toAr(c.digit), size: 130, weight: 900, color: '#ffcf5a' }];
  if (c.kind === 'seq') return [{ text: c.part === 0 ? 'التسلسل: أولاً' : 'التسلسل: ثم', size: 52, weight: 900, color: '#f2ead6' }, { text: c.seq.map((k) => LEVER_COLORS[k][0]).join(' ← '), size: 72, weight: 900, color: '#ffcf5a' }];
  if (c.kind === 'rule') { const r = RULES.find((x) => x.id === c.rule); return [{ text: 'قاعدة لوحة التصنيف', size: 46, weight: 900, color: '#9ff5c8' }, { text: r.text, size: 40, weight: 700, color: '#f2ead6' }]; }
  return [{ text: '?', size: 90, color: '#fff' }];
}
export { SYMBOLS };
