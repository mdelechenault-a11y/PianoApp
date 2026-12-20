// Service worker : l'appli fonctionne hors connexion une fois ouverte.
// Changer VERSION à chaque mise à jour pour renouveler le cache.
const VERSION = 'pianissimo-v18';
const SAMPLES = 'pianissimo-samples-v1';
const AUDIO = 'pianissimo-piano-v1'; // échantillons du piano : gardés d'une version à l'autre
const SHELL = [
  './', './index.html', './manifest.webmanifest', './css/style.css',
  './icons/icon-192.png', './icons/icon-512.png', './icons/icon.svg',
  './js/app.js', './js/chords.js', './js/fingering.js', './js/hands.js', './js/hands3d.js', './js/coach.js', './js/input.js', './js/learn-view.js', './js/leds.js', './js/library-view.js', './js/library.js', './js/lessons-extra.js', './js/lessons.js', './js/midi-file.js', './js/musicxml.js', './js/play-view.js', './js/player.js', './js/render.js', './js/score.js', './js/settings.js', './js/songs.js', './js/sound.js', './js/stats.js', './js/system.js', './js/theory.js',
  './vendor/osmd/opensheetmusicdisplay.min.js',
  './vendor/three/three-hands.min.js',
  './vendor/hands/left.glb',
  './vendor/hands/right.glb',
];

self.addEventListener('install', (e) => {
  // cache: 'reload' : on ignore la copie gardée par le navigateur, pour avoir vraiment la nouvelle version.
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== SAMPLES && k !== AUDIO).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Échantillons de piano : cache d'abord (ils ne changent jamais).
  if (url.hostname === 'tonejs.github.io') {
    e.respondWith(caches.open(SAMPLES).then(async (c) => {
      const hit = await c.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) await c.put(req, res.clone());
      return res;
    }));
    return;
  }
  if (url.origin !== self.location.origin) return;
  // Échantillons du piano et morceaux du catalogue : ils ne changent pas, cache d'abord.
  if (/\/audio\/piano\/|\/catalog\/mutopia\//.test(url.pathname)) {
    e.respondWith(caches.open(AUDIO).then(async (c) => {
      const hit = await c.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) await c.put(req, res.clone());
      return res;
    }));
    return;
  }
  // Fichiers de l'appli : réseau d'abord (pour avoir les mises à jour), cache si hors ligne.
  // cache: 'no-cache' : le navigateur vérifie auprès du serveur au lieu de resservir une copie
  // de moins de 10 minutes (GitHub Pages), sinon une mise à jour pouvait rester invisible.
  e.respondWith(
    fetch(url.href, { cache: 'no-cache', credentials: 'same-origin' }).then((res) => {
      if (res.ok) {
        const copy = res.clone();
        caches.open(VERSION).then((c) => c.put(req, copy));
      }
      return res;
    }).catch(() => caches.match(req).then((r) => r || caches.match('./index.html')))
  );
});
