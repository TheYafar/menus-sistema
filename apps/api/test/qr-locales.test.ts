/**
 * QR → local correcto, con el servidor de verdad y conexiones en vivo (Socket.IO).
 *
 * Dos locales, los dos con una "Mesa 1". Se comprueba que el QR de cada mesa abre el menú de SU
 * local y que pedidos, llamados y avisos en vivo llegan solo al personal de ese local.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { io as conectar, type Socket } from 'socket.io-client';
import { EVENTS, type OrderDTO, type PublicMenuDTO, type ServiceCallDTO, type TableDTO } from '@mesaqr/shared';
import { buildApp } from '../src/app';
import { prisma } from '../src/db';
import { attachRealtime, noopRealtime, type Realtime } from '../src/realtime';
import { tableUrl } from '../src/routes/tables';

const uid = Math.random().toString(36).slice(2, 8);
const realtime: { current: Realtime } = { current: noopRealtime };
let app: FastifyInstance;
let cerrarIo: () => Promise<void>;
let base = '';
const sockets: Socket[] = [];

interface Local {
  nombre: string; token: string; tenantId: string;
  productoId: string; mesa: TableDTO; mesa2: TableDTO;
  avisos: { event: string; payload: any }[];
}
const auth = (t: string) => ({ authorization: `Bearer ${t}` });

async function crearLocal(nombre: string, producto: string): Promise<Local> {
  const r = await app.inject({ method: 'POST', url: '/api/auth/register', payload: { businessName: nombre, name: 'Dueño', email: `qr-${nombre.replace(/\W/g, '')}-${uid}@test.com`.toLowerCase(), password: 'secreta123' } });
  const { token, tenant } = r.json();
  const cat = (await app.inject({ method: 'POST', url: '/api/categories', headers: auth(token), payload: { name: 'Comida' } })).json();
  const p = (await app.inject({ method: 'POST', url: '/api/products', headers: auth(token), payload: { categoryId: cat.id, name: producto, priceCents: 500 } })).json();
  await app.inject({ method: 'POST', url: '/api/tables/bulk', headers: auth(token), payload: { count: 2, zone: 'Terraza' } });
  const mesas = (await app.inject({ method: 'GET', url: '/api/tables', headers: auth(token) })).json() as TableDTO[];
  return { nombre, token, tenantId: tenant.id, productoId: p.id, mesa: mesas[0], mesa2: mesas[1], avisos: [] };
}

/** Conecta un socket (personal o cliente) y espera a que el servidor lo acepte. */
function socket(auth: { token?: string; qrToken?: string }, avisos?: { event: string; payload: any }[]) {
  return new Promise<Socket>((ok, mal) => {
    const s = conectar(base, { path: '/socket.io', auth, transports: ['websocket'], reconnection: false, forceNew: true });
    sockets.push(s);
    s.onAny((event, payload) => avisos?.push({ event, payload }));
    s.on('ready', () => ok(s));
    s.on('unauthorized', () => mal(new Error('rechazado')));
    s.on('connect_error', mal);
  });
}
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Espera hasta que llegue un aviso (o se rinde a los 2 s). */
async function hasta(fn: () => boolean) {
  for (let i = 0; i < 40 && !fn(); i++) await esperar(50);
}

let A: Local;
let B: Local;
const clienteA: { event: string; payload: any }[] = [];
const clienteB: { event: string; payload: any }[] = [];

beforeAll(async () => {
  app = await buildApp({ realtime });
  await app.listen({ port: 0, host: '127.0.0.1' });
  const io = attachRealtime(app.server, app, true);
  realtime.current = io;
  cerrarIo = io.close;
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;

  A = await crearLocal('Local Uno', 'Arepa Reina');
  B = await crearLocal('Local Dos', 'Pizza Margarita');
  // los dos locales tienen una mesa que se llama igual
  expect(A.mesa.name).toBe(B.mesa.name);

  await socket({ token: A.token }, A.avisos);
  await socket({ token: B.token }, B.avisos);
  await socket({ qrToken: A.mesa.qrToken }, clienteA);
  await socket({ qrToken: B.mesa.qrToken }, clienteB);
});

afterAll(async () => {
  for (const s of sockets) s.disconnect();
  await cerrarIo();
  await app.close();
  await prisma.$disconnect();
});

describe('el QR de cada mesa lleva a SU local', () => {
  it('cada QR apunta a una dirección distinta, con el código de esa mesa', () => {
    expect(tableUrl(A.mesa.qrToken)).toMatch(new RegExp(`/m/${A.mesa.qrToken}$`));
    expect(A.mesa.qrToken).not.toBe(B.mesa.qrToken);
    expect(A.mesa.qrToken).not.toBe(A.mesa2.qrToken);
  });

  it('al escanear se ve el nombre y el menú de ese local, nunca el del otro', async () => {
    const ma = (await app.inject({ method: 'GET', url: `/api/public/t/${A.mesa.qrToken}` })).json() as PublicMenuDTO;
    const mb = (await app.inject({ method: 'GET', url: `/api/public/t/${B.mesa.qrToken}` })).json() as PublicMenuDTO;
    expect(ma.tenant.name).toBe('Local Uno');
    expect(mb.tenant.name).toBe('Local Dos');
    const nombres = (m: PublicMenuDTO) => m.categories.flatMap((c) => c.products.map((p) => p.name));
    expect(nombres(ma)).toEqual(['Arepa Reina']);
    expect(nombres(mb)).toEqual(['Pizza Margarita']);
    expect(ma.table.id).toBe(A.mesa.id);
  });

  it('un QR inventado o mal copiado no abre ningún local', async () => {
    for (const qr of ['AAAAAAAAAAAA', A.mesa.qrToken.slice(0, -1) + (A.mesa.qrToken.endsWith('x') ? 'y' : 'x')]) {
      expect((await app.inject({ method: 'GET', url: `/api/public/t/${qr}` })).statusCode).toBe(404);
    }
  });
});

describe('lo que pide la mesa llega solo a su local', () => {
  it('el pedido de la Mesa 1 del Local Uno llega a su cocina, no a la del Local Dos', async () => {
    const r = await app.inject({ method: 'POST', url: `/api/public/t/${A.mesa.qrToken}/orders`, payload: { items: [{ productId: A.productoId, qty: 1 }] } });
    expect(r.statusCode).toBe(201);
    await hasta(() => A.avisos.some((e) => e.event === EVENTS.orderNew));

    const deA = (await app.inject({ method: 'GET', url: '/api/orders?scope=active', headers: auth(A.token) })).json() as OrderDTO[];
    const deB = (await app.inject({ method: 'GET', url: '/api/orders?scope=active', headers: auth(B.token) })).json() as OrderDTO[];
    expect(deA.map((o) => o.items[0].name)).toEqual(['Arepa Reina']);
    expect(deB).toEqual([]);

    // aviso en vivo: solo al personal del Local Uno
    expect(A.avisos.filter((e) => e.event === EVENTS.orderNew)).toHaveLength(1);
    expect(B.avisos.some((e) => e.event === EVENTS.orderNew)).toBe(false);
    // y el teléfono del cliente del Local Dos no se entera de nada
    expect(clienteB.some((e) => e.event.startsWith('order'))).toBe(false);
  });

  it('con el QR de un local no se puede pedir un producto del otro', async () => {
    const r = await app.inject({ method: 'POST', url: `/api/public/t/${A.mesa.qrToken}/orders`, payload: { items: [{ productId: B.productoId, qty: 1 }] } });
    expect(r.statusCode).toBeGreaterThanOrEqual(400);
    expect(r.statusCode).toBeLessThan(500);
    const deB = (await app.inject({ method: 'GET', url: '/api/orders?scope=active', headers: auth(B.token) })).json();
    expect(deB).toEqual([]);
  });

  it('"pedir la cuenta" suena solo en el Local Uno y dice qué mesa y en qué zona', async () => {
    const r = await app.inject({ method: 'POST', url: `/api/public/t/${A.mesa.qrToken}/calls`, payload: { kind: 'BILL' } });
    expect(r.statusCode).toBe(201);
    await hasta(() => A.avisos.some((e) => e.event === EVENTS.callNew));

    const llamado = A.avisos.find((e) => e.event === EVENTS.callNew)!.payload as ServiceCallDTO;
    expect(llamado).toMatchObject({ kind: 'BILL', tableId: A.mesa.id, tableName: A.mesa.name, tableZone: 'Terraza' });
    await esperar(150);
    expect(B.avisos.some((e) => e.event === EVENTS.callNew)).toBe(false);
    expect((await app.inject({ method: 'GET', url: '/api/calls', headers: auth(B.token) })).json()).toEqual([]);
  });

  it('el personal del otro local no puede atender ni ver ese llamado', async () => {
    const [c] = (await app.inject({ method: 'GET', url: '/api/calls', headers: auth(A.token) })).json() as ServiceCallDTO[];
    expect((await app.inject({ method: 'PATCH', url: `/api/calls/${c.id}/attend`, headers: auth(B.token) })).statusCode).toBe(404);
    // el mesonero del Local Uno sí, y el aviso de "atendido" llega a su local
    expect((await app.inject({ method: 'PATCH', url: `/api/calls/${c.id}/attend`, headers: auth(A.token) })).statusCode).toBe(200);
    await hasta(() => A.avisos.some((e) => e.event === EVENTS.callUpdated));
    expect(A.avisos.some((e) => e.event === EVENTS.callUpdated)).toBe(true);
    expect(B.avisos.some((e) => e.event === EVENTS.callUpdated)).toBe(false);
  });

  it('una conexión en vivo con un QR inventado se rechaza', async () => {
    await expect(socket({ qrToken: 'NoExisteEsto1' })).rejects.toThrow();
  });

  it('si el dueño regenera el QR, el código viejo deja de funcionar al instante', async () => {
    const viejo = A.mesa2.qrToken;
    const r = await app.inject({ method: 'POST', url: `/api/tables/${A.mesa2.id}/regenerate-qr`, headers: auth(A.token) });
    expect(r.statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: `/api/public/t/${viejo}` })).statusCode).toBe(404);
    await expect(socket({ qrToken: viejo })).rejects.toThrow();
    const nuevo = r.json().qrToken as string;
    expect(((await app.inject({ method: 'GET', url: `/api/public/t/${nuevo}` })).json() as PublicMenuDTO).tenant.name).toBe('Local Uno');
  });
});
