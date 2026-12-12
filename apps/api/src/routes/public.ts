import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { EVENTS, type PublicMenuDTO } from '@mesaqr/shared';
import { prisma } from '../db.js';
import { env } from '../env.js';
import { correoActivo } from '../services/correo.js';
import { avisarLlamado } from '../services/push.js';
import { HttpError, notFound, parse } from '../http.js';
import { productInclude, toCategoryDTO, toCallDTO, toTenantDTO } from '../mappers.js';
import type { Realtime } from '../realtime.js';
import { candadoMesa, conCandado } from '../candados.js';
import { createOrder, getOrOpenSession, getSessionSummary } from '../services/orders.js';
import { computeBill, createPayment } from '../services/payments.js';
import { leerComprobante } from '../services/comprobante.js';
import { paymentInputSchema } from './payments.js';

export const newOrderSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.string().min(1).max(40),
        qty: z.number().int().min(1).max(50),
        modifierIds: z.array(z.string().max(40)).max(40).default([]),
        removedIngredientIds: z.array(z.string().max(40)).max(40).default([]),
        note: z.string().max(280).optional(),
      }),
    )
    .min(1, 'El pedido está vacío')
    .max(60),
  note: z.string().max(280).optional(),
});

const callSchema = z.object({
  kind: z.enum(['WAITER', 'BILL']),
  message: z.string().trim().max(140).optional(),
});

/** Rutas públicas: las usa el teléfono del cliente tras escanear el QR (sin login). */
export async function publicRoutes(app: FastifyInstance, rt: Realtime) {
  /** soloMesa: menú, pedidos y llamados son solo de mesas reales (no de la cuenta de un delivery). */
  async function tableByToken(qrToken: string, soloMesa = false) {
    const table = await prisma.diningTable.findUnique({ where: { qrToken }, include: { tenant: true } });
    if (!table || !table.active || (soloMesa && table.kind !== 'MESA')) throw notFound('Mesa');
    if (table.tenant.suspended) throw new HttpError(403, 'Este local no está recibiendo pedidos por aquí en este momento. Pídele la carta al mesonero.');
    return table;
  }

  /** Datos de la plataforma para la pantalla de entrada (sin login). */
  app.get('/public/plataforma', async () => ({ whatsapp: env.soporteWhatsapp, email: env.soporteEmail, correo: correoActivo() }));

  app.get<{ Params: { qrToken: string } }>('/public/t/:qrToken', async (req): Promise<PublicMenuDTO> => {
    const table = await tableByToken(req.params.qrToken, true);
    const categories = await prisma.category.findMany({
      where: { tenantId: table.tenantId, active: true },
      orderBy: { sortOrder: 'asc' },
      include: { products: { orderBy: { sortOrder: 'asc' }, include: productInclude } },
    });
    return {
      tenant: toTenantDTO(table.tenant),
      table: { id: table.id, name: table.name, zone: table.zone },
      categories: categories.filter((c) => c.products.length).map((c) => toCategoryDTO(c)),
    };
  });

  // por IP y por mesa: en el WiFi del local todas las mesas comparten la IP, y cada una tiene su cupo
  const limit = (max: number) => ({ config: { rateLimit: { max, timeWindow: '1 minute', keyGenerator: (req: FastifyRequest) => `${req.ip}|${(req.params as { qrToken?: string }).qrToken ?? ''}` } } });

  app.post<{ Params: { qrToken: string } }>('/public/t/:qrToken/orders', limit(30), async (req, reply) => {
    const table = await tableByToken(req.params.qrToken, true);
    const input = parse(newOrderSchema, req.body);
    const order = await createOrder({ tenantId: table.tenantId, tableId: table.id, input, source: 'CUSTOMER', rt });
    reply.status(201);
    return order;
  });

  /** Cuenta de la mesa: todos los pedidos de la sesión abierta y su total. */
  app.get<{ Params: { qrToken: string } }>('/public/t/:qrToken/session', async (req) => {
    const table = await tableByToken(req.params.qrToken);
    return (await getSessionSummary(table.tenantId, table.id)) ?? { id: null, status: null, totalCents: 0, orders: [] };
  });

  /** Cuenta para pagar: total, pagado, por verificar, lo que falta y los métodos del local. */
  app.get<{ Params: { qrToken: string } }>('/public/t/:qrToken/bill', async (req) => {
    const table = await tableByToken(req.params.qrToken);
    return computeBill(table.tenantId, table.id);
  });

  /** El cliente reporta un pago (pago móvil, transferencia, Zelle, Binance) o avisa que paga en efectivo/punto. */
  app.post<{ Params: { qrToken: string } }>('/public/t/:qrToken/payments', { ...limit(20), bodyLimit: 1_500_000 }, async (req, reply) => {
    const table = await tableByToken(req.params.qrToken);
    const { receivedCents: _no, comprobante, ...input } = parse(paymentInputSchema.extend({ comprobante: z.string().max(1_400_000).optional() }), req.body);
    const img = comprobante ? leerComprobante(comprobante) : undefined;
    const p = await createPayment({ tenantId: table.tenantId, tableId: table.id, input, source: 'CUSTOMER', rt, comprobante: img });
    reply.status(201);
    return p;
  });

  /** Llamar al mesonero o pedir la cuenta. */
  app.post<{ Params: { qrToken: string } }>('/public/t/:qrToken/calls', limit(20), async (req, reply) => {
    const table = await tableByToken(req.params.qrToken, true);
    const body = parse(callSchema, req.body);

    // evita spam: un solo llamado pendiente de cada tipo por mesa
    const pending = await prisma.serviceCall.findFirst({
      where: { tenantId: table.tenantId, tableId: table.id, kind: body.kind, status: 'PENDING' },
      include: { table: { select: { name: true, zone: true } } },
    });
    if (pending) return toCallDTO(pending);

    const session = await conCandado(candadoMesa(table.id), (tx) => getOrOpenSession(table.tenantId, table.id, tx));
    if (body.kind === 'BILL') {
      const summary = await getSessionSummary(table.tenantId, table.id);
      if (!summary || summary.totalCents === 0) throw new HttpError(400, 'Todavía no hay consumo en esta mesa');
      await prisma.tableSession.update({ where: { id: session.id }, data: { status: 'BILL_REQUESTED' } });
    }
    const call = await prisma.serviceCall.create({
      data: { tenantId: table.tenantId, tableId: table.id, sessionId: session.id, kind: body.kind, message: body.message || null },
      include: { table: { select: { name: true, zone: true } } },
    });
    const dto = toCallDTO(call);
    rt.toTenant(table.tenantId, EVENTS.callNew, dto);
    void avisarLlamado(table.tenantId, dto);
    rt.toTenant(table.tenantId, EVENTS.tableUpdated, { tableId: table.id });
    reply.status(201);
    return dto;
  });
}
