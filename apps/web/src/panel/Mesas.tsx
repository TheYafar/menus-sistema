import { useState } from 'react';
import type { TableDTO } from '@mesaqr/shared';
import { api } from '../lib/api';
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

/** Mesas, zonas y QR imprimibles. */
export function Mesas() {
  const { tables, reloadTables, show } = usePanel();
  const { tenant } = useAuth();
  const [count, setCount] = useState('10');
  const [zone, setZone] = useState('');

  async function run(fn: () => Promise<unknown>, ok?: string) {
    try { await fn(); await reloadTables(); if (ok) show(ok, 'ok'); } catch (e) { show((e as Error).message, 'err'); }
  }
  const link = (t: TableDTO) => `${window.location.origin}/m/${t.qrToken}`;

  return (
    <>
      <div className="panelbox noprint" style={{ marginBottom: 14 }}>
        <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
          <b>Agregar mesas</b>
          <input className="input" style={{ width: 90 }} inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value.replace(/\D/g, ''))} />
          <input className="input" style={{ width: 200 }} placeholder="Zona (ej: Terraza)" value={zone} onChange={(e) => setZone(e.target.value)} />
          <button className="btn primary" onClick={() => run(() => api('/tables/bulk', { body: { count: Number(count) || 1, zone: zone.trim() || null } }), 'Mesas creadas')}>Crear</button>
          <div className="spacer" />
          <button className="btn" onClick={() => window.print()} disabled={!tables.length}>🖨 Imprimir todos los QR</button>
        </div>
        <p className="xs dim" style={{ marginTop: 8 }}>Cada QR abre el menú de <b>{tenant?.name}</b> identificando la mesa. Si un QR se daña o lo copian, usa “Nuevo QR”: el anterior deja de funcionar.</p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(230px, 100%), 1fr))', gap: 14 }}>
        {tables.map((t) => (
          <div key={t.id} className="panelbox" style={{ textAlign: 'center', breakInside: 'avoid' }}>
            <div className="xs b" style={{ color: 'var(--accent)', letterSpacing: '.06em' }}>ESCANEA, PIDE Y PAGA</div>
            <div style={{ display: 'grid', placeItems: 'center', margin: '10px 0' }}><QrImage table={t} /></div>
            <div style={{ fontSize: 20, fontWeight: 800 }}>{t.name}</div>
            <div className="xs dim">{tenant?.name}{t.zone ? ` · ${t.zone}` : ''}</div>
            <div className="row noprint" style={{ justifyContent: 'center', marginTop: 10, flexWrap: 'wrap', gap: 6 }}>
              <a className="btn sm" href={link(t)} target="_blank" rel="noreferrer">Abrir</a>
              <button className="btn sm" onClick={() => { navigator.clipboard?.writeText(link(t)); show('Link copiado', 'ok'); }}>Copiar link</button>
              <button className="btn sm" onClick={() => { const n = prompt('Nombre de la mesa', t.name); if (n?.trim()) run(() => api(`/tables/${t.id}`, { method: 'PATCH', body: { name: n.trim() } })); }}>Renombrar</button>
              <button className="btn sm" onClick={() => confirm(`¿Generar un QR nuevo para ${t.name}? El impreso dejará de funcionar.`) && run(() => api(`/tables/${t.id}/regenerate-qr`, { method: 'POST' }), 'QR nuevo generado')}>Nuevo QR</button>
              <button className="btn sm danger" onClick={() => confirm(`¿Borrar ${t.name}?`) && run(() => api(`/tables/${t.id}`, { method: 'DELETE' }), 'Mesa borrada')}>Borrar</button>
            </div>
          </div>
        ))}
      </div>
      {!tables.length && <div className="empty">Crea tus mesas arriba para generar sus QR</div>}
    </>
  );
}
