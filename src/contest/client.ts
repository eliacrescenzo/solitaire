import type { Storage } from '../storage/storage.ts';
import type { Attempt, Board, BoardKind, ContestMode, Finished, Login, Profile } from './types.ts';

export class ContestError extends Error {
  /** 0 = Server nicht erreichbar. */
  readonly status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

interface Pending { readonly id: string; readonly name: string; readonly moves: readonly number[] }

const isRecord = (r: unknown): r is Record<string, unknown> => typeof r === 'object' && r !== null;
const parseLogin = (r: unknown): Login | null => (isRecord(r) && typeof r.token === 'string' && typeof r.name === 'string' ? { token: r.token, name: r.name } : null);
const parsePending = (r: unknown): Pending[] | null => (Array.isArray(r) ? r.filter((p): p is Pending => isRecord(p) && typeof p.id === 'string' && typeof p.name === 'string' && Array.isArray(p.moves)) : null);

/** Verbindung zum Wettkampf-Server. Fertige Partien gehen auch bei Funkloch nicht verloren. */
export class ContestClient {
  private readonly url: string;
  private readonly storage: Storage;
  private readonly send: typeof fetch;
  login: Login | null;

  constructor(url: string, storage: Storage, send: typeof fetch = (...a) => fetch(...a)) {
    this.url = url.replace(/\/$/, '');
    this.storage = storage;
    this.send = send;
    this.login = storage.read('login', parseLogin);
  }

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await this.send(this.url + path, {
        method, signal: AbortSignal.timeout(12_000), ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(this.login ? { authorization: `Bearer ${this.login.token}` } : {}) },
      });
    } catch { throw new ContestError(0, 'Der Wettkampf-Server ist nicht erreichbar. Prüfe deine Internetverbindung.'); }
    const data: unknown = await res.json().catch(() => null);
    if (res.ok) return data as T;
    if (res.status === 401) this.setLogin(null);
    throw new ContestError(res.status, isRecord(data) && typeof data.error === 'string' ? data.error : 'Der Server hat gerade ein Problem. Bitte versuche es später noch einmal.');
  }

  private setLogin(login: Login | null): void {
    this.login = login;
    if (login) this.storage.write('login', login);
    else this.storage.remove('login');
  }

  async enter(kind: 'register' | 'login', name: string, pin: string): Promise<void> {
    this.setLogin(await this.call<Login>('POST', `/${kind}`, { name, pin }));
  }
  async logout(): Promise<void> {
    await this.call('POST', '/logout', {}).catch(() => undefined);
    this.setLogin(null);
  }
  async deleteAccount(): Promise<void> {
    await this.call('DELETE', '/me');
    this.setLogin(null);
    this.storage.remove('pending');
  }
  /** Vergisst alles auf diesem Gerät, das Konto auf dem Server bleibt. */
  forget(): void { this.setLogin(null); this.storage.remove('pending'); }

  profile(): Promise<Profile> { return this.call('GET', '/me'); }
  board(kind: BoardKind): Promise<Board> { return this.call('GET', `/board?kind=${kind}`); }
  start(mode: ContestMode): Promise<Attempt> { return this.call('POST', '/attempts', { mode }); }

  /** Meldet den Zwischenstand der Tagesaufgabe. Klappt es nicht, holt der nächste Zug das nach. */
  progress(id: string, moves: readonly number[]): void { this.call('POST', `/attempts/${id}/moves`, { moves }).catch(() => undefined); }

  private pending(): Pending[] { return this.storage.read('pending', parsePending) ?? []; }
  get hasPending(): boolean { return this.pending().some((p) => p.name === this.login?.name); }

  /** Merkt sich die Partie zuerst auf dem Gerät und sendet sie dann. */
  async submit(id: string, moves: readonly number[], player: string): Promise<Finished> {
    this.storage.write('pending', [...this.pending().filter((p) => p.id !== id), { id, name: player, moves }]);
    return this.deliver(id, moves);
  }

  private async deliver(id: string, moves: readonly number[]): Promise<Finished> {
    const drop = () => this.storage.write('pending', this.pending().filter((p) => p.id !== id));
    try {
      const result = await this.call<Finished>('POST', `/attempts/${id}/finish`, { moves });
      drop();
      return result;
    } catch (e) {
      // Vom Server endgültig abgelehnt: nicht noch einmal versuchen.
      if (e instanceof ContestError && [400, 404, 409, 410, 422].includes(e.status)) drop();
      throw e;
    }
  }

  /** Sendet liegengebliebene Partien nach. */
  async flush(): Promise<void> {
    for (const p of this.pending()) if (p.name === this.login?.name) await this.deliver(p.id, p.moves).catch(() => undefined);
  }
}
