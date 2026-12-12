import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { TableDTO } from '@mesaqr/shared';
import { buildApp } from '../src/app';
import { prisma } from '../src/db';

let app: FastifyInstance;
const uid = Math.random().toString(36).slice(2, 8);
const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const inject = (o: Parameters<FastifyInstance['inject']>[0]) => app.inject(o);

beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

async function setup() {
  const owner = (await inject({ method: 'POST', url: '/api/auth/register', payload: { businessName: 'Reportes', name: 'Dueño', email: `rep-${uid}@test.com`, password: 'secreta123' } })).json();
  const t = owner.token as string;
  const mk = async (role: string) => {
    const email = `rep-${role}-${uid}@test.com`;
    await inject({ method: 'POST', url: '/api/users', headers: auth(t), payload: { name: role, email, password: 'clave1234', role } });
    return (await inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: 'clave1234' } })).json().token as string;
  };
  await inject({ method: 'PUT', url: '/api/tenant/rate', headers: auth(t), payload: { rateBsCents: 24550 } });
  // insumo pan a $0,20 la unidad; el perro lleva 1 pan
  const pan = (await inject({ method: 'POST', url: '/api/inventory', headers: auth(t), payload: { name: 'Pan', unit: 'UNIT', costCents: 20, initialStockMilli: 100000 } })).json();
  const cat = (await inject({ method: 'POST', url: '/api/categories', headers: auth(t), payload: { name: 'Perros' } })).json();
  const perro = (await inject({ method: 'POST', url: '/api/products', headers: auth(t), payload: { categoryId: cat.id, name: 'Perro', priceCents: 300, ingredients: [{ name: 'Pan', removable: false, inventoryItemId: pan.id, qtyMilli: 1000 }] } })).json();
  const refresco = (await inject({ method: 'POST', url: '/api/products', headers: auth(t), payload: { categoryId: cat.id, name: 'Refresco', priceCents: 200 } })).json();
  await inject({ method: 'POST', url: '/api/tables/bulk', headers: auth(t), payload: { count: 2 } });
  const tables = (await inject({ method: 'GET', url: '/api/tables', headers: auth(t) })).json() as TableDTO[];
  return { t, tenantId: owner.tenant.id as string, pan, perro, refresco, tables, manager: await mk('MANAGER'), cashier: await mk('CASHIER') };
}

describe('reporte de ventas', () => {
  it('ventas, costo al momento de vender, origen, cancelaciones, cobrado y roles', async () => {
    const s = await setup();
    const qr = s.tables[0].qrToken;
    // Mesa 1 por QR: 2 perros + 1 refresco = $8,00 (costo 2 panes = $0,40)
    const o1 = (await inject({ method: 'POST', url: `/api/public/t/${qr}/orders`, payload: { items: [{ productId: s.perro.id, qty: 2, modifierIds: [] }, { productId: s.refresco.id, qty: 1, modifierIds: [] }] } })).json();
    expect(o1.totalCents).toBe(800);
    // sube el costo del pan: el pedido anterior conserva su costo
    await inject({ method: 'PATCH', url: `/api/inventory/${s.pan.id}`, headers: auth(s.t), payload: { costCents: 100 } });
    // Mesa 2 por mesonero: 1 perro = $3,00 (costo $1,00 con el costo nuevo)
    await inject({ method: 'POST', url: '/api/orders', headers: auth(s.t), payload: { tableId: s.tables[1].id, items: [{ productId: s.perro.id, qty: 1, modifierIds: [] }] } });
    // un pedido cancelado no cuenta como venta
    const o3 = (await inject({ method: 'POST', url: `/api/public/t/${qr}/orders`, payload: { items: [{ productId: s.refresco.id, qty: 1, modifierIds: [] }] } })).json();
    await inject({ method: 'PATCH', url: `/api/orders/${o3.id}/status`, headers: auth(s.cashier), payload: { status: 'CANCELLED', reason: 'Pidió por error' } });
    // cobra la mesa 1 en caja: $8 en efectivo $ + IGTF
    await inject({ method: 'POST', url: '/api/cash/open', headers: auth(s.cashier), payload: {} });
    await inject({ method: 'POST', url: '/api/cobros', headers: auth(s.cashier), payload: { tableId: s.tables[0].id, montos: { EFECTIVO_USD: 1000 } } });

    const r = (await inject({ method: 'GET', url: '/api/reports/sales', headers: auth(s.t) })).json();
    expect(r.ventas).toMatchObject({ pedidos: 2, totalUsdCents: 1100, totalBsCents: 270050, mesasAtendidas: 2, ticketPorMesaUsdCents: 550 });
    expect(r.costos).toMatchObject({ costoUsdCents: 140, gananciaUsdCents: 960 });
    expect(r.costos.margenPct).toBeCloseTo(87.3, 1);
    expect(r.costos.coberturaPct).toBe(82); // $9 de perros con costo / $11
    expect(r.origen).toEqual({ qr: { pedidos: 1, totalUsdCents: 800 }, mesonero: { pedidos: 1, totalUsdCents: 300 } });
    expect(r.masVendidos[0]).toMatchObject({ nombre: 'Perro', cantidad: 3, vendidoUsdCents: 900, gananciaUsdCents: 760 });
    expect(r.masVendidos[1]).toMatchObject({ nombre: 'Refresco', cantidad: 1, gananciaUsdCents: null }); // sin receta: sin ganancia
    expect(r.cancelaciones).toMatchObject({ pedidos: 1, totalUsdCents: 200 });
    expect(r.cancelaciones.lista[0]).toMatchObject({ motivo: 'Pidió por error', por: 'CASHIER' });
    expect(r.cobrado.totalUsdCents).toBe(800);
    expect(r.cobrado.igtfUsdCents).toBe(24);
    expect(r.cobrado.pagos).toEqual([expect.objectContaining({ kind: 'EFECTIVO_USD', count: 1, amountCents: 1000 })]);
    expect(r.porHora.reduce((a: number, h: { pedidos: number }) => a + h.pedidos, 0)).toBe(2);

    // el encargado ve el reporte SIN costos ni ganancias
    const m = (await inject({ method: 'GET', url: '/api/reports/sales', headers: auth(s.manager) })).json();
    expect(m.ventas.totalUsdCents).toBe(1100);
    expect(m.costos).toBeUndefined();
    expect(m.masVendidos[0]).not.toHaveProperty('gananciaUsdCents');
    // el cajero no ve reportes
    expect((await inject({ method: 'GET', url: '/api/reports/sales', headers: auth(s.cashier) })).statusCode).toBe(403);
  });

  it('días de Venezuela, venta por día y validación del rango', async () => {
    const owner = (await inject({ method: 'POST', url: '/api/auth/register', payload: { businessName: 'Días', name: 'Dueño', email: `dias-${uid}@test.com`, password: 'secreta123' } })).json();
    const t = owner.token as string;
    const cat = (await inject({ method: 'POST', url: '/api/categories', headers: auth(t), payload: { name: 'C' } })).json();
    const p = (await inject({ method: 'POST', url: '/api/products', headers: auth(t), payload: { categoryId: cat.id, name: 'P', priceCents: 100 } })).json();
    await inject({ method: 'POST', url: '/api/tables/bulk', headers: auth(t), payload: { count: 1 } });
    const qr = ((await inject({ method: 'GET', url: '/api/tables', headers: auth(t) })).json() as TableDTO[])[0].qrToken;
    const a = (await inject({ method: 'POST', url: `/api/public/t/${qr}/orders`, payload: { items: [{ productId: p.id, qty: 1, modifierIds: [] }] } })).json();
    const b = (await inject({ method: 'POST', url: `/api/public/t/${qr}/orders`, payload: { items: [{ productId: p.id, qty: 2, modifierIds: [] }] } })).json();
    // 23:30 del 10 de marzo en Caracas = 03:30 UTC del 11: debe contar el 10
    await prisma.order.update({ where: { id: a.id }, data: { createdAt: new Date('2026-03-11T03:30:00Z') } });
    await prisma.order.update({ where: { id: b.id }, data: { createdAt: new Date('2026-03-11T13:00:00Z') } });
    const r = (await inject({ method: 'GET', url: '/api/reports/sales?desde=2026-03-10&hasta=2026-03-11', headers: auth(t) })).json();
    expect(r.porDia).toEqual([
      expect.objectContaining({ fecha: '2026-03-10', pedidos: 1, totalUsdCents: 100 }),
      expect.objectContaining({ fecha: '2026-03-11', pedidos: 1, totalUsdCents: 200 }),
    ]);
    expect(r.porHora[23].pedidos).toBe(1);
    expect(r.porHora[9].pedidos).toBe(1);
    expect((await inject({ method: 'GET', url: '/api/reports/sales?desde=2026-03-11&hasta=2026-03-10', headers: auth(t) })).statusCode).toBe(400);
    expect((await inject({ method: 'GET', url: '/api/reports/sales?desde=2024-01-01&hasta=2026-03-10', headers: auth(t) })).statusCode).toBe(400);
  });

  it('lo que no se contó al cerrar el turno queda "sin contar", no como faltante', async () => {
    const o = (await inject({ method: 'POST', url: '/api/auth/register', payload: { businessName: 'Turno', name: 'Dueño', email: `turno-${uid}@test.com`, password: 'secreta123' } })).json();
    const t = o.token as string;
    await inject({ method: 'POST', url: '/api/cash/open', headers: auth(t), payload: { openingUsdCents: 1000, openingBsCents: 50000 } });
    const c = (await inject({ method: 'POST', url: '/api/cash/close', headers: auth(t), payload: { counted: { EFECTIVO_USD: 1000 } } })).json();
    expect(c.diffUsdCents).toBe(0);
    expect(c.diffBsCents).toBeNull();
    const r = (await inject({ method: 'GET', url: '/api/reports/sales', headers: auth(t) })).json();
    expect(r.turnos[0]).toMatchObject({ diffUsdCents: 0, diffBsCents: null });
  });
});
