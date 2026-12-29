import { describe, expect, it } from 'vitest';
import { Session } from '../src/app/session.ts';
import { computeStats, quality, recurring, reportGame, type GameRecord } from '../src/coach/learning.ts';
import type { Theme } from '../src/coach/types.ts';
import { STARTS } from '../src/game/starts.ts';
import { analyzePosition } from '../src/solver/analyze.ts';
import { History, recordOf } from '../src/storage/history.ts';
import { parseSession, parseSettings } from '../src/storage/schema.ts';
import { Storage } from '../src/storage/storage.ts';
import { atlasOracle, board, mv, random } from './helpers.ts';

const oracle = atlasOracle();
const rateAll = (s: Session) => { for (const d of s.unrated()) s.rate(d, analyzePosition(oracle, { lo: d.lo, hi: d.hi })); };
function memory() {
  const data = new Map<string, string>();
  return { data, storage: new Storage({ getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) }) };
}
function playRandom(seed: number, id = `g${seed}`): Session {
  const rnd = random(seed);
  const s = new Session(STARTS[0]!, id);
  while (!s.game.isOver) { const l = s.game.legalMoves(); s.play(l[Math.floor(rnd() * l.length)]!); }
  rateAll(s);
  return s;
}
const tiny = { id: 'x', name: 'Test', position: board('D2', 'D3') };

describe('Partieverlauf', () => {
  it('merkt zurückgenommene Züge und zählt Wiederholungen nur einmal', () => {
    const s = new Session(tiny, 'a');
    s.play(mv('D3', 'D1'));
    rateAll(s);
    expect(s.decisions[0]).toMatchObject({ rating: 'mistake', lostGoal: true, undone: false });
    expect(s.lastSolvablePly()).toBe(0);
    s.undo();
    expect(s.decisions[0]!.undone).toBe(true);
    expect(s.lastSolvablePly()).toBeNull();
    s.play(mv('D3', 'D1'));
    expect(s.decisions).toHaveLength(1);
    s.undo();
    s.play(mv('D2', 'D4'));
    rateAll(s);
    expect(s.decisions).toHaveLength(2);
    expect(s.game.status).toBe('won');
    expect(quality(s.decisions)).toBe(0);
  });
  it('Spielqualität: Zufall liegt bei 0, perfektes Spiel bei 1', () => {
    const d = { ply: 0, move: 0, theme: null, best: 0, legal: 4, winning: 1, chance: 0.25, lostGoal: false, assisted: false, undone: false };
    expect(quality([{ ...d, rating: 'good' }, { ...d, rating: 'mistake' }, { ...d, rating: 'mistake' }, { ...d, rating: 'mistake' }])).toBe(0);
    expect(quality([{ ...d, rating: 'good' }, { ...d, rating: 'good' }])).toBe(1);
    expect(quality([{ ...d, rating: 'good', chance: 1 }])).toBeNull();
  });
  it('rechnet vom Coach gezeigte Züge nicht als eigene Leistung an', () => {
    const s = new Session(tiny, 'b');
    s.markShown(tiny.position, mv('D2', 'D4').id);
    s.play(mv('D2', 'D4'));
    rateAll(s);
    expect(s.decisions[0]!.assisted).toBe(true);
    expect(quality(s.decisions)).toBeNull();
  });
  it('übersteht Speichern und Laden unverändert', () => {
    const s = playRandom(1);
    s.undo();
    const back = Session.restore(parseSession(JSON.parse(JSON.stringify(s.toData())))!);
    expect(back.game.position).toEqual(s.game.position);
    expect(back.toData()).toEqual(s.toData());
  });
});

describe('Speicher', () => {
  it('verwirft defekte oder unerlaubte Daten statt abzustürzen', () => {
    expect(parseSession(null)).toBeNull();
    expect(parseSession({ id: 1 })).toBeNull();
    const ok = playRandom(2).toData();
    expect(parseSession({ ...ok, moves: [0] })).toBeNull();
    expect(parseSettings({ mode: 'quatsch' })).toEqual({ mode: 'strategy', names: true, movable: true });
    const m = memory();
    m.data.set('steckhalma:history', '{kaputt');
    expect(new History(m.storage).all()).toEqual([]);
    m.data.set('steckhalma:history', '[{"id":"x"}, 5]');
    expect(new History(m.storage).all()).toEqual([]);
  });
  it('ersetzt eine erneut beendete Partie statt sie doppelt zu zählen', () => {
    const m = memory();
    const h = new History(m.storage);
    const s = new Session(tiny, 'same');
    s.play(mv('D3', 'D1'));
    rateAll(s);
    h.put(recordOf(s, 1));
    s.undo();
    s.play(mv('D2', 'D4'));
    rateAll(s);
    h.put(recordOf(s, 2));
    const again = new History(m.storage).all();
    expect(again).toHaveLength(1);
    expect(again[0]).toMatchObject({ status: 'won', undos: 1 });
  });
  it('hält bei sehr vielen Partien die Speichergrenze ein', () => {
    const m = memory();
    const h = new History(m.storage);
    const r = recordOf(playRandom(3), 1);
    for (let i = 0; i < 300; i++) h.put({ ...r, id: `n${i}`, finishedAt: i });
    expect(h.all()).toHaveLength(300);
    expect(h.all().filter((x) => x.decisions.length > 0)).toHaveLength(100);
    expect(m.data.get('steckhalma:history')!.length).toBeLessThan(1_500_000);
  });
  it('meldet einen gesperrten Speicher ehrlich', () => {
    expect(new Storage(null).write('a', 1)).toBe(false);
    expect(new Storage({ getItem: () => { throw new Error(); }, setItem: () => { throw new Error(); }, removeItem: () => {} }).write('a', 1)).toBe(false);
  });
});

describe('Statistik und Lernsystem', () => {
  const rec = (i: number, o: Partial<GameRecord>): GameRecord => ({
    id: `r${i}`, startId: 'classic', startName: 'Klassisch', finishedAt: i, status: 'stuck', pegs: 4, moves: 28, undos: 0, hints: 0, quality: 0.5, themes: {}, decisions: [], ...o,
  });
  it('berechnet alle Kennzahlen', () => {
    const s = computeStats([rec(1, { pegs: 5, moves: 27 }), rec(2, { pegs: 1, moves: 31, status: 'won', quality: 1 }), rec(3, { pegs: 1, moves: 31, status: 'one-left', quality: null }), rec(4, { pegs: 1, moves: 31, status: 'won', undos: 2 })]);
    expect(s).toMatchObject({ played: 4, won: 2, wonClean: 1, oneLeft: 3, winRate: 0.5, avgPegs: 2, bestPegs: 1, avgMoves: 30 });
    expect(s.avgQuality).toBeCloseTo(2 / 3);
    expect(computeStats([])).toMatchObject({ played: 0, winRate: null, bestPegs: null });
  });
  it('erkennt wiederkehrende Fehler und ihre Entwicklung', () => {
    const themes = (corners: number, isolation: number): Partial<Record<Theme, number>> => ({ corners, isolation });
    const h = [3, 3, 3, 1, 0, 0].map((c, i) => rec(i, { themes: themes(c, i >= 3 ? 1 : 0) }));
    const t = recurring(h);
    expect(t.map((x) => [x.theme, x.count, x.trend])).toEqual([['corners', 10, 'better'], ['isolation', 3, 'worse']]);
    expect(recurring(h.slice(0, 2))[0]!.trend).toBe('unknown');
  });
  it('nutzt frühere Fehler für neue Lernregeln', () => {
    const past = [rec(1, { themes: { center: 4 } })];
    expect(reportGame(rec(9, {}), past).rules[0]!.theme).toBe('center');
  });
});
