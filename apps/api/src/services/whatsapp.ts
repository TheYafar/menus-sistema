/**
 * WhatsApp automático con la API oficial (WhatsApp Business Cloud API de Meta).
 *
 * Cada local conecta SU número de WhatsApp Business (ID del número + token de acceso). Se avisa al
 * cliente de un pedido para llevar: recibido, listo para retirar, en camino y entregado.
 *
 * Reglas de WhatsApp: un mensaje normal solo se puede mandar dentro de las 24 h después de que el
 * cliente le escribió al local (por ejemplo, cuando envía el resumen del pedido). Fuera de esa
 * ventana hace falta una plantilla aprobada por Meta: si el texto es rechazado por eso, se reintenta
 * con la plantilla del local (si la configuró).
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import type { Tenant } from '@prisma/client';
import { fmtUsd, type OrderDTO } from '@mesaqr/shared';
import { prisma } from '../db.js';
import { env } from '../env.js';
import { normalizarTelefono } from './fidelidad.js';

export type EventoWa = 'RECIBIDO' | 'LISTO' | 'EN_CAMINO' | 'ENTREGADO';
export const EVENTOS_WA: EventoWa[] = ['RECIBIDO', 'LISTO', 'EN_CAMINO', 'ENTREGADO'];

const GRAPH = `https://graph.facebook.com/${process.env.WA_GRAPH_VERSION || 'v21.0'}`;

// ---------------------------------------------------------------- token cifrado
const clave = () => createHash('sha256').update(`kiosfood-whatsapp|${env.jwtSecret}`).digest();

export function cifrar(texto: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', clave(), iv);
  const datos = Buffer.concat([c.update(texto, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), datos].map((b) => b.toString('base64url')).join('.');
}

export function descifrar(guardado: string): string | null {
  try {
    const [iv, tag, datos] = guardado.split('.').map((x) => Buffer.from(x, 'base64url'));
    const d = createDecipheriv('aes-256-gcm', clave(), iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(datos), d.final()]).toString('utf8');
  } catch {
    return null; // cambió JWT_SECRET: hay que volver a pegar el token
  }
}

// ---------------------------------------------------------------- envío
type Http = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
let http: Http = (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
/** Solo para pruebas: reemplaza la llamada a Meta. */
export function _usarHttpWhatsapp(f: Http) { http = f; }

interface Resultado { ok: boolean; via: 'TEXTO' | 'PLANTILLA'; error?: string }

/** Códigos de Meta que significan "fuera de la ventana de 24 h": hay que usar plantilla. */
const FUERA_DE_VENTANA = new Set([131047, 131026, 470]);

async function llamar(phoneNumberId: string, token: string, cuerpo: unknown) {
  const r = await http(`${GRAPH}/${encodeURIComponent(phoneNumberId)}/messages`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(cuerpo),
  });
  const j = (await r.json().catch(() => ({}))) as { error?: { code?: number; message?: string; error_data?: { details?: string } } };
  return { ok: r.ok, code: j.error?.code, error: j.error ? `${j.error.message ?? 'Error'}${j.error.error_data?.details ? ` (${j.error.error_data.details})` : ''}` : r.ok ? undefined : `HTTP ${r.status}` };
}

// los parámetros de plantilla no aceptan saltos de línea, tabs ni muchos espacios seguidos
const paramPlantilla = (s: string) => s.replace(/[\n\t]+/g, ' · ').replace(/ {4,}/g, ' ').slice(0, 900);

export async function enviarWhatsapp(t: Pick<Tenant, 'name' | 'waPhoneNumberId' | 'waTokenEnc' | 'waTemplate' | 'waTemplateLang'>, to: string, texto: string): Promise<Resultado> {
  const token = t.waTokenEnc ? descifrar(t.waTokenEnc) : null;
  if (!t.waPhoneNumberId || !token) return { ok: false, via: 'TEXTO', error: 'Falta conectar el número (ID y token)' };
  try {
    const r = await llamar(t.waPhoneNumberId, token, { messaging_product: 'whatsapp', to, type: 'text', text: { body: texto, preview_url: true } });
    if (r.ok) return { ok: true, via: 'TEXTO' };
    if (!(r.code && FUERA_DE_VENTANA.has(r.code)) || !t.waTemplate) return { ok: false, via: 'TEXTO', error: r.error };
    // fuera de la ventana de 24 h: con la plantilla aprobada ("{{1}}: {{2}}" = local y mensaje)
    const p = await llamar(t.waPhoneNumberId, token, {
      messaging_product: 'whatsapp', to, type: 'template',
      template: {
        name: t.waTemplate, language: { code: t.waTemplateLang || 'es' },
        components: [{ type: 'body', parameters: [{ type: 'text', text: paramPlantilla(t.name) }, { type: 'text', text: paramPlantilla(texto) }] }],
      },
    });
    return p.ok ? { ok: true, via: 'PLANTILLA' } : { ok: false, via: 'PLANTILLA', error: p.error };
  } catch (e) {
    return { ok: false, via: 'TEXTO', error: (e as Error).name === 'TimeoutError' ? 'Meta no respondió a tiempo' : 'No se pudo conectar con WhatsApp' };
  }
}

// ---------------------------------------------------------------- avisos de pedidos
const primerNombre = (n: string | null | undefined) => (n ?? '').trim().split(/\s+/)[0] ?? '';

export function textoAviso(evento: EventoWa, o: OrderDTO, negocio: string, link: string): string {
  const hola = primerNombre(o.externo?.customerName) ? `Hola ${primerNombre(o.externo?.customerName)}, ` : '';
  const n = `#${o.number}`;
  switch (evento) {
    case 'RECIBIDO':
      return `${hola}recibimos tu pedido ${n} en ${negocio} (${fmtUsd(o.totalCents)}). Te avisamos por aquí cómo va. Síguelo: ${link}`;
    case 'LISTO':
      return `${hola}¡tu pedido ${n} está listo! Ya puedes pasar a buscarlo en ${negocio}.`;
    case 'EN_CAMINO':
      return `${hola}¡tu pedido ${n} va en camino! 🛵${o.externo?.driverName ? ` Lo lleva ${primerNombre(o.externo.driverName)}.` : ''} Síguelo: ${link}`;
    case 'ENTREGADO':
      return `¡Gracias por pedir en ${negocio}! Esperamos que lo disfrutes. Si quieres, cuéntanos cómo te fue: ${link}`;
  }
}

/** Qué aviso corresponde a un cambio de estado (o ninguno). */
export function eventoDe(o: OrderDTO): EventoWa | null {
  if (o.type === 'MESA') return null;
  if (o.status === 'READY' && o.type === 'RETIRO') return 'LISTO';
  if (o.status === 'ON_THE_WAY') return 'EN_CAMINO';
  if (o.status === 'DELIVERED') return 'ENTREGADO';
  return null;
}

/** Manda el aviso al cliente de un pedido para llevar (si el local lo tiene activo). No lanza errores. */
export async function avisarClienteWhatsapp(tenantId: string, o: OrderDTO, evento: EventoWa, trackToken: string) {
  try {
    const t = await prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!t?.waEnabled || !t.waEventos.split(',').includes(evento)) return;
    const to = normalizarTelefono(o.externo?.customerPhone);
    if (!to) return;
    // no repetir el mismo aviso del mismo pedido (p. ej. si lo devuelven a "en camino")
    const ya = await prisma.whatsappMensaje.count({ where: { tenantId, orderId: o.id, evento, ok: true } });
    if (ya) return;
    const link = `${env.publicWebUrl.replace(/\/$/, '')}/pedido/${trackToken}`;
    const r = await enviarWhatsapp(t, to, textoAviso(evento, o, t.name, link));
    await prisma.whatsappMensaje.create({ data: { tenantId, orderId: o.id, to, evento, via: r.via, ok: r.ok, error: r.error?.slice(0, 300) ?? null } });
  } catch { /* un aviso que falla nunca frena el pedido */ }
}

/** Borra el registro de envíos de más de 30 días. */
export function limpiarWhatsapp() {
  return prisma.whatsappMensaje.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 30 * 86400_000) } } });
}
