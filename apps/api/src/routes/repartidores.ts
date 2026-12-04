/**
 * Pago a repartidores: cada entrega guarda lo que gana el repartidor (según la zona); aquí se ve
 * cuánto se le debe a cada uno y se le "liquida" (opcionalmente sacando el dinero de la gaveta).
 */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { DriverPayout } from '@prisma/client';
import type { LiquidacionDTO, PagoRepartidoresDTO, RepartidorCuentaDTO } from '@mesaqr/shared';
import { prisma } from '../db.js';
import { HttpError, badRequest, notFound, parse, requireRole } from '../http.js';
import { requireShift } from '../services/cash.js';

const toLiquidacion = (p: DriverPayout): LiquidacionDTO => ({
  id: p.id, driverId: p.driverId, driverName: p.driverName, entregas: p.entregas,
  ganadoCents: p.ganadoCents, ajusteCents: p.ajusteCents, totalCents: p.totalCents, note: p.note,
  desdeCaja: !!p.cashMovementId, byName: p.byName, createdAt: p.createdAt.toISOString(),
});

/** Entregas hechas y aún sin pagar al repartidor. */
const porPagar = (tenantId: string, driverId?: string) => ({
  tenantId, type: 'DELIVERY' as const, status: 'DELIVERED' as const, payoutId: null,
  ...(driverId ? { driverId } : { driverId: { not: null } }),
});

export async function repartidorRoutes(app: FastifyInstance) {
  const pagan = { onRequest: [app.authenticate], preHandler: [requireRole('OWNER', 'MANAGER', 'CASHIER')] };
  const admin = { onRequest: [app.authenticate], preHandler: [requireRole('OWNER', 'MANAGER')] };
  const driver = { onRequest: [app.authenticate], preHandler: [requireRole('DRIVER')] };

  app.get('/repartidores/pagos', pagan, async (req): Promise<PagoRepartidoresDTO> => {
    const tenantId = req.user.tenantId;
    const [drivers, pendientes, liquidaciones] = await Promise.all([
      prisma.user.findMany({ where: { tenantId, role: 'DRIVER' }, select: { id: true, name: true, active: true }, orderBy: { name: 'asc' } }),
      prisma.order.findMany({ where: porPagar(tenantId), orderBy: { deliveredAt: 'asc' }, take: 2000 }),
      prisma.driverPayout.findMany({ where: { tenantId }, orderBy: { createdAt: 'desc' }, take: 30 }),
    ]);
    const cuentas: RepartidorCuentaDTO[] = drivers.map((d) => {
      const entregas = pendientes.filter((o) => o.driverId === d.id).map((o) => ({
        orderId: o.id, number: o.number, customerName: o.customerName, zoneName: o.zoneName,
        deliveredAt: o.deliveredAt?.toISOString() ?? null, driverPayCents: o.driverPayCents,
      }));
      return { driverId: d.id, driverName: d.name, active: d.active, entregas, totalCents: entregas.reduce((s, e) => s + e.driverPayCents, 0) };
    });
    return {
      // los inactivos solo aparecen si todavía se les debe algo
      porPagar: cuentas.filter((c) => c.active || c.entregas.length),
      liquidaciones: liquidaciones.map(toLiquidacion),
    };
  });

  /** Corregir lo que gana el repartidor por una entrega (p. ej. un pedido sin zona). */
  app.patch<{ Params: { id: string } }>('/repartidores/entregas/:id', pagan, async (req) => {
    const { driverPayCents } = parse(z.object({ driverPayCents: z.number().int().min(0).max(1_000_000) }), req.body);
    const r = await prisma.order.updateMany({ where: { id: req.params.id, tenantId: req.user.tenantId, type: 'DELIVERY', payoutId: null }, data: { driverPayCents } });
    if (!r.count) throw notFound('Entrega sin pagar');
    return { ok: true };
  });

  /** Pagarle al repartidor las entregas elegidas. */
  app.post<{ Params: { id: string } }>('/repartidores/:id/liquidar', pagan, async (req, reply) => {
    const tenantId = req.user.tenantId;
    const body = parse(z.object({
      orderIds: z.array(z.string().max(40)).min(1, 'No hay entregas por pagar').max(2000),
      ajusteCents: z.number().int().min(-1_000_000).max(1_000_000).default(0),
      note: z.string().trim().max(140).optional(),
      desdeCaja: z.boolean().default(false),
    }), req.body);
    const d = await prisma.user.findFirst({ where: { id: req.params.id, tenantId, role: 'DRIVER' } });
    if (!d) throw notFound('Repartidor');

    const payout = await prisma.$transaction(async (tx) => {
      const orders = await tx.order.findMany({ where: { ...porPagar(tenantId, d.id), id: { in: body.orderIds } } });
      if (orders.length !== new Set(body.orderIds).size) throw new HttpError(409, 'Alguna de esas entregas ya se pagó o cambió. Recarga la lista.');
      const ganado = orders.reduce((s, o) => s + o.driverPayCents, 0);
      const total = ganado + body.ajusteCents;
      if (total < 0) throw badRequest('El ajuste no puede dejar el pago en negativo');
      let cashMovementId: string | null = null;
      if (body.desdeCaja && total > 0) {
        const shift = await requireShift(tenantId);
        const m = await tx.cashMovement.create({
          data: { tenantId, shiftId: shift.id, userId: req.user.sub, type: 'GASTO', currency: 'USD', amountCents: total, concept: `Pago a repartidor ${d.name} (${orders.length} ${orders.length === 1 ? 'entrega' : 'entregas'})`.slice(0, 120) },
        });
        cashMovementId = m.id;
      }
      const p = await tx.driverPayout.create({
        data: {
          tenantId, driverId: d.id, driverName: d.name, entregas: orders.length, ganadoCents: ganado,
          ajusteCents: body.ajusteCents, totalCents: total, note: body.note || null, cashMovementId, byName: req.user.name,
        },
      });
      // solo las que siguen sin pagar (si dos personas liquidan a la vez, una falla)
      const r = await tx.order.updateMany({ where: { id: { in: orders.map((o) => o.id) }, payoutId: null }, data: { payoutId: p.id } });
      if (r.count !== orders.length) throw new HttpError(409, 'Alguna de esas entregas ya se pagó. Recarga la lista.');
      return p;
    });
    reply.status(201);
    return toLiquidacion(payout);
  });

  /** Deshacer una liquidación hecha por error (las entregas vuelven a quedar por pagar). */
  app.delete<{ Params: { id: string } }>('/repartidores/liquidaciones/:id', admin, async (req) => {
    const p = await prisma.driverPayout.findFirst({ where: { id: req.params.id, tenantId: req.user.tenantId } });
    if (!p) throw notFound('Liquidación');
    await prisma.$transaction(async (tx) => {
      await tx.order.updateMany({ where: { payoutId: p.id }, data: { payoutId: null } });
      if (p.cashMovementId) await tx.cashMovement.updateMany({ where: { id: p.cashMovementId, tenantId: p.tenantId }, data: { voided: true } });
      await tx.driverPayout.delete({ where: { id: p.id } });
    });
    return { ok: true };
  });

  /** El repartidor ve lo que lleva ganado y lo que le han pagado. */
  app.get('/repartidores/mis-ganancias', driver, async (req) => {
    const tenantId = req.user.tenantId;
    const pend = await prisma.order.findMany({ where: porPagar(tenantId, req.user.sub), select: { driverPayCents: true } });
    const ult = await prisma.driverPayout.findMany({ where: { tenantId, driverId: req.user.sub }, orderBy: { createdAt: 'desc' }, take: 5 });
    return {
      porCobrarCents: pend.reduce((s, o) => s + o.driverPayCents, 0),
      entregasPorCobrar: pend.length,
      liquidaciones: ult.map(toLiquidacion),
    };
  });
}
