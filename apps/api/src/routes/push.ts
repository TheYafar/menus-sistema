import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db.js';
import { forbidden, parse } from '../http.js';
import { avisarAlPersonal, clavesVapid } from '../services/push.js';

const b64 = z.string().regex(/^[A-Za-z0-9_-]+=*$/).max(200);
/** Qué avisos quiere este equipo (si no vienen, se dejan como estaban). */
const opciones = { llamados: z.boolean().optional(), pedidos: z.boolean().optional() };
const subSchema = z.object({
  endpoint: z.string().url().max(1000).refine((u) => u.startsWith('https://'), 'La dirección debe ser https'),
  keys: z.object({ p256dh: b64, auth: b64 }),
  ...opciones,
});
/** El aviso de CADA pedido nuevo es solo para el propietario. */
const soloDueno = (role: string, pedidos: boolean | undefined) => {
  if (pedidos && role !== 'OWNER') throw forbidden('Los avisos de cada pedido son solo para el propietario');
};
const MAX_POR_USUARIO = 10;

/** Activar / desactivar las notificaciones push en el equipo del empleado. */
export async function pushRoutes(app: FastifyInstance) {
  const staff = { onRequest: [app.authenticate] };

  app.get('/push/clave', staff, async () => ({ publicKey: (await clavesVapid()).publicKey }));

  app.post('/push/suscribir', staff, async (req, reply) => {
    const { endpoint, keys, llamados, pedidos } = parse(subSchema, req.body);
    const { sub: userId, tenantId, role } = req.user;
    soloDueno(role, pedidos);
    // el mismo navegador puede haber sido de otro usuario (o de otro negocio): pasa a ser de este,
    // y sus preferencias vuelven a las de siempre (el aviso de cada pedido no se hereda)
    const antes = await prisma.pushSubscription.findUnique({ where: { endpoint }, select: { userId: true } });
    const otro = antes && antes.userId !== userId;
    await prisma.pushSubscription.upsert({
      where: { endpoint },
      create: { endpoint, p256dh: keys.p256dh, auth: keys.auth, userId, tenantId, llamados: llamados ?? true, pedidos: pedidos ?? false },
      update: {
        p256dh: keys.p256dh, auth: keys.auth, userId, tenantId,
        ...(otro ? { llamados: true, pedidos: false } : {}),
        ...(llamados !== undefined ? { llamados } : {}),
        ...(pedidos !== undefined ? { pedidos } : {}),
      },
    });
    // tope de equipos por persona: se borran los más viejos
    const viejos = await prisma.pushSubscription.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, skip: MAX_POR_USUARIO, select: { id: true } });
    if (viejos.length) await prisma.pushSubscription.deleteMany({ where: { id: { in: viejos.map((v) => v.id) } } });
    reply.status(201);
    return { ok: true };
  });

  /** Qué avisos recibe este equipo. */
  app.post('/push/estado', staff, async (req) => {
    const { endpoint } = parse(z.object({ endpoint: z.string().max(1000) }), req.body);
    const s = await prisma.pushSubscription.findFirst({ where: { endpoint, userId: req.user.sub }, select: { llamados: true, pedidos: true } });
    return s ?? { llamados: false, pedidos: false };
  });

  /** Encender o apagar un tipo de aviso en este equipo (sin dejar de recibir el otro). */
  app.post('/push/ajustar', staff, async (req) => {
    const { endpoint, llamados, pedidos } = parse(z.object({ endpoint: z.string().max(1000), ...opciones }), req.body);
    soloDueno(req.user.role, pedidos);
    const r = await prisma.pushSubscription.updateMany({
      where: { endpoint, userId: req.user.sub },
      data: { ...(llamados !== undefined ? { llamados } : {}), ...(pedidos !== undefined ? { pedidos } : {}) },
    });
    return { ok: r.count > 0 };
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
    const r = await avisarAlPersonal(req.user.tenantId, { title: 'KiosFood', body: 'Así te llegarán los avisos en este teléfono', tag: `prueba-${req.user.sub}`, url: '/panel' }, req.user.sub, undefined, {});
    return r;
  });
}
