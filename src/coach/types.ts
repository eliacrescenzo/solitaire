export type CoachMode = 'tip' | 'strategy' | 'best';
export type Rating = 'good' | 'inaccurate' | 'mistake';
export type Theme = 'corners' | 'isolation' | 'connection' | 'onesided' | 'center' | 'mobility' | 'calculation';

export const RATING_LABEL: Record<Rating, string> = { good: 'Gut', inaccurate: 'Ungenau', mistake: 'Fehler' };

/** Punkte je Bewertung für die Spielqualität. */
export const POINTS: Record<Rating, number> = { good: 1, inaccurate: 0.5, mistake: 0 };

/** Eine Entscheidung des Spielers, wie sie für Analyse und Statistik gespeichert wird. */
export interface Decision {
  readonly ply: number;
  readonly move: number;
  /** null, solange die Analyse noch läuft. */
  rating: Rating | null;
  theme: Theme | null;
  best: number | null;
  legal: number;
  /** Wie viele der möglichen Züge das Ziel offen hielten (0 = Stellung war schon verloren). */
  winning: number;
  /** Punktzahl, die blindes Ziehen hier im Schnitt bekäme (0–1). */
  chance: number;
  lostGoal: boolean;
  /** Der Coach hatte diesen Zug vorher gezeigt; zählt nicht für die Spielqualität. */
  assisted: boolean;
  undone: boolean;
}
