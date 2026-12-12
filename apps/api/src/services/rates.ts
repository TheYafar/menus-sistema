/**
 * Tasa BCV automática — portada de KiosPOS Web (tasa/TasaService.java).
 *
 *  - Fuente principal: la página del BCV (bcv.org.ve), que trae el USD y su "fecha valor".
 *    El BCV publica en la tarde la tasa del siguiente día hábil.
 *  - Respaldo: ve.dolarapi.com.
 *  - Se guarda por fecha valor (tabla BcvRate): sobrevive reinicios y queda el histórico.
 *  - Se usa la VIGENTE: la de fecha valor <= hoy (hora de Caracas).
 *  - Un salto de más del 25% contra la última conocida se toma como dato malo y se ignora.
 *  - La tasa que se aplica a los negocios se redondea HACIA ARRIBA al bolívar entero (914,02 -> 915).
 *  - Se revisa cada 15 minutos en segundo plano; un pedido nunca espera a la red.
 */
import { EVENTS } from '@mesaqr/shared';
import { prisma } from '../db.js';
import type { Realtime } from '../realtime.js';

export const SALTO_MAXIMO_PCT = 25;
const BCV_URL = process.env.BCV_URL ?? 'https://www.bcv.org.ve/';
const RESPALDO_URL = process.env.BCV_FALLBACK_URL ?? 'https://ve.dolarapi.com/v1/dolares/oficial';

export interface Lectura { rateBsCents: number; fechaValor: string; source: 'BCV' | 'DOLARAPI' }

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** Fecha de hoy en Caracas, "YYYY-MM-DD". */
export function hoyCaracas(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Caracas', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Lee el USD (bloque id="dolar") y la "Fecha Valor" de la página principal del BCV. */
export function desdeHtmlBcv(html: string | null | undefined): Lectura | null {
  if (!html) return null;
  const i = html.indexOf('id="dolar"');
  if (i < 0) return null;
  const m = /<strong>\s*([0-9.]+,[0-9]+)\s*<\/strong>/.exec(html.slice(i));
  if (!m) return null;
  const usd = parseFloat(m[1].replace(/\./g, '').replace(',', '.'));
  if (!(usd > 0)) return null;
  const f = html.indexOf('Fecha Valor', i);
  if (f < 0) return null;
  const resto = html.slice(f, f + 600);
  let fecha: string | null = null;
  const iso = /content="(\d{4}-\d{2}-\d{2})/.exec(resto);
  if (iso) fecha = iso[1];
  else {
    const t = /(\d{1,2})\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\s+(\d{4})/i.exec(resto);
    if (t) fecha = `${t[3]}-${String(MESES.indexOf(t[2].toLowerCase()) + 1).padStart(2, '0')}-${t[1].padStart(2, '0')}`;
  }
  return fecha ? { rateBsCents: Math.round(usd * 100), fechaValor: fecha, source: 'BCV' } : null;
}

/** dolarapi: {"promedio": 911.6243, "fechaActualizacion": "2026-11-13T00:00:00-04:00"} */
export function desdeJsonRespaldo(n: unknown): Lectura | null {
  const o = n as { promedio?: number; fechaActualizacion?: string } | null;
  if (!o || !(typeof o.promedio === 'number' && o.promedio > 0)) return null;
  let fecha = hoyCaracas();
  if (o.fechaActualizacion) {
    const d = new Date(o.fechaActualizacion);
    if (!isNaN(d.getTime())) fecha = hoyCaracas(d);
  }
  return { rateBsCents: Math.round(o.promedio * 100), fechaValor: fecha, source: 'DOLARAPI' };
}

export function saltoAbsurdo(antes: number | null | undefined, ahora: number): boolean {
  if (!antes || antes <= 0) return false;
  return (Math.abs(ahora - antes) * 100) / antes > SALTO_MAXIMO_PCT;
}

/** Redondea HACIA ARRIBA al bolívar entero (como KiosPOS): 91402 -> 91500. */
export const redondearTasa = (rateBsCents: number) => Math.ceil(rateBsCents / 100) * 100;

async function get(url: string): Promise<string> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15_000);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers: { 'user-agent': 'Mozilla/5.0 (KiosFood)' } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.text();
  } finally {
    clearTimeout(t);
  }
}

/** Guarda la lectura si es razonable. false = se descartó por salto absurdo. */
export async function aceptar(l: Lectura): Promise<boolean> {
  const ultima = await prisma.bcvRate.findFirst({ orderBy: { fechaValor: 'desc' } });
  if (ultima && saltoAbsurdo(ultima.rateBsCents, l.rateBsCents)) {
    console.warn(`Tasa BCV: se ignora ${l.rateBsCents / 100} de ${l.source} (la última era ${ultima.rateBsCents / 100})`);
    return false;
  }
  const fechaValor = new Date(`${l.fechaValor}T00:00:00Z`);
  await prisma.bcvRate.upsert({
    where: { fechaValor },
    create: { fechaValor, rateBsCents: l.rateBsCents, source: l.source },
    update: { rateBsCents: l.rateBsCents, source: l.source },
  });
  return true;
}

/** Tasa vigente: la de fecha valor <= hoy (o la única que haya). */
export async function vigente(hoy = hoyCaracas()) {
  return (
    (await prisma.bcvRate.findFirst({ where: { fechaValor: { lte: new Date(`${hoy}T00:00:00Z`) } }, orderBy: { fechaValor: 'desc' } })) ??
    (await prisma.bcvRate.findFirst({ orderBy: { fechaValor: 'desc' } }))
  );
}

export async function estadoTasa() {
  const [vig, pub] = await Promise.all([vigente(), prisma.bcvRate.findFirst({ orderBy: { fechaValor: 'desc' } })]);
  const fv = (d: Date) => d.toISOString().slice(0, 10);
  const vieja = !vig || fv(vig.fechaValor) < hoyCaracas(new Date(Date.now() - 4 * 86400_000));
  return {
    vigente: vig ? { rateBsCents: redondearTasa(vig.rateBsCents), exactaBsCents: vig.rateBsCents, fechaValor: fv(vig.fechaValor), source: vig.source } : null,
    publicada: pub ? { rateBsCents: redondearTasa(pub.rateBsCents), fechaValor: fv(pub.fechaValor), source: pub.source } : null,
    actualizado: vig?.updatedAt.toISOString() ?? null,
    desactualizada: vieja,
  };
}

/** Aplica la tasa vigente a todos los negocios en modo automático. Devuelve cuántos cambiaron. */
export async function aplicarATenants(rt?: Realtime, soloTenantId?: string): Promise<number> {
  const vig = await vigente();
  if (!vig) return 0;
  const tasa = redondearTasa(vig.rateBsCents);
  const tenants = await prisma.tenant.findMany({
    where: { rateMode: 'BCV', rateBsCents: { not: tasa }, ...(soloTenantId ? { id: soloTenantId } : {}) },
    select: { id: true },
  });
  for (const t of tenants) {
    await prisma.tenant.update({ where: { id: t.id }, data: { rateBsCents: tasa, rateUpdatedAt: new Date() } });
    rt?.toTenant(t.id, EVENTS.menuUpdated, {});
  }
  return tenants.length;
}

let refrescando = false;
/** Lee el BCV (o el respaldo), guarda lo nuevo y lo aplica. Nunca lanza. */
export async function refrescar(rt?: Realtime): Promise<void> {
  if (refrescando) return;
  refrescando = true;
  try {
    let l: Lectura | null = null;
    try { l = desdeHtmlBcv(await get(BCV_URL)); } catch (e) { console.warn(`Tasa BCV: la página del BCV no respondió (${(e as Error).message}); se usa el respaldo`); }
    if (!l) {
      try { l = desdeJsonRespaldo(JSON.parse(await get(RESPALDO_URL))); } catch (e) { console.warn(`Tasa BCV: el respaldo tampoco respondió (${(e as Error).message}); se mantiene la última`); }
    }
    if (l) await aceptar(l);
    await aplicarATenants(rt);
  } finally {
    refrescando = false;
  }
}

/** Revisa al arrancar y luego cada `minutos`. */
export function iniciarRefresco(rt: Realtime, minutos = 15) {
  void refrescar(rt);
  return setInterval(() => void refrescar(rt), minutos * 60_000);
}
