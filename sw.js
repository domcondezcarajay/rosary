// Service worker: caches the whole app so it works offline.
// Strategy: serve from cache immediately, refresh the cache in the background
// (stale-while-revalidate). Bump VERSION when you add or rename files below.
const VERSION = 'v2';
const CACHE = `rosary-${VERSION}`;

const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'rosary_prayers.csv',
  'css/app.css',
  'js/app.js', 'js/csv.js', 'js/library.js', 'js/sequence.js', 'js/render.js',
  'js/paginate.js', 'js/storage.js', 'js/sheets.js', 'js/setup.js', 'js/player.js',
  'js/model.js', 'js/presets.js', 'js/editor.js',
  'presets/index.json', 'presets/roman_default.json', 'presets/roman_litany.json',
  'presets/spanish.json', 'presets/dominican.json',
  'fonts/Piazzolla.woff2', 'fonts/Piazzolla-Italic.woff2', 'fonts/NotoSans.woff2',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png',
  'icons/apple-touch-icon.png', 'icons/favicon-32.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('rosary-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req, { ignoreSearch: true });
    const refresh = fetch(req).then((res) => { if (res.ok) cache.put(req, res.clone()); return res; }).catch(() => null);
    if (cached) { refresh.catch(() => {}); return cached; }
    const res = await refresh;
    if (res) return res;
    if (req.mode === 'navigate') return (await cache.match('index.html')) ?? Response.error();
    return Response.error();
  })());
});
