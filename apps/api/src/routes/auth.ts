import type { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import type { AuthResponse } from '@mesaqr/shared';
import { prisma } from '../db.js';
import { HttpError, parse, type AuthUser } from '../http.js';
import { toTenantDTO } from '../mappers.js';
import { redondearTasa, vigente } from '../services/rates.js';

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
  const sign = (u: { id: string; tenantId: string; role: AuthUser['role']; name: string }) =>
    app.jwt.sign({ sub: u.id, tenantId: u.tenantId, role: u.role, name: u.name }, { expiresIn: '7d' });

  /** Registra un negocio nuevo con su usuario dueño. */
  // límites por IP: evitan adivinar contraseñas y registros masivos (activos si hay rate limit)
  const limit = (max: number, timeWindow: string) => ({ config: { rateLimit: { max, timeWindow } } });

  app.post('/auth/register', limit(10, '1 hour'), async (req, reply): Promise<AuthResponse> => {
    const body = parse(registerSchema, req.body);
    if (await prisma.user.findUnique({ where: { email: body.email } })) {
      throw new HttpError(409, 'Ya existe una cuenta con ese correo');
    }
    const slug = await uniqueSlug(slugify(body.businessName));
    const passwordHash = await bcrypt.hash(body.password, 10);
    const bcv = await vigente();
    const tenant = await prisma.tenant.create({
      data: {
        name: body.businessName,
        slug,
        ...(bcv ? { rateBsCents: redondearTasa(bcv.rateBsCents), rateUpdatedAt: new Date() } : {}),
        users: { create: { email: body.email, name: body.name, passwordHash, role: 'OWNER' } },
      },
      include: { users: true },
    });
    const user = tenant.users[0];
    reply.status(201);
    return {
      token: sign(user),
      user: { id: user.id, name: user.name, email: user.email, role: user.role, active: user.active },
      tenant: toTenantDTO(tenant),
    };
  });

  app.post('/auth/login', limit(10, '5 minutes'), async (req): Promise<AuthResponse> => {
    const body = parse(loginSchema, req.body);
    const user = await prisma.user.findUnique({ where: { email: body.email }, include: { tenant: true } });
    const ok = user && user.active && (await bcrypt.compare(body.password, user.passwordHash));
    if (!user || !ok) throw new HttpError(401, 'Correo o contraseña incorrectos');
    return {
      token: sign(user),
      user: { id: user.id, name: user.name, email: user.email, role: user.role, active: user.active },
      tenant: toTenantDTO(user.tenant),
    };
  });

  app.get('/auth/me', { onRequest: [app.authenticate] }, async (req) => {
    const user = await prisma.user.findFirst({
      where: { id: req.user.sub, tenantId: req.user.tenantId, active: true },
      include: { tenant: true },
    });
    if (!user) throw new HttpError(401, 'Sesión inválida');
    return {
      user: { id: user.id, name: user.name, email: user.email, role: user.role, active: user.active },
      tenant: toTenantDTO(user.tenant),
    };
  });
}
