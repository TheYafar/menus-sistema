import { useEffect, useMemo, useState } from 'react';
import { confirmar } from '../components/dialogo';
import { useSearchParams } from 'react-router-dom';
import { CANCEL_ROLES, ORDER_STATUS_LABEL, fmtBsFromUsd, fmtUsd, type OrderDTO, type ProductDTO, type TableDTO } from '@mesaqr/shared';
import { api } from '../lib/api';
import { minutesSince, useData, useTick } from '../lib/hooks';
import { Icon, Sheet } from '../components/ui';
import { useAuth } from '../auth/AuthContext';
import { usePanel } from './PanelContext';
import { MenuBrowser } from '../ordering/MenuBrowser';
import { ProductSheet } from '../ordering/ProductSheet';
import { CartSheet } from '../ordering/CartSheet';
import { toOrderInput, useCart, cartCount, cartTotal, type CartLine } from '../ordering/cart';
import { cancelOrder } from './Cocina';

interface Session { id: string | null; status: string | null; totalCents: number; orders: OrderDTO[] }

function tableState(t: TableDTO, callKinds: Set<string>) {
  if (callKinds.has(`${t.id}:BILL`) || t.session?.status === 'BILL_REQUESTED') return { label: 'Pidió la cuenta', color: 'var(--violet)', tag: 't-violet' };
  if (callKinds.has(`${t.id}:WAITER`)) return { label: 'Llamó al mesonero', color: 'var(--accent)', tag: 't-accent' };
  if (t.session) return { label: 'Ocupada', color: 'var(--teal)', tag: 't-teal' };
  return { label: 'Libre', color: 'var(--tx3)', tag: 't-gray' };
}

/** Pedidos que la cocina ya terminó: el mesonero los lleva y marca "Entregado". */
function ListosParaLlevar({ onVer }: { onVer: (tableId: string) => void }) {
  useTick(15000);
  const { orders, fresh, show } = usePanel();
  const [yendo, setYendo] = useState<string | null>(null);
  const listos = orders.filter((o) => o.status === 'READY' && o.type === 'MESA').sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
  if (!listos.length) return null;
  const entregar = async (id: string) => {
    setYendo(id);
    try { await api(`/orders/${id}/status`, { method: 'PATCH', body: { status: 'DELIVERED' } }); }
    catch (e) { show((e as Error).message, 'err'); }
    finally { setYendo(null); }
  };
  return (
    <section className="listos" aria-label="Listos para llevar">
      <div className="listos-h"><span className="listos-dot" />Listos para llevar<span className="n">{listos.length}</span></div>
      <div className="listos-l">
        {listos.map((o) => {
          const min = minutesSince(o.updatedAt);
          return (
            <div key={o.id} className={`listo ${fresh.has(o.id) ? 'nuevo' : ''}`}>
              <button className="listo-info" onClick={() => o.tableId && onVer(o.tableId)}>
                <div className="row" style={{ gap: 6 }}>
                  <b className="listo-mesa">{o.tableName ?? 'Para llevar'}</b><span className="xs muted">#{o.number}</span>
                  <span className="spacer" /><span className={`xs ${min >= 5 ? 'listo-tarde' : 'muted'}`}>{min < 1 ? 'recién' : `hace ${min} min`}</span>
                </div>
                <div className="listo-items">{o.items.map((i) => `${i.qty} × ${i.name}`).join(' · ')}</div>
              </button>
              <button className="btn ok listo-btn" disabled={yendo === o.id} onClick={() => entregar(o.id)}>{yendo === o.id ? '…' : 'Entregado ✓'}</button>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function useAnchoMenor(px: number) {
  const q = `(max-width: ${px - 1}px)`;
  const [v, setV] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const f = () => setV(m.matches);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, [q]);
  return v;
}

export function Sala() {
  const { tables, calls, orders, reloadTables, reloadCalls, show } = usePanel();
  const { tenant, user } = useAuth();
  const canCancel = !!user && CANCEL_ROLES.includes(user.role);
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('mesa');
  const selected = tables.find((t) => t.id === selectedId) ?? null;
  const [taking, setTaking] = useState(false);
  const rate = tenant?.rateBsCents ?? 0;

  const callKinds = useMemo(() => new Set(calls.map((c) => `${c.tableId}:${c.kind}`)), [calls]);
  const zones = useMemo(() => {
    const m = new Map<string, TableDTO[]>();
    tables.filter((t) => t.active).forEach((t) => {
      const z = t.zone || 'Mesas';
      m.set(z, [...(m.get(z) ?? []), t]);
    });
    return [...m.entries()];
  }, [tables]);

  const session = useData<Session | null>(() => (selectedId ? api<Session>(`/tables/${selectedId}/session`) : Promise.resolve(null)), [selectedId]);
  // recargar la cuenta cuando cambian pedidos o mesas
  useEffect(() => { if (selectedId) session.reload(); }, [orders, tables]); // eslint-disable-line react-hooks/exhaustive-deps

  const select = (id: string | null) => setParams(id ? { mesa: id } : {});
  const tableCalls = calls.filter((c) => c.tableId === selectedId);

  async function attend(id: string) {
    try { await api(`/calls/${id}/attend`, { method: 'PATCH' }); reloadCalls(); } catch (e) { show((e as Error).message, 'err'); }
  }
  async function close() {
    if (!selected) return;
    if (!(await confirmar({ titulo: `¿Cerrar la cuenta de ${selected.name}?`, texto: 'La mesa quedará libre para los próximos clientes.', aceptar: 'Cerrar cuenta' }))) return;
    try {
      await api(`/tables/${selected.id}/close`, { method: 'POST' });
      show(`${selected.name} cerrada`, 'ok');
      reloadTables(); reloadCalls(); session.reload();
    } catch (e) { show((e as Error).message, 'err'); }
  }

  // en el teléfono la cuenta de la mesa se abre como hoja desde abajo (si no, queda al final de la página)
  const telefono = useAnchoMenor(1181);
  const detalle = selected && (
    <>
            {tableCalls.map((c) => (
              <div key={c.id} className="alert" style={{ borderColor: 'var(--accent)' }}>
                <div className={`ic ${c.kind === 'BILL' ? 't-violet' : 't-accent'}`}>{c.kind === 'BILL' ? Icon.bill : Icon.bell}</div>
                <div style={{ flex: 1 }}><div className="b">{c.kind === 'BILL' ? 'Pidió la cuenta' : 'Llamado al mesonero'}</div>{c.message && <div className="xs dim">“{c.message}”</div>}</div>
                <button className="btn primary sm" onClick={() => attend(c.id)}>{c.kind === 'BILL' ? 'Llevada' : 'Voy yo'}</button>
              </div>
            ))}
            {selected.session && <div className="xs dim">Abierta {new Date(selected.session.openedAt).toLocaleTimeString('es-VE', { hour: 'numeric', minute: '2-digit' })}</div>}
            <div>
              {!session.data?.orders.length && <div className="empty">Sin consumo</div>}
              {session.data?.orders.map((o) => (
                <div key={o.id} style={{ marginBottom: 10 }}>
                  <div className="row xs dim" style={{ marginBottom: 2 }}>
                    <b>#{o.number}</b> · {ORDER_STATUS_LABEL[o.status]} {o.source === 'WAITER' && `· ${o.createdByName ?? 'mesonero'}`}
                    {o.status === 'CANCELLED' && o.cancelReason && <span style={{ color: 'var(--red)' }}>· “{o.cancelReason}”</span>}
                    <span className="spacer" />
                    {canCancel && o.status !== 'CANCELLED' && o.status !== 'DELIVERED' && (
                      <button className="btn ghost sm" style={{ color: 'var(--red)', padding: '2px 6px' }} onClick={async () => { await cancelOrder(o.id, o.number, show); session.reload(); }}>Cancelar</button>
                    )}
                  </div>
                  {o.items.map((it) => (
                    <div key={it.id} className="ln" style={{ opacity: o.status === 'CANCELLED' ? .4 : 1, textDecoration: o.status === 'CANCELLED' ? 'line-through' : undefined }}>
                      <span>{it.qty} × {it.name}{it.modifiers.length > 0 && <span className="dim"> · {it.modifiers.map((m) => m.kind === 'ADD' ? `+${m.name}` : m.name).join(', ')}</span>}</span>
                      <span className="num">{fmtUsd(it.totalCents)}</span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
            <div className="row" style={{ background: 'var(--s1)', borderRadius: 12, padding: 12 }}>
              <div style={{ flex: 1 }}><div className="xs dim">Total de la mesa</div><div className="num" style={{ fontSize: 24, fontWeight: 800 }}>{fmtUsd(session.data?.totalCents ?? 0)}</div></div>
              {rate > 0 && <div className="num muted b">{fmtBsFromUsd(session.data?.totalCents ?? 0, rate)}</div>}
            </div>
            <div className="row" style={{ gap: 8 }}>
              <button className="btn primary" style={{ flex: 1 }} onClick={() => setTaking(true)}>+ Tomar pedido</button>
              <button className="btn" style={{ flex: 1 }} disabled={!selected.session} onClick={close}>Cerrar cuenta</button>
            </div>
    </>
  );

  return (
    <>
    <ListosParaLlevar onVer={(id) => select(id)} />
    <div className="split">
      <div className="panelbox">
        {!tables.length && <div className="empty">Aún no tienes mesas. Créalas en “Mesas y QR”.</div>}
        {zones.map(([zone, list]) => (
          <div key={zone} style={{ marginBottom: 18 }}>
            <div className="row" style={{ marginBottom: 10 }}><b>{zone}</b><span className="tag t-gray">{list.length} mesas</span></div>
            <div className="mesas">
              {list.map((t) => {
                const st = tableState(t, callKinds);
                const hasCall = callKinds.has(`${t.id}:WAITER`) || callKinds.has(`${t.id}:BILL`);
                return (
                  <button key={t.id} className={`mesa ${t.session ? '' : 'free'} ${t.id === selectedId ? 'sel' : ''}`} onClick={() => select(t.id)}
                    style={hasCall ? { borderColor: st.color } : undefined}>
                    <div className="b" style={{ fontSize: 15, color: t.session ? undefined : 'var(--tx3)' }}>{t.name}</div>
                    <div className="row xs sb" style={{ color: st.color, marginTop: 3, gap: 5 }}><span className="dot" style={{ background: st.color }} />{st.label}</div>
                    {t.session && <div className="num b" style={{ marginTop: 8 }}>{fmtUsd(t.session.totalCents)}</div>}
                    {hasCall && <div className={`badge ${st.tag}`}>{callKinds.has(`${t.id}:BILL`) ? Icon.bill : Icon.bell}</div>}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {telefono ? (
        selected && (
          <Sheet title={<span className="row" style={{ gap: 8 }}>{selected.name}<span className={`tag ${tableState(selected, callKinds).tag}`}>{tableState(selected, callKinds).label}</span></span>} onClose={() => select(null)}>
            <div className="stack">{detalle}</div>
          </Sheet>
        )
      ) : (
        <div className="panelbox stack" style={{ position: 'sticky', top: 80 }}>
          {!selected ? (
            <div className="empty">Toca una mesa para ver su cuenta o tomar un pedido</div>
          ) : (
            <>
            <div className="row">
              <div style={{ fontSize: 22, fontWeight: 800 }}>{selected.name}</div>
              <span className={`tag ${tableState(selected, callKinds).tag}`}>{tableState(selected, callKinds).label}</span>
              <div className="spacer" />
              <button className="btn ghost sm" onClick={() => select(null)}>✕</button>
            </div>
              {detalle}
            </>
          )}
        </div>
      )}

      {taking && selected && <TakeOrder table={selected} onClose={() => setTaking(false)} onDone={() => { setTaking(false); session.reload(); reloadTables(); }} />}
    </div>
    </>
  );
}

/** El mesonero toma el pedido con la misma ficha que usa el cliente. */
function TakeOrder({ table, onClose, onDone }: { table: TableDTO; onClose: () => void; onDone: () => void }) {
  const { menu, show } = usePanel();
  const { tenant } = useAuth();
  const rate = tenant?.rateBsCents ?? 0;
  const cart = useCart(null);
  const [picking, setPicking] = useState<{ product: ProductDTO; editing?: CartLine } | null>(null);
  const [review, setReview] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const categories = menu.filter((c) => c.active);

  async function send(note: string) {
    setSending(true); setError(null);
    try {
      const o = await api<OrderDTO>('/orders', { body: { tableId: table.id, ...toOrderInput(cart.lines, note) } });
      show(`Pedido #${o.number} enviado a cocina`, 'ok');
      onDone();
    } catch (e) { setError((e as Error).message); } finally { setSending(false); }
  }

  return (
    <Sheet title={`Tomar pedido · ${table.name}`} onClose={onClose} center
      footer={cart.lines.length > 0 ? (
        <button className="btn primary lg block" style={{ justifyContent: 'space-between' }} onClick={() => setReview(true)}>
          <span>Revisar ({cartCount(cart.lines)})</span><span className="num">{fmtUsd(cartTotal(cart.lines))}</span>
        </button>
      ) : undefined}>
      <MenuBrowser categories={categories} rate={rate} cart={cart.lines} onPick={(p) => setPicking({ product: p })} stickyTop={-16} />
      {picking && (
        <ProductSheet product={picking.product} rate={rate} editing={picking.editing} onClose={() => setPicking(null)}
          onSave={(l) => { cart.upsert(l); setPicking(null); if (picking.editing) setReview(true); }} />
      )}
      {review && (
        <CartSheet lines={cart.lines} rate={rate} tableName={table.name} sending={sending} error={error}
          onClose={() => setReview(false)} onQty={cart.setQty} onSend={send}
          onEdit={(l) => { const p = categories.flatMap((c) => c.products).find((x) => x.id === l.productId); if (p) { setReview(false); setPicking({ product: p, editing: l }); } }} />
      )}
    </Sheet>
  );
}
