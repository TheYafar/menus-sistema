import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { OrderDTO, PublicMenuDTO, TableDTO } from '@mesaqr/shared';
import { buildApp } from '../src/app';
import { prisma } from '../src/db';
import type { Realtime } from '../src/realtime';

let app: FastifyInstance;
const events: { to: string; event: string; payload: any }[] = [];
const realtime: { current: Realtime } = {
  current: {
    toTenant: (id, event, payload) => events.push({ to: `tenant:${id}`, event, payload }),
    toTable: (id, event, payload) => events.push({ to: `table:${id}`, event, payload }),
  },
};

const uid = Math.random().toString(36).slice(2, 8);

let regCount = 0;
async function register(business: string) {
  regCount++;
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { businessName: business, name: 'Dueño', email: `${business.replace(/\W/g, '').toLowerCase()}-${uid}-${regCount}@test.com`, password: 'secreta123' },
  });
  expect(res.statusCode).toBe(201);
  return res.json() as { token: string; tenant: { id: string; slug: string } };
}

const auth = (token: string) => ({ authorization: `Bearer ${token}` });

/** Crea un menú pequeño y una mesa para el negocio. */
async function setupMenu(token: string) {
  const cat = (await app.inject({ method: 'POST', url: '/api/categories', headers: auth(token), payload: { name: 'Perros' } })).json();
  const prodRes = await app.inject({
    method: 'POST',
    url: '/api/products',
    headers: auth(token),
    payload: {
      categoryId: cat.id,
      name: 'Perro Especial',
      priceCents: 350,
      station: 'Plancha',
      groups: [
        { name: 'Quitar', kind: 'REMOVE', modifiers: [{ name: 'Sin cebolla' }, { name: 'Sin repollo' }] },
        { name: 'Extras', kind: 'ADD', maxSelect: 2, modifiers: [{ name: 'Extra queso', priceCents: 50 }, { name: 'Tocineta', priceCents: 100 }] },
      ],
    },
  });
  expect(prodRes.statusCode).toBe(201);
  const product = prodRes.json();
  await app.inject({ method: 'POST', url: '/api/tables/bulk', headers: auth(token), payload: { count: 3 } });
  const tables = (await app.inject({ method: 'GET', url: '/api/tables', headers: auth(token) })).json() as TableDTO[];
  return { cat, product, tables };
}

beforeAll(async () => {
  app = await buildApp({ realtime });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe('registro e inicio de sesión', () => {
  it('registra un negocio con slug único y permite iniciar sesión', async () => {
    const a = await register('Perros El Chamo');
    const b = await register('Perros El Chamo');
    expect(a.tenant.slug).not.toBe(b.tenant.slug);

    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: auth(a.token) });
    expect(me.json().tenant.id).toBe(a.tenant.id);

    const email = (me.json().user as { email: string }).email;
    const ok = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: 'secreta123' } });
    expect(ok.statusCode).toBe(200);
    const bad = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: 'mala' } });
    expect(bad.statusCode).toBe(401);
    // no se puede registrar dos veces el mismo correo
    const dup = await app.inject({ method: 'POST', url: '/api/auth/register', payload: { businessName: 'Otro', name: 'Otro dueño', email, password: 'secreta123' } });
    expect(dup.statusCode).toBe(409);
  });

  it('rechaza el panel sin sesión', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/menu' });
    expect(r.statusCode).toBe(401);
  });
});

describe('flujo del cliente: QR -> pedido -> cocina', () => {
  it('el cliente ve el menú de SU negocio, pide con opciones y la cocina lo recibe', async () => {
    const { token, tenant } = await register('Arepera Flujo');
    await app.inject({ method: 'PUT', url: '/api/tenant/rate', headers: auth(token), payload: { rateBsCents: 24550 } });
    const { product, tables } = await setupMenu(token);
    const qr = tables[0].qrToken;

    const menu = (await app.inject({ method: 'GET', url: `/api/public/t/${qr}` })).json() as PublicMenuDTO;
    expect(menu.tenant.name).toBe('Arepera Flujo');
    expect(menu.tenant.rateBsCents).toBe(24550);
    const p = menu.categories[0].products[0];
    const sinCebolla = p.groups[0].modifiers[0].id;
    const queso = p.groups[1].modifiers[0].id;

    events.length = 0;
    const res = await app.inject({
      method: 'POST',
      url: `/api/public/t/${qr}/orders`,
      payload: {
        items: [{ productId: product.id, qty: 2, modifierIds: [sinCebolla, queso], note: 'bien tostado' }],
        note: 'Somos 3, traer servilletas',
        // intento de manipular el precio: debe ignorarse
        totalCents: 1,
      },
    });
    expect(res.statusCode).toBe(201);
    const order = res.json() as OrderDTO;
    expect(order.status).toBe('RECEIVED');
    expect(order.source).toBe('CUSTOMER');
    expect(order.totalCents).toBe((350 + 50) * 2);
    expect(order.rateBsCents).toBe(24550);
    expect(order.items[0].note).toBe('bien tostado');
    expect(order.items[0].modifiers.map((m) => m.name)).toEqual(['Sin cebolla', 'Extra queso']);
    expect(order.note).toBe('Somos 3, traer servilletas');

    // llega en tiempo real al panel del negocio y al teléfono de la mesa
    expect(events.some((e) => e.to === `tenant:${tenant.id}` && e.event === 'order:new')).toBe(true);
    expect(events.some((e) => e.to === `table:${tables[0].id}` && e.event === 'order:new')).toBe(true);

    // cocina avanza el estado
    const upd = await app.inject({ method: 'PATCH', url: `/api/orders/${order.id}/status`, headers: auth(token), payload: { status: 'PREPARING' } });
    expect(upd.json().status).toBe('PREPARING');

    // la cuenta de la mesa refleja el pedido
    const session = (await app.inject({ method: 'GET', url: `/api/public/t/${qr}/session` })).json();
    expect(session.totalCents).toBe(800);
    expect(session.orders).toHaveLength(1);

    // segundo pedido de la misma mesa -> misma cuenta, número consecutivo
    const o2 = (await app.inject({ method: 'POST', url: `/api/public/t/${qr}/orders`, payload: { items: [{ productId: product.id, qty: 1, modifierIds: [] }] } })).json();
    expect(o2.sessionId).toBe(order.sessionId);
    expect(o2.number).toBe(order.number + 1);
  });

  it('llamar al mesonero y pedir la cuenta', async () => {
    const { token } = await register('Llamados');
    const { product, tables } = await setupMenu(token);
    const qr = tables[1].qrToken;

    const noBill = await app.inject({ method: 'POST', url: `/api/public/t/${qr}/calls`, payload: { kind: 'BILL' } });
    expect(noBill.statusCode).toBe(400);

    const c1 = await app.inject({ method: 'POST', url: `/api/public/t/${qr}/calls`, payload: { kind: 'WAITER', message: 'Más servilletas' } });
    expect(c1.statusCode).toBe(201);
    // un segundo toque no duplica el llamado
    const c2 = await app.inject({ method: 'POST', url: `/api/public/t/${qr}/calls`, payload: { kind: 'WAITER' } });
    expect(c2.json().id).toBe(c1.json().id);

    await app.inject({ method: 'POST', url: `/api/public/t/${qr}/orders`, payload: { items: [{ productId: product.id, qty: 1, modifierIds: [] }] } });
    const bill = await app.inject({ method: 'POST', url: `/api/public/t/${qr}/calls`, payload: { kind: 'BILL' } });
    expect(bill.statusCode).toBe(201);

    const tbl = ((await app.inject({ method: 'GET', url: '/api/tables', headers: auth(token) })).json() as TableDTO[]).find((t) => t.id === tables[1].id)!;
    expect(tbl.session?.status).toBe('BILL_REQUESTED');

    const calls = (await app.inject({ method: 'GET', url: '/api/calls', headers: auth(token) })).json();
    expect(calls).toHaveLength(2);
    await app.inject({ method: 'PATCH', url: `/api/calls/${c1.json().id}/attend`, headers: auth(token) });
    expect((await app.inject({ method: 'GET', url: '/api/calls', headers: auth(token) })).json()).toHaveLength(1);

    // cerrar la mesa la deja libre y atiende los llamados pendientes
    await app.inject({ method: 'POST', url: `/api/tables/${tables[1].id}/close`, headers: auth(token) });
    expect((await app.inject({ method: 'GET', url: '/api/calls', headers: auth(token) })).json()).toHaveLength(0);
    const after = ((await app.inject({ method: 'GET', url: '/api/tables', headers: auth(token) })).json() as TableDTO[]).find((t) => t.id === tables[1].id)!;
    expect(after.session).toBeNull();
  });

  it('el mesonero puede tomar un pedido para una mesa', async () => {
    const { token } = await register('Mesonero');
    const { product, tables } = await setupMenu(token);
    const r = await app.inject({
      method: 'POST',
      url: '/api/orders',
      headers: auth(token),
      payload: { tableId: tables[2].id, items: [{ productId: product.id, qty: 3, modifierIds: [] }] },
    });
    expect(r.statusCode).toBe(201);
    expect(r.json().source).toBe('WAITER');
    expect(r.json().createdByName).toBe('Dueño');
  });

  it('rechaza productos agotados y frena el spam de pedidos', async () => {
    const { token } = await register('Agotados');
    const { product, tables } = await setupMenu(token);
    const qr = tables[0].qrToken;
    await app.inject({ method: 'PATCH', url: `/api/products/${product.id}/availability`, headers: auth(token), payload: { available: false } });
    const r = await app.inject({ method: 'POST', url: `/api/public/t/${qr}/orders`, payload: { items: [{ productId: product.id, qty: 1, modifierIds: [] }] } });
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toMatch(/agotado/);

    await app.inject({ method: 'PATCH', url: `/api/products/${product.id}/availability`, headers: auth(token), payload: { available: true } });
    const codes: number[] = [];
    for (let i = 0; i < 7; i++) {
      codes.push((await app.inject({ method: 'POST', url: `/api/public/t/${qr}/orders`, payload: { items: [{ productId: product.id, qty: 1, modifierIds: [] }] } })).statusCode);
    }
    expect(codes.filter((c) => c === 201)).toHaveLength(5);
    expect(codes.at(-1)).toBe(429);
  });

  it('regenerar el QR invalida el anterior', async () => {
    const { token } = await register('Regenerar');
    const { tables } = await setupMenu(token);
    const old = tables[0].qrToken;
    const t = (await app.inject({ method: 'POST', url: `/api/tables/${tables[0].id}/regenerate-qr`, headers: auth(token) })).json();
    expect(t.qrToken).not.toBe(old);
    expect((await app.inject({ method: 'GET', url: `/api/public/t/${old}` })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: `/api/public/t/${t.qrToken}` })).statusCode).toBe(200);
    const svg = await app.inject({ method: 'GET', url: `/api/tables/${tables[0].id}/qr.svg`, headers: auth(token) });
    expect(svg.headers['content-type']).toContain('image/svg+xml');
    expect(svg.body).toContain('<svg');
  });
});

describe('aislamiento entre negocios', () => {
  it('un negocio no puede ver ni modificar nada de otro', async () => {
    const a = await register('Negocio A');
    const b = await register('Negocio B');
    const menuA = await setupMenu(a.token);
    await setupMenu(b.token);

    // B no ve el menú ni las mesas de A
    const menuB = (await app.inject({ method: 'GET', url: '/api/menu', headers: auth(b.token) })).json();
    expect(JSON.stringify(menuB)).not.toContain(menuA.product.id);
    const tablesB = (await app.inject({ method: 'GET', url: '/api/tables', headers: auth(b.token) })).json() as TableDTO[];
    expect(tablesB.map((t) => t.id)).not.toContain(menuA.tables[0].id);

    // B no puede editar, borrar ni cambiar disponibilidad de productos de A
    expect((await app.inject({ method: 'PATCH', url: `/api/products/${menuA.product.id}`, headers: auth(b.token), payload: { priceCents: 1 } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'PATCH', url: `/api/products/${menuA.product.id}/availability`, headers: auth(b.token), payload: { available: false } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: `/api/products/${menuA.product.id}`, headers: auth(b.token) })).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: `/api/categories/${menuA.cat.id}`, headers: auth(b.token) })).statusCode).toBe(404);
    // ni mover un producto propio a una categoría de A
    const prodB = (await app.inject({ method: 'GET', url: '/api/menu', headers: auth(b.token) })).json()[0].products[0];
    expect((await app.inject({ method: 'PATCH', url: `/api/products/${prodB.id}`, headers: auth(b.token), payload: { categoryId: menuA.cat.id } })).statusCode).toBe(400);

    // B no puede tomar pedidos en mesas de A ni ver su QR
    expect((await app.inject({ method: 'POST', url: '/api/orders', headers: auth(b.token), payload: { tableId: menuA.tables[0].id, items: [{ productId: menuA.product.id, qty: 1, modifierIds: [] }] } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: `/api/tables/${menuA.tables[0].id}/qr.svg`, headers: auth(b.token) })).statusCode).toBe(404);

    // un cliente en una mesa de B no puede pedir productos de A
    const qrB = tablesB[0].qrToken;
    const cross = await app.inject({ method: 'POST', url: `/api/public/t/${qrB}/orders`, payload: { items: [{ productId: menuA.product.id, qty: 1, modifierIds: [] }] } });
    expect(cross.statusCode).toBe(400);

    // pedidos de A no aparecen en B y B no puede cambiarlos
    const oA = (await app.inject({ method: 'POST', url: `/api/public/t/${menuA.tables[0].qrToken}/orders`, payload: { items: [{ productId: menuA.product.id, qty: 1, modifierIds: [] }] } })).json();
    const ordersB = (await app.inject({ method: 'GET', url: '/api/orders', headers: auth(b.token) })).json() as OrderDTO[];
    expect(ordersB.map((o) => o.id)).not.toContain(oA.id);
    expect((await app.inject({ method: 'PATCH', url: `/api/orders/${oA.id}/status`, headers: auth(b.token), payload: { status: 'CANCELLED', reason: 'Cliente se fue' } })).statusCode).toBe(404);

    // los números de pedido son independientes por negocio
    const oB = (await app.inject({ method: 'POST', url: `/api/public/t/${qrB}/orders`, payload: { items: [{ productId: prodB.id, qty: 1, modifierIds: [] }] } })).json();
    expect(oB.number).toBe(1);
  });

  it('los roles limitan lo que puede hacer cada usuario', async () => {
    const a = await register('Roles');
    await setupMenu(a.token);
    const mk = await app.inject({ method: 'POST', url: '/api/users', headers: auth(a.token), payload: { name: 'Cocinero', email: `cocina-${uid}@test.com`, password: 'cocina123', role: 'KITCHEN' } });
    expect(mk.statusCode).toBe(201);
    const login = (await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `cocina-${uid}@test.com`, password: 'cocina123' } })).json();
    // cocina ve el menú y puede marcar agotado, pero no editar precios ni crear mesas
    const menu = (await app.inject({ method: 'GET', url: '/api/menu', headers: auth(login.token) })).json();
    const pid = menu[0].products[0].id;
    expect((await app.inject({ method: 'PATCH', url: `/api/products/${pid}/availability`, headers: auth(login.token), payload: { available: false } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'PATCH', url: `/api/products/${pid}`, headers: auth(login.token), payload: { priceCents: 1 } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/api/tables', headers: auth(login.token), payload: { name: 'X' } })).statusCode).toBe(403);
  });
});
