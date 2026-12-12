import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app';
import { prisma } from '../src/db';
import { SESSION_COOKIE } from '../src/session';

let app: FastifyInstance;
const uid = Math.random().toString(36).slice(2, 8);
const HOST = 'kiosfood.test';

beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

/** Saca la cookie de sesión de una respuesta. */
function sesion(res: { headers: Record<string, unknown> }) {
  const raw = ([] as string[]).concat((res.headers['set-cookie'] as string | string[]) ?? []).find((c) => c.startsWith(`${SESSION_COOKIE}=`));
  return { raw: raw ?? '', cookie: raw ? raw.split(';')[0] : '' };
}
const conCookie = (cookie: string, origin?: string) => ({ cookie, host: HOST, ...(origin ? { origin } : {}) });

async function negocio(n: string) {
  const r = await app.inject({ method: 'POST', url: '/api/auth/register', headers: { host: HOST }, payload: { businessName: `Ataques ${n}`, name: 'Dueña', email: `ataques-${n}-${uid}@test.com`, password: 'secreta123' } });
  return { body: r.json(), ...sesion(r) };
}

describe('cookie de sesión', () => {
  it('es httpOnly, SameSite=Strict y de todo el sitio; con ella se entra sin guardar nada en el navegador', async () => {
    const { raw, cookie, body } = await negocio('cookie');
    expect(raw).toMatch(/HttpOnly/i);
    expect(raw).toMatch(/SameSite=Strict/i);
    expect(raw).toMatch(/Path=\//);
    expect(raw).toMatch(/Max-Age=604800/);
    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: conCookie(cookie) });
    expect(me.statusCode).toBe(200);
    expect(me.json().tenant.id).toBe(body.tenant.id);
    // cerrar sesión borra la cookie
    const out = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: conCookie(cookie, `https://${HOST}`) });
    expect(sesion(out).raw).toMatch(/Max-Age=0|Expires=Thu, 01 Jan 1970/i);
  });

  it('CSRF: un cambio con la cookie desde OTRO sitio se bloquea; desde la misma página pasa', async () => {
    const { cookie } = await negocio('csrf');
    const pago = { method: 'POST' as const, url: '/api/categories', payload: { name: 'Pirata' } };
    expect((await app.inject({ ...pago, headers: conCookie(cookie, 'https://sitio-malo.com') })).statusCode).toBe(403);
    expect((await app.inject({ ...pago, headers: conCookie(cookie) })).statusCode).toBe(403); // sin Origin ni Referer
    expect((await app.inject({ ...pago, headers: { ...conCookie(cookie), referer: 'https://sitio-malo.com/x' } })).statusCode).toBe(403);
    expect((await app.inject({ ...pago, headers: conCookie(cookie, `https://${HOST}`) })).statusCode).toBe(201);
    // leer (GET) no cambia nada: no necesita Origin
    expect((await app.inject({ method: 'GET', url: '/api/menu', headers: conCookie(cookie) })).statusCode).toBe(200);
  });

  it('desactivar a un empleado o cambiarle el rol corta su sesión AL INSTANTE', async () => {
    const { body } = await negocio('corte');
    const owner = { authorization: `Bearer ${body.token}` };
    const email = `cajera-${uid}@test.com`;
    const u = (await app.inject({ method: 'POST', url: '/api/users', headers: owner, payload: { name: 'Cajera', email, password: 'clave1234', role: 'CASHIER' } })).json();
    const login = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { host: HOST }, payload: { email, password: 'clave1234' } });
    const { cookie } = sesion(login);
    const tok = { authorization: `Bearer ${login.json().token}` };
    expect((await app.inject({ method: 'GET', url: '/api/payments?status=REPORTED', headers: conCookie(cookie) })).statusCode).toBe(200);

    // el dueño la pasa a mesonera: pierde la caja de inmediato (con cookie y con token)
    await app.inject({ method: 'PATCH', url: `/api/users/${u.id}`, headers: owner, payload: { role: 'WAITER' } });
    expect((await app.inject({ method: 'GET', url: '/api/payments?status=REPORTED', headers: conCookie(cookie) })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/auth/me', headers: tok })).statusCode).toBe(401);

    // vuelve a entrar como mesonera: no ve la caja
    const l2 = (await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: 'clave1234' } })).json();
    expect(l2.user.role).toBe('WAITER');
    expect((await app.inject({ method: 'GET', url: '/api/payments?status=REPORTED', headers: { authorization: `Bearer ${l2.token}` } })).statusCode).toBe(403);

    // el dueño la desactiva: fuera al instante y no puede volver a entrar
    await app.inject({ method: 'PATCH', url: `/api/users/${u.id}`, headers: owner, payload: { active: false } });
    expect((await app.inject({ method: 'GET', url: '/api/auth/me', headers: { authorization: `Bearer ${l2.token}` } })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: 'clave1234' } })).statusCode).toBe(401);
  });

  it('"cerrar sesión en todos los dispositivos" invalida todas las sesiones abiertas', async () => {
    const { body } = await negocio('todos');
    const t1 = body.token as string;
    const t2 = (await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `ataques-todos-${uid}@test.com`, password: 'secreta123' } })).json().token;
    await app.inject({ method: 'POST', url: '/api/auth/logout-all', headers: { authorization: `Bearer ${t2}` } });
    for (const t of [t1, t2]) expect((await app.inject({ method: 'GET', url: '/api/auth/me', headers: { authorization: `Bearer ${t}` } })).statusCode).toBe(401);
  });

  it('un token falsificado o firmado con otra clave no sirve', async () => {
    const { body } = await negocio('falso');
    const [h, p] = (body.token as string).split('.');
    const payload = JSON.parse(Buffer.from(p, 'base64url').toString());
    const cambiado = Buffer.from(JSON.stringify({ ...payload, role: 'OWNER', tenantId: 'otro' })).toString('base64url');
    expect((await app.inject({ method: 'GET', url: '/api/auth/me', headers: { authorization: `Bearer ${h}.${cambiado}.firma` } })).statusCode).toBe(401);
    const sinFirma = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${p}.`;
    expect((await app.inject({ method: 'GET', url: '/api/auth/me', headers: { authorization: `Bearer ${sinFirma}` } })).statusCode).toBe(401);
  });

  it('las contraseñas se guardan con bcrypt costo 12', async () => {
    const { body } = await negocio('bcrypt');
    const u = await prisma.user.findFirstOrThrow({ where: { tenantId: body.tenant.id } });
    expect(u.passwordHash).toMatch(/^\$2[aby]\$12\$/);
  });
});

describe('inyección SQL y URLs', () => {
  it('el texto con SQL se guarda tal cual y no se ejecuta', async () => {
    const { body } = await negocio('sql');
    const auth = { authorization: `Bearer ${body.token}` };
    const malo = `'); DROP TABLE "Order"; --`;
    const cat = (await app.inject({ method: 'POST', url: '/api/categories', headers: auth, payload: { name: malo } })).json();
    expect(cat.name).toBe(malo);
    const menu = (await app.inject({ method: 'GET', url: '/api/menu', headers: auth })).json();
    expect(menu[0].name).toBe(malo);
    // las tablas siguen ahí
    expect(await prisma.order.count()).toBeGreaterThanOrEqual(0);
  });

  it('login con trucos de SQL no entra', async () => {
    for (const email of [`' OR '1'='1`, `admin@x.com' --`, `" OR ""="`]) {
      const r = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: `' OR '1'='1` } });
      expect([400, 401]).toContain(r.statusCode);
    }
    const r = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `ataques-sql-${uid}@test.com`, password: `' OR '1'='1` } });
    expect(r.statusCode).toBe(401);
  });

  it('parámetros raros en la URL se rechazan antes de llegar a la base de datos', async () => {
    const { body } = await negocio('url');
    const auth = { authorization: `Bearer ${body.token}` };
    for (const url of [
      `/api/public/t/${encodeURIComponent(`' OR 1=1--`)}`,
      '/api/public/t/..%2F..%2Fetc%2Fpasswd',
      '/api/public/t/%3Cscript%3E',
      `/api/tables/${encodeURIComponent('1; DROP TABLE x')}/qr.svg`,
      '/api/products/..%2Fusers',
      `/api/orders/${'a'.repeat(200)}/status`,
    ]) {
      const r = await app.inject({ method: url.includes('/status') ? 'PATCH' : 'GET', url, headers: auth, payload: url.includes('/status') ? { status: 'READY' } : undefined });
      expect(r.statusCode, url).toBe(404);
    }
    // consultas con basura caen al valor por defecto, sin error
    const rep = await app.inject({ method: 'GET', url: `/api/reports/sales?desde=${encodeURIComponent("2026-01-01'; DROP TABLE x;--")}`, headers: auth });
    expect(rep.statusCode).toBe(200);
  });
});
