/**
 * Notificaciones push (Web Push): avisan al personal aunque el teléfono esté bloqueado o la
 * página cerrada.
 *
 * - Las claves VAPID (con las que el servidor firma las notificaciones) se toman de las
 *   variables VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY; si no están, se crean solas la primera vez
 *   y se guardan en la base de datos, así no cambian al reiniciar.
 * - Cada equipo que activa los avisos guarda su "suscripción" (dirección del servicio de
 *   notificaciones del navegador). Se envía solo a los equipos del MISMO negocio, de usuarios
 *   activos y que no son de cocina.
 * - Si el servicio responde que la suscripción ya no existe (404/410), se borra.
 * - Nunca hace fallar la petición que la dispara: si algo sale mal, solo se registra.
 */
import webpush from 'web-push';
import { fmtUsd, type OrderDTO, type Role, type ServiceCallDTO } from '@mesaqr/shared';
import type { Prisma } from '@prisma/client';
import { prisma } from '../db.js';

interface Claves { publicKey: string; privateKey: string }
let claves: Promise<Claves> | null = null;

/** Claves VAPID (de las variables de entorno o creadas y guardadas la primera vez). */
export function clavesVapid(): Promise<Claves> {
  if (!claves) {
    claves = (async () => {
      const pub = process.env.VAPID_PUBLIC_KEY; const priv = process.env.VAPID_PRIVATE_KEY;
      if (pub && priv) return { publicKey: pub, privateKey: priv };
      const guardada = await prisma.appSetting.findUnique({ where: { key: 'vapid' } });
      if (guardada) return JSON.parse(guardada.value) as Claves;
      const nuevas = webpush.generateVAPIDKeys();
      // si dos procesos arrancan a la vez, gana el primero que guarda
      await prisma.appSetting.upsert({ where: { key: 'vapid' }, create: { key: 'vapid', value: JSON.stringify(nuevas) }, update: {} });
      const final = await prisma.appSetting.findUniqueOrThrow({ where: { key: 'vapid' } });
      return JSON.parse(final.value) as Claves;
    })().catch((e) => { claves = null; throw e; });
  }
  return claves;
}

export interface Aviso {
  title: string;
  body: string;
  /** misma etiqueta = reemplaza a la notificación anterior (y permite cerrarla) */
  tag: string;
  url: string;
  kind?: 'WAITER' | 'BILL' | 'READY' | 'PEDIDO';
  /** si es true, el teléfono cierra la notificación con esa etiqueta en vez de mostrar una */
  cerrar?: boolean;
}

type Enviar = (sub: { endpoint: string; keys: { p256dh: string; auth: string } }, datos: string, opciones: webpush.RequestOptions) => Promise<unknown>;
let enviar: Enviar = (sub, datos, opciones) => webpush.sendNotification(sub, datos, opciones);
/** Para las pruebas: reemplaza el envío real. */
export function usarEnviador(f: Enviar) { enviar = f; }

const SUJETO = process.env.VAPID_SUBJECT || `mailto:soporte@${(process.env.PUBLIC_WEB_URL ?? 'http://localhost').replace(/^https?:\/\//, '').replace(/[:/].*$/, '') || 'localhost'}`;

/**
 * Envía un aviso a los equipos del personal de un negocio (menos cocina).
 * Por defecto, solo a los equipos con los avisos del servicio encendidos; `filtro` lo cambia
 * (p. ej. los avisos de cada pedido nuevo van a los equipos que pidieron ESOS).
 */
export async function avisarAlPersonal(tenantId: string, aviso: Aviso, soloUsuario?: string, soloRoles?: Role[], filtro: Prisma.PushSubscriptionWhereInput = { llamados: true }) {
  try {
    const subs = await prisma.pushSubscription.findMany({
      where: { tenantId, ...filtro, ...(soloUsuario ? { userId: soloUsuario } : {}), user: { active: true, role: soloRoles ? { in: soloRoles } : { not: 'KITCHEN' } } },
      select: { id: true, endpoint: true, p256dh: true, auth: true },
    });
    if (!subs.length) return { enviados: 0 };
    const { publicKey, privateKey } = await clavesVapid();
    const opciones: webpush.RequestOptions = {
      vapidDetails: { subject: SUJETO, publicKey, privateKey },
      TTL: aviso.cerrar ? 60 : 300, // un llamado de hace más de 5 minutos ya no sirve
      urgency: 'high',
      topic: aviso.tag.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32),
    };
    const datos = JSON.stringify(aviso);
    let enviados = 0;
    await Promise.all(subs.map(async (s) => {
      try {
        await enviar({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, datos, opciones);
        enviados++;
        await prisma.pushSubscription.update({ where: { id: s.id }, data: { lastOkAt: new Date() } }).catch(() => {});
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await prisma.pushSubscription.delete({ where: { id: s.id } }).catch(() => {});
        else console.warn(`[push] no se pudo enviar (${code ?? (e as Error).message})`);
      }
    }));
    return { enviados };
  } catch (e) {
    console.warn('[push] error:', (e as Error).message);
    return { enviados: 0 };
  }
}

const que = (c: ServiceCallDTO) => (c.kind === 'BILL' ? 'Pide la cuenta' : 'Llama al mesonero');

/** Una mesa llamó o pidió la cuenta. */
export function avisarLlamado(tenantId: string, c: ServiceCallDTO) {
  return avisarAlPersonal(tenantId, {
    title: `${c.tableName}${c.tableZone ? ` · ${c.tableZone}` : ''}`,
    body: c.message ? `${que(c)}: “${c.message}”` : que(c),
    tag: `llamado-${c.id}`,
    url: `/panel/sala?mesa=${c.tableId}`,
    kind: c.kind,
  });
}

/** Ya lo atendieron: se quita la notificación de los demás teléfonos. */
export function cerrarLlamado(tenantId: string, c: ServiceCallDTO) {
  return avisarAlPersonal(tenantId, { title: `${c.tableName} ✓`, body: 'Ya la están atendiendo', tag: `llamado-${c.id}`, url: '/panel/sala', cerrar: true });
}

/** A quién le toca llevar un pedido listo: mesonero (mesa), repartidor (delivery) o caja (retiro). */
function quienLleva(o: OrderDTO): { roles: Role[]; usuario?: string; url: string } {
  if (o.type === 'DELIVERY') return { roles: ['DRIVER'], usuario: o.externo?.driverId ?? undefined, url: '/panel/entregas' };
  if (o.type === 'RETIRO') return { roles: ['OWNER', 'MANAGER', 'CASHIER'], url: '/panel/delivery' };
  return { roles: ['WAITER'], url: '/panel/sala' };
}
const resumen = (o: OrderDTO) => o.items.slice(0, 3).map((i) => `${i.qty} ${i.name}`).join(', ') + (o.items.length > 3 ? '…' : '');

/** La cocina terminó un pedido: el mesonero lo lleva a la mesa (o el repartidor sale, o caja lo entrega). */
export function avisarPedidoListo(tenantId: string, o: OrderDTO) {
  const q = quienLleva(o);
  const titulo = o.type === 'DELIVERY' ? `Listo para salir · ${o.externo?.customerName ?? 'Delivery'}`
    : o.type === 'RETIRO' ? `Listo para entregar · ${o.externo?.customerName ?? 'Retiro'}`
    : `Listo para llevar · ${o.tableName ?? 'Para llevar'}`;
  return avisarAlPersonal(tenantId, {
    title: titulo,
    body: `Pedido #${o.number}: ${resumen(o)}`,
    tag: `listo-${o.id}`,
    url: q.url,
    kind: 'READY',
  }, q.usuario, q.roles);
}

/** Ya lo entregaron (o salió): se quita el aviso de los teléfonos. */
export function cerrarPedidoListo(tenantId: string, o: OrderDTO) {
  const q = quienLleva(o);
  return avisarAlPersonal(tenantId, { title: `Pedido #${o.number} ✓`, body: 'Entregado', tag: `listo-${o.id}`, url: q.url, cerrar: true }, undefined, q.roles);
}

/** Entró un pedido para llevar por el link (o por WhatsApp): caja y encargados se enteran. */
export function avisarPedidoExterno(tenantId: string, o: OrderDTO) {
  const tipo = o.type === 'DELIVERY' ? 'Delivery' : 'Para retirar';
  return avisarAlPersonal(tenantId, {
    title: `Nuevo pedido · ${tipo}`,
    body: `#${o.number} ${o.externo?.customerName ?? ''}${o.externo?.zoneName ? ` (${o.externo.zoneName})` : ''}: ${resumen(o)}`,
    tag: `externo-${o.id}`,
    url: '/panel/delivery',
    // quien tiene "cada pedido nuevo" ya recibe el suyo (más completo): no le suena dos veces
  }, undefined, ['OWNER', 'MANAGER', 'CASHIER'], { llamados: true, pedidos: false });
}

/** "2× Hamburguesa doble, 1× Papelón y 3 más" */
function loQuePidieron(o: OrderDTO) {
  const MAX = 4;
  const lista = o.items.slice(0, MAX).map((i) => `${i.qty}× ${i.name}`).join(', ');
  const resto = o.items.length - MAX;
  return resto > 0 ? `${lista} y ${resto} más` : lista;
}

/**
 * Entró un pedido (de una mesa, del mesonero, del link o de WhatsApp): aviso para el dueño que
 * lo activó en su teléfono, con lo que pidieron y el total. No se le avisa de los que toma él.
 */
export function avisarPedidoNuevo(tenantId: string, o: OrderDTO, creadoPor?: string) {
  const cliente = o.externo?.customerName ? ` · ${o.externo.customerName}` : '';
  const donde = o.type === 'DELIVERY' ? `Delivery${cliente}` : o.type === 'RETIRO' ? `Para retirar${cliente}` : (o.tableName ?? 'Mesa');
  const quien = o.source === 'WAITER' && o.createdByName ? ` (lo tomó ${o.createdByName})` : '';
  return avisarAlPersonal(tenantId, {
    title: `🔔 Nuevo pedido · ${donde}`,
    body: `#${o.number}: ${loQuePidieron(o)} · ${fmtUsd(o.totalCents)}${quien}${o.note ? `\nNota: ${o.note}` : ''}`,
    tag: `pedido-${o.id}`,
    url: o.type === 'MESA' ? '/panel/cocina' : '/panel/delivery',
    kind: 'PEDIDO',
  }, undefined, ['OWNER'], { pedidos: true, ...(creadoPor ? { userId: { not: creadoPor } } : {}) });
}

/** Le asignaron una entrega al repartidor. */
export function avisarEntregaAsignada(tenantId: string, o: OrderDTO, driverId: string) {
  return avisarAlPersonal(tenantId, {
    title: `Nueva entrega · ${o.externo?.customerName ?? ''}`,
    body: `#${o.number}${o.externo?.zoneName ? ` · ${o.externo.zoneName}` : ''}${o.externo?.address ? ` · ${o.externo.address}` : ''}`,
    tag: `entrega-${o.id}`,
    url: '/panel/entregas',
  }, driverId, ['DRIVER']);
}
