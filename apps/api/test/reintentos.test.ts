/** Mala conexión: la web reintenta con la misma Idempotency-Key y no se duplica nada. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { TableDTO } from '@mesaqr/shared';
import { buildApp } from '../src/app';
import { prisma } from '../src/db';

let app: FastifyInstance;
const uid = Math.random().toString(36).slice(2, 8);
const auth = (t: string) => ({ authorization: `Bearer ${t}` });

beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe('reintentos seguros', () => {
  let token: string; let qr: string; let prod: string;
  beforeAll(async () => {
    token = (await app.inject({ method: 'POST', url: '/api/auth/register', payload: { businessName: 'Reintentos', name: 'Dueño', email: `re-${uid}@test.com`, password: 'secreta123' } })).json().token;
    await app.inject({ method: 'POST', url: '/api/tables/bulk', headers: auth(token), payload: { count: 1 } });
    qr = ((await app.inject({ method: 'GET', url: '/api/tables', headers: auth(token) })).json() as TableDTO[])[0].qrToken;
    const cat = (await app.inject({ method: 'POST', url: '/api/categories', headers: auth(token), payload: { name: 'Perros' } })).json();
    prod = (await app.inject({ method: 'POST', url: '/api/products', headers: auth(token), payload: { categoryId: cat.id, name: 'Perro', priceCents: 300 } })).json().id;
  });
  const pedir = (clave?: string) => app.inject({
    method: 'POST', url: `/api/public/t/${qr}/orders`, headers: clave ? { 'idempotency-key': clave } : {},
    payload: { items: [{ productId: prod, qty: 1, modifierIds: [] }] },
  });
  const cuantos = async () => (await app.inject({ method: 'GET', url: '/api/orders', headers: auth(token) })).json().length as number;

  it('el mismo pedido reenviado con la misma clave se hace una sola vez', async () => {
    const clave = 'k-' + uid + '-aaaaaaaaaaaaaaaa';
    const a = await pedir(clave);
    const b = await pedir(clave);
    expect(a.statusCode).toBe(201);
    expect(b.statusCode).toBe(201);
    expect(b.headers['idempotent-replay']).toBe('true');
    expect(b.json().id).toBe(a.json().id);
    expect(await cuantos()).toBe(1);
  });

  it('dos intentos al mismo tiempo: el segundo espera al primero', async () => {
    const clave = 'k-' + uid + '-bbbbbbbbbbbbbbbb';
    const [a, b] = await Promise.all([pedir(clave), pedir(clave)]);
    expect(b.json().id).toBe(a.json().id);
    expect(await cuantos()).toBe(2);
  });

  it('otra clave (o sin clave) es otro pedido', async () => {
    await pedir('k-' + uid + '-cccccccccccccccc');
    await pedir();
    expect(await cuantos()).toBe(4);
  });

  it('la clave no sirve en otra sesión ni para otra acción', async () => {
    const clave = 'k-' + uid + '-dddddddddddddddd';
    const r1 = await app.inject({ method: 'POST', url: '/api/categories', headers: { ...auth(token), 'idempotency-key': clave }, payload: { name: 'Bebidas' } });
    const r2 = await app.inject({ method: 'POST', url: `/api/public/t/${qr}/calls`, headers: { 'idempotency-key': clave }, payload: { kind: 'WAITER' } });
    expect(r1.statusCode).toBe(201);
    expect(r2.headers['idempotent-replay']).toBeUndefined();
  });
});
