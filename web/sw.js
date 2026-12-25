// Keeps the whole app on the phone, so it opens and works with no network.
const VERSION = "__VERSION__", APP = "prasamsa-app-" + VERSION, ENGINES = "prasamsa-engines-__ENGINES__";
const FILES = ["__FILES__"];
const CSP = "__CSP__; frame-ancestors 'none'"; // the same as in index.html; as a header it also covers the workers

self.addEventListener("install", (e) => e.waitUntil((async () => {
  const cache = await caches.open(APP);
  await cache.addAll(FILES.map((f) => new Request(f, { cache: "reload" })));
  await self.skipWaiting();
})()));
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  const old = (await caches.keys()).filter((name) => name.startsWith("prasamsa-") && name !== APP && name !== ENGINES);
  for (const name of old) await caches.delete(name);
  await self.clients.claim();
  // An older version is on the screen: show the new one at once. The page opened moments ago, as only opening it looks for updates.
  if (old.some((name) => name.startsWith("prasamsa-app-"))) for (const page of await self.clients.matchAll({ type: "window" })) page.navigate(page.url).catch(() => {});
})()));

// These headers let the engines use more than one processor core. GitHub Pages cannot send them itself.
function withHeaders(r) {
  const h = new Headers(r.headers);
  h.set("Cross-Origin-Opener-Policy", "same-origin");
  h.set("Cross-Origin-Embedder-Policy", "require-corp");
  h.set("Cross-Origin-Resource-Policy", "same-origin");
  h.set("Content-Security-Policy", CSP);
  h.set("X-Content-Type-Options", "nosniff");
  h.set("X-Frame-Options", "DENY");
  h.set("Referrer-Policy", "no-referrer");
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
}
async function answer(event, path) {
  const engine = path.startsWith("vendor/"), cache = await caches.open(engine ? ENGINES : APP);
  const key = path === "" ? "index.html" : path;
  const saved = await cache.match(key, { ignoreSearch: true });
  if (saved) return withHeaders(saved);
  const fresh = await fetch(event.request);
  if (engine && fresh.status === 200) {
    // Saved while it is handed over, so the page can show progress. Storage full: it still works, but only online.
    event.waitUntil(cache.put(key, fresh.clone()).catch(() => {}));
  }
  return withHeaders(fresh);
}
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url), home = new URL("./", self.location).pathname;
  if (e.request.method !== "GET" || url.origin !== self.location.origin || !url.pathname.startsWith(home)) return;
  e.respondWith(answer(e, url.pathname.slice(home.length)));
});
