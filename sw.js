// Network first, so a new commit shows up right away; cache is only the offline fallback.
const CACHE = 'jarvis-v16';
const FILES = ['./', 'index.html', 'css/styles.css', 'manifest.webmanifest', 'icons/icon-192.png',
  ...['sora-latin-wght-normal', 'michroma-latin-400-normal'].map(n => `assets/fonts/${n}.woff2`),
  ...['king', 'queen', 'rook', 'bishop', 'knight', 'pawn'].map(n => `assets/avatars/${n}.webp`),
  ...['account', 'agent', 'agentBrowser', 'ai', 'alerts', 'app', 'appbridge', 'apps', 'asks', 'auth', 'autosetup', 'bible', 'bizkit', 'boot', 'brain', 'bridges/foodie', 'bridges/pilot', 'browse', 'browserView', 'builder', 'builtinAI', 'calendarView', 'cards', 'chessView', 'chessgame', 'connectors', 'connectors2', 'core', 'core-art', 'deck', 'deep', 'directory', 'downloads', 'feeds', 'folders', 'freight', 'freightapp', 'freightcmd', 'freightlang', 'freightsignal', 'freighttext', 'google', 'phonetic', 'places', 'speechlearn', 'states', 'studio', 'guide', 'hands', 'icons', 'ideas', 'intents', 'jobs', 'knowledge', 'lang', 'learn', 'ledger', 'library', 'listen', 'llm-worker', 'local-llm', 'mcp', 'media', 'mind', 'missions', 'nlu', 'orb', 'pages', 'power', 'pro', 'reason', 'remote', 'remoteView', 'research', 'screen', 'screens', 'skills', 'skills2', 'sitebook', 'sources', 'store', 'suggest', 'theme', 'timer-worker', 'timers', 'think', 'tools', 'understand', 'util', 'ventures', 'views', 'voice', 'voices', 'webapps', 'webdriver', 'webgraph', 'widget', 'worldmap'].map(n => `js/${n}.js`),
  'css/more.css', 'css/boot.css', 'icons/favicon.png', 'icons/apple-touch-icon.png', 'data/land.json', 'files.json',
  'data/links.json', 'config.json', 'data/agent/playbooks.txt',
  ...['business', 'business2', 'business3', 'civics', 'car', 'car2', 'cooking', 'cooking2', 'culture', 'culture2', 'everyday2', 'everyday3', 'food3', 'freight', 'freight2', 'freightsignal', 'health', 'health2', 'health3', 'home', 'home2', 'jarvis', 'judgment', 'life', 'life2', 'money', 'money2', 'money3', 'reasoning', 'reasoning2', 'science', 'science2', 'spain', 'tech', 'tech2', 'tech3', 'trading', 'trading2', 'trading3', 'work', 'work2', 'work3', 'world', 'world2', 'world3'].map(n => `data/knowledge/${n}.txt`)];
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
