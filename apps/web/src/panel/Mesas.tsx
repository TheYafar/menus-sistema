import { useMemo, useState } from 'react';
import type { TableDTO } from '@mesaqr/shared';
import { api } from '../lib/api';
import { Sheet } from '../components/ui';
import { useAuth } from '../auth/AuthContext';
import { usePanel } from './PanelContext';

function QrImage({ table, size = 150 }: { table: TableDTO; size?: number }) {
  // la cookie de sesión va sola con la imagen; el ?v= fuerza a recargar si se regenera el QR
  return (
    <div style={{ width: size, height: size, background: '#fff', borderRadius: 10, padding: 6 }}>
      <img src={`/api/tables/${table.id}/qr.svg?v=${table.qrToken}`} alt={`QR ${table.name}`} style={{ width: '100%', height: '100%' }} />
    </div>
  );
}

/**
 * Mesas, áreas y QR imprimibles.
 *
 * El "área" es opcional: sirve para agrupar las mesas por dónde están (Salón, Terraza, Barra,
 * Piso 2…). Se ve en la Sala y en el aviso que le llega al mesonero ("Mesa 4 · Terraza").
 * Si el local es un solo espacio, se deja vacía y todo funciona igual.
 */
export function Mesas() {
  const { tables, reloadTables, show } = usePanel();
  const { tenant } = useAuth();
  const [count, setCount] = useState('10');
  const [zone, setZone] = useState('');
  const [editando, setEditando] = useState<TableDTO | null>(null);

  async function run(fn: () => Promise<unknown>, ok?: string) {
    try { await fn(); await reloadTables(); if (ok) show(ok, 'ok'); } catch (e) { show((e as Error).message, 'err'); }
  }
  const link = (t: TableDTO) => `${window.location.origin}/m/${t.qrToken}`;
  const areas = useMemo(() => [...new Set(tables.map((t) => t.zone).filter((z): z is string => !!z))], [tables]);
  const grupos = useMemo(() => {
    const m = new Map<string, TableDTO[]>();
    for (const t of tables) m.set(t.zone ?? '', [...(m.get(t.zone ?? '') ?? []), t]);
    return [...m.entries()].sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : 0));
  }, [tables]);

  const renombrarArea = (vieja: string) => {
    const nueva = prompt(`Nuevo nombre para el área "${vieja}" (vacío para quitarla)`, vieja);
    if (nueva === null) return;
    const mesas = tables.filter((t) => t.zone === vieja);
    void run(() => Promise.all(mesas.map((t) => api(`/tables/${t.id}`, { method: 'PATCH', body: { zone: nueva.trim() || null } }))), 'Área actualizada');
  };

  return (
    <>
      <datalist id="areas">{areas.map((a) => <option key={a} value={a} />)}</datalist>
      <div className="panelbox noprint" style={{ marginBottom: 14 }}>
        <div className="row" style={{ flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}><span className="xs b muted">Cuántas mesas</span>
            <input className="input" style={{ width: 90 }} inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value.replace(/\D/g, ''))} /></label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: '1 1 180px' }}><span className="xs b muted">Área (opcional)</span>
            <input className="input" list="areas" placeholder="Ej: Salón, Terraza, Piso 2" value={zone} onChange={(e) => setZone(e.target.value)} /></label>
          <button className="btn primary" onClick={() => run(() => api('/tables/bulk', { body: { count: Number(count) || 1, zone: zone.trim() || null } }), 'Mesas creadas')}>Crear mesas</button>
          <div className="spacer" />
          <button className="btn" onClick={() => window.print()} disabled={!tables.length}>🖨 Imprimir todos los QR</button>
        </div>
        <p className="xs dim" style={{ marginTop: 10 }}>
          <b>Área:</b> agrupa tus mesas según dónde están (salón, terraza, barra, segundo piso…). El mesonero la ve en la Sala y en el aviso
          cuando una mesa lo llama, así sabe a dónde ir. Si tu local es un solo espacio, déjala vacía. Se puede cambiar cuando quieras con “Editar”.
        </p>
        <p className="xs dim" style={{ marginTop: 4 }}>Cada QR abre el menú de <b>{tenant?.name}</b> identificando la mesa. Si un QR se daña o lo copian, usa “Nuevo QR”: el anterior deja de funcionar.</p>
      </div>

      {grupos.map(([area, mesas]) => (
        <section key={area || '-'} style={{ marginBottom: 18 }}>
          {(grupos.length > 1 || area) && (
            <div className="row noprint" style={{ margin: '0 2px 10px', gap: 8 }}>
              <b style={{ fontSize: 16 }}>{area || 'Sin área'}</b><span className="tag t-gray">{mesas.length} mesa{mesas.length === 1 ? '' : 's'}</span>
              {area && <button className="btn sm ghost" onClick={() => renombrarArea(area)}>Renombrar área</button>}
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(230px, 100%), 1fr))', gap: 14 }}>
            {mesas.map((t) => (
              <div key={t.id} className="panelbox" style={{ textAlign: 'center', breakInside: 'avoid' }}>
                <div className="xs b" style={{ color: 'var(--accent)', letterSpacing: '.06em' }}>ESCANEA, PIDE Y PAGA</div>
                <div style={{ display: 'grid', placeItems: 'center', margin: '10px 0' }}><QrImage table={t} /></div>
                <div style={{ fontSize: 20, fontWeight: 800 }}>{t.name}</div>
                <div className="xs dim">{tenant?.name}{t.zone ? ` · ${t.zone}` : ''}</div>
                <div className="row noprint" style={{ justifyContent: 'center', marginTop: 10, flexWrap: 'wrap', gap: 6 }}>
                  <button className="btn sm" onClick={() => setEditando(t)}>Editar</button>
                  <a className="btn sm" href={link(t)} target="_blank" rel="noreferrer">Abrir</a>
                  <button className="btn sm" onClick={() => { navigator.clipboard?.writeText(link(t)); show('Link copiado', 'ok'); }}>Copiar link</button>
                  <button className="btn sm" onClick={() => confirm(`¿Generar un QR nuevo para ${t.name}? El impreso dejará de funcionar.`) && run(() => api(`/tables/${t.id}/regenerate-qr`, { method: 'POST' }), 'QR nuevo generado')}>Nuevo QR</button>
                  <button className="btn sm danger" onClick={() => confirm(`¿Borrar ${t.name}?`) && run(() => api(`/tables/${t.id}`, { method: 'DELETE' }), 'Mesa borrada')}>Borrar</button>
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
      {!tables.length && <div className="empty">Crea tus mesas arriba para generar sus QR</div>}
      {editando && <EditarMesa mesa={editando} onClose={() => setEditando(null)} onGuardar={(body) => run(() => api(`/tables/${editando.id}`, { method: 'PATCH', body }), 'Mesa guardada').then(() => setEditando(null))} />}
    </>
  );
}

function EditarMesa({ mesa, onClose, onGuardar }: { mesa: TableDTO; onClose: () => void; onGuardar: (b: { name: string; zone: string | null }) => void }) {
  const [name, setName] = useState(mesa.name);
  const [zone, setZone] = useState(mesa.zone ?? '');
  return (
    <Sheet title={`Editar ${mesa.name}`} onClose={onClose} center
      footer={<button className="btn primary lg block" disabled={!name.trim()} onClick={() => onGuardar({ name: name.trim(), zone: zone.trim() || null })}>Guardar</button>}>
      <label className="label" htmlFor="m-n">Nombre</label>
      <input id="m-n" className="input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
      <label className="label" htmlFor="m-z">Área (opcional)</label>
      <input id="m-z" className="input" list="areas" placeholder="Ej: Salón, Terraza, Piso 2" value={zone} maxLength={40} onChange={(e) => setZone(e.target.value)} />
      <p className="xs dim" style={{ marginTop: 6 }}>El QR impreso sigue funcionando: cambiar el nombre o el área no lo cambia.</p>
    </Sheet>
  );
}
