import { describe, expect, it } from 'vitest';
import { CLASSIC_START, pegCount } from '../src/game/board.ts';
import { MOVES, applyMove, legalMoves, moveName } from '../src/game/moves.ts';
import { criteria, evaluateMove, rankMoves, recommend } from '../src/coach/coach.ts';
import { CORNER_CELLS, TARGET_CELLS, features } from '../src/coach/features.ts';
import { cellName } from '../src/game/board.ts';
import { analyzePosition } from '../src/solver/analyze.ts';
import { atlasOracle, board, mv, random, randomPosition } from './helpers.ts';

const oracle = atlasOracle();
const facts = (p: Parameters<typeof features>[0]) => analyzePosition(oracle, p);

describe('Merkmale', () => {
  it('Eckfelder und Zielfelder stimmen', () => {
    expect(CORNER_CELLS.map(cellName)).toEqual(['C1', 'E1', 'A3', 'G3', 'A5', 'G5', 'C7', 'E7']);
    expect(TARGET_CELLS.map(cellName)).toEqual(['D2', 'B4', 'D4', 'F4', 'D6']);
  });
  it('kein Sprung führt je über ein Eckfeld', () => {
    for (const m of MOVES) expect(CORNER_CELLS).not.toContain(m.over);
  });
  it('nur Zielsteine können in der Mitte landen', () => {
    for (const m of MOVES) expect(TARGET_CELLS.includes(m.from)).toBe(TARGET_CELLS.includes(m.to));
  });
  it('erkennt Einzelsteine und getrennte Gruppen', () => {
    const f = features(board('C1', 'D1', 'A5', 'G5'));
    expect(f.isolated.map(cellName)).toEqual(['A5', 'G5']);
    expect(f.groups).toBe(3);
    expect(f.arms).toMatchObject({ oben: 2, links: 1, rechts: 1, unten: 0, Mitte: 0 });
    expect(features(CLASSIC_START)).toMatchObject({ groups: 1, corners: 8, targets: 4, mobility: 4 });
  });
});

describe('Coach', () => {
  it('nennt den falschen letzten Sprung einen Fehler', () => {
    const p = board('D2', 'D3');
    const e = evaluateMove(p, facts(p), mv('D3', 'D1').id);
    expect(e.rating).toBe('mistake');
    expect(e.lostGoal).toBe(true);
    expect(e.text).toContain('nicht in der Mitte');
    expect(e.better).toContain('D2 → D4');
    expect(evaluateMove(p, facts(p), mv('D2', 'D4').id).rating).toBe('good');
  });
  it('bewertet widerspruchsfrei: Fehler ⇔ Ziel verloren, solange es erreichbar war', () => {
    const rnd = random(22);
    const seen = { good: 0, inaccurate: 0, mistake: 0 };
    for (let i = 0; i < 250; i++) {
      const p = randomPosition(rnd, i % 26);
      const f = facts(p);
      const best = rankMoves(p, f)[0];
      for (const m of f.moves) {
        const e = evaluateMove(p, f, m.move);
        seen[e.rating]++;
        if (f.solvable) {
          expect(best!.solvable).toBe(true);
          expect(e.rating === 'mistake').toBe(m.solvable === false);
          expect(e.lostGoal).toBe(m.solvable === false);
        } else expect(e.lostGoal).toBe(false);
        if (e.rating === 'good') expect(e.theme).toBeNull();
        else {
          expect(e.theme).not.toBeNull();
          expect(e.better).toContain(moveName(MOVES[e.best]!));
          expect(e.best).not.toBe(m.move);
        }
        expect(e.text.length).toBeGreaterThan(10);
        expect(`${e.text}${e.better}`).not.toMatch(/undefined|NaN|\b1 Steine\b|nur 0/);
      }
    }
    expect(Math.min(seen.good, seen.inaccurate, seen.mistake)).toBeGreaterThan(20);
  });
  it('bewertet am Anfang keinen Zug als schlecht', () => {
    const f = facts(CLASSIC_START);
    for (const m of legalMoves(CLASSIC_START)) expect(evaluateMove(CLASSIC_START, f, m.id).rating).toBe('good');
  });
  it('erklärt jeden Zug nach allen sieben Prüfpunkten', () => {
    const p = applyMove(CLASSIC_START, mv('D2', 'D4'));
    for (const m of facts(p).moves) {
      expect(criteria(p, m).map((c) => c.label)).toEqual(['Entfernt', 'Bereiche', 'Verbindung', 'Einzelsteine', 'Beweglichkeit', 'Mitte', 'Langfristig']);
    }
  });
  it('gibt auch in verlorenen Stellungen den Zug mit den wenigsten Reststeinen', () => {
    const rnd = random(23);
    let n = 0;
    while (n < 40) {
      const p = randomPosition(rnd, 21);
      const f = facts(p);
      if (f.solvable || f.moves.length < 2) continue;
      n++;
      expect(rankMoves(p, f)[0]!.best.pegs).toBe(Math.min(...f.moves.map((m) => m.best.pegs)));
      expect(recommend(p, f)!.text).toContain('nicht mehr möglich');
      expect(pegCount(p)).toBeGreaterThan(1);
    }
  });
});
