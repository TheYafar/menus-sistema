/**
 * Notificaciones push: se guardan las suscripciones de cada equipo y un llamado de una mesa
 * avisa SOLO a los equipos del personal de ese local (nunca a otro local ni a cocina).
 * El envío real se reemplaza por uno de prueba que anota a quién se mandó.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { TableDTO } from '@mesaqr/shared';
import { buildApp } from '../src/app';
import { prisma } from '../src/db';
import { usarEnviador } from '../src/services/push';

const uid = Math.random().toString(36).slice(2, 8);
let app: FastifyInstance;
const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const enviados: { endpoint: string; datos: any }[] = [];
const muertos = new Set<string>();
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function hasta(fn: () => boolean) { for (let i = 0; i < 40 && !fn(); i++) await esperar(25); }

const llave = (n: number) => Buffer.alloc(n, 7).toString('base64url');
const sub = (nombre: string) => ({ endpoint: `https://push.example.com/${nombre}-${uid}`, keys: { p256dh: llave(65), auth: llave(16) } });

interface Local { token: string; tenantId: string; mesa: TableDTO; cocina: string; mesonero: string }
async function local(n: string): Promise<Local> {
  const r = (await app.inject({ method: 'POST', url: '/api/auth/register', payload: { businessName: `Local ${n}`, name: 'Dueño', email: `push-${n}-${uid}@test.com`, password: 'secreta123' } })).json();
  await app.inject({ method: 'POST', url: '/api/tables/bulk', headers: auth(r.token), payload: { count: 1, zone: 'Terraza' } });
  const mesa = (await app.inject({ method: 'GET', url: '/api/tables', headers: auth(r.token) })).json()[0];
  const persona = async (role: string) => {
    const email = `push-${n}-${role}-${uid}@test.com`.toLowerCase();
    await app.inject({ method: 'POST', url: '/api/users', headers: auth(r.token), payload: { name: role, email, password: 'secreta123', role } });
    return (await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: 'secreta123' } })).json().token as string;
  };
  return { token: r.token, tenantId: r.tenant.id, mesa, cocina: await persona('KITCHEN'), mesonero: await persona('WAITER') };
}
const suscribir = (token: string, s: ReturnType<typeof sub>) => app.inject({ method: 'POST', url: '/api/push/suscribir', headers: auth(token), payload: s });

let A: Local; let B: Local;
beforeAll(async () => {
  usarEnviador(async (s, datos) => {
    if (muertos.has(s.endpoint)) throw Object.assign(new Error('gone'), { statusCode: 410 });
    enviados.push({ endpoint: s.endpoint, datos: JSON.parse(datos) });
  });
  app = await buildApp();
  A = await local('a'); B = await local('b');
  for (const [t, nombre] of [[A.mesonero, 'a-mesonero'], [A.cocina, 'a-cocina'], [B.token, 'b-dueno']] as const) {
    expect((await suscribir(t, sub(nombre))).statusCode).toBeLessThan(300);
  }
});
afterAll(async () => { await app.close(); });
beforeEach(() => { enviados.length = 0; });

describe('push', () => {
  it('da la clave pública', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/push/clave', headers: auth(A.mesonero) });
    expect(r.statusCode).toBe(200);
    expect(r.json().publicKey).toMatch(/^[A-Za-z0-9_-]{80,}$/);
  });

  it('rechaza suscripciones raras y exige sesión', async () => {
    expect((await app.inject({ method: 'POST', url: '/api/push/suscribir', payload: sub('x') })).statusCode).toBe(401);
    expect((await suscribir(A.mesonero, { ...sub('x'), endpoint: 'http://inseguro.example.com/x' })).statusCode).toBe(400);
    expect((await suscribir(A.mesonero, { ...sub('x'), keys: { p256dh: 'no vale!', auth: 'x' } })).statusCode).toBe(400);
  });

  it('un llamado de la mesa avisa solo al personal de ese local (no a cocina, no al otro local)', async () => {
    const r = await app.inject({ method: 'POST', url: `/api/public/t/${A.mesa.qrToken}/calls`, payload: { kind: 'WAITER', message: 'más hielo' } });
    expect(r.statusCode).toBeLessThan(300);
    await hasta(() => enviados.length > 0);
    await esperar(100);
    expect(enviados.map((e) => e.endpoint)).toEqual([`https://push.example.com/a-mesonero-${uid}`]);
    const d = enviados[0].datos;
    expect(d.title).toBe(`${A.mesa.name} · Terraza`);
    expect(d.body).toBe('Llama al mesonero: “más hielo”');
    expect(d.kind).toBe('WAITER');
    expect(d.url).toBe(`/panel/sala?mesa=${A.mesa.id}`);

    // al atenderlo, se cierra en los teléfonos
    enviados.length = 0;
    const call = (await app.inject({ method: 'GET', url: '/api/calls', headers: auth(A.mesonero) })).json()[0];
    await app.inject({ method: 'PATCH', url: `/api/calls/${call.id}/attend`, headers: auth(A.mesonero) });
    await hasta(() => enviados.length > 0);
    expect(enviados[0].datos.cerrar).toBe(true);
    expect(enviados[0].datos.tag).toBe(d.tag);
  });

  it('un equipo que se suscribe con otra cuenta pasa a esa cuenta (no recibe del local anterior)', async () => {
    const s = sub('compartido');
    await suscribir(A.mesonero, s);
    await suscribir(B.token, s);
    const fila = await prisma.pushSubscription.findUnique({ where: { endpoint: s.endpoint } });
    expect(fila?.tenantId).toBe(B.tenantId);
    await app.inject({ method: 'POST', url: `/api/public/t/${A.mesa.qrToken}/calls`, payload: { kind: 'WAITER' } });
    await hasta(() => enviados.length > 0); await esperar(100);
    expect(enviados.map((e) => e.endpoint)).not.toContain(s.endpoint);
    await app.inject({ method: 'POST', url: '/api/push/quitar', headers: auth(B.token), payload: { endpoint: s.endpoint } });
  });

  it('probar envía solo a quien lo pide; las suscripciones vencidas se borran', async () => {
    const s = sub('vencida');
    await suscribir(A.token, s);
    muertos.add(s.endpoint);
    const r = await app.inject({ method: 'POST', url: '/api/push/probar', headers: auth(A.token) });
    expect(r.statusCode).toBeLessThan(300);
    expect(await prisma.pushSubscription.findUnique({ where: { endpoint: s.endpoint } })).toBeNull();
    expect(enviados.filter((e) => !e.endpoint.includes('vencida'))).toEqual([]);
  });

  it('pedido listo: avisa al mesonero; la cocina no puede marcarlo entregado', async () => {
    const cat = (await app.inject({ method: 'POST', url: '/api/categories', headers: auth(A.token), payload: { name: 'Comida' } })).json();
    const prod = (await app.inject({ method: 'POST', url: '/api/products', headers: auth(A.token), payload: { categoryId: cat.id, name: 'Perro especial', priceCents: 350 } })).json();
    const o = (await app.inject({ method: 'POST', url: `/api/public/t/${A.mesa.qrToken}/orders`, payload: { items: [{ productId: prod.id, qty: 2 }] } })).json();
    const estado = (token: string, status: string) => app.inject({ method: 'PATCH', url: `/api/orders/${o.id}/status`, headers: auth(token), payload: { status } });
    expect((await estado(A.cocina, 'PREPARING')).statusCode).toBe(200);
    // el dueño también tiene avisos activados: el "listo" NO le llega (solo al mesonero)
    await suscribir(A.token, sub('a-dueno'));
    enviados.length = 0;
    expect((await estado(A.cocina, 'READY')).statusCode).toBe(200);
    await hasta(() => enviados.length > 0); await esperar(100);
    expect(enviados.map((e) => e.endpoint)).toEqual([`https://push.example.com/a-mesonero-${uid}`]);
    expect(enviados[0].datos.title).toBe(`Listo para llevar · ${A.mesa.name}`);
    expect(enviados[0].datos.body).toContain('2 Perro especial');

    expect((await estado(A.cocina, 'DELIVERED')).statusCode).toBe(403);
    enviados.length = 0;
    expect((await estado(A.mesonero, 'DELIVERED')).statusCode).toBe(200);
    await hasta(() => enviados.length > 0);
    expect(enviados[0].datos.cerrar).toBe(true);
  });

  it('quitar y cerrar sesión en todos los equipos borran las suscripciones', async () => {
    const s = sub('quitar');
    await suscribir(A.mesonero, s);
    // otro usuario no puede quitar la ajena
    await app.inject({ method: 'POST', url: '/api/push/quitar', headers: auth(B.token), payload: { endpoint: s.endpoint } });
    expect(await prisma.pushSubscription.findUnique({ where: { endpoint: s.endpoint } })).not.toBeNull();
    await app.inject({ method: 'POST', url: '/api/push/quitar', headers: auth(A.mesonero), payload: { endpoint: s.endpoint } });
    expect(await prisma.pushSubscription.findUnique({ where: { endpoint: s.endpoint } })).toBeNull();

    await suscribir(A.mesonero, sub('todos'));
    await app.inject({ method: 'POST', url: '/api/auth/logout-all', headers: auth(A.mesonero) });
    const u = await prisma.pushSubscription.count({ where: { endpoint: { contains: `todos-${uid}` } } });
    expect(u).toBe(0);
  });
  it('cada pedido nuevo: aviso solo al dueño que lo activó, con lo que pidieron (no los que toma él)', async () => {
    const cat = (await app.inject({ method: 'POST', url: '/api/categories', headers: auth(A.token), payload: { name: 'Bebidas' } })).json();
    const burger = (await app.inject({ method: 'POST', url: '/api/products', headers: auth(A.token), payload: { categoryId: cat.id, name: 'Hamburguesa doble', priceCents: 650 } })).json();
    const papelon = (await app.inject({ method: 'POST', url: '/api/products', headers: auth(A.token), payload: { categoryId: cat.id, name: 'Papelón', priceCents: 150 } })).json();

    // (el mesonero de A cerró sesión en todos lados en la prueba anterior: entra de nuevo)
    const mesonero = (await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `push-a-waiter-${uid}@test.com`.toLowerCase(), password: 'secreta123' } })).json().token as string;
    // solo el propietario puede pedirlo
    expect((await suscribir(mesonero, { ...sub('a-mes-ped'), pedidos: true } as any)).statusCode).toBe(403);
    const dueno = { ...sub('a-dueno-pedidos'), pedidos: true, llamados: false };
    expect((await suscribir(A.token, dueno as any)).statusCode).toBe(201);
    expect((await app.inject({ method: 'POST', url: '/api/push/estado', headers: auth(A.token), payload: { endpoint: dueno.endpoint } })).json()).toEqual({ llamados: false, pedidos: true });
    // el dueño del otro local también lo tiene: no le llegan los pedidos de A
    await suscribir(B.token, { ...sub('b-dueno-pedidos'), pedidos: true } as any);

    enviados.length = 0;
    const desdeMesa = await app.inject({ method: 'POST', url: `/api/public/t/${A.mesa.qrToken}/orders`, payload: { items: [{ productId: burger.id, qty: 2 }, { productId: papelon.id, qty: 1 }], note: 'sin cebolla' } });
    expect(desdeMesa.statusCode).toBe(201);
    await hasta(() => enviados.length > 0); await esperar(100);
    expect(enviados.map((e) => e.endpoint)).toEqual([dueno.endpoint]);
    const d = enviados[0].datos;
    expect(d.title).toBe(`🔔 Nuevo pedido · ${A.mesa.name}`);
    expect(d.body).toBe(`#${desdeMesa.json().number}: 2× Hamburguesa doble, 1× Papelón · $14,50\nNota: sin cebolla`);
    expect(d.kind).toBe('PEDIDO');
    expect(d.url).toBe('/panel/cocina');

    // un llamado de mesa no le llega a ese teléfono (apagó los llamados), sí al mesonero
    enviados.length = 0;
    await app.inject({ method: 'POST', url: `/api/public/t/${A.mesa.qrToken}/calls`, payload: { kind: 'BILL' } });
    await hasta(() => enviados.length > 0); await esperar(100);
    expect(enviados.map((e) => e.endpoint)).not.toContain(dueno.endpoint);

    // el que toma el mesonero sí le avisa; el que toma él mismo, no
    enviados.length = 0;
    await app.inject({ method: 'POST', url: '/api/orders', headers: auth(mesonero), payload: { tableId: A.mesa.id, items: [{ productId: papelon.id, qty: 3 }] } });
    await hasta(() => enviados.length > 0); await esperar(100);
    expect(enviados.map((e) => e.endpoint)).toEqual([dueno.endpoint]);
    expect(enviados[0].datos.body).toContain('3× Papelón · $4,50 (lo tomó WAITER)');
    enviados.length = 0;
    await app.inject({ method: 'POST', url: '/api/orders', headers: auth(A.token), payload: { tableId: A.mesa.id, items: [{ productId: papelon.id, qty: 1 }] } });
    await esperar(200);
    expect(enviados).toEqual([]);

    // al apagarlo deja de llegar
    expect((await app.inject({ method: 'POST', url: '/api/push/ajustar', headers: auth(A.token), payload: { endpoint: dueno.endpoint, pedidos: false } })).json()).toEqual({ ok: true });
    expect((await app.inject({ method: 'POST', url: '/api/push/ajustar', headers: auth(mesonero), payload: { endpoint: dueno.endpoint, pedidos: true } })).statusCode).toBe(403);
    enviados.length = 0;
    await app.inject({ method: 'POST', url: `/api/public/t/${A.mesa.qrToken}/orders`, payload: { items: [{ productId: burger.id, qty: 1 }] } });
    await esperar(200);
    expect(enviados.map((e) => e.endpoint)).not.toContain(dueno.endpoint);

    // si el teléfono pasa a otra cuenta, no hereda el aviso de cada pedido
    await suscribir(mesonero, sub('a-dueno-pedidos'));
    expect(await prisma.pushSubscription.findUnique({ where: { endpoint: dueno.endpoint }, select: { pedidos: true, llamados: true } })).toEqual({ pedidos: false, llamados: true });
  });
  it('pedido por el link: al dueño con "cada pedido" le suena UNA sola vez', async () => {
    const t = await prisma.tenant.findUniqueOrThrow({ where: { id: A.tenantId }, select: { slug: true } });
    await app.inject({ method: 'PUT', url: '/api/pedidos-online', headers: auth(A.token), payload: { onlineEnabled: true, pickupEnabled: true, deliveryEnabled: false } });
    const prod = await prisma.product.findFirstOrThrow({ where: { tenantId: A.tenantId, name: 'Papelón' } });
    const tel = { ...sub('a-dueno-todo'), pedidos: true, llamados: true };
    await suscribir(A.token, tel as any);
    enviados.length = 0;
    const r = await app.inject({ method: 'POST', url: `/api/public/l/${t.slug}/orders`, payload: { items: [{ productId: prod.id, qty: 2, modifierIds: [] }], type: 'RETIRO', customerName: 'María', customerPhone: '04145551234' } });
    expect(r.statusCode).toBe(201);
    await hasta(() => enviados.length > 0); await esperar(150);
    const alDueno = enviados.filter((e) => e.endpoint === tel.endpoint);
    expect(alDueno).toHaveLength(1);
    expect(alDueno[0].datos.title).toBe('🔔 Nuevo pedido · Para retirar · María');
    expect(alDueno[0].datos.body).toContain('2× Papelón · $3,00');
    expect(alDueno[0].datos.url).toBe('/panel/delivery');
  });
});
