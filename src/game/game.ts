import { CENTER, hasPeg, pegCount, type Position } from './board.ts';
import { MOVES, applyMove, legalMoves, type Move } from './moves.ts';

/**
 * running    – es gibt noch erlaubte Züge
 * won        – ein Stein übrig, in der Mitte (klassisches Ziel)
 * one-left   – ein Stein übrig, aber nicht in der Mitte
 * stuck      – mehrere Steine übrig, kein Zug mehr möglich
 */
export type GameStatus = 'running' | 'won' | 'one-left' | 'stuck';

export function statusOf(p: Position): GameStatus {
  if (legalMoves(p).length > 0) return 'running';
  if (pegCount(p) !== 1) return 'stuck';
  return hasPeg(p, CENTER) ? 'won' : 'one-left';
}

/** Eine Partie: Startstellung plus Zugliste. Alle Zwischenstellungen bleiben für „Rückgängig“ erhalten. */
export class Game {
  readonly start: Position;
  private readonly stack: Position[];
  private readonly played: number[] = [];

  constructor(start: Position, moveIds: readonly number[] = []) {
    this.start = start;
    this.stack = [start];
    for (const id of moveIds) {
      const move = MOVES[id];
      if (!move) throw new Error(`Unbekannter Zug: ${id}`);
      this.play(move);
    }
  }

  get position(): Position { return this.stack[this.stack.length - 1]!; }
  get moveIds(): readonly number[] { return this.played; }
  get moveCount(): number { return this.played.length; }
  get pegs(): number { return pegCount(this.position); }
  get status(): GameStatus { return statusOf(this.position); }
  get isOver(): boolean { return this.status !== 'running'; }

  positionAt(ply: number): Position {
    const p = this.stack[ply];
    if (!p) throw new Error(`Zug ${ply} gibt es nicht`);
    return p;
  }

  legalMoves(): Move[] { return legalMoves(this.position); }

  play(move: Move): void {
    this.stack.push(applyMove(this.position, move));
    this.played.push(move.id);
  }

  /** Nimmt den letzten Zug zurück, beliebig oft bis zum Start. */
  undo(): Move | null {
    const id = this.played.pop();
    if (id === undefined) return null;
    this.stack.pop();
    return MOVES[id]!;
  }
}
