/**
 * Comandas en impresora térmica (58 u 80 mm) desde el navegador.
 *
 * Cada equipo decide si imprime (se guarda en ese equipo): la PC de caja o la tablet de la cocina
 * con la impresora conectada. Con "automático", cada pedido nuevo sale impreso solo — incluidos los
 * que llegaron mientras se fue el internet, apenas vuelve.
 *
 * Para que salga sin el cuadro de "Imprimir": en Chrome de computadora, abrir KiosFood con
 * `--kiosk-printing`; en Android, usar una app de servicio de impresión (p. ej. RawBT) como impresora.
 */
import { PAYMENT_METHODS, fmtBs, fmtBsFromUsd, fmtUsd, type DetallePedidoDTO, type OrderDTO } from '@mesaqr/shared';
import { storage } from './api';

export interface AjustesImpresora {
  /** imprime solo cada pedido nuevo */
  auto: boolean;
  /** ancho del papel */
  ancho: 58 | 80;
  /** solo los platos de esta estación (null = todo el pedido) */
  estacion: string | null;
  copias: 1 | 2;
  /** desde cuándo está en automático (no imprime pedidos más viejos) */
  desde?: string;
}

const CLAVE = 'kf.impresora';
const CLAVE_IMPRESOS = 'kf.impresos';
const DEF: AjustesImpresora = { auto: false, ancho: 80, estacion: null, copias: 1 };

export function leerImpresora(): AjustesImpresora {
  try { return { ...DEF, ...(JSON.parse(storage.get(CLAVE) ?? '{}') as Partial<AjustesImpresora>) }; } catch { return DEF; }
}
export function guardarImpresora(a: AjustesImpresora) {
  storage.set(CLAVE, JSON.stringify(a));
  window.dispatchEvent(new Event('kf:impresora'));
}

// pedidos ya impresos en este equipo (para no repetir al recargar o reconectar)
function impresos(): string[] {
  try { return JSON.parse(storage.get(CLAVE_IMPRESOS) ?? '[]') as string[]; } catch { return []; }
}
export const yaImpreso = (id: string) => impresos().includes(id);
function marcar(id: string) { storage.set(CLAVE_IMPRESOS, JSON.stringify([...impresos().filter((x) => x !== id), id].slice(-300))); }

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit' });

/** HTML del ticket. */
export function htmlComanda(o: OrderDTO, negocio: string, a: Pick<AjustesImpresora, 'ancho' | 'estacion'>): string | null {
  const items = a.estacion ? o.items.filter((i) => (i.station ?? 'Sin estación') === a.estacion) : o.items;
  if (!items.length) return null;
  const e = o.externo;
  const tipo = o.type === 'DELIVERY' ? 'DELIVERY' : o.type === 'RETIRO' ? 'PARA LLEVAR' : 'MESA';
  const quien = o.type === 'MESA' ? (o.tableName ?? '') : (e?.customerName ?? '');
  const papel = a.ancho === 58 ? 48 : 72; // área imprimible en mm
  const lineas = items.map((i) => `
    <div class="it"><b class="q">${i.qty}</b><div><b>${esc(i.name)}</b>
      ${i.modifiers.map((m) => `<div class="mod">${m.kind === 'REMOVE' ? 'SIN ' + esc(m.name.replace(/^sin /i, '')).toUpperCase() : m.kind === 'ADD' ? '+ ' + esc(m.name) : esc(m.name)}</div>`).join('')}
      ${i.note ? `<div class="nota">» ${esc(i.note)}</div>` : ''}
    </div></div>`).join('');
  const externo = e ? `
    <div class="sep"></div>
    ${e.customerPhone ? `<div>Tel: ${esc(e.customerPhone)}</div>` : ''}
    ${e.address ? `<div><b>${e.zoneName ? esc(e.zoneName) + ' · ' : ''}${esc(e.address)}</b></div>` : ''}
    ${e.addressRef ? `<div>Ref: ${esc(e.addressRef)}</div>` : ''}
    ${e.payNote ? `<div>Pago: ${esc(e.payNote)}</div>` : ''}
    ${!a.estacion ? `<div class="tot">${e.deliveryFeeCents ? `Delivery ${fmtUsd(e.deliveryFeeCents)} · ` : ''}TOTAL ${fmtUsd(o.totalCents)}</div>` : ''}` : '';
  return `<!doctype html><html><head><meta charset="utf-8"><title>Comanda #${o.number}</title><style>
    @page { size: ${a.ancho}mm auto; margin: 0; }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 2mm ${(a.ancho - papel) / 2}mm 6mm; width: ${a.ancho}mm; font: 13px/1.3 ui-monospace, Menlo, Consolas, monospace; color: #000; }
    .c { text-align: center; } .neg { font-size: 11px; }
    .tipo { font-size: 12px; font-weight: 800; letter-spacing: .08em; border: 2px solid #000; display: inline-block; padding: 1px 6px; margin: 3px 0; }
    .quien { font-size: ${a.ancho === 58 ? 19 : 24}px; font-weight: 900; line-height: 1.1; }
    .meta { display: flex; justify-content: space-between; font-size: 12px; margin-top: 2px; }
    .sep { border-top: 1px dashed #000; margin: 5px 0; }
    .it { display: flex; gap: 6px; margin: 4px 0; font-size: ${a.ancho === 58 ? 14 : 16}px; }
    .q { min-width: 22px; font-size: ${a.ancho === 58 ? 16 : 19}px; }
    .mod { font-size: 13px; font-weight: 700; }
    .nota, .gnota { font-size: 13px; font-style: italic; }
    .gnota { border: 1px solid #000; padding: 3px; margin-top: 4px; }
    .tot { font-weight: 900; margin-top: 4px; }
  </style></head><body>
    <div class="c neg">${esc(negocio)}</div>
    <div class="c"><span class="tipo">${tipo}${a.estacion ? ' · ' + esc(a.estacion).toUpperCase() : ''}</span></div>
    <div class="c quien">${esc(quien)}</div>
    <div class="meta"><span>#${o.number}</span><span>${hora(o.createdAt)}</span>${o.createdByName ? `<span>${esc(o.createdByName.split(' ')[0])}</span>` : ''}</div>
    <div class="sep"></div>
    ${lineas}
    ${o.note ? `<div class="gnota">${esc(o.note)}</div>` : ''}
    ${externo}
  </body></html>`;
}

// una impresión a la vez (si llegan varios pedidos juntos salen en fila, no se pisan)
let cola: Promise<void> = Promise.resolve();

function imprimirHtml(html: string): Promise<void> {
  return new Promise((listo) => {
    const f = document.createElement('iframe');
    f.setAttribute('aria-hidden', 'true');
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
    document.body.appendChild(f);
    const fin = () => { setTimeout(() => f.remove(), 500); listo(); };
    const w = f.contentWindow!;
    w.document.open(); w.document.write(html); w.document.close();
    setTimeout(() => {
      try {
        w.addEventListener('afterprint', fin, { once: true });
        w.focus();
        w.print();
      } catch { /* sin impresora */ }
      // por si el navegador no avisa "afterprint"
      setTimeout(fin, 1500);
    }, 150);
  });
}

/** Imprime una comanda (las copias que diga el equipo). Devuelve false si no hay nada de esa estación. */
export function imprimirComanda(o: OrderDTO, negocio: string, a: AjustesImpresora = leerImpresora()): boolean {
  const html = htmlComanda(o, negocio, a);
  if (!html) return false;
  marcar(o.id);
  for (let i = 0; i < a.copias; i++) cola = cola.then(() => imprimirHtml(html));
  return true;
}

/** Ticket de prueba para revisar el ancho del papel. */
export function imprimirPrueba(negocio: string, a: AjustesImpresora) {
  const ahora = new Date().toISOString();
  const prueba: OrderDTO = {
    id: 'prueba', number: 0, status: 'RECEIVED', source: 'WAITER', note: 'Ticket de prueba de KiosFood', tableId: null, tableName: 'Mesa 1',
    sessionId: null, totalCents: 0, rateBsCents: 0, createdAt: ahora, updatedAt: ahora, createdByName: null, type: 'MESA',
    items: [{ id: '1', productId: '1', name: 'Perro especial', qty: 2, unitPriceCents: 0, totalCents: 0, note: 'bien tostado', station: null, modifiers: [{ name: 'Cebolla', kind: 'REMOVE', priceCents: 0, groupName: '' }, { name: 'Queso extra', kind: 'ADD', priceCents: 0, groupName: '' }] }],
  };
  const html = htmlComanda(prueba, negocio, { ...a, estacion: null });
  if (html) cola = cola.then(() => imprimirHtml(html));
}

const fechaHora = (iso: string) => new Date(iso).toLocaleString('es-VE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const TIPO_RECIBO = { MESA: 'Consumo en el local', RETIRO: 'Para retirar', DELIVERY: 'Delivery' } as const;

/** Recibo del pedido (no fiscal) para la impresora térmica o para guardar como PDF. */
export function htmlRecibo(d: DetallePedidoDTO, ancho: 58 | 80 = leerImpresora().ancho): string {
  const o = d.order; const e = o.externo; const c = d.cuenta;
  const papel = ancho === 58 ? 48 : 72;
  const fila = (izq: string, der: string, clase = '') => `<div class="f ${clase}"><span>${izq}</span><span>${der}</span></div>`;
  const items = o.items.map((i) => `
    ${fila(`${i.qty} × ${esc(i.name)}`, fmtUsd(i.totalCents))}
    ${i.modifiers.map((m) => `<div class="mod">${m.kind === 'REMOVE' ? 'sin ' + esc(m.name.replace(/^sin /i, '')) : (m.kind === 'ADD' ? '+ ' : '') + esc(m.name)}${m.priceCents ? ' ' + fmtUsd(m.priceCents) : ''}</div>`).join('')}
    ${i.note ? `<div class="mod">“${esc(i.note)}”</div>` : ''}`).join('');
  const otros = c && c.pedidos.length > 1 ? c.pedidos.filter((x) => x.id !== o.id && x.status !== 'CANCELLED') : [];
  const pagos = (c?.payments ?? []).filter((p) => p.status === 'VERIFIED').map((p) =>
    fila(`${esc(PAYMENT_METHODS[p.kind].label)}${p.reference ? ' · ' + esc(p.reference) : ''}`, p.currency === 'USD' ? fmtUsd(p.amountCents + p.igtfCents) : fmtBs(p.amountCents + p.igtfCents))).join('');
  const igtf = (c?.payments ?? []).filter((p) => p.status === 'VERIFIED' && p.igtfCents > 0);
  return `<!doctype html><html><head><meta charset="utf-8"><title>Recibo #${o.number}</title><style>
    @page { size: ${ancho}mm auto; margin: 0; }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 3mm ${(ancho - papel) / 2}mm 8mm; width: ${ancho}mm; font: 12px/1.35 ui-monospace, Menlo, Consolas, monospace; color: #000; }
    .c { text-align: center; } .neg { font-size: ${ancho === 58 ? 15 : 18}px; font-weight: 900; }
    .sep { border-top: 1px dashed #000; margin: 6px 0; }
    .f { display: flex; justify-content: space-between; gap: 8px; } .f span:last-child { white-space: nowrap; }
    .mod { padding-left: 14px; font-size: 11px; }
    .tot { font-weight: 900; font-size: ${ancho === 58 ? 14 : 16}px; }
    .chico { font-size: 10px; }
  </style></head><body>
    <div class="c neg">${esc(d.local.name)}</div>
    ${d.local.direccion ? `<div class="c chico">${esc(d.local.direccion)}</div>` : ''}
    ${d.local.instagram ? `<div class="c chico">@${esc(d.local.instagram)}</div>` : ''}
    <div class="sep"></div>
    <div class="c"><b>RECIBO · PEDIDO #${o.number}</b></div>
    <div class="c">${fechaHora(o.createdAt)}</div>
    <div class="c">${TIPO_RECIBO[o.type]}${o.type === 'MESA' && o.tableName ? ' · ' + esc(o.tableName) : ''}</div>
    ${e?.customerName ? `<div>Cliente: ${esc(e.customerName)}</div>` : ''}
    ${e?.customerPhone ? `<div>Tel: ${esc(e.customerPhone)}</div>` : ''}
    ${e?.address ? `<div>Dir: ${e.zoneName ? esc(e.zoneName) + ' · ' : ''}${esc(e.address)}</div>` : ''}
    ${o.status === 'CANCELLED' ? '<div class="c"><b>*** PEDIDO CANCELADO ***</b></div>' : ''}
    <div class="sep"></div>
    ${items}
    ${e && e.deliveryFeeCents > 0 ? fila(`Delivery${e.zoneName ? ' (' + esc(e.zoneName) + ')' : ''}`, fmtUsd(e.deliveryFeeCents)) : ''}
    <div class="sep"></div>
    ${fila('TOTAL PEDIDO', fmtUsd(o.totalCents), 'tot')}
    ${o.rateBsCents ? fila(`Tasa ${fmtBs(o.rateBsCents)}`, fmtBsFromUsd(o.totalCents, o.rateBsCents)) : ''}
    ${otros.length ? `<div class="sep"></div><div>Cuenta de la mesa (también pedidos ${otros.map((x) => '#' + x.number).join(', ')})</div>${fila('Total de la cuenta', fmtUsd(c!.subtotalCents))}` : ''}
    ${c && c.discountCents ? fila(`Descuento${c.discountNote ? ' (' + esc(c.discountNote) + ')' : ''}`, '-' + fmtUsd(c.discountCents)) : ''}
    ${c && (otros.length || c.discountCents) ? fila('A PAGAR', fmtUsd(c.totalCents), 'tot') : ''}
    ${pagos ? `<div class="sep"></div><div><b>Pagos</b></div>${pagos}${igtf.length ? `<div class="chico">Incluye IGTF (3 %) de los pagos en divisas</div>` : ''}` : ''}
    ${c ? fila(c.remainingCents > 0 ? 'FALTA POR PAGAR' : 'PAGADO', fmtUsd(c.remainingCents > 0 ? c.remainingCents : c.paidCents), 'tot') : ''}
    <div class="sep"></div>
    <div class="c chico">Documento no fiscal · ¡Gracias por tu compra!</div>
  </body></html>`;
}

/** Imprime el recibo (o lo guarda como PDF desde el cuadro de imprimir). */
export function imprimirRecibo(d: DetallePedidoDTO) {
  const html = htmlRecibo(d);
  cola = cola.then(() => imprimirHtml(html));
}

/** El mismo recibo en texto, para mandarlo por WhatsApp. */
export function textoRecibo(d: DetallePedidoDTO): string {
  const o = d.order; const e = o.externo; const c = d.cuenta;
  const lineas = o.items.map((i) => `• ${i.qty} × ${i.name}${i.modifiers.length ? ` (${i.modifiers.map((m) => (m.kind === 'REMOVE' ? `sin ${m.name.replace(/^sin /i, '')}` : m.name)).join(', ')})` : ''} — ${fmtUsd(i.totalCents)}`);
  return [
    `*${d.local.name}*`,
    `Recibo del pedido *#${o.number}* · ${fechaHora(o.createdAt)}`,
    `${TIPO_RECIBO[o.type]}${o.type === 'MESA' && o.tableName ? ` · ${o.tableName}` : ''}`,
    '',
    ...lineas,
    ...(e && e.deliveryFeeCents > 0 ? [`• Delivery${e.zoneName ? ` (${e.zoneName})` : ''} — ${fmtUsd(e.deliveryFeeCents)}`] : []),
    '',
    `*Total: ${fmtUsd(o.totalCents)}*${o.rateBsCents ? ` (${fmtBsFromUsd(o.totalCents, o.rateBsCents)})` : ''}`,
    ...(c && c.discountCents ? [`Descuento: -${fmtUsd(c.discountCents)}`] : []),
    ...(c ? [c.remainingCents > 0 ? `Falta por pagar: ${fmtUsd(c.remainingCents)}` : '✅ Pagado'] : []),
    '',
    '¡Gracias por tu compra! 🙌',
  ].join('\n');
}
