/* Football Dex — service worker (mode hors connexion)
   À placer dans le même dossier que la page, avec le nom exact : sw.js */
const APP_CACHE = 'fd-app-v2';      // la page : se met à jour toute seule dès qu'il y a du réseau
const MEDIA_CACHE = 'fd-media';     // logos, cartes, scripts : jamais effacé lors d'une mise à jour
const MEDIA_HOSTS = ['server.arcgisonline.com', 'upload.wikimedia.org', 'cdnjs.cloudflare.com', 'cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(APP_CACHE).then(c => c.add(new Request('./', { cache: 'reload' }))).catch(() => {}));
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('fd-app-') && k !== APP_CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

// La page : réseau d'abord (nouvelle version si connecté), sinon la copie gardée
async function pageFirst(req) {
  const cache = await caches.open(APP_CACHE);
  const net = fetch(req).then(res => { if (res && res.ok) cache.put(req, res.clone()); return res; });
  net.catch(() => {});
  try {
    return await Promise.race([net, new Promise((_, rej) => setTimeout(rej, 4000))]);
  } catch (err) {
    return (await cache.match(req, { ignoreSearch: true })) || (await cache.match('./')) || net.catch(() => Response.error());
  }
}

// Fichiers du site (icônes…) : copie gardée tout de suite, mise à jour en arrière-plan
async function sameOrigin(req, name) {
  const cache = await caches.open(name);
  const hit = await cache.match(req);
  const net = fetch(req).then(res => { if (res && res.ok) cache.put(req, res.clone()); return res; }).catch(() => null);
  return hit || (await net) || Response.error();
}

// Logos, tuiles de carte, scripts : copie gardée d'abord, sinon réseau puis on la garde
async function mediaFirst(req) {
  const cache = await caches.open(MEDIA_CACHE);
  const hit = await cache.match(req, { ignoreVary: true });
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res && (res.ok || res.type === 'opaque')) {
      cache.put(req, res.clone()).catch(() => {});
      if (Math.random() < 0.02) trim(cache);
    }
    return res;
  } catch (err) { return Response.error(); }
}

// Évite que le cache grossisse sans fin si on se balade longtemps sur la carte
async function trim(cache) {
  const keys = await cache.keys();
  if (keys.length > 9000) for (const k of keys.slice(0, 1000)) await cache.delete(k);
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    if (req.mode === 'navigate' || req.destination === 'document') return e.respondWith(pageFirst(req));
    return e.respondWith(sameOrigin(req, APP_CACHE));
  }
  if (url.hostname === 'fonts.googleapis.com') return e.respondWith(sameOrigin(req, MEDIA_CACHE));
  if (MEDIA_HOSTS.includes(url.hostname)) return e.respondWith(mediaFirst(req));
});

// Téléchargement demandé par la page : lot d'adresses, 6 à la fois, avec la progression
self.addEventListener('message', e => {
  const m = e.data || {};
  if (m.type === 'precache' && Array.isArray(m.urls)) e.waitUntil(precache(m.urls));
});

async function precache(urls) {
  const cache = await caches.open(MEDIA_CACHE);
  const total = urls.length;
  let done = 0, failed = 0, next = 0, last = 0;
  const say = async fin => {
    for (const c of await self.clients.matchAll()) c.postMessage({ type: 'precache', done, total, failed, finished: !!fin });
  };
  const one = async u => {
    try {
      if (await cache.match(u, { ignoreVary: true })) return;      // déjà enregistré
      let res;
      try { res = await fetch(u, { mode: 'cors' }); } catch (err) { res = await fetch(u, { mode: 'no-cors' }); }
      if (res && (res.ok || res.type === 'opaque')) await cache.put(u, res); else failed++;
    } catch (err) { failed++; }
  };
  const worker = async () => {
    while (next < total) {
      const u = urls[next++];
      await one(u);
      done++;
      if (Date.now() - last > 400) { last = Date.now(); say(false); }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  await say(true);
}
