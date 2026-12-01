import { Suspense } from 'react';
import { NavLink, Navigate, Outlet } from 'react-router-dom';
import { formatCents, ROLE_LABEL, type Role } from '@mesaqr/shared';
import { useAuth } from '../auth/AuthContext';
import { Toast } from '../components/ui';
import { PanelProvider, usePanel } from './PanelContext';
import './panel.css';

export const TABS: { to: string; label: string; roles: Role[] }[] = [
  { to: 'resumen', label: 'Resumen', roles: ['OWNER', 'MANAGER', 'CASHIER', 'WAITER'] },
  { to: 'sala', label: 'Sala', roles: ['OWNER', 'MANAGER', 'CASHIER', 'WAITER'] },
  { to: 'cocina', label: 'Cocina', roles: ['OWNER', 'MANAGER', 'CASHIER', 'KITCHEN'] },
  { to: 'menu', label: 'Menú', roles: ['OWNER', 'MANAGER'] },
  { to: 'mesas', label: 'Mesas y QR', roles: ['OWNER', 'MANAGER'] },
  { to: 'ajustes', label: 'Ajustes', roles: ['OWNER', 'MANAGER'] },
];

export function homeTabFor(role: Role) {
  return TABS.find((t) => t.roles.includes(role))?.to ?? 'resumen';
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
  const { orders, calls, connected, soundOn, setSoundOn, toast } = usePanel();
  const badges: Record<string, number> = {
    resumen: orders.filter((o) => o.status === 'RECEIVED').length,
    sala: calls.length,
    cocina: orders.filter((o) => o.status === 'RECEIVED' || o.status === 'PREPARING').length,
  };
  const tabs = TABS.filter((t) => user && t.roles.includes(user.role));
  return (
    <div>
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
        <Suspense fallback={<div className="empty" style={{ border: 0 }}>Cargando…</div>}>
          <Outlet />
        </Suspense>
      </main>
      <Toast toast={toast} />
    </div>
  );
}
