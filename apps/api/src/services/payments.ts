import type { Payment } from '@prisma/client';
import {
  EVENTS, PAYMENT_METHODS, bsToUsdCents, calcularCobro, igtfOf, repartirCobro, usdToBsCents, fmtUsd, fmtBs, type Montos,
  type BillDTO, type PaymentDTO, type PaymentMethodDTO, type PaymentMethodKind, type OrderSource,
} from '@mesaqr/shared';
import { prisma } from '../db.js';
import { HttpError, badRequest, notFound } from '../http.js';
import type { Realtime } from '../realtime.js';
import { sumarSello, tarjetaDe } from './fidelidad.js';
import { requireShift } from './cash.js';

export function toPaymentDTO(p: Payment & { table: { name: string }; comprobante?: { id: string } | null }): PaymentDTO {
  return {
    id: p.id, kind: p.kind, currency: p.currency, amountCents: p.amountCents, igtfCents: p.igtfCents,
    appliedUsdCents: p.appliedUsdCents, rateBsCents: p.rateBsCents, reference: p.reference, payerBank: p.payerBank,
    payerPhone: p.payerPhone, payerIdDoc: p.payerIdDoc, payerName: p.payerName, receivedCents: p.receivedCents,
    changeCents: p.changeCents, status: p.status, source: p.source, rejectReason: p.rejectReason,
    tableId: p.tableId, tableName: p.table.name, sessionId: p.sessionId, createdAt: p.createdAt.toISOString(),
    verifiedAt: p.verifiedAt?.toISOString() ?? null,
    comprobante: !!p.comprobante,
  };
}

export async function enabledMethods(tenantId: string): Promise<PaymentMethodDTO[]> {
  const rows = await prisma.paymentMethod.findMany({ where: { tenantId, enabled: true }, orderBy: { sortOrder: 'asc' } });
  return rows.map((r) => ({ kind: r.kind, enabled: r.enabled, details: (r.details ?? {}) as Record<string, string> }));
}

/** Cuenta de la sesión abierta de una mesa: total, pagado, por verificar y lo que falta (en USD). */
export async function computeBill(tenantId: string, tableId: string, sessionId?: string): Promise<BillDTO> {
  const tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } });
  const session = await prisma.tableSession.findFirst({
    where: sessionId ? { id: sessionId, tenantId } : { tenantId, tableId, status: { in: ['OPEN', 'BILL_REQUESTED'] } },
    orderBy: { openedAt: 'desc' },
    include: {
      orders: { where: { status: { not: 'CANCELLED' } }, select: { totalCents: true } },
      payments: { include: { table: { select: { name: true } } }, orderBy: { createdAt: 'asc' } },
    },
  });
  const methods = await enabledMethods(tenantId);
  if (!session) {
    return { sessionId: null, status: null, totalCents: 0, paidCents: 0, pendingCents: 0, remainingCents: 0, rateBsCents: tenant.rateBsCents, igtfBps: tenant.igtfBps, methods, payments: [], discountCents: 0, discountNote: null, fidelidad: null };
  }
  const brutoCents = session.orders.reduce((s, o) => s + o.totalCents, 0);
  const totalCents = Math.max(0, brutoCents - session.discountCents);
  const paidCents = session.payments.filter((p) => p.status === 'VERIFIED').reduce((s, p) => s + p.appliedUsdCents, 0);
  const pendingCents = session.payments.filter((p) => p.status === 'REPORTED').reduce((s, p) => s + p.appliedUsdCents, 0);
  return {
    sessionId: session.id,
    status: session.status,
    totalCents,
    paidCents,
    pendingCents,
    remainingCents: Math.max(0, totalCents - paidCents),
    rateBsCents: tenant.rateBsCents,
    igtfBps: tenant.igtfBps,
    methods,
    payments: session.payments.map(toPaymentDTO),
    discountCents: session.discountCents,
    discountNote: session.discountNote,
    fidelidadActiva: tenant.loyaltyEnabled,
    fidelidad: tenant.loyaltyEnabled && session.loyaltyPhone ? await tarjetaDe(tenant, session.loyaltyPhone, session.discountCents > 0) : null,
  };
}

export interface NewPaymentInput {
  kind: PaymentMethodKind;
  /** Monto en la moneda del método (centavos). Si falta, se paga todo lo pendiente. */
  amountCents?: number;
  reference?: string;
  payerBank?: string;
  payerPhone?: string;
  payerIdDoc?: string;
  payerName?: string;
  /** Efectivo: lo que entregó el cliente (moneda del método) */
  receivedCents?: number;
}

/**
 * Registra un pago para la cuenta abierta de una mesa.
 *  - Cliente (CUSTOMER): queda "por verificar" y la caja lo confirma.
 *  - Caja (WAITER/staff): queda verificado de una vez.
 */
export async function createPayment(opts: {
  tenantId: string;
  tableId: string;
  input: NewPaymentInput;
  source: OrderSource;
  userId?: string;
  rt: Realtime;
  /** capture del pago (ya validado con leerComprobante) */
  comprobante?: { mime: string; data: Uint8Array<ArrayBuffer> };
}): Promise<PaymentDTO> {
  const { tenantId, tableId, input, source, userId, rt, comprobante } = opts;
  const info = PAYMENT_METHODS[input.kind];
  const bill = await computeBill(tenantId, tableId);
  if (!bill.sessionId || bill.totalCents === 0) throw badRequest('Esta mesa no tiene consumo por pagar');
  if (bill.rateBsCents <= 0 && info.currency === 'VES') throw badRequest('El local no ha configurado la tasa del día');

  const isCustomer = source === 'CUSTOMER';
  if (isCustomer) {
    if (!bill.methods.some((m) => m.kind === input.kind)) throw badRequest('Este local no acepta ese método de pago');
    if (info.remote && (!input.reference || input.reference.trim().length < 4)) {
      throw badRequest('Escribe la referencia del pago (mínimo 4 caracteres)');
    }
    const reported = bill.payments.filter((p) => p.status === 'REPORTED').length;
    if (reported >= 5) throw new HttpError(429, 'Ya hay varios pagos por verificar. Espera a que la caja los confirme.');
  }

  // Lo que falta cubrir. El cliente no puede reportar por encima de lo que falta (contando lo que ya está por verificar).
  const due = isCustomer ? bill.remainingCents - bill.pendingCents : bill.remainingCents;
  if (due <= 0) throw badRequest(isCustomer ? 'Ya hay pagos por verificar que cubren la cuenta' : 'La cuenta ya está pagada');

  const rate = bill.rateBsCents;
  let amountCents: number;
  let appliedUsdCents: number;
  if (info.currency === 'VES') {
    const maxBs = usdToBsCents(due, rate);
    amountCents = input.amountCents ?? maxBs;
    if (amountCents <= 0) throw badRequest('Monto inválido');
    if (amountCents > maxBs) throw badRequest(`El monto es mayor a lo que falta (Bs máx. ${(maxBs / 100).toFixed(2)})`);
    // si paga exactamente lo que falta, cubre la cuenta completa (evita diferencias de redondeo)
    appliedUsdCents = amountCents === maxBs ? due : Math.min(due, bsToUsdCents(amountCents, rate));
  } else {
    amountCents = input.amountCents ?? due;
    if (amountCents <= 0) throw badRequest('Monto inválido');
    if (amountCents > due) throw badRequest('El monto es mayor a lo que falta por pagar');
    appliedUsdCents = amountCents;
  }
  const igtfCents = info.igtf ? igtfOf(amountCents, bill.igtfBps) : 0;

  let changeCents: number | null = null;
  if (input.receivedCents != null) {
    changeCents = input.receivedCents - (amountCents + igtfCents);
    if (changeCents < 0) throw badRequest('Lo recibido es menor que el monto a cobrar');
  }

  const verifyNow = !isCustomer;
  // el dinero que recibe la caja entra al turno abierto (como en KiosPOS)
  const shift = verifyNow ? await requireShift(tenantId) : null;
  const p = await prisma.payment.create({
    data: {
      tenantId, tableId, sessionId: bill.sessionId, kind: input.kind, currency: info.currency,
      amountCents, igtfCents, appliedUsdCents, rateBsCents: rate,
      reference: input.reference?.trim() || null, payerBank: input.payerBank?.trim() || null,
      payerPhone: input.payerPhone?.trim() || null, payerIdDoc: input.payerIdDoc?.trim() || null,
      payerName: input.payerName?.trim() || null, receivedCents: input.receivedCents ?? null, changeCents,
      source, status: verifyNow ? 'VERIFIED' : 'REPORTED', createdById: userId ?? null,
      verifiedById: verifyNow ? userId ?? null : null, verifiedAt: verifyNow ? new Date() : null,
      shiftId: shift?.id ?? null,
      ...(comprobante ? { comprobante: { create: comprobante } } : {}),
    },
    include: { table: { select: { name: true } }, comprobante: { select: { id: true } } },
  });
  const dto = toPaymentDTO(p);
  rt.toTenant(tenantId, verifyNow ? EVENTS.paymentUpdated : EVENTS.paymentNew, dto);
  rt.toTable(tableId, EVENTS.paymentUpdated, dto);
  if (verifyNow) await closeIfPaid(tenantId, bill.sessionId, rt);
  return dto;
}

/** Cierra la mesa automáticamente cuando lo verificado cubre toda la cuenta. */
export async function closeIfPaid(tenantId: string, sessionId: string, rt: Realtime): Promise<boolean> {
  const session = await prisma.tableSession.findFirst({ where: { id: sessionId, tenantId } });
  if (!session || session.status === 'CLOSED') return false;
  const bill = await computeBill(tenantId, session.tableId, sessionId);
  // (una cuenta en $0 por un premio también se cierra)
  if ((bill.totalCents === 0 && !bill.discountCents) || bill.remainingCents > 0) return false;
  await prisma.$transaction([
    prisma.tableSession.update({ where: { id: sessionId }, data: { status: 'CLOSED', closedAt: new Date() } }),
    prisma.serviceCall.updateMany({ where: { tenantId, tableId: session.tableId, status: 'PENDING' }, data: { status: 'ATTENDED', attendedAt: new Date() } }),
  ]);
  // el sello se suma antes de avisar, así el teléfono del cliente ya lo ve
  await sumarSello(tenantId, sessionId).catch(() => {});
  rt.toTenant(tenantId, EVENTS.tableUpdated, { tableId: session.tableId });
  rt.toTenant(tenantId, EVENTS.callUpdated, { tableId: session.tableId });
  rt.toTable(session.tableId, EVENTS.tableUpdated, { closed: true, paid: true, sessionId });
  return true;
}

export async function setPaymentStatus(opts: {
  tenantId: string; paymentId: string; status: 'VERIFIED' | 'REJECTED'; userId: string; reason?: string; receivedCents?: number; rt: Realtime;
}): Promise<PaymentDTO> {
  const { tenantId, paymentId, status, userId, reason, receivedCents, rt } = opts;
  const p = await prisma.payment.findFirst({ where: { id: paymentId, tenantId } });
  if (!p) throw notFound('Pago');
  if (p.status !== 'REPORTED') throw badRequest('Este pago ya fue procesado');
  const shift = status === 'VERIFIED' ? await requireShift(tenantId) : null;
  let changeCents: number | null = p.changeCents;
  if (status === 'VERIFIED' && receivedCents != null) {
    changeCents = receivedCents - (p.amountCents + p.igtfCents);
    if (changeCents < 0) throw badRequest('Lo recibido es menor que el monto a cobrar');
  }
  const upd = await prisma.payment.update({
    where: { id: p.id },
    data: {
      status,
      verifiedById: userId,
      verifiedAt: new Date(),
      rejectReason: status === 'REJECTED' ? reason?.trim() || 'No llegó' : null,
      shiftId: shift?.id ?? null,
      ...(receivedCents != null ? { receivedCents, changeCents } : {}),
    },
    include: { table: { select: { name: true } } },
  });
  const dto = toPaymentDTO(upd);
  rt.toTenant(tenantId, EVENTS.paymentUpdated, dto);
  rt.toTable(p.tableId, EVENTS.paymentUpdated, dto);
  if (status === 'VERIFIED') await closeIfPaid(tenantId, p.sessionId, rt);
  return dto;
}

/**
 * Cobro en caja con una o varias formas de pago a la vez (pantalla portada de KiosPOS).
 * El servidor RE-VALIDA con la misma regla de la pantalla (calcularCobro): si no cubre, no cobra.
 */
export async function createCobro(opts: {
  tenantId: string; tableId: string; userId: string; montos: Montos; vueltoUsdCents?: number;
  references?: Partial<Record<string, string>>; rt: Realtime;
}) {
  const { tenantId, tableId, userId, montos, vueltoUsdCents, references, rt } = opts;
  const shift = await requireShift(tenantId);
  const bill = await computeBill(tenantId, tableId);
  if (!bill.sessionId || bill.totalCents === 0) throw badRequest('Esta mesa no tiene consumo por pagar');
  if (bill.pendingCents > 0) throw badRequest('Esta mesa tiene pagos por verificar. Verifícalos o recházalos primero.');
  const cuenta = bill.remainingCents;
  if (cuenta <= 0) throw badRequest('La cuenta ya está pagada');
  if (bill.rateBsCents <= 0) throw badRequest('Configura la tasa del día antes de cobrar');

  const limpios: Montos = {};
  for (const [k, v] of Object.entries(montos)) {
    if (!(k in PAYMENT_METHODS)) throw badRequest('Forma de pago inválida');
    if (v && v > 0) limpios[k as keyof Montos] = Math.round(v);
  }
  if (!Object.keys(limpios).length) throw badRequest('Escribe cuánto pagó el cliente');

  const estado = calcularCobro(cuenta, bill.rateBsCents, limpios, bill.igtfBps, vueltoUsdCents);
  if (!estado.cubre) throw badRequest(`Faltan ${fmtUsd(estado.faltaUsdC)} · ${fmtBs(estado.faltaBsC)}`);
  const { filas } = repartirCobro(cuenta, bill.rateBsCents, limpios, bill.igtfBps);

  const cobro = await prisma.$transaction(async (tx) => {
    const c = await tx.cobro.create({
      data: {
        tenantId, sessionId: bill.sessionId!, tableId, shiftId: shift.id, cuentaUsdCents: cuenta, igtfUsdCents: estado.igtfC,
        rateBsCents: bill.rateBsCents, vueltoUsdCents: estado.vueltoUsdC, vueltoBsCents: estado.vueltoBsC, createdById: userId,
      },
    });
    for (const f of filas) {
      await tx.payment.create({
        data: {
          tenantId, tableId, sessionId: bill.sessionId!, kind: f.kind, currency: PAYMENT_METHODS[f.kind].currency,
          amountCents: f.entregadoC - f.igtfC, igtfCents: f.igtfC, appliedUsdCents: f.aplicadoUsdC, rateBsCents: bill.rateBsCents,
          reference: references?.[f.kind]?.trim().slice(0, 40) || null, source: 'WAITER', status: 'VERIFIED',
          createdById: userId, verifiedById: userId, verifiedAt: new Date(), shiftId: shift.id, cobroId: c.id,
        },
      });
    }
    return c;
  });
  rt.toTenant(tenantId, EVENTS.paymentUpdated, { cobroId: cobro.id, tableId });
  rt.toTable(tableId, EVENTS.paymentUpdated, { status: 'VERIFIED' });
  await closeIfPaid(tenantId, bill.sessionId, rt);
  return { cobro, estado, bill: await computeBill(tenantId, tableId, bill.sessionId) };
}
