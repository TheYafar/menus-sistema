/**
 * Candados para lo que no puede pasar dos veces a la vez (varias personas tocando la misma mesa,
 * dos cajeros abriendo la caja…). Son candados de Postgres que se sueltan solos al terminar la
 * transacción: el segundo espera a que termine el primero y entonces ve lo que el primero hizo.
 */
import type { Prisma } from '@prisma/client';
import { prisma } from './db.js';

export type Tx = Prisma.TransactionClient;
/** El cliente normal o el de una transacción. */
export type Cliente = Tx | typeof prisma;

export async function candado(tx: Tx, clave: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${clave}))`;
}

/** Corre `fn` en una transacción con el candado `clave` tomado. */
export function conCandado<T>(clave: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await candado(tx, clave);
    return fn(tx);
  }, { maxWait: 10_000, timeout: 20_000 });
}

/** La cuenta de una mesa (pedidos, pagos y cierre de la cuenta). */
export const candadoMesa = (tableId: string) => `mesa:${tableId}`;
/** La caja de un local (abrir y cerrar turno). */
export const candadoCaja = (tenantId: string) => `caja:${tenantId}`;
