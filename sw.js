/* The league site's service worker. It does four things and nothing else — no caching,
   so the site always loads fresh from GitHub Pages:

   1. Shows a player-news notification when one arrives. They're sent once an hour at
      most by the shared notification worker (see the FantasyContests repo, worker/src/ff).
   2. Keeps a log of every alert on this phone (IndexedDB, nothing leaves the device),
      each one unread until it's tapped — from the notification or from the log in
      Teams › My Team › News.
   3. Keeps the badge on the home-screen icon equal to the number of unread alerts.
   4. Opens the right place when a notification is tapped: that player's news, or your
      team's news for a "more news" note. */

const DB_NAME = 'ff-alerts';
const STORE = 'log';
const KEEP = 100;   // the newest hundred alerts are kept

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function tx(db, mode, fn) {
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const out = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(out && out.result !== undefined ? out.result : out);
    t.onerror = () => reject(t.error);
  });
}
async function allAlerts(db) {
  return tx(db, 'readonly', s => s.getAll());
}

async function syncBadge(db) {
  if (!self.navigator || !self.navigator.setAppBadge) return;
  try {
    const unread = (await allAlerts(db)).filter(a => !a.read).length;
    if (unread) await self.navigator.setAppBadge(unread);
    else await self.navigator.clearAppBadge();
  } catch (e) {}
}
// Let an open copy of the app redraw its log.
async function tellPages() {
  const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  wins.forEach(w => w.postMessage({ type: 'ff-alerts-changed' }));
}

self.addEventListener('push', event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = { title: 'League news', body: event.data && event.data.text() }; }
  const title = data.title || 'League news';
  event.waitUntil((async () => {
    let id = null, ids = [];
    let db = null;
    try {
      db = await openDb();
      /* A grouped notification ("News on 3 more of your players") carries its stories in
         `items`: the phone shows one notification, but the log gets each story on its own. */
      const items = Array.isArray(data.items) && data.items.length ? data.items : null;
      if (items) {
        const at = Date.now();
        for (let i = 0; i < items.length; i++) {
          const it = items[i] || {};
          ids.push(await tx(db, 'readwrite', s => s.add({
            at: at - i, title: it.title || 'League news', body: it.body || '', url: it.url || data.url || './', tag: it.tag || '', read: false
          })));
        }
      } else {
        id = await tx(db, 'readwrite', s => s.add({
          at: Date.now(), title: title, body: data.body || '', url: data.url || './', tag: data.tag || '', read: false
        }));
      }
      // Keep only the newest KEEP.
      const all = (await allAlerts(db)).sort((a, b) => b.at - a.at);
      const old = all.slice(KEEP);
      if (old.length) await tx(db, 'readwrite', s => old.forEach(a => s.delete(a.id)));
    } catch (e) {}
    // The log and the badge don't depend on the notification being shown.
    try {
      await self.registration.showNotification(title, {
        body: data.body || '',
        icon: data.icon || 'icon-192.png',
        badge: 'icon-192.png',
        tag: data.tag || 'ffnews',
        data: { url: data.url || './', logId: id, logIds: ids }
      });
    } catch (e) {}
    if (db) await syncBadge(db);
    await tellPages();
  })());
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const d = event.notification.data || {};
  // Every notification opens the alert log, where each story links to its player.
  const url = new URL('./?alerts=1', self.registration.scope).href;
  event.waitUntil((async () => {
    try {
      const db = await openDb();
      // Tapping marks its alert read — or, for a grouped one, every story it carried.
      const marks = (d.logIds && d.logIds.length ? d.logIds : (d.logId != null ? [d.logId] : []));
      for (const lid of marks) {
        await tx(db, 'readwrite', s => {
          const r = s.get(lid);
          r.onsuccess = () => { if (r.result) { r.result.read = true; s.put(r.result); } };
        });
      }
      await syncBadge(db);
      await tellPages();
    } catch (e) {}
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
