import { useState } from 'react';
import { fmtUsd, type FidelidadPublicaDTO } from '@mesaqr/shared';
import { api } from '../lib/api';
import { useData } from '../lib/hooks';
import { Sellos } from '../panel/TarjetaSellos';

/**
 * Tarjeta de sellos del cliente. `puedeAnotar`: la cuenta está abierta con pedidos y puede dar
 * su teléfono para sumar el sello de esta visita.
 */
export function TarjetaCliente({ token, sessionId, puedeAnotar, recarga }: { token: string; sessionId?: string | null; puedeAnotar?: boolean; recarga?: unknown }) {
  const f = useData(() => api<FidelidadPublicaDTO>(`/public/t/${token}/fidelidad${sessionId ? `?s=${sessionId}` : ''}`, { auth: false }), [token, sessionId, recarga]);
  const [tel, setTel] = useState('');
  const [nombre, setNombre] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const d = f.data;
  if (!d?.enabled) return null;
  const premio = d.rewardText ? `${d.rewardText} (${fmtUsd(d.rewardCents)})` : `${fmtUsd(d.rewardCents)} de descuento`;

  async function anotar(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr('');
    try { await api(`/public/t/${token}/fidelidad`, { auth: false, body: { phone: tel, name: nombre.trim() || undefined } }); f.reload(); }
    catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }

  const t = d.tarjeta;
  return (
    <div className="card tarjeta-cliente">
      <div className="row" style={{ gap: 10 }}>
        <span style={{ fontSize: 26 }} aria-hidden="true">🎟</span>
        <div style={{ flex: 1 }}>
          <b>Tarjeta de sellos</b>
          <div className="xs dim">Cada {d.needed} visitas{d.minCents > 0 ? ` (desde ${fmtUsd(d.minCents)})` : ''}: {premio}</div>
        </div>
      </div>
      {t ? (
        <div style={{ marginTop: 10 }}>
          <Sellos n={t.stamps} de={t.needed} size={22} />
          <div className="sm" style={{ marginTop: 8 }}>
            {t.aplicado ? <b style={{ color: 'var(--teal)' }}>🎁 ¡Tu premio ya está aplicado en esta cuenta!</b>
              : t.premioListo ? <b style={{ color: 'var(--teal)' }}>🎁 ¡Completaste tu tarjeta! Pide tu premio al pagar.</b>
              : <>Llevas <b>{t.stamps}</b> de {t.needed} · <span className="muted">{t.phone}</span></>}
          </div>
        </div>
      ) : puedeAnotar ? (
        <form onSubmit={anotar} style={{ marginTop: 10 }}>
          <div className="sm muted" style={{ marginBottom: 6 }}>Escribe tu teléfono y este pedido te suma un sello al pagar.</div>
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <input className="input num" style={{ flex: 2, minWidth: 140 }} type="tel" inputMode="tel" autoComplete="tel" placeholder="0414-1234567" value={tel} onChange={(e) => setTel(e.target.value)} aria-label="Tu teléfono" />
            <input className="input" style={{ flex: 1, minWidth: 110 }} autoComplete="given-name" placeholder="Tu nombre" maxLength={60} value={nombre} onChange={(e) => setNombre(e.target.value)} aria-label="Tu nombre (opcional)" />
            <button className="btn primary" disabled={busy || tel.replace(/\D/g, '').length < 7}>Sumar</button>
          </div>
          {err && <div className="error" style={{ marginTop: 8 }}>{err}</div>}
        </form>
      ) : null}
    </div>
  );
}

/** ¿Cómo te fue? (privado para el local) y, después, el botón para dejar la reseña en Google. */
export function Resena({ token, sessionId }: { token: string; sessionId?: string | null }) {
  const [rating, setRating] = useState(0);
  const [comentario, setComentario] = useState('');
  const [enviada, setEnviada] = useState<{ google: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function enviar() {
    setBusy(true); setErr('');
    try {
      const r = await api<{ googleReviewUrl: string | null }>(`/public/t/${token}/resena`, { auth: false, body: { sessionId: sessionId ?? undefined, rating, comment: comentario.trim() || undefined } });
      setEnviada({ google: r.googleReviewUrl });
    } catch (e) {
      const m = (e as Error).message;
      if (m.includes('Ya nos dejaste')) setEnviada({ google: null }); else setErr(m);
    } finally { setBusy(false); }
  }

  if (enviada) {
    return (
      <div className="card" style={{ textAlign: 'center' }}>
        <b>¡Gracias por contarnos! 🙌</b>
        {enviada.google && (
          <>
            <p className="sm muted" style={{ margin: '6px 0 10px' }}>¿Nos ayudas con una reseña en Google? Así más gente nos encuentra.</p>
            <a className="btn primary lg block" href={enviada.google} target="_blank" rel="noreferrer">⭐ Dejar reseña en Google</a>
          </>
        )}
      </div>
    );
  }
  return (
    <div className="card" style={{ textAlign: 'center' }}>
      <b>¿Cómo te fue?</b>
      <div className="estrellas" style={{ margin: '8px 0' }} role="radiogroup" aria-label="Califica tu experiencia">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} ${n === 1 ? 'estrella' : 'estrellas'}`} className={n <= rating ? 'on' : ''} onClick={() => setRating(n)}>★</button>
        ))}
      </div>
      {rating > 0 && (
        <>
          <textarea className="input" rows={2} maxLength={500} placeholder={rating <= 3 ? '¿Qué podemos mejorar?' : '¿Qué fue lo que más te gustó? (opcional)'} value={comentario} onChange={(e) => setComentario(e.target.value)} style={{ resize: 'vertical' }} />
          {err && <div className="error" style={{ marginTop: 8 }}>{err}</div>}
          <button className="btn primary block" style={{ marginTop: 8 }} disabled={busy} onClick={enviar}>{busy ? 'Enviando…' : 'Enviar'}</button>
        </>
      )}
    </div>
  );
}
