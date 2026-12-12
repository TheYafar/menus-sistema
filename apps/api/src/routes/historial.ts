/**
 * Historial de pedidos: todos los pedidos (mesa, para retirar y delivery) con filtros, y el
 * detalle de cada uno con su cuenta, los pagos y lo que pasó (para verlo o imprimir el recibo).
 *
 * El cobro es el de la CUENTA del pedido: en una mesa, la cuenta reúne todos los pedidos de esa
 * visita; en los pedidos para llevar, la cuenta es solo ese pedido.
 * Lo ven el propietario, el encargado y caja.
 */
import type { FastifyInstance } from 'fastify';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import {
  ORDER_STATUS_LABEL, PAYMENT_METHODS, fmtUsd, temaCatalogo,
  type DetallePedidoDTO, type CobroPedido, type HistorialDTO, type HistorialItemDTO, type HitoPedidoDTO, type PaymentMethodKind,
} from '@mesaqr/shared';
import { prisma } from '../db.js';
import { notFound, parse, requireRole } from '../http.js';
import { orderInclude, toOrderDTO } from '../mappers.js';
import { toPaymentDTO } from '../services/payments.js';
import { desdeDia, sumarDias, validarRango } from '../services/reports.js';

const POR_PAGINA = 40;

const filtrosSchema = z.object({
  desde: z.string().optional(),
  hasta: z.string().optional(),
  tipo: z.enum(['MESA', 'RETIRO', 'DELIVERY']).optional(),
  cobro: z.enum(['PAGADO', 'PARCIAL', 'POR_COBRAR', 'CANCELADO']).optional(),
  q: z.string().trim().max(60).optional(),
  pagina: z.coerce.number().int().min(0).max(10_000).default(0),
});

interface Cuenta { totalCents: number; paidCents: number; metodos: Set<PaymentMethodKind> }

/** Total y pagado de cada cuenta (en pocas consultas, aunque sean miles de pedidos). */
async function cuentas(tenantId: string, sessionIds: string[]) {
  const mapa = new Map<string, Cuenta>();
  for (let i = 0; i < sessionIds.length; i += 5000) {
    const ids = sessionIds.slice(i, i + 5000);
    const [pedidos, sesiones, pagos] = await Promise.all([
      prisma.order.groupBy({ by: ['sessionId'], where: { tenantId, sessionId: { in: ids }, status: { not: 'CANCELLED' } }, _sum: { totalCents: true } }),
      prisma.tableSession.findMany({ where: { tenantId, id: { in: ids } }, select: { id: true, discountCents: true } }),
      prisma.payment.groupBy({ by: ['sessionId', 'kind'], where: { tenantId, sessionId: { in: ids }, status: 'VERIFIED' }, _sum: { appliedUsdCents: true } }),
    ]);
    const bruto = new Map(pedidos.map((p) => [p.sessionId!, p._sum.totalCents ?? 0]));
    for (const s of sesiones) mapa.set(s.id, { totalCents: Math.max(0, (bruto.get(s.id) ?? 0) - s.discountCents), paidCents: 0, metodos: new Set() });
    for (const p of pagos) {
      const c = mapa.get(p.sessionId);
      if (!c) continue;
      c.paidCents += p._sum.appliedUsdCents ?? 0;
      c.metodos.add(p.kind);
    }
  }
  return mapa;
}

function estadoCobro(status: string, c: Cuenta | undefined): CobroPedido {
  if (status === 'CANCELLED') return 'CANCELADO';
  if (!c) return 'POR_COBRAR';
  if (c.paidCents >= c.totalCents) return 'PAGADO';
  return c.paidCents > 0 ? 'PARCIAL' : 'POR_COBRAR';
}

function busqueda(q: string): Prisma.OrderWhereInput {
  const n = /^#?\d{1,9}$/.test(q) ? Number(q.replace('#', '')) : null;
  const tel = q.replace(/\D/g, '');
  const i = { contains: q, mode: 'insensitive' as const };
  return {
    OR: [
      ...(n !== null ? [{ number: n }] : []),
      { customerName: i },
      ...(tel.length >= 4 ? [{ customerPhone: { contains: tel } }] : []),
      { table: { name: i } },
      { items: { some: { name: i } } },
      { createdBy: { name: i } },
      { driver: { name: i } },
    ],
  };
}

const resumenItems = (items: { qty: number; name: string }[]) => {
  const MAX = 4;
  const t = items.slice(0, MAX).map((i) => `${i.qty}× ${i.name}`).join(', ');
  return items.length > MAX ? `${t} y ${items.length - MAX} más` : t;
};

const ORIGEN: Record<string, string> = { ONLINE: 'por el link del menú', WHATSAPP: 'por WhatsApp', LLAMADA: 'por llamada', MOSTRADOR: 'en el mostrador' };

export async function historialRoutes(app: FastifyInstance) {
  const ver = { onRequest: [app.authenticate], preHandler: [requireRole('OWNER', 'MANAGER', 'CASHIER')] };

  app.get('/historial', ver, async (req): Promise<HistorialDTO> => {
    const f = parse(filtrosSchema, req.query);
    const { desde, hasta } = validarRango(f.desde, f.hasta);
    const { tenantId } = req.user;
    const where: Prisma.OrderWhereInput = {
      tenantId,
      createdAt: { gte: desdeDia(desde), lt: desdeDia(sumarDias(hasta, 1)) },
      ...(f.tipo ? { type: f.tipo } : {}),
      ...(f.cobro === 'CANCELADO' ? { status: 'CANCELLED' } : f.cobro ? { status: { not: 'CANCELLED' } } : {}),
      ...(f.q ? busqueda(f.q) : {}),
    };
    // primero lo liviano de TODOS los que cumplen el filtro (para los totales y el filtro de cobro)…
    const todos = await prisma.order.findMany({
      where, orderBy: [{ createdAt: 'desc' }, { number: 'desc' }],
      select: { id: true, sessionId: true, status: true, type: true, totalCents: true },
    });
    const mapa = await cuentas(tenantId, [...new Set(todos.map((o) => o.sessionId).filter((s): s is string => !!s))]);
    const cobroDe = (o: { status: string; sessionId: string | null }) => estadoCobro(o.status, o.sessionId ? mapa.get(o.sessionId) : undefined);
    const filtrados = f.cobro ? todos.filter((o) => cobroDe(o) === f.cobro) : todos;
    const validos = filtrados.filter((o) => o.status !== 'CANCELLED');

    // …y el detalle solo de esta página
    const pagina = filtrados.slice(f.pagina * POR_PAGINA, (f.pagina + 1) * POR_PAGINA);
    const filas = await prisma.order.findMany({ where: { id: { in: pagina.map((o) => o.id) } }, include: orderInclude });
    const porId = new Map(filas.map((o) => [o.id, o]));
    const pedidos: HistorialItemDTO[] = pagina.map((p) => {
      const o = porId.get(p.id)!;
      const c = o.sessionId ? mapa.get(o.sessionId) : undefined;
      return {
        id: o.id, number: o.number, createdAt: o.createdAt.toISOString(), type: o.type, status: o.status,
        source: o.source, channel: (o.channel as HistorialItemDTO['channel']) ?? null,
        tableName: o.type === 'MESA' ? (o.table?.name ?? null) : null,
        customerName: o.customerName, customerPhone: o.customerPhone, zoneName: o.zoneName,
        resumen: resumenItems(o.items), unidades: o.items.reduce((s, i) => s + i.qty, 0),
        totalCents: o.totalCents, rateBsCents: o.rateBsCents,
        cobro: cobroDe(o), metodos: c ? [...c.metodos] : [],
        createdByName: o.createdBy?.name ?? null, driverName: o.driver?.name ?? null,
      };
    });
    return {
      desde, hasta,
      resumen: {
        pedidos: filtrados.length,
        totalUsdCents: validos.reduce((s, o) => s + o.totalCents, 0),
        mesa: validos.filter((o) => o.type === 'MESA').length,
        retiro: validos.filter((o) => o.type === 'RETIRO').length,
        delivery: validos.filter((o) => o.type === 'DELIVERY').length,
        cancelados: filtrados.length - validos.length,
      },
      pedidos,
      hayMas: filtrados.length > (f.pagina + 1) * POR_PAGINA,
    };
  });

  app.get<{ Params: { id: string } }>('/historial/:id', ver, async (req): Promise<DetallePedidoDTO> => {
    const { tenantId } = req.user;
    const o = await prisma.order.findFirst({ where: { id: req.params.id, tenantId }, include: orderInclude });
    if (!o) throw notFound('Pedido');
    const [tenant, sesion] = await Promise.all([
      prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { name: true, logoUrl: true, catalogo: true } }),
      o.sessionId ? prisma.tableSession.findFirst({
        where: { id: o.sessionId, tenantId },
        include: {
          orders: { select: { id: true, number: true, totalCents: true, status: true, createdAt: true }, orderBy: { createdAt: 'asc' } },
          payments: { include: { table: { select: { name: true } }, comprobante: { select: { id: true } } }, orderBy: { createdAt: 'asc' } },
        },
      }) : null,
    ]);
    const idsUsuarios = [...new Set([o.cancelledById, ...(sesion?.payments.flatMap((p) => [p.createdById, p.verifiedById]) ?? [])].filter((x): x is string => !!x))];
    const usuarios = new Map((await prisma.user.findMany({ where: { tenantId, id: { in: idsUsuarios } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
    const nombre = (id: string | null) => (id ? usuarios.get(id) ?? null : null);

    let cuenta: DetallePedidoDTO['cuenta'] = null;
    let cobro: CobroPedido = o.status === 'CANCELLED' ? 'CANCELADO' : 'POR_COBRAR';
    if (sesion) {
      const subtotalCents = sesion.orders.filter((x) => x.status !== 'CANCELLED').reduce((s, x) => s + x.totalCents, 0);
      const totalCents = Math.max(0, subtotalCents - sesion.discountCents);
      const paidCents = sesion.payments.filter((p) => p.status === 'VERIFIED').reduce((s, p) => s + p.appliedUsdCents, 0);
      const pendingCents = sesion.payments.filter((p) => p.status === 'REPORTED').reduce((s, p) => s + p.appliedUsdCents, 0);
      cobro = estadoCobro(o.status, { totalCents, paidCents, metodos: new Set() });
      cuenta = {
        pedidos: sesion.orders.map((x) => ({ id: x.id, number: x.number, totalCents: x.totalCents, status: x.status, createdAt: x.createdAt.toISOString() })),
        subtotalCents, discountCents: sesion.discountCents, discountNote: sesion.discountNote, totalCents,
        paidCents, pendingCents, remainingCents: Math.max(0, totalCents - paidCents),
        payments: sesion.payments.map((p) => ({ ...toPaymentDTO(p), verifiedByName: nombre(p.verifiedById), createdByName: nombre(p.createdById) })),
        abiertaAt: sesion.openedAt.toISOString(), cerradaAt: sesion.closedAt?.toISOString() ?? null,
      };
    }

    // lo que pasó, en orden
    const hitos: HitoPedidoDTO[] = [];
    const quien = o.source === 'WAITER' ? `lo tomó ${o.createdBy?.name ?? 'el personal'}`
      : o.channel && ORIGEN[o.channel] ? ORIGEN[o.channel] : o.type === 'MESA' ? 'desde el QR de la mesa' : 'por el link del menú';
    hitos.push({ at: o.createdAt.toISOString(), texto: `Pedido #${o.number} recibido · ${quien}`, tipo: 'pedido' });
    if (o.outAt) hitos.push({ at: o.outAt.toISOString(), texto: `Salió a entregar${o.driver ? ` con ${o.driver.name}` : ''}`, tipo: 'entrega' });
    if (o.deliveredAt) hitos.push({ at: o.deliveredAt.toISOString(), texto: o.type === 'RETIRO' ? 'Entregado al cliente' : 'Entregado', tipo: 'entrega' });
    else if (o.status === 'DELIVERED') hitos.push({ at: o.updatedAt.toISOString(), texto: o.type === 'MESA' ? 'Servido en la mesa' : 'Entregado', tipo: 'entrega' });
    else if (o.status !== 'CANCELLED') hitos.push({ at: o.updatedAt.toISOString(), texto: `Estado: ${ORDER_STATUS_LABEL[o.status]}`, tipo: 'cocina' });
    if (o.status === 'CANCELLED') {
      hitos.push({ at: o.updatedAt.toISOString(), texto: `Cancelado${o.cancelReason ? `: “${o.cancelReason}”` : ''}${nombre(o.cancelledById) ? ` (por ${nombre(o.cancelledById)})` : ''}`, tipo: 'cancelado' });
    }
    for (const p of sesion?.payments ?? []) {
      const que = `${PAYMENT_METHODS[p.kind].label} ${fmtUsd(p.appliedUsdCents)}`;
      if (p.source === 'CUSTOMER') hitos.push({ at: p.createdAt.toISOString(), texto: `El cliente reportó ${que}`, tipo: 'pago' });
      if (p.status === 'VERIFIED') {
        const por = nombre(p.verifiedById) ?? nombre(p.createdById);
        hitos.push({ at: (p.verifiedAt ?? p.createdAt).toISOString(), texto: `${p.source === 'CUSTOMER' ? 'Pago verificado' : 'Cobrado'}: ${que}${por ? ` (${por})` : ''}`, tipo: 'pago' });
      } else if (p.status === 'REJECTED') {
        hitos.push({ at: (p.verifiedAt ?? p.createdAt).toISOString(), texto: `Pago rechazado: ${que}${p.rejectReason ? ` · “${p.rejectReason}”` : ''}`, tipo: 'cancelado' });
      }
    }
    if (sesion?.closedAt) hitos.push({ at: sesion.closedAt.toISOString(), texto: 'Cuenta cerrada', tipo: 'pago' });
    hitos.sort((a, b) => a.at.localeCompare(b.at));

    const tema = temaCatalogo(tenant.catalogo);
    return {
      order: toOrderDTO(o),
      local: { name: tenant.name, logoUrl: tenant.logoUrl, direccion: tema.direccion, instagram: tema.instagram },
      cobro, cuenta, cancelledByName: nombre(o.cancelledById), hitos,
    };
  });
}
