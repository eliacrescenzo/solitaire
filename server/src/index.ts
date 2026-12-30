import { CLASSIC_START, type Position } from '../../src/game/board.ts';
import { Game } from '../../src/game/game.ts';
import { RANK_ORDER, pointsFor, scoreGame, type Score } from '../../src/contest/score.ts';
import { NAME_RULE, PIN_RULE, type Attempt, type AttemptState, type Board, type BoardKind, type ContestMode, type Finished, type GameRow, type Login, type PointsRow, type Profile } from '../../src/contest/types.ts';
import { POOL } from './pool.ts';

/** Der benötigte Ausschnitt der Cloudflare-D1-Datenbank. */
export interface Statement {
  bind(...values: (string | number | null)[]): Statement;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta: { changes: number } }>;
}
export interface Database { prepare(sql: string): Statement; batch(list: Statement[]): Promise<unknown> }
export interface Env {
  readonly DB: Database;
  /** Geheimer Schlüssel: schützt PINs und hält künftige Tagesaufgaben geheim. */
  readonly SECRET: string;
  readonly ORIGINS: string;
}

class Refuse extends Error {
  readonly status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const MAX_ATTEMPT = 12 * HOUR;
const BOARD_SIZE = 100;

const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const randomHex = (n: number) => hex(crypto.getRandomValues(new Uint8Array(n)));
const sha256 = async (text: string) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));

async function hmac(env: Env, text: string): Promise<string> {
  if (!env.SECRET || env.SECRET.length < 16) throw new Error('SECRET fehlt oder ist zu kurz');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)));
}

function sameText(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Spieltag nach deutscher Zeit, z. B. 2027-01-31. */
export function dayOf(now: number): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Für alle gleich, aber ohne den geheimen Schlüssel nicht vorhersagbar. */
export async function dailyPosition(env: Env, day: string): Promise<Position> {
  const pick = parseInt((await hmac(env, `day:${day}`)).slice(0, 12), 16) % POOL.length;
  const n = parseInt(POOL[pick]!, 36);
  return { lo: (n % 2 ** 32) | 0, hi: Math.floor(n / 2 ** 32) };
}

/** Bremse gegen Durchprobieren von PINs und massenhaftes Anlegen von Spielern. */
async function throttle(env: Env, key: string, max: number, windowMs: number, now: number): Promise<void> {
  const row = await env.DB.prepare(`INSERT INTO throttle (key, count, until) VALUES (?1, 1, ?2)
    ON CONFLICT(key) DO UPDATE SET count = CASE WHEN until < ?3 THEN 1 ELSE count + 1 END, until = CASE WHEN until < ?3 THEN ?2 ELSE until END
    RETURNING count, until`).bind(key, now + windowMs, now).first<{ count: number; until: number }>();
  if (row && row.count > max) throw new Refuse(429, `Zu viele Versuche. Bitte warte ${Math.ceil((row.until - now) / MINUTE)} Minuten.`);
}

interface Player { id: string; name: string }

async function openSession(env: Env, player: Player, now: number): Promise<Login> {
  const token = randomHex(32);
  await env.DB.prepare('INSERT INTO sessions (token_hash, player_id, created_at) VALUES (?, ?, ?)').bind(await sha256(token), player.id, now).run();
  return { token, name: player.name };
}

async function currentPlayer(req: Request, env: Env): Promise<Player & { tokenHash: string }> {
  const token = req.headers.get('authorization')?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
  if (!token) throw new Refuse(401, 'Bitte melde dich an.');
  const tokenHash = await sha256(token);
  const player = await env.DB.prepare('SELECT p.id, p.name FROM sessions s JOIN players p ON p.id = s.player_id WHERE s.token_hash = ?').bind(tokenHash).first<Player>();
  if (!player) throw new Refuse(401, 'Deine Anmeldung ist abgelaufen. Bitte melde dich neu an.');
  return { ...player, tokenHash };
}

async function body(req: Request): Promise<Record<string, unknown>> {
  const text = await req.text();
  if (text.length > 4000) throw new Refuse(413, 'Die Anfrage ist zu groß.');
  try {
    const data: unknown = JSON.parse(text);
    if (typeof data === 'object' && data !== null) return data as Record<string, unknown>;
  } catch { /* unten */ }
  throw new Refuse(400, 'Die Anfrage ist ungültig.');
}

function credentials(data: Record<string, unknown>): { name: string; key: string; pin: string } {
  const name = typeof data.name === 'string' ? data.name.normalize('NFKC').trim().replace(/\s+/g, ' ') : '';
  const pin = typeof data.pin === 'string' ? data.pin : '';
  if (!NAME_RULE.test(name)) throw new Refuse(400, 'Der Name braucht 3 bis 16 Zeichen: Buchstaben, Ziffern, Leerzeichen, - oder _.');
  if (!PIN_RULE.test(pin)) throw new Refuse(400, 'Die PIN braucht 4 bis 8 Ziffern.');
  return { name, key: name.toLocaleLowerCase('de'), pin };
}

async function register(req: Request, env: Env, now: number): Promise<Login> {
  const { name, key, pin } = credentials(await body(req));
  await throttle(env, await hmac(env, `reg:${ip(req)}`), 10, HOUR, now);
  const id = randomHex(12);
  const salt = randomHex(16);
  const done = await env.DB.prepare('INSERT INTO players (id, name, name_key, salt, pin_hash, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING')
    .bind(id, name, key, salt, await hmac(env, `pin:${salt}:${pin}`), now).run();
  if (done.meta.changes !== 1) throw new Refuse(409, 'Dieser Name ist schon vergeben. Gehört er dir, dann melde dich an.');
  return openSession(env, { id, name }, now);
}

async function login(req: Request, env: Env, now: number): Promise<Login> {
  const { key, pin } = credentials(await body(req));
  await throttle(env, await hmac(env, `log:${ip(req)}:${key}`), 6, 15 * MINUTE, now);
  await throttle(env, await hmac(env, `name:${key}`), 40, HOUR, now);
  const row = await env.DB.prepare('SELECT id, name, salt, pin_hash FROM players WHERE name_key = ?').bind(key).first<Player & { salt: string; pin_hash: string }>();
  const hash = await hmac(env, `pin:${row?.salt ?? 'x'}:${pin}`);
  if (!row || !sameText(hash, row.pin_hash)) throw new Refuse(403, 'Name oder PIN stimmt nicht.');
  await env.DB.prepare('DELETE FROM throttle WHERE key = ?').bind(await hmac(env, `log:${ip(req)}:${key}`)).run();
  return openSession(env, row, now);
}

const ip = (req: Request) => req.headers.get('cf-connecting-ip') ?? 'lokal';

interface AttemptRow { id: string; mode: ContestMode; day: string; lo: number; hi: number; started_at: number; finished_at: number | null; moves: string | null }

async function startAttempt(req: Request, env: Env, now: number): Promise<Attempt> {
  const player = await currentPlayer(req, env);
  const { mode } = await body(req) as { mode?: unknown };
  if (mode !== 'daily' && mode !== 'classic') throw new Refuse(400, 'Unbekannter Wettkampf.');
  await throttle(env, `start:${player.id}`, 60, HOUR, now);
  const day = dayOf(now);
  const p = mode === 'daily' ? await dailyPosition(env, day) : CLASSIC_START;
  // Je Spieler, Tag und Wettkampf gibt es einen Versuch. Ein laufender wird fortgesetzt, die Uhr läuft weiter.
  await env.DB.prepare(`INSERT INTO attempts (id, player_id, mode, day, lo, hi, started_at) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7
    WHERE NOT EXISTS (SELECT 1 FROM attempts WHERE player_id = ?2 AND mode = ?3 AND day = ?4) ON CONFLICT DO NOTHING`)
    .bind(randomHex(12), player.id, mode, day, p.lo, p.hi, now).run();
  const row = (await env.DB.prepare('SELECT * FROM attempts WHERE player_id = ? AND day = ? AND mode = ? ORDER BY finished_at IS NULL LIMIT 1').bind(player.id, day, mode).first<AttemptRow>())!;
  if (row.finished_at !== null) throw new Refuse(409, mode === 'daily' ? 'Die Tagesaufgabe hast du heute schon gespielt. Morgen gibt es eine neue.' : 'Das klassische Brett hast du heute schon gespielt. Morgen hast du wieder einen Versuch.');
  return { id: row.id, mode: row.mode, day: row.day, lo: row.lo, hi: row.hi, elapsedMs: now - row.started_at, moves: row.moves ? row.moves.split(',').map(Number) : [] };
}

function moveList(data: Record<string, unknown>): number[] {
  const { moves } = data;
  if (!Array.isArray(moves) || moves.length > 31 || !moves.every((m) => Number.isInteger(m) && m >= 0 && m < 76)) throw new Refuse(400, 'Die Zugliste ist ungültig.');
  return moves as number[];
}

/** Gespielte Züge dürfen nur ergänzt, nie geändert werden. So bleibt es auch nach dem Löschen der Browserdaten bei einem Versuch. */
// Bewusst ohne LIKE: Cloudflare D1 erlaubt dort nur Muster bis 50 Zeichen, eine lange Partie hat mehr.
const EXTENDS = "finished_at IS NULL AND (moves IS NULL OR substr(?1 || ',', 1, length(moves) + 1) = moves || ',')";

async function saveProgress(req: Request, env: Env, id: string): Promise<object> {
  const player = await currentPlayer(req, env);
  const moves = moveList(await body(req));
  const row = await env.DB.prepare('SELECT * FROM attempts WHERE id = ? AND player_id = ?').bind(id, player.id).first<AttemptRow>();
  if (!row) throw new Refuse(404, 'Dieser Versuch gehört nicht zu dir.');
  try { new Game({ lo: row.lo, hi: row.hi }, moves); } catch { throw new Refuse(422, 'Unerlaubter Zug.'); }
  if (moves.length > 0) await env.DB.prepare(`UPDATE attempts SET moves = ?1 WHERE id = ?2 AND ${EXTENDS}`).bind(moves.join(','), id).run();
  return {};
}

async function finishAttempt(req: Request, env: Env, id: string, now: number): Promise<Finished> {
  const player = await currentPlayer(req, env);
  const moves = moveList(await body(req));
  const row = await env.DB.prepare('SELECT * FROM attempts WHERE id = ? AND player_id = ?').bind(id, player.id).first<AttemptRow & Finished>();
  if (!row) throw new Refuse(404, 'Dieser Versuch gehört nicht zu dir oder wurde ersetzt.');
  if (row.finished_at !== null) return withRank(env, row, { pegs: row.pegs, center: Boolean(row.center), sweeps: row.sweeps, ms: row.ms, points: row.points });
  const ms = now - row.started_at;
  if (ms > MAX_ATTEMPT) throw new Refuse(410, 'Dieser Versuch ist nach zwölf Stunden abgelaufen.');
  let score: Score;
  try { score = scoreGame({ lo: row.lo, hi: row.hi }, moves); } catch { throw new Refuse(422, 'Die Partie ließ sich nicht nachspielen.'); }
  const points = pointsFor(score);
  const done = await env.DB.prepare(`UPDATE attempts SET moves = ?1, finished_at = ?2, pegs = ?3, center = ?4, sweeps = ?5, ms = ?6, points = ?7 WHERE id = ?8 AND ${EXTENDS}`)
    .bind(moves.join(','), now, score.pegs, Number(score.center), score.sweeps, ms, points, id).run();
  if (done.meta.changes !== 1) throw new Refuse(409, 'In diesem Versuch wurden schon andere Züge gespielt.');
  return withRank(env, row, { ...score, ms, points });
}

async function withRank(env: Env, row: AttemptRow, s: Omit<Finished, 'rank' | 'players'>): Promise<Finished> {
  const board = await gameRows(env, row.mode, row.day, Infinity);
  // Platz dieses Ergebnisses: eins mehr als die Zahl anderer Spieler, die besser waren.
  const me = (await env.DB.prepare('SELECT p.name FROM attempts a JOIN players p ON p.id = a.player_id WHERE a.id = ?').bind(row.id).first<{ name: string }>())!.name;
  return { ...s, rank: board.find((r) => r.name === me)?.rank ?? board.length + 1, players: board.length };
}

/** Bestes Ergebnis je Spieler, beste zuerst. */
async function gameRows(env: Env, mode: ContestMode, day: string, limit: number): Promise<GameRow[]> {
  const { results } = await env.DB.prepare(`SELECT name, pegs, center, sweeps, ms FROM (
      SELECT p.name, a.pegs, a.center, a.sweeps, a.ms, ROW_NUMBER() OVER (PARTITION BY a.player_id ORDER BY ${RANK_ORDER}) AS nr
      FROM attempts a JOIN players p ON p.id = a.player_id
      WHERE a.mode = ?1 AND (?1 = 'classic' OR a.day = ?2) AND a.finished_at IS NOT NULL)
    WHERE nr = 1 ORDER BY ${RANK_ORDER}, name LIMIT ?3`).bind(mode, day, limit === Infinity ? 100_000 : limit).all<Omit<GameRow, 'rank' | 'center'> & { center: number }>();
  return results.map((r, i) => ({ ...r, center: r.center === 1, rank: i + 1 }));
}

/** Zählende Punkte je Spieler, Tag und Wettkampf. MAX nur für den 30.12.2026, als normale Runden noch unbegrenzt waren. */
const DAY_POINTS = 'SELECT player_id, day, mode, MAX(points) AS points FROM attempts WHERE day >= ?1 AND finished_at IS NOT NULL GROUP BY player_id, day, mode';

async function board(env: Env, kind: string | null, day: string): Promise<Board> {
  if (kind === 'daily' || kind === 'classic') return { kind, day, rows: await gameRows(env, kind, day, BOARD_SIZE) };
  if (kind !== 'month' && kind !== 'total') throw new Refuse(400, 'Unbekannte Rangliste.');
  const from = kind === 'month' ? `${day.slice(0, 7)}-01` : '0';
  const { results } = await env.DB.prepare(`WITH won AS (
      SELECT player_id, COUNT(*) AS wins FROM (
        SELECT player_id, ROW_NUMBER() OVER (PARTITION BY day ORDER BY ${RANK_ORDER}) AS place
        FROM attempts WHERE mode = 'daily' AND day >= ?1 AND day < ?2 AND finished_at IS NOT NULL)
      WHERE place = 1 GROUP BY player_id)
    SELECT p.name, SUM(d.points) AS points, COUNT(DISTINCT d.day) AS days, COALESCE(MAX(w.wins), 0) AS wins
    FROM (${DAY_POINTS}) d JOIN players p ON p.id = d.player_id LEFT JOIN won w ON w.player_id = d.player_id
    GROUP BY d.player_id ORDER BY points DESC, wins DESC, days ASC, name LIMIT ${BOARD_SIZE}`).bind(from, day).all<Omit<PointsRow, 'rank'>>();
  return { kind: kind as BoardKind, day, rows: results.map((r, i) => ({ ...r, rank: i + 1 })) };
}

async function profile(req: Request, env: Env, now: number): Promise<Profile> {
  const player = await currentPlayer(req, env);
  const day = dayOf(now);
  const today = (await env.DB.prepare('SELECT mode, MAX(finished_at) AS finished_at FROM attempts WHERE player_id = ? AND day = ? GROUP BY mode').bind(player.id, day).all<{ mode: ContestMode; finished_at: number | null }>()).results;
  const state = (mode: ContestMode): AttemptState => {
    const row = today.find((r) => r.mode === mode);
    return !row ? 'open' : row.finished_at === null ? 'running' : 'done';
  };
  const month = await env.DB.prepare(`SELECT COALESCE(SUM(points), 0) AS n FROM (${DAY_POINTS}) WHERE player_id = ?2`).bind(`${day.slice(0, 7)}-01`, player.id).first<{ n: number }>();
  return { name: player.name, day, daily: state('daily'), classic: state('classic'), monthPoints: month?.n ?? 0 };
}

async function route(req: Request, env: Env, now: number): Promise<unknown> {
  const url = new URL(req.url);
  const key = `${req.method} ${url.pathname}`;
  switch (key) {
    case 'POST /register': return register(req, env, now);
    case 'POST /login': return login(req, env, now);
    case 'GET /me': return profile(req, env, now);
    case 'POST /attempts': return startAttempt(req, env, now);
    case 'GET /board': return board(env, url.searchParams.get('kind'), dayOf(now));
    case 'POST /logout': {
      const p = await currentPlayer(req, env);
      await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(p.tokenHash).run();
      return {};
    }
    case 'DELETE /me': {
      const p = await currentPlayer(req, env);
      await env.DB.batch(['attempts', 'sessions'].map((t) => env.DB.prepare(`DELETE FROM ${t} WHERE player_id = ?`).bind(p.id)).concat(env.DB.prepare('DELETE FROM players WHERE id = ?').bind(p.id)));
      return {};
    }
  }
  const attempt = key.match(/^POST \/attempts\/([0-9a-f]{24})\/(finish|moves)$/);
  if (attempt) return attempt[2] === 'finish' ? finishAttempt(req, env, attempt[1]!, now) : saveProgress(req, env, attempt[1]!);
  throw new Refuse(404, 'Das gibt es hier nicht.');
}

export async function handle(req: Request, env: Env, now = Date.now()): Promise<Response> {
  const origin = req.headers.get('origin');
  const headers: Record<string, string> = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', vary: 'Origin' };
  if (origin && env.ORIGINS.split(',').includes(origin)) {
    Object.assign(headers, { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'GET, POST, DELETE', 'access-control-allow-headers': 'authorization, content-type', 'access-control-max-age': '86400' });
  }
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  try {
    return new Response(JSON.stringify(await route(req, env, now)), { headers });
  } catch (e) {
    if (e instanceof Refuse) return new Response(JSON.stringify({ error: e.message }), { status: e.status, headers });
    console.error(e);
    return new Response(JSON.stringify({ error: 'Der Server hat gerade ein Problem. Bitte versuche es später noch einmal.' }), { status: 500, headers });
  }
}

export default {
  fetch: (req: Request, env: Env) => handle(req, env),
  /** Täglich: abgelaufene Sperren löschen. */
  scheduled: (_event: unknown, env: Env) => env.DB.prepare('DELETE FROM throttle WHERE until < ?').bind(Date.now()).run(),
};
