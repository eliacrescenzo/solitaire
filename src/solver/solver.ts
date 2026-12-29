import { CELLS, CENTER, GOAL, popcount32, type Position } from '../game/board.ts';
import { MOVES } from '../game/moves.ts';
import type { Atlas } from './atlas.ts';
import { canonKey, inCenterClass } from './symmetry.ts';

export type SolveStatus = 'solved' | 'unsolvable' | 'timeout' | 'aborted';
export interface SolveResult {
  readonly status: SolveStatus;
  /** Zug-Nummern bis zum Ziel (nur bei `solved`). */
  readonly moves: number[];
  readonly nodes: number;
}
export interface SolveOptions {
  readonly timeLimitMs?: number;
  readonly shouldStop?: () => boolean;
}

/** Speicherschonende Menge von 32-Bit-Schlüsseln (Memoisierung bereits widerlegter Stellungen). */
export class KeySet {
  private table = new Uint32Array(1 << 12);
  private hasZero = false;
  private readonly maxSize: number;
  size = 0;
  constructor(maxSize = 6_000_000) { this.maxSize = maxSize; }

  has(key: number): boolean {
    if (key === 0) return this.hasZero;
    const mask = this.table.length - 1;
    let i = (Math.imul(key, 0x9e3779b1) >>> 8) & mask;
    while (this.table[i] !== 0) {
      if (this.table[i] === key) return true;
      i = (i + 1) & mask;
    }
    return false;
  }

  add(key: number): boolean {
    if (key === 0) { const fresh = !this.hasZero; this.hasZero = true; return fresh; }
    if (this.size >= this.maxSize) return !this.has(key);
    if (this.size * 2 >= this.table.length) this.grow();
    return this.insert(key);
  }

  private insert(key: number): boolean {
    const mask = this.table.length - 1;
    let i = (Math.imul(key, 0x9e3779b1) >>> 8) & mask;
    while (this.table[i] !== 0) {
      if (this.table[i] === key) return false;
      i = (i + 1) & mask;
    }
    this.table[i] = key;
    this.size++;
    return true;
  }

  private grow(): void {
    const old = this.table;
    this.table = new Uint32Array(old.length * 2);
    this.size = 0;
    for (const k of old) if (k !== 0) this.insert(k);
  }
}

/**
 * Wertfunktionen („Pagoden“): Jedes Feld bekommt eine Zahl, sodass kein Sprung die
 * Summe aller besetzten Felder je erhöht. Liegt die Summe unter dem Wert der Mitte,
 * ist das Ziel beweisbar unerreichbar – ohne einen einzigen Zug zu rechnen.
 * Angegeben je Feldgruppe (Felder, die durch Drehen/Spiegeln ineinander übergehen).
 */
const ORBIT = new Map([['0,3', 0], ['1,3', 1], ['2,3', 2], ['3,3', 3], ['0,2', 4], ['1,2', 5], ['2,2', 6]]);
export const PAGODAS: readonly (readonly number[])[] = [
  [0, 1, 1, 2, -1, 1, 0],
  [0, 1, 0, 1, 0, 0, 0],
  [1, 0, 1, 1, -1, 1, 0],
];
export function pagodaCells(orbits: readonly number[]): number[] {
  return CELLS.map(({ row, col }) => {
    const r = Math.min(row, 6 - row);
    const c = Math.min(col, 6 - col);
    return orbits[ORBIT.get(`${Math.min(r, c)},${Math.max(r, c)}`)!]!;
  });
}
const PRUNERS = PAGODAS.map((orbits) => {
  const cells = pagodaCells(orbits);
  const groups = new Map<number, { lo: number; hi: number }>();
  cells.forEach((v, i) => {
    if (v === 0) return;
    const g = groups.get(v) ?? { lo: 0, hi: 0 };
    if (i === 32) g.hi = 1; else g.lo |= 1 << i;
    groups.set(v, g);
  });
  return { goal: cells[CENTER]!, groups: [...groups].map(([value, m]) => ({ value, ...m })) };
});

/** true = durch eine Wertfunktion als unlösbar bewiesen. */
export function provenDead(lo: number, hi: number): boolean {
  for (const p of PRUNERS) {
    let sum = 0;
    for (const g of p.groups) sum += g.value * (popcount32(lo & g.lo) + (hi & g.hi));
    if (sum < p.goal) return true;
  }
  return false;
}

// Zuerst Sprünge vom Rand nach innen probieren: findet Lösungen deutlich schneller.
const edge = (cell: number) => Math.abs(CELLS[cell]!.row - 3) + Math.abs(CELLS[cell]!.col - 3);
const ORDER = [...MOVES].sort((a, b) => (edge(b.from) - edge(b.to)) - (edge(a.from) - edge(a.to)) || edge(b.over) - edge(a.over));

export class Solver {
  /** Stellungen, von denen aus nachweislich kein Weg zum Ziel führt. Bleibt zwischen Anfragen erhalten. */
  readonly dead = new KeySet();

  /** Tiefensuche in Häppchen: gibt regelmäßig die Kontrolle ab, damit sie abgebrochen werden kann. */
  *search(p: Position, options: SolveOptions = {}): Generator<void, SolveResult> {
    const deadline = performance.now() + (options.timeLimitMs ?? Infinity);
    if (!inCenterClass(p.lo, p.hi)) return { status: 'unsolvable', moves: [], nodes: 0 };
    let { lo, hi } = p;
    let nodes = 0;
    const next: number[] = [0];
    const path: number[] = [];
    while (next.length > 0) {
      if (lo === GOAL.lo && hi === GOAL.hi) return { status: 'solved', moves: path.map((i) => ORDER[i]!.id), nodes };
      const d = next.length - 1;
      let i = next[d]!;
      if (i === 0) {
        nodes++;
        if ((nodes & 2047) === 0) {
          if (options.shouldStop?.()) return { status: 'aborted', moves: [], nodes };
          if (performance.now() > deadline) return { status: 'timeout', moves: [], nodes };
          yield;
        }
        if (provenDead(lo, hi)) i = ORDER.length;
      }
      let advanced = false;
      for (; i < ORDER.length; i++) {
        const m = ORDER[i]!;
        if ((lo & m.maskLo) !== m.needLo || (hi & m.maskHi) !== m.needHi) continue;
        const nLo = lo ^ m.maskLo;
        const nHi = hi ^ m.maskHi;
        if (this.dead.has(canonKey(nLo, nHi))) continue;
        next[d] = i + 1;
        path.push(i);
        next.push(0);
        lo = nLo;
        hi = nHi;
        advanced = true;
        break;
      }
      if (advanced) continue;
      this.dead.add(canonKey(lo, hi));
      next.pop();
      const back = path.pop();
      if (back !== undefined) {
        lo ^= ORDER[back]!.maskLo;
        hi ^= ORDER[back]!.maskHi;
      }
    }
    return { status: 'unsolvable', moves: [], nodes };
  }

  solve(p: Position, options: SolveOptions = {}): SolveResult {
    const run = this.search(p, options);
    for (;;) {
      const step = run.next();
      if (step.done) return step.value;
    }
  }
}

/**
 * Beantwortet „Ist diese Stellung noch lösbar?“.
 * Mit Atlas sofort und exakt. Er enthält jede lösbare Stellung, die in dieser App
 * entstehen kann; fehlt eine, ist sie unlösbar. Ohne Atlas rechnet der Solver
 * mit Zeitlimit; null bedeutet dann ehrlich „nicht rechtzeitig entschieden“.
 */
export class Oracle {
  readonly atlas: Atlas | null;
  readonly solver = new Solver();
  private readonly alive = new KeySet();
  timeLimitMs = 150;
  constructor(atlas: Atlas | null) { this.atlas = atlas; }

  solvable(lo: number, hi: number): boolean | null {
    if (this.atlas) return this.atlas.has(lo, hi);
    if (!inCenterClass(lo, hi)) return false;
    const key = canonKey(lo, hi);
    if (this.alive.has(key)) return true;
    if (this.solver.dead.has(key)) return false;
    const r = this.solver.solve({ lo, hi }, { timeLimitMs: this.timeLimitMs });
    if (r.status === 'solved') {
      // Jede Stellung auf dem gefundenen Weg ist ebenfalls lösbar.
      let a = lo;
      let b = hi;
      this.alive.add(key);
      for (const id of r.moves) {
        a ^= MOVES[id]!.maskLo;
        b ^= MOVES[id]!.maskHi;
        this.alive.add(canonKey(a, b));
      }
      return true;
    }
    return r.status === 'unsolvable' ? false : null;
  }
}
