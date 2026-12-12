import { useEffect, useState } from 'react';
import { fmtUsd, formatCents, parseAmountToCents, type FidelidadConfigDTO, type ResenasResumenDTO } from '@mesaqr/shared';
import { api } from '../lib/api';
import { useData } from '../lib/hooks';
import { usePanel } from './PanelContext';
import { Sellos } from './TarjetaSellos';

/** Ajustes: tarjeta de sellos y link de reseñas en Google. */
export function FidelidadBox() {
  const { show } = usePanel();
  const data = useData(() => api<FidelidadConfigDTO>('/fidelidad'), []);
  const [f, setF] = useState<{ on: boolean; sellos: number; minimo: string; premio: string; texto: string; google: string } | null>(null);
  useEffect(() => {
    const d = data.data;
    if (d) setF({ on: d.loyaltyEnabled, sellos: d.loyaltyStamps, minimo: formatCents(d.loyaltyMinCents), premio: formatCents(d.loyaltyRewardCents), texto: d.loyaltyRewardText ?? '', google: d.googleReviewUrl ?? '' });
  }, [data.data]);
  if (!f) return null;

  async function guardar() {
    const min = parseAmountToCents(f!.minimo || '0');
    const premio = parseAmountToCents(f!.premio || '0');
    if (min == null || premio == null) return show('Revisa los montos', 'err');
    try {
      await api('/fidelidad', { method: 'PUT', body: { loyaltyEnabled: f!.on, loyaltyStamps: f!.sellos, loyaltyMinCents: min, loyaltyRewardCents: premio, loyaltyRewardText: f!.texto.trim() || null, googleReviewUrl: f!.google.trim() || null } });
      data.reload(); show('Guardado', 'ok');
    } catch (e) { show((e as Error).message, 'err'); }
  }

  return (
    <div className="panelbox" id="fidelidad" style={{ gridColumn: '1 / -1' }}>
      <div className="row"><b style={{ fontSize: 16 }}>Clientes que vuelven: sellos y reseñas</b><div className="spacer" /><button className="btn primary" onClick={guardar}>Guardar</button></div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(300px, 100%), 1fr))', gap: 14, marginTop: 12 }}>
        <div className="stack">
          <label className="row" style={{ gap: 10 }}><input type="checkbox" checked={f.on} onChange={(e) => setF({ ...f, on: e.target.checked })} />
            <span><b>Tarjeta de sellos</b><div className="xs dim">El cliente da su teléfono (en la mesa, al pedir para llevar o en la caja). Cada cuenta pagada suma un sello.</div></span></label>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: 120 }}>
              <label className="label" htmlFor="fi-n">Sellos para el premio</label>
              <input id="fi-n" className="input num" type="number" min={2} max={30} value={f.sellos} onChange={(e) => setF({ ...f, sellos: Math.max(2, Math.min(30, Number(e.target.value) || 2)) })} />
            </div>
            <div style={{ flex: 1, minWidth: 120 }}>
              <label className="label" htmlFor="fi-min">Compra mínima ($)</label>
              <input id="fi-min" className="input num" inputMode="decimal" value={f.minimo} onChange={(e) => setF({ ...f, minimo: e.target.value })} />
            </div>
          </div>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: 120 }}>
              <label className="label" htmlFor="fi-p">Premio: descuento ($)</label>
              <input id="fi-p" className="input num" inputMode="decimal" value={f.premio} onChange={(e) => setF({ ...f, premio: e.target.value })} />
            </div>
            <div style={{ flex: 2, minWidth: 160 }}>
              <label className="label" htmlFor="fi-t">Cómo se lo dices al cliente</label>
              <input id="fi-t" className="input" maxLength={80} placeholder="Un perro especial gratis" value={f.texto} onChange={(e) => setF({ ...f, texto: e.target.value })} />
            </div>
          </div>
          <div className="card" style={{ padding: 10 }}>
            <Sellos n={Math.min(3, f.sellos)} de={f.sellos} size={16} />
            <div className="xs dim" style={{ marginTop: 6 }}>Así la ve el cliente. Al completarla, la caja aplica <b>{f.texto || `${fmtUsd(parseAmountToCents(f.premio) ?? 0)} de descuento`}</b> en su cuenta.</div>
          </div>
        </div>
        <div className="stack">
          <div>
            <label className="label" htmlFor="fi-g">Link de reseñas en Google</label>
            <input id="fi-g" className="input" type="url" placeholder="https://g.page/r/…/review" value={f.google} onChange={(e) => setF({ ...f, google: e.target.value })} />
            <p className="xs dim" style={{ marginTop: 4 }}>Al pagar, el cliente califica su visita (eso lo ves solo tú en Reportes) y luego le aparece el botón para dejarte la reseña en Google.</p>
          </div>
          <details>
            <summary className="sm b" style={{ cursor: 'pointer' }}>¿Dónde consigo el link?</summary>
            <ol className="sm muted" style={{ marginTop: 6, paddingLeft: 18 }}>
              <li>Entra a <b>Google Business Profile</b> (business.google.com) con la cuenta de tu local.</li>
              <li>Toca <b>“Pedir reseñas”</b> (o “Obtener más reseñas”).</li>
              <li>Copia el enlace y pégalo aquí.</li>
            </ol>
          </details>
        </div>
      </div>
    </div>
  );
}

const estrellas = (n: number) => '★'.repeat(n) + '☆'.repeat(5 - n);

/** Reportes: lo que opinan los clientes y los premios usados. */
export function ResenasBox({ dias }: { dias: number }) {
  const r = useData(() => api<ResenasResumenDTO>(`/resenas?dias=${dias}`), [dias]).data;
  if (!r) return null;
  const max = Math.max(1, ...r.porEstrellas);
  return (
    <div className="panelbox">
      <div className="row"><b style={{ fontSize: 16 }}>Lo que dicen tus clientes</b><span className="spacer" /><span className="xs dim">{r.total} {r.total === 1 ? 'opinión' : 'opiniones'}</span></div>
      {!r.total ? <div className="empty" style={{ marginTop: 8 }}>Todavía no hay opiniones en este período. Aparecen cuando los clientes pagan desde su teléfono.</div> : (
        <div className="row" style={{ gap: 16, marginTop: 10, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <div style={{ textAlign: 'center', minWidth: 90 }}>
            <div className="num" style={{ fontSize: 34, fontWeight: 900 }}>{r.promedio?.toLocaleString('es-VE')}</div>
            <div style={{ color: '#f5a623', letterSpacing: 2 }} aria-hidden="true">{estrellas(Math.round(r.promedio ?? 0))}</div>
          </div>
          <div style={{ flex: 1, minWidth: 160 }}>
            {[5, 4, 3, 2, 1].map((n) => (
              <div key={n} className="row xs" style={{ gap: 6 }}>
                <span className="num" style={{ width: 10 }}>{n}</span>
                <div style={{ flex: 1, height: 8, borderRadius: 4, background: 'var(--s2)' }}><div style={{ width: `${(r.porEstrellas[n - 1] / max) * 100}%`, height: '100%', borderRadius: 4, background: '#f5a623' }} /></div>
                <span className="num dim" style={{ width: 22, textAlign: 'right' }}>{r.porEstrellas[n - 1]}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      {r.ultimas.filter((x) => x.comment).length > 0 && (
        <div className="stack" style={{ gap: 6, marginTop: 12 }}>
          {r.ultimas.filter((x) => x.comment).slice(0, 8).map((x) => (
            <div key={x.id} className="card" style={{ padding: 10 }}>
              <div className="row xs"><span style={{ color: '#f5a623' }} aria-label={`${x.rating} estrellas`}>{estrellas(x.rating)}</span><span className="dim">{x.tableName} · {new Date(x.createdAt).toLocaleDateString('es-VE', { day: 'numeric', month: 'short' })}</span></div>
              <div className="sm" style={{ marginTop: 4 }}>{x.comment}</div>
            </div>
          ))}
        </div>
      )}
      <div className="xs dim" style={{ marginTop: 10 }}>🎟 {r.clientesConTarjeta} {r.clientesConTarjeta === 1 ? 'cliente' : 'clientes'} con tarjeta de sellos · {r.premios.count} {r.premios.count === 1 ? 'premio usado' : 'premios usados'} ({fmtUsd(r.premios.descuentoCents)} en descuentos)</div>
    </div>
  );
}
