/** Erzeugt den Vorrat an Tagesaufgaben: garantiert lösbar, 12 bis 16 Steine. Aufruf: npm run pool */
import { readFileSync, writeFileSync } from 'node:fs';
import { fromCells, pegCells } from '../src/game/board.ts';
import { legalMoves } from '../src/game/moves.ts';
import { Atlas } from '../src/solver/atlas.ts';
import { mapCell } from '../src/solver/symmetry.ts';

const atlas = new Atlas(readFileSync(new URL('../public/atlas.bin', import.meta.url)));
let seed = 20270101;
const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
const out = new Set<string>();
while (out.size < 1500) {
  const p = atlas.sample(12 + (out.size % 5), random);
  const variant = Math.floor(random() * 8);
  const q = fromCells(pegCells(p).map((c) => mapCell(variant, c)));
  // Genug Auswahl am Anfang, sonst ist die Aufgabe langweilig.
  if (legalMoves(q).length < 4) continue;
  out.add((q.hi * 2 ** 32 + (q.lo >>> 0)).toString(36));
}
writeFileSync(new URL('../server/src/pool.ts', import.meta.url),
  `// Erzeugt mit "npm run pool". Jede Aufgabe ist eine Stellung als Zahl zur Basis 36.\nexport const POOL: readonly string[] = '${[...out].join(' ')}'.split(' ');\n`);
