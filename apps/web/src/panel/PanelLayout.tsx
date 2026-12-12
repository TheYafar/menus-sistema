import { Suspense, useEffect, useRef, useState } from 'react';
import { NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { api, authApi, rutaEntrada, storage } from '../lib/api';
import { Ic, type IconName } from '../components/icons';
import { formatCents, ROLE_LABEL, type Role } from '@mesaqr/shared';
import { useAuth } from '../auth/AuthContext';
import { Toast } from '../components/ui';
import { Cargando } from '../components/Cargando';
import { Dialogos } from '../components/dialogo';
import { PanelProvider, usePanel } from './PanelContext';
import { useImpresionAutomatica } from './Impresora';
import { Llamados, useRecibeLlamados } from './Llamados';
import { probarPush, renovarPush, usePush, TEXTO_PUSH } from '../lib/push';
import { AvisoPedidos } from './AvisoPedidos';
import { precargarPestanas } from './precarga';
import { useSyncExternalStore } from 'react';
import { red$ } from '../lib/api';
import './panel.css';

const ADMIN: Role[] = ['OWNER', 'MANAGER'];
type Grupo = 'Servicio' | 'Administración' | 'KiosFood';
const TODOS: Role[] = ['OWNER', 'MANAGER', 'CASHIER', 'WAITER', 'KITCHEN', 'DRIVER'];
/** soloPlataforma: solo la ven los administradores de KiosFood (PLATFORM_ADMIN_EMAILS). */
export const TABS: { to: string; label: string; short: string; icon: IconName; grupo: Grupo; roles: Role[]; soloPlataforma?: boolean }[] = [
  { to: 'resumen', label: 'Resumen', short: 'Inicio', icon: 'home', grupo: 'Servicio', roles: [...ADMIN, 'CASHIER', 'WAITER'] },
  { to: 'sala', label: 'Sala', short: 'Sala', icon: 'table', grupo: 'Servicio', roles: [...ADMIN, 'CASHIER', 'WAITER'] },
  { to: 'cocina', label: 'Cocina', short: 'Cocina', icon: 'flame', grupo: 'Servicio', roles: [...ADMIN, 'KITCHEN'] },
  { to: 'delivery', label: 'Delivery y para llevar', short: 'Delivery', icon: 'bag', grupo: 'Servicio', roles: [...ADMIN, 'CASHIER'] },
  { to: 'entregas', label: 'Mis entregas', short: 'Entregas', icon: 'moto', grupo: 'Servicio', roles: ['DRIVER'] },
  { to: 'caja', label: 'Caja', short: 'Caja', icon: 'wallet', grupo: 'Servicio', roles: [...ADMIN, 'CASHIER'] },
  { to: 'historial', label: 'Historial de pedidos', short: 'Historial', icon: 'receipt', grupo: 'Servicio', roles: [...ADMIN, 'CASHIER'] },
  { to: 'reportes', label: 'Reportes', short: 'Reportes', icon: 'chart', grupo: 'Administración', roles: ADMIN },
  { to: 'menu', label: 'Menú y precios', short: 'Menú', icon: 'book', grupo: 'Administración', roles: ADMIN },
  { to: 'inventario', label: 'Inventario', short: 'Inventario', icon: 'box', grupo: 'Administración', roles: ADMIN },
  { to: 'mesas', label: 'Mesas y QR', short: 'Mesas', icon: 'qr', grupo: 'Administración', roles: ADMIN },
  { to: 'ajustes', label: 'Ajustes', short: 'Ajustes', icon: 'gear', grupo: 'Administración', roles: ADMIN },
  { to: 'plataforma', label: 'Negocios y planes', short: 'Negocios', icon: 'store', grupo: 'KiosFood', roles: TODOS, soloPlataforma: true },
];
const GRUPOS: Grupo[] = ['Servicio', 'Administración', 'KiosFood'];
const puedeVer = (t: (typeof TABS)[number], u: { role: Role; platformAdmin?: boolean } | null) => !!u && t.roles.includes(u.role) && (!t.soloPlataforma || !!u.platformAdmin);

/** Pantalla con la que entra cada rol después del login. */
export const HOME_TAB: Record<Role, string> = { OWNER: 'resumen', MANAGER: 'resumen', CASHIER: 'caja', WAITER: 'sala', KITCHEN: 'cocina', DRIVER: 'entregas' };
export const homeTabFor = (role: Role) => HOME_TAB[role];

const ROLE_STYLE: Record<Role, { c1: string; c2: string; icon: string; text: string }> = {
  OWNER: { c1: '#FFB020', c2: '#FF5A1F', icon: '👑', text: 'Ves todo el local: ventas, precios, costos y márgenes, inventario, caja y personal.' },
  MANAGER: { c1: '#FFB020', c2: '#FF5A1F', icon: '🧭', text: 'Manejas el menú y los precios, el inventario, la caja y el salón.' },
  CASHIER: { c1: '#9B7BFF', c2: '#5B3FE0', icon: '💳', text: 'Verifica los pagos que reportan las mesas y cobra en caja.' },
  WAITER: { c1: '#22C58B', c2: '#0A8F57', icon: '🍽️', text: 'Atiende los llamados de las mesas y toma pedidos.' },
  KITCHEN: { c1: '#FF7A45', c2: '#E5383B', icon: '👨‍🍳', text: 'Prepara las comandas y marca lo que se agota.' },
  DRIVER: { c1: '#3DA5FF', c2: '#1565D8', icon: '🛵', text: 'Lleva los pedidos de delivery y cobra al entregar.' },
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
  if (user && def && !puedeVer(def, user)) return <Navigate to={`/panel/${homeTabFor(user.role)}`} replace />;
  return <>{children}</>;
}

export function PanelLayout() {
  const { user, ready } = useAuth();
  if (!ready) return <Cargando pantalla />;
  if (!user) return <Navigate to={rutaEntrada()} replace />;
  return (
    <PanelProvider>
      <Shell />
    </PanelProvider>
  );
}

const DEMO_ROLES: [Role, string, string][] = [
  ['OWNER', 'Dueño', 'Ve todo: ventas, reportes, menú, inventario, caja y personal'],
  ['MANAGER', 'Encargado', 'Maneja el menú, el inventario, la caja y el salón'],
  ['WAITER', 'Mesonero', 'Su teléfono: llamados de las mesas, pedidos listos y tomar pedidos'],
  ['KITCHEN', 'Cocina', 'La pantalla de la cocina: comandas por estación'],
  ['CASHIER', 'Caja', 'Verifica pagos móviles, cobra y cierra la caja'],
  ['DRIVER', 'Repartidor', 'Sus entregas: dirección, mapa, llamar al cliente y marcar entregado'],
];

/** Barra de la demo: cambiar de rol y abrir el menú que ve el cliente al escanear el QR. */
/** Para el dueño: avisa cuando la prueba o el plan están por vencer o ya vencieron. */
function AvisoSuscripcion() {
  const [s, setS] = useState<{ estado: string | null; vence?: string; whatsapp?: string | null } | null>(null);
  const hoy = new Date().toISOString().slice(0, 10);
  const [oculto, setOculto] = useState(() => storage.get('kf.aviso-plan') === hoy);
  useEffect(() => { api<typeof s>('/tenant/suscripcion').then(setS).catch(() => {}); }, []);
  if (!s?.estado || !s.vence || oculto || s.estado === 'SUSPENDIDO') return null;
  const dias = Math.ceil((new Date(s.vence).getTime() - Date.now()) / 86400_000);
  if (s.estado !== 'VENCIDO' && dias > 5) return null;
  const fecha = new Date(s.vence).toLocaleDateString('es-VE', { day: 'numeric', month: 'long' });
  const texto = s.estado === 'VENCIDO'
    ? `Tu servicio venció el ${fecha}. Renuévalo para no perder el acceso.`
    : s.estado === 'PRUEBA' ? `Tu prueba gratis termina ${dias <= 0 ? 'hoy' : dias === 1 ? 'mañana' : `en ${dias} días`} (${fecha}).` : `Tu plan vence ${dias <= 0 ? 'hoy' : dias === 1 ? 'mañana' : `en ${dias} días`} (${fecha}).`;
  return (
    <div className={`aviso-plan ${s.estado === 'VENCIDO' ? 'vencido' : ''} noprint`} role="status">
      <span style={{ flex: 1, minWidth: 0 }}>{texto}</span>
      {s.whatsapp && <a className="btn sm ok" href={`https://wa.me/${s.whatsapp}?text=${encodeURIComponent('Hola, quiero pagar mi plan de KiosFood')}`} target="_blank" rel="noreferrer">Pagar por WhatsApp</a>}
      <button className="btn sm ghost" aria-label="Ocultar por hoy" onClick={() => { storage.set('kf.aviso-plan', hoy); setOculto(true); }}>✕</button>
    </div>
  );
}

function BarraDemo() {
  const { user, tenant, signIn } = useAuth();
  const { tables, show } = usePanel();
  const nav = useNavigate();
  const [cambiando, setCambiando] = useState<Role | null>(null);
  const qr = tables.find((t) => t.active)?.qrToken;
  const ver = async (role: Role) => {
    if (role === user?.role) return;
    setCambiando(role);
    try { signIn(await authApi.demoRol(role)); nav(`/panel/${HOME_TAB[role]}`); }
    catch (e) { show((e as Error).message, 'err'); }
    finally { setCambiando(null); }
  };
  const actual = DEMO_ROLES.find(([r]) => r === user?.role);
  // en el teléfono los roles se desplazan: que se vea siempre el que está activo
  const fila = useRef<HTMLDivElement>(null);
  useEffect(() => { fila.current?.querySelector('.on')?.scrollIntoView({ inline: 'center', block: 'nearest' }); }, [user?.role]);
  return (
    <div className="pdemo noprint" role="region" aria-label="Demo">
      <div className="pdemo-fila">
        <span className="pdemo-tag">DEMO</span>
        <span className="pdemo-txt">Ver como:</span>
        <div className="pdemo-roles" role="group" aria-label="Ver como" ref={fila}>
          {DEMO_ROLES.map(([r, nombre]) => (
            <button key={r} type="button" aria-pressed={user?.role === r} className={user?.role === r ? 'on' : ''} disabled={!!cambiando} onClick={() => ver(r)}>
              {cambiando === r ? '…' : nombre}
            </button>
          ))}
          {qr && <a href={`/m/${qr}`} target="_blank" rel="noreferrer" className="pdemo-cli"><Ic d="qr" size={15} /> Cliente (QR)</a>}
          {tenant && <a href={`/p/${tenant.slug}`} target="_blank" rel="noreferrer" className="pdemo-cli"><Ic d="bag" size={15} /> Pedir delivery</a>}
        </div>
        {/* sale de la demo y va al registro (si no, el registro lo mandaría de vuelta al panel) */}
        <button type="button" className="pdemo-crear" onClick={async () => { await authApi.logout().catch(() => {}); window.location.href = '/registro'; }}>Crear mi cuenta</button>
      </div>
      {actual && <div className="pdemo-sub">{actual[2]}. Es un restaurante de prueba solo para ti: toca, cambia y prueba lo que quieras (se borra en 24 horas).</div>}
    </div>
  );
}


function InterruptorLlamados({ recibe, setRecibe }: { recibe: boolean; setRecibe: (v: boolean) => void }) {
  const { user } = useAuth();
  const push = usePush();
  const { show } = usePanel();
  const [ocupado, setOcupado] = useState(false);
  const activar = async () => {
    try {
      const e = await push.activar({ llamados: true });
      if (e === 'activo') show('Listo: los llamados llegan aunque el teléfono esté bloqueado');
    } catch (e) { show(`No se pudieron activar los avisos del teléfono bloqueado (${(e as Error).message})`, 'err'); }
  };
  const cambiar = async () => {
    const n = !recibe;
    setRecibe(n);
    setOcupado(true);
    try {
      if (n) await activar();
      // si el dueño tiene "cada pedido nuevo" en este teléfono, se apagan solo los llamados
      else if (push.opciones?.pedidos) await push.ajustar({ llamados: false });
      else await push.desactivar();
    } finally { setOcupado(false); }
  };
  return (
    <div className="ll-toggle">
      <div className="ll-toggle-row" onClick={cambiar} role="presentation">
        <span><b>Avisos de las mesas en este equipo</b><span className="xs muted">{recibe ? 'Pantalla completa y sonido hasta atenderlos' : 'Solo una campana; se ven en Sala'}</span></span>
        <button type="button" role="switch" aria-checked={recibe} aria-label="Avisos de las mesas en este equipo" disabled={ocupado} className={`switch ${recibe ? 'on' : ''}`} onClick={(e) => { e.stopPropagation(); void cambiar(); }} />
      </div>
      {recibe && push.estado && (
        <div className={`ll-push ${push.estado === 'activo' ? 'ok' : ''}`}>
          <Ic d={push.estado === 'activo' ? 'check' : 'bell'} size={14} />
          <span>{TEXTO_PUSH[push.estado]}</span>
          {push.estado === 'inactivo' && <button className="btn sm" disabled={ocupado} onClick={async () => { setOcupado(true); try { await activar(); } finally { setOcupado(false); } }}>Activar</button>}
          {push.estado === 'activo' && <button className="btn sm ghost" onClick={() => probarPush().then(() => show('Enviado: debe llegar una notificación de prueba'), (e) => show((e as Error).message, 'err'))}>Probar</button>}
        </div>
      )}
      {user?.role === 'OWNER' && <AvisoPedidos recibe={recibe} />}
    </div>
  );
}


const Badge = ({ n }: { n?: number }) => (n ? <i className="nbadge">{n > 99 ? '99+' : n}</i> : null);

function Shell() {
  const { user, tenant, signOut } = useAuth();
  const { orders, calls, payments, lowStock, connected, soundOn, setSoundOn, toast } = usePanel();
  const { sinRed } = useSyncExternalStore(red$.subscribe, red$.get);
  const enLinea = connected && !sinRed;
  // si este equipo tiene la impresora de comandas en automático, imprime cada pedido nuevo
  useImpresionAutomatica(orders);
  const { pathname } = useLocation();
  const [mas, setMas] = useState(false);
  const [recibe, setRecibe] = useRecibeLlamados(user?.role);
  const modoLlamados = user?.role === 'KITCHEN' ? 'nada' : recibe ? 'completo' : 'suave';
  const badges: Record<string, number> = {
    resumen: orders.filter((o) => o.status === 'RECEIVED').length,
    sala: calls.length + orders.filter((o) => o.status === 'READY' && o.type === 'MESA').length,
    delivery: orders.filter((o) => o.type !== 'MESA' && (o.status === 'RECEIVED' || o.status === 'READY')).length,
    entregas: orders.filter((o) => o.type === 'DELIVERY' && (o.status === 'READY' || o.status === 'ON_THE_WAY') && (!o.externo?.driverId || o.externo.driverId === user?.id)).length,
    cocina: orders.filter((o) => o.status === 'RECEIVED' || o.status === 'PREPARING').length,
    caja: payments.length,
    inventario: lowStock,
  };
  const tabs = TABS.filter((t) => puedeVer(t, user));
  // las otras pestañas bajan en segundo plano: cambiar de pantalla es inmediato
  const claveTabs = tabs.map((t) => t.to).join(',');
  useEffect(() => { if (claveTabs) precargarPestanas(claveTabs.split(',')); }, [claveTabs]);
  const current = pathname.split('/')[2] ?? '';
  const actual = tabs.find((t) => t.to === current);
  const dark = current === 'cocina';
  // barra inferior del teléfono: hasta 5 botones; si hay más, 4 + "Más"
  const abajo = tabs.length <= 5 ? tabs : tabs.slice(0, 4);
  const extra = tabs.length <= 5 ? [] : tabs.slice(4);
  const enExtra = extra.some((t) => t.to === current);
  useEffect(() => { setMas(false); }, [pathname]);
  // si este equipo ya tenía avisos, quedan a nombre de quien entró
  useEffect(() => { void renovarPush(); }, [user?.id]);
  useEffect(() => { document.title = `${actual?.label ?? 'Panel'} · ${tenant?.name ?? 'KiosFood'}`; }, [actual, tenant?.name]);

  const tasa = <span className="pt-rate num" title="Tasa con la que se cobra hoy">{tenant?.rateBsCents ? <><span className="muted">Bs</span> {formatCents(tenant.rateBsCents)}</> : 'Sin tasa'}</span>;
  const sonido = (
    <button className="pt-icon" onClick={() => setSoundOn(!soundOn)} aria-label={soundOn ? 'Silenciar avisos' : 'Activar sonido de avisos'} title={soundOn ? 'Sonido de avisos: activado' : 'Sonido de avisos: apagado'}>
      <Ic d={soundOn ? 'bell' : 'bellOff'} size={20} />
    </button>
  );

  return (
    <div className={`pshell ${dark ? 'theme-dark' : ''}`}>
      {/* menú lateral (computadora / tablet horizontal) */}
      <aside className="pside noprint" aria-label="Menú principal">
        <div className="ps-brand">
          <span className="ps-logo">K</span>
          <div style={{ minWidth: 0 }}>
            <div className="ps-local">{tenant?.name}</div>
            <div className="ps-conn"><span className="conn" style={{ background: enLinea ? 'var(--teal)' : 'var(--red)' }} />{enLinea ? 'En línea' : 'Sin conexión…'}</div>
          </div>
        </div>
        <nav className="ps-nav">
          {GRUPOS.map((g) => {
            const items = tabs.filter((t) => t.grupo === g);
            if (!items.length) return null;
            return (
              <div key={g}>
                {tabs.length > 4 && <div className="ps-group">{g}</div>}
                {items.map((t) => (
                  <NavLink key={t.to} to={t.to} className="ps-item">
                    <span className="ps-ic"><Ic d={t.icon} size={20} /></span>{t.label}<Badge n={badges[t.to]} />
                  </NavLink>
                ))}
              </div>
            );
          })}
        </nav>
        {user?.role !== 'KITCHEN' && <InterruptorLlamados recibe={recibe} setRecibe={setRecibe} />}
        <div className="ps-user">
          <span className="ps-av">{user?.name.charAt(0).toUpperCase()}</span>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="b" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{user?.name}</div>
            <div className="sm muted">{user && ROLE_LABEL[user.role]}</div>
          </div>
          {sonido}
          <button className="pt-icon" onClick={signOut} aria-label="Cerrar sesión" title="Cerrar sesión"><Ic d="logout" size={20} /></button>
        </div>
      </aside>

      <div className="pmain">
        {tenant?.demo && <BarraDemo />}
        {user?.role === 'OWNER' && !tenant?.demo && <AvisoSuscripcion />}
        <header className="ptop noprint">
          <span className="pt-logo">K</span>
          <div className="pt-title">
            <div className="pt-h">{actual?.label ?? 'Panel'}</div>
            <div className="pt-sub"><span className="conn" style={{ background: enLinea ? 'var(--teal)' : 'var(--red)' }} />{tenant?.name}</div>
          </div>
          {tasa}
          <span className="pt-only-m">{sonido}</span>
        </header>
        <main className="pbody">
          {user && current === HOME_TAB[user.role] && <RoleBanner />}
          <Suspense fallback={<Cargando />}>
            <Outlet />
          </Suspense>
        </main>
      </div>

      {/* barra inferior (teléfono) */}
      <nav className="pbottom noprint" aria-label="Menú principal">
        {abajo.map((t) => (
          <NavLink key={t.to} to={t.to} className="pb-item">
            <span className="pb-ic"><Ic d={t.icon} size={22} /><Badge n={badges[t.to]} /></span>{t.short}
          </NavLink>
        ))}
        {extra.length > 0 ? (
          <button className={`pb-item ${enExtra ? 'active' : ''}`} onClick={() => setMas(true)} aria-haspopup="dialog">
            <span className="pb-ic"><Ic d="more" size={22} /><Badge n={extra.reduce((a, t) => a + (badges[t.to] ?? 0), 0)} /></span>Más
          </button>
        ) : (
          <button className="pb-item" onClick={() => setMas(true)} aria-haspopup="dialog">
            <span className="pb-ic"><span className="pb-av">{user?.name.charAt(0).toUpperCase()}</span></span>Cuenta
          </button>
        )}
      </nav>

      {mas && (
        <div className="pmas-bg noprint" onClick={() => setMas(false)}>
          <div className="pmas" role="dialog" aria-label="Más opciones" onClick={(e) => e.stopPropagation()}>
            <div className="pmas-grip" />
            {extra.length > 0 && <div className="pmas-grid">
              {extra.map((t) => (
                <NavLink key={t.to} to={t.to} className="pmas-item">
                  <span className="ps-ic"><Ic d={t.icon} size={22} /><Badge n={badges[t.to]} /></span>{t.label}
                </NavLink>
              ))}
            </div>}
            {user?.role !== 'KITCHEN' && <div style={{ marginTop: extra.length ? 12 : 0 }}><InterruptorLlamados recibe={recibe} setRecibe={setRecibe} /></div>}
            <div className="pmas-user">
              <span className="ps-av">{user?.name.charAt(0).toUpperCase()}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="b">{user?.name}</div>
                <div className="sm muted">{user && ROLE_LABEL[user.role]} · {tenant?.name}</div>
              </div>
              <button className="btn" onClick={signOut}><Ic d="logout" /> Salir</button>
            </div>
          </div>
        </div>
      )}
      <Llamados modo={modoLlamados} />
      <Toast toast={toast} />
      <Dialogos />
    </div>
  );
}
