import { describe, expect, it } from 'vitest';
import { CELLS, CLASSIC_START, GOAL, fromCells, pegCells, pegCount, type Position } from '../src/game/board.ts';
import { Game } from '../src/game/game.ts';
import { MOVES, applyMove, legalMoves } from '../src/game/moves.ts';
import { STARTS } from '../src/game/starts.ts';
import { analyzePosition, fewestPegs } from '../src/solver/analyze.ts';
import { Atlas, encodeAtlas } from '../src/solver/atlas.ts';
import { countSweeps, findSolutions } from '../src/solver/solutions.ts';
import { KeySet, Oracle, PAGODAS, Solver, pagodaCells, provenDead } from '../src/solver/solver.ts';
import { canonKey, hiOfKey, inCenterClass, mapCell } from '../src/solver/symmetry.ts';
import { atlasOracle, board, loadAtlas, mv, random, randomPosition } from './helpers.ts';

const oracle = atlasOracle();
const atlas = oracle.atlas!;
function run<T>(g: Generator<void, T>): T { for (;;) { const s = g.next(); if (s.done) return s.value; } }
/** Einfachste denkbare Suche ohne alle Tricks – als unabhängiger Maßstab. */
function naive(p: Position, memo = new Map<string, boolean>()): boolean {
  if (p.lo === GOAL.lo && p.hi === GOAL.hi) return true;
  const key = `${p.lo},${p.hi}`;
  const known = memo.get(key);
  if (known !== undefined) return known;
  const ok = legalMoves(p).some((m) => naive(applyMove(p, m), memo));
  memo.set(key, ok);
  return ok;
}

describe('Mathematische Grundlagen', () => {
  it('Schlüssel ist für alle 8 Spiegelungen/Drehungen gleich und umkehrbar', () => {
    const rnd = random(3);
    for (let i = 0; i < 400; i++) {
      const p = randomPosition(rnd, 1 + (i % 28));
      const key = canonKey(p.lo, p.hi);
      for (let s = 0; s < 8; s++) {
        const q = fromCells(pegCells(p).map((c) => mapCell(s, c)));
        expect(canonKey(q.lo, q.hi)).toBe(key);
      }
      const back = { lo: key | 0, hi: hiOfKey(key) };
      expect(pegCount(back)).toBe(pegCount(p));
    }
  });
  it('Drei-Farben-Regel bleibt bei jedem Zug erhalten', () => {
    const rnd = random(4);
    expect(inCenterClass(GOAL.lo, GOAL.hi)).toBe(true);
    for (let i = 0; i < 300; i++) {
      const p = randomPosition(rnd, i % 30);
      expect(inCenterClass(p.lo, p.hi)).toBe(true);
    }
    expect(inCenterClass(board('D3').lo, 0)).toBe(false);
  });
  it('Wertfunktionen sind gültig: kein Sprung erhöht die Summe', () => {
    for (const o of PAGODAS) {
      const v = pagodaCells(o);
      for (const m of MOVES) expect(v[m.from]! + v[m.over]!).toBeGreaterThanOrEqual(v[m.to]!);
    }
  });
  it('Wertfunktionen verwerfen nie eine lösbare Stellung', () => {
    const rnd = random(5);
    for (let i = 0; i < 3000; i++) {
      const p = atlas.sample(2 + (i % 15), rnd);
      expect(provenDead(p.lo, p.hi)).toBe(false);
    }
  });
  it('KeySet merkt sich Schlüssel einschließlich 0', () => {
    const s = new KeySet();
    for (let i = 0; i < 9000; i++) expect(s.add(i * 7)).toBe(true);
    for (let i = 0; i < 9000; i++) expect(s.has(i * 7)).toBe(true);
    expect(s.has(1)).toBe(false);
    expect(s.add(0)).toBe(false);
  });
});

describe('Solver', () => {
  it.each(STARTS.map((s) => [s.name, s] as const))('löst „%s“ vollständig, Weg nachgespielt', (_n, s) => {
    const r = new Solver().solve(s.position, { timeLimitMs: 20000 });
    expect(r.status).toBe('solved');
    expect(r.moves).toHaveLength(pegCount(s.position) - 1);
    expect(new Game(s.position, r.moves).status).toBe('won');
  });
  it('stimmt bei kleinen Stellungen mit einer naiven Vollsuche überein', () => {
    const rnd = random(6);
    const memo = new Map<string, boolean>();
    let yes = 0;
    for (let i = 0; i < 400; i++) {
      const p = i % 2 ? atlas.sample(4 + (i % 7), rnd) : randomPosition(rnd, 21 + (i % 7));
      const truth = naive(p, memo);
      yes += Number(truth);
      expect(new Solver().solve(p).status).toBe(truth ? 'solved' : 'unsolvable');
      expect(atlas.has(p.lo, p.hi)).toBe(truth);
    }
    expect(yes).toBeGreaterThan(150);
    expect(yes).toBeLessThan(400);
  });
  it('erkennt Sackgassen', () => {
    expect(new Solver().solve(board('A3', 'G5')).status).toBe('unsolvable');
    expect(new Solver().solve(board('D1')).status).toBe('unsolvable');
    expect(new Solver().solve(board('D2', 'D3')).moves).toEqual([mv('D2', 'D4').id]);
  });
  it('hält Zeitlimit und Abbruch ein', () => {
    const hard = applyMove(CLASSIC_START, mv('D2', 'D4'));
    let asked = 0;
    expect(new Solver().solve(hard, { shouldStop: () => ++asked > 1 }).status).toBe('aborted');
    expect(new Solver().solve(hard, { timeLimitMs: 0 }).status).toBe('timeout');
  });
});

describe('Lösungsatlas', () => {
  it('enthält die bekannte Zahl von 1.679.072 lösbaren klassischen Stellungen', () => {
    let sum = 0;
    for (let n = 1; n <= 32; n++) sum += atlas.count(n);
    expect(sum).toBe(1679072);
    expect(atlas.count(32)).toBe(1);
    expect(atlas.count(1)).toBe(1);
  });
  it('kennt alle Startstellungen, und jede lösbare Stellung hat einen lösbaren Folgezug', () => {
    for (const s of STARTS) expect(atlas.has(s.position.lo, s.position.hi)).toBe(true);
    const rnd = random(8);
    for (let i = 0; i < 3000; i++) {
      const p = atlas.sample(2 + (i % 15), rnd);
      expect(legalMoves(p).some((m) => { const q = applyMove(p, m); return atlas.has(q.lo, q.hi); })).toBe(true);
    }
  });
  it('lehnt beschädigte Dateien ab', () => {
    expect(() => new Atlas(new Uint8Array(500))).toThrow();
    const empty = Array.from({ length: 33 }, () => new Uint32Array(0));
    const lists = [...empty];
    lists[3] = Uint32Array.of(5, 300, 4294967295);
    const bytes = encodeAtlas(lists, empty);
    expect(new Atlas(bytes).count(3)).toBe(3);
    expect(() => new Atlas(bytes.slice(0, -1))).toThrow();
  });
});

describe('Zuganalyse', () => {
  it('bewertet am Start alle vier Züge gleich (Symmetrie)', () => {
    const f = analyzePosition(oracle, CLASSIC_START);
    expect(f.solvable).toBe(true);
    expect(f.moves).toHaveLength(4);
    expect(new Set(f.moves.map((m) => m.room.toFixed(9))).size).toBe(1);
  });
  it('rechnet die Reststeine genauso aus wie eine naive Suche', () => {
    const least = (p: Position): number => Math.min(pegCount(p), ...legalMoves(p).map((m) => least(applyMove(p, m))));
    const rnd = random(11);
    for (let i = 0; i < 80; i++) {
      const p = randomPosition(rnd, 23 + (i % 4));
      const r = fewestPegs(p, 5000);
      expect(r).toEqual({ pegs: least(p), exact: true });
    }
  });
  it('unlösbar heißt: nie weniger als zwei Steine, solange noch zwei liegen', () => {
    const rnd = random(12);
    for (let i = 0; i < 300; i++) {
      const p = randomPosition(rnd, 18 + (i % 10));
      if (pegCount(p) > 1 && !atlas.has(p.lo, p.hi)) expect(fewestPegs(p, 200).pegs).toBeGreaterThanOrEqual(2);
    }
  });
  it('arbeitet auch ohne Atlas und kommt zum selben Urteil', () => {
    const alone = new Oracle(null);
    const rnd = random(13);
    for (let i = 0; i < 40; i++) {
      const p = i % 2 ? atlas.sample(9, rnd) : randomPosition(rnd, 20);
      const a = analyzePosition(alone, p);
      const b = analyzePosition(oracle, p);
      expect(a.solvable).toBe(b.solvable);
      expect(a.moves.map((m) => m.solvable)).toEqual(b.moves.map((m) => m.solvable));
    }
  });
});

describe('Lösungswege vergleichen', () => {
  it('liefert mehrere gültige, verschiedene Wege mit Kennzahlen', () => {
    const paths = run(findSolutions(oracle, CLASSIC_START));
    expect(paths.map((p) => p.kind)).toEqual(['safe', 'short', 'risky']);
    for (const p of paths) {
      expect(p.moves).toHaveLength(31);
      expect(new Game(CLASSIC_START, p.moves).status).toBe('won');
      expect(p.sweeps).toBe(countSweeps(p.moves));
      expect(p.sweeps).toBeGreaterThanOrEqual(18); // bewiesenes Minimum (Beasley 1964)
    }
    expect(paths[1]!.sweeps).toBeLessThanOrEqual(paths[0]!.sweeps);
    expect(paths[0]!.ease).toBeGreaterThan(paths[2]!.ease);
    console.log(paths.map((p) => `${p.kind}: ${p.sweeps} Zugfolgen, ease ${p.ease.toFixed(2)}, forced ${p.forced}`).join('\n'));
  });
  it('liefert nichts bei Sackgassen und hört auf Abbruch', () => {
    expect(run(findSolutions(oracle, board('A3', 'G5')))).toEqual([]);
    expect(run(findSolutions(oracle, CLASSIC_START, { shouldStop: () => true }))).toEqual([]);
    expect(run(findSolutions(new Oracle(null), CLASSIC_START, { timeLimitMs: 20000 }))).toHaveLength(1);
  });
  it('Atlasdatei lässt sich wiederholt laden', () => {
    expect(loadAtlas().count(10)).toBe(atlas.count(10));
    expect(CELLS).toHaveLength(33);
  });
});
