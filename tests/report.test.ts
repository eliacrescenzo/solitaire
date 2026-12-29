import { describe, expect, it } from 'vitest';
import { Session } from '../src/app/session.ts';
import { rankMoves } from '../src/coach/coach.ts';
import { reportGame } from '../src/coach/learning.ts';
import { CLASSIC_START } from '../src/game/board.ts';
import { MOVES } from '../src/game/moves.ts';
import { STARTS } from '../src/game/starts.ts';
import { analyzePosition } from '../src/solver/analyze.ts';
import { findSolutions } from '../src/solver/solutions.ts';
import { recordOf } from '../src/storage/history.ts';
import { atlasOracle, random } from './helpers.ts';

const oracle = atlasOracle();
const rateAll = (s: Session) => { for (const d of s.unrated()) s.rate(d, analyzePosition(oracle, { lo: d.lo, hi: d.hi })); };
function playRandom(seed: number, id = `g${seed}`): Session {
  const rnd = random(seed);
  const s = new Session(STARTS[0]!, id);
  while (!s.game.isOver) { const l = s.game.legalMoves(); s.play(l[Math.floor(rnd() * l.length)]!); }
  rateAll(s);
  return s;
}
describe('Analyse nach der Partie', () => {
  it('liefert für jede Partie genau drei verschiedene Regeln und stimmige Fehlerlisten', () => {
    for (let seed = 10; seed < 30; seed++) {
      const r = recordOf(playRandom(seed), seed);
      const rep = reportGame(r, []);
      expect(new Set(rep.rules.map((x) => x.theme)).size).toBe(3);
      expect(rep.turningPoint).not.toBeNull();
      expect(rep.mistakes.map((d) => d.ply)).toContain(rep.turningPoint!.ply);
      expect(rep.mistakes.length).toBeLessThanOrEqual(3);
      for (const d of rep.mistakes) expect(d.rating).toBe('mistake');
      for (const d of rep.missed) expect(d.rating).toBe('inaccurate');
      for (const d of rep.highlights) expect(d.winning / d.legal).toBeLessThanOrEqual(1 / 3);
    }
  });
  it('findet in einer perfekten Partie keine Fehler', () => {
    const s = new Session({ id: 'classic', name: 'Klassisch', position: CLASSIC_START }, 'p');
    while (!s.game.isOver) s.play(MOVES[rankMoves(s.game.position, analyzePosition(oracle, s.game.position))[0]!.move]!);
    rateAll(s);
    const r = recordOf(s, 1);
    expect(r).toMatchObject({ status: 'won', pegs: 1, moves: 31, quality: 1, themes: {} });
    const rep = reportGame(r, []);
    expect(rep.mistakes).toEqual([]);
    expect(rep.missed).toEqual([]);
    expect(rep.turningPoint).toBeNull();
    expect(rep.rules).toHaveLength(3);
  });
  it('hebt richtige Entscheidungen in schwierigen Stellungen hervor', () => {
    const job = findSolutions(oracle, CLASSIC_START);
    let step = job.next();
    while (!step.done) step = job.next();
    const risky = step.value.find((p) => p.kind === 'risky')!;
    const s = new Session({ id: 'classic', name: 'Klassisch', position: CLASSIC_START }, 'q');
    for (const id of risky.moves) s.play(MOVES[id]!);
    rateAll(s);
    const rep = reportGame(recordOf(s, 1), []);
    expect(rep.highlights).toHaveLength(3);
    expect(rep.mistakes).toEqual([]);
  });
});
