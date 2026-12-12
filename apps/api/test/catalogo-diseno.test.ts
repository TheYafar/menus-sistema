import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { TEMA_BASE } from '@mesaqr/shared';
import { buildApp } from '../src/app';
import { prisma } from '../src/db';

let app: FastifyInstance;
const uid = Math.random().toString(36).slice(2, 8);
const auth = (t: string) => ({ authorization: `Bearer ${t}` });

beforeAll(async () => { app = await buildApp({ rateLimit: false }); await app.ready(); });
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe('diseño del catálogo', () => {
  it('sin diseño guardado se usa el de siempre; el dueño lo cambia y el link público lo muestra', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/auth/register', payload: { businessName: `Diseño ${uid}`, name: 'Dueña', email: `diseno-${uid}@test.com`, password: 'secreta123' } });
    const { token, tenant } = r.json() as { token: string; tenant: { slug: string; catalogo: unknown } };
    expect(tenant.catalogo).toEqual(TEMA_BASE);

    const tema = { ...TEMA_BASE, estilo: 'oscuro', letra: 'fuerte', vista: 'grande', anuncio: '2x1 los martes', instagram: '@mi.local', mapsUrl: 'https://maps.app.goo.gl/x' };
    const p = await app.inject({ method: 'PATCH', url: '/api/tenant', headers: auth(token), payload: { catalogo: tema, primaryColor: '#FFB020' } });
    expect(p.statusCode).toBe(200);
    expect(p.json().catalogo).toMatchObject({ estilo: 'oscuro', letra: 'fuerte', vista: 'grande', anuncio: '2x1 los martes', instagram: 'mi.local' });

    const pub = await app.inject({ method: 'GET', url: `/api/public/l/${tenant.slug}` });
    expect(pub.json().tenant.catalogo).toMatchObject({ estilo: 'oscuro', vista: 'grande' });
    expect(pub.json().tenant.primaryColor).toBe('#FFB020');
  });

  it('guardar solo una cosa (el nombre, el logo) no borra la frase ni la descripción del link', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/auth/register', payload: { businessName: `Frase ${uid}`, name: 'Dueña', email: `frase-${uid}@test.com`, password: 'secreta123' } });
    const { token } = r.json() as { token: string };
    await app.inject({ method: 'PATCH', url: '/api/tenant', headers: auth(token), payload: { shareTitle: 'Las burgers de la casa', shareDescription: 'Hechas al momento', shareMessage: 'Pide aquí' } });
    const n = await app.inject({ method: 'PATCH', url: '/api/tenant', headers: auth(token), payload: { name: 'Otto Burger' } });
    expect(n.json()).toMatchObject({ name: 'Otto Burger', shareTitle: 'Las burgers de la casa', shareDescription: 'Hechas al momento', shareMessage: 'Pide aquí' });
    // y si lo deja vacío, sí se borra
    const v = await app.inject({ method: 'PATCH', url: '/api/tenant', headers: auth(token), payload: { shareTitle: '' } });
    expect(v.json().shareTitle).toBeNull();
    expect(v.json().shareDescription).toBe('Hechas al momento');
  });

  it('rechaza valores que no existen y links de mapa que no son https', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/auth/register', payload: { businessName: `Diseño2 ${uid}`, name: 'Dueña', email: `diseno2-${uid}@test.com`, password: 'secreta123' } });
    const { token } = r.json() as { token: string };
    const malo = await app.inject({ method: 'PATCH', url: '/api/tenant', headers: auth(token), payload: { catalogo: { ...TEMA_BASE, estilo: 'neon' } } });
    expect(malo.statusCode).toBe(400);
    const js = await app.inject({ method: 'PATCH', url: '/api/tenant', headers: auth(token), payload: { catalogo: { ...TEMA_BASE, mapsUrl: 'javascript:alert(1)' } } });
    expect(js.statusCode).toBe(400);
  });
});
