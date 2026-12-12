/**
 * Animación de carga (la misma que se ve al abrir la página, definida en index.html).
 * pantalla: ocupa toda la pantalla; si no, va dentro de la página (en el panel, entre pestañas).
 */
import { Component, type ReactNode } from 'react';

export function Cargando({ pantalla = false, texto }: { pantalla?: boolean; texto?: string }) {
  return (
    <div className={`kf-carga${pantalla ? '' : ' en-linea'}`} role="status" aria-label={texto ?? 'Cargando'}>
      <div className="kf-logo">K</div>
      <div className="kf-barra" />
      {texto && <div className="kf-texto">{texto}</div>}
    </div>
  );
}

const RECARGO = 'kf.recargo-version';

/** ¿Falló la descarga de una parte de la app? (pasa cuando se actualizó el sistema con la pestaña abierta) */
const esVersionVieja = (e: unknown) =>
  /dynamically imported module|Importing a module script failed|error loading dynamically|Failed to fetch dynamically|Unable to preload CSS/i.test(String((e as Error)?.message ?? e));

/** Recarga una sola vez (si vuelve a fallar enseguida, no entra en un ciclo). */
export function recargarPorVersion(): boolean {
  try {
    const ultima = Number(sessionStorage.getItem(RECARGO) ?? 0);
    if (Date.now() - ultima < 30_000) return false;
    sessionStorage.setItem(RECARGO, String(Date.now()));
  } catch { /* sin almacenamiento: recarga igual */ }
  window.location.reload();
  return true;
}

/**
 * Si algo falla al dibujar la página, en vez de quedar en blanco:
 *  - si es por una versión vieja de la app, recarga sola;
 *  - si no, muestra un mensaje con un botón para recargar.
 */
export class SinPantallaEnBlanco extends Component<{ children: ReactNode }, { error: unknown }> {
  state = { error: null as unknown };
  static getDerivedStateFromError(error: unknown) { return { error }; }
  componentDidCatch(error: unknown) {
    if (esVersionVieja(error)) recargarPorVersion();
    else console.error(error);
  }
  render() {
    if (!this.state.error) return this.props.children;
    if (esVersionVieja(this.state.error)) return <Cargando pantalla texto="Actualizando KiosFood…" />;
    return (
      <div className="auth-wrap">
        <div className="auth-card" style={{ textAlign: 'center', maxWidth: 420 }}>
          <h1 style={{ fontSize: 22 }}>Algo salió mal</h1>
          <p className="muted" style={{ marginTop: 8 }}>Recarga la página. Si sigue pasando, escríbenos y dinos qué estabas haciendo.</p>
          <button className="btn primary lg block" style={{ marginTop: 18 }} onClick={() => window.location.reload()}>Recargar</button>
        </div>
      </div>
    );
  }
}
