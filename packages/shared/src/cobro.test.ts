import { describe, it, expect } from 'vitest';
import { calcularCobro, restoPara, repartirCobro, vueltoAuto, igtfDe } from './cobro';

const TASA = 24550; // Bs 245,50
const SIN_IGTF = 0;
const IGTF = 300;

describe('calcularCobro (regla de KiosPOS)', () => {
  it('solo dólares: exacto, falta y vuelto', () => {
    expect(calcularCobro(1950, TASA, { EFECTIVO_USD: 1950 }, SIN_IGTF)).toMatchObject({ cubre: true, sobraUsdC: 0 });
    expect(calcularCobro(1950, TASA, { EFECTIVO_USD: 1900 }, SIN_IGTF)).toMatchObject({ cubre: false, faltaUsdC: 50 });
    const e = calcularCobro(1950, TASA, { EFECTIVO_USD: 2000 }, SIN_IGTF);
    expect(e).toMatchObject({ cubre: true, sobraUsdC: 50, vueltoUsdC: 50, vueltoBsC: 0 });
  });

  it('solo bolívares: se compara en Bs exactos, sin perder céntimos', () => {
    const totalBs = 478725; // $19,50 × 245,50
    expect(calcularCobro(1950, TASA, { PAGO_MOVIL: totalBs }, SIN_IGTF).cubre).toBe(true);
    expect(calcularCobro(1950, TASA, { PAGO_MOVIL: totalBs - 1 }, SIN_IGTF)).toMatchObject({ cubre: false, faltaBsC: 1 });
    // vuelto de un pago solo en Bs: todo en Bs
    const e = calcularCobro(1950, TASA, { EFECTIVO_BS: 500000 }, SIN_IGTF);
    expect(e).toMatchObject({ cubre: true, sobraBsC: 500000 - totalBs, vueltoUsdC: 0, vueltoBsC: 500000 - totalBs });
  });

  it('mixto: tolerancia de Bs 1 (y no más)', () => {
    // $10 + Bs para el resto ($9,50 = Bs 2.332,25)
    expect(calcularCobro(1950, TASA, { EFECTIVO_USD: 1000, PAGO_MOVIL: 233225 }, SIN_IGTF).cubre).toBe(true);
    expect(calcularCobro(1950, TASA, { EFECTIVO_USD: 1000, PAGO_MOVIL: 233225 - 100 }, SIN_IGTF).cubre).toBe(true); // Bs 1 menos: pasa
    expect(calcularCobro(1950, TASA, { EFECTIVO_USD: 1000, PAGO_MOVIL: 233225 - 101 }, SIN_IGTF).cubre).toBe(false); // Bs 1,01 menos: no
  });

  it('vuelto pedido: dólares enteros en billetes y el resto en Bs', () => {
    // cuenta $17,30, paga $20 -> vuelto $2,70 ; da $2 y el resto (0,70 × 245,50) en Bs
    const e = calcularCobro(1730, TASA, { EFECTIVO_USD: 2000 }, SIN_IGTF, 200);
    expect(e.vueltoUsdC).toBe(200);
    expect(e.vueltoBsC).toBe(usd(270) - usd(200));
    expect(vueltoAuto(calcularCobro(1730, TASA, { EFECTIVO_USD: 2000 }, SIN_IGTF))).toEqual({ modo: 'MIXTO', usdC: 200 });
    expect(vueltoAuto(calcularCobro(1700, TASA, { EFECTIVO_USD: 2000 }, SIN_IGTF))).toEqual({ modo: 'USD', usdC: 300 });
    expect(vueltoAuto(calcularCobro(1950, TASA, { EFECTIVO_USD: 2000 }, SIN_IGTF))).toEqual({ modo: 'VES', usdC: 0 });
  });

  it('IGTF solo sobre lo pagado en divisas que va a la cuenta (no sobre el vuelto)', () => {
    expect(igtfDe({ EFECTIVO_USD: 2000 }, 1000, IGTF)).toBe(30); // 3% de $10, no de $20
    expect(igtfDe({ PAGO_MOVIL: 999999 }, 1000, IGTF)).toBe(0);
    const e = calcularCobro(1000, TASA, { ZELLE: 1030 }, IGTF);
    expect(e).toMatchObject({ cubre: true, igtfC: 30, totalUsdC: 1030 });
    expect(calcularCobro(1000, TASA, { ZELLE: 1000 }, IGTF).cubre).toBe(false);
  });
});

describe('restoPara ("Resto aquí")', () => {
  it('completa en la moneda del método y siempre cubre', () => {
    expect(restoPara('PAGO_MOVIL', 1950, TASA, {}, SIN_IGTF)).toBe(478725);
    expect(restoPara('PAGO_MOVIL', 1950, TASA, { EFECTIVO_USD: 1000 }, SIN_IGTF)).toBe(233225);
    expect(restoPara('EFECTIVO_USD', 1950, TASA, {}, SIN_IGTF)).toBe(1950);
  });
  it('con IGTF: poner dólares también sube el impuesto', () => {
    const x = restoPara('ZELLE', 1000, TASA, {}, IGTF);
    expect(calcularCobro(1000, TASA, { ZELLE: x }, IGTF).cubre).toBe(true);
    expect(calcularCobro(1000, TASA, { ZELLE: x - 1 }, IGTF).cubre).toBe(false);
    expect(x).toBe(1030);
    // mixto con tasa rara: siempre cubre
    for (const rate of [24557, 3633, 100000]) {
      const r = restoPara('PAGO_MOVIL', 1777, rate, { EFECTIVO_USD: 500 }, IGTF);
      expect(calcularCobro(1777, rate, { EFECTIVO_USD: 500, PAGO_MOVIL: r }, IGTF).cubre).toBe(true);
    }
  });
  it('si lo demás ya cubre, no hace falta nada', () => {
    expect(restoPara('PUNTO', 1000, TASA, { EFECTIVO_USD: 1000 }, SIN_IGTF)).toBe(0);
  });
});

describe('repartirCobro', () => {
  it('la suma aplicada es exactamente la cuenta y el vuelto queda en el efectivo', () => {
    const { filas, estado } = repartirCobro(1950, TASA, { EFECTIVO_USD: 2000, PAGO_MOVIL: 122750 }, IGTF);
    expect(filas.reduce((s, f) => s + f.aplicadoUsdC, 0)).toBe(1950);
    expect(filas[0].kind).toBe('PAGO_MOVIL'); // digital primero
    expect(filas.find((f) => f.kind === 'EFECTIVO_USD')!.igtfC).toBe(estado.igtfC);
  });
});

function usd(c: number) { return Math.round((c * TASA) / 100); }
