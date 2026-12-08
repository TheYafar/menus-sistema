/**
 * Llamados de las mesas en el teléfono del mesonero.
 *
 * Cuando una mesa llama al mesonero o pide la cuenta:
 *  - aparece un aviso a pantalla completa con la MESA en grande, su zona y qué quiere;
 *  - suena fuerte (campana para el mesonero, tres tonos para la cuenta) y vibra, y se repite
 *    cada pocos segundos hasta que alguien lo atiende;
 *  - "Voy" lo marca como atendido: deja de sonar en TODOS los teléfonos del local.
 *  - "Ver la mesa" lo silencia solo en este teléfono y abre la mesa.
 * Mientras el panel está abierto se pide mantener la pantalla encendida, para que el aviso suene.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Role, ServiceCallDTO } from '@mesaqr/shared';
import { api } from '../lib/api';
import { activarAudio, alCambiarAudio, audioListo, mantenerPantallaEncendida, sonar, vibrar } from '../lib/alarma';
import { Ic } from '../components/icons';
import { usePanel } from './PanelContext';

const CADA_MS = 6000;      // se repite cada 6 s
const MAX_REPETIR = 30;    // ~3 minutos sonando; después queda el aviso en pantalla
const CLAVE = 'kf.llamados';
const POSPONER_MS = 60_000; // "Luego": vuelve a avisar en 1 minuto si nadie lo atendió

/** ¿Este equipo suena y muestra los llamados? Por defecto: sí para mesoneros. */
export function useRecibeLlamados(role: Role | undefined) {
  const porDefecto = role === 'WAITER';
  const [v, setV] = useState<boolean>(() => {
    try { const g = localStorage.getItem(CLAVE); return g === null ? porDefecto : g === '1'; } catch { return porDefecto; }
  });
  useEffect(() => { try { const g = localStorage.getItem(CLAVE); if (g === null) setV(porDefecto); } catch { /* */ } }, [porDefecto]);
  const cambiar = (n: boolean) => { setV(n); try { localStorage.setItem(CLAVE, n ? '1' : '0'); } catch { /* */ } };
  return [role !== 'KITCHEN' && v, cambiar] as const;
}

function hace(iso: string, ahora: number) {
  const s = Math.max(0, Math.floor((ahora - new Date(iso).getTime()) / 1000));
  return s < 60 ? `hace ${s} s` : `hace ${Math.floor(s / 60)} min`;
}

/**
 * completo: aviso a pantalla completa que suena hasta que lo atiendan (mesoneros).
 * suave: un solo toque de campana por llamado nuevo (dueño, encargado, caja); se ve en Sala.
 * nada: cocina.
 */
export function Llamados({ modo }: { modo: 'completo' | 'suave' | 'nada' }) {
  const activo = modo === 'completo';
  const { calls, reloadCalls, soundOn, show } = usePanel();
  const nav = useNavigate();
  const [vistos, setVistos] = useState<Set<string>>(new Set());
  // "Luego": se esconde en este teléfono un rato y vuelve si nadie lo atendió
  const [pospuestos, setPospuestos] = useState<Map<string, number>>(new Map());
  const [ahora, setAhora] = useState(Date.now());
  const [listo, setListo] = useState(audioListo());
  const [yendo, setYendo] = useState<string | null>(null);
  const repeticiones = useRef(0);

  useEffect(() => alCambiarAudio(() => setListo(audioListo())), []);
  useEffect(() => (activo ? mantenerPantallaEncendida() : undefined), [activo]);

  // los pendientes que este teléfono no ha silenciado; primero las cuentas, luego el más viejo
  const pendientes = useMemo(
    () => calls.filter((c) => c.status === 'PENDING' && !vistos.has(c.id) && !((pospuestos.get(c.id) ?? 0) > ahora))
      .sort((a, b) => (a.kind === b.kind ? a.createdAt.localeCompare(b.createdAt) : a.kind === 'BILL' ? -1 : 1)),
    [calls, vistos, pospuestos, ahora],
  );
  const clave = pendientes.map((c) => c.id).join(',');

  // suena al llegar y se repite hasta que lo atiendan
  useEffect(() => {
    if (!activo || !pendientes.length) { repeticiones.current = 0; return; }
    const tocar = () => {
      if (repeticiones.current >= MAX_REPETIR) return;
      repeticiones.current++;
      if (soundOn) sonar(pendientes.some((c) => c.kind === 'BILL') ? 'cuenta' : 'mesonero');
      vibrar();
    };
    tocar();
    const t = setInterval(tocar, CADA_MS);
    return () => clearInterval(t);
  }, [activo, clave, soundOn]); // eslint-disable-line react-hooks/exhaustive-deps

  // con llamados pospuestos el reloj sigue corriendo para que vuelvan a su hora
  useEffect(() => {
    if (!pospuestos.size) return;
    const t = setInterval(() => setAhora(Date.now()), 5000);
    return () => clearInterval(t);
  }, [pospuestos.size]);

  // reloj del "hace X" y título de la pestaña
  useEffect(() => {
    if (!activo || !pendientes.length) return;
    const t = setInterval(() => setAhora(Date.now()), 1000);
    const antes = document.title;
    const c = pendientes[0];
    document.title = `🔔 ${c.tableName}: ${c.kind === 'BILL' ? 'pide la cuenta' : 'llama'}`;
    return () => { clearInterval(t); document.title = antes; };
  }, [activo, clave]); // eslint-disable-line react-hooks/exhaustive-deps

  // modo suave: una campana por cada llamado nuevo
  const yaSono = useRef<Set<string> | null>(null);
  useEffect(() => {
    const ids = calls.filter((c) => c.status === 'PENDING').map((c) => c.id);
    if (yaSono.current === null) { yaSono.current = new Set(ids); return; } // los que ya estaban al abrir no suenan
    const nuevos = calls.filter((c) => c.status === 'PENDING' && !yaSono.current!.has(c.id));
    nuevos.forEach((c) => yaSono.current!.add(c.id));
    if (modo === 'suave' && nuevos.length && soundOn) sonar(nuevos.some((c) => c.kind === 'BILL') ? 'cuenta' : 'mesonero', 0.7);
  }, [calls, modo, soundOn]);

  if (!activo) return null;

  const aviso = !listo && (
    <button className="ll-audio noprint" onClick={async () => { if (await activarAudio()) sonar('mesonero', 0.6); }}>
      <Ic d="bell" size={18} /> <b>Toca aquí para activar el sonido de los llamados</b>
    </button>
  );
  if (!pendientes.length) return aviso || null;

  const c = pendientes[0];
  const cuenta = c.kind === 'BILL';
  const voy = async (call: ServiceCallDTO) => {
    setYendo(call.id);
    try { await api(`/calls/${call.id}/attend`, { method: 'PATCH' }); reloadCalls(); }
    catch (e) { show((e as Error).message, 'err'); }
    finally { setYendo(null); }
  };
  const posponer = () => {
    setPospuestos((m) => new Map(m).set(c.id, Date.now() + POSPONER_MS));
    repeticiones.current = 0;
  };
  const verMesa = () => {
    setVistos((s) => new Set(s).add(c.id));
    nav(`/panel/sala?mesa=${c.tableId}`);
  };

  return (
    <div className={`ll ${cuenta ? 'cuenta' : ''} noprint`} role="alertdialog" aria-live="assertive" aria-label={`${c.tableName} ${cuenta ? 'pide la cuenta' : 'llama al mesonero'}`}
      onPointerDown={() => { if (!listo) void activarAudio(); }}
      onKeyDown={(e) => { if (e.key === 'Escape') posponer(); }} tabIndex={-1} ref={(el) => el?.focus({ preventScroll: true })}>
      <button className="ll-cerrar" onClick={posponer} aria-label="Cerrar por 1 minuto" title="Cerrar (vuelve a avisar en 1 minuto si nadie lo atiende)"><Ic d="close" size={22} /></button>
      <div className="ll-pulso" aria-hidden><Ic d={cuenta ? 'wallet' : 'bell'} size={44} /></div>
      <div className="ll-que">{cuenta ? 'Pide la cuenta' : 'Llama al mesonero'}</div>
      <div className="ll-mesa">{c.tableName}</div>
      {c.tableZone && <div className="ll-zona">{c.tableZone}</div>}
      {c.message && <div className="ll-msg">“{c.message}”</div>}
      <div className="ll-hace num">{hace(c.createdAt, ahora)}</div>
      <div className="ll-acc">
        <button className="ll-voy" disabled={yendo === c.id} onClick={() => voy(c)}>{yendo === c.id ? 'Un momento…' : <><Ic d="check" size={22} /> Voy para allá</>}</button>
        <button className="ll-ver" onClick={verMesa}>Ver la mesa</button>
        <button className="ll-ver" onClick={posponer}>Luego (1 min)</button>
      </div>
      {pendientes.length > 1 && (
        <div className="ll-mas">
          También: {pendientes.slice(1, 4).map((o) => `${o.tableName} (${o.kind === 'BILL' ? 'cuenta' : 'llama'})`).join(' · ')}
          {pendientes.length > 4 ? ` y ${pendientes.length - 4} más` : ''}
        </div>
      )}
      {!listo && <div className="ll-mudo">El sonido está bloqueado: toca la pantalla para activarlo.</div>}
    </div>
  );
}
