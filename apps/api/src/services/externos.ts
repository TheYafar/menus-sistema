/**
 * Pedidos para llevar (retiro en el local o delivery), por el link de pedidos, WhatsApp, llamada o
 * mostrador. Cada pedido externo tiene su propia "mesa" oculta (kind RETIRO/DELIVERY) con su propia
 * cuenta: así la cuenta, los pagos, el cobro en caja y el reporte de pago del cliente funcionan igual
 * que en una mesa, y el token de esa mesa es el enlace de seguimiento del cliente.
 */
import type { NewOrderInput, OrderChannel, OrderSource } from '@mesaqr/shared';
import { prisma } from '../db.js';
import { badRequest, HttpError } from '../http.js';
import type { Realtime } from '../realtime.js';
import { newQrToken } from '../routes/tables.js';
import { createOrder } from './orders.js';
import { normalizarTelefono, ponerTelefono } from './fidelidad.js';
import { avisarClienteWhatsapp } from './whatsapp.js';
import { avisarPedidoExterno } from './push.js';

export interface DatosExterno {
  type: 'RETIRO' | 'DELIVERY';
  channel: OrderChannel;
  customerName: string;
  customerPhone?: string | null;
  address?: string | null;
  addressRef?: string | null;
  zoneId?: string | null;
  payNote?: string | null;
}

const limpio = (s?: string | null, max = 200) => (s ?? '').trim().replace(/\s+/g, ' ').slice(0, max) || null;

export async function crearPedidoExterno(opts: {
  tenantId: string;
  datos: DatosExterno;
  input: NewOrderInput;
  source: OrderSource;
  userId?: string;
  rt: Realtime;
  /** el cliente lo hace desde el link: se respetan los interruptores del local */
  publico?: boolean;
}) {
  const { tenantId, datos, input, source, userId, rt, publico } = opts;
  const t = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } });
  if (publico) {
    if (!t.onlineEnabled || t.suspended) throw new HttpError(403, 'Este local no está recibiendo pedidos por el link en este momento');
    if (datos.type === 'DELIVERY' && !t.deliveryEnabled) throw badRequest('Este local no está haciendo delivery ahora');
    if (datos.type === 'RETIRO' && !t.pickupEnabled) throw badRequest('Este local no está recibiendo pedidos para retirar ahora');
  }
  const customerName = limpio(datos.customerName, 60);
  if (!customerName || customerName.length < 2) throw badRequest('Escribe el nombre del cliente');
  const customerPhone = limpio(datos.customerPhone, 30);
  if (publico && (!customerPhone || customerPhone.replace(/\D/g, '').length < 7)) throw badRequest('Escribe un teléfono para avisarte');

  let zoneName: string | null = null;
  let deliveryFeeCents = 0;
  let driverPayCents = 0;
  let address: string | null = null;
  let addressRef: string | null = null;
  if (datos.type === 'DELIVERY') {
    address = limpio(datos.address, 200);
    addressRef = limpio(datos.addressRef, 200);
    if (!address || address.length < 5) throw badRequest('Escribe la dirección de entrega');
    const zonas = await prisma.deliveryZone.findMany({ where: { tenantId, active: true } });
    if (datos.zoneId) {
      const z = zonas.find((x) => x.id === datos.zoneId);
      if (!z) throw badRequest('Esa zona de delivery no existe');
      zoneName = z.name;
      deliveryFeeCents = z.feeCents;
      driverPayCents = z.driverPayCents;
    } else if (zonas.length && publico) {
      throw badRequest('Elige tu zona para calcular el delivery');
    }
  }

  // la "mesa" oculta de este pedido, con su cuenta
  const etiqueta = datos.type === 'DELIVERY' ? 'Delivery' : 'Retiro';
  const mesa = await prisma.diningTable.create({
    data: { tenantId, name: `${etiqueta} · ${customerName}`.slice(0, 60), kind: datos.type, qrToken: newQrToken(), sortOrder: 100000 },
  });
  try {
    const order = await createOrder({
      tenantId,
      tableId: mesa.id,
      input,
      source,
      userId,
      rt,
      externo: {
        type: datos.type,
        channel: datos.channel,
        customerName,
        customerPhone,
        address,
        addressRef,
        zoneName,
        deliveryFeeCents,
        driverPayCents,
        payNote: limpio(datos.payNote, 140),
      },
    });
    // tarjeta de sellos: el teléfono del pedido suma el sello al pagar
    if (t.loyaltyEnabled && customerPhone && order.sessionId && normalizarTelefono(customerPhone)) {
      await ponerTelefono(tenantId, order.sessionId, customerPhone, customerName).catch(() => {});
    }
    if (publico || datos.channel === 'ONLINE') void avisarPedidoExterno(tenantId, order);
    void avisarClienteWhatsapp(tenantId, order, 'RECIBIDO', mesa.qrToken);
    return { order, trackToken: mesa.qrToken };
  } catch (e) {
    // si el pedido no se pudo hacer (producto agotado, etc.) no queda una mesa fantasma
    await prisma.diningTable.delete({ where: { id: mesa.id } }).catch(() => {});
    throw e;
  }
}
