import { describe, expect, it } from 'vitest';
import { ContestClient, ContestError } from '../src/contest/client.ts';
import type { Storage } from '../src/storage/storage.ts';

function memory(): Storage {
  const data = new Map<string, string>();
  return {
    read: <T>(k: string, parse: (raw: unknown) => T | null) => (data.has(k) ? parse(JSON.parse(data.get(k)!)) : null),
    write: (k: string, v: unknown) => { data.set(k, JSON.stringify(v)); return true; },
    remove: (k: string) => { data.delete(k); },
  } as unknown as Storage;
}
/** Server-Attrappe: antwortet je Aufruf mit Status und Daten, 0 = keine Verbindung. */
function setup() {
  const reply = { status: 200, data: { token: 't', name: 'Anna' } as unknown };
  const calls: string[] = [];
  const send = (async (url: string) => {
    calls.push(url);
    if (reply.status === 0) throw new TypeError('offline');
    return new Response(JSON.stringify(reply.data), { status: reply.status });
  }) as unknown as typeof fetch;
  return { reply, calls, client: new ContestClient('https://api.test/', memory(), send) };
}

describe('Wettkampf-Verbindung', () => {
  it('bewahrt fertige Partien bei Funkloch auf und reicht sie nur für ihren Spieler nach', async () => {
    const { reply, calls, client } = setup();
    await client.enter('login', 'Anna', '1234');
    reply.status = 0;
    await expect(client.submit('a1', [1], 'Anna')).rejects.toBeInstanceOf(ContestError);
    expect(client.hasPending).toBe(true);
    reply.status = 200;
    reply.data = { token: 'u', name: 'Ben' };
    await client.enter('login', 'Ben', '1234');
    const n = calls.length;
    await client.flush();
    expect(calls).toHaveLength(n);
    reply.data = { token: 't', name: 'Anna' };
    await client.enter('login', 'Anna', '1234');
    await client.flush();
    expect(calls.at(-1)).toBe('https://api.test/attempts/a1/finish');
    expect(client.hasPending).toBe(false);
  });
  it('gibt endgültig abgelehnte Partien auf und meldet bei ungültiger Anmeldung ab', async () => {
    const { reply, client } = setup();
    await client.enter('login', 'Anna', '1234');
    reply.status = 422; reply.data = { error: 'Nein' };
    await expect(client.submit('a1', [1], 'Anna')).rejects.toThrow('Nein');
    expect(client.hasPending).toBe(false);
    reply.status = 401;
    await expect(client.profile()).rejects.toThrow('Nein');
    expect(client.login).toBeNull();
  });
});
