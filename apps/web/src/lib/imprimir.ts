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
import { fmtUsd, type OrderDTO } from '@mesaqr/shared';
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
