import { CELLS, CENTER, cellAt, hasPeg, pegCells, type Position } from '../game/board.ts';
import { legalMoves } from '../game/moves.ts';

export type Region = 'oben' | 'unten' | 'links' | 'rechts' | 'Mitte';

export function regionOf(cell: number): Region {
  const { row, col } = CELLS[cell]!;
  if (row < 2) return 'oben';
  if (row > 4) return 'unten';
  if (col < 2) return 'links';
  if (col > 4) return 'rechts';
  return 'Mitte';
}

/**
 * „Zielsteine“: Ein Sprung ist immer zwei Felder weit. Ein Stein kann deshalb nur
 * bestimmte Felder je erreichen. In die Mitte kommen ausschließlich Steine von
 * D2, B4, D4, F4 und D6.
 */
export const TARGET_CELLS: readonly number[] = CELLS.filter((c) => c.row % 2 === 1 && c.col % 2 === 1).map((c) => c.index);

/** Die acht Eckfelder der Arme: Dort kann ein Stein nie übersprungen werden, er muss selbst herauskommen. */
export const CORNER_CELLS: readonly number[] = CELLS.filter(({ index }) =>
  ([[0, 1], [1, 0]] as const).every(([dr, dc]) => {
    const { row, col } = CELLS[index]!;
    return cellAt(row + dr, col + dc) < 0 || cellAt(row - dr, col - dc) < 0;
  })).map((c) => c.index);

export interface Features {
  readonly pegs: number;
  readonly mobility: number;
  /** Steine ohne direkten Nachbarn (oben, unten, links, rechts). */
  readonly isolated: readonly number[];
  /** Getrennte Gruppen: Steine gehören zusammen, wenn höchstens ein Feld zwischen ihnen liegt. */
  readonly groups: number;
  readonly arms: Readonly<Record<Region, number>>;
  /** Unterschied zwischen vollstem und leerstem Arm. */
  readonly imbalance: number;
  readonly targets: number;
  readonly corners: number;
  readonly centerFilled: boolean;
}

export function features(p: Position): Features {
  const cells = pegCells(p);
  const isolated = cells.filter((i) => {
    const { row, col } = CELLS[i]!;
    return ![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dr, dc]) => {
      const n = cellAt(row + dr!, col + dc!);
      return n >= 0 && hasPeg(p, n);
    });
  });
  const arms: Record<Region, number> = { oben: 0, unten: 0, links: 0, rechts: 0, Mitte: 0 };
  for (const c of cells) arms[regionOf(c)]++;
  const four = [arms.oben, arms.unten, arms.links, arms.rechts];
  return {
    pegs: cells.length,
    mobility: legalMoves(p).length,
    isolated,
    groups: countGroups(cells),
    arms,
    imbalance: Math.max(...four) - Math.min(...four),
    targets: TARGET_CELLS.filter((c) => hasPeg(p, c)).length,
    corners: CORNER_CELLS.filter((c) => hasPeg(p, c)).length,
    centerFilled: hasPeg(p, CENTER),
  };
}

function countGroups(cells: readonly number[]): number {
  const open = new Set(cells);
  let groups = 0;
  for (const start of cells) {
    if (!open.delete(start)) continue;
    groups++;
    const queue = [start];
    while (queue.length > 0) {
      const a = CELLS[queue.pop()!]!;
      for (const other of [...open]) {
        const b = CELLS[other]!;
        if (Math.abs(a.row - b.row) + Math.abs(a.col - b.col) <= 2) {
          open.delete(other);
          queue.push(other);
        }
      }
    }
  }
  return groups;
}
