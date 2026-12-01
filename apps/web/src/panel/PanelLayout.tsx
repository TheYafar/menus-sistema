import { Suspense } from 'react';
import { NavLink, Navigate, Outlet, useLocation } from 'react-router-dom';
import { formatCents, ROLE_LABEL, type Role } from '@mesaqr/shared';
import { useAuth } from '../auth/AuthContext';
import { Toast } from '../components/ui';
import { PanelProvider, usePanel } from './PanelContext';
import './panel.css';

const ADMIN: Role[] = ['OWNER', 'MANAGER'];
export const TABS: { to: string; label: string; roles: Role[] }[] = [
  { to: 'resumen', label: 'Resumen', roles: [...ADMIN, 'CASHIER', 'WAITER'] },
  { to: 'sala', label: 'Sala', roles: [...ADMIN, 'CASHIER', 'WAITER'] },
  { to: 'cocina', label: 'Cocina', roles: [...ADMIN, 'KITCHEN'] },
  { to: 'caja', label: 'Caja', roles: [...ADMIN, 'CASHIER'] },
  { to: 'reportes', label: 'Reportes', roles: ADMIN },
  { to: 'menu', label: 'Menú y precios', roles: ADMIN },
  { to: 'inventario', label: 'Inventario', roles: ADMIN },
  { to: 'mesas', label: 'Mesas y QR', roles: ADMIN },
  { to: 'ajustes', label: 'Ajustes', roles: ADMIN },
];

/** Pantalla con la que entra cada rol después del login. */
export const HOME_TAB: Record<Role, string> = { OWNER: 'resumen', MANAGER: 'resumen', CASHIER: 'caja', WAITER: 'sala', KITCHEN: 'cocina' };
export const homeTabFor = (role: Role) => HOME_TAB[role];

const ROLE_STYLE: Record<Role, { c1: string; c2: string; icon: string; text: string }> = {
  OWNER: { c1: '#FFB020', c2: '#FF5A1F', icon: '👑', text: 'Ves todo el local: ventas, precios, costos y márgenes, inventario, caja y personal.' },
  MANAGER: { c1: '#FFB020', c2: '#FF5A1F', icon: '🧭', text: 'Manejas el menú y los precios, el inventario, la caja y el salón.' },
  CASHIER: { c1: '#9B7BFF', c2: '#5B3FE0', icon: '💳', text: 'Verifica los pagos que reportan las mesas y cobra en caja.' },
  WAITER: { c1: '#22C58B', c2: '#0A8F57', icon: '🍽️', text: 'Atiende los llamados de las mesas y toma pedidos.' },
  KITCHEN: { c1: '#FF7A45', c2: '#E5383B', icon: '👨‍🍳', text: 'Prepara las comandas y marca lo que se agota.' },
};

function RoleBanner() {
  const { user } = useAuth();
  if (!user) return null;
  const st = ROLE_STYLE[user.role];
  const hour = new Date().getHours();
  const hi = hour < 12 ? 'Buenos días' : hour < 19 ? 'Buenas tardes' : 'Buenas noches';
  return (
    <div className="role-banner noprint" style={{ ['--rc1' as string]: st.c1, ['--rc2' as string]: st.c2 }}>
      <div className="ic">{st.icon}</div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 17, fontWeight: 800 }}>{hi}, {user.name.split(' ')[0]}</div>
        <div style={{ fontSize: 13, opacity: .92 }}>Entraste como <b>{ROLE_LABEL[user.role]}</b> · {st.text}</div>
      </div>
    </div>
  );
}

/** Protege una pestaña según el rol del usuario. */
export function RoleGate({ tab, children }: { tab: string; children: React.ReactNode }) {
  const { user } = useAuth();
  const def = TABS.find((t) => t.to === tab);
  if (user && def && !def.roles.includes(user.role)) return <Navigate to={`/panel/${homeTabFor(user.role)}`} replace />;
  return <>{children}</>;
}

export function PanelLayout() {
  const { user, ready } = useAuth();
  if (!ready) return <div className="empty" style={{ margin: 20, border: 0 }}>Cargando…</div>;
  if (!user) return <Navigate to="/login" replace />;
  return (
    <PanelProvider>
      <Shell />
    </PanelProvider>
  );
}

function Shell() {
  const { user, tenant, signOut } = useAuth();
  const { orders, calls, payments, lowStock, connected, soundOn, setSoundOn, toast } = usePanel();
  const { pathname } = useLocation();
  const badges: Record<string, number> = {
    resumen: orders.filter((o) => o.status === 'RECEIVED').length,
    sala: calls.length,
    cocina: orders.filter((o) => o.status === 'RECEIVED' || o.status === 'PREPARING').length,
    caja: payments.length,
    inventario: lowStock,
  };
  const tabs = TABS.filter((t) => user && t.roles.includes(user.role));
  const current = pathname.split('/')[2] ?? '';
  const dark = current === 'cocina';
  return (
    <div className={dark ? 'theme-dark' : ''}>
      <header className="ptop noprint">
        <div className="local" title={connected ? 'Conectado en tiempo real' : 'Reconectando…'}>
          <span className="conn" style={{ background: connected ? 'var(--teal)' : 'var(--red)' }} />
          TU LOCAL
        </div>
        <div className="sb" style={{ fontSize: 14, maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{tenant?.name}</div>
        <nav className="tabs">
          {tabs.map((t) => (
            <NavLink key={t.to} to={t.to}>
              {t.label}
              {badges[t.to] ? <i>{badges[t.to]}</i> : null}
            </NavLink>
          ))}
        </nav>
        <div className="spacer" />
        <div className="chip"><span className="muted">Tasa</span><b className="num">{tenant?.rateBsCents ? `Bs ${formatCents(tenant.rateBsCents)}` : 'sin tasa'}</b></div>
        <button className="chip" onClick={() => setSoundOn(!soundOn)} title="Sonido de avisos">{soundOn ? '🔔' : '🔕'}</button>
        <div className="chip">
          <b>{user?.name.split(' ')[0]}</b><span className="dim">{user && ROLE_LABEL[user.role]}</span>
          <button className="btn ghost sm" style={{ padding: '0 4px' }} onClick={signOut}>Salir</button>
        </div>
      </header>
      {!connected && <div className="noprint" style={{ background: 'var(--red-bg)', color: 'var(--red)', textAlign: 'center', padding: 6, fontSize: 12, fontWeight: 700 }}>Sin conexión en tiempo real · reconectando…</div>}
      <main className="pbody">
        {user && current === HOME_TAB[user.role] && <RoleBanner />}
        <Suspense fallback={<div className="empty" style={{ border: 0 }}>Cargando…</div>}>
          <Outlet />
        </Suspense>
      </main>
      <Toast toast={toast} />
    </div>
  );
}
