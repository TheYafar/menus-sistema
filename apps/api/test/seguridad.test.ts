import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { readFile } from 'node:fs/promises';
import { buildApp } from '../src/app';
import { prisma } from '../src/db';
import { sniffImage } from '../src/services/storage';

let app: FastifyInstance;
const uid = Math.random().toString(36).slice(2, 8);

/** Arma un multipart/form-data a mano con un archivo. */
function multipart(filename: string, type: string, content: Buffer) {
  const boundary = '----mesaqr' + uid;
  const head = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${type}\r\n\r\n`);
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return { payload: Buffer.concat([head, content, tail]), headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } };
}

// PNG real de 1×1
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');

beforeAll(async () => {
  app = await buildApp({ rateLimit: true });
  await app.ready();
});
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe('seguridad para producción', () => {
  it('limita los intentos de login (evita adivinar contraseñas)', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) {
      const r = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `nadie-${uid}@test.com`, password: 'mala' }, remoteAddress: '10.9.9.9' });
      codes.push(r.statusCode);
    }
    expect(codes.slice(0, 10).every((c) => c === 401)).toBe(true);
    expect(codes.at(-1)).toBe(429);
    // otra IP no queda bloqueada
    const otra = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `nadie-${uid}@test.com`, password: 'mala' }, remoteAddress: '10.9.9.10' });
    expect(otra.statusCode).toBe(401);
  });

  it('en el WiFi del local (una sola IP): el personal entra aunque otro se equivoque, y los clientes no bloquean a la caja', async () => {
    const ip = '10.7.7.7';
    // alguien se equivoca 12 veces con SU correo…
    for (let i = 0; i < 12; i++) await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `torpe-${uid}@test.com`, password: 'mala' }, remoteAddress: ip });
    // …y la cajera, desde la misma IP, entra igual
    const reg = await app.inject({ method: 'POST', url: '/api/auth/register', payload: { businessName: 'WiFi compartido', name: 'Cajera', email: `wifi-${uid}@test.com`, password: 'secreta123' }, remoteAddress: '10.7.7.8' });
    const ok = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `wifi-${uid}@test.com`, password: 'secreta123' }, remoteAddress: ip });
    expect(ok.statusCode).toBe(200);
    // muchos clientes viendo el menú desde esa IP agotan el cupo anónimo…
    let ultimo = 0;
    for (let i = 0; i < 2001; i++) ultimo = (await app.inject({ method: 'GET', url: '/api/public/plataforma', remoteAddress: ip })).statusCode;
    expect(ultimo).toBe(429);
    // …pero la caja (con su sesión) sigue trabajando
    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { authorization: `Bearer ${reg.json().token}` }, remoteAddress: ip });
    expect(me.statusCode).toBe(200);
  }, 60_000);

  it('cabeceras de seguridad', async () => {
    const r = await app.inject({ method: 'GET', url: '/health' });
    expect(r.json()).toEqual({ ok: true, db: true });
    expect(r.headers['content-security-policy']).toContain("default-src 'self'");
    expect(r.headers['content-security-policy']).toContain("frame-ancestors 'self'");
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['strict-transport-security']).toBeTruthy();
  });

  it('solo acepta imágenes de verdad (mira el contenido, no la extensión)', async () => {
    expect(sniffImage(PNG)?.type).toBe('image/png');
    expect(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]))?.ext).toBe('jpg');
    expect(sniffImage(Buffer.from('RIFF\0\0\0\0WEBPVP8 '))?.ext).toBe('webp');
    expect(sniffImage(Buffer.from('<?php echo 1; ?>'))).toBeNull();

    const reg = (await app.inject({ method: 'POST', url: '/api/auth/register', payload: { businessName: 'Fotos', name: 'Dueño', email: `fotos-${uid}@test.com`, password: 'secreta123' }, remoteAddress: '10.8.8.8' })).json();
    const auth = { authorization: `Bearer ${reg.token}` };

    const falsa = multipart('foto.jpg', 'image/jpeg', Buffer.from('<script>alert(1)</script>'));
    const r1 = await app.inject({ method: 'POST', url: '/api/uploads', headers: { ...auth, ...falsa.headers }, payload: falsa.payload });
    expect(r1.statusCode).toBe(400);

    const buena = multipart('cualquier-nombre.txt', 'application/octet-stream', PNG);
    const r2 = await app.inject({ method: 'POST', url: '/api/uploads', headers: { ...auth, ...buena.headers }, payload: buena.payload });
    expect(r2.statusCode).toBe(200);
    const { url } = r2.json();
    expect(url).toMatch(new RegExp(`^/uploads/${reg.tenant.id}/[0-9a-f]{24}\\.png$`));
    // se guardó tal cual y se sirve
    expect((await readFile(`/tmp/mesaqr-test-uploads/${url.replace('/uploads/', '')}`)).equals(PNG)).toBe(true);
    const img = await app.inject({ method: 'GET', url });
    expect(img.statusCode).toBe(200);
    expect(img.headers['cache-control']).toContain('immutable');
  });
});

describe('datos de la plataforma para la entrada', () => {
  it('se leen sin sesión y solo dicen el WhatsApp de soporte', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/public/plataforma' });
    expect(r.statusCode).toBe(200);
    expect(Object.keys(r.json())).toEqual(['whatsapp', 'email', 'correo']);
  });
});
