/**
 * Mucha gente a la vez: pedidos simultáneos del mismo producto con las mismas opciones, pagos y
 * caja al mismo tiempo. Lo que se busca: que nada se duplique, se pierda ni se cruce.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { TableDTO } from '@mesaqr/shared';
import { buildApp } from '../src/app';
import { prisma } from '../src/db';

let app: FastifyInstance;
const uid = Math.random().toString(36).slice(2, 8);
let n = 0;
const auth = (t: string) => ({ authorization: `Bearer ${t}` });

beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

async function negocio(mesas = 20) {
  n++;
  const r = (await app.inject({ method: 'POST', url: '/api/auth/register', payload: { businessName: `Carga ${n}`, name: 'Dueño', email: `carga-${uid}-${n}@test.com`, password: 'secreta123' } })).json();
  const token = r.token as string;
  const h = auth(token);
  await app.inject({ method: 'PUT', url: '/api/tenant/rate', headers: h, payload: { rateBsCents: 24550 } });
  await app.inject({ method: 'PUT', url: '/api/payment-methods', headers: h, payload: [{ kind: 'EFECTIVO_USD', enabled: true, details: {} }] });
  await app.inject({ method: 'POST', url: '/api/tables/bulk', headers: h, payload: { count: mesas } });
  const tables = (await app.inject({ method: 'GET', url: '/api/tables', headers: h })).json() as TableDTO[];
  const cat = (await app.inject({ method: 'POST', url: '/api/categories', headers: h, payload: { name: 'Hamburguesas' } })).json();
  return { token, h, tables, cat, tenantId: r.tenant.id as string, slug: r.tenant.slug as string };
}

/** Hamburguesa con un grupo "Término" y un extra de queso. */
async function hamburguesa(b: Awaited<ReturnType<typeof negocio>>, ingredients?: unknown[]) {
  const p = (await app.inject({
    method: 'POST', url: '/api/products', headers: b.h,
    payload: {
      categoryId: b.cat.id, name: 'Hamburguesa', priceCents: 650,
      groups: [
        { name: 'Término', kind: 'CHOOSE', required: true, maxSelect: 1, modifiers: [{ name: 'Media', priceCents: 0 }, { name: 'Bien cocida', priceCents: 0 }] },
        { name: 'Extras', kind: 'ADD', maxSelect: 3, modifiers: [{ name: 'Queso', priceCents: 100 }, { name: 'Tocineta', priceCents: 150 }] },
      ],
      ...(ingredients ? { ingredients } : {}),
    },
  })).json();
  const mods = p.groups.flatMap((g: { modifiers: { id: string; name: string }[] }) => g.modifiers) as { id: string; name: string }[];
  const id = (name: string) => mods.find((m) => m.name === name)!.id;
  return { id: p.id as string, media: id('Media'), queso: id('Queso'), tocineta: id('Tocineta') };
}

const sesionesAbiertas = (tableId: string) => prisma.tableSession.count({ where: { tableId, status: { in: ['OPEN', 'BILL_REQUESTED'] } } });

describe('muchos pedidos a la vez', () => {
  it('60 pedidos simultáneos del mismo producto: números únicos, totales exactos, sin cruces de mesa', async () => {
    const b = await negocio(20);
    const h = await hamburguesa(b);
    // 20 mesas × 3 personas pidiendo exactamente lo mismo al mismo tiempo (desde el QR)
    const pedidos = b.tables.flatMap((t) => [0, 1, 2].map(() => app.inject({
      method: 'POST', url: `/api/public/t/${t.qrToken}/orders`,
      payload: { items: [{ productId: h.id, qty: 2, modifierIds: [h.media, h.queso], note: 'sin cebolla' }] },
    }).then((r) => ({ mesa: t.id, r }))));
    const res = await Promise.all(pedidos);
    expect(res.map((x) => x.r.statusCode)).toEqual(res.map(() => 201));

    const orders = res.map((x) => ({ mesa: x.mesa, o: x.r.json() }));
    const numeros = orders.map((x) => x.o.number);
    expect(new Set(numeros).size).toBe(60);
    expect(Math.max(...numeros)).toBe(60);
    for (const { mesa, o } of orders) {
      expect(o.tableId).toBe(mesa);
      expect(o.totalCents).toBe(2 * (650 + 100));
      expect(o.items).toHaveLength(1);
      expect(o.items[0].modifiers.map((m: { name: string }) => m.name).sort()).toEqual(['Media', 'Queso']);
    }
    // cada mesa tiene UNA sola cuenta abierta con sus 3 pedidos, y la cuenta suma bien
    for (const t of b.tables) {
      expect(await sesionesAbiertas(t.id)).toBe(1);
      const s = (await app.inject({ method: 'GET', url: `/api/public/t/${t.qrToken}/session` })).json();
      expect(s.orders).toHaveLength(3);
      expect(s.totalCents).toBe(3 * 1500);
      expect(s.orders.every((o: { tableId: string }) => o.tableId === t.id)).toBe(true);
    }
  });

  it('la primera ronda de una mesa llega de varios teléfonos a la vez: una sola cuenta', async () => {
    const b = await negocio(3);
    const h = await hamburguesa(b);
    for (const t of b.tables) {
      const res = await Promise.all([0, 1, 2, 3, 4].map(() => app.inject({
        method: 'POST', url: `/api/public/t/${t.qrToken}/orders`,
        payload: { items: [{ productId: h.id, qty: 1, modifierIds: [h.media] }] },
      })));
      expect(res.every((r) => r.statusCode === 201)).toBe(true);
      expect(await sesionesAbiertas(t.id)).toBe(1);
      const ses = new Set(res.map((r) => r.json().sessionId ?? null));
      const enBd = await prisma.order.findMany({ where: { tableId: t.id }, select: { sessionId: true } });
      expect(new Set(enBd.map((o) => o.sessionId)).size).toBe(1);
      void ses;
    }
  });

  it('el mesonero y los clientes piden a la misma mesa a la vez', async () => {
    const b = await negocio(1);
    const h = await hamburguesa(b);
    const t = b.tables[0];
    const res = await Promise.all([
      ...[0, 1, 2, 3].map(() => app.inject({ method: 'POST', url: '/api/orders', headers: b.h, payload: { tableId: t.id, items: [{ productId: h.id, qty: 1, modifierIds: [h.media] }] } })),
      ...[0, 1, 2].map(() => app.inject({ method: 'POST', url: `/api/public/t/${t.qrToken}/orders`, payload: { items: [{ productId: h.id, qty: 1, modifierIds: [h.media] }] } })),
    ]);
    expect(res.every((r) => r.statusCode === 201)).toBe(true);
    expect(await sesionesAbiertas(t.id)).toBe(1);
    const s = (await app.inject({ method: 'GET', url: `/api/tables/${t.id}/session`, headers: b.h })).json();
    expect(s.orders).toHaveLength(7);
    expect(s.totalCents).toBe(7 * 650);
  });

  it('el inventario cuadra exacto con 40 pedidos a la vez y no vende lo que no hay', async () => {
    const b = await negocio(20);
    const mk = async (name: string, initialStockMilli: number) =>
      (await app.inject({ method: 'POST', url: '/api/inventory', headers: b.h, payload: { name, unit: 'UNIT', initialStockMilli, minStockMilli: 0, costCents: 10 } })).json();
    const pan = await mk('Pan', 30_000); // 30 panes
    const carne = await mk('Carne', 1000_000);
    const h = await hamburguesa(b, [
      { name: 'Pan', removable: false, inventoryItemId: pan.id, qtyMilli: 1000 },
      { name: 'Carne', removable: false, inventoryItemId: carne.id, qtyMilli: 1000 },
    ]);
    // 40 pedidos de 1 hamburguesa, solo hay pan para 30
    const res = await Promise.all(b.tables.flatMap((t) => [0, 1].map(() => app.inject({
      method: 'POST', url: `/api/public/t/${t.qrToken}/orders`,
      payload: { items: [{ productId: h.id, qty: 1, modifierIds: [h.media] }] },
    }))));
    const ok = res.filter((r) => r.statusCode === 201).length;
    const stock = async (id: string) => (await prisma.inventoryItem.findUniqueOrThrow({ where: { id } })).stockMilli;
    expect(ok).toBe(30);
    expect(res.filter((r) => r.statusCode !== 201).every((r) => r.statusCode === 409)).toBe(true);
    expect(await stock(pan.id)).toBe(0);
    expect(await stock(carne.id)).toBe(1000_000 - 30_000);
    // lo vendido coincide con los movimientos
    const ventas = await prisma.stockMovement.aggregate({ where: { itemId: pan.id, type: 'SALE' }, _sum: { qtyMilli: true } });
    expect(ventas._sum.qtyMilli).toBe(-30_000);
    // los rechazados no gastan número: la numeración queda 1..30 sin huecos
    const nums = (await prisma.order.findMany({ where: { tenantId: b.tenantId }, select: { number: true } })).map((o) => o.number).sort((x, y) => x - y);
    expect(nums).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
  });

  it('cancelar el mismo pedido dos veces a la vez devuelve el inventario una sola vez', async () => {
    const b = await negocio(1);
    const pan = (await app.inject({ method: 'POST', url: '/api/inventory', headers: b.h, payload: { name: 'Pan', unit: 'UNIT', initialStockMilli: 10_000, minStockMilli: 0, costCents: 10 } })).json();
    const h = await hamburguesa(b, [{ name: 'Pan', removable: false, inventoryItemId: pan.id, qtyMilli: 1000 }]);
    const o = (await app.inject({ method: 'POST', url: '/api/orders', headers: b.h, payload: { tableId: b.tables[0].id, items: [{ productId: h.id, qty: 3, modifierIds: [h.media] }] } })).json();
    const res = await Promise.all([0, 1, 2, 3].map(() => app.inject({ method: 'PATCH', url: `/api/orders/${o.id}/status`, headers: b.h, payload: { status: 'CANCELLED', reason: 'Se fue el cliente' } })));
    expect(res.filter((r) => r.statusCode === 200)).toHaveLength(1);
    expect((await prisma.inventoryItem.findUniqueOrThrow({ where: { id: pan.id } })).stockMilli).toBe(10_000);
    expect(await prisma.stockMovement.count({ where: { orderId: o.id, type: 'RETURN' } })).toBe(1);
  });
});

describe('caja y pagos a la vez', () => {
  it('dos cajeros abren la caja al mismo tiempo: un solo turno', async () => {
    const b = await negocio(1);
    const res = await Promise.all([0, 1, 2, 3].map(() => app.inject({ method: 'POST', url: '/api/cash/open', headers: b.h, payload: { openingUsdCents: 0, openingBsCents: 0 } })));
    expect(res.filter((r) => r.statusCode === 201)).toHaveLength(1);
    expect(await prisma.cashShift.count({ where: { tenantId: b.tenantId, closedAt: null } })).toBe(1);
  });

  it('verificar el mismo pago dos veces a la vez: se cuenta una sola vez', async () => {
    const b = await negocio(1);
    const h = await hamburguesa(b);
    await app.inject({ method: 'POST', url: '/api/cash/open', headers: b.h, payload: { openingUsdCents: 0, openingBsCents: 0 } });
    const t = b.tables[0];
    await app.inject({ method: 'POST', url: `/api/public/t/${t.qrToken}/orders`, payload: { items: [{ productId: h.id, qty: 2, modifierIds: [h.media] }] } });
    const p = await app.inject({ method: 'POST', url: `/api/public/t/${t.qrToken}/payments`, payload: { kind: 'EFECTIVO_USD' } });
    expect(p.statusCode).toBe(201);
    const res = await Promise.all([0, 1, 2].map(() => app.inject({ method: 'PATCH', url: `/api/payments/${p.json().id}/verify`, headers: b.h, payload: {} })));
    expect(res.filter((r) => r.statusCode === 200)).toHaveLength(1);
    const cur = (await app.inject({ method: 'GET', url: '/api/cash/current', headers: b.h })).json();
    expect(cur.totalUsdCents).toBe(1300);
    expect(await prisma.tableSession.count({ where: { tableId: t.id, status: 'CLOSED' } })).toBe(1);
  });

  it('dos cobros completos de la misma mesa a la vez: solo uno pasa', async () => {
    const b = await negocio(1);
    const h = await hamburguesa(b);
    await app.inject({ method: 'POST', url: '/api/cash/open', headers: b.h, payload: { openingUsdCents: 0, openingBsCents: 0 } });
    const t = b.tables[0];
    await app.inject({ method: 'POST', url: '/api/orders', headers: b.h, payload: { tableId: t.id, items: [{ productId: h.id, qty: 1, modifierIds: [h.media] }] } });
    const res = await Promise.all([
      app.inject({ method: 'POST', url: '/api/cobros', headers: b.h, payload: { tableId: t.id, montos: { EFECTIVO_USD: 650 } } }),
      app.inject({ method: 'POST', url: '/api/cobros', headers: b.h, payload: { tableId: t.id, montos: { EFECTIVO_USD: 650 } } }),
      app.inject({ method: 'POST', url: '/api/payments', headers: b.h, payload: { tableId: t.id, kind: 'EFECTIVO_USD' } }),
    ]);
    expect(res.filter((r) => r.statusCode === 201)).toHaveLength(1);
    const pagado = await prisma.payment.aggregate({ where: { tableId: t.id, status: 'VERIFIED' }, _sum: { appliedUsdCents: true } });
    expect(pagado._sum.appliedUsdCents).toBe(650);
  });

  it('varios clientes reportan pagos a la vez: no reportan más de lo que se debe', async () => {
    const b = await negocio(1);
    const h = await hamburguesa(b);
    const t = b.tables[0];
    await app.inject({ method: 'POST', url: `/api/public/t/${t.qrToken}/orders`, payload: { items: [{ productId: h.id, qty: 1, modifierIds: [h.media] }] } });
    const res = await Promise.all([0, 1, 2, 3].map(() => app.inject({ method: 'POST', url: `/api/public/t/${t.qrToken}/payments`, payload: { kind: 'EFECTIVO_USD' } })));
    expect(res.filter((r) => r.statusCode === 201)).toHaveLength(1);
  });

  it('un pedido que llega justo cuando la caja cierra la cuenta no se pierde en una cuenta cerrada', async () => {
    const b = await negocio(10);
    const h = await hamburguesa(b);
    await app.inject({ method: 'POST', url: '/api/cash/open', headers: b.h, payload: { openingUsdCents: 0, openingBsCents: 0 } });
    for (const t of b.tables) {
      await app.inject({ method: 'POST', url: '/api/orders', headers: b.h, payload: { tableId: t.id, items: [{ productId: h.id, qty: 1, modifierIds: [h.media] }] } });
      await Promise.all([
        app.inject({ method: 'POST', url: '/api/payments', headers: b.h, payload: { tableId: t.id, kind: 'EFECTIVO_USD' } }),
        app.inject({ method: 'POST', url: `/api/public/t/${t.qrToken}/orders`, payload: { items: [{ productId: h.id, qty: 1, modifierIds: [h.media] }] } }),
      ]);
    }
    // ningún pedido activo puede quedar colgado de una cuenta cerrada sin pagar
    const cerradas = await prisma.tableSession.findMany({ where: { tenantId: b.tenantId, status: 'CLOSED' }, include: { orders: true, payments: { where: { status: 'VERIFIED' } } } });
    for (const s of cerradas) {
      const total = s.orders.filter((o) => o.status !== 'CANCELLED').reduce((a, o) => a + o.totalCents, 0);
      const pagado = s.payments.reduce((a, p) => a + p.appliedUsdCents, 0);
      expect(pagado).toBeGreaterThanOrEqual(total - s.discountCents);
    }
  });
});

describe('aislamiento entre locales bajo carga', () => {
  it('dos locales con el mismo menú reciben pedidos a la vez: cada uno ve solo lo suyo', async () => {
    const a = await negocio(5);
    const c = await negocio(5);
    const ha = await hamburguesa(a);
    const hc = await hamburguesa(c);
    const res = await Promise.all([
      ...a.tables.map((t) => app.inject({ method: 'POST', url: `/api/public/t/${t.qrToken}/orders`, payload: { items: [{ productId: ha.id, qty: 1, modifierIds: [ha.media] }] } })),
      ...c.tables.map((t) => app.inject({ method: 'POST', url: `/api/public/t/${t.qrToken}/orders`, payload: { items: [{ productId: hc.id, qty: 1, modifierIds: [hc.media] }] } })),
      // producto de OTRO local desde el QR de este: no se acepta
      app.inject({ method: 'POST', url: `/api/public/t/${a.tables[0].qrToken}/orders`, payload: { items: [{ productId: hc.id, qty: 1, modifierIds: [hc.media] }] } }),
    ]);
    expect(res.slice(0, 10).every((r) => r.statusCode === 201)).toBe(true);
    expect(res[10].statusCode).toBe(400);
    const la = (await app.inject({ method: 'GET', url: '/api/orders', headers: a.h })).json();
    const lc = (await app.inject({ method: 'GET', url: '/api/orders', headers: c.h })).json();
    expect(la).toHaveLength(5);
    expect(lc).toHaveLength(5);
    expect(la.map((o: { number: number }) => o.number).sort()).toEqual([1, 2, 3, 4, 5]);
    expect(lc.map((o: { number: number }) => o.number).sort()).toEqual([1, 2, 3, 4, 5]);
  });
});

describe('tarjeta de sellos y repartidores a la vez', () => {
  it('dos cajas aplican el premio a la vez: se gasta una sola tarjeta', async () => {
    const b = await negocio(1);
    const h = await hamburguesa(b);
    await app.inject({ method: 'PUT', url: '/api/fidelidad', headers: b.h, payload: { loyaltyEnabled: true, loyaltyStamps: 2, loyaltyMinCents: 0, loyaltyRewardCents: 300 } });
    const t = b.tables[0];
    await app.inject({ method: 'POST', url: '/api/orders', headers: b.h, payload: { tableId: t.id, items: [{ productId: h.id, qty: 1, modifierIds: [h.media] }] } });
    await app.inject({ method: 'PUT', url: `/api/tables/${t.id}/fidelidad`, headers: b.h, payload: { phone: '04145550000' } });
    // el cliente tiene sellos para dos premios
    await prisma.loyaltyCard.updateMany({ where: { tenantId: b.tenantId }, data: { stamps: 4 } });
    const res = await Promise.all([0, 1, 2].map(() => app.inject({ method: 'POST', url: `/api/tables/${t.id}/premio`, headers: b.h })));
    expect(res.filter((r) => r.statusCode === 200)).toHaveLength(1);
    const card = await prisma.loyaltyCard.findFirstOrThrow({ where: { tenantId: b.tenantId } });
    expect(card.stamps).toBe(2);
    expect(card.rewards).toBe(1);
  });

  it('dos cajeros liquidan al mismo repartidor a la vez: se le paga una vez', async () => {
    const b = await negocio(1);
    const h = await hamburguesa(b);
    const email = `driver-carga-${uid}@test.com`;
    await app.inject({ method: 'POST', url: '/api/users', headers: b.h, payload: { name: 'Repartidor', email, password: 'clave1234', role: 'DRIVER' } });
    const d = (await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: 'clave1234' } })).json();
    await app.inject({ method: 'PUT', url: '/api/pedidos-online', headers: b.h, payload: { onlineEnabled: true, pickupEnabled: true, deliveryEnabled: true } });
    const zona = (await app.inject({ method: 'POST', url: '/api/zonas', headers: b.h, payload: { name: 'Centro', feeCents: 200 } })).json();
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = (await app.inject({ method: 'POST', url: `/api/public/l/${b.slug}/orders`, payload: { type: 'DELIVERY', customerName: 'Cliente', customerPhone: '04145551234', address: 'Calle 1, casa 2', zoneId: zona.id, items: [{ productId: h.id, qty: 1, modifierIds: [h.media] }] } })).json();
      await prisma.order.update({ where: { id: r.order.id }, data: { status: 'DELIVERED', driverId: d.user.id, deliveredAt: new Date() } });
      ids.push(r.order.id);
    }
    const res = await Promise.all([0, 1, 2].map(() => app.inject({ method: 'POST', url: `/api/repartidores/${d.user.id}/liquidar`, headers: b.h, payload: { orderIds: ids } })));
    expect(res.filter((r) => r.statusCode === 201)).toHaveLength(1);
    expect(await prisma.driverPayout.count({ where: { tenantId: b.tenantId } })).toBe(1);
  });
});
