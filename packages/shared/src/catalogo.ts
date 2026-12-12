/**
 * Diseño del catálogo (el link /p/<local>): el dueño escoge el estilo, la letra, cómo se ven los
 * productos y qué información muestra. Se guarda en Tenant.catalogo; lo que falte toma el valor por defecto.
 */
export const ESTILOS = ['claro', 'crema', 'oscuro', 'color'] as const;
export const LETRAS = ['moderna', 'elegante', 'divertida', 'fuerte'] as const;
export const VISTAS = ['lista', 'cuadricula', 'grande'] as const;
export const PORTADAS = ['grande', 'compacta'] as const;
export const BORDES = ['redondos', 'rectos'] as const;

export type EstiloCatalogo = (typeof ESTILOS)[number];
export type LetraCatalogo = (typeof LETRAS)[number];
export type VistaCatalogo = (typeof VISTAS)[number];

export interface CatalogoTema {
  estilo: EstiloCatalogo;
  letra: LetraCatalogo;
  vista: VistaCatalogo;
  portada: (typeof PORTADAS)[number];
  bordes: (typeof BORDES)[number];
  /** mostrar el precio en bolívares debajo del precio en $ */
  verBs: boolean;
  buscador: boolean;
  /** barra destacada arriba del menú (promo del día, 2x1, etc.) */
  anuncio: string | null;
  horario: string | null;
  direccion: string | null;
  /** link de Google Maps (https) */
  mapsUrl: string | null;
  /** usuario de Instagram, sin @ */
  instagram: string | null;
  /** lo que ve el cliente cuando no se están recibiendo pedidos por el link */
  cerradoTexto: string | null;
}

export const TEMA_BASE: CatalogoTema = {
  estilo: 'crema', letra: 'moderna', vista: 'lista', portada: 'grande', bordes: 'redondos',
  verBs: true, buscador: true,
  anuncio: null, horario: null, direccion: null, mapsUrl: null, instagram: null, cerradoTexto: null,
};

const de = <T extends string>(lista: readonly T[], v: unknown, base: T): T => (lista.includes(v as T) ? (v as T) : base);
const texto = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

/** Lo guardado (puede venir incompleto o de una versión vieja) → tema completo y seguro. */
export function temaCatalogo(raw: unknown): CatalogoTema {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const maps = texto(r.mapsUrl, 500);
  const ig = texto(r.instagram, 30)?.replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/\/.*$/, '') ?? null;
  return {
    estilo: de(ESTILOS, r.estilo, TEMA_BASE.estilo),
    letra: de(LETRAS, r.letra, TEMA_BASE.letra),
    vista: de(VISTAS, r.vista, TEMA_BASE.vista),
    portada: de(PORTADAS, r.portada, TEMA_BASE.portada),
    bordes: de(BORDES, r.bordes, TEMA_BASE.bordes),
    verBs: typeof r.verBs === 'boolean' ? r.verBs : TEMA_BASE.verBs,
    buscador: typeof r.buscador === 'boolean' ? r.buscador : TEMA_BASE.buscador,
    anuncio: texto(r.anuncio, 120),
    horario: texto(r.horario, 80),
    direccion: texto(r.direccion, 120),
    mapsUrl: maps && /^https:\/\//i.test(maps) ? maps : null,
    instagram: ig && /^[A-Za-z0-9._]{1,30}$/.test(ig) ? ig : null,
    cerradoTexto: texto(r.cerradoTexto, 160),
  };
}

/** Combinaciones listas para tocar y probar (el dueño después ajusta lo que quiera). */
export const PLANTILLAS: { id: string; nombre: string; color: string; tema: Partial<CatalogoTema> }[] = [
  { id: 'clasica', nombre: 'Clásica', color: '#FF5A1F', tema: { estilo: 'crema', letra: 'moderna', vista: 'lista', portada: 'grande', bordes: 'redondos' } },
  { id: 'burger', nombre: 'Burger nocturna', color: '#FFB020', tema: { estilo: 'oscuro', letra: 'fuerte', vista: 'grande', portada: 'grande', bordes: 'rectos' } },
  { id: 'cafe', nombre: 'Café y postres', color: '#9C5B3B', tema: { estilo: 'crema', letra: 'elegante', vista: 'cuadricula', portada: 'grande', bordes: 'redondos' } },
  { id: 'familiar', nombre: 'Familiar y alegre', color: '#E64980', tema: { estilo: 'claro', letra: 'divertida', vista: 'cuadricula', portada: 'compacta', bordes: 'redondos' } },
  { id: 'fresca', nombre: 'Fresca', color: '#0FA968', tema: { estilo: 'color', letra: 'moderna', vista: 'cuadricula', portada: 'grande', bordes: 'redondos' } },
  { id: 'elegante', nombre: 'Restaurante', color: '#C9A227', tema: { estilo: 'oscuro', letra: 'elegante', vista: 'lista', portada: 'grande', bordes: 'rectos' } },
];
