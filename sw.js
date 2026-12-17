// Network first, so a new commit shows up right away; cache is only the offline fallback.
const CACHE = 'jarvis-v5';
const FILES = ['./', 'index.html', 'css/styles.css', 'manifest.webmanifest', 'icons/icon-192.png',
  ...['sora-latin-wght-normal', 'michroma-latin-400-normal'].map(n => `assets/fonts/${n}.woff2`),
  ...['king', 'queen', 'rook', 'bishop', 'knight', 'pawn'].map(n => `assets/avatars/${n}.webp`),
  ...['account', 'agent', 'ai', 'app', 'apps', 'auth', 'bridges/foodie', 'bridges/pilot', 'hands', 'jobs', 'ledger', 'mcp', 'pages', 'power', 'suggest', 'theme', 'ventures', 'connectors', 'core', 'google', 'icons', 'nlu', 'orb', 'pro', 'remote', 'remoteView', 'research', 'skills', 'store', 'tools', 'util', 'views', 'voice', 'widget', 'cards', 'core-art', 'ideas', 'intents', 'learn', 'media', 'screen', 'voices', 'webapps'].map(n => `js/${n}.js`)];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || /\/(api|ollama)\//.test(url.pathname)) return;
  // Always revalidate, so an update can't leave old and new files mixed together.
  e.respondWith(fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }).then(r => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); } return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true })));
});
self.addEventListener('notificationclick', e => { e.notification.close(); e.waitUntil(self.clients.matchAll({ type: 'window' }).then(c => c[0] ? c[0].focus() : self.clients.openWindow('./'))); });
