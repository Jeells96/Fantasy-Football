/* The league site's service worker. It does three things and nothing else — no caching,
   so the site always loads fresh from GitHub Pages:

   1. Shows a player-news notification when one arrives. They're sent once an hour at
      most by the shared notification worker (see the FantasyContests repo, worker/src/ff).
   2. Keeps the badge on the home-screen icon equal to the number of unread news
      notifications still sitting in Notification Center.
   3. Opens the right place when a notification is tapped: that player's news, or your
      team's news for a "more news" note. */

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

async function syncBadge() {
  if (!self.navigator || !self.navigator.setAppBadge) return;
  try {
    const shown = await self.registration.getNotifications();
    if (shown.length) await self.navigator.setAppBadge(shown.length);
    else await self.navigator.clearAppBadge();
  } catch (e) {}
}

self.addEventListener('push', event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = { title: 'League news', body: event.data && event.data.text() }; }
  const title = data.title || 'League news';
  event.waitUntil((async () => {
    await self.registration.showNotification(title, {
      body: data.body || '',
      icon: data.icon || 'icon-192.png',
      badge: 'icon-192.png',
      tag: data.tag || 'ffnews',
      data: { url: data.url || './' }
    });
    await syncBadge();
  })());
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || './';
  event.waitUntil((async () => {
    await syncBadge();
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // Reuse an open copy of the site if there is one, so the app doesn't stack windows.
    for (const w of wins) {
      if ('navigate' in w) {
        try { await w.navigate(url); return w.focus(); } catch (e) {}
      }
    }
    return self.clients.openWindow(url);
  })());
});

self.addEventListener('notificationclose', event => event.waitUntil(syncBadge()));
