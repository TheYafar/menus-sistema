/** Botón "Probar la demo": un restaurante de prueba por visitante, con todos los roles. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app';
import { prisma } from '../src/db';
import { limpiarDemos } from '../src/demo/crear';

let app: FastifyInstance;
const auth = (t: string) => ({ authorization: `Bearer ${t}` });
beforeAll(async () => { app = await buildApp(); });
afterAll(async () => { await app.close(); });

describe('demo', () => {
  let demo: { token: string; tenant: { id: string; demo?: boolean }; user: { role: string } };

  it('crea un restaurante completo y entra como dueño', async () => {
    const t0 = Date.now();
    const r = await app.inject({ method: 'POST', url: '/api/auth/demo' });
    expect(r.statusCode).toBe(201);
    demo = r.json();
    console.log(`  demo creada en ${Date.now() - t0} ms`);
    expect(demo.user.role).toBe('OWNER');
    expect(demo.tenant.demo).toBe(true);
    expect(r.headers['set-cookie']).toBeTruthy();

    const h = auth(demo.token);
    const pedidos = (await app.inject({ method: 'GET', url: '/api/orders', headers: h })).json() as { status: string; type: string }[];
    expect(pedidos.filter((o) => o.type === 'MESA').map((o) => o.status).sort()).toEqual(['PREPARING', 'READY', 'RECEIVED', 'RECEIVED']);
    // y pedidos para llevar: un delivery listo con repartidor, otro en cocina y un retiro de WhatsApp
    const externos = (await app.inject({ method: 'GET', url: '/api/externos', headers: h })).json() as { order: { type: string; status: string } }[];
    expect(externos.map((x) => `${x.order.type}:${x.order.status}`).sort()).toEqual(['DELIVERY:PREPARING', 'DELIVERY:READY', 'RETIRO:RECEIVED']);
    expect((await app.inject({ method: 'GET', url: '/api/calls', headers: h })).json()).toHaveLength(1);
    expect((await app.inject({ method: 'GET', url: '/api/tables', headers: h })).json()).toHaveLength(10);
    // tiene ventas pasadas para los reportes
    expect(await prisma.order.count({ where: { tenantId: demo.tenant.id, status: 'DELIVERED' } })).toBeGreaterThan(50);
  });

  it('se puede ver como cada rol', async () => {
    for (const role of ['WAITER', 'KITCHEN', 'CASHIER', 'DRIVER', 'MANAGER', 'OWNER']) {
      const r = await app.inject({ method: 'POST', url: '/api/auth/demo/rol', headers: auth(demo.token), payload: { role } });
      expect(r.statusCode).toBe(200);
      expect(r.json().user.role).toBe(role);
      expect(r.json().tenant.id).toBe(demo.tenant.id);
      demo.token = r.json().token;
    }
  });

  it('cada visitante tiene su propia demo', async () => {
    const otra = (await app.inject({ method: 'POST', url: '/api/auth/demo' })).json();
    expect(otra.tenant.id).not.toBe(demo.tenant.id);
    const mias = (await app.inject({ method: 'GET', url: '/api/tables', headers: auth(demo.token) })).json() as { id: string }[];
    const suyas = (await app.inject({ method: 'GET', url: '/api/tables', headers: auth(otra.token) })).json() as { id: string }[];
    expect(mias.some((m) => suyas.some((s) => s.id === m.id))).toBe(false);
  });

  it('un negocio real no puede cambiar de rol así', async () => {
    const r = (await app.inject({ method: 'POST', url: '/api/auth/register', payload: { businessName: 'Real', name: 'Dueño', email: `real-${Date.now()}@test.com`, password: 'secreta123' } })).json();
    const x = await app.inject({ method: 'POST', url: '/api/auth/demo/rol', headers: auth(r.token), payload: { role: 'WAITER' } });
    expect(x.statusCode).toBe(403);
  });

  it('las demos vencidas se borran solas', async () => {
    await prisma.tenant.update({ where: { id: demo.tenant.id }, data: { demoExpiresAt: new Date(Date.now() - 1000) } });
    expect(await limpiarDemos()).toBeGreaterThanOrEqual(1);
    expect(await prisma.tenant.findUnique({ where: { id: demo.tenant.id } })).toBeNull();
    expect((await app.inject({ method: 'GET', url: '/api/auth/me', headers: auth(demo.token) })).statusCode).toBe(401);
  });
});
