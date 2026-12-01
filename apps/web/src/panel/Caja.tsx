import { useEffect, useState } from 'react';
import {
  PAYMENT_KINDS, PAYMENT_METHODS, PAYMENT_STATUS_LABEL, fmtBs, fmtUsd, formatCents, igtfOf, parseAmountToCents, usdToBsCents,
  type BillDTO, type PaymentDTO, type PaymentMethodKind,
} from '@mesaqr/shared';
import { api } from '../lib/api';
import { useData } from '../lib/hooks';
import { Sheet } from '../components/ui';
import { usePanel } from './PanelContext';

interface CashSummary {
  shift: { id: string; openedAt: string; openingUsdCents: number; openingBsCents: number } | null;
  since: string; pending: number; count: number; totalUsdCents: number; igtfUsdCents: number;
  cashUsdCents: number; cashBsCents: number; expectedUsdCents: number; expectedBsCents: number;
  byKind: { kind: PaymentMethodKind; count: number; amountCents: number; igtfCents: number; appliedUsdCents: number }[];
}

export const fmtMoney = (cents: number, currency: 'USD' | 'VES') => (currency === 'USD' ? fmtUsd(cents) : fmtBs(cents));

export function MethodBadge({ kind, size = 34 }: { kind: PaymentMethodKind; size?: number }) {
  const m = PAYMENT_METHODS[kind];
  return (
    <div style={{ width: size, height: size, borderRadius: size * 0.3, background: m.color, color: '#fff', display: 'grid', placeItems: 'center', fontWeight: 900, fontSize: size * 0.32, flex: 'none', boxShadow: `0 4px 10px ${m.color}55` }}>
      {m.short}
    </div>
  );
}

export function Caja() {
  const { payments, tables, fresh, show, reloadPayments } = usePanel();
  const summary = useData(() => api<CashSummary>('/cash/current'), []);
  const history = useData(() => api<PaymentDTO[]>('/payments?status=today'), []);
  const [charging, setCharging] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  const [verifyCash, setVerifyCash] = useState<PaymentDTO | null>(null);

  // recargar resumen e historial cuando cambian los pagos
  useEffect(() => { summary.reload(); history.reload(); }, [payments]); // eslint-disable-line react-hooks/exhaustive-deps

  async function act(p: PaymentDTO, status: 'verify' | 'reject', body: Record<string, unknown> = {}) {
    try {
      await api(`/payments/${p.id}/${status}`, { method: 'PATCH', body });
      show(status === 'verify' ? `Pago de ${p.tableName} verificado` : `Pago de ${p.tableName} rechazado`, status === 'verify' ? 'ok' : 'err');
      reloadPayments(); summary.reload(); history.reload();
    } catch (e) { show((e as Error).message, 'err'); }
  }

  async function openShift() {
    const usd = parseAmountToCents(prompt('Fondo inicial en dólares (efectivo)', '0') ?? '') ?? 0;
    const bs = parseAmountToCents(prompt('Fondo inicial en bolívares (efectivo)', '0') ?? '') ?? 0;
    try { await api('/cash/open', { body: { openingUsdCents: usd, openingBsCents: bs } }); summary.reload(); show('Caja abierta', 'ok'); }
    catch (e) { show((e as Error).message, 'err'); }
  }

  const s = summary.data;
  const open = tables.filter((t) => t.session);
  const maxKind = Math.max(1, ...(s?.byKind.map((k) => k.appliedUsdCents) ?? [1]));

  return (
    <>
      <div className="row" style={{ marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
        {s?.shift ? (
          <span className="tag t-teal" style={{ fontSize: 12, padding: '6px 10px' }}>● Caja abierta desde {new Date(s.shift.openedAt).toLocaleTimeString('es-VE', { hour: 'numeric', minute: '2-digit' })}</span>
        ) : (
          <span className="tag t-gray" style={{ fontSize: 12, padding: '6px 10px' }}>Caja sin abrir · mostrando lo de hoy</span>
        )}
        <div className="spacer" />
        {s?.shift ? <button className="btn" onClick={() => setClosing(true)}>Cerrar caja</button> : <button className="btn primary" onClick={openShift}>Abrir caja</button>}
      </div>

      <div className="kpis">
        <div className="kpi" style={{ ['--kc' as string]: 'var(--teal)' }}><div className="l">Cobrado</div><div className="v num">{fmtUsd(s?.totalUsdCents ?? 0)}</div><div className="s">{s?.count ?? 0} pagos verificados</div></div>
        <div className="kpi" style={{ ['--kc' as string]: 'var(--violet)' }}><div className="l">Por verificar</div><div className="v num" style={{ color: payments.length ? 'var(--violet)' : undefined }}>{payments.length}</div><div className="s">Reportados por las mesas</div></div>
        <div className="kpi" style={{ ['--kc' as string]: '#12B886' }}><div className="l">Efectivo esperado</div><div className="v num">{fmtUsd(s?.expectedUsdCents ?? 0)}</div><div className="s num">{fmtBs(s?.expectedBsCents ?? 0)}</div></div>
        <div className="kpi" style={{ ['--kc' as string]: 'var(--sun)' }}><div className="l">IGTF cobrado (3%)</div><div className="v num">{fmtUsd(s?.igtfUsdCents ?? 0)}</div><div className="s">En pagos en divisas</div></div>
      </div>

      <div className="split" style={{ gridTemplateColumns: '1fr 420px' }}>
        <div className="stack">
          <div className="panelbox">
            <div className="row" style={{ marginBottom: 10 }}><b style={{ fontSize: 16 }}>Pagos por verificar</b><span className="tag t-violet">{payments.length}</span></div>
            {!payments.length && <div className="empty">No hay pagos pendientes. Cuando una mesa pague, aparece aquí con sonido.</div>}
            <div className="stack">
              {payments.map((p) => {
                const m = PAYMENT_METHODS[p.kind];
                return (
                  <div key={p.id} className={`card ${fresh.has(p.id) ? 'ticket fresh' : ''}`} style={{ borderLeft: `5px solid ${m.color}` }}>
                    <div className="row" style={{ gap: 12 }}>
                      <MethodBadge kind={p.kind} />
                      <div style={{ flex: 1 }}>
                        <div className="b" style={{ fontSize: 15 }}>{p.tableName} · {m.label}</div>
                        <div className="xs dim">hace {Math.max(0, Math.round((Date.now() - new Date(p.createdAt).getTime()) / 60000))} min · tasa {formatCents(p.rateBsCents)}</div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <div className="num b" style={{ fontSize: 19 }}>{fmtMoney(p.amountCents + p.igtfCents, p.currency)}</div>
                        <div className="xs dim num">{p.igtfCents ? `incluye IGTF ${fmtMoney(p.igtfCents, p.currency)} · ` : ''}cubre {fmtUsd(p.appliedUsdCents)}</div>
                      </div>
                    </div>
                    {m.remote ? (
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 8, background: 'var(--s2)', borderRadius: 12, padding: 10, margin: '10px 0' }}>
                        <Field k="Referencia" v={p.reference} big />
                        {p.payerBank && <Field k="Banco origen" v={p.payerBank} />}
                        {p.payerPhone && <Field k="Teléfono" v={p.payerPhone} />}
                        {p.payerIdDoc && <Field k="Cédula" v={p.payerIdDoc} />}
                        {p.payerName && <Field k="Titular" v={p.payerName} />}
                      </div>
                    ) : (
                      <div className="sm muted" style={{ margin: '10px 0' }}>El cliente pagará con <b>{m.label.toLowerCase()}</b>. Llévale {p.kind === 'PUNTO' ? 'el punto' : 'la cuenta'} a la mesa.</div>
                    )}
                    <div className="row" style={{ gap: 8 }}>
                      {p.kind === 'EFECTIVO_USD' || p.kind === 'EFECTIVO_BS' ? (
                        <button className="btn ok" style={{ flex: 1 }} onClick={() => setVerifyCash(p)}>Cobrar efectivo</button>
                      ) : (
                        <button className="btn ok" style={{ flex: 1 }} onClick={() => act(p, 'verify')}>✓ {m.remote ? 'Llegó' : 'Cobrado'}</button>
                      )}
                      <button className="btn danger" onClick={() => { const r = prompt('¿Por qué se rechaza?', 'No llegó'); if (r !== null) act(p, 'reject', { reason: r }); }}>✕ No llegó</button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="panelbox">
            <b style={{ fontSize: 16 }}>Movimientos de hoy</b>
            <table className="t" style={{ marginTop: 8 }}>
              <thead><tr><th>Hora</th><th>Mesa</th><th>Método</th><th>Monto</th><th>Referencia</th><th>Estado</th></tr></thead>
              <tbody>
                {history.data?.slice(0, 30).map((p) => (
                  <tr key={p.id}>
                    <td className="num dim">{new Date(p.createdAt).toLocaleTimeString('es-VE', { hour: 'numeric', minute: '2-digit' })}</td>
                    <td className="sb">{p.tableName}</td>
                    <td><span className="row" style={{ gap: 6 }}><MethodBadge kind={p.kind} size={22} />{PAYMENT_METHODS[p.kind].label}</span></td>
                    <td className="num b">{fmtMoney(p.amountCents + p.igtfCents, p.currency)}</td>
                    <td className="num dim">{p.reference ?? '—'}</td>
                    <td><span className={`tag ${p.status === 'VERIFIED' ? 't-teal' : p.status === 'REJECTED' ? 't-red' : 't-violet'}`}>{PAYMENT_STATUS_LABEL[p.status]}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!history.data?.length && <div className="empty" style={{ marginTop: 8 }}>Sin movimientos todavía</div>}
          </div>
        </div>

        <div className="stack">
          <div className="panelbox">
            <b style={{ fontSize: 16 }}>Cobrar una mesa</b>
            <p className="xs dim" style={{ marginTop: 2 }}>Para pagos que recibes tú en caja (efectivo, punto o cualquier otro).</p>
            <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
              {!open.length && <div className="empty" style={{ width: '100%' }}>No hay mesas con consumo</div>}
              {open.map((t) => (
                <button key={t.id} className="btn" onClick={() => setCharging(t.id)} style={t.session?.status === 'BILL_REQUESTED' ? { borderColor: 'var(--violet)', color: 'var(--violet)' } : undefined}>
                  {t.name} · <span className="num">{fmtUsd(t.session!.totalCents)}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="panelbox">
            <b style={{ fontSize: 16 }}>Por método de pago</b>
            <div className="stack" style={{ gap: 10, marginTop: 10 }}>
              {s?.byKind.map((k) => {
                const m = PAYMENT_METHODS[k.kind];
                return (
                  <div key={k.kind} className="row" style={{ gap: 10 }}>
                    <MethodBadge kind={k.kind} size={30} />
                    <div style={{ flex: 1 }}>
                      <div className="row sm"><span className="sb" style={{ flex: 1 }}>{m.label}</span><span className="num b">{fmtMoney(k.amountCents + k.igtfCents, m.currency)}</span></div>
                      <div style={{ height: 6, background: 'var(--s3)', borderRadius: 3, marginTop: 4, overflow: 'hidden' }}><div style={{ width: `${(k.appliedUsdCents / maxKind) * 100}%`, height: '100%', background: m.color, borderRadius: 3 }} /></div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {charging && <ChargeSheet tableId={charging} onClose={() => setCharging(null)} onDone={() => { setCharging(null); summary.reload(); history.reload(); }} />}
      {verifyCash && (
        <CashVerifySheet payment={verifyCash} onClose={() => setVerifyCash(null)}
          onConfirm={(received) => { act(verifyCash, 'verify', received != null ? { receivedCents: received } : {}); setVerifyCash(null); }} />
      )}
      {closing && s && <CloseShiftSheet summary={s} onClose={() => setClosing(false)} onDone={() => { setClosing(false); summary.reload(); }} />}
    </>
  );
}

function Field({ k, v, big }: { k: string; v: string | null; big?: boolean }) {
  return <div><div className="xs dim">{k}</div><div className="num b" style={{ fontSize: big ? 17 : 13, letterSpacing: big ? '.06em' : undefined }}>{v ?? '—'}</div></div>;
}

function CashVerifySheet({ payment, onClose, onConfirm }: { payment: PaymentDTO; onClose: () => void; onConfirm: (received: number | null) => void }) {
  const total = payment.amountCents + payment.igtfCents;
  const [rec, setRec] = useState(formatCents(total));
  const received = parseAmountToCents(rec);
  const change = received != null ? received - total : null;
  return (
    <Sheet title={`Cobrar efectivo · ${payment.tableName}`} onClose={onClose} center
      footer={<button className="btn ok lg block" disabled={change == null || change < 0} onClick={() => onConfirm(received)}>Confirmar cobro</button>}>
      <div className="num" style={{ fontSize: 28, fontWeight: 800 }}>{fmtMoney(total, payment.currency)}</div>
      {payment.igtfCents > 0 && <div className="xs dim">Incluye IGTF {fmtMoney(payment.igtfCents, payment.currency)}</div>}
      <label className="label">¿Cuánto te entregó?</label>
      <input className="input num" inputMode="decimal" value={rec} onChange={(e) => setRec(e.target.value)} />
      {change != null && (
        <div className="card" style={{ marginTop: 12, background: change < 0 ? 'var(--red-bg)' : 'var(--teal-bg)', border: 0 }}>
          <div className="xs b" style={{ color: change < 0 ? 'var(--red)' : 'var(--teal)' }}>{change < 0 ? 'FALTA' : 'VUELTO'}</div>
          <div className="num b" style={{ fontSize: 22 }}>{fmtMoney(Math.abs(change), payment.currency)}</div>
          {change > 0 && payment.currency === 'USD' && <div className="xs dim num">≈ {fmtBs(usdToBsCents(change, payment.rateBsCents))} si das el vuelto en bolívares</div>}
        </div>
      )}
    </Sheet>
  );
}

function ChargeSheet({ tableId, onClose, onDone }: { tableId: string; onClose: () => void; onDone: () => void }) {
  const { show, tables } = usePanel();
  const bill = useData(() => api<BillDTO>(`/tables/${tableId}/bill`), [tableId]);
  const [kind, setKind] = useState<PaymentMethodKind>('EFECTIVO_USD');
  const [amount, setAmount] = useState('');
  const [rec, setRec] = useState('');
  const [ref, setRef] = useState('');
  const [busy, setBusy] = useState(false);
  const table = tables.find((t) => t.id === tableId);
  const b = bill.data;
  const m = PAYMENT_METHODS[kind];
  const due = b ? b.remainingCents : 0;
  const defAmount = b ? (m.currency === 'USD' ? due : usdToBsCents(due, b.rateBsCents)) : 0;
  const amt = amount.trim() ? parseAmountToCents(amount) : defAmount;
  const igtf = amt != null && m.igtf && b ? igtfOf(amt, b.igtfBps) : 0;
  const received = rec.trim() ? parseAmountToCents(rec) : null;

  async function charge() {
    if (amt == null || amt <= 0) return show('Monto inválido', 'err');
    setBusy(true);
    try {
      await api('/payments', { body: { tableId, kind, amountCents: amt, reference: ref.trim() || undefined, receivedCents: received ?? undefined } });
      show('Pago registrado', 'ok');
      onDone();
    } catch (e) { show((e as Error).message, 'err'); } finally { setBusy(false); }
  }

  return (
    <Sheet title={`Cobrar ${table?.name ?? ''}`} onClose={onClose} center
      footer={<button className="btn ok lg block" disabled={busy || !b || due <= 0} onClick={charge}>Registrar pago · {amt != null ? fmtMoney(amt + igtf, m.currency) : '—'}</button>}>
      {b && (
        <div className="row" style={{ background: 'var(--s2)', borderRadius: 14, padding: 12, marginBottom: 12 }}>
          <div style={{ flex: 1 }}><div className="xs dim">Total</div><div className="num b">{fmtUsd(b.totalCents)}</div></div>
          <div style={{ flex: 1 }}><div className="xs dim">Pagado</div><div className="num b" style={{ color: 'var(--teal)' }}>{fmtUsd(b.paidCents)}</div></div>
          <div style={{ flex: 1 }}><div className="xs dim">Falta</div><div className="num b" style={{ fontSize: 20 }}>{fmtUsd(due)}</div><div className="xs dim num">{fmtBs(usdToBsCents(due, b.rateBsCents))}</div></div>
        </div>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 8 }}>
        {PAYMENT_KINDS.map((k) => (
          <button key={k} className={`check ${kind === k ? 'on' : ''}`} onClick={() => { setKind(k); setAmount(''); setRec(''); }}>
            <MethodBadge kind={k} size={26} /><span className="sm">{PAYMENT_METHODS[k].label}</span>
          </button>
        ))}
      </div>
      <label className="label">Monto en {m.currency === 'USD' ? 'dólares' : 'bolívares'} (vacío = todo lo que falta)</label>
      <input className="input num" inputMode="decimal" placeholder={formatCents(defAmount)} value={amount} onChange={(e) => setAmount(e.target.value)} />
      {igtf > 0 && <div className="xs" style={{ marginTop: 6, color: 'var(--accent2)' }}>+ IGTF 3%: {fmtMoney(igtf, m.currency)}</div>}
      {(kind === 'EFECTIVO_USD' || kind === 'EFECTIVO_BS') && (
        <>
          <label className="label">¿Cuánto te entregó? (para calcular el vuelto)</label>
          <input className="input num" inputMode="decimal" value={rec} onChange={(e) => setRec(e.target.value)} />
          {received != null && amt != null && <div className="sb" style={{ marginTop: 6, color: received - amt - igtf < 0 ? 'var(--red)' : 'var(--teal)' }}>Vuelto: {fmtMoney(received - amt - igtf, m.currency)}</div>}
        </>
      )}
      {m.remote && (<><label className="label">Referencia</label><input className="input num" value={ref} onChange={(e) => setRef(e.target.value)} /></>)}
    </Sheet>
  );
}

function CloseShiftSheet({ summary, onClose, onDone }: { summary: CashSummary; onClose: () => void; onDone: () => void }) {
  const { show } = usePanel();
  const [usd, setUsd] = useState('');
  const [bs, setBs] = useState('');
  const [result, setResult] = useState<{ diffUsdCents: number; diffBsCents: number } | null>(null);
  async function close() {
    const u = parseAmountToCents(usd || '0');
    const b = parseAmountToCents(bs || '0');
    if (u == null || b == null) return show('Montos inválidos', 'err');
    try { setResult(await api('/cash/close', { body: { countedUsdCents: u, countedBsCents: b } })); show('Caja cerrada', 'ok'); }
    catch (e) { show((e as Error).message, 'err'); }
  }
  return (
    <Sheet title="Cierre de caja" onClose={result ? onDone : onClose} center
      footer={result ? <button className="btn primary lg block" onClick={onDone}>Listo</button> : <button className="btn primary lg block" onClick={close}>Cerrar caja</button>}>
      <div className="row" style={{ gap: 10 }}>
        <div className="card" style={{ flex: 1 }}><div className="xs dim">Efectivo $ esperado</div><div className="num b" style={{ fontSize: 20 }}>{fmtUsd(summary.expectedUsdCents)}</div></div>
        <div className="card" style={{ flex: 1 }}><div className="xs dim">Efectivo Bs esperado</div><div className="num b" style={{ fontSize: 20 }}>{fmtBs(summary.expectedBsCents)}</div></div>
      </div>
      {!result ? (
        <>
          <label className="label">Efectivo en dólares contado</label>
          <input className="input num" inputMode="decimal" value={usd} onChange={(e) => setUsd(e.target.value)} />
          <label className="label">Efectivo en bolívares contado</label>
          <input className="input num" inputMode="decimal" value={bs} onChange={(e) => setBs(e.target.value)} />
        </>
      ) : (
        <div className="stack" style={{ marginTop: 12 }}>
          {[['Dólares', result.diffUsdCents, 'USD'], ['Bolívares', result.diffBsCents, 'VES']].map(([label, d, cur]) => (
            <div key={label as string} className="card row" style={{ background: d === 0 ? 'var(--teal-bg)' : 'var(--red-bg)', border: 0 }}>
              <b style={{ flex: 1 }}>{label}</b>
              <span className="num b" style={{ color: d === 0 ? 'var(--teal)' : 'var(--red)' }}>
                {d === 0 ? 'Cuadra ✓' : `${(d as number) > 0 ? 'Sobra' : 'Falta'} ${fmtMoney(Math.abs(d as number), cur as 'USD' | 'VES')}`}
              </span>
            </div>
          ))}
        </div>
      )}
    </Sheet>
  );
}
