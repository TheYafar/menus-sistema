import { useMemo, useState } from 'react';
import type { CategoryDTO, ProductDTO, VistaCatalogo } from '@mesaqr/shared';
import { Price, ProductImage } from '../components/ui';
import type { CartLine } from './cart';

/** Lista del menú con buscador y categorías. Se usa en el teléfono del cliente y en "Tomar pedido". */
export function MenuBrowser({ categories, rate, cart, onPick, stickyTop = 0, vista = 'lista', buscador = true }: {
  categories: CategoryDTO[];
  rate: number;
  cart: CartLine[];
  onPick: (p: ProductDTO) => void;
  stickyTop?: number;
  /** cómo se ven los productos (el catálogo del local lo escoge el dueño) */
  vista?: VistaCatalogo;
  buscador?: boolean;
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
      <div className="mb-barra" style={{ position: 'sticky', top: stickyTop, zIndex: 5, background: 'var(--bg)', padding: '8px 0 10px' }}>
        {buscador && <input className="input" placeholder="Buscar en el menú…" value={q} onChange={(e) => setQ(e.target.value)} />}
        {!q && categories.length > 1 && (
          <div className="row mb-cats" style={{ marginTop: buscador ? 10 : 0, overflowX: 'auto', paddingBottom: 2, scrollbarWidth: 'none' }}>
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
      {!categories.length && <div className="empty">Todavía no hay productos en el menú.</div>}
      {categories.length > 0 && !filtered.length && <div className="empty">No encontramos “{q}”</div>}
      {filtered.map((c) => (
        <section key={c.id} id={`cat-${c.id}`} style={{ scrollMarginTop: stickyTop + 110 }}>
          <h3 className="mb-cat" style={{ fontSize: 17, margin: '14px 0 10px' }}>{c.name}</h3>
          <div className={vista === 'lista' ? 'stack mb-lista' : `mb-grid mb-${vista}`} style={vista === 'lista' ? { gap: 9 } : undefined}>
            {c.products.map((p) => {
              const n = qtyByProduct.get(p.id);
              if (vista !== 'lista') return (
                <button key={p.id} className={`card mb-tarjeta${n ? ' en-pedido' : ''}`} disabled={!p.available} onClick={() => onPick(p)}>
                  <div className="mb-foto">
                    <ProductImage url={p.imageUrl} name={p.name} size={0} fill />
                    {p.tags[0] && <span className="tag t-accent mb-etq">{p.tags[0]}</span>}
                    {!p.available && <span className="mb-agotado">Agotado</span>}
                  </div>
                  <div className="mb-info">
                    <b className="mb-nombre">{p.name}</b>
                    {p.description && <p className="sm muted mb-desc">{p.description}</p>}
                    <div className="row mb-pie">
                      <Price cents={p.priceCents} rate={rate} />
                      <div className="spacer" />
                      {p.available && <span className="btn primary sm mb-mas">{n ? `${n} ✓` : '+'}</span>}
                    </div>
                  </div>
                </button>
              );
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
                      <b className="mb-nombre" style={{ fontSize: 15 }}>{p.name}</b>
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
