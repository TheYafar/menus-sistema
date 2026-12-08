import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CHANNEL_LABEL, ORDER_STATUS_LABEL, fmtUsd, nextStatus,
  type ExternoDTO, type OrderDTO, type PedidosOnlineDTO, type ProductDTO, type TenantPublicDTO,
} from '@mesaqr/shared';
import { api } from '../lib/api';
import { useData, useTick } from '../lib/hooks';
import { Sheet } from '../components/ui';
import { MenuBrowser } from '../ordering/MenuBrowser';
import { ProductSheet } from '../ordering/ProductSheet';
import { CartSheet } from '../ordering/CartSheet';
import { cartCount, cartTotal, toOrderInput, useCart, type CartLine } from '../ordering/cart';
import { linkPedidos, linkSeguimiento, mapsLink, telLink, textoCompartir, waLink } from '../lib/externo';
import { useAuth } from '../auth/AuthContext';
import { usePanel } from './PanelContext';
import { CobroScreen } from './Cobro';
import { cancelOrder } from './Cocina';
import { nextLabel } from './Resumen';
import { BotonImpresora, BotonReimprimir } from './Impresora';
import { PagoRepartidores } from './PagoRepartidores';

type Repartidor = { id: string; name: string; enCurso: number };

const hace = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 60 ? `hace ${m} min` : `hace ${Math.floor(m / 60)} h ${m % 60} min`;
};

/** Delivery y para llevar: pedidos del link, WhatsApp, llamadas y mostrador. */
export function Delivery() {
  useTick(30000);
  const { orders, payments, show } = usePanel();
  const { user, tenant } = useAuth();
  const [scope, setScope] = useState<'active' | 'today' | 'pagos'>('active');
  const lista = useData(() => api<ExternoDTO[]>(`/externos?scope=${scope === 'pagos' ? 'active' : scope}`), [scope]);
  const repartidores = useData(() => api<Repartidor[]>('/externos/repartidores'), []);
  const esAdmin = user?.role === 'OWNER' || user?.role === 'MANAGER';
  const config = useData(() => api<PedidosOnlineDTO>('/pedidos-online'), []);
  const [nuevo, setNuevo] = useState(false);
  const [cobrando, setCobrando] = useState<OrderDTO | null>(null);

  // se recarga con cada cambio en vivo (pedido nuevo, estado, pago)
  useEffect(() => { lista.reload(); repartidores.reload(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [orders, payments]);

  if (cobrando) {
    return <CobroScreen tableId={cobrando.tableId!} tableName={`#${cobrando.number} · ${cobrando.externo?.customerName ?? ''}`} onBack={() => setCobrando(null)}
      onDone={(msg) => { setCobrando(null); show(msg, 'ok'); lista.reload(); }} />;
  }

  const xs = lista.data ?? [];
  const grupos: { titulo: string; color: string; items: ExternoDTO[] }[] = scope === 'today'
    ? [{ titulo: 'Pedidos para llevar de hoy', color: 'var(--accent)', items: xs.slice().reverse() }]
    : [
        { titulo: 'Nuevos y en cocina', color: 'var(--accent)', items: xs.filter((x) => x.order.status === 'RECEIVED' || x.order.status === 'PREPARING') },
        { titulo: 'Listos', color: 'var(--teal)', items: xs.filter((x) => x.order.status === 'READY') },
        { titulo: 'En camino', color: 'var(--blue)', items: xs.filter((x) => x.order.status === 'ON_THE_WAY') },
        { titulo: 'Entregados por cobrar', color: 'var(--violet)', items: xs.filter((x) => x.order.status === 'DELIVERED') },
      ];

  return (
    <>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
        <nav className="seg" style={{ background: 'var(--s1)', borderRadius: 12, padding: 3 }}>
          <button type="button" aria-pressed={scope === 'active'} className={scope === 'active' ? 'active' : ''} onClick={() => setScope('active')}>En curso</button>
          <button type="button" aria-pressed={scope === 'today'} className={scope === 'today' ? 'active' : ''} onClick={() => setScope('today')}>Hoy</button>
          <button type="button" aria-pressed={scope === 'pagos'} className={scope === 'pagos' ? 'active' : ''} onClick={() => setScope('pagos')}>Repartidores</button>
        </nav>
        <div className="spacer" />
        {tenant && config.data?.onlineEnabled && <CompartirLink tenant={tenant} />}
        <BotonImpresora />
        <button className="btn primary" onClick={() => setNuevo(true)}>+ Nuevo pedido</button>
      </div>

      {esAdmin && config.data && !config.data.onlineEnabled && (
        <div className="card row" style={{ background: 'var(--accent-bg)', border: 0, marginBottom: 12, flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 220 }}>
            <b>El link de pedidos está apagado</b>
            <div className="sm muted">Actívalo para que tus clientes pidan para retirar o delivery desde su teléfono (y te llegue el resumen por WhatsApp).</div>
          </div>
          <Link className="btn sm" to="/panel/ajustes#pedidos">Configurar</Link>
        </div>
      )}

      {scope === 'pagos' ? <PagoRepartidores /> : <>
      {lista.error && <div className="error">{lista.error}</div>}
      {!lista.loading && !xs.length && <div className="empty">{scope === 'active' ? 'No hay pedidos para llevar en curso.' : 'Hoy todavía no hay pedidos para llevar.'}</div>}

      {grupos.filter((g) => g.items.length).map((g) => (
        <section key={g.titulo} style={{ marginBottom: 16 }}>
          <div className="colh" style={{ marginBottom: 8 }}><span className="dot" style={{ background: g.color }} />{g.titulo}<span className="n">{g.items.length}</span></div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 330px), 1fr))', gap: 10 }}>
            {g.items.map((x) => (
              <TarjetaExterno key={x.order.id} x={x} repartidores={repartidores.data ?? []}
                onCobrar={() => setCobrando(x.order)} onCambio={() => lista.reload()} />
            ))}
          </div>
        </section>
      ))}
      </>}

      {nuevo && <NuevoPedido zonas={config.data?.zones} onClose={() => setNuevo(false)} onDone={() => { setNuevo(false); lista.reload(); }} />}
    </>
  );
}

function CompartirLink({ tenant }: { tenant: TenantPublicDTO }) {
  const { show } = usePanel();
  const [abierto, setAbierto] = useState(false);
  const url = linkPedidos(tenant.slug);
  return (
    <>
      <button className="btn" onClick={() => setAbierto(true)}>🔗 Link de pedidos</button>
      {abierto && (
        <Sheet title="Link de pedidos" onClose={() => setAbierto(false)}>
          <p className="muted sm">Compártelo en tu WhatsApp, Instagram o estados. Tus clientes ven el menú, eligen retiro o delivery y te llega el pedido aquí.</p>
          <div className="card num" style={{ marginTop: 10, wordBreak: 'break-all', fontWeight: 700 }}>{url}</div>
          <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
            <button className="btn primary" onClick={() => { navigator.clipboard?.writeText(url).then(() => show('Link copiado', 'ok')).catch(() => {}); }}>Copiar</button>
            <a className="btn ok" href={waLink(null, textoCompartir(tenant))} target="_blank" rel="noreferrer">Compartir por WhatsApp</a>
            <a className="btn" href={url} target="_blank" rel="noreferrer">Abrir</a>
          </div>
          <p className="xs dim" style={{ marginTop: 8 }}>Cambia el link, la frase y la imagen que aparecen al compartirlo en <a href="/panel/ajustes#link">Ajustes → Tu link</a>.</p>
          <img alt="QR del link de pedidos" style={{ display: 'block', margin: '16px auto 0', width: 180, height: 180, background: '#fff', borderRadius: 12, padding: 8 }}
            src={`/api/externos/qr.svg`} />
        </Sheet>
      )}
    </>
  );
}

function TarjetaExterno({ x, repartidores, onCobrar, onCambio }: { x: ExternoDTO; repartidores: Repartidor[]; onCobrar: () => void; onCambio: () => void }) {
  const { show, fresh } = usePanel();
  const { user, tenant } = useAuth();
  const o = x.order;
  const e = o.externo!;
  const [ocupado, setOcupado] = useState(false);
  const sig = nextStatus(o.status, o.type);
  const pagado = x.remainingCents === 0 && o.status !== 'CANCELLED';
  const falta = x.remainingCents - x.pendingCents;

  async function avanzar() {
    if (!sig) return;
    setOcupado(true);
    try { await api(`/orders/${o.id}/status`, { method: 'PATCH', body: { status: sig } }); onCambio(); }
    catch (err) { show((err as Error).message, 'err'); }
    finally { setOcupado(false); }
  }
  async function asignar(driverId: string) {
    try { await api(`/externos/${o.id}/repartidor`, { method: 'PATCH', body: { driverId: driverId || null } }); onCambio(); show(driverId ? 'Repartidor asignado' : 'Sin repartidor', 'ok'); }
    catch (err) { show((err as Error).message, 'err'); }
  }

  return (
    <div className={`card ${fresh.has(o.id) ? 'fresh' : ''}`} style={{ padding: 12, opacity: o.status === 'CANCELLED' ? .6 : 1 }}>
      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
        <span className={`tag ${o.type === 'DELIVERY' ? 't-blue' : 't-violet'}`}>{o.type === 'DELIVERY' ? '🛵 Delivery' : '🛍️ Retiro'}</span>
        <b>#{o.number}</b>
        {e.channel && <span className="tag t-gray">{CHANNEL_LABEL[e.channel]}</span>}
        <div className="spacer" />
        <span className={`tag ${o.status === 'READY' ? 't-teal' : o.status === 'CANCELLED' ? 't-red' : 't-accent'}`}>{o.type === 'RETIRO' && o.status === 'READY' ? 'Listo para entregar' : ORDER_STATUS_LABEL[o.status]}</span>
      </div>

      <div style={{ marginTop: 8 }}>
        <div className="b" style={{ fontSize: 16 }}>{e.customerName}</div>
        <div className="xs dim">{hace(o.createdAt)}</div>
        {e.customerPhone && (
          <div className="row" style={{ gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
            <a className="btn sm" href={telLink(e.customerPhone)}>📞 {e.customerPhone}</a>
            <a className="btn sm ok" href={waLink(e.customerPhone, `Hola ${e.customerName ?? ''}, te escribimos de ${tenant?.name ?? 'el local'} por tu pedido #${o.number}. Síguelo aquí: ${linkSeguimiento(x.trackToken)}`)} target="_blank" rel="noreferrer">WhatsApp</a>
          </div>
        )}
        {o.type === 'DELIVERY' && e.address && (
          <a className="sm" style={{ display: 'block', marginTop: 8, color: 'var(--tx)' }} href={mapsLink(e.address)} target="_blank" rel="noreferrer">
            📍 <b>{e.zoneName ? `${e.zoneName} · ` : ''}</b>{e.address}{e.addressRef ? <span className="muted"> · {e.addressRef}</span> : null}
          </a>
        )}
      </div>

      <div className="sm" style={{ marginTop: 8, borderTop: '1px solid var(--line)', paddingTop: 8 }}>
        {o.items.map((it) => (
          <div key={it.id}>{it.qty} × {it.name}{it.modifiers.length > 0 && <span className="dim"> · {it.modifiers.map((m) => (m.kind === 'ADD' ? `+${m.name}` : m.name)).join(', ')}</span>}</div>
        ))}
        {o.note && <div style={{ color: 'var(--accent2)' }}>💬 {o.note}</div>}
      </div>

      <div className="row" style={{ marginTop: 8, flexWrap: 'wrap', gap: 6 }}>
        <span className="num b" style={{ fontSize: 16 }}>{fmtUsd(o.totalCents)}</span>
        {e.deliveryFeeCents > 0 && <span className="xs dim">incluye delivery {fmtUsd(e.deliveryFeeCents)}</span>}
        <div className="spacer" />
        {o.status !== 'CANCELLED' && (pagado ? <span className="tag t-teal">Pagado ✓</span>
          : x.pendingCents > 0 ? <span className="tag t-violet">Por verificar {fmtUsd(x.pendingCents)}</span>
          : <span className="tag t-red">Falta {fmtUsd(falta)}</span>)}
      </div>
      {e.payNote && <div className="xs muted" style={{ marginTop: 4 }}>💵 {e.payNote}</div>}

      {o.type === 'DELIVERY' && o.status !== 'CANCELLED' && o.status !== 'DELIVERED' && (
        <label className="row sm" style={{ marginTop: 10, gap: 8 }}>
          <span className="muted">Repartidor</span>
          <select className="input" style={{ flex: 1, padding: '6px 10px' }} value={e.driverId ?? ''} onChange={(ev) => asignar(ev.target.value)} disabled={o.status === 'ON_THE_WAY'}>
            <option value="">{repartidores.length ? 'Sin asignar (lo toma el primero)' : 'No hay repartidores creados'}</option>
            {repartidores.map((r) => <option key={r.id} value={r.id}>{r.name}{r.enCurso ? ` · ${r.enCurso} en curso` : ''}</option>)}
          </select>
        </label>
      )}
      {o.type === 'DELIVERY' && (o.status === 'ON_THE_WAY' || o.status === 'DELIVERED') && e.driverName && (
        <div className="xs muted" style={{ marginTop: 6 }}>🛵 {e.driverName}{e.outAt ? ` · salió ${new Date(e.outAt).toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit' })}` : ''}</div>
      )}

      <div className="row" style={{ gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
        {sig && o.status !== 'CANCELLED' && <button className={`btn sm ${o.status === 'PREPARING' || o.status === 'READY' ? 'ok' : 'primary'}`} disabled={ocupado} onClick={avanzar}>{nextLabel(o)}</button>}
        {!pagado && o.status !== 'CANCELLED' && falta > 0 && <button className="btn sm violet" onClick={onCobrar}>Cobrar</button>}
        <BotonReimprimir order={o} />
        <button className="btn sm ghost" onClick={() => { navigator.clipboard?.writeText(linkSeguimiento(x.trackToken)).then(() => show('Link de seguimiento copiado', 'ok')).catch(() => {}); }}>Copiar seguimiento</button>
        <div className="spacer" />
        {o.status !== 'CANCELLED' && o.status !== 'DELIVERED' && user && ['OWNER', 'MANAGER', 'CASHIER'].includes(user.role) && (
          <button className="btn sm danger" onClick={() => cancelOrder(o.id, o.number, show)}>Cancelar</button>
        )}
      </div>
    </div>
  );
}

/** Pedido que llegó por WhatsApp, llamada o en el mostrador. */
function NuevoPedido({ zonas, onClose, onDone }: { zonas?: PedidosOnlineDTO['zones']; onClose: () => void; onDone: () => void }) {
  const { menu, show } = usePanel();
  const { tenant } = useAuth();
  const rate = tenant?.rateBsCents ?? 0;
  const cart = useCart(null);
  const [picking, setPicking] = useState<{ product: ProductDTO; editing?: CartLine } | null>(null);
  const [review, setReview] = useState(false);
  const [datos, setDatos] = useState(false);
  const categories = menu.filter((c) => c.active);
  const [f, setF] = useState({ channel: 'WHATSAPP', type: 'DELIVERY' as 'DELIVERY' | 'RETIRO', customerName: '', customerPhone: '', address: '', addressRef: '', zoneId: '', payNote: '', note: '' });
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const activas = (zonas ?? []).filter((z) => z.active);
  const zona = activas.find((z) => z.id === f.zoneId);
  const fee = f.type === 'DELIVERY' ? zona?.feeCents ?? 0 : 0;

  async function enviar() {
    setSending(true); setError(null);
    try {
      const r = await api<{ order: OrderDTO; trackToken: string }>('/externos', {
        body: {
          ...toOrderInput(cart.lines, f.note), channel: f.channel, type: f.type, customerName: f.customerName, customerPhone: f.customerPhone || null,
          ...(f.type === 'DELIVERY' ? { address: f.address, addressRef: f.addressRef || null, zoneId: f.zoneId || null } : {}), payNote: f.payNote || null,
        },
      });
      show(`Pedido #${r.order.number} enviado a cocina`, 'ok');
      onDone();
    } catch (e) { setError((e as Error).message); } finally { setSending(false); }
  }

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Sheet title="Nuevo pedido para llevar" onClose={onClose} center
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
        <CartSheet lines={cart.lines} rate={rate} tableName="para llevar" sending={false} error={null} sendLabel="Datos del cliente"
          onClose={() => setReview(false)} onQty={cart.setQty} onSend={(note) => { setF({ ...f, note }); setReview(false); setDatos(true); }}
          onEdit={(l) => { const p = categories.flatMap((c) => c.products).find((x) => x.id === l.productId); if (p) { setReview(false); setPicking({ product: p, editing: l }); } }} />
      )}
      {datos && (
        <Sheet title="Datos del cliente" onClose={() => setDatos(false)}
          footer={<>
            {error && <div className="error" style={{ marginBottom: 10 }}>{error}</div>}
            <button className="btn primary lg block" disabled={sending} onClick={enviar} style={{ justifyContent: 'space-between' }}>
              <span>{sending ? 'Enviando…' : 'Enviar a cocina'}</span><span className="num">{fmtUsd(cartTotal(cart.lines) + fee)}</span>
            </button>
          </>}>
          <div className="stack">
            <div>
              <div className="label">¿Por dónde llegó?</div>
              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                {(['WHATSAPP', 'LLAMADA', 'MOSTRADOR'] as const).map((c) => (
                  <button key={c} type="button" className={`chip${f.channel === c ? ' on' : ''}`} aria-pressed={f.channel === c} onClick={() => setF({ ...f, channel: c, type: c === 'MOSTRADOR' ? 'RETIRO' : f.type })}>{CHANNEL_LABEL[c]}</button>
                ))}
              </div>
            </div>
            <div>
              <div className="label">Entrega</div>
              <div className="row" style={{ gap: 6 }}>
                {(['DELIVERY', 'RETIRO'] as const).map((t) => (
                  <button key={t} type="button" className={`chip${f.type === t ? ' on' : ''}`} aria-pressed={f.type === t} onClick={() => setF({ ...f, type: t })}>{t === 'DELIVERY' ? '🛵 Delivery' : '🛍️ Retira en el local'}</button>
                ))}
              </div>
            </div>
            <div><label className="label" htmlFor="np-n">Nombre</label><input id="np-n" className="input" maxLength={60} value={f.customerName} onChange={set('customerName')} /></div>
            <div><label className="label" htmlFor="np-t">Teléfono</label><input id="np-t" className="input" type="tel" maxLength={30} value={f.customerPhone} onChange={set('customerPhone')} placeholder="0414-555-1234" /></div>
            {f.type === 'DELIVERY' && (
              <>
                {activas.length > 0 && (
                  <div>
                    <div className="label">Zona</div>
                    <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                      {activas.map((z) => (
                        <button key={z.id} type="button" className={`chip${f.zoneId === z.id ? ' on' : ''}`} aria-pressed={f.zoneId === z.id} onClick={() => setF({ ...f, zoneId: f.zoneId === z.id ? '' : z.id })}>{z.name} · {fmtUsd(z.feeCents)}</button>
                      ))}
                    </div>
                  </div>
                )}
                <div><label className="label" htmlFor="np-d">Dirección</label><input id="np-d" className="input" maxLength={200} value={f.address} onChange={set('address')} /></div>
                <div><label className="label" htmlFor="np-r">Referencia</label><input id="np-r" className="input" maxLength={200} value={f.addressRef} onChange={set('addressRef')} /></div>
              </>
            )}
            <div><label className="label" htmlFor="np-p">Cómo paga (nota para el repartidor o caja)</label><input id="np-p" className="input" maxLength={140} value={f.payNote} onChange={set('payNote')} placeholder="Ej: efectivo, paga con $20" /></div>
          </div>
        </Sheet>
      )}
    </Sheet>
  );
}
