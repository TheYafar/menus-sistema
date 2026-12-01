import type { Prisma } from '@prisma/client';
import { EVENTS } from '@mesaqr/shared';
import { prisma } from '../db.js';
import type { Realtime } from '../realtime.js';

type Tx = Prisma.TransactionClient;

/**
 * Descuenta del inventario lo que consume un pedido, según los ingredientes de cada producto
 * enlazados a insumos. Los ingredientes que el cliente quitó NO se descuentan.
 * Debe llamarse dentro de la misma transacción que crea el pedido.
 */
export async function deductForOrder(
  tx: Tx,
  tenantId: string,
  orderId: string,
  items: { productId: string; qty: number; removedIngredientIds: string[] }[],
  userId?: string,
): Promise<string[]> {
  const productIds = [...new Set(items.map((i) => i.productId))];
  const ingredients = await tx.productIngredient.findMany({
    where: { productId: { in: productIds }, inventoryItemId: { not: null }, qtyMilli: { gt: 0 }, product: { tenantId } },
  });
  if (!ingredients.length) return [];

  const usage = new Map<string, number>();
  for (const it of items) {
    const removed = new Set(it.removedIngredientIds);
    for (const ing of ingredients) {
      if (ing.productId !== it.productId || removed.has(ing.id)) continue;
      usage.set(ing.inventoryItemId!, (usage.get(ing.inventoryItemId!) ?? 0) + ing.qtyMilli * it.qty);
    }
  }
  for (const [itemId, qty] of usage) {
    await tx.inventoryItem.update({ where: { id: itemId }, data: { stockMilli: { decrement: qty } } });
    await tx.stockMovement.create({ data: { tenantId, itemId, type: 'SALE', qtyMilli: -qty, orderId, userId: userId ?? null } });
  }
  return [...usage.keys()];
}

/** Devuelve al inventario lo descontado por un pedido (al cancelarlo). Es idempotente. */
export async function returnForOrder(tx: Tx, tenantId: string, orderId: string, userId?: string): Promise<string[]> {
  const already = await tx.stockMovement.count({ where: { tenantId, orderId, type: 'RETURN' } });
  if (already) return [];
  const sales = await tx.stockMovement.findMany({ where: { tenantId, orderId, type: 'SALE' } });
  for (const m of sales) {
    await tx.inventoryItem.update({ where: { id: m.itemId }, data: { stockMilli: { increment: -m.qtyMilli } } });
    await tx.stockMovement.create({
      data: { tenantId, itemId: m.itemId, type: 'RETURN', qtyMilli: -m.qtyMilli, orderId, userId: userId ?? null, note: 'Pedido cancelado' },
    });
  }
  return sales.map((m) => m.itemId);
}

/**
 * Marca "agotado" los productos cuyos ingredientes obligatorios (no removibles) no alcanzan
 * para una unidad, y reactiva los que el sistema había apagado cuando vuelve a haber stock.
 * No toca los productos que el encargado apagó a mano.
 */
export async function refreshAvailability(tenantId: string): Promise<boolean> {
  const products = await prisma.product.findMany({
    where: { tenantId, OR: [{ autoDisabled: true }, { ingredients: { some: { inventoryItemId: { not: null } } } }] },
    include: { ingredients: { include: { inventoryItem: true } } },
  });
  let changed = false;
  for (const p of products) {
    const short = p.ingredients.some(
      (i) => !i.removable && i.inventoryItem && i.inventoryItem.active && i.qtyMilli > 0 && i.inventoryItem.stockMilli < i.qtyMilli,
    );
    if (short && p.available) {
      await prisma.product.update({ where: { id: p.id }, data: { available: false, autoDisabled: true } });
      changed = true;
    } else if (!short && p.autoDisabled) {
      await prisma.product.update({ where: { id: p.id }, data: { available: true, autoDisabled: false } });
      changed = true;
    }
  }
  return changed;
}

/** Tras un cambio de stock: recalcula disponibilidad y avisa en tiempo real. */
export async function afterStockChange(tenantId: string, rt: Realtime) {
  const changed = await refreshAvailability(tenantId);
  rt.toTenant(tenantId, EVENTS.inventoryUpdated, {});
  if (changed) rt.toTenant(tenantId, EVENTS.menuUpdated, {});
}
