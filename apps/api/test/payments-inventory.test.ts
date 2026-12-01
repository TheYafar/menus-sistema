import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { BillDTO, InventoryItemDTO, PublicMenuDTO, TableDTO } from '@mesaqr/shared';
import { buildApp } from '../src/app';
import { prisma } from '../src/db';

let app: FastifyInstance;
const uid = Math.random().toString(36).slice(2, 8);
let n = 0;
const auth = (token: string) => ({ authorization: `Bearer ${token}` });

async function newBusiness() {
  n++;
  const r = await app.inject({
    method: 'POST', url: '/api/auth/register',
    payload: { businessName: `Pagos ${n}`, name: 'Dueño', email: `pagos-${uid}-${n}@test.com`, password: 'secreta123' },
  });
  const { token } = r.json();
  await app.inject({ method: 'PUT', url: '/api/tenant/rate', headers: auth(token), payload: { rateBsCents: 24550 } });
  await app.inject({ method: 'POST', url: '/api/tables/bulk', headers: auth(token), payload: { count: 2 } });
  const tables = (await app.inject({ method: 'GET', url: '/api/tables', headers: auth(token) })).json() as TableDTO[];
  const cat = (await app.inject({ method: 'POST', url: '/api/categories', headers: auth(token), payload: { name: 'Perros' } })).json();
  return { token, tables, cat };
}

const inject = (o: Parameters<FastifyInstance['inject']>[0]) => app.inject(o);

beforeAll(async () => {
  app = await buildApp();
  await app.ready();
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe('ingredientes e inventario', () => {
  it('descuenta insumos al pedir (menos lo que el cliente quitó), devuelve al cancelar y agota automáticamente', async () => {
    const { token, tables, cat } = await newBusiness();
    const mk = async (name: string, unit: 'UNIT' | 'KG', initialStockMilli: number) =>
      (await inject({ method: 'POST', url: '/api/inventory', headers: auth(token), payload: { name, unit, initialStockMilli, minStockMilli: 1000, costCents: 20 } })).json();
    const pan = await mk('Pan de perro', 'UNIT', 3000); // 3 panes
    const cebolla = await mk('Cebolla', 'KG', 1000); // 1 kg

    const prod = (await inject({
      method: 'POST', url: '/api/products', headers: auth(token),
      payload: {
        categoryId: cat.id, name: 'Perro', priceCents: 300,
        ingredients: [
          { name: 'Pan', removable: false, inventoryItemId: pan.id, qtyMilli: 1000 },
          { name: 'Cebolla', removable: true, inventoryItemId: cebolla.id, qtyMilli: 20 },
          { name: 'Salsas', removable: true },
        ],
      },
    })).json();
    expect(prod.ingredients).toHaveLength(3);

    // el cliente ve los ingredientes pero NO los datos de inventario
    const qr = tables[0].qrToken;
    const menu = (await inject({ method: 'GET', url: `/api/public/t/${qr}` })).json() as PublicMenuDTO;
    const ing = menu.categories[0].products[0].ingredients;
    expect(ing.map((i) => i.name)).toEqual(['Pan', 'Cebolla', 'Salsas']);
    expect(ing[0]).not.toHaveProperty('inventoryItemId');

    // 2 perros sin cebolla: descuenta 2 panes y 0 cebolla
    const sinCebolla = ing[1].id;
    const o1 = await inject({ method: 'POST', url: `/api/public/t/${qr}/orders`, payload: { items: [{ productId: prod.id, qty: 2, modifierIds: [], removedIngredientIds: [sinCebolla] }] } });
    expect(o1.statusCode).toBe(201);
    expect(o1.json().items[0].modifiers[0].name).toBe('Sin cebolla');
    const inv = async () => (await inject({ method: 'GET', url: '/api/inventory', headers: auth(token) })).json() as InventoryItemDTO[];
    let items = await inv();
    expect(items.find((i) => i.id === pan.id)!.stockMilli).toBe(1000);
    expect(items.find((i) => i.id === cebolla.id)!.stockMilli).toBe(1000);

    // no se puede quitar el pan
    const bad = await inject({ method: 'POST', url: `/api/public/t/${qr}/orders`, payload: { items: [{ productId: prod.id, qty: 1, modifierIds: [], removedIngredientIds: [ing[0].id] }] } });
    expect(bad.statusCode).toBe(400);

    // 1 perro con todo: se acaba el pan -> el producto queda agotado solo
    await inject({ method: 'POST', url: `/api/public/t/${qr}/orders`, payload: { items: [{ productId: prod.id, qty: 1, modifierIds: [] }] } });
    items = await inv();
    expect(items.find((i) => i.id === pan.id)!.stockMilli).toBe(0);
    expect(items.find((i) => i.id === cebolla.id)!.stockMilli).toBe(980);
    let p = (await inject({ method: 'GET', url: '/api/menu', headers: auth(token) })).json()[0].products[0];
    expect(p.available).toBe(false);
    expect(p.autoDisabled).toBe(true);

    // cancelar el primer pedido devuelve 2 panes y el producto vuelve a estar disponible
    await inject({ method: 'PATCH', url: `/api/orders/${o1.json().id}/status`, headers: auth(token), payload: { status: 'CANCELLED' } });
    // cancelar dos veces no devuelve doble
    await inject({ method: 'PATCH', url: `/api/orders/${o1.json().id}/status`, headers: auth(token), payload: { status: 'CANCELLED' } });
    items = await inv();
    expect(items.find((i) => i.id === pan.id)!.stockMilli).toBe(2000);
    p = (await inject({ method: 'GET', url: '/api/menu', headers: auth(token) })).json()[0].products[0];
    expect(p.available).toBe(true);
  });

  it('compras con costo promedio, mermas y ajustes por conteo', async () => {
    const { token } = await newBusiness();
    const papas = (await inject({ method: 'POST', url: '/api/inventory', headers: auth(token), payload: { name: 'Papas', unit: 'KG', initialStockMilli: 10000, costCents: 200 } })).json();
    // compra de 10 kg a $30 -> promedio (10*2 + 30) / 20 = $2,50/kg
    await inject({ method: 'POST', url: '/api/inventory/movements', headers: auth(token), payload: { itemId: papas.id, type: 'PURCHASE', qtyMilli: 10000, costCents: 3000 } });
    await inject({ method: 'POST', url: '/api/inventory/movements', headers: auth(token), payload: { itemId: papas.id, type: 'WASTE', qtyMilli: 500, note: 'se quemaron' } });
    await inject({ method: 'POST', url: '/api/inventory/movements', headers: auth(token), payload: { itemId: papas.id, type: 'ADJUST', qtyMilli: 19000 } });
    const item = ((await inject({ method: 'GET', url: '/api/inventory', headers: auth(token) })).json() as InventoryItemDTO[])[0];
    expect(item.costCents).toBe(250);
    expect(item.stockMilli).toBe(19000);
    const mv = (await inject({ method: 'GET', url: '/api/inventory/movements', headers: auth(token) })).json();
    expect(mv.map((m: { type: string; qtyMilli: number }) => [m.type, m.qtyMilli])).toEqual([
      ['ADJUST', -500], ['WASTE', -500], ['PURCHASE', 10000], ['ADJUST', 10000],
    ]);
  });
});

describe('pagos y caja', () => {
  async function withOrder() {
    const b = await newBusiness();
    const prod = (await inject({ method: 'POST', url: '/api/products', headers: auth(b.token), payload: { categoryId: b.cat.id, name: 'Combo', priceCents: 1000 } })).json();
    await inject({
      method: 'PUT', url: '/api/payment-methods', headers: auth(b.token),
      payload: [
        { kind: 'PAGO_MOVIL', enabled: true, details: { bank: '0102', phone: '04145551234', idDoc: 'J-1' } },
        { kind: 'ZELLE', enabled: true, details: { email: 'z@x.com', holder: 'José' } },
        { kind: 'EFECTIVO_USD', enabled: true, details: {} },
      ],
    });
    const qr = b.tables[0].qrToken;
    // 2 combos = $20,00
    await inject({ method: 'POST', url: `/api/public/t/${qr}/orders`, payload: { items: [{ productId: prod.id, qty: 2, modifierIds: [] }] } });
    return { ...b, qr };
  }

  it('el local no puede activar un método sin sus datos', async () => {
    const { token } = await newBusiness();
    const r = await inject({ method: 'PUT', url: '/api/payment-methods', headers: auth(token), payload: [{ kind: 'PAGO_MOVIL', enabled: true, details: { bank: '0102' } }] });
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toMatch(/Teléfono/);
  });

  it('pago parcial en pago móvil + resto en Zelle con IGTF; caja verifica y la mesa se cierra sola', async () => {
    const { token, qr, tables } = await withOrder();
    let bill = (await inject({ method: 'GET', url: `/api/public/t/${qr}/bill` })).json() as BillDTO;
    expect(bill.totalCents).toBe(2000);
    expect(bill.methods.map((m) => m.kind)).toEqual(['PAGO_MOVIL', 'ZELLE', 'EFECTIVO_USD']);

    // sin referencia no se acepta
    expect((await inject({ method: 'POST', url: `/api/public/t/${qr}/payments`, payload: { kind: 'PAGO_MOVIL' } })).statusCode).toBe(400);
    // método no habilitado
    expect((await inject({ method: 'POST', url: `/api/public/t/${qr}/payments`, payload: { kind: 'BINANCE', reference: '12345' } })).statusCode).toBe(400);

    // paga Bs 2.455,00 (= $10) por pago móvil
    const pm = await inject({ method: 'POST', url: `/api/public/t/${qr}/payments`, payload: { kind: 'PAGO_MOVIL', amountCents: 245500, reference: '048213', payerBank: 'Banesco', payerPhone: '04241234567' } });
    expect(pm.statusCode).toBe(201);
    expect(pm.json()).toMatchObject({ status: 'REPORTED', currency: 'VES', amountCents: 245500, appliedUsdCents: 1000, igtfCents: 0 });

    // no puede reportar más de lo que falta contando lo pendiente
    const over = await inject({ method: 'POST', url: `/api/public/t/${qr}/payments`, payload: { kind: 'ZELLE', amountCents: 1500, reference: 'ZZZZ' } });
    expect(over.statusCode).toBe(400);

    // resto por Zelle: $10 + IGTF 3% = $10,30
    const z = await inject({ method: 'POST', url: `/api/public/t/${qr}/payments`, payload: { kind: 'ZELLE', reference: 'Z-777', payerName: 'Ana' } });
    expect(z.json()).toMatchObject({ currency: 'USD', amountCents: 1000, igtfCents: 30, appliedUsdCents: 1000 });

    const pending = (await inject({ method: 'GET', url: '/api/payments?status=REPORTED', headers: auth(token) })).json();
    expect(pending).toHaveLength(2);

    // caja rechaza el Zelle (no llegó) y verifica el pago móvil
    await inject({ method: 'PATCH', url: `/api/payments/${z.json().id}/reject`, headers: auth(token), payload: { reason: 'No aparece' } });
    await inject({ method: 'PATCH', url: `/api/payments/${pm.json().id}/verify`, headers: auth(token), payload: {} });
    bill = (await inject({ method: 'GET', url: `/api/public/t/${qr}/bill` })).json();
    expect(bill).toMatchObject({ paidCents: 1000, pendingCents: 0, remainingCents: 1000 });

    // la caja cobra el resto en efectivo: recibe $20 por $10 + IGTF $0,30 -> vuelto $9,70
    const cash = await inject({ method: 'POST', url: '/api/payments', headers: auth(token), payload: { tableId: tables[0].id, kind: 'EFECTIVO_USD', receivedCents: 2000 } });
    expect(cash.json()).toMatchObject({ status: 'VERIFIED', amountCents: 1000, igtfCents: 30, changeCents: 970 });

    // la mesa quedó pagada y cerrada
    const t = ((await inject({ method: 'GET', url: '/api/tables', headers: auth(token) })).json() as TableDTO[]).find((x) => x.id === tables[0].id)!;
    expect(t.session).toBeNull();

    // resumen de caja
    const sum = (await inject({ method: 'GET', url: '/api/cash/current', headers: auth(token) })).json();
    expect(sum.totalUsdCents).toBe(2000);
    expect(sum.igtfUsdCents).toBe(30);
    // efectivo neto que quedó en caja: $10 + IGTF $0,30 - vuelto $9,70 = $0,60
    expect(sum.cashUsdCents).toBe(60);
    expect(sum.byKind.find((k: { kind: string }) => k.kind === 'PAGO_MOVIL').amountCents).toBe(245500);
  });

  it('pagar exactamente lo que falta en Bs cubre la cuenta sin diferencias de redondeo', async () => {
    const { token, qr } = await withOrder();
    // tasa rara para forzar redondeos
    await inject({ method: 'PUT', url: '/api/tenant/rate', headers: auth(token), payload: { rateBsCents: 24557 } });
    const pm = (await inject({ method: 'POST', url: `/api/public/t/${qr}/payments`, payload: { kind: 'PAGO_MOVIL', reference: '999999' } })).json();
    expect(pm.amountCents).toBe(491140); // $20 * 245,57
    expect(pm.appliedUsdCents).toBe(2000);
    await inject({ method: 'PATCH', url: `/api/payments/${pm.id}/verify`, headers: auth(token), payload: {} });
    const bill = (await inject({ method: 'GET', url: `/api/public/t/${qr}/bill` })).json();
    expect(bill.sessionId).toBeNull(); // mesa cerrada
  });

  it('apertura y cierre de caja con diferencia', async () => {
    const { token, tables } = await withOrder();
    await inject({ method: 'POST', url: '/api/cash/open', headers: auth(token), payload: { openingUsdCents: 2000, openingBsCents: 100000 } });
    expect((await inject({ method: 'POST', url: '/api/cash/open', headers: auth(token), payload: {} })).statusCode).toBe(400);
    await inject({ method: 'POST', url: '/api/payments', headers: auth(token), payload: { tableId: tables[0].id, kind: 'EFECTIVO_USD', amountCents: 2000 } });
    const close = (await inject({ method: 'POST', url: '/api/cash/close', headers: auth(token), payload: { countedUsdCents: 4000, countedBsCents: 100000 } })).json();
    // esperado: fondo $20 + $20 + IGTF $0,60 = $40,60 ; contado $40 -> falta $0,60
    expect(close.expectedUsdCents).toBe(4060);
    expect(close.diffUsdCents).toBe(-60);
    expect(close.diffBsCents).toBe(0);
  });

  it('otro negocio no puede ver ni verificar pagos ajenos; mesonero no puede cobrar', async () => {
    const a = await withOrder();
    const b = await newBusiness();
    const pm = (await inject({ method: 'POST', url: `/api/public/t/${a.qr}/payments`, payload: { kind: 'PAGO_MOVIL', reference: '123456' } })).json();
    expect((await inject({ method: 'PATCH', url: `/api/payments/${pm.id}/verify`, headers: auth(b.token), payload: {} })).statusCode).toBe(404);
    expect((await inject({ method: 'GET', url: '/api/payments?status=REPORTED', headers: auth(b.token) })).json()).toHaveLength(0);
    expect((await inject({ method: 'GET', url: `/api/tables/${a.tables[0].id}/bill`, headers: auth(b.token) })).statusCode).toBe(404);

    await inject({ method: 'POST', url: '/api/users', headers: auth(a.token), payload: { name: 'Mesero', email: `mesero-${uid}@test.com`, password: 'mesero123', role: 'WAITER' } });
    const w = (await inject({ method: 'POST', url: '/api/auth/login', payload: { email: `mesero-${uid}@test.com`, password: 'mesero123' } })).json();
    expect((await inject({ method: 'PATCH', url: `/api/payments/${pm.id}/verify`, headers: auth(w.token), payload: {} })).statusCode).toBe(403);
    expect((await inject({ method: 'GET', url: '/api/inventory', headers: auth(w.token) })).statusCode).toBe(403);
  });
});
