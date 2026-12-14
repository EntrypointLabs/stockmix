/*
 * Stockmix service worker. Makes the app installable and quick to relaunch, and never shows stale money:
 * - Built app files (/_next/static) never change once deployed, so they are kept after the first load.
 * - Icons, brand images and fonts are served from the cache and refreshed in the background.
 * - Pages always come from the network; with no connection, a small offline screen shows instead.
 * - API calls (balances, orders, prices) are never cached.
 */
const VERSION = "stockmix-v1";
const STATIC = `${VERSION}-static`;
const ASSETS = `${VERSION}-assets`;
const OFFLINE = "/offline";
const PRECACHE = [OFFLINE, "/pwa/icon-192.png", "/pwa/icon-512.png", "/icon.svg"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(ASSETS).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => !key.startsWith(VERSION)).map((key) => caches.delete(key)));
    if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith((async () => {
      try {
        return (await event.preloadResponse) || (await fetch(request));
      } catch {
        return (await caches.match(OFFLINE)) || Response.error();
      }
    })());
    return;
  }

  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(caches.open(STATIC).then(async (cache) => {
      const hit = await cache.match(request);
      if (hit) return hit;
      const response = await fetch(request);
      if (response.ok) cache.put(request, response.clone());
      return response;
    }));
    return;
  }

  if (/^\/(pwa|brand)\/|\.(png|svg|ico|webp|woff2)$/.test(url.pathname)) {
    event.respondWith(caches.open(ASSETS).then(async (cache) => {
      const hit = await cache.match(request);
      const fresh = fetch(request).then((response) => {
        if (response.ok) cache.put(request, response.clone());
        return response;
      }).catch(() => hit);
      return hit || fresh;
    }));
  }
});
