import type { Unit } from './types';

/**
 * Cantidades de inventario: enteros en MILÉSIMAS de la unidad base.
 *   KG   -> 1 = 1 gramo       (1000 = 1 kg)
 *   L    -> 1 = 1 mililitro   (1000 = 1 L)
 *   UNIT -> 1 = 0,001 unidad  (1000 = 1 und)
 */

function trim(n: number, decimals: number): string {
  return n.toLocaleString('es-VE', { maximumFractionDigits: decimals, minimumFractionDigits: 0 });
}

/** "36 und", "18,4 kg", "850 ml", "25 g" */
export function formatQty(milli: number, unit: Unit): string {
  const neg = milli < 0 ? '-' : '';
  const a = Math.abs(milli);
  if (unit === 'UNIT') return `${neg}${trim(a / 1000, 2)} und`;
  const [big, small] = unit === 'KG' ? ['kg', 'g'] : ['L', 'ml'];
  if (a !== 0 && a < 1000) return `${neg}${trim(a, 0)} ${small}`;
  return `${neg}${trim(a / 1000, 3)} ${big}`;
}

function toNumber(input: string): number | null {
  const s = input.trim().replace(/\s/g, '').replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  return parseFloat(s);
}

/** Cantidad escrita en la unidad grande (kg, L, und) -> milésimas. */
export function parseQtyBig(input: string): number | null {
  const n = toNumber(input);
  return n == null ? null : Math.round(n * 1000);
}

/** Cantidad de receta escrita en la unidad pequeña (g, ml, und) -> milésimas. */
export function parseQtySmall(input: string, unit: Unit): number | null {
  const n = toNumber(input);
  if (n == null) return null;
  return unit === 'UNIT' ? Math.round(n * 1000) : Math.round(n);
}

/** Milésimas -> número en la unidad pequeña (para mostrar en un campo de receta). */
export function qtySmallValue(milli: number, unit: Unit): string {
  return unit === 'UNIT' ? trim(milli / 1000, 3) : String(milli);
}

/** Milésimas -> número en la unidad grande (para un campo de stock). */
export function qtyBigValue(milli: number): string {
  return trim(milli / 1000, 3);
}

/** Costo (centavos USD) de una cantidad, dado el costo por unidad grande. */
export function costOf(milli: number, costCentsPerUnit: number): number {
  return Math.round((milli * costCentsPerUnit) / 1000);
}
