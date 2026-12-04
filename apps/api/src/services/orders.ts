import { EVENTS, type NewOrderInput, type OrderSource } from '@mesaqr/shared';
import { prisma } from '../db.js';
import { cleanNote, priceOrder, type PricingProduct } from '../domain/pricing.js';
import { costOf } from '@mesaqr/shared';
import { HttpError } from '../http.js';
import { orderInclude, toOrderDTO } from '../mappers.js';
import type { Realtime } from '../realtime.js';
import { afterStockChange, deductForOrder } from './inventory.js';

export interface ExtraExterno {
  type: 'RETIRO' | 'DELIVERY';
  channel: string;
  customerName: string;
  customerPhone: string | null;
  address: string | null;
  addressRef: string | null;
  zoneName: string | null;
  deliveryFeeCents: number;
  /** lo que gana el repartidor por esta entrega */
  driverPayCents?: number;
  payNote: string | null;
}

/** Máximo de pedidos que una misma mesa puede enviar por minuto desde el QR. */
export const CUSTOMER_ORDERS_PER_MINUTE = 5;

/** Devuelve la cuenta abierta de la mesa o la crea. */
export async function getOrOpenSession(tenantId: string, tableId: string) {
  const open = await prisma.tableSession.findFirst({
    where: { tenantId, tableId, status: { in: ['OPEN', 'BILL_REQUESTED'] } },
    orderBy: { openedAt: 'desc' },
  });
  return open ?? prisma.tableSession.create({ data: { tenantId, tableId } });
}

export async function createOrder(opts: {
  tenantId: string;
  tableId: string;
  input: NewOrderInput;
  source: OrderSource;
  userId?: string;
  rt: Realtime;
  /** Pedido para llevar (retiro o delivery): datos del cliente; el costo del delivery se suma al total. */
  externo?: ExtraExterno;
}) {
  const { tenantId, tableId, input, source, userId, rt, externo } = opts;

  if (source === 'CUSTOMER' && !externo) {
    const since = new Date(Date.now() - 60_000);
    const recent = await prisma.order.count({ where: { tenantId, tableId, source: 'CUSTOMER', createdAt: { gte: since } } });
    if (recent >= CUSTOMER_ORDERS_PER_MINUTE) {
      throw new HttpError(429, 'Demasiados pedidos seguidos desde esta mesa. Espera un momento o llama al mesonero.');
    }
  }

  const productIds = [...new Set(input.items.map((i) => i.productId))];
  const rows = await prisma.product.findMany({
    where: { tenantId, id: { in: productIds } },
    include: { groups: { include: { modifiers: true } }, ingredients: { include: { inventoryItem: { select: { costCents: true } } } } },
  });
  const products = new Map<string, PricingProduct>(rows.map((p) => [p.id, p]));
  const priced = priceOrder(input.items, products);
  // costo de cada renglón con el costo de HOY de los insumos (queda congelado en el pedido)
  const rowsById = new Map(rows.map((p) => [p.id, p]));
  const costoDe = (it: (typeof priced.items)[number]) => {
    const removed = new Set(it.modifiers.filter((m) => m.ingredientId).map((m) => m.ingredientId));
    const per = (rowsById.get(it.productId)?.ingredients ?? [])
      .filter((i) => i.inventoryItem && i.qtyMilli > 0 && !removed.has(i.id))
      .reduce((s, i) => s + costOf(i.qtyMilli, i.inventoryItem!.costCents), 0);
    return per * it.qty;
  };

  const session = await getOrOpenSession(tenantId, tableId);

  let touchedStock = false;
  const order = await prisma.$transaction(async (tx) => {
    const tenant = await tx.tenant.update({
      where: { id: tenantId },
      data: { orderSeq: { increment: 1 } },
      select: { orderSeq: true, rateBsCents: true },
    });
    // un pedido nuevo reabre la cuenta si ya la habían pedido
    if (session.status === 'BILL_REQUESTED') {
      await tx.tableSession.update({ where: { id: session.id }, data: { status: 'OPEN' } });
    }
    const created = await tx.order.create({
      data: {
        tenantId,
        number: tenant.orderSeq,
        sessionId: session.id,
        tableId,
        source,
        note: cleanNote(input.note),
        totalCents: priced.totalCents + (externo?.deliveryFeeCents ?? 0),
        ...(externo ?? {}),
        rateBsCents: tenant.rateBsCents,
        createdByUserId: userId ?? null,
        items: {
          create: priced.items.map((it) => ({
            productId: it.productId,
            name: it.name,
            qty: it.qty,
            unitPriceCents: it.unitPriceCents,
            totalCents: it.totalCents,
            note: it.note,
            station: it.station,
            costCents: costoDe(it),
            modifiers: {
              create: it.modifiers.map((m) => ({
                modifierId: m.modifierId,
                ingredientId: m.ingredientId ?? null,
                groupName: m.groupName,
                name: m.name,
                kind: m.kind,
                priceCents: m.priceCents,
              })),
            },
          })),
        },
      },
      include: orderInclude,
    });
    const touched = await deductForOrder(
      tx,
      tenantId,
      created.id,
      priced.items.map((it) => ({ productId: it.productId, qty: it.qty, removedIngredientIds: it.modifiers.filter((m) => m.ingredientId).map((m) => m.ingredientId!) })),
      userId,
    );
    touchedStock = touched.length > 0;
    return created;
  });

  if (touchedStock) await afterStockChange(tenantId, rt);
  const dto = toOrderDTO(order);
  rt.toTenant(tenantId, EVENTS.orderNew, dto);
  rt.toTable(tableId, EVENTS.orderNew, dto);
  rt.toTenant(tenantId, EVENTS.tableUpdated, { tableId });
  return dto;
}

/** Pedidos y total de la cuenta abierta de una mesa. */
export async function getSessionSummary(tenantId: string, tableId: string) {
  const session = await prisma.tableSession.findFirst({
    where: { tenantId, tableId, status: { in: ['OPEN', 'BILL_REQUESTED'] } },
    orderBy: { openedAt: 'desc' },
    include: { orders: { include: orderInclude, orderBy: { createdAt: 'asc' } } },
  });
  if (!session) return null;
  const orders = session.orders.map(toOrderDTO);
  const bruto = orders.filter((o) => o.status !== 'CANCELLED').reduce((s, o) => s + o.totalCents, 0);
  const totalCents = Math.max(0, bruto - session.discountCents);
  return { id: session.id, status: session.status, openedAt: session.openedAt.toISOString(), totalCents, discountCents: session.discountCents, orders };
}
