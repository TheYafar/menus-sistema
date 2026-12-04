import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom';
import './styles.css';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { BannerRed } from './components/BannerRed';
import { CustomerPage } from './customer/CustomerPage';

// El panel y el login se cargan aparte: el teléfono del cliente solo descarga el menú.
const PedidoOnline = lazy(() => import('./customer/PedidoOnline').then((m) => ({ default: m.PedidoOnline })));
const Seguimiento = lazy(() => import('./customer/Seguimiento').then((m) => ({ default: m.Seguimiento })));
const LoginPage = lazy(() => import('./auth/AuthPages').then((m) => ({ default: m.LoginPage })));
const RegisterPage = lazy(() => import('./auth/AuthPages').then((m) => ({ default: m.RegisterPage })));
const PanelLayout = lazy(() => import('./panel/PanelLayout').then((m) => ({ default: m.PanelLayout })));
const RoleGate = lazy(() => import('./panel/PanelLayout').then((m) => ({ default: m.RoleGate })));
const Resumen = lazy(() => import('./panel/Resumen').then((m) => ({ default: m.Resumen })));
const Sala = lazy(() => import('./panel/Sala').then((m) => ({ default: m.Sala })));
const Cocina = lazy(() => import('./panel/Cocina').then((m) => ({ default: m.Cocina })));
const MenuEditor = lazy(() => import('./panel/MenuEditor').then((m) => ({ default: m.MenuEditor })));
const Mesas = lazy(() => import('./panel/Mesas').then((m) => ({ default: m.Mesas })));
const Caja = lazy(() => import('./panel/Caja').then((m) => ({ default: m.Caja })));
const Inventario = lazy(() => import('./panel/Inventario').then((m) => ({ default: m.Inventario })));
const Reportes = lazy(() => import('./panel/Reportes').then((m) => ({ default: m.Reportes })));
const Plataforma = lazy(() => import('./panel/Plataforma').then((m) => ({ default: m.Plataforma })));
const Delivery = lazy(() => import('./panel/Delivery').then((m) => ({ default: m.Delivery })));
const Entregas = lazy(() => import('./panel/Entregas').then((m) => ({ default: m.Entregas })));
const Ajustes = lazy(() => import('./panel/Ajustes').then((m) => ({ default: m.Ajustes })));

function PanelHome() {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  // misma regla que HOME_TAB en PanelLayout (aquí para no cargar el panel antes de tiempo)
  const home = { OWNER: 'resumen', MANAGER: 'resumen', CASHIER: 'caja', WAITER: 'sala', KITCHEN: 'cocina', DRIVER: 'entregas' }[user.role];
  return <Navigate to={home} replace />;
}

function Landing() {
  return (
    <div className="auth-wrap">
      <div className="auth-card" style={{ maxWidth: 520 }}>
        <div className="brand" style={{ marginBottom: 18 }}><span className="brand-mark">K</span>KiosFood</div>
        <h1 style={{ fontSize: 28, letterSpacing: '-.03em', lineHeight: 1.15 }}>Todo tu local, <span style={{ color: 'var(--accent)' }}>en una sola pantalla.</span></h1>
        <p className="muted" style={{ marginTop: 10 }}>Tus clientes escanean el QR de la mesa, piden desde el celular quitando o agregando lo que quieran, y la cocina lo recibe al instante. Precios en $ y Bs con la tasa del día.</p>
        <div className="row" style={{ marginTop: 20, gap: 10 }}>
          <Link className="btn primary lg" to="/registro">Registrar mi negocio</Link>
          <Link className="btn lg" to="/login">Entrar</Link>
        </div>
      </div>
    </div>
  );
}

const gate = (tab: string, el: React.ReactNode) => <RoleGate tab={tab}>{el}</RoleGate>;

// el service worker guarda la app para abrirla aunque se caiga el internet (y recibe los avisos push)
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {}); });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <BrowserRouter>
        <BannerRed />
        <Suspense fallback={<div className="empty" style={{ margin: 20, border: 0 }}>Cargando…</div>}>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/m/:qrToken" element={<CustomerPage />} />
          <Route path="/p/:slug" element={<PedidoOnline />} />
          <Route path="/pedido/:token" element={<Seguimiento />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/registro" element={<RegisterPage />} />
          <Route path="/panel" element={<PanelLayout />}>
            <Route index element={<PanelHome />} />
            <Route path="resumen" element={gate('resumen', <Resumen />)} />
            <Route path="sala" element={gate('sala', <Sala />)} />
            <Route path="cocina" element={gate('cocina', <Cocina />)} />
            <Route path="caja" element={gate('caja', <Caja />)} />
            <Route path="reportes" element={gate('reportes', <Reportes />)} />
            <Route path="menu" element={gate('menu', <MenuEditor />)} />
            <Route path="inventario" element={gate('inventario', <Inventario />)} />
            <Route path="mesas" element={gate('mesas', <Mesas />)} />
            <Route path="delivery" element={gate('delivery', <Delivery />)} />
            <Route path="entregas" element={gate('entregas', <Entregas />)} />
            <Route path="ajustes" element={gate('ajustes', <Ajustes />)} />
            <Route path="plataforma" element={gate('plataforma', <Plataforma />)} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
      </BrowserRouter>
    </AuthProvider>
  </StrictMode>,
);
