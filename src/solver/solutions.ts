import { pegCount, type Position } from '../game/board.ts';
import { MOVES, applyMove, legalMoves } from '../game/moves.ts';
import { analyzePosition, isGoal } from './analyze.ts';
import type { Oracle, SolveOptions } from './solver.ts';

export interface SolutionPath {
  readonly kind: 'safe' | 'short' | 'risky' | 'found';
  readonly moves: readonly number[];
  /** Zugfolgen: Springt derselbe Stein mehrmals hintereinander, zählt das als eine. */
  readonly sweeps: number;
  /** Durchschnittlicher Anteil der Züge, die an jeder Stelle richtig gewesen wären (0–1). */
  readonly ease: number;
  /** Stellen, an denen nur ein einziger von mehreren Zügen richtig ist. */
  readonly forced: number;
}

export function countSweeps(moves: readonly number[]): number {
  return moves.reduce((n, id, i) => n + (i > 0 && MOVES[moves[i - 1]!]!.to === MOVES[id]!.from ? 0 : 1), 0);
}

function measure(oracle: Oracle, start: Position, kind: SolutionPath['kind'], moves: number[]): SolutionPath {
  let p = start;
  let ease = 0;
  let forced = 0;
  for (const id of moves) {
    const legal = legalMoves(p);
    const good = legal.filter((m) => { const q = applyMove(p, m); return oracle.solvable(q.lo, q.hi) === true; }).length;
    ease += good / legal.length;
    if (good === 1 && legal.length > 1) forced++;
    p = applyMove(p, MOVES[id]!);
  }
  return { kind, moves, sweeps: countSweeps(moves), ease: moves.length ? ease / moves.length : 1, forced };
}

function* greedy(oracle: Oracle, start: Position, sign: 1 | -1): Generator<void, number[]> {
  const path: number[] = [];
  let p = start;
  while (!isGoal(p)) {
    const good = analyzePosition(oracle, p).moves.filter((m) => m.solvable);
    if (good.length === 0) return [];
    good.sort((a, b) => sign * (b.room - a.room) || a.move - b.move);
    path.push(good[0]!.move);
    p = applyMove(p, MOVES[good[0]!.move]!);
    yield;
  }
  return path;
}

/** Sucht einen Weg mit möglichst wenigen Zugfolgen: Schicht für Schicht, die besten `width` Zwischenstände bleiben. */
function* fewSweeps(oracle: Oracle, start: Position, width: number): Generator<void, number[]> {
  interface Node { p: Position; last: number; cost: number; move: number; prev: Node | null }
  let level: Node[] = [{ p: start, last: -1, cost: 0, move: -1, prev: null }];
  for (let left = pegCount(start) - 1; left > 0; left--) {
    const next = new Map<number, Node>();
    let i = 0;
    for (const n of level) {
      if ((++i & 127) === 0) yield;
      for (const m of legalMoves(n.p)) {
        const p = applyMove(n.p, m);
        const cost = n.cost + (m.from === n.last ? 0 : 1);
        const key = ((p.lo >>> 0) * 2 + p.hi) * 64 + m.to;
        const old = next.get(key);
        if (old && old.cost <= cost) continue;
        if (!old && oracle.solvable(p.lo, p.hi) !== true) continue;
        next.set(key, { p, last: m.to, cost, move: m.id, prev: n });
      }
    }
    level = [...next.values()].sort((a, b) => a.cost - b.cost).slice(0, width);
    yield;
  }
  const path: number[] = [];
  for (let n: Node | null = level[0] ?? null; n?.prev; n = n.prev) path.unshift(n.move);
  return path;
}

/** Findet mehrere vollständige Lösungswege und macht sie vergleichbar. Leer = nicht lösbar oder abgebrochen. */
export function* findSolutions(oracle: Oracle, start: Position, options: SolveOptions = {}): Generator<void, SolutionPath[]> {
  if (!oracle.atlas) {
    const r = yield* oracle.solver.search(start, options);
    return r.status === 'solved' ? [measure(oracle, start, 'found', r.moves)] : [];
  }
  if (oracle.solvable(start.lo, start.hi) !== true) return [];
  const deadline = performance.now() + (options.timeLimitMs ?? Infinity);
  const found: SolutionPath[] = [];
  const jobs = [['safe', greedy(oracle, start, 1)], ['short', fewSweeps(oracle, start, 700)], ['risky', greedy(oracle, start, -1)]] as const;
  for (const [kind, job] of jobs) {
    let step = job.next();
    while (!step.done) {
      if (options.shouldStop?.()) return found;
      if (performance.now() > deadline && found.length > 0) return found;
      yield;
      step = job.next();
    }
    const moves = step.value;
    if (moves.length && !found.some((f) => f.moves.join() === moves.join())) found.push(measure(oracle, start, kind, moves));
  }
  return found;
}
