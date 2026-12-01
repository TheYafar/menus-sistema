import Fastify, { type FastifyServerOptions } from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { mkdirSync } from 'node:fs';
import { env } from './env.js';
import { HttpError, errorHandler } from './http.js';
import { noopRealtime, type Realtime } from './realtime.js';
import { authRoutes } from './routes/auth.js';
import { menuRoutes } from './routes/menu.js';
import { orderRoutes } from './routes/orders.js';
import { inventoryRoutes } from './routes/inventory.js';
import { paymentRoutes } from './routes/payments.js';
import { reportRoutes } from './routes/reports.js';
import { publicRoutes } from './routes/public.js';
import { tableRoutes } from './routes/tables.js';
import { tenantRoutes } from './routes/tenant.js';

/**
 * Construye la app HTTP. `realtime` se pasa como un objeto mutable para poder
 * conectar Socket.IO después de crear el servidor HTTP.
 */
export async function buildApp(opts: { logger?: FastifyServerOptions['logger']; realtime?: { current: Realtime } } = {}) {
  const app = Fastify({ logger: opts.logger ?? false, bodyLimit: 1_000_000 });
  const rtRef = opts.realtime ?? { current: noopRealtime };
  const rt: Realtime = {
    toTenant: (...a) => rtRef.current.toTenant(...a),
    toTable: (...a) => rtRef.current.toTable(...a),
  };

  await app.register(cors, { origin: env.corsOrigins.length ? env.corsOrigins : true });
  await app.register(jwt, { secret: env.jwtSecret });
  await app.register(multipart, { limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
  mkdirSync(env.uploadsDir, { recursive: true });
  await app.register(fastifyStatic, { root: env.uploadsDir, prefix: '/uploads/', decorateReply: false });

  app.decorate('authenticate', async (req) => {
    try {
      await req.jwtVerify();
    } catch {
      throw new HttpError(401, 'Debes iniciar sesión');
    }
  });

  app.setErrorHandler(errorHandler);
  app.get('/health', async () => ({ ok: true }));

  await app.register(
    async (api) => {
      await authRoutes(api);
      await publicRoutes(api, rt);
      await menuRoutes(api, rt);
      await tableRoutes(api, rt);
      await orderRoutes(api, rt);
      await tenantRoutes(api, rt);
      await inventoryRoutes(api, rt);
      await paymentRoutes(api, rt);
      await reportRoutes(api);
    },
    { prefix: '/api' },
  );

  return app;
}
