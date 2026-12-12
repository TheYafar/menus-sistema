/**
 * Historial de pedidos: todos los pedidos (mesa, para retirar, delivery) con filtros, y el
 * detalle de cada uno — qué pidieron, a quién, cómo se pagó, qué pasó — con su recibo para
 * imprimir o mandar por WhatsApp.
 */
import { useCallback, useEffect, useState } from 'react';
import {
  COBRO_PEDIDO_LABEL, ORDER_STATUS_LABEL, PAYMENT_METHODS, PAYMENT_STATUS_LABEL, fmtBsFromUsd, fmtUsd,
  type CobroPedido, type DetallePedidoDTO, type HistorialDTO, type HistorialItemDTO, type OrderType,
} from '@mesaqr/shared';
import { api } from '../lib/api';
import { Sheet } from '../components/ui';
import { Ic } from '../components/icons';
import { imprimirRecibo, textoRecibo } from '../lib/imprimir';
import { mapsLink, telLink, waLink } from '../lib/externo';
import { MethodBadge, fmtMoney } from './Caja';
import { usePanel } from './PanelContext';

// días de Venezuela (UTC-4)
const hoyVE = () => new Date(Date.now() - 4 * 3600_000).toISOString().slice(0, 10);
const masDias = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
type Periodo = 'hoy' | 'ayer' | '7' | 'mes' | 'otro';
function rango(p: Periodo): [string, string] {
  const h = hoyVE();
  if (p === 'ayer') return [masDias(h, -1), masDias(h, -1)];
  if (p === '7') return [masDias(h, -6), h];
  if (p === 'mes') return [`${h.slice(0, 8)}01`, h];
  return [h, h];
}

const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-VE', { hour: 'numeric', minute: '2-digit' });
const dia = (iso: string) => new Date(iso).toLocaleDateString('es-VE', { weekday: 'short', day: 'numeric', month: 'short' });
const fechaHora = (iso: string) => `${dia(iso)} · ${hora(iso)}`;

const TIPO: Record<OrderType, { label: string; emoji: string }> = {
  MESA: { label: 'Mesa', emoji: '🍽️' },
  RETIRO: { label: 'Para retirar', emoji: '🛍️' },
  DELIVERY: { label: 'Delivery', emoji: '🛵' },
};
const CANAL: Record<string, string> = { ONLINE: 'por el link', WHATSAPP: 'por WhatsApp', LLAMADA: 'por llamada', MOSTRADOR: 'en mostrador' };
const CLASE_COBRO: Record<CobroPedido, string> = { PAGADO: 'ok', PARCIAL: 'soon', POR_COBRAR: 'late', CANCELADO: '' };

const titulo = (p: { type: OrderType; tableName: string | null; customerName: string | null }) =>
  p.type === 'MESA' ? (p.tableName ?? 'Mesa') : `${TIPO[p.type].label}${p.customerName ? ` · ${p.customerName}` : ''}`;

function origen(p: HistorialItemDTO) {
  if (p.source === 'WAITER' && p.createdByName) return `tomado por ${p.createdByName.split(' ')[0]}`;
  if (p.channel && CANAL[p.channel]) return CANAL[p.channel];
  return p.type === 'MESA' ? 'por QR' : 'por el link';
}

export function Historial() {
  const [periodo, setPeriodo] = useState<Periodo>('hoy');
  const [[desde, hasta], setRango] = useState<[string, string]>(rango('hoy'));
  const [tipo, setTipo] = useState<OrderType | ''>('');
  const [cobro, setCobro] = useState<CobroPedido | ''>('');
  const [texto, setTexto] = useState('');
  const [q, setQ] = useState('');
  const [datos, setDatos] = useState<HistorialDTO | null>(null);
  const [pagina, setPagina] = useState(0);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [abierto, setAbierto] = useState<string | null>(null);

  // la búsqueda espera a que termine de escribir
  useEffect(() => { const t = setTimeout(() => setQ(texto.trim()), 350); return () => clearTimeout(t); }, [texto]);

  const cargar = useCallback(async (pag: number) => {
    setCargando(true); setError(null);
    const params = new URLSearchParams({ desde, hasta, pagina: String(pag) });
    if (tipo) params.set('tipo', tipo);
    if (cobro) params.set('cobro', cobro);
    if (q) params.set('q', q);
    try {
      const r = await api<HistorialDTO>(`/historial?${params}`);
      setDatos((antes) => (pag > 0 && antes ? { ...r, pedidos: [...antes.pedidos, ...r.pedidos] } : r));
      setPagina(pag);
    } catch (e) { setError((e as Error).message); } finally { setCargando(false); }
  }, [desde, hasta, tipo, cobro, q]);
  useEffect(() => { void cargar(0); }, [cargar]);

  const elegir = (p: Periodo) => { setPeriodo(p); if (p !== 'otro') setRango(rango(p)); };
  const r = datos?.resumen;
  const cerrar = useCallback(() => setAbierto(null), []);

  return (
    <>
      <div className="hi-filtros">
        <nav className="seg" style={{ background: 'var(--s2)', borderRadius: 12, padding: 3 }} aria-label="Período">
          {([['hoy', 'Hoy'], ['ayer', 'Ayer'], ['7', '7 días'], ['mes', 'Este mes'], ['otro', 'Fechas']] as [Periodo, string][]).map(([k, l]) => (
            <button type="button" key={k} aria-pressed={periodo === k} onClick={() => elegir(k)}>{l}</button>
          ))}
        </nav>
        {periodo === 'otro' && (
          <span className="row" style={{ gap: 6 }}>
            <input className="input" type="date" style={{ width: 150 }} value={desde} max={hasta} onChange={(e) => e.target.value && setRango([e.target.value, hasta])} aria-label="Desde" />
            <span className="dim">a</span>
            <input className="input" type="date" style={{ width: 150 }} value={hasta} min={desde} max={hoyVE()} onChange={(e) => e.target.value && setRango([desde, e.target.value])} aria-label="Hasta" />
          </span>
        )}
        <nav className="seg" style={{ background: 'var(--s2)', borderRadius: 12, padding: 3 }} aria-label="Tipo de pedido">
          {([['', 'Todos'], ['MESA', '🍽️ Mesa'], ['RETIRO', '🛍️ Retiro'], ['DELIVERY', '🛵 Delivery']] as [OrderType | '', string][]).map(([k, l]) => (
            <button type="button" key={k || 'todos'} aria-pressed={tipo === k} onClick={() => setTipo(k)}>{l}</button>
          ))}
        </nav>
        <div className="hi-busca">
          <select className="input" value={cobro} onChange={(e) => setCobro(e.target.value as CobroPedido | '')} aria-label="Cobro">
            <option value="">Todos los cobros</option>
            <option value="PAGADO">Pagados</option>
            <option value="POR_COBRAR">Por cobrar</option>
            <option value="PARCIAL">Pagados en parte</option>
            <option value="CANCELADO">Cancelados</option>
          </select>
          <input className="input" type="search" placeholder="Buscar: #número, cliente, teléfono, producto…" value={texto} onChange={(e) => setTexto(e.target.value)} aria-label="Buscar pedido" />
        </div>
      </div>

      {r && (
        <div className="hi-resumen">
          <div><b className="num">{r.pedidos}</b><span>pedidos</span></div>
          <div><b className="num">{fmtUsd(r.totalUsdCents)}</b><span>vendido</span></div>
          <div><b className="num">{r.mesa}</b><span>🍽️ mesa</span></div>
          <div><b className="num">{r.retiro}</b><span>🛍️ retiro</span></div>
          <div><b className="num">{r.delivery}</b><span>🛵 delivery</span></div>
          {r.cancelados > 0 && <div><b className="num" style={{ color: 'var(--red)' }}>{r.cancelados}</b><span>cancelados</span></div>}
        </div>
      )}

      {error && <div className="error">{error}</div>}
      {!datos && cargando && <div className="empty" style={{ border: 0 }}>Cargando pedidos…</div>}
      {datos && !datos.pedidos.length && (
        <div className="empty">{q || tipo || cobro ? 'Ningún pedido coincide con ese filtro.' : 'No hubo pedidos en estas fechas.'}</div>
      )}

      <div className="hi-lista">
        {datos?.pedidos.map((p) => (
          <button type="button" key={p.id} className={`hi-fila ${p.status === 'CANCELLED' ? 'cancelado' : ''}`} onClick={() => setAbierto(p.id)}>
            <span className={`hi-tipo t-${p.type.toLowerCase()}`} aria-hidden="true">{TIPO[p.type].emoji}</span>
            <span className="hi-cuerpo">
              <span className="hi-titulo"><b>#{p.number}</b> {titulo(p)}{p.zoneName ? <span className="muted"> · {p.zoneName}</span> : null}</span>
              <span className="hi-items">{p.resumen}</span>
              <span className="xs muted">{periodo === 'hoy' ? hora(p.createdAt) : fechaHora(p.createdAt)} · {origen(p)}{p.driverName ? ` · 🛵 ${p.driverName.split(' ')[0]}` : ''}</span>
            </span>
            <span className="hi-lado">
              <b className="num">{fmtUsd(p.totalCents)}</b>
              <span className={`pill ${CLASE_COBRO[p.cobro]}`}>{COBRO_PEDIDO_LABEL[p.cobro]}</span>
              {p.status !== 'DELIVERED' && p.status !== 'CANCELLED' && <span className="xs muted">{ORDER_STATUS_LABEL[p.status]}</span>}
              {p.metodos.length > 0 && <span className="hi-metodos">{p.metodos.map((k) => <MethodBadge key={k} kind={k} size={20} />)}</span>}
            </span>
          </button>
        ))}
      </div>
      {datos?.hayMas && (
        <button className="btn block" style={{ marginTop: 12 }} disabled={cargando} onClick={() => void cargar(pagina + 1)}>{cargando ? 'Cargando…' : 'Ver más pedidos'}</button>
      )}

      {abierto && <DetallePedido id={abierto} onClose={cerrar} />}
    </>
  );
}

function DetallePedido({ id, onClose }: { id: string; onClose: () => void }) {
  const { show } = usePanel();
  const [d, setD] = useState<DetallePedidoDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api<DetallePedidoDTO>(`/historial/${id}`).then(setD, (e) => setError((e as Error).message)); }, [id]);

  const o = d?.order; const e = o?.externo; const c = d?.cuenta;
  return (
    <Sheet title={o ? `Pedido #${o.number}` : 'Pedido'} onClose={onClose}
      footer={d && (
        <div className="row" style={{ gap: 8, width: '100%' }}>
          <button className="btn primary lg" style={{ flex: 1 }} onClick={() => { imprimirRecibo(d); show('Abriendo el recibo para imprimir o guardar en PDF'); }}>🧾 Imprimir recibo</button>
          {e?.customerPhone && <a className="btn lg" style={{ flex: 1 }} href={waLink(e.customerPhone, textoRecibo(d))} target="_blank" rel="noreferrer">Enviar por WhatsApp</a>}
        </div>
      )}>
      {error && <div className="error">{error}</div>}
      {!d && !error && <div className="empty" style={{ border: 0 }}>Cargando…</div>}
      {d && o && (
        <div className="stack hi-detalle">
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <span className="pill info">{TIPO[o.type].emoji} {o.type === 'MESA' ? (o.tableName ?? 'Mesa') : TIPO[o.type].label}</span>
            <span className={`pill ${CLASE_COBRO[d.cobro]}`}>{COBRO_PEDIDO_LABEL[d.cobro]}</span>
            {o.status !== 'CANCELLED' && <span className="pill">{ORDER_STATUS_LABEL[o.status]}</span>}
            <span className="xs muted" style={{ marginLeft: 'auto' }}>{fechaHora(o.createdAt)}</span>
          </div>

          {e && (
            <section className="hi-caja">
              <h4>{o.type === 'DELIVERY' ? 'Entrega' : 'Cliente'}</h4>
              {e.customerName && <div><b>{e.customerName}</b></div>}
              {e.customerPhone && <div className="row" style={{ gap: 8 }}><span className="num">{e.customerPhone}</span><a className="btn sm ghost" href={telLink(e.customerPhone)}>Llamar</a><a className="btn sm ghost" href={waLink(e.customerPhone, '')} target="_blank" rel="noreferrer">WhatsApp</a></div>}
              {e.address && <div>📍 {e.zoneName ? <b>{e.zoneName} · </b> : null}<a href={mapsLink(e.address)} target="_blank" rel="noreferrer">{e.address}</a></div>}
              {e.addressRef && <div className="sm muted">Referencia: {e.addressRef}</div>}
              {e.payNote && <div className="sm">Dijo que paga: <b>{e.payNote}</b></div>}
              {e.driverName && <div className="sm">Repartidor: <b>{e.driverName}</b>{e.driverPayCents ? <span className="muted"> · gana {fmtUsd(e.driverPayCents)}{e.driverPaid ? ' (pagado)' : ''}</span> : null}</div>}
            </section>
          )}

          <section className="hi-caja">
            <h4>Lo que pidieron</h4>
            {o.items.map((i) => (
              <div key={i.id} className="hi-item">
                <div className="row"><b className="num">{i.qty}×</b><span style={{ flex: 1 }}>{i.name}</span><span className="num">{fmtUsd(i.totalCents)}</span></div>
                {i.modifiers.map((m, k) => <div key={k} className="xs muted hi-mod">{m.kind === 'REMOVE' ? `Sin ${m.name.replace(/^sin /i, '')}` : `${m.kind === 'ADD' ? '+ ' : ''}${m.name}`}{m.priceCents ? ` (${fmtUsd(m.priceCents)})` : ''}</div>)}
                {i.note && <div className="xs hi-mod">“{i.note}”</div>}
              </div>
            ))}
            {o.note && <div className="hi-nota">📝 {o.note}</div>}
            {e && e.deliveryFeeCents > 0 && <div className="row sm"><span style={{ flex: 1 }}>Delivery{e.zoneName ? ` (${e.zoneName})` : ''}</span><span className="num">{fmtUsd(e.deliveryFeeCents)}</span></div>}
            <div className="row hi-total"><span style={{ flex: 1 }}>Total del pedido</span><span className="num">{fmtUsd(o.totalCents)}</span></div>
            {o.rateBsCents > 0 && <div className="xs muted" style={{ textAlign: 'right' }}>{fmtBsFromUsd(o.totalCents, o.rateBsCents)} a la tasa de ese día</div>}
          </section>

          {c && (
            <section className="hi-caja">
              <h4>Cuenta y pagos</h4>
              {c.pedidos.length > 1 && (
                <div className="sm muted">Esta cuenta tiene {c.pedidos.length} pedidos: {c.pedidos.map((x) => `#${x.number}${x.status === 'CANCELLED' ? ' (cancelado)' : ''}`).join(', ')}</div>
              )}
              {(c.pedidos.length > 1 || c.discountCents > 0) && <div className="row sm"><span style={{ flex: 1 }}>Total de la cuenta</span><span className="num">{fmtUsd(c.subtotalCents)}</span></div>}
              {c.discountCents > 0 && <div className="row sm" style={{ color: 'var(--teal)' }}><span style={{ flex: 1 }}>Descuento{c.discountNote ? ` · ${c.discountNote}` : ''}</span><span className="num">-{fmtUsd(c.discountCents)}</span></div>}
              {c.payments.length === 0 && <div className="sm muted">Sin pagos registrados.</div>}
              {c.payments.map((p) => (
                <div key={p.id} className={`hi-pago ${p.status === 'REJECTED' ? 'rechazado' : ''}`}>
                  <MethodBadge kind={p.kind} size={30} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="b">{PAYMENT_METHODS[p.kind].label} · <span className="num">{fmtMoney(p.amountCents + p.igtfCents, p.currency)}</span></div>
                    <div className="xs muted">
                      {PAYMENT_STATUS_LABEL[p.status]}{p.reference ? ` · Ref. ${p.reference}` : ''}{p.payerName ? ` · ${p.payerName}` : ''}
                      {p.verifiedByName || p.createdByName ? ` · ${p.verifiedByName ?? p.createdByName}` : ''}
                      {p.igtfCents > 0 ? ` · incluye IGTF ${fmtMoney(p.igtfCents, p.currency)}` : ''}
                      {p.changeCents ? ` · vuelto ${fmtMoney(p.changeCents, p.currency)}` : ''}
                    </div>
                  </div>
                  {p.comprobante && <a className="btn sm ghost" href={`/api/payments/${p.id}/comprobante`} target="_blank" rel="noreferrer">Capture</a>}
                </div>
              ))}
              <div className="row hi-total">
                <span style={{ flex: 1 }}>{c.remainingCents > 0 ? 'Falta por pagar' : 'Pagado'}</span>
                <span className="num" style={{ color: c.remainingCents > 0 ? 'var(--red)' : 'var(--teal)' }}>{fmtUsd(c.remainingCents > 0 ? c.remainingCents : c.paidCents)}</span>
              </div>
              {c.pendingCents > 0 && <div className="xs" style={{ color: '#9a6400' }}>{fmtUsd(c.pendingCents)} reportado por el cliente, falta verificar en Caja</div>}
            </section>
          )}

          <section className="hi-caja">
            <h4>Lo que pasó</h4>
            <ol className="hi-linea">
              {d.hitos.map((h, k) => (
                <li key={k} className={`h-${h.tipo}`}><span className="xs muted num">{hora(h.at)}</span><span>{h.texto}</span></li>
              ))}
            </ol>
          </section>
          <p className="xs muted" style={{ textAlign: 'center', margin: 0 }}><Ic d="shield" size={12} /> El recibo no es una factura fiscal del SENIAT.</p>
        </div>
      )}
    </Sheet>
  );
}
