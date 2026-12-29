/**
 * Das englische Solitaire-Brett: 33 Felder in Kreuzform.
 *
 *         C  D  E
 *     1   0  1  2
 *     2   3  4  5
 *  3  6 7 8  9 10 11 12      Jedes Feld hat eine feste Nummer (0–32).
 *  4 13 ...   16   ... 19    16 ist das mittlere Feld (D4).
 *  ...
 *
 * Eine Stellung sind 33 Bits (1 = Stein). JavaScript rechnet mit 32 Bits am
 * schnellsten, deshalb liegen die Felder 0–31 in `lo` und Feld 32 in `hi`.
 */

export const SIZE = 7;
export const CELL_COUNT = 33;
export const CENTER = 16;

export interface Cell {
  readonly index: number;
  readonly row: number;
  readonly col: number;
}

export interface Position {
  readonly lo: number;
  readonly hi: number;
}

export const CELLS: readonly Cell[] = (() => {
  const cells: Cell[] = [];
  for (let row = 0; row < SIZE; row++) {
    for (let col = 0; col < SIZE; col++) {
      if (isOnBoard(row, col)) cells.push({ index: cells.length, row, col });
    }
  }
  return cells;
})();

/** Gehört das Feld zum Kreuz? Die vier 2×2-Ecken fehlen. */
export function isOnBoard(row: number, col: number): boolean {
  if (row < 0 || col < 0 || row >= SIZE || col >= SIZE) return false;
  return (row >= 2 && row <= 4) || (col >= 2 && col <= 4);
}

const LOOKUP: readonly number[] = (() => {
  const table = new Array<number>(SIZE * SIZE).fill(-1);
  for (const c of CELLS) table[c.row * SIZE + c.col] = c.index;
  return table;
})();

/** Feldnummer oder -1, wenn es das Feld nicht gibt. */
export function cellAt(row: number, col: number): number {
  return isOnBoard(row, col) ? LOOKUP[row * SIZE + col]! : -1;
}

/** Feldname wie beim Schach: Spalte A–G, Zeile 1–7 von oben. */
export function cellName(index: number): string {
  const c = CELLS[index]!;
  return 'ABCDEFG'[c.col]! + (c.row + 1);
}

export function hasPeg(p: Position, cell: number): boolean {
  return cell === 32 ? (p.hi & 1) === 1 : ((p.lo >>> cell) & 1) === 1;
}

export function popcount32(v: number): number {
  v = v - ((v >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

export function pegCount(p: Position): number {
  return popcount32(p.lo) + (p.hi & 1);
}

export function pegCells(p: Position): number[] {
  const out: number[] = [];
  for (let i = 0; i < CELL_COUNT; i++) if (hasPeg(p, i)) out.push(i);
  return out;
}

export function fromCells(cells: Iterable<number>): Position {
  let lo = 0;
  let hi = 0;
  for (const c of cells) {
    if (!Number.isInteger(c) || c < 0 || c >= CELL_COUNT) throw new Error(`Ungültiges Feld: ${c}`);
    if (c === 32) hi = 1;
    else lo |= 1 << c;
  }
  return { lo, hi };
}

/** Liest 7 Zeilen à 7 Zeichen: `o` = Stein, alles andere = leer. */
export function parseBoard(rows: readonly string[]): Position {
  const cells: number[] = [];
  rows.forEach((line, row) => {
    [...line].forEach((ch, col) => {
      if (ch !== 'o') return;
      const cell = cellAt(row, col);
      if (cell < 0) throw new Error(`Stein außerhalb des Bretts: Zeile ${row + 1}, Spalte ${col + 1}`);
      cells.push(cell);
    });
  });
  return fromCells(cells);
}

export function samePosition(a: Position, b: Position): boolean {
  return a.lo === b.lo && a.hi === b.hi;
}

export const CLASSIC_START: Position = { lo: ~(1 << CENTER), hi: 1 };
export const GOAL: Position = { lo: 1 << CENTER, hi: 0 };
