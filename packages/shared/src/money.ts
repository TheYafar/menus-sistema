/**
 * Dinero: todos los montos se manejan como ENTEROS en centavos.
 *  - USD: centavos de dólar (350 = $3,50)
 *  - Tasa: céntimos de bolívar por 1 USD (24550 = Bs 245,50 por $1)
 *  - Bs: céntimos de bolívar
 */

/** Convierte centavos USD a céntimos Bs con la tasa dada (redondeo al céntimo). */
export function usdToBsCents(usdCents: number, rateBsCents: number): number {
  return Math.round((usdCents * rateBsCents) / 100);
}

/** Convierte céntimos Bs a centavos USD (redondeo al centavo). */
export function bsToUsdCents(bsCents: number, rateBsCents: number): number {
  if (rateBsCents <= 0) return 0;
  return Math.round((bsCents * 100) / rateBsCents);
}

function groupThousands(intPart: string): string {
  let out = '';
  for (let i = 0; i < intPart.length; i++) {
    const fromEnd = intPart.length - i;
    out += intPart[i];
    if (fromEnd > 1 && (fromEnd - 1) % 3 === 0) out += '.';
  }
  return out;
}

/** Formato venezolano: 1234567 -> "12.345,67" */
export function formatCents(cents: number): string {
  const neg = cents < 0;
  const abs = Math.abs(Math.round(cents));
  const int = Math.floor(abs / 100).toString();
  const dec = (abs % 100).toString().padStart(2, '0');
  return `${neg ? '-' : ''}${groupThousands(int)},${dec}`;
}

export const fmtUsd = (usdCents: number) => `$${formatCents(usdCents)}`;
export const fmtBs = (bsCents: number) => `Bs ${formatCents(bsCents)}`;
export const fmtBsFromUsd = (usdCents: number, rateBsCents: number) =>
  fmtBs(usdToBsCents(usdCents, rateBsCents));

/**
 * Lee un monto escrito por una persona ("3,50", "3.50", "1.234,56", "245.5")
 * y lo devuelve en centavos. Devuelve null si no es un número válido.
 */
export function parseAmountToCents(input: string): number | null {
  let s = input.trim().toLowerCase();
  for (const junk of [' ', '$', 'bs.', 'bs']) s = s.split(junk).join('');
  if (!s) return null;
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma > -1 && lastDot > -1) {
    // el separador que aparece de último es el decimal
    if (lastComma > lastDot) s = s.split('.').join('').replace(',', '.');
    else s = s.split(',').join('');
  } else if (lastComma > -1) {
    s = s.replace(',', '.');
  } else if (lastDot > -1) {
    // "1.234" se toma como miles; "3.50" como decimal
    const parts = s.split('.');
    if (parts.length > 2 || (parts[1].length === 3 && parts[0] !== '0')) s = parts.join('');
  }
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  return Math.round(parseFloat(s) * 100);
}
