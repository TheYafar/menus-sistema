import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { EVENTS, fmtBsFromUsd, fmtUsd, type OrderDTO, type OrderStatus, type SeguimientoDTO } from '@mesaqr/shared';
import { api } from '../lib/api';
import { useData, useRealtime, useToast } from '../lib/hooks';
import { Toast } from '../components/ui';
import { resumenWhatsapp, waLink } from '../lib/externo';
import { Resena, TarjetaCliente } from './Fidelidad';
import { Cargando } from '../components/Cargando';
import { PaySheet } from './PaySheet';

const PASOS: Record<'RETIRO' | 'DELIVERY', { status: OrderStatus; label: string }[]> = {
  RETIRO: [
    { status: 'RECEIVED', label: 'Recibimos tu pedido' },
    { status: 'PREPARING', label: 'Lo estamos preparando' },
    { status: 'READY', label: 'Listo: ya puedes pasar a buscarlo' },
    { status: 'DELIVERED', label: 'Entregado' },
  ],
  DELIVERY: [
    { status: 'RECEIVED', label: 'Recibimos tu pedido' },
    { status: 'PREPARING', label: 'Lo estamos preparando' },
    { status: 'READY', label: 'Listo, esperando al repartidor' },
    { status: 'ON_THE_WAY', label: 'En camino' },
    { status: 'DELIVERED', label: 'Entregado' },
  ],
};

/** Seguimiento de un pedido para llevar: estado en vivo, WhatsApp al local y pago. */
export function Seguimiento() {
  const { token = '' } = useParams();
  const [qs] = useSearchParams();
  const nuevo = qs.get('nuevo') === '1';
  const s = useData(() => api<SeguimientoDTO>(`/public/seguimiento/${token}`, { auth: false }), [token]);
  const { toast, show } = useToast();
  const [payOpen, setPayOpen] = useState(false);

  useRealtime({ qrToken: token }, (event, payload) => {
    if (event === EVENTS.orderUpdated) {
      const o = payload as OrderDTO;
      if (o.status === 'READY' && o.type === 'RETIRO') show('¡Tu pedido está listo! Ya puedes pasar a buscarlo', 'ok');
      if (o.status === 'ON_THE_WAY') show('¡Tu pedido va en camino! 🛵', 'ok');
      if (o.status === 'DELIVERED') show('¡Entregado! Buen provecho', 'ok');
    } else if (event === EVENTS.paymentUpdated) {
      const p = payload as { status: string; rejectReason: string | null };
      if (p.status === 'VERIFIED') show('¡Pago confirmado!', 'ok');
      if (p.status === 'REJECTED') show(`No encontramos tu pago: ${p.rejectReason ?? 'revisa la referencia'}`, 'err');
    }
    s.reload();
  });

  const d = s.data;
  useEffect(() => {
    if (d?.tenant.primaryColor) document.documentElement.style.setProperty('--accent', d.tenant.primaryColor);
    if (d) document.title = `${d.tenant.name} · Tu pedido`;
  }, [d]);

  if (s.loading) return <Cargando pantalla texto="Cargando tu pedido…" />;
  const o = d?.orders[0];
  if (!d || !o) {
    return (
      <div className="auth-wrap">
        <div className="auth-card" style={{ textAlign: 'center' }}>
          <h2>No encontramos este pedido</h2>
          <p className="muted" style={{ marginTop: 8 }}>Revisa el link o escríbele al local.</p>
        </div>
      </div>
    );
  }
  const tipo = o.type === 'DELIVERY' ? 'DELIVERY' : 'RETIRO';
  const pasos = PASOS[tipo];
  const actual = pasos.findIndex((p) => p.status === o.status);
  const e = o.externo;
  const rate = o.rateBsCents || d.tenant.rateBsCents;
  const bill = d.bill;
  const falta = bill.remainingCents - bill.pendingCents;
  const wa = d.whatsapp ? waLink(d.whatsapp, resumenWhatsapp(o, d.tenant.name, rate, token)) : null;

  return (
    <div style={{ maxWidth: 560, margin: '0 auto', padding: '0 16px 60px' }}>
      <header className="hero">
        <div className="row" style={{ gap: 12 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 13, opacity: .9 }}>{d.tenant.name}</div>
            <div style={{ fontSize: 22, fontWeight: 900, letterSpacing: '-.02em' }}>Pedido #{o.number}</div>
            <div style={{ fontSize: 13, opacity: .92, marginTop: 2 }}>{tipo === 'DELIVERY' ? '🛵 Delivery' : '🛍️ Para retirar en el local'}{e?.customerName ? ` · ${e.customerName}` : ''}</div>
          </div>
        </div>
      </header>

      {nuevo && wa && o.status !== 'CANCELLED' && (
        <div className="card" style={{ background: 'var(--teal-bg)', border: 0, marginBottom: 12 }}>
          <b style={{ color: 'var(--teal)', fontSize: 16 }}>¡Pedido recibido! 🎉</b>
          <p className="sm" style={{ marginTop: 4 }}>Mándanos el resumen por WhatsApp para confirmarlo más rápido.</p>
          <a className="btn ok lg block" style={{ marginTop: 10 }} href={wa} target="_blank" rel="noreferrer">Enviar por WhatsApp</a>
        </div>
      )}

      <div className="card">
        {o.status === 'CANCELLED' ? (
          <div className="tag t-red" style={{ textTransform: 'none', fontSize: 13 }}>Pedido cancelado{o.cancelReason ? `: ${o.cancelReason}` : ''}</div>
        ) : (
          <div className="stack" style={{ gap: 8 }}>
            {pasos.map((p, i) => {
              const done = i <= actual;
              const now = i === actual && o.status !== 'DELIVERED';
              return (
                <div key={p.status} className="row" style={{ color: done ? 'var(--tx)' : 'var(--tx3)', fontWeight: 650 }}>
                  <span style={{
                    width: 22, height: 22, borderRadius: '50%', display: 'grid', placeItems: 'center', fontSize: 12, fontWeight: 900, flex: 'none',
                    background: done ? 'var(--teal)' : 'transparent', color: '#fff', border: done ? 0 : '2px solid var(--line2)', animation: now ? 'pulse 1.6s infinite' : undefined,
                  }}>{done ? '✓' : ''}</span>
                  <span style={{ color: now ? 'var(--accent2)' : undefined }}>
                    {p.label}
                    {p.status === 'ON_THE_WAY' && done && e?.driverName ? ` con ${e.driverName.split(' ')[0]}` : ''}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="card" style={{ marginTop: 12 }}>
        <div className="sm">
          {o.items.map((it) => (
            <div key={it.id} className="row" style={{ alignItems: 'flex-start', padding: '3px 0' }}>
              <span style={{ flex: 1 }}>
                {it.qty} × {it.name}
                {it.modifiers.length > 0 && <span className="dim"> · {it.modifiers.map((m) => (m.kind === 'ADD' ? `+${m.name}` : m.name)).join(', ')}</span>}
              </span>
              <span className="num">{fmtUsd(it.totalCents)}</span>
            </div>
          ))}
          {e && e.deliveryFeeCents > 0 && (
            <div className="row" style={{ padding: '3px 0' }}><span style={{ flex: 1 }}>Delivery{e.zoneName ? ` · ${e.zoneName}` : ''}</span><span className="num">{fmtUsd(e.deliveryFeeCents)}</span></div>
          )}
        </div>
        <div className="row" style={{ borderTop: '1px solid var(--line)', marginTop: 8, paddingTop: 8, fontWeight: 800 }}>
          <span style={{ flex: 1 }}>Total</span>
          <span className="num">{fmtUsd(o.totalCents)}{rate > 0 && <span className="dim" style={{ fontWeight: 600 }}> · {fmtBsFromUsd(o.totalCents, rate)}</span>}</span>
        </div>
        {e?.address && <p className="sm muted" style={{ marginTop: 8 }}>📍 {e.address}{e.addressRef ? ` · ${e.addressRef}` : ''}</p>}
        {e?.payNote && <p className="sm muted" style={{ marginTop: 4 }}>💵 {e.payNote}</p>}
      </div>

      {o.status !== 'CANCELLED' && (
        <div className="card" style={{ marginTop: 12 }}>
          {bill.totalCents > 0 && bill.remainingCents === 0 ? (
            <b style={{ color: 'var(--teal)' }}>✓ Pagado</b>
          ) : bill.pendingCents > 0 && falta <= 0 ? (
            <><b>Pago en verificación</b><p className="sm muted">El local está confirmando tu pago.</p></>
          ) : (
            <>
              <div className="row"><b style={{ flex: 1 }}>Por pagar</b><span className="num b">{fmtUsd(Math.max(0, falta))}</span></div>
              <p className="sm muted" style={{ marginTop: 4 }}>
                {tipo === 'DELIVERY' ? 'Puedes pagarle al repartidor o adelantar el pago aquí (pago móvil, transferencia, Zelle…).' : 'Puedes pagar al retirar o adelantar el pago aquí.'}
              </p>
              <button className="btn primary block" style={{ marginTop: 10 }} onClick={() => setPayOpen(true)}>💳 Pagar desde aquí</button>
            </>
          )}
        </div>
      )}

      {o.status === 'DELIVERED' && <div style={{ marginTop: 12 }}><Resena token={token} sessionId={o.sessionId} /></div>}
      {o.status !== 'CANCELLED' && <div style={{ marginTop: 12 }}><TarjetaCliente token={token} recarga={`${o.status}-${bill.remainingCents}`} /></div>}

      <div className="stack" style={{ marginTop: 12 }}>
        {wa && !nuevo && <a className="btn ok block" href={wa} target="_blank" rel="noreferrer">Escribir al local por WhatsApp</a>}
        <Link className="btn block" to={`/p/${d.tenant.slug}`}>Hacer otro pedido</Link>
      </div>

      {payOpen && (
        <PaySheet qrToken={token} onClose={() => setPayOpen(false)}
          onSent={() => { setPayOpen(false); show('Pago enviado. El local lo está verificando…', 'ok'); s.reload(); }} />
      )}
      <Toast toast={toast} />
    </div>
  );
}
