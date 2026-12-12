/**
 * Turnos de caja — lógica portada de KiosPOS Web (cuadre/CuadreService.java y
 * MovimientoCajaService.java), adaptada a KiosFood.
 *
 *  - Un solo turno ABIERTO por local. Se abre con un fondo en $ y en Bs.
 *  - Todo el dinero que entra (cobros en caja y pagos verificados) se ata al turno abierto.
 *  - Esperado en gaveta = fondo + efectivo cobrado − vuelto entregado + ingresos − gastos − retiros.
 *    Lo contado ES la gaveta completa (con el fondo adentro): el fondo no se vuelve a sumar.
 *  - Los pagos digitales (pago móvil, punto, transferencia, Zelle, Binance) no tocan la gaveta,
 *    pero se cuentan en el arqueo contra lo que reporta el banco / el punto.
 *  - Cierre por arqueo: se cuenta CADA forma de pago y se guarda la diferencia de cada una.
 */
import type { CashShift } from '@prisma/client';
import { PAYMENT_KINDS, PAYMENT_METHODS, type Currency, type PaymentMethodKind } from '@mesaqr/shared';
import { prisma } from '../db.js';
import { candadoCaja, conCandado, type Cliente } from '../candados.js';
import { HttpError, badRequest } from '../http.js';

export const CASH_CLOSED = 'La caja está cerrada. Ábrela primero en la pestaña Caja.';

export async function currentShift(tenantId: string, db: Cliente = prisma) {
  return db.cashShift.findFirst({ where: { tenantId, closedAt: null }, orderBy: { openedAt: 'desc' } });
}

export async function requireShift(tenantId: string, db: Cliente = prisma) {
  const s = await currentShift(tenantId, db);
  if (!s) throw new HttpError(409, CASH_CLOSED);
  return s;
}

export interface ArqueoFila {
  kind: PaymentMethodKind;
  currency: Currency;
  digital: boolean;
  /** Lo que debe haber (en la moneda del método) */
  expectedCents: number;
  /** Desglose para explicar el esperado */
  receivedCents: number;
  count: number;
}

export interface ShiftSummary {
  shift: CashShift;
  rows: ArqueoFila[];
  totalUsdCents: number;
  igtfUsdCents: number;
  count: number;
  cobros: number;
  vueltoUsdCents: number;
  vueltoBsCents: number;
  movements: { type: string; currency: Currency; totalCents: number }[];
  expectedUsdCents: number;
  expectedBsCents: number;
}

export async function shiftSummary(shift: CashShift): Promise<ShiftSummary> {
  const [payments, cobros, movs] = await Promise.all([
    prisma.payment.findMany({ where: { shiftId: shift.id, status: 'VERIFIED' } }),
    prisma.cobro.findMany({ where: { shiftId: shift.id } }),
    prisma.cashMovement.findMany({ where: { shiftId: shift.id, voided: false } }),
  ]);

  const received = new Map<PaymentMethodKind, { cents: number; count: number }>();
  let changeUsd = 0;
  let changeBs = 0;
  for (const p of payments) {
    const r = received.get(p.kind) ?? { cents: 0, count: 0 };
    r.cents += p.amountCents + p.igtfCents; // lo que de verdad entró por ese medio
    r.count++;
    received.set(p.kind, r);
    // vuelto de pagos sueltos en efectivo (los de un cobro llevan el vuelto en el Cobro)
    if (!p.cobroId && p.changeCents) {
      if (p.currency === 'USD') changeUsd += p.changeCents;
      else changeBs += p.changeCents;
    }
  }
  const vueltoUsd = cobros.reduce((s, c) => s + c.vueltoUsdCents, 0) + changeUsd;
  const vueltoBs = cobros.reduce((s, c) => s + c.vueltoBsCents, 0) + changeBs;

  const movTotals = new Map<string, number>();
  let movUsd = 0;
  let movBs = 0;
  for (const m of movs) {
    const key = `${m.type}:${m.currency}`;
    movTotals.set(key, (movTotals.get(key) ?? 0) + m.amountCents);
    const signed = m.type === 'INGRESO' ? m.amountCents : -m.amountCents;
    if (m.currency === 'USD') movUsd += signed;
    else movBs += signed;
  }

  const expectedUsd = shift.openingUsdCents + (received.get('EFECTIVO_USD')?.cents ?? 0) - vueltoUsd + movUsd;
  const expectedBs = shift.openingBsCents + (received.get('EFECTIVO_BS')?.cents ?? 0) - vueltoBs + movBs;

  const rows: ArqueoFila[] = PAYMENT_KINDS.map((kind) => {
    const info = PAYMENT_METHODS[kind];
    const r = received.get(kind) ?? { cents: 0, count: 0 };
    const expected = kind === 'EFECTIVO_USD' ? expectedUsd : kind === 'EFECTIVO_BS' ? expectedBs : r.cents;
    return { kind, currency: info.currency, digital: info.remote || kind === 'PUNTO', expectedCents: expected, receivedCents: r.cents, count: r.count };
  });

  return {
    shift,
    rows,
    totalUsdCents: payments.reduce((s, p) => s + p.appliedUsdCents, 0),
    igtfUsdCents: payments.filter((p) => p.currency === 'USD').reduce((s, p) => s + p.igtfCents, 0),
    count: payments.length,
    cobros: cobros.length,
    vueltoUsdCents: vueltoUsd,
    vueltoBsCents: vueltoBs,
    movements: [...movTotals.entries()].map(([k, totalCents]) => {
      const [type, currency] = k.split(':');
      return { type, currency: currency as Currency, totalCents };
    }),
    expectedUsdCents: expectedUsd,
    expectedBsCents: expectedBs,
  };
}

export async function openShift(tenantId: string, userId: string, openingUsdCents: number, openingBsCents: number) {
  // con el candado de la caja: dos cajeros abriendo a la vez no abren dos turnos
  return conCandado(candadoCaja(tenantId), async (tx) => {
    if (await currentShift(tenantId, tx)) throw badRequest('Ya hay un turno de caja abierto');
    return tx.cashShift.create({ data: { tenantId, openedById: userId, openingUsdCents, openingBsCents } });
  });
}

/**
 * Cierre por arqueo. `counted` trae lo contado por forma de pago (null = no se contó).
 * La diferencia oficial de la gaveta es la del efectivo ($ y Bs).
 */
export async function closeShift(tenantId: string, userId: string, counted: Partial<Record<PaymentMethodKind, number | null>>, note?: string) {
  const shift = await requireShift(tenantId);
  const sum = await shiftSummary(shift);
  const arqueo = sum.rows
    .filter((r) => r.expectedCents !== 0 || counted[r.kind] != null)
    .map((r) => {
      const c = counted[r.kind];
      return {
        kind: r.kind, currency: r.currency, digital: r.digital, expectedCents: r.expectedCents,
        countedCents: c ?? null, diffCents: c == null ? null : c - r.expectedCents,
      };
    });
  // lo que no se contó queda null ("sin contar"), no cero: si no, parecería que faltó todo
  const countedUsd = counted.EFECTIVO_USD ?? null;
  const countedBs = counted.EFECTIVO_BS ?? null;
  // solo si sigue abierto (cerrar dos veces a la vez no pisa el primer arqueo)
  const r = await prisma.cashShift.updateMany({
    where: { id: shift.id, closedAt: null },
    data: {
      closedAt: new Date(), closedById: userId, countedUsdCents: countedUsd, countedBsCents: countedBs,
      expectedUsdCents: sum.expectedUsdCents, expectedBsCents: sum.expectedBsCents, note: note?.trim() || null, arqueo,
    },
  });
  if (!r.count) throw new HttpError(409, 'Este turno ya se cerró');
  const closed = await prisma.cashShift.findUniqueOrThrow({ where: { id: shift.id } });
  return {
    ...sum,
    shift: closed,
    arqueo,
    diffUsdCents: countedUsd == null ? null : countedUsd - sum.expectedUsdCents,
    diffBsCents: countedBs == null ? null : countedBs - sum.expectedBsCents,
  };
}
