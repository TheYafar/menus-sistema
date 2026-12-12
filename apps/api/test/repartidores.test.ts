/** Pago al repartidor: lo que gana por zona, lo que se le debe y la liquidación. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { PagoRepartidoresDTO } from '@mesaqr/shared';
import { buildApp } from '../src/app';
import { prisma } from '../src/db';

let app: FastifyInstance;
const uid = Math.random().toString(36).slice(2, 8);
const auth = (t: string) => ({ authorization: `Bearer ${t}` });

beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe('pago al repartidor', () => {
  let owner: string; let cashier: string; let waiter: string; let slug: string; let prod: string;
  let d1: { token: string; user: { id: string } }; let d2: { token: string; user: { id: string } };
  let centro: { id: string }; let lejos: { id: string };
  const ids: string[] = [];

  beforeAll(async () => {
    const o = (await app.inject({ method: 'POST', url: '/api/auth/register', payload: { businessName: 'Repartos', name: 'Dueña', email: `rep-${uid}@test.com`, password: 'secreta123' } })).json();
    owner = o.token; slug = o.tenant.slug;
    const h = auth(owner);
    const mk = async (role: string, i = 0) => {
      const email = `${role.toLowerCase()}${i}-rep-${uid}@test.com`;
      await app.inject({ method: 'POST', url: '/api/users', headers: h, payload: { name: `${role} ${i}`, email, password: 'clave1234', role } });
      return (await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: 'clave1234' } })).json();
    };
    cashier = (await mk('CASHIER')).token; waiter = (await mk('WAITER')).token;
    d1 = await mk('DRIVER', 1); d2 = await mk('DRIVER', 2);
    const cat = (await app.inject({ method: 'POST', url: '/api/categories', headers: h, payload: { name: 'Perros' } })).json();
    prod = (await app.inject({ method: 'POST', url: '/api/products', headers: h, payload: { categoryId: cat.id, name: 'Perro', priceCents: 500 } })).json().id;
    await app.inject({ method: 'PUT', url: '/api/pedidos-online', headers: h, payload: { onlineEnabled: true, pickupEnabled: true, deliveryEnabled: true } });
    centro = (await app.inject({ method: 'POST', url: '/api/zonas', headers: h, payload: { name: 'Centro', feeCents: 200 } })).json();
    lejos = (await app.inject({ method: 'POST', url: '/api/zonas', headers: h, payload: { name: 'Lejos', feeCents: 500, driverPayCents: 350 } })).json();
  });

  const entregar = async (zoneId: string, driverId: string) => {
    const r = (await app.inject({ method: 'POST', url: `/api/public/l/${slug}/orders`, payload: { type: 'DELIVERY', customerName: 'Cliente', customerPhone: '04145551234', address: 'Calle 1, casa 2', zoneId, items: [{ productId: prod, qty: 1, modifierIds: [] }] } })).json();
    await prisma.order.update({ where: { id: r.order.id }, data: { status: 'DELIVERED', driverId, deliveredAt: new Date() } });
    ids.push(r.order.id);
    return r.order.id as string;
  };
  const pagos = async (t = owner) => (await app.inject({ method: 'GET', url: '/api/repartidores/pagos', headers: auth(t) })).json() as PagoRepartidoresDTO;

  it('la zona dice cuánto gana el repartidor (por defecto, lo que paga el cliente)', async () => {
    const z = (await app.inject({ method: 'GET', url: '/api/pedidos-online', headers: auth(owner) })).json().zones;
    expect(z.map((x: { driverPayCents: number }) => x.driverPayCents)).toEqual([200, 350]);
  });

  it('se suma lo que se le debe a cada repartidor', async () => {
    await entregar(centro.id, d1.user.id);
    await entregar(lejos.id, d1.user.id);
    await entregar(lejos.id, d2.user.id);
    const p = await pagos();
    const c1 = p.porPagar.find((c) => c.driverId === d1.user.id)!;
    const c2 = p.porPagar.find((c) => c.driverId === d2.user.id)!;
    expect(c1.totalCents).toBe(550);
    expect(c1.entregas).toHaveLength(2);
    expect(c2.totalCents).toBe(350);
    // el mesonero y el repartidor no ven las cuentas de todos
    expect((await app.inject({ method: 'GET', url: '/api/repartidores/pagos', headers: auth(waiter) })).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/api/repartidores/pagos', headers: auth(d1.token) })).statusCode).toBe(403);
    // el repartidor ve lo suyo
    const mio = (await app.inject({ method: 'GET', url: '/api/repartidores/mis-ganancias', headers: auth(d1.token) })).json();
    expect(mio).toMatchObject({ porCobrarCents: 550, entregasPorCobrar: 2 });
  });

  it('caja liquida con un bono, sale de la gaveta y no se puede pagar dos veces', async () => {
    await app.inject({ method: 'POST', url: '/api/cash/open', headers: auth(cashier), payload: { openingUsdCents: 0, openingBsCents: 0 } });
    const c1 = (await pagos(cashier)).porPagar.find((c) => c.driverId === d1.user.id)!;
    const orderIds = c1.entregas.map((e) => e.orderId);
    const r = await app.inject({ method: 'POST', url: `/api/repartidores/${d1.user.id}/liquidar`, headers: auth(cashier), payload: { orderIds, ajusteCents: 50, note: 'Bono lluvia', desdeCaja: true } });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ entregas: 2, ganadoCents: 550, ajusteCents: 50, totalCents: 600, desdeCaja: true });
    const cur = (await app.inject({ method: 'GET', url: '/api/cash/current', headers: auth(cashier) })).json();
    expect(JSON.stringify(cur)).toContain('Pago a repartidor');

    const otra = await app.inject({ method: 'POST', url: `/api/repartidores/${d1.user.id}/liquidar`, headers: auth(cashier), payload: { orderIds } });
    expect(otra.statusCode).toBe(409);
    const p = await pagos();
    expect(p.porPagar.find((c) => c.driverId === d1.user.id)!.totalCents).toBe(0);
    expect(p.liquidaciones[0].totalCents).toBe(600);
  });

  it('no se mezclan repartidores ni se corrige una entrega ya pagada', async () => {
    const deD2 = (await pagos()).porPagar.find((c) => c.driverId === d2.user.id)!.entregas[0].orderId;
    expect((await app.inject({ method: 'POST', url: `/api/repartidores/${d1.user.id}/liquidar`, headers: auth(owner), payload: { orderIds: [deD2] } })).statusCode).toBe(409);
    expect((await app.inject({ method: 'PATCH', url: `/api/repartidores/entregas/${ids[0]}`, headers: auth(owner), payload: { driverPayCents: 999 } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'PATCH', url: `/api/repartidores/entregas/${deD2}`, headers: auth(owner), payload: { driverPayCents: 400 } })).statusCode).toBe(200);
    expect((await pagos()).porPagar.find((c) => c.driverId === d2.user.id)!.totalCents).toBe(400);
  });

  it('deshacer una liquidación devuelve las entregas y anula el gasto', async () => {
    const liq = (await pagos()).liquidaciones[0];
    expect((await app.inject({ method: 'DELETE', url: `/api/repartidores/liquidaciones/${liq.id}`, headers: auth(cashier) })).statusCode).toBe(403);
    expect((await app.inject({ method: 'DELETE', url: `/api/repartidores/liquidaciones/${liq.id}`, headers: auth(owner) })).statusCode).toBe(200);
    expect((await pagos()).porPagar.find((c) => c.driverId === d1.user.id)!.totalCents).toBe(550);
    const cur = (await app.inject({ method: 'GET', url: '/api/cash/current', headers: auth(cashier) })).json();
    expect(cur.movements).toEqual([]);
    expect(cur.movementList.find((m: { concept: string }) => m.concept.startsWith('Pago a repartidor')).voided).toBe(true);
  });
});
