import type { Payment } from '@prisma/client';
import {
  EVENTS, PAYMENT_METHODS, bsToUsdCents, igtfOf, usdToBsCents,
  type BillDTO, type PaymentDTO, type PaymentMethodDTO, type PaymentMethodKind, type OrderSource,
} from '@mesaqr/shared';
import { prisma } from '../db.js';
import { HttpError, badRequest, notFound } from '../http.js';
import type { Realtime } from '../realtime.js';

export function toPaymentDTO(p: Payment & { table: { name: string } }): PaymentDTO {
  return {
    id: p.id, kind: p.kind, currency: p.currency, amountCents: p.amountCents, igtfCents: p.igtfCents,
    appliedUsdCents: p.appliedUsdCents, rateBsCents: p.rateBsCents, reference: p.reference, payerBank: p.payerBank,
    payerPhone: p.payerPhone, payerIdDoc: p.payerIdDoc, payerName: p.payerName, receivedCents: p.receivedCents,
    changeCents: p.changeCents, status: p.status, source: p.source, rejectReason: p.rejectReason,
    tableId: p.tableId, tableName: p.table.name, sessionId: p.sessionId, createdAt: p.createdAt.toISOString(),
    verifiedAt: p.verifiedAt?.toISOString() ?? null,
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
    return { sessionId: null, status: null, totalCents: 0, paidCents: 0, pendingCents: 0, remainingCents: 0, rateBsCents: tenant.rateBsCents, igtfBps: tenant.igtfBps, methods, payments: [] };
  }
  const totalCents = session.orders.reduce((s, o) => s + o.totalCents, 0);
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
}): Promise<PaymentDTO> {
  const { tenantId, tableId, input, source, userId, rt } = opts;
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
  const p = await prisma.payment.create({
    data: {
      tenantId, tableId, sessionId: bill.sessionId, kind: input.kind, currency: info.currency,
      amountCents, igtfCents, appliedUsdCents, rateBsCents: rate,
      reference: input.reference?.trim() || null, payerBank: input.payerBank?.trim() || null,
      payerPhone: input.payerPhone?.trim() || null, payerIdDoc: input.payerIdDoc?.trim() || null,
      payerName: input.payerName?.trim() || null, receivedCents: input.receivedCents ?? null, changeCents,
      source, status: verifyNow ? 'VERIFIED' : 'REPORTED', createdById: userId ?? null,
      verifiedById: verifyNow ? userId ?? null : null, verifiedAt: verifyNow ? new Date() : null,
    },
    include: { table: { select: { name: true } } },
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
  if (bill.totalCents === 0 || bill.remainingCents > 0) return false;
  await prisma.$transaction([
    prisma.tableSession.update({ where: { id: sessionId }, data: { status: 'CLOSED', closedAt: new Date() } }),
    prisma.serviceCall.updateMany({ where: { tenantId, tableId: session.tableId, status: 'PENDING' }, data: { status: 'ATTENDED', attendedAt: new Date() } }),
  ]);
  rt.toTenant(tenantId, EVENTS.tableUpdated, { tableId: session.tableId });
  rt.toTenant(tenantId, EVENTS.callUpdated, { tableId: session.tableId });
  rt.toTable(session.tableId, EVENTS.tableUpdated, { closed: true, paid: true });
  return true;
}

export async function setPaymentStatus(opts: {
  tenantId: string; paymentId: string; status: 'VERIFIED' | 'REJECTED'; userId: string; reason?: string; receivedCents?: number; rt: Realtime;
}): Promise<PaymentDTO> {
  const { tenantId, paymentId, status, userId, reason, receivedCents, rt } = opts;
  const p = await prisma.payment.findFirst({ where: { id: paymentId, tenantId } });
  if (!p) throw notFound('Pago');
  if (p.status !== 'REPORTED') throw badRequest('Este pago ya fue procesado');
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
