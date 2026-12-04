import { useState } from 'react';
import {
  PAYMENT_METHODS, fmtBs, fmtUsd, formatCents, igtfOf, parseAmountToCents, usdToBsCents,
  type BillDTO, type PaymentMethodKind,
} from '@mesaqr/shared';
import { api } from '../lib/api';
import { useData } from '../lib/hooks';
import { Sheet } from '../components/ui';
import { captureComoDataUrl } from '../lib/image';

const money = (cents: number, cur: 'USD' | 'VES') => (cur === 'USD' ? fmtUsd(cents) : fmtBs(cents));

function Copy({ text, label }: { text: string; label?: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button
      className="btn sm"
      style={{ padding: '4px 9px', color: ok ? 'var(--teal)' : 'var(--accent2)', background: ok ? 'var(--teal-bg)' : 'var(--accent-bg)', borderColor: 'transparent' }}
      onClick={() => {
        navigator.clipboard?.writeText(text).catch(() => {});
        setOk(true);
        setTimeout(() => setOk(false), 1500);
      }}
    >
      {ok ? '✓ Copiado' : label ?? 'Copiar'}
    </button>
  );
}

/** Pagar la cuenta desde el teléfono: elige método, ve los datos del local y reporta el pago. */
export function PaySheet({ qrToken, onClose, onSent }: { qrToken: string; onClose: () => void; onSent: () => void }) {
  const bill = useData(() => api<BillDTO>(`/public/t/${qrToken}/bill`, { auth: false }), [qrToken]);
  const [kind, setKind] = useState<PaymentMethodKind | null>(null);
  const [part, setPart] = useState<string | null>(null); // null = pagar todo
  const [f, setF] = useState({ reference: '', payerBank: '', payerPhone: '', payerIdDoc: '', payerName: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [capture, setCapture] = useState<string | null>(null);
  const [leyendo, setLeyendo] = useState(false);

  const b = bill.data;
  if (!b) return <Sheet title="Pagar" onClose={onClose}><div className="empty">{bill.error ?? 'Cargando tu cuenta…'}</div></Sheet>;

  const due = Math.max(0, b.remainingCents - b.pendingCents);
  const partUsd = part != null ? parseAmountToCents(part) : null;
  const payUsd = part != null ? Math.min(partUsd ?? 0, due) : due;
  const info = kind ? PAYMENT_METHODS[kind] : null;
  const details = kind ? b.methods.find((m) => m.kind === kind)?.details ?? {} : {};
  const amount = info ? (info.currency === 'VES' ? usdToBsCents(payUsd, b.rateBsCents) : payUsd) : 0;
  const igtf = info?.igtf ? igtfOf(amount, b.igtfBps) : 0;
  const total = amount + igtf;

  async function send() {
    if (!kind || !info) return;
    if (payUsd <= 0) return setError('Escribe cuánto vas a pagar');
    if (info.remote && f.reference.trim().length < 4) return setError('Escribe la referencia del pago');
    setBusy(true); setError(null);
    try {
      await api(`/public/t/${qrToken}/payments`, {
        auth: false,
        body: {
          kind,
          amountCents: part != null ? amount : undefined,
          comprobante: info.remote && capture ? capture : undefined,
          ...Object.fromEntries(Object.entries(f).filter(([, v]) => v.trim())),
        },
      });
      onSent();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <Sheet
      title="Pagar la cuenta"
      onClose={onClose}
      footer={kind && due > 0 ? (
        <>
          {error && <div className="error" style={{ marginBottom: 10 }}>{error}</div>}
          <button className="btn ok lg block" disabled={busy} onClick={send} style={{ justifyContent: 'space-between' }}>
            <span>{busy ? 'Enviando…' : info!.remote ? 'Ya pagué, enviar a caja' : `Pagaré con ${info!.label.toLowerCase()}`}</span>
            <span className="num">{money(total, info!.currency)}</span>
          </button>
        </>
      ) : undefined}
    >
      <div className="card" style={{ textAlign: 'center', background: 'linear-gradient(135deg, var(--violet-bg), var(--accent-bg))', border: 0 }}>
        <div className="xs sb muted">{b.paidCents || b.pendingCents ? 'FALTA POR PAGAR' : 'TOTAL A PAGAR'}</div>
        <div className="num" style={{ fontSize: 32, fontWeight: 900, letterSpacing: '-.03em' }}>{fmtBs(usdToBsCents(due, b.rateBsCents))}</div>
        <div className="muted num sm">≈ {fmtUsd(due)} · tasa Bs {formatCents(b.rateBsCents)}</div>
        {(b.paidCents > 0 || b.pendingCents > 0) && (
          <div className="row" style={{ justifyContent: 'center', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
            <span className="tag t-gray">Total {fmtUsd(b.totalCents)}</span>
            {b.paidCents > 0 && <span className="tag t-teal">Pagado {fmtUsd(b.paidCents)}</span>}
            {b.pendingCents > 0 && <span className="tag t-violet">Por verificar {fmtUsd(b.pendingCents)}</span>}
          </div>
        )}
      </div>

      {due <= 0 ? (
        <div className="empty" style={{ marginTop: 14 }}>{b.pendingCents > 0 ? 'Tu pago está en verificación. Te avisamos apenas la caja lo confirme.' : 'Tu cuenta está pagada. ¡Gracias!'}</div>
      ) : (
        <>
          <div className="row" style={{ marginTop: 12, gap: 6 }}>
            <button className={`btn sm ${part == null ? 'primary' : ''}`} style={{ flex: 1 }} onClick={() => setPart(null)}>Pagar todo</button>
            <button className={`btn sm ${part != null ? 'primary' : ''}`} style={{ flex: 1 }} onClick={() => setPart(part ?? '')}>Pagar una parte</button>
          </div>
          {part != null && (
            <>
              <label className="label">¿Cuánto vas a pagar? (en $)</label>
              <input className="input num" inputMode="decimal" placeholder={formatCents(Math.round(due / 2))} value={part} onChange={(e) => setPart(e.target.value)} />
              <div className="row" style={{ gap: 6, marginTop: 6 }}>
                {[2, 3, 4].map((n) => <button key={n} className="btn sm" onClick={() => setPart(formatCents(Math.ceil(due / n)))}>Dividir entre {n}</button>)}
              </div>
            </>
          )}

          <label className="label">¿Cómo vas a pagar?</label>
          {!b.methods.length && <div className="empty">El local aún no configuró sus métodos de pago. Pide la cuenta al mesonero.</div>}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            {b.methods.map((m) => {
              const mi = PAYMENT_METHODS[m.kind];
              return (
                <button key={m.kind} className={`check ${kind === m.kind ? 'on' : ''}`} onClick={() => { setKind(m.kind); setError(null); }} style={{ padding: 10 }}>
                  <span style={{ width: 28, height: 28, borderRadius: 9, background: mi.color, color: '#fff', display: 'grid', placeItems: 'center', fontWeight: 900, fontSize: 10, flex: 'none' }}>{mi.short}</span>
                  <span style={{ textAlign: 'left', fontSize: 13 }}>{mi.label}{mi.igtf && <span className="dim xs" style={{ display: 'block', fontWeight: 600 }}>+3% IGTF</span>}</span>
                </button>
              );
            })}
          </div>

          {info && (
            <div className="card" style={{ marginTop: 12 }}>
              {info.remote ? (
                <>
                  <b>1. Paga desde tu {kind === 'BINANCE' ? 'app de Binance' : kind === 'ZELLE' ? 'banco (Zelle)' : 'banco'} a:</b>
                  <div style={{ marginTop: 6 }}>
                    {info.fields.map((fl) => details[fl.key] && (
                      <div key={fl.key} className="ln" style={{ alignItems: 'center' }}>
                        <span className="muted">{fl.label}</span>
                        <span className="row" style={{ gap: 6 }}><b className="num">{details[fl.key]}</b>{fl.key !== 'bank' && fl.key !== 'holder' && <Copy text={details[fl.key].replace(/\s/g, fl.key === 'account' ? '' : ' ')} />}</span>
                      </div>
                    ))}
                    <div className="ln" style={{ alignItems: 'center' }}>
                      <span className="muted">Monto</span>
                      <span className="row" style={{ gap: 6 }}><b className="num" style={{ fontSize: 16 }}>{money(total, info.currency)}</b><Copy text={formatCents(total)} /></span>
                    </div>
                    {igtf > 0 && <div className="xs dim" style={{ textAlign: 'right' }}>Incluye IGTF 3%: {money(igtf, info.currency)}</div>}
                  </div>
                  <b style={{ display: 'block', marginTop: 14 }}>2. Cuéntanos tu pago</b>
                  <label className="label">{kind === 'BINANCE' ? 'ID de la orden' : kind === 'ZELLE' ? 'Número de confirmación' : 'Referencia (últimos 6 dígitos o más)'}</label>
                  <input className="input num" style={{ fontWeight: 800, letterSpacing: '.12em' }} inputMode={kind === 'ZELLE' || kind === 'BINANCE' ? 'text' : 'numeric'} value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} />
                  {(kind === 'PAGO_MOVIL' || kind === 'TRANSFERENCIA') && (
                    <div className="row" style={{ gap: 8 }}>
                      <div style={{ flex: 1 }}><label className="label">Banco de origen</label><input className="input" placeholder="Banesco" value={f.payerBank} onChange={(e) => setF({ ...f, payerBank: e.target.value })} /></div>
                      <div style={{ flex: 1 }}>
                        {kind === 'PAGO_MOVIL'
                          ? (<><label className="label">Tu teléfono</label><input className="input num" inputMode="tel" placeholder="0424-1234567" value={f.payerPhone} onChange={(e) => setF({ ...f, payerPhone: e.target.value })} /></>)
                          : (<><label className="label">Tu cédula</label><input className="input num" placeholder="V-12345678" value={f.payerIdDoc} onChange={(e) => setF({ ...f, payerIdDoc: e.target.value })} /></>)}
                      </div>
                    </div>
                  )}
                  {(kind === 'ZELLE' || kind === 'BINANCE') && (<><label className="label">Nombre del titular</label><input className="input" value={f.payerName} onChange={(e) => setF({ ...f, payerName: e.target.value })} /></>)}
                  <AdjuntarCapture value={capture} leyendo={leyendo}
                    onFile={async (file) => {
                      setLeyendo(true); setError(null);
                      try { setCapture(await captureComoDataUrl(file)); } catch (e) { setError((e as Error).message); } finally { setLeyendo(false); }
                    }}
                    onClear={() => setCapture(null)} />
                </>
              ) : (
                <div className="row" style={{ gap: 10 }}>
                  <span style={{ fontSize: 26 }}>{kind === 'PUNTO' ? '💳' : '💵'}</span>
                  <div><b>Pagas en la mesa</b><div className="sm muted">Avisamos a la caja para que te lleven {kind === 'PUNTO' ? 'el punto de venta' : 'la cuenta y el vuelto'}. Monto: <b className="num">{money(total, info.currency)}</b></div></div>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </Sheet>
  );
}

/** Adjuntar el capture del pago (opcional): la caja lo ve junto a la referencia. */
export function AdjuntarCapture({ value, leyendo, onFile, onClear }: { value: string | null; leyendo: boolean; onFile: (f: File) => void; onClear: () => void }) {
  if (value) {
    return (
      <div className="row" style={{ gap: 10, marginTop: 12, padding: 8, border: '1px solid var(--line)', borderRadius: 12 }}>
        <img src={value} alt="Capture del pago" style={{ width: 52, height: 52, objectFit: 'cover', borderRadius: 8 }} />
        <div style={{ flex: 1 }}><b className="sm">Capture adjunto ✓</b><div className="xs dim">La caja lo verá con tu referencia</div></div>
        <button type="button" className="btn sm ghost" onClick={onClear}>Quitar</button>
      </div>
    );
  }
  return (
    <label className="btn block" style={{ marginTop: 12, cursor: 'pointer' }}>
      {leyendo ? 'Preparando imagen…' : <>📎 Adjuntar capture <span className="dim" style={{ fontWeight: 400 }}>(opcional)</span></>}
      <input type="file" accept="image/*" hidden disabled={leyendo}
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f); }} />
    </label>
  );
}
