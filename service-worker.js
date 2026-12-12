// My Khata service worker: works offline after the first visit. Supabase API calls are never cached.
const CACHE = "khata-v45";
const LIB = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js";
const FILES = [
  "./", "./index.html", "./store/", "./store/index.html", "./admin/", "./admin/index.html",
  "./style.css", "./config.js", "./cloud.js", "./shop.js", "./customer.js", "./admin.js", "./orders.js", "./map.js", "./map.html", "./manifest.json", "./icon.svg",
  "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap"
];
const FONT = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => Promise.all(FILES.concat([LIB]).map(f => c.add(f).catch(() => {}))))
    .then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(k => Promise.all(k.filter(x => x !== CACHE).map(x => caches.delete(x))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== "GET") return;
  const ours = u.origin === location.origin;
  if (!ours && r.url !== LIB && !FONT.test(r.url)) return;   // Supabase API and other sites: never cached
  // saved copy first (opens instantly, offline too), then refresh the copy in the background
  const net = fetch(r).then(res => {
    if (res.ok || res.type === "opaque") { const copy = res.clone(); caches.open(CACHE).then(c => c.put(r, copy)); }
    return res;
  });
  e.waitUntil(net.catch(() => {}));
  e.respondWith(caches.match(r, { ignoreSearch: ours }).then(m => m || net.catch(() =>
    (r.mode === "navigate" ? caches.match(u.pathname.includes("/store/") ? "./store/index.html" : u.pathname.includes("/admin/") ? "./admin/index.html" : "./index.html") : Response.error()))));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true })
    .then(l => l.length ? l[0].focus() : clients.openWindow("./")));
});
