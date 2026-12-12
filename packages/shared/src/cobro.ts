/**
 * Cálculo del cobro en caja — portado de KiosPOS Web (frontend/src/cobroCalc.ts y
 * backend venta/CobroCalculadora.java) y adaptado a KiosFood (IGTF y 7 formas de pago).
 *
 * La MISMA función la usan la pantalla y el servidor, así la pantalla nunca dice
 * "falta" cuando el servidor aceptaría, ni al revés.
 *
 *  - Solo $   -> se compara en dólares exactos.
 *  - Solo Bs  -> se compara en bolívares exactos (sin pasar por $, no se pierden céntimos).
 *  - Mixto    -> se compara en BOLÍVARES (lo pagado en $ a la tasa) con tolerancia de Bs 1.
 *
 * IGTF (3%): se cobra sobre lo pagado en divisas que se usa para la cuenta
 * (no sobre el vuelto): igtf = bps × min(pagado en $, cuenta en $).
 *
 * Vuelto: siempre sale del efectivo. El cajero elige cuántos DÓLARES entrega en billetes;
 * el resto sale en bolívares.
 *
 * Todo en CÉNTIMOS enteros. La tasa va en céntimos de Bs por 1 USD (24550 = Bs 245,50).
 */
import { PAYMENT_METHODS, type PaymentMethodKind } from './types';
import { bsToUsdCents, usdToBsCents } from './money';

export type Montos = Partial<Record<PaymentMethodKind, number>>;

/** Tolerancia del pago mixto: Bs 1,00 (igual que KiosPOS). */
export const TOLERANCIA_BS_CENT = 100;

export interface EstadoCobro {
  /** Cuenta + IGTF, en $ y en Bs */
  totalUsdC: number;
  totalBsC: number;
  igtfC: number;
  /** Equivalente en $ de lo pagado (para la barra) */
  cubiertoUsdC: number;
  hayPago: boolean;
  soloBs: boolean;
  /** ¿el servidor lo aceptaría? */
  cubre: boolean;
  faltaUsdC: number;
  faltaBsC: number;
  /** Vuelto total (en $ y en Bs) */
  sobraUsdC: number;
  sobraBsC: number;
  /** Lo que se entrega de vuelto en billetes de $ y en Bs */
  vueltoUsdC: number;
  vueltoBsC: number;
}

const moneda = (k: PaymentMethodKind) => PAYMENT_METHODS[k].currency;

function sumas(montos: Montos, excepto?: PaymentMethodKind) {
  let usdC = 0;
  let bsC = 0;
  for (const [k, v] of Object.entries(montos) as [PaymentMethodKind, number][]) {
    if (k === excepto || !v || v <= 0) continue;
    if (moneda(k) === 'USD') usdC += Math.round(v);
    else bsC += Math.round(v);
  }
  return { usdC, bsC };
}

/** IGTF sobre lo pagado en divisas que se aplica a la cuenta. */
export function igtfDe(montos: Montos, cuentaUsdC: number, igtfBps: number): number {
  let gravado = 0;
  for (const [k, v] of Object.entries(montos) as [PaymentMethodKind, number][]) {
    if (v && v > 0 && PAYMENT_METHODS[k].igtf) gravado += Math.round(v);
  }
  return Math.round((Math.min(gravado, cuentaUsdC) * igtfBps) / 10000);
}

/**
 * @param cuentaUsdC lo que hay que cobrar (sin IGTF)
 * @param vueltoUsdPedidoC cuántos dólares del vuelto se dan en billetes; undefined = automático
 *        (si solo pagó en Bs, todo en Bs; si no, todo en $)
 */
export function calcularCobro(cuentaUsdC: number, rate: number, montos: Montos, igtfBps: number, vueltoUsdPedidoC?: number): EstadoCobro {
  const t = rate > 0 ? rate : 100;
  const igtfC = igtfDe(montos, cuentaUsdC, igtfBps);
  const totalUsdC = cuentaUsdC + igtfC;
  const totalBsC = usdToBsCents(totalUsdC, t);
  const { usdC, bsC } = sumas(montos);
  const base = {
    totalUsdC, totalBsC, igtfC,
    cubiertoUsdC: usdC + bsToUsdCents(bsC, t),
    hayPago: usdC + bsC > 0,
    soloBs: usdC === 0 && bsC > 0,
  };
  const nada = { sobraUsdC: 0, sobraBsC: 0, vueltoUsdC: 0, vueltoBsC: 0 };

  if (usdC === 0 && bsC === 0) {
    return { ...base, ...nada, cubre: totalUsdC === 0, faltaUsdC: totalUsdC, faltaBsC: totalBsC };
  }
  let cubre: boolean, faltaUsdC: number, faltaBsC: number, sobraUsdC: number, sobraBsC: number;
  if (bsC === 0) { // solo $
    cubre = usdC >= totalUsdC;
    faltaUsdC = Math.max(0, totalUsdC - usdC);
    faltaBsC = usdToBsCents(faltaUsdC, t);
    sobraUsdC = Math.max(0, usdC - totalUsdC);
    sobraBsC = usdToBsCents(sobraUsdC, t);
  } else if (usdC === 0) { // solo Bs
    cubre = bsC >= totalBsC;
    faltaBsC = Math.max(0, totalBsC - bsC);
    faltaUsdC = Math.ceil((faltaBsC * 100) / t);
    sobraBsC = Math.max(0, bsC - totalBsC);
    sobraUsdC = bsToUsdCents(sobraBsC, t);
  } else { // mixto: en Bs exactos (lo pagado en $ a la tasa)
    const pagadoBsC = bsC + usdToBsCents(usdC, t);
    cubre = pagadoBsC + TOLERANCIA_BS_CENT >= totalBsC;
    faltaBsC = cubre ? 0 : totalBsC - pagadoBsC;
    faltaUsdC = Math.ceil((faltaBsC * 100) / t);
    sobraBsC = Math.max(0, pagadoBsC - totalBsC);
    sobraUsdC = bsToUsdCents(sobraBsC, t);
  }

  let vUsdC = 0;
  let vBsC = 0;
  if (cubre && sobraBsC > 0) {
    const pedC = vueltoUsdPedidoC == null ? (usdC === 0 ? 0 : sobraUsdC) : Math.max(0, Math.round(vueltoUsdPedidoC));
    if (pedC >= sobraUsdC) vUsdC = sobraUsdC;
    else { vUsdC = pedC; vBsC = Math.max(0, sobraBsC - usdToBsCents(pedC, t)); }
  }
  return {
    ...base,
    cubre,
    faltaUsdC: cubre ? 0 : faltaUsdC,
    faltaBsC: cubre ? 0 : faltaBsC,
    sobraUsdC: cubre ? sobraUsdC : 0,
    sobraBsC: cubre ? sobraBsC : 0,
    vueltoUsdC: vUsdC,
    vueltoBsC: vBsC,
  };
}

/**
 * Cuánto hay que poner en `metodo` (en SU moneda) para completar el cobro con lo demás
 * ("Resto aquí"). Considera que poner dólares también sube el IGTF.
 */
export function restoPara(metodo: PaymentMethodKind, cuentaUsdC: number, rate: number, montos: Montos, igtfBps: number): number {
  const t = rate > 0 ? rate : 100;
  const otros: Montos = { ...montos, [metodo]: 0 };
  if (calcularCobro(cuentaUsdC, t, otros, igtfBps).cubre) return 0;
  const { usdC, bsC } = sumas(otros);
  const info = PAYMENT_METHODS[metodo];
  let x: number;
  if (info.currency === 'VES') {
    const igtfOtros = igtfDe(otros, cuentaUsdC, igtfBps);
    x = usdToBsCents(cuentaUsdC + igtfOtros, t) - bsC - usdToBsCents(usdC, t);
  } else {
    // punto fijo: x = cuenta + IGTF(con x) − lo demás. El IGTF tiene tope (la cuenta), converge en pocos pasos.
    const otrosEquiv = usdC + bsToUsdCents(bsC, t);
    x = cuentaUsdC - otrosEquiv;
    for (let i = 0; i < 10; i++) {
      const nx = cuentaUsdC + igtfDe({ ...otros, [metodo]: Math.max(0, x) }, cuentaUsdC, igtfBps) - otrosEquiv;
      if (nx === x) break;
      x = nx;
    }
  }
  x = Math.max(0, x);
  // ajuste fino por redondeos: el resultado SIEMPRE debe cubrir. El resto es exacto:
  // la tolerancia de Bs 1 del pago mixto sirve para aceptar lo que escribe el cajero,
  // no para proponer cobrar de menos.
  for (let i = 0; i < 50 && !calcularCobro(cuentaUsdC, t, { ...otros, [metodo]: x }, igtfBps).cubre; i++) x++;
  return x;
}

/** Vuelto "automático" como KiosPOS: Bs si pagó solo en Bs o es menos de $1; si no, dólares enteros y el resto en Bs. */
export function vueltoAuto(e: EstadoCobro): { modo: 'USD' | 'VES' | 'MIXTO'; usdC: number } {
  if (e.soloBs || e.sobraUsdC < 100) return { modo: 'VES', usdC: 0 };
  if (e.sobraUsdC % 100 === 0) return { modo: 'USD', usdC: e.sobraUsdC };
  return { modo: 'MIXTO', usdC: Math.floor(e.sobraUsdC / 100) * 100 };
}

/**
 * Reparte la cuenta entre las formas de pago (para guardar cada pago con su parte).
 * Primero los pagos digitales (son exactos), después el efectivo (el sobrante es vuelto).
 * Devuelve por método: lo aplicado a la cuenta (en $) y su parte del IGTF (en su moneda $).
 */
export function repartirCobro(cuentaUsdC: number, rate: number, montos: Montos, igtfBps: number) {
  const t = rate > 0 ? rate : 100;
  const e = calcularCobro(cuentaUsdC, t, montos, igtfBps);
  const usados = (Object.entries(montos) as [PaymentMethodKind, number][]).filter(([, v]) => v && v > 0);
  const efectivo = (k: PaymentMethodKind) => k === 'EFECTIVO_USD' || k === 'EFECTIVO_BS';
  usados.sort((a, b) => Number(efectivo(a[0])) - Number(efectivo(b[0])));

  // IGTF repartido entre los pagos en divisas según su monto
  const gravados = usados.filter(([k]) => PAYMENT_METHODS[k].igtf);
  const totalGravado = gravados.reduce((s, [, v]) => s + v, 0);
  const igtfPor = new Map<PaymentMethodKind, number>();
  let resto = e.igtfC;
  gravados.forEach(([k, v], i) => {
    const parte = i === gravados.length - 1 ? resto : Math.round((e.igtfC * v) / totalGravado);
    igtfPor.set(k, parte);
    resto -= parte;
  });

  let porAplicar = cuentaUsdC;
  const filas = usados.map(([k, v], i) => {
    const igtf = igtfPor.get(k) ?? 0;
    const neto = v - igtf; // lo que va a la cuenta (en su moneda)
    const equivUsd = moneda(k) === 'USD' ? neto : bsToUsdCents(neto, t);
    const aplicado = i === usados.length - 1 ? porAplicar : Math.min(porAplicar, equivUsd);
    porAplicar -= aplicado;
    return { kind: k, entregadoC: v, igtfC: igtf, aplicadoUsdC: Math.max(0, aplicado) };
  });
  return { estado: e, filas };
}
