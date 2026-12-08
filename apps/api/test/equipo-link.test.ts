import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app';
import { prisma } from '../src/db';
import { ponerMeta } from '../src/services/vistaPrevia';

let app: FastifyInstance;
const uid = Math.random().toString(36).slice(2, 8);
const auth = (t: string) => ({ authorization: `Bearer ${t}` });

async function negocio(nombre: string) {
  const r = await app.inject({ method: 'POST', url: '/api/auth/register', payload: { businessName: `${nombre} ${uid}`, name: 'Dueña', email: `${nombre.toLowerCase()}-${uid}@test.com`, password: 'secreta123' } });
  return r.json() as { token: string; tenant: { id: string; slug: string } };
}

beforeAll(async () => { app = await buildApp({ rateLimit: true }); await app.ready(); });
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe('equipo: entrar con el link del local, usuario y PIN', () => {
  it('el dueño crea un mesonero sin correo y entra con usuario + PIN; el mismo usuario puede existir en otro local', async () => {
    const a = await negocio('Arepera');
    const b = await negocio('Pizzeria');
    const crearA = await app.inject({ method: 'POST', url: '/api/users', headers: auth(a.token), payload: { name: 'Juan', role: 'WAITER', username: 'juan', pin: '4826' } });
    expect(crearA.statusCode).toBe(201);
    expect(crearA.json()).toMatchObject({ email: null, username: 'juan', pinSet: true });
    // "juan" en otro local no choca
    const crearB = await app.inject({ method: 'POST', url: '/api/users', headers: auth(b.token), payload: { name: 'Juan', role: 'KITCHEN', username: 'juan', pin: '7391' } });
    expect(crearB.statusCode).toBe(201);
    // pero dos "juan" en el mismo local sí
    const dup = await app.inject({ method: 'POST', url: '/api/users', headers: auth(a.token), payload: { name: 'Juan 2', role: 'WAITER', username: 'juan', pin: '5555' } });
    expect(dup.statusCode).toBe(400); // 5555 es un PIN débil
    const dup2 = await app.inject({ method: 'POST', url: '/api/users', headers: auth(a.token), payload: { name: 'Juan 2', role: 'WAITER', username: 'juan', pin: '5821' } });
    expect(dup2.statusCode).toBe(409);

    const inA = await app.inject({ method: 'POST', url: '/api/auth/pin', payload: { slug: a.tenant.slug, username: 'Juan ', pin: '4826' } });
    expect(inA.statusCode).toBe(200);
    expect(inA.json().user.role).toBe('WAITER');
    expect(inA.json().tenant.id).toBe(a.tenant.id);
    const inB = await app.inject({ method: 'POST', url: '/api/auth/pin', payload: { slug: b.tenant.slug, username: 'juan', pin: '7391' } });
    expect(inB.json().user.role).toBe('KITCHEN');
    expect(inB.json().tenant.id).toBe(b.tenant.id);
    // el PIN de un local no sirve en el otro
    const cruzado = await app.inject({ method: 'POST', url: '/api/auth/pin', payload: { slug: b.tenant.slug, username: 'juan', pin: '4826' } });
    expect(cruzado.statusCode).toBe(401);
    // y el mesonero no puede crear usuarios
    const no = await app.inject({ method: 'POST', url: '/api/users', headers: auth(inA.json().token), payload: { name: 'X', role: 'WAITER', username: 'x1', pin: '4826' } });
    expect(no.statusCode).toBe(403);
  });

  it('rechaza PIN fáciles y pide usuario o correo', async () => {
    const a = await negocio('Cafe');
    for (const pin of ['1234', '0000', '4321', '1212', '12', 'abcd']) {
      const r = await app.inject({ method: 'POST', url: '/api/users', headers: auth(a.token), payload: { name: 'Ana', role: 'CASHIER', username: 'ana', pin } });
      expect(r.statusCode, pin).toBe(400);
    }
    const sin = await app.inject({ method: 'POST', url: '/api/users', headers: auth(a.token), payload: { name: 'Ana', role: 'CASHIER' } });
    expect(sin.statusCode).toBe(400);
  });

  it('5 PIN malos bloquean 15 min; 10 bloquean hasta que le pongan otro PIN (que lo desbloquea y cierra sus sesiones)', async () => {
    const a = await negocio('Burger');
    const u = (await app.inject({ method: 'POST', url: '/api/users', headers: auth(a.token), payload: { name: 'Pedro', role: 'CASHIER', username: 'pedro', pin: '9173' } })).json();
    const antes = (await app.inject({ method: 'POST', url: '/api/auth/pin', payload: { slug: a.tenant.slug, username: 'pedro', pin: '9173' } })).json().token;
    const intento = (pin: string, ip: string) => app.inject({ method: 'POST', url: '/api/auth/pin', payload: { slug: a.tenant.slug, username: 'pedro', pin }, remoteAddress: ip });
    for (let i = 0; i < 5; i++) expect((await intento(`10${i}0`, '10.1.0.1')).statusCode).toBe(401);
    // bloqueado aunque ponga el PIN bueno y cambie de IP
    expect((await intento('9173', '10.1.0.2')).statusCode).toBe(429);
    // pasan los 15 minutos
    await prisma.user.update({ where: { id: u.id }, data: { pinLockedUntil: new Date(Date.now() - 1000) } });
    for (let i = 0; i < 5; i++) await intento(`20${i}0`, '10.1.0.3');
    await prisma.user.update({ where: { id: u.id }, data: { pinLockedUntil: null } });
    expect((await intento('9173', '10.1.0.4')).statusCode).toBe(423);
    const lista = (await app.inject({ method: 'GET', url: '/api/users', headers: auth(a.token) })).json() as { id: string; pinLocked: boolean }[];
    expect(lista.find((x) => x.id === u.id)?.pinLocked).toBe(true);
    // el dueño le pone otro PIN
    expect((await app.inject({ method: 'PATCH', url: `/api/users/${u.id}`, headers: auth(a.token), payload: { pin: '6048' } })).statusCode).toBe(200);
    expect((await intento('6048', '10.1.0.5')).statusCode).toBe(200);
    // la sesión vieja quedó cerrada
    expect((await app.inject({ method: 'GET', url: '/api/auth/me', headers: auth(antes) })).statusCode).toBe(401);
  });

  it('un usuario que no existe responde igual que un PIN malo', async () => {
    const a = await negocio('Empanadas');
    const r1 = await app.inject({ method: 'POST', url: '/api/auth/pin', payload: { slug: a.tenant.slug, username: 'fantasma', pin: '4826' } });
    const r2 = await app.inject({ method: 'POST', url: '/api/auth/pin', payload: { slug: `no-existe-${uid}`, username: 'fantasma', pin: '4826' } });
    expect(r1.statusCode).toBe(401); expect(r2.statusCode).toBe(401);
    expect(r1.json().error).toBe(r2.json().error);
    const eq = await app.inject({ method: 'GET', url: `/api/auth/equipo/${a.tenant.slug}` });
    expect(eq.json()).toMatchObject({ slug: a.tenant.slug });
    expect(JSON.stringify(eq.json())).not.toContain('Dueña'); // no muestra al personal
  });
});

describe('link del catálogo personalizable', () => {
  it('cambia el link, el viejo sigue funcionando y nadie más lo puede tomar', async () => {
    const a = await negocio('Tequenos');
    const b = await negocio('Cachapas');
    const nuevo = `tequenos-${uid}`;
    const viejo = a.tenant.slug;
    expect((await app.inject({ method: 'GET', url: `/api/tenant/link/disponible?slug=${nuevo}`, headers: auth(a.token) })).json().disponible).toBe(true);
    expect((await app.inject({ method: 'GET', url: '/api/tenant/link/disponible?slug=admin', headers: auth(a.token) })).json().disponible).toBe(false);
    const r = await app.inject({ method: 'PUT', url: '/api/tenant/link', headers: auth(a.token), payload: { slug: nuevo } });
    expect(r.statusCode).toBe(200);
    expect(r.json().slug).toBe(nuevo);
    // el link viejo sigue abriendo el catálogo del mismo local
    const cat = await app.inject({ method: 'GET', url: `/api/public/l/${viejo}` });
    expect(cat.json().tenant.slug).toBe(nuevo);
    // otro negocio no puede quedarse con el link viejo ni con el nuevo
    for (const s of [viejo, nuevo]) {
      const x = await app.inject({ method: 'PUT', url: '/api/tenant/link', headers: auth(b.token), payload: { slug: s } });
      expect(x.statusCode).toBe(400);
    }
    // el equipo puede entrar con el link viejo
    expect((await app.inject({ method: 'GET', url: `/api/auth/equipo/${viejo}` })).json().slug).toBe(nuevo);
    // volver al link anterior está permitido
    expect((await app.inject({ method: 'PUT', url: '/api/tenant/link', headers: auth(a.token), payload: { slug: viejo } })).json().slug).toBe(viejo);
    // links mal escritos
    for (const s of ['a', 'con espacio', '-raro', 'ñandu', 'x'.repeat(41)]) {
      expect((await app.inject({ method: 'PUT', url: '/api/tenant/link', headers: auth(a.token), payload: { slug: s } })).statusCode, s).toBe(400);
    }
  });

  it('guarda la frase, la descripción y la imagen de la vista previa', async () => {
    const a = await negocio('Helados');
    const r = await app.inject({ method: 'PATCH', url: '/api/tenant', headers: auth(a.token), payload: { shareTitle: '🍦 Los helados más cremosos de Maracay', shareDescription: 'Pide y te lo llevamos', shareImageUrl: '/uploads/x/portada.jpg', shareMessage: '¡Mira nuestro menú!' } });
    expect(r.statusCode).toBe(200);
    const cat = (await app.inject({ method: 'GET', url: `/api/public/l/${a.tenant.slug}` })).json();
    expect(cat.tenant).toMatchObject({ shareTitle: '🍦 Los helados más cremosos de Maracay', shareDescription: 'Pide y te lo llevamos' });
    const mala = await app.inject({ method: 'PATCH', url: '/api/tenant', headers: auth(a.token), payload: { shareImageUrl: 'javascript:alert(1)' } });
    expect(mala.statusCode).toBe(400);
  });

  it('la vista previa escapa el texto del dueño', () => {
    const html = '<html><head><meta name="description" content="x" /><title>KiosFood</title></head><body></body></html>';
    const out = ponerMeta(html, { title: '"><script>alert(1)</script>', description: 'a & b', image: 'https://x.test/a.jpg', imagenGrande: true, url: 'https://k.test/p/a', color: '#ff0000', siteName: 'Local' });
    expect(out).not.toContain('<script>alert');
    expect(out).toContain('&quot;&gt;&lt;script&gt;');
    expect(out).toContain('<meta property="og:image" content="https://x.test/a.jpg" />');
    expect(out).toContain('summary_large_image');
  });
});
