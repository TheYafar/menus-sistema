/** Tarjeta de sellos y reseñas. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { BillDTO, FidelidadPublicaDTO, TableDTO } from '@mesaqr/shared';
import { buildApp } from '../src/app';
import { prisma } from '../src/db';

let app: FastifyInstance;
const uid = Math.random().toString(36).slice(2, 8);
const auth = (t: string) => ({ authorization: `Bearer ${t}` });

beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe('tarjeta de sellos y reseñas', () => {
  let owner: string; let cashier: string; let qr: string; let tableId: string; let prod: string; let slug: string;
  beforeAll(async () => {
    const o = (await app.inject({ method: 'POST', url: '/api/auth/register', payload: { businessName: 'Sellos', name: 'Dueña', email: `fid-${uid}@test.com`, password: 'secreta123' } })).json();
    owner = o.token; slug = o.tenant.slug;
    const h = auth(owner);
    const email = `caja-fid-${uid}@test.com`;
    await app.inject({ method: 'POST', url: '/api/users', headers: h, payload: { name: 'Caja', email, password: 'clave1234', role: 'CASHIER' } });
    cashier = (await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: 'clave1234' } })).json().token;
    await app.inject({ method: 'POST', url: '/api/tables/bulk', headers: h, payload: { count: 1 } });
    const t = ((await app.inject({ method: 'GET', url: '/api/tables', headers: h })).json() as TableDTO[])[0];
    qr = t.qrToken; tableId = t.id;
    const cat = (await app.inject({ method: 'POST', url: '/api/categories', headers: h, payload: { name: 'Perros' } })).json();
    prod = (await app.inject({ method: 'POST', url: '/api/products', headers: h, payload: { categoryId: cat.id, name: 'Perro', priceCents: 600 } })).json().id;
    await app.inject({ method: 'PUT', url: '/api/payment-methods', headers: h, payload: [{ kind: 'EFECTIVO_USD', enabled: true, details: {} }] });
    await app.inject({ method: 'POST', url: '/api/cash/open', headers: auth(cashier), payload: { openingUsdCents: 0, openingBsCents: 0 } });
  });

  // (la mesa solo puede pedir 5 veces por minuto: los pedidos anteriores se "envejecen")
  const pedir = async (qty = 1) => {
    await prisma.order.updateMany({ where: { tableId }, data: { createdAt: new Date(Date.now() - 3600_000) } });
    return pedirYa(qty);
  };
  const pedirYa = (qty: number) => app.inject({ method: 'POST', url: `/api/public/t/${qr}/orders`, payload: { items: [{ productId: prod, qty, modifierIds: [] }] } });
  const bill = async () => (await app.inject({ method: 'GET', url: `/api/tables/${tableId}/bill`, headers: auth(cashier) })).json() as BillDTO;
  const cobrar = async () => {
    const b = await bill();
    const r = await app.inject({ method: 'POST', url: '/api/payments', headers: auth(cashier), payload: { tableId, kind: 'EFECTIVO_USD', receivedCents: b.remainingCents + 500 } });
    expect(r.statusCode).toBe(201);
    return b.sessionId!;
  };
  const fid = async (s?: string) => (await app.inject({ method: 'GET', url: `/api/public/t/${qr}/fidelidad${s ? `?s=${s}` : ''}` })).json() as FidelidadPublicaDTO;

  it('apagada por defecto; solo el dueño la configura', async () => {
    expect((await fid()).enabled).toBe(false);
    const cfg = { loyaltyEnabled: true, loyaltyStamps: 3, loyaltyMinCents: 500, loyaltyRewardCents: 600, loyaltyRewardText: 'Un perro gratis', googleReviewUrl: 'https://g.page/r/abc123/review' };
    expect((await app.inject({ method: 'PUT', url: '/api/fidelidad', headers: auth(cashier), payload: cfg })).statusCode).toBe(403);
    expect((await app.inject({ method: 'PUT', url: '/api/fidelidad', headers: auth(owner), payload: { ...cfg, googleReviewUrl: 'https://malo.com/x' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'PUT', url: '/api/fidelidad', headers: auth(owner), payload: cfg })).statusCode).toBe(200);
    expect(await fid()).toMatchObject({ enabled: true, needed: 3, rewardText: 'Un perro gratis', googleReviewUrl: 'https://g.page/r/abc123/review' });
  });

  it('el cliente da su teléfono y al pagar suma un sello (una sola vez)', async () => {
    expect((await app.inject({ method: 'POST', url: `/api/public/t/${qr}/fidelidad`, payload: { phone: '0414-555-1234' } })).statusCode).toBe(400); // sin pedido
    await pedir();
    const r = await app.inject({ method: 'POST', url: `/api/public/t/${qr}/fidelidad`, payload: { phone: '0414-555-1234', name: 'Ana' } });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ phone: '•••• 1234', stamps: 0, needed: 3 });
    // no se cambia desde la mesa una vez puesto
    expect((await app.inject({ method: 'POST', url: `/api/public/t/${qr}/fidelidad`, payload: { phone: '0412-000-0000' } })).statusCode).toBe(409);
    const sid = await cobrar();
    expect((await fid(sid)).tarjeta).toMatchObject({ stamps: 1 });
    // compras chicas no suman
    await pedir(); // $6 sí suma
    await app.inject({ method: 'PUT', url: `/api/tables/${tableId}/fidelidad`, headers: auth(cashier), payload: { phone: '04145551234' } });
    await cobrar();
    await pedir(); await app.inject({ method: 'PUT', url: `/api/tables/${tableId}/fidelidad`, headers: auth(cashier), payload: { phone: '+58 414 555 1234' } });
    await cobrar();
    const card = await prisma.loyaltyCard.findFirstOrThrow({ where: { phone: '584145551234', tenant: { slug } } });
    expect(card).toMatchObject({ stamps: 3, totalStamps: 3, name: 'Ana' });
  });

  it('la caja aplica el premio: descuenta en la cuenta y gasta los sellos', async () => {
    await pedir(2); // $12
    await app.inject({ method: 'PUT', url: `/api/tables/${tableId}/fidelidad`, headers: auth(cashier), payload: { phone: '04145551234' } });
    let b = await bill();
    expect(b.fidelidad).toMatchObject({ premioListo: true, aplicado: false });
    // el cliente no puede aplicarlo (no hay ruta pública) y el mesonero tampoco
    const r = await app.inject({ method: 'POST', url: `/api/tables/${tableId}/premio`, headers: auth(cashier) });
    expect(r.statusCode).toBe(200);
    b = await bill();
    expect(b).toMatchObject({ totalCents: 600, discountCents: 600, remainingCents: 600 });
    expect(b.fidelidad).toMatchObject({ stamps: 0, aplicado: true });
    expect((await app.inject({ method: 'POST', url: `/api/tables/${tableId}/premio`, headers: auth(cashier) })).statusCode).toBe(409);
    // quitarlo devuelve los sellos
    expect((await app.inject({ method: 'DELETE', url: `/api/tables/${tableId}/premio`, headers: auth(cashier) })).statusCode).toBe(200);
    expect((await bill()).fidelidad).toMatchObject({ stamps: 3, aplicado: false });
    await app.inject({ method: 'POST', url: `/api/tables/${tableId}/premio`, headers: auth(cashier) });
    const sid = await cobrar(); // paga $6 y suma su sello
    expect((await fid(sid)).tarjeta).toMatchObject({ stamps: 1 });
  });

  it('un premio que cubre toda la cuenta la cierra solo', async () => {
    await prisma.loyaltyCard.updateMany({ where: { phone: '584145551234' }, data: { stamps: 3 } });
    await pedir(1); // $6, premio $6
    await app.inject({ method: 'PUT', url: `/api/tables/${tableId}/fidelidad`, headers: auth(cashier), payload: { phone: '04145551234' } });
    await app.inject({ method: 'POST', url: `/api/tables/${tableId}/premio`, headers: auth(cashier) });
    expect((await bill()).sessionId).toBeNull();
  });

  it('reseña: una por cuenta, después de pagar; el dueño ve el resumen', async () => {
    await pedir();
    const sid = await cobrar();
    const r = await app.inject({ method: 'POST', url: `/api/public/t/${qr}/resena`, payload: { sessionId: sid, rating: 5, comment: '¡Buenísimo!' } });
    expect(r.statusCode).toBe(201);
    expect(r.json().googleReviewUrl).toBe('https://g.page/r/abc123/review');
    expect((await app.inject({ method: 'POST', url: `/api/public/t/${qr}/resena`, payload: { sessionId: sid, rating: 1 } })).statusCode).toBe(409);
    expect((await app.inject({ method: 'POST', url: `/api/public/t/${qr}/resena`, payload: { sessionId: sid, rating: 9 } })).statusCode).toBe(400);
    const res = (await app.inject({ method: 'GET', url: '/api/resenas', headers: auth(owner) })).json();
    expect(res).toMatchObject({ promedio: 5, total: 1, porEstrellas: [0, 0, 0, 0, 1], clientesConTarjeta: 1 });
    expect(res.premios.count).toBe(2);
    expect((await app.inject({ method: 'GET', url: '/api/resenas', headers: auth(cashier) })).statusCode).toBe(403);
  });

  it('pedidos para llevar: el teléfono del pedido entra solo a la tarjeta', async () => {
    await app.inject({ method: 'PUT', url: '/api/pedidos-online', headers: auth(owner), payload: { onlineEnabled: true, pickupEnabled: true, deliveryEnabled: false } });
    const r = (await app.inject({ method: 'POST', url: `/api/public/l/${slug}/orders`, payload: { type: 'RETIRO', customerName: 'Beto', customerPhone: '0424-777-8899', items: [{ productId: prod, qty: 1, modifierIds: [] }] } })).json();
    const f = (await app.inject({ method: 'GET', url: `/api/public/t/${r.trackToken}/fidelidad` })).json();
    expect(f.tarjeta).toMatchObject({ phone: '•••• 8899', stamps: 0 });
  });
});
