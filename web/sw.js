const CACHE = "prasamsa-app-v3";
const ENGINES = "prasamsa-engines-v3";
const ASSETS = [
  "./",
  "./index.html",
  "./style.css",
  "./app.js",
  "./nlu.js",
  "./detector.js",
  "./ears.js",
  "./mouth.js",
  "./hands.js",
  "./offline-brain.js",
  "./speech-worker.js",
  "./mic-worklet.js",
  "./grammar.gbnf",
  "./prompt_start.txt",
  "./prompt_end.txt",
  "./prasamsa.txt",
  "./manifest.webmanifest",
  "./icon.svg",
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(ASSETS.map((f) => new Request(f, { cache: "reload" }))))
      .then(() => self.skipWaiting())
      .catch(() => {})
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    (async () => {
      const old = (await caches.keys()).filter((k) => k.startsWith("prasamsa-") && k !== CACHE && k !== ENGINES);
      await Promise.all(old.map((k) => caches.delete(k)));
      await self.clients.claim();
      if (old.length) {
        for (const page of await self.clients.matchAll({ type: "window" })) {
          page.navigate(page.url).catch(() => {});
        }
      }
    })()
  );
});

function withIsolationHeaders(r) {
  const h = new Headers(r.headers);
  h.set("Cross-Origin-Opener-Policy", "same-origin");
  h.set("Cross-Origin-Embedder-Policy", "require-corp");
  h.set("Cross-Origin-Resource-Policy", "same-origin");
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
}

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  const home = new URL("./", self.location).pathname;
  if (
    e.request.method !== "GET" ||
    url.origin !== self.location.origin ||
    !url.pathname.startsWith(home) ||
    url.pathname.includes("/api/") ||
    url.pathname.endsWith("/ca.cer")
  ) {
    return;
  }

  const rel = url.pathname.slice(home.length) || "index.html";
  const isVendor = rel.startsWith("vendor/");
  const targetCache = isVendor ? ENGINES : CACHE;

  e.respondWith(
    (async () => {
      const cache = await caches.open(targetCache);
      const cached = await cache.match(rel === "" ? "index.html" : rel, { ignoreSearch: true });
      if (cached) return withIsolationHeaders(cached);
      const fresh = await fetch(e.request);
      if (fresh.ok) e.waitUntil(cache.put(rel, fresh.clone()).catch(() => {}));
      return withIsolationHeaders(fresh);
    })()
  );
});
