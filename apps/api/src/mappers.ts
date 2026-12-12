import type { Prisma } from '@prisma/client';
import type { CategoryDTO, OrderChannel, OrderDTO, ProductDTO, ServiceCallDTO, TenantPublicDTO, UserDTO } from '@mesaqr/shared';
import { temaCatalogo } from '@mesaqr/shared';

export const productInclude = {
  ingredients: { orderBy: { sortOrder: 'asc' } },
  groups: { orderBy: { sortOrder: 'asc' }, include: { modifiers: { orderBy: { sortOrder: 'asc' } } } },
} satisfies Prisma.ProductInclude;

type ProductRow = Prisma.ProductGetPayload<{ include: typeof productInclude }>;

/** `internal` = incluir datos de inventario (solo para el panel). */
export function toProductDTO(p: ProductRow, internal = false): ProductDTO {
  return {
    id: p.id,
    categoryId: p.categoryId,
    name: p.name,
    description: p.description,
    priceCents: p.priceCents,
    imageUrl: p.imageUrl,
    station: p.station,
    available: p.available,
    ...(internal ? { autoDisabled: p.autoDisabled } : {}),
    tags: p.tags,
    ingredients: p.ingredients.map((i) => ({
      id: i.id,
      name: i.name,
      removable: i.removable,
      ...(internal ? { inventoryItemId: i.inventoryItemId, qtyMilli: i.qtyMilli } : {}),
    })),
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

export function toCategoryDTO(c: { id: string; name: string; products: ProductRow[] }, internal = false): CategoryDTO {
  return { id: c.id, name: c.name, products: c.products.map((p) => toProductDTO(p, internal)) };
}

export function toTenantDTO(t: {
  id: string; name: string; slug: string; logoUrl: string | null; primaryColor: string | null; rateBsCents: number; rateUpdatedAt: Date | null; demoExpiresAt?: Date | null;
  shareTitle?: string | null; shareDescription?: string | null; shareImageUrl?: string | null; shareMessage?: string | null;
  catalogo?: unknown;
}): TenantPublicDTO {
  return {
    id: t.id,
    name: t.name,
    slug: t.slug,
    logoUrl: t.logoUrl,
    primaryColor: t.primaryColor,
    rateBsCents: t.rateBsCents,
    rateUpdatedAt: t.rateUpdatedAt?.toISOString() ?? null,
    shareTitle: t.shareTitle ?? null,
    shareDescription: t.shareDescription ?? null,
    shareImageUrl: t.shareImageUrl ?? null,
    shareMessage: t.shareMessage ?? null,
    catalogo: temaCatalogo(t.catalogo),
    ...(t.demoExpiresAt ? { demo: true } : {}),
  };
}

export const orderInclude = {
  items: { include: { modifiers: true } },
  table: { select: { name: true } },
  createdBy: { select: { name: true } },
  driver: { select: { name: true } },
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
    cancelReason: o.cancelReason,
    type: o.type,
    ...(o.type !== 'MESA'
      ? {
          externo: {
            channel: (o.channel as OrderChannel | null) ?? null,
            customerName: o.customerName,
            customerPhone: o.customerPhone,
            address: o.address,
            addressRef: o.addressRef,
            zoneName: o.zoneName,
            deliveryFeeCents: o.deliveryFeeCents,
            payNote: o.payNote,
            driverId: o.driverId,
            driverName: o.driver?.name ?? null,
            outAt: o.outAt?.toISOString() ?? null,
            deliveredAt: o.deliveredAt?.toISOString() ?? null,
            driverPayCents: o.driverPayCents,
            driverPaid: !!o.payoutId,
          },
        }
      : {}),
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

export function toCallDTO(c: { id: string; kind: 'WAITER' | 'BILL'; message: string | null; status: 'PENDING' | 'ATTENDED'; tableId: string; createdAt: Date; table: { name: string; zone?: string | null } }): ServiceCallDTO {
  return {
    id: c.id,
    kind: c.kind,
    message: c.message,
    status: c.status,
    tableId: c.tableId,
    tableName: c.table.name,
    tableZone: c.table.zone ?? null,
    createdAt: c.createdAt.toISOString(),
  };
}

/** Usuario para el navegador (sin contraseña ni PIN). */
export function toUserDTO(u: { id: string; name: string; email: string | null; role: UserDTO['role']; active: boolean; username?: string | null; pinHash?: string | null; pinFails?: number }, platformAdmin = false): UserDTO {
  return {
    id: u.id, name: u.name, email: u.email, role: u.role, active: u.active,
    username: u.username ?? null, pinSet: !!u.pinHash, pinLocked: (u.pinFails ?? 0) >= PIN_BLOQUEO_TOTAL,
    platformAdmin,
  };
}

/** A los 5 fallos seguidos el PIN se bloquea 15 minutos; a los 10, hasta que el dueño ponga uno nuevo. */
export const PIN_BLOQUEO_CORTO = 5;
export const PIN_BLOQUEO_TOTAL = 10;
