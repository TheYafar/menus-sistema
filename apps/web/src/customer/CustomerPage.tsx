import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { EVENTS, fmtBsFromUsd, fmtUsd, formatCents, temaCatalogo, type OrderDTO, type OrderStatus, type ProductDTO, type PublicMenuDTO } from '@mesaqr/shared';
import { api } from '../lib/api';
import { useData, useRealtime, useToast } from '../lib/hooks';
import { Icon, Price, Sheet, Toast } from '../components/ui';
import { MenuBrowser } from '../ordering/MenuBrowser';
import { ProductSheet } from '../ordering/ProductSheet';
import { CartSheet } from '../ordering/CartSheet';
import { cartCount, cartTotal, toOrderInput, useCart, type CartLine } from '../ordering/cart';
import { Resena, TarjetaCliente } from './Fidelidad';
import { Cargando } from '../components/Cargando';
import { PaySheet } from './PaySheet';
import { useTemaCatalogo } from './temaCatalogo';

interface SessionSummary { id: string | null; status: 'OPEN' | 'BILL_REQUESTED' | null; totalCents: number; discountCents?: number; orders: OrderDTO[] }

const STEPS: { status: OrderStatus; label: string }[] = [
  { status: 'RECEIVED', label: 'Recibido en cocina' },
  { status: 'PREPARING', label: 'Preparando' },
  { status: 'READY', label: 'Listo, va a tu mesa' },
  { status: 'DELIVERED', label: 'Entregado' },
];
const ORDER_IDX: Record<OrderStatus, number> = { RECEIVED: 0, PREPARING: 1, READY: 2, ON_THE_WAY: 2, DELIVERED: 3, CANCELLED: -1 };

const WAITER_REASONS = ['Servilletas', 'Cubiertos', 'Más hielo', 'Ayuda con el menú'];

export function CustomerPage() {
  const { qrToken = '' } = useParams();
  const menu = useData(() => api<PublicMenuDTO>(`/public/t/${qrToken}`, { auth: false }), [qrToken]);
  const session = useData(() => api<SessionSummary>(`/public/t/${qrToken}/session`, { auth: false }), [qrToken]);
  const cart = useCart(`mesaqr.cart.${qrToken}`);
  const { toast, show } = useToast();

  const [view, setView] = useState<'menu' | 'cuenta'>('menu');
  const [picking, setPicking] = useState<{ product: ProductDTO; editing?: CartLine } | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [callOpen, setCallOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [waiterPending, setWaiterPending] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [paidAll, setPaidAll] = useState(false);
  // la cuenta que se acaba de pagar (para el sello y la reseña)
  const [cerrada, setCerrada] = useState<string | null>(null);

  useRealtime({ qrToken }, (event, payload) => {
    if (event === EVENTS.orderUpdated) {
      const o = payload as OrderDTO;
      if (o.status === 'READY') show(`¡Tu pedido #${o.number} está listo!`, 'ok');
      session.reload();
    } else if (event === EVENTS.orderNew || event === 'reconnect') {
      session.reload();
    } else if (event === EVENTS.callUpdated) {
      setWaiterPending(false);
      show('El mesonero ya viene en camino', 'ok');
    } else if (event === EVENTS.paymentUpdated) {
      const p = payload as { status: string; rejectReason: string | null };
      if (p.status === 'VERIFIED') show('¡Pago confirmado por la caja!', 'ok');
      if (p.status === 'REJECTED') show(`La caja no encontró tu pago: ${p.rejectReason ?? 'revisa la referencia'}`, 'err');
      session.reload();
    } else if (event === EVENTS.tableUpdated && (payload as { closed?: boolean })?.closed) {
      session.reload();
      if ((payload as { paid?: boolean }).paid) { setPaidAll(true); setCerrada((payload as { sessionId?: string }).sessionId ?? null); }
      show('¡Gracias por tu visita!', 'ok');
    }
  });

  const tenant = menu.data?.tenant;
  // el mismo diseño que el dueño escogió para su catálogo (fondo, letra, color, vista de productos)
  const tema = temaCatalogo(tenant?.catalogo);
  useTemaCatalogo(tenant ? tema : null, tenant?.primaryColor ?? null);
  useEffect(() => {
    if (tenant) document.title = `${tenant.name} · Menú`;
  }, [tenant]);

  if (menu.loading) return <Cargando pantalla texto="Cargando menú…" />;
  if (menu.error || !menu.data || !tenant) {
    // el local existe pero no está recibiendo pedidos por QR (suspendido)
    const pausado = !!menu.error?.includes('no está recibiendo');
    return (
      <div className="auth-wrap">
        <div className="auth-card" style={{ textAlign: 'center' }}>
          <h2>{pausado ? 'Menú no disponible' : 'Este código QR no es válido'}</h2>
          <p className="muted" style={{ marginTop: 8 }}>{pausado ? menu.error : 'Pídele al mesonero que te ayude o escanea el QR de tu mesa otra vez.'}</p>
        </div>
      </div>
    );
  }

  const rate = tenant.rateBsCents;
  const orders = session.data?.orders ?? [];
  const active = orders.filter((o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED');

  async function send(note: string) {
    setSending(true);
    setSendError(null);
    try {
      const order = await api<OrderDTO>(`/public/t/${qrToken}/orders`, { body: toOrderInput(cart.lines, note), auth: false });
      cart.clear();
      setCartOpen(false);
      setView('cuenta');
      show(`¡Pedido #${order.number} enviado a la cocina!`, 'ok');
      session.reload();
    } catch (e) {
      setSendError((e as Error).message);
    } finally {
      setSending(false);
    }
  }

  async function call(kind: 'WAITER' | 'BILL', message?: string) {
    try {
      await api(`/public/t/${qrToken}/calls`, { body: { kind, message }, auth: false });
      if (kind === 'WAITER') { setWaiterPending(true); show('Listo, avisamos al mesonero', 'ok'); }
      else { show('Pediste la cuenta. Ya te la llevamos', 'ok'); session.reload(); }
      setCallOpen(false);
    } catch (e) {
      show((e as Error).message, 'err');
    }
  }

  return (
    <div style={{ maxWidth: 560, margin: '0 auto', padding: '0 16px 120px' }}>
      {/* encabezado alegre con el color del negocio */}
      <header className="hero">
        <div className="row" style={{ gap: 12 }}>
          {tenant.logoUrl ? (
            <img src={tenant.logoUrl} alt="" style={{ width: 50, height: 50, borderRadius: 14, objectFit: 'cover', border: '2px solid rgba(255,255,255,.7)' }} />
          ) : (
            <div style={{ width: 50, height: 50, borderRadius: 14, background: 'rgba(255,255,255,.95)', color: 'var(--accent)', display: 'grid', placeItems: 'center', fontSize: 24, fontWeight: 900 }}>{tenant.name[0]}</div>
          )}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 18, fontWeight: 900, letterSpacing: '-.02em', lineHeight: 1.15 }}>{tenant.name}</div>
            <div style={{ fontSize: 12, opacity: .9, marginTop: 2 }}>¡Bienvenido! Pide desde aquí 👋</div>
          </div>
          <span className="chip-w">● {menu.data.table.name}</span>
        </div>
        {rate > 0 && <div className="chip-w num" style={{ display: 'inline-block', marginTop: 12, fontWeight: 700 }}>Tasa del día: Bs {formatCents(rate)} por $1</div>}
      </header>

      <div className="row" style={{ background: 'var(--s2)', borderRadius: 14, padding: 4, marginBottom: 4 }}>
        {(['menu', 'cuenta'] as const).map((v) => (
          <button key={v} className="btn sm" onClick={() => setView(v)}
            style={{ flex: 1, background: view === v ? 'var(--s1)' : 'transparent', borderColor: 'transparent', boxShadow: view === v ? 'var(--shadow)' : 'none' }}>
            {v === 'menu' ? 'Menú' : <>Mi cuenta {active.length > 0 && <span className="tag t-accent">{active.length} en curso</span>}</>}
          </button>
        ))}
      </div>

      {view === 'menu' ? (
        <MenuBrowser categories={menu.data.categories} rate={tema.verBs ? rate : 0} cart={cart.lines} vista={tema.vista} buscador={tema.buscador} onPick={(p) => setPicking({ product: p })} />
      ) : (
        <div className="stack" style={{ marginTop: 12 }}>
          {paidAll && !orders.length && (
            <div className="card" style={{ textAlign: 'center', background: 'var(--teal-bg)', border: 0 }}>
              <div style={{ fontSize: 34 }}>🎉</div>
              <b style={{ fontSize: 17, color: 'var(--teal)' }}>¡Cuenta pagada!</b>
              <p className="sm muted">Gracias por visitarnos. ¡Vuelve pronto!</p>
            </div>
          )}
          {paidAll && !orders.length && cerrada && <Resena token={qrToken} sessionId={cerrada} />}
          {paidAll && !orders.length && <TarjetaCliente token={qrToken} sessionId={cerrada} />}
          {!orders.length && !paidAll && <div className="empty">Todavía no has pedido nada. ¡Mira el menú!</div>}
          {orders.slice().reverse().map((o) => (
            <div key={o.id} className="card">
              <div className="row">
                <b>Pedido #{o.number}</b>
                {o.source === 'WAITER' && <span className="tag t-gray">Tomado por mesonero</span>}
                <div className="spacer" />
                <span className="num b">{fmtUsd(o.totalCents)}</span>
              </div>
              {o.status === 'CANCELLED' ? (
                <div className="tag t-red" style={{ marginTop: 8, textTransform: 'none', fontSize: 12 }}>Cancelado{o.cancelReason ? `: ${o.cancelReason}` : ''}</div>
              ) : (
                <div className="stack" style={{ gap: 6, marginTop: 10 }}>
                  {STEPS.map((s, i) => {
                    const cur = ORDER_IDX[o.status];
                    const done = i <= cur;
                    const now = i === cur && o.status !== 'DELIVERED';
                    return (
                      <div key={s.status} className="row" style={{ color: done ? 'var(--tx)' : 'var(--tx3)', fontWeight: 600 }}>
                        <span style={{
                          width: 20, height: 20, borderRadius: '50%', display: 'grid', placeItems: 'center', fontSize: 11, fontWeight: 900,
                          background: done ? 'var(--teal)' : 'transparent', color: '#fff',
                          border: done ? 0 : '2px solid var(--line2)', animation: now ? 'pulse 1.6s infinite' : undefined,
                        }}>{done ? '✓' : ''}</span>
                        <span style={{ color: now ? 'var(--accent2)' : undefined }}>{s.label}</span>
                      </div>
                    );
                  })}
                </div>
              )}
              <div className="sm muted" style={{ marginTop: 10, borderTop: '1px solid var(--line)', paddingTop: 8 }}>
                {o.items.map((it) => (
                  <div key={it.id}>
                    {it.qty} × {it.name}
                    {it.modifiers.length > 0 && <span className="dim"> · {it.modifiers.map((m) => (m.kind === 'ADD' ? `+${m.name}` : m.name)).join(', ')}</span>}
                    {it.note && <span style={{ color: 'var(--accent2)' }}> · “{it.note}”</span>}
                  </div>
                ))}
              </div>
            </div>
          ))}
          {orders.length > 0 && <TarjetaCliente token={qrToken} puedeAnotar recarga={`${session.data?.totalCents}-${session.data?.discountCents}`} />}
          {session.data && (session.data.totalCents > 0 || (session.data.discountCents ?? 0) > 0) && (
            <div className="card row" style={{ background: 'var(--s2)' }}>
              <div style={{ flex: 1 }}><div className="xs dim sb">TOTAL DE LA MESA</div><Price cents={session.data.totalCents} rate={rate} big />
                {(session.data.discountCents ?? 0) > 0 && <div className="xs" style={{ color: 'var(--teal)', fontWeight: 700 }}>🎁 Incluye tu premio: −{fmtUsd(session.data.discountCents!)}</div>}</div>
              {session.data.status === 'BILL_REQUESTED' && <span className="tag t-violet">Cuenta pedida</span>}
            </div>
          )}
          <div className="row" style={{ gap: 8 }}>
            <button className="btn lg" style={{ flex: 1 }} onClick={() => setCallOpen(true)} disabled={waiterPending}>
              {Icon.bell} {waiterPending ? 'Mesonero avisado' : 'Llamar mesonero'}
            </button>
            <button className="btn lg" style={{ flex: 1 }} disabled={!session.data?.totalCents || session.data.status === 'BILL_REQUESTED'} onClick={() => call('BILL')}>
              {Icon.bill} Pedir la cuenta
            </button>
          </div>
          {session.data && session.data.totalCents > 0 && (
            <button className="btn ok lg block" onClick={() => setPayOpen(true)}>💳 Pagar desde aquí</button>
          )}
          <p className="xs dim" style={{ textAlign: 'center' }}>Pago móvil · Transferencia · Zelle · Binance · Efectivo · Punto</p>
        </div>
      )}

      {/* barra inferior del carrito */}
      {cart.lines.length > 0 && !cartOpen && !picking && (
        <button className="btn primary lg" onClick={() => setCartOpen(true)}
          style={{ position: 'fixed', left: 16, right: 16, bottom: 'calc(18px + env(safe-area-inset-bottom))', maxWidth: 528, margin: '0 auto', justifyContent: 'space-between', boxShadow: '0 12px 30px rgba(0,0,0,.45)', zIndex: 20 }}>
          <span className="row">
            <span style={{ background: 'var(--accent-ink)', color: 'var(--accent2)', borderRadius: 7, padding: '1px 8px' }}>{cartCount(cart.lines)}</span>
            Ver pedido
          </span>
          <span className="num">{fmtUsd(cartTotal(cart.lines))}{rate > 0 && <span style={{ opacity: .7, fontWeight: 600 }}> · {fmtBsFromUsd(cartTotal(cart.lines), rate)}</span>}</span>
        </button>
      )}

      {picking && (
        <ProductSheet
          product={picking.product}
          rate={rate}
          editing={picking.editing}
          onClose={() => setPicking(null)}
          onSave={(line) => {
            cart.upsert(line);
            setPicking(null);
            if (picking.editing) setCartOpen(true);
            else show(`${line.qty} × ${line.name} agregado`, 'ok');
          }}
        />
      )}
      {cartOpen && (
        <CartSheet
          lines={cart.lines}
          rate={rate}
          tableName={menu.data.table.name}
          sending={sending}
          error={sendError}
          onClose={() => setCartOpen(false)}
          onQty={cart.setQty}
          onEdit={(l) => {
            const p = menu.data!.categories.flatMap((c) => c.products).find((x) => x.id === l.productId);
            if (p) { setCartOpen(false); setPicking({ product: p, editing: l }); }
          }}
          onSend={send}
        />
      )}
      {payOpen && (
        <PaySheet qrToken={qrToken} onClose={() => setPayOpen(false)}
          onSent={() => { setPayOpen(false); show('Pago enviado. La caja lo está verificando…', 'ok'); session.reload(); }} />
      )}
      {callOpen && <CallSheet onClose={() => setCallOpen(false)} onCall={(m) => call('WAITER', m)} />}
      <Toast toast={toast} />
    </div>
  );
}

function CallSheet({ onClose, onCall }: { onClose: () => void; onCall: (message?: string) => void }) {
  const [msg, setMsg] = useState('');
  return (
    <Sheet title="Llamar al mesonero" onClose={onClose}
      footer={<button className="btn primary lg block" onClick={() => onCall(msg.trim() || undefined)}>{Icon.bell} Llamar ahora</button>}>
      <p className="muted" style={{ marginBottom: 10 }}>¿Necesitas algo en particular? (opcional)</p>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        {WAITER_REASONS.map((r) => (
          <button key={r} className="btn sm" style={msg === r ? { background: 'var(--accent)', color: 'var(--accent-ink)' } : undefined} onClick={() => setMsg(msg === r ? '' : r)}>{r}</button>
        ))}
      </div>
      <input className="input" style={{ marginTop: 12 }} maxLength={140} placeholder="Otro: escribe aquí…" value={WAITER_REASONS.includes(msg) ? '' : msg} onChange={(e) => setMsg(e.target.value)} />
    </Sheet>
  );
}
