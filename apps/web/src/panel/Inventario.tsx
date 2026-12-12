import { useEffect, useMemo, useState } from 'react';
import { confirmar, preguntar } from '../components/dialogo';
import {
  MOVEMENT_LABEL, UNIT_LABEL, UNIT_NAME, costOf, fmtUsd, formatCents, formatQty, parseAmountToCents, parseQtyBig, qtyBigValue,
  type InventoryItemDTO, type StockMovementDTO, type StockMovementType, type Unit,
} from '@mesaqr/shared';
import { api } from '../lib/api';
import { useData } from '../lib/hooks';
import { Sheet } from '../components/ui';
import { useAuth } from '../auth/AuthContext';
import { usePanel } from './PanelContext';

type MoveKind = Exclude<StockMovementType, 'SALE' | 'RETURN'>;
const MOVE_TAG: Record<StockMovementType, string> = { PURCHASE: 't-blue', SALE: 't-gray', RETURN: 't-teal', WASTE: 't-sun', ADJUST: 't-violet' };

export function Inventario() {
  const { inventory, menu, reloadInventory, show } = usePanel();
  const { user } = useAuth();
  const isAdmin = user?.role === 'OWNER' || user?.role === 'MANAGER';
  const isOwner = user?.role === 'OWNER';
  const movements = useData(() => api<StockMovementDTO[]>('/inventory/movements'), []);
  const [cat, setCat] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<InventoryItemDTO | 'new' | null>(null);
  const [moving, setMoving] = useState<{ kind: MoveKind; item?: InventoryItemDTO } | null>(null);
  useEffect(() => { movements.reload(); }, [inventory]); // eslint-disable-line react-hooks/exhaustive-deps

  const cats = useMemo(() => [...new Set(inventory.map((i) => i.category).filter(Boolean))] as string[], [inventory]);
  const list = inventory.filter((i) => (!cat || i.category === cat) && (!q || i.name.toLowerCase().includes(q.toLowerCase())));
  const value = inventory.reduce((s, i) => s + costOf(Math.max(0, i.stockMilli), i.costCents ?? 0), 0);
  const low = inventory.filter((i) => i.active && i.stockMilli <= i.minStockMilli);
  const soldOut = menu.flatMap((c) => c.products).filter((p) => p.autoDisabled);

  return (
    <>
      <div className="kpis">
        {isOwner ? (
          <div className="kpi" style={{ ['--kc' as string]: 'var(--blue)' }}><div className="l">Valor del inventario</div><div className="v num">{fmtUsd(value)}</div><div className="s">{inventory.length} insumos</div></div>
        ) : (
          <div className="kpi" style={{ ['--kc' as string]: 'var(--blue)' }}><div className="l">Insumos</div><div className="v num">{inventory.length}</div><div className="s">Costos: solo los ve el propietario</div></div>
        )}
        <div className="kpi" style={{ ['--kc' as string]: 'var(--sun)' }}><div className="l">Bajo el mínimo</div><div className="v num" style={{ color: low.length ? '#C27C00' : undefined }}>{low.length}</div><div className="s">{low.slice(0, 3).map((i) => i.name).join(', ') || 'Todo en orden'}</div></div>
        <div className="kpi" style={{ ['--kc' as string]: 'var(--red)' }}><div className="l">Agotados en el menú</div><div className="v num" style={{ color: soldOut.length ? 'var(--red)' : undefined }}>{soldOut.length}</div><div className="s">{soldOut.map((p) => p.name).join(', ') || 'Ninguno'}</div></div>
      </div>

      <div className="row inv-bar" style={{ marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
        <input className="input inv-q" type="search" style={{ width: 220 }} placeholder="Buscar insumo…" value={q} onChange={(e) => setQ(e.target.value)} />
        <nav className="seg" style={{ background: 'var(--s2)', borderRadius: 12, padding: 3 }}>
          <button type="button" aria-pressed={!cat} className={!cat ? 'active' : ''} onClick={() => setCat(null)}>Todos</button>
          {cats.map((c) => <button type="button" key={c} aria-pressed={cat === c} className={cat === c ? 'active' : ''} onClick={() => setCat(c)}>{c}</button>)}
        </nav>
        <div className="spacer" />
        {isAdmin && <button className="btn" onClick={() => setMoving({ kind: 'WASTE' })}>Registrar merma</button>}
        {isAdmin && <button className="btn" onClick={() => setMoving({ kind: 'ADJUST' })}>Conteo físico</button>}
        {isAdmin && <button className="btn" onClick={() => setMoving({ kind: 'PURCHASE' })}>+ Compra</button>}
        {isAdmin && <button className="btn primary" onClick={() => setEditing('new')}>+ Nuevo insumo</button>}
      </div>

      <div className="split" style={{ ['--cols' as string]: '1fr 380px' }}>
        <div className="panelbox" style={{ padding: 6, overflowX: 'auto' }}>
          <div className="tscroll"><table className="t inv">
            <thead><tr><th>Insumo</th><th>Stock</th><th>Mínimo</th><th>Nivel</th>{isOwner && <th>Costo</th>}<th>Estado</th><th /></tr></thead>
            <tbody>
              {list.map((i) => {
                const out = i.stockMilli <= 0;
                const isLow = i.stockMilli <= i.minStockMilli;
                const pct = Math.max(0, Math.min(100, (i.stockMilli / Math.max(1, i.minStockMilli * 2)) * 100));
                return (
                  <tr key={i.id} style={{ opacity: i.active ? 1 : .5 }}>
                    <td className="iv-name"><div className="sb">{i.name}</div><div className="xs dim">{i.category ?? 'Sin categoría'} · usado en {i.usedIn} producto{i.usedIn === 1 ? '' : 's'}</div></td>
                    <td className="num b iv-stock" data-l="Stock" style={{ color: out ? 'var(--red)' : undefined }}>{formatQty(i.stockMilli, i.unit)}</td>
                    <td className="num dim iv-min" data-l="Mínimo">{formatQty(i.minStockMilli, i.unit)}</td>
                    <td className="iv-lvl"><div className="iv-bar" style={{ width: 110, height: 7, background: 'var(--s3)', borderRadius: 4, overflow: 'hidden' }}><div style={{ width: `${pct}%`, height: '100%', borderRadius: 4, background: out ? 'var(--red)' : isLow ? 'var(--sun)' : 'var(--teal)' }} /></div></td>
                    {isOwner && <td className="num iv-cost" data-l="Costo">{fmtUsd(i.costCents ?? 0)}<span className="dim">/{UNIT_LABEL[i.unit]}</span></td>}
                    <td className="iv-st"><span className={`tag ${out ? 't-red' : isLow ? 't-sun' : 't-teal'}`}>{out ? 'Agotado' : isLow ? 'Bajo mínimo' : 'OK'}</span></td>
                    <td className="iv-act" style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      {isAdmin && <button className="btn sm" onClick={() => setMoving({ kind: 'PURCHASE', item: i })}>+ Compra</button>}{' '}
                      {isAdmin && <button className="btn sm ghost" onClick={() => setEditing(i)}>Editar</button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table></div>
          {!list.length && <div className="empty" style={{ margin: 10 }}>{inventory.length ? 'Sin resultados' : 'Agrega tus insumos: pan, carne, papas, refrescos… por unidad, kilo o litro.'}</div>}
        </div>

        <div className="panelbox">
          <b style={{ fontSize: 16 }}>Movimientos recientes</b>
          <p className="xs dim" style={{ marginTop: 2 }}>Las ventas descuentan solas según la receta de cada producto.</p>
          <div style={{ marginTop: 8 }}>
            {movements.data?.slice(0, 25).map((m) => (
              <div key={m.id} className="ln" style={{ alignItems: 'center' }}>
                <span className="row" style={{ gap: 6, minWidth: 0 }}>
                  <span className={`tag ${MOVE_TAG[m.type]}`}>{MOVEMENT_LABEL[m.type]}</span>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.itemName}{m.note ? <span className="dim"> · {m.note}</span> : null}</span>
                </span>
                <span className="num b" style={{ color: m.qtyMilli < 0 ? 'var(--red)' : 'var(--teal)', whiteSpace: 'nowrap' }}>{m.qtyMilli > 0 ? '+' : ''}{formatQty(m.qtyMilli, m.unit)}</span>
              </div>
            ))}
            {!movements.data?.length && <div className="empty">Sin movimientos</div>}
          </div>
        </div>
      </div>

      {editing && <ItemSheet showCost={isOwner} item={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reloadInventory(); show('Insumo guardado', 'ok'); }} />}
      {moving && <MoveSheet kind={moving.kind} item={moving.item} items={inventory} onClose={() => setMoving(null)} onSaved={(msg) => { setMoving(null); reloadInventory(); movements.reload(); show(msg, 'ok'); }} />}
    </>
  );
}

function ItemSheet({ item, showCost, onClose, onSaved }: { item: InventoryItemDTO | null; showCost: boolean; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    name: item?.name ?? '', unit: (item?.unit ?? 'UNIT') as Unit, category: item?.category ?? '',
    stock: '', min: item ? qtyBigValue(item.minStockMilli) : '', cost: item?.costCents != null ? formatCents(item.costCents) : '',
  });
  const [error, setError] = useState<string | null>(null);
  async function save() {
    const minStockMilli = parseQtyBig(f.min || '0');
    const costCents = parseAmountToCents(f.cost || '0');
    const initial = f.stock ? parseQtyBig(f.stock) : 0;
    if (!f.name.trim()) return setError('Ponle nombre');
    if (minStockMilli == null || costCents == null || initial == null) return setError('Revisa los números (ej: 2,5)');
    const body = { name: f.name.trim(), unit: f.unit, category: f.category.trim() || null, minStockMilli, ...(showCost ? { costCents } : {}) };
    try {
      if (item) await api(`/inventory/${item.id}`, { method: 'PATCH', body });
      else await api('/inventory', { body: { ...body, initialStockMilli: initial } });
      onSaved();
    } catch (e) { setError((e as Error).message); }
  }
  async function remove() {
    if (!item || !(await confirmar({ titulo: `¿Borrar "${item.name}"?`, texto: 'Los productos que lo usan quedarán sin enlace.', aceptar: 'Borrar', peligro: true }))) return;
    try { await api(`/inventory/${item.id}`, { method: 'DELETE' }); onSaved(); } catch (e) { setError((e as Error).message); }
  }
  const u = UNIT_LABEL[f.unit];
  return (
    <Sheet title={item ? 'Editar insumo' : 'Nuevo insumo'} onClose={onClose} center
      footer={<>{error && <div className="error" style={{ marginBottom: 10 }}>{error}</div>}<div className="row">{item && <button className="btn danger" onClick={remove}>Borrar</button>}<div className="spacer" /><button className="btn" onClick={onClose}>Cancelar</button><button className="btn primary" onClick={save}>Guardar</button></div></>}>
      <label className="label" style={{ marginTop: 0 }}>Nombre</label>
      <input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Pan de perro, Papas, Aceite…" />
      <label className="label">¿Cómo lo mides?</label>
      <div className="row" style={{ gap: 8 }}>
        {(['UNIT', 'KG', 'L'] as Unit[]).map((x) => (
          <button key={x} className={`check ${f.unit === x ? 'on' : ''}`} style={{ flex: 1 }} disabled={!!item} onClick={() => setF({ ...f, unit: x })}>
            <span className="box">{f.unit === x ? '✓' : ''}</span>{UNIT_NAME[x]}
          </button>
        ))}
      </div>
      {item && <p className="xs dim" style={{ marginTop: 4 }}>La unidad no se cambia después de crear el insumo.</p>}
      <label className="label">Categoría</label>
      <input className="input" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} placeholder="Panadería, Proteínas, Bebidas…" />
      <div className="row" style={{ gap: 10 }}>
        {!item && <div style={{ flex: 1 }}><label className="label">Stock actual ({u})</label><input className="input num" inputMode="decimal" value={f.stock} onChange={(e) => setF({ ...f, stock: e.target.value })} placeholder="0" /></div>}
        <div style={{ flex: 1 }}><label className="label">Mínimo ({u})</label><input className="input num" inputMode="decimal" value={f.min} onChange={(e) => setF({ ...f, min: e.target.value })} placeholder="0" /></div>
        {showCost && <div style={{ flex: 1 }}><label className="label">Costo por {u} ($)</label><input className="input num" inputMode="decimal" value={f.cost} onChange={(e) => setF({ ...f, cost: e.target.value })} placeholder="0,00" /></div>}
      </div>
    </Sheet>
  );
}

const MOVE_COPY: Record<MoveKind, { title: string; qty: string; btn: string }> = {
  PURCHASE: { title: 'Registrar compra', qty: 'Cantidad comprada', btn: 'Sumar al inventario' },
  WASTE: { title: 'Registrar merma', qty: 'Cantidad perdida', btn: 'Descontar' },
  ADJUST: { title: 'Conteo físico', qty: 'Lo que contaste', btn: 'Ajustar al conteo' },
};

function MoveSheet({ kind, item, items, onClose, onSaved }: { kind: MoveKind; item?: InventoryItemDTO; items: InventoryItemDTO[]; onClose: () => void; onSaved: (msg: string) => void }) {
  const [itemId, setItemId] = useState(item?.id ?? items[0]?.id ?? '');
  const [qty, setQty] = useState('');
  const [cost, setCost] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const it = items.find((i) => i.id === itemId);
  const copy = MOVE_COPY[kind];
  async function save() {
    const qtyMilli = parseQtyBig(qty);
    if (!it || qtyMilli == null) return setError('Escribe la cantidad (ej: 2,5)');
    const costCents = cost.trim() ? parseAmountToCents(cost) : undefined;
    if (cost.trim() && costCents == null) return setError('Costo inválido');
    try {
      await api('/inventory/movements', { body: { itemId, type: kind, qtyMilli, costCents, note: note.trim() || undefined } });
      onSaved(`${copy.title}: ${it.name}`);
    } catch (e) { setError((e as Error).message); }
  }
  return (
    <Sheet title={copy.title} onClose={onClose} center
      footer={<>{error && <div className="error" style={{ marginBottom: 10 }}>{error}</div>}<button className="btn primary lg block" onClick={save}>{copy.btn}</button></>}>
      <label className="label" style={{ marginTop: 0 }}>Insumo</label>
      <select className="select" value={itemId} onChange={(e) => setItemId(e.target.value)}>
        {items.map((i) => <option key={i.id} value={i.id}>{i.name} ({formatQty(i.stockMilli, i.unit)})</option>)}
      </select>
      <label className="label">{copy.qty} {it && `(${UNIT_LABEL[it.unit]})`}</label>
      <input className="input num" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} placeholder={it?.unit === 'UNIT' ? '24' : '2,5'} autoFocus />
      {kind === 'PURCHASE' && (<><label className="label">Costo total de la compra ($) — opcional</label><input className="input num" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="30,00" /><p className="xs dim" style={{ marginTop: 4 }}>Con el costo se actualiza el costo promedio y el margen de tus platos.</p></>)}
      <label className="label">Nota</label>
      <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder={kind === 'WASTE' ? 'Se quemó, se venció…' : kind === 'PURCHASE' ? 'Proveedor, factura…' : ''} />
    </Sheet>
  );
}
