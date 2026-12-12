/**
 * Notificaciones push en este equipo (llamados de las mesas con el teléfono bloqueado).
 *
 * En Android (Chrome) funcionan desde el navegador. En iPhone solo funcionan si el panel se
 * instaló en la pantalla de inicio (Compartir → Agregar a inicio) y se abre desde ahí.
 */
import { useCallback, useEffect, useState } from 'react';
import { api } from './api';

export type EstadoPush = 'no-soportado' | 'ios-instalar' | 'bloqueado' | 'activo' | 'inactivo';
/** Qué avisos recibe este equipo: los del servicio (llamados) y, solo el dueño, cada pedido nuevo. */
export interface OpcionesPush { llamados: boolean; pedidos: boolean }

const esIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const instalada = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
const soporta = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

async function registro() {
  return (await navigator.serviceWorker.getRegistration('/')) ?? navigator.serviceWorker.register('/sw.js', { scope: '/' });
}

/** La clave pública del servidor, en el formato que pide el navegador. */
function aBytes(b64: string) {
  const s = (b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

export async function estadoPush(): Promise<EstadoPush> {
  if (!soporta()) return esIOS() && !instalada() ? 'ios-instalar' : 'no-soportado';
  if (Notification.permission === 'denied') return 'bloqueado';
  const reg = await navigator.serviceWorker.getRegistration('/');
  const sub = await reg?.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? 'activo' : 'inactivo';
}

/** Pide permiso y activa los avisos (llamar desde un toque del usuario). */
export async function activarPush(opciones: Partial<OpcionesPush> = {}): Promise<EstadoPush> {
  if (!soporta()) return estadoPush();
  const permiso = await Notification.requestPermission();
  if (permiso !== 'granted') return permiso === 'denied' ? 'bloqueado' : 'inactivo';
  const reg = await registro();
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    const { publicKey } = await api<{ publicKey: string }>('/push/clave');
    // algunos teléfonos (sin servicios de Google, o con ahorro de datos) nunca responden
    sub = await Promise.race([
      reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: aBytes(publicKey) }),
      new Promise<never>((_, mal) => setTimeout(() => mal(new Error('el servicio de notificaciones del teléfono no respondió')), 20000)),
    ]);
  }
  await api('/push/suscribir', { body: { ...sub.toJSON(), ...opciones } });
  return 'activo';
}

async function suscripcion() {
  if (!soporta()) return null;
  const reg = await navigator.serviceWorker.getRegistration('/');
  return (await reg?.pushManager.getSubscription()) ?? null;
}

/** Qué avisos tiene este equipo según el servidor (null si no tiene ninguno). */
export async function opcionesPush(): Promise<OpcionesPush | null> {
  const sub = await suscripcion();
  if (!sub || Notification.permission !== 'granted') return null;
  return api<OpcionesPush>('/push/estado', { body: { endpoint: sub.endpoint } });
}

/** Enciende o apaga un tipo de aviso sin tocar el otro. */
export async function ajustarPush(opciones: Partial<OpcionesPush>) {
  const sub = await suscripcion();
  if (sub) await api('/push/ajustar', { body: { endpoint: sub.endpoint, ...opciones } });
}

/** Quita los avisos de este equipo (al apagar el interruptor o cerrar sesión). */
export async function desactivarPush() {
  if (!soporta()) return;
  const reg = await navigator.serviceWorker.getRegistration('/');
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await api('/push/quitar', { body: { endpoint: sub.endpoint } }).catch(() => {});
  await sub.unsubscribe().catch(() => {});
}

/** Al abrir el panel: si este equipo ya tenía avisos, se asocian al usuario que entró. */
export async function renovarPush() {
  if (!soporta() || Notification.permission !== 'granted') return;
  const reg = await navigator.serviceWorker.getRegistration('/');
  const sub = await reg?.pushManager.getSubscription();
  if (sub) await api('/push/suscribir', { body: sub.toJSON() }).catch(() => {});
}

export const probarPush = () => api<{ enviados: number }>('/push/probar', { method: 'POST' });

/** Estado de los avisos en este equipo, actualizado en todas las pantallas a la vez. */
export function usePush() {
  const [estado, setEstado] = useState<EstadoPush | null>(null);
  const [opciones, setOpciones] = useState<OpcionesPush | null>(null);
  const leer = useCallback(() => {
    void estadoPush().then(setEstado).catch(() => setEstado('no-soportado'));
    void opcionesPush().then(setOpciones).catch(() => setOpciones(null));
  }, []);
  useEffect(() => {
    leer();
    window.addEventListener('kf:push', leer);
    return () => window.removeEventListener('kf:push', leer);
  }, [leer]);
  const avisar = () => window.dispatchEvent(new Event('kf:push'));
  return {
    estado,
    opciones,
    activar: async (o: Partial<OpcionesPush> = {}) => { try { return await activarPush(o); } finally { avisar(); } },
    ajustar: async (o: Partial<OpcionesPush>) => { try { await ajustarPush(o); } finally { avisar(); } },
    desactivar: async () => { try { await desactivarPush(); } finally { avisar(); } },
  };
}

/** Qué decirle a la persona según el estado de los avisos en su equipo. */
export const TEXTO_PUSH: Record<EstadoPush, string> = {
  activo: 'También con el teléfono bloqueado',
  inactivo: 'Con el teléfono bloqueado no llegan todavía',
  bloqueado: 'Las notificaciones están bloqueadas: permítelas en los ajustes del navegador para este sitio',
  'ios-instalar': 'En iPhone: toca Compartir → "Agregar a inicio" y abre KiosFood desde ese ícono para recibirlos con el teléfono bloqueado',
  'no-soportado': 'Este navegador no permite avisos con el teléfono bloqueado (usa Chrome en Android)',
};
