import { useEffect, useState } from 'react';
import { confirmar, preguntar } from '../components/dialogo';
import {
  PAYMENT_METHODS, PAYMENT_STATUS_LABEL, fmtBs, fmtUsd, formatCents, parseAmountToCents, usdToBsCents,
  type Currency, type PaymentDTO, type PaymentMethodKind,
} from '@mesaqr/shared';
import { api } from '../lib/api';
import { useData } from '../lib/hooks';
import { Sheet } from '../components/ui';
import { useAlCambiar, usePanel } from './PanelContext';
import { CobroScreen } from './Cobro';
import { useAuth } from '../auth/AuthContext';

/**
 * Caja y turno — flujo portado de KiosPOS Web (screens/Cuadre.tsx + MovimientosCaja.tsx):
 *  1. Caja cerrada: se abre con el fondo en $ y Bs (con calculadora de billetes).
 *  2. Turno abierto: verificar pagos de las mesas, cobrar mesas, gastos/retiros/ingresos.
 *  3. Cierre por arqueo: se cuenta cada forma de pago y la app dice si cuadra, falta o sobra.
 */

interface Row { kind: PaymentMethodKind; currency: Currency; digital: boolean; expectedCents: number; receivedCents: number; count: number }
interface Shift { id: string; openedAt: string; openingUsdCents: number; openingBsCents: number }
interface Movement { id: string; type: 'GASTO' | 'RETIRO' | 'INGRESO'; currency: Currency; amountCents: number; concept: string; voided: boolean; createdAt: string }
interface Current {
  shift: Shift | null; pending: number; rows?: Row[]; totalUsdCents?: number; igtfUsdCents?: number; count?: number; cobros?: number;
  vueltoUsdCents?: number; vueltoBsCents?: number; expectedUsdCents?: number; expectedBsCents?: number;
  movements?: { type: string; currency: Currency; totalCents: number }[]; movementList?: Movement[];
}

export const fmtMoney = (cents: number, currency: Currency) => (currency === 'USD' ? fmtUsd(cents) : fmtBs(cents));

export function MethodBadge({ kind, size = 34 }: { kind: PaymentMethodKind; size?: number }) {
  const m = PAYMENT_METHODS[kind];
  return (
    <div style={{ width: size, height: size, borderRadius: size * 0.3, background: m.color, color: '#fff', display: 'grid', placeItems: 'center', fontWeight: 900, fontSize: size * 0.32, flex: 'none', boxShadow: `0 4px 10px ${m.color}55` }}>
      {m.short}
    </div>
  );
}

export function Caja() {
  const { payments, show } = usePanel();
  // la caja y los cobros de hoy se piden A LA VEZ (antes los cobros esperaban a la caja)
  const cur = useData(() => api<Current>('/cash/current'), []);
  const history = useData(() => api<PaymentDTO[]>('/payments?status=today'), []);
  useAlCambiar([payments], () => { cur.reload(); history.reload(); });
  const [result, setResult] = useState<CloseResult | null>(null);

  if (result) return <ShiftResult r={result} onDone={() => { setResult(null); cur.reload(); }} />;
  if (cur.loading && !cur.data) return <div className="empty" style={{ border: 0 }}>Cargando caja…</div>;
  if (!cur.data?.shift) return <OpenShift pending={cur.data?.pending ?? 0} onOpened={() => { cur.reload(); show('Caja abierta. ¡Buen turno!', 'ok'); }} />;
  return <OpenView data={cur.data as Required<Current> & { shift: Shift }} history={history} reload={() => { cur.reload(); history.reload(); }} onClosed={setResult} />;
}

// ---------------------------------------------------------------- Caja cerrada
const DENOM: Record<Currency, number[]> = { USD: [100, 50, 20, 10, 5, 2, 1], VES: [500, 200, 100, 50, 20, 10, 5] };

function CalcBilletes({ currency, onClose, onUse }: { currency: Currency; onClose: () => void; onUse: (cents: number) => void }) {
  const [n, setN] = useState<Record<number, string>>({});
  const total = DENOM[currency].reduce((s, d) => s + d * 100 * (parseInt(n[d] || '0', 10) || 0), 0);
  return (
    <Sheet title={`Contar billetes en ${currency === 'USD' ? 'dólares' : 'bolívares'}`} onClose={onClose} center
      footer={<button className="btn primary lg block" onClick={() => onUse(total)}>Usar {fmtMoney(total, currency)}</button>}>
      <div className="stack" style={{ gap: 6 }}>
        {DENOM[currency].map((d) => (
          <div key={d} className="row" style={{ gap: 10 }}>
            <b className="num" style={{ width: 80 }}>{currency === 'USD' ? `$${d}` : `Bs ${d}`}</b>
            <span className="dim">×</span>
            <input className="input num" style={{ width: 90 }} inputMode="numeric" value={n[d] ?? ''} placeholder="0" onChange={(e) => setN({ ...n, [d]: e.target.value.replace(/\D/g, '') })} />
            <span className="num muted" style={{ marginLeft: 'auto' }}>{fmtMoney(d * 100 * (parseInt(n[d] || '0', 10) || 0), currency)}</span>
          </div>
        ))}
      </div>
    </Sheet>
  );
}

function OpenShift({ pending, onOpened }: { pending: number; onOpened: () => void }) {
  const [usd, setUsd] = useState('');
  const [bs, setBs] = useState('');
  const [calc, setCalc] = useState<Currency | null>(null);
  const [err, setErr] = useState('');
  async function abrir() {
    const u = parseAmountToCents(usd || '0');
    const b = parseAmountToCents(bs || '0');
    if (u == null || b == null) return setErr('Revisa los montos (ej: 20 o 1.500,00)');
    try { await api('/cash/open', { body: { openingUsdCents: u, openingBsCents: b } }); onOpened(); }
    catch (e) { setErr((e as Error).message); }
  }
  return (
    <div className="cz-open">
      <div className="stack" style={{ gap: 14 }}>
        <div className="panelbox cz-hero"><span className="ic">🔒</span><div><b style={{ fontSize: 17 }}>La caja está cerrada</b><div className="sm muted">Cuenta el fondo de la gaveta y ábrela para empezar a cobrar.{pending > 0 && <b style={{ color: 'var(--violet)' }}> Hay {pending} pago{pending > 1 ? 's' : ''} de mesas esperando.</b>}</div></div></div>
        <div className="panelbox">
          <b style={{ fontSize: 16 }}>¿Con cuánto abres la gaveta?</b>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12, marginTop: 10 }}>
            {([['USD', usd, setUsd], ['VES', bs, setBs]] as const).map(([c, v, setV]) => (
              <div key={c}>
                <label className="label" style={{ marginTop: 0 }}>Fondo en {c === 'USD' ? 'dólares' : 'bolívares'}</label>
                <div className="row" style={{ gap: 8 }}>
                  <input className="input num" style={{ fontSize: 20, fontWeight: 800 }} inputMode="decimal" placeholder="0,00" value={v} onChange={(e) => setV(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (c === 'VES') abrir(); } }} aria-label={`Fondo en ${c === 'USD' ? 'dólares' : 'bolívares'}`} />
                  <button className="btn" onClick={() => setCalc(c)}>💵 Contar billetes</button>
                </div>
              </div>
            ))}
          </div>
          <p className="xs dim" style={{ marginTop: 8 }}>El fondo es el sencillo para dar vuelto. Se suma una sola vez al cuadre.</p>
          {err && <div className="error" style={{ marginTop: 10 }}>{err}</div>}
          <button className="btn primary lg block" style={{ marginTop: 14 }} onClick={abrir}>✓ Abrir caja</button>
        </div>
      </div>
      <aside className="panelbox">
        <b style={{ fontSize: 16 }}>Así funciona el turno</b>
        <ol className="cz-steps">
          <li><b>1</b><div><strong>Abre con el fondo</strong><span>Cuenta el sencillo que dejas en la gaveta para dar vuelto.</span></div></li>
          <li><b>2</b><div><strong>Cobra y verifica</strong><span>Las mesas pagan desde el teléfono o en caja. Todo se suma solo al turno.</span></div></li>
          <li><b>3</b><div><strong>Cuenta cada forma de pago y cierra</strong><span>La app te dice en cuál cuadra, en cuál falta y en cuál sobra.</span></div></li>
        </ol>
      </aside>
      {calc && <CalcBilletes currency={calc} onClose={() => setCalc(null)} onUse={(t) => { (calc === 'USD' ? setUsd : setBs)(formatCents(t)); setCalc(null); }} />}
    </div>
  );
}

// ---------------------------------------------------------------- Turno abierto
function OpenView({ data, history, reload, onClosed }: { data: Required<Current> & { shift: Shift }; history: ReturnType<typeof useData<PaymentDTO[]>>; reload: () => void; onClosed: (r: CloseResult) => void }) {
  const { payments, tables, fresh, show, reloadPayments, reloadTables } = usePanel();
  const rate = useAuth().tenant?.rateBsCents || 1;
  const [cobrando, setCobrando] = useState<{ id: string; name: string } | null>(null);
  const [mov, setMov] = useState(false);
  const [arqueo, setArqueo] = useState(false);
  const [verifyCash, setVerifyCash] = useState<PaymentDTO | null>(null);
  const [verCapture, setVerCapture] = useState<PaymentDTO | null>(null);

  const s = data;
  const opened = new Date(s.shift.openedAt);
  const fromOtherDay = opened.toDateString() !== new Date().toDateString();
  const digitalUsd = s.rows.filter((r) => r.digital).reduce((t, r) => t + (r.currency === 'USD' ? r.receivedCents : Math.round((r.receivedCents * 100) / rate)), 0);
  const open = tables.filter((t) => t.session);

  async function act(p: PaymentDTO, status: 'verify' | 'reject', body: Record<string, unknown> = {}) {
    try {
      await api(`/payments/${p.id}/${status}`, { method: 'PATCH', body });
      show(status === 'verify' ? `Pago de ${p.tableName} verificado` : `Pago de ${p.tableName} rechazado`, status === 'verify' ? 'ok' : 'err');
      reloadPayments(); // al cambiar los pagos se recargan la caja y los cobros de hoy
    } catch (e) { show((e as Error).message, 'err'); }
  }

  if (cobrando) {
    return <CobroScreen tableId={cobrando.id} tableName={cobrando.name} onBack={() => setCobrando(null)}
      onDone={(msg) => { setCobrando(null); show(msg, 'ok'); reload(); reloadTables(); }} />;
  }

  return (
    <>
      <div className="row" style={{ marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
        <span className="pill ok" style={{ fontSize: 12 }}>● Turno abierto · desde {opened.toLocaleTimeString('es-VE', { hour: 'numeric', minute: '2-digit' })}</span>
        <div className="spacer" />
        <button className="btn" onClick={() => setMov(true)}>± Gasto, retiro o ingreso</button>
        <button className="btn primary" onClick={() => setArqueo(true)}>Cerrar turno</button>
      </div>
      {fromOtherDay && (
        <div className="error" style={{ marginBottom: 12 }}>Este turno está abierto desde el {opened.toLocaleDateString('es-VE', { weekday: 'long', day: 'numeric', month: 'long' })}. Cuenta la gaveta y ciérralo, y abre uno nuevo para hoy: así cada día cuadra por separado.</div>
      )}

      <div className="kpis">
        <div className="kpi" style={{ ['--kc' as string]: 'var(--tx3)' }}><div className="l">Fondo inicial</div><div className="v num">{fmtUsd(s.shift.openingUsdCents)}</div><div className="s num">{fmtBs(s.shift.openingBsCents)}</div></div>
        <div className="kpi" style={{ ['--kc' as string]: 'var(--teal)' }}><div className="l">Cobrado en el turno</div><div className="v num">{fmtUsd(s.totalUsdCents)}</div><div className="s">{s.count} pagos · IGTF {fmtUsd(s.igtfUsdCents)}</div></div>
        <div className="kpi" style={{ ['--kc' as string]: 'var(--blue)' }}><div className="l">Pagos digitales</div><div className="v num">≈ {fmtUsd(digitalUsd)}</div><div className="s">Pago móvil, punto, transferencia, Zelle, Binance</div></div>
        <div className="kpi" style={{ ['--kc' as string]: 'var(--accent)' }}><div className="l">Esperado en gaveta</div><div className="v num">{fmtUsd(s.expectedUsdCents)}</div><div className="s num">{fmtBs(s.expectedBsCents)}</div></div>
      </div>

      <div className="split" style={{ gridTemplateColumns: '1fr 420px' }}>
        <div className="stack">
          <div className="panelbox">
            <div className="row" style={{ marginBottom: 10 }}><b style={{ fontSize: 16 }}>Pagos por verificar</b><span className="tag t-violet">{payments.length}</span></div>
            {!payments.length && <div className="empty">No hay pagos pendientes. Cuando una mesa pague desde su teléfono, aparece aquí con sonido.</div>}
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
                    ) : p.payerName?.startsWith('Repartidor:') ? (
                      <div className="sm muted" style={{ margin: '10px 0' }}>Lo cobró <b>{p.payerName.slice(11).trim()}</b> en la entrega ({m.label.toLowerCase()}). Confírmalo cuando entregue el dinero.</div>
                    ) : (
                      <div className="sm muted" style={{ margin: '10px 0' }}>El cliente pagará con <b>{m.label.toLowerCase()}</b>. Llévale {p.kind === 'PUNTO' ? 'el punto' : 'la cuenta'} a la mesa.</div>
                    )}
                    {p.comprobante && (
                      <button className="capture-mini" onClick={() => setVerCapture(p)} aria-label="Ver el capture del pago">
                        <img src={`/api/payments/${p.id}/comprobante`} alt="" loading="lazy" />
                        <span><b>🧾 Ver capture</b><span className="xs dim">Toca para ampliar</span></span>
                      </button>
                    )}
                    <div className="row" style={{ gap: 8 }}>
                      {p.kind === 'EFECTIVO_USD' || p.kind === 'EFECTIVO_BS'
                        ? <button className="btn ok" style={{ flex: 1 }} onClick={() => setVerifyCash(p)}>Cobrar efectivo</button>
                        : <button className="btn ok" style={{ flex: 1 }} onClick={() => act(p, 'verify')}>✓ {m.remote ? 'Llegó' : 'Cobrado'}</button>}
                      <button className="btn danger" onClick={async () => { const r = await preguntar({ titulo: 'Rechazar el pago', etiqueta: '¿Por qué se rechaza?', valor: 'No llegó', max: 140, aceptar: 'Rechazar', peligro: true, sugerencias: ['No llegó', 'Monto incompleto', 'Referencia no coincide'] }); if (r !== null) act(p, 'reject', { reason: r }); }}>✕ No llegó</button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="panelbox">
            <b style={{ fontSize: 16 }}>Pagos de hoy</b>
            <div className="tscroll"><table className="t" style={{ marginTop: 8 }}>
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
            </table></div>
            {!history.data?.length && <div className="empty" style={{ marginTop: 8 }}>Sin pagos todavía</div>}
          </div>
        </div>

        <div className="stack">
          <div className="panelbox">
            <b style={{ fontSize: 16 }}>Cobrar una mesa</b>
            <p className="xs dim" style={{ marginTop: 2 }}>Efectivo, punto o varias formas de pago a la vez, con vuelto en $ o Bs.</p>
            <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
              {!open.length && <div className="empty" style={{ width: '100%' }}>No hay mesas con consumo</div>}
              {open.map((t) => (
                <button key={t.id} className="btn" onClick={() => setCobrando({ id: t.id, name: t.name })}
                  style={t.session?.status === 'BILL_REQUESTED' ? { borderColor: 'var(--violet)', color: 'var(--violet)' } : undefined}>
                  {t.name} · <span className="num">{fmtUsd(t.session!.totalCents)}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="panelbox">
            <b style={{ fontSize: 16 }}>Debe haber por forma de pago</b>
            <div style={{ marginTop: 8 }}>
              {s.rows.filter((r) => r.expectedCents !== 0 || r.kind.startsWith('EFECTIVO')).map((r) => (
                <div key={r.kind} className="ln" style={{ alignItems: 'center' }}>
                  <span className="row" style={{ gap: 8 }}><MethodBadge kind={r.kind} size={26} />{PAYMENT_METHODS[r.kind].label}{r.count > 0 && <span className="dim xs">({r.count})</span>}</span>
                  <b className="num">{fmtMoney(r.expectedCents, r.currency)}</b>
                </div>
              ))}
            </div>
            {(s.vueltoUsdCents > 0 || s.vueltoBsCents > 0) && <p className="xs dim" style={{ marginTop: 6 }}>Vuelto entregado: {fmtUsd(s.vueltoUsdCents)} + {fmtBs(s.vueltoBsCents)} (ya descontado).</p>}
          </div>

          <div className="panelbox">
            <div className="row"><b style={{ fontSize: 16 }}>Movimientos de caja</b><div className="spacer" /><button className="btn sm" onClick={() => setMov(true)}>+ Agregar</button></div>
            <div style={{ marginTop: 6 }}>
              {!s.movementList.length && <div className="empty">Sin gastos, retiros ni ingresos</div>}
              {s.movementList.map((m) => (
                <div key={m.id} className="ln" style={{ alignItems: 'center', opacity: m.voided ? .45 : 1, textDecoration: m.voided ? 'line-through' : undefined }}>
                  <span className="row" style={{ gap: 6, minWidth: 0 }}>
                    <span className={`tag ${m.type === 'INGRESO' ? 't-teal' : m.type === 'GASTO' ? 't-sun' : 't-red'}`}>{MOV_LABEL[m.type]}</span>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.concept}</span>
                  </span>
                  <span className="row" style={{ gap: 6 }}>
                    <b className="num" style={{ color: m.type === 'INGRESO' ? 'var(--teal)' : 'var(--red)' }}>{m.type === 'INGRESO' ? '+' : '−'}{fmtMoney(m.amountCents, m.currency)}</b>
                    {!m.voided && <button className="btn ghost sm" title="Anular" onClick={async () => { if (!(await confirmar({ titulo: '¿Anular este movimiento?', aceptar: 'Anular', peligro: true }))) return; try { await api(`/cash/movements/${m.id}`, { method: 'DELETE' }); reload(); } catch (e) { show((e as Error).message, 'err'); } }}>✕</button>}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {mov && <MovementSheet onClose={() => setMov(false)} onSaved={() => { setMov(false); reload(); show('Movimiento registrado', 'ok'); }} />}
      {verifyCash && (
        <CashVerifySheet payment={verifyCash} onClose={() => setVerifyCash(null)}
          onConfirm={(received) => { act(verifyCash, 'verify', received != null ? { receivedCents: received } : {}); setVerifyCash(null); }} />
      )}
      {verCapture && (
        <Sheet title={`Capture · ${verCapture.tableName ?? ''}`} onClose={() => setVerCapture(null)}
          footer={<div className="row" style={{ gap: 8 }}>
            <a className="btn lg" href={`/api/payments/${verCapture.id}/comprobante`} target="_blank" rel="noreferrer">Abrir aparte</a>
            <button className="btn primary lg" style={{ flex: 1 }} onClick={() => setVerCapture(null)}>Listo</button>
          </div>}>
          <div className="sm muted" style={{ marginBottom: 8 }}>Referencia que escribió: <b className="num">{verCapture.reference ?? '—'}</b> · {fmtMoney(verCapture.amountCents + verCapture.igtfCents, verCapture.currency)}</div>
          <img src={`/api/payments/${verCapture.id}/comprobante`} alt="Capture del pago" style={{ width: '100%', borderRadius: 12, background: 'var(--s2)' }} />
        </Sheet>
      )}
      {arqueo && <ArqueoSheet data={s} onClose={() => setArqueo(false)} onClosed={(r) => { setArqueo(false); onClosed(r); }} />}
    </>
  );
}

const MOV_LABEL: Record<Movement['type'], string> = { GASTO: 'Gasto', RETIRO: 'Retiro', INGRESO: 'Ingreso' };

function Field({ k, v, big }: { k: string; v: string | null; big?: boolean }) {
  return <div><div className="xs dim">{k}</div><div className="num b" style={{ fontSize: big ? 17 : 13, letterSpacing: big ? '.06em' : undefined }}>{v ?? '—'}</div></div>;
}

function MovementSheet({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [type, setType] = useState<Movement['type']>('GASTO');
  const [currency, setCurrency] = useState<Currency>('USD');
  const [amount, setAmount] = useState('');
  const [concept, setConcept] = useState('');
  const [err, setErr] = useState('');
  async function save() {
    const c = parseAmountToCents(amount);
    if (!c) return setErr('Escribe el monto');
    if (concept.trim().length < 2) return setErr(type === 'INGRESO' ? 'Escribe de dónde viene el dinero' : 'Escribe en qué se usó el dinero');
    try { await api('/cash/movements', { body: { type, currency, amountCents: c, concept: concept.trim() } }); onSaved(); }
    catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet title="Movimiento de caja" onClose={onClose} center footer={<>{err && <div className="error" style={{ marginBottom: 10 }}>{err}</div>}<button className="btn primary lg block" onClick={save}>Registrar</button></>}>
      <div className="row" style={{ gap: 8 }}>
        {(['GASTO', 'RETIRO', 'INGRESO'] as const).map((t) => (
          <button key={t} className={`check ${type === t ? 'on' : ''}`} style={{ flex: 1 }} onClick={() => setType(t)}><span className="box">{type === t ? '✓' : ''}</span>{MOV_LABEL[t]}</button>
        ))}
      </div>
      <p className="xs dim" style={{ marginTop: 6 }}>{type === 'GASTO' ? 'Sale de la gaveta: hielo, gas, un pago menor…' : type === 'RETIRO' ? 'Sale de la gaveta: el dueño se lleva efectivo.' : 'Entra a la gaveta: más sencillo, un préstamo…'}</p>
      <div className="row" style={{ gap: 8, marginTop: 6 }}>
        <div style={{ width: 130 }}><label className="label">Moneda</label><select className="select" value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}><option value="USD">Dólares</option><option value="VES">Bolívares</option></select></div>
        <div style={{ flex: 1 }}><label className="label">Monto</label><input className="input num" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" autoFocus /></div>
      </div>
      <label className="label">{type === 'INGRESO' ? '¿De dónde viene?' : '¿En qué se usó?'}</label>
      <input className="input" value={concept} onChange={(e) => setConcept(e.target.value)} placeholder={type === 'GASTO' ? 'Hielo, gas, bolsas…' : type === 'RETIRO' ? 'Retiro del dueño' : 'Sencillo para vuelto'} />
    </Sheet>
  );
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

// ---------------------------------------------------------------- Cierre por arqueo
type Estado = 'sin-contar' | 'sin-movimiento' | 'cuadra' | 'falta' | 'sobra';
interface CloseResult { arqueo: { kind: PaymentMethodKind; currency: Currency; expectedCents: number; countedCents: number | null; diffCents: number | null }[]; diffUsdCents: number | null; diffBsCents: number | null; shift: { note: string | null; openedAt: string; closedAt: string }; totalUsdCents: number }

function estadoDe(expected: number, counted: number | null): Estado {
  if (counted == null) return expected === 0 ? 'sin-movimiento' : 'sin-contar';
  return counted === expected ? 'cuadra' : counted < expected ? 'falta' : 'sobra';
}
function EstadoPill({ e, diff, cur }: { e: Estado; diff: number; cur: Currency }) {
  if (e === 'cuadra') return <span className="pill ok">✓ Cuadra</span>;
  if (e === 'falta') return <span className="pill late">Falta {fmtMoney(-diff, cur)}</span>;
  if (e === 'sobra') return <span className="pill info">Sobra {fmtMoney(diff, cur)}</span>;
  if (e === 'sin-contar') return <span className="pill soon">Por contar</span>;
  return <span className="pill">Sin movimiento</span>;
}

function ArqueoSheet({ data, onClose, onClosed }: { data: Required<Current> & { shift: Shift }; onClose: () => void; onClosed: (r: CloseResult) => void }) {
  const rows = data.rows.filter((r) => r.expectedCents !== 0 || r.kind.startsWith('EFECTIVO'));
  const [cont, setCont] = useState<Partial<Record<PaymentMethodKind, string>>>({});
  const [obs, setObs] = useState('');
  const [confirmar, setConfirmar] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [calc, setCalc] = useState<{ kind: PaymentMethodKind; currency: Currency } | null>(null);

  const filas = rows.map((r) => {
    const counted = cont[r.kind]?.trim() ? parseAmountToCents(cont[r.kind]!) : null;
    const e = estadoDe(r.expectedCents, counted);
    return { ...r, counted, estado: e, diff: counted == null ? 0 : counted - r.expectedCents };
  });
  const requeridas = filas.filter((f) => f.estado !== 'sin-movimiento' || f.counted != null).length;
  const contadas = filas.filter((f) => f.counted != null).length;
  const porContar = filas.filter((f) => f.estado === 'sin-contar');
  const faltantes = filas.filter((f) => f.estado === 'falta');

  const detalle = (k: PaymentMethodKind) => {
    const movTxt = (cur: Currency) => data.movements.filter((m) => m.currency === cur && m.totalCents > 0)
      .map((m) => ` ${m.type === 'INGRESO' ? '+' : '−'} ${MOV_LABEL[m.type as Movement['type']].toLowerCase()}s ${fmtMoney(m.totalCents, cur)}`).join('');
    const rec = data.rows.find((r) => r.kind === k)?.receivedCents ?? 0;
    if (k === 'EFECTIVO_USD') return `Fondo ${fmtUsd(data.shift.openingUsdCents)} + cobrado ${fmtUsd(rec)} − vuelto ${fmtUsd(data.vueltoUsdCents)}${movTxt('USD')}`;
    if (k === 'EFECTIVO_BS') return `Fondo ${fmtBs(data.shift.openingBsCents)} + cobrado ${fmtBs(rec)} − vuelto ${fmtBs(data.vueltoBsCents)}${movTxt('VES')}`;
    return 'Lo cobrado en el turno: compáralo con el banco o el punto';
  };

  async function cerrar() {
    if (busy) return;
    if (porContar.length && !confirmar) { setConfirmar(true); return; }
    setBusy(true); setErr('');
    try {
      const counted = Object.fromEntries(filas.map((f) => [f.kind, f.counted]));
      onClosed(await api<CloseResult>('/cash/close', { body: { counted, note: obs.trim() || undefined } }));
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  }

  return (
    <Sheet title="Cerrar turno · cuenta cada forma de pago" onClose={onClose} center
      footer={<>
        {confirmar && porContar.length > 0 && <div className="error" style={{ marginBottom: 10 }}>Te falta contar: {porContar.map((f) => PAYMENT_METHODS[f.kind].label).join(', ')}. Cuéntalas o pulsa “Cerrar igual”.</div>}
        {err && <div className="error" style={{ marginBottom: 10 }}>{err}</div>}
        <button className="btn primary lg block" disabled={busy} onClick={cerrar}>{busy ? 'Cerrando…' : confirmar && porContar.length ? 'Cerrar igual' : 'Cerrar turno'}</button>
      </>}>
      <div className="row" style={{ marginBottom: 8 }}>
        <span className="sm muted" style={{ flex: 1 }}>Escribe lo que tienes en la mano. La app te dice si cuadra.</span>
        <span className="xs b">{contadas} de {requeridas} contadas</span>
      </div>
      <div style={{ height: 6, background: 'var(--s3)', borderRadius: 3, overflow: 'hidden', marginBottom: 10 }}><div style={{ width: `${requeridas ? (contadas / requeridas) * 100 : 0}%`, height: '100%', background: 'var(--accent)' }} /></div>
      <div className="arq-row arq-th"><span>Forma de pago</span><span>Debe haber</span><span>Contaste</span><span>Estado</span></div>
      {filas.map((f) => (
        <div key={f.kind} className={`arq-row arq-${f.estado}`}>
          <span className="row" style={{ gap: 8 }}><MethodBadge kind={f.kind} size={28} /><b className="sm">{PAYMENT_METHODS[f.kind].label}</b></span>
          <span><b className="num">{fmtMoney(f.expectedCents, f.currency)}</b><div className="xs dim">{detalle(f.kind)}</div></span>
          <span className="row" style={{ gap: 6 }}>
            <input className="input num" inputMode="decimal" placeholder="0,00" value={cont[f.kind] ?? ''} onChange={(e) => setCont({ ...cont, [f.kind]: e.target.value.replace(/[^\d.,]/g, '') })} aria-label={`Contado en ${PAYMENT_METHODS[f.kind].label}`} />
            {!f.digital && <button className="btn sm" title="Contar billetes" onClick={() => setCalc({ kind: f.kind, currency: f.currency })}>💵</button>}
          </span>
          <span><EstadoPill e={f.estado} diff={f.diff} cur={f.currency} /></span>
        </div>
      ))}
      {faltantes.length > 0 && (
        <div className="error" style={{ marginTop: 10 }}>Revisa antes de cerrar: {faltantes.map((f) => `falta ${fmtMoney(-f.diff, f.currency)} en ${PAYMENT_METHODS[f.kind].label}`).join(' · ')}</div>
      )}
      <label className="label">Observaciones</label>
      <textarea className="textarea" value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Ej: se dio un vuelto de más, faltó un billete…" />
      {calc && <CalcBilletes currency={calc.currency} onClose={() => setCalc(null)} onUse={(t) => { setCont({ ...cont, [calc.kind]: formatCents(t) }); setCalc(null); }} />}
    </Sheet>
  );
}

function ShiftResult({ r, onDone }: { r: CloseResult; onDone: () => void }) {
  const ok = r.arqueo.every((a) => a.diffCents === 0 || (a.countedCents == null && a.expectedCents === 0));
  return (
    <div style={{ maxWidth: 760, margin: '0 auto' }} className="stack">
      <div className="panelbox cz-hero" style={{ borderColor: ok ? 'var(--teal)' : 'var(--red)' }}>
        <span className="ic" style={{ background: ok ? 'var(--teal-bg)' : 'var(--red-bg)' }}>{ok ? '✅' : '⚠️'}</span>
        <div><b style={{ fontSize: 18 }}>Turno cerrado {ok ? '· todo cuadra' : r.arqueo.some((a) => a.diffCents != null && a.diffCents !== 0) ? '· con diferencias' : '· faltó contar'}</b>
          <div className="sm muted">{new Date(r.shift.openedAt).toLocaleString('es-VE')} → {new Date(r.shift.closedAt).toLocaleString('es-VE')} · cobrado {fmtUsd(r.totalUsdCents)}</div></div>
      </div>
      <div className="panelbox">
        <b>Detalle del cierre</b>
        <div className="arq-row arq-th" style={{ marginTop: 8 }}><span>Forma de pago</span><span>Debe haber</span><span>Contado</span><span>Estado</span></div>
        {r.arqueo.map((a) => (
          <div key={a.kind} className={`arq-row arq-${estadoDe(a.expectedCents, a.countedCents)}`}>
            <span className="row" style={{ gap: 8 }}><MethodBadge kind={a.kind} size={26} /><b className="sm">{PAYMENT_METHODS[a.kind].label}</b></span>
            <span className="num">{fmtMoney(a.expectedCents, a.currency)}</span>
            <span className="num">{a.countedCents == null ? '—' : fmtMoney(a.countedCents, a.currency)}</span>
            <span><EstadoPill e={estadoDe(a.expectedCents, a.countedCents)} diff={a.diffCents ?? 0} cur={a.currency} /></span>
          </div>
        ))}
        {r.shift.note && <p className="sm muted" style={{ marginTop: 8 }}>Observaciones: {r.shift.note}</p>}
      </div>
      <div className="row" style={{ gap: 8 }}>
        <button className="btn" style={{ flex: 1 }} onClick={() => window.print()}>🖨 Imprimir cierre</button>
        <button className="btn primary" style={{ flex: 1 }} onClick={onDone}>Listo</button>
      </div>
    </div>
  );
}
