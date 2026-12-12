import { useState } from 'react';
import { fmtUsd, type BillDTO } from '@mesaqr/shared';
import { api } from '../lib/api';
import { confirmar } from '../components/dialogo';

/** Puntitos de la tarjeta de sellos (llenos los ganados). */
export function Sellos({ n, de, size = 18 }: { n: number; de: number; size?: number }) {
  return (
    <span className="sellos" role="img" aria-label={`${Math.min(n, de)} de ${de} sellos`}>
      {Array.from({ length: de }, (_, i) => <i key={i} className={i < n ? 'on' : ''} style={{ width: size, height: size }} />)}
    </span>
  );
}

/** En el cobro: anotar el teléfono del cliente y aplicar su premio si completó la tarjeta. */
export function TarjetaCaja({ tableId, bill, onChange }: { tableId: string; bill: BillDTO; onChange: () => void }) {
  const [tel, setTel] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (!bill.fidelidadActiva || !bill.sessionId) return null;
  const f = bill.fidelidad;

  async function hacer(fn: () => Promise<unknown>) {
    setBusy(true); setErr('');
    try { await fn(); setTel(''); onChange(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <div className="tarjeta-caja">
      <span style={{ fontSize: 20 }} aria-hidden="true">🎟</span>
      {!f ? (
        <form className="row" style={{ gap: 6, flex: 1, flexWrap: 'wrap' }} onSubmit={(e) => { e.preventDefault(); hacer(() => api(`/tables/${tableId}/fidelidad`, { method: 'PUT', body: { phone: tel } })); }}>
          <span className="sm b" style={{ whiteSpace: 'nowrap' }}>Tarjeta de sellos</span>
          <input className="input num" style={{ flex: 1, minWidth: 140, padding: '6px 10px' }} type="tel" inputMode="tel" placeholder="Teléfono del cliente" value={tel} onChange={(e) => setTel(e.target.value)} aria-label="Teléfono del cliente para la tarjeta de sellos" />
          <button className="btn sm" disabled={busy || tel.replace(/\D/g, '').length < 7}>Anotar</button>
        </form>
      ) : (
        <div className="row" style={{ gap: 10, flex: 1, flexWrap: 'wrap' }}>
          <div style={{ minWidth: 0 }}>
            <div className="sm b">{f.name ?? 'Cliente'} <span className="dim num" style={{ fontWeight: 400 }}>{f.phone}</span></div>
            <div className="row" style={{ gap: 6 }}><Sellos n={f.stamps} de={f.needed} size={12} /><span className="xs dim num">{f.stamps}/{f.needed}</span></div>
          </div>
          <div className="spacer" />
          {f.aplicado ? (
            <>
              <span className="tag t-teal">🎁 Premio aplicado −{fmtUsd(bill.discountCents ?? 0)}</span>
              <button className="btn sm ghost" disabled={busy} onClick={() => hacer(() => api(`/tables/${tableId}/premio`, { method: 'DELETE' }))}>Quitar</button>
            </>
          ) : f.premioListo ? (
            <button className="btn sm ok" disabled={busy} onClick={async () => {
              // si la cuenta es menor que el premio, el resto se pierde: se pregunta antes
              if (bill.totalCents < f.rewardCents && !(await confirmar({ titulo: '¿Aplicar el premio en esta cuenta?', texto: `La cuenta es de ${fmtUsd(bill.totalCents)} y el premio vale ${fmtUsd(f.rewardCents)}: la diferencia se pierde. Puede guardarlo para una cuenta más grande.`, aceptar: 'Aplicar igual' }))) return;
              hacer(() => api(`/tables/${tableId}/premio`, { method: 'POST' }));
            }}>
              🎁 Aplicar premio −{fmtUsd(f.rewardCents)}{f.rewardText ? ` · ${f.rewardText}` : ''}
            </button>
          ) : (
            <span className="xs dim">Le faltan {f.needed - f.stamps} para su premio</span>
          )}
        </div>
      )}
      {err && <div className="error" style={{ width: '100%', margin: 0 }}>{err}</div>}
    </div>
  );
}
