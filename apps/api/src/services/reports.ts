/**
 * Reportes de ventas — lógica inspirada en KiosPOS Web (reporte/ReporteService.java) y
 * adaptada a un restaurante.
 *
 *  - Los días son días de Venezuela (America/Caracas, UTC-4 todo el año).
 *  - Venta = pedidos no cancelados creados en el rango. En Bs, a la tasa CONGELADA de cada pedido.
 *  - Costo = el de los insumos AL MOMENTO DE VENDER (guardado en cada renglón), no el de hoy.
 *  - Cobrado = pagos verificados en el rango, por forma de pago, con su IGTF.
 *  - La ganancia, el costo y el margen solo los ve el propietario (el servidor no los envía a los demás).
 */
import { PAYMENT_KINDS, usdToBsCents, type Currency, type PaymentMethodKind } from '@mesaqr/shared';
import { prisma } from '../db.js';
import { badRequest } from '../http.js';

export const MAX_DIAS = 366;
const OFFSET = '-04:00'; // Venezuela no usa horario de verano

export const desdeDia = (d: string) => new Date(`${d}T00:00:00${OFFSET}`);
const diaDe = (date: Date) => new Date(date.getTime() - 4 * 3600_000).toISOString().slice(0, 10);
const horaDe = (date: Date) => new Date(date.getTime() - 4 * 3600_000).getUTCHours();
export const sumarDias = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);

export function validarRango(desde?: string, hasta?: string) {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  const hoy = diaDe(new Date());
  const d = desde && re.test(desde) ? desde : hoy;
  const h = hasta && re.test(hasta) ? hasta : d;
  if (h < d) throw badRequest('La fecha final no puede ser antes de la inicial');
  const dias = (Date.parse(h) - Date.parse(d)) / 86400_000 + 1;
  if (dias > MAX_DIAS) throw badRequest('El rango no puede pasar de un año');
  return { desde: d, hasta: h, dias };
}

export async function reporteVentas(tenantId: string, desde: string, hasta: string, conCostos: boolean) {
  const ini = desdeDia(desde);
  const fin = desdeDia(sumarDias(hasta, 1));
  const dias = (Date.parse(hasta) - Date.parse(desde)) / 86400_000 + 1;

  const [orders, payments, movs, shifts] = await Promise.all([
    prisma.order.findMany({
      where: { tenantId, createdAt: { gte: ini, lt: fin } },
      include: { items: true, table: { select: { name: true } } },
    }),
    prisma.payment.findMany({ where: { tenantId, status: 'VERIFIED', verifiedAt: { gte: ini, lt: fin } } }),
    prisma.cashMovement.findMany({ where: { tenantId, voided: false, createdAt: { gte: ini, lt: fin } } }),
    prisma.cashShift.findMany({ where: { tenantId, closedAt: { gte: ini, lt: fin } }, orderBy: { closedAt: 'desc' } }),
  ]);
  const validos = orders.filter((o) => o.status !== 'CANCELLED');
  const cancelados = orders.filter((o) => o.status === 'CANCELLED');

  const totalUsd = validos.reduce((s, o) => s + o.totalCents, 0);
  const totalBs = validos.reduce((s, o) => s + usdToBsCents(o.totalCents, o.rateBsCents), 0);
  const costo = validos.reduce((s, o) => s + o.items.reduce((a, i) => a + i.costCents, 0), 0);
  const vendidoConCosto = validos.reduce((s, o) => s + o.items.filter((i) => i.costCents > 0).reduce((a, i) => a + i.totalCents, 0), 0);
  const mesas = new Set(validos.map((o) => o.sessionId).filter(Boolean)).size;

  // por origen: QR del cliente vs mesonero
  const origen = (src: 'CUSTOMER' | 'WAITER') => {
    const l = validos.filter((o) => o.source === src);
    return { pedidos: l.length, totalUsdCents: l.reduce((s, o) => s + o.totalCents, 0) };
  };

  // día por día (rango de más de un día) y por hora
  const porDia = dias > 1
    ? Array.from({ length: dias }, (_, i) => sumarDias(desde, i)).map((fecha) => {
        const l = validos.filter((o) => diaDe(o.createdAt) === fecha);
        const v = l.reduce((s, o) => s + o.totalCents, 0);
        const c = l.reduce((s, o) => s + o.items.reduce((a, it) => a + it.costCents, 0), 0);
        return { fecha, pedidos: l.length, totalUsdCents: v, ...(conCostos ? { gananciaUsdCents: v - c } : {}) };
      })
    : [];
  const porHora = Array.from({ length: 24 }, (_, hora) => {
    const l = validos.filter((o) => horaDe(o.createdAt) === hora);
    return { hora, pedidos: l.length, totalUsdCents: l.reduce((s, o) => s + o.totalCents, 0) };
  });

  // más vendidos
  const prod = new Map<string, { productId: string; nombre: string; cantidad: number; vendido: number; costo: number }>();
  for (const o of validos) {
    for (const it of o.items) {
      const p = prod.get(it.productId) ?? { productId: it.productId, nombre: it.name, cantidad: 0, vendido: 0, costo: 0 };
      p.cantidad += it.qty;
      p.vendido += it.totalCents;
      p.costo += it.costCents;
      prod.set(it.productId, p);
    }
  }
  const masVendidos = [...prod.values()]
    .sort((a, b) => b.vendido - a.vendido || b.cantidad - a.cantidad)
    .slice(0, 10)
    .map((p) => ({
      productId: p.productId, nombre: p.nombre, cantidad: p.cantidad, vendidoUsdCents: p.vendido,
      ...(conCostos ? { gananciaUsdCents: p.costo > 0 ? p.vendido - p.costo : null } : {}),
    }));

  // cómo te pagaron
  const pagos = PAYMENT_KINDS.map((kind) => {
    const l = payments.filter((p) => p.kind === kind);
    return {
      kind,
      currency: (l[0]?.currency ?? 'USD') as Currency,
      count: l.length,
      amountCents: l.reduce((s, p) => s + p.amountCents + p.igtfCents, 0),
      appliedUsdCents: l.reduce((s, p) => s + p.appliedUsdCents, 0),
    };
  }).filter((p) => p.count > 0);
  const cobradoUsd = payments.reduce((s, p) => s + p.appliedUsdCents, 0);
  const igtfUsd = payments.filter((p) => p.currency === 'USD').reduce((s, p) => s + p.igtfCents, 0);

  // movimientos de caja
  const movMap = new Map<string, { type: string; currency: Currency; totalCents: number; count: number }>();
  for (const m of movs) {
    const k = `${m.type}:${m.currency}`;
    const x = movMap.get(k) ?? { type: m.type, currency: m.currency, totalCents: 0, count: 0 };
    x.totalCents += m.amountCents;
    x.count++;
    movMap.set(k, x);
  }

  // cancelaciones (con motivo y quién)
  const userIds = [...new Set(cancelados.map((o) => o.cancelledById).filter(Boolean))] as string[];
  const users = userIds.length ? await prisma.user.findMany({ where: { id: { in: userIds }, tenantId }, select: { id: true, name: true } }) : [];

  return {
    desde, hasta, dias,
    ventas: {
      pedidos: validos.length,
      totalUsdCents: totalUsd,
      totalBsCents: totalBs,
      mesasAtendidas: mesas,
      ticketPorMesaUsdCents: mesas ? Math.round(totalUsd / mesas) : 0,
      ticketPorPedidoUsdCents: validos.length ? Math.round(totalUsd / validos.length) : 0,
    },
    ...(conCostos
      ? {
          costos: {
            costoUsdCents: costo,
            gananciaUsdCents: totalUsd - costo,
            margenPct: totalUsd ? Math.round(((totalUsd - costo) / totalUsd) * 1000) / 10 : 0,
            // qué parte de lo vendido tiene costo cargado (receta enlazada al inventario)
            coberturaPct: totalUsd ? Math.round((vendidoConCosto / totalUsd) * 100) : 0,
          },
        }
      : {}),
    origen: { qr: origen('CUSTOMER'), mesonero: origen('WAITER') },
    porDia,
    porHora,
    masVendidos,
    cobrado: { totalUsdCents: cobradoUsd, igtfUsdCents: igtfUsd, pagos: pagos as { kind: PaymentMethodKind; currency: Currency; count: number; amountCents: number; appliedUsdCents: number }[] },
    cancelaciones: {
      pedidos: cancelados.length,
      totalUsdCents: cancelados.reduce((s, o) => s + o.totalCents, 0),
      lista: cancelados
        .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
        .slice(0, 20)
        .map((o) => ({
          number: o.number, mesa: o.table?.name ?? null, totalUsdCents: o.totalCents, motivo: o.cancelReason,
          por: users.find((u) => u.id === o.cancelledById)?.name ?? null, fecha: o.updatedAt.toISOString(),
        })),
    },
    movimientos: [...movMap.values()],
    turnos: shifts.map((s) => ({
      id: s.id, openedAt: s.openedAt.toISOString(), closedAt: s.closedAt!.toISOString(),
      // null = no se contó al cerrar
      diffUsdCents: s.countedUsdCents == null ? null : s.countedUsdCents - (s.expectedUsdCents ?? 0),
      diffBsCents: s.countedBsCents == null ? null : s.countedBsCents - (s.expectedBsCents ?? 0),
      note: s.note,
    })),
  };
}
