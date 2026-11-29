// Service-Worker: macht die App installierbar und offline startfähig.
//
// - App-Dateien (HTML/CSS/JS): zuerst Netzwerk (immer aktuell), offline aus dem Cache
// - Straßendaten (data/*.json): sofort aus dem Cache, im Hintergrund aktualisieren
// - Bibliotheken von CDNs (fest versioniert): aus dem Cache
// - Karten-Kacheln von OpenFreeMap: aus dem Cache, bis TILE_LIMIT Einträge (ältere fliegen raus)
//
// Offline funktioniert die Karte nur in Gebieten, die schon einmal angezeigt wurden.
// Ohne Kartenstil zeichnet die App als Notlösung das Straßennetz aus den eigenen Daten.
//
// Bei Änderungen an der Cache-Struktur VERSION erhöhen.

const VERSION = 'v2';
const SHELL_CACHE = `wts-shell-${VERSION}`;
const TILE_CACHE = 'wts-tiles';
const TILE_LIMIT = 1500;

const SHELL = [
  './',
  'index.html',
  'style.css',
  'app.js',
  'manifest.webmanifest',
  'data/streets.json',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
];

// Nice-to-have: bei Fehlschlag (z. B. CDN nicht erreichbar) bricht die Installation nicht ab
const OPTIONAL = [
  'data/crossings.json',
  'data/origins.json',
  'data/origin_texts.json',
  'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css',
  'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js',
  'https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css',
  'https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js',
  'https://unpkg.com/@maplibre/maplibre-gl-leaflet@0.1.2/leaflet-maplibre-gl.js',
];

const CDN_HOSTS = new Set(['cdnjs.cloudflare.com', 'unpkg.com']);

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await cache.addAll(SHELL);
    await Promise.all(OPTIONAL.map((url) => cache.add(url).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(
      names
        .filter((n) => n.startsWith('wts-shell-') && n !== SHELL_CACHE)
        .map((n) => caches.delete(n)),
    );
    await self.clients.claim();
  })());
});

async function networkFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    // no-cache: beim Server nachfragen, statt eine veraltete HTTP-Cache-Kopie zu nehmen
    const res = await fetch(req, { cache: 'no-cache' });
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    if (req.mode === 'navigate') {
      const shell = await cache.match('index.html');
      if (shell) return shell;
    }
    throw err;
  }
}

async function staleWhileRevalidate(req, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  const refresh = fetch(req, { cache: 'no-cache' })
    .then((res) => {
      if (res.ok) cache.put(req, res.clone());
      return res;
    })
    .catch(() => null);
  if (hit) return hit;
  return (await refresh) || Response.error();
}

async function cacheFirst(req, cacheName, limit) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) {
    await cache.put(req, res.clone());
    if (limit) trim(cache, limit);
  }
  return res;
}

// Älteste Einträge zuerst entfernen (keys() liefert in Einfüge-Reihenfolge)
async function trim(cache, limit) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - limit; i++) await cache.delete(keys[i]);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.origin === self.location.origin) {
    if (url.pathname.includes('/data/')) {
      event.respondWith(staleWhileRevalidate(req, SHELL_CACHE));
    } else if (url.pathname.includes('/icons/')) {
      event.respondWith(cacheFirst(req, SHELL_CACHE));
    } else {
      event.respondWith(networkFirst(req, SHELL_CACHE));
    }
    return;
  }

  if (CDN_HOSTS.has(url.hostname)) {
    event.respondWith(cacheFirst(req, SHELL_CACHE));
    return;
  }

  if (url.hostname === 'tiles.openfreemap.org') {
    if (url.pathname.startsWith('/styles/')) event.respondWith(networkFirst(req, TILE_CACHE));
    else event.respondWith(cacheFirst(req, TILE_CACHE, TILE_LIMIT));
  }
});
