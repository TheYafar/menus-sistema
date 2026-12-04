import { useState } from 'react';
import { fmtUsd, formatCents, parseAmountToCents, type PagoRepartidoresDTO, type RepartidorCuentaDTO } from '@mesaqr/shared';
import { api } from '../lib/api';
import { useData } from '../lib/hooks';
import { Sheet } from '../components/ui';
import { confirmar, preguntar } from '../components/dialogo';
import { useAuth } from '../auth/AuthContext';
import { usePanel } from './PanelContext';

const fecha = (iso: string | null) => iso
  ? new Date(iso).toLocaleString('es-VE', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
  : '—';

/** Cuánto se le debe a cada repartidor por sus entregas, y pagarle. */
export function PagoRepartidores() {
  const { show } = usePanel();
  const { user } = useAuth();
  const esAdmin = user?.role === 'OWNER' || user?.role === 'MANAGER';
  const data = useData(() => api<PagoRepartidoresDTO>('/repartidores/pagos'), []);
  const [pagando, setPagando] = useState<RepartidorCuentaDTO | null>(null);
  const [abierto, setAbierto] = useState<string | null>(null);

  async function corregir(orderId: string, actual: number) {
    const v = await preguntar({ titulo: 'Lo que gana por esta entrega', etiqueta: 'Monto en $', valor: formatCents(actual), aceptar: 'Guardar', max: 12 });
    if (v == null) return;
    const c = parseAmountToCents(v);
    if (c == null) return show('Monto inválido', 'err');
    try { await api(`/repartidores/entregas/${orderId}`, { method: 'PATCH', body: { driverPayCents: c } }); data.reload(); }
    catch (e) { show((e as Error).message, 'err'); }
  }
  async function deshacer(id: string, nombre: string) {
    if (!(await confirmar({ titulo: `¿Deshacer el pago a ${nombre}?`, texto: 'Sus entregas vuelven a quedar por pagar y, si salió de la gaveta, el gasto se anula.', aceptar: 'Deshacer', peligro: true }))) return;
    try { await api(`/repartidores/liquidaciones/${id}`, { method: 'DELETE' }); data.reload(); show('Pago deshecho', 'ok'); }
    catch (e) { show((e as Error).message, 'err'); }
  }

  const d = data.data;
  if (!d) return <div className="empty">{data.error ?? 'Cargando…'}</div>;
  const total = d.porPagar.reduce((s, c) => s + c.totalCents, 0);

  return (
    <>
      <div className="kpis" style={{ marginBottom: 12 }}>
        <div className="kpi"><div className="l">Por pagar a repartidores</div><div className="v num">{fmtUsd(total)}</div><div className="s">{d.porPagar.reduce((s, c) => s + c.entregas.length, 0)} entregas sin pagar</div></div>
      </div>
      {!d.porPagar.length && <div className="empty">No tienes repartidores. Créalos en Ajustes → Equipo con el rol “Repartidor”.</div>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 330px), 1fr))', gap: 10 }}>
        {d.porPagar.map((c) => (
          <div key={c.driverId} className="card">
            <div className="row" style={{ gap: 10 }}>
              <span style={{ fontSize: 24 }} aria-hidden="true">🛵</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <b>{c.driverName}</b>{!c.active && <span className="tag" style={{ marginLeft: 6 }}>inactivo</span>}
                <div className="xs dim">{c.entregas.length ? `${c.entregas.length} ${c.entregas.length === 1 ? 'entrega' : 'entregas'} sin pagar` : 'Al día'}</div>
              </div>
              <div className="num b" style={{ fontSize: 20 }}>{fmtUsd(c.totalCents)}</div>
            </div>
            {c.entregas.length > 0 && (
              <>
                <button className="btn sm ghost" style={{ marginTop: 8 }} aria-expanded={abierto === c.driverId} onClick={() => setAbierto(abierto === c.driverId ? null : c.driverId)}>
                  {abierto === c.driverId ? 'Ocultar entregas' : 'Ver entregas'}
                </button>
                {abierto === c.driverId && (
                  <div className="stack" style={{ gap: 4, marginTop: 6 }}>
                    {c.entregas.map((e) => (
                      <div key={e.orderId} className="row sm" style={{ gap: 8 }}>
                        <span className="dim num">#{e.number}</span>
                        <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e.zoneName ?? 'Sin zona'} · <span className="dim">{fecha(e.deliveredAt)}</span></span>
                        <button className={`btn sm num${e.driverPayCents ? ' ghost' : ''}`} title="Cambiar lo que gana por esta entrega" onClick={() => corregir(e.orderId, e.driverPayCents)}>{fmtUsd(e.driverPayCents)}</button>
                      </div>
                    ))}
                  </div>
                )}
                <button className="btn ok block" style={{ marginTop: 10 }} onClick={() => setPagando(c)}>Pagar {fmtUsd(c.totalCents)}</button>
              </>
            )}
          </div>
        ))}
      </div>

      {d.liquidaciones.length > 0 && (
        <div className="panelbox" style={{ marginTop: 16 }}>
          <b style={{ fontSize: 16 }}>Pagos hechos</b>
          <div className="tscroll"><table className="t" style={{ marginTop: 8 }}>
            <thead><tr><th>Fecha</th><th>Repartidor</th><th>Entregas</th><th>Pagado</th><th>De dónde</th><th /></tr></thead>
            <tbody>
              {d.liquidaciones.map((l) => (
                <tr key={l.id}>
                  <td className="num dim">{fecha(l.createdAt)}</td>
                  <td className="sb">{l.driverName}{l.note && <div className="xs dim">{l.note}</div>}</td>
                  <td className="num">{l.entregas}</td>
                  <td className="num b">{fmtUsd(l.totalCents)}{l.ajusteCents !== 0 && <div className="xs dim">{l.ajusteCents > 0 ? '+' : '−'}{fmtUsd(Math.abs(l.ajusteCents))} ajuste</div>}</td>
                  <td className="sm">{l.desdeCaja ? 'Gaveta' : 'Aparte'} · <span className="dim">{l.byName}</span></td>
                  <td>{esAdmin && <button className="btn sm ghost" onClick={() => deshacer(l.id, l.driverName)}>Deshacer</button>}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </div>
      )}

      {pagando && <LiquidarSheet c={pagando} onClose={() => setPagando(null)} onDone={(msg) => { setPagando(null); data.reload(); show(msg, 'ok'); }} />}
    </>
  );
}

function LiquidarSheet({ c, onClose, onDone }: { c: RepartidorCuentaDTO; onClose: () => void; onDone: (msg: string) => void }) {
  const [ajuste, setAjuste] = useState('');
  const [signo, setSigno] = useState<1 | -1>(1);
  const [nota, setNota] = useState('');
  const [desdeCaja, setDesdeCaja] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const aj = (parseAmountToCents(ajuste || '0') ?? 0) * signo;
  const total = c.totalCents + aj;

  async function pagar() {
    if (ajuste && parseAmountToCents(ajuste) == null) return setError('Monto del ajuste inválido');
    if (total < 0) return setError('El ajuste no puede dejar el pago en negativo');
    setBusy(true); setError(null);
    try {
      await api(`/repartidores/${c.driverId}/liquidar`, { body: { orderIds: c.entregas.map((e) => e.orderId), ajusteCents: aj, note: nota.trim() || undefined, desdeCaja } });
      onDone(`Pagado ${fmtUsd(total)} a ${c.driverName}`);
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }

  return (
    <Sheet title={`Pagar a ${c.driverName}`} onClose={onClose}
      footer={<>
        {error && <div className="error" style={{ marginBottom: 10 }}>{error}</div>}
        <button className="btn ok lg block" disabled={busy} onClick={pagar} style={{ justifyContent: 'space-between' }}>
          <span>{busy ? 'Guardando…' : 'Confirmar pago'}</span><span className="num">{fmtUsd(Math.max(0, total))}</span>
        </button>
      </>}>
      <div className="ln"><span className="muted">{c.entregas.length} {c.entregas.length === 1 ? 'entrega' : 'entregas'}</span><b className="num">{fmtUsd(c.totalCents)}</b></div>
      <div className="label" style={{ marginTop: 14 }}>Ajuste (opcional)</div>
      <div className="row" style={{ gap: 6 }}>
        <button type="button" className={`chip${signo === 1 ? ' on' : ''}`} aria-pressed={signo === 1} onClick={() => setSigno(1)}>+ Bono</button>
        <button type="button" className={`chip${signo === -1 ? ' on' : ''}`} aria-pressed={signo === -1} onClick={() => setSigno(-1)}>− Adelanto</button>
        <input className="input num" style={{ flex: 1, minWidth: 0 }} inputMode="decimal" placeholder="$ 0,00" value={ajuste} onChange={(e) => setAjuste(e.target.value)} aria-label="Monto del ajuste" />
      </div>
      <label className="label" htmlFor="lq-nota" style={{ marginTop: 12 }}>Nota</label>
      <input id="lq-nota" className="input" maxLength={140} placeholder="Ej. semana del 1 al 7, bono por lluvia" value={nota} onChange={(e) => setNota(e.target.value)} />
      <label className="row" style={{ gap: 10, marginTop: 14 }}>
        <input type="checkbox" checked={desdeCaja} onChange={(e) => setDesdeCaja(e.target.checked)} />
        <span><b>Sale de la gaveta</b><div className="xs dim">Se anota como gasto del turno de caja abierto, para que el cierre cuadre.</div></span>
      </label>
    </Sheet>
  );
}
