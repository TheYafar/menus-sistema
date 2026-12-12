import type { FastifyInstance, FastifyRequest } from 'fastify';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import type { AuthResponse } from '@mesaqr/shared';
import { prisma } from '../db.js';
import { HttpError, parse, type AuthUser } from '../http.js';
import { PIN_BLOQUEO_CORTO, PIN_BLOQUEO_TOTAL, toTenantDTO, toUserDTO } from '../mappers.js';
import { localPorLink } from '../services/locales.js';
import { LINKS_RESERVADOS, USUARIO_RE, problemaClave } from '@mesaqr/shared';
import { createHash, randomBytes } from 'node:crypto';
import { correoActivo, enviarCorreo, plantilla } from '../services/correo.js';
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

const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');

async function bienvenida(email: string, nombre: string, negocio: string) {
  const base = env.publicWebUrl.replace(/\/$/, '');
  const c = plantilla({
    titulo: `¡Bienvenido a KiosFood, ${nombre.split(' ')[0]}!`,
    parrafos: [
      `Ya creaste ${negocio}. Para empezar: carga tu menú, crea tus mesas e imprime los QR, y agrega a tu equipo con su usuario y PIN.`,
      `Entra cuando quieras en ${base}/login con este correo.`,
    ],
    boton: { texto: 'Ir a mi panel', url: `${base}/panel` },
  });
  await enviarCorreo({ to: email, subject: `Bienvenido a KiosFood · ${negocio}`, ...c });
}

async function uniqueSlug(base: string): Promise<string> {
  const raiz = base.length < 3 || LINKS_RESERVADOS.has(base) ? `${base}-local`.replace(/^-/, '') : base;
  let slug = raiz;
  // tampoco puede ser el link anterior de otro local (esos links siguen funcionando)
  for (let i = 2; (await prisma.tenant.findUnique({ where: { slug } })) || (await prisma.tenantSlugAlias.findUnique({ where: { slug } })); i++) slug = `${raiz}-${i}`;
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
    const mala = problemaClave(body.password, { email: body.email, negocio: body.businessName });
    if (mala) throw new HttpError(400, mala);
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
    if (correoActivo()) void bienvenida(user.email!, user.name, tenant.name).catch((e) => req.log.warn({ err: e }, 'no se pudo mandar la bienvenida'));
    reply.status(201);
    return {
      token,
      user: toUserDTO(user, esAdminPlataforma(user.email)),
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
      user: toUserDTO(user, esAdminPlataforma(user.email)),
      tenant: toTenantDTO(user.tenant),
    };
  });

  /**
   * Link del equipo del local (/equipo/:link): datos para la pantalla de entrada con PIN.
   * Solo el nombre, el logo y el color (no muestra a nadie del personal).
   */
  app.get<{ Params: { slug: string } }>('/auth/equipo/:slug', async (req) => {
    const l = await localPorLink(req.params.slug);
    if (!l) throw new HttpError(404, 'No encontramos ese local. Revisa el link que te pasaron.');
    const t = await prisma.tenant.findUniqueOrThrow({ where: { id: l.id }, select: { name: true, slug: true, logoUrl: true, primaryColor: true, suspended: true } });
    return { name: t.name, slug: t.slug, logoUrl: t.logoUrl, primaryColor: t.primaryColor, suspended: t.suspended };
  });

  /**
   * Entrada del equipo: link del local + usuario + PIN (sin correo).
   * Contra adivinar el PIN: 5 fallos seguidos lo bloquean 15 minutos y 10 fallos lo bloquean hasta
   * que el dueño o el encargado le pongan uno nuevo. Además, un límite por IP y usuario.
   */
  const dummyHash = bcrypt.hashSync('no-existe', 10);
  app.post('/auth/pin', {
    config: { rateLimit: { max: 10, timeWindow: '5 minutes', hook: 'preValidation', keyGenerator: (req: FastifyRequest) => {
      const b = (req.body ?? {}) as { slug?: unknown; username?: unknown };
      return `pin|${req.ip}|${String(b.slug ?? '').toLowerCase().slice(0, 60)}|${String(b.username ?? '').trim().toLowerCase().slice(0, 30)}`;
    } } },
  }, async (req, reply): Promise<AuthResponse> => {
    const body = parse(z.object({
      slug: z.string().trim().toLowerCase().min(1).max(60),
      username: z.string().trim().toLowerCase().max(30),
      pin: z.string().trim().max(12),
    }), req.body);
    const incorrecto = () => new HttpError(401, 'Usuario o PIN incorrecto');
    const l = await localPorLink(body.slug);
    const user = l && USUARIO_RE.test(body.username)
      ? await prisma.user.findUnique({ where: { tenantId_username: { tenantId: l.id, username: body.username } }, include: { tenant: true } })
      : null;
    if (!user || !user.active || !user.pinHash) {
      await bcrypt.compare(body.pin, dummyHash); // mismo tiempo de respuesta exista o no el usuario
      throw incorrecto();
    }
    if (user.pinFails >= PIN_BLOQUEO_TOTAL) {
      throw new HttpError(423, 'Tu PIN quedó bloqueado por muchos intentos. Pídele al dueño o al encargado que te ponga uno nuevo.');
    }
    if (user.pinLockedUntil && user.pinLockedUntil > new Date()) {
      const min = Math.ceil((user.pinLockedUntil.getTime() - Date.now()) / 60_000);
      throw new HttpError(429, `Demasiados intentos. Espera ${min} minuto${min === 1 ? '' : 's'} o pídele al encargado que te ponga otro PIN.`);
    }
    if (!(await bcrypt.compare(body.pin, user.pinHash))) {
      const u = await prisma.user.update({ where: { id: user.id }, data: { pinFails: { increment: 1 } }, select: { pinFails: true } });
      if (u.pinFails % PIN_BLOQUEO_CORTO === 0 && u.pinFails < PIN_BLOQUEO_TOTAL) {
        await prisma.user.update({ where: { id: user.id }, data: { pinLockedUntil: new Date(Date.now() + 15 * 60_000) } });
      }
      throw incorrecto();
    }
    if (user.tenant.suspended) throw new HttpError(403, 'Este negocio está suspendido. Habla con el dueño del local.');
    if (user.pinFails || user.pinLockedUntil) await prisma.user.update({ where: { id: user.id }, data: { pinFails: 0, pinLockedUntil: null } });
    const token = sign(user);
    setSessionCookie(reply, token);
    return { token, user: toUserDTO({ ...user, pinFails: 0 }), tenant: toTenantDTO(user.tenant) };
  });

  // ---------------------------------------------------------------- olvidé mi contraseña
  /**
   * Pide un link para crear una contraseña nueva. Responde siempre lo mismo (exista o no el correo),
   * para que nadie pueda averiguar qué correos tienen cuenta.
   */
  app.post('/auth/olvide', {
    config: { rateLimit: { max: 5, timeWindow: '1 hour', hook: 'preValidation', keyGenerator: (req: FastifyRequest) => `olvide|${req.ip}|${String((req.body as { email?: unknown } | undefined)?.email ?? '').trim().toLowerCase().slice(0, 120)}` } },
  }, async (req) => {
    const { email } = parse(z.object({ email: z.string().trim().toLowerCase().email('Escribe tu correo') }), req.body);
    if (!correoActivo()) throw new HttpError(501, 'La recuperación por correo no está disponible todavía. Escríbenos por WhatsApp y te ayudamos.');
    const user = await prisma.user.findUnique({ where: { email }, include: { tenant: { select: { name: true, demoExpiresAt: true } } } });
    if (user && user.active && !user.tenant.demoExpiresAt) {
      // como mucho 3 links por hora por cuenta (aunque cambien de IP)
      const recientes = await prisma.passwordReset.count({ where: { userId: user.id, createdAt: { gt: new Date(Date.now() - 3600_000) } } });
      if (recientes < 3) {
        const token = randomBytes(32).toString('base64url');
        await prisma.$transaction([
          // un link nuevo anula los anteriores
          prisma.passwordReset.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: new Date() } }),
          prisma.passwordReset.create({ data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 30 * 60_000) } }),
        ]);
        const url = `${env.publicWebUrl.replace(/\/$/, '')}/restablecer?t=${token}`;
        const c = plantilla({
          titulo: 'Crea una contraseña nueva',
          parrafos: [`Hola ${user.name.split(' ')[0]}, pediste cambiar la contraseña de tu cuenta de ${user.tenant.name} en KiosFood.`, 'Toca el botón para crear una nueva. El link sirve una sola vez y vence en 30 minutos.'],
          boton: { texto: 'Crear contraseña nueva', url },
          pie: 'Si no fuiste tú, ignora este correo: tu contraseña no cambia.',
        });
        // en segundo plano: así tarda lo mismo exista o no la cuenta
        void enviarCorreo({ to: email, subject: 'Tu link para crear una contraseña nueva', ...c })
          .catch((e) => req.log.error({ err: e }, 'no se pudo mandar el correo de recuperación'));
      }
    }
    return { ok: true };
  });

  /** ¿Sirve todavía este link? (para avisar antes de que escriba la contraseña) */
  app.get<{ Querystring: { t?: string } }>('/auth/restablecer', async (req) => {
    const r = req.query.t ? await prisma.passwordReset.findUnique({ where: { tokenHash: hashToken(String(req.query.t)) }, include: { user: { select: { email: true } } } }) : null;
    const vale = !!r && !r.usedAt && r.expiresAt > new Date();
    return { vale, email: vale ? r!.user.email : null };
  });

  /** Crear la contraseña nueva con el link del correo. Cierra todas las sesiones abiertas de esa cuenta. */
  app.post('/auth/restablecer', limit(10, '15 minutes'), async (req) => {
    const body = parse(z.object({ token: z.string().min(20).max(200), password: z.string().max(200) }), req.body);
    const r = await prisma.passwordReset.findUnique({ where: { tokenHash: hashToken(body.token) }, include: { user: { include: { tenant: { select: { name: true } } } } } });
    if (!r || r.usedAt || r.expiresAt < new Date()) throw new HttpError(400, 'Este link ya no sirve (venció o ya se usó). Pide uno nuevo.');
    const mala = problemaClave(body.password, { email: r.user.email ?? undefined, negocio: r.user.tenant.name });
    if (mala) throw new HttpError(400, mala);
    const passwordHash = await bcrypt.hash(body.password, BCRYPT_COST);
    await prisma.$transaction(async (tx) => {
      // sirve una sola vez, aunque lo usen dos veces al mismo tiempo
      const usado = await tx.passwordReset.updateMany({ where: { id: r.id, usedAt: null }, data: { usedAt: new Date() } });
      if (!usado.count) throw new HttpError(400, 'Este link ya se usó. Pide uno nuevo.');
      await tx.user.update({ where: { id: r.userId }, data: { passwordHash, tokenVersion: { increment: 1 } } });
    });
    return { ok: true, email: r.user.email };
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
    return { token, user: toUserDTO(user), tenant: toTenantDTO(t) };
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
    return { token, user: toUserDTO(user), tenant: toTenantDTO(t) };
  });

  app.get('/auth/me', { onRequest: [app.authenticate] }, async (req) => {
    const user = await prisma.user.findFirst({
      where: { id: req.user.sub, tenantId: req.user.tenantId, active: true },
      include: { tenant: true },
    });
    if (!user) throw new HttpError(401, 'Sesión inválida');
    return {
      user: toUserDTO(user, esAdminPlataforma(user.email)),
      tenant: toTenantDTO(user.tenant),
    };
  });
}
