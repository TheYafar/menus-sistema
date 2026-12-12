import { comidaPara } from './comidas';
import { useEffect, type ReactNode } from 'react';
import { fmtBsFromUsd, fmtUsd } from '@mesaqr/shared';

export function Sheet({ title, onClose, children, footer, center }: { title?: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; center?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [onClose]);
  return (
    <div className={`overlay ${center ? 'center' : ''}`} onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        {title !== undefined && (
          <div className="sheet-head">
            <h3>{title}</h3>
            <div className="spacer" />
            <button className="btn ghost sm" onClick={onClose} aria-label="Cerrar">✕</button>
          </div>
        )}
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-foot">{footer}</div>}
      </div>
    </div>
  );
}

/** Precio en $ con su equivalente en Bs. */
export function Price({ cents, rate, big, inline }: { cents: number; rate: number; big?: boolean; inline?: boolean }) {
  const bs = rate > 0 ? fmtBsFromUsd(cents, rate) : null;
  if (inline) return <span className="num">{fmtUsd(cents)}{bs && <span className="dim"> · {bs}</span>}</span>;
  return (
    <div className="num">
      <div style={{ fontWeight: 800, fontSize: big ? 22 : 15 }}>{fmtUsd(cents)}</div>
      {bs && <div className="dim" style={{ fontSize: big ? 13 : 11 }}>{bs}</div>}
    </div>
  );
}

const PALETTE = ['#FF5A1F', '#FFB020', '#0FA968', '#7C5CFF', '#E64980', '#2F80ED'];
export function ProductImage({ url, name, size, fill }: { url: string | null; name: string; size: number; fill?: boolean }) {
  const color = PALETTE[[...name].reduce((s, c) => s + c.charCodeAt(0), 0) % PALETTE.length];
  // sin foto: una ilustración de la comida si el nombre la sugiere; si no, la inicial
  const Dibujo = url ? null : comidaPara(name);
  return (
    <div className={`pimg${fill ? ' pimg-fill' : ''}`} style={{ width: fill ? '100%' : size, height: fill ? '100%' : size, background: url ? undefined : `linear-gradient(135deg, ${color}, color-mix(in srgb, ${color} 65%, #FFC23D))`, fontSize: fill ? 48 : size * 0.38 }}>
      {url ? <img src={url} alt="" loading="lazy" /> : Dibujo ? <span className="pimg-ill"><Dibujo /></span> : name.slice(0, 1).toUpperCase()}
    </div>
  );
}

export function Toast({ toast }: { toast: { msg: string; kind: string } | null }) {
  if (!toast) return null;
  return <div className={`toast ${toast.kind}`} role="status">{toast.msg}</div>;
}

export const Icon = {
  bell: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>,
  bill: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z" /><path d="M8 8h8M8 12h8M8 16h5" /></svg>,
  cart: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><circle cx="8" cy="21" r="1" /><circle cx="19" cy="21" r="1" /><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12" /></svg>,
  chef: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21a1 1 0 0 0 1-1v-5.35c0-.457.316-.844.727-1.041a4 4 0 0 0-2.134-7.589 5 5 0 0 0-9.186 0 4 4 0 0 0-2.134 7.588c.411.198.727.585.727 1.041V20a1 1 0 0 0 1 1Z" /><path d="M6 17h12" /></svg>,
  clock: <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>,
};
