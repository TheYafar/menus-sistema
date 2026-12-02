/*
 * Service worker de KiosFood: muestra las notificaciones push (llamados de las mesas) aunque
 * la página esté cerrada o el teléfono bloqueado. No guarda nada en caché.
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { title: 'KiosFood', body: event.data && event.data.text() }; }

  event.waitUntil((async () => {
    // "ya lo atendieron": quitar la notificación de este teléfono
    if (d.cerrar) {
      // el navegador exige mostrar algo por cada push: se reemplaza por un aviso sin sonido
      // ("ya fue atendida") que se quita solo a los pocos segundos
      await self.registration.showNotification(d.title || 'KiosFood', { body: d.body || 'Ya fue atendido', tag: d.tag, silent: true, icon: '/icon-192.png', badge: '/icon-192.png', data: { url: d.url || '/panel' } });
      await new Promise((r) => setTimeout(r, 4000));
      (await self.registration.getNotifications({ tag: d.tag })).forEach((n) => n.close());
      return;
    }
    const cuenta = d.kind === 'BILL';
    await self.registration.showNotification(d.title || 'KiosFood', {
      body: d.body || '',
      tag: d.tag,
      renotify: true,            // vuelve a sonar aunque reemplace a otra con la misma etiqueta
      requireInteraction: true,  // se queda en pantalla hasta que la toquen
      vibrate: cuenta ? [300, 120, 300, 120, 300, 120, 700] : [500, 200, 500, 200, 800],
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      lang: 'es-VE',
      data: { url: d.url || '/panel' },
      actions: d.kind ? [{ action: 'ver', title: 'Ver la mesa' }] : [],
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || '/panel', self.location.origin).href;
  event.waitUntil((async () => {
    const abiertas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // si el panel ya está abierto, se usa esa ventana
    for (const c of abiertas) {
      if (c.url.startsWith(self.location.origin)) {
        await c.focus();
        if ('navigate' in c) { try { await c.navigate(url); } catch { /* otra pestaña */ } }
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
});
