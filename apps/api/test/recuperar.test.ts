import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app';
import { prisma } from '../src/db';
import { _usarCorreoFalso, type Correo } from '../src/services/correo';

let app: FastifyInstance;
const uid = Math.random().toString(36).slice(2, 8);
const enviados: Correo[] = [];
const linkDe = (c: Correo) => /restablecer\?t=([A-Za-z0-9_-]+)/.exec(c.text)![1];

beforeAll(async () => { _usarCorreoFalso(async (c) => { enviados.push(c); }); app = await buildApp({ rateLimit: true }); await app.ready(); });
afterAll(async () => { _usarCorreoFalso(null); await app.close(); await prisma.$disconnect(); });

async function cuenta(nombre: string) {
  const email = `${nombre}-${uid}@test.com`;
  const r = await app.inject({ method: 'POST', url: '/api/auth/register', payload: { businessName: `Local ${nombre} ${uid}`, name: 'Ana', email, password: 'Secreta-123' } });
  return { email, token: r.json().token as string };
}

describe('olvidé mi contraseña', () => {
  it('manda un link, sirve una sola vez, cierra las sesiones y la clave vieja deja de servir', async () => {
    const { email, token: sesionVieja } = await cuenta('ana');
    enviados.length = 0;
    const r = await app.inject({ method: 'POST', url: '/api/auth/olvide', payload: { email: email.toUpperCase() } });
    expect(r.statusCode).toBe(200);
    const correo = enviados.find((c) => c.to === email)!;
    expect(correo.subject).toMatch(/contraseña/);
    const t = linkDe(correo);
    expect((await app.inject({ method: 'GET', url: `/api/auth/restablecer?t=${t}` })).json()).toEqual({ vale: true, email });
    // contraseña débil: no
    expect((await app.inject({ method: 'POST', url: '/api/auth/restablecer', payload: { token: t, password: '12345678' } })).statusCode).toBe(400);
    const ok = await app.inject({ method: 'POST', url: '/api/auth/restablecer', payload: { token: t, password: 'Nueva-Clave-9' } });
    expect(ok.statusCode).toBe(200);
    // una sola vez
    expect((await app.inject({ method: 'POST', url: '/api/auth/restablecer', payload: { token: t, password: 'Otra-Clave-77' } })).statusCode).toBe(400);
    // la sesión abierta se cerró; la clave vieja no entra; la nueva sí
    expect((await app.inject({ method: 'GET', url: '/api/auth/me', headers: { authorization: `Bearer ${sesionVieja}` } })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: 'Secreta-123' } })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: 'Nueva-Clave-9' } })).statusCode).toBe(200);
  });

  it('no revela si el correo existe, y un link nuevo anula el anterior', async () => {
    const { email } = await cuenta('luis');
    enviados.length = 0;
    const noExiste = await app.inject({ method: 'POST', url: '/api/auth/olvide', payload: { email: `nadie-${uid}@test.com` } });
    expect(noExiste.statusCode).toBe(200);
    expect(noExiste.json()).toEqual({ ok: true });
    expect(enviados).toHaveLength(0);
    await app.inject({ method: 'POST', url: '/api/auth/olvide', payload: { email } });
    await app.inject({ method: 'POST', url: '/api/auth/olvide', payload: { email } });
    const [primero, segundo] = enviados.map(linkDe);
    expect((await app.inject({ method: 'GET', url: `/api/auth/restablecer?t=${primero}` })).json().vale).toBe(false);
    expect((await app.inject({ method: 'GET', url: `/api/auth/restablecer?t=${segundo}` })).json().vale).toBe(true);
  });

  it('un link vencido o inventado no sirve', async () => {
    const { email } = await cuenta('eva');
    enviados.length = 0;
    await app.inject({ method: 'POST', url: '/api/auth/olvide', payload: { email } });
    const t = linkDe(enviados[0]);
    await prisma.passwordReset.updateMany({ where: { user: { email } }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await app.inject({ method: 'POST', url: '/api/auth/restablecer', payload: { token: t, password: 'Nueva-Clave-9' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/api/auth/restablecer', payload: { token: 'x'.repeat(43), password: 'Nueva-Clave-9' } })).statusCode).toBe(400);
  });

  it('el registro rechaza contraseñas comunes', async () => {
    for (const password of ['12345678', 'password', 'aaaaaaaa', `pepe${uid}xx`]) {
      const r = await app.inject({ method: 'POST', url: '/api/auth/register', payload: { businessName: 'X', name: 'Pepe', email: `pepe${uid}xx@test.com`, password } });
      expect(r.statusCode, password).toBe(400);
    }
  });

  it('salud en /api/health, robots y sitemap', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/health' })).json().ok).toBe(true);
    const robots = await app.inject({ method: 'GET', url: '/robots.txt' });
    expect(robots.body).toContain('Disallow: /panel');
    const map = await app.inject({ method: 'GET', url: '/sitemap.xml' });
    expect(map.headers['content-type']).toContain('xml');
    expect(map.body).toContain('<urlset');
  });
});
