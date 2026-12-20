// SaveManager: versioned, corruption-safe persistence for settings and progress.
//
// Every slot is stored as an envelope { schema, version, savedAt, sum, data } under `facility:<name>`.
// - sum: FNV-1a checksum of the serialized data; a mismatch (truncated write, manual edit) marks the copy bad.
// - backup: each successful save first moves the previous good copy to `<key>:bak`; a bad main copy is
//   restored from the backup, and only when both are bad does the slot fall back to its defaults.
// - migrations: data saved by an older version is upgraded step by step (migrate[v] turns v into v + 1).
// - legacy: a raw JSON value under an old key (pre-SaveManager builds) is imported once, then removed.
// - storage: localStorage when usable, else an in-memory store (private mode, blocked storage, Node tests).
//
// load() never throws and always returns usable data, plus a status the UI can report:
// 'ok' | 'empty' | 'migrated' | 'legacy' | 'restored' (from backup) | 'reset' (both copies unreadable).

export const SAVE_SCHEMA = 'biofacility';
const PREFIX = 'facility:';

export function checksum(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    key: (i) => [...m.keys()][i] ?? null,
    get length() { return m.size; },
  };
}

// localStorage can exist and still throw on access or on write (Safari private mode, quota, policies).
function defaultStorage() {
  try {
    const ls = globalThis.localStorage;
    if (!ls) return memoryStorage();
    const probe = PREFIX + '__probe';
    ls.setItem(probe, '1'); ls.removeItem(probe);
    return ls;
  } catch (e) { return memoryStorage(); }
}

const clone = (o) => (o === undefined ? undefined : JSON.parse(JSON.stringify(o)));
const isObj = (o) => o && typeof o === 'object' && !Array.isArray(o);
// Defaults first, saved values over them (one level deep for objects): new settings get their default,
// removed ones are dropped only by an explicit migration.
function withDefaults(defaults, data) {
  if (!isObj(defaults) || !isObj(data)) return data ?? clone(defaults);
  const out = clone(defaults);
  for (const k of Object.keys(data)) out[k] = isObj(out[k]) && isObj(data[k]) ? { ...out[k], ...data[k] } : data[k];
  return out;
}

export class SaveSlot {
  /**
   * @param {string} name             slot name (key = facility:<name>)
   * @param {object} opt
   * @param {number} opt.version      current data version (integer >= 1)
   * @param {*}      opt.defaults     data used when nothing valid is stored
   * @param {object} [opt.migrate]    { [fromVersion]: (data) => dataOfNextVersion }
   * @param {string} [opt.legacyKey]  raw-JSON key of an older build to import once
   * @param {(raw:any)=>any} [opt.fromLegacy] converts the legacy value (default: as is)
   * @param {(data:any)=>boolean} [opt.validate] rejects structurally wrong data (treated as corrupt)
   * @param {Storage} [opt.storage]
   */
  constructor(name, opt) {
    this.name = name;
    this.key = PREFIX + name;
    this.version = opt.version | 0 || 1;
    this.defaults = opt.defaults;
    this.migrate = opt.migrate || {};
    this.legacyKey = opt.legacyKey || null;
    this.fromLegacy = opt.fromLegacy || ((x) => x);
    this.validate = opt.validate || (() => true);
    this.storage = opt.storage || defaultStorage();
    this.status = 'empty';
  }

  // Parse + verify one stored copy; returns { data, version } or null when missing / unreadable.
  _read(key) {
    let raw;
    try { raw = this.storage.getItem(key); } catch (e) { return null; }
    if (raw == null) return null;
    try {
      const env = JSON.parse(raw);
      if (!isObj(env) || env.schema !== SAVE_SCHEMA || !Number.isInteger(env.version) || typeof env.sum !== 'string') return { bad: true };
      const body = JSON.stringify(env.data);
      if (checksum(body) !== env.sum) return { bad: true };
      return { data: env.data, version: env.version };
    } catch (e) { return { bad: true }; }
  }

  _upgrade(data, from) {
    let d = data;
    for (let v = from; v < this.version; v++) {
      const step = this.migrate[v];
      if (!step) throw new Error(`[save] ${this.name}: no migration from v${v}`);
      d = step(d);
    }
    return d;
  }

  _accept(copy) {
    if (!copy || copy.bad) return null;
    if (copy.version > this.version) return null;          // saved by a newer build: do not guess
    try {
      const d = copy.version < this.version ? this._upgrade(copy.data, copy.version) : copy.data;
      return this.validate(d) ? { data: d, migrated: copy.version < this.version } : null;
    } catch (e) { return null; }
  }

  load() {
    const main = this._read(this.key);
    let got = this._accept(main);
    let status = got ? (got.migrated ? 'migrated' : 'ok') : null;
    if (!got && main) {                                    // main exists but is bad: try the backup
      got = this._accept(this._read(this.key + ':bak'));
      status = got ? 'restored' : 'reset';
    }
    if (!got && !main && this.legacyKey) {
      try {
        const raw = this.storage.getItem(this.legacyKey);
        if (raw != null) {
          const d = this.fromLegacy(JSON.parse(raw));
          if (d != null && this.validate(d)) { got = { data: d }; status = 'legacy'; }
        }
      } catch (e) { /* unreadable legacy value: ignore */ }
    }
    const data = withDefaults(this.defaults, got ? got.data : undefined);
    this.status = status || 'empty';
    if (status && status !== 'ok') {                       // persist the repaired / upgraded copy
      this.save(data, { keepBackup: status === 'reset' });
      if (status === 'legacy') { try { this.storage.removeItem(this.legacyKey); } catch (e) { /* ignore */ } }
    }
    return { data, status: this.status };
  }

  save(data, { keepBackup = false } = {}) {
    const body = JSON.stringify(data);
    const env = JSON.stringify({ schema: SAVE_SCHEMA, version: this.version, savedAt: Date.now(), sum: checksum(body), data: JSON.parse(body) });
    try {
      if (!keepBackup) {
        const prev = this._read(this.key);
        if (prev && !prev.bad) this.storage.setItem(this.key + ':bak', this.storage.getItem(this.key));
      }
      this.storage.setItem(this.key, env);
      return true;
    } catch (e) {
      // Quota or blocked storage: keep playing from memory, never crash the game loop.
      if (!(this.storage.__memory)) { this.storage = Object.assign(memoryStorage(), { __memory: true }); this.storage.setItem(this.key, env); }
      return false;
    }
  }

  clear() {
    for (const k of [this.key, this.key + ':bak']) { try { this.storage.removeItem(k); } catch (e) { /* ignore */ } }
    this.status = 'empty';
  }
}
