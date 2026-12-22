// Shows notifications sent by the "notify" function, even when the app is closed.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let d = {};
  try {
    d = e.data.json();
  } catch {
    /* empty push */
  }
  e.waitUntil(
    (async () => {
      const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const looking = tabs.some((c) => c.visibilityState === 'visible' && c.focused);
      const tag = d.tag || 'us';
      await self.registration.showNotification(d.title || 'Our Little World', {
        body: d.body || 'Something new for you 💞',
        tag,
        renotify: !looking,
        silent: looking,
        icon: 'icon-192.png',
        data: { page: d.page || 'home' },
      });
      // Already looking at the app: the app shows its own little message, so clear this one.
      if (looking) (await self.registration.getNotifications({ tag })).forEach((n) => n.close());
    })()
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const page = String(e.notification.data?.page || 'home').replace(/[^a-z]/g, '');
  e.waitUntil(
    (async () => {
      const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const open = tabs.find((c) => c.url.startsWith(self.registration.scope));
      if (open) {
        await open.focus();
        open.postMessage({ go: page });
      } else await self.clients.openWindow(self.registration.scope + '#' + page);
    })()
  );
});
