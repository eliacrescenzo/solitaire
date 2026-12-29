/** Zeichnet die App-Symbole als PNG, ohne Bildprogramm. Aufruf: npm run icons */
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { CELLS, CENTER } from '../src/game/board.ts';

type RGB = [number, number, number];
const BG: RGB = [23, 69, 63];
const HOLE: RGB = [13, 46, 42];
const COACH: RGB = [255, 197, 49];
const mix = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((i) => a[i]! + (b[i]! - a[i]!) * Math.min(1, Math.max(0, t))) as RGB;

/** Farbe an Punkt (x, y) mit 0–1; `scale` = Anteil, den das Brett einnimmt. */
function color(x: number, y: number, scale: number): RGB {
  const u = ((x - 0.5) / scale + 0.5) * 7;
  const v = ((y - 0.5) / scale + 0.5) * 7;
  const cell = CELLS.find((c) => c.col === Math.floor(u) && c.row === Math.floor(v));
  if (!cell) return BG;
  const dx = u - cell.col - 0.5;
  const dy = v - cell.row - 0.5;
  const r = Math.hypot(dx, dy);
  if (cell.index === CENTER) return r < 0.4 ? mix(mix([255, 228, 140], COACH, Math.hypot(dx + 0.14, dy + 0.16) * 2.4), [200, 140, 10], (r - 0.25) * 1.6) : BG;
  const peg = (cell.row + cell.col) % 2 === 1;
  if (!peg) return r < 0.2 ? HOLE : BG;
  return r < 0.4 ? mix([255, 255, 255], [196, 188, 168], Math.hypot(dx + 0.14, dy + 0.16) * 1.7) : BG;
}

const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type), data]);
  let c = 0xffffffff;
  for (const b of body) c = CRC[(c ^ b) & 255]! ^ (c >>> 8);
  const out = Buffer.alloc(8);
  out.writeUInt32BE(data.length, 0);
  out.writeUInt32BE((c ^ 0xffffffff) >>> 0, 4);
  return Buffer.concat([out.subarray(0, 4), body, out.subarray(4)]);
}

function png(size: number, scale: number): Buffer {
  const S = 4;
  const rows = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const sum = [0, 0, 0];
    for (let a = 0; a < S; a++) for (let b = 0; b < S; b++) color((x + (b + 0.5) / S) / size, (y + (a + 0.5) / S) / size, scale).forEach((v, i) => { sum[i]! += v; });
    sum.forEach((v, i) => { rows[y * (size * 3 + 1) + 1 + x * 3 + i] = Math.round(v / S / S); });
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

for (const [name, size, scale] of [['icon-192', 192, 0.84], ['icon-512', 512, 0.84], ['icon-maskable-512', 512, 0.66], ['apple-touch-icon', 180, 0.8]] as const) {
  writeFileSync(new URL(`../public/${name}.png`, import.meta.url), png(size, scale));
}
