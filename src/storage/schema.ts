import type { SessionData } from '../app/session.ts';
import { Game } from '../game/game.ts';
import type { CoachMode } from '../coach/types.ts';

export interface Settings { mode: CoachMode; names: boolean; movable: boolean }
export const DEFAULT_SETTINGS: Settings = { mode: 'strategy', names: true, movable: true };

const isObject = (r: unknown): r is Record<string, unknown> => typeof r === 'object' && r !== null;
const isInt = (n: unknown): n is number => Number.isInteger(n);

export function parseSettings(raw: unknown): Settings | null {
  if (!isObject(raw)) return null;
  const mode = raw.mode === 'tip' || raw.mode === 'strategy' || raw.mode === 'best' ? raw.mode : DEFAULT_SETTINGS.mode;
  return { mode, names: raw.names !== false, movable: raw.movable !== false };
}

export function isDecision(d: unknown): boolean {
  return isObject(d) && isInt(d.ply) && isInt(d.move) && isInt(d.lo) && isInt(d.hi) && isInt(d.legal) && isInt(d.winning) && typeof d.chance === 'number'
    && (d.best === null || isInt(d.best)) && (d.rating === null || d.rating === 'good' || d.rating === 'inaccurate' || d.rating === 'mistake')
    && (d.theme === null || typeof d.theme === 'string');
}

/** Prüft einen Spielstand, indem alle Züge nach den Regeln nachgespielt werden. */
export function parseSession(raw: unknown): SessionData | null {
  if (!isObject(raw) || !isObject(raw.start)) return null;
  const { start } = raw;
  if (typeof raw.id !== 'string' || typeof start.id !== 'string' || typeof start.name !== 'string' || !isInt(start.lo) || !isInt(start.hi)) return null;
  if (!Array.isArray(raw.moves) || !Array.isArray(raw.decisions) || !raw.decisions.every(isDecision) || !Array.isArray(raw.shown)) return null;
  if (!isInt(raw.undos) || !isInt(raw.hints)) return null;
  const c = raw.contest;
  if (c !== undefined && !(isObject(c) && typeof c.attemptId === 'string' && typeof c.player === 'string' && (c.mode === 'daily' || c.mode === 'classic') && typeof c.startedAt === 'number')) return null;
  try { new Game({ lo: start.lo, hi: start.hi }, raw.moves as number[]); } catch { return null; }
  return raw as unknown as SessionData;
}
