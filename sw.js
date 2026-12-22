const key = "pulse-app-300",
  assets = [
    "./",
    "index.html",
    "pulse.svg",
    "pulse192.png",
    "pulse512.png",
    "pulse.webmanifest",
    "manrope-latin-wght-normal.woff2",
    "manrope-cyrillic-wght-normal.woff2",
    ...[
      "vendor.js",
      "demo.js",
      "audio.js",
      "app.js",
      "providers.js",
      "search.js",
      "style.css",
    ].map((p) => p + "?v=300"),
  ];
self.oninstall = (e) =>
  e.waitUntil(
    caches
      .open(key)
      .then((c) => c.addAll(assets))
      .then(() => self.skipWaiting()),
  );
self.onactivate = (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("pulse-app-") && k !== key)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
self.onfetch = (e) => {
  if (
    !e.request.url.startsWith(self.registration.scope) ||
    e.request.method !== "GET"
  )
    return;
  e.respondWith(
    caches.open(key).then(async (c) => {
      const hit = await c.match(e.request);
      if (e.request.mode === "navigate")
        try {
          return await fetch(e.request);
        } catch {
          return hit || (await c.match("./"));
        }
      return hit || fetch(e.request);
    }),
  );
};
