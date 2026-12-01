/**
 * Datos de demostración: dos negocios distintos, cada uno con su menú, mesas y personal.
 * Uso: pnpm db:seed  (borra y vuelve a crear SOLO estos dos negocios de demo)
 */
import { PrismaClient, type ModifierKind } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';

const prisma = new PrismaClient();
const token = () => randomBytes(9).toString('base64url');

type G = { name: string; kind: ModifierKind; required?: boolean; maxSelect?: number; mods: [string, number][] };
type P = { name: string; desc: string; price: number; station: string; img?: string; tags?: string[]; groups?: G[]; available?: boolean };

const sinPerro: G = { name: 'Quitar ingredientes', kind: 'REMOVE', mods: [['Sin cebolla', 0], ['Sin repollo', 0], ['Sin papitas', 0], ['Sin salsas', 0]] };
const extrasPerro: G = { name: 'Agregar extras', kind: 'ADD', maxSelect: 3, mods: [['Extra queso', 50], ['Extra tocineta', 100], ['Huevo frito', 75], ['Maíz', 25]] };
const salsas: G = { name: 'Salsas', kind: 'ADD', mods: [['Salsa de ajo', 0], ['Salsa rosada', 0], ['Salsa tártara', 0], ['Picante', 0]] };
const termino: G = { name: 'Término de la carne', kind: 'CHOOSE', required: true, mods: [['Término medio', 0], ['Tres cuartos', 0], ['Bien cocida', 0]] };
const sinBurger: G = { name: 'Quitar ingredientes', kind: 'REMOVE', mods: [['Sin cebolla', 0], ['Sin tomate', 0], ['Sin lechuga', 0], ['Sin pepinillos', 0]] };
const extrasBurger: G = { name: 'Agregar extras', kind: 'ADD', maxSelect: 3, mods: [['Extra carne', 200], ['Extra queso', 50], ['Tocineta', 100], ['Huevo', 75]] };
const refresco: G = { name: 'Sabor', kind: 'CHOOSE', required: true, mods: [['Cola', 0], ['Naranja', 0], ['Uva', 0], ['Limón', 0]] };
const tamPapas: G = { name: 'Tamaño', kind: 'CHOOSE', required: true, mods: [['Pequeña', 0], ['Mediana', 100], ['Grande', 200]] };

const chamo: Record<string, P[]> = {
  'Perros calientes': [
    { name: 'Perro Sencillo', desc: 'Salchicha, papitas, repollo y salsas.', price: 250, station: 'Plancha', groups: [sinPerro, extrasPerro, salsas] },
    { name: 'Perro Especial', desc: 'Salchicha, papitas, repollo, cebolla, queso rallado y salsas de la casa.', price: 350, station: 'Plancha', tags: ['Popular'], groups: [sinPerro, extrasPerro, salsas] },
    { name: 'Perro Full Polaco', desc: 'Salchicha polaca, tocineta, maíz, queso amarillo y papitas.', price: 500, station: 'Plancha', groups: [sinPerro, extrasPerro, salsas] },
  ],
  Hamburguesas: [
    { name: 'Hamburguesa Clásica', desc: 'Carne 150 g, queso amarillo, lechuga, tomate y cebolla.', price: 550, station: 'Plancha', groups: [termino, sinBurger, extrasBurger, salsas] },
    { name: 'Hamburguesa Doble', desc: 'Doble carne, doble queso, tocineta, lechuga y tomate.', price: 750, station: 'Plancha', tags: ['Popular'], groups: [termino, sinBurger, extrasBurger, salsas] },
  ],
  Acompañantes: [
    { name: 'Papas fritas', desc: 'Papas crujientes con sal.', price: 250, station: 'Freidora', groups: [tamPapas, salsas] },
    { name: 'Papas Locas', desc: 'Papas con carne mechada, queso y salsas.', price: 600, station: 'Freidora', available: false },
  ],
  Bebidas: [
    { name: 'Refresco 355 ml', desc: 'Bien frío.', price: 200, station: 'Barra', groups: [refresco] },
    { name: 'Malta', desc: 'Botella 250 ml.', price: 150, station: 'Barra' },
    { name: 'Papelón con limón', desc: 'Natural, hecho en casa.', price: 200, station: 'Barra', tags: ['Casero'] },
  ],
};

const relleno: G = { name: 'Relleno extra', kind: 'ADD', maxSelect: 2, mods: [['Queso guayanés', 100], ['Aguacate', 75], ['Plátano', 50]] };
const masa: G = { name: 'Masa', kind: 'CHOOSE', required: true, mods: [['Maíz blanco', 0], ['Maíz amarillo', 0]] };
const sinArepa: G = { name: 'Quitar', kind: 'REMOVE', mods: [['Sin mayonesa', 0], ['Sin cilantro', 0]] };
const reina: Record<string, P[]> = {
  Arepas: [
    { name: 'Reina Pepiada', desc: 'Pollo, aguacate y mayonesa.', price: 400, station: 'Cocina', tags: ['Popular'], groups: [masa, sinArepa, relleno] },
    { name: 'Pabellón', desc: 'Carne mechada, caraotas, plátano y queso.', price: 500, station: 'Cocina', groups: [masa, relleno] },
    { name: 'Dominó', desc: 'Caraotas negras y queso blanco rallado.', price: 300, station: 'Cocina', groups: [masa, relleno] },
  ],
  Empanadas: [
    { name: 'Empanada de queso', desc: 'Masa de maíz, queso blanco.', price: 150, station: 'Freidora' },
    { name: 'Empanada de carne', desc: 'Carne molida guisada.', price: 180, station: 'Freidora' },
  ],
  Jugos: [
    { name: 'Jugo natural', desc: 'Vaso de 400 ml.', price: 250, station: 'Barra', groups: [{ name: 'Fruta', kind: 'CHOOSE', required: true, mods: [['Parchita', 0], ['Mango', 0], ['Fresa', 50], ['Guanábana', 50]] }] },
  ],
};

async function createTenant(opts: { slug: string; name: string; rate: number; color: string; menu: Record<string, P[]>; tables: number; users: [string, string, 'OWNER' | 'WAITER' | 'KITCHEN' | 'CASHIER'][] }) {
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
    },
  });
  let ci = 0;
  for (const [catName, products] of Object.entries(opts.menu)) {
    const cat = await prisma.category.create({ data: { tenantId: tenant.id, name: catName, sortOrder: ci++ } });
    let pi = 0;
    for (const p of products) {
      await prisma.product.create({
        data: {
          tenantId: tenant.id,
          categoryId: cat.id,
          name: p.name,
          description: p.desc,
          priceCents: p.price,
          station: p.station,
          tags: p.tags ?? [],
          available: p.available ?? true,
          sortOrder: pi++,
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

async function main() {
  const a = await createTenant({
    slug: 'el-chamo',
    name: 'Perros & Burgers El Chamo',
    rate: 24550,
    color: '#f6a723',
    menu: chamo,
    tables: 12,
    users: [
      ['José Rodríguez', 'dueno@elchamo.test', 'OWNER'],
      ['Carlos Pérez', 'mesonero@elchamo.test', 'WAITER'],
      ['Ana Gómez', 'cocina@elchamo.test', 'KITCHEN'],
      ['María González', 'caja@elchamo.test', 'CASHIER'],
    ],
  });
  const b = await createTenant({
    slug: 'arepera-la-reina',
    name: 'Arepera La Reina',
    rate: 24550,
    color: '#2fd3b5',
    menu: reina,
    tables: 6,
    users: [['Luisa Martínez', 'dueno@lareina.test', 'OWNER']],
  });
  const t = await prisma.diningTable.findFirst({ where: { tenantId: a.id }, orderBy: { sortOrder: 'asc' } });
  const t2 = await prisma.diningTable.findFirst({ where: { tenantId: b.id }, orderBy: { sortOrder: 'asc' } });
  console.log('Negocios de demo creados. Contraseña de todos los usuarios: demo1234');
  console.log(`  El Chamo   -> dueno@elchamo.test  | menú Mesa 1: /m/${t?.qrToken}`);
  console.log(`  La Reina   -> dueno@lareina.test  | menú Mesa 1: /m/${t2?.qrToken}`);
}

main().finally(() => prisma.$disconnect());
