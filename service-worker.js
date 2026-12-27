// Static app files only. Never cache reports, contacts, map requests or screenshots.
// For each release, change the cache version and match the script URLs in index.html.
const CACHE_PREFIX = "turnout-sheet-v5-shell-";
const CACHE_NAME = CACHE_PREFIX + "6.5.2";
const base = self.registration.scope;
const url = path => new URL(path, base).href;
const home = url("./");
const index = url("./index.html");
const required = [
  "./index.html",
  "./styles.css?v=6520",
  "./core.js?v=6520",
  "./media.js?v=6520",
  "./vehicles.js?v=6500",
  "./app.js?v=6520",
  "./setup.js",
  "./members.js",
  "./stations.js",
  "./appliances.js",
  "./event.js?v=6520",
  "./distance.js?v=6360",
  "./responders.js?v=6520",
  "./send.js?v=6520",
  "./install.js?v=6500",
  "./manifest.json?v=6500",
  "./icon-192.png?v=6500",
  "./icon-512.png?v=6500"
].map(url);
// The screenshot reader may still need its internet-hosted reading engine.
const optional = [
  "./pager.js?v=6520",
  "./pager-parse.js?v=6500",
  "./pager-score.js?v=6500",
  "./ocr-image.js",
  "./ocr-read.js?v=6520"
].map(url);
const assets = new Set([...required, ...optional]);

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const request = address => new Request(address, {cache: "reload", credentials: "same-origin"});
    // A complete set of required files is needed before activating this release.
    await cache.addAll(required.map(request));
    await Promise.allSettled(optional.map(address => cache.add(request(address))));
    // Allow the browser to activate normally. Do not interrupt open turnout drafts.
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME) {
        await caches.delete(name);
      }
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const address = new URL(request.url);
  if (address.origin !== new URL(base).origin) return;
  const isHome = request.mode === "navigate" &&
    (address.pathname === new URL(home).pathname ||
     address.pathname === new URL(index).pathname);
  // Only the home page and explicit static assets are handled by this worker.
  if (!isHome && !assets.has(request.url)) return;
  event.respondWith((async () => {
    try {
      // Revalidate online so newly deployed scripts/pages are not hidden by our cache.
      return await fetch(request, {cache: "no-cache"});
    } catch {
      const cache = await caches.open(CACHE_NAME);
      const saved = await cache.match(isHome ? index : request.url);
      if (saved) return saved;
      return new Response("Not available offline. Open Turnout Sheet online first.", {
        status: 503,
        headers: {"Content-Type": "text/plain; charset=utf-8"}
      });
    }
  })());
});
