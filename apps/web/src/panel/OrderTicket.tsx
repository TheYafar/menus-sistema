import type { OrderDTO } from '@mesaqr/shared';
import { clock, minutesSince } from '../lib/hooks';

/** Comanda: lo que la cocina necesita leer de un vistazo. */
export function OrderTicket({ order, fresh, station, actions }: {
  order: OrderDTO;
  fresh?: boolean;
  /** Si se indica, solo muestra los platos de esa estación */
  station?: string | null;
  actions?: React.ReactNode;
}) {
  const items = station ? order.items.filter((i) => (i.station ?? 'Sin estación') === station) : order.items;
  const mins = minutesSince(order.createdAt);
  const tone = order.status === 'READY' ? 'h-ok' : mins >= 15 ? 'h-late' : mins >= 8 ? 'h-warn' : 'h-ok';
  return (
    <div className={`ticket ${fresh ? 'fresh' : ''}`}>
      <div className={`th ${tone}`}>
        <span style={{ fontSize: 15 }}>{order.tableName ?? 'Sin mesa'}</span>
        <span className="dim sm" style={{ color: 'inherit', opacity: .75 }}>#{order.number}</span>
        {order.type !== 'MESA' && <span className="tag t-violet">{order.type === 'DELIVERY' ? '🛵 Delivery' : '🛍️ Llevar'}</span>}
        {order.type === 'MESA' && order.source === 'WAITER' && <span className="tag t-gray">Mesonero{order.createdByName ? ` · ${order.createdByName.split(' ')[0]}` : ''}</span>}
        <div className="spacer" />
        <span className="num">{order.status === 'READY' ? 'Listo' : clock(order.createdAt)}</span>
      </div>
      <div className="tb">
        {items.map((it) => (
          <div key={it.id} className="it">
            <div style={{ fontSize: 15, fontWeight: 600 }}><span className="q">{it.qty}</span>{it.name}</div>
            {it.modifiers.length > 0 && (
              <div className="mods">
                {it.modifiers.map((m, i) => (
                  <span key={i} className={m.kind === 'REMOVE' ? 'mod-rem' : m.kind === 'ADD' ? 'mod-add' : 'mod-ch'}>
                    {m.kind === 'ADD' ? `+ ${m.name}` : m.name.toUpperCase()}
                  </span>
                ))}
              </div>
            )}
            {it.note && <div className="note">“{it.note}”</div>}
          </div>
        ))}
      </div>
      {order.note && <div className="gnote">💬 {order.note}</div>}
      {actions && <div className="tf">{actions}</div>}
    </div>
  );
}
