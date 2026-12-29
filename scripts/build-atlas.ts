/**
 * Erzeugt public/atlas.bin: alle lösbaren Stellungen, die im Spiel vorkommen können.
 *
 * 1. Vorwärts: ab dem Start alle erreichbaren Stellungen sammeln (Spiegelungen/Drehungen nur einmal).
 * 2. Rückwärts: behalten, was sich bis zu einem Stein in der Mitte spielen lässt.
 *
 * Aufruf: npm run atlas   (dauert rund eine Minute, nur nötig, wenn sich Startstellungen ändern)
 */
import { writeFileSync } from 'node:fs';
import { CLASSIC_START, GOAL, pegCount, type Position } from '../src/game/board.ts';
import { MOVES } from '../src/game/moves.ts';
import { STARTS } from '../src/game/starts.ts';
import { canonKey, hiOfKey } from '../src/solver/symmetry.ts';
import { encodeAtlas } from '../src/solver/atlas.ts';

const M = MOVES.map((m) => [m.maskLo, m.maskHi, m.needLo, m.needHi] as const);

function uniqueSorted(a: Uint32Array): Uint32Array {
  a.sort();
  let n = 0;
  for (let i = 0; i < a.length; i++) if (i === 0 || a[i] !== a[i - 1]) a[n++] = a[i]!;
  return a.slice(0, n);
}

function children(level: Uint32Array): Uint32Array {
  let buf = new Uint32Array(Math.max(1024, level.length * 6));
  let n = 0;
  for (const key of level) {
    const lo = key | 0;
    const hi = hiOfKey(key);
    for (const [mLo, mHi, nLo, nHi] of M) {
      if ((lo & mLo) !== nLo || (hi & mHi) !== nHi) continue;
      if (n === buf.length) { const b = new Uint32Array(n * 2); b.set(buf); buf = b; }
      buf[n++] = canonKey(lo ^ mLo, hi ^ mHi);
    }
  }
  return uniqueSorted(buf.slice(0, n));
}

function has(a: Uint32Array, key: number): boolean {
  let l = 0;
  let r = a.length - 1;
  while (l <= r) {
    const m = (l + r) >> 1;
    if (a[m]! < key) l = m + 1;
    else if (a[m]! > key) r = m - 1;
    else return true;
  }
  return false;
}

function solvableLevels(start: Position): Uint32Array[] {
  const pegs = pegCount(start);
  const levels: Uint32Array[] = [];
  levels[pegs] = Uint32Array.of(canonKey(start.lo, start.hi));
  for (let n = pegs; n > 1; n--) levels[n - 1] = children(levels[n]!);
  const total = levels.reduce((s, l) => s + l.length, 0);
  const goal = canonKey(GOAL.lo, GOAL.hi);
  levels[1] = levels[1]!.filter((k) => k === goal);
  for (let n = 2; n <= pegs; n++) {
    const below = levels[n - 1]!;
    levels[n] = levels[n]!.filter((key) => {
      const lo = key | 0;
      const hi = hiOfKey(key);
      return M.some(([mLo, mHi, nLo, nHi]) => (lo & mLo) === nLo && (hi & mHi) === nHi && has(below, canonKey(lo ^ mLo, hi ^ mHi)));
    });
  }
  const solvable = levels.reduce((s, l) => s + l.length, 0);
  console.log(`${start === CLASSIC_START ? 'klassisch' : `${pegs} Steine`}: ${total} erreichbar, ${solvable} lösbar`);
  if (levels[pegs]!.length !== 1) throw new Error('Startstellung ist nicht lösbar');
  return levels;
}

const t0 = performance.now();
const classic = solvableLevels(CLASSIC_START);
// Spiegelbildlichkeit der klassischen Stellungen: Steine und Löcher vertauscht = Partie rückwärts gespielt.
for (let n = 1; n <= 32; n++) {
  if (classic[n]!.length !== classic[33 - n]!.length) throw new Error(`Symmetrie verletzt bei ${n} Steinen`);
}
const extra: Uint32Array[] = Array.from({ length: 33 }, () => new Uint32Array(0));
for (const s of STARTS) {
  if (s.id === 'classic') continue;
  const levels = solvableLevels(s.position);
  for (let n = 1; n < levels.length; n++) {
    const fresh = levels[n]!.filter((k) => !has(classic[n]!, k));
    const both = new Uint32Array(extra[n]!.length + fresh.length);
    both.set(extra[n]!);
    both.set(fresh, extra[n]!.length);
    extra[n] = uniqueSorted(both);
  }
}
console.log('Zusätzliche Übungsstellungen:', extra.reduce((s, l) => s + l.length, 0));
const bytes = encodeAtlas(classic, extra);
writeFileSync(new URL('../public/atlas.bin', import.meta.url), bytes);
console.log(`atlas.bin: ${(bytes.length / 1e6).toFixed(2)} MB in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
