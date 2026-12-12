/** Tarjeta de sellos y reseñas: lo que ve el cliente, la caja y el dueño. */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { EVENTS, type FidelidadConfigDTO, type FidelidadPublicaDTO, type ResenasResumenDTO } from '@mesaqr/shared';
import { prisma } from '../db.js';
import { HttpError, badRequest, notFound, parse, requireRole } from '../http.js';
import type { Realtime } from '../realtime.js';
import { aplicarPremio, ponerTelefono, quitarPremio, tarjetaDe } from '../services/fidelidad.js';
import { closeIfPaid } from '../services/payments.js';

const ABIERTA = { in: ['OPEN', 'BILL_REQUESTED'] as ('OPEN' | 'BILL_REQUESTED')[] };

const configSchema = z.object({
  loyaltyEnabled: z.boolean(),
  loyaltyStamps: z.number().int().min(2, 'Mínimo 2 sellos').max(30),
  loyaltyMinCents: z.number().int().min(0).max(1_000_000),
  loyaltyRewardCents: z.number().int().min(1, 'Escribe el valor del premio').max(1_000_000),
  loyaltyRewardText: z.string().trim().max(80).nullable().optional(),
  googleReviewUrl: z.string().trim().max(300).nullable().optional()
    .refine((u) => !u || /^https:\/\/(g\.page|search\.google\.com|www\.google\.com|maps\.app\.goo\.gl|goo\.gl|maps\.google\.com)\//.test(u), 'Pega el link de reseñas que te da Google (empieza con https://g.page/ o https://search.google.com/)'),
});

export async function fidelidadRoutes(app: FastifyInstance, rt: Realtime) {
  const admin = { onRequest: [app.authenticate], preHandler: [requireRole('OWNER', 'MANAGER')] };
  const caja = { onRequest: [app.authenticate], preHandler: [requireRole('OWNER', 'MANAGER', 'CASHIER')] };
  const sala = { onRequest: [app.authenticate], preHandler: [requireRole('OWNER', 'MANAGER', 'CASHIER', 'WAITER')] };
  // por IP y por mesa: en el WiFi del local todas las mesas comparten la IP, y cada una tiene su cupo
  const limit = (max: number) => ({ config: { rateLimit: { max, timeWindow: '1 minute', keyGenerator: (req: FastifyRequest) => `${req.ip}|${(req.params as { qrToken?: string }).qrToken ?? ''}` } } });

  /** Mesa (o pedido para llevar) por su código; también sirve el enlace de seguimiento. */
  async function mesa(token: string) {
    const t = await prisma.diningTable.findUnique({ where: { qrToken: token }, include: { tenant: true } });
    if (!t || !t.active || t.tenant.suspended) throw notFound('Mesa');
    return t;
  }

  /** Cuenta del cliente: la abierta, o una que acaba de cerrar (para ver su sello o dejar la reseña). */
  async function cuentaDe(tableId: string, sessionId?: string) {
    if (sessionId) {
      const s = await prisma.tableSession.findFirst({ where: { id: sessionId, tableId } });
      if (s && (s.status !== 'CLOSED' || (s.closedAt && Date.now() - s.closedAt.getTime() < 3 * 86400_000))) return s;
      return null;
    }
    return (await prisma.tableSession.findFirst({ where: { tableId, status: ABIERTA }, orderBy: { openedAt: 'desc' } }))
      // pedidos para llevar: tienen una sola cuenta
      ?? await prisma.tableSession.findFirst({ where: { tableId, table: { kind: { not: 'MESA' } } }, orderBy: { openedAt: 'desc' } });
  }

  // ---------------------------------------------------------------- cliente
  app.get<{ Params: { qrToken: string }; Querystring: { s?: string } }>('/public/t/:qrToken/fidelidad', async (req): Promise<FidelidadPublicaDTO> => {
    const t = await mesa(req.params.qrToken);
    const sid = typeof req.query.s === 'string' && /^[a-z0-9]{8,40}$/.test(req.query.s) ? req.query.s : undefined;
    const s = await cuentaDe(t.id, sid);
    const x = t.tenant;
    return {
      enabled: x.loyaltyEnabled, needed: x.loyaltyStamps, minCents: x.loyaltyMinCents, rewardCents: x.loyaltyRewardCents,
      rewardText: x.loyaltyRewardText, googleReviewUrl: x.googleReviewUrl,
      tarjeta: x.loyaltyEnabled && s?.loyaltyPhone ? await tarjetaDe(x, s.loyaltyPhone, s.discountCents > 0) : null,
      conTelefono: !!s?.loyaltyPhone,
    };
  });

  app.post<{ Params: { qrToken: string } }>('/public/t/:qrToken/fidelidad', limit(10), async (req) => {
    const t = await mesa(req.params.qrToken);
    if (!t.tenant.loyaltyEnabled) throw badRequest('Este local no tiene tarjeta de sellos');
    const body = parse(z.object({ phone: z.string().trim().max(30), name: z.string().trim().max(60).optional() }), req.body);
    const s = await prisma.tableSession.findFirst({ where: { tableId: t.id, status: ABIERTA }, orderBy: { openedAt: 'desc' } });
    if (!s) throw badRequest('Primero haz tu pedido; el sello se suma al pagar la cuenta');
    // el cliente no cambia el teléfono de una cuenta que ya tiene uno (lo hace la caja)
    if (s.loyaltyPhone) throw new HttpError(409, 'Esta cuenta ya tiene un teléfono para los sellos');
    const phone = await ponerTelefono(t.tenantId, s.id, body.phone, body.name);
    return tarjetaDe(t.tenant, phone);
  });

  /** Reseña privada (1 a 5) al terminar; una por cuenta. */
  app.post<{ Params: { qrToken: string } }>('/public/t/:qrToken/resena', limit(10), async (req, reply) => {
    const t = await mesa(req.params.qrToken);
    const body = parse(z.object({
      sessionId: z.string().regex(/^[a-z0-9]{8,40}$/).optional(),
      rating: z.number().int().min(1).max(5),
      comment: z.string().trim().max(500).optional(),
    }), req.body);
    const s = await cuentaDe(t.id, body.sessionId);
    if (!s) throw badRequest('No encontramos tu cuenta');
    const pedidos = await prisma.order.count({ where: { sessionId: s.id, status: { not: 'CANCELLED' } } });
    if (!pedidos) throw badRequest('Primero haz tu pedido');
    try {
      const r = await prisma.review.create({ data: { tenantId: t.tenantId, sessionId: s.id, tableName: t.name, rating: body.rating, comment: body.comment || null } });
      reply.status(201);
      return { id: r.id, googleReviewUrl: t.tenant.googleReviewUrl };
    } catch {
      throw new HttpError(409, 'Ya nos dejaste tu opinión. ¡Gracias!');
    }
  });

  // ---------------------------------------------------------------- caja y sala
  async function cuentaAbierta(tenantId: string, tableId: string) {
    const s = await prisma.tableSession.findFirst({ where: { tenantId, tableId, status: ABIERTA }, orderBy: { openedAt: 'desc' } });
    if (!s) throw badRequest('Esta mesa no tiene una cuenta abierta');
    return s;
  }
  const avisar = (tenantId: string, tableId: string) => {
    rt.toTenant(tenantId, EVENTS.tableUpdated, { tableId });
    rt.toTable(tableId, EVENTS.tableUpdated, { tableId });
  };

  app.put<{ Params: { id: string } }>('/tables/:id/fidelidad', sala, async (req) => {
    const body = parse(z.object({ phone: z.string().trim().max(30), name: z.string().trim().max(60).optional() }), req.body);
    const s = await cuentaAbierta(req.user.tenantId, req.params.id);
    const t = await prisma.tenant.findUniqueOrThrow({ where: { id: req.user.tenantId } });
    if (!t.loyaltyEnabled) throw badRequest('Activa la tarjeta de sellos en Ajustes');
    const phone = await ponerTelefono(t.id, s.id, body.phone, body.name);
    avisar(t.id, req.params.id);
    return tarjetaDe(t, phone, s.discountCents > 0);
  });

  app.post<{ Params: { id: string } }>('/tables/:id/premio', caja, async (req) => {
    const s = await cuentaAbierta(req.user.tenantId, req.params.id);
    const descuento = await aplicarPremio(req.user.tenantId, s.id);
    avisar(req.user.tenantId, req.params.id);
    // si el premio cubre toda la cuenta, se cierra sola
    await closeIfPaid(req.user.tenantId, s.id, rt);
    return { discountCents: descuento };
  });

  app.delete<{ Params: { id: string } }>('/tables/:id/premio', caja, async (req) => {
    const s = await cuentaAbierta(req.user.tenantId, req.params.id);
    await quitarPremio(req.user.tenantId, s.id);
    avisar(req.user.tenantId, req.params.id);
    return { ok: true };
  });

  // ---------------------------------------------------------------- dueño
  app.get('/fidelidad', admin, async (req): Promise<FidelidadConfigDTO> => {
    const t = await prisma.tenant.findUniqueOrThrow({ where: { id: req.user.tenantId } });
    return {
      loyaltyEnabled: t.loyaltyEnabled, loyaltyStamps: t.loyaltyStamps, loyaltyMinCents: t.loyaltyMinCents,
      loyaltyRewardCents: t.loyaltyRewardCents, loyaltyRewardText: t.loyaltyRewardText, googleReviewUrl: t.googleReviewUrl,
    };
  });

  app.put('/fidelidad', admin, async (req) => {
    const body = parse(configSchema, req.body);
    await prisma.tenant.update({
      where: { id: req.user.tenantId },
      data: { ...body, loyaltyRewardText: body.loyaltyRewardText || null, googleReviewUrl: body.googleReviewUrl || null },
    });
    return { ok: true };
  });

  app.get<{ Querystring: { dias?: string } }>('/resenas', admin, async (req): Promise<ResenasResumenDTO> => {
    const tenantId = req.user.tenantId;
    const dias = Math.min(365, Math.max(1, Number(req.query.dias) || 30));
    const desde = new Date(Date.now() - dias * 86400_000);
    const [rs, premios, clientes] = await Promise.all([
      prisma.review.findMany({ where: { tenantId, createdAt: { gte: desde } }, orderBy: { createdAt: 'desc' } }),
      prisma.tableSession.aggregate({ where: { tenantId, discountCents: { gt: 0 }, openedAt: { gte: desde } }, _count: { _all: true }, _sum: { discountCents: true } }),
      prisma.loyaltyCard.count({ where: { tenantId } }),
    ]);
    const porEstrellas = [1, 2, 3, 4, 5].map((n) => rs.filter((r) => r.rating === n).length);
    return {
      promedio: rs.length ? Math.round((rs.reduce((a, r) => a + r.rating, 0) / rs.length) * 10) / 10 : null,
      total: rs.length,
      porEstrellas,
      ultimas: rs.slice(0, 30).map((r) => ({ id: r.id, tableName: r.tableName, rating: r.rating, comment: r.comment, createdAt: r.createdAt.toISOString() })),
      premios: { count: premios._count._all, descuentoCents: premios._sum.discountCents ?? 0 },
      clientesConTarjeta: clientes,
    };
  });
}
