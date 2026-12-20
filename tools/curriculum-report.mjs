// Vocabulary coverage of the official book's lessons inside the game's rooms.
// node tools/curriculum-report.mjs  -> markdown table (docs/CURRICULUM_MAPPING.md, section "التغطية الآلية")
// A term counts as covered when it appears (diacritics and <b> tags ignored) in the exhibits' text or the
// questions of the chapter's rooms. It measures presence, not correctness: accuracy is checked by hand.
import { CURRICULUM } from '../js/curriculum.js';
import { CHAPTERS } from '../js/chapters.js';

const bare = (t) => String(t).normalize('NFC').replace(/<[^>]+>/g, '').replace(/[\u064B-\u0652\u0670]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/\s+/g, ' ');
const textOf = (C) => bare(C.rooms.flatMap((r) => [r.title, ...(r.exhibits || []).flatMap((e) => [e.name, e.group, ...(e.points || [])]), ...(r.questions || []).flatMap((q) => [q.q, ...q.o, q.e])]).join(' \n '));
const termKey = (v) => bare(v.replace(/\?$/, '').replace(/\s*\([^)]*\)/, '')).replace(/^ال/, '').trim();

let all = 0, hit = 0;
const rows = [];
for (const c of CURRICULUM) {
  const C = CHAPTERS.find((x) => x.id === c.ch), txt = C ? textOf(C) : '';
  for (const l of c.lessons) {
    const got = [], miss = [];
    for (const v of l.vocab) (txt.includes(termKey(v)) ? got : miss).push(v.replace(/\?$/, ''));
    all += l.vocab.length; hit += got.length;
    const pct = l.vocab.length ? Math.round(got.length / l.vocab.length * 100) : 0;
    rows.push(`| ${l.n} | ${l.title} | ${l.page} | ${got.length}/${l.vocab.length} (${pct}%) | ${miss.join('، ') || '—'} |`);
  }
}
console.log('| الدرس | العنوان | الصفحة | المفردات الموجودة في اللعبة | المفردات الناقصة |');
console.log('|---|---|---|---|---|');
console.log(rows.join('\n'));
console.log(`\n**الإجمالي:** ${hit} من ${all} مفردة (${Math.round(hit / all * 100)}%).`);
