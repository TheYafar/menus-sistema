import Fastify, { type FastifyServerOptions } from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import jwt from '@fastify/jwt';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { paginaConVistaPrevia } from './services/vistaPrevia.js';
import { mkdirSync } from 'node:fs';
import { prisma } from './db.js';
import { env } from './env.js';
import { HttpError, errorHandler } from './http.js';
import { llaveLimite, registerAuth } from './session.js';
import { registrarIdempotencia } from './idempotencia.js';
import { noopRealtime, type Realtime } from './realtime.js';
import { authRoutes } from './routes/auth.js';
import { menuRoutes } from './routes/menu.js';
import { orderRoutes } from './routes/orders.js';
import { externoRoutes } from './routes/externos.js';
import { repartidorRoutes } from './routes/repartidores.js';
import { fidelidadRoutes } from './routes/fidelidad.js';
import { whatsappRoutes } from './routes/whatsapp.js';
import { inventoryRoutes } from './routes/inventory.js';
import { paymentRoutes } from './routes/payments.js';
import { pushRoutes } from './routes/push.js';
import { plataformaRoutes } from './routes/plataforma.js';
import { reportRoutes } from './routes/reports.js';
import { historialRoutes } from './routes/historial.js';
import { publicRoutes } from './routes/public.js';
import { tableRoutes } from './routes/tables.js';
import { tenantRoutes } from './routes/tenant.js';

/** Orígenes permitidos: los configurados; si no hay, en producción solo el mismo dominio. */
export function corsOrigin(): string[] | boolean {
  if (env.corsOrigins.length) return env.corsOrigins;
  return !env.isProd;
}

/**
 * Construye la app HTTP. `realtime` se pasa como un objeto mutable para poder
 * conectar Socket.IO después de crear el servidor HTTP.
 */
export async function buildApp(opts: { logger?: FastifyServerOptions['logger']; realtime?: { current: Realtime }; rateLimit?: boolean } = {}) {
  const app = Fastify({ logger: opts.logger ?? false, bodyLimit: 1_000_000, trustProxy: env.trustProxy });
  const rtRef = opts.realtime ?? { current: noopRealtime };
  const rt: Realtime = {
    toTenant: (...a) => rtRef.current.toTenant(...a),
    toTable: (...a) => rtRef.current.toTable(...a),
  };

  // ---------- Seguridad ----------
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        // React usa estilos en línea (atributo style)
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:', ...(env.s3 ? [env.s3.publicUrl] : [])],
        connectSrc: ["'self'", 'ws:', 'wss:'],
        fontSrc: ["'self'", 'data:'],
        objectSrc: ["'none'"],
        // solo el propio sitio puede mostrar sus páginas en un marco (vista previa del catálogo en el panel)
        frameAncestors: ["'self'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
      },
    },
    // las fotos se pueden ver desde el menú aunque estén en otro dominio (R2/CDN)
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    crossOriginEmbedderPolicy: false,
  });
  await app.register(cors, { origin: corsOrigin(), credentials: true });
  await app.register(cookie);
  if (opts.rateLimit ?? env.rateLimit) {
    // límite general por IP; las rutas sensibles tienen el suyo (login, registro, pedidos públicos)
    await app.register(rateLimit, {
      // por usuario con sesión; los clientes sin sesión, por IP (con más margen: comparten el WiFi del local)
      keyGenerator: (req) => llaveLimite(app, req),
      max: (_req, key) => (key.startsWith('u:') ? 600 : 2000),
      // las fotos, la página y sus archivos no cuentan: solo la API
      allowList: (req) => !req.url.startsWith('/api/'),
      timeWindow: '1 minute',
      errorResponseBuilder: () => ({ statusCode: 429, error: 'Demasiadas solicitudes seguidas. Espera un momento e intenta de nuevo.' }),
    });
  }
  await app.register(jwt, { secret: env.jwtSecret });
  await app.register(multipart, { limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
  if (!env.s3) {
    mkdirSync(env.uploadsDir, { recursive: true });
    await app.register(fastifyStatic, {
      root: env.uploadsDir, prefix: '/uploads/', decorateReply: false,
      // los nombres son únicos: caché larga
      maxAge: '365d', immutable: true,
    });
  }

  registerAuth(app);
  registrarIdempotencia(app);

  // Parámetros de la URL: solo el formato esperado. Lo demás se rechaza antes de tocar la base de datos.
  //  - qrToken: el código del QR (base64url de 12 caracteres)
  //  - token: enlace de seguimiento de un pedido para llevar (mismo formato que el QR)
  //  - slug: el nombre del local en el link de pedidos (/p/el-chamo)
  //  - id: identificadores (cuid de 25 caracteres)
  app.addHook('preValidation', async (req) => {
    const params = (req.params ?? {}) as Record<string, string>;
    for (const [k, v] of Object.entries(params)) {
      if (k === '*') continue;
      const ok = k === 'qrToken' || k === 'token' ? /^[A-Za-z0-9_-]{8,32}$/.test(v)
        : k === 'slug' ? /^[a-z0-9-]{2,60}$/.test(v)
        : /^[a-z0-9]{8,40}$/.test(v);
      if (!ok) throw new HttpError(404, 'No encontrado');
    }
  });

  app.setErrorHandler(errorHandler);

  /** Salud: la app responde y la base de datos también. */
  // (también en /api/health, para monitores como UptimeRobot)
  const salud = async (_req: unknown, reply: { status(n: number): unknown; header(k: string, v: string): unknown }) => {
    reply.header('cache-control', 'no-store');
    try {
      await prisma.$queryRaw`SELECT 1`;
      return { ok: true, db: true };
    } catch {
      reply.status(503);
      return { ok: false, db: false };
    }
  };
  app.get('/health', salud);
  app.get('/api/health', salud);

  /** Buscadores: que indexen los catálogos (/p/…) y no el panel, los QR de mesa ni los pedidos. */
  app.get('/robots.txt', async (_req, reply) => {
    reply.type('text/plain').header('cache-control', 'public, max-age=3600');
    const base = env.publicWebUrl.replace(/\/$/, '');
    return ['User-agent: *', 'Allow: /p/', 'Disallow: /panel', 'Disallow: /api/', 'Disallow: /m/', 'Disallow: /pedido/', 'Disallow: /equipo', 'Disallow: /uploads/', `Sitemap: ${base}/sitemap.xml`, ''].join('\n');
  });
  app.get('/sitemap.xml', async (_req, reply) => {
    const base = env.publicWebUrl.replace(/\/$/, '');
    const locales = await prisma.tenant.findMany({
      where: { suspended: false, demoExpiresAt: null, onlineEnabled: true },
      select: { slug: true, rateUpdatedAt: true }, take: 5000,
    });
    const esc = (x: string) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const urls = [`${base}/login`, `${base}/registro`, `${base}/terminos`, `${base}/privacidad`].map((u) => `<url><loc>${esc(u)}</loc></url>`)
      .concat(locales.map((l) => `<url><loc>${esc(`${base}/p/${l.slug}`)}</loc>${l.rateUpdatedAt ? `<lastmod>${l.rateUpdatedAt.toISOString().slice(0, 10)}</lastmod>` : ''}</url>`));
    reply.type('application/xml').header('cache-control', 'public, max-age=3600');
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('')}</urlset>\n`;
  });

  await app.register(
    async (api) => {
      await authRoutes(api);
      await publicRoutes(api, rt);
      await menuRoutes(api, rt);
      await tableRoutes(api, rt);
      await orderRoutes(api, rt);
      await externoRoutes(api, rt);
      await repartidorRoutes(api);
      await fidelidadRoutes(api, rt);
      await whatsappRoutes(api);
      await tenantRoutes(api, rt);
      await inventoryRoutes(api, rt);
      await paymentRoutes(api, rt);
      await reportRoutes(api);
      await historialRoutes(api);
      await pushRoutes(api);
      await plataformaRoutes(api);
    },
    { prefix: '/api' },
  );

  // ---------- La web (un solo contenedor: misma dirección para web, API y tiempo real) ----------
  if (env.webDist) {
    await app.register(fastifyStatic, {
      root: env.webDist,
      prefix: '/',
      wildcard: false,
      // la compilación deja .br y .gz de cada archivo: se entregan ya comprimidos (sin gastar CPU)
      preCompressed: true,
      cacheControl: false, // lo ponemos nosotros abajo
      setHeaders: (res, path) => {
        // los archivos con huella en el nombre no cambian nunca; index.html siempre se revisa
        res.setHeader('cache-control', path.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
        res.setHeader('vary', 'accept-encoding');
      },
    });
    // cualquier otra ruta de la web (/m/:qr, /panel/...) devuelve la app
    app.setNotFoundHandler(async (req, reply) => {
      const [p, q] = req.url.split('?');
      // un archivo de la app que no existe (de una versión anterior) es un 404 de verdad: si se
      // devolviera la página, el navegador no sabría que tiene que recargar y quedaría en blanco
      if (req.method === 'GET' && !p.startsWith('/api/') && !p.startsWith('/uploads/') && !p.startsWith('/socket.io') && !p.startsWith('/assets/')) {
        // catálogo y entrada del equipo: con la vista previa del local (logo, frase) para WhatsApp y redes
        const vista = await paginaConVistaPrevia(p, q ? `?${q}` : '').catch(() => null);
        if (vista && 'redirigir' in vista) return reply.redirect(vista.redirigir, 302);
        if (vista) return reply.type('text/html').header('cache-control', 'no-cache').send(vista.html);
        return reply.type('text/html').header('cache-control', 'no-cache').sendFile('index.html');
      }
      return reply.status(404).send({ error: 'No encontrado' });
    });
  }

  return app;
}
