// SaveManager: corruption, backup restore, migrations, legacy import, blocked storage.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SaveSlot, memoryStorage, checksum } from '../../js/core/SaveManager.js';

const mk = (storage, extra = {}) => new SaveSlot('t', { version: 1, defaults: { a: 1, b: { c: 2 } }, storage, ...extra });

test('empty storage returns defaults', () => {
  const r = mk(memoryStorage()).load();
  assert.equal(r.status, 'empty');
  assert.deepEqual(r.data, { a: 1, b: { c: 2 } });
});

test('save then load round-trips and fills new defaults', () => {
  const st = memoryStorage();
  mk(st).save({ a: 5 });
  const r = mk(st).load();
  assert.equal(r.status, 'ok');
  assert.deepEqual(r.data, { a: 5, b: { c: 2 } });
});

test('corrupted main copy is restored from the backup', () => {
  const st = memoryStorage(); const s = mk(st);
  s.save({ a: 2 }); s.save({ a: 3 });                 // backup = a:2, main = a:3
  st.setItem('facility:t', st.getItem('facility:t').slice(0, 20));   // truncated write
  const r = mk(st).load();
  assert.equal(r.status, 'restored');
  assert.equal(r.data.a, 2);
  assert.equal(mk(st).load().status, 'ok');           // the restored copy was written back
});

test('tampered data fails the checksum', () => {
  const st = memoryStorage(); mk(st).save({ a: 7 });
  const env = JSON.parse(st.getItem('facility:t')); env.data.a = 999;
  st.setItem('facility:t', JSON.stringify(env));
  const r = mk(st).load();
  assert.equal(r.status, 'reset');
  assert.equal(r.data.a, 1);
});

test('older versions are migrated step by step', () => {
  const st = memoryStorage();
  new SaveSlot('t', { version: 1, defaults: {}, storage: st }).save({ n: 1 });
  const r = new SaveSlot('t', { version: 3, defaults: {}, storage: st, migrate: { 1: (d) => ({ ...d, n: d.n + 1 }), 2: (d) => ({ ...d, n: d.n * 10 }) } }).load();
  assert.equal(r.status, 'migrated'); assert.equal(r.data.n, 20);
});

test('a save from a newer build is not guessed at', () => {
  const st = memoryStorage();
  new SaveSlot('t', { version: 5, defaults: {}, storage: st }).save({ x: 1 });
  const r = mk(st).load();
  assert.equal(r.status, 'reset'); assert.equal(r.data.a, 1);
});

test('legacy raw JSON is imported once and removed', () => {
  const st = memoryStorage(); st.setItem('old', JSON.stringify({ a: 9 }));
  const r = mk(st, { legacyKey: 'old' }).load();
  assert.equal(r.status, 'legacy'); assert.equal(r.data.a, 9);
  assert.equal(st.getItem('old'), null);
  assert.equal(mk(st, { legacyKey: 'old' }).load().status, 'ok');
});

test('validate rejects structurally wrong data', () => {
  const st = memoryStorage(); mk(st).save([1, 2]);
  const r = mk(st, { validate: (d) => !Array.isArray(d) }).load();
  assert.equal(r.status, 'reset');
});

test('storage that throws on write falls back to memory without crashing', () => {
  const st = memoryStorage(); st.setItem = () => { throw new Error('QuotaExceeded'); };
  const s = mk(st);
  assert.equal(s.save({ a: 4 }), false);
  assert.equal(s.load().data.a, 4);
});

test('clear removes both copies', () => {
  const st = memoryStorage(); const s = mk(st); s.save({ a: 2 }); s.save({ a: 3 }); s.clear();
  assert.equal(st.length, 0); assert.equal(mk(st).load().status, 'empty');
});

test('checksum is stable', () => { assert.equal(checksum('abc'), checksum('abc')); assert.notEqual(checksum('abc'), checksum('abd')); });
