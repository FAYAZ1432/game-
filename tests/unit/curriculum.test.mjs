// The game's chapters must follow the official textbook's table of contents (js/curriculum.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { CURRICULUM, LESSON_COUNT, WING_NAMES } from '../../js/curriculum.js';
import { CHAPTERS } from '../../js/chapters.js';

// Diacritics (shadda, damma...) are spelling aids, not a different title.
const bare = (t) => t.normalize('NFC').replace(/[\u064B-\u0652\u0670]/g, '');

test('the book has 8 chapters and 20 lessons with increasing pages', () => {
  assert.equal(CURRICULUM.length, 8);
  assert.equal(LESSON_COUNT, 20);
  let last = 0;
  for (const c of CURRICULUM) for (const l of c.lessons) { assert.ok(l.page > last, l.n); last = l.page; assert.match(l.n, new RegExp(`^${c.ch}-\\d$`)); }
});

test('every book chapter exists in the game with the same title and lessons in order', () => {
  for (const c of CURRICULUM) {
    const g = CHAPTERS.find((x) => x.id === c.ch);
    assert.ok(g, `chapter ${c.ch}`);
    assert.equal(bare(g.title), bare(c.title), `chapter ${c.ch} title`);
    assert.deepEqual(g.lessons.map((l) => bare(l.title)), c.lessons.map((l) => bare(l.title)), `chapter ${c.ch} lessons`);
    assert.ok(g.lessons.every((l) => l.src === 'book'));
  }
});

test('chapters outside the book are labelled as such', () => {
  for (const g of CHAPTERS.filter((x) => !CURRICULUM.some((c) => c.ch === x.id))) assert.ok(g.lessons.every((l) => l.src === 'outside'), `chapter ${g.id}`);
});

test('six wing plaques', () => { assert.equal(WING_NAMES.length, 6); assert.ok(WING_NAMES.every(Boolean)); });
