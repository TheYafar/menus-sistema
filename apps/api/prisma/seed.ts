/**
 * Datos de demostración: dos negocios distintos, cada uno con su menú, ingredientes,
 * inventario, métodos de pago, mesas y personal.
 * Uso: pnpm db:seed  (borra y vuelve a crear SOLO estos dos negocios de demo)
 */
import { prisma } from '../src/db.js';
import { chamo, chamoInv, createTenant, historial, methods, paraLlevarDemo, reina, reinaInv } from '../src/demo/datos.js';

async function main() {
  const a = await createTenant({
    slug: 'el-chamo',
    name: 'Perros & Burgers El Chamo',
    rate: 24550,
    color: '#FF5A1F',
    menu: chamo,
    inv: chamoInv,
    tables: 12,
    users: [
      ['José Rodríguez', 'dueno@elchamo.test', 'OWNER'],
      ['Daniela Suárez', 'encargada@elchamo.test', 'MANAGER'],
      ['Carlos Pérez', 'mesonero@elchamo.test', 'WAITER'],
      ['Ana Gómez', 'cocina@elchamo.test', 'KITCHEN'],
      ['María González', 'caja@elchamo.test', 'CASHIER'],
      ['Luis Fernández', 'repartidor@elchamo.test', 'DRIVER'],
    ],
    pay: methods('Inversiones El Chamo C.A.', 'J-41234567-8', '0414-555-1234', 'pagos@elchamo.test'),
  });
  await historial(a.id);
  await paraLlevarDemo(a.id);
  const b = await createTenant({
    slug: 'arepera-la-reina',
    name: 'Arepera La Reina',
    rate: 24550,
    color: '#0FA968',
    menu: reina,
    inv: reinaInv,
    tables: 6,
    users: [['Luisa Martínez', 'dueno@lareina.test', 'OWNER']],
    pay: methods('Arepera La Reina C.A.', 'J-50987654-3', '0412-777-8899', 'pagos@lareina.test').filter(([k]) => k !== 'BINANCE'),
  });
  // planes de ejemplo para el módulo "Negocios y planes"
  const planes = [['Básico', 1500, 'Menú QR, pedidos, cocina y caja', 10], ['Pro', 3000, 'Todo, con inventario y reportes', null]] as const;
  const [basico, pro] = await Promise.all(planes.map(async ([name, priceCents, description, maxTables], i) =>
    (await prisma.plan.findFirst({ where: { name } })) ?? prisma.plan.create({ data: { name, priceCents, description, maxTables, sortOrder: i } })));
  const mes = new Date(); mes.setMonth(mes.getMonth() + 1);
  await prisma.tenant.update({ where: { id: a.id }, data: { planId: pro.id, paidUntil: mes } });
  await prisma.planPayment.create({ data: { tenantId: a.id, planId: pro.id, amountCents: 3000, months: 1, paidUntil: mes, note: 'Pago móvil (demo)' } });
  await prisma.tenant.update({ where: { id: b.id }, data: { planId: basico.id, trialEndsAt: new Date(Date.now() + 5 * 86400_000) } });
  const t = await prisma.diningTable.findFirst({ where: { tenantId: a.id }, orderBy: { sortOrder: 'asc' } });
  const t2 = await prisma.diningTable.findFirst({ where: { tenantId: b.id }, orderBy: { sortOrder: 'asc' } });
  console.log('Negocios de demo creados. Contraseña de todos los usuarios: demo1234');
  console.log(`  El Chamo   -> dueno@elchamo.test  | menú Mesa 1: /m/${t?.qrToken} | pedidos para llevar: /p/el-chamo`);
  console.log(`  La Reina   -> dueno@lareina.test  | menú Mesa 1: /m/${t2?.qrToken}`);
}

main().finally(() => prisma.$disconnect());
