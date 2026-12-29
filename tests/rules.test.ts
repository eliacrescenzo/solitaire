import { describe, expect, it } from 'vitest';
import {
  CELLS, CELL_COUNT, CENTER, CLASSIC_START, GOAL, cellAt, cellName, fromCells, hasPeg, isOnBoard, parseBoard, pegCells, pegCount,
} from '../src/game/board.ts';
import { MOVES, applyMove, findMove, isLegal, legalMoves, moveName } from '../src/game/moves.ts';
import { Game, statusOf } from '../src/game/game.ts';
import { STARTS } from '../src/game/starts.ts';

const at = (name: string) => CELLS.find((c) => cellName(c.index) === name)!.index;
const board = (...names: string[]) => fromCells(names.map(at));
const mv = (from: string, to: string) => findMove(at(from), at(to))!;

describe('Spielbrett', () => {
  it('hat 33 Felder, die Mitte ist D4', () => {
    expect(CELLS).toHaveLength(33);
    expect(cellName(CENTER)).toBe('D4');
  });
  it('hat 7 Zeilen und 7 Spalten ohne die vier 2×2-Ecken', () => {
    const perRow = Array.from({ length: 7 }, (_, r) => CELLS.filter((c) => c.row === r).length);
    const perCol = Array.from({ length: 7 }, (_, k) => CELLS.filter((c) => c.col === k).length);
    expect(perRow).toEqual([3, 3, 7, 7, 7, 3, 3]);
    expect(perCol).toEqual([3, 3, 7, 7, 7, 3, 3]);
    for (const [r, c] of [[0, 0], [1, 1], [0, 6], [6, 0], [5, 5], [-1, 3], [3, 7]] as const) {
      expect(isOnBoard(r, c)).toBe(false);
      expect(cellAt(r, c)).toBe(-1);
    }
  });
  it('startet mit 32 Steinen und freier Mitte', () => {
    expect(pegCount(CLASSIC_START)).toBe(32);
    expect(hasPeg(CLASSIC_START, CENTER)).toBe(false);
    expect(pegCells(CLASSIC_START)).toHaveLength(32);
  });
  it('lehnt Steine außerhalb des Bretts ab', () => {
    expect(() => fromCells([33])).toThrow();
    expect(() => parseBoard(['o      '])).toThrow();
  });
});

describe('Züge', () => {
  it('kennt genau 76 Sprünge, alle gerade und über das Feld dazwischen', () => {
    expect(MOVES).toHaveLength(76);
    for (const m of MOVES) {
      const [a, b, c] = [CELLS[m.from]!, CELLS[m.over]!, CELLS[m.to]!];
      expect([Math.abs(a.row - c.row), Math.abs(a.col - c.col)].sort()).toEqual([0, 2]);
      expect([b.row * 2, b.col * 2]).toEqual([a.row + c.row, a.col + c.col]);
    }
  });
  it('erlaubt am Anfang genau die vier Sprünge in die Mitte', () => {
    expect(legalMoves(CLASSIC_START).map(moveName).sort()).toEqual(['B4 → D4', 'D2 → D4', 'D6 → D4', 'F4 → D4']);
  });
  it('entfernt genau den übersprungenen Stein', () => {
    const after = applyMove(CLASSIC_START, mv('D2', 'D4'));
    expect(pegCount(after)).toBe(31);
    expect(['D2', 'D3', 'D4'].map((n) => hasPeg(after, at(n)))).toEqual([false, false, true]);
    for (const c of CELLS) {
      if (!['D2', 'D3', 'D4'].includes(cellName(c.index))) expect(hasPeg(after, c.index)).toBe(true);
    }
  });
  it('verbietet: Ziel besetzt, kein Stein dazwischen, kein eigener Stein', () => {
    expect(isLegal(board('D2', 'D3', 'D4'), mv('D2', 'D4'))).toBe(false);
    expect(isLegal(board('D2'), mv('D2', 'D4'))).toBe(false);
    expect(isLegal(board('D3'), mv('D2', 'D4'))).toBe(false);
    expect(isLegal(board('D2', 'D3'), mv('D2', 'D4'))).toBe(true);
    expect(() => applyMove(board('D2'), mv('D2', 'D4'))).toThrow(/Unerlaubter Zug/);
  });
  it('kennt keine diagonalen Züge, keine Einzelschritte und keine Sprünge über den Rand', () => {
    expect(findMove(at('C3'), at('E5'))).toBeUndefined();
    expect(findMove(at('D3'), at('D4'))).toBeUndefined();
    expect(findMove(at('C1'), at('A3'))).toBeUndefined();
    expect(legalMoves(board('C3', 'D4'))).toHaveLength(0);
  });
  it('funktioniert auch auf Feld 32 (E7), das getrennt gespeichert wird', () => {
    const p = board('E7', 'E6');
    expect(legalMoves(p).map(moveName)).toEqual(['E7 → E5']);
    expect(pegCells(applyMove(p, mv('E7', 'E5')))).toEqual([at('E5')]);
    expect(pegCells(applyMove(board('C7', 'D7'), mv('C7', 'E7')))).toEqual([32]);
  });
  it('stimmt in 300 Zufallspartien mit einer unabhängigen Regelprüfung überein', () => {
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
    for (let g = 0; g < 300; g++) {
      const game = new Game(CLASSIC_START);
      while (!game.isOver) {
        const grid = Array.from({ length: 7 }, () => Array<string>(7).fill('x'));
        for (const c of CELLS) grid[c.row]![c.col] = hasPeg(game.position, c.index) ? 'o' : '.';
        const naive: string[] = [];
        for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) for (const [dr, dc] of [[0, 1], [1, 0], [0, -1], [-1, 0]] as const) {
          if (grid[r]![c] === 'o' && grid[r + dr]?.[c + dc] === 'o' && grid[r + 2 * dr]?.[c + 2 * dc] === '.') {
            naive.push(moveName(findMove(cellAt(r, c), cellAt(r + 2 * dr, c + 2 * dc))!));
          }
        }
        const legal = game.legalMoves();
        expect(legal.map(moveName).sort()).toEqual(naive.sort());
        const before = game.pegs;
        game.play(legal[rnd(legal.length)]!);
        expect(game.pegs).toBe(before - 1);
      }
    }
  });
});

describe('Spielende', () => {
  it('gewonnen nur mit einem Stein in der Mitte', () => {
    expect(statusOf(GOAL)).toBe('won');
    expect(statusOf(board('D1'))).toBe('one-left');
    expect(statusOf(board('A3', 'G5'))).toBe('stuck');
    expect(statusOf(board('D4', 'A3'))).toBe('stuck');
    expect(statusOf(board('D3', 'D4'))).toBe('running');
  });
});

describe('Partie und Rückgängig', () => {
  it('nimmt beliebig viele Züge zurück und stellt jede Stellung exakt her', () => {
    const game = new Game(CLASSIC_START);
    const seen = [game.position];
    while (!game.isOver) {
      game.play(game.legalMoves()[0]!);
      seen.push(game.position);
    }
    expect(game.moveCount).toBeGreaterThan(10);
    while (game.moveCount > 0) {
      expect(game.position).toEqual(seen.pop());
      expect(game.undo()).not.toBeNull();
    }
    expect(game.position).toEqual(CLASSIC_START);
    expect(game.undo()).toBeNull();
    expect(game.position).toEqual(CLASSIC_START);
  });
  it('ändert bei einem unerlaubten Zug nichts', () => {
    const game = new Game(CLASSIC_START);
    expect(() => game.play(mv('C1', 'E1'))).toThrow();
    expect(game.moveCount).toBe(0);
    expect(game.position).toEqual(CLASSIC_START);
  });
  it('lässt sich aus der Zugliste wiederherstellen', () => {
    const game = new Game(CLASSIC_START);
    for (let i = 0; i < 8; i++) game.play(game.legalMoves().at(-1)!);
    const copy = new Game(CLASSIC_START, [...game.moveIds]);
    expect(copy.position).toEqual(game.position);
    expect(() => new Game(CLASSIC_START, [999])).toThrow();
  });
});

describe('Startstellungen', () => {
  it('haben eindeutige Namen und die angegebene Steinzahl', () => {
    expect(new Set(STARTS.map((s) => s.id)).size).toBe(STARTS.length);
    for (const s of STARTS) expect(s.hint).toContain(`${pegCount(s.position)} Steine`);
    expect(CELL_COUNT).toBe(33);
  });
});
