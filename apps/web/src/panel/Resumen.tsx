import { fmtUsd, nextStatus, type OrderDTO, type OrderStatus } from '@mesaqr/shared';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useTick } from '../lib/hooks';
import { Icon } from '../components/ui';
import { usePanel } from './PanelContext';
import { OrderTicket } from './OrderTicket';
import { useAuth } from '../auth/AuthContext';
import { TarjetaAvisoPedidos } from './AvisoPedidos';
import { useRecibeLlamados } from './Llamados';

export const NEXT_LABEL: Partial<Record<OrderStatus, string>> = {
  RECEIVED: 'Empezar',
  PREPARING: 'Listo ✓',
  READY: 'Entregado',
  ON_THE_WAY: 'Entregado',
};
/** Texto del botón según el tipo (un delivery listo "sale", no se entrega en la mesa). */
export const nextLabel = (o: OrderDTO) => (o.type === 'DELIVERY' && o.status === 'READY' ? 'Salió 🛵' : NEXT_LABEL[o.status]);

export async function advance(order: OrderDTO, show: (m: string, k?: 'ok' | 'err') => void) {
  const next = nextStatus(order.status, order.type);
  if (!next) return;
  try {
    await api(`/orders/${order.id}/status`, { method: 'PATCH', body: { status: next } });
  } catch (e) {
    show((e as Error).message, 'err');
  }
}

export function Resumen() {
  useTick(5000);
  const { orders, calls, tables, fresh, show, reloadCalls } = usePanel();
  const { tenant, user } = useAuth();
  const [recibe] = useRecibeLlamados(user?.role);
  const nav = useNavigate();
  const occupied = tables.filter((t) => t.session).length;
  const openTotal = tables.reduce((s, t) => s + (t.session?.totalCents ?? 0), 0);

  const cols: { key: OrderStatus; title: string; color: string }[] = [
    { key: 'RECEIVED', title: 'Nuevos', color: 'var(--accent)' },
    { key: 'PREPARING', title: 'En cocina', color: 'var(--blue)' },
    { key: 'READY', title: 'Listos para entregar', color: 'var(--teal)' },
  ];

  async function attend(id: string) {
    try { await api(`/calls/${id}/attend`, { method: 'PATCH' }); reloadCalls(); } catch (e) { show((e as Error).message, 'err'); }
  }

  return (
    <>
      {user?.role === 'OWNER' && <TarjetaAvisoPedidos recibe={recibe} />}
      <div className="kpis">
        <div className="kpi"><div className="l">Pedidos activos</div><div className="v num">{orders.length}</div><div className="s">{orders.filter((o) => o.status === 'RECEIVED').length} sin empezar</div></div>
        <div className="kpi"><div className="l">Mesas ocupadas</div><div className="v num">{occupied}<span className="dim" style={{ fontSize: 16 }}> / {tables.length}</span></div><div className="s">{tables.filter((t) => t.session?.status === 'BILL_REQUESTED').length} pidieron la cuenta</div></div>
        <div className="kpi"><div className="l">Consumo en mesas abiertas</div><div className="v num">{fmtUsd(openTotal)}</div><div className="s">{tenant?.rateBsCents ? 'Se cobra a la tasa del día' : 'Configura la tasa en Ajustes'}</div></div>
        <div className="kpi"><div className="l">Llamados pendientes</div><div className="v num" style={{ color: calls.length ? 'var(--accent)' : undefined }}>{calls.length}</div><div className="s">Mesonero y cuentas</div></div>
      </div>

      {calls.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 10, marginBottom: 14 }}>
          {calls.map((c) => (
            <div key={c.id} className={`alert ${fresh.has(c.id) ? 'fresh' : ''}`}>
              <div className={`ic ${c.kind === 'BILL' ? 't-violet' : 't-accent'}`}>{c.kind === 'BILL' ? Icon.bill : Icon.bell}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="b">{c.tableName} {c.kind === 'BILL' ? 'pidió la cuenta' : 'llamó al mesonero'}</div>
                <div className="xs dim">{c.message ? `“${c.message}” · ` : ''}hace {Math.max(0, Math.round((Date.now() - new Date(c.createdAt).getTime()) / 60000))} min</div>
              </div>
              {c.kind === 'BILL' ? (
                <button className="btn sm" onClick={() => nav(`/panel/sala?mesa=${c.tableId}`)}>Ver cuenta</button>
              ) : (
                <button className="btn primary sm" onClick={() => attend(c.id)}>Voy yo</button>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="board">
        {cols.map((col) => {
          const list = orders.filter((o) => o.status === col.key);
          return (
            <div key={col.key} className="col">
              <div className="colh"><span className="dot" style={{ background: col.color }} />{col.title}<span className="n">{list.length}</span></div>
              {!list.length && <div className="empty">Nada por aquí</div>}
              {list.map((o) => (
                <OrderTicket
                  key={o.id}
                  order={o}
                  fresh={fresh.has(o.id)}
                  actions={
                    <>
                      <span className="num muted sm" style={{ alignSelf: 'center' }}>{fmtUsd(o.totalCents)}</span>
                      <button className={`btn sm ${col.key === 'READY' ? 'ok' : 'primary'}`} onClick={() => advance(o, show)}>{nextLabel(o)}</button>
                    </>
                  }
                />
              ))}
            </div>
          );
        })}
      </div>
    </>
  );
}
