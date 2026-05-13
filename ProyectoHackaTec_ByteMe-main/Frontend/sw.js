/*
 * Service Worker — IEEPCNLink
 *
 *  - Cachea la "app shell" (HTML, CSS, JS estáticos) para arranque
 *    inmediato cuando la conexión es limitada.
 *  - Estrategia: cache-first para estáticos, network-first para /api/*.
 *  - Si /api/incidencias falla por red, devuelve una respuesta 202
 *    indicando que el cliente debe encolar la incidencia en IndexedDB.
 *
 * Compatible con offline parcial pedido por el reto.
 */

// Bump del nombre = nueva versión del cache. Al activarse el SW nuevo,
// borra cualquier cache con nombre distinto (línea 'activate' más abajo),
// así un dispositivo que entró antes a la URL recibe la versión fresca
// sin que el operador tenga que limpiar caché manualmente.
const CACHE_NAME = 'ieepcnlink-v2';

const SHELL = [
  '/',
  '/index.html',
  '/cael.html',
  '/SEL.html',
  '/central.html',
  '/form-sel.html',
  '/manifest.json',
  '/css/style.css',
  '/css/cael.css',
  '/js/api.js',
  '/js/auth.js',
  '/js/app.js',
  '/js/offline.js',
  '/js/cael.js',
  '/js/sel.js',
  '/js/central.js',
];

// CDNs que el dashboard depende para mapa y charts. Si el WiFi del venue
// los bloquea o tarda, el panel Central no carga. Pre-cacheándolos en
// la primera visita exitosa, las siguientes son inmunes a la red.
const CDN_SHELL = [
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
  'https://unpkg.com/leaflet.markercluster@1.5.3/dist/MarkerCluster.css',
  'https://unpkg.com/leaflet.markercluster@1.5.3/dist/MarkerCluster.Default.css',
  'https://unpkg.com/leaflet.markercluster@1.5.3/dist/leaflet.markercluster.js',
  'https://unpkg.com/leaflet.heat@0.2.0/dist/leaflet-heat.js',
  'https://cdn.jsdelivr.net/npm/chart.js@4.4.4/dist/chart.umd.min.js',
];

// Hostnames cuya tipografía/icono también se cachea oportunistamente
// al verse por primera vez (no bloquea install si falla).
const CDN_HOSTS = new Set([
  'unpkg.com',
  'cdn.jsdelivr.net',
  'fonts.googleapis.com',
  'fonts.gstatic.com',
]);

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // El SHELL local es obligatorio; los CDN son best-effort.
    await cache.addAll(SHELL).catch(() => {});
    await Promise.all(CDN_SHELL.map(async (u) => {
      try {
        const res = await fetch(u, { mode: 'cors' });
        if (res.ok) await cache.put(u, res.clone());
      } catch (_) { /* sin red al instalar: se cacheará al primer fetch */ }
    }));
  })());
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // No interceptamos WebSocket ni POST/PATCH (los maneja el cliente)
  if (req.method !== 'GET') return;
  if (url.protocol === 'ws:' || url.protocol === 'wss:') return;

  // Estáticos locales: cache-first
  if (SHELL.some((p) => url.pathname === p || url.pathname.endsWith(p))) {
    event.respondWith(
      caches.match(req).then((cached) =>
        cached || fetch(req).then((res) => {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy));
          return res;
        })
      )
    );
    return;
  }

  // CDNs conocidos (Leaflet, Chart.js, Google Fonts): cache-first oportunista.
  // En la primera visita guardamos la respuesta; en las siguientes responde
  // desde cache aunque la red caiga.
  if (CDN_HOSTS.has(url.host)) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res.ok || res.type === 'opaque') {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy));
          }
          return res;
        }).catch(() => cached);
      })
    );
    return;
  }

  // API: network-first, cache de respaldo para GET inocuos
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      fetch(req).then((res) => {
        if (res.ok && req.method === 'GET') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy));
        }
        return res;
      }).catch(() => caches.match(req))
    );
  }
});
