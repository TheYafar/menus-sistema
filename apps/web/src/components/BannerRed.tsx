import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { red$ } from '../lib/api';

/** Franja arriba cuando se va el internet; se quita sola al volver (con un "listo" breve). */
export function BannerRed() {
  const { sinRed, pendientes } = useSyncExternalStore(red$.subscribe, red$.get);
  const [volvio, setVolvio] = useState(false);
  const antes = useRef(sinRed);
  useEffect(() => {
    if (antes.current && !sinRed) {
      setVolvio(true);
      const t = setTimeout(() => setVolvio(false), 2500);
      antes.current = sinRed;
      return () => clearTimeout(t);
    }
    antes.current = sinRed;
  }, [sinRed]);

  if (!sinRed && !volvio) return null;
  return (
    <div className={`banner-red${sinRed ? '' : ' ok'}`} role="status" aria-live="polite">
      {sinRed
        ? <><span className="pulso" aria-hidden="true" /> Sin conexión — {pendientes > 0 ? `reintentando enviar ${pendientes === 1 ? '1 cambio' : `${pendientes} cambios`}…` : 'reintentando…'}</>
        : <>✓ Conexión recuperada</>}
    </div>
  );
}
