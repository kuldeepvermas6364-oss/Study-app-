/* VidyaSetu PWA Notification & Deep-Link Worker Handler (Prompt 13) */

self.addEventListener('push', function (event) {
  if (!event.data) return;
  let payload = {};
  try {
    payload = event.data.json();
  } catch {
    payload = {
      title: 'VidyaSetu Study Alert',
      body: event.data.text(),
    };
  }

  const title = typeof payload.title === 'string' && payload.title ? payload.title : 'VidyaSetu Alert';
  const body = typeof payload.body === 'string' ? payload.body : 'You have a new academic update.';
  const targetUrl =
    typeof payload.url === 'string' && payload.url.startsWith('/') && !payload.url.startsWith('//')
      ? payload.url
      : '/?notifSection=notifications';

  const options = {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: typeof payload.tag === 'string' ? payload.tag : 'vidyasetu-study-alert',
    data: {
      url: targetUrl,
      notificationId: payload.notificationId || null,
      section: payload.section || 'notifications',
    },
    silent: Boolean(payload.silent),
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  const data = event.notification.data || {};
  const targetUrl =
    typeof data.url === 'string' && data.url.startsWith('/') && !data.url.startsWith('//')
      ? data.url
      : '/?notifSection=notifications';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
      for (let i = 0; i < clientList.length; i += 1) {
        const client = clientList[i];
        if ('focus' in client) {
          client.focus();
          client.postMessage({
            type: 'VIDYASETU_NOTIFICATION_CLICK',
            url: targetUrl,
            section: data.section || 'notifications',
            notificationId: data.notificationId || null,
          });
          return;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
