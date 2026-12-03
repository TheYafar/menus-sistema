import type { FastifyInstance } from 'fastify';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { CANCEL_ROLES, EVENTS } from '@mesaqr/shared';
import { prisma } from '../db.js';
import { badRequest, forbidden, notFound, parse, requireRole } from '../http.js';
import { orderInclude, toCallDTO, toOrderDTO } from '../mappers.js';
import type { Realtime } from '../realtime.js';
import { createOrder } from '../services/orders.js';
import { avisarPedidoListo, cerrarLlamado, cerrarPedidoListo } from '../services/push.js';
import { afterStockChange, returnForOrder } from '../services/inventory.js';
import { newOrderSchema } from './public.js';

export async function orderRoutes(app: FastifyInstance, rt: Realtime) {
  const staff = { onRequest: [app.authenticate] };

  /** Pedidos activos (no entregados ni cancelados) + los cerrados de las últimas horas. */
  app.get<{ Querystring: { scope?: 'active' | 'today' } }>('/orders', staff, async (req) => {
    const tenantId = req.user.tenantId;
    const scope = req.query.scope ?? 'active';
    const where: Prisma.OrderWhereInput =
      scope === 'active'
        ? { tenantId, status: { in: ['RECEIVED', 'PREPARING', 'READY'] } }
        : { tenantId, createdAt: { gte: new Date(Date.now() - 18 * 3600_000) } };
    const orders = await prisma.order.findMany({
      where,
      include: orderInclude,
      orderBy: { createdAt: 'asc' },
      take: 300,
    });
    return orders.map(toOrderDTO);
  });

  /** El mesonero toma un pedido para una mesa. */
  app.post(
    '/orders',
    { onRequest: [app.authenticate], preHandler: [requireRole('OWNER', 'MANAGER', 'CASHIER', 'WAITER')] },
    async (req, reply) => {
      const body = parse(newOrderSchema.extend({ tableId: z.string().min(1) }), req.body);
      const table = await prisma.diningTable.findFirst({ where: { id: body.tableId, tenantId: req.user.tenantId } });
      if (!table) throw notFound('Mesa');
      const order = await createOrder({
        tenantId: req.user.tenantId,
        tableId: table.id,
        input: body,
        source: 'WAITER',
        userId: req.user.sub,
        rt,
      });
      reply.status(201);
      return order;
    },
  );

  app.patch<{ Params: { id: string } }>('/orders/:id/status', staff, async (req) => {
    const { status, reason } = parse(
      z.object({ status: z.enum(['RECEIVED', 'PREPARING', 'READY', 'DELIVERED', 'CANCELLED']), reason: z.string().trim().max(200).optional() }),
      req.body,
    );
    const tenantId = req.user.tenantId;
    // la cocina marca "Listo"; entregar en la mesa lo marca el mesonero (o caja, encargado, dueño)
    if (status === 'DELIVERED' && req.user.role === 'KITCHEN') throw forbidden('Lo marca el mesonero al llevarlo a la mesa');
    if (status === 'CANCELLED') {
      // Cancelar: solo propietario, encargado y cajero, y siempre con motivo (queda registrado).
      if (!CANCEL_ROLES.includes(req.user.role)) throw forbidden('Solo el propietario, el encargado o el cajero pueden cancelar pedidos');
      if (!reason || reason.length < 3) throw badRequest('Escribe el motivo de la cancelación');
      const prev = await prisma.order.findFirst({ where: { id: req.params.id, tenantId } });
      if (!prev) throw notFound('Pedido');
      if (prev.status === 'CANCELLED') throw badRequest('Este pedido ya estaba cancelado');
    }
    const r = await prisma.order.updateMany({
      where: { id: req.params.id, tenantId },
      data: { status, ...(status === 'CANCELLED' ? { cancelReason: reason, cancelledById: req.user.sub } : {}) },
    });
    if (!r.count) throw notFound('Pedido');
    if (status === 'CANCELLED') {
      const back = await prisma.$transaction((tx) => returnForOrder(tx, tenantId, req.params.id, req.user.sub));
      if (back.length) await afterStockChange(tenantId, rt);
    }
    const order = await prisma.order.findUniqueOrThrow({ where: { id: req.params.id }, include: orderInclude });
    const dto = toOrderDTO(order);
    rt.toTenant(tenantId, EVENTS.orderUpdated, dto);
    // aviso al teléfono del mesonero: pedido listo para llevar (y se quita al entregarlo)
    if (status === 'READY') void avisarPedidoListo(tenantId, dto);
    else if (status === 'DELIVERED' || status === 'CANCELLED') void cerrarPedidoListo(tenantId, dto);
    if (order.tableId) {
      rt.toTable(order.tableId, EVENTS.orderUpdated, dto);
      rt.toTenant(tenantId, EVENTS.tableUpdated, { tableId: order.tableId });
    }
    return dto;
  });

  /** Llamados pendientes: "llamar al mesonero" y "pedir la cuenta". */
  app.get('/calls', staff, async (req) => {
    const calls = await prisma.serviceCall.findMany({
      where: { tenantId: req.user.tenantId, status: 'PENDING' },
      include: { table: { select: { name: true, zone: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return calls.map(toCallDTO);
  });

  app.patch<{ Params: { id: string } }>('/calls/:id/attend', staff, async (req) => {
    const tenantId = req.user.tenantId;
    const r = await prisma.serviceCall.updateMany({
      where: { id: req.params.id, tenantId },
      data: { status: 'ATTENDED', attendedAt: new Date() },
    });
    if (!r.count) throw notFound('Llamado');
    const call = await prisma.serviceCall.findUniqueOrThrow({ where: { id: req.params.id }, include: { table: { select: { name: true, zone: true } } } });
    const dto = toCallDTO(call);
    rt.toTenant(tenantId, EVENTS.callUpdated, dto);
    rt.toTable(call.tableId, EVENTS.callUpdated, dto);
    void cerrarLlamado(tenantId, dto);
    return dto;
  });
}
