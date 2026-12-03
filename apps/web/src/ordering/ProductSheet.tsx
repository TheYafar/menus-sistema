import { useState } from 'react';
import { fmtUsd, type ModifierGroupDTO, type ProductDTO } from '@mesaqr/shared';
import { Price, Sheet, Icon } from '../components/ui';
import { makeLine, unitPrice, validateSelection, type CartLine } from './cart';

const GROUP_HINT: Record<ModifierGroupDTO['kind'], (g: ModifierGroupDTO) => string> = {
  CHOOSE: (g) => (g.required ? 'Obligatorio · elige 1' : 'Opcional · elige 1'),
  REMOVE: () => 'Toca lo que NO quieres',
  ADD: (g) => (g.maxSelect ? `Opcional · hasta ${g.maxSelect}` : 'Opcional'),
};

/**
 * Ficha del producto: elegir opciones, quitar ingredientes, agregar extras,
 * cantidad y comentario para el chef.
 */
export function ProductSheet({ product, rate, editing, onClose, onSave }: {
  product: ProductDTO;
  rate: number;
  editing?: CartLine;
  onClose: () => void;
  onSave: (line: CartLine) => void;
}) {
  const [selected, setSelected] = useState<string[]>(() => {
    if (editing) return editing.modifierIds;
    // preselecciona la primera opción de los grupos obligatorios
    return product.groups.filter((g) => g.kind === 'CHOOSE' && g.required).map((g) => g.modifiers[0]?.id).filter(Boolean) as string[];
  });
  const [removed, setRemoved] = useState<string[]>(editing?.removedIngredientIds ?? []);
  const [qty, setQty] = useState(editing?.qty ?? 1);
  const [note, setNote] = useState(editing?.note ?? '');
  const [error, setError] = useState<string | null>(null);

  function toggle(g: ModifierGroupDTO, id: string) {
    setError(null);
    setSelected((sel) => {
      const inGroup = new Set(g.modifiers.map((m) => m.id));
      if (g.kind === 'CHOOSE') {
        const isOn = sel.includes(id);
        const rest = sel.filter((x) => !inGroup.has(x));
        return isOn && !g.required ? rest : [...rest, id];
      }
      if (sel.includes(id)) return sel.filter((x) => x !== id);
      const count = sel.filter((x) => inGroup.has(x)).length;
      if (g.maxSelect && count >= g.maxSelect) {
        setError(`En "${g.name}" puedes elegir máximo ${g.maxSelect}`);
        return sel;
      }
      return [...sel, id];
    });
  }

  function save() {
    const err = validateSelection(product, selected);
    if (err) return setError(err);
    onSave(makeLine(product, qty, selected, removed, note, editing?.key));
  }

  const total = unitPrice(product, selected) * qty;

  return (
    <Sheet
      onClose={onClose}
      footer={
        <div className="row" style={{ gap: 10 }}>
          <div className="stepper">
            <button onClick={() => setQty((q) => Math.max(1, q - 1))} aria-label="Menos">−</button>
            <span className="num">{qty}</span>
            <button onClick={() => setQty((q) => Math.min(50, q + 1))} aria-label="Más">+</button>
          </div>
          <button className="btn primary lg" style={{ flex: 1, minWidth: 0, justifyContent: 'space-between', gap: 8 }} onClick={save}>
            <span style={{ whiteSpace: 'nowrap' }}>{editing ? 'Guardar' : <>Agregar<span className="solo-ancho"> al pedido</span></>}</span>
            <span className="num">{fmtUsd(total)}</span>
          </button>
        </div>
      }
    >
      <div style={{ margin: '-16px -18px 14px', position: 'relative' }}>
        {product.imageUrl ? (
          <div className="pfoto">
            <img className="fondo" src={product.imageUrl} alt="" aria-hidden="true" />
            <img className="foto" src={product.imageUrl} alt={product.name} />
          </div>
        ) : (
          <div style={{ height: 64, background: 'linear-gradient(135deg, var(--accent-bg), transparent)' }} />
        )}
        <button className="btn sm" onClick={onClose} style={{ position: 'absolute', top: 12, right: 12 }} aria-label="Cerrar">✕</button>
      </div>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div style={{ flex: 1 }}>
          <h2 style={{ fontSize: 21, letterSpacing: '-.02em' }}>{product.name}</h2>
          {product.description && <p className="muted" style={{ marginTop: 4 }}>{product.description}</p>}
        </div>
        <Price cents={product.priceCents} rate={rate} />
      </div>

      {product.ingredients.length > 0 && (
        <div style={{ marginTop: 18 }}>
          <div className="row" style={{ marginBottom: 8 }}>
            <b style={{ fontSize: 15 }}>¿Qué lleva?</b>
            <span className="tag t-gray">Toca lo que NO quieres</span>
          </div>
          <div className="row" style={{ flexWrap: 'wrap', gap: 7 }}>
            {product.ingredients.map((ing) => {
              const off = removed.includes(ing.id);
              return (
                <button
                  key={ing.id}
                  className={`ing ${off ? 'off' : ''} ${ing.removable ? '' : 'locked'}`}
                  disabled={!ing.removable}
                  aria-pressed={!off}
                  title={ing.removable ? undefined : 'Este ingrediente no se puede quitar'}
                  onClick={() => setRemoved((r) => (off ? r.filter((x) => x !== ing.id) : [...r, ing.id]))}
                >
                  <span className="ing-ic">{!ing.removable ? '🔒' : off ? '✕' : '✓'}</span>
                  {off ? `Sin ${ing.name.toLowerCase()}` : ing.name}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {product.groups.map((g) => (
        <div key={g.id} style={{ marginTop: 18 }}>
          <div className="row" style={{ marginBottom: 8 }}>
            <b style={{ fontSize: 15 }}>{g.name}</b>
            <span className={`tag ${g.required ? 't-accent' : 't-gray'}`}>{GROUP_HINT[g.kind](g)}</span>
          </div>
          <div className="stack" style={{ gap: 7 }}>
            {g.modifiers.map((m) => {
              const on = selected.includes(m.id);
              const cls = g.kind === 'CHOOSE' ? 'radio' : g.kind === 'REMOVE' ? 'remove' : '';
              return (
                <button key={m.id} className={`check ${cls} ${on ? 'on' : ''}`} onClick={() => toggle(g, m.id)} aria-pressed={on}>
                  <span className="box">{on && g.kind !== 'CHOOSE' ? (g.kind === 'REMOVE' ? '✕' : '✓') : ''}</span>
                  <span style={{ flex: 1, textAlign: 'left', textDecoration: on && g.kind === 'REMOVE' ? 'line-through' : undefined }}>{m.name}</span>
                  {g.kind !== 'REMOVE' && m.priceCents > 0 && <span className="num muted">+{fmtUsd(m.priceCents)}</span>}
                </button>
              );
            })}
          </div>
        </div>
      ))}

      <label className="label row" style={{ marginTop: 20 }}>{Icon.chef} Comentario para el chef</label>
      <textarea
        className="textarea"
        maxLength={280}
        placeholder="Ej: bien tostado, salsa aparte, es para un niño…"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      {error && <div className="error" style={{ marginTop: 12 }}>{error}</div>}
      <div style={{ height: 8 }} />
    </Sheet>
  );
}
