import { useEffect, useMemo, useState } from 'react';
import type { OrderDTO } from '@mesaqr/shared';
import { Sheet } from '../components/ui';
import { guardarImpresora, imprimirComanda, imprimirPrueba, leerImpresora, yaImpreso, type AjustesImpresora } from '../lib/imprimir';
import { useAuth } from '../auth/AuthContext';
import { usePanel } from './PanelContext';

/** Ajustes de impresión de ESTE equipo (cambian cuando alguien los guarda). */
export function useImpresora() {
  const [a, setA] = useState(leerImpresora);
  useEffect(() => {
    const f = () => setA(leerImpresora());
    window.addEventListener('kf:impresora', f);
    return () => window.removeEventListener('kf:impresora', f);
  }, []);
  return a;
}

/**
 * Impresión automática: cada pedido nuevo (aún sin empezar) que este equipo no haya impreso.
 * Como mira la lista de pedidos y no solo el aviso en vivo, también imprime los que llegaron
 * mientras se cayó el internet, apenas vuelve.
 */
export function useImpresionAutomatica(orders: OrderDTO[]) {
  const a = useImpresora();
  const { tenant } = useAuth();
  useEffect(() => {
    if (!a.auto || !tenant) return;
    const desde = a.desde ? new Date(a.desde).getTime() : Date.now();
    for (const o of orders) {
      if (o.status !== 'RECEIVED' || yaImpreso(o.id) || new Date(o.createdAt).getTime() < desde - 5000) continue;
      imprimirComanda(o, tenant.name, a);
    }
  }, [orders, a, tenant]);
}

/** Botón "Impresora" con los ajustes del equipo. */
export function BotonImpresora() {
  const a = useImpresora();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn" onClick={() => setOpen(true)} title="Imprimir comandas en este equipo">
        🖨 {a.auto ? <>Impresora <span className="tag t-teal">auto</span></> : 'Impresora'}
      </button>
      {open && <AjustesImpresoraSheet onClose={() => setOpen(false)} />}
    </>
  );
}

function AjustesImpresoraSheet({ onClose }: { onClose: () => void }) {
  const { tenant } = useAuth();
  const { orders, menu } = usePanel();
  const [a, setA] = useState<AjustesImpresora>(leerImpresora);
  const estaciones = useMemo(() => {
    const s = new Set<string>();
    menu.forEach((c) => c.products.forEach((p) => p.station && s.add(p.station)));
    orders.forEach((o) => o.items.forEach((i) => i.station && s.add(i.station)));
    return [...s].sort();
  }, [menu, orders]);

  function guardar() {
    const nuevo = { ...a, desde: a.auto ? (leerImpresora().auto ? leerImpresora().desde : new Date().toISOString()) : undefined };
    guardarImpresora(nuevo);
    onClose();
  }

  return (
    <Sheet title="Impresora de comandas" onClose={onClose}
      footer={<div className="row" style={{ gap: 8 }}>
        <button className="btn lg" onClick={() => tenant && imprimirPrueba(tenant.name, a)}>Imprimir prueba</button>
        <button className="btn primary lg" style={{ flex: 1 }} onClick={guardar}>Guardar</button>
      </div>}>
      <p className="sm muted">Esto se guarda <b>solo en este equipo</b>: actívalo en la computadora o tablet que tiene la impresora conectada.</p>
      <label className="row" style={{ marginTop: 14, gap: 10 }}>
        <input type="checkbox" checked={a.auto} onChange={(e) => setA({ ...a, auto: e.target.checked })} />
        <span><b>Imprimir solo cada pedido nuevo</b><div className="xs dim">También los que lleguen mientras no haya internet, apenas vuelva.</div></span>
      </label>
      <div className="label" style={{ marginTop: 14 }}>Ancho del papel</div>
      <div className="row" style={{ gap: 6 }}>
        {([80, 58] as const).map((w) => (
          <button key={w} type="button" className={`chip${a.ancho === w ? ' on' : ''}`} aria-pressed={a.ancho === w} onClick={() => setA({ ...a, ancho: w })}>{w} mm</button>
        ))}
      </div>
      <div className="label" style={{ marginTop: 14 }}>Qué imprime</div>
      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
        <button type="button" className={`chip${!a.estacion ? ' on' : ''}`} aria-pressed={!a.estacion} onClick={() => setA({ ...a, estacion: null })}>Todo el pedido</button>
        {estaciones.map((s) => (
          <button key={s} type="button" className={`chip${a.estacion === s ? ' on' : ''}`} aria-pressed={a.estacion === s} onClick={() => setA({ ...a, estacion: s })}>Solo {s}</button>
        ))}
      </div>
      <div className="label" style={{ marginTop: 14 }}>Copias</div>
      <div className="row" style={{ gap: 6 }}>
        {([1, 2] as const).map((n) => (
          <button key={n} type="button" className={`chip${a.copias === n ? ' on' : ''}`} aria-pressed={a.copias === n} onClick={() => setA({ ...a, copias: n })}>{n}</button>
        ))}
      </div>
      <details style={{ marginTop: 16 }}>
        <summary className="sm b" style={{ cursor: 'pointer' }}>Para que imprima sin preguntar</summary>
        <ul className="sm muted" style={{ marginTop: 6, paddingLeft: 18 }}>
          <li><b>Computadora (Chrome):</b> crea un acceso directo de Chrome y agrégale al final <code>--kiosk-printing</code>. Elige la impresora térmica como predeterminada en Windows.</li>
          <li><b>Android con impresora Bluetooth:</b> instala una app de servicio de impresión (por ejemplo RawBT) y elígela al imprimir la prueba.</li>
          <li>En el cuadro de imprimir, pon márgenes en “Ninguno” y desactiva “Encabezados y pies de página”.</li>
        </ul>
      </details>
    </Sheet>
  );
}

/** Botón chico para reimprimir una comanda. */
export function BotonReimprimir({ order }: { order: OrderDTO }) {
  const { tenant } = useAuth();
  const { show } = usePanel();
  return (
    <button className="btn sm ghost" title="Imprimir comanda" aria-label={`Imprimir comanda #${order.number}`}
      onClick={() => { if (tenant && !imprimirComanda(order, tenant.name)) show('Este pedido no tiene platos de la estación de este equipo', 'err'); }}>
      🖨
    </button>
  );
}
