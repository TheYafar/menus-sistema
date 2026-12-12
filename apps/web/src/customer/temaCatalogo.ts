import { useEffect, useState } from 'react';
import type { CatalogoTema, LetraCatalogo, TenantPublicDTO } from '@mesaqr/shared';

/** Las letras se cargan solo si el local las usa (vienen del propio servidor, sin Google Fonts). */
const FUENTES: Record<LetraCatalogo, (() => Promise<unknown>) | null> = {
  moderna: null,
  elegante: () => Promise.all([import('@fontsource/playfair-display/latin-700.css'), import('@fontsource/playfair-display/latin-800.css')]),
  divertida: () => Promise.all([import('@fontsource/fredoka/latin-600.css'), import('@fontsource/fredoka/latin-700.css')]),
  fuerte: () => Promise.all([import('@fontsource/oswald/latin-600.css'), import('@fontsource/oswald/latin-700.css')]),
};
export const cargarLetra = (l: LetraCatalogo) => FUENTES[l]?.().catch(() => {});

/** ¿El color es claro? (amarillo, verde limón…): entonces el texto encima va oscuro para que se lea. */
export function colorClaro(hex: string | null): boolean {
  const m = hex && /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return false;
  const n = parseInt(m[1], 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] > 0.45;
}

/** Pone el estilo, la letra, los bordes y el color del catálogo en la página (y los quita al salir). */
export function useTemaCatalogo(tema: CatalogoTema | null, color: string | null) {
  const clave = tema ? `${tema.estilo}|${tema.letra}|${tema.bordes}|${color}` : '';
  useEffect(() => {
    if (!tema) return;
    const b = document.body.dataset, root = document.documentElement.style;
    const antes = root.getPropertyValue('--accent'), tintaAntes = root.getPropertyValue('--accent-ink');
    b.catEstilo = tema.estilo; b.catLetra = tema.letra; b.catBordes = tema.bordes;
    if (color) root.setProperty('--accent', color);
    if (colorClaro(color)) { b.catClaro = '1'; root.setProperty('--accent-ink', '#1E1406'); }
    cargarLetra(tema.letra);
    return () => {
      delete b.catEstilo; delete b.catLetra; delete b.catBordes; delete b.catClaro;
      if (antes) root.setProperty('--accent', antes); else root.removeProperty('--accent');
      if (tintaAntes) root.setProperty('--accent-ink', tintaAntes); else root.removeProperty('--accent-ink');
    };
  }, [clave]); // eslint-disable-line react-hooks/exhaustive-deps
}

export type DatosPrevia = Partial<Pick<TenantPublicDTO, 'catalogo' | 'primaryColor' | 'shareTitle' | 'shareDescription' | 'shareImageUrl'>>;

/**
 * Vista previa del panel: el catálogo abierto dentro del panel (iframe con ?vista=panel) recibe el
 * diseño sin guardar. Solo acepta mensajes de la ventana que lo contiene y del mismo sitio.
 */
export function useVistaPrevia(): DatosPrevia | null {
  const [datos, setDatos] = useState<DatosPrevia | null>(null);
  useEffect(() => {
    if (window.parent === window || new URLSearchParams(location.search).get('vista') !== 'panel') return;
    const on = (e: MessageEvent) => {
      if (e.origin !== location.origin || e.source !== window.parent) return;
      if (e.data?.tipo === 'kf-tema' && e.data.datos && typeof e.data.datos === 'object') setDatos(e.data.datos as DatosPrevia);
    };
    window.addEventListener('message', on);
    window.parent.postMessage({ tipo: 'kf-listo' }, location.origin);
    return () => window.removeEventListener('message', on);
  }, []);
  return datos;
}
