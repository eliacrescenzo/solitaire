import type { FromWorker, RequestKind, Requests, ToWorker } from './protocol.ts';

export interface Job<T> { readonly result: Promise<T>; cancel(): void }

/** Bequemer Zugang zum Web Worker: Frage stellen, Antwort als Promise bekommen. */
export class SolverClient {
  private readonly worker: Worker;
  private nextId = 1;
  private readonly open = new Map<number, { resolve(v: unknown): void; reject(e: Error): void }>();

  constructor() {
    this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e: MessageEvent<FromWorker>) => {
      const job = this.open.get(e.data.id);
      this.open.delete(e.data.id);
      if (e.data.ok) job?.resolve(e.data.result);
      else job?.reject(new Error(e.data.error));
    };
    this.worker.onerror = () => {
      for (const job of this.open.values()) job.reject(new Error('Der Rechenprozess wurde unterbrochen.'));
      this.open.clear();
    };
    this.post({ type: 'init', atlasUrl: new URL('atlas.bin', document.baseURI).href });
  }

  request<K extends RequestKind>(type: K, args: Requests[K]['args']): Job<Requests[K]['result']> {
    const id = this.nextId++;
    const result = new Promise<Requests[K]['result']>((resolve, reject) => {
      this.open.set(id, { resolve: resolve as (v: unknown) => void, reject });
    });
    this.post({ type, id, ...args } as unknown as ToWorker);
    return { result, cancel: () => this.post({ type: 'cancel', id }) };
  }

  private post(msg: ToWorker): void { this.worker.postMessage(msg); }
}
