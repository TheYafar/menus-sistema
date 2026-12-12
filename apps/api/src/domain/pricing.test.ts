import { describe, it, expect } from 'vitest';
import { priceItem, priceOrder, OrderValidationError, type PricingProduct } from './pricing';

const perro: PricingProduct = {
  id: 'p1',
  name: 'Perro Especial',
  priceCents: 350,
  available: true,
  station: 'Plancha',
  groups: [
    {
      id: 'g-rem', name: 'Quitar', kind: 'REMOVE', required: false, maxSelect: null,
      modifiers: [{ id: 'm-ceb', name: 'Sin cebolla', priceCents: 0 }, { id: 'm-rep', name: 'Sin repollo', priceCents: 0 }],
    },
    {
      id: 'g-add', name: 'Extras', kind: 'ADD', required: false, maxSelect: 2,
      modifiers: [
        { id: 'm-que', name: 'Extra queso', priceCents: 50 },
        { id: 'm-toc', name: 'Extra tocineta', priceCents: 100 },
        { id: 'm-hue', name: 'Huevo', priceCents: 75 },
      ],
    },
    {
      id: 'g-pan', name: 'Pan', kind: 'CHOOSE', required: true, maxSelect: null,
      modifiers: [{ id: 'm-pn', name: 'Pan normal', priceCents: 0 }, { id: 'm-pi', name: 'Pan integral', priceCents: 25 }],
    },
  ],
};

describe('priceItem', () => {
  it('suma extras y opción elegida; quitar no cuesta', () => {
    const r = priceItem({ productId: 'p1', qty: 2, modifierIds: ['m-ceb', 'm-que', 'm-toc', 'm-pi'], note: '  bien tostado ' }, perro);
    expect(r.unitPriceCents).toBe(350 + 50 + 100 + 25);
    expect(r.totalCents).toBe(525 * 2);
    expect(r.note).toBe('bien tostado');
    expect(r.modifiers.map((m) => m.name)).toEqual(['Sin cebolla', 'Extra queso', 'Extra tocineta', 'Pan integral']);
    expect(r.station).toBe('Plancha');
  });

  it('exige las opciones obligatorias', () => {
    expect(() => priceItem({ productId: 'p1', qty: 1, modifierIds: [] }, perro)).toThrow(/Falta elegir "Pan"/);
  });

  it('respeta el máximo de extras y una sola opción en CHOOSE', () => {
    expect(() => priceItem({ productId: 'p1', qty: 1, modifierIds: ['m-pn', 'm-que', 'm-toc', 'm-hue'] }, perro)).toThrow(/máximo 2/);
    expect(() => priceItem({ productId: 'p1', qty: 1, modifierIds: ['m-pn', 'm-pi'] }, perro)).toThrow(/máximo 1/);
  });

  it('rechaza opciones de otro producto, cantidades raras y agotados', () => {
    expect(() => priceItem({ productId: 'p1', qty: 1, modifierIds: ['m-pn', 'otro'] }, perro)).toThrow(OrderValidationError);
    expect(() => priceItem({ productId: 'p1', qty: 0, modifierIds: ['m-pn'] }, perro)).toThrow(/Cantidad/);
    expect(() => priceItem({ productId: 'p1', qty: 1.5, modifierIds: ['m-pn'] }, perro)).toThrow(/Cantidad/);
    expect(() => priceItem({ productId: 'p1', qty: 1, modifierIds: ['m-pn'] }, { ...perro, available: false })).toThrow(/agotado/);
    expect(() => priceItem({ productId: 'x', qty: 1, modifierIds: [] }, undefined)).toThrow(/ya no existe/);
  });

  it('ignora el precio de un modificador REMOVE aunque tenga precio cargado', () => {
    const raro: PricingProduct = { ...perro, groups: [{ ...perro.groups[0], modifiers: [{ id: 'm-x', name: 'Sin queso', priceCents: 999 }] }] };
    expect(priceItem({ productId: 'p1', qty: 1, modifierIds: ['m-x'] }, raro).unitPriceCents).toBe(350);
  });
});

describe('ingredientes', () => {
  const conIngredientes: PricingProduct = {
    ...perro,
    groups: [perro.groups[2]],
    ingredients: [
      { id: 'i-pan', name: 'Pan', removable: false },
      { id: 'i-ceb', name: 'Cebolla', removable: true },
      { id: 'i-rep', name: 'Repollo', removable: true },
    ],
  };
  it('quitar ingredientes no cambia el precio y llega a cocina como "Sin ..."', () => {
    const r = priceItem({ productId: 'p1', qty: 1, modifierIds: ['m-pn'], removedIngredientIds: ['i-ceb', 'i-rep'] }, conIngredientes);
    expect(r.unitPriceCents).toBe(350);
    expect(r.modifiers.slice(0, 2).map((m) => m.name)).toEqual(['Sin cebolla', 'Sin repollo']);
    expect(r.modifiers[0].ingredientId).toBe('i-ceb');
  });
  it('no deja quitar lo que no se puede quitar ni ingredientes de otro producto', () => {
    expect(() => priceItem({ productId: 'p1', qty: 1, modifierIds: ['m-pn'], removedIngredientIds: ['i-pan'] }, conIngredientes)).toThrow(/no se puede quitar/);
    expect(() => priceItem({ productId: 'p1', qty: 1, modifierIds: ['m-pn'], removedIngredientIds: ['otro'] }, conIngredientes)).toThrow(/inválido/);
  });
});

describe('priceOrder', () => {
  it('calcula el total del pedido', () => {
    const products = new Map([['p1', perro]]);
    const r = priceOrder(
      [
        { productId: 'p1', qty: 1, modifierIds: ['m-pn'] },
        { productId: 'p1', qty: 3, modifierIds: ['m-pn', 'm-que'] },
      ],
      products,
    );
    expect(r.totalCents).toBe(350 + 400 * 3);
  });
  it('rechaza pedidos vacíos', () => {
    expect(() => priceOrder([], new Map())).toThrow(/vacío/);
  });
});
