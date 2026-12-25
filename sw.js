// 1) Keeps the app, fonts and photos on this phone, so opening is instant and nothing downloads twice.
// 2) Shows notifications sent by the "notify" function, even when the app is closed.
const SHELL = 'ow-shell-v1';
const PHOTOS = 'ow-photos-v1';
const MAX_PHOTOS = 700;

self.addEventListener('install', (e) => {
  self.skipWaiting();
});
self.addEventListener('activate', (e) => e.waitUntil(takeOver()));
/** Pages still running a version from before the app could update itself are moved to the new one, once. */
async function takeOver() {
  const c = await caches.open(SHELL);
  const old = await c.match(self.registration.scope);
  await self.clients.claim();
  if (!old) return void freshPage().catch(() => {}); // first time here: just save the app
  if (/<meta name="build"/.test(await old.text())) return;
  const res = await freshPage(true).catch(() => null);
  if (!res) return;
  const tabs = await self.clients.matchAll({ type: 'window' });
  tabs.forEach((t) => t.navigate(t.url).catch(() => {})); // not awaited: pages can't load until this has finished
}

const trim = async (name, max) => {
  const c = await caches.open(name);
  const keys = await c.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - max)).map((k) => c.delete(k)));
};
const keep = async (name, key, res) => {
  try {
    await (await caches.open(name)).put(key, res);
  } catch {
    /* phone storage full: just carry on without */
  }
};

/** Files whose name changes whenever their content does: once saved, never ask again. */
async function saved(name, key, req, max) {
  const hit = await (await caches.open(name)).match(key);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.status === 200) {
    const copy = res.clone();
    keep(name, key, copy).then(() => max && Math.random() < 0.1 && trim(name, max));
  }
  return res;
}

/** Gets the newest page and saves the files it needs, so the next open is instant too. */
async function freshPage(wait) {
  const key = self.registration.scope;
  const res = await fetch(`${key}?now=${Date.now()}`, { cache: 'no-store' });
  if (!res.ok) return res;
  const html = await res.clone().text();
  const files = [...html.matchAll(/(?:src|href)="([^"]*\/assets\/[^"]+)"/g)].map((m) => new URL(m[1], key).href);
  const done = Promise.all(files.map((f) => saved(SHELL, f, f)))
    .then(() => keep(SHELL, key, new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })))
    .then(() => tidy(files))
    .catch(() => {});
  if (wait) await done;
  return res;
}
/** Old versions of the app's own files are no longer needed. */
async function tidy(files) {
  const c = await caches.open(SHELL);
  const old = (await c.keys()).filter((r) => /\/assets\/index-/.test(r.url) && !files.includes(r.url));
  await Promise.all(old.slice(0, -2).map((r) => c.delete(r)));
}

/** The page itself: newest version if the internet is quick, otherwise the saved one straight away. */
async function page() {
  const key = self.registration.scope;
  const net = freshPage();
  const old = await (await caches.open(SHELL)).match(key);
  if (!old) return net;
  net.catch(() => {});
  const slow = new Promise((r) => setTimeout(() => r(old), 1200));
  return Promise.race([net.catch(() => old), slow]);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || req.headers.has('range')) return; // videos stream normally
  const u = new URL(req.url);
  const scope = new URL(self.registration.scope);

  // Photos: the link's secret part changes every day, the photo doesn't. Remember it by its name.
  if (u.pathname.includes('/storage/v1/object/sign/media/') && /\.(jpe?g|png|webp|gif)$/i.test(u.pathname)) {
    e.respondWith(saved(PHOTOS, u.origin + u.pathname, new Request(req.url, { mode: 'cors', credentials: 'omit' }), MAX_PHOTOS));
  } else if (u.hostname === 'fonts.googleapis.com' || u.hostname === 'fonts.gstatic.com') {
    e.respondWith(saved(SHELL, req.url, new Request(req.url, { mode: 'cors', credentials: 'omit' })));
  } else if (u.origin === scope.origin && u.pathname.startsWith(scope.pathname)) {
    if (req.mode === 'navigate') e.respondWith(page());
    else if (u.pathname.startsWith(scope.pathname + 'assets/')) e.respondWith(saved(SHELL, req.url, req));
  }
});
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
