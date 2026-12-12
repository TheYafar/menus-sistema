import type { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { EVENTS, problemaClave, ESTILOS, LETRAS, VISTAS, PORTADAS, BORDES, temaCatalogo, LINKS_RESERVADOS, LINK_RE, PIN_RE, USUARIO_RE, pinDebil } from '@mesaqr/shared';
import { prisma } from '../db.js';
import { ADMIN_ROLES, HttpError, badRequest, forbidden, notFound, parse, requireRole } from '../http.js';
import { toTenantDTO, toUserDTO } from '../mappers.js';
import type { Realtime } from '../realtime.js';
import { aplicarATenants, estadoTasa } from '../services/rates.js';
import { sniffImage, storage } from '../services/storage.js';
import { BCRYPT_COST } from './auth.js';

/** "" → null (borrar), pero si el campo no vino se deja como está (undefined = no tocar). */
const vacioANull = (v: string | null | undefined) => (v === undefined ? undefined : v || null);

const tenantSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  logoUrl: z.string().trim().max(500).nullable().optional(),
  primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional(),
  // cómo se ve el link del catálogo al compartirlo
  shareTitle: z.string().trim().max(70, 'La frase puede tener hasta 70 letras').nullable().optional().transform(vacioANull),
  shareDescription: z.string().trim().max(160, 'La descripción puede tener hasta 160 letras').nullable().optional().transform(vacioANull),
  shareImageUrl: z.string().trim().max(500).regex(/^(https:\/\/|\/uploads\/)/, 'Imagen no válida').nullable().optional().or(z.literal('').transform(() => null)),
  shareMessage: z.string().trim().max(300, 'El mensaje puede tener hasta 300 letras').nullable().optional().transform(vacioANull),
  catalogo: z.object({
    estilo: z.enum(ESTILOS), letra: z.enum(LETRAS), vista: z.enum(VISTAS), portada: z.enum(PORTADAS), bordes: z.enum(BORDES),
    verBs: z.boolean(), buscador: z.boolean(),
    anuncio: z.string().trim().max(120, 'El anuncio puede tener hasta 120 letras').nullable(),
    horario: z.string().trim().max(80, 'El horario puede tener hasta 80 letras').nullable(),
    direccion: z.string().trim().max(120, 'La dirección puede tener hasta 120 letras').nullable(),
    mapsUrl: z.string().trim().max(500).regex(/^https:\/\//, 'El link del mapa debe empezar con https://').nullable().or(z.literal('').transform(() => null)),
    instagram: z.string().trim().max(60).nullable(),
    cerradoTexto: z.string().trim().max(160, 'El aviso puede tener hasta 160 letras').nullable(),
  }).partial().transform((c) => temaCatalogo(c)).optional(),
});

/** ¿Por qué no se puede usar este link? (null = se puede) */
async function linkNoDisponible(slug: string, tenantId: string): Promise<string | null> {
  if (!LINK_RE.test(slug)) return 'El link va con letras, números y guiones, de 3 a 40 (ej. perros-el-chamo)';
  if (LINKS_RESERVADOS.has(slug)) return 'Ese link está reservado. Prueba con otro.';
  const [t, alias] = await Promise.all([
    prisma.tenant.findUnique({ where: { slug }, select: { id: true } }),
    prisma.tenantSlugAlias.findUnique({ where: { slug }, select: { tenantId: true } }),
  ]);
  if ((t && t.id !== tenantId) || (alias && alias.tenantId !== tenantId)) return 'Ese link ya lo usa otro negocio. Prueba con otro.';
  return null;
}

const pinSchema = z.string().trim().regex(PIN_RE, 'El PIN son de 4 a 6 números').refine((p) => !pinDebil(p), 'Ese PIN es muy fácil de adivinar (como 1234 o 0000). Usa otro.');
const usernameSchema = z.string().trim().toLowerCase().regex(USUARIO_RE, 'El usuario va en minúsculas, sin espacios ni acentos (ej. maria o juan.p)');
const roleSchema = z.enum(['MANAGER', 'CASHIER', 'WAITER', 'KITCHEN', 'DRIVER']);

/** El equipo entra con usuario y PIN; el correo y la contraseña son opcionales (si alguien prefiere entrar con correo). */
const userSchema = z.object({
  name: z.string().trim().min(2).max(80),
  role: roleSchema,
  username: usernameSchema.optional().or(z.literal('').transform(() => undefined)),
  pin: pinSchema.optional().or(z.literal('').transform(() => undefined)),
  email: z.string().trim().toLowerCase().email().optional().or(z.literal('')),
  password: z.string().min(8, 'La contraseña debe tener al menos 8 caracteres').max(200).optional().or(z.literal('')),
});


export async function tenantRoutes(app: FastifyInstance, rt: Realtime) {
  const admin = { onRequest: [app.authenticate], preHandler: [requireRole(...ADMIN_ROLES)] };

  app.get('/tenant', { onRequest: [app.authenticate] }, async (req) => {
    const t = await prisma.tenant.findUniqueOrThrow({ where: { id: req.user.tenantId } });
    return toTenantDTO(t);
  });

  app.patch('/tenant', admin, async (req) => {
    const body = parse(tenantSchema, req.body);
    const t = await prisma.tenant.update({ where: { id: req.user.tenantId }, data: { ...body, catalogo: body.catalogo as Prisma.InputJsonObject | undefined } });
    rt.toTenant(t.id, EVENTS.menuUpdated, {});
    return toTenantDTO(t);
  });

  /** ¿Está libre este link para el catálogo? */
  app.get<{ Querystring: { slug?: string } }>('/tenant/link/disponible', admin, async (req) => {
    const slug = String(req.query.slug ?? '').toLowerCase().slice(0, 60);
    const motivo = await linkNoDisponible(slug, req.user.tenantId);
    return { disponible: !motivo, motivo };
  });

  /**
   * Cambiar el link del local (/p/<link> y /equipo/<link>). El link anterior queda guardado y
   * redirige al nuevo: los links que ya se compartieron siguen funcionando.
   */
  app.put('/tenant/link', { onRequest: [app.authenticate], preHandler: [requireRole('OWNER')], config: { rateLimit: { max: 10, timeWindow: '1 hour' } } }, async (req) => {
    const { slug } = parse(z.object({ slug: z.string().trim().toLowerCase().max(60) }), req.body);
    const tenantId = req.user.tenantId;
    const motivo = await linkNoDisponible(slug, tenantId);
    if (motivo) throw badRequest(motivo);
    const t = await prisma.$transaction(async (tx) => {
      const actual = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId } });
      if (actual.slug === slug) return actual;
      await tx.tenantSlugAlias.deleteMany({ where: { slug, tenantId } }); // volver a un link propio anterior
      await tx.tenantSlugAlias.upsert({ where: { slug: actual.slug }, create: { slug: actual.slug, tenantId }, update: {} });
      // se guardan los últimos 10 links anteriores
      const viejos = await tx.tenantSlugAlias.findMany({ where: { tenantId }, orderBy: { createdAt: 'desc' }, skip: 10, select: { slug: true } });
      if (viejos.length) await tx.tenantSlugAlias.deleteMany({ where: { slug: { in: viejos.map((v) => v.slug) } } });
      return tx.tenant.update({ where: { id: tenantId }, data: { slug } });
    }).catch((e: { code?: string }) => {
      if (e.code === 'P2002') throw new HttpError(409, 'Ese link ya lo usa otro negocio. Prueba con otro.');
      throw e;
    });
    rt.toTenant(t.id, EVENTS.menuUpdated, {});
    return toTenantDTO(t);
  });

  /** Estado de la tasa BCV automática (todo el personal la puede ver). */
  app.get('/rates/bcv', { onRequest: [app.authenticate] }, async (req) => {
    const t = await prisma.tenant.findUniqueOrThrow({ where: { id: req.user.tenantId } });
    return { ...(await estadoTasa()), mode: t.rateMode, tenantRateBsCents: t.rateBsCents, tenantRateUpdatedAt: t.rateUpdatedAt };
  });

  /** Corregir la tasa a mano: SOLO el propietario. Pasa a modo manual hasta que vuelva al BCV. */
  app.put(
    '/tenant/rate',
    { onRequest: [app.authenticate], preHandler: [requireRole('OWNER')] },
    async (req) => {
      const { rateBsCents } = parse(z.object({ rateBsCents: z.number().int().min(1).max(1_000_000_00) }), req.body);
      const t = await prisma.tenant.update({
        where: { id: req.user.tenantId },
        data: { rateBsCents, rateUpdatedAt: new Date(), rateMode: 'MANUAL' },
      });
      rt.toTenant(t.id, EVENTS.menuUpdated, {});
      return toTenantDTO(t);
    },
  );

  /** Volver a la tasa automática del BCV (solo el propietario). */
  app.post('/tenant/rate/auto', { onRequest: [app.authenticate], preHandler: [requireRole('OWNER')] }, async (req) => {
    await prisma.tenant.update({ where: { id: req.user.tenantId }, data: { rateMode: 'BCV' } });
    await aplicarATenants(rt, req.user.tenantId);
    return toTenantDTO(await prisma.tenant.findUniqueOrThrow({ where: { id: req.user.tenantId } }));
  });

  // ---------- Personal ----------
  app.get('/users', admin, async (req) => {
    const users = await prisma.user.findMany({ where: { tenantId: req.user.tenantId }, orderBy: { createdAt: 'asc' } });
    return users.map((u) => toUserDTO(u));
  });

  app.post('/users', admin, async (req, reply) => {
    const body = parse(userSchema, req.body);
    const tenantId = req.user.tenantId;
    if (body.role === 'MANAGER' && req.user.role !== 'OWNER') throw forbidden('Solo el propietario puede agregar encargados');
    const email = body.email || null;
    if (!body.username && !email) throw badRequest('Ponle un usuario y un PIN para que entre por el link del equipo');
    if (body.username && !body.pin) throw badRequest('Ponle un PIN de 4 a 6 números');
    if (body.pin && !body.username) throw badRequest('Ponle un usuario para entrar con el PIN');
    if (email && body.password) { const mala = problemaClave(body.password, { email }); if (mala) throw badRequest(mala); }
    if (email && !body.password) throw badRequest('Si le pones correo, ponle también una contraseña (o deja el correo vacío y que entre con su PIN)');
    if (email && (await prisma.user.findUnique({ where: { email } }))) throw new HttpError(409, 'Ya existe una cuenta con ese correo');
    if (body.username && (await prisma.user.findUnique({ where: { tenantId_username: { tenantId, username: body.username } } }))) {
      throw new HttpError(409, `Ya hay alguien con el usuario "${body.username}" en tu local. Escoge otro.`);
    }
    const u = await prisma.user.create({
      data: {
        tenantId, name: body.name, role: body.role, username: body.username ?? null, email,
        pinHash: body.pin ? await bcrypt.hash(body.pin, BCRYPT_COST) : null,
        // sin correo nadie puede usar la contraseña: se guarda una al azar
        passwordHash: await bcrypt.hash(email && body.password ? body.password : randomBytes(24).toString('hex'), BCRYPT_COST),
      },
    });
    reply.status(201);
    return toUserDTO(u);
  });

  app.patch<{ Params: { id: string } }>('/users/:id', admin, async (req) => {
    const body = parse(z.object({
      active: z.boolean().optional(), role: roleSchema.optional(), name: z.string().trim().min(2).max(80).optional(),
      username: usernameSchema.optional(), pin: pinSchema.optional(),
    }), req.body);
    const u = await prisma.user.findFirst({ where: { id: req.params.id, tenantId: req.user.tenantId } });
    if (!u) throw notFound('Usuario');
    if (u.role === 'OWNER') throw forbidden('No se puede modificar al dueño desde aquí');
    if ((u.role === 'MANAGER' || body.role === 'MANAGER') && req.user.role !== 'OWNER') throw forbidden('Solo el propietario puede cambiar a un encargado');
    if (body.username && body.username !== u.username
      && (await prisma.user.findUnique({ where: { tenantId_username: { tenantId: u.tenantId, username: body.username } } }))) {
      throw new HttpError(409, `Ya hay alguien con el usuario "${body.username}" en tu local. Escoge otro.`);
    }
    // desactivar, cambiar el rol o el PIN corta sus sesiones abiertas al instante
    const cortar = body.active === false || (body.role !== undefined && body.role !== u.role) || body.pin !== undefined;
    const { pin, ...resto } = body;
    const upd = await prisma.user.update({
      where: { id: u.id },
      data: {
        ...resto,
        // un PIN nuevo también lo desbloquea
        ...(pin ? { pinHash: await bcrypt.hash(pin, BCRYPT_COST), pinFails: 0, pinLockedUntil: null } : {}),
        ...(cortar ? { tokenVersion: { increment: 1 } } : {}),
      },
    });
    return toUserDTO(upd);
  });

  // ---------- Fotos ----------
  /** Sube una imagen (logo o foto de producto) y devuelve su URL pública. */
  app.post('/uploads', admin, async (req) => {
    const file = await req.file();
    if (!file) throw badRequest('No se recibió ninguna imagen');
    const body = await file.toBuffer().catch(() => {
      throw badRequest('La imagen pesa más de 5 MB');
    });
    // se mira el contenido real del archivo, no la extensión ni lo que dice el navegador
    const img = sniffImage(body);
    if (!img) throw badRequest('Solo se permiten imágenes JPG, PNG o WEBP');
    const key = `${req.user.tenantId}/${randomBytes(12).toString('hex')}.${img.ext}`;
    return { url: await storage.put(key, body, img.type) };
  });
}
