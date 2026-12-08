/**
 * "Probar la demo": cada visitante recibe SU PROPIO restaurante de prueba (nadie más lo ve ni
 * lo toca), con menú, inventario, mesas, personal de todos los roles, ventas de los últimos días
 * y movimiento en vivo (pedidos en cocina, uno listo para llevar, una mesa llamando, un pago por
 * verificar). Se borra solo a las 24 horas.
 */
import { randomBytes } from 'node:crypto';
import type { Role } from '@prisma/client';
import { prisma } from '../db.js';
import { redondearTasa, vigente } from '../services/rates.js';
import { chamo, chamoInv, createTenant, historial, methods, paraLlevarDemo } from './datos.js';

export const DEMO_HORAS = 24;
/** Máximo de demos vivas a la vez (si se pasa, se borran las más viejas). */
const MAX_DEMOS = 300;

export const DEMO_ROLES: Role[] = ['OWNER', 'MANAGER', 'WAITER', 'KITCHEN', 'CASHIER', 'DRIVER'];

export async function crearDemo() {
  await limpiarDemos();
  const id = randomBytes(4).toString('hex');
  // con la tasa BCV real de hoy (si no, se vería saltar de golpe al actualizarse sola)
  const bcv = await vigente().catch(() => null);
  const correo = (rol: string) => `${rol}.${id}@demo.kiosfood.local`;
  const tenant = await createTenant({
    slug: `demo-${id}`,
    name: 'Perros & Burgers El Chamo',
    rate: bcv ? redondearTasa(bcv.rateBsCents) : 24550,
    color: '#FF5A1F',
    menu: chamo,
    inv: chamoInv,
    tables: 10,
    users: [
      ['José Rodríguez', correo('dueno'), 'OWNER'],
      ['Daniela Suárez', correo('encargada'), 'MANAGER'],
      ['Carlos Pérez', correo('mesonero'), 'WAITER'],
      ['Ana Gómez', correo('cocina'), 'KITCHEN'],
      ['María González', correo('caja'), 'CASHIER'],
      ['Luis Fernández', correo('repartidor'), 'DRIVER'],
    ],
    pay: methods('Inversiones El Chamo C.A.', 'J-41234567-8', '0414-555-1234', 'pagos@elchamo.test'),
    // nadie entra con contraseña: se entra con el botón de la demo
    password: randomBytes(24).toString('base64url'),
    demoExpiresAt: new Date(Date.now() + DEMO_HORAS * 3600_000),
  });
  await historial(tenant.id, 10);
  await movimientoEnVivo(tenant.id);
  await pedidosParaLlevar(tenant.id);
  return tenant;
}

/** Pedidos en cocina, uno listo para llevar, una mesa llamando y un pago móvil por verificar. */
async function movimientoEnVivo(tenantId: string) {
  const mesas = await prisma.diningTable.findMany({ where: { tenantId }, orderBy: { sortOrder: 'asc' } });
  const productos = await prisma.product.findMany({ where: { tenantId, available: true, groups: { none: { required: true } } }, orderBy: { sortOrder: 'asc' } });
  const t = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } });
  let seq = t.orderSeq;
  const hace = (min: number) => new Date(Date.now() - min * 60_000);
  const pedidos: [number, 'RECEIVED' | 'PREPARING' | 'READY', number, [number, number][]][] = [
    // [mesa, estado, hace cuántos minutos, [[producto, cantidad]]]
    [0, 'READY', 12, [[0, 2], [4, 1]]],
    [1, 'PREPARING', 6, [[1, 1], [2, 1], [5, 2]]],
    [2, 'RECEIVED', 1, [[3, 2]]],
    [4, 'RECEIVED', 0, [[0, 1], [6, 1]]],
  ];
  const sesiones = new Map<number, string>();
  for (const [m, status, min, items] of pedidos) {
    const mesa = mesas[m];
    let sessionId = sesiones.get(m);
    if (!sessionId) {
      sessionId = (await prisma.tableSession.create({ data: { tenantId, tableId: mesa.id, openedAt: hace(min + 15) } })).id;
      sesiones.set(m, sessionId);
    }
    const lineas = items.map(([pi, qty]) => {
      const p = productos[pi % productos.length];
      return { productId: p.id, name: p.name, qty, unitPriceCents: p.priceCents, totalCents: p.priceCents * qty, station: p.station, costCents: Math.round(p.priceCents * qty * 0.3) };
    });
    await prisma.order.create({
      data: {
        tenantId, number: ++seq, sessionId, tableId: mesa.id, source: m % 2 ? 'WAITER' : 'CUSTOMER', status,
        totalCents: lineas.reduce((a, l) => a + l.totalCents, 0), rateBsCents: t.rateBsCents,
        createdAt: hace(min), updatedAt: hace(Math.max(0, min - 3)), items: { create: lineas },
      },
    });
  }
  await prisma.tenant.update({ where: { id: tenantId }, data: { orderSeq: seq } });

  // la caja ya está abierta (con fondo) para poder cobrar y verificar pagos de una vez
  const cajera = await prisma.user.findFirstOrThrow({ where: { tenantId, role: 'CASHIER' } });
  await prisma.cashShift.create({ data: { tenantId, openedById: cajera.id, openedAt: aperturaDeHoy(), openingUsdCents: 2000, openingBsCents: 50000 } });

  // la Mesa 2 llama al mesonero
  await prisma.serviceCall.create({ data: { tenantId, tableId: mesas[1].id, sessionId: sesiones.get(1), kind: 'WAITER', message: 'Más salsa de ajo, por favor', createdAt: hace(1) } });

  // la Mesa 1 ya comió y reportó un pago móvil: caja lo tiene que verificar
  const orden = await prisma.order.findFirstOrThrow({ where: { sessionId: sesiones.get(0) } });
  await prisma.payment.create({
    data: {
      tenantId, sessionId: sesiones.get(0)!, tableId: mesas[0].id, kind: 'PAGO_MOVIL', currency: 'VES',
      amountCents: Math.round((orden.totalCents * t.rateBsCents) / 100), appliedUsdCents: orden.totalCents, rateBsCents: t.rateBsCents,
      reference: '004512', payerBank: '0102 Banco de Venezuela', payerPhone: '0412-555-0199', source: 'CUSTOMER', status: 'REPORTED', createdAt: hace(2),
    },
  });
}

/** Hace 4 horas, pero nunca antes de la medianoche de hoy en Venezuela (si no, caja avisa de un turno de ayer). */
function aperturaDeHoy() {
  const hoy = new Date(`${new Date(Date.now() - 4 * 3600_000).toISOString().slice(0, 10)}T00:00:00-04:00`);
  return new Date(Math.max(hoy.getTime(), Date.now() - 4 * 3600_000));
}

/** Borra las demos vencidas (y las más viejas si hay demasiadas). */
export async function limpiarDemos() {
  const vencidas = await prisma.tenant.deleteMany({ where: { demoExpiresAt: { lt: new Date() } } });
  const vivas = await prisma.tenant.count({ where: { demoExpiresAt: { not: null } } });
  if (vivas >= MAX_DEMOS) {
    const viejas = await prisma.tenant.findMany({ where: { demoExpiresAt: { not: null } }, orderBy: { createdAt: 'asc' }, take: vivas - MAX_DEMOS + 1, select: { id: true } });
    await prisma.tenant.deleteMany({ where: { id: { in: viejas.map((v) => v.id) } } });
  }
  return vencidas.count;
}

/** Link de pedidos con retiro y delivery por zonas, y algunos pedidos para llevar en curso. */
async function pedidosParaLlevar(tenantId: string) {
  await paraLlevarDemo(tenantId);
}
