import { CELLS, CENTER, GOAL, popcount32, type Position } from '../game/board.ts';
import { MOVES, applyMove, legalMoves } from '../game/moves.ts';
import type { Oracle } from './solver.ts';
import { KeySet } from './solver.ts';
import { canonKey, inCenterClass } from './symmetry.ts';

/** Reine Fakten zu einem Zug. Die Bewertung in Worten macht der Coach. */
export interface MoveFacts {
  readonly move: number;
  /** Ist das klassische Ziel danach noch erreichbar? null = nicht rechtzeitig entschieden. */
  readonly solvable: boolean | null;
  /** Spielraum 0–1: Wie wahrscheinlich bleibt man auf Lösungskurs, wenn man die nächsten Züge zufällig spielt? */
  readonly room: number;
  readonly replies: number;
  readonly winningReplies: number;
  /** Kleinste gefundene Reststeinzahl; `exact` = bewiesen, sonst „höchstens so viele“. */
  readonly best: { readonly pegs: number; readonly exact: boolean };
}
export interface PositionFacts {
  readonly solvable: boolean | null;
  readonly moves: readonly MoveFacts[];
}

export const ROOM_DEPTH = 4;

export function analyzePosition(oracle: Oracle, p: Position): PositionFacts {
  const depth = oracle.atlas ? ROOM_DEPTH : 1;
  const memo = new Map<number, number>();
  const room = (q: Position, left: number): number => {
    if (left === 0 || (q.lo === GOAL.lo && q.hi === GOAL.hi)) return 1;
    const key = canonKey(q.lo, q.hi) * 8 + left;
    const known = memo.get(key);
    if (known !== undefined) return known;
    const moves = legalMoves(q);
    let sum = 0;
    for (const m of moves) {
      const next = applyMove(q, m);
      if (oracle.solvable(next.lo, next.hi) === true) sum += room(next, left - 1);
    }
    const value = moves.length ? sum / moves.length : 0;
    memo.set(key, value);
    return value;
  };
  const moves = legalMoves(p).map((m): MoveFacts => {
    const after = applyMove(p, m);
    const solvable = oracle.solvable(after.lo, after.hi);
    const replies = legalMoves(after);
    return {
      move: m.id,
      solvable,
      room: solvable ? room(after, depth) : 0,
      replies: replies.length,
      winningReplies: solvable ? replies.filter((r) => {
        const n = applyMove(after, r);
        return oracle.solvable(n.lo, n.hi) === true;
      }).length : 0,
      best: solvable ? { pegs: 1, exact: true } : fewestPegs(after),
    };
  });
  const self = oracle.atlas ? oracle.solvable(p.lo, p.hi)
    : moves.some((m) => m.solvable) ? true : moves.some((m) => m.solvable === null) ? null : oracle.solvable(p.lo, p.hi);
  return { solvable: self, moves };
}

/** Steine auf Randfeldern lassen sich schwerer abräumen. */
const COST = CELLS.map(({ row, col }) => {
  const e = Math.abs(row - 3) + Math.abs(col - 3);
  return e === 4 ? 4 : e === 3 ? 2 : 1;
});

/**
 * Mit wie wenigen Steinen lässt sich die Stellung bestenfalls beenden?
 * Geht Zug für Zug alle Folgestellungen durch und behält höchstens `width` davon.
 * Musste nie etwas verworfen werden, ist das Ergebnis bewiesen.
 */
export function fewestPegs(p: Position, width = 400): { pegs: number; exact: boolean } {
  // Meist findet schon eine schmale Suche das Optimum; nur sonst wird breit gesucht.
  const quick = beam(p, Math.min(width, 24));
  if (quick.exact || width <= 24) return quick;
  const wide = beam(p, width);
  return wide.pegs <= quick.pegs ? wide : quick;
}

function beam(p: Position, width: number): { pegs: number; exact: boolean } {
  const symmetric = inCenterClass(p.lo, p.hi);
  let level: { lo: number; hi: number }[] = [{ lo: p.lo, hi: p.hi }];
  let pegs = popcount32(p.lo) + p.hi;
  let exact = true;
  for (;;) {
    const seen = new KeySet();
    const next: { lo: number; hi: number }[] = [];
    for (const q of level) {
      for (const m of MOVES) {
        if ((q.lo & m.maskLo) !== m.needLo || (q.hi & m.maskHi) !== m.needHi) continue;
        const lo = q.lo ^ m.maskLo;
        const hi = q.hi ^ m.maskHi;
        if (symmetric && !seen.add(canonKey(lo, hi))) continue;
        next.push({ lo, hi });
      }
    }
    if (next.length === 0) break;
    pegs--;
    if (next.length > width) {
      exact = false;
      const scored = next.map((q) => ({ q, s: burden(q) })).sort((a, b) => a.s - b.s);
      level = scored.slice(0, width).map((x) => x.q);
    } else level = next;
    // Ist das Ziel unerreichbar, sind zwei Steine das beste mögliche Ergebnis: Ein letzter
    // Sprung an den Rand (z. B. D3 → D1) hätte immer auch in die Mitte gehen können.
  }
  return { pegs, exact: exact || pegs <= 2 };
}

function burden(q: { lo: number; hi: number }): number {
  let cost = q.hi ? COST[32]! : 0;
  for (let i = 0; i < 32; i++) if ((q.lo >>> i) & 1) cost += COST[i]!;
  for (const m of MOVES) if ((q.lo & m.maskLo) === m.needLo && (q.hi & m.maskHi) === m.needHi) cost -= 1.5;
  return cost;
}

export function isGoal(p: Position): boolean {
  return p.lo === 1 << CENTER && p.hi === 0;
}
