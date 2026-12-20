// Lists every sentence Professor Youssef can say from fixed text (story lines, chapter openings, corridor
// lines for every room title, tips, hints), normalised and split exactly as js/voice.js does, with the
// clip key of each sentence. Output: tools/voice-lines.json (input of tools/gen-voice.py).
// Run: node tools/voice-lines.mjs
import { writeFileSync } from 'node:fs';
import { STORY } from '../js/content.js';
import { CHAPTERS } from '../js/chapters.js';
import { normalizeSpeech, chunkSpeech, speechKey, VOICE_TEST_LINE } from '../js/voice.js';

const SKIP = new Set(['notes', 'messages', 'memorial', 'clues', 'names', 'titles', 'labels']);
const lines = new Set();
const walk = (v, key = '') => {
  if (SKIP.has(key)) return;
  if (typeof v === 'string') lines.add(v);
  else if (Array.isArray(v)) v.forEach((x) => walk(x, key));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(typeof x === 'object' && x && 'text' in x && !Array.isArray(x) ? x.text : x, k);
};
walk(STORY);
const titles = CHAPTERS.flatMap((c) => c.rooms.map((r) => r.title));
const out = new Set();
const LAST = 'الممر الأخير في هذا الجناح: {t}. بعد بابه مصعد الشحن… ولن يتركك المخلوق تصل إليه بسهولة.';
for (const l of [...lines, LAST]) {
  if (l.includes('{t}')) titles.forEach((t) => out.add(l.replace('{t}', t)));
  else if (l.includes('{room}')) out.add(l.replace('{room}', 'إحدى الغرف'));
  else if (!/\{[a-z]+\}/.test(l)) out.add(l);
}
for (const C of CHAPTERS) { (C.intro || []).forEach((l) => out.add(l)); if (!C.campaign) out.add(`في هذا الجناح «${C.creature.name}». ${C.creature.hint}`); }
out.add(VOICE_TEST_LINE);
const sentences = new Map();
for (const l of out) for (const p of chunkSpeech(normalizeSpeech(l))) sentences.set(speechKey(p.text), p.text);
const list = [...sentences].map(([key, text]) => ({ key, text }));
writeFileSync(new URL('./voice-lines.json', import.meta.url), JSON.stringify(list, null, 1));
console.log(`${out.size} lines -> ${list.length} sentences, ${list.reduce((a, b) => a + b.text.length, 0)} characters`);
