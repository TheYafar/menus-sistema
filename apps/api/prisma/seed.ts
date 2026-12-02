/**
 * Datos de demostración: dos negocios distintos, cada uno con su menú, ingredientes,
 * inventario, métodos de pago, mesas y personal.
 * Uso: pnpm db:seed  (borra y vuelve a crear SOLO estos dos negocios de demo)
 */
import { PrismaClient, type ModifierKind, type PaymentMethodKind, type Unit } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';

const prisma = new PrismaClient();
const token = () => randomBytes(9).toString('base64url');

type G = { name: string; kind: ModifierKind; required?: boolean; maxSelect?: number; mods: [string, number][] };
/** [nombre, ¿se puede quitar?, insumo (clave), cantidad en milésimas] */
type I = [string, boolean, string?, number?];
type P = { name: string; desc: string; price: number; station: string; tags?: string[]; ing?: I[]; groups?: G[] };
/** clave -> [nombre, unidad, stock (milésimas), mínimo, costo centavos por unidad, categoría] */
type Inv = Record<string, [string, Unit, number, number, number, string]>;

// ---------------- El Chamo ----------------
const chamoInv: Inv = {
  panPerro: ['Pan de perro', 'UNIT', 36_000, 80_000, 18, 'Panadería'],
  salchicha: ['Salchicha', 'UNIT', 142_000, 60_000, 32, 'Proteínas'],
  polaca: ['Salchicha polaca', 'UNIT', 40_000, 20_000, 65, 'Proteínas'],
  panBurger: ['Pan de hamburguesa', 'UNIT', 48_000, 30_000, 25, 'Panadería'],
  carne: ['Carne de hamburguesa 150 g', 'UNIT', 45_000, 20_000, 110, 'Proteínas'],
  mechada: ['Carne mechada', 'KG', 0, 2_000, 740, 'Proteínas'],
  papas: ['Papas pre-fritas', 'KG', 18_400, 10_000, 210, 'Vegetales'],
  papitas: ['Papitas de bolsa', 'KG', 4_000, 2_000, 600, 'Vegetales'],
  repollo: ['Repollo', 'KG', 3_500, 1_000, 120, 'Vegetales'],
  cebolla: ['Cebolla', 'KG', 5_000, 2_000, 150, 'Vegetales'],
  tomate: ['Tomate', 'KG', 4_200, 2_000, 180, 'Vegetales'],
  lechuga: ['Lechuga', 'KG', 1_800, 1_000, 200, 'Vegetales'],
  queso: ['Queso amarillo', 'KG', 3_200, 1_500, 890, 'Lácteos'],
  tocineta: ['Tocineta', 'KG', 1_200, 1_000, 1100, 'Proteínas'],
  ajo: ['Salsa de ajo (casera)', 'L', 850, 2_000, 320, 'Salsas'],
  rosada: ['Salsa rosada', 'L', 3_000, 1_000, 280, 'Salsas'],
  refresco: ['Refresco lata 355 ml', 'UNIT', 64_000, 24_000, 70, 'Bebidas'],
  malta: ['Malta 250 ml', 'UNIT', 30_000, 12_000, 60, 'Bebidas'],
};

const extrasPerro: G = { name: 'Agregar extras', kind: 'ADD', maxSelect: 3, mods: [['Extra queso', 50], ['Extra tocineta', 100], ['Huevo frito', 75], ['Maíz', 25]] };
const salsas: G = { name: 'Salsas aparte', kind: 'ADD', mods: [['Salsa tártara', 0], ['Picante', 0], ['Mostaza', 0]] };
const termino: G = { name: 'Término de la carne', kind: 'CHOOSE', required: true, mods: [['Término medio', 0], ['Tres cuartos', 0], ['Bien cocida', 0]] };
const extrasBurger: G = { name: 'Agregar extras', kind: 'ADD', maxSelect: 3, mods: [['Extra carne', 200], ['Extra queso', 50], ['Tocineta', 100], ['Huevo', 75]] };
const refresco: G = { name: 'Sabor', kind: 'CHOOSE', required: true, mods: [['Cola', 0], ['Naranja', 0], ['Uva', 0], ['Limón', 0]] };
const tamPapas: G = { name: 'Tamaño', kind: 'CHOOSE', required: true, mods: [['Pequeña', 0], ['Mediana', 100], ['Grande', 200]] };

const ingPerro: I[] = [
  ['Pan', false, 'panPerro', 1000], ['Salchicha', false, 'salchicha', 1000], ['Papitas', true, 'papitas', 25],
  ['Repollo', true, 'repollo', 30], ['Cebolla', true, 'cebolla', 15], ['Queso rallado', true, 'queso', 20],
  ['Salsa de ajo', true, 'ajo', 15], ['Salsa rosada', true, 'rosada', 15],
];
const ingBurger: I[] = [
  ['Pan', false, 'panBurger', 1000], ['Carne', false, 'carne', 1000], ['Queso amarillo', true, 'queso', 25],
  ['Lechuga', true, 'lechuga', 15], ['Tomate', true, 'tomate', 30], ['Cebolla', true, 'cebolla', 15], ['Salsas', true, 'rosada', 20],
];

const chamo: Record<string, P[]> = {
  'Perros calientes': [
    { name: 'Perro Sencillo', desc: 'Salchicha, papitas, repollo y salsas.', price: 250, station: 'Plancha', ing: [ingPerro[0], ingPerro[1], ingPerro[2], ingPerro[3], ingPerro[6], ingPerro[7]], groups: [extrasPerro, salsas] },
    { name: 'Perro Especial', desc: 'Salchicha, papitas, repollo, cebolla, queso rallado y salsas de la casa.', price: 350, station: 'Plancha', tags: ['Popular'], ing: ingPerro, groups: [extrasPerro, salsas] },
    { name: 'Perro Full Polaco', desc: 'Salchicha polaca, tocineta, maíz, queso amarillo y papitas.', price: 500, station: 'Plancha', ing: [['Pan', false, 'panPerro', 1000], ['Salchicha polaca', false, 'polaca', 1000], ['Tocineta', true, 'tocineta', 20], ['Maíz', true], ['Queso amarillo', true, 'queso', 25], ['Papitas', true, 'papitas', 25]], groups: [extrasPerro, salsas] },
  ],
  Hamburguesas: [
    { name: 'Hamburguesa Clásica', desc: 'Carne 150 g, queso amarillo, lechuga, tomate y cebolla.', price: 550, station: 'Plancha', ing: ingBurger, groups: [termino, extrasBurger] },
    { name: 'Hamburguesa Doble', desc: 'Doble carne, doble queso, tocineta, lechuga y tomate.', price: 750, station: 'Plancha', tags: ['Popular'], ing: [['Pan', false, 'panBurger', 1000], ['Carne doble', false, 'carne', 2000], ['Queso doble', true, 'queso', 50], ['Tocineta', true, 'tocineta', 25], ['Lechuga', true, 'lechuga', 15], ['Tomate', true, 'tomate', 30]], groups: [termino, extrasBurger] },
  ],
  Acompañantes: [
    { name: 'Papas fritas', desc: 'Papas crujientes con sal.', price: 250, station: 'Freidora', ing: [['Papas', false, 'papas', 200], ['Sal', true]], groups: [tamPapas] },
    { name: 'Papas Locas', desc: 'Papas con carne mechada, queso y salsas.', price: 600, station: 'Freidora', ing: [['Papas', false, 'papas', 250], ['Carne mechada', false, 'mechada', 120], ['Queso amarillo', true, 'queso', 40], ['Salsas', true, 'rosada', 20]] },
  ],
  Bebidas: [
    { name: 'Refresco 355 ml', desc: 'Bien frío.', price: 200, station: 'Barra', ing: [['Lata', false, 'refresco', 1000], ['Hielo', true]], groups: [refresco] },
    { name: 'Malta', desc: 'Botella 250 ml.', price: 150, station: 'Barra', ing: [['Malta', false, 'malta', 1000]] },
    { name: 'Papelón con limón', desc: 'Natural, hecho en casa.', price: 200, station: 'Barra', tags: ['Casero'], ing: [['Hielo', true]] },
  ],
};

// ---------------- La Reina ----------------
const reinaInv: Inv = {
  harina: ['Harina de maíz', 'KG', 20_000, 5_000, 140, 'Secos'],
  pollo: ['Pollo desmechado', 'KG', 3_000, 1_000, 650, 'Proteínas'],
  aguacate: ['Aguacate', 'UNIT', 12_000, 6_000, 80, 'Vegetales'],
  quesoBlanco: ['Queso blanco', 'KG', 2_500, 1_000, 700, 'Lácteos'],
  caraotas: ['Caraotas negras', 'KG', 4_000, 1_000, 220, 'Secos'],
};
const relleno: G = { name: 'Relleno extra', kind: 'ADD', maxSelect: 2, mods: [['Queso guayanés', 100], ['Aguacate', 75], ['Plátano', 50]] };
const masa: G = { name: 'Masa', kind: 'CHOOSE', required: true, mods: [['Maíz blanco', 0], ['Maíz amarillo', 0]] };
const reina: Record<string, P[]> = {
  Arepas: [
    { name: 'Reina Pepiada', desc: 'Pollo, aguacate y mayonesa.', price: 400, station: 'Cocina', tags: ['Popular'], ing: [['Arepa', false, 'harina', 120], ['Pollo', false, 'pollo', 100], ['Aguacate', true, 'aguacate', 500], ['Mayonesa', true], ['Cilantro', true]], groups: [masa, relleno] },
    { name: 'Pabellón', desc: 'Carne mechada, caraotas, plátano y queso.', price: 500, station: 'Cocina', ing: [['Arepa', false, 'harina', 120], ['Carne mechada', false], ['Caraotas', true, 'caraotas', 60], ['Plátano', true], ['Queso', true, 'quesoBlanco', 30]], groups: [masa, relleno] },
    { name: 'Dominó', desc: 'Caraotas negras y queso blanco rallado.', price: 300, station: 'Cocina', ing: [['Arepa', false, 'harina', 120], ['Caraotas', false, 'caraotas', 80], ['Queso blanco', true, 'quesoBlanco', 40]], groups: [masa, relleno] },
  ],
  Empanadas: [
    { name: 'Empanada de queso', desc: 'Masa de maíz, queso blanco.', price: 150, station: 'Freidora' },
    { name: 'Empanada de carne', desc: 'Carne molida guisada.', price: 180, station: 'Freidora' },
  ],
  Jugos: [
    { name: 'Jugo natural', desc: 'Vaso de 400 ml.', price: 250, station: 'Barra', ing: [['Azúcar', true], ['Hielo', true]], groups: [{ name: 'Fruta', kind: 'CHOOSE', required: true, mods: [['Parchita', 0], ['Mango', 0], ['Fresa', 50], ['Guanábana', 50]] }] },
  ],
};

const methods = (holder: string, rif: string, phone: string, email: string): [PaymentMethodKind, Record<string, string>][] => [
  ['PAGO_MOVIL', { bank: '0102 Banco de Venezuela', phone, idDoc: rif }],
  ['TRANSFERENCIA', { bank: '0134 Banesco', account: '0134 0458 21 0001234567', holder, idDoc: rif }],
  ['ZELLE', { email, holder: 'José Rodríguez' }],
  ['BINANCE', { payId: '284519377', email }],
  ['EFECTIVO_USD', {}],
  ['EFECTIVO_BS', {}],
  ['PUNTO', {}],
];

async function createTenant(opts: {
  slug: string; name: string; rate: number; color: string; menu: Record<string, P[]>; inv: Inv; tables: number;
  users: [string, string, 'OWNER' | 'MANAGER' | 'WAITER' | 'KITCHEN' | 'CASHIER'][];
  pay: [PaymentMethodKind, Record<string, string>][];
}) {
  await prisma.tenant.deleteMany({ where: { slug: opts.slug } });
  const passwordHash = await bcrypt.hash('demo1234', 10);
  const tenant = await prisma.tenant.create({
    data: {
      slug: opts.slug,
      name: opts.name,
      primaryColor: opts.color,
      rateBsCents: opts.rate,
      rateUpdatedAt: new Date(),
      users: { create: opts.users.map(([name, email, role]) => ({ name, email, role, passwordHash })) },
      tables: {
        create: Array.from({ length: opts.tables }, (_, i) => ({
          name: `Mesa ${i + 1}`,
          zone: i < Math.ceil(opts.tables * 0.6) ? 'Terraza' : 'Salón',
          sortOrder: i,
          qrToken: token(),
        })),
      },
      paymentMethods: { create: opts.pay.map(([kind, details], i) => ({ kind, details, sortOrder: i })) },
    },
  });

  const invIds: Record<string, string> = {};
  for (const [key, [name, unit, stock, min, cost, category]] of Object.entries(opts.inv)) {
    const it = await prisma.inventoryItem.create({ data: { tenantId: tenant.id, name, unit, stockMilli: stock, minStockMilli: min, costCents: cost, category } });
    invIds[key] = it.id;
    if (stock) await prisma.stockMovement.create({ data: { tenantId: tenant.id, itemId: it.id, type: 'PURCHASE', qtyMilli: stock, costCents: Math.round((stock * cost) / 1000), note: 'Inventario inicial' } });
  }

  let ci = 0;
  for (const [catName, products] of Object.entries(opts.menu)) {
    const cat = await prisma.category.create({ data: { tenantId: tenant.id, name: catName, sortOrder: ci++ } });
    let pi = 0;
    for (const p of products) {
      // agotado si un ingrediente obligatorio no alcanza
      const short = (p.ing ?? []).some(([, removable, key, qty]) => !removable && key && qty && opts.inv[key][2] < qty);
      await prisma.product.create({
        data: {
          tenantId: tenant.id,
          categoryId: cat.id,
          name: p.name,
          description: p.desc,
          priceCents: p.price,
          station: p.station,
          tags: p.tags ?? [],
          available: !short,
          autoDisabled: short,
          sortOrder: pi++,
          ingredients: {
            create: (p.ing ?? []).map(([name, removable, key, qty], i) => ({
              name, removable, inventoryItemId: key ? invIds[key] : null, qtyMilli: key ? qty ?? 0 : 0, sortOrder: i,
            })),
          },
          groups: {
            create: (p.groups ?? []).map((g, gi) => ({
              name: g.name,
              kind: g.kind,
              required: g.required ?? false,
              maxSelect: g.kind === 'CHOOSE' ? 1 : (g.maxSelect ?? null),
              sortOrder: gi,
              modifiers: { create: g.mods.map(([name, priceCents], mi) => ({ name, priceCents, sortOrder: mi })) },
            })),
          },
        },
      });
    }
  }
  return tenant;
}

/** Tres semanas de ventas pasadas (para que los reportes tengan qué mostrar en la demo). */
async function historial(tenantId: string, dias = 21) {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
  const products = await prisma.product.findMany({ where: { tenantId, available: true } });
  const tables = await prisma.diningTable.findMany({ where: { tenantId } });
  const metodos: [PaymentMethodKind, 'USD' | 'VES', number][] = [['PAGO_MOVIL', 'VES', 40], ['EFECTIVO_USD', 'USD', 25], ['PUNTO', 'VES', 15], ['ZELLE', 'USD', 8], ['TRANSFERENCIA', 'VES', 6], ['BINANCE', 'USD', 3], ['EFECTIVO_BS', 'VES', 3]];
  const metodo = () => { let x = rnd() * 100; for (const m of metodos) { if ((x -= m[2]) <= 0) return m; } return metodos[0]; };
  const horas = [11, 12, 12, 13, 13, 13, 14, 15, 18, 19, 19, 20, 20, 20, 21, 21, 22];
  let seq = (await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } })).orderSeq;
  const rate = 24550;
  for (let d = dias; d >= 1; d--) {
    const dia = new Date(Date.now() - d * 86400_000);
    const finde = [0, 5, 6].includes(new Date(dia.getTime() - 4 * 3600_000).getUTCDay());
    const n = Math.round((finde ? 30 : 16) + rnd() * 12);
    for (let k = 0; k < n; k++) {
      const caracas = new Date(dia.getTime() - 4 * 3600_000).toISOString().slice(0, 10);
      const at = new Date(`${caracas}T${String(pick(horas)).padStart(2, '0')}:${String(Math.floor(rnd() * 60)).padStart(2, '0')}:00-04:00`);
      const items = Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => {
        const p = pick(products);
        const qty = 1 + Math.floor(rnd() * 2);
        return { productId: p.id, name: p.name, qty, unitPriceCents: p.priceCents, totalCents: p.priceCents * qty, station: p.station, costCents: Math.round(p.priceCents * qty * (0.26 + rnd() * 0.1)) };
      });
      const total = items.reduce((a, i) => a + i.totalCents, 0);
      const table = pick(tables);
      const session = await prisma.tableSession.create({ data: { tenantId, tableId: table.id, status: 'CLOSED', openedAt: at, closedAt: new Date(at.getTime() + 50 * 60_000) } });
      await prisma.order.create({
        data: { tenantId, number: ++seq, sessionId: session.id, tableId: table.id, source: rnd() < 0.62 ? 'CUSTOMER' : 'WAITER', status: 'DELIVERED', totalCents: total, rateBsCents: rate, createdAt: at, items: { create: items } },
      });
      const [kind, currency] = metodo();
      const igtf = currency === 'USD' ? Math.round(total * 0.03) : 0; // IGTF en divisas
      await prisma.payment.create({
        data: { tenantId, sessionId: session.id, tableId: table.id, kind, currency, amountCents: currency === 'USD' ? total : Math.round((total * rate) / 100), igtfCents: igtf, appliedUsdCents: total, rateBsCents: rate, source: 'CUSTOMER', status: 'VERIFIED', createdAt: at, verifiedAt: new Date(at.getTime() + 45 * 60_000), reference: kind === 'PAGO_MOVIL' ? String(100000 + Math.floor(rnd() * 899999)) : null },
      });
    }
  }
  await prisma.tenant.update({ where: { id: tenantId }, data: { orderSeq: seq } });
}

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
    ],
    pay: methods('Inversiones El Chamo C.A.', 'J-41234567-8', '0414-555-1234', 'pagos@elchamo.test'),
  });
  await historial(a.id);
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
  console.log(`  El Chamo   -> dueno@elchamo.test  | menú Mesa 1: /m/${t?.qrToken}`);
  console.log(`  La Reina   -> dueno@lareina.test  | menú Mesa 1: /m/${t2?.qrToken}`);
}

main().finally(() => prisma.$disconnect());
