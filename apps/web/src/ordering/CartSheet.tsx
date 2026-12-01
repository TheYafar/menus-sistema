import { useState } from 'react';
import { fmtBsFromUsd, fmtUsd } from '@mesaqr/shared';
import { Icon, ProductImage, Sheet } from '../components/ui';
import { cartTotal, type CartLine } from './cart';

/** Revisión del pedido antes de enviarlo a la cocina. */
export function CartSheet({ lines, rate, tableName, sending, error, onClose, onQty, onEdit, onSend, sendLabel = 'Enviar a la cocina' }: {
  lines: CartLine[];
  rate: number;
  tableName: string;
  sending: boolean;
  error: string | null;
  onClose: () => void;
  onQty: (key: string, qty: number) => void;
  onEdit: (line: CartLine) => void;
  onSend: (note: string) => void;
  sendLabel?: string;
}) {
  const [note, setNote] = useState('');
  const total = cartTotal(lines);
  return (
    <Sheet
      title={`Tu pedido · ${tableName}`}
      onClose={onClose}
      footer={
        <>
          {error && <div className="error" style={{ marginBottom: 10 }}>{error}</div>}
          <button className="btn primary lg block" disabled={!lines.length || sending} onClick={() => onSend(note)} style={{ justifyContent: 'space-between' }}>
            <span>{sending ? 'Enviando…' : sendLabel}</span>
            <span className="num">{fmtUsd(total)}{rate > 0 && <span style={{ opacity: .7, fontWeight: 600 }}> · {fmtBsFromUsd(total, rate)}</span>}</span>
          </button>
        </>
      }
    >
      {!lines.length && <div className="empty">Tu pedido está vacío</div>}
      <div className="stack">
        {lines.map((l) => (
          <div key={l.key} className="card" style={{ padding: 10 }}>
            <div className="row" style={{ alignItems: 'flex-start', gap: 10 }}>
              <ProductImage url={l.imageUrl} name={l.name} size={52} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="row"><b style={{ flex: 1 }}>{l.name}</b><span className="num b">{fmtUsd(l.unitCents * l.qty)}</span></div>
                {l.modifierLabels.length > 0 && (
                  <div className="sm" style={{ marginTop: 3, display: 'flex', flexWrap: 'wrap', gap: '2px 8px' }}>
                    {l.modifierLabels.map((m, i) => (
                      <span key={i} style={{ color: m.kind === 'REMOVE' ? 'var(--red)' : m.kind === 'ADD' ? 'var(--teal)' : 'var(--tx2)' }}>{m.text}</span>
                    ))}
                  </div>
                )}
                {l.note && <div className="sm" style={{ color: 'var(--accent2)', marginTop: 3 }}>“{l.note}”</div>}
                <div className="row" style={{ marginTop: 8 }}>
                  <div className="stepper" style={{ transform: 'scale(.85)', transformOrigin: 'left' }}>
                    <button onClick={() => onQty(l.key, l.qty - 1)} aria-label="Menos">{l.qty === 1 ? '🗑' : '−'}</button>
                    <span className="num">{l.qty}</span>
                    <button onClick={() => onQty(l.key, l.qty + 1)} aria-label="Más">+</button>
                  </div>
                  <div className="spacer" />
                  <button className="btn ghost sm" onClick={() => onEdit(l)}>Editar</button>
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
      {lines.length > 0 && (
        <>
          <label className="label row" style={{ marginTop: 16 }}>{Icon.chef} Comentario para el chef o el mesonero</label>
          <textarea className="textarea" maxLength={280} placeholder="Ej: somos 4, traer todo junto; sin hielo en las bebidas…" value={note} onChange={(e) => setNote(e.target.value)} />
        </>
      )}
    </Sheet>
  );
}
