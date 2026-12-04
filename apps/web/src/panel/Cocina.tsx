import { useMemo, useState } from 'react';
import { confirmar, preguntar } from '../components/dialogo';
import { api } from '../lib/api';
import { useTick } from '../lib/hooks';
import { usePanel } from './PanelContext';
import { OrderTicket } from './OrderTicket';
import { advance } from './Resumen';
import { Sheet } from '../components/ui';
import { BotonImpresora, BotonReimprimir } from './Impresora';
import { useAuth } from '../auth/AuthContext';
import { CANCEL_ROLES } from '@mesaqr/shared';

/** Pantalla de cocina (KDS): comandas por estado y estación. */
export function Cocina() {
  useTick(1000);
  const { orders, menu, fresh, show, reloadMenu } = usePanel();
  const { user } = useAuth();
  const canCancel = !!user && CANCEL_ROLES.includes(user.role);
  const [station, setStation] = useState<string | null>(null);
  const [stockOpen, setStockOpen] = useState(false);

  const stations = useMemo(() => {
    const s = new Set<string>();
    orders.forEach((o) => o.items.forEach((i) => s.add(i.station ?? 'Sin estación')));
    menu.forEach((c) => c.products.forEach((p) => p.station && s.add(p.station)));
    return [...s].sort();
  }, [orders, menu]);

  const visible = station ? orders.filter((o) => o.items.some((i) => (i.station ?? 'Sin estación') === station)) : orders;
  const cols = [
    { key: 'RECEIVED', title: 'Nuevas', btn: 'Empezar', cls: 'primary' },
    { key: 'PREPARING', title: 'En preparación', btn: 'Listo ✓', cls: 'ok' },
  ] as const;
  // lo que ya está listo lo lleva el mesonero (lo ve en Sala y le suena); aquí solo se cuenta
  const listos = visible.filter((o) => o.status === 'READY');

  async function toggle(id: string, available: boolean) {
    try { await api(`/products/${id}/availability`, { method: 'PATCH', body: { available } }); reloadMenu(); }
    catch (e) { show((e as Error).message, 'err'); }
  }

  return (
    <>
      <div className="row" style={{ marginBottom: 14, flexWrap: 'wrap' }}>
        <nav className="seg" style={{ background: 'var(--s1)', borderRadius: 12, padding: 3 }}>
          <button type="button" aria-pressed={!station} className={!station ? 'active' : ''} onClick={() => setStation(null)}>Todas</button>
          {stations.map((s) => (
            <button type="button" key={s} aria-pressed={station === s} className={station === s ? 'active' : ''} onClick={() => setStation(s)}>{s}</button>
          ))}
        </nav>
        <div className="spacer" />
        {listos.length > 0 && (
          <span className="tag t-teal" title={listos.map((o) => `${o.tableName ?? 'Para llevar'} #${o.number}`).join(', ')}>
            {listos.length} listo{listos.length === 1 ? '' : 's'} esperando al mesonero
          </span>
        )}
        <BotonImpresora />
        <button className="btn" onClick={() => setStockOpen(true)}>Marcar agotados</button>
      </div>
      <div className="board" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))' }}>
        {cols.map((col) => {
          const list = visible.filter((o) => o.status === col.key);
          return (
            <div key={col.key} className="col">
              <div className="colh">{col.title}<span className="n">{list.length}</span></div>
              {!list.length && <div className="empty">Sin comandas</div>}
              {list.map((o) => (
                <OrderTicket key={o.id} order={o} station={station} fresh={fresh.has(o.id)}
                  actions={<>
                    <BotonReimprimir order={o} />
                    {canCancel && col.key === 'RECEIVED' && (
                      <button className="btn danger sm" onClick={() => cancelOrder(o.id, o.number, show)}>Cancelar</button>
                    )}
                    <button className={`btn lg ${col.cls}`} onClick={() => advance(o, show)}>{col.btn}</button>
                  </>}
                />
              ))}
            </div>
          );
        })}
      </div>
      {stockOpen && (
        <Sheet title="Disponibilidad del menú" onClose={() => setStockOpen(false)} center>
          <p className="muted sm" style={{ marginBottom: 10 }}>Lo que apagues aparece como “Agotado” en el menú de los clientes al instante.</p>
          {menu.map((c) => (
            <div key={c.id} style={{ marginBottom: 12 }}>
              <div className="xs dim b" style={{ textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 4 }}>{c.name}</div>
              {c.products.map((p) => (
                <div key={p.id} className="ln" style={{ alignItems: 'center' }}>
                  <span style={{ opacity: p.available ? 1 : .5 }}>{p.name}</span>
                  <button className={`switch ${p.available ? 'on' : ''}`} onClick={() => toggle(p.id, !p.available)} aria-label={`Disponible ${p.name}`} />
                </div>
              ))}
            </div>
          ))}
        </Sheet>
      )}
    </>
  );
}

/** Cancelar un pedido: pide el motivo (queda registrado con quién lo canceló). */
export async function cancelOrder(id: string, number: number, show: (m: string, k?: 'ok' | 'err') => void) {
  const reason = await preguntar({ titulo: `Cancelar el pedido #${number}`, etiqueta: '¿Por qué se cancela?', minimo: 3, max: 140, aceptar: 'Cancelar pedido', cancelar: 'Volver', peligro: true,
    sugerencias: ['El cliente se arrepintió', 'Se agotó', 'Pedido repetido', 'Error al pedir'] });
  if (reason == null) return;
  try { await api(`/orders/${id}/status`, { method: 'PATCH', body: { status: 'CANCELLED', reason: reason.trim() } }); show(`Pedido #${number} cancelado`, 'ok'); }
  catch (e) { show((e as Error).message, 'err'); }
}
