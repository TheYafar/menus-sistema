import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import './styles.css';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { BannerRed } from './components/BannerRed';
import { CustomerPage } from './customer/CustomerPage';
import { rutaEntrada } from './lib/api';
import { Cargando, SinPantallaEnBlanco, recargarPorVersion } from './components/Cargando';
import { PANTALLAS, precargarRutaActual } from './panel/precarga';

// la pantalla del panel que se abre empieza a bajar YA, junto con todo lo demás
precargarRutaActual(window.location.pathname);

// El panel y el login se cargan aparte: el teléfono del cliente solo descarga el menú.
const PedidoOnline = lazy(() => import('./customer/PedidoOnline').then((m) => ({ default: m.PedidoOnline })));
const Seguimiento = lazy(() => import('./customer/Seguimiento').then((m) => ({ default: m.Seguimiento })));
const LoginPage = lazy(() => import('./auth/AuthPages').then((m) => ({ default: m.LoginPage })));
const EquipoPage = lazy(() => import('./auth/AuthPages').then((m) => ({ default: m.EquipoPage })));
const OlvidePage = lazy(() => import('./auth/AuthPages').then((m) => ({ default: m.OlvidePage })));
const RestablecerPage = lazy(() => import('./auth/AuthPages').then((m) => ({ default: m.RestablecerPage })));
const NoEncontrada = lazy(() => import('./auth/AuthPages').then((m) => ({ default: m.NoEncontrada })));
const Terminos = lazy(() => import('./legal/Legal').then((m) => ({ default: m.Terminos })));
const Privacidad = lazy(() => import('./legal/Legal').then((m) => ({ default: m.Privacidad })));
const RegisterPage = lazy(() => import('./auth/AuthPages').then((m) => ({ default: m.RegisterPage })));
const PanelLayout = lazy(() => import('./panel/PanelLayout').then((m) => ({ default: m.PanelLayout })));
const RoleGate = lazy(() => import('./panel/PanelLayout').then((m) => ({ default: m.RoleGate })));
const Resumen = lazy(() => PANTALLAS.resumen().then((m) => ({ default: m.Resumen })));
const Sala = lazy(() => PANTALLAS.sala().then((m) => ({ default: m.Sala })));
const Cocina = lazy(() => PANTALLAS.cocina().then((m) => ({ default: m.Cocina })));
const MenuEditor = lazy(() => PANTALLAS.menu().then((m) => ({ default: m.MenuEditor })));
const Mesas = lazy(() => PANTALLAS.mesas().then((m) => ({ default: m.Mesas })));
const Caja = lazy(() => PANTALLAS.caja().then((m) => ({ default: m.Caja })));
const Inventario = lazy(() => PANTALLAS.inventario().then((m) => ({ default: m.Inventario })));
const Historial = lazy(() => PANTALLAS.historial().then((m) => ({ default: m.Historial })));
const Reportes = lazy(() => PANTALLAS.reportes().then((m) => ({ default: m.Reportes })));
const Plataforma = lazy(() => PANTALLAS.plataforma().then((m) => ({ default: m.Plataforma })));
const Delivery = lazy(() => PANTALLAS.delivery().then((m) => ({ default: m.Delivery })));
const Entregas = lazy(() => PANTALLAS.entregas().then((m) => ({ default: m.Entregas })));
const Ajustes = lazy(() => PANTALLAS.ajustes().then((m) => ({ default: m.Ajustes })));

function PanelHome() {
  const { user } = useAuth();
  if (!user) return <Navigate to={rutaEntrada()} replace />;
  // misma regla que HOME_TAB en PanelLayout (aquí para no cargar el panel antes de tiempo)
  const home = { OWNER: 'resumen', MANAGER: 'resumen', CASHIER: 'caja', WAITER: 'sala', KITCHEN: 'cocina', DRIVER: 'entregas' }[user.role];
  return <Navigate to={home} replace />;
}

// "/" no tiene portada: el que ya entró va a su panel y el que no, al login
function Inicio() {
  const { user } = useAuth();
  return <Navigate to={user ? '/panel' : rutaEntrada()} replace />;
}

const gate = (tab: string, el: React.ReactNode) => <RoleGate tab={tab}>{el}</RoleGate>;

// se actualizó el sistema con la página abierta y falta una parte de la versión vieja: recargar
window.addEventListener('vite:preloadError', (e) => { if (recargarPorVersion()) e.preventDefault(); });

// el service worker guarda la app para abrirla aunque se caiga el internet (y recibe los avisos push)
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {}); });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <BrowserRouter>
        <BannerRed />
        <SinPantallaEnBlanco>
        <Suspense fallback={<Cargando pantalla />}>
        <Routes>
          <Route path="/" element={<Inicio />} />
          <Route path="/m/:qrToken" element={<CustomerPage />} />
          <Route path="/p/:slug" element={<PedidoOnline />} />
          <Route path="/pedido/:token" element={<Seguimiento />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/registro" element={<RegisterPage />} />
          <Route path="/olvide" element={<OlvidePage />} />
          <Route path="/restablecer" element={<RestablecerPage />} />
          <Route path="/terminos" element={<Terminos />} />
          <Route path="/privacidad" element={<Privacidad />} />
          <Route path="/equipo" element={<EquipoPage />} />
          <Route path="/equipo/:slug" element={<EquipoPage />} />
          <Route path="/panel" element={<PanelLayout />}>
            <Route index element={<PanelHome />} />
            <Route path="resumen" element={gate('resumen', <Resumen />)} />
            <Route path="sala" element={gate('sala', <Sala />)} />
            <Route path="cocina" element={gate('cocina', <Cocina />)} />
            <Route path="caja" element={gate('caja', <Caja />)} />
            <Route path="historial" element={gate('historial', <Historial />)} />
            <Route path="reportes" element={gate('reportes', <Reportes />)} />
            <Route path="menu" element={gate('menu', <MenuEditor />)} />
            <Route path="inventario" element={gate('inventario', <Inventario />)} />
            <Route path="mesas" element={gate('mesas', <Mesas />)} />
            <Route path="delivery" element={gate('delivery', <Delivery />)} />
            <Route path="entregas" element={gate('entregas', <Entregas />)} />
            <Route path="ajustes" element={gate('ajustes', <Ajustes />)} />
            <Route path="plataforma" element={gate('plataforma', <Plataforma />)} />
          </Route>
          <Route path="*" element={<NoEncontrada />} />
        </Routes>
        </Suspense>
        </SinPantallaEnBlanco>
      </BrowserRouter>
    </AuthProvider>
  </StrictMode>,
);
