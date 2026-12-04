import { useEffect, useState } from 'react';
import { ORDER_STATUS_LABEL, PAYMENT_METHODS, fmtBsFromUsd, fmtUsd, type ExternoDTO, type LiquidacionDTO, type PaymentMethodKind } from '@mesaqr/shared';
import { api } from '../lib/api';
import { useData, useTick } from '../lib/hooks';
import { Sheet } from '../components/ui';
import { confirmar } from '../components/dialogo';
import { linkSeguimiento, mapsLink, telLink, waLink } from '../lib/externo';
import { useAuth } from '../auth/AuthContext';
import { AdjuntarCapture } from '../customer/PaySheet';
import { captureComoDataUrl } from '../lib/image';
import { usePanel } from './PanelContext';

const COBROS: PaymentMethodKind[] = ['EFECTIVO_USD', 'EFECTIVO_BS', 'PUNTO', 'PAGO_MOVIL'];

/** El teléfono del repartidor: sus entregas, las libres para tomar, y marcar "Salí" / "Entregado". */
export function Entregas() {
  useTick(30000);
  const { orders, show } = usePanel();
  const { user } = useAuth();
  const [vista, setVista] = useState<'active' | 'today'>('active');
  const lista = useData(() => api<ExternoDTO[]>(`/externos?scope=${vista}`), [vista]);
  useEffect(() => { lista.reload(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [orders]);
  const [cobrando, setCobrando] = useState<ExternoDTO | null>(null);

  const xs = lista.data ?? [];
  const mias = xs.filter((x) => x.order.externo?.driverId === user?.id);
  const libres = xs.filter((x) => !x.order.externo?.driverId);

  return (
    <>
      <nav className="seg" style={{ background: 'var(--s1)', borderRadius: 12, padding: 3, marginBottom: 12, display: 'inline-flex' }}>
        <button type="button" aria-pressed={vista === 'active'} className={vista === 'active' ? 'active' : ''} onClick={() => setVista('active')}>Por entregar</button>
        <button type="button" aria-pressed={vista === 'today'} className={vista === 'today' ? 'active' : ''} onClick={() => setVista('today')}>Hoy</button>
      </nav>
      {lista.error && <div className="error">{lista.error}</div>}

      {vista === 'today' ? (
        <Hoy xs={mias} />
      ) : (
        <>
          <h3 style={{ margin: '4px 0 8px' }}>Mis entregas</h3>
          {!lista.loading && !mias.length && <div className="empty">No tienes entregas asignadas. {libres.length ? 'Toma una de las disponibles 👇' : 'Te avisamos cuando haya una.'}</div>}
          <div className="stack">
            {mias.map((x) => <Entrega key={x.order.id} x={x} mia onCambio={lista.reload} onCobrar={() => setCobrando(x)} />)}
          </div>
          {libres.length > 0 && (
            <>
              <h3 style={{ margin: '18px 0 8px' }}>Disponibles</h3>
              <div className="stack">
                {libres.map((x) => <Entrega key={x.order.id} x={x} onCambio={lista.reload} onCobrar={() => {}} />)}
              </div>
            </>
          )}
        </>
      )}
      {cobrando && <Cobrado x={cobrando} onClose={() => setCobrando(null)} onDone={() => { setCobrando(null); lista.reload(); show('Cobro anotado. Entrega el dinero en caja', 'ok'); }} />}
    </>
  );
}

function Entrega({ x, mia, onCambio, onCobrar }: { x: ExternoDTO; mia?: boolean; onCambio: () => void; onCobrar: () => void }) {
  const { show, fresh } = usePanel();
  const { user, tenant } = useAuth();
  const o = x.order;
  const e = o.externo!;
  const [ocupado, setOcupado] = useState(false);
  const falta = Math.max(0, x.remainingCents - x.pendingCents);
  const rate = tenant?.rateBsCents || o.rateBsCents;

  async function estado(status: 'ON_THE_WAY' | 'DELIVERED') {
    if (status === 'DELIVERED' && falta > 0 && !(await confirmar({ titulo: '¿Entregado sin cobrar?', texto: `Falta cobrar ${fmtUsd(falta)}. Si el cliente ya pagó por otro lado, márcalo igual y caja lo revisa.`, aceptar: 'Sí, entregado', cancelar: 'Volver' }))) return;
    setOcupado(true);
    try {
      await api(`/orders/${o.id}/status`, { method: 'PATCH', body: { status } });
      show(status === 'ON_THE_WAY' ? '¡En camino! El cliente ya lo ve en su seguimiento' : 'Entregado ✓', 'ok');
      onCambio();
    } catch (err) { show((err as Error).message, 'err'); } finally { setOcupado(false); }
  }
  async function tomar(yo: boolean) {
    setOcupado(true);
    try { await api(`/externos/${o.id}/repartidor`, { method: 'PATCH', body: { driverId: yo ? user!.id : null } }); onCambio(); }
    catch (err) { show((err as Error).message, 'err'); } finally { setOcupado(false); }
  }

  return (
    <div className={`card ${fresh.has(o.id) ? 'fresh' : ''}`} style={{ padding: 14 }}>
      <div className="row" style={{ gap: 6 }}>
        <b style={{ fontSize: 17 }}>#{o.number} · {e.customerName}</b>
        <div className="spacer" />
        <span className={`tag ${o.status === 'READY' ? 't-teal' : o.status === 'ON_THE_WAY' ? 't-blue' : 't-accent'}`}>{o.status === 'READY' ? 'Listo para salir' : ORDER_STATUS_LABEL[o.status]}</span>
      </div>

      {e.address && (
        <a href={mapsLink(e.address)} target="_blank" rel="noreferrer" style={{ display: 'block', marginTop: 10, color: 'var(--tx)', fontSize: 15, lineHeight: 1.35 }}>
          📍 {e.zoneName && <b>{e.zoneName} · </b>}{e.address}
          {e.addressRef && <div className="sm muted">Referencia: {e.addressRef}</div>}
        </a>
      )}
      <div className="row" style={{ gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
        {e.address && <a className="btn sm" href={mapsLink(e.address)} target="_blank" rel="noreferrer">🗺️ Mapa</a>}
        {e.customerPhone && <a className="btn sm" href={telLink(e.customerPhone)}>📞 Llamar</a>}
        {e.customerPhone && (
          <a className="btn sm ok" target="_blank" rel="noreferrer"
            href={waLink(e.customerPhone, o.status === 'ON_THE_WAY' ? `Hola ${e.customerName ?? ''}, soy el repartidor de ${tenant?.name ?? 'tu pedido'}. Voy en camino con tu pedido #${o.number} 🛵` : `Hola ${e.customerName ?? ''}, soy el repartidor de ${tenant?.name ?? 'tu pedido'} (pedido #${o.number}).`)}>
            WhatsApp
          </a>
        )}
      </div>

      <details style={{ marginTop: 10 }}>
        <summary className="sm muted" style={{ cursor: 'pointer' }}>{(() => { const n = o.items.reduce((s, i) => s + i.qty, 0); return `${n} ${n === 1 ? 'producto' : 'productos'} (revisa la bolsa)`; })()}</summary>
        <div className="sm" style={{ marginTop: 6 }}>
          {o.items.map((it) => <div key={it.id}>{it.qty} × {it.name}{it.modifiers.length > 0 && <span className="dim"> · {it.modifiers.map((m) => m.name).join(', ')}</span>}</div>)}
          {o.note && <div style={{ color: 'var(--accent2)' }}>💬 {o.note}</div>}
        </div>
      </details>

      <div className="card" style={{ background: falta > 0 ? 'var(--accent-bg)' : 'var(--teal-bg)', border: 0, marginTop: 10, padding: 10 }}>
        {falta > 0 ? (
          <>
            <div className="row"><b style={{ flex: 1 }}>Cobrar</b><span className="num b" style={{ fontSize: 18 }}>{fmtUsd(falta)}</span></div>
            {rate > 0 && <div className="xs num muted" style={{ textAlign: 'right' }}>{fmtBsFromUsd(falta, rate)}</div>}
          </>
        ) : (
          <b style={{ color: 'var(--teal)' }}>{x.pendingCents > 0 ? 'Pago anotado, caja lo verifica' : 'Ya está pagado ✓'}</b>
        )}
        {e.payNote && <div className="sm" style={{ marginTop: 4 }}>💵 {e.payNote}</div>}
      </div>

      <div className="row" style={{ gap: 8, marginTop: 12 }}>
        {!mia ? (
          <button className="btn primary lg block" disabled={ocupado} onClick={() => tomar(true)}>La llevo yo</button>
        ) : o.status === 'READY' ? (
          <>
            <button className="btn lg" disabled={ocupado} onClick={() => tomar(false)}>Soltar</button>
            <button className="btn primary lg" style={{ flex: 1 }} disabled={ocupado} onClick={() => estado('ON_THE_WAY')}>Salí 🛵</button>
          </>
        ) : o.status === 'ON_THE_WAY' ? (
          <>
            {falta > 0 && <button className="btn lg violet" disabled={ocupado} onClick={onCobrar}>Cobré</button>}
            <button className="btn ok lg" style={{ flex: 1 }} disabled={ocupado} onClick={() => estado('DELIVERED')}>Entregado ✓</button>
          </>
        ) : (
          <button className="btn lg block" disabled>En cocina… te avisamos cuando esté listo</button>
        )}
      </div>
      <div className="xs dim" style={{ marginTop: 8 }}>Seguimiento del cliente: {linkSeguimiento(x.trackToken).replace(/^https?:\/\//, '')}</div>
    </div>
  );
}

/** El repartidor anota con qué le pagaron (queda por verificar hasta que entregue el dinero en caja). */
function Cobrado({ x, onClose, onDone }: { x: ExternoDTO; onClose: () => void; onDone: () => void }) {
  const { tenant } = useAuth();
  const [kind, setKind] = useState<PaymentMethodKind>('EFECTIVO_USD');
  const [reference, setReference] = useState('');
  const [capture, setCapture] = useState<string | null>(null);
  const [leyendo, setLeyendo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const falta = Math.max(0, x.remainingCents - x.pendingCents);
  const rate = tenant?.rateBsCents || x.order.rateBsCents;
  const enBs = PAYMENT_METHODS[kind].currency === 'VES';

  async function enviar() {
    setBusy(true); setError(null);
    try {
      await api(`/externos/${x.order.id}/cobrado`, { body: { kind, reference: reference.trim() || undefined, comprobante: kind === 'PAGO_MOVIL' && capture ? capture : undefined } });
      onDone();
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }

  return (
    <Sheet title={`Cobré el pedido #${x.order.number}`} onClose={onClose}
      footer={<>
        {error && <div className="error" style={{ marginBottom: 10 }}>{error}</div>}
        <button className="btn primary lg block" disabled={busy} onClick={enviar}>{busy ? 'Guardando…' : `Cobré ${enBs && rate ? fmtBsFromUsd(falta, rate) : fmtUsd(falta)}`}</button>
      </>}>
      <div className="label">¿Con qué te pagaron?</div>
      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
        {COBROS.map((k) => (
          <button key={k} type="button" className={`chip${kind === k ? ' on' : ''}`} aria-pressed={kind === k} onClick={() => setKind(k)}>{PAYMENT_METHODS[k].label}</button>
        ))}
      </div>
      {(kind === 'PAGO_MOVIL' || kind === 'PUNTO') && (
        <>
          <label className="label" htmlFor="cb-ref" style={{ marginTop: 12 }}>{kind === 'PAGO_MOVIL' ? 'Referencia del pago móvil' : 'Número de aprobación (opcional)'}</label>
          <input id="cb-ref" className="input" inputMode="numeric" maxLength={40} value={reference} onChange={(e) => setReference(e.target.value)} />
          {kind === 'PAGO_MOVIL' && (
            <AdjuntarCapture value={capture} leyendo={leyendo} onClear={() => setCapture(null)}
              onFile={async (file) => {
                setLeyendo(true); setError(null);
                try { setCapture(await captureComoDataUrl(file)); } catch (e) { setError((e as Error).message); } finally { setLeyendo(false); }
              }} />
          )}
        </>
      )}
      <p className="sm muted" style={{ marginTop: 12 }}>Queda anotado a tu nombre. Al volver, entrega el dinero en caja y ahí lo confirman.</p>
    </Sheet>
  );
}

function Hoy({ xs }: { xs: ExternoDTO[] }) {
  const entregadas = xs.filter((x) => x.order.status === 'DELIVERED');
  const g = useData(() => api<{ porCobrarCents: number; entregasPorCobrar: number; liquidaciones: LiquidacionDTO[] }>('/repartidores/mis-ganancias'), [xs.length]).data;
  return (
    <>
      <div className="kpis">
        <div className="kpi"><div className="l">Entregas hoy</div><div className="v num">{entregadas.length}</div></div>
        <div className="kpi"><div className="l">Ganado hoy</div><div className="v num">{fmtUsd(entregadas.reduce((s, x) => s + (x.order.externo?.driverPayCents ?? 0), 0))}</div><div className="s">Por tus entregas de hoy</div></div>
        {g && <div className="kpi" style={{ ['--kc' as string]: 'var(--teal)' }}><div className="l">Te deben</div><div className="v num">{fmtUsd(g.porCobrarCents)}</div><div className="s">{g.entregasPorCobrar} {g.entregasPorCobrar === 1 ? 'entrega' : 'entregas'} sin pagar{g.liquidaciones[0] ? ` · último pago ${fmtUsd(g.liquidaciones[0].totalCents)} el ${new Date(g.liquidaciones[0].createdAt).toLocaleDateString('es-VE', { day: 'numeric', month: 'short' })}` : ''}</div></div>}
      </div>
      {!xs.length && <div className="empty">Hoy todavía no has hecho entregas.</div>}
      <div className="stack">
        {xs.slice().reverse().map((x) => (
          <div key={x.order.id} className="card row" style={{ padding: 10 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <b>#{x.order.number} · {x.order.externo?.customerName}</b>
              <div className="xs dim">{x.order.externo?.zoneName ?? ''} {x.order.externo?.deliveredAt ? `· ${new Date(x.order.externo.deliveredAt).toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit' })}` : ''}</div>
            </div>
            <span className={`tag ${x.order.status === 'DELIVERED' ? 't-teal' : 't-accent'}`}>{ORDER_STATUS_LABEL[x.order.status]}</span>
          </div>
        ))}
      </div>
    </>
  );
}
