import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { EVENTS } from '@mesaqr/shared';
import { prisma } from '../db.js';
import { ADMIN_ROLES, badRequest, notFound, parse, requireRole } from '../http.js';
import { productInclude, toCategoryDTO, toProductDTO } from '../mappers.js';
import type { Realtime } from '../realtime.js';

const categorySchema = z.object({
  name: z.string().trim().min(1).max(60),
  sortOrder: z.number().int().optional(),
  active: z.boolean().optional(),
});

const groupSchema = z.object({
  name: z.string().trim().min(1).max(60),
  kind: z.enum(['REMOVE', 'ADD', 'CHOOSE']),
  required: z.boolean().default(false),
  maxSelect: z.number().int().min(1).max(20).nullable().default(null),
  modifiers: z
    .array(z.object({ name: z.string().trim().min(1).max(60), priceCents: z.number().int().min(0).max(1_000_000).default(0) }))
    .min(1)
    .max(30),
});

const ingredientSchema = z.object({
  name: z.string().trim().min(1).max(60),
  removable: z.boolean().default(true),
  inventoryItemId: z.string().max(40).nullable().optional(),
  /** Cantidad que consume cada unidad vendida, en milésimas (g, ml o milésimas de unidad) */
  qtyMilli: z.number().int().min(0).max(100_000_000).default(0),
});

const productSchema = z.object({
  categoryId: z.string().min(1),
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(400).nullable().optional(),
  priceCents: z.number().int().min(0).max(100_000_00),
  imageUrl: z.string().trim().max(500).nullable().optional(),
  station: z.string().trim().max(40).nullable().optional(),
  available: z.boolean().optional(),
  tags: z.array(z.string().trim().max(24)).max(8).optional(),
  sortOrder: z.number().int().optional(),
  /** Si viene, reemplaza todos los grupos de opciones del producto. */
  groups: z.array(groupSchema).max(10).optional(),
  /** Si viene, reemplaza todos los ingredientes del producto. */
  ingredients: z.array(ingredientSchema).max(40).optional(),
});

export async function menuRoutes(app: FastifyInstance, rt: Realtime) {
  const admin = { onRequest: [app.authenticate], preHandler: [requireRole(...ADMIN_ROLES)] };
  const staff = { onRequest: [app.authenticate] };
  const changed = (tenantId: string) => rt.toTenant(tenantId, EVENTS.menuUpdated, {});

  /** Menú completo (incluye agotados e inactivos) para el panel. */
  app.get('/menu', staff, async (req) => {
    const cats = await prisma.category.findMany({
      where: { tenantId: req.user.tenantId },
      orderBy: { sortOrder: 'asc' },
      include: { products: { orderBy: { sortOrder: 'asc' }, include: productInclude } },
    });
    return cats.map((c) => ({ ...toCategoryDTO(c, true), active: c.active, sortOrder: c.sortOrder }));
  });

  app.post('/categories', admin, async (req, reply) => {
    const body = parse(categorySchema, req.body);
    const count = await prisma.category.count({ where: { tenantId: req.user.tenantId } });
    const cat = await prisma.category.create({ data: { ...body, sortOrder: body.sortOrder ?? count, tenantId: req.user.tenantId } });
    changed(req.user.tenantId);
    reply.status(201);
    return cat;
  });

  app.patch<{ Params: { id: string } }>('/categories/:id', admin, async (req) => {
    const body = parse(categorySchema.partial(), req.body);
    const r = await prisma.category.updateMany({ where: { id: req.params.id, tenantId: req.user.tenantId }, data: body });
    if (!r.count) throw notFound('Categoría');
    changed(req.user.tenantId);
    return prisma.category.findUnique({ where: { id: req.params.id } });
  });

  app.delete<{ Params: { id: string } }>('/categories/:id', admin, async (req, reply) => {
    const r = await prisma.category.deleteMany({ where: { id: req.params.id, tenantId: req.user.tenantId } });
    if (!r.count) throw notFound('Categoría');
    changed(req.user.tenantId);
    reply.status(204);
  });

  async function assertCategory(tenantId: string, categoryId: string) {
    const c = await prisma.category.findFirst({ where: { id: categoryId, tenantId } });
    if (!c) throw badRequest('La categoría no existe');
  }

  async function ingredientsCreate(tenantId: string, ingredients: z.infer<typeof ingredientSchema>[]) {
    const ids = [...new Set(ingredients.map((i) => i.inventoryItemId).filter(Boolean))] as string[];
    if (ids.length) {
      const found = await prisma.inventoryItem.count({ where: { tenantId, id: { in: ids } } });
      if (found !== ids.length) throw badRequest('Uno de los insumos no existe en tu inventario');
    }
    return {
      create: ingredients.map((i, idx) => ({
        name: i.name,
        removable: i.removable,
        inventoryItemId: i.inventoryItemId || null,
        qtyMilli: i.inventoryItemId ? i.qtyMilli : 0,
        sortOrder: idx,
      })),
    };
  }

  function groupsCreate(groups: z.infer<typeof groupSchema>[]) {
    return {
      create: groups.map((g, gi) => ({
        name: g.name,
        kind: g.kind,
        required: g.kind === 'CHOOSE' ? g.required : false,
        maxSelect: g.kind === 'CHOOSE' ? 1 : g.maxSelect,
        sortOrder: gi,
        modifiers: {
          create: g.modifiers.map((m, mi) => ({ name: m.name, priceCents: g.kind === 'REMOVE' ? 0 : m.priceCents, sortOrder: mi })),
        },
      })),
    };
  }

  app.post('/products', admin, async (req, reply) => {
    const { groups, ingredients, ...body } = parse(productSchema, req.body);
    await assertCategory(req.user.tenantId, body.categoryId);
    const count = await prisma.product.count({ where: { categoryId: body.categoryId } });
    const p = await prisma.product.create({
      data: {
        ...body,
        sortOrder: body.sortOrder ?? count,
        tenantId: req.user.tenantId,
        groups: groupsCreate(groups ?? []),
        ingredients: await ingredientsCreate(req.user.tenantId, ingredients ?? []),
      },
      include: productInclude,
    });
    changed(req.user.tenantId);
    reply.status(201);
    return toProductDTO(p, true);
  });

  app.patch<{ Params: { id: string } }>('/products/:id', admin, async (req) => {
    const { groups, ingredients, ...body } = parse(productSchema.partial(), req.body);
    const tenantId = req.user.tenantId;
    const existing = await prisma.product.findFirst({ where: { id: req.params.id, tenantId } });
    if (!existing) throw notFound('Producto');
    if (body.categoryId) await assertCategory(tenantId, body.categoryId);
    const ingCreate = ingredients ? await ingredientsCreate(tenantId, ingredients) : null;
    const p = await prisma.$transaction(async (tx) => {
      if (groups) await tx.modifierGroup.deleteMany({ where: { productId: existing.id } });
      if (ingCreate) await tx.productIngredient.deleteMany({ where: { productId: existing.id } });
      return tx.product.update({
        where: { id: existing.id },
        data: {
          ...body,
          // si el encargado lo marca disponible a mano, deja de estar "agotado por inventario"
          ...(body.available !== undefined ? { autoDisabled: false } : {}),
          ...(groups ? { groups: groupsCreate(groups) } : {}),
          ...(ingCreate ? { ingredients: ingCreate } : {}),
        },
        include: productInclude,
      });
    });
    changed(tenantId);
    return toProductDTO(p, true);
  });

  /** Marcar agotado / disponible: lo puede hacer también cocina y caja. */
  app.patch<{ Params: { id: string } }>(
    '/products/:id/availability',
    { onRequest: [app.authenticate], preHandler: [requireRole('OWNER', 'MANAGER', 'KITCHEN', 'CASHIER')] },
    async (req) => {
      const { available } = parse(z.object({ available: z.boolean() }), req.body);
      const r = await prisma.product.updateMany({ where: { id: req.params.id, tenantId: req.user.tenantId }, data: { available, autoDisabled: false } });
      if (!r.count) throw notFound('Producto');
      changed(req.user.tenantId);
      return { id: req.params.id, available };
    },
  );

  app.delete<{ Params: { id: string } }>('/products/:id', admin, async (req, reply) => {
    const r = await prisma.product.deleteMany({ where: { id: req.params.id, tenantId: req.user.tenantId } });
    if (!r.count) throw notFound('Producto');
    changed(req.user.tenantId);
    reply.status(204);
  });
}
