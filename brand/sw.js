// Offline support for the static site. Same-origin pages and assets are
// cached as they load; offline, a page navigation falls back to the cached
// shell. Nothing is sent anywhere.
const CACHE = "local-tools-v1";
const SHELL = "./index.html";
const PREFIX = "local-tools-";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(["./", "./manifest.webmanifest", "./icon-192.png", "./icon-512.png"]))
      // Precache the hashed assets too: on the first visit they are fetched
      // before this worker controls the page, so fetch-time caching misses them.
      .then(async () => {
        const shell = await (await fetch("./index.html")).text();
        const assets = [...shell.matchAll(/(?:src|href)="([^"]*\/assets\/[^"]+)"/g)].map((match) => match[1]);
        if (assets.length === 0) return;
        const cache = await caches.open(CACHE);
        await cache.addAll(assets);
      })
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      // Only this app's old caches; another app on the same origin keeps its own.
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith(PREFIX) && key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  if (new URL(request.url).origin !== self.location.origin) return;

  const cacheCopy = (response, key) => {
    const copy = response.clone();
    return caches.open(CACHE).then((cache) => cache.put(key, copy));
  };

  if (request.mode === "navigate") {
    // Network first so updates arrive; the cached shell answers when offline.
    event.respondWith(
      fetch(request)
        .then((response) => (response.ok ? cacheCopy(response, SHELL) : undefined).then(() => response))
        .catch(() => caches.match(SHELL).then((hit) => hit || caches.match("./"))),
    );
    return;
  }

  // Built assets have hashed names, so a cached copy is always safe to reuse.
  event.respondWith(
    caches.match(request).then(
      (hit) => hit || fetch(request).then((response) => (response.ok ? cacheCopy(response, request) : undefined).then(() => response)),
    ),
  );
});
