// Every seeded run must be completable (the full 1000-seed sweep: node tools/test-runplan.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate, solve, loadRun, saveRun, clearRun, GEN_VERSION } from '../../js/runplan.js';

test('200 seeds are solvable and deterministic', () => {
  for (let i = 1; i <= 200; i++) {
    const p = generate(Math.imul(i, 2654435761) >>> 0);
    assert.ok(solve(p).ok, `seed ${p.seed}`);
  }
  assert.equal(JSON.stringify(generate(42)), JSON.stringify(generate(42)));
});

test('run progress survives a reload and is cleared on reset', () => {
  clearRun();
  const a = loadRun(); a.progress.chapter = 8; saveRun(a);
  const b = loadRun();
  assert.equal(b.seed, a.seed); assert.equal(b.progress.chapter, 8); assert.equal(GEN_VERSION, 1);
  clearRun();
  assert.deepEqual(loadRun().progress, {});
});
