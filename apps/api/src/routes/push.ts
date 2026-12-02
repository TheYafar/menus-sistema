import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db.js';
import { parse } from '../http.js';
import { avisarAlPersonal, clavesVapid } from '../services/push.js';

const b64 = z.string().regex(/^[A-Za-z0-9_-]+=*$/).max(200);
const subSchema = z.object({
  endpoint: z.string().url().max(1000).refine((u) => u.startsWith('https://'), 'La dirección debe ser https'),
  keys: z.object({ p256dh: b64, auth: b64 }),
});
const MAX_POR_USUARIO = 10;

/** Activar / desactivar las notificaciones push en el equipo del empleado. */
export async function pushRoutes(app: FastifyInstance) {
  const staff = { onRequest: [app.authenticate] };

  app.get('/push/clave', staff, async () => ({ publicKey: (await clavesVapid()).publicKey }));

  app.post('/push/suscribir', staff, async (req, reply) => {
    const { endpoint, keys } = parse(subSchema, req.body);
    const { sub: userId, tenantId } = req.user;
    // el mismo navegador puede haber sido de otro usuario (o de otro negocio): pasa a ser de este
    await prisma.pushSubscription.upsert({
      where: { endpoint },
      create: { endpoint, p256dh: keys.p256dh, auth: keys.auth, userId, tenantId },
      update: { p256dh: keys.p256dh, auth: keys.auth, userId, tenantId },
    });
    // tope de equipos por persona: se borran los más viejos
    const viejos = await prisma.pushSubscription.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, skip: MAX_POR_USUARIO, select: { id: true } });
    if (viejos.length) await prisma.pushSubscription.deleteMany({ where: { id: { in: viejos.map((v) => v.id) } } });
    reply.status(201);
    return { ok: true };
  });

  app.post('/push/quitar', staff, async (req) => {
    const { endpoint } = parse(z.object({ endpoint: z.string().max(1000) }), req.body);
    await prisma.pushSubscription.deleteMany({ where: { endpoint, userId: req.user.sub } });
    return { ok: true };
  });

  /** Notificación de prueba a los equipos de este usuario. */
  app.post('/push/probar', staff, async (req) => {
    const subs = await prisma.pushSubscription.count({ where: { userId: req.user.sub } });
    if (!subs) return { enviados: 0 };
    const r = await avisarAlPersonal(req.user.tenantId, { title: 'KiosFood', body: 'Así te llegarán los llamados de las mesas', tag: `prueba-${req.user.sub}`, url: '/panel' }, req.user.sub);
    return r;
  });
}
