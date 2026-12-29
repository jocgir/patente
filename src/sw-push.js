// The reminders' half of the service worker, added to descaps-common's by scripts/pwa.mjs (the same as Pep's).
// A reminder: { title, body, url, tag } (server/reminders.ts), encrypted for this browser; its push service decrypts it here.
self.addEventListener('push', e => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch {}
  e.waitUntil(
    self.registration.showNotification(d.title || 'Patente', {
      body: d.body || '',
      tag: d.tag || 'patente',
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      data: { url: d.url || '/' },
    }),
  );
});
// Touching it: Patente's window, if one is open, goes to the task; else a new one opens there.
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/', location.origin).href;
  e.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const win = wins.find(w => new URL(w.url).origin === location.origin);
      if (win) {
        try {
          const moved = await win.navigate(url);
          await (moved || win).focus();
          return;
        } catch {}
        try {
          await win.focus();
          return;
        } catch {}
      }
      await self.clients.openWindow(url);
    })(),
  );
});
// The browser replaced the subscription (expired, renewed): the server moves this device's reminders to the new one.
self.addEventListener('pushsubscriptionchange', e => {
  e.waitUntil(
    (async () => {
      const old = e.oldSubscription,
        key = old?.options?.applicationServerKey;
      const sub =
        e.newSubscription ||
        (key ? await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }) : null);
      if (!old || !sub) return;
      await fetch('/api/reminders/renew', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ oldEndpoint: old.endpoint, subscription: sub.toJSON() }),
      });
    })().catch(() => {}),
  );
});
