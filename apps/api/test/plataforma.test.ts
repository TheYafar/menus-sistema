/**
 * Módulo de la plataforma (negocios y planes) y áreas de las mesas.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { NegocioDTO, TableDTO } from '@mesaqr/shared';
import { buildApp } from '../src/app';
import { estadoDe, sumarMeses } from '../src/routes/plataforma';

const uid = Math.random().toString(36).slice(2, 8);
let app: FastifyInstance;
const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const ADMIN = 'plataforma-admin@test.com';
let admin = ''; let adminTenant = '';
let dueno = ''; let tenantId = ''; let mesa: TableDTO;

async function registrar(email: string, negocio: string) {
  return app.inject({ method: 'POST', url: '/api/auth/register', payload: { businessName: negocio, name: 'Persona', email, password: 'secreta123' } });
}
const negocios = async () => (await app.inject({ method: 'GET', url: '/api/plataforma/negocios', headers: auth(admin) })).json() as NegocioDTO[];

beforeAll(async () => {
  app = await buildApp();
  // la cuenta del administrador puede existir de una corrida anterior
  let r = await registrar(ADMIN, 'KiosFood Admin');
  if (r.statusCode === 409) r = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: ADMIN, password: 'secreta123' } });
  admin = r.json().token; adminTenant = r.json().tenant.id;
  expect(r.json().user.platformAdmin).toBe(true);
  const d = (await registrar(`dueno-${uid}@test.com`, `Arepera ${uid}`)).json();
  dueno = d.token; tenantId = d.tenant.id;
  expect(d.user.platformAdmin).toBe(false);
  await app.inject({ method: 'POST', url: '/api/tables/bulk', headers: auth(dueno), payload: { count: 3, zone: 'Terraza' } });
  mesa = (await app.inject({ method: 'GET', url: '/api/tables', headers: auth(dueno) })).json()[0];
});
afterAll(async () => { await app.close(); });

describe('plataforma: negocios y planes', () => {
  it('un dueño normal no ve el módulo (ni sabe que existe)', async () => {
    for (const url of ['/api/plataforma/negocios', '/api/plataforma/planes']) {
      expect((await app.inject({ method: 'GET', url, headers: auth(dueno) })).statusCode).toBe(404);
    }
    expect((await app.inject({ method: 'POST', url: '/api/plataforma/planes', headers: auth(dueno), payload: { name: 'Gratis', priceCents: 0 } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'PATCH', url: `/api/plataforma/negocios/${adminTenant}`, headers: auth(dueno), payload: { suspended: true } })).statusCode).toBe(404);
  });

  it('el negocio nuevo aparece en prueba, con su dueño y su uso', async () => {
    const n = (await negocios()).find((x) => x.id === tenantId)!;
    expect(n.estado).toBe('PRUEBA');
    expect(n.owner?.email).toBe(`dueno-${uid}@test.com`);
    expect(n.tables).toBe(3);
    expect(new Date(n.trialEndsAt).getTime()).toBeGreaterThan(Date.now() + 13 * 86400_000);
  });

  it('planes y pagos: al pagar queda al día y se suma desde la fecha que ya tenía', async () => {
    const plan = (await app.inject({ method: 'POST', url: '/api/plataforma/planes', headers: auth(admin), payload: { name: `Básico ${uid}`, priceCents: 1500 } })).json();
    const p1 = await app.inject({ method: 'POST', url: `/api/plataforma/negocios/${tenantId}/pagos`, headers: auth(admin), payload: { months: 1, amountCents: 1500, planId: plan.id } });
    expect(p1.statusCode).toBe(201);
    let n = (await negocios()).find((x) => x.id === tenantId)!;
    expect(n.estado).toBe('AL_DIA');
    expect(n.plan?.name).toBe(`Básico ${uid}`);
    const primero = new Date(n.paidUntil!);
    await app.inject({ method: 'POST', url: `/api/plataforma/negocios/${tenantId}/pagos`, headers: auth(admin), payload: { months: 2, amountCents: 3000 } });
    n = (await negocios()).find((x) => x.id === tenantId)!;
    expect(new Date(n.paidUntil!).toISOString()).toBe(sumarMeses(primero, 2).toISOString());

    // borrar el último pago devuelve la fecha a la del pago anterior
    const pagos = (await app.inject({ method: 'GET', url: `/api/plataforma/negocios/${tenantId}/pagos`, headers: auth(admin) })).json();
    expect(pagos).toHaveLength(2);
    await app.inject({ method: 'DELETE', url: `/api/plataforma/negocios/${tenantId}/pagos/${pagos[0].id}`, headers: auth(admin) });
    n = (await negocios()).find((x) => x.id === tenantId)!;
    expect(n.paidUntil).toBe(primero.toISOString());

    // un plan en uso no se borra
    expect((await app.inject({ method: 'DELETE', url: `/api/plataforma/planes/${plan.id}`, headers: auth(admin) })).statusCode).toBe(409);
    const lista = (await app.inject({ method: 'GET', url: '/api/plataforma/planes', headers: auth(admin) })).json();
    expect(lista.find((p: { id: string }) => p.id === plan.id).tenants).toBe(1);
  });

  it('suspender: el personal no entra y el QR no recibe pedidos; reactivar lo devuelve', async () => {
    expect((await app.inject({ method: 'PATCH', url: `/api/plataforma/negocios/${tenantId}`, headers: auth(admin), payload: { suspended: true, adminNote: 'debe 2 meses' } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/auth/me', headers: auth(dueno) })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `dueno-${uid}@test.com`, password: 'secreta123' } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: `/api/public/t/${mesa.qrToken}` })).statusCode).toBe(403);
    expect((await negocios()).find((x) => x.id === tenantId)!.estado).toBe('SUSPENDIDO');

    await app.inject({ method: 'PATCH', url: `/api/plataforma/negocios/${tenantId}`, headers: auth(admin), payload: { suspended: false } });
    expect((await app.inject({ method: 'GET', url: '/api/auth/me', headers: auth(dueno) })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: `/api/public/t/${mesa.qrToken}` })).statusCode).toBe(200);
  });

  it('el administrador no puede suspender su propio negocio', async () => {
    expect((await app.inject({ method: 'PATCH', url: `/api/plataforma/negocios/${adminTenant}`, headers: auth(admin), payload: { suspended: true } })).statusCode).toBe(400);
  });

  it('estado y meses', () => {
    const base = { suspended: false, trialEndsAt: null, createdAt: new Date('2026-01-01T00:00:00Z') };
    const hoy = new Date('2026-01-10T00:00:00Z');
    expect(estadoDe({ ...base, paidUntil: null }, hoy)).toBe('PRUEBA');
    expect(estadoDe({ ...base, paidUntil: null }, new Date('2026-02-01T00:00:00Z'))).toBe('VENCIDO');
    expect(estadoDe({ ...base, paidUntil: new Date('2026-01-09T00:00:00Z') }, hoy)).toBe('VENCIDO');
    expect(estadoDe({ ...base, paidUntil: new Date('2026-02-09T00:00:00Z') }, hoy)).toBe('AL_DIA');
    expect(sumarMeses(new Date('2026-01-31T12:00:00Z'), 1).toISOString()).toBe('2026-02-28T12:00:00.000Z');
    expect(sumarMeses(new Date('2026-11-15T00:00:00Z'), 3).toISOString()).toBe('2027-02-15T00:00:00.000Z');
  });
});

describe('áreas de las mesas', () => {
  it('renombrar un área cambia todas sus mesas, solo en ese local', async () => {
    const otro = (await registrar(`otro-${uid}@test.com`, `Otro ${uid}`)).json().token;
    await app.inject({ method: 'POST', url: '/api/tables/bulk', headers: auth(otro), payload: { count: 1, zone: 'Terraza' } });
    const r = await app.inject({ method: 'POST', url: '/api/tables/area', headers: auth(dueno), payload: { from: 'Terraza', to: 'Piso 2' } });
    expect(r.json().updated).toBe(3);
    const mias = (await app.inject({ method: 'GET', url: '/api/tables', headers: auth(dueno) })).json() as TableDTO[];
    expect(mias.every((t) => t.zone === 'Piso 2')).toBe(true);
    const suyas = (await app.inject({ method: 'GET', url: '/api/tables', headers: auth(otro) })).json() as TableDTO[];
    expect(suyas[0].zone).toBe('Terraza');
  });

  it('mesas nuevas no repiten nombre aunque se hayan borrado otras', async () => {
    const mias = (await app.inject({ method: 'GET', url: '/api/tables', headers: auth(dueno) })).json() as TableDTO[];
    await app.inject({ method: 'DELETE', url: `/api/tables/${mias[0].id}`, headers: auth(dueno) }); // borra la Mesa 1
    await app.inject({ method: 'POST', url: '/api/tables/bulk', headers: auth(dueno), payload: { count: 1, zone: 'Barra' } });
    const nombres = ((await app.inject({ method: 'GET', url: '/api/tables', headers: auth(dueno) })).json() as TableDTO[]).map((t) => t.name);
    expect(new Set(nombres).size).toBe(nombres.length);
    expect(nombres).toContain('Mesa 4');
  });
});
