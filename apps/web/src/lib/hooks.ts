import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { setRed } from './api';

/** Carga datos y permite recargarlos (al llegar un evento en tiempo real, por ejemplo). */
export function useData<T>(loader: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const loaderRef = useRef(loader);
  loaderRef.current = loader;

  // si llegan varias recargas seguidas, solo cuenta la respuesta de la última
  // (una respuesta vieja que llegue tarde no pisa datos más nuevos)
  const turno = useRef(0);
  const reload = useCallback(async () => {
    const mio = ++turno.current;
    try {
      const d = await loaderRef.current();
      if (mio !== turno.current) return;
      setData(d);
      setError(null);
    } catch (e) {
      if (mio !== turno.current) return;
      setError((e as Error).message);
    } finally {
      if (mio === turno.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    setLoading(true);
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { data, setData, error, loading, reload };
}

/**
 * Conexión en tiempo real. `auth` puede ser { staff: true } (personal: usa la cookie de sesión)
 * o { qrToken } (cliente en una mesa).
 * Llama a `onEvent(nombre, datos)` por cada evento y devuelve si está conectado.
 */
export function useRealtime(auth: { staff?: boolean; qrToken?: string } | null, onEvent: (event: string, payload: any) => void) {
  const [connected, setConnected] = useState(false);
  const handler = useRef(onEvent);
  handler.current = onEvent;
  const key = auth ? `${auth.staff ? 'staff' : ''}|${auth.qrToken ?? ''}` : '';

  useEffect(() => {
    if (!auth || (!auth.staff && !auth.qrToken)) return;
    const socket: Socket = io({ path: '/socket.io', auth: auth.qrToken ? { qrToken: auth.qrToken } : {}, withCredentials: true, transports: ['websocket', 'polling'] });
    // si el tiempo real se corta unos segundos, se avisa en pantalla que no hay conexión
    let aviso: ReturnType<typeof setTimeout> | undefined;
    socket.on('connect', () => { clearTimeout(aviso); setConnected(true); setRed({ sinRed: false }); });
    socket.on('disconnect', (motivo) => {
      setConnected(false);
      if (motivo !== 'io client disconnect') aviso = setTimeout(() => setRed({ sinRed: true }), 4000);
    });
    // al reconectar después de un corte, recargar todo
    socket.io.on('reconnect', () => handler.current('reconnect', null));
    socket.onAny((event, payload) => handler.current(event, payload));
    return () => { clearTimeout(aviso); socket.disconnect(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return connected;
}

/** Fuerza un re-render cada `ms` (para relojes y temporizadores). */
export function useTick(ms = 1000) {
  const [, set] = useState(0);
  useEffect(() => {
    const id = setInterval(() => set((n) => n + 1), ms);
    return () => clearInterval(id);
  }, [ms]);
}

/** Mensajes cortos tipo "toast". */
export function useToast() {
  const [toast, setToast] = useState<{ msg: string; kind: 'ok' | 'err' | 'info' } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const show = useCallback((msg: string, kind: 'ok' | 'err' | 'info' = 'info') => {
    setToast({ msg, kind });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), 3200);
  }, []);
  return { toast, show };
}

/** Sonido corto para avisar pedidos y llamados nuevos (sin archivos externos). */
export function beep(times = 2) {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    for (let i = 0; i < times; i++) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = 880;
      o.connect(g); g.connect(ctx.destination);
      const t = ctx.currentTime + i * 0.25;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      o.start(t); o.stop(t + 0.2);
    }
  } catch { /* sin audio */ }
}

export function minutesSince(iso: string): number {
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
}

export function clock(iso: string): string {
  const s = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
