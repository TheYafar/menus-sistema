import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { PAYMENT_KINDS, PAYMENT_METHODS, type PaymentMethodDTO, type PaymentMethodKind } from '@mesaqr/shared';
import { prisma } from '../db.js';
import { badRequest, notFound, parse, requireRole } from '../http.js';
import type { Realtime } from '../realtime.js';
import { computeBill, createCobro, createPayment, setPaymentStatus, toPaymentDTO } from '../services/payments.js';
import { closeShift, currentShift, openShift, requireShift, shiftSummary } from '../services/cash.js';

const kindSchema = z.enum(PAYMENT_KINDS as [PaymentMethodKind, ...PaymentMethodKind[]]);

export const paymentInputSchema = z.object({
  kind: kindSchema,
  amountCents: z.number().int().min(1).max(10_000_000_000).optional(),
  reference: z.string().trim().max(40).optional(),
  payerBank: z.string().trim().max(60).optional(),
  payerPhone: z.string().trim().max(20).optional(),
  payerIdDoc: z.string().trim().max(20).optional(),
  payerName: z.string().trim().max(60).optional(),
  receivedCents: z.number().int().min(0).max(10_000_000_000).optional(),
});

const CASH_ROLES = ['OWNER', 'MANAGER', 'CASHIER'] as const;

export async function paymentRoutes(app: FastifyInstance, rt: Realtime) {
  const cash = { onRequest: [app.authenticate], preHandler: [requireRole(...CASH_ROLES)] };
  const admin = { onRequest: [app.authenticate], preHandler: [requireRole('OWNER', 'MANAGER')] };

  // ---------- Métodos de pago del negocio ----------
  app.get('/payment-methods', cash, async (req): Promise<PaymentMethodDTO[]> => {
    const rows = await prisma.paymentMethod.findMany({ where: { tenantId: req.user.tenantId } });
    // siempre devuelve los 7 métodos (configurados o no)
    return PAYMENT_KINDS.map((kind) => {
      const r = rows.find((x) => x.kind === kind);
      return { kind, enabled: r?.enabled ?? false, details: (r?.details ?? {}) as Record<string, string> };
    });
  });

  app.put('/payment-methods', admin, async (req) => {
    const body = parse(
      z.array(z.object({ kind: kindSchema, enabled: z.boolean(), details: z.record(z.string(), z.string().trim().max(80)).default({}) })).max(7),
      req.body,
    );
    const tenantId = req.user.tenantId;
    for (const m of body) {
      const allowed = new Set(PAYMENT_METHODS[m.kind].fields.map((f) => f.key));
      const details = Object.fromEntries(Object.entries(m.details).filter(([k]) => allowed.has(k)));
      if (m.enabled) {
        const missing = PAYMENT_METHODS[m.kind].fields.find((f) => !details[f.key]);
        if (missing) throw badRequest(`${PAYMENT_METHODS[m.kind].label}: falta "${missing.label}"`);
      }
      await prisma.paymentMethod.upsert({
        where: { tenantId_kind: { tenantId, kind: m.kind } },
        create: { tenantId, kind: m.kind, enabled: m.enabled, details, sortOrder: PAYMENT_KINDS.indexOf(m.kind) },
        update: { enabled: m.enabled, details },
      });
    }
    return { ok: true };
  });

  // ---------- Pagos ----------
  app.get<{ Querystring: { status?: 'REPORTED' | 'today' } }>('/payments', cash, async (req) => {
    const tenantId = req.user.tenantId;
    const rows = await prisma.payment.findMany({
      where: req.query.status === 'REPORTED'
        ? { tenantId, status: 'REPORTED' }
        : { tenantId, createdAt: { gte: new Date(Date.now() - 18 * 3600_000) } },
      include: { table: { select: { name: true } }, comprobante: { select: { id: true } } },
      orderBy: { createdAt: req.query.status === 'REPORTED' ? 'asc' : 'desc' },
      take: 200,
    });
    return rows.map(toPaymentDTO);
  });

  /** Capture del pago (privado: solo caja, con su sesión). */
  app.get<{ Params: { id: string } }>('/payments/:id/comprobante', cash, async (req, reply) => {
    const c = await prisma.comprobante.findFirst({ where: { paymentId: req.params.id, payment: { tenantId: req.user.tenantId } } });
    if (!c) throw notFound('Capture');
    reply.header('cache-control', 'private, max-age=3600').type(c.mime);
    return c.data;
  });

  /** Cuenta de una mesa (para cobrar desde caja). */
  app.get<{ Params: { id: string } }>('/tables/:id/bill', cash, async (req) => {
    const t = await prisma.diningTable.findFirst({ where: { id: req.params.id, tenantId: req.user.tenantId } });
    if (!t) throw notFound('Mesa');
    return computeBill(t.tenantId, t.id);
  });

  /** La caja registra un pago (queda verificado). */
  app.post('/payments', cash, async (req, reply) => {
    const body = parse(paymentInputSchema.extend({ tableId: z.string().min(1) }), req.body);
    const t = await prisma.diningTable.findFirst({ where: { id: body.tableId, tenantId: req.user.tenantId } });
    if (!t) throw notFound('Mesa');
    const p = await createPayment({ tenantId: t.tenantId, tableId: t.id, input: body, source: 'WAITER', userId: req.user.sub, rt });
    reply.status(201);
    return p;
  });

  app.patch<{ Params: { id: string } }>('/payments/:id/verify', cash, async (req) => {
    const { receivedCents } = parse(z.object({ receivedCents: z.number().int().min(0).optional() }), req.body ?? {});
    return setPaymentStatus({ tenantId: req.user.tenantId, paymentId: req.params.id, status: 'VERIFIED', userId: req.user.sub, receivedCents, rt });
  });

  app.patch<{ Params: { id: string } }>('/payments/:id/reject', cash, async (req) => {
    const { reason } = parse(z.object({ reason: z.string().max(140).optional() }), req.body ?? {});
    return setPaymentStatus({ tenantId: req.user.tenantId, paymentId: req.params.id, status: 'REJECTED', userId: req.user.sub, reason, rt });
  });

  // ---------- Cobro en caja (varias formas de pago a la vez) ----------
  app.post('/cobros', cash, async (req, reply) => {
    const body = parse(
      z.object({
        tableId: z.string().min(1),
        montos: z.record(kindSchema, z.number().int().min(0).max(10_000_000_000)),
        vueltoUsdCents: z.number().int().min(0).max(10_000_000_000).optional(),
        references: z.record(z.string(), z.string().max(40)).optional(),
      }),
      req.body,
    );
    const t = await prisma.diningTable.findFirst({ where: { id: body.tableId, tenantId: req.user.tenantId } });
    if (!t) throw notFound('Mesa');
    const r = await createCobro({ tenantId: t.tenantId, tableId: t.id, userId: req.user.sub, montos: body.montos, vueltoUsdCents: body.vueltoUsdCents, references: body.references, rt });
    reply.status(201);
    return r;
  });

  // ---------- Turno de caja (portado de KiosPOS) ----------
  app.get('/cash/current', cash, async (req) => {
    const tenantId = req.user.tenantId;
    const shift = await currentShift(tenantId);
    const pending = await prisma.payment.count({ where: { tenantId, status: 'REPORTED' } });
    if (!shift) return { shift: null, pending };
    const sum = await shiftSummary(shift);
    const movs = await prisma.cashMovement.findMany({ where: { shiftId: shift.id }, orderBy: { createdAt: 'desc' } });
    return { ...sum, pending, movementList: movs };
  });

  app.post('/cash/open', cash, async (req, reply) => {
    const body = parse(z.object({ openingUsdCents: z.number().int().min(0).max(100_000_000).default(0), openingBsCents: z.number().int().min(0).max(10_000_000_000).default(0) }), req.body);
    reply.status(201);
    return openShift(req.user.tenantId, req.user.sub, body.openingUsdCents, body.openingBsCents);
  });

  /** Cierre por arqueo: lo contado en cada forma de pago (null = no se contó). */
  app.post('/cash/close', cash, async (req) => {
    const body = parse(
      z.object({ counted: z.record(kindSchema, z.number().int().min(0).max(10_000_000_000).nullable()), note: z.string().max(500).optional() }),
      req.body,
    );
    return closeShift(req.user.tenantId, req.user.sub, body.counted, body.note);
  });

  /** Gastos, retiros e ingresos de efectivo del turno abierto. */
  app.post('/cash/movements', cash, async (req, reply) => {
    const body = parse(
      z.object({
        type: z.enum(['GASTO', 'RETIRO', 'INGRESO']),
        currency: z.enum(['USD', 'VES']),
        amountCents: z.number().int().min(1).max(10_000_000_000),
        concept: z.string().trim().min(2, 'Escribe en qué se usó o de dónde viene el dinero').max(120),
      }),
      req.body,
    );
    const shift = await requireShift(req.user.tenantId);
    reply.status(201);
    return prisma.cashMovement.create({ data: { ...body, tenantId: req.user.tenantId, shiftId: shift.id, userId: req.user.sub } });
  });

  app.delete<{ Params: { id: string } }>('/cash/movements/:id', cash, async (req, reply) => {
    const shift = await requireShift(req.user.tenantId);
    const r = await prisma.cashMovement.updateMany({ where: { id: req.params.id, tenantId: req.user.tenantId, shiftId: shift.id }, data: { voided: true } });
    if (!r.count) throw notFound('Movimiento');
    reply.status(204);
  });

  /** Turnos cerrados (para el dueño/encargado). */
  app.get('/cash/shifts', admin, async (req) => {
    return prisma.cashShift.findMany({ where: { tenantId: req.user.tenantId, closedAt: { not: null } }, orderBy: { closedAt: 'desc' }, take: 60 });
  });
}
