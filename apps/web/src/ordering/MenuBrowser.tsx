import { useMemo, useState } from 'react';
import type { CategoryDTO, ProductDTO } from '@mesaqr/shared';
import { Price, ProductImage } from '../components/ui';
import type { CartLine } from './cart';

/** Lista del menú con buscador y categorías. Se usa en el teléfono del cliente y en "Tomar pedido". */
export function MenuBrowser({ categories, rate, cart, onPick, stickyTop = 0 }: {
  categories: CategoryDTO[];
  rate: number;
  cart: CartLine[];
  onPick: (p: ProductDTO) => void;
  stickyTop?: number;
}) {
  const [q, setQ] = useState('');
  const [active, setActive] = useState<string | null>(null);
  const qtyByProduct = useMemo(() => {
    const m = new Map<string, number>();
    cart.forEach((l) => m.set(l.productId, (m.get(l.productId) ?? 0) + l.qty));
    return m;
  }, [cart]);

  const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const filtered = categories
    .map((c) => ({ ...c, products: q ? c.products.filter((p) => norm(`${p.name} ${p.description ?? ''}`).includes(norm(q))) : c.products }))
    .filter((c) => c.products.length);

  function go(id: string) {
    setActive(id);
    document.getElementById(`cat-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  return (
    <div>
      <div style={{ position: 'sticky', top: stickyTop, zIndex: 5, background: 'var(--bg)', padding: '8px 0 10px' }}>
        <input className="input" placeholder="Buscar en el menú…" value={q} onChange={(e) => setQ(e.target.value)} />
        {!q && (
          <div className="row" style={{ marginTop: 10, overflowX: 'auto', paddingBottom: 2, scrollbarWidth: 'none' }}>
            {categories.map((c) => (
              <button
                key={c.id}
                onClick={() => go(c.id)}
                className="btn sm"
                style={active === c.id ? { background: 'var(--tx)', color: 'var(--bg)', borderColor: 'var(--tx)' } : { background: 'var(--s1)' }}
              >
                {c.name}
              </button>
            ))}
          </div>
        )}
      </div>
      {!filtered.length && <div className="empty">No encontramos “{q}”</div>}
      {filtered.map((c) => (
        <section key={c.id} id={`cat-${c.id}`} style={{ scrollMarginTop: stickyTop + 110 }}>
          <h3 style={{ fontSize: 17, margin: '14px 0 10px' }}>{c.name}</h3>
          <div className="stack" style={{ gap: 9 }}>
            {c.products.map((p) => {
              const n = qtyByProduct.get(p.id);
              return (
                <button
                  key={p.id}
                  className="card"
                  disabled={!p.available}
                  onClick={() => onPick(p)}
                  style={{ display: 'flex', gap: 12, padding: 10, textAlign: 'left', opacity: p.available ? 1 : 0.5, borderColor: n ? 'var(--accent)' : undefined }}
                >
                  <ProductImage url={p.imageUrl} name={p.name} size={84} />
                  <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                    <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
                      <b style={{ fontSize: 15 }}>{p.name}</b>
                      {p.tags.map((t) => <span key={t} className="tag t-accent">{t}</span>)}
                    </div>
                    {p.description && <p className="sm muted" style={{ marginTop: 3, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{p.description}</p>}
                    <div className="row" style={{ marginTop: 'auto', paddingTop: 6, alignItems: 'flex-end' }}>
                      <Price cents={p.priceCents} rate={rate} />
                      <div className="spacer" />
                      {!p.available ? (
                        <span className="tag t-gray">Agotado</span>
                      ) : (
                        <span className="btn primary sm" style={{ minWidth: 34 }}>{n ? `${n} ✓` : '+'}</span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
