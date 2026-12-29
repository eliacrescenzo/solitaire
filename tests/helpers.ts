import { readFileSync } from 'node:fs';
import { CELLS, CLASSIC_START, cellName, fromCells, type Position } from '../src/game/board.ts';
import { applyMove, findMove, legalMoves } from '../src/game/moves.ts';
import { Atlas } from '../src/solver/atlas.ts';
import { Oracle } from '../src/solver/solver.ts';

export const loadAtlas = () => new Atlas(readFileSync(new URL('../public/atlas.bin', import.meta.url)));
export const atlasOracle = () => new Oracle(loadAtlas());
export const at = (name: string) => CELLS.find((c) => cellName(c.index) === name)!.index;
export const board = (...names: string[]) => fromCells(names.map(at));
export const mv = (from: string, to: string) => findMove(at(from), at(to))!;
export function random(seed: number): () => number {
  let s = seed;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32;
}
export function randomPosition(rnd: () => number, plies: number, start: Position = CLASSIC_START): Position {
  let p = start;
  for (let i = 0; i < plies; i++) {
    const legal = legalMoves(p);
    if (!legal.length) break;
    p = applyMove(p, legal[Math.floor(rnd() * legal.length)]!);
  }
  return p;
}
