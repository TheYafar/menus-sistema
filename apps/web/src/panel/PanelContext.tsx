import { createContext, useContext, useState, type ReactNode } from 'react';
import { EVENTS, type CategoryDTO, type OrderDTO, type ServiceCallDTO, type TableDTO } from '@mesaqr/shared';
import { api } from '../lib/api';
import { beep, useData, useRealtime, useToast } from '../lib/hooks';
import { useAuth } from '../auth/AuthContext';

export type MenuCategory = CategoryDTO & { active: boolean; sortOrder: number };

interface PanelData {
  orders: OrderDTO[];
  calls: ServiceCallDTO[];
  tables: TableDTO[];
  menu: MenuCategory[];
  connected: boolean;
  soundOn: boolean;
  setSoundOn: (v: boolean) => void;
  reloadOrders: () => Promise<void>;
  reloadCalls: () => Promise<void>;
  reloadTables: () => Promise<void>;
  reloadMenu: () => Promise<void>;
  /** IDs de pedidos/llamados recién llegados (para resaltarlos) */
  fresh: Set<string>;
  toast: ReturnType<typeof useToast>['toast'];
  show: ReturnType<typeof useToast>['show'];
}

const Ctx = createContext<PanelData | null>(null);

/** Datos en vivo del local, compartidos por todas las pestañas del panel. */
export function PanelProvider({ children }: { children: ReactNode }) {
  const { token, signOut } = useAuth();
  const orders = useData(() => api<OrderDTO[]>('/orders?scope=active'), []);
  const calls = useData(() => api<ServiceCallDTO[]>('/calls'), []);
  const tables = useData(() => api<TableDTO[]>('/tables'), []);
  const menu = useData(() => api<MenuCategory[]>('/menu'), []);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [soundOn, setSoundOn] = useState(true);
  const { toast, show } = useToast();

  const markFresh = (id: string) => {
    setFresh((s) => new Set(s).add(id));
    setTimeout(() => setFresh((s) => { const n = new Set(s); n.delete(id); return n; }), 15000);
  };

  const connected = useRealtime({ token }, (event, payload) => {
    switch (event) {
      case EVENTS.orderNew: {
        const o = payload as OrderDTO;
        markFresh(o.id);
        if (soundOn) beep(2);
        show(`Nuevo pedido #${o.number} · ${o.tableName ?? ''}`, 'info');
        orders.reload();
        break;
      }
      case EVENTS.orderUpdated:
        orders.reload();
        break;
      case EVENTS.callNew: {
        const c = payload as ServiceCallDTO;
        markFresh(c.id);
        if (soundOn) beep(3);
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
      case 'reconnect':
        orders.reload(); calls.reload(); tables.reload(); menu.reload();
        break;
      case 'unauthorized':
        signOut();
        break;
    }
  });

  return (
    <Ctx.Provider value={{
      orders: orders.data ?? [], calls: calls.data ?? [], tables: tables.data ?? [], menu: menu.data ?? [],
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
