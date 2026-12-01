import type { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';
import { EVENTS } from '@mesaqr/shared';
import { prisma } from '../db.js';
import { env } from '../env.js';
import { ADMIN_ROLES, HttpError, badRequest, forbidden, notFound, parse, requireRole } from '../http.js';
import { toTenantDTO } from '../mappers.js';
import type { Realtime } from '../realtime.js';

const tenantSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  logoUrl: z.string().trim().max(500).nullable().optional(),
  primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional(),
});

const userSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(8).max(200),
  role: z.enum(['MANAGER', 'CASHIER', 'WAITER', 'KITCHEN']),
});

const ALLOWED_IMAGES = new Set(['.jpg', '.jpeg', '.png', '.webp']);

export async function tenantRoutes(app: FastifyInstance, rt: Realtime) {
  const admin = { onRequest: [app.authenticate], preHandler: [requireRole(...ADMIN_ROLES)] };

  app.get('/tenant', { onRequest: [app.authenticate] }, async (req) => {
    const t = await prisma.tenant.findUniqueOrThrow({ where: { id: req.user.tenantId } });
    return toTenantDTO(t);
  });

  app.patch('/tenant', admin, async (req) => {
    const body = parse(tenantSchema, req.body);
    const t = await prisma.tenant.update({ where: { id: req.user.tenantId }, data: body });
    rt.toTenant(t.id, EVENTS.menuUpdated, {});
    return toTenantDTO(t);
  });

  /** Tasa del día en céntimos de Bs por USD (la puede cambiar también el cajero). */
  app.put(
    '/tenant/rate',
    { onRequest: [app.authenticate], preHandler: [requireRole('OWNER', 'MANAGER', 'CASHIER')] },
    async (req) => {
      const { rateBsCents } = parse(z.object({ rateBsCents: z.number().int().min(1).max(1_000_000_00) }), req.body);
      const t = await prisma.tenant.update({
        where: { id: req.user.tenantId },
        data: { rateBsCents, rateUpdatedAt: new Date() },
      });
      rt.toTenant(t.id, EVENTS.menuUpdated, {});
      return toTenantDTO(t);
    },
  );

  // ---------- Personal ----------
  app.get('/users', admin, async (req) => {
    const users = await prisma.user.findMany({ where: { tenantId: req.user.tenantId }, orderBy: { createdAt: 'asc' } });
    return users.map((u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, active: u.active }));
  });

  app.post('/users', admin, async (req, reply) => {
    const body = parse(userSchema, req.body);
    if (await prisma.user.findUnique({ where: { email: body.email } })) throw new HttpError(409, 'Ya existe una cuenta con ese correo');
    const u = await prisma.user.create({
      data: { tenantId: req.user.tenantId, name: body.name, email: body.email, role: body.role, passwordHash: await bcrypt.hash(body.password, 10) },
    });
    reply.status(201);
    return { id: u.id, name: u.name, email: u.email, role: u.role, active: u.active };
  });

  app.patch<{ Params: { id: string } }>('/users/:id', admin, async (req) => {
    const body = parse(z.object({ active: z.boolean().optional(), role: userSchema.shape.role.optional(), name: z.string().trim().min(2).max(80).optional() }), req.body);
    const u = await prisma.user.findFirst({ where: { id: req.params.id, tenantId: req.user.tenantId } });
    if (!u) throw notFound('Usuario');
    if (u.role === 'OWNER') throw forbidden('No se puede modificar al dueño desde aquí');
    const upd = await prisma.user.update({ where: { id: u.id }, data: body });
    return { id: upd.id, name: upd.name, email: upd.email, role: upd.role, active: upd.active };
  });

  // ---------- Fotos ----------
  /** Sube una imagen (logo o foto de producto) y devuelve su URL pública. */
  app.post('/uploads', admin, async (req) => {
    const file = await req.file();
    if (!file) throw badRequest('No se recibió ninguna imagen');
    const ext = extname(file.filename).toLowerCase();
    if (!ALLOWED_IMAGES.has(ext) || !file.mimetype.startsWith('image/')) throw badRequest('Solo se permiten imágenes JPG, PNG o WEBP');
    const dir = join(env.uploadsDir, req.user.tenantId);
    await mkdir(dir, { recursive: true });
    const name = `${randomBytes(10).toString('hex')}${ext}`;
    await pipeline(file.file, createWriteStream(join(dir, name)));
    if (file.file.truncated) throw badRequest('La imagen pesa más de 5 MB');
    return { url: `/uploads/${req.user.tenantId}/${name}` };
  });
}
