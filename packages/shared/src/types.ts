export type Role = 'OWNER' | 'MANAGER' | 'CASHIER' | 'WAITER' | 'KITCHEN';
export type ModifierKind = 'REMOVE' | 'ADD' | 'CHOOSE';
export type OrderStatus = 'RECEIVED' | 'PREPARING' | 'READY' | 'DELIVERED' | 'CANCELLED';
export type OrderSource = 'CUSTOMER' | 'WAITER';
export type CallKind = 'WAITER' | 'BILL';

export const ROLES: Role[] = ['OWNER', 'MANAGER', 'CASHIER', 'WAITER', 'KITCHEN'];

export const ROLE_LABEL: Record<Role, string> = {
  OWNER: 'Dueño',
  MANAGER: 'Gerente',
  CASHIER: 'Cajero',
  WAITER: 'Mesonero',
  KITCHEN: 'Cocina',
};

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  RECEIVED: 'Recibido',
  PREPARING: 'En preparación',
  READY: 'Listo',
  DELIVERED: 'Entregado',
  CANCELLED: 'Cancelado',
};

/** Siguiente estado en el flujo normal de cocina. */
export const NEXT_STATUS: Partial<Record<OrderStatus, OrderStatus>> = {
  RECEIVED: 'PREPARING',
  PREPARING: 'READY',
  READY: 'DELIVERED',
};

export const MODIFIER_KIND_LABEL: Record<ModifierKind, string> = {
  REMOVE: 'Quitar ingredientes',
  ADD: 'Agregar extras',
  CHOOSE: 'Elegir una opción',
};

export interface ModifierDTO { id: string; name: string; priceCents: number }
export interface ModifierGroupDTO {
  id: string; name: string; kind: ModifierKind; required: boolean; maxSelect: number | null;
  modifiers: ModifierDTO[];
}
export interface ProductDTO {
  id: string; categoryId: string; name: string; description: string | null; priceCents: number;
  imageUrl: string | null; station: string | null; available: boolean; tags: string[];
  groups: ModifierGroupDTO[];
}
export interface CategoryDTO { id: string; name: string; products: ProductDTO[] }

export interface TenantPublicDTO {
  id: string; name: string; slug: string; logoUrl: string | null; primaryColor: string | null;
  rateBsCents: number; rateUpdatedAt: string | null;
}

export interface PublicMenuDTO {
  tenant: TenantPublicDTO;
  table: { id: string; name: string; zone: string | null };
  categories: CategoryDTO[];
}

export interface OrderItemModifierDTO { name: string; kind: ModifierKind; priceCents: number; groupName: string }
export interface OrderItemDTO {
  id: string; productId: string; name: string; qty: number; unitPriceCents: number; totalCents: number;
  note: string | null; station: string | null; modifiers: OrderItemModifierDTO[];
}
export interface OrderDTO {
  id: string; number: number; status: OrderStatus; source: OrderSource; note: string | null;
  tableId: string | null; tableName: string | null; sessionId: string | null;
  totalCents: number; rateBsCents: number; createdAt: string; updatedAt: string;
  createdByName: string | null; items: OrderItemDTO[];
}
export interface ServiceCallDTO {
  id: string; kind: CallKind; message: string | null; status: 'PENDING' | 'ATTENDED';
  tableId: string; tableName: string; createdAt: string;
}
export interface TableDTO {
  id: string; name: string; zone: string | null; qrToken: string; active: boolean; sortOrder: number;
  session: { id: string; status: 'OPEN' | 'BILL_REQUESTED'; openedAt: string; totalCents: number } | null;
}
export interface UserDTO { id: string; name: string; email: string; role: Role; active: boolean }
export interface AuthResponse { token: string; user: UserDTO; tenant: TenantPublicDTO }

/** Lo que el cliente (o el mesonero) envía al hacer un pedido. */
export interface NewOrderItemInput { productId: string; qty: number; modifierIds: string[]; note?: string }
export interface NewOrderInput { items: NewOrderItemInput[]; note?: string }

/** Eventos en tiempo real (Socket.IO). */
export const EVENTS = {
  orderNew: 'order:new',
  orderUpdated: 'order:updated',
  callNew: 'call:new',
  callUpdated: 'call:updated',
  tableUpdated: 'table:updated',
  menuUpdated: 'menu:updated',
} as const;
