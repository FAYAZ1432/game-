// Run plan: controlled procedural generation of the doors, locks, puzzles, items and clues of one playthrough.
//
// Fixed (never random): the story, the order of the corridors (their lessons), the atrium tutorial, the final
// hall, the escape. Random per run (seeded): each corridor's floor plan, which hidden room holds the key,
// the door's mechanism and its lock (1 or 2 chained puzzles), the puzzle parameters (codes, symbol orders,
// lever sequences, rules, circuit boards) and where every clue plate and item is put.
//
// Every random choice goes through one seeded generator (mulberry32), so a seed reproduces a run exactly
// (?seed=12345). After generating, a solver walks the section graph like a player (collect what is
// reachable, solve what is solvable) and the plan is only accepted if every door can be opened; otherwise the
// generator retries with seed + 1 (and falls back to a fixed, known-good plan).
//
// Section graph: ground floor -> 4 hidden rooms (always reachable: disguised entrances) -> the key (in hidden
// room keyK, after the exhibits) -> upper floor (hook) -> door locks in order -> door. Clues and items live in
// sockets of the hidden rooms (near / far cross wall), never upstairs, never behind the lock they open.

import { SaveSlot } from './core/SaveManager.js';

export const GEN_VERSION = 1;
export const ROOM_COUNT = 10;          // sections 0..9 (0 = atrium), arena after
export const PLAN_COUNT = 4;           // floor plans in gallery.js (PLANS)
export const LOCKS = ['code', 'circuit', 'symbols', 'levers', 'winch'];
// Which door mechanisms suit each lock (the keypad door has the keypad, the hook door has the winch...).
const DOOR_FOR = { code: ['keypad'], circuit: ['security', 'heavy', 'slide'], symbols: ['heavy', 'slide'], levers: ['security', 'slide'], winch: ['hook'] };
// Sockets: hidden room k (0..3) x wall (0 = near cross wall, 1 = far cross wall).
export const SOCKETS = [0, 1, 2, 3].flatMap((k) => [0, 1].map((w) => ({ k, w })));

// Symbols used on clue plates and keypads (drawn as emblems / glyphs in the world and in the panel).
export const SYMBOLS = ['عقرب', 'خنفساء', 'عنكبوت', 'سلطعون', 'أم أربع وأربعين', 'ثلاثي الفصوص'];
export const LEVER_COLORS = [['أحمر', '#c0392b'], ['أصفر', '#d4a017'], ['أخضر', '#27ae60'], ['أزرق', '#2e6fd1']];
// Science ordering rules (arthropods chapter facts; values verified, no ties inside a rule).
export const RULES = [
  { id: 'legs', text: 'رتّب الطوائف حسب عدد الأرجل من الأقل إلى الأكثر', items: [['الحشرات', 6, 'ثلاثة أزواج'], ['العنكبيات', 8, 'أربعة أزواج'], ['القشريات العشرية الأرجل', 10, 'خمسة أزواج'], ['مئويات الأرجل', 30, 'زوج في كل قطعة']] },
  { id: 'antennae', text: 'رتّب حسب عدد أزواج قرون الاستشعار من الأقل إلى الأكثر', items: [['العنكبيات', 0, 'لا قرون استشعار'], ['الحشرات', 1, 'زوج واحد'], ['القشريات', 2, 'زوجان']] },
  { id: 'regions', text: 'رتّب حسب عدد مناطق الجسم من الأقل إلى الأكثر', items: [['العنكبيات', 2, 'رأس صدري وبطن'], ['الحشرات', 3, 'رأس وصدر وبطن']] },
];

export function mulberry32(a) {
  let s = a >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pick = (R, a) => a[Math.floor(R() * a.length)];
function shuffle(R, a) { const b = a.slice(); for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; }
// Seeds for derived generators (sections, decoration): stable hash of (seed, salt).
export function subSeed(seed, salt) { let h = (seed ^ 0x9e3779b9) >>> 0; h = Math.imul(h ^ (salt + 0x7f4a7c15), 0x85ebca6b) >>> 0; h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35) >>> 0; return (h ^ (h >>> 16)) >>> 0; }

// ---------- One lock's parameters + what it needs from the hidden rooms ----------
function makeLock(type, R, free) {
  const take = (n) => free.splice(0, n);              // sockets are pre-shuffled
  switch (type) {
    case 'code': {
      // 4 digit plates (symbol + digit) in 4 sockets; the keypad shows the order of the symbols.
      const syms = shuffle(R, SYMBOLS).slice(0, 4), digits = syms.map(() => Math.floor(R() * 10));
      const order = shuffle(R, [0, 1, 2, 3]);
      const s = take(4);
      return { type, syms, digits, order, code: order.map((i) => digits[i]).join(''), clues: s.map((sk, i) => ({ socket: sk, kind: 'digit', sym: syms[i], digit: digits[i] })), items: [] };
    }
    case 'circuit': {
      // A fuse in one socket; the board is a seeded rotation puzzle (solvable by construction).
      const s = take(1);
      return { type, board: makeBoard(R), items: [{ socket: s[0], kind: 'fuse' }], clues: [] };
    }
    case 'symbols': {
      // Science rule chart in one socket; the panel shows the cards shuffled.
      const rule = pick(R, RULES), s = take(1);
      return { type, rule: rule.id, deal: shuffle(R, rule.items.map((_, i) => i)), clues: [{ socket: s[0], kind: 'rule', rule: rule.id }], items: [] };
    }
    case 'levers': {
      // A 4-colour sequence split over two plates (first half / second half) in two sockets.
      const seq = shuffle(R, [0, 1, 2, 3]), s = take(2);
      return { type, seq, clues: [{ socket: s[0], kind: 'seq', part: 0, seq: seq.slice(0, 2) }, { socket: s[1], kind: 'seq', part: 1, seq: seq.slice(2) }], items: [] };
    }
    case 'winch': {
      // The winch crank handle in one socket; then the right hand pulls the winch lever.
      const s = take(1);
      return { type, items: [{ socket: s[0], kind: 'crank' }], clues: [] };
    }
    default: return null;
  }
}
// Circuit board: 4x3 tiles from a random path (left edge -> right edge), each tile rotated at random.
// Tiles: 'I' straight, 'L' corner, 'X' blank decoy. rot 0..3 (x90 deg clockwise). Solution rots are kept.
function makeBoard(R) {
  const Wd = 4, Ht = 3, path = [];
  let y = Math.floor(R() * Ht), x = 0, dirIn = 'W';
  const grid = Array.from({ length: Ht }, () => Array(Wd).fill(null));
  while (x < Wd) {
    path.push([x, y]);
    // Next step: right, or up/down if free (no revisits), biased to the right.
    const opts = [];
    if (y > 0 && !grid[y - 1][x] && !path.some(([px, py]) => px === x && py === y - 1) && dirIn !== 'N') opts.push('N');
    if (y < Ht - 1 && !path.some(([px, py]) => px === x && py === y + 1) && dirIn !== 'S') opts.push('S');
    let dirOut = R() < 0.55 || !opts.length ? 'E' : pick(R, opts);
    const conn = [dirIn, dirOut];
    const isStraight = (conn.includes('W') && conn.includes('E')) || (conn.includes('N') && conn.includes('S'));
    const tile = isStraight ? 'I' : 'L';
    const rot = isStraight ? (conn.includes('W') ? 0 : 1) : ({ NE: 0, ES: 1, SW: 2, WN: 3 }[cornerKey(conn)]);
    grid[y][x] = { t: tile, sol: rot, rot: Math.floor(R() * 4) };
    if (dirOut === 'E') { x++; dirIn = 'W'; } else if (dirOut === 'N') { y--; dirIn = 'S'; } else { y++; dirIn = 'N'; }
  }
  for (let j = 0; j < Ht; j++) for (let i = 0; i < Wd; i++) if (!grid[j][i]) grid[j][i] = { t: R() < 0.5 ? 'I' : 'L', sol: -1, rot: Math.floor(R() * 4) };
  // Never start solved.
  if (grid.flat().every((c) => c.sol < 0 || equivRot(c.t, c.rot, c.sol))) grid[path[0][1]][path[0][0]].rot = (grid[path[0][1]][path[0][0]].sol + 1) % 4;
  return { w: Wd, h: Ht, start: path[0][1], end: path[path.length - 1][1], grid };
}
function cornerKey(conn) { const s = new Set(conn); for (const k of ['NE', 'ES', 'SW', 'WN']) if (s.has(k[0]) && s.has(k[1])) return k; return 'NE'; }
export const equivRot = (t, a, b) => (t === 'I' ? a % 2 === b % 2 : a === b);
// Openings of a tile at rotation r: N E S W bits.
export function tileOpen(t, r) {
  const base = t === 'I' ? ['N', 'S'] : t === 'L' ? ['N', 'E'] : [];
  const D = ['N', 'E', 'S', 'W'];
  return base.map((d) => D[(D.indexOf(d) + (t === 'I' ? r + 1 : r)) % 4]);
}
// Flood from the left edge at row `start`: true when the current is reaching the right edge at row `end`.
export function boardPowered(b) {
  const D = { N: [0, -1, 'S'], S: [0, 1, 'N'], E: [1, 0, 'W'], W: [-1, 0, 'E'] };
  const seen = new Set(), stack = [];
  if (tileOpen(b.grid[b.start][0].t, b.grid[b.start][0].rot).includes('W')) stack.push([0, b.start]);
  while (stack.length) {
    const [x, y] = stack.pop(), k = x + ',' + y; if (seen.has(k)) continue; seen.add(k);
    const c = b.grid[y][x], open = tileOpen(c.t, c.rot);
    if (x === b.w - 1 && y === b.end && open.includes('E')) return true;
    for (const d of open) {
      const [dx, dy, back] = D[d], nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= b.w || ny >= b.h) continue;
      if (tileOpen(b.grid[ny][nx].t, b.grid[ny][nx].rot).includes(back)) stack.push([nx, ny]);
    }
  }
  return false;
}

// ---------- Plan generation ----------
function generateOnce(seed) {
  const R = mulberry32(seed);
  const sections = [];
  let prevPlan = 0, prevLock = null;
  for (let i = 0; i < ROOM_COUNT; i++) {
    const S = { index: i };
    // Floor plan (section 0 is the atrium: fixed plan 0); never the same as the previous corridor.
    if (i === 0) S.plan = 0;
    else { let p; do { p = Math.floor(R() * PLAN_COUNT); } while (p === prevPlan); S.plan = p; }
    prevPlan = S.plan;
    S.keyK = Math.floor(R() * 4);
    S.roomSeed = subSeed(seed, 1000 + i);
    S.locks = [];
    if (i === 0) { S.doorKind = 'heavy'; }                       // tutorial: the quiz only
    else {
      const free = shuffle(R, SOCKETS);
      let a; do { a = pick(R, LOCKS); } while (a === prevLock);
      prevLock = a;
      S.locks.push(makeLock(a, R, free));
      // From the third corridor on, sometimes a second, chained puzzle (solve the first to power the second).
      if (i >= 3 && R() < 0.4) {
        const pool = LOCKS.filter((t) => t !== a && t !== 'winch' && !(a === 'winch' && t === 'code'));
        const b = pick(R, pool);
        if (free.length >= (b === 'code' ? 4 : 2)) S.locks.push(makeLock(b, R, free));
      }
      // The door mechanism follows the last lock (the one at the door).
      const last = S.locks[S.locks.length - 1].type;
      S.doorKind = pick(R, DOOR_FOR[last]);
      if (S.locks.some((l) => l.type === 'winch')) S.doorKind = 'hook';
    }
    sections.push(S);
  }
  return { seed, version: GEN_VERSION, sections };
}

// ---------- Solver: walks every section like a player ----------
export function solve(plan) {
  const problems = [];
  for (const S of plan.sections) {
    const used = new Set();
    for (const L of S.locks) for (const c of [...L.clues, ...L.items]) {
      const k = c.socket.k + ':' + c.socket.w;
      if (used.has(k)) problems.push(`s${S.index}: socket ${k} used twice`);
      used.add(k);
      if (!(c.socket.k >= 0 && c.socket.k < 4)) problems.push(`s${S.index}: bad socket`);
    }
    // Reachability: ground -> hidden rooms (all) -> key (room keyK) -> upper.
    const have = new Set(['ground', 'h0', 'h1', 'h2', 'h3']);
    const collected = new Set();
    for (const L of S.locks) for (const c of [...L.clues, ...L.items]) if (have.has('h' + c.socket.k)) collected.add(c);
    if (have.has('h' + S.keyK)) have.add('key');
    if (have.has('key')) have.add('upper');
    let solved = 0;
    for (const L of S.locks) {
      const needs = [...L.clues, ...L.items];
      if (!have.has('upper') || !needs.every((c) => collected.has(c))) break;
      if (!lockConsistent(L)) { problems.push(`s${S.index}: lock ${L.type} has no solution`); break; }
      solved++;
    }
    if (solved !== S.locks.length) problems.push(`s${S.index}: door cannot be opened`);
  }
  return { ok: problems.length === 0, problems };
}
// The puzzle itself has exactly the solution its clues describe.
function lockConsistent(L) {
  switch (L.type) {
    case 'code': return L.code.length === 4 && L.clues.length === 4 && L.order.every((i) => L.clues[i] && L.clues[i].digit === +L.code[L.order.indexOf(i)]);
    case 'circuit': {
      const b = JSON.parse(JSON.stringify(L.board));
      b.grid.forEach((row) => row.forEach((c) => { if (c.sol >= 0) c.rot = c.sol; }));
      return L.items.length === 1 && boardPowered(b);
    }
    case 'symbols': { const r = RULES.find((x) => x.id === L.rule); const v = r.items.map((it) => it[1]); return new Set(v).size === v.length && L.deal.length === v.length; }
    case 'levers': return L.seq.length === 4 && new Set(L.seq).size === 4 && L.clues.length === 2;
    case 'winch': return L.items.length === 1;
    default: return false;
  }
}

// Fixed, known-good fallback (used only if 50 seeds in a row fail, which the test never sees).
function fallback(seed) {
  const p = generateOnce(12345);
  p.seed = seed; p.fallback = true;
  return p;
}
export function generate(seed) {
  for (let k = 0; k < 50; k++) {
    const p = generateOnce((seed + k) >>> 0);
    if (solve(p).ok) { p.seed = seed; p.tries = k + 1; return p; }
  }
  return fallback(seed);
}

// ---------- Run persistence ----------
// Persistence: one SaveManager slot (versioned envelope, checksum, backup copy). The old raw key of earlier
// builds is imported once. `gen` is the generator version: a plan saved by another generator is not reused.
const LEGACY_RUN_KEY = 'arthropod-run-v1';
let runSlot = null;
const slot = () => (runSlot ||= new SaveSlot('run', {
  version: 1,
  defaults: { seed: null, gen: GEN_VERSION, recent: [], progress: {} },
  legacyKey: LEGACY_RUN_KEY,
  fromLegacy: (o) => (o && Number.isFinite(o.seed) ? { seed: o.seed >>> 0, gen: o.version, recent: o.recent || [], progress: o.progress || {} } : null),
  validate: (d) => d && typeof d === 'object' && Array.isArray(d.recent) && d.progress && typeof d.progress === 'object',
}));
export function newSeed() {
  const a = new Uint32Array(1);
  (globalThis.crypto || { getRandomValues: (x) => { x[0] = Math.floor(Math.random() * 4294967296); return x; } }).getRandomValues(a);
  return a[0] >>> 0;
}
// Current run: ?seed=N forces a seed (testing); otherwise the saved one (same generator), else a new seed.
// recent: the last 3 seeds, so a "new game" never repeats a recent layout.
export function loadRun() {
  const { data: saved, status } = slot().load();
  const q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('seed') : null;
  const sameGen = saved.gen === GEN_VERSION && Number.isFinite(saved.seed);
  let seed, forced = false, migrated = false;
  if (q && /^\d+$/.test(q)) { seed = +q >>> 0; forced = true; }
  else if (sameGen) seed = saved.seed >>> 0;
  else { migrated = saved.seed != null; seed = newSeed(); }
  const run = { seed, forced, migrated, saveStatus: status, recent: saved.recent || [], progress: (sameGen && saved.seed === seed && saved.progress) || {} };
  run.plan = generate(seed);
  saveRun(run);
  return run;
}
export function saveRun(run) {
  slot().save({ seed: run.seed, gen: GEN_VERSION, recent: run.recent.slice(-3), progress: run.progress });
}
// Wipes the saved run (settings are kept). Used by "reset progress" in the settings.
export function clearRun() { slot().clear(); }
// A brand-new layout for the next playthrough (after a win, or "لعبة جديدة").
export function freshRun(run) {
  let s; do { s = newSeed(); } while (run.recent.includes(s));
  run.recent = [...run.recent, run.seed].slice(-3);
  run.seed = s; run.progress = {}; run.forced = false;
  run.plan = generate(s);
  saveRun(run);
  return run;
}
