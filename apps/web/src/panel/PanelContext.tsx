import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { EVENTS, PAYMENT_METHODS, fmtUsd, type CategoryDTO, type InventoryItemDTO, type OrderDTO, type PaymentDTO, type Role, type ServiceCallDTO, type TableDTO } from '@mesaqr/shared';
import { api } from '../lib/api';
import { useData, useRealtime, useToast } from '../lib/hooks';
import { desbloquearConPrimerToque, sonar } from '../lib/alarma';
import { useAuth } from '../auth/AuthContext';

export type MenuCategory = CategoryDTO & { active: boolean; sortOrder: number };

interface PanelData {
  orders: OrderDTO[];
  calls: ServiceCallDTO[];
  tables: TableDTO[];
  menu: MenuCategory[];
  /** Pagos por verificar (solo roles de caja) */
  payments: PaymentDTO[];
  inventory: InventoryItemDTO[];
  lowStock: number;
  connected: boolean;
  soundOn: boolean;
  setSoundOn: (v: boolean) => void;
  reloadOrders: () => Promise<void>;
  reloadCalls: () => Promise<void>;
  reloadTables: () => Promise<void>;
  reloadMenu: () => Promise<void>;
  reloadPayments: () => Promise<void>;
  reloadInventory: () => Promise<void>;
  /** IDs de pedidos/llamados recién llegados (para resaltarlos) */
  fresh: Set<string>;
  toast: ReturnType<typeof useToast>['toast'];
  show: ReturnType<typeof useToast>['show'];
}

const Ctx = createContext<PanelData | null>(null);
// siempre la MISMA lista vacía: una nueva en cada render hacía que las pantallas recargaran sin razón
const VACIO: never[] = [];

/**
 * Llama a `recargar` cuando cambia alguno de estos datos del panel (llegó un pedido, un pago…),
 * pero NO al abrir la pantalla ni cuando esos datos terminan de cargar por primera vez: la
 * pantalla ya pidió lo suyo al abrirse y no hace falta pedirlo dos o tres veces.
 */
export function useAlCambiar(valores: unknown[], recargar: () => void) {
  const antes = useRef(valores);
  useEffect(() => {
    const cambio = valores.some((v, i) => v !== antes.current[i] && antes.current[i] !== VACIO);
    antes.current = valores;
    if (cambio) recargar();
  }, valores); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Datos en vivo del local, compartidos por todas las pestañas del panel. */
export function PanelProvider({ children }: { children: ReactNode }) {
  const { signOut, user } = useAuth();
  const can = (...roles: Role[]) => !!user && roles.includes(user.role);
  const isCash = can('OWNER', 'MANAGER', 'CASHIER');
  const isInv = can('OWNER', 'MANAGER');
  const orders = useData(() => api<OrderDTO[]>('/orders?scope=active'), []);
  const calls = useData(() => api<ServiceCallDTO[]>('/calls'), []);
  const tables = useData(() => api<TableDTO[]>('/tables'), []);
  const menu = useData(() => api<MenuCategory[]>('/menu'), []);
  const payments = useData(() => (isCash ? api<PaymentDTO[]>('/payments?status=REPORTED') : Promise.resolve([] as PaymentDTO[])), [isCash]);
  const inventory = useData(() => (isInv ? api<InventoryItemDTO[]>('/inventory') : Promise.resolve([] as InventoryItemDTO[])), [isInv]);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [soundOn, setSoundOn] = useState(true);
  const { toast, show } = useToast();
  // entregas que el repartidor ya sabe que son suyas (para avisarle solo de las nuevas)
  const asignadas = useRef<Set<string>>(new Set());
  useEffect(() => {
    for (const o of orders.data ?? []) if (o.externo?.driverId && o.externo.driverId === user?.id) asignadas.current.add(o.id);
  }, [orders.data, user?.id]);

  const markFresh = (id: string) => {
    setFresh((s) => new Set(s).add(id));
    setTimeout(() => setFresh((s) => { const n = new Set(s); n.delete(id); return n; }), 15000);
  };

  // el audio del teléfono se activa con el primer toque en la pantalla
  useEffect(() => desbloquearConPrimerToque(), []);

  const connected = useRealtime({ staff: !!user }, (event, payload) => {
    switch (event) {
      case EVENTS.orderNew: {
        const o = payload as OrderDTO;
        markFresh(o.id);
        // al repartidor solo le interesan los delivery (y se entera cuando estén listos)
        if (user?.role !== 'DRIVER') {
          if (soundOn) sonar('pedido');
          show(o.type === 'MESA' ? `Nuevo pedido #${o.number} · ${o.tableName ?? ''}` : `Nuevo pedido ${o.type === 'DELIVERY' ? 'delivery' : 'para retirar'} #${o.number} · ${o.externo?.customerName ?? ''}`, 'info');
        }
        orders.reload();
        break;
      }
      case EVENTS.orderUpdated: {
        const o = payload as OrderDTO;
        // la cocina terminó: le suena SOLO a quien lo lleva — el mesonero (mesa), el repartidor
        // (delivery: el asignado, o todos si no tiene) o caja (retiro en el local).
        // Al dueño y al encargado no les suena: lo ven en Sala o en Delivery.
        const mio = o.externo?.driverId === user?.id;
        if (o.status === 'READY') {
          markFresh(o.id);
          const lleva =
            (o.type === 'MESA' && user?.role === 'WAITER') ||
            (o.type === 'DELIVERY' && user?.role === 'DRIVER' && (!o.externo?.driverId || mio)) ||
            (o.type === 'RETIRO' && user?.role === 'CASHIER');
          if (lleva) {
            if (soundOn) sonar('listo');
            show(o.type === 'MESA' ? `Listo para llevar: ${o.tableName ?? 'Para llevar'} · #${o.number}`
              : o.type === 'DELIVERY' ? `Listo para salir: #${o.number} · ${o.externo?.customerName ?? ''}`
              : `Listo para entregar en el mostrador: #${o.number} · ${o.externo?.customerName ?? ''}`, 'info');
          }
        }
        // al repartidor: le asignaron una entrega nueva
        if (user?.role === 'DRIVER' && mio && !asignadas.current.has(o.id) && o.status !== 'DELIVERED' && o.status !== 'CANCELLED') {
          asignadas.current.add(o.id);
          markFresh(o.id);
          if (o.status !== 'READY') {
            if (soundOn) sonar('listo');
            show(`Te asignaron la entrega #${o.number} · ${o.externo?.customerName ?? ''}`, 'info');
          }
        }
        orders.reload();
        break;
      }
      case EVENTS.callNew: {
        const c = payload as ServiceCallDTO;
        markFresh(c.id);
        // el sonido de los llamados lo maneja <Llamados> según el rol y el equipo
        show(c.kind === 'BILL' ? `${c.tableName} pidió la cuenta` : `${c.tableName} llamó al mesonero`, 'info');
        calls.reload();
        break;
      }
      case EVENTS.callUpdated:
        calls.reload();
        break;
      case EVENTS.tableUpdated:
        tables.reload();
        break;
      case EVENTS.menuUpdated:
        menu.reload();
        break;
      case EVENTS.paymentNew: {
        const p = payload as PaymentDTO;
        markFresh(p.id);
        if (isCash) {
          if (soundOn) sonar('pago');
          show(`${p.tableName} reportó ${PAYMENT_METHODS[p.kind].label} · ${fmtUsd(p.appliedUsdCents)}`, 'info');
        }
        payments.reload();
        break;
      }
      case EVENTS.paymentUpdated:
        payments.reload(); tables.reload();
        break;
      case EVENTS.inventoryUpdated:
        inventory.reload();
        break;
      case 'reconnect':
        orders.reload(); calls.reload(); tables.reload(); menu.reload(); payments.reload(); inventory.reload();
        break;
      case 'unauthorized':
        signOut();
        break;
    }
  });

  return (
    <Ctx.Provider value={{
      orders: orders.data ?? VACIO, calls: calls.data ?? VACIO, tables: tables.data ?? VACIO, menu: menu.data ?? VACIO,
      payments: payments.data ?? VACIO, inventory: inventory.data ?? VACIO,
      lowStock: (inventory.data ?? VACIO).filter((i) => i.active && i.stockMilli <= i.minStockMilli).length,
      reloadPayments: payments.reload, reloadInventory: inventory.reload,
      connected, soundOn, setSoundOn,
      reloadOrders: orders.reload, reloadCalls: calls.reload, reloadTables: tables.reload, reloadMenu: menu.reload,
      fresh, toast, show,
    }}>
      {children}
    </Ctx.Provider>
  );
}

export function usePanel() {
  const c = useContext(Ctx);
  if (!c) throw new Error('usePanel fuera de PanelProvider');
  return c;
}
