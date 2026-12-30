import { CENTER, hasPeg, type Position } from '../game/board.ts';
import { Game } from '../game/game.ts';
import { countSweeps } from '../game/moves.ts';

/** Ergebnis einer Wettkampf-Partie. App und Server rechnen mit genau diesem Code. */
export interface Score {
  readonly pegs: number;
  /** Letzter Stein in der Mitte. */
  readonly center: boolean;
  readonly sweeps: number;
}

/** Spielt die Züge nach. Wirft einen Fehler bei unerlaubten Zügen oder wenn die Partie nicht zu Ende ist. */
export function scoreGame(start: Position, moves: readonly number[]): Score {
  const game = new Game(start, moves);
  if (!game.isOver) throw new Error('Partie ist nicht zu Ende');
  return { pegs: game.pegs, center: game.pegs === 1 && hasPeg(game.position, CENTER), sweeps: countSweeps(moves) };
}

/** Punkte für eine Runde, egal ob Tagesaufgabe oder klassisches Brett. Hängen nur vom eigenen Ergebnis ab, nicht davon, wer noch mitspielt. */
export function pointsFor(s: Pick<Score, 'pegs' | 'center'>): number {
  if (s.pegs === 1) return s.center ? 100 : 80;
  return [60, 45, 30, 20, 10][s.pegs - 2] ?? 5;
}

export interface Ranked extends Score { readonly ms: number }

/** Reihenfolge der Rangliste: Steine, Mitte, Zugfolgen, Zeit. Negativ = a steht vor b. */
export function compareScores(a: Ranked, b: Ranked): number {
  return a.pegs - b.pegs || Number(b.center) - Number(a.center) || a.sweeps - b.sweeps || a.ms - b.ms;
}
/** Dieselbe Reihenfolge für die Datenbank. */
export const RANK_ORDER = 'pegs ASC, center DESC, sweeps ASC, ms ASC';
