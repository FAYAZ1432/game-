// The facility is one connected world: areas open in story order, the secret area is optional.
import test from 'node:test';
import assert from 'node:assert/strict';
import { AREAS, MAIN, AREA_BY_ID, isUnlocked, currentArea, nextArea, mainProgress } from '../../js/world/Facility.js';
import { CHAPTERS } from '../../js/chapters.js';

test('every content set is placed exactly once; the final area is last', () => {
  assert.deepEqual(AREAS.map((a) => a.ch).sort((a, b) => a - b), CHAPTERS.map((c) => c.id).sort((a, b) => a - b));
  assert.ok(MAIN[MAIN.length - 1].final);
  assert.ok(AREAS.every((a) => a.name && a.place && a.arrive));
});

test('areas open one after the other', () => {
  const done = new Set();
  for (const a of MAIN) {
    assert.ok(isUnlocked(a, done), a.id);
    const later = MAIN.slice(MAIN.indexOf(a) + 1);
    assert.ok(later.every((b) => !isUnlocked(b, done)), `after ${a.id}`);
    assert.equal(currentArea(done), a);
    done.add(a.ch);
  }
  assert.equal(mainProgress(done), 1);
});

test('the lift goes to the next incomplete area, skipping finished ones', () => {
  assert.equal(nextArea(new Set([1]), 1), AREA_BY_ID.reception);
  assert.equal(nextArea(new Set([1, 2, 3]), 2), AREA_BY_ID.biolab);
  assert.equal(nextArea(new Set(MAIN.map((a) => a.ch)), 8), null);
});

test('the secret area opens after its parent and is not on the main path', () => {
  const s = AREAS.find((a) => a.secret);
  assert.ok(!MAIN.includes(s));
  assert.ok(!isUnlocked(s, new Set([1, 2, 3, 4, 5])));
  assert.ok(isUnlocked(s, new Set([1, 2, 3, 4, 5, 6])));
  assert.notEqual(nextArea(new Set([1, 2, 3, 4, 5, 6]), 6), s);
});
