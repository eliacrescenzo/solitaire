import type { Session } from '../app/session.ts';
import { countThemes, quality, type GameRecord } from '../coach/learning.ts';
import type { Storage } from './storage.ts';
import { isDecision } from './schema.ts';

const KEEP = 3000;
/** Nur die neuesten Partien behalten alle Einzelentscheidungen; der Browser-Speicher ist auf etwa 5 MB begrenzt. */
const KEEP_DETAILS = 100;

export function recordOf(session: Session, finishedAt: number): GameRecord {
  const { status, pegs, moveCount } = session.game;
  if (status === 'running') throw new Error('Partie läuft noch');
  return {
    id: session.id, startId: session.start.id, startName: session.start.name, finishedAt, status, pegs, moves: moveCount,
    undos: session.undos, hints: session.hints, quality: quality(session.decisions), themes: countThemes(session.decisions),
    decisions: session.decisions.map((d) => ({ ...d })),
  };
}

function parseRecord(r: unknown): GameRecord | null {
  if (typeof r !== 'object' || r === null) return null;
  const g = r as Record<string, unknown>;
  const numbers = [g.finishedAt, g.pegs, g.moves, g.undos, g.hints].every((n) => typeof n === 'number');
  if (!numbers || typeof g.id !== 'string' || typeof g.startId !== 'string' || typeof g.startName !== 'string') return null;
  if (g.status !== 'won' && g.status !== 'one-left' && g.status !== 'stuck') return null;
  if (g.quality !== null && typeof g.quality !== 'number') return null;
  if (typeof g.themes !== 'object' || g.themes === null || !Array.isArray(g.decisions) || !g.decisions.every(isDecision)) return null;
  return g as unknown as GameRecord;
}

export class History {
  private readonly storage: Storage;
  private list: GameRecord[];

  constructor(storage: Storage) {
    this.storage = storage;
    this.list = storage.read('history', (raw) => (Array.isArray(raw) ? raw.map(parseRecord).filter((r) => r !== null) : null)) ?? [];
  }

  /** Älteste zuerst. */
  all(): readonly GameRecord[] { return this.list; }

  /** Speichert eine Partie. Wird sie nach dem Ende zurückgenommen und neu beendet, ersetzt das den alten Eintrag. */
  put(record: GameRecord): boolean {
    this.list = [...this.list.filter((r) => r.id !== record.id), record].slice(-KEEP);
    this.list = this.list.map((r, i) => (i < this.list.length - KEEP_DETAILS && r.decisions.length ? { ...r, decisions: [] } : r));
    return this.storage.write('history', this.list);
  }

  clear(): void {
    this.list = [];
    this.storage.remove('history');
  }
}
