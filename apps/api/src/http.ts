import type { FastifyReply, FastifyRequest } from 'fastify';
import { ZodError, type ZodTypeAny, type z } from 'zod';
import type { Role } from '@mesaqr/shared';
import { OrderValidationError } from './domain/pricing.js';

export class HttpError extends Error {
  constructor(public statusCode: number, message: string) {
    super(message);
  }
}
export const notFound = (what = 'Recurso') => new HttpError(404, `${what} no encontrado`);
export const badRequest = (msg: string) => new HttpError(400, msg);
export const forbidden = (msg = 'No tienes permiso para esto') => new HttpError(403, msg);

export function parse<T extends ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  return schema.parse(data);
}

/** Datos del usuario autenticado (vienen del JWT). */
export interface AuthUser {
  sub: string;
  tenantId: string;
  role: Role;
  name: string;
  /** versión de sesión del usuario (ver session.ts) */
  tv?: number;
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: AuthUser;
    user: AuthUser;
  }
}

declare module 'fastify' {
  interface FastifyInstance {
    authenticate: (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

/** preHandler que exige un rol (además de estar autenticado). */
export function requireRole(...roles: Role[]) {
  return async (req: FastifyRequest) => {
    if (!roles.includes(req.user.role)) throw forbidden();
  };
}

/** Roles que pueden administrar el menú, mesas y configuración. */
export const ADMIN_ROLES: Role[] = ['OWNER', 'MANAGER'];

export function errorHandler(err: unknown, _req: FastifyRequest, reply: FastifyReply) {
  if (err instanceof ZodError) {
    const first = err.issues[0];
    return reply.status(400).send({ error: first ? `${first.path.join('.') || 'datos'}: ${first.message}` : 'Datos inválidos' });
  }
  if (err instanceof OrderValidationError) return reply.status(400).send({ error: err.message });
  if (err instanceof HttpError) return reply.status(err.statusCode).send({ error: err.message });
  const e = err as { statusCode?: number; message?: string; code?: string };
  if (e.code === 'P2002') return reply.status(409).send({ error: 'Ya existe un registro con esos datos' });
  // base de datos saturada (sin conexiones libres, transacción que esperó demasiado, choque entre
  // transacciones): no se guardó nada, así que la app lo reintenta sola con la misma llave
  if (e.code === 'P2024' || e.code === 'P2028' || e.code === 'P2034') {
    reply.log.warn({ code: e.code }, 'base de datos ocupada');
    return reply.status(503).header('retry-after', '2').send({ error: 'Hay mucha gente pidiendo en este momento. Reintentando…' });
  }
  if (e.statusCode && e.statusCode < 500) return reply.status(e.statusCode).send({ error: e.message });
  reply.log.error(err);
  return reply.status(500).send({ error: 'Error interno del servidor' });
}
