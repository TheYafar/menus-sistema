import { useState } from 'react';
import { confirmar, preguntar } from '../components/dialogo';
import {
  MODIFIER_KIND_LABEL, SUBUNIT_LABEL, costOf, fmtUsd, formatCents, parseAmountToCents, parseQtySmall, qtySmallValue,
  type InventoryItemDTO, type ModifierKind, type ProductDTO,
} from '@mesaqr/shared';
import { api } from '../lib/api';
import { compressImage } from '../lib/image';
import { ProductImage, Sheet } from '../components/ui';
import { useAuth } from '../auth/AuthContext';
import { usePanel, type MenuCategory } from './PanelContext';

/** Costo de la receta (ingredientes enlazados al inventario) y margen sobre el precio. */
export function recipeCost(ings: { inventoryItemId?: string | null; qtyMilli?: number }[], inventory: InventoryItemDTO[]) {
  let cost = 0;
  let linked = 0;
  for (const i of ings) {
    const it = i.inventoryItemId ? inventory.find((x) => x.id === i.inventoryItemId) : null;
    if (it && i.qtyMilli && it.costCents != null) { cost += costOf(i.qtyMilli, it.costCents); linked++; }
  }
  return { cost, linked };
}

function ProductCost({ product, inventory }: { product: ProductDTO; inventory: InventoryItemDTO[] }) {
  const { cost, linked } = recipeCost(product.ingredients, inventory);
  if (!linked || !product.priceCents) return null;
  const margin = Math.round(((product.priceCents - cost) / product.priceCents) * 100);
  return (
    <div className="xs" style={{ marginTop: 2 }}>
      Costo <b className="num">{fmtUsd(cost)}</b> · Margen <b className="num" style={{ color: margin >= 60 ? 'var(--teal)' : margin >= 40 ? '#C27C00' : 'var(--red)' }}>{margin}%</b>
    </div>
  );
}

export function MenuEditor() {
  const { menu, inventory, reloadMenu, show } = usePanel();
  const { tenant } = useAuth();
  const [catId, setCatId] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ product: ProductDTO | null; categoryId: string } | null>(null);
  const cat = menu.find((c) => c.id === catId) ?? menu[0];
  const rate = tenant?.rateBsCents ?? 0;

  async function run(fn: () => Promise<unknown>, ok?: string) {
    try { await fn(); await reloadMenu(); if (ok) show(ok, 'ok'); } catch (e) { show((e as Error).message, 'err'); }
  }
  const addCategory = async () => {
    const name = await preguntar({ titulo: 'Nueva categoría', texto: 'Es el grupo en el que el cliente ve tus productos en el menú.', placeholder: 'Ej: Perros calientes', aceptar: 'Crear categoría', max: 60,
      sugerencias: ['Perros calientes', 'Hamburguesas', 'Arepas', 'Pizzas', 'Bebidas', 'Postres', 'Combos'].filter((x) => !(menu ?? []).some((c) => c.name.toLowerCase() === x.toLowerCase())) });
    if (name) run(async () => { const c = await api<{ id: string }>('/categories', { body: { name } }); setCatId(c.id); }, 'Categoría creada');
  };
  const renameCategory = async (c: MenuCategory) => {
    const name = await preguntar({ titulo: 'Cambiar nombre', valor: c.name, aceptar: 'Guardar', max: 60 });
    if (name && name !== c.name) run(() => api(`/categories/${c.id}`, { method: 'PATCH', body: { name } }));
  };
  const deleteCategory = async (c: MenuCategory) => {
    if (await confirmar({ titulo: `¿Borrar "${c.name}"?`, texto: c.products.length ? `También se borran sus ${c.products.length} productos.` : undefined, aceptar: 'Borrar', peligro: true })) run(() => api(`/categories/${c.id}`, { method: 'DELETE' }), 'Categoría borrada');
  };

  return (
    <div className="split" style={{ ['--cols' as string]: '260px 1fr' }}>
      <div className="panelbox stack me-cats" style={{ gap: 6 }}>
        <div className="row me-cats-h"><b>Categorías</b><div className="spacer" /><button className="btn sm" onClick={addCategory}>+ Nueva</button></div>
        {!menu.length && <div className="empty">Crea tu primera categoría</div>}
        {menu.map((c) => (
          <button key={c.id} className="btn me-cat" aria-pressed={cat?.id === c.id} onClick={() => setCatId(c.id)}
            style={{ justifyContent: 'space-between', background: cat?.id === c.id ? 'var(--accent)' : 'var(--s1)', color: cat?.id === c.id ? 'var(--accent-ink)' : undefined, opacity: c.active ? 1 : .55 }}>
            <span>{c.name}</span><span className="num">{c.products.length}</span>
          </button>
        ))}
        <button className="btn me-cat me-cat-new" onClick={addCategory}>+ Nueva</button>
      </div>

      <div className="panelbox">
        {!cat ? (
          <div className="empty">Primero crea una categoría a la izquierda</div>
        ) : (
          <>
            <div className="row me-head" style={{ marginBottom: 12, flexWrap: 'wrap' }}>
              <h2 style={{ fontSize: 19 }}>{cat.name}</h2>
              {!cat.active && <span className="tag t-gray">Oculta</span>}
              <div className="spacer" />
              <button className="btn sm ghost" onClick={() => renameCategory(cat)}>Renombrar</button>
              <button className="btn sm ghost" onClick={() => run(() => api(`/categories/${cat.id}`, { method: 'PATCH', body: { active: !cat.active } }))}>{cat.active ? 'Ocultar' : 'Mostrar'}</button>
              <button className="btn sm danger" onClick={() => deleteCategory(cat)}>Borrar</button>
              <button className="btn primary me-new" onClick={() => setEditing({ product: null, categoryId: cat.id })}>+ Nuevo producto</button>
            </div>
            {!cat.products.length && <div className="empty">Sin productos en esta categoría</div>}
            {cat.products.map((p) => (
              <div key={p.id} className="me-prod">
                <div className="me-img"><ProductImage url={p.imageUrl} name={p.name} size={52} /></div>
                <div className="me-info">
                  <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}><b>{p.name}</b>{p.tags.map((t) => <span key={t} className="tag t-accent">{t}</span>)}{!p.available && <span className="tag t-red">{p.autoDisabled ? 'Agotado por inventario' : 'Agotado'}</span>}</div>
                  <div className="xs dim">
                    {p.ingredients.length ? `${p.ingredients.length} ingredientes` : 'Sin ingredientes'}
                    {p.groups.length ? ` · ${p.groups.map((g) => g.name).join(', ')}` : ''}
                    {p.station ? ` · ${p.station}` : ''}
                  </div>
                  <ProductCost product={p} inventory={inventory} />
                </div>
                <div className="num me-price"><b>{fmtUsd(p.priceCents)}</b>{rate > 0 && <div className="xs dim">Bs {formatCents(Math.round(p.priceCents * rate / 100))}</div>}</div>
                <div className="me-act">
                  <button className={`switch ${p.available ? 'on' : ''}`} role="switch" aria-checked={p.available} aria-label={`${p.name}: ${p.available ? 'disponible' : 'agotado'}`} title="Disponible" onClick={() => run(() => api(`/products/${p.id}/availability`, { method: 'PATCH', body: { available: !p.available } }))} />
                  <button className="btn sm" onClick={() => setEditing({ product: p, categoryId: cat.id })}>Editar</button>
                </div>
              </div>
            ))}
          </>
        )}
      </div>

      {editing && (
        <ProductEditor
          product={editing.product}
          categoryId={editing.categoryId}
          categories={menu}
          inventory={inventory}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); reloadMenu(); show('Producto guardado', 'ok'); }}
        />
      )}
    </div>
  );
}

interface GroupDraft { name: string; kind: ModifierKind; required: boolean; maxSelect: string; modifiers: { name: string; price: string }[] }

interface IngDraft { name: string; removable: boolean; inventoryItemId: string; qty: string }

const TEMPLATES: Record<ModifierKind, GroupDraft> = {
  REMOVE: { name: 'Quitar ingredientes', kind: 'REMOVE', required: false, maxSelect: '', modifiers: [{ name: 'Sin cebolla', price: '' }] },
  ADD: { name: 'Agregar extras', kind: 'ADD', required: false, maxSelect: '', modifiers: [{ name: 'Extra queso', price: '0,50' }] },
  CHOOSE: { name: 'Elige', kind: 'CHOOSE', required: true, maxSelect: '', modifiers: [{ name: 'Opción 1', price: '' }, { name: 'Opción 2', price: '' }] },
};

function ProductEditor({ product, categoryId, categories, inventory, onClose, onSaved }: {
  product: ProductDTO | null; categoryId: string; categories: MenuCategory[]; inventory: InventoryItemDTO[]; onClose: () => void; onSaved: () => void;
}) {
  const [ings, setIngs] = useState<IngDraft[]>(() =>
    (product?.ingredients ?? []).map((i) => {
      const it = inventory.find((x) => x.id === i.inventoryItemId);
      return { name: i.name, removable: i.removable, inventoryItemId: i.inventoryItemId ?? '', qty: it && i.qtyMilli ? qtySmallValue(i.qtyMilli, it.unit) : '' };
    }),
  );
  const [newIng, setNewIng] = useState('');
  const [uploading, setUploading] = useState(false);
  const setI = (i: number, patch: Partial<IngDraft>) => setIngs((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  function addIngredient() {
    const name = newIng.trim();
    if (!name) return;
    // si existe un insumo con ese nombre, se enlaza solo
    const match = inventory.find((x) => x.name.toLowerCase().startsWith(name.toLowerCase()));
    setIngs((xs) => [...xs, { name, removable: true, inventoryItemId: match?.id ?? '', qty: match ? (match.unit === 'UNIT' ? '1' : '') : '' }]);
    setNewIng('');
  }
  const [f, setF] = useState({
    categoryId: product?.categoryId ?? categoryId,
    name: product?.name ?? '',
    description: product?.description ?? '',
    price: product ? formatCents(product.priceCents) : '',
    imageUrl: product?.imageUrl ?? '',
    station: product?.station ?? '',
    tags: product?.tags.join(', ') ?? '',
  });
  const [groups, setGroups] = useState<GroupDraft[]>(() =>
    (product?.groups ?? []).map((g) => ({
      name: g.name, kind: g.kind, required: g.required, maxSelect: g.maxSelect ? String(g.maxSelect) : '',
      modifiers: g.modifiers.map((m) => ({ name: m.name, price: m.priceCents ? formatCents(m.priceCents) : '' })),
    })),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const setG = (i: number, patch: Partial<GroupDraft>) => setGroups((gs) => gs.map((g, j) => (j === i ? { ...g, ...patch } : g)));
  const setM = (gi: number, mi: number, patch: Partial<{ name: string; price: string }>) =>
    setG(gi, { modifiers: groups[gi].modifiers.map((m, j) => (j === mi ? { ...m, ...patch } : m)) });

  async function upload(file: File) {
    setUploading(true);
    try {
      const small = await compressImage(file);
      const fd = new FormData();
      fd.append('file', small);
      const r = await api<{ url: string }>('/uploads', { body: fd });
      setF((x) => ({ ...x, imageUrl: r.url }));
    } catch (e) { setError((e as Error).message); } finally { setUploading(false); }
  }

  async function save() {
    setError(null);
    const priceCents = parseAmountToCents(f.price);
    if (!f.name.trim()) return setError('Ponle nombre al producto');
    if (priceCents == null) return setError('Precio inválido (ej: 3,50)');
    const payloadIngs = [];
    for (const i of ings) {
      if (!i.name.trim()) continue;
      const it = inventory.find((x) => x.id === i.inventoryItemId);
      const qtyMilli = it ? parseQtySmall(i.qty || '0', it.unit) : 0;
      if (it && qtyMilli == null) return setError(`Cantidad inválida en "${i.name}"`);
      payloadIngs.push({ name: i.name.trim(), removable: i.removable, inventoryItemId: it ? it.id : null, qtyMilli: qtyMilli ?? 0 });
    }
    const payloadGroups = [];
    for (const g of groups) {
      const mods = g.modifiers.filter((m) => m.name.trim());
      if (!g.name.trim() || !mods.length) return setError('Cada grupo necesita nombre y al menos una opción');
      const parsed = [];
      for (const m of mods) {
        const pc = m.price.trim() ? parseAmountToCents(m.price) : 0;
        if (pc == null) return setError(`Precio inválido en "${m.name}"`);
        parsed.push({ name: m.name.trim(), priceCents: g.kind === 'REMOVE' ? 0 : pc });
      }
      payloadGroups.push({ name: g.name.trim(), kind: g.kind, required: g.kind === 'CHOOSE' && g.required, maxSelect: g.kind === 'ADD' && g.maxSelect ? Number(g.maxSelect) : null, modifiers: parsed });
    }
    const body = {
      categoryId: f.categoryId, name: f.name.trim(), description: f.description.trim() || null, priceCents,
      imageUrl: f.imageUrl.trim() || null, station: f.station.trim() || null,
      tags: f.tags.split(',').map((t) => t.trim()).filter(Boolean), groups: payloadGroups, ingredients: payloadIngs,
    };
    setBusy(true);
    try {
      if (product) await api(`/products/${product.id}`, { method: 'PATCH', body });
      else await api('/products', { body });
      onSaved();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  async function remove() {
    if (!product || !(await confirmar({ titulo: `¿Borrar "${product.name}"?`, aceptar: 'Borrar', peligro: true }))) return;
    try { await api(`/products/${product.id}`, { method: 'DELETE' }); onSaved(); } catch (e) { setError((e as Error).message); }
  }

  return (
    <Sheet title={product ? 'Editar producto' : 'Nuevo producto'} onClose={onClose} center
      footer={<>
        {error && <div className="error" style={{ marginBottom: 10 }}>{error}</div>}
        <div className="row">{product && <button className="btn danger" onClick={remove}>Borrar</button>}<div className="spacer" /><button className="btn" onClick={onClose}>Cancelar</button><button className="btn primary" disabled={busy} onClick={save}>{busy ? 'Guardando…' : 'Guardar'}</button></div>
      </>}>
      <div className="row" style={{ gap: 14, alignItems: 'flex-start' }}>
        <div style={{ width: 120 }}>
          <div style={{ position: 'relative' }}>
            <ProductImage url={f.imageUrl || null} name={f.name || '?'} size={120} />
            {uploading && <div style={{ position: 'absolute', inset: 0, borderRadius: 14, background: 'rgba(0,0,0,.45)', color: '#fff', display: 'grid', placeItems: 'center', fontSize: 12, fontWeight: 700 }}>Subiendo…</div>}
          </div>
          <label className="btn sm block" style={{ marginTop: 6 }}>📷 Tomar foto
            <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ''; if (x) upload(x); }} />
          </label>
          <label className="btn sm block" style={{ marginTop: 6 }}>🖼️ Galería
            <input type="file" accept="image/*" hidden onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ''; if (x) upload(x); }} />
          </label>
          {f.imageUrl && <button className="btn sm ghost block" style={{ marginTop: 2 }} onClick={() => setF({ ...f, imageUrl: '' })}>Quitar foto</button>}
        </div>
        <div style={{ flex: 1 }}>
          <label className="label" style={{ marginTop: 0 }}>Nombre</label>
          <input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Perro Especial" />
          <div className="row" style={{ gap: 10 }}>
            <div style={{ flex: 1 }}><label className="label">Precio en $</label><input className="input num" inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} placeholder="3,50" /></div>
            <div style={{ flex: 1 }}><label className="label">Categoría</label>
              <select className="select" value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })}>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
          </div>
        </div>
      </div>
      <label className="label">Descripción</label>
      <textarea className="textarea" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="Salchicha, papitas, repollo, queso y salsas de la casa" />
      <div className="row" style={{ gap: 10 }}>
        <div style={{ flex: 1 }}><label className="label">Estación de cocina</label><input className="input" value={f.station} onChange={(e) => setF({ ...f, station: e.target.value })} placeholder="Plancha, Freidora, Barra…" /></div>
        <div style={{ flex: 1 }}><label className="label">Etiquetas (separadas por coma)</label><input className="input" value={f.tags} onChange={(e) => setF({ ...f, tags: e.target.value })} placeholder="Popular, Picante" /></div>
      </div>

      <div className="row" style={{ marginTop: 22, marginBottom: 4 }}>
        <b style={{ fontSize: 15 }}>Ingredientes</b>
        <span className="spacer" />
        {(() => {
          const { cost, linked } = recipeCost(ings.map((i) => { const it = inventory.find((x) => x.id === i.inventoryItemId); return { inventoryItemId: i.inventoryItemId, qtyMilli: it ? parseQtySmall(i.qty || '0', it.unit) ?? 0 : 0 }; }), inventory);
          const price = parseAmountToCents(f.price) ?? 0;
          return linked > 0 && price > 0 ? <span className="tag t-teal">Costo {fmtUsd(cost)} · Margen {Math.round(((price - cost) / price) * 100)}%</span> : null;
        })()}
      </div>
      <p className="xs dim" style={{ marginBottom: 10 }}>Lo que lleva el producto. El cliente desmarca lo que no quiere. Enlaza cada ingrediente a un insumo para descontar el inventario al vender.</p>
      <div className="stack" style={{ gap: 6 }}>
        {ings.map((i, idx) => {
          const it = inventory.find((x) => x.id === i.inventoryItemId);
          return (
            <div key={idx} className="row" style={{ gap: 6, flexWrap: 'wrap', background: 'var(--s2)', borderRadius: 12, padding: 8 }}>
              <input className="input" style={{ flex: '2 1 140px' }} value={i.name} onChange={(e) => setI(idx, { name: e.target.value })} />
              <button className={`btn sm ${i.removable ? '' : 'violet'}`} title="¿El cliente lo puede quitar?" onClick={() => setI(idx, { removable: !i.removable })}>
                {i.removable ? 'Se puede quitar' : '🔒 Siempre va'}
              </button>
              <select className="select" style={{ flex: '2 1 150px' }} value={i.inventoryItemId} onChange={(e) => setI(idx, { inventoryItemId: e.target.value })}>
                <option value="">— Sin insumo —</option>
                {inventory.filter((x) => x.active).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
              {it && (
                <div className="row" style={{ gap: 4 }}>
                  <input className="input num" style={{ width: 80 }} inputMode="decimal" placeholder="0" value={i.qty} onChange={(e) => setI(idx, { qty: e.target.value })} />
                  <span className="sm dim">{SUBUNIT_LABEL[it.unit]}</span>
                </div>
              )}
              <button className="btn ghost sm" onClick={() => setIngs(ings.filter((_, j) => j !== idx))} aria-label="Quitar ingrediente">✕</button>
            </div>
          );
        })}
        <div className="row" style={{ gap: 6 }}>
          <input className="input" placeholder="Agregar ingrediente (ej: Cebolla)" value={newIng} onChange={(e) => setNewIng(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addIngredient(); } }} />
          <button className="btn" onClick={addIngredient}>+ Agregar</button>
        </div>
      </div>

      <div className="row" style={{ marginTop: 22, marginBottom: 6 }}><b style={{ fontSize: 15 }}>Extras y opciones</b></div>
      <p className="xs dim" style={{ marginBottom: 10 }}>Extras con precio (queso, tocineta) y opciones para elegir (tamaño, término, sabor).</p>
      {groups.map((g, gi) => (
        <div key={gi} className="card" style={{ marginBottom: 10 }}>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <span className={`tag ${g.kind === 'REMOVE' ? 't-red' : g.kind === 'ADD' ? 't-teal' : 't-blue'}`}>{MODIFIER_KIND_LABEL[g.kind]}</span>
            <input className="input" style={{ flex: 1, minWidth: 160 }} value={g.name} onChange={(e) => setG(gi, { name: e.target.value })} />
            {g.kind === 'CHOOSE' && <label className="row sm"><input type="checkbox" checked={g.required} onChange={(e) => setG(gi, { required: e.target.checked })} /> Obligatorio</label>}
            {g.kind === 'ADD' && <input className="input" style={{ width: 110 }} inputMode="numeric" placeholder="Máx. (opc.)" value={g.maxSelect} onChange={(e) => setG(gi, { maxSelect: e.target.value.replace(/\D/g, '') })} />}
            <button className="btn ghost sm" onClick={() => setGroups(groups.filter((_, j) => j !== gi))}>Quitar grupo</button>
          </div>
          <div className="stack" style={{ gap: 6, marginTop: 10 }}>
            {g.modifiers.map((m, mi) => (
              <div key={mi} className="row" style={{ gap: 6 }}>
                <input className="input" placeholder="Nombre de la opción" value={m.name} onChange={(e) => setM(gi, mi, { name: e.target.value })} />
                {g.kind !== 'REMOVE' && <input className="input num" style={{ width: 110 }} inputMode="decimal" placeholder="+$ 0,00" value={m.price} onChange={(e) => setM(gi, mi, { price: e.target.value })} />}
                <button className="btn ghost sm" onClick={() => setG(gi, { modifiers: g.modifiers.filter((_, j) => j !== mi) })} aria-label="Quitar opción">✕</button>
              </div>
            ))}
            <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => setG(gi, { modifiers: [...g.modifiers, { name: '', price: '' }] })}>+ Opción</button>
          </div>
        </div>
      ))}
      <div className="row" style={{ flexWrap: 'wrap' }}>
        {(['ADD', 'CHOOSE'] as ModifierKind[]).map((k) => (
          <button key={k} className="btn sm" onClick={() => setGroups([...groups, structuredClone(TEMPLATES[k])])}>+ {MODIFIER_KIND_LABEL[k]}</button>
        ))}
      </div>
    </Sheet>
  );
}
