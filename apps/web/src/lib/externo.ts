import { fmtBsFromUsd, fmtUsd, type OrderDTO } from '@mesaqr/shared';

/** wa.me acepta solo dígitos con código de país (0414… → 58414…). */
export function numeroWa(n?: string | null) {
  const d = (n ?? '').replace(/\D/g, '');
  if (!d) return '';
  return d.startsWith('0') ? `58${d.slice(1)}` : d;
}

/** Enlace de WhatsApp con el mensaje ya escrito (sin número: el cliente elige el chat). */
export const waLink = (numero: string | null | undefined, texto: string) => `https://wa.me/${numeroWa(numero)}?text=${encodeURIComponent(texto)}`;

export const telLink = (n: string) => `tel:${n.replace(/[^\d+]/g, '')}`;

/** Google Maps con la dirección (abre la app en el teléfono). */
export const mapsLink = (direccion: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(direccion)}`;

export const linkSeguimiento = (token: string) => `${location.origin}/pedido/${token}`;
export const linkPedidos = (slug: string) => `${location.origin}/p/${slug}`;
/** Link para que el equipo del local entre con su usuario y PIN. */
export const linkEquipo = (slug: string) => `${location.origin}/equipo/${slug}`;
export const MENSAJE_COMPARTIR = '¡Haz tu pedido aquí! 👉';
/** Texto con el que el local comparte su catálogo (su mensaje personalizado + el link). */
export const textoCompartir = (t: { slug: string; shareMessage?: string | null }) => `${t.shareMessage || MENSAJE_COMPARTIR} ${linkPedidos(t.slug)}`;

/** Resumen del pedido para mandarlo por WhatsApp al local. */
export function resumenWhatsapp(o: OrderDTO, local: string, rate: number, token: string) {
  const e = o.externo;
  const lineas = o.items.map((i) => {
    const mods = i.modifiers.length ? ` (${i.modifiers.map((m) => (m.kind === 'ADD' ? `+${m.name}` : m.name)).join(', ')})` : '';
    return `• ${i.qty} × ${i.name}${mods} — ${fmtUsd(i.totalCents)}${i.note ? `\n   “${i.note}”` : ''}`;
  });
  const partes = [
    `Hola ${local} 👋, hice el pedido *#${o.number}* por el link:`,
    '',
    ...lineas,
    ...(e && e.deliveryFeeCents > 0 ? [`• Delivery${e.zoneName ? ` (${e.zoneName})` : ''} — ${fmtUsd(e.deliveryFeeCents)}`] : []),
    '',
    `*Total: ${fmtUsd(o.totalCents)}*${rate > 0 ? ` (${fmtBsFromUsd(o.totalCents, rate)})` : ''}`,
    '',
    o.type === 'DELIVERY' ? '🛵 *Delivery*' : '🛍️ *Paso a retirarlo*',
    e?.customerName ? `Nombre: ${e.customerName}` : '',
    e?.customerPhone ? `Teléfono: ${e.customerPhone}` : '',
    e?.address ? `Dirección: ${e.address}` : '',
    e?.addressRef ? `Referencia: ${e.addressRef}` : '',
    e?.payNote ? `Pago: ${e.payNote}` : '',
    o.note ? `Nota: ${o.note}` : '',
    '',
    `Seguimiento: ${linkSeguimiento(token)}`,
  ];
  return partes.filter((x, i, a) => x !== '' || a[i - 1] !== '').join('\n').trim();
}
