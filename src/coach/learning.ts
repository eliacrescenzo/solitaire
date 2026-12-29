import type { GameStatus } from '../game/game.ts';
import { MOVES, moveName } from '../game/moves.ts';
import { GENERAL_RULES, THEMES } from './themes.ts';
import { POINTS, type Decision, type Theme } from './types.ts';

export interface RecordedDecision extends Decision { readonly lo: number; readonly hi: number }

/** Eine beendete Partie, wie sie dauerhaft gespeichert wird. */
export interface GameRecord {
  readonly id: string;
  readonly startId: string;
  readonly startName: string;
  readonly finishedAt: number;
  readonly status: Exclude<GameStatus, 'running'>;
  readonly pegs: number;
  readonly moves: number;
  readonly undos: number;
  readonly hints: number;
  /** 0–1; null, wenn es keine eigene Entscheidung gab. */
  readonly quality: number | null;
  readonly themes: Partial<Record<Theme, number>>;
  /** Bei sehr alten Partien leer, um Speicher zu sparen. */
  readonly decisions: readonly RecordedDecision[];
}

/** Zählt nur echte eigene Entscheidungen: Es gab eine Wahl, und der Coach hatte den Zug nicht gezeigt. */
export const isOwn = (d: Decision) => d.rating !== null && !d.assisted && d.legal > 1;

/**
 * Spielqualität: 0 = nicht besser als blindes Ziehen, 1 = immer richtig entschieden.
 * Gemessen wird, wie viel besser als der Zufall die Züge waren. So zählen schwierige
 * Stellungen von selbst stärker, und Stellungen, in denen jeder Zug gut ist, gar nicht.
 * Ist das Ziel schon verloren, zählt eine Entscheidung nur noch ein Viertel.
 * Zurückgenommene Züge zählen mit, denn auch sie waren Entscheidungen.
 */
export function quality(decisions: readonly Decision[]): number | null {
  let gained = 0;
  let possible = 0;
  for (const d of decisions) {
    if (!isOwn(d) || !d.rating) continue;
    const weight = d.winning > 0 ? 1 : 0.25;
    gained += weight * (POINTS[d.rating] - d.chance);
    possible += weight * (1 - d.chance);
  }
  return possible > 1e-9 ? Math.max(0, gained / possible) : null;
}

export function countThemes(decisions: readonly Decision[]): Partial<Record<Theme, number>> {
  const out: Partial<Record<Theme, number>> = {};
  for (const d of decisions) if (isOwn(d) && d.theme) out[d.theme] = (out[d.theme] ?? 0) + 1;
  return out;
}

export interface LearningRule { readonly theme: Theme; readonly rule: string; readonly reason: string }
export interface GameReport {
  readonly mistakes: readonly RecordedDecision[];
  readonly missed: readonly RecordedDecision[];
  readonly highlights: readonly RecordedDecision[];
  /** Der Zug der gespielten Partie, nach dem das Ziel nicht mehr erreichbar war. */
  readonly turningPoint: RecordedDecision | null;
  readonly rules: readonly LearningRule[];
}

export function reportGame(record: GameRecord, history: readonly GameRecord[]): GameReport {
  const own = record.decisions.filter(isOwn);
  const weight = (d: Decision) => (d.lostGoal ? 4 : 0) + (d.rating === 'mistake' ? 2 : 1) - (d.undone ? 0.5 : 0);
  const byWeight = (a: Decision, b: Decision) => weight(b) - weight(a) || a.ply - b.ply;
  const mistakes = own.filter((d) => d.rating === 'mistake').sort(byWeight).slice(0, 3);
  const missed = own.filter((d) => d.rating === 'inaccurate').sort((a, b) => Number(b.winning > 0) - Number(a.winning > 0) || a.ply - b.ply).slice(0, 5);
  // Besonders gut: richtig gewählt, obwohl höchstens ein Drittel der Züge richtig war.
  const highlights = own.filter((d) => d.rating === 'good' && !d.undone && d.winning > 0 && d.winning / d.legal <= 1 / 3)
    .sort((a, b) => a.winning / a.legal - b.winning / b.legal || a.ply - b.ply).slice(0, 3);
  const turningPoint = record.decisions.find((d) => !d.undone && d.lostGoal) ?? null;
  return { mistakes, missed, highlights, turningPoint, rules: threeRules(own, history.filter((r) => r.id !== record.id)) };
}

function threeRules(own: readonly RecordedDecision[], history: readonly GameRecord[]): LearningRule[] {
  const rules: LearningRule[] = [];
  const add = (theme: Theme, reason: string) => {
    if (rules.length < 3 && !rules.some((r) => r.theme === theme)) rules.push({ theme, rule: THEMES[theme].rule, reason });
  };
  const score = new Map<Theme, { points: number; first: RecordedDecision; count: number }>();
  for (const d of own) {
    if (!d.theme) continue;
    const s = score.get(d.theme) ?? { points: 0, first: d, count: 0 };
    s.points += d.lostGoal ? 3 : d.rating === 'mistake' ? 2 : 1;
    s.count++;
    if (d.lostGoal && !s.first.lostGoal) s.first = d;
    score.set(d.theme, s);
  }
  for (const [theme, s] of [...score].sort((a, b) => b[1].points - a[1].points)) {
    add(theme, `Anlass: Zug ${s.first.ply + 1}, ${moveName(MOVES[s.first.move]!)}${s.count > 1 ? ` und ${s.count - 1} weitere${s.count === 2 ? 'r' : ''}` : ''}.`);
  }
  for (const t of recurring(history)) add(t.theme, t.of === 1 ? 'Kam in deiner letzten bewerteten Partie vor.' : `Kam in ${t.games} deiner letzten ${t.of} Partien vor.`);
  for (const theme of GENERAL_RULES) add(theme, 'Grundregel, die in jeder Partie hilft.');
  return rules;
}

export interface ThemeTrend {
  readonly theme: Theme;
  readonly count: number;
  /** In wie vielen der betrachteten Partien das Thema vorkam. */
  readonly games: number;
  readonly of: number;
  readonly trend: 'better' | 'worse' | 'same' | 'unknown';
}

/** Wiederkehrende Fehler der letzten Partien, häufigster zuerst. Trend = jüngere gegen ältere Hälfte. */
export function recurring(history: readonly GameRecord[], span = 20): ThemeTrend[] {
  const recent = [...history].filter((r) => r.quality !== null).sort((a, b) => a.finishedAt - b.finishedAt).slice(-span);
  const half = Math.floor(recent.length / 2);
  const out: ThemeTrend[] = [];
  for (const theme of GENERAL_RULES) {
    const counts = recent.map((r) => r.themes[theme] ?? 0);
    const count = counts.reduce((a, b) => a + b, 0);
    if (count === 0) continue;
    let trend: ThemeTrend['trend'] = 'unknown';
    if (recent.length >= 6) {
      const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
      const [older, newer] = [mean(counts.slice(0, half)), mean(counts.slice(half))];
      trend = Math.abs(newer - older) < 0.34 ? 'same' : newer < older ? 'better' : 'worse';
    }
    out.push({ theme, count, games: counts.filter((c) => c > 0).length, of: recent.length, trend });
  }
  return out.sort((a, b) => b.count - a.count || b.games - a.games);
}

export interface Stats {
  readonly played: number;
  readonly won: number;
  readonly wonClean: number;
  readonly oneLeft: number;
  readonly winRate: number | null;
  readonly avgPegs: number | null;
  readonly bestPegs: number | null;
  readonly avgMoves: number | null;
  readonly avgQuality: number | null;
}

export function computeStats(records: readonly GameRecord[]): Stats {
  const n = records.length;
  const avg = (f: (r: GameRecord) => number) => (n ? records.reduce((s, r) => s + f(r), 0) / n : null);
  const rated = records.filter((r) => r.quality !== null);
  const won = records.filter((r) => r.status === 'won');
  return {
    played: n,
    won: won.length,
    wonClean: won.filter((r) => r.undos === 0 && !r.decisions.some((d) => d.assisted) && r.hints === 0).length,
    oneLeft: records.filter((r) => r.pegs === 1).length,
    winRate: n ? won.length / n : null,
    avgPegs: avg((r) => r.pegs),
    bestPegs: n ? Math.min(...records.map((r) => r.pegs)) : null,
    avgMoves: avg((r) => r.moves),
    avgQuality: rated.length ? rated.reduce((s, r) => s + r.quality!, 0) / rated.length : null,
  };
}
