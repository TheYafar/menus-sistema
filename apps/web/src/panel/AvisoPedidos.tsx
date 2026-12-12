import { useState, type ReactNode } from 'react';
import { Ic } from '../components/icons';
import { TEXTO_PUSH, usePush } from '../lib/push';
import { usePanel } from './PanelContext';

/**
 * Solo el propietario: una notificación en ESTE teléfono por cada pedido que entra (mesa,
 * mesonero, link o WhatsApp), con lo que pidieron y el total. Aunque esté bloqueado.
 */
export function AvisoPedidos({ recibe, tarjeta, pie }: { recibe: boolean; tarjeta?: boolean; pie?: ReactNode }) {
  const push = usePush();
  const { show } = usePanel();
  const [ocupado, setOcupado] = useState(false);
  const on = push.estado === 'activo' && !!push.opciones?.pedidos;
  const cambiar = async () => {
    setOcupado(true);
    try {
      if (!on) {
        const e = await push.activar({ pedidos: true, llamados: recibe });
        if (e === 'activo') show('Listo: te avisaremos en este teléfono cada vez que entre un pedido');
        else show(e === 'inactivo' ? 'Toca "Permitir" cuando el teléfono pregunte por las notificaciones' : TEXTO_PUSH[e], 'err');
      } else if (recibe) await push.ajustar({ pedidos: false });
      else await push.desactivar();
    } catch (e) { show(`No se pudieron activar los avisos (${(e as Error).message})`, 'err'); } finally { setOcupado(false); }
  };
  const nota = push.estado && push.estado !== 'activo' && push.estado !== 'inactivo' ? TEXTO_PUSH[push.estado] : null;
  return (
    <div className={tarjeta ? 'ap-tarjeta' : 'ap-fila'}>
      <div className="ll-toggle-row" onClick={() => { if (!ocupado) void cambiar(); }} role="presentation">
        <span>
          <b>{tarjeta ? '🔔 Avísame de cada pedido en este teléfono' : 'Cada pedido nuevo en este teléfono'}</b>
          <span className="xs muted">{on ? 'Te llega qué pidieron y el total, aunque el teléfono esté bloqueado' : 'Solo tú: una notificación por cada pedido, con lo que pidieron'}</span>
        </span>
        <button type="button" role="switch" aria-checked={on} aria-label="Avisarme de cada pedido nuevo" disabled={ocupado} className={`switch ${on ? 'on' : ''}`} onClick={(e) => { e.stopPropagation(); void cambiar(); }} />
      </div>
      {nota && <div className="ll-push"><Ic d="bell" size={14} /><span>{nota}</span></div>}
      {pie}
    </div>
  );
}

const CERRADA = 'kf.avisoPedidos.cerrada';

/** En el Resumen del dueño: invitación a activarlo (hasta que lo active o diga "Ahora no"). */
export function TarjetaAvisoPedidos({ recibe }: { recibe: boolean }) {
  const push = usePush();
  const [cerrada, setCerrada] = useState(() => { try { return localStorage.getItem(CERRADA) === '1'; } catch { return false; } });
  const [visto, setVisto] = useState(false);
  const on = push.estado === 'activo' && !!push.opciones?.pedidos;
  // una vez que se mostró, queda a la vista aunque ya esté activo (para ver que quedó encendido)
  if (!visto && push.estado && !on && !cerrada && push.estado !== 'no-soportado') setVisto(true);
  if (!visto || cerrada) return null;
  return (
    <AvisoPedidos recibe={recibe} tarjeta pie={
      <button type="button" className="ap-cerrar" onClick={() => { setCerrada(true); try { localStorage.setItem(CERRADA, '1'); } catch { /* */ } }}>{on ? 'Listo, ocultar' : 'Ahora no'}</button>
    } />
  );
}
