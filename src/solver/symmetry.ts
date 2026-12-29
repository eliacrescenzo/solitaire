import { CELLS, SIZE, cellAt, popcount32 } from '../game/board.ts';

/**
 * Das Brett sieht nach Drehen und Spiegeln gleich aus (8 Varianten). Der Solver
 * betrachtet sie als eine einzige Stellung und spart so rund 7/8 der Arbeit.
 */
const N = SIZE - 1;
const VARIANTS: ((r: number, c: number) => [number, number])[] = [
  (r, c) => [r, c], (r, c) => [c, N - r], (r, c) => [N - r, N - c], (r, c) => [N - c, r],
  (r, c) => [r, N - c], (r, c) => [N - r, c], (r, c) => [c, r], (r, c) => [N - c, N - r],
];

/** MAP[s*33 + Feld] = Feld nach Variante s. */
const MAP: readonly number[] = VARIANTS.flatMap((f) => CELLS.map(({ row, col }) => cellAt(...f(row, col))));

export function mapCell(variant: number, cell: number): number {
  return MAP[variant * 33 + cell]!;
}

// Vorberechnete Tabellen: 3 Blöcke à 11 Bits, je Variante. Nur die unteren 32 Bits werden gebraucht.
const TABLE = (() => {
  const t = new Int32Array(8 * 3 * 2048);
  for (let s = 0; s < 8; s++) for (let block = 0; block < 3; block++) for (let v = 0; v < 2048; v++) {
    let out = 0;
    for (let b = 0; b < 11; b++) {
      if ((v >>> b) & 1) {
        const to = mapCell(s, block * 11 + b);
        if (to < 32) out |= 1 << to;
      }
    }
    t[(s * 3 + block) * 2048 + v] = out;
  }
  return t;
})();

/**
 * Eindeutiger 32-Bit-Schlüssel einer Stellung, gleich für alle 8 Varianten.
 * Nur gültig für Stellungen mit `inCenterClass` – dort legt eine Paritätsregel Feld 32 eindeutig fest.
 */
export function canonKey(lo: number, hi: number): number {
  const a = lo & 2047;
  const b = (lo >>> 11) & 2047;
  const c = (lo >>> 22) | (hi << 10);
  let best = lo >>> 0;
  for (let s = 1; s < 8; s++) {
    const base = s * 6144;
    const v = (TABLE[base + a]! | TABLE[base + 2048 + b]! | TABLE[base + 4096 + c]!) >>> 0;
    if (v < best) best = v;
  }
  return best;
}

/**
 * Drei-Farben-Regel: Färbt man das Brett diagonal in drei Farben, ändert jeder Sprung
 * die Steinzahl jeder Farbe um genau 1. Ob zwei Farben zusammen gerade oder ungerade
 * viele Steine haben, bleibt deshalb für immer gleich. Passt das nicht zum Ziel
 * „ein Stein in der Mitte“, ist die Stellung beweisbar unlösbar.
 */
function colorMasks(sign: 1 | -1): { lo: number; hi: number }[] {
  return [0, 1, 2].map((color) => {
    let lo = 0;
    let hi = 0;
    for (const { index, row, col } of CELLS) {
      if ((((row + sign * col) % 3) + 3) % 3 !== color) continue;
      if (index === 32) hi = 1;
      else lo |= 1 << index;
    }
    return { lo, hi };
  });
}
const DIAG_A = colorMasks(1);
const DIAG_B = colorMasks(-1);
const parity = (lo: number, hi: number, m: { lo: number; hi: number }) => (popcount32(lo & m.lo) + (hi & m.hi)) & 1;

export function inCenterClass(lo: number, hi: number): boolean {
  // Ziel D4 = Zeile 3, Spalte 3 → beide Male Farbe 0: Farbe 0 ungerade gegenüber 1 und 2.
  for (const d of [DIAG_A, DIAG_B]) {
    const p0 = parity(lo, hi, d[0]!);
    const p1 = parity(lo, hi, d[1]!);
    const p2 = parity(lo, hi, d[2]!);
    if (p1 !== p2 || p0 === p1) return false;
  }
  return true;
}

// Feld 32 (E7) hat Farbe 1: aus „Farbe 0 und Farbe 1 zusammen ungerade“ folgt sein Zustand.
const PAIR = { lo: DIAG_A[0]!.lo | DIAG_A[1]!.lo, hi: 0 };
export function hiOfKey(lo: number): number {
  return parity(lo, 0, PAIR) ^ 1;
}
