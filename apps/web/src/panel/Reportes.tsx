import { useMemo, useState } from 'react';
import { PAYMENT_METHODS, fmtBs, fmtUsd, formatCents, type Currency, type PaymentMethodKind } from '@mesaqr/shared';
import { api } from '../lib/api';
import { useData } from '../lib/hooks';
import { useAuth } from '../auth/AuthContext';
import { ResenasBox } from './FidelidadAjustes';
import { MethodBadge, fmtMoney } from './Caja';

interface Report {
  desde: string; hasta: string; dias: number;
  ventas: { pedidos: number; totalUsdCents: number; totalBsCents: number; mesasAtendidas: number; ticketPorMesaUsdCents: number; ticketPorPedidoUsdCents: number };
  costos?: { costoUsdCents: number; gananciaUsdCents: number; margenPct: number; coberturaPct: number };
  origen: { qr: { pedidos: number; totalUsdCents: number }; mesonero: { pedidos: number; totalUsdCents: number } };
  porDia: { fecha: string; pedidos: number; totalUsdCents: number; gananciaUsdCents?: number }[];
  porHora: { hora: number; pedidos: number; totalUsdCents: number }[];
  masVendidos: { productId: string; nombre: string; cantidad: number; vendidoUsdCents: number; gananciaUsdCents?: number | null }[];
  cobrado: { totalUsdCents: number; igtfUsdCents: number; pagos: { kind: PaymentMethodKind; currency: Currency; count: number; amountCents: number; appliedUsdCents: number }[] };
  cancelaciones: { pedidos: number; totalUsdCents: number; lista: { number: number; mesa: string | null; totalUsdCents: number; motivo: string | null; por: string | null; fecha: string }[] };
  movimientos: { type: string; currency: Currency; totalCents: number; count: number }[];
  turnos: { id: string; openedAt: string; closedAt: string; diffUsdCents: number | null; diffBsCents: number | null; note: string | null }[];
}

// días de Venezuela (UTC-4)
const hoyVE = () => new Date(Date.now() - 4 * 3600_000).toISOString().slice(0, 10);
const masDias = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
const fechaCorta = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('es-VE', { weekday: 'short', day: 'numeric', month: 'short' });
const fechaLarga = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('es-VE', { day: 'numeric', month: 'long', year: 'numeric' });

type Preset = 'hoy' | 'ayer' | '7' | 'mes' | 'otro';
function rango(p: Preset): [string, string] {
  const h = hoyVE();
  if (p === 'ayer') return [masDias(h, -1), masDias(h, -1)];
  if (p === '7') return [masDias(h, -6), h];
  if (p === 'mes') return [`${h.slice(0, 8)}01`, h];
  return [h, h];
}

const MOV_LABEL: Record<string, string> = { GASTO: 'Gastos', RETIRO: 'Retiros', INGRESO: 'Ingresos' };

/**
 * Evita la "inyección de fórmulas" al abrir el CSV en Excel: un texto que empiece con
 * = + - @ (o tabulador/retorno) se ejecutaría como fórmula. Se le antepone un apóstrofo.
 * Los números (montos con coma) no se tocan.
 */
export function celdaSegura(c: string | number): string {
  const s = String(c);
  if (typeof c === 'number' || /^-?[\d.]+(,\d+)?$/.test(s)) return s;
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

export function Reportes() {
  const { user } = useAuth();
  const isOwner = user?.role === 'OWNER';
  const [preset, setPreset] = useState<Preset>('hoy');
  const [[desde, hasta], setRango] = useState<[string, string]>(rango('hoy'));
  const rep = useData(() => api<Report>(`/reports/sales?desde=${desde}&hasta=${hasta}`), [desde, hasta]);
  const r = rep.data;

  function elegir(p: Preset) {
    setPreset(p);
    if (p !== 'otro') setRango(rango(p));
  }

  function exportar() {
    if (!r) return;
    const filas: (string | number)[][] = [
      ['Reporte de ventas', `${r.desde} a ${r.hasta}`],
      [],
      ['Vendido $', formatCents(r.ventas.totalUsdCents)], ['Vendido Bs', formatCents(r.ventas.totalBsCents)],
      ['Pedidos', r.ventas.pedidos], ['Mesas atendidas', r.ventas.mesasAtendidas], ['Ticket por mesa $', formatCents(r.ventas.ticketPorMesaUsdCents)],
      ['Cobrado $', formatCents(r.cobrado.totalUsdCents)], ['IGTF $', formatCents(r.cobrado.igtfUsdCents)],
      ...(r.costos ? [['Costo $', formatCents(r.costos.costoUsdCents)], ['Ganancia $', formatCents(r.costos.gananciaUsdCents)], ['Margen %', r.costos.margenPct]] : []),
      [],
      ['Producto', 'Cantidad', 'Vendido $', ...(isOwner ? ['Ganancia $'] : [])],
      ...r.masVendidos.map((p) => [p.nombre, p.cantidad, formatCents(p.vendidoUsdCents), ...(isOwner ? [p.gananciaUsdCents == null ? '' : formatCents(p.gananciaUsdCents)] : [])]),
      [],
      ['Forma de pago', 'Pagos', 'Monto', 'Moneda', 'Equivale $'],
      ...r.cobrado.pagos.map((p) => [PAYMENT_METHODS[p.kind].label, p.count, formatCents(p.amountCents), p.currency === 'USD' ? '$' : 'Bs', formatCents(p.appliedUsdCents)]),
      ...(r.porDia.length ? [[], ['Fecha', 'Pedidos', 'Vendido $', ...(isOwner ? ['Ganancia $'] : [])], ...r.porDia.map((d) => [d.fecha, d.pedidos, formatCents(d.totalUsdCents), ...(isOwner ? [formatCents(d.gananciaUsdCents ?? 0)] : [])])] : []),
    ];
    const csv = '﻿' + filas.map((f) => f.map((c) => `"${celdaSegura(c).replace(/"/g, '""')}"`).join(';')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `ventas-${r.desde}-a-${r.hasta}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const serie = useMemo(() => {
    if (!r) return [];
    if (r.porDia.length) return r.porDia.map((d) => ({ key: d.fecha, label: fechaCorta(d.fecha), corto: d.fecha.slice(8), valor: d.totalUsdCents, pedidos: d.pedidos }));
    // por hora: solo el tramo con movimiento (más una hora a cada lado)
    const con = r.porHora.filter((h) => h.pedidos > 0).map((h) => h.hora);
    const a = con.length ? Math.max(0, Math.min(...con) - 1) : 8;
    const b = con.length ? Math.min(23, Math.max(...con) + 1) : 22;
    return r.porHora.filter((h) => h.hora >= a && h.hora <= b).map((h) => ({ key: String(h.hora), label: `${h.hora % 12 || 12}${h.hora < 12 ? ' a. m.' : ' p. m.'}`, corto: `${h.hora % 12 || 12}${h.hora < 12 ? 'a' : 'p'}`, valor: h.totalUsdCents, pedidos: h.pedidos }));
  }, [r]);

  const totalPedidos = r ? r.origen.qr.pedidos + r.origen.mesonero.pedidos : 0;
  const maxPago = r ? Math.max(1, ...r.cobrado.pagos.map((p) => p.appliedUsdCents)) : 1;

  return (
    <>
      <div className="row" style={{ marginBottom: 14, flexWrap: 'wrap', gap: 8 }}>
        <nav className="seg" style={{ background: 'var(--s2)', borderRadius: 12, padding: 3 }} aria-label="Período">
          {([['hoy', 'Hoy'], ['ayer', 'Ayer'], ['7', 'Últimos 7 días'], ['mes', 'Este mes'], ['otro', 'Otro rango']] as [Preset, string][]).map(([k, l]) => (
            <button type="button" key={k} aria-pressed={preset === k} className={preset === k ? 'active' : ''} onClick={() => elegir(k)}>{l}</button>
          ))}
        </nav>
        {preset === 'otro' && (
          <span className="row" style={{ gap: 6 }}>
            <input className="input" type="date" style={{ width: 160 }} value={desde} max={hasta} onChange={(e) => e.target.value && setRango([e.target.value, hasta])} aria-label="Desde" />
            <span className="dim">a</span>
            <input className="input" type="date" style={{ width: 160 }} value={hasta} min={desde} max={hoyVE()} onChange={(e) => e.target.value && setRango([desde, e.target.value])} aria-label="Hasta" />
          </span>
        )}
        <div className="spacer" />
        <span className="sm muted">{desde === hasta ? fechaLarga(desde) : `${fechaLarga(desde)} – ${fechaLarga(hasta)}`}</span>
        <button className="btn" onClick={exportar} disabled={!r}>⬇ Exportar a Excel</button>
      </div>

      {rep.error && <div className="error">{rep.error}</div>}
      {!r ? <div className="empty" style={{ border: 0 }}>Cargando…</div> : (
        <>
          <div className="kpis">
            <div className="kpi" style={{ ['--kc' as string]: 'var(--accent)' }}><div className="l">Vendido</div><div className="v num">{fmtUsd(r.ventas.totalUsdCents)}</div><div className="s num">{fmtBs(r.ventas.totalBsCents)} a la tasa de cada pedido</div></div>
            <div className="kpi" style={{ ['--kc' as string]: 'var(--blue)' }}><div className="l">Pedidos</div><div className="v num">{r.ventas.pedidos}</div><div className="s">{r.ventas.mesasAtendidas} mesas atendidas</div></div>
            <div className="kpi" style={{ ['--kc' as string]: 'var(--violet)' }}><div className="l">Ticket promedio por mesa</div><div className="v num">{fmtUsd(r.ventas.ticketPorMesaUsdCents)}</div><div className="s num">{fmtUsd(r.ventas.ticketPorPedidoUsdCents)} por pedido</div></div>
            <div className="kpi" style={{ ['--kc' as string]: 'var(--teal)' }}><div className="l">Cobrado</div><div className="v num">{fmtUsd(r.cobrado.totalUsdCents)}</div><div className="s num">IGTF cobrado {fmtUsd(r.cobrado.igtfUsdCents)}</div></div>
            {r.costos && (
              <div className="kpi" style={{ ['--kc' as string]: 'var(--teal)' }}>
                <div className="l">Ganancia <span className="tag t-gray" style={{ marginLeft: 4 }}>solo tú</span></div>
                <div className="v num" style={{ color: 'var(--teal)' }}>{fmtUsd(r.costos.gananciaUsdCents)}</div>
                <div className="s num">Margen {String(r.costos.margenPct).replace('.', ',')}% · costo {fmtUsd(r.costos.costoUsdCents)}</div>
              </div>
            )}
          </div>
          {r.costos && r.ventas.totalUsdCents > 0 && r.costos.coberturaPct < 100 && (
            <p className="xs" style={{ margin: '-4px 0 12px', color: '#9a6400' }}>
              La ganancia se calcula con el {r.costos.coberturaPct}% de lo vendido, que tiene sus ingredientes enlazados al inventario. Para que sea exacta, enlaza las recetas de los demás productos en “Menú y precios”.
            </p>
          )}

          <div className="split" style={{ ['--cols' as string]: '1fr 400px' }}>
            <div className="stack">
              <BarChart titulo={r.porDia.length ? 'Venta por día' : 'Venta por hora'} datos={serie} />
              {(user?.role === 'OWNER' || user?.role === 'MANAGER') && <ResenasBox dias={Math.max(1, Math.round((new Date(hasta).getTime() - new Date(desde).getTime()) / 86400_000) + 1)} />}

              <div className="panelbox">
                <div className="row"><b style={{ fontSize: 16 }}>Más vendidos</b><span className="spacer" /><span className="xs dim">por monto vendido</span></div>
                {!r.masVendidos.length ? <div className="empty" style={{ marginTop: 8 }}>Sin ventas en este período</div> : (
                  <div className="tscroll"><table className="t" style={{ marginTop: 6 }}>
                    <thead><tr><th>#</th><th>Producto</th><th style={{ textAlign: 'right' }}>Cantidad</th><th style={{ textAlign: 'right' }}>Vendido</th>{isOwner && <th style={{ textAlign: 'right' }}>Ganancia</th>}</tr></thead>
                    <tbody>
                      {r.masVendidos.map((p, i) => (
                        <tr key={p.productId}>
                          <td className="dim num">{i + 1}</td>
                          <td className="sb">{p.nombre}</td>
                          <td className="num" style={{ textAlign: 'right' }}>{p.cantidad}</td>
                          <td className="num b" style={{ textAlign: 'right' }}>{fmtUsd(p.vendidoUsdCents)}</td>
                          {isOwner && <td className="num" style={{ textAlign: 'right', color: p.gananciaUsdCents == null ? 'var(--tx3)' : 'var(--teal)' }}>{p.gananciaUsdCents == null ? 'sin receta' : fmtUsd(p.gananciaUsdCents)}</td>}
                        </tr>
                      ))}
                    </tbody>
                  </table></div>
                )}
              </div>

              <div className="panelbox">
                <div className="row"><b style={{ fontSize: 16 }}>Cancelaciones</b><span className="tag t-red">{r.cancelaciones.pedidos}</span><span className="spacer" /><span className="num sm muted">{fmtUsd(r.cancelaciones.totalUsdCents)} no vendidos</span></div>
                {!r.cancelaciones.lista.length ? <div className="empty" style={{ marginTop: 8 }}>Ningún pedido cancelado</div> : (
                  <div style={{ marginTop: 6 }}>
                    {r.cancelaciones.lista.map((c) => (
                      <div key={c.number} className="ln">
                        <span><b>#{c.number}</b> {c.mesa && <span className="dim">· {c.mesa}</span>} · “{c.motivo ?? 'sin motivo'}” {c.por && <span className="dim xs">— {c.por.split(' ')[0]}</span>}</span>
                        <span className="num">{fmtUsd(c.totalUsdCents)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="stack">
              <div className="panelbox">
                <b style={{ fontSize: 16 }}>Cómo te pagaron</b>
                {!r.cobrado.pagos.length ? <div className="empty" style={{ marginTop: 8 }}>Sin pagos verificados</div> : (
                  <div className="stack" style={{ gap: 12, marginTop: 10 }}>
                    {r.cobrado.pagos.map((p) => (
                      <div key={p.kind} className="row" style={{ gap: 10 }} title={`${PAYMENT_METHODS[p.kind].label}: ${fmtMoney(p.amountCents, p.currency)} en ${p.count} pago${p.count > 1 ? 's' : ''} · cubre ${fmtUsd(p.appliedUsdCents)}`}>
                        <MethodBadge kind={p.kind} size={30} />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div className="row sm"><span className="sb" style={{ flex: 1 }}>{PAYMENT_METHODS[p.kind].label} <span className="dim xs">({p.count})</span></span><b className="num">{fmtMoney(p.amountCents, p.currency)}</b></div>
                          <div className="rep-bar"><i style={{ width: `${(p.appliedUsdCents / maxPago) * 100}%` }} /></div>
                          <div className="xs dim num" style={{ textAlign: 'right' }}>≈ {fmtUsd(p.appliedUsdCents)} · {r.cobrado.totalUsdCents ? Math.round((p.appliedUsdCents / r.cobrado.totalUsdCents) * 100) : 0}%</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="panelbox">
                <b style={{ fontSize: 16 }}>¿Cómo llegaron los pedidos?</b>
                <div className="row" style={{ gap: 10, marginTop: 10 }}>
                  {([['📱 Por QR (el cliente)', r.origen.qr], ['🍽️ Tomados por mesonero', r.origen.mesonero]] as const).map(([l, o]) => (
                    <div key={l} className="card" style={{ flex: 1, padding: 12 }}>
                      <div className="xs muted sb">{l}</div>
                      <div className="num" style={{ fontSize: 24, fontWeight: 900 }}>{totalPedidos ? Math.round((o.pedidos / totalPedidos) * 100) : 0}%</div>
                      <div className="xs dim num">{o.pedidos} pedido{o.pedidos === 1 ? '' : 's'} · {fmtUsd(o.totalUsdCents)}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="panelbox">
                <b style={{ fontSize: 16 }}>Caja</b>
                <div style={{ marginTop: 6 }}>
                  {r.movimientos.map((m) => (
                    <div key={`${m.type}${m.currency}`} className="ln"><span>{MOV_LABEL[m.type]} <span className="dim xs">({m.count})</span></span><b className="num" style={{ color: m.type === 'INGRESO' ? 'var(--teal)' : 'var(--red)' }}>{m.type === 'INGRESO' ? '+' : '−'}{fmtMoney(m.totalCents, m.currency)}</b></div>
                  ))}
                  {r.turnos.map((t) => {
                    const parte = (d: number | null, f: (c: number) => string, mon: string) =>
                      d == null ? `${mon} sin contar` : d === 0 ? null : `${d > 0 ? 'Sobró' : 'Faltó'} ${f(Math.abs(d))}`;
                    const partes = [parte(t.diffUsdCents, fmtUsd, '$'), parte(t.diffBsCents, fmtBs, 'Bs')].filter(Boolean);
                    const ok = !partes.length;
                    const soloSinContar = partes.every((x) => x!.includes('sin contar'));
                    return (
                      <div key={t.id} className="ln" title={t.note ?? undefined}>
                        <span>Turno cerrado {new Date(t.closedAt).toLocaleString('es-VE', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span>
                        <span className={`pill ${ok ? 'ok' : soloSinContar ? 'soon' : 'late'}`}>{ok ? '✓ Cuadró' : partes.join(' · ')}</span>
                      </div>
                    );
                  })}
                  {!r.movimientos.length && !r.turnos.length && <div className="empty">Sin gastos, retiros ni turnos cerrados</div>}
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </>
  );
}

/**
 * Barras verticales de una sola serie (sin leyenda: el título la nombra).
 * Barras finas con punta redondeada, rejilla tenue, valor al pasar el cursor y vista en tabla.
 */
function BarChart({ titulo, datos }: { titulo: string; datos: { key: string; label: string; corto: string; valor: number; pedidos: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const [tabla, setTabla] = useState(false);
  const W = 720, H = 220, L = 46, B = 26, T = 12;
  const max = Math.max(1, ...datos.map((d) => d.valor));
  const paso = niceStep(max);
  const tope = Math.ceil(max / paso) * paso;
  const ancho = (W - L - 8) / Math.max(1, datos.length);
  const barW = Math.min(36, Math.max(6, ancho * 0.62));
  const y = (v: number) => T + (H - T - B) * (1 - v / tope);
  const total = datos.reduce((s, d) => s + d.valor, 0);
  const pico = datos.reduce((m, d, i) => (d.valor > datos[m].valor ? i : m), 0);
  const ticks = Array.from({ length: Math.round(tope / paso) + 1 }, (_, i) => i * paso);
  const cadaN = Math.ceil(datos.length / 16);

  return (
    <div className="panelbox">
      <div className="row"><b style={{ fontSize: 16 }}>{titulo}</b>
        {total > 0 && <span className="xs dim">· pico: {datos[pico].label} ({fmtUsd(datos[pico].valor)})</span>}
        <span className="spacer" /><button className="btn ghost sm" onClick={() => setTabla(!tabla)}>{tabla ? 'Ver gráfico' : 'Ver tabla'}</button></div>
      {total === 0 ? <div className="empty" style={{ marginTop: 8 }}>Sin ventas en este período</div> : tabla ? (
        <div className="tscroll"><table className="t" style={{ marginTop: 6 }}>
          <thead><tr><th>{titulo.includes('día') ? 'Día' : 'Hora'}</th><th style={{ textAlign: 'right' }}>Pedidos</th><th style={{ textAlign: 'right' }}>Vendido</th></tr></thead>
          <tbody>{datos.map((d) => <tr key={d.key}><td>{d.label}</td><td className="num" style={{ textAlign: 'right' }}>{d.pedidos}</td><td className="num b" style={{ textAlign: 'right' }}>{fmtUsd(d.valor)}</td></tr>)}</tbody>
        </table></div>
      ) : (
        <div style={{ position: 'relative', marginTop: 8 }}>
          <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`${titulo}: total ${fmtUsd(total)}, pico ${datos[pico].label}`} onMouseLeave={() => setHover(null)}>
            {ticks.map((v) => (
              <g key={v}>
                <line x1={L} x2={W - 4} y1={y(v)} y2={y(v)} stroke="var(--line)" strokeWidth={v === 0 ? 1.5 : 1} />
                <text x={L - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="var(--tx3)">${Math.round(v / 100)}</text>
              </g>
            ))}
            {datos.map((d, i) => {
              const cx = L + ancho * i + ancho / 2;
              const top = y(d.valor);
              const h = Math.max(0, H - B - top);
              const r = Math.min(4, barW / 2, h);
              return (
                <g key={d.key} onMouseEnter={() => setHover(i)}>
                  {/* zona de cursor más grande que la barra */}
                  <rect x={cx - ancho / 2} y={T} width={ancho} height={H - T - B} fill="transparent" />
                  {h > 0 && (
                    <path d={`M${cx - barW / 2},${H - B} V${top + r} Q${cx - barW / 2},${top} ${cx - barW / 2 + r},${top} H${cx + barW / 2 - r} Q${cx + barW / 2},${top} ${cx + barW / 2},${top + r} V${H - B} Z`}
                      fill="var(--bar)" opacity={hover == null || hover === i ? 1 : 0.45} />
                  )}
                  {i % cadaN === 0 && <text x={cx} y={H - 8} textAnchor="middle" fontSize="11" fill="var(--tx3)">{d.corto}</text>}
                </g>
              );
            })}
          </svg>
          {hover != null && (
            <div className="rep-tip" style={{ left: `${((L + ancho * hover + ancho / 2) / W) * 100}%` }}>
              <b>{datos[hover].label}</b>
              <div className="num">{fmtUsd(datos[hover].valor)}</div>
              <div className="xs dim">{datos[hover].pedidos} pedido{datos[hover].pedidos === 1 ? '' : 's'}</div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function niceStep(max: number) {
  const raw = max / 4;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}
