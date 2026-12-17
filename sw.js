// Network first, so a new commit shows up right away; cache is only the offline fallback.
const CACHE = 'jarvis-v7';
const FILES = ['./', 'index.html', 'css/styles.css', 'manifest.webmanifest', 'icons/icon-192.png',
  ...['sora-latin-wght-normal', 'michroma-latin-400-normal'].map(n => `assets/fonts/${n}.woff2`),
  ...['king', 'queen', 'rook', 'bishop', 'knight', 'pawn'].map(n => `assets/avatars/${n}.webp`),
  ...['account', 'agent', 'ai', 'alerts', 'app', 'apps', 'asks', 'auth', 'bible', 'bizkit', 'brain', 'bridges/foodie', 'bridges/pilot', 'builder', 'calendarView', 'cards', 'chessgame', 'connectors', 'connectors2', 'core', 'core-art', 'deep', 'directory', 'downloads', 'feeds', 'folders', 'google', 'guide', 'hands', 'icons', 'ideas', 'intents', 'jobs', 'knowledge', 'lang', 'learn', 'ledger', 'library', 'listen', 'mcp', 'media', 'nlu', 'orb', 'pages', 'power', 'pro', 'remote', 'remoteView', 'research', 'screen', 'screens', 'skills', 'skills2', 'store', 'suggest', 'theme', 'tools', 'understand', 'util', 'ventures', 'views', 'voice', 'voices', 'webapps', 'widget', 'worldmap', 'browse'].map(n => `js/${n}.js`),
  'css/more.css', 'data/knowledge/business.txt', 'data/knowledge/car.txt', 'data/knowledge/cooking.txt', 'data/knowledge/freight.txt', 'data/knowledge/health.txt', 'data/knowledge/home.txt', 'data/knowledge/jarvis.txt', 'data/knowledge/life.txt', 'data/knowledge/money.txt', 'data/knowledge/tech.txt', 'data/knowledge/trading.txt', 'data/knowledge/work.txt', 'data/knowledge/world.txt', 'data/land.json', 'files.json'];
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
