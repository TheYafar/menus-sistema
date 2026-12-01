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
