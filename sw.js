// Service worker: makes the app installable, shows alerts when the app is closed,
// and opens the right place when an alert is tapped.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});

// Push alert (Firebase Cloud Messaging "data" message sent by the WS Push Relay)
self.addEventListener('push', e => {
  let p = {};
  try { p = e.data ? e.data.json() : {}; } catch (err) { p = { data: { body: e.data ? e.data.text() : '' } }; }
  const d = p.data || p.notification || p;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (wins.some(c => c.visibilityState === 'visible' && c.focused)) return; // app is on screen already
    return self.registration.showNotification(d.title || 'WS Staff Hub', {
      body: d.body || '',
      icon: 'icons/icon-192.png',
      badge: 'icons/icon-192.png',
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
    for (const c of list) {
      if (c.url.indexOf(self.registration.scope) === 0 && 'navigate' in c && target.indexOf(self.registration.scope) === 0) {
        return c.navigate(target).then(w => (w || c).focus()).catch(() => c.focus());
      }
    }
    return self.clients.openWindow(target);
  }));
});
