/**
 * Vista previa del link al compartirlo (WhatsApp, Instagram, Facebook, Telegram…).
 *
 * Esas apps no ejecutan JavaScript: leen las etiquetas <meta property="og:…"> del HTML que les
 * devuelve el servidor. Por eso, para /p/<link> (catálogo) y /equipo/<link> (entrada del equipo),
 * el servidor pone en el index.html el nombre, la frase, la descripción y la imagen del local.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { prisma } from '../db.js';
import { env } from '../env.js';
import { localPorLink } from './locales.js';

let plantilla: string | null = null;
async function indexHtml(): Promise<string> {
  if (plantilla === null) plantilla = await readFile(join(env.webDist!, 'index.html'), 'utf8');
  return plantilla;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const base = () => env.publicWebUrl.replace(/\/$/, '');
/** Las fotos guardadas en disco vienen como /uploads/…: la vista previa necesita la dirección completa. */
const absoluta = (u: string) => (u.startsWith('/') ? `${base()}${u}` : u);

export const DESCRIPCION_CATALOGO = 'Mira nuestro menú y haz tu pedido desde el teléfono.';

export interface Meta { title: string; description: string; image: string | null; imagenGrande: boolean; url: string; color: string | null; siteName: string }

/** Cambia el <title>, la descripción y agrega las etiquetas de vista previa. */
export function ponerMeta(html: string, m: Meta): string {
  const tags = [
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${esc(m.siteName)}" />`,
    `<meta property="og:title" content="${esc(m.title)}" />`,
    `<meta property="og:description" content="${esc(m.description)}" />`,
    `<meta property="og:url" content="${esc(m.url)}" />`,
    `<meta property="og:locale" content="es_VE" />`,
    ...(m.image ? [
      `<meta property="og:image" content="${esc(m.image)}" />`,
      `<meta property="og:image:alt" content="${esc(m.siteName)}" />`,
      `<meta name="twitter:image" content="${esc(m.image)}" />`,
    ] : []),
    `<meta name="twitter:card" content="${m.imagenGrande ? 'summary_large_image' : 'summary'}" />`,
    `<meta name="twitter:title" content="${esc(m.title)}" />`,
    `<meta name="twitter:description" content="${esc(m.description)}" />`,
  ].join('\n    ');
  let out = html
    .replace(/<title>[^<]*<\/title>/, `<title>${esc(m.title)}</title>`)
    .replace(/<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${esc(m.description)}" />`)
    .replace('</head>', `    ${tags}\n  </head>`);
  if (m.color) out = out.replace(/<meta name="theme-color" content="[^"]*" \/>/, `<meta name="theme-color" content="${esc(m.color)}" />`);
  return out;
}

/**
 * HTML de la página para esta ruta, con su vista previa. Devuelve `redirigir` si se usó un link
 * anterior del local (para que el navegador quede en el link actual) y null si la ruta no lleva vista previa.
 */
export async function paginaConVistaPrevia(path: string, query: string): Promise<{ html: string } | { redirigir: string } | null> {
  const m = /^\/(p|equipo)\/([^/?#]{1,60})\/?$/.exec(path);
  if (!m) return null;
  const [, tipo, crudo] = m;
  let slug: string;
  try { slug = decodeURIComponent(crudo).toLowerCase(); } catch { return null; }
  const l = await localPorLink(slug);
  if (!l) return null;
  if (l.viejo) return { redirigir: `/${tipo}/${l.slug}${query}` };
  const t = await prisma.tenant.findUnique({ where: { id: l.id } });
  if (!t) return null;
  const html = await indexHtml();
  const url = `${base()}/${tipo}/${t.slug}`;
  if (tipo === 'equipo') {
    return { html: ponerMeta(html, {
      title: `Equipo de ${t.name}`, description: 'Entra con tu usuario y tu PIN.',
      image: absoluta(t.logoUrl ?? '/icon-512.png'), imagenGrande: false, url, color: t.primaryColor, siteName: t.name,
    }) };
  }
  // sin portada ni logo: el ícono de KiosFood (mejor que una vista previa sin imagen)
  const imagen = t.shareImageUrl ?? t.logoUrl ?? '/icon-512.png';
  return { html: ponerMeta(html, {
    title: t.shareTitle || t.name,
    description: t.shareDescription || DESCRIPCION_CATALOGO,
    image: absoluta(imagen),
    imagenGrande: !!t.shareImageUrl,
    url, color: t.primaryColor, siteName: t.name,
  }) };
}
