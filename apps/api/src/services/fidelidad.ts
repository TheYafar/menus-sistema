/**
 * Tarjeta de sellos: el cliente da su teléfono (en la mesa, al pedir para llevar o a la caja);
 * cada cuenta pagada desde un mínimo suma un sello; al completar la tarjeta tiene un premio
 * (un descuento en $ que la caja aplica en la cuenta).
 */
import type { Tenant } from '@prisma/client';
import type { TarjetaDTO } from '@mesaqr/shared';
import { prisma } from '../db.js';
import { badRequest, HttpError } from '../http.js';

/** Teléfono solo con dígitos y código de país (0414… → 58414…). null si no parece un teléfono. */
export function normalizarTelefono(t?: string | null): string | null {
  let d = (t ?? '').replace(/\D/g, '');
  if (d.startsWith('0')) d = `58${d.slice(1)}`;
  if (d.length === 10 && d.startsWith('4')) d = `58${d}`;
  return d.length >= 10 && d.length <= 15 ? d : null;
}

/** Solo los últimos 4 dígitos (la tarjeta se ve en pantallas compartidas). */
export const enmascarar = (tel: string) => `•••• ${tel.slice(-4)}`;

type ConfigFidelidad = Pick<Tenant, 'id' | 'loyaltyStamps' | 'loyaltyRewardCents' | 'loyaltyRewardText'>;

export async function tarjetaDe(t: ConfigFidelidad, phone: string, aplicado = false): Promise<TarjetaDTO> {
  const c = await prisma.loyaltyCard.findUnique({ where: { tenantId_phone: { tenantId: t.id, phone } } });
  const stamps = c?.stamps ?? 0;
  return {
    phone: enmascarar(phone), name: c?.name ?? null, stamps, needed: t.loyaltyStamps,
    premioListo: stamps >= t.loyaltyStamps, rewardCents: t.loyaltyRewardCents, rewardText: t.loyaltyRewardText, aplicado,
  };
}

/** Asocia un teléfono a la cuenta abierta (crea la tarjeta si es nueva). */
export async function ponerTelefono(tenantId: string, sessionId: string, telefono: string, nombre?: string | null) {
  const phone = normalizarTelefono(telefono);
  if (!phone) throw badRequest('Escribe un número de teléfono válido (ej. 0414-1234567)');
  const s = await prisma.tableSession.findFirst({ where: { id: sessionId, tenantId } });
  if (!s || s.status === 'CLOSED') throw badRequest('Esta cuenta ya está cerrada');
  if (s.discountCents > 0 && s.loyaltyPhone && s.loyaltyPhone !== phone) throw badRequest('Esta cuenta ya usó el premio de otra tarjeta');
  const name = nombre?.trim().slice(0, 60) || undefined;
  await prisma.loyaltyCard.upsert({
    where: { tenantId_phone: { tenantId, phone } },
    create: { tenantId, phone, name },
    update: name ? { name } : {},
  });
  await prisma.tableSession.update({ where: { id: s.id }, data: { loyaltyPhone: phone } });
  return phone;
}

/** Al cerrarse una cuenta pagada: suma el sello (una sola vez por cuenta). */
export async function sumarSello(tenantId: string, sessionId: string) {
  const t = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } });
  if (!t.loyaltyEnabled) return false;
  const s = await prisma.tableSession.findFirst({
    where: { id: sessionId, tenantId, status: 'CLOSED' },
    include: { orders: { where: { status: { not: 'CANCELLED' } }, select: { totalCents: true } } },
  });
  if (!s?.loyaltyPhone || s.stampedAt) return false;
  const pagado = s.orders.reduce((a, o) => a + o.totalCents, 0) - s.discountCents;
  if (pagado < t.loyaltyMinCents) return false;
  return prisma.$transaction(async (tx) => {
    const r = await tx.tableSession.updateMany({ where: { id: s.id, stampedAt: null }, data: { stampedAt: new Date() } });
    if (!r.count) return false;
    await tx.loyaltyCard.upsert({
      where: { tenantId_phone: { tenantId, phone: s.loyaltyPhone! } },
      create: { tenantId, phone: s.loyaltyPhone!, stamps: 1, totalStamps: 1, lastVisitAt: new Date() },
      update: { stamps: { increment: 1 }, totalStamps: { increment: 1 }, lastVisitAt: new Date() },
    });
    return true;
  });
}

/** La caja aplica el premio de la tarjeta completa en la cuenta abierta. */
export async function aplicarPremio(tenantId: string, sessionId: string) {
  const t = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } });
  if (!t.loyaltyEnabled) throw badRequest('La tarjeta de sellos está apagada');
  return prisma.$transaction(async (tx) => {
    const s = await tx.tableSession.findFirst({
      where: { id: sessionId, tenantId, status: { in: ['OPEN', 'BILL_REQUESTED'] } },
      include: { orders: { where: { status: { not: 'CANCELLED' } }, select: { totalCents: true } } },
    });
    if (!s) throw badRequest('Esta cuenta ya está cerrada');
    if (!s.loyaltyPhone) throw badRequest('Primero anota el teléfono del cliente');
    if (s.discountCents > 0) throw new HttpError(409, 'Esta cuenta ya tiene el premio aplicado');
    const bruto = s.orders.reduce((a, o) => a + o.totalCents, 0);
    if (bruto <= 0) throw badRequest('La cuenta todavía no tiene consumo');
    // se descuentan los sellos solo si alcanzan (si dos cajas lo aplican a la vez, una falla)
    const r = await tx.loyaltyCard.updateMany({
      where: { tenantId, phone: s.loyaltyPhone, stamps: { gte: t.loyaltyStamps } },
      data: { stamps: { decrement: t.loyaltyStamps }, rewards: { increment: 1 } },
    });
    if (!r.count) throw badRequest('Este cliente todavía no completa su tarjeta');
    const discountCents = Math.min(t.loyaltyRewardCents, bruto);
    // solo si la cuenta sigue sin premio: dos cajas aplicándolo a la vez no gastan dos tarjetas
    const puesto = await tx.tableSession.updateMany({
      where: { id: s.id, discountCents: 0, status: { in: ['OPEN', 'BILL_REQUESTED'] } },
      data: { discountCents, discountNote: `Premio tarjeta de sellos${t.loyaltyRewardText ? `: ${t.loyaltyRewardText}` : ''}`.slice(0, 120) },
    });
    if (!puesto.count) throw new HttpError(409, 'Esta cuenta ya tiene el premio aplicado');
    return discountCents;
  });
}

/** Quitar el premio (se aplicó por error): los sellos vuelven a la tarjeta. */
export async function quitarPremio(tenantId: string, sessionId: string) {
  const t = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } });
  await prisma.$transaction(async (tx) => {
    const s = await tx.tableSession.findFirst({ where: { id: sessionId, tenantId, status: { in: ['OPEN', 'BILL_REQUESTED'] } } });
    if (!s || !s.discountCents) throw badRequest('Esta cuenta no tiene un premio aplicado');
    const pagos = await tx.payment.count({ where: { sessionId: s.id, status: 'VERIFIED' } });
    if (pagos) throw badRequest('Ya hay pagos confirmados con el premio aplicado');
    const quitado = await tx.tableSession.updateMany({ where: { id: s.id, discountCents: { gt: 0 } }, data: { discountCents: 0, discountNote: null } });
    if (!quitado.count) throw badRequest('Esta cuenta no tiene un premio aplicado');
    if (s.loyaltyPhone) {
      await tx.loyaltyCard.updateMany({ where: { tenantId, phone: s.loyaltyPhone }, data: { stamps: { increment: t.loyaltyStamps }, rewards: { decrement: 1 } } });
    }
  });
}
