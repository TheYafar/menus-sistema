/** WhatsApp automático: con Meta simulado (no sale nada a internet). */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app';
import { prisma } from '../src/db';
import { _usarHttpWhatsapp, cifrar, descifrar } from '../src/services/whatsapp';

let app: FastifyInstance;
const uid = Math.random().toString(36).slice(2, 8);
const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const TOKEN = 'EAAG' + 'x'.repeat(60);

type Llamada = { url: string; auth: string; body: any };
let llamadas: Llamada[] = [];
let responder: (b: any) => { status: number; json: unknown } = () => ({ status: 200, json: { messages: [{ id: 'wamid.1' }] } });

beforeAll(async () => {
  app = await buildApp(); await app.ready();
  _usarHttpWhatsapp(async (url, init) => {
    const body = JSON.parse(init.body);
    llamadas.push({ url, auth: init.headers.authorization, body });
    const r = responder(body);
    return { ok: r.status < 400, status: r.status, json: async () => r.json };
  });
});
afterAll(async () => { await app.close(); await prisma.$disconnect(); });
beforeEach(() => { llamadas = []; responder = () => ({ status: 200, json: { messages: [{ id: 'wamid.1' }] } }); });

const esperar = async (f: () => Promise<boolean>) => { for (let i = 0; i < 50 && !(await f()); i++) await new Promise((r) => setTimeout(r, 20)); };

describe('WhatsApp automático', () => {
  let owner: string; let cashier: string; let slug: string; let prod: string; let tenantId: string;
  beforeAll(async () => {
    const o = (await app.inject({ method: 'POST', url: '/api/auth/register', payload: { businessName: 'Wa Burger', name: 'Dueña', email: `wa-${uid}@test.com`, password: 'secreta123' } })).json();
    owner = o.token; slug = o.tenant.slug; tenantId = o.tenant.id;
    const email = `caja-wa-${uid}@test.com`;
    await app.inject({ method: 'POST', url: '/api/users', headers: auth(owner), payload: { name: 'Caja', email, password: 'clave1234', role: 'CASHIER' } });
    cashier = (await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: 'clave1234' } })).json().token;
    const cat = (await app.inject({ method: 'POST', url: '/api/categories', headers: auth(owner), payload: { name: 'Perros' } })).json();
    prod = (await app.inject({ method: 'POST', url: '/api/products', headers: auth(owner), payload: { categoryId: cat.id, name: 'Perro', priceCents: 500 } })).json().id;
    await app.inject({ method: 'PUT', url: '/api/pedidos-online', headers: auth(owner), payload: { onlineEnabled: true, pickupEnabled: true, deliveryEnabled: true } });
  });

  it('el token se guarda cifrado y nunca vuelve al navegador', async () => {
    expect((await app.inject({ method: 'PUT', url: '/api/whatsapp', headers: auth(owner), payload: { enabled: true, eventos: ['RECIBIDO'] } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'PUT', url: '/api/whatsapp', headers: auth(cashier), payload: { enabled: false, eventos: [] } })).statusCode).toBe(403);
    const r = await app.inject({ method: 'PUT', url: '/api/whatsapp', headers: auth(owner), payload: { enabled: true, phoneNumberId: '1234567890', token: TOKEN, template: 'aviso_pedido', templateLang: 'es', eventos: ['RECIBIDO', 'LISTO', 'EN_CAMINO', 'ENTREGADO'] } });
    expect(r.statusCode).toBe(200);
    const cfg = await app.inject({ method: 'GET', url: '/api/whatsapp', headers: auth(owner) });
    expect(cfg.json()).toMatchObject({ enabled: true, phoneNumberId: '1234567890', tokenGuardado: true });
    expect(cfg.body).not.toContain(TOKEN);
    const t = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } });
    expect(t.waTokenEnc).not.toContain(TOKEN.slice(4, 20));
    expect(descifrar(t.waTokenEnc!)).toBe(TOKEN);
    expect(descifrar(cifrar('hola'))).toBe('hola');
    // guardar sin token conserva el que había
    await app.inject({ method: 'PUT', url: '/api/whatsapp', headers: auth(owner), payload: { enabled: true, eventos: ['RECIBIDO', 'LISTO', 'EN_CAMINO', 'ENTREGADO'] } });
    expect((await app.inject({ method: 'GET', url: '/api/whatsapp', headers: auth(owner) })).json().tokenGuardado).toBe(true);
  });

  it('avisa al cliente: recibido, en camino y entregado (una vez cada uno)', async () => {
    const r = (await app.inject({ method: 'POST', url: `/api/public/l/${slug}/orders`, payload: { type: 'DELIVERY', customerName: 'Rosa Pérez', customerPhone: '0414-555-1234', address: 'Calle 1, casa 2', items: [{ productId: prod, qty: 1, modifierIds: [] }] } })).json();
    await esperar(async () => llamadas.length >= 1);
    expect(llamadas[0].url).toBe('https://graph.facebook.com/v21.0/1234567890/messages');
    expect(llamadas[0].auth).toBe(`Bearer ${TOKEN}`);
    expect(llamadas[0].body).toMatchObject({ messaging_product: 'whatsapp', to: '584145551234', type: 'text' });
    expect(llamadas[0].body.text.body).toContain('Hola Rosa, recibimos tu pedido');
    expect(llamadas[0].body.text.body).toContain(`/pedido/${r.trackToken}`);

    const id = r.order.id;
    for (const s of ['PREPARING', 'READY', 'ON_THE_WAY', 'DELIVERED']) {
      await app.inject({ method: 'PATCH', url: `/api/orders/${id}/status`, headers: auth(cashier), payload: { status: s } });
    }
    await esperar(async () => llamadas.length >= 3);
    const textos = llamadas.map((l) => l.body.text.body as string);
    expect(textos[1]).toContain('va en camino');
    expect(textos[2]).toContain('¡Gracias por pedir en Wa Burger!');
    // "listo" es solo para retiro (el delivery recibe "en camino")
    expect(textos.some((t) => t.includes('Ya puedes pasar a buscarlo'))).toBe(false);
    // volver a "en camino" no lo repite
    await app.inject({ method: 'PATCH', url: `/api/orders/${id}/status`, headers: auth(cashier), payload: { status: 'ON_THE_WAY' } });
    await new Promise((r) => setTimeout(r, 150));
    expect(llamadas).toHaveLength(3);
  });

  it('fuera de las 24 h usa la plantilla aprobada', async () => {
    responder = (b) => b.type === 'text'
      ? { status: 400, json: { error: { code: 131047, message: 'Re-engagement message' } } }
      : { status: 200, json: { messages: [{ id: 'wamid.2' }] } };
    const r = (await app.inject({ method: 'POST', url: `/api/public/l/${slug}/orders`, payload: { type: 'RETIRO', customerName: 'Juan', customerPhone: '0424-111-2233', items: [{ productId: prod, qty: 1, modifierIds: [] }] } })).json();
    await esperar(async () => llamadas.length >= 2);
    expect(llamadas[1].body).toMatchObject({ type: 'template', template: { name: 'aviso_pedido', language: { code: 'es' } } });
    const params = llamadas[1].body.template.components[0].parameters;
    expect(params[0].text).toBe('Wa Burger');
    expect(params[1].text).not.toMatch(/\n/);
    await esperar(async () => (await prisma.whatsappMensaje.count({ where: { orderId: r.order.id } })) > 0);
    const log = await prisma.whatsappMensaje.findFirstOrThrow({ where: { orderId: r.order.id } });
    expect(log).toMatchObject({ ok: true, via: 'PLANTILLA', evento: 'RECIBIDO' });
  });

  it('si Meta falla, el pedido sigue y queda anotado el error', async () => {
    responder = () => ({ status: 401, json: { error: { code: 190, message: 'Invalid OAuth access token' } } });
    const r = await app.inject({ method: 'POST', url: `/api/public/l/${slug}/orders`, payload: { type: 'RETIRO', customerName: 'Ana', customerPhone: '0412-999-8877', items: [{ productId: prod, qty: 1, modifierIds: [] }] } });
    expect(r.statusCode).toBe(201);
    await esperar(async () => (await prisma.whatsappMensaje.count({ where: { orderId: r.json().order.id } })) > 0);
    const cfg = (await app.inject({ method: 'GET', url: '/api/whatsapp', headers: auth(owner) })).json();
    expect(cfg.ultimos[0]).toMatchObject({ ok: false, error: 'Invalid OAuth access token', to: '•••• 8877' });
  });

  it('envío de prueba y apagado', async () => {
    const p = await app.inject({ method: 'POST', url: '/api/whatsapp/prueba', headers: auth(owner), payload: { to: '0414-000-1111' } });
    expect(p.json()).toMatchObject({ ok: true, via: 'TEXTO' });
    await app.inject({ method: 'PUT', url: '/api/whatsapp', headers: auth(owner), payload: { enabled: false, eventos: ['RECIBIDO'] } });
    llamadas = [];
    await app.inject({ method: 'POST', url: `/api/public/l/${slug}/orders`, payload: { type: 'RETIRO', customerName: 'Leo', customerPhone: '0414-222-3344', items: [{ productId: prod, qty: 1, modifierIds: [] }] } });
    await new Promise((r) => setTimeout(r, 150));
    expect(llamadas).toHaveLength(0);
  });
});
