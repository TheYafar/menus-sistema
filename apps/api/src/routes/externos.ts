import type { FastifyInstance } from 'fastify';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import type { DeliveryZoneDTO, ExternoDTO, MenuOnlineDTO, PedidosOnlineDTO, SeguimientoDTO } from '@mesaqr/shared';
import { prisma } from '../db.js';
import { localPorLink } from '../services/locales.js';
import { badRequest, forbidden, notFound, parse, requireRole } from '../http.js';
import { orderInclude, productInclude, toCategoryDTO, toOrderDTO, toTenantDTO } from '../mappers.js';
import type { Realtime } from '../realtime.js';
import { crearPedidoExterno } from '../services/externos.js';
import { computeBill, createPayment } from '../services/payments.js';
import { leerComprobante } from '../services/comprobante.js';
import { avisarEntregaAsignada } from '../services/push.js';
import { paymentInputSchema } from './payments.js';
import { newOrderSchema } from './public.js';
import { EVENTS } from '@mesaqr/shared';
import QRCode from 'qrcode';
import { env } from '../env.js';

const datosSchema = z.object({
  type: z.enum(['RETIRO', 'DELIVERY']),
  customerName: z.string().trim().min(2, 'Escribe el nombre del cliente').max(60),
  customerPhone: z.string().trim().max(30).nullable().optional(),
  address: z.string().trim().max(200).nullable().optional(),
  addressRef: z.string().trim().max(200).nullable().optional(),
  zoneId: z.string().max(40).nullable().optional(),
  payNote: z.string().trim().max(140).nullable().optional(),
});

const zonaSchema = z.object({
  name: z.string().trim().min(2, 'Escribe el nombre de la zona').max(50),
  feeCents: z.number().int().min(0).max(1_000_000),
  driverPayCents: z.number().int().min(0).max(1_000_000).optional(),
  active: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(10_000).optional(),
});

const toZona = (z: { id: string; name: string; feeCents: number; driverPayCents: number; active: boolean; sortOrder: number }): DeliveryZoneDTO => ({
  id: z.id, name: z.name, feeCents: z.feeCents, driverPayCents: z.driverPayCents, active: z.active, sortOrder: z.sortOrder,
});

/** Número de WhatsApp solo con dígitos y con código de país (0414… → 58414…). */
export function normalizarWhatsapp(n?: string | null) {
  const d = (n ?? '').replace(/\D/g, '');
  if (!d) return null;
  if (d.startsWith('0')) return `58${d.slice(1)}`;
  return d;
}

const ACTIVOS = ['RECEIVED', 'PREPARING', 'READY', 'ON_THE_WAY'] as const;

/** Pedidos para llevar con su cuenta. */
async function conCuenta(rows: Prisma.OrderGetPayload<{ include: typeof orderIncludeExterno }>[]): Promise<ExternoDTO[]> {
  return Promise.all(rows.map(async (o) => {
    const bill = await computeBill(o.tenantId, o.tableId!, o.sessionId ?? undefined);
    return {
      order: toOrderDTO(o),
      trackToken: o.table!.qrToken,
      paidCents: bill.paidCents,
      pendingCents: bill.pendingCents,
      remainingCents: o.status === 'CANCELLED' ? 0 : bill.remainingCents,
    };
  }));
}
const orderIncludeExterno = { ...orderInclude, table: { select: { name: true, qrToken: true } } } satisfies Prisma.OrderInclude;

export async function externoRoutes(app: FastifyInstance, rt: Realtime) {
  const staff = { onRequest: [app.authenticate] };
  const admin = { onRequest: [app.authenticate], preHandler: [requireRole('OWNER', 'MANAGER')] };
  const despacho = { onRequest: [app.authenticate], preHandler: [requireRole('OWNER', 'MANAGER', 'CASHIER')] };

  /**
   * Pedidos para llevar en curso: los que no se han entregado o no se han pagado (de las últimas 36 h).
   * El repartidor solo ve los delivery suyos y los que nadie ha tomado.
   */
  app.get<{ Querystring: { scope?: 'active' | 'today' } }>('/externos', staff, async (req) => {
    const { tenantId, role, sub } = req.user;
    if (!['OWNER', 'MANAGER', 'CASHIER', 'DRIVER'].includes(role)) throw forbidden();
    const desde = new Date(Date.now() - 36 * 3600_000);
    const base: Prisma.OrderWhereInput = { tenantId, type: { not: 'MESA' }, createdAt: { gte: desde } };
    const where: Prisma.OrderWhereInput =
      role === 'DRIVER'
        ? {
            ...base, type: 'DELIVERY',
            OR: req.query.scope === 'today'
              ? [{ driverId: sub, status: { not: 'CANCELLED' } }, { driverId: null, status: { in: [...ACTIVOS] } }]
              : [{ driverId: sub, status: { in: [...ACTIVOS] } }, { driverId: null, status: { in: [...ACTIVOS] } }],
          }
        : req.query.scope === 'today'
          ? base
          : { ...base, OR: [{ status: { in: [...ACTIVOS] } }, { status: 'DELIVERED', session: { status: { not: 'CLOSED' } } }] };
    const rows = await prisma.order.findMany({ where, include: orderIncludeExterno, orderBy: { createdAt: 'asc' }, take: 200 });
    return conCuenta(rows);
  });

  /** Caja o el encargado anotan un pedido que llegó por WhatsApp, llamada o en el mostrador. */
  app.post('/externos', despacho, async (req, reply) => {
    const body = parse(newOrderSchema.extend({ ...datosSchema.shape, channel: z.enum(['WHATSAPP', 'LLAMADA', 'MOSTRADOR']) }), req.body);
    const { items, note, ...datos } = body;
    const r = await crearPedidoExterno({ tenantId: req.user.tenantId, datos, input: { items, note }, source: 'WAITER', userId: req.user.sub, rt });
    reply.status(201);
    return r;
  });

  /** Repartidores del local (para asignar). */
  app.get('/externos/repartidores', despacho, async (req) => {
    const rows = await prisma.user.findMany({ where: { tenantId: req.user.tenantId, role: 'DRIVER', active: true }, select: { id: true, name: true }, orderBy: { name: 'asc' } });
    const activos = await prisma.order.groupBy({ by: ['driverId'], where: { tenantId: req.user.tenantId, type: 'DELIVERY', status: { in: [...ACTIVOS] }, driverId: { not: null } }, _count: true });
    return rows.map((u) => ({ ...u, enCurso: activos.find((a) => a.driverId === u.id)?._count ?? 0 }));
  });

  /** Asignar (o quitar) el repartidor de un delivery. El repartidor puede tomarlo él mismo. */
  app.patch<{ Params: { id: string } }>('/externos/:id/repartidor', staff, async (req) => {
    const { tenantId, role, sub } = req.user;
    let { driverId } = parse(z.object({ driverId: z.string().max(40).nullable() }), req.body);
    const o = await prisma.order.findFirst({ where: { id: req.params.id, tenantId } });
    if (!o) throw notFound('Pedido');
    if (o.type !== 'DELIVERY') throw badRequest('Solo los pedidos de delivery llevan repartidor');
    if (role === 'DRIVER') {
      // el repartidor solo puede tomar uno libre (para él) o soltar uno suyo que no ha salido
      if (driverId && driverId !== sub) throw forbidden();
      if (driverId && o.driverId && o.driverId !== sub) throw badRequest('Otro repartidor ya lo tomó');
      if (!driverId && o.driverId !== sub) throw forbidden();
      if (!driverId && o.status === 'ON_THE_WAY') throw badRequest('Ya saliste con este pedido');
    } else if (!['OWNER', 'MANAGER', 'CASHIER'].includes(role)) {
      throw forbidden();
    }
    if (driverId) {
      const d = await prisma.user.findFirst({ where: { id: driverId, tenantId, role: 'DRIVER', active: true } });
      if (!d) throw badRequest('Ese repartidor no existe');
    } else driverId = null;
    const upd = await prisma.order.update({ where: { id: o.id }, data: { driverId }, include: orderInclude });
    const dto = toOrderDTO(upd);
    rt.toTenant(tenantId, EVENTS.orderUpdated, dto);
    if (driverId && driverId !== sub) void avisarEntregaAsignada(tenantId, dto, driverId);
    return dto;
  });

  /**
   * El repartidor anota lo que cobró al entregar (efectivo, punto, pago móvil…).
   * Queda "por verificar": la caja lo confirma cuando el repartidor entrega el dinero.
   */
  app.post<{ Params: { id: string } }>('/externos/:id/cobrado', { ...staff, bodyLimit: 1_500_000 }, async (req, reply) => {
    const { tenantId, role, sub } = req.user;
    if (role !== 'DRIVER') throw forbidden('Desde caja se cobra con el botón Cobrar');
    const o = await prisma.order.findFirst({ where: { id: req.params.id, tenantId, type: 'DELIVERY' } });
    if (!o || !o.tableId) throw notFound('Pedido');
    if (o.driverId !== sub) throw forbidden('Este pedido no es tuyo');
    const { comprobante, ...input } = parse(paymentInputSchema.omit({ receivedCents: true }).extend({ comprobante: z.string().max(1_400_000).optional() }), req.body);
    const img = comprobante ? leerComprobante(comprobante) : undefined;
    const yo = await prisma.user.findUniqueOrThrow({ where: { id: sub }, select: { name: true } });
    const p = await createPayment({
      tenantId, tableId: o.tableId,
      input: { ...input, payerName: `Repartidor: ${yo.name}`.slice(0, 60), reference: input.reference || `ENTREGA-${o.number}` },
      source: 'CUSTOMER', rt, comprobante: img,
    });
    reply.status(201);
    return p;
  });

  // ---------- Configuración: link de pedidos, retiro, delivery y zonas ----------
  app.get('/pedidos-online', despacho, async (req): Promise<PedidosOnlineDTO> => {
    const t = await prisma.tenant.findUniqueOrThrow({ where: { id: req.user.tenantId }, include: { zones: { orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] } } });
    return { onlineEnabled: t.onlineEnabled, pickupEnabled: t.pickupEnabled, deliveryEnabled: t.deliveryEnabled, whatsapp: t.whatsapp, zones: t.zones.map(toZona) };
  });

  /** QR del link de pedidos (para imprimirlo o ponerlo en el mostrador), o del link del equipo (?para=equipo). */
  app.get<{ Querystring: { para?: string } }>('/externos/qr.svg', despacho, async (req, reply) => {
    const t = await prisma.tenant.findUniqueOrThrow({ where: { id: req.user.tenantId }, select: { slug: true } });
    const ruta = req.query.para === 'equipo' ? 'equipo' : 'p';
    reply.header('cache-control', 'no-cache'); // cambia si el local cambia su link
    const svg = await QRCode.toString(`${env.publicWebUrl.replace(/\/$/, '')}/${ruta}/${t.slug}`, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
    reply.type('image/svg+xml');
    return svg;
  });

  app.put('/pedidos-online', admin, async (req) => {
    const body = parse(
      z.object({ onlineEnabled: z.boolean(), pickupEnabled: z.boolean(), deliveryEnabled: z.boolean(), whatsapp: z.string().trim().max(30).nullable().optional() }),
      req.body,
    );
    const whatsapp = normalizarWhatsapp(body.whatsapp);
    if (whatsapp && (whatsapp.length < 10 || whatsapp.length > 15)) throw badRequest('El número de WhatsApp no parece válido (ej. 0414-555-1234)');
    if (body.onlineEnabled && !body.pickupEnabled && !body.deliveryEnabled) throw badRequest('Activa retiro, delivery o ambos');
    await prisma.tenant.update({ where: { id: req.user.tenantId }, data: { ...body, whatsapp } });
    return { ok: true };
  });

  app.post('/zonas', admin, async (req, reply) => {
    const body = parse(zonaSchema, req.body);
    const count = await prisma.deliveryZone.count({ where: { tenantId: req.user.tenantId } });
    if (count >= 60) throw badRequest('Máximo 60 zonas');
    const z = await prisma.deliveryZone.create({ data: { ...body, driverPayCents: body.driverPayCents ?? body.feeCents, sortOrder: body.sortOrder ?? count, tenantId: req.user.tenantId } });
    reply.status(201);
    return toZona(z);
  });

  app.patch<{ Params: { id: string } }>('/zonas/:id', admin, async (req) => {
    const body = parse(zonaSchema.partial(), req.body);
    const r = await prisma.deliveryZone.updateMany({ where: { id: req.params.id, tenantId: req.user.tenantId }, data: body });
    if (!r.count) throw notFound('Zona');
    return toZona(await prisma.deliveryZone.findUniqueOrThrow({ where: { id: req.params.id } }));
  });

  app.delete<{ Params: { id: string } }>('/zonas/:id', admin, async (req) => {
    const r = await prisma.deliveryZone.deleteMany({ where: { id: req.params.id, tenantId: req.user.tenantId } });
    if (!r.count) throw notFound('Zona');
    return { ok: true };
  });

  // ---------- Público: link de pedidos y seguimiento ----------
  const limit = (max: number, timeWindow = '1 minute') => ({ config: { rateLimit: { max, timeWindow } } });

  async function negocio(slug: string) {
    const l = await localPorLink(slug); // también acepta un link anterior del local
    const t = l && await prisma.tenant.findUnique({ where: { id: l.id }, include: { zones: { where: { active: true }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] } } });
    if (!t) throw notFound('Local');
    return t;
  }

  app.get<{ Params: { slug: string } }>('/public/l/:slug', async (req): Promise<MenuOnlineDTO> => {
    const t = await negocio(req.params.slug);
    const categories = t.suspended ? [] : await prisma.category.findMany({
      where: { tenantId: t.id, active: true },
      orderBy: { sortOrder: 'asc' },
      include: { products: { orderBy: { sortOrder: 'asc' }, include: productInclude } },
    });
    return {
      tenant: toTenantDTO(t),
      abierto: t.onlineEnabled && !t.suspended && (t.pickupEnabled || t.deliveryEnabled),
      pickupEnabled: t.pickupEnabled,
      deliveryEnabled: t.deliveryEnabled,
      whatsapp: t.whatsapp,
      zones: t.zones.map((z) => ({ id: z.id, name: z.name, feeCents: z.feeCents })),
      categories: categories.filter((c) => c.products.length).map((c) => toCategoryDTO(c)),
    };
  });

  app.post<{ Params: { slug: string } }>('/public/l/:slug/orders', limit(10), async (req, reply) => {
    const t = await negocio(req.params.slug);
    const body = parse(newOrderSchema.extend(datosSchema.shape), req.body);
    const { items, note, ...datos } = body;
    const r = await crearPedidoExterno({ tenantId: t.id, datos: { ...datos, channel: 'ONLINE' }, input: { items, note }, source: 'CUSTOMER', rt, publico: true });
    reply.status(201);
    return r;
  });

  app.get<{ Params: { token: string } }>('/public/seguimiento/:token', async (req): Promise<SeguimientoDTO> => {
    const mesa = await prisma.diningTable.findUnique({ where: { qrToken: req.params.token }, include: { tenant: true } });
    if (!mesa || mesa.kind === 'MESA') throw notFound('Pedido');
    const orders = await prisma.order.findMany({ where: { tableId: mesa.id }, include: orderInclude, orderBy: { createdAt: 'asc' } });
    const bill = await computeBill(mesa.tenantId, mesa.id, orders[0]?.sessionId ?? undefined);
    return { tenant: toTenantDTO(mesa.tenant), whatsapp: mesa.tenant.whatsapp, tableId: mesa.id, orders: orders.map(toOrderDTO), bill };
  });
}
