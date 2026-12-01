import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { InventoryItemDTO, StockMovementDTO } from '@mesaqr/shared';
import { prisma } from '../db.js';
import { badRequest, notFound, parse, requireRole } from '../http.js';
import type { Realtime } from '../realtime.js';
import { afterStockChange } from '../services/inventory.js';

const itemSchema = z.object({
  name: z.string().trim().min(1).max(60),
  unit: z.enum(['UNIT', 'KG', 'L']),
  category: z.string().trim().max(40).nullable().optional(),
  minStockMilli: z.number().int().min(0).max(1_000_000_000).default(0),
  costCents: z.number().int().min(0).max(100_000_00).default(0),
  active: z.boolean().optional(),
  /** Stock inicial (solo al crear) */
  initialStockMilli: z.number().int().min(0).max(1_000_000_000).optional(),
});

const movementSchema = z.object({
  itemId: z.string().min(1),
  type: z.enum(['PURCHASE', 'WASTE', 'ADJUST']),
  /** PURCHASE/WASTE: cantidad positiva. ADJUST: el stock contado (nuevo total). */
  qtyMilli: z.number().int().min(0).max(1_000_000_000),
  /** Costo total de la compra en centavos USD (actualiza el costo promedio) */
  costCents: z.number().int().min(0).max(100_000_000).optional(),
  note: z.string().trim().max(140).optional(),
});

export async function inventoryRoutes(app: FastifyInstance, rt: Realtime) {
  // Solo propietario y encargado: el inventario tiene costos y valor del negocio.
  const view = { onRequest: [app.authenticate], preHandler: [requireRole('OWNER', 'MANAGER')] };
  const admin = { onRequest: [app.authenticate], preHandler: [requireRole('OWNER', 'MANAGER')] };

  /** Costos y márgenes: solo los ve el propietario. */
  const seesCost = (role: string) => role === 'OWNER';

  app.get('/inventory', view, async (req): Promise<InventoryItemDTO[]> => {
    const items = await prisma.inventoryItem.findMany({
      where: { tenantId: req.user.tenantId },
      orderBy: [{ active: 'desc' }, { name: 'asc' }],
      include: { _count: { select: { ingredients: true } } },
    });
    return items.map((i) => ({
      id: i.id, name: i.name, unit: i.unit, category: i.category, stockMilli: i.stockMilli,
      minStockMilli: i.minStockMilli, costCents: seesCost(req.user.role) ? i.costCents : null, active: i.active, usedIn: i._count.ingredients,
    }));
  });

  app.post('/inventory', admin, async (req, reply) => {
    const { initialStockMilli, ...body } = parse(itemSchema, req.body);
    if (!seesCost(req.user.role)) body.costCents = 0;
    const tenantId = req.user.tenantId;
    const item = await prisma.inventoryItem.create({ data: { ...body, tenantId, stockMilli: initialStockMilli ?? 0 } });
    if (initialStockMilli) {
      await prisma.stockMovement.create({ data: { tenantId, itemId: item.id, type: 'ADJUST', qtyMilli: initialStockMilli, userId: req.user.sub, note: 'Stock inicial' } });
    }
    await afterStockChange(tenantId, rt);
    reply.status(201);
    return item;
  });

  app.patch<{ Params: { id: string } }>('/inventory/:id', admin, async (req) => {
    const { initialStockMilli: _ignored, ...body } = parse(itemSchema.partial(), req.body);
    if (!seesCost(req.user.role)) delete body.costCents;
    const r = await prisma.inventoryItem.updateMany({ where: { id: req.params.id, tenantId: req.user.tenantId }, data: body });
    if (!r.count) throw notFound('Insumo');
    await afterStockChange(req.user.tenantId, rt);
    return prisma.inventoryItem.findUnique({ where: { id: req.params.id } });
  });

  app.delete<{ Params: { id: string } }>('/inventory/:id', admin, async (req, reply) => {
    const r = await prisma.inventoryItem.deleteMany({ where: { id: req.params.id, tenantId: req.user.tenantId } });
    if (!r.count) throw notFound('Insumo');
    await afterStockChange(req.user.tenantId, rt);
    reply.status(204);
  });

  /** Compra, merma o ajuste por conteo. */
  app.post('/inventory/movements', view, async (req, reply) => {
    const body = parse(movementSchema, req.body);
    const tenantId = req.user.tenantId;
    const item = await prisma.inventoryItem.findFirst({ where: { id: body.itemId, tenantId } });
    if (!item) throw notFound('Insumo');

    let delta: number;
    if (body.type === 'PURCHASE') {
      if (body.qtyMilli <= 0) throw badRequest('La cantidad comprada debe ser mayor que cero');
      delta = body.qtyMilli;
    } else if (body.type === 'WASTE') {
      if (body.qtyMilli <= 0) throw badRequest('La merma debe ser mayor que cero');
      delta = -body.qtyMilli;
    } else {
      delta = body.qtyMilli - item.stockMilli; // ADJUST: lo contado menos lo que decía el sistema
    }

    // costo promedio ponderado (solo compras con costo y stock no negativo)
    let costCents = item.costCents;
    if (body.type === 'PURCHASE' && body.costCents != null && body.qtyMilli > 0) {
      const prevStock = Math.max(0, item.stockMilli);
      const prevValue = (prevStock * item.costCents) / 1000;
      costCents = Math.round(((prevValue + body.costCents) * 1000) / (prevStock + body.qtyMilli));
    }

    const [, mv] = await prisma.$transaction([
      prisma.inventoryItem.update({ where: { id: item.id }, data: { stockMilli: { increment: delta }, costCents } }),
      prisma.stockMovement.create({
        data: { tenantId, itemId: item.id, type: body.type, qtyMilli: delta, costCents: body.costCents ?? null, note: body.note ?? null, userId: req.user.sub },
      }),
    ]);
    await afterStockChange(tenantId, rt);
    reply.status(201);
    return mv;
  });

  app.get<{ Querystring: { itemId?: string } }>('/inventory/movements', view, async (req): Promise<StockMovementDTO[]> => {
    const rows = await prisma.stockMovement.findMany({
      where: { tenantId: req.user.tenantId, ...(req.query.itemId ? { itemId: req.query.itemId } : {}) },
      include: { item: { select: { name: true, unit: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return rows.map((m) => ({
      id: m.id, itemId: m.itemId, itemName: m.item.name, unit: m.item.unit, type: m.type, qtyMilli: m.qtyMilli,
      costCents: seesCost(req.user.role) ? m.costCents : null, note: m.note, createdAt: m.createdAt.toISOString(),
    }));
  });
}
