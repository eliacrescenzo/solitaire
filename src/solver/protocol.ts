import type { Position } from '../game/board.ts';
import type { PositionFacts } from './analyze.ts';
import type { SolutionPath } from './solutions.ts';

/** Nachrichten zwischen Oberfläche und Web Worker. */
export interface Requests {
  analyze: { args: { position: Position }; result: PositionFacts };
  solutions: { args: { position: Position; timeLimitMs: number }; result: SolutionPath[] };
  sample: { args: { pegs: number }; result: Position | null };
}
export type RequestKind = keyof Requests;
export type ToWorker =
  | { type: 'init'; atlasUrl: string }
  | { type: 'cancel'; id: number }
  | { [K in RequestKind]: { type: K; id: number } & Requests[K]['args'] }[RequestKind];
export type FromWorker = { id: number; ok: true; result: unknown } | { id: number; ok: false; error: string };
