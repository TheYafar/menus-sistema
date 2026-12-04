/** Capture del pago: el cliente lo adjunta, solo la caja de ESE local lo ve. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { PaymentDTO, TableDTO } from '@mesaqr/shared';
import { buildApp } from '../src/app';
import { prisma } from '../src/db';
import { limpiarComprobantes } from '../src/services/comprobante';

let app: FastifyInstance;
const uid = Math.random().toString(36).slice(2, 8);
let n = 0;
const auth = (t: string) => ({ authorization: `Bearer ${t}` });
// PNG de 1x1 real
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function local() {
  n++;
  const owner = (await app.inject({ method: 'POST', url: '/api/auth/register', payload: { businessName: `Capture ${n}`, name: 'Dueño', email: `cap-${uid}-${n}@test.com`, password: 'secreta123' } })).json();
  const h = auth(owner.token);
  await app.inject({ method: 'PUT', url: '/api/tenant/rate', headers: h, payload: { rateBsCents: 24550 } });
  await app.inject({ method: 'POST', url: '/api/tables/bulk', headers: h, payload: { count: 1 } });
  const qr = ((await app.inject({ method: 'GET', url: '/api/tables', headers: h })).json() as TableDTO[])[0].qrToken;
  const cat = (await app.inject({ method: 'POST', url: '/api/categories', headers: h, payload: { name: 'Perros' } })).json();
  const prod = (await app.inject({ method: 'POST', url: '/api/products', headers: h, payload: { categoryId: cat.id, name: 'Combo', priceCents: 1000 } })).json();
  await app.inject({ method: 'PUT', url: '/api/payment-methods', headers: h, payload: [{ kind: 'PAGO_MOVIL', enabled: true, details: { bank: '0102', phone: '04145551234', idDoc: 'J-1' } }] });
  await app.inject({ method: 'POST', url: `/api/public/t/${qr}/orders`, payload: { items: [{ productId: prod.id, qty: 1, modifierIds: [] }] } });
  return { token: owner.token as string, qr };
}

beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe('capture del pago', () => {
  it('el cliente lo adjunta y la caja lo ve; otro local no', async () => {
    const a = await local();
    const b = await local();
    const r = await app.inject({ method: 'POST', url: `/api/public/t/${a.qr}/payments`, payload: { kind: 'PAGO_MOVIL', reference: '048213', comprobante: PNG } });
    expect(r.statusCode).toBe(201);
    expect(r.json().comprobante).toBe(true);
    const id = r.json().id as string;

    const pend = (await app.inject({ method: 'GET', url: '/api/payments?status=REPORTED', headers: auth(a.token) })).json() as PaymentDTO[];
    expect(pend.find((p) => p.id === id)?.comprobante).toBe(true);

    const img = await app.inject({ method: 'GET', url: `/api/payments/${id}/comprobante`, headers: auth(a.token) });
    expect(img.statusCode).toBe(200);
    expect(img.headers['content-type']).toBe('image/png');
    expect(img.headers['cache-control']).toMatch(/private/);
    expect(img.rawPayload.subarray(1, 4).toString()).toBe('PNG');

    // ni otro local ni alguien sin sesión
    expect((await app.inject({ method: 'GET', url: `/api/payments/${id}/comprobante`, headers: auth(b.token) })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: `/api/payments/${id}/comprobante` })).statusCode).toBe(401);
  });

  it('sin capture sigue funcionando como antes', async () => {
    const a = await local();
    const r = await app.inject({ method: 'POST', url: `/api/public/t/${a.qr}/payments`, payload: { kind: 'PAGO_MOVIL', reference: '111222' } });
    expect(r.statusCode).toBe(201);
    expect(r.json().comprobante).toBe(false);
    expect((await app.inject({ method: 'GET', url: `/api/payments/${r.json().id}/comprobante`, headers: auth(a.token) })).statusCode).toBe(404);
  });

  it('rechaza lo que no es una imagen o es muy pesado', async () => {
    const a = await local();
    const falso = 'data:image/png;base64,' + Buffer.from('<script>alert(1)</script>').toString('base64');
    expect((await app.inject({ method: 'POST', url: `/api/public/t/${a.qr}/payments`, payload: { kind: 'PAGO_MOVIL', reference: '048213', comprobante: falso } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: `/api/public/t/${a.qr}/payments`, payload: { kind: 'PAGO_MOVIL', reference: '048213', comprobante: 'data:image/svg+xml;base64,PHN2Zz4=' } })).statusCode).toBe(400);
    const grande = 'data:image/png;base64,' + Buffer.concat([Buffer.from(PNG.split(',')[1], 'base64'), Buffer.alloc(950 * 1024)]).toString('base64');
    expect([400, 413]).toContain((await app.inject({ method: 'POST', url: `/api/public/t/${a.qr}/payments`, payload: { kind: 'PAGO_MOVIL', reference: '048213', comprobante: grande } })).statusCode);
    // no quedó ningún pago a medias
    const pend = (await app.inject({ method: 'GET', url: '/api/payments?status=REPORTED', headers: auth(a.token) })).json() as PaymentDTO[];
    expect(pend).toHaveLength(0);
  });

  it('los captures viejos se borran solos', async () => {
    const a = await local();
    const id = (await app.inject({ method: 'POST', url: `/api/public/t/${a.qr}/payments`, payload: { kind: 'PAGO_MOVIL', reference: '048213', comprobante: PNG } })).json().id as string;
    await prisma.comprobante.update({ where: { paymentId: id }, data: { createdAt: new Date(Date.now() - 61 * 86400_000) } });
    await limpiarComprobantes();
    expect(await prisma.comprobante.findUnique({ where: { paymentId: id } })).toBeNull();
    expect(await prisma.payment.findUnique({ where: { id } })).not.toBeNull();
  });
});
