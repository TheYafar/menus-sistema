/** Pedidos para llevar: link de pedidos, retiro, delivery por zonas, repartidor y cobro. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { ExternoDTO, OrderDTO } from '@mesaqr/shared';
import { buildApp } from '../src/app';
import { prisma } from '../src/db';

let app: FastifyInstance;
const uid = Math.random().toString(36).slice(2, 8);
let n = 0;
const auth = (t: string) => ({ authorization: `Bearer ${t}` });

async function negocio() {
  n++;
  const owner = (await app.inject({ method: 'POST', url: '/api/auth/register', payload: { businessName: `Delivery ${n}`, name: 'Dueña', email: `deli-${uid}-${n}@test.com`, password: 'secreta123' } })).json();
  const h = auth(owner.token);
  const mk = async (role: string, i = 0) => {
    const email = `${role.toLowerCase()}${i}-${uid}-${n}@test.com`;
    await app.inject({ method: 'POST', url: '/api/users', headers: h, payload: { name: `${role} ${i}`, email, password: 'clave1234', role } });
    return (await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: 'clave1234' } })).json() as { token: string; user: { id: string } };
  };
  const cat = (await app.inject({ method: 'POST', url: '/api/categories', headers: h, payload: { name: 'Perros' } })).json();
  const prod = (await app.inject({ method: 'POST', url: '/api/products', headers: h, payload: { categoryId: cat.id, name: 'Perro especial', priceCents: 500 } })).json();
  await app.inject({ method: 'PUT', url: '/api/payment-methods', headers: h, payload: [{ kind: 'EFECTIVO_USD', enabled: true, details: {} }] });
  const d1 = await mk('DRIVER', 1);
  const d2 = await mk('DRIVER', 2);
  return {
    owner: owner.token as string, slug: owner.tenant.slug as string, tenantId: owner.tenant.id as string, productId: prod.id as string,
    cashier: (await mk('CASHIER')).token, waiter: (await mk('WAITER')).token, kitchen: (await mk('KITCHEN')).token, d1, d2,
  };
}
type Neg = Awaited<ReturnType<typeof negocio>>;

beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

const pedir = (b: Neg, datos: Record<string, unknown>) =>
  app.inject({ method: 'POST', url: `/api/public/l/${b.slug}/orders`, payload: { items: [{ productId: b.productId, qty: 2, modifierIds: [] }], ...datos } });

describe('link de pedidos', () => {
  let b: Neg;
  let zona: { id: string };
  beforeAll(async () => { b = await negocio(); });

  it('apagado por defecto: muestra el menú pero no recibe pedidos', async () => {
    const m = (await app.inject({ method: 'GET', url: `/api/public/l/${b.slug}` })).json();
    expect(m.abierto).toBe(false);
    expect(m.categories).toHaveLength(1);
    const r = await pedir(b, { type: 'RETIRO', customerName: 'Juan', customerPhone: '04145551234' });
    expect(r.statusCode).toBe(403);
  });

  it('solo el dueño o el encargado lo configuran (zonas, WhatsApp)', async () => {
    expect((await app.inject({ method: 'PUT', url: '/api/pedidos-online', headers: auth(b.cashier), payload: { onlineEnabled: true, pickupEnabled: true, deliveryEnabled: true } })).statusCode).toBe(403);
    const r = await app.inject({ method: 'PUT', url: '/api/pedidos-online', headers: auth(b.owner), payload: { onlineEnabled: true, pickupEnabled: true, deliveryEnabled: true, whatsapp: '0414-555-1234' } });
    expect(r.statusCode).toBe(200);
    zona = (await app.inject({ method: 'POST', url: '/api/zonas', headers: auth(b.owner), payload: { name: 'Centro', feeCents: 200 } })).json();
    const cfg = (await app.inject({ method: 'GET', url: '/api/pedidos-online', headers: auth(b.owner) })).json();
    expect(cfg).toMatchObject({ onlineEnabled: true, whatsapp: '584145551234', zones: [{ name: 'Centro', feeCents: 200 }] });
    const m = (await app.inject({ method: 'GET', url: `/api/public/l/${b.slug}` })).json();
    expect(m).toMatchObject({ abierto: true, whatsapp: '584145551234', zones: [{ id: zona.id, feeCents: 200 }] });
  });

  it('delivery: pide zona y dirección, y suma el costo del delivery', async () => {
    expect((await pedir(b, { type: 'DELIVERY', customerName: 'Ana', customerPhone: '04145551234', address: 'Av. Principal 12' })).statusCode).toBe(400);
    expect((await pedir(b, { type: 'DELIVERY', customerName: 'Ana', customerPhone: '04145551234', zoneId: zona.id })).statusCode).toBe(400);
    expect((await pedir(b, { type: 'DELIVERY', customerName: 'Ana', address: 'Av. Principal 12', zoneId: zona.id })).statusCode).toBe(400); // sin teléfono
    const r = await pedir(b, { type: 'DELIVERY', customerName: 'Ana', customerPhone: '04145551234', address: 'Av. Principal 12', addressRef: 'casa azul', zoneId: zona.id, payNote: 'efectivo' });
    expect(r.statusCode).toBe(201);
    const { order, trackToken } = r.json() as { order: OrderDTO; trackToken: string };
    expect(order.type).toBe('DELIVERY');
    expect(order.totalCents).toBe(1000 + 200);
    expect(order.externo).toMatchObject({ channel: 'ONLINE', customerName: 'Ana', zoneName: 'Centro', deliveryFeeCents: 200, address: 'Av. Principal 12' });

    // seguimiento público con su cuenta
    const s = (await app.inject({ method: 'GET', url: `/api/public/seguimiento/${trackToken}` })).json();
    expect(s.orders).toHaveLength(1);
    expect(s.bill.totalCents).toBe(1200);
    expect(s.whatsapp).toBe('584145551234');
    // el enlace de seguimiento no sirve para pedir más ni llamar al mesonero
    expect((await app.inject({ method: 'GET', url: `/api/public/t/${trackToken}` })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: `/api/public/t/${trackToken}/orders`, payload: { items: [{ productId: b.productId, qty: 1, modifierIds: [] }] } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: `/api/public/t/${trackToken}/calls`, payload: { kind: 'WAITER' } })).statusCode).toBe(404);
    // pero sí para ver la cuenta
    expect((await app.inject({ method: 'GET', url: `/api/public/t/${trackToken}/bill` })).json().totalCents).toBe(1200);
  });

  it('las cuentas de delivery no aparecen como mesas', async () => {
    const mesas = (await app.inject({ method: 'GET', url: '/api/tables', headers: auth(b.owner) })).json() as { name: string }[];
    expect(mesas.some((m) => m.name.startsWith('Delivery'))).toBe(false);
  });

  it('retiro desactivado se rechaza', async () => {
    await app.inject({ method: 'PUT', url: '/api/pedidos-online', headers: auth(b.owner), payload: { onlineEnabled: true, pickupEnabled: false, deliveryEnabled: true } });
    expect((await pedir(b, { type: 'RETIRO', customerName: 'Juan', customerPhone: '04145551234' })).statusCode).toBe(400);
    await app.inject({ method: 'PUT', url: '/api/pedidos-online', headers: auth(b.owner), payload: { onlineEnabled: true, pickupEnabled: true, deliveryEnabled: true } });
    expect((await pedir(b, { type: 'RETIRO', customerName: 'Juan', customerPhone: '04145551234' })).statusCode).toBe(201);
  });

  it('una zona de otro negocio no sirve', async () => {
    const otro = await negocio();
    await app.inject({ method: 'PUT', url: '/api/pedidos-online', headers: auth(otro.owner), payload: { onlineEnabled: true, pickupEnabled: true, deliveryEnabled: true } });
    const r = await pedir(otro, { type: 'DELIVERY', customerName: 'X', customerPhone: '04145551234', address: 'Calle 1 casa 2', zoneId: zona.id });
    expect(r.statusCode).toBe(400);
    // ni ve los pedidos del otro
    const lista = (await app.inject({ method: 'GET', url: '/api/externos', headers: auth(otro.owner) })).json() as ExternoDTO[];
    expect(lista).toHaveLength(0);
  });
});

describe('despacho y repartidor', () => {
  let b: Neg;
  let id: string;
  let track: string;
  beforeAll(async () => {
    b = await negocio();
    await app.inject({ method: 'POST', url: '/api/cash/open', headers: auth(b.cashier), payload: { openingUsdCents: 0 } });
  });

  it('caja anota un pedido de WhatsApp; el mesonero no puede', async () => {
    const payload = { channel: 'WHATSAPP', type: 'DELIVERY', customerName: 'Carla', customerPhone: '04245550000', address: 'Calle 5, casa 9', items: [{ productId: b.productId, qty: 1, modifierIds: [] }] };
    expect((await app.inject({ method: 'POST', url: '/api/externos', headers: auth(b.waiter), payload })).statusCode).toBe(403);
    const r = await app.inject({ method: 'POST', url: '/api/externos', headers: auth(b.cashier), payload });
    expect(r.statusCode).toBe(201);
    id = r.json().order.id;
    track = r.json().trackToken;
    expect(r.json().order.externo.channel).toBe('WHATSAPP');
    // sin zonas configuradas: sin costo de delivery
    expect(r.json().order.totalCents).toBe(500);
    const lista = (await app.inject({ method: 'GET', url: '/api/externos', headers: auth(b.cashier) })).json() as ExternoDTO[];
    expect(lista.map((x) => x.order.id)).toContain(id);
    expect(lista[0].remainingCents).toBe(500);
  });

  it('cocina no puede marcar "en camino" ni "entregado"', async () => {
    await app.inject({ method: 'PATCH', url: `/api/orders/${id}/status`, headers: auth(b.kitchen), payload: { status: 'READY' } });
    for (const status of ['ON_THE_WAY', 'DELIVERED']) {
      expect((await app.inject({ method: 'PATCH', url: `/api/orders/${id}/status`, headers: auth(b.kitchen), payload: { status } })).statusCode).toBe(403);
    }
  });

  it('caja asigna el repartidor; el otro no lo puede tocar', async () => {
    const r = await app.inject({ method: 'PATCH', url: `/api/externos/${id}/repartidor`, headers: auth(b.cashier), payload: { driverId: b.d1.user.id } });
    expect(r.statusCode).toBe(200);
    expect(r.json().externo.driverName).toBe('DRIVER 1');
    // el repartidor 2 no lo ve ni lo puede marcar
    const suyas = (await app.inject({ method: 'GET', url: '/api/externos', headers: auth(b.d2.token) })).json() as ExternoDTO[];
    expect(suyas.some((x) => x.order.id === id)).toBe(false);
    expect((await app.inject({ method: 'PATCH', url: `/api/orders/${id}/status`, headers: auth(b.d2.token), payload: { status: 'ON_THE_WAY' } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'PATCH', url: `/api/externos/${id}/repartidor`, headers: auth(b.d2.token), payload: { driverId: b.d2.user.id } })).statusCode).toBe(400);
    // el repartidor no puede cancelar ni marcar otra cosa
    expect((await app.inject({ method: 'PATCH', url: `/api/orders/${id}/status`, headers: auth(b.d1.token), payload: { status: 'CANCELLED', reason: 'no quiero' } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'PATCH', url: `/api/orders/${id}/status`, headers: auth(b.d1.token), payload: { status: 'PREPARING' } })).statusCode).toBe(403);
  });

  it('el repartidor sale, cobra en efectivo y entrega; caja verifica y la cuenta se cierra', async () => {
    const d = auth(b.d1.token);
    const mias = (await app.inject({ method: 'GET', url: '/api/externos', headers: d })).json() as ExternoDTO[];
    expect(mias.map((x) => x.order.id)).toEqual([id]);
    expect(mias[0].order.externo?.address).toBe('Calle 5, casa 9');

    const sale = await app.inject({ method: 'PATCH', url: `/api/orders/${id}/status`, headers: d, payload: { status: 'ON_THE_WAY' } });
    expect(sale.json().status).toBe('ON_THE_WAY');
    expect(sale.json().externo.outAt).toBeTruthy();
    // el cliente lo ve en su seguimiento
    const s = (await app.inject({ method: 'GET', url: `/api/public/seguimiento/${track}` })).json();
    expect(s.orders[0].status).toBe('ON_THE_WAY');

    // solo el repartidor anota lo que cobró
    expect((await app.inject({ method: 'POST', url: `/api/externos/${id}/cobrado`, headers: auth(b.cashier), payload: { kind: 'EFECTIVO_USD' } })).statusCode).toBe(403);
    const p = await app.inject({ method: 'POST', url: `/api/externos/${id}/cobrado`, headers: d, payload: { kind: 'EFECTIVO_USD' } });
    expect(p.statusCode).toBe(201);
    expect(p.json()).toMatchObject({ status: 'REPORTED', amountCents: 500, payerName: 'Repartidor: DRIVER 1' });

    const ent = await app.inject({ method: 'PATCH', url: `/api/orders/${id}/status`, headers: d, payload: { status: 'DELIVERED' } });
    expect(ent.json().externo.deliveredAt).toBeTruthy();
    // entregado pero sin verificar: caja lo sigue viendo
    let lista = (await app.inject({ method: 'GET', url: '/api/externos', headers: auth(b.cashier) })).json() as ExternoDTO[];
    expect(lista.find((x) => x.order.id === id)?.pendingCents).toBe(500);
    // ya no está en las entregas activas del repartidor
    expect((await app.inject({ method: 'GET', url: '/api/externos', headers: d })).json()).toHaveLength(0);

    await app.inject({ method: 'PATCH', url: `/api/payments/${p.json().id}/verify`, headers: auth(b.cashier), payload: {} });
    lista = (await app.inject({ method: 'GET', url: '/api/externos', headers: auth(b.cashier) })).json() as ExternoDTO[];
    expect(lista.some((x) => x.order.id === id)).toBe(false);
    // en el historial de hoy sí aparece, pagado
    const hoy = (await app.inject({ method: 'GET', url: '/api/externos?scope=today', headers: auth(b.cashier) })).json() as ExternoDTO[];
    expect(hoy.find((x) => x.order.id === id)).toMatchObject({ remainingCents: 0, paidCents: 500 });
  });

  it('un repartidor puede tomar un delivery libre (y se le asigna)', async () => {
    const r = (await app.inject({ method: 'POST', url: '/api/externos', headers: auth(b.cashier), payload: { channel: 'LLAMADA', type: 'DELIVERY', customerName: 'Beto', address: 'Calle 8, casa 1', items: [{ productId: b.productId, qty: 1, modifierIds: [] }] } })).json();
    const libres = (await app.inject({ method: 'GET', url: '/api/externos', headers: auth(b.d2.token) })).json() as ExternoDTO[];
    expect(libres.map((x) => x.order.id)).toContain(r.order.id);
    const t = await app.inject({ method: 'PATCH', url: `/api/externos/${r.order.id}/repartidor`, headers: auth(b.d2.token), payload: { driverId: b.d2.user.id } });
    expect(t.json().externo.driverId).toBe(b.d2.user.id);
    // ya no lo ve el otro
    const otros = (await app.inject({ method: 'GET', url: '/api/externos', headers: auth(b.d1.token) })).json() as ExternoDTO[];
    expect(otros.some((x) => x.order.id === r.order.id)).toBe(false);
  });

  it('"en camino" es solo para delivery', async () => {
    const r = (await app.inject({ method: 'POST', url: '/api/externos', headers: auth(b.cashier), payload: { channel: 'MOSTRADOR', type: 'RETIRO', customerName: 'Dani', items: [{ productId: b.productId, qty: 1, modifierIds: [] }] } })).json();
    expect((await app.inject({ method: 'PATCH', url: `/api/orders/${r.order.id}/status`, headers: auth(b.cashier), payload: { status: 'ON_THE_WAY' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'PATCH', url: `/api/orders/${r.order.id}/status`, headers: auth(b.cashier), payload: { status: 'DELIVERED' } })).statusCode).toBe(200);
  });
});
