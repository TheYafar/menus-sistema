import type { FastifyInstance } from 'fastify';
import { randomBytes } from 'node:crypto';
import QRCode from 'qrcode';
import { z } from 'zod';
import { EVENTS, type TableDTO } from '@mesaqr/shared';
import { prisma } from '../db.js';
import { env } from '../env.js';
import { ADMIN_ROLES, notFound, parse, requireRole } from '../http.js';
import type { Realtime } from '../realtime.js';
import { getSessionSummary } from '../services/orders.js';

/** Token del QR: aleatorio, no adivinable, corto para que el QR sea simple. */
export const newQrToken = () => randomBytes(9).toString('base64url');

const tableSchema = z.object({
  name: z.string().trim().min(1).max(40),
  zone: z.string().trim().max(40).nullable().optional(),
  active: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
});

export const tableUrl = (qrToken: string) => `${env.publicWebUrl.replace(/\/$/, '')}/m/${qrToken}`;

export async function tableRoutes(app: FastifyInstance, rt: Realtime) {
  const admin = { onRequest: [app.authenticate], preHandler: [requireRole(...ADMIN_ROLES)] };
  const staff = { onRequest: [app.authenticate] };

  /** Mesas con su cuenta abierta (para la vista Sala). */
  app.get('/tables', staff, async (req): Promise<TableDTO[]> => {
    const tenantId = req.user.tenantId;
    const tables = await prisma.diningTable.findMany({
      // las cuentas de delivery/retiro son mesas ocultas: aquí solo las mesas del local
      where: { tenantId, kind: 'MESA' },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      include: {
        sessions: {
          where: { status: { in: ['OPEN', 'BILL_REQUESTED'] } },
          orderBy: { openedAt: 'desc' },
          take: 1,
          include: { orders: { where: { status: { not: 'CANCELLED' } }, select: { totalCents: true } } },
        },
      },
    });
    return tables.map((t) => {
      const s = t.sessions[0];
      return {
        id: t.id,
        name: t.name,
        zone: t.zone,
        qrToken: t.qrToken,
        active: t.active,
        sortOrder: t.sortOrder,
        session: s
          ? { id: s.id, status: s.status as 'OPEN' | 'BILL_REQUESTED', openedAt: s.openedAt.toISOString(), totalCents: Math.max(0, s.orders.reduce((a, o) => a + o.totalCents, 0) - s.discountCents) }
          : null,
      };
    });
  });

  app.post('/tables', admin, async (req, reply) => {
    const body = parse(tableSchema, req.body);
    const count = await prisma.diningTable.count({ where: { tenantId: req.user.tenantId, kind: 'MESA' } });
    const t = await prisma.diningTable.create({
      data: { ...body, sortOrder: body.sortOrder ?? count, tenantId: req.user.tenantId, qrToken: newQrToken() },
    });
    reply.status(201);
    return t;
  });

  /** Crea varias mesas de una vez: "Mesa 1" ... "Mesa N". */
  app.post('/tables/bulk', admin, async (req, reply) => {
    const { count, prefix, zone } = parse(
      z.object({ count: z.number().int().min(1).max(100), prefix: z.string().trim().max(30).default('Mesa'), zone: z.string().trim().max(40).nullable().optional() }),
      req.body,
    );
    const todas = await prisma.diningTable.findMany({ where: { tenantId: req.user.tenantId, kind: 'MESA' }, select: { name: true } });
    const existing = todas.length;
    // sigue después del número más alto ("Mesa 12" si ya hay hasta la 11), así no se repiten
    // nombres aunque se hayan borrado mesas
    const pre = prefix.toLowerCase() + ' ';
    const mayor = Math.max(0, ...todas.map((t) => (t.name.toLowerCase().startsWith(pre) ? Number(t.name.slice(pre.length)) : 0)).filter(Number.isFinite));
    await prisma.diningTable.createMany({
      data: Array.from({ length: count }, (_, i) => ({
        tenantId: req.user.tenantId,
        name: `${prefix} ${mayor + i + 1}`,
        zone: zone ?? null,
        sortOrder: existing + i,
        qrToken: newQrToken(),
      })),
    });
    reply.status(201);
    return { created: count };
  });

  /** Renombra un área (o la quita, con to = null) en todas sus mesas a la vez. */
  app.post('/tables/area', admin, async (req) => {
    const { from, to } = parse(z.object({ from: z.string().trim().min(1).max(40), to: z.string().trim().max(40).nullable() }), req.body);
    const r = await prisma.diningTable.updateMany({ where: { tenantId: req.user.tenantId, zone: from }, data: { zone: to || null } });
    return { updated: r.count };
  });

  app.patch<{ Params: { id: string } }>('/tables/:id', admin, async (req) => {
    const body = parse(tableSchema.partial(), req.body);
    const r = await prisma.diningTable.updateMany({ where: { id: req.params.id, tenantId: req.user.tenantId }, data: body });
    if (!r.count) throw notFound('Mesa');
    return prisma.diningTable.findUnique({ where: { id: req.params.id } });
  });

  app.delete<{ Params: { id: string } }>('/tables/:id', admin, async (req, reply) => {
    const r = await prisma.diningTable.deleteMany({ where: { id: req.params.id, tenantId: req.user.tenantId } });
    if (!r.count) throw notFound('Mesa');
    reply.status(204);
  });

  /** Invalida el QR viejo (si lo copiaron o se dañó) y genera uno nuevo. */
  app.post<{ Params: { id: string } }>('/tables/:id/regenerate-qr', admin, async (req) => {
    const r = await prisma.diningTable.updateMany({
      where: { id: req.params.id, tenantId: req.user.tenantId },
      data: { qrToken: newQrToken() },
    });
    if (!r.count) throw notFound('Mesa');
    return prisma.diningTable.findUnique({ where: { id: req.params.id } });
  });

  /** Imagen SVG del QR de la mesa. */
  app.get<{ Params: { id: string } }>('/tables/:id/qr.svg', staff, async (req, reply) => {
    const t = await prisma.diningTable.findFirst({ where: { id: req.params.id, tenantId: req.user.tenantId } });
    if (!t) throw notFound('Mesa');
    const svg = await QRCode.toString(tableUrl(t.qrToken), { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
    reply.type('image/svg+xml');
    return svg;
  });

  /** Cuenta abierta de la mesa (pedidos y total). */
  app.get<{ Params: { id: string } }>('/tables/:id/session', staff, async (req) => {
    const t = await prisma.diningTable.findFirst({ where: { id: req.params.id, tenantId: req.user.tenantId } });
    if (!t) throw notFound('Mesa');
    return (await getSessionSummary(t.tenantId, t.id)) ?? { id: null, status: null, totalCents: 0, orders: [] };
  });

  /** Cierra la cuenta de la mesa (queda libre). El cobro detallado llega en la fase de Caja. */
  app.post<{ Params: { id: string } }>(
    '/tables/:id/close',
    { onRequest: [app.authenticate], preHandler: [requireRole('OWNER', 'MANAGER', 'CASHIER', 'WAITER')] },
    async (req) => {
      const tenantId = req.user.tenantId;
      const t = await prisma.diningTable.findFirst({ where: { id: req.params.id, tenantId } });
      if (!t) throw notFound('Mesa');
      await prisma.$transaction([
        prisma.tableSession.updateMany({
          where: { tenantId, tableId: t.id, status: { in: ['OPEN', 'BILL_REQUESTED'] } },
          data: { status: 'CLOSED', closedAt: new Date() },
        }),
        prisma.serviceCall.updateMany({
          where: { tenantId, tableId: t.id, status: 'PENDING' },
          data: { status: 'ATTENDED', attendedAt: new Date() },
        }),
      ]);
      rt.toTenant(tenantId, EVENTS.tableUpdated, { tableId: t.id });
      rt.toTenant(tenantId, EVENTS.callUpdated, { tableId: t.id });
      rt.toTable(t.id, EVENTS.tableUpdated, { closed: true });
      return { ok: true };
    },
  );
}
