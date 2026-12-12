export type Role = 'OWNER' | 'MANAGER' | 'CASHIER' | 'WAITER' | 'KITCHEN' | 'DRIVER';
export type ModifierKind = 'REMOVE' | 'ADD' | 'CHOOSE';
export type OrderStatus = 'RECEIVED' | 'PREPARING' | 'READY' | 'ON_THE_WAY' | 'DELIVERED' | 'CANCELLED';
/** Mesa (QR o mesonero), para retirar en el local o delivery a domicilio. */
export type OrderType = 'MESA' | 'RETIRO' | 'DELIVERY';
/** Por dónde llegó un pedido para llevar. */
export type OrderChannel = 'ONLINE' | 'WHATSAPP' | 'LLAMADA' | 'MOSTRADOR';
export type OrderSource = 'CUSTOMER' | 'WAITER';
export type CallKind = 'WAITER' | 'BILL';

export const ROLES: Role[] = ['OWNER', 'MANAGER', 'CASHIER', 'WAITER', 'KITCHEN', 'DRIVER'];

export const ROLE_LABEL: Record<Role, string> = {
  OWNER: 'Propietario',
  MANAGER: 'Encargado',
  CASHIER: 'Cajero',
  WAITER: 'Mesonero',
  KITCHEN: 'Cocina',
  DRIVER: 'Repartidor',
};

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  RECEIVED: 'Recibido',
  PREPARING: 'En preparación',
  READY: 'Listo',
  ON_THE_WAY: 'En camino',
  DELIVERED: 'Entregado',
  CANCELLED: 'Cancelado',
};

/** Siguiente estado en el flujo normal de cocina. */
export const NEXT_STATUS: Partial<Record<OrderStatus, OrderStatus>> = {
  RECEIVED: 'PREPARING',
  PREPARING: 'READY',
  READY: 'DELIVERED',
};

export const ORDER_TYPE_LABEL: Record<OrderType, string> = { MESA: 'Mesa', RETIRO: 'Para retirar', DELIVERY: 'Delivery' };
export const CHANNEL_LABEL: Record<OrderChannel, string> = { ONLINE: 'Link de pedidos', WHATSAPP: 'WhatsApp', LLAMADA: 'Llamada', MOSTRADOR: 'Mostrador' };

/** Siguiente estado según el tipo de pedido (delivery pasa por "En camino"). */
export function nextStatus(status: OrderStatus, type: OrderType = 'MESA'): OrderStatus | undefined {
  if (type === 'DELIVERY' && status === 'READY') return 'ON_THE_WAY';
  if (status === 'ON_THE_WAY') return 'DELIVERED';
  return NEXT_STATUS[status];
}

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
export interface IngredientDTO {
  id: string; name: string; removable: boolean;
  /** Solo en el panel: insumo enlazado y cantidad por unidad vendida (milésimas) */
  inventoryItemId?: string | null; qtyMilli?: number;
}
export interface ProductDTO {
  id: string; categoryId: string; name: string; description: string | null; priceCents: number;
  imageUrl: string | null; station: string | null; available: boolean; autoDisabled?: boolean; tags: string[];
  ingredients: IngredientDTO[];
  groups: ModifierGroupDTO[];
}
export interface CategoryDTO { id: string; name: string; products: ProductDTO[] }

export interface TenantPublicDTO {
  id: string; name: string; slug: string; logoUrl: string | null; primaryColor: string | null;
  rateBsCents: number; rateUpdatedAt: string | null;
  /** cómo se ve el link del catálogo al compartirlo (vacío = nombre del local y texto por defecto) */
  shareTitle?: string | null; shareDescription?: string | null; shareImageUrl?: string | null; shareMessage?: string | null;
  /** diseño del catálogo (ver temaCatalogo) */
  catalogo?: import('./catalogo').CatalogoTema;
  /** restaurante de prueba del botón "Probar la demo" (se borra solo) */
  demo?: boolean;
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
  /** Si se canceló: el motivo */
  cancelReason?: string | null;
  /** MESA, RETIRO o DELIVERY */
  type: OrderType;
  /** Solo pedidos para llevar */
  externo?: {
    channel: OrderChannel | null; customerName: string | null; customerPhone: string | null;
    address: string | null; addressRef: string | null; zoneName: string | null; deliveryFeeCents: number;
    payNote: string | null; driverId: string | null; driverName: string | null;
    outAt: string | null; deliveredAt: string | null;
    /** lo que gana el repartidor por esta entrega, y si ya se le pagó */
    driverPayCents: number; driverPaid: boolean;
  };
}

/** Pedido para llevar con su cuenta (módulo Delivery y "Mis entregas"). */
export interface ExternoDTO {
  order: OrderDTO;
  /** token del enlace de seguimiento /pedido/:token */
  trackToken: string;
  paidCents: number;
  pendingCents: number;
  remainingCents: number;
}
export interface DeliveryZoneDTO { id: string; name: string; feeCents: number; driverPayCents: number; active: boolean; sortOrder: number }
export interface PedidosOnlineDTO {
  onlineEnabled: boolean; pickupEnabled: boolean; deliveryEnabled: boolean; whatsapp: string | null;
  zones: DeliveryZoneDTO[];
}
/** Lo que ve el cliente en el link de pedidos /p/:slug */
export interface MenuOnlineDTO {
  tenant: TenantPublicDTO;
  abierto: boolean;
  pickupEnabled: boolean; deliveryEnabled: boolean; whatsapp: string | null;
  zones: { id: string; name: string; feeCents: number }[];
  categories: CategoryDTO[];
}
/** Seguimiento público de un pedido para llevar. */
export interface SeguimientoDTO {
  tenant: TenantPublicDTO;
  whatsapp: string | null;
  tableId: string;
  orders: OrderDTO[];
  bill: BillDTO;
}
export interface ServiceCallDTO {
  id: string; kind: CallKind; message: string | null; status: 'PENDING' | 'ATTENDED';
  tableId: string; tableName: string; tableZone: string | null; createdAt: string;
}
export interface TableDTO {
  id: string; name: string; zone: string | null; qrToken: string; active: boolean; sortOrder: number;
  session: { id: string; status: 'OPEN' | 'BILL_REQUESTED'; openedAt: string; totalCents: number } | null;
}
export interface UserDTO {
  id: string; name: string; email: string | null; role: Role; active: boolean;
  /** usuario para entrar con PIN en el link del equipo */
  username?: string | null; pinSet?: boolean;
  /** bloqueado por intentos fallidos con el PIN (el dueño le pone uno nuevo) */
  pinLocked?: boolean; /** administrador de KiosFood (ve todos los negocios) */ platformAdmin?: boolean }

/** Módulo de la plataforma: planes y negocios registrados. */
export interface PlanDTO { id: string; name: string; priceCents: number; description: string | null; maxTables: number | null; active: boolean; sortOrder: number; tenants: number }
export type EstadoNegocio = 'PRUEBA' | 'AL_DIA' | 'VENCIDO' | 'SUSPENDIDO';
export interface NegocioDTO {
  id: string; name: string; slug: string; createdAt: string;
  owner: { name: string; email: string | null } | null;
  plan: { id: string; name: string; priceCents: number } | null;
  estado: EstadoNegocio;
  paidUntil: string | null; trialEndsAt: string; suspended: boolean; adminNote: string | null;
  tables: number; users: number; orders30d: number; sales30dCents: number; lastOrderAt: string | null;
}
export interface PlanPaymentDTO { id: string; amountCents: number; months: number; paidUntil: string; note: string | null; planName: string | null; createdAt: string }
export interface AuthResponse { token: string; user: UserDTO; tenant: TenantPublicDTO }

/** Lo que el cliente (o el mesonero) envía al hacer un pedido. */
export interface NewOrderItemInput { productId: string; qty: number; modifierIds: string[]; removedIngredientIds?: string[]; note?: string }
export interface NewOrderInput { items: NewOrderItemInput[]; note?: string }

/** Eventos en tiempo real (Socket.IO). */
export const EVENTS = {
  orderNew: 'order:new',
  orderUpdated: 'order:updated',
  callNew: 'call:new',
  callUpdated: 'call:updated',
  tableUpdated: 'table:updated',
  menuUpdated: 'menu:updated',
  paymentNew: 'payment:new',
  paymentUpdated: 'payment:updated',
  inventoryUpdated: 'inventory:updated',
} as const;

// ---------------- Pagos ----------------
export type PaymentMethodKind = 'PAGO_MOVIL' | 'TRANSFERENCIA' | 'ZELLE' | 'BINANCE' | 'EFECTIVO_USD' | 'EFECTIVO_BS' | 'PUNTO';
export type Currency = 'USD' | 'VES';
export type PaymentStatus = 'REPORTED' | 'VERIFIED' | 'REJECTED';

export interface PaymentMethodInfo {
  label: string;
  short: string;
  currency: Currency;
  /** Se cobra IGTF por ser pago en divisas */
  igtf: boolean;
  /** El cliente paga por su cuenta y reporta una referencia */
  remote: boolean;
  /** Campos de datos que el negocio configura */
  fields: { key: string; label: string; placeholder?: string }[];
  color: string;
}

export const PAYMENT_METHODS: Record<PaymentMethodKind, PaymentMethodInfo> = {
  PAGO_MOVIL: {
    label: 'Pago móvil', short: 'PM', currency: 'VES', igtf: false, remote: true, color: '#FF6B2C',
    fields: [{ key: 'bank', label: 'Banco', placeholder: '0102 Banco de Venezuela' }, { key: 'phone', label: 'Teléfono', placeholder: '0414-555-1234' }, { key: 'idDoc', label: 'Cédula o RIF', placeholder: 'J-41234567-8' }],
  },
  TRANSFERENCIA: {
    label: 'Transferencia', short: 'TR', currency: 'VES', igtf: false, remote: true, color: '#2F80ED',
    fields: [{ key: 'bank', label: 'Banco', placeholder: '0134 Banesco' }, { key: 'account', label: 'Número de cuenta', placeholder: '0134 0000 00 0000000000' }, { key: 'holder', label: 'Titular', placeholder: 'Inversiones El Chamo C.A.' }, { key: 'idDoc', label: 'Cédula o RIF', placeholder: 'J-41234567-8' }],
  },
  ZELLE: {
    label: 'Zelle', short: 'Z', currency: 'USD', igtf: true, remote: true, color: '#7C5CFF',
    fields: [{ key: 'email', label: 'Correo Zelle', placeholder: 'pagos@elchamo.com' }, { key: 'holder', label: 'Titular', placeholder: 'José Rodríguez' }],
  },
  BINANCE: {
    label: 'Binance Pay', short: 'BN', currency: 'USD', igtf: true, remote: true, color: '#F0B90B',
    fields: [{ key: 'payId', label: 'Binance Pay ID', placeholder: '123456789' }, { key: 'email', label: 'Correo o usuario', placeholder: 'elchamo@correo.com' }],
  },
  EFECTIVO_USD: { label: 'Efectivo en dólares', short: '$', currency: 'USD', igtf: true, remote: false, color: '#12B886', fields: [] },
  EFECTIVO_BS: { label: 'Efectivo en bolívares', short: 'Bs', currency: 'VES', igtf: false, remote: false, color: '#8D6E63', fields: [] },
  PUNTO: { label: 'Punto de venta', short: 'PV', currency: 'VES', igtf: false, remote: false, color: '#E64980', fields: [] },
};

export const PAYMENT_KINDS = Object.keys(PAYMENT_METHODS) as PaymentMethodKind[];

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  REPORTED: 'Por verificar',
  VERIFIED: 'Verificado',
  REJECTED: 'Rechazado',
};

export interface PaymentMethodDTO { kind: PaymentMethodKind; enabled: boolean; details: Record<string, string> }

export interface PaymentDTO {
  id: string; kind: PaymentMethodKind; currency: Currency; amountCents: number; igtfCents: number;
  appliedUsdCents: number; rateBsCents: number; reference: string | null; payerBank: string | null;
  payerPhone: string | null; payerIdDoc: string | null; payerName: string | null;
  receivedCents: number | null; changeCents: number | null; status: PaymentStatus; source: OrderSource;
  rejectReason: string | null; tableId: string; tableName: string; sessionId: string; createdAt: string; verifiedAt: string | null;
  /** el cliente adjuntó el capture del pago (se ve en /payments/:id/comprobante) */
  comprobante?: boolean;
}

export interface BillDTO {
  sessionId: string | null;
  status: 'OPEN' | 'BILL_REQUESTED' | 'CLOSED' | null;
  totalCents: number;
  paidCents: number;
  pendingCents: number;
  remainingCents: number;
  rateBsCents: number;
  igtfBps: number;
  methods: PaymentMethodDTO[];
  payments: PaymentDTO[];
  /** descuento aplicado a la cuenta (premio de la tarjeta de sellos); totalCents ya lo resta */
  discountCents?: number;
  discountNote?: string | null;
  /** tarjeta de sellos del cliente de esta cuenta (si el local la usa y dieron un teléfono) */
  fidelidad?: TarjetaDTO | null;
  /** el local usa tarjeta de sellos */
  fidelidadActiva?: boolean;
}

/** IGTF sobre un monto (en la misma moneda). */
export const igtfOf = (amountCents: number, bps: number) => Math.round((amountCents * bps) / 10000);

// ---------------- Inventario ----------------
export type Unit = 'UNIT' | 'KG' | 'L';
export type StockMovementType = 'PURCHASE' | 'SALE' | 'RETURN' | 'WASTE' | 'ADJUST';

export const UNIT_LABEL: Record<Unit, string> = { UNIT: 'und', KG: 'kg', L: 'L' };
/** Unidad pequeña para recetas: gramos, mililitros, unidades */
export const SUBUNIT_LABEL: Record<Unit, string> = { UNIT: 'und', KG: 'g', L: 'ml' };
export const UNIT_NAME: Record<Unit, string> = { UNIT: 'Unidades', KG: 'Kilos', L: 'Litros' };

export const MOVEMENT_LABEL: Record<StockMovementType, string> = {
  PURCHASE: 'Compra', SALE: 'Venta', RETURN: 'Devolución', WASTE: 'Merma', ADJUST: 'Ajuste',
};

export interface InventoryItemDTO {
  id: string; name: string; unit: Unit; category: string | null; stockMilli: number; minStockMilli: number;
  /** Solo lo ve el propietario (null para los demás) */
  costCents: number | null; active: boolean; usedIn: number;
}
export interface StockMovementDTO {
  id: string; itemId: string; itemName: string; unit: Unit; type: StockMovementType; qtyMilli: number;
  costCents: number | null; note: string | null; createdAt: string;
}

/** Quién puede cancelar un pedido (siempre con motivo). */
export const CANCEL_ROLES: Role[] = ['OWNER', 'MANAGER', 'CASHIER'];

/** Pago a repartidores: lo que se le debe a cada uno y las liquidaciones hechas. */
export interface EntregaPorPagarDTO {
  orderId: string; number: number; customerName: string | null; zoneName: string | null;
  deliveredAt: string | null; driverPayCents: number;
}
export interface RepartidorCuentaDTO {
  driverId: string; driverName: string; active: boolean;
  entregas: EntregaPorPagarDTO[]; totalCents: number;
}
export interface LiquidacionDTO {
  id: string; driverId: string | null; driverName: string; entregas: number;
  ganadoCents: number; ajusteCents: number; totalCents: number; note: string | null;
  desdeCaja: boolean; byName: string; createdAt: string;
}
export interface PagoRepartidoresDTO { porPagar: RepartidorCuentaDTO[]; liquidaciones: LiquidacionDTO[] }

/** Tarjeta de sellos */
export interface FidelidadConfigDTO {
  loyaltyEnabled: boolean; loyaltyStamps: number; loyaltyMinCents: number;
  loyaltyRewardCents: number; loyaltyRewardText: string | null; googleReviewUrl: string | null;
}
export interface TarjetaDTO {
  /** teléfono con solo los últimos dígitos visibles */
  phone: string; name: string | null; stamps: number; needed: number;
  /** completó la tarjeta y puede usar su premio */
  premioListo: boolean; rewardCents: number; rewardText: string | null;
  /** el premio ya se aplicó en esta cuenta */
  aplicado: boolean;
}
/** Lo que ve el cliente en la mesa o en el seguimiento de su pedido */
export interface FidelidadPublicaDTO {
  enabled: boolean; needed: number; minCents: number; rewardCents: number; rewardText: string | null;
  googleReviewUrl: string | null;
  tarjeta: TarjetaDTO | null;
  /** la cuenta de ahora ya tiene un teléfono asociado */
  conTelefono: boolean;
}
export interface ResenaDTO { id: string; tableName: string; rating: number; comment: string | null; createdAt: string }
export interface ResenasResumenDTO {
  promedio: number | null; total: number; porEstrellas: number[]; ultimas: ResenaDTO[];
  /** premios de la tarjeta de sellos usados en el período */
  premios: { count: number; descuentoCents: number }; clientesConTarjeta: number;
}

/** WhatsApp automático (API oficial): configuración del local. El token nunca vuelve al navegador. */
export type EventoWhatsapp = 'RECIBIDO' | 'LISTO' | 'EN_CAMINO' | 'ENTREGADO';
export interface WhatsappEnvioDTO { evento: string; to: string; via: string; ok: boolean; error: string | null; createdAt: string }
export interface WhatsappConfigDTO {
  enabled: boolean; phoneNumberId: string | null; tokenGuardado: boolean;
  template: string | null; templateLang: string; eventos: EventoWhatsapp[];
  ultimos: WhatsappEnvioDTO[]; enviados30d: number; fallidos30d: number;
}

// ---------------------------------------------------------------- Historial de pedidos
/** Cómo va el cobro de un pedido (es el de su cuenta: en una mesa, la cuenta incluye todos sus pedidos). */
export type CobroPedido = 'PAGADO' | 'PARCIAL' | 'POR_COBRAR' | 'CANCELADO';
export const COBRO_PEDIDO_LABEL: Record<CobroPedido, string> = {
  PAGADO: 'Pagado', PARCIAL: 'Pagado en parte', POR_COBRAR: 'Por cobrar', CANCELADO: 'Cancelado',
};

/** Un renglón de la lista del historial. */
export interface HistorialItemDTO {
  id: string; number: number; createdAt: string; type: OrderType; status: OrderStatus;
  source: OrderSource; channel: OrderChannel | null;
  /** mesa (pedidos en el local) o cliente (para llevar) */
  tableName: string | null; customerName: string | null; customerPhone: string | null; zoneName: string | null;
  /** "2× Hamburguesa, 1× Papelón" */
  resumen: string; unidades: number;
  totalCents: number; rateBsCents: number;
  cobro: CobroPedido;
  /** formas de pago usadas en su cuenta (verificadas) */
  metodos: PaymentMethodKind[];
  createdByName: string | null; driverName: string | null;
}

export interface HistorialDTO {
  desde: string; hasta: string;
  /** totales de TODO lo filtrado (no solo de esta página) */
  resumen: { pedidos: number; totalUsdCents: number; mesa: number; retiro: number; delivery: number; cancelados: number };
  pedidos: HistorialItemDTO[];
  hayMas: boolean;
}

/** Un momento en la vida del pedido (recibido, salió, entregado, pagos…). */
export interface HitoPedidoDTO { at: string; texto: string; tipo: 'pedido' | 'cocina' | 'entrega' | 'pago' | 'cancelado' }

/** Detalle completo: el pedido, su cuenta (con los pagos) y lo que pasó, para ver o imprimir el recibo. */
export interface DetallePedidoDTO {
  order: OrderDTO;
  local: { name: string; logoUrl: string | null; direccion: string | null; instagram: string | null };
  cobro: CobroPedido;
  cuenta: {
    /** pedidos de la misma cuenta (en una mesa pueden ser varios) */
    pedidos: { id: string; number: number; totalCents: number; status: OrderStatus; createdAt: string }[];
    subtotalCents: number; discountCents: number; discountNote: string | null; totalCents: number;
    paidCents: number; pendingCents: number; remainingCents: number;
    payments: (PaymentDTO & { verifiedByName: string | null; createdByName: string | null })[];
    abiertaAt: string | null; cerradaAt: string | null;
  } | null;
  cancelledByName: string | null;
  hitos: HitoPedidoDTO[];
}
