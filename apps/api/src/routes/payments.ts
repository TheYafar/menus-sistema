import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { PAYMENT_KINDS, PAYMENT_METHODS, type PaymentMethodDTO, type PaymentMethodKind } from '@mesaqr/shared';
import { prisma } from '../db.js';
import { badRequest, notFound, parse, requireRole } from '../http.js';
import type { Realtime } from '../realtime.js';
import { computeBill, createPayment, setPaymentStatus, toPaymentDTO } from '../services/payments.js';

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
      include: { table: { select: { name: true } } },
      orderBy: { createdAt: req.query.status === 'REPORTED' ? 'asc' : 'desc' },
      take: 200,
    });
    return rows.map(toPaymentDTO);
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

  // ---------- Turno de caja ----------
  async function summary(tenantId: string, since: Date) {
    const rows = await prisma.payment.findMany({ where: { tenantId, status: 'VERIFIED', verifiedAt: { gte: since } } });
    const byKind = PAYMENT_KINDS.map((kind) => {
      const list = rows.filter((r) => r.kind === kind);
      return {
        kind,
        count: list.length,
        amountCents: list.reduce((s, r) => s + r.amountCents, 0),
        igtfCents: list.reduce((s, r) => s + r.igtfCents, 0),
        appliedUsdCents: list.reduce((s, r) => s + r.appliedUsdCents, 0),
        changeCents: list.reduce((s, r) => s + (r.changeCents ?? 0), 0),
      };
    });
    const k = (kind: PaymentMethodKind) => byKind.find((b) => b.kind === kind)!;
    return {
      byKind,
      totalUsdCents: rows.reduce((s, r) => s + r.appliedUsdCents, 0),
      igtfUsdCents: rows.filter((r) => r.currency === 'USD').reduce((s, r) => s + r.igtfCents, 0),
      count: rows.length,
      cashUsdCents: k('EFECTIVO_USD').amountCents + k('EFECTIVO_USD').igtfCents - k('EFECTIVO_USD').changeCents,
      cashBsCents: k('EFECTIVO_BS').amountCents - k('EFECTIVO_BS').changeCents,
    };
  }

  app.get('/cash/current', cash, async (req) => {
    const tenantId = req.user.tenantId;
    const shift = await prisma.cashShift.findFirst({ where: { tenantId, closedAt: null }, orderBy: { openedAt: 'desc' } });
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const s = await summary(tenantId, shift?.openedAt ?? startOfDay);
    const pending = await prisma.payment.count({ where: { tenantId, status: 'REPORTED' } });
    return {
      shift,
      since: (shift?.openedAt ?? startOfDay).toISOString(),
      pending,
      ...s,
      expectedUsdCents: (shift?.openingUsdCents ?? 0) + s.cashUsdCents,
      expectedBsCents: (shift?.openingBsCents ?? 0) + s.cashBsCents,
    };
  });

  app.post('/cash/open', cash, async (req, reply) => {
    const body = parse(z.object({ openingUsdCents: z.number().int().min(0).default(0), openingBsCents: z.number().int().min(0).default(0) }), req.body);
    const tenantId = req.user.tenantId;
    if (await prisma.cashShift.findFirst({ where: { tenantId, closedAt: null } })) throw badRequest('Ya hay una caja abierta');
    reply.status(201);
    return prisma.cashShift.create({ data: { tenantId, openedById: req.user.sub, ...body } });
  });

  app.post('/cash/close', cash, async (req) => {
    const body = parse(z.object({ countedUsdCents: z.number().int().min(0), countedBsCents: z.number().int().min(0), note: z.string().max(200).optional() }), req.body);
    const tenantId = req.user.tenantId;
    const shift = await prisma.cashShift.findFirst({ where: { tenantId, closedAt: null } });
    if (!shift) throw badRequest('No hay una caja abierta');
    const s = await summary(tenantId, shift.openedAt);
    const expectedUsdCents = shift.openingUsdCents + s.cashUsdCents;
    const expectedBsCents = shift.openingBsCents + s.cashBsCents;
    const closed = await prisma.cashShift.update({
      where: { id: shift.id },
      data: { closedAt: new Date(), closedById: req.user.sub, ...body, expectedUsdCents, expectedBsCents },
    });
    return { shift: closed, ...s, expectedUsdCents, expectedBsCents, diffUsdCents: body.countedUsdCents - expectedUsdCents, diffBsCents: body.countedBsCents - expectedBsCents };
  });
}
