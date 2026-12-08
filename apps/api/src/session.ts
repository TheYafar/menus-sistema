/**
 * Sesión del personal.
 *
 *  - La sesión viaja en una COOKIE httpOnly (el JavaScript de la página no la puede leer, así
 *    que un script malicioso no puede robarla), Secure (solo por HTTPS) y SameSite=Strict
 *    (otros sitios no pueden enviarla). En producción usa el prefijo __Host- (solo este dominio).
 *  - En CADA petición se revisa en la base de datos que el usuario siga activo y que su
 *    sesión no haya sido cerrada: desactivar a alguien o cambiarle el rol corta su acceso al
 *    instante (no hay que esperar a que venza el token).
 *  - El rol que se usa es el de la base de datos, no el guardado en el token.
 *  - Anti-CSRF: si la petición viene con la cookie y cambia algo (POST, PUT, PATCH, DELETE),
 *    el navegador debe indicar que viene de este mismo sitio (cabecera Origin o Referer).
 *  - También se acepta "Authorization: Bearer" para clientes que no son el navegador
 *    (apps, integraciones, pruebas). Esa cabecera los navegadores no la envían solos, así
 *    que no hay riesgo de CSRF por ese camino.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { prisma } from './db.js';
import { env } from './env.js';

/** ¿Este correo es de un administrador de KiosFood? */
export const esAdminPlataforma = (email: string | null | undefined) => !!email && env.platformAdmins.includes(email.toLowerCase());
import { HttpError, type AuthUser } from './http.js';

export const SESSION_COOKIE = env.isProd ? '__Host-kf_session' : 'kf_session';
export const SESSION_DAYS = 7;

export function setSessionCookie(reply: FastifyReply, token: string) {
  reply.setCookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: env.isProd,
    sameSite: 'strict',
    path: '/',
    maxAge: SESSION_DAYS * 86400,
  });
}

export function clearSessionCookie(reply: FastifyReply) {
  reply.clearCookie(SESSION_COOKIE, { httpOnly: true, secure: env.isProd, sameSite: 'strict', path: '/' });
}

export function signSession(app: FastifyInstance, u: { id: string; tenantId: string; role: AuthUser['role']; name: string; tokenVersion: number }) {
  return app.jwt.sign({ sub: u.id, tenantId: u.tenantId, role: u.role, name: u.name, tv: u.tokenVersion }, { expiresIn: `${SESSION_DAYS}d` });
}

function bearer(req: FastifyRequest): string | null {
  const h = req.headers.authorization;
  return h && h.startsWith('Bearer ') ? h.slice(7).trim() : null;
}

/**
 * Llave para los límites de solicitudes: el usuario (si trae una sesión válida) o la IP.
 * En un restaurante todos los teléfonos y tablets salen a internet con la MISMA IP (el WiFi del
 * local): contar por IP dejaría a todo el local bloqueado por culpa de los clientes viendo el menú.
 */
export function llaveLimite(app: FastifyInstance, req: FastifyRequest): string {
  const token = bearer(req) ?? req.cookies?.[SESSION_COOKIE];
  if (token) {
    try { return `u:${app.jwt.verify<AuthUser>(token).sub}`; } catch { /* token inválido: cuenta por IP */ }
  }
  return `ip:${req.ip}`;
}

/** Verifica el token y que el usuario siga activo con esa versión de sesión. Devuelve el usuario actual. */
export async function userFromToken(app: FastifyInstance, token: string): Promise<AuthUser | null> {
  let p: AuthUser;
  try {
    p = app.jwt.verify<AuthUser>(token);
  } catch {
    return null;
  }
  const u = await prisma.user.findFirst({
    where: { id: p.sub, tenantId: p.tenantId, active: true },
    select: { id: true, tenantId: true, role: true, name: true, tokenVersion: true, email: true, tenant: { select: { suspended: true } } },
  });
  if (!u || u.tokenVersion !== (p.tv ?? 0)) return null;
  // negocio suspendido por la plataforma: nadie entra (salvo los administradores de KiosFood)
  if (u.tenant.suspended && !esAdminPlataforma(u.email)) return null;
  return { sub: u.id, tenantId: u.tenantId, role: u.role, name: u.name, tv: u.tokenVersion };
}

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/** ¿La petición viene de una página de este mismo sitio? */
function sameOrigin(req: FastifyRequest): boolean {
  const src = (req.headers.origin as string | undefined) ?? (req.headers.referer as string | undefined);
  if (!src) return false;
  try {
    const host = new URL(src).host;
    // req.host: el dominio pedido (detrás de Caddy, con TRUST_PROXY, respeta X-Forwarded-Host)
    if (host === req.host || host === req.headers.host) return true;
    // orígenes configurados (ej. la web servida desde otro dominio)
    return env.corsOrigins.some((o) => new URL(o).host === host);
  } catch {
    return false;
  }
}

export function registerAuth(app: FastifyInstance) {
  app.decorate('authenticate', async (req: FastifyRequest) => {
    const header = bearer(req);
    const token = header ?? req.cookies?.[SESSION_COOKIE] ?? null;
    if (!token) throw new HttpError(401, 'Debes iniciar sesión');
    if (!header && !SAFE.has(req.method) && !sameOrigin(req)) {
      throw new HttpError(403, 'Solicitud bloqueada: no viene de esta página');
    }
    const user = await userFromToken(app, token);
    if (!user) throw new HttpError(401, 'Tu sesión terminó. Vuelve a iniciar sesión.');
    req.user = user;
  });
}
