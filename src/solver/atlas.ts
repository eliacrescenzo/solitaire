import { popcount32, type Position } from '../game/board.ts';
import { canonKey, hiOfKey, inCenterClass } from './symmetry.ts';

/**
 * Lösungsatlas: sortierte Listen aller lösbaren Stellungen, nach Steinzahl geordnet.
 *
 * Für das klassische Brett reicht die Hälfte (1–16 Steine): Vertauscht man Steine und
 * Löcher, wird aus einer lösbaren Stellung mit n Steinen eine mit 33 − n Steinen.
 * Dateiformat: Kennung, 16 + 32 Längen, danach die Abstände aufeinanderfolgender Schlüssel.
 */
const MAGIC = 0x31544153; // "SAT1"
const HEADER = 4 * (1 + 16 + 32);

export function encodeAtlas(classic: readonly Uint32Array[], extra: readonly Uint32Array[]): Uint8Array {
  const lists = [...classic.slice(1, 17), ...extra.slice(1, 33)];
  const out = new Uint8Array(HEADER + lists.reduce((s, l) => s + l.length * 5, 0));
  const view = new DataView(out.buffer);
  view.setUint32(0, MAGIC, true);
  lists.forEach((l, i) => view.setUint32(4 + i * 4, l.length, true));
  let p = HEADER;
  for (const list of lists) {
    let prev = 0;
    for (const key of list) {
      let d = key - prev;
      while (d >= 128) { out[p++] = (d % 128) | 128; d = Math.floor(d / 128); }
      out[p++] = d;
      prev = key;
    }
  }
  return out.slice(0, p);
}

export class Atlas {
  private readonly classic: Uint32Array[] = [];
  private readonly extra: Uint32Array[] = [];

  constructor(bytes: Uint8Array) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (bytes.length < HEADER || view.getUint32(0, true) !== MAGIC) throw new Error('Lösungsatlas ist beschädigt');
    let p = HEADER;
    for (let i = 0; i < 48; i++) {
      const list = new Uint32Array(view.getUint32(4 + i * 4, true));
      let key = 0;
      for (let k = 0; k < list.length; k++) {
        let shift = 1;
        let b: number;
        do {
          if (p >= bytes.length) throw new Error('Lösungsatlas ist unvollständig');
          b = bytes[p++]!;
          key += (b & 127) * shift;
          shift *= 128;
        } while (b & 128);
        list[k] = key;
      }
      if (i < 16) this.classic[i + 1] = list;
      else this.extra[i - 15] = list;
    }
    if (p !== bytes.length) throw new Error('Lösungsatlas hat eine falsche Länge');
  }

  /** Enthalten = sicher lösbar. */
  has(lo: number, hi: number): boolean {
    const n = popcount32(lo) + hi;
    if (n < 1 || n > 32 || !inCenterClass(lo, hi)) return false;
    const key = canonKey(lo, hi);
    if (n <= 16 ? contains(this.classic[n]!, key) : contains(this.classic[33 - n]!, canonKey(~lo, hi ^ 1))) return true;
    return contains(this.extra[n]!, key);
  }

  count(pegs: number): number {
    return this.classic[pegs <= 16 ? pegs : 33 - pegs]!.length;
  }

  /** Lösbare Stellung mit 2–16 Steinen; `random` liefert Zahlen von 0 bis 1. */
  sample(pegs: number, random: () => number): Position {
    const list = this.classic[pegs]!;
    const key = list[Math.floor(random() * list.length)]!;
    return { lo: key | 0, hi: hiOfKey(key) };
  }
}

function contains(a: Uint32Array, key: number): boolean {
  let l = 0;
  let r = a.length - 1;
  while (l <= r) {
    const m = (l + r) >>> 1;
    const v = a[m]!;
    if (v === key) return true;
    if (v < key) l = m + 1;
    else r = m - 1;
  }
  return false;
}
