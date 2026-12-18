// Service worker: makes the app installable, shows alerts when the app is closed,
// and opens the right place when an alert is tapped.
self.addEventListener('install', () => self.skipWaiting());
const CACHE = 'ws-app-v1';
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())
));
// Offline support: try the network first (so updates show up right away); if there's no signal, or it takes
// more than 4 seconds and a saved copy exists, use the saved copy. Only this site's own files are saved.
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || url.pathname.endsWith('/sw.js')) return;
  const key = new Request(url.origin + url.pathname);          // ignore ?name=…&role=… so one copy serves all
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(key);
    const net = fetch(req, { cache: 'no-cache' }).then(res => { if (res.ok && res.type === 'basic') cache.put(key, res.clone()); return res; });
    if (!hit) return net;
    return Promise.race([net.catch(() => hit), new Promise(r => setTimeout(() => r(hit), 4000))]);
  })());
});

// Push alert (Firebase Cloud Messaging "data" message sent by the WS Push Relay)
self.addEventListener('push', e => {
  let p = {};
  try { p = e.data ? e.data.json() : {}; } catch (err) { p = { data: { body: e.data ? e.data.text() : '' } }; }
  const d = p.data || p.notification || p;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // Clock reminders always show, even with the app on screen: tapping one is how the clock opens.
    if (!String(d.tag || '').startsWith('clock') && wins.some(c => c.visibilityState === 'visible' && c.focused)) {
      // The app is on screen, so no phone alert: hand it to the app, which shows a banner that stays until it is tapped or closed.
      wins.forEach(c => { try { c.postMessage({ type: 'ws-push', title: d.title || '', body: d.body || '', url: d.url || './', tag: d.tag || '' }); } catch (err) { /* ignore */ } });
      return;
    }
    return self.registration.showNotification(d.title || 'Staff Hub', {
      body: d.body || '',
      icon: 'icons/icon-192.png',
      badge: 'icons/badge-96.png',   // small icon: the phone uses only its shape, so it needs a see-through background
      tag: d.tag || 'hub',
      renotify: true,
      vibrate: [200, 100, 200],
      data: { url: d.url || './' }
    });
  })());
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || './';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const target = new URL(url, self.registration.scope).href;
    // Only the app itself: the Home and tool frames also show up here, and sending one of them to the link leaves the screen unchanged.
    for (const c of list.filter(w => w.frameType !== 'nested')) {
      if (c.url.indexOf(self.registration.scope) === 0 && 'navigate' in c && target.indexOf(self.registration.scope) === 0) {
        return c.navigate(target).then(w => (w || c).focus()).catch(() => c.focus());
      }
    }
    return self.clients.openWindow(target);
  }));
});
