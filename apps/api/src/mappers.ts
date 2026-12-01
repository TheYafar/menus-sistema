import type { Prisma } from '@prisma/client';
import type { CategoryDTO, OrderDTO, ProductDTO, ServiceCallDTO, TenantPublicDTO } from '@mesaqr/shared';

export const productInclude = {
  groups: { orderBy: { sortOrder: 'asc' }, include: { modifiers: { orderBy: { sortOrder: 'asc' } } } },
} satisfies Prisma.ProductInclude;

type ProductRow = Prisma.ProductGetPayload<{ include: typeof productInclude }>;

export function toProductDTO(p: ProductRow): ProductDTO {
  return {
    id: p.id,
    categoryId: p.categoryId,
    name: p.name,
    description: p.description,
    priceCents: p.priceCents,
    imageUrl: p.imageUrl,
    station: p.station,
    available: p.available,
    tags: p.tags,
    groups: p.groups.map((g) => ({
      id: g.id,
      name: g.name,
      kind: g.kind,
      required: g.required,
      maxSelect: g.maxSelect,
      modifiers: g.modifiers.map((m) => ({ id: m.id, name: m.name, priceCents: m.priceCents })),
    })),
  };
}

export function toCategoryDTO(c: { id: string; name: string; products: ProductRow[] }): CategoryDTO {
  return { id: c.id, name: c.name, products: c.products.map(toProductDTO) };
}

export function toTenantDTO(t: { id: string; name: string; slug: string; logoUrl: string | null; primaryColor: string | null; rateBsCents: number; rateUpdatedAt: Date | null }): TenantPublicDTO {
  return {
    id: t.id,
    name: t.name,
    slug: t.slug,
    logoUrl: t.logoUrl,
    primaryColor: t.primaryColor,
    rateBsCents: t.rateBsCents,
    rateUpdatedAt: t.rateUpdatedAt?.toISOString() ?? null,
  };
}

export const orderInclude = {
  items: { include: { modifiers: true } },
  table: { select: { name: true } },
  createdBy: { select: { name: true } },
} satisfies Prisma.OrderInclude;

type OrderRow = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;

export function toOrderDTO(o: OrderRow): OrderDTO {
  return {
    id: o.id,
    number: o.number,
    status: o.status,
    source: o.source,
    note: o.note,
    tableId: o.tableId,
    tableName: o.table?.name ?? null,
    sessionId: o.sessionId,
    totalCents: o.totalCents,
    rateBsCents: o.rateBsCents,
    createdAt: o.createdAt.toISOString(),
    updatedAt: o.updatedAt.toISOString(),
    createdByName: o.createdBy?.name ?? null,
    items: o.items.map((i) => ({
      id: i.id,
      productId: i.productId,
      name: i.name,
      qty: i.qty,
      unitPriceCents: i.unitPriceCents,
      totalCents: i.totalCents,
      note: i.note,
      station: i.station,
      modifiers: i.modifiers.map((m) => ({ name: m.name, kind: m.kind, priceCents: m.priceCents, groupName: m.groupName })),
    })),
  };
}

export function toCallDTO(c: { id: string; kind: 'WAITER' | 'BILL'; message: string | null; status: 'PENDING' | 'ATTENDED'; tableId: string; createdAt: Date; table: { name: string } }): ServiceCallDTO {
  return {
    id: c.id,
    kind: c.kind,
    message: c.message,
    status: c.status,
    tableId: c.tableId,
    tableName: c.table.name,
    createdAt: c.createdAt.toISOString(),
  };
}
