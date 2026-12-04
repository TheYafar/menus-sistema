import { useEffect, useRef, useState } from 'react';
import {
  PAYMENT_METHODS, calcularCobro, fmtBs, fmtUsd, formatCents, parseAmountToCents, restoPara, usdToBsCents, vueltoAuto,
  type BillDTO, type Montos, type PaymentMethodKind,
} from '@mesaqr/shared';
import { api } from '../lib/api';
import { useData } from '../lib/hooks';
import { TarjetaCaja } from './TarjetaSellos';
import { MethodBadge } from './Caja';

/**
 * Cobro en caja — diseño y comportamiento portados de KiosPOS Web (screens/Cobro.tsx):
 * TODAS las formas de pago visibles a la vez, billetes rápidos, "Resto aquí" / "Todo aquí",
 * resumen Total · Cubierto · Falta · Vuelto, y "¿Cómo das el vuelto?" en $ / Bs / $ y Bs.
 * Enter cobra, Esc regresa, F8 pone el resto en la casilla activa.
 * El cálculo es el mismo del servidor (packages/shared/cobro.ts).
 */
const ORDEN: PaymentMethodKind[] = ['EFECTIVO_USD', 'EFECTIVO_BS', 'PAGO_MOVIL', 'PUNTO', 'TRANSFERENCIA', 'ZELLE', 'BINANCE'];
const SUB: Record<PaymentMethodKind, string> = {
  EFECTIVO_USD: 'Dólares en billetes', EFECTIVO_BS: 'Bolívares en billetes', PAGO_MOVIL: 'Bolívares', PUNTO: 'Tarjeta de débito',
  TRANSFERENCIA: 'Bolívares', ZELLE: 'Dólares · +3% IGTF', BINANCE: 'USDT · +3% IGTF',
};
const BILLETES: Partial<Record<PaymentMethodKind, number[]>> = {
  EFECTIVO_USD: [1, 5, 10, 20, 50, 100],
  EFECTIVO_BS: [50, 100, 200, 500],
};
const CON_REF: PaymentMethodKind[] = ['PAGO_MOVIL', 'TRANSFERENCIA', 'ZELLE', 'BINANCE'];

const money = (c: number, cur: 'USD' | 'VES') => (cur === 'USD' ? fmtUsd(c) : fmtBs(c));
const aTexto = (c: number) => (c <= 0 ? '' : formatCents(c));

export function CobroScreen({ tableId, tableName, onBack, onDone }: { tableId: string; tableName: string; onBack: () => void; onDone: (msg: string) => void }) {
  const bill = useData(() => api<BillDTO>(`/tables/${tableId}/bill`), [tableId]);
  const [txt, setTxt] = useState<Partial<Record<PaymentMethodKind, string>>>({});
  const [refs, setRefs] = useState<Partial<Record<PaymentMethodKind, string>>>({});
  const [vModo, setVModo] = useState<'auto' | 'USD' | 'VES' | 'MIXTO'>('auto');
  const [vUsd, setVUsd] = useState('');
  const [foco, setFoco] = useState<PaymentMethodKind>('EFECTIVO_USD');
  const [enviando, setEnviando] = useState(false);
  const [err, setErr] = useState('');
  const primero = useRef<HTMLInputElement>(null);

  const b = bill.data;
  const rate = b?.rateBsCents ?? 0;
  const bps = b?.igtfBps ?? 300;
  const cuenta = b ? b.remainingCents : 0;
  const formas = ORDEN;

  const montos: Montos = Object.fromEntries(formas.map((k) => [k, parseAmountToCents(txt[k] ?? '') ?? 0])) as Montos;
  const e0 = calcularCobro(cuenta, rate, montos, bps);
  const auto = vueltoAuto(e0);
  const modo = vModo === 'auto' ? auto.modo : vModo;
  const dolaresVuelto = modo === 'USD' ? e0.sobraUsdC : modo === 'VES' ? 0
    : Math.min(e0.sobraUsdC, vModo === 'MIXTO' ? Math.round((parseAmountToCents(vUsd) ?? 0) / 100) * 100 : auto.usdC);
  const e = calcularCobro(cuenta, rate, montos, bps, dolaresVuelto);
  const hayVuelto = e.cubre && e.sobraBsC > 0;
  const entrega = e.vueltoUsdC > 0 && e.vueltoBsC > 0 ? `${fmtUsd(e.vueltoUsdC)} + ${fmtBs(e.vueltoBsC)}` : e.vueltoUsdC > 0 ? fmtUsd(e.vueltoUsdC) : fmtBs(e.vueltoBsC);
  const usados = formas.filter((k) => (montos[k] ?? 0) > 0);

  const bloqueo = !b ? 'Cargando la cuenta…'
    : cuenta <= 0 ? 'Esta mesa ya está pagada'
    : b.pendingCents > 0 ? 'Hay pagos por verificar de esta mesa'
    : !e.hayPago ? 'Escribe cuánto pagó el cliente'
    : !e.cubre ? `Faltan ${fmtUsd(e.faltaUsdC)} · ${fmtBs(e.faltaBsC)}`
    : '';
  const valido = !bloqueo && !enviando;

  const set = (k: PaymentMethodKind, v: string) => setTxt((t) => ({ ...t, [k]: v.replace(/[^\d.,]/g, '') }));
  const billete = (k: PaymentMethodKind, n: number) => set(k, aTexto((montos[k] ?? 0) + n * 100)); // suma, como el escritorio
  const limpiar = () => { setTxt({}); setRefs({}); setVModo('auto'); setVUsd(''); };
  const restoDe = (k: PaymentMethodKind) => restoPara(k, cuenta, rate, montos, bps);
  const todoDe = (k: PaymentMethodKind) => restoPara(k, cuenta, rate, {}, bps);
  const accionResto = (k: PaymentMethodKind) => {
    const r = restoDe(k);
    if (r > 0) set(k, aTexto(r));
    else setTxt({ [k]: aTexto(todoDe(k)) });
  };
  const etiquetaResto = (k: PaymentMethodKind) => {
    const r = restoDe(k);
    const cur = montos[k] ?? 0;
    const m = PAYMENT_METHODS[k].currency;
    if (r > 0 && Math.abs(r - cur) <= 0) return { t: '✓ Completo', ok: true };
    if (r > 0) return { t: `Resto aquí · ${money(r, m)}`, ok: false };
    return { t: `Todo aquí · ${money(todoDe(k), m)}`, ok: false };
  };

  async function confirmar() {
    if (!valido) return;
    setEnviando(true); setErr('');
    try {
      await api('/cobros', {
        body: {
          tableId,
          montos: Object.fromEntries(usados.map((k) => [k, montos[k]])),
          vueltoUsdCents: hayVuelto ? e.vueltoUsdC : undefined,
          references: Object.fromEntries(usados.filter((k) => refs[k]).map((k) => [k, refs[k]])),
        },
      });
      onDone(`${tableName} cobrada${hayVuelto ? ` · vuelto ${entrega}` : ''}`);
    } catch (x) { setErr((x as Error).message); setEnviando(false); }
  }

  // Teclado como el escritorio: Enter cobra, Esc regresa, F8 resto en la casilla activa.
  const confirmarRef = useRef(confirmar); confirmarRef.current = confirmar;
  const backRef = useRef(onBack); backRef.current = onBack;
  const restoRef = useRef(() => {}); restoRef.current = () => accionResto(foco);
  useEffect(() => {
    const h = (ev: KeyboardEvent) => {
      if (ev.key === 'Enter') { ev.preventDefault(); confirmarRef.current(); }
      else if (ev.key === 'Escape') { ev.preventDefault(); backRef.current(); }
      else if (ev.key === 'F8') { ev.preventDefault(); restoRef.current(); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);
  useEffect(() => { if (b && window.matchMedia('(min-width:1024px)').matches) primero.current?.focus(); }, [b]);

  const pct = (k: PaymentMethodKind) => {
    const m = montos[k] ?? 0;
    if (m <= 0 || e.totalUsdC <= 0) return 0;
    const enUsd = PAYMENT_METHODS[k].currency === 'USD' ? m : (m * 100) / (rate || 1);
    return Math.min(100, (enUsd / e.totalUsdC) * 100);
  };
  const pasoDolar = (d: number) => {
    const actual = vModo === 'MIXTO' ? Math.floor((parseAmountToCents(vUsd) ?? 0) / 100) : Math.floor(dolaresVuelto / 100);
    const n = Math.min(Math.floor(e0.sobraUsdC / 100), Math.max(0, actual + d));
    setVModo('MIXTO'); setVUsd(String(n));
  };

  return (
    <div className="cobro-screen" role="dialog" aria-modal="true" aria-label={`Cobrar ${tableName}`}>
      <div className="co-head">
        <button className="btn" onClick={onBack}>← Volver <kbd>Esc</kbd></button>
        <div style={{ flex: 1 }}><div className="b" style={{ fontSize: 17 }}>Cobrar · {tableName}</div>
          {b && <div className="xs dim">Tasa Bs {formatCents(rate)}{b.paidCents > 0 && ` · ya pagado ${fmtUsd(b.paidCents)}`}{(b.discountCents ?? 0) > 0 && ` · premio −${fmtUsd(b.discountCents!)}`}</div>}</div>
        <div style={{ textAlign: 'right' }}><div className="num" style={{ fontSize: 22, fontWeight: 900 }}>{fmtUsd(e.totalUsdC)}</div><div className="num xs dim">{fmtBs(e.totalBsC)}</div></div>
      </div>

      <div className="cb3-body">
        <div className="cb3-main">
          {b && <TarjetaCaja tableId={tableId} bill={b} onChange={bill.reload} />}
          {/* Resumen: Total / Cubierto / Falta / Vuelto */}
          <div className="cb3-sum">
            <div className="cb3-cell tot"><span className="k">Total a cobrar</span><b className="num">{fmtUsd(e.totalUsdC)}</b><span className="s num">{fmtBs(e.totalBsC)}{e.igtfC > 0 && ` · IGTF ${fmtUsd(e.igtfC)}`}</span></div>
            <div className="cb3-cell ok"><span className="k">Cubierto</span><b className="num">{fmtUsd(Math.min(e.cubre ? e.totalUsdC : e.cubiertoUsdC, e.totalUsdC))}</b><span className="s">{usados.length === 0 ? 'Sin pagos' : usados.length === 1 ? '1 forma de pago' : `${usados.length} formas de pago`}</span></div>
            <div className={`cb3-cell ${e.cubre ? '' : 'warn'}`}><span className="k">Falta</span><b className="num">{fmtUsd(e.faltaUsdC)}</b><span className="s num">{fmtBs(e.faltaBsC)}</span></div>
            <div className={`cb3-cell ${hayVuelto ? 'info' : ''}`}><span className="k">Vuelto</span><b className="num">{fmtUsd(e.sobraUsdC)}</b><span className="s num">{hayVuelto ? fmtBs(e.sobraBsC) : 'Sale del efectivo'}</span></div>
            <div className="cb3-bar">
              {formas.map((k) => { const w = pct(k); return w > 0 ? <i key={k} style={{ width: `${w}%`, background: PAYMENT_METHODS[k].color }} /> : null; })}
            </div>
          </div>

          {/* TODAS las formas de pago a la vista */}
          <div className="cb3-grid">
            {formas.map((k, i) => {
              const info = PAYMENT_METHODS[k];
              const m = montos[k] ?? 0;
              const er = etiquetaResto(k);
              return (
                <div key={k} className={`cb3-card ${m > 0 ? 'on' : ''}`} style={{ ['--mc' as string]: info.color }}>
                  <div className="cb3-ch">
                    <MethodBadge kind={k} size={34} />
                    <div className="cb3-nm"><b>{info.label}</b><span>{SUB[k]}</span></div>
                    <button className={`cb3-rest ${er.ok ? 'ok' : ''}`} title="Completa lo que falta en esta forma de pago (F8)" onClick={() => accionResto(k)}>
                      {er.t}{foco === k && <kbd>F8</kbd>}
                    </button>
                  </div>
                  <label className="cb3-in">
                    <i>{info.currency === 'USD' ? '$' : 'Bs'}</i>
                    <input ref={i === 0 ? primero : undefined} className="num" inputMode="decimal" placeholder="0,00" value={txt[k] ?? ''}
                      onChange={(ev) => set(k, ev.target.value)} onFocus={(ev) => { ev.target.select(); setFoco(k); }} aria-label={`Monto en ${info.label}`} />
                    {m > 0 && <button className="cb3-clr" aria-label={`Borrar ${info.label}`} onClick={(ev) => { ev.preventDefault(); set(k, ''); }}>✕</button>}
                  </label>
                  {m > 0 && <span className="cb3-eq num">{info.currency === 'USD' ? `= ${fmtBs(usdToBsCents(m, rate))}` : `= ${fmtUsd(Math.round((m * 100) / (rate || 1)))}`}</span>}
                  {CON_REF.includes(k) && m > 0 && (
                    <label className="cb3-ref"><span>Referencia <small>(opcional)</small></span>
                      <input className="num" value={refs[k] ?? ''} onChange={(ev) => setRefs({ ...refs, [k]: ev.target.value.slice(0, 40) })} aria-label={`Referencia ${info.label}`} />
                    </label>
                  )}
                  {BILLETES[k] && (
                    <div className="cb3-bills">
                      {BILLETES[k]!.map((n) => <button key={n} onClick={() => billete(k, n)} aria-label={`Sumar ${info.currency === 'USD' ? '$' : 'Bs '}${n}`}>+{info.currency === 'USD' ? '$' : ''}{n}</button>)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div className="cb3-tip">💵 <div><b>El vuelto sale del efectivo de la gaveta.</b> Pago móvil, punto, transferencia, Zelle y Binance se cobran exactos. “Resto aquí” pone en esa forma lo que falta; si ya está todo cubierto, “Todo aquí” pasa el cobro completo a esa forma.</div></div>
        </div>

        <aside className="cb3-act">
          {hayVuelto && (
            <div className="vz" aria-label="Vuelto">
              <div className="vz-h"><span>Vuelto</span><b className="num">{fmtUsd(e.sobraUsdC)}</b><small className="num">{fmtBs(e.sobraBsC)}</small></div>
              <span className="vz-q">¿Cómo lo das?</span>
              <div className="vz-seg" role="radiogroup" aria-label="Cómo dar el vuelto">
                <button role="radio" aria-checked={modo === 'USD'} className={modo === 'USD' ? 'on' : ''} onClick={() => { setVModo('USD'); }}>Todo en $</button>
                <button role="radio" aria-checked={modo === 'VES'} className={modo === 'VES' ? 'on' : ''} onClick={() => { setVModo('VES'); }}>Todo en Bs</button>
                <button role="radio" aria-checked={modo === 'MIXTO'} className={modo === 'MIXTO' ? 'on' : ''} disabled={e0.sobraUsdC < 100}
                  onClick={() => { setVModo('MIXTO'); setVUsd(String(Math.floor(e0.sobraUsdC / 100))); }}>$ y Bs</button>
              </div>
              {modo === 'MIXTO' && (
                <div className="vz-mix">
                  <span>Dólares en billetes</span>
                  <div className="vz-step">
                    <button onClick={() => pasoDolar(-1)} aria-label="Un dólar menos">−</button>
                    <b className="num">{fmtUsd(e.vueltoUsdC)}</b>
                    <button onClick={() => pasoDolar(1)} aria-label="Un dólar más">+</button>
                  </div>
                </div>
              )}
              <div className="vz-ent"><span>Entregas</span><b className="num">{entrega}</b></div>
              <small className="dim xs">Sale del efectivo de la gaveta{e.vueltoUsdC > 0 && e.vueltoBsC > 0 ? ': dólares en billetes y el resto en bolívares.' : '.'}</small>
            </div>
          )}
          {err && <div className="error">{err}</div>}
          <button className="btn ok lg block cb3-go" disabled={!valido} onClick={confirmar}>
            {enviando ? 'Cobrando…' : bloqueo || <>Cobrar y listo · {fmtUsd(e.totalUsdC)} <kbd>Enter</kbd></>}
          </button>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn" style={{ flex: 1 }} onClick={limpiar}>Limpiar</button>
            <button className="btn" style={{ flex: 1 }} onClick={onBack}>Cancelar</button>
          </div>
        </aside>
      </div>
    </div>
  );
}
