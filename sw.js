// Offline support: everything the reader needs is cached on first visit.
const CACHE = "hafiz13-v32";
// The listening engine's WebAssembly runtime, loaded from engine/ the first time someone listens.
// Its files never change at a given address, so they are kept across app updates.
const RUNTIME = "tilawa-runtime";
const ENGINE = new URL("engine/", self.registration.scope).href;
// Until v31 the same runtime files came from tilawa.dev: a copy kept from there saves downloading them again.
const OLD_ENGINE = "https://tilawa.dev/v3/";
const ASSETS = [
  "./", "index.html", "app.css", "app.js", "mushaf.json", "manifest.webmanifest",
  "fonts/indopak.woff2", "fonts/surah-names.woff",
  "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      // Only this app's own older caches go. The listening model (kept by the engine) and its runtime stay.
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("hafiz13-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function fetchAndStore(req) {
  // "no-cache" asks GitHub whether the file changed instead of trusting the browser's
  // 10-minute HTTP cache, so a fix shows up on the very next open.
  return fetch(req, { cache: "no-cache" }).then((res) => {
    if (res.ok && new URL(req.url).origin === location.origin) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy));
    }
    return res;
  });
}

// The app's own code (page, script, styles) is fetched fresh when online so fixes
// arrive on the next open; everything else (mushaf data, fonts, icons) is cache-first.
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  const url = new URL(e.request.url), path = url.pathname;
  if (url.hostname === "web.quranlab.ai" && path.endsWith("/loader.js")) {
    // Quran Lab's loader keeps itself current: fetch it fresh, and keep a copy so the page still starts offline.
    e.respondWith(caches.open(RUNTIME).then((c) => fetch(e.request).then((res) => {
      if (res.ok) c.put(e.request.url, res.clone());
      return res;
    }).catch(() => c.match(e.request.url).then((hit) => hit || Response.error()))));
    return;
  }
  if (url.origin !== location.origin) return;   // other sites are left to the browser
  if (url.href.startsWith(ENGINE)) {
    // The engine keeps its own models and reference; only its runtime is kept here, so listening works offline.
    if (!path.includes("/runtime/")) return;
    const old = OLD_ENGINE + url.href.slice(ENGINE.length);
    e.respondWith(caches.open(RUNTIME).then((c) => c.match(url.href)
      .then((hit) => hit || c.match(old))
      .then((hit) => hit || fetch(e.request).then((res) => {
        if (res.ok) c.put(url.href, res.clone());
        return res;
      }))));
    return;
  }
  const isShell = e.request.mode === "navigate" || /\.(js|css|html|webmanifest)$/.test(path) || path.endsWith("/");
  e.respondWith(
    isShell
      ? fetchAndStore(e.request).catch(() => caches.match(e.request, { ignoreSearch: true }))
      : caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetchAndStore(e.request))
  );
});
