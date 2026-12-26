/**
 * Ultimate Mahjong — service worker.
 *
 * Network-first for the app shell (so local edits show up immediately) with a
 * cache fallback, which is what makes the game installable and playable
 * offline once it has been opened.
 */

const CACHE = 'ultimate-mahjong-v5';

/** The painted tile faces, one per tile type. */
const FACES = Array.from({ length: 72 }, (_, t) => `./assets/tiles/faces/${t}.png`);

const SHELL = [
  './index.html',
  './css/app.css',
  './js/main.js',
  './js/app.js',
  './js/menu.js',
  './js/table.js',
  './js/winhand.js',
  './js/tileart.js',
  './js/coach.js',
  './js/card.js',
  './js/timer.js',
  './js/ui.js',
  './js/sound.js',
  './js/settings.js',
  './js/net.js',
  './js/persistence.js',
  './manifest.webmanifest',
  './assets/icon.svg',
  '../engine/tiles.js',
  '../engine/hand.js',
  '../engine/melds.js',
  '../engine/game.js',
  '../engine/ai.js',
  '../engine/rng.js',
  '../engine/rulesets/index.js',
  '../engine/rulesets/base.js',
  '../engine/rulesets/common.js',
  '../engine/rulesets/hongkong.js',
  '../engine/rulesets/riichi.js',
  '../engine/rulesets/sanma.js',
  '../engine/rulesets/sichuan.js',
  '../engine/rulesets/american.js',
  '../engine/rulesets/mcr.js',
  '../engine/rulesets/taiwanese.js',
  '../engine/rulesets/singapore.js',
  '../engine/rulesets/classical.js',
  '../engine/rulesets/vietnamese.js',
  '../engine/rulesets/shanghai.js',
  '../engine/rulesets/european.js',
  '../engine/rulesets/wildchinese.js',
  '../engine/rulesets/wildfamily.js',
  '../engine/rulesets/zungjung.js',
  '../engine/rulesets/korean.js',
  '../engine/rulesets/malaysian.js',
  '../engine/rulesets/beijing.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll([...SHELL, ...FACES]).catch(() => { /* partial shell is fine */ }))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.protocol === 'ws:' || url.protocol === 'wss:') return;

  // tile pictures never change within a version: answer from the cache at once
  if (url.pathname.includes('/assets/tiles/') && url.pathname.endsWith('.png')) {
    event.respondWith(caches.match(request).then((hit) => hit ?? fetch(request).then((response) => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
      }
      return response;
    })));
    return;
  }

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.ok && url.origin === self.location.origin) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return response;
      })
      .catch(() => caches.match(request).then((hit) => hit ?? caches.match('./index.html'))),
  );
});
