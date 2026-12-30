import type { Score } from './score.ts';

export type ContestMode = 'daily' | 'classic';
export type BoardKind = 'daily' | 'classic' | 'month' | 'total';

export interface Login { readonly token: string; readonly name: string }
export interface Attempt {
  readonly id: string;
  readonly mode: ContestMode;
  readonly day: string;
  readonly lo: number;
  readonly hi: number;
  /** Seit dem Start vergangene Zeit laut Server. */
  readonly elapsedMs: number;
  /** Schon gespielte Züge. Sie gelten auch auf einem anderen Gerät. */
  readonly moves: readonly number[];
}
export interface Finished extends Score { readonly ms: number; readonly points: number; readonly rank: number; readonly players: number }
export type AttemptState = 'open' | 'running' | 'done';
export interface Profile {
  readonly name: string;
  readonly day: string;
  /** Stand der beiden heutigen Versuche. */
  readonly daily: AttemptState;
  readonly classic: AttemptState;
  readonly monthPoints: number;
}
export interface GameRow extends Score { readonly rank: number; readonly name: string; readonly ms: number }
export interface PointsRow { readonly rank: number; readonly name: string; readonly points: number; readonly days: number; readonly wins: number }
export interface Board { readonly kind: BoardKind; readonly day: string; readonly rows: readonly (GameRow | PointsRow)[] }

export const NAME_RULE = /^[\p{L}\p{N}](?:[\p{L}\p{N} _-]{1,14})[\p{L}\p{N}]$/u;
export const PIN_RULE = /^\d{4,8}$/;
