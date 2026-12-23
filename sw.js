/* English Hub service worker — offline app shell.
   Bump CACHE_VERSION whenever app files change to force a refresh. */
const CACHE_VERSION = "hub-v56";
const APP_SHELL = [
  "./",
  "index.html",
  "manifest.webmanifest",
  "icon.svg",
  "dictation/index.html",
  "dictation/style.css?v=11",
  "dictation/app.js?v=17",
  "dictation/data.js?v=5",
  "vocab-quiz/index.html",
  "vocab-quiz/style.css?v=8",
  "vocab-quiz/app.js?v=10",
  "vocab-quiz/data.js?v=3",
  "pattern-reflex/index.html",
  "pattern-reflex/app.js?v=19",
  "pattern-reflex/data.js?v=15",
  "count-measure/index.html",
  "count-measure/style.css?v=1",
  "count-measure/app.js?v=2",
  "count-measure/data.js?v=2",
  "context-bot/index.html",
  "context-bot/style.css?v=8",
  "context-bot/app.js?v=15",
  "context-bot/data.js?v=3",
  "listen-pdf/index.html",
  "listen-pdf/style.css?v=3",
  "listen-pdf/app.js?v=3",
  "listen-pdf/data.js?v=2",
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE_VERSION)
      .then((c) => Promise.allSettled(APP_SHELL.map((u) => c.add(new Request(u, { cache: "reload" })))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;   // fonts etc: network only
  // Audio clips: let the browser's HTTP cache handle range requests. Caching
  // partial (206) responses in the app cache would fail and slow playback.
  if (url.pathname.endsWith(".mp3") || req.headers.has("range")) return;

  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_VERSION).then((c) => c.put(req, copy));
        }
        return res;
      }).catch(() => caches.match(req).then((hit) => hit || caches.match("./index.html")))
    );
    return;
  }

  e.respondWith(
    caches.match(req).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_VERSION).then((c) => c.put(req, copy));
        }
        return res;
      }).catch(() => {
        /* offline fallback ONLY for page navigations — never feed HTML to CSS/JS requests */
        if (req.mode === "navigate") return caches.match("./index.html");
        return new Response("", { status: 504, statusText: "Offline" });
      });
    })
  );
});
