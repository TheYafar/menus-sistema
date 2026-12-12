import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { InventoryItemDTO, TableDTO } from '@mesaqr/shared';
import { buildApp } from '../src/app';
import { prisma } from '../src/db';
import { aceptar, aplicarATenants, desdeHtmlBcv, desdeJsonRespaldo, hoyCaracas, redondearTasa, saltoAbsurdo } from '../src/services/rates';

let app: FastifyInstance;
const uid = Math.random().toString(36).slice(2, 8);
let n = 0;
const auth = (t: string) => ({ authorization: `Bearer ${t}` });

async function business() {
  n++;
  const owner = (await app.inject({ method: 'POST', url: '/api/auth/register', payload: { businessName: `Roles ${n}`, name: 'Dueña', email: `roles-${uid}-${n}@test.com`, password: 'secreta123' } })).json();
  const mk = async (role: string) => {
    const email = `${role.toLowerCase()}-${uid}-${n}@test.com`;
    await app.inject({ method: 'POST', url: '/api/users', headers: auth(owner.token), payload: { name: role, email, password: 'clave1234', role } });
    return (await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: 'clave1234' } })).json().token as string;
  };
  return { owner: owner.token as string, tenantId: owner.tenant.id as string, manager: await mk('MANAGER'), cashier: await mk('CASHIER'), waiter: await mk('WAITER'), kitchen: await mk('KITCHEN') };
}

beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe('lectura de la tasa BCV (fuentes de KiosPOS)', () => {
  it('lee el USD y la fecha valor de la página del BCV', () => {
    const html = `<div id="euro"><strong> 280,10 </strong></div><div id="dolar" class="col"><div><span> USD</span></div><div><strong> 245,48230000 </strong></div></div>
      <div class="pull-right dinpro center"><span>Fecha Valor:</span> <span class="date-display-single" content="2026-12-02T00:00:00-04:00">Miércoles, 02 Diciembre  2026</span></div>`;
    expect(desdeHtmlBcv(html)).toEqual({ rateBsCents: 24548, fechaValor: '2026-12-02', source: 'BCV' });
    // fecha en texto
    const html2 = `<div id="dolar"><strong>1.234,50</strong></div> Fecha Valor: Lunes, 7 diciembre 2026`;
    expect(desdeHtmlBcv(html2)).toEqual({ rateBsCents: 123450, fechaValor: '2026-12-07', source: 'BCV' });
    expect(desdeHtmlBcv('<html>sin tasa</html>')).toBeNull();
  });
  it('lee el respaldo dolarapi', () => {
    expect(desdeJsonRespaldo({ promedio: 245.5, fechaActualizacion: '2026-12-01T00:00:00-04:00' })).toEqual({ rateBsCents: 24550, fechaValor: '2026-12-01', source: 'DOLARAPI' });
    expect(desdeJsonRespaldo({ promedio: 0 })).toBeNull();
  });
  it('redondea hacia arriba al Bs entero y descarta saltos absurdos', () => {
    expect(redondearTasa(91402)).toBe(91500);
    expect(redondearTasa(24500)).toBe(24500);
    expect(saltoAbsurdo(24550, 24550 * 1.3)).toBe(true);
    expect(saltoAbsurdo(24550, 25000)).toBe(false);
  });
});

describe('tasa automática', () => {
  it('se aplica a los negocios en modo BCV; el propietario la corrige a mano y puede volver al BCV', async () => {
    const b = await business();
    await prisma.bcvRate.deleteMany({});
    expect(await aceptar({ rateBsCents: 30012, fechaValor: hoyCaracas(), source: 'BCV' })).toBe(true);
    // un salto del 40% se ignora
    expect(await aceptar({ rateBsCents: 42000, fechaValor: hoyCaracas(), source: 'DOLARAPI' })).toBe(false);
    await aplicarATenants(undefined, b.tenantId);
    let st = (await app.inject({ method: 'GET', url: '/api/rates/bcv', headers: auth(b.cashier) })).json();
    expect(st.mode).toBe('BCV');
    expect(st.tenantRateBsCents).toBe(30100); // 300,12 -> 301
    expect(st.vigente.exactaBsCents).toBe(30012);

    // solo el propietario corrige la tasa
    for (const t of [b.manager, b.cashier, b.waiter]) {
      expect((await app.inject({ method: 'PUT', url: '/api/tenant/rate', headers: auth(t), payload: { rateBsCents: 29900 } })).statusCode).toBe(403);
    }
    await app.inject({ method: 'PUT', url: '/api/tenant/rate', headers: auth(b.owner), payload: { rateBsCents: 29900 } });
    // en manual, el BCV no la pisa
    await aplicarATenants(undefined, b.tenantId);
    st = (await app.inject({ method: 'GET', url: '/api/rates/bcv', headers: auth(b.owner) })).json();
    expect(st).toMatchObject({ mode: 'MANUAL', tenantRateBsCents: 29900 });
    // vuelve al BCV
    const back = (await app.inject({ method: 'POST', url: '/api/tenant/rate/auto', headers: auth(b.owner) })).json();
    expect(back.rateBsCents).toBe(30100);
    // un negocio nuevo arranca con la tasa vigente
    const nuevo = (await app.inject({ method: 'POST', url: '/api/auth/register', payload: { businessName: 'Nuevo', name: 'X X', email: `nuevo-${uid}@test.com`, password: 'secreta123' } })).json();
    expect(nuevo.tenant.rateBsCents).toBe(30100);
  });
});

describe('roles', () => {
  it('costos y márgenes: solo el propietario los ve; el encargado maneja el inventario sin costos', async () => {
    const b = await business();
    const item = (await app.inject({ method: 'POST', url: '/api/inventory', headers: auth(b.owner), payload: { name: 'Pan', unit: 'UNIT', costCents: 18, initialStockMilli: 10000 } })).json();
    const ver = async (t: string) => ((await app.inject({ method: 'GET', url: '/api/inventory', headers: auth(t) })).json() as InventoryItemDTO[])[0];
    expect((await ver(b.owner)).costCents).toBe(18);
    expect((await ver(b.manager)).costCents).toBeNull();
    expect((await ver(b.manager)).stockMilli).toBe(10000);
    // el encargado no puede cambiar el costo (se ignora)
    await app.inject({ method: 'PATCH', url: `/api/inventory/${item.id}`, headers: auth(b.manager), payload: { costCents: 1, minStockMilli: 5000 } });
    expect((await ver(b.owner))).toMatchObject({ costCents: 18, minStockMilli: 5000 });
    // los movimientos tampoco muestran costos al encargado
    await app.inject({ method: 'POST', url: '/api/inventory/movements', headers: auth(b.owner), payload: { itemId: item.id, type: 'PURCHASE', qtyMilli: 1000, costCents: 20 } });
    const mv = (await app.inject({ method: 'GET', url: '/api/inventory/movements', headers: auth(b.manager) })).json();
    expect(mv[0].costCents).toBeNull();
    // cocina, mesonero y cajero no ven el inventario
    for (const t of [b.kitchen, b.waiter, b.cashier]) {
      expect((await app.inject({ method: 'GET', url: '/api/inventory', headers: auth(t) })).statusCode).toBe(403);
    }
  });

  it('cancelar pedidos: propietario, encargado y cajero, siempre con motivo; cocina y mesonero no', async () => {
    const b = await business();
    const cat = (await app.inject({ method: 'POST', url: '/api/categories', headers: auth(b.owner), payload: { name: 'C' } })).json();
    const p = (await app.inject({ method: 'POST', url: '/api/products', headers: auth(b.owner), payload: { categoryId: cat.id, name: 'P', priceCents: 100 } })).json();
    await app.inject({ method: 'POST', url: '/api/tables/bulk', headers: auth(b.owner), payload: { count: 1 } });
    const t = ((await app.inject({ method: 'GET', url: '/api/tables', headers: auth(b.owner) })).json() as TableDTO[])[0];
    const order = async () => (await app.inject({ method: 'POST', url: `/api/public/t/${t.qrToken}/orders`, payload: { items: [{ productId: p.id, qty: 1, modifierIds: [] }] } })).json();
    const cancel = (token: string, id: string, reason?: string) =>
      app.inject({ method: 'PATCH', url: `/api/orders/${id}/status`, headers: auth(token), payload: { status: 'CANCELLED', reason } });

    const o = await order();
    expect((await cancel(b.kitchen, o.id, 'No hay pan')).statusCode).toBe(403);
    expect((await cancel(b.waiter, o.id, 'Se fue')).statusCode).toBe(403);
    expect((await cancel(b.cashier, o.id)).statusCode).toBe(400); // sin motivo
    const ok = await cancel(b.cashier, o.id, 'El cliente se fue');
    expect(ok.statusCode).toBe(200);
    expect(ok.json().cancelReason).toBe('El cliente se fue');
    const row = await prisma.order.findUniqueOrThrow({ where: { id: o.id } });
    expect(row.cancelledById).toBeTruthy();
    expect((await cancel(b.manager, o.id, 'Otra vez')).statusCode).toBe(400); // ya cancelado
    // la cocina sí puede avanzar el estado normal
    const o2 = await order();
    expect((await app.inject({ method: 'PATCH', url: `/api/orders/${o2.id}/status`, headers: auth(b.kitchen), payload: { status: 'PREPARING' } })).statusCode).toBe(200);
  });

  it('el mesonero no cobra ni verifica pagos', async () => {
    const b = await business();
    expect((await app.inject({ method: 'POST', url: '/api/cash/open', headers: auth(b.waiter), payload: {} })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/api/cobros', headers: auth(b.waiter), payload: { tableId: 'x', montos: {} } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/api/payments?status=REPORTED', headers: auth(b.waiter) })).statusCode).toBe(403);
  });
});
