import type { FastifyInstance, FastifyRequest } from 'fastify';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import type { AuthResponse } from '@mesaqr/shared';
import { prisma } from '../db.js';
import { HttpError, parse, type AuthUser } from '../http.js';
import { toTenantDTO } from '../mappers.js';
import { redondearTasa, vigente } from '../services/rates.js';
import { clearSessionCookie, esAdminPlataforma, setSessionCookie, signSession } from '../session.js';
import { env } from '../env.js';
import { crearDemo } from '../demo/crear.js';

export const BCRYPT_COST = 12;

export function slugify(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' y ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'negocio';
}

async function uniqueSlug(base: string): Promise<string> {
  let slug = base;
  for (let i = 2; await prisma.tenant.findUnique({ where: { slug } }); i++) slug = `${base}-${i}`;
  return slug;
}

const registerSchema = z.object({
  businessName: z.string().trim().min(2).max(80),
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(8, 'La contraseña debe tener al menos 8 caracteres').max(200),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1).max(200),
});

export async function authRoutes(app: FastifyInstance) {
  const sign = (u: Parameters<typeof signSession>[1]) => signSession(app, u);

  /** Registra un negocio nuevo con su usuario dueño. */
  // límites por IP: evitan adivinar contraseñas y registros masivos (activos si hay rate limit)
  const limit = (max: number, timeWindow: string) => ({ config: { rateLimit: { max, timeWindow } } });

  app.post('/auth/register', limit(10, '1 hour'), async (req, reply): Promise<AuthResponse> => {
    const body = parse(registerSchema, req.body);
    if (await prisma.user.findUnique({ where: { email: body.email } })) {
      throw new HttpError(409, 'Ya existe una cuenta con ese correo');
    }
    const slug = await uniqueSlug(slugify(body.businessName));
    const passwordHash = await bcrypt.hash(body.password, BCRYPT_COST);
    const bcv = await vigente();
    const tenant = await prisma.tenant.create({
      data: {
        name: body.businessName,
        slug,
        trialEndsAt: new Date(Date.now() + env.trialDays * 86400_000),
        ...(bcv ? { rateBsCents: redondearTasa(bcv.rateBsCents), rateUpdatedAt: new Date() } : {}),
        users: { create: { email: body.email, name: body.name, passwordHash, role: 'OWNER' } },
      },
      include: { users: true },
    });
    const user = tenant.users[0];
    const token = sign(user);
    setSessionCookie(reply, token);
    reply.status(201);
    return {
      token,
      user: { id: user.id, name: user.name, email: user.email, role: user.role, active: user.active, platformAdmin: esAdminPlataforma(user.email) },
      tenant: toTenantDTO(tenant),
    };
  });

  app.post('/auth/login', {
    // por IP y correo (todo el personal del local entra desde la misma IP): 10 intentos por cuenta cada 5 min
    config: { rateLimit: { max: 10, timeWindow: '5 minutes', hook: 'preValidation', keyGenerator: (req: FastifyRequest) => `${req.ip}|${String((req.body as { email?: unknown } | undefined)?.email ?? '').trim().toLowerCase().slice(0, 120)}` } },
  }, async (req, reply): Promise<AuthResponse> => {
    const body = parse(loginSchema, req.body);
    const user = await prisma.user.findUnique({ where: { email: body.email }, include: { tenant: true } });
    const ok = user && user.active && (await bcrypt.compare(body.password, user.passwordHash));
    if (!user || !ok) throw new HttpError(401, 'Correo o contraseña incorrectos');
    if (user.tenant.suspended && !esAdminPlataforma(user.email)) {
      throw new HttpError(403, 'Este negocio está suspendido. Escríbenos por WhatsApp para reactivarlo.');
    }
    // contraseñas guardadas con un costo viejo se actualizan al entrar
    if (bcrypt.getRounds(user.passwordHash) < BCRYPT_COST) {
      await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(body.password, BCRYPT_COST) } });
    }
    const token = sign(user);
    setSessionCookie(reply, token);
    return {
      token,
      user: { id: user.id, name: user.name, email: user.email, role: user.role, active: user.active, platformAdmin: esAdminPlataforma(user.email) },
      tenant: toTenantDTO(user.tenant),
    };
  });

  /** Cerrar sesión en este navegador. */
  app.post('/auth/logout', async (_req, reply) => {
    clearSessionCookie(reply);
    return { ok: true };
  });

  /** Cerrar sesión en TODOS los dispositivos (si perdiste el teléfono o la tablet). */
  app.post('/auth/logout-all', { onRequest: [app.authenticate] }, async (req, reply) => {
    await prisma.user.update({ where: { id: req.user.sub }, data: { tokenVersion: { increment: 1 } } });
    // un teléfono perdido tampoco debe seguir recibiendo los avisos
    await prisma.pushSubscription.deleteMany({ where: { userId: req.user.sub } });
    clearSessionCookie(reply);
    return { ok: true };
  });

  /**
   * "Probar la demo": crea un restaurante de prueba solo para este visitante y entra como dueño.
   * Se borra solo a las 24 horas.
   */
  app.post('/auth/demo', limit(6, '1 hour'), async (_req, reply): Promise<AuthResponse> => {
    const t = await crearDemo();
    const user = await prisma.user.findFirstOrThrow({ where: { tenantId: t.id, role: 'OWNER' } });
    const token = sign(user);
    setSessionCookie(reply, token);
    reply.status(201);
    return { token, user: { id: user.id, name: user.name, email: user.email, role: user.role, active: user.active, platformAdmin: false }, tenant: toTenantDTO(t) };
  });

  /** En la demo: ver el sistema como otro rol (mesonero, cocina, caja…). */
  app.post('/auth/demo/rol', { onRequest: [app.authenticate] }, async (req, reply): Promise<AuthResponse> => {
    const { role } = parse(z.object({ role: z.enum(['OWNER', 'MANAGER', 'WAITER', 'KITCHEN', 'CASHIER', 'DRIVER']) }), req.body);
    const t = await prisma.tenant.findUniqueOrThrow({ where: { id: req.user.tenantId } });
    if (!t.demoExpiresAt) throw new HttpError(403, 'Solo disponible en la demo');
    const user = await prisma.user.findFirst({ where: { tenantId: t.id, role, active: true }, orderBy: { createdAt: 'asc' } });
    if (!user) throw new HttpError(404, 'No hay un usuario con ese rol en la demo');
    const token = sign(user);
    setSessionCookie(reply, token);
    return { token, user: { id: user.id, name: user.name, email: user.email, role: user.role, active: user.active, platformAdmin: false }, tenant: toTenantDTO(t) };
  });

  app.get('/auth/me', { onRequest: [app.authenticate] }, async (req) => {
    const user = await prisma.user.findFirst({
      where: { id: req.user.sub, tenantId: req.user.tenantId, active: true },
      include: { tenant: true },
    });
    if (!user) throw new HttpError(401, 'Sesión inválida');
    return {
      user: { id: user.id, name: user.name, email: user.email, role: user.role, active: user.active, platformAdmin: esAdminPlataforma(user.email) },
      tenant: toTenantDTO(user.tenant),
    };
  });
}
