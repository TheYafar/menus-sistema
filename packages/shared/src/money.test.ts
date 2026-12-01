import { describe, it, expect } from 'vitest';
import { usdToBsCents, bsToUsdCents, formatCents, fmtUsd, fmtBsFromUsd, parseAmountToCents } from './money';

describe('dinero', () => {
  it('convierte USD a Bs con la tasa', () => {
    expect(usdToBsCents(350, 24550)).toBe(85925); // $3,50 * 245,50 = Bs 859,25
    expect(usdToBsCents(1850, 24550)).toBe(454175); // $18,50 -> Bs 4.541,75
  });
  it('convierte Bs a USD', () => {
    expect(bsToUsdCents(454175, 24550)).toBe(1850);
    expect(bsToUsdCents(100, 0)).toBe(0);
  });
  it('formatea al estilo venezolano', () => {
    expect(formatCents(20683375)).toBe('206.833,75');
    expect(formatCents(123456789)).toBe('1.234.567,89');
    expect(formatCents(5)).toBe('0,05');
    expect(fmtUsd(84250)).toBe('$842,50');
    expect(fmtBsFromUsd(350, 24550)).toBe('Bs 859,25');
  });
  it('interpreta montos escritos', () => {
    expect(parseAmountToCents('3,50')).toBe(350);
    expect(parseAmountToCents('3.50')).toBe(350);
    expect(parseAmountToCents('245,5')).toBe(24550);
    expect(parseAmountToCents('1.234,56')).toBe(123456);
    expect(parseAmountToCents('1,234.56')).toBe(123456);
    expect(parseAmountToCents('1.234')).toBe(123400);
    expect(parseAmountToCents('$ 7')).toBe(700);
    expect(parseAmountToCents('Bs. 859,25')).toBe(85925);
    expect(parseAmountToCents('abc')).toBeNull();
    expect(parseAmountToCents('')).toBeNull();
  });
});

import { formatQty, parseQtyBig, parseQtySmall, costOf } from './units';
import { igtfOf } from './types';

describe('unidades de inventario', () => {
  it('formatea kg, L y unidades', () => {
    expect(formatQty(18400, 'KG')).toBe('18,4 kg');
    expect(formatQty(25, 'KG')).toBe('25 g');
    expect(formatQty(850, 'L')).toBe('850 ml');
    expect(formatQty(36000, 'UNIT')).toBe('36 und');
    expect(formatQty(-2000, 'UNIT')).toBe('-2 und');
  });
  it('interpreta cantidades', () => {
    expect(parseQtyBig('18,4')).toBe(18400);
    expect(parseQtyBig('25')).toBe(25000);
    expect(parseQtySmall('30', 'KG')).toBe(30);
    expect(parseQtySmall('1', 'UNIT')).toBe(1000);
    expect(parseQtySmall('x', 'L')).toBeNull();
  });
  it('calcula costo e IGTF', () => {
    expect(costOf(25, 210)).toBe(5); // 25 g de papas a $2,10/kg = $0,05
    expect(costOf(1000, 18)).toBe(18);
    expect(igtfOf(1360, 300)).toBe(41);
  });
});
