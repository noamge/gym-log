const CACHE = "gym-log-v1.4.3";
const SHELL = ["./","index.html","app.css","app.js","data.js","manifest.webmanifest","icons/icon-192.png","icons/icon-512.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, {cache:"reload"})))).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  if (url.hostname.endsWith("google.com") || url.hostname.endsWith("googleusercontent.com")) return; // sync goes to network
  if (url.origin === location.origin) {
    // network first for the app files so updates arrive; fall back to cache offline
    e.respondWith(fetch(e.request, {cache:"no-cache"}).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request, {ignoreSearch:true}).then(r => r || caches.match("index.html"))));
    return;
  }
  if (url.hostname.includes("fonts.g")) {
    e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(res => { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return res; })));
  }
});
self.addEventListener("notificationclick", e => {
  const act = e.action;
  if (act) {  // timer buttons: act without opening the app
    e.waitUntil(self.clients.matchAll({type:"window", includeUncontrolled:true}).then(list => { list.forEach(c => c.postMessage({type:"timer", action:act})); if (!list.length) return self.clients.openWindow("./"); }));
    return;
  }
  e.notification.close();
  e.waitUntil(self.clients.matchAll({type:"window", includeUncontrolled:true}).then(list => list.length ? list[0].focus() : self.clients.openWindow("./")));
});
