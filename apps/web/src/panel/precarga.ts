/**
 * Las pantallas del panel se descargan aparte (el cliente del QR no las necesita). Para que
 * no haya esperas:
 *  - al abrir la app en /panel/<pantalla>, esa pantalla empieza a bajar de una vez, junto con
 *    el resto (no después de que llegue el panel y la sesión);
 *  - con el panel ya abierto, las demás pantallas del rol bajan en segundo plano, así cambiar
 *    de pestaña es inmediato (y quedan guardadas para la próxima vez).
 */
export const PANTALLAS = {
  resumen: () => import('./Resumen'),
  sala: () => import('./Sala'),
  cocina: () => import('./Cocina'),
  caja: () => import('./Caja'),
  reportes: () => import('./Reportes'),
  historial: () => import('./Historial'),
  menu: () => import('./MenuEditor'),
  inventario: () => import('./Inventario'),
  mesas: () => import('./Mesas'),
  delivery: () => import('./Delivery'),
  entregas: () => import('./Entregas'),
  ajustes: () => import('./Ajustes'),
  plataforma: () => import('./Plataforma'),
} as const;
export type Pantalla = keyof typeof PANTALLAS;

const es = (t: string): t is Pantalla => t in PANTALLAS;

/** Al arrancar: si la dirección es del panel, empieza a bajar el panel y esa pantalla. */
export function precargarRutaActual(pathname: string) {
  const m = pathname.match(/^\/panel(?:\/([a-z]+))?/);
  if (!m) return;
  void import('./PanelLayout').catch(() => {});
  if (m[1] && es(m[1])) void PANTALLAS[m[1]]().catch(() => {});
}

/** Con el panel ya en pantalla: baja las otras pestañas del rol sin estorbar. */
export function precargarPestanas(tabs: string[]) {
  const con = (navigator as unknown as { connection?: { saveData?: boolean } }).connection;
  if (con?.saveData) return; // el teléfono pidió ahorrar datos
  const pendientes = tabs.filter(es);
  const siguiente = () => {
    const t = pendientes.shift();
    if (!t) return;
    void PANTALLAS[t]().catch(() => {}).finally(() => esperar(siguiente));
  };
  const esperar = (f: () => void) => {
    const ric = (window as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
    if (ric) ric(f, { timeout: 3000 }); else setTimeout(f, 200);
  };
  // se espera un poco para no competir con los datos de la pantalla que se está abriendo
  setTimeout(() => esperar(siguiente), 2500);
}
