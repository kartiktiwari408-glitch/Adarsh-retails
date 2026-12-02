const CACHE_NAME = "adarsh-retails-v2";

// Ek file na mile to bhi service worker install ho jaaye (pehle icons na milne par poora install fail ho jata tha)
const APP_FILES = [
  "/",
  "/offline.html",
  "/manifest.json",
  "/icons/icon-192.png",
  "/icons/icon-512.png"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => Promise.all(APP_FILES.map(file => cache.add(file).catch(() => null))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys.filter(key => key !== CACHE_NAME)
          .map(key => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;

  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Supabase, CDN etc. (doosre domain) ko touch nahi karte
  if (url.origin !== self.location.origin) return;

  // Admin panel ko kabhi cache se nahi dikhate
  if (url.pathname.endsWith("/admin.html")) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then(response => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME)
              .then(cache => cache.put(request, copy));
          }
          return response;
        })
        .catch(async () => {
          return await caches.match(request)
            || await caches.match("/")
            || await caches.match("/offline.html");
        })
    );
  }
});
