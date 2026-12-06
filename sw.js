// Service worker: lets the app open fast and work on patchy internet.
// Strategy: network first (so updates show up), fall back to the cached copy
// if the network is slow (>3 s) or offline. Score saving (Google Apps Script)
// is never cached.
const CACHE = "ailms-v7";
const SHELL = [
  "./", "index.html", "teacher.html", "css/style.css",
  "js/config.js", "js/api.js", "js/app.js", "js/teacher.js",
  "data/bank.js", "data/unit1.js", "data/unit2.js", "data/unit3.js", "data/unit5.js", "data/unit6.js", "data/advanced1.js", "data/advanced2.js", "data/advanced3.js",
  "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  const isFont = url.host === "fonts.googleapis.com" || url.host === "fonts.gstatic.com";
  if (!sameOrigin && !isFont) return; // e.g. Apps Script API: always live

  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req, { ignoreSearch: sameOrigin });
    if (isFont && cached) return cached; // fonts never change
    // "no-cache" = always ask the server if the file changed (cheap 304 if not),
    // so updated questions/code reach students on their next visit.
    const network = fetch(req, sameOrigin ? { cache: "no-cache" } : undefined).then((res) => {
      if (res && (res.ok || res.type === "opaque")) cache.put(req, res.clone());
      return res;
    });
    if (!cached) return network;
    const timeout = new Promise((resolve) => setTimeout(() => resolve(cached), 3000));
    return Promise.race([network.catch(() => cached), timeout]);
  })());
});

// ---------- reminder notifications (sent by Apps Script through Firebase) ----------
self.addEventListener("push", (e) => {
  let d = {};
  try { const j = e.data ? e.data.json() : {}; d = j.data || j.notification || j; } catch (err) {}
  const title = d.title || "AI Daily Practice";
  e.waitUntil(self.registration.showNotification(title, {
    body: d.body || "Today's test is waiting for you!",
    icon: "icons/icon-192.png", badge: "icons/icon-192.png",
    tag: d.tag || "ailms", renotify: true,
    data: { url: d.url || "./" },
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "./", self.location.href).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    for (const c of list) if (c.url.startsWith(self.registration.scope) && "focus" in c) { c.navigate(url).catch(() => {}); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
