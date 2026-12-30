import { CELLS, cellAt, cellName, type Position } from './board.ts';

/** Ein Sprung: `from` springt über `over` nach `to`. */
export interface Move {
  readonly id: number;
  readonly from: number;
  readonly over: number;
  readonly to: number;
  /** Bitmasken: alle drei beteiligten Felder … */
  readonly maskLo: number;
  readonly maskHi: number;
  /** … und die zwei, auf denen Steine liegen müssen. */
  readonly needLo: number;
  readonly needHi: number;
}

/** Alle 76 Sprünge, die das Brett überhaupt hergibt. Diagonalen gibt es nicht. */
export const MOVES: readonly Move[] = (() => {
  const list: Move[] = [];
  const bitLo = (c: number) => (c < 32 ? 1 << c : 0);
  const bitHi = (c: number) => (c === 32 ? 1 : 0);
  for (const { index: from, row, col } of CELLS) {
    for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
      const over = cellAt(row + dr, col + dc);
      const to = cellAt(row + 2 * dr, col + 2 * dc);
      if (over < 0 || to < 0) continue;
      const needLo = bitLo(from) | bitLo(over);
      const needHi = bitHi(from) | bitHi(over);
      list.push({
        id: list.length, from, over, to, needLo, needHi,
        maskLo: needLo | bitLo(to), maskHi: needHi | bitHi(to),
      });
    }
  }
  return list;
})();

/** Erlaubt: Stein auf `from`, Stein auf `over`, `to` ist leer. */
export function isLegal(p: Position, move: Move): boolean {
  return (p.lo & move.maskLo) === move.needLo && (p.hi & move.maskHi) === move.needHi;
}

export function legalMoves(p: Position): Move[] {
  return MOVES.filter((m) => isLegal(p, m));
}

export function findMove(from: number, to: number): Move | undefined {
  return MOVES.find((m) => m.from === from && m.to === to);
}

/** Führt den Zug aus. Alle drei Felder wechseln ihren Zustand (XOR). */
export function applyMove(p: Position, move: Move): Position {
  if (!isLegal(p, move)) throw new Error(`Unerlaubter Zug: ${moveName(move)}`);
  return { lo: p.lo ^ move.maskLo, hi: p.hi ^ move.maskHi };
}

export function moveName(move: Move): string {
  return `${cellName(move.from)} → ${cellName(move.to)}`;
}

/** Zugfolgen: Springt derselbe Stein mehrmals hintereinander, zählt das als eine. */
export function countSweeps(moves: readonly number[]): number {
  return moves.reduce((n, id, i) => n + (i > 0 && MOVES[moves[i - 1]!]!.to === MOVES[id]!.from ? 0 : 1), 0);
}
