/*
 * Service Worker: speichert die komplette App auf dem Gerät, damit sie ohne Internet läuft.
 * __VERSION__ und __FILES__ setzt der Build ein (siehe vite.config.ts).
 */
const CACHE = 'steckhalma-__VERSION__';
const FILES = __FILES__;

self.addEventListener('install', (event) => {
  // Alles oder nichts: Fehlt eine Datei, bleibt die alte Version aktiv.
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('steckhalma-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('message', (event) => { if (event.data === 'update') self.skipWaiting(); });

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  const wanted = request.mode === 'navigate' ? new URL('./', self.registration.scope).href : request;
  event.respondWith(caches.open(CACHE).then((c) => c.match(wanted, { ignoreSearch: true, ignoreVary: true })).then((hit) => hit ?? fetch(request)));
});
