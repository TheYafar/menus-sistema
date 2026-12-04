/**
 * Reintentos seguros con mala conexión.
 *
 * Cuando se cae el internet a mitad de una acción (marcar un pedido listo, cobrar, pedir desde
 * la mesa…), el teléfono no sabe si llegó. La web reintenta sola con la misma cabecera
 * `Idempotency-Key`: si el servidor ya la había hecho, devuelve la misma respuesta en vez de
 * hacerla dos veces (no se duplica el pedido ni el cobro).
 *
 * Se guarda en memoria 10 minutos (alcanza para cortes cortos; KiosFood corre en un solo proceso).
 */
import { createHash } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { HttpError } from './http.js';

const VIDA_MS = 10 * 60_000;
const MAX = 20_000;

interface Hecha { status: number; tipo?: string; body: string | Buffer }
interface Entrada { exp: number; hecha?: Hecha; espera?: Promise<void>; listo?: () => void }

export function registrarIdempotencia(app: FastifyInstance) {
  const vistas = new Map<string, Entrada>();
  const deEsta = new WeakMap<FastifyRequest, string>();

  const limpieza = setInterval(() => {
    const ahora = Date.now();
    for (const [k, e] of vistas) if (e.exp < ahora && e.hecha) vistas.delete(k);
  }, 60_000);
  limpieza.unref();
  app.addHook('onClose', async () => clearInterval(limpieza));

  app.addHook('onRequest', async (req, reply) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return;
    const clave = req.headers['idempotency-key'];
    if (typeof clave !== 'string' || !/^[A-Za-z0-9_-]{16,64}$/.test(clave)) return;
    // el inicio de sesión no se repite desde la memoria (la cookie se pone en cada respuesta)
    if (req.url.startsWith('/api/auth/')) return;
    // la clave vale solo para la misma sesión (o el mismo teléfono en la mesa) y la misma acción
    const quien = createHash('sha256').update(`${req.headers.cookie ?? ''}|${req.headers.authorization ?? ''}`).digest('base64url').slice(0, 22);
    const id = `${clave}|${quien}|${req.method}|${req.url}`;

    let e = vistas.get(id);
    // el primer intento sigue en curso (llegó tarde): se espera a que termine
    // (aunque el teléfono haya perdido la conexión, el servidor la termina y guarda la respuesta)
    if (e?.espera && !e.hecha) {
      await Promise.race([e.espera, new Promise((r) => setTimeout(r, 30_000))]);
      e = vistas.get(id);
      if (e && !e.hecha) throw new HttpError(409, 'Todavía se está procesando, intenta en un momento');
    }
    if (e?.hecha) {
      reply.code(e.hecha.status).header('idempotent-replay', 'true');
      if (e.hecha.tipo) reply.header('content-type', e.hecha.tipo);
      return reply.send(e.hecha.body);
    }

    let listo!: () => void;
    const espera = new Promise<void>((r) => { listo = r; });
    if (vistas.size >= MAX) vistas.delete(vistas.keys().next().value!);
    vistas.set(id, { exp: Date.now() + VIDA_MS, espera, listo });
    deEsta.set(req, id);
  });

  app.addHook('onSend', async (req, reply, payload) => {
    const id = deEsta.get(req);
    if (!id) return payload;
    deEsta.delete(req);
    const e = vistas.get(id);
    const s = reply.statusCode;
    // se recuerda lo que no cambia al repetir: éxitos y errores de datos.
    // No: errores del servidor ni "espera un momento" (429), que sí deben poder reintentarse.
    if (s < 500 && s !== 429 && s !== 408 && (payload == null || typeof payload === 'string' || Buffer.isBuffer(payload))) {
      vistas.set(id, { exp: Date.now() + VIDA_MS, hecha: { status: s, tipo: reply.getHeader('content-type') as string | undefined, body: payload ?? '' } });
    } else {
      vistas.delete(id);
    }
    e?.listo?.();
    return payload;
  });
}
