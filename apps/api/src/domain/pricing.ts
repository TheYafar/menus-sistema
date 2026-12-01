import type { ModifierKind, NewOrderItemInput } from '@mesaqr/shared';

/** Producto tal como lo necesita el cálculo (cargado desde la BD). */
export interface PricingProduct {
  id: string;
  name: string;
  priceCents: number;
  available: boolean;
  station: string | null;
  ingredients?: { id: string; name: string; removable: boolean }[];
  groups: {
    id: string;
    name: string;
    kind: ModifierKind;
    required: boolean;
    maxSelect: number | null;
    modifiers: { id: string; name: string; priceCents: number }[];
  }[];
}

export interface PricedModifier {
  modifierId: string | null;
  /** Si es un ingrediente quitado */
  ingredientId?: string;
  groupName: string;
  name: string;
  kind: ModifierKind;
  priceCents: number;
}

export interface PricedItem {
  productId: string;
  name: string;
  qty: number;
  unitPriceCents: number;
  totalCents: number;
  note: string | null;
  station: string | null;
  modifiers: PricedModifier[];
}

export class OrderValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OrderValidationError';
  }
}

export const MAX_QTY = 50;
export const MAX_ITEMS = 60;
export const MAX_NOTE = 280;

function cleanNote(note: string | undefined | null): string | null {
  if (!note) return null;
  const t = note.trim().slice(0, MAX_NOTE);
  return t.length ? t : null;
}

/**
 * Valida un renglón del pedido y calcula su precio en el servidor.
 * El precio NUNCA viene del cliente: se recalcula con los datos de la BD.
 */
export function priceItem(input: NewOrderItemInput, product: PricingProduct | undefined): PricedItem {
  if (!product) throw new OrderValidationError('Uno de los productos ya no existe en el menú.');
  if (!product.available) throw new OrderValidationError(`"${product.name}" está agotado.`);
  if (!Number.isInteger(input.qty) || input.qty < 1 || input.qty > MAX_QTY) {
    throw new OrderValidationError(`Cantidad inválida para "${product.name}".`);
  }

  const selected = new Set(input.modifierIds ?? []);
  const modifiers: PricedModifier[] = [];
  const known = new Set<string>();

  for (const g of product.groups) {
    const chosen = g.modifiers.filter((m) => selected.has(m.id));
    g.modifiers.forEach((m) => known.add(m.id));

    const max = g.kind === 'CHOOSE' ? 1 : g.maxSelect;
    if (max != null && chosen.length > max) {
      throw new OrderValidationError(`En "${g.name}" puedes elegir máximo ${max}.`);
    }
    if (g.required && chosen.length === 0) {
      throw new OrderValidationError(`Falta elegir "${g.name}" en "${product.name}".`);
    }
    for (const m of chosen) {
      modifiers.push({
        modifierId: m.id,
        groupName: g.name,
        name: m.name,
        kind: g.kind,
        // quitar ingredientes nunca cambia el precio
        priceCents: g.kind === 'REMOVE' ? 0 : m.priceCents,
      });
    }
  }

  for (const id of selected) {
    if (!known.has(id)) throw new OrderValidationError(`Opción inválida en "${product.name}".`);
  }

  // ingredientes que el cliente pidió quitar ("Sin cebolla"): no cambian el precio
  const removed = new Set(input.removedIngredientIds ?? []);
  const removedList: PricedModifier[] = [];
  for (const id of removed) {
    const ing = product.ingredients?.find((i) => i.id === id);
    if (!ing) throw new OrderValidationError(`Ingrediente inválido en "${product.name}".`);
    if (!ing.removable) throw new OrderValidationError(`"${ing.name}" no se puede quitar de "${product.name}".`);
  }
  for (const ing of product.ingredients ?? []) {
    if (removed.has(ing.id)) {
      removedList.push({ modifierId: null, ingredientId: ing.id, groupName: 'Ingredientes', name: `Sin ${ing.name.toLowerCase()}`, kind: 'REMOVE', priceCents: 0 });
    }
  }
  modifiers.unshift(...removedList);

  const unitPriceCents = product.priceCents + modifiers.reduce((s, m) => s + m.priceCents, 0);
  return {
    productId: product.id,
    name: product.name,
    qty: input.qty,
    unitPriceCents,
    totalCents: unitPriceCents * input.qty,
    note: cleanNote(input.note),
    station: product.station,
    modifiers,
  };
}

export function priceOrder(items: NewOrderItemInput[], products: Map<string, PricingProduct>) {
  if (!items.length) throw new OrderValidationError('El pedido está vacío.');
  if (items.length > MAX_ITEMS) throw new OrderValidationError('El pedido tiene demasiados renglones.');
  const priced = items.map((it) => priceItem(it, products.get(it.productId)));
  return { items: priced, totalCents: priced.reduce((s, i) => s + i.totalCents, 0) };
}

export { cleanNote };
