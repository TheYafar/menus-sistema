import type { FastifyInstance } from 'fastify';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { CANCEL_ROLES, EVENTS } from '@mesaqr/shared';
import { prisma } from '../db.js';
import { HttpError, badRequest, forbidden, notFound, parse, requireRole } from '../http.js';
import { orderInclude, toCallDTO, toOrderDTO } from '../mappers.js';
import type { Realtime } from '../realtime.js';
import { createOrder } from '../services/orders.js';
import { avisarPedidoListo, cerrarLlamado, cerrarPedidoListo } from '../services/push.js';
import { afterStockChange, returnForOrder } from '../services/inventory.js';
import { avisarClienteWhatsapp, eventoDe } from '../services/whatsapp.js';
import { newOrderSchema } from './public.js';

export async function orderRoutes(app: FastifyInstance, rt: Realtime) {
  const staff = { onRequest: [app.authenticate] };

  /** Pedidos activos (no entregados ni cancelados) + los cerrados de las últimas horas. */
  app.get<{ Querystring: { scope?: 'active' | 'today' } }>('/orders', staff, async (req) => {
    const tenantId = req.user.tenantId;
    const scope = req.query.scope ?? 'active';
    const where: Prisma.OrderWhereInput =
      scope === 'active'
        ? { tenantId, status: { in: ['RECEIVED', 'PREPARING', 'READY', 'ON_THE_WAY'] } }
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
      const table = await prisma.diningTable.findFirst({ where: { id: body.tableId, tenantId: req.user.tenantId, kind: 'MESA' } });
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
      z.object({ status: z.enum(['RECEIVED', 'PREPARING', 'READY', 'ON_THE_WAY', 'DELIVERED', 'CANCELLED']), reason: z.string().trim().max(200).optional() }),
      req.body,
    );
    const { tenantId, role, sub } = req.user;
    const prev = await prisma.order.findFirst({ where: { id: req.params.id, tenantId } });
    if (!prev) throw notFound('Pedido');
    // la cocina marca "Listo"; entregar lo marca el mesonero (mesa), el repartidor (delivery) o caja (retiro)
    if ((status === 'DELIVERED' || status === 'ON_THE_WAY') && role === 'KITCHEN') throw forbidden('Lo marca quien lo entrega');
    if (status === 'ON_THE_WAY' && prev.type !== 'DELIVERY') throw badRequest('Solo los pedidos de delivery salen "en camino"');
    if (role === 'DRIVER') {
      // el repartidor solo marca "Salí" y "Entregado" en sus deliverys (si nadie lo tenía, se lo queda)
      if (prev.type !== 'DELIVERY' || (status !== 'ON_THE_WAY' && status !== 'DELIVERED')) throw forbidden('Solo puedes marcar tus entregas');
      if (prev.driverId && prev.driverId !== sub) throw forbidden('Este pedido lo lleva otro repartidor');
      if (prev.status === 'CANCELLED') throw badRequest('Este pedido fue cancelado');
    }
    if (status === 'CANCELLED') {
      // Cancelar: solo propietario, encargado y cajero, y siempre con motivo (queda registrado).
      if (!CANCEL_ROLES.includes(role)) throw forbidden('Solo el propietario, el encargado o el cajero pueden cancelar pedidos');
      if (!reason || reason.length < 3) throw badRequest('Escribe el motivo de la cancelación');
      if (prev.status === 'CANCELLED') throw badRequest('Este pedido ya estaba cancelado');
    }
    const ahora = new Date();
    // solo si nadie lo cambió mientras tanto: dos personas tocando el mismo pedido a la vez
    // (cancelar dos veces, dos repartidores tomándolo) no hacen el cambio dos veces
    const cambio = await prisma.order.updateMany({
      where: { id: prev.id, status: prev.status, driverId: prev.driverId },
      data: {
        status,
        ...(status === 'CANCELLED' ? { cancelReason: reason, cancelledById: sub } : {}),
        ...(status === 'ON_THE_WAY' ? { outAt: ahora } : {}),
        ...(status === 'DELIVERED' && prev.type !== 'MESA' ? { deliveredAt: ahora, ...(prev.type === 'DELIVERY' && !prev.outAt ? { outAt: ahora } : {}) } : {}),
        ...(role === 'DRIVER' && !prev.driverId ? { driverId: sub } : {}),
      },
    });
    if (!cambio.count) {
      throw new HttpError(409, status === 'CANCELLED' ? 'Este pedido ya estaba cancelado' : 'Alguien más acaba de cambiar este pedido. Revisa cómo quedó.');
    }
    if (status === 'CANCELLED') {
      const back = await prisma.$transaction((tx) => returnForOrder(tx, tenantId, req.params.id, sub));
      if (back.length) await afterStockChange(tenantId, rt);
    }
    const order = await prisma.order.findUniqueOrThrow({ where: { id: req.params.id }, include: orderInclude });
    const dto = toOrderDTO(order);
    rt.toTenant(tenantId, EVENTS.orderUpdated, dto);
    // aviso al teléfono de quien lo lleva: pedido listo (y se quita al entregarlo o al salir)
    if (status === 'READY') void avisarPedidoListo(tenantId, dto);
    else if (status === 'ON_THE_WAY' || status === 'DELIVERED' || status === 'CANCELLED') void cerrarPedidoListo(tenantId, dto);
    // WhatsApp automático al cliente de un pedido para llevar (si el local lo activó)
    const aviso = prev.status !== status ? eventoDe(dto) : null;
    if (aviso && order.tableId) {
      const t = await prisma.diningTable.findUnique({ where: { id: order.tableId }, select: { qrToken: true } });
      if (t) void avisarClienteWhatsapp(tenantId, dto, aviso, t.qrToken);
    }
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
