import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { compareScores, pointsFor, scoreGame } from '../src/contest/score.ts';
import type { Attempt, Board, Finished, GameRow, Login, PointsRow, Profile } from '../src/contest/types.ts';
import { CLASSIC_START } from '../src/game/board.ts';
import { Game } from '../src/game/game.ts';
import { Solver } from '../src/solver/solver.ts';
import { dailyPosition, dayOf, handle, type Database, type Env, type Statement } from '../server/src/index.ts';
import { POOL } from '../server/src/pool.ts';
import { board, loadAtlas, mv } from './helpers.ts';

/** Echte SQL-Datenbank im Speicher, verpackt wie Cloudflare D1. */
function testDb(): Database {
  const db = new DatabaseSync(':memory:');
  for (const f of ['0001_init', '0002_classic_points']) db.exec(readFileSync(new URL(`../server/migrations/${f}.sql`, import.meta.url), 'utf8'));
  const wrap = (sql: string, args: (string | number | null)[] = []): Statement => {
    // D1 bricht bei LIKE-Mustern über 50 Zeichen ab, das normale SQLite nicht.
    if (/\bLIKE\b/i.test(sql)) throw new Error('LIKE ist in D1 begrenzt');
    return {
    bind: (...v) => wrap(sql, v),
    first: async <T>() => (db.prepare(sql).get(...args) as T | undefined) ?? null,
    all: async <T>() => ({ results: db.prepare(sql).all(...args) as T[] }),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
  };
  };
  return { prepare: (sql) => wrap(sql), batch: async (list) => { for (const s of list) await s.run(); } };
}

let env: Env;
let now: number;
beforeEach(() => {
  env = { DB: testDb(), SECRET: 'nur-fuer-tests-0123456789', ORIGINS: 'https://app.test' };
  now = Date.UTC(2027, 0, 10, 12);
});
async function call<T>(method: string, path: string, data?: unknown, token?: string, from = '1.1.1.1'): Promise<{ status: number; data: T & { error?: string } }> {
  const res = await handle(new Request(`https://api.test${path}`, {
    method, body: data === undefined ? null : JSON.stringify(data),
    headers: { 'cf-connecting-ip': from, origin: 'https://app.test', ...(token ? { authorization: `Bearer ${token}` } : {}) },
  }), env, now);
  return { status: res.status, data: await res.json() as T & { error?: string } };
}
const join = async (name: string) => (await call<Login>('POST', '/register', { name, pin: '1234' }, undefined, name)).data.token;
const finishGreedy = (a: Attempt, last = false) => {
  const g = new Game({ lo: a.lo, hi: a.hi });
  while (!g.isOver) g.play(g.legalMoves().at(last ? -1 : 0)!);
  return [...g.moveIds];
};
const solution = (a: Attempt) => new Solver().solve({ lo: a.lo, hi: a.hi }).moves;

describe('Wertung', () => {
  it('spielt nach und lehnt Unfertiges oder Unerlaubtes ab', () => {
    const p = board('D2', 'D3');
    expect(scoreGame(p, [mv('D2', 'D4').id])).toEqual({ pegs: 1, center: true, sweeps: 1 });
    expect(scoreGame(p, [mv('D3', 'D1').id])).toEqual({ pegs: 1, center: false, sweeps: 1 });
    expect(() => scoreGame(p, [])).toThrow();
    expect(() => scoreGame(p, [mv('A3', 'C3').id])).toThrow();
  });
  it('sortiert nach Steinen, Mitte, Zugfolgen, Zeit', () => {
    const s = (pegs: number, center: boolean, sweeps: number, ms: number) => ({ pegs, center, sweeps, ms });
    const right = [s(1, true, 18, 900), s(1, true, 20, 5), s(1, true, 20, 6), s(1, false, 10, 1), s(2, false, 9, 1)];
    expect([...right].reverse().sort(compareScores)).toEqual(right);
    expect([1, 2, 3, 4, 5, 6, 7, 20].map((pegs) => pointsFor({ pegs, center: pegs === 1 }))).toEqual([100, 60, 45, 30, 20, 10, 5, 5]);
    expect(pointsFor({ pegs: 1, center: false })).toBe(80);
  });
});

describe('Tagesaufgabe', () => {
  it('jede Aufgabe im Vorrat ist lösbar', () => {
    const atlas = loadAtlas();
    expect(new Set(POOL).size).toBe(POOL.length);
    for (const code of POOL) {
      const n = parseInt(code, 36);
      expect(atlas.has((n % 2 ** 32) | 0, Math.floor(n / 2 ** 32))).toBe(true);
    }
  });
  it('ist am selben Tag gleich, wechselt täglich und hängt vom Geheimnis ab', async () => {
    const a = await dailyPosition(env, '2027-01-10');
    expect(await dailyPosition(env, '2027-01-10')).toEqual(a);
    expect(await dailyPosition(env, '2027-01-11')).not.toEqual(a);
    expect(await dailyPosition({ ...env, SECRET: 'ein-ganz-anderes-geheimnis' }, '2027-01-10')).not.toEqual(a);
  });
  it('wechselt um Mitternacht deutscher Zeit, auch im Sommer', () => {
    expect(dayOf(Date.UTC(2027, 0, 10, 22, 59))).toBe('2027-01-10');
    expect(dayOf(Date.UTC(2027, 0, 10, 23, 1))).toBe('2027-01-11');
    expect(dayOf(Date.UTC(2027, 6, 10, 22, 1))).toBe('2027-07-11');
  });
});

describe('Spielerkonto', () => {
  it('anlegen, anmelden, abmelden', async () => {
    const r = await call<Login>('POST', '/register', { name: '  Anna  B ', pin: '1234' });
    expect(r.status).toBe(200);
    expect(r.data.name).toBe('Anna B');
    expect((await call('POST', '/register', { name: 'ANNA b', pin: '9999' })).status).toBe(409);
    expect((await call('POST', '/login', { name: 'anna b', pin: '9999' })).status).toBe(403);
    const l = await call<Login>('POST', '/login', { name: 'anna b', pin: '1234' });
    expect((await call<Profile>('GET', '/me', undefined, l.data.token)).data).toMatchObject({ name: 'Anna B', daily: 'open', monthPoints: 0 });
    await call('POST', '/logout', {}, l.data.token);
    expect((await call('GET', '/me', undefined, l.data.token)).status).toBe(401);
    expect((await call('GET', '/me', undefined, r.data.token)).status).toBe(200);
  });
  it('lehnt schlechte Namen und PINs ab', async () => {
    for (const [name, pin] of [['ab', '1234'], ['x'.repeat(17), '1234'], ['<b>hi</b>', '1234'], ['Anna', '123'], ['Anna', 'abcd'], ['Anna', 1234]]) {
      expect((await call('POST', '/register', { name, pin })).status).toBe(400);
    }
  });
  it('bremst das Durchprobieren von PINs, sperrt aber andere Geräte nicht aus', async () => {
    await join('Opfer');
    let last = 0;
    for (let i = 0; i < 8; i++) last = (await call('POST', '/login', { name: 'Opfer', pin: `000${i}` }, undefined, '6.6.6.6')).status;
    expect(last).toBe(429);
    expect((await call('POST', '/login', { name: 'Opfer', pin: '1234' }, undefined, '6.6.6.6')).status).toBe(429);
    expect((await call('POST', '/login', { name: 'Opfer', pin: '1234' }, undefined, '2.2.2.2')).status).toBe(200);
    now += 16 * 60_000;
    expect((await call('POST', '/login', { name: 'Opfer', pin: '1234' }, undefined, '6.6.6.6')).status).toBe(200);
  });
  it('speichert weder PIN noch Anmeldeschlüssel im Klartext', async () => {
    const token = await join('Klara');
    const dump = JSON.stringify([(await env.DB.prepare('SELECT * FROM players').all()).results, (await env.DB.prepare('SELECT * FROM sessions').all()).results]);
    expect(dump).not.toContain('1234"');
    expect(dump).not.toContain(token);
  });
  it('löscht auf Wunsch Konto und Ergebnisse vollständig', async () => {
    const t = await join('Weg');
    const a = (await call<Attempt>('POST', '/attempts', { mode: 'daily' }, t)).data;
    await call('POST', `/attempts/${a.id}/finish`, { moves: finishGreedy(a) }, t);
    expect((await call('DELETE', '/me', undefined, t)).status).toBe(200);
    expect((await call<Board>('GET', '/board?kind=daily')).data.rows).toEqual([]);
    for (const table of ['players', 'sessions', 'attempts']) expect((await env.DB.prepare(`SELECT * FROM ${table}`).all()).results).toEqual([]);
  });
});

describe('Wettkampf', () => {
  it('Tagesaufgabe: gleiche Stellung für alle, ein Versuch, Zeit vom Server', async () => {
    const [t1, t2] = [await join('Eins'), await join('Zwei')];
    const a = (await call<Attempt>('POST', '/attempts', { mode: 'daily' }, t1)).data;
    const b = (await call<Attempt>('POST', '/attempts', { mode: 'daily' }, t2)).data;
    expect([a.lo, a.hi]).toEqual([b.lo, b.hi]);
    now += 60_000;
    const again = (await call<Attempt>('POST', '/attempts', { mode: 'daily' }, t1)).data;
    expect(again).toEqual({ ...a, elapsedMs: 60_000 });
    const r1 = (await call<Finished>('POST', `/attempts/${a.id}/finish`, { moves: solution(a) }, t1)).data;
    expect(r1).toMatchObject({ pegs: 1, center: true, ms: 60_000, points: 100, rank: 1, players: 1 });
    now += 30_000;
    const r2 = (await call<Finished>('POST', `/attempts/${b.id}/finish`, { moves: solution(b) }, t2)).data;
    expect(r2).toMatchObject({ ms: 90_000, rank: 2, players: 2 });
    expect((await call('POST', '/attempts', { mode: 'daily' }, t1)).status).toBe(409);
    const rows = (await call<Board>('GET', '/board?kind=daily')).data.rows as GameRow[];
    expect(rows.map((r) => [r.rank, r.name])).toEqual([[1, 'Eins'], [2, 'Zwei']]);
  });
  it('Tagesaufgabe lässt sich nicht von vorn beginnen, auch nicht auf einem anderen Gerät', async () => {
    const [t, other] = [await join('Neustart'), await join('Fremd')];
    const a = (await call<Attempt>('POST', '/attempts', { mode: 'daily' }, t)).data;
    const good = solution(a);
    const path = `/attempts/${a.id}/moves`;
    expect((await call('POST', path, { moves: good.slice(0, 2) }, t)).status).toBe(200);
    // Verspätet eintreffender älterer Stand ändert nichts.
    await call('POST', path, { moves: good.slice(0, 1) }, t);
    expect((await call('POST', path, { moves: good.slice(0, 3) }, other)).status).toBe(404);
    expect((await call('POST', path, { moves: [good[0], good[0]] }, t)).status).toBe(422);
    expect((await call<Attempt>('POST', '/attempts', { mode: 'daily' }, t)).data.moves).toEqual(good.slice(0, 2));
    const greedy = finishGreedy(a, good[0] === new Game({ lo: a.lo, hi: a.hi }).legalMoves()[0]!.id);
    expect((await call('POST', `/attempts/${a.id}/finish`, { moves: greedy }, t)).status).toBe(409);
    expect((await call('POST', `/attempts/${a.id}/finish`, { moves: good }, t)).status).toBe(200);
  });
  it('doppeltes Absenden ändert das Ergebnis nicht', async () => {
    const t = await join('Doppelt');
    const a = (await call<Attempt>('POST', '/attempts', { mode: 'daily' }, t)).data;
    const first = (await call<Finished>('POST', `/attempts/${a.id}/finish`, { moves: finishGreedy(a) }, t)).data;
    now += 5000;
    expect((await call<Finished>('POST', `/attempts/${a.id}/finish`, { moves: solution(a) }, t)).data).toEqual(first);
  });
  it('lehnt erfundene, unfertige und fremde Partien ab', async () => {
    const [t1, t2] = [await join('Ehrlich'), await join('Schummler')];
    const a = (await call<Attempt>('POST', '/attempts', { mode: 'classic' }, t1)).data;
    const moves = finishGreedy(a);
    expect((await call('POST', `/attempts/${a.id}/finish`, { moves }, t2)).status).toBe(404);
    expect((await call('POST', `/attempts/${a.id}/finish`, { moves: moves.slice(0, -1) }, t1)).status).toBe(422);
    expect((await call('POST', `/attempts/${a.id}/finish`, { moves: Array(31).fill(0) }, t1)).status).toBe(422);
    expect((await call('POST', `/attempts/${a.id}/finish`, { moves: ['x'] }, t1)).status).toBe(400);
    expect((await call('POST', `/attempts/${a.id}/finish`, { moves })).status).toBe(401);
    expect((await call('POST', `/attempts/${a.id}/finish`, { moves }, t1)).status).toBe(200);
    now += 13 * 3600_000;
    const old = (await call<Attempt>('POST', '/attempts', { mode: 'classic' }, t1)).data;
    now += 13 * 3600_000;
    expect((await call('POST', `/attempts/${old.id}/finish`, { moves }, t1)).status).toBe(410);
  });
  it('Klassik: ein Versuch pro Tag, in der Bestenliste steht das beste Ergebnis', async () => {
    const t = await join('Klassiker');
    const play = async (moves: (a: Attempt) => number[]) => {
      const a = (await call<Attempt>('POST', '/attempts', { mode: 'classic' }, t)).data;
      expect([a.lo, a.hi]).toEqual([CLASSIC_START.lo, CLASSIC_START.hi]);
      return (await call<Finished>('POST', `/attempts/${a.id}/finish`, { moves: moves(a) }, t)).data;
    };
    await play(solution);
    expect((await call('POST', '/attempts', { mode: 'classic' }, t)).status).toBe(409);
    now += 24 * 3600_000;
    await play((a) => finishGreedy(a, true));
    const rows = (await call<Board>('GET', '/board?kind=classic')).data.rows as GameRow[];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: 'Klassiker', pegs: 1, center: true });
  });
  it('Klassik: ein begonnener Versuch wird fortgesetzt statt neu gestartet', async () => {
    const t = await join('Pause');
    const a = (await call<Attempt>('POST', '/attempts', { mode: 'classic' }, t)).data;
    const moves = solution(a);
    await call('POST', `/attempts/${a.id}/moves`, { moves: moves.slice(0, 5) }, t);
    now += 60_000;
    expect((await call<Attempt>('POST', '/attempts', { mode: 'classic' }, t)).data).toEqual({ ...a, elapsedMs: 60_000, moves: moves.slice(0, 5) });
    expect((await call<Profile>('GET', '/me', undefined, t)).data).toMatchObject({ classic: 'running', daily: 'open' });
    // Auch fast fertige, lange Partien lassen sich speichern und beenden.
    expect((await call('POST', `/attempts/${a.id}/moves`, { moves: moves.slice(0, 30) }, t)).status).toBe(200);
    expect((await call('POST', `/attempts/${a.id}/finish`, { moves: [...moves.slice(0, 5)].reverse() }, t)).status).toBe(422);
    expect((await call<Finished>('POST', `/attempts/${a.id}/finish`, { moves }, t)).data).toMatchObject({ pegs: 1, points: 100 });
  });
  it('sammelt Punkte über Tage; der laufende Monat zählt getrennt von der Gesamtwertung', async () => {
    const [t1, t2] = [await join('Fleiss'), await join('Selten')];
    const daily = async (t: string, moves: (a: Attempt) => number[]) => {
      const a = (await call<Attempt>('POST', '/attempts', { mode: 'daily' }, t)).data;
      return (await call<Finished>('POST', `/attempts/${a.id}/finish`, { moves: moves(a) }, t)).data.points;
    };
    now = Date.UTC(2027, 0, 31, 12);
    const jan = await daily(t1, solution);
    now = Date.UTC(2027, 1, 1, 12);
    const feb = await daily(t1, solution);
    const other = await daily(t2, finishGreedy);
    now = Date.UTC(2027, 1, 2, 12);
    const get = async (k: string) => ((await call<Board>('GET', `/board?kind=${k}`)).data.rows as PointsRow[]).map((r) => [r.name, r.points, r.days, r.wins]);
    expect(await get('total')).toEqual([['Fleiss', jan + feb, 2, 2], ['Selten', other, 1, 0]]);
    expect(await get('month')).toEqual([['Fleiss', feb, 1, 1], ['Selten', other, 1, 0]]);
  });
});

describe('Punkte für normale Runden', () => {
  it('zählen zusätzlich zur Tagesaufgabe', async () => {
    const t = await join('Sammler');
    const play = async (mode: string, moves: (a: Attempt) => number[]) => {
      const a = (await call<Attempt>('POST', '/attempts', { mode }, t)).data;
      return (await call<Finished>('POST', `/attempts/${a.id}/finish`, { moves: moves(a) }, t)).data;
    };
    expect((await play('classic', solution)).points).toBe(100);
    expect((await call<Profile>('GET', '/me', undefined, t)).data).toMatchObject({ monthPoints: 100, classic: 'done', daily: 'open' });
    await play('daily', solution);
    now += 24 * 3600_000;
    const low = await play('classic', finishGreedy);
    expect(low.points).toBe(pointsFor(low));
    const rows = (await call<Board>('GET', '/board?kind=total')).data.rows;
    expect(rows).toEqual([{ rank: 1, name: 'Sammler', points: 200 + low.points, days: 2, wins: 1 }]);
    expect((await call<Profile>('GET', '/me', undefined, t)).data).toMatchObject({ monthPoints: 200 + low.points, classic: 'done', daily: 'open' });
  });
  it('rechnet schon gespielte Runden nach derselben Tabelle um', async () => {
    const db = new DatabaseSync(':memory:');
    const sql = (f: string) => readFileSync(new URL(`../server/migrations/${f}.sql`, import.meta.url), 'utf8');
    db.exec(sql('0001_init'));
    db.exec("INSERT INTO players VALUES ('p', 'P', 'p', '', '', 0)");
    const cases = [[1, 1], [1, 0], [2, 0], [3, 0], [4, 0], [5, 0], [6, 0], [7, 0], [12, 0]] as const;
    cases.forEach(([pegs, center], i) => db.prepare("INSERT INTO attempts (id, player_id, mode, day, lo, hi, started_at, finished_at, pegs, center, points) VALUES (?, 'p', 'classic', '2026-12-30', 0, 0, 0, 1, ?, ?, 0)").run(String(i), pegs, center));
    db.exec(sql('0002_classic_points'));
    expect(db.prepare('SELECT points FROM attempts ORDER BY rowid').all().map((r) => r.points)).toEqual(cases.map(([pegs, c]) => pointsFor({ pegs, center: c === 1 })));
  });
});

describe('Zugriff', () => {
  it('erlaubt nur die eigene App als Absender und meldet Unbekanntes sauber', async () => {
    const res = await handle(new Request('https://api.test/board?kind=daily', { headers: { origin: 'https://boese.test' } }), env, now);
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
    const pre = await handle(new Request('https://api.test/me', { method: 'OPTIONS', headers: { origin: 'https://app.test' } }), env, now);
    expect(pre.headers.get('access-control-allow-origin')).toBe('https://app.test');
    expect((await call('GET', '/gibtsnicht')).status).toBe(404);
    expect((await call('GET', "/board?kind=x'--")).status).toBe(400);
    expect((await call('POST', '/register', 'x'.repeat(5000))).status).toBe(413);
  });
});
