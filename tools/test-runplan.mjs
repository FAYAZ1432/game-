// Solvability test for the seeded run plan: node tools/test-runplan.mjs [count]
// Generates `count` seeds (default 1000) and fails if any run cannot be completed.
import { generate, solve, boardPowered } from '../js/runplan.js';
const N = +(process.argv[2] || 1000);
let bad = 0, fallback = 0; const layouts = new Set();
for (let i = 1; i <= N; i++) {
  const p = generate(Math.imul(i, 2654435761) >>> 0);
  const r = solve(p);
  if (!r.ok) { bad++; console.error('seed', p.seed, r.problems); }
  if (p.fallback) fallback++;
  for (const S of p.sections) for (const l of S.locks) if (l.type === 'circuit' && boardPowered(l.board)) { bad++; console.error('circuit starts solved', p.seed); }
  layouts.add(JSON.stringify(p.sections.map((x) => [x.plan, x.keyK, x.doorKind, x.locks.map((l) => l.type)])));
}
const same = JSON.stringify(generate(42)) === JSON.stringify(generate(42));
console.log(`${N} seeds: ${bad} unsolvable, ${fallback} fallback, ${layouts.size} distinct layouts, deterministic: ${same}`);
process.exit(bad || !same ? 1 : 0);
