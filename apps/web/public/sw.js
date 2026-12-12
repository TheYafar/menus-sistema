/*
 * Service worker de KiosFood:
 *  - muestra las notificaciones push (llamados de las mesas) aunque la página esté cerrada o el
 *    teléfono bloqueado;
 *  - guarda la "cáscara" de la app (la página y sus archivos JS/CSS) para que, si se va el internet
 *    y alguien recarga, el panel abra igual. Nunca guarda datos (/api), fotos ni el tiempo real.
 */
const CACHE = 'kf-app-v1';
const SHELL = '/__shell';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

async function recortar(c) {
  const ks = await c.keys();
  // los archivos de la app llevan un hash en el nombre: los de versiones viejas se van borrando
  for (const k of ks.slice(0, Math.max(0, ks.length - 120))) if (!k.url.endsWith(SHELL)) await c.delete(k);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (/^\/(api|socket\.io|uploads)\//.test(url.pathname)) return;

  // la página: siempre la más nueva si hay internet; sin internet, la última guardada
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      try {
        const r = await Promise.race([fetch(req), new Promise((_, no) => setTimeout(() => no(new Error('lento')), 8000))]);
        if (r.ok) { const copia = r.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(SHELL, copia))); }
        return r;
      } catch (err) {
        const guardada = await caches.match(SHELL);
        if (guardada) return guardada;
        return fetch(req);
      }
    })());
    return;
  }

  // archivos de la app (con hash) e íconos: de la caché, y si no está, de internet
  if (url.pathname.startsWith('/assets/') || /\.(png|svg|webmanifest|woff2?)$/.test(url.pathname)) {
    e.respondWith((async () => {
      const hit = await caches.match(req);
      if (hit) return hit;
      const r = await fetch(req);
      if (r.ok) { const copia = r.clone(); e.waitUntil(caches.open(CACHE).then(async (c) => { await c.put(req, copia); await recortar(c); })); }
      return r;
    })());
  }
});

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
    // aviso al dueño de cada pedido nuevo: suena y queda en la bandeja, sin tapar la pantalla
    const pedido = d.kind === 'PEDIDO';
    await self.registration.showNotification(d.title || 'KiosFood', {
      body: d.body || '',
      tag: d.tag,
      renotify: true,            // vuelve a sonar aunque reemplace a otra con la misma etiqueta
      requireInteraction: !pedido, // los llamados se quedan en pantalla hasta que los toquen
      vibrate: pedido ? [200, 100, 200] : cuenta ? [300, 120, 300, 120, 300, 120, 700] : [500, 200, 500, 200, 800],
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      lang: 'es-VE',
      data: { url: d.url || '/panel' },
      actions: pedido ? [{ action: 'ver', title: 'Ver el pedido' }] : d.kind ? [{ action: 'ver', title: 'Ver la mesa' }] : [],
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
