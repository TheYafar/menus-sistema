/**
 * Datos de demostración (menú, ingredientes, inventario, métodos de pago, mesas, personal e
 * historial de ventas). Los usa `pnpm db:seed` y el botón "Probar la demo" de la entrada.
 */
import type { ModifierKind, PaymentMethodKind, Unit } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { prisma } from '../db.js';

const token = () => randomBytes(9).toString('base64url');

type G = { name: string; kind: ModifierKind; required?: boolean; maxSelect?: number; mods: [string, number][] };
/** [nombre, ¿se puede quitar?, insumo (clave), cantidad en milésimas] */
type I = [string, boolean, string?, number?];
type P = { name: string; desc: string; price: number; station: string; tags?: string[]; ing?: I[]; groups?: G[] };
/** clave -> [nombre, unidad, stock (milésimas), mínimo, costo centavos por unidad, categoría] */
type Inv = Record<string, [string, Unit, number, number, number, string]>;

/** PIN de todo el equipo en los datos de ejemplo y la demo. */
export const PIN_DEMO = '2580';

// ---------------- El Chamo ----------------

export const chamoInv: Inv = {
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

export const chamo: Record<string, P[]> = {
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
export const reinaInv: Inv = {
  harina: ['Harina de maíz', 'KG', 20_000, 5_000, 140, 'Secos'],
  pollo: ['Pollo desmechado', 'KG', 3_000, 1_000, 650, 'Proteínas'],
  aguacate: ['Aguacate', 'UNIT', 12_000, 6_000, 80, 'Vegetales'],
  quesoBlanco: ['Queso blanco', 'KG', 2_500, 1_000, 700, 'Lácteos'],
  caraotas: ['Caraotas negras', 'KG', 4_000, 1_000, 220, 'Secos'],
};
const relleno: G = { name: 'Relleno extra', kind: 'ADD', maxSelect: 2, mods: [['Queso guayanés', 100], ['Aguacate', 75], ['Plátano', 50]] };
const masa: G = { name: 'Masa', kind: 'CHOOSE', required: true, mods: [['Maíz blanco', 0], ['Maíz amarillo', 0]] };
export const reina: Record<string, P[]> = {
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

export const methods = (holder: string, rif: string, phone: string, email: string): [PaymentMethodKind, Record<string, string>][] => [
  ['PAGO_MOVIL', { bank: '0102 Banco de Venezuela', phone, idDoc: rif }],
  ['TRANSFERENCIA', { bank: '0134 Banesco', account: '0134 0458 21 0001234567', holder, idDoc: rif }],
  ['ZELLE', { email, holder: 'José Rodríguez' }],
  ['BINANCE', { payId: '284519377', email }],
  ['EFECTIVO_USD', {}],
  ['EFECTIVO_BS', {}],
  ['PUNTO', {}],
];

export async function createTenant(opts: {
  slug: string; name: string; rate: number; color: string; menu: Record<string, P[]>; inv: Inv; tables: number;
  users: [string, string, 'OWNER' | 'MANAGER' | 'WAITER' | 'KITCHEN' | 'CASHIER' | 'DRIVER'][];
  pay: [PaymentMethodKind, Record<string, string>][];
  /** demo del botón "Probar la demo": se borra sola en esta fecha */
  demoExpiresAt?: Date;
  /** contraseña de todos sus usuarios (por defecto demo1234) */
  password?: string;
}) {
  await prisma.tenant.deleteMany({ where: { slug: opts.slug } });
  const passwordHash = await bcrypt.hash(opts.password ?? 'demo1234', 10);
  // el equipo también puede entrar por /equipo/<link> con su usuario (lo de antes de la @) y el PIN 2580
  const pinHash = await bcrypt.hash(PIN_DEMO, 10);
  const tenant = await prisma.tenant.create({
    data: {
      slug: opts.slug,
      name: opts.name,
      primaryColor: opts.color,
      rateBsCents: opts.rate,
      rateUpdatedAt: new Date(),
      demoExpiresAt: opts.demoExpiresAt,
      users: { create: opts.users.map(([name, email, role]) => ({ name, email, role, passwordHash, ...(role === 'OWNER' ? {} : { username: email.split('@')[0].replace(/[^a-z0-9._]/g, ''), pinHash }) })) },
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
export async function historial(tenantId: string, dias = 21) {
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


/**
 * Pedidos para llevar: link de pedidos activo (retiro + delivery por zonas), WhatsApp del local
 * y tres pedidos en curso (un delivery listo con su repartidor, otro en cocina sin repartidor y un
 * retiro que llegó por WhatsApp).
 */
export async function paraLlevarDemo(tenantId: string) {
  await prisma.tenant.update({
    where: { id: tenantId },
    data: {
      onlineEnabled: true, pickupEnabled: true, deliveryEnabled: true, whatsapp: '584145551234',
      // tarjeta de sellos: 6 visitas desde $5 → un perro especial gratis
      loyaltyEnabled: true, loyaltyStamps: 6, loyaltyMinCents: 500, loyaltyRewardCents: 450, loyaltyRewardText: 'Un perro especial gratis',
    },
  });
  await prisma.loyaltyCard.createMany({
    data: [
      { tenantId, phone: '584145550101', name: 'Carolina', stamps: 6, totalStamps: 12, rewards: 1 },
      { tenantId, phone: '584245550202', name: 'Miguel', stamps: 3, totalStamps: 3 },
      { tenantId, phone: '584125550303', name: 'Yolanda', stamps: 5, totalStamps: 5 },
    ],
  });
  // [zona, lo que paga el cliente, lo que gana el repartidor]
  const zonas = [['Centro', 150, 100], ['Las Acacias', 200, 150], ['El Paraíso', 250, 200], ['La Candelaria', 200, 150], ['Chacao', 400, 300]] as const;
  await prisma.deliveryZone.createMany({ data: zonas.map(([name, feeCents, driverPayCents], i) => ({ tenantId, name, feeCents, driverPayCents, sortOrder: i })) });
  const zs = await prisma.deliveryZone.findMany({ where: { tenantId }, orderBy: { sortOrder: 'asc' } });
  const ps = await prisma.product.findMany({ where: { tenantId, available: true, groups: { none: { required: true } } }, orderBy: { sortOrder: 'asc' } });
  if (ps.length < 4) return;
  const { crearPedidoExterno } = await import('../services/externos.js');
  const rt = { toTenant() {}, toTable() {}, close: async () => {} } as unknown as Parameters<typeof crearPedidoExterno>[0]['rt'];
  const item = (i: number, qty: number) => ({ productId: ps[i % ps.length].id, qty, modifierIds: [] });
  const driver = await prisma.user.findFirst({ where: { tenantId, role: 'DRIVER' } });

  const a = await crearPedidoExterno({
    tenantId, rt, source: 'CUSTOMER',
    datos: { type: 'DELIVERY', channel: 'ONLINE', customerName: 'Gabriela Torres', customerPhone: '0424-555-8812', address: 'Av. Páez, Res. Los Jardines, torre B, apto 4-2', addressRef: 'Frente a la panadería La Esquina', zoneId: zs[2].id, payNote: 'Pago en efectivo, llevar cambio de $20' },
    input: { items: [item(0, 2), item(4, 2)] },
  });
  await prisma.order.update({ where: { id: a.order.id }, data: { status: 'READY', driverId: driver?.id ?? null, createdAt: new Date(Date.now() - 18 * 60_000) } });

  await crearPedidoExterno({
    tenantId, rt, source: 'CUSTOMER',
    datos: { type: 'DELIVERY', channel: 'ONLINE', customerName: 'Pedro Márquez', customerPhone: '0412-555-3021', address: 'Calle 4, casa 17, Las Acacias', addressRef: 'Portón negro', zoneId: zs[1].id, payNote: 'Pago móvil' },
    input: { items: [item(1, 1), item(5, 1)] },
  }).then((r) => prisma.order.update({ where: { id: r.order.id }, data: { status: 'PREPARING', createdAt: new Date(Date.now() - 7 * 60_000) } }));

  // entregas de días anteriores que todavía no se le han pagado al repartidor
  if (driver) {
    const clientes = ['Luisa Pérez', 'Carlos Rivas', 'María Fernández', 'José Gil', 'Daniela Mora', 'Ricardo León'];
    for (let i = 0; i < clientes.length; i++) {
      const z = zs[i % zs.length];
      const r = await crearPedidoExterno({
        tenantId, rt, source: 'CUSTOMER',
        datos: { type: 'DELIVERY', channel: 'ONLINE', customerName: clientes[i], customerPhone: '0414-555-00' + (10 + i), address: 'Dirección de ejemplo ' + (i + 1), zoneId: z.id },
        input: { items: [item(i, 1)] },
      });
      const cuando = new Date(Date.now() - (2 + (i % 3)) * 86400_000 - i * 3600_000);
      await prisma.order.update({ where: { id: r.order.id }, data: { status: 'DELIVERED', driverId: driver.id, createdAt: cuando, outAt: cuando, deliveredAt: new Date(cuando.getTime() + 25 * 60_000) } });
      // cobrado y cerrado (es un pedido viejo)
      if (r.order.sessionId) await prisma.tableSession.update({ where: { id: r.order.sessionId }, data: { status: 'CLOSED', closedAt: cuando } });
      // lo que opinaron
      const op = ([[5, '¡Llegó calientito y rápido!'], [5, null], [4, 'Muy bueno, pero faltó la salsa de ajo'], [5, 'El mejor perro de la zona'], [3, 'Tardó un poco'], [5, null]] as const)[i];
      if (r.order.sessionId) await prisma.review.create({ data: { tenantId, sessionId: r.order.sessionId, tableName: `Delivery · ${clientes[i]}`, rating: op[0], comment: op[1], createdAt: new Date(cuando.getTime() + 40 * 60_000) } });
    }
  }

  await crearPedidoExterno({
    tenantId, rt, source: 'WAITER',
    datos: { type: 'RETIRO', channel: 'WHATSAPP', customerName: 'Andreína Rojas', customerPhone: '0414-555-7765', payNote: 'Paga al retirar' },
    input: { items: [item(3, 3)], note: 'Pasa a buscarlo en 20 minutos' },
  });
}
