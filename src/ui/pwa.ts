import { h } from './dom.ts';

/** Schaltet den Offline-Betrieb ein und meldet, wenn eine neue Version bereitliegt. */
export function setupPwa(): void {
  void navigator.storage?.persist?.().catch(() => false);
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  let reloading = false;
  const hadController = navigator.serviceWorker.controller !== null;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    reloading = true;
    location.reload();
  });
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    if (reg.waiting && hadController) offer(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const fresh = reg.installing;
      fresh?.addEventListener('statechange', () => {
        if (fresh.state === 'installed' && navigator.serviceWorker.controller) offer(fresh);
      });
    });
    // Auf dem iPhone bleibt die App oft tagelang geöffnet: beim Zurückkehren nach Neuem sehen.
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => undefined); });
  }).catch((e) => console.warn('Offline-Betrieb nicht verfügbar', e));
}

function offer(worker: ServiceWorker): void {
  document.querySelector('.toast')?.remove();
  document.body.append(h('div', { class: 'toast', role: 'status' }, 'Eine neue Version ist da.', h('button', { onclick: () => worker.postMessage('update') }, 'Aktualisieren')));
}
