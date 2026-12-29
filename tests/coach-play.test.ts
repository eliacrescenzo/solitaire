import { expect, it } from 'vitest';
import { rankMoves, recommend } from '../src/coach/coach.ts';
import { Game } from '../src/game/game.ts';
import { MOVES } from '../src/game/moves.ts';
import { STARTS } from '../src/game/starts.ts';
import { analyzePosition } from '../src/solver/analyze.ts';
import { atlasOracle, random, randomPosition } from './helpers.ts';

const oracle = atlasOracle();
const facts = (p: Parameters<typeof analyzePosition>[1]) => analyzePosition(oracle, p);

it('führt jede Startstellung allein mit seinen Empfehlungen zum Ziel', () => {
  for (const s of STARTS) {
    const g = new Game(s.position);
    while (!g.isOver) g.play(recommend(g.position, facts(g.position))!.move);
    expect(g.status, s.name).toBe('won');
  }
});
it('rettet jede noch lösbare Stellung', () => {
  const rnd = random(21);
  let tested = 0;
  while (tested < 60) {
    const p = randomPosition(rnd, 4 + Math.floor(rnd() * 14));
    if (!oracle.solvable(p.lo, p.hi)) continue;
    tested++;
    const g = new Game(p);
    while (!g.isOver) g.play(MOVES[rankMoves(g.position, facts(g.position))[0]!.move]!);
    expect(g.status).toBe('won');
  }
});
