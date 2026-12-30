import type { Position } from '../game/board.ts';
import { Game } from '../game/game.ts';
import { MOVES, type Move } from '../game/moves.ts';
import { evaluateMove, type Evaluation } from '../coach/coach.ts';
import type { Decision } from '../coach/types.ts';
import type { PositionFacts } from '../solver/analyze.ts';

export interface StartInfo { readonly id: string; readonly name: string; readonly position: Position }

/** Entscheidung samt der Stellung, in der sie getroffen wurde (nötig auch für zurückgenommene Züge). */
export interface LoggedDecision extends Decision { readonly lo: number; readonly hi: number }

/** Gesetzt, wenn die Partie im Wettkampf gespielt wird: ohne Hilfe, mit Uhr. */
export interface ContestInfo { readonly attemptId: string; readonly player: string; readonly mode: 'daily' | 'classic'; readonly startedAt: number }

export interface SessionData {
  id: string;
  start: { id: string; name: string; lo: number; hi: number };
  moves: number[];
  decisions: LoggedDecision[];
  shown: string[];
  undos: number;
  hints: number;
  contest?: ContestInfo | undefined;
}

const showKey = (p: Position, move: number) => `${p.lo},${p.hi}:${move}`;

/** Eine laufende Partie mit allem, was der Coach darüber wissen muss. Kennt keine Oberfläche. */
export class Session {
  readonly id: string;
  readonly start: StartInfo;
  readonly game: Game;
  readonly decisions: LoggedDecision[];
  private readonly shown: Set<string>;
  undos: number;
  hints: number;
  readonly contest: ContestInfo | null;

  constructor(start: StartInfo, id: string, data?: Partial<SessionData>) {
    this.contest = data?.contest ?? null;
    this.start = start;
    this.id = id;
    this.game = new Game(start.position, data?.moves);
    this.decisions = data?.decisions?.map((d) => ({ ...d })) ?? [];
    this.shown = new Set(data?.shown);
    this.undos = data?.undos ?? 0;
    this.hints = data?.hints ?? 0;
  }

  static restore(d: SessionData): Session {
    return new Session({ id: d.start.id, name: d.start.name, position: { lo: d.start.lo, hi: d.start.hi } }, d.id, d);
  }

  toData(): SessionData {
    const { id, name, position } = this.start;
    return {
      id: this.id, start: { id, name, ...position }, moves: [...this.game.moveIds], decisions: this.decisions,
      shown: [...this.shown], undos: this.undos, hints: this.hints,
      ...(this.contest ? { contest: this.contest } : {}),
    };
  }

  /** Der Coach hat dem Spieler diesen Zug gezeigt. Wer ihn dann spielt, bekommt ihn nicht als eigene Leistung angerechnet. */
  markShown(p: Position, move: number): void { this.shown.add(showKey(p, move)); }

  play(move: Move): void {
    const p = this.game.position;
    const ply = this.game.moveCount;
    this.game.play(move);
    // Derselbe Zug in derselben Stellung zählt nur einmal, auch nach Zurücknehmen und Wiederholen.
    const again = this.decisions.find((d) => d.undone && d.move === move.id && d.lo === p.lo && d.hi === p.hi);
    if (again) { again.undone = false; return; }
    this.decisions.push({
      ply, move: move.id, lo: p.lo, hi: p.hi, rating: null, theme: null, best: null, legal: 0, winning: 0, chance: 0,
      lostGoal: false, assisted: this.shown.has(showKey(p, move.id)), undone: false,
    });
  }

  undo(): Move | null {
    const move = this.game.undo();
    if (!move) return null;
    this.undos++;
    const p = this.game.position;
    const d = this.decisions.find((x) => !x.undone && x.ply === this.game.moveCount && x.move === move.id && x.lo === p.lo && x.hi === p.hi);
    if (d) d.undone = true;
    return move;
  }

  /** Entscheidungen, die noch keine Bewertung haben. */
  unrated(): LoggedDecision[] { return this.decisions.filter((d) => d.rating === null); }

  rate(d: LoggedDecision, facts: PositionFacts): Evaluation {
    const e = evaluateMove({ lo: d.lo, hi: d.hi }, facts, d.move);
    Object.assign(d, { rating: e.rating, theme: e.theme, best: e.best, legal: e.legal, winning: e.winning, chance: e.chance, lostGoal: e.lostGoal });
    return e;
  }

  /** Die Entscheidung, die zur aktuellen Stellung geführt hat. */
  last(): LoggedDecision | null {
    const ply = this.game.moveCount - 1;
    return this.decisions.find((d) => !d.undone && d.ply === ply) ?? null;
  }

  /** Zugnummer, bis zu der man zurückgehen muss, um wieder lösbar zu stehen; null = Ziel ist noch offen. */
  lastSolvablePly(): number | null {
    return this.decisions.find((d) => !d.undone && d.lostGoal)?.ply ?? null;
  }
}

export function moveOf(d: Decision): Move { return MOVES[d.move]!; }
