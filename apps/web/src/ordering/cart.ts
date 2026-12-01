import { useEffect, useState } from 'react';
import type { NewOrderInput, ProductDTO } from '@mesaqr/shared';
import { storage } from '../lib/api';

export interface CartLine {
  key: string;
  productId: string;
  name: string;
  imageUrl: string | null;
  qty: number;
  modifierIds: string[];
  /** Ingredientes que el cliente quitó */
  removedIngredientIds: string[];
  /** Para mostrar: "Sin cebolla", "+ Extra queso" */
  modifierLabels: { text: string; kind: 'REMOVE' | 'ADD' | 'CHOOSE' }[];
  unitCents: number;
  note: string;
}

export function unitPrice(product: ProductDTO, modifierIds: string[]): number {
  const sel = new Set(modifierIds);
  let total = product.priceCents;
  for (const g of product.groups) {
    if (g.kind === 'REMOVE') continue;
    for (const m of g.modifiers) if (sel.has(m.id)) total += m.priceCents;
  }
  return total;
}

export function labelsFor(product: ProductDTO, modifierIds: string[], removedIngredientIds: string[] = []): CartLine['modifierLabels'] {
  const sel = new Set(modifierIds);
  const out: CartLine['modifierLabels'] = [];
  const removed = new Set(removedIngredientIds);
  for (const ing of product.ingredients ?? []) {
    if (removed.has(ing.id)) out.push({ kind: 'REMOVE', text: `Sin ${ing.name.toLowerCase()}` });
  }
  for (const g of product.groups) {
    for (const m of g.modifiers) {
      if (!sel.has(m.id)) continue;
      out.push({ kind: g.kind, text: g.kind === 'ADD' ? `+ ${m.name}` : m.name });
    }
  }
  return out;
}

/** Valida las reglas de cada grupo antes de agregar al carrito. Devuelve el error o null. */
export function validateSelection(product: ProductDTO, modifierIds: string[]): string | null {
  const sel = new Set(modifierIds);
  for (const g of product.groups) {
    const n = g.modifiers.filter((m) => sel.has(m.id)).length;
    if (g.required && n === 0) return `Elige una opción en "${g.name}"`;
    const max = g.kind === 'CHOOSE' ? 1 : g.maxSelect;
    if (max != null && n > max) return `En "${g.name}" puedes elegir máximo ${max}`;
  }
  return null;
}

const newKey = () => Math.random().toString(36).slice(2, 10);

export function makeLine(product: ProductDTO, qty: number, modifierIds: string[], removedIngredientIds: string[], note: string, key?: string): CartLine {
  return {
    key: key ?? newKey(),
    productId: product.id,
    name: product.name,
    imageUrl: product.imageUrl,
    qty,
    modifierIds,
    removedIngredientIds,
    modifierLabels: labelsFor(product, modifierIds, removedIngredientIds),
    unitCents: unitPrice(product, modifierIds),
    note: note.trim(),
  };
}

export const cartTotal = (lines: CartLine[]) => lines.reduce((s, l) => s + l.unitCents * l.qty, 0);
export const cartCount = (lines: CartLine[]) => lines.reduce((s, l) => s + l.qty, 0);

export function toOrderInput(lines: CartLine[], note: string): NewOrderInput {
  return {
    items: lines.map((l) => ({
      productId: l.productId, qty: l.qty, modifierIds: l.modifierIds,
      removedIngredientIds: l.removedIngredientIds ?? [], note: l.note || undefined,
    })),
    note: note.trim() || undefined,
  };
}

/** Carrito guardado en el teléfono (por mesa), para no perderlo si se cierra la página. */
export function useCart(storageKey: string | null) {
  const [lines, setLines] = useState<CartLine[]>(() => {
    if (!storageKey) return [];
    try { return JSON.parse(storage.get(storageKey) ?? '[]') as CartLine[]; } catch { return []; }
  });
  useEffect(() => {
    if (storageKey) storage.set(storageKey, JSON.stringify(lines));
  }, [lines, storageKey]);

  return {
    lines,
    upsert: (line: CartLine) => setLines((ls) => (ls.some((l) => l.key === line.key) ? ls.map((l) => (l.key === line.key ? line : l)) : [...ls, line])),
    setQty: (key: string, qty: number) => setLines((ls) => (qty <= 0 ? ls.filter((l) => l.key !== key) : ls.map((l) => (l.key === key ? { ...l, qty } : l)))),
    clear: () => setLines([]),
  };
}
