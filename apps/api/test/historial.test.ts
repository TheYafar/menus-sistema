/** Historial de pedidos: lista con filtros y totales, y el detalle con la cuenta, los pagos y lo que pasó. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { DetallePedidoDTO, HistorialDTO } from '@mesaqr/shared';
import { buildApp } from '../src/app';
import { prisma } from '../src/db';

let app: FastifyInstance;
const uid = Math.random().toString(36).slice(2, 8);
const auth = (t: string) => ({ authorization: `Bearer ${t}` });
let n = 0;

async function negocio() {
  n++;
  const owner = (await app.inject({ method: 'POST', url: '/api/auth/register', payload: { businessName: `Historial ${n}`, name: 'Dueño', email: `hist-${uid}-${n}@test.com`, password: 'secreta123' } })).json();
  const h = auth(owner.token);
  const mk = async (role: string) => {
    const email = `hist-${role.toLowerCase()}-${uid}-${n}@test.com`;
    await app.inject({ method: 'POST', url: '/api/users', headers: h, payload: { name: `Ana ${role}`, email, password: 'clave1234', role } });
    return (await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: 'clave1234' } })).json().token as string;
  };
  const cat = (await app.inject({ method: 'POST', url: '/api/categories', headers: h, payload: { name: 'Perros' } })).json();
  const prod = (await app.inject({ method: 'POST', url: '/api/products', headers: h, payload: { categoryId: cat.id, name: 'Perro especial', priceCents: 500 } })).json();
  await app.inject({ method: 'PUT', url: '/api/payment-methods', headers: h, payload: [{ kind: 'EFECTIVO_USD', enabled: true, details: {} }] });
  await app.inject({ method: 'POST', url: '/api/tables/bulk', headers: h, payload: { count: 1 } });
  const mesa = (await app.inject({ method: 'GET', url: '/api/tables', headers: h })).json()[0];
  return { owner: owner.token as string, productId: prod.id as string, mesa, cashier: await mk('CASHIER'), waiter: await mk('WAITER') };
}

beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe('historial de pedidos', () => {
  let b: Awaited<ReturnType<typeof negocio>>;
  let idMesa: string; let numRetiro: number;
  const hist = (q = '', token = b.owner) => app.inject({ method: 'GET', url: `/api/historial${q}`, headers: auth(token) });

  beforeAll(async () => {
    b = await negocio();
    await app.inject({ method: 'POST', url: '/api/cash/open', headers: auth(b.cashier), payload: { openingUsdCents: 0 } });
    // 1) mesa por QR, cobrada en efectivo (dólares en efectivo pagan 3 % de IGTF)
    const m = await app.inject({ method: 'POST', url: `/api/public/t/${b.mesa.qrToken}/orders`, payload: { items: [{ productId: b.productId, qty: 2 }], note: 'sin cebolla' } });
    idMesa = m.json().id;
    const cob = await app.inject({ method: 'POST', url: '/api/cobros', headers: auth(b.cashier), payload: { tableId: b.mesa.id, montos: { EFECTIVO_USD: 1030 } } });
    expect(cob.statusCode, cob.body).toBeLessThan(300);
    // 2) para retirar, anotado en el mostrador, sin cobrar
    const r = await app.inject({ method: 'POST', url: '/api/externos', headers: auth(b.cashier), payload: { channel: 'MOSTRADOR', type: 'RETIRO', customerName: 'Luis Pérez', customerPhone: '04141234567', items: [{ productId: b.productId, qty: 1, modifierIds: [] }] } });
    numRetiro = r.json().order.number;
    // 3) delivery por WhatsApp, cancelado
    const d = await app.inject({ method: 'POST', url: '/api/externos', headers: auth(b.cashier), payload: { channel: 'WHATSAPP', type: 'DELIVERY', customerName: 'Carla', customerPhone: '04245550000', address: 'Calle 5', items: [{ productId: b.productId, qty: 3, modifierIds: [] }] } });
    expect((await app.inject({ method: 'PATCH', url: `/api/orders/${d.json().order.id}/status`, headers: auth(b.owner), payload: { status: 'CANCELLED', reason: 'no contestó' } })).statusCode).toBe(200);
  });

  it('lista todo lo de hoy con su cobro y los totales', async () => {
    const r = await hist();
    expect(r.statusCode).toBe(200);
    const h = r.json() as HistorialDTO;
    expect(h.resumen).toEqual({ pedidos: 3, totalUsdCents: 1500, mesa: 1, retiro: 1, delivery: 0, cancelados: 1 });
    // el más nuevo primero
    expect(h.pedidos.map((p) => p.type)).toEqual(['DELIVERY', 'RETIRO', 'MESA']);
    const [deli, ret, mesa] = h.pedidos;
    expect(mesa).toMatchObject({ tableName: b.mesa.name, resumen: '2× Perro especial', unidades: 2, totalCents: 1000, cobro: 'PAGADO', metodos: ['EFECTIVO_USD'], source: 'CUSTOMER' });
    expect(ret).toMatchObject({ customerName: 'Luis Pérez', channel: 'MOSTRADOR', cobro: 'POR_COBRAR', createdByName: 'Ana CASHIER' });
    expect(deli).toMatchObject({ cobro: 'CANCELADO', status: 'CANCELLED', channel: 'WHATSAPP' });
    expect(h.hayMas).toBe(false);
  });

  it('filtra por tipo, cobro y búsqueda (nombre, teléfono, número, producto)', async () => {
    const cuantos = async (q: string) => ((await hist(q)).json() as HistorialDTO).pedidos.length;
    expect(await cuantos('?tipo=RETIRO')).toBe(1);
    expect(await cuantos('?tipo=DELIVERY')).toBe(1);
    expect(await cuantos('?cobro=PAGADO')).toBe(1);
    expect(await cuantos('?cobro=POR_COBRAR')).toBe(1);
    expect(await cuantos('?cobro=CANCELADO')).toBe(1);
    expect(await cuantos('?q=luis')).toBe(1);
    expect(await cuantos('?q=0414-123')).toBe(1);
    expect(await cuantos(`?q=%23${numRetiro}`)).toBe(1);
    expect(await cuantos('?q=perro')).toBe(3);
    expect(await cuantos('?desde=2020-01-01&hasta=2020-01-31')).toBe(0);
    expect((await hist('?tipo=OTRO')).statusCode).toBe(400);
  });

  it('el detalle trae la cuenta, los pagos y lo que pasó', async () => {
    const r = await app.inject({ method: 'GET', url: `/api/historial/${idMesa}`, headers: auth(b.cashier) });
    expect(r.statusCode).toBe(200);
    const d = r.json() as DetallePedidoDTO;
    expect(d.local.name).toBe(`Historial ${n}`);
    expect(d.order.note).toBe('sin cebolla');
    expect(d.cobro).toBe('PAGADO');
    expect(d.cuenta).toMatchObject({ subtotalCents: 1000, totalCents: 1000, paidCents: 1000, remainingCents: 0 });
    expect(d.cuenta!.payments[0]).toMatchObject({ kind: 'EFECTIVO_USD', status: 'VERIFIED', createdByName: 'Ana CASHIER' });
    expect(d.hitos[0].texto).toContain('desde el QR de la mesa');
    expect(d.hitos.some((x) => x.texto.startsWith('Cobrado: Efectivo'))).toBe(true);

    const c = (await hist('?cobro=CANCELADO')).json() as HistorialDTO;
    const det = (await app.inject({ method: 'GET', url: `/api/historial/${c.pedidos[0].id}`, headers: auth(b.owner) })).json() as DetallePedidoDTO;
    expect(det.cobro).toBe('CANCELADO');
    expect(det.hitos.at(-1)?.texto ?? '').toMatch(/Cancelado: “no contestó”/);
    expect(det.order.externo).toMatchObject({ customerName: 'Carla', address: 'Calle 5', channel: 'WHATSAPP' });
  });

  it('solo dueño, encargado y caja; nunca pedidos de otro negocio', async () => {
    expect((await hist('', b.waiter)).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: `/api/historial/${idMesa}`, headers: auth(b.waiter) })).statusCode).toBe(403);
    const otro = await negocio();
    expect((await app.inject({ method: 'GET', url: `/api/historial/${idMesa}`, headers: auth(otro.owner) })).statusCode).toBe(404);
    expect(((await hist('', otro.owner)).json() as HistorialDTO).pedidos).toEqual([]);
  });
});
