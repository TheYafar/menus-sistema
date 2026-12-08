/** Buscar un local por su link (el actual o uno anterior que el dueño cambió). */
import { prisma } from '../db.js';

/** Devuelve el id del local y si el link usado es uno viejo (para redirigir al actual). */
export async function localPorLink(slug: string): Promise<{ id: string; slug: string; viejo: boolean } | null> {
  const s = slug.toLowerCase().slice(0, 60);
  const t = await prisma.tenant.findUnique({ where: { slug: s }, select: { id: true, slug: true } });
  if (t) return { ...t, viejo: false };
  const alias = await prisma.tenantSlugAlias.findUnique({ where: { slug: s }, select: { tenant: { select: { id: true, slug: true } } } });
  return alias ? { ...alias.tenant, viejo: true } : null;
}
