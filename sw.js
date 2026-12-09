/* Football Dex : service worker.
   Permet d'ouvrir l'app, d'afficher les logos et la carte sans connexion.
   À placer dans le même dossier que le fichier HTML du site, avec exactement ce nom : sw.js */
const PAGES = 'fd-pages', STATIC = 'fd-static', TILES = 'fd-tiles', MAX_TILES = 5000;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

// La page : toujours la version en ligne si possible, sinon la dernière version enregistrée
async function page(req) {
  const c = await caches.open(PAGES);
  const cached = (await c.match(req, { ignoreSearch: true })) || (await c.match(req.url.split('?')[0]));
  const net = fetch(req).then(res => { if (res && res.ok) c.put(req, res.clone()); return res; });
  if (!cached) return net.catch(() => Response.error());
  try { return await Promise.race([net, new Promise((_, no) => setTimeout(no, 5000))]); } catch (e) { return cached; }
}

// Tuiles de carte, logos, bibliothèques, polices : on garde ce qui a déjà été chargé
async function cacheFirst(req, name, max) {
  const c = await caches.open(name);
  const hit = await c.match(req, { ignoreVary: true });
  if (hit) return hit;
  let res;
  try { res = await fetch(req.mode === 'no-cors' ? new Request(req.url, { mode: 'cors', credentials: 'omit' }) : req); }
  catch (e) { try { res = await fetch(req); } catch (e2) { return Response.error(); } }
  if (res && (res.ok || res.type === 'opaque')) {
    c.put(req, res.clone());
    if (max && Math.random() < 0.02) c.keys().then(ks => { if (ks.length > max) ks.slice(0, ks.length - max).forEach(k => c.delete(k)); });
  }
  return res;
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (req.mode === 'navigate') { e.respondWith(page(req)); return; }
  if (u.hostname === 'server.arcgisonline.com') { e.respondWith(cacheFirst(req, TILES, MAX_TILES)); return; }
  if (/(^|\.)(upload\.wikimedia\.org|cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|fonts\.googleapis\.com|fonts\.gstatic\.com)$/.test(u.hostname)) e.respondWith(cacheFirst(req, STATIC, 0));
});

// Téléchargement groupé demandé par le bouton « Hors connexion » de l'app
self.addEventListener('message', e => {
  const m = e.data || {};
  if (m.type !== 'precache') return;
  const src = e.source;
  e.waitUntil((async () => {
    const urls = [...new Set(m.urls || [])];
    const c = await caches.open(STATIC);
    let done = 0, failed = 0, i = 0;
    const say = fin => { if (src) src.postMessage({ type: 'precache', done, failed, total: urls.length, finished: !!fin }); };
    const worker = async () => {
      while (i < urls.length) {
        const url = urls[i++];
        try {
          if (!(await c.match(url, { ignoreVary: true }))) {
            let r;
            try { r = await fetch(url, { mode: 'cors', credentials: 'omit' }); } catch (x) { r = await fetch(url, { mode: 'no-cors' }); }
            if (r && (r.ok || r.type === 'opaque')) await c.put(url, r); else failed++;
          }
        } catch (x) { failed++; }
        done++;
        if (done % 10 === 0) say();
      }
    };
    await Promise.all([worker(), worker(), worker(), worker(), worker()]);
    say(true);
  })());
});
