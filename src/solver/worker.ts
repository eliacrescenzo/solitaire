/// <reference lib="webworker" />
import { analyzePosition } from './analyze.ts';
import { Atlas } from './atlas.ts';
import type { FromWorker, ToWorker } from './protocol.ts';
import { findSolutions } from './solutions.ts';
import { Oracle } from './solver.ts';

/** Läuft in einem eigenen Arbeitsstrang, damit die Oberfläche beim Rechnen nie hakt. */
const scope = self as unknown as DedicatedWorkerGlobalScope;
let ready: Promise<Oracle> | null = null;
const cancelled = new Set<number>();
const running = new Set<number>();

async function load(url: string): Promise<Oracle> {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return new Oracle(new Atlas(new Uint8Array(await res.arrayBuffer())));
  } catch (e) {
    console.warn('Lösungsatlas nicht verfügbar, der Solver rechnet selbst.', e);
    return new Oracle(null);
  }
}

/** Kurze Pause, in der neue Nachrichten (z. B. „Abbrechen“) ankommen können. */
const channel = new MessageChannel();
const waiting: (() => void)[] = [];
channel.port1.onmessage = () => waiting.shift()?.();
const breathe = () => new Promise<void>((r) => { waiting.push(r); channel.port2.postMessage(0); });

async function drive<T>(job: Generator<void, T>): Promise<T> {
  let slice = performance.now();
  for (;;) {
    const step = job.next();
    if (step.done) return step.value;
    if (performance.now() - slice > 12) { await breathe(); slice = performance.now(); }
  }
}

async function handle(msg: Exclude<ToWorker, { type: 'init' } | { type: 'cancel' }>): Promise<unknown> {
  const oracle = await ready!;
  switch (msg.type) {
    case 'analyze': return analyzePosition(oracle, msg.position);
    case 'solutions': return drive(findSolutions(oracle, msg.position, { timeLimitMs: msg.timeLimitMs, shouldStop: () => cancelled.has(msg.id) }));
    case 'sample': return oracle.atlas?.sample(msg.pegs, Math.random) ?? null;
  }
}

scope.onmessage = async (e: MessageEvent<ToWorker>) => {
  const msg = e.data;
  if (msg.type === 'init') { ready = load(msg.atlasUrl); return; }
  if (msg.type === 'cancel') { if (running.has(msg.id)) cancelled.add(msg.id); return; }
  running.add(msg.id);
  let reply: FromWorker;
  try { reply = { id: msg.id, ok: true, result: await handle(msg) }; }
  catch (err) { reply = { id: msg.id, ok: false, error: String(err) }; }
  running.delete(msg.id);
  cancelled.delete(msg.id);
  scope.postMessage(reply);
};
