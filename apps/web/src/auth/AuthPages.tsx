import { useEffect, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { ApiError, api, authApi } from '../lib/api';
import { Arepa, Hamburguesa, Jugo, Papas, Pizza } from './Comidas';
import { useAuth } from './AuthContext';

/* ---------- íconos (trazo, sin librerías) ---------- */
const P = {
  mail: 'M4 6h16v12H4zM4 7l8 6 8-6',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20a7.5 7.5 0 0 1 15 0',
  store: 'M4 9l1.5-5h13L20 9M4 9h16M4 9a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0M5.5 12v8h13v-8M10 20v-5h4v5',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  eyeOff: 'M3 3l18 18M10.6 6a9.6 9.6 0 0 1 1.4-.1C18 5.9 21.5 12 21.5 12a17 17 0 0 1-2.6 3.3M6.4 6.9C3.9 8.6 2.5 12 2.5 12S6 18.5 12 18.5c1.7 0 3.2-.5 4.4-1.2M9.9 9.9a3 3 0 0 0 4.2 4.2',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2v2h-2zM14 18h2v2h-2zM18 18h2v2h-2zM16 16h2v2h-2z',
  flame: 'M12 21a6 6 0 0 0 6-6c0-3.5-2.5-5.5-3.5-8.5C13 8 12.5 9.5 12 11c-1-1-1.5-2.5-1.5-4C8 9 6 11.5 6 15a6 6 0 0 0 6 6z',
  wallet: 'M4 7h15v12H4zM4 7l11-3v3M15 13h4',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  shield: 'M12 3l7 3v5c0 5-3 8.5-7 10-4-1.5-7-5-7-10V6z',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  chat: 'M4 19.5l1.3-4A8 8 0 1 1 8.6 19zM9 9.5c0 3 2.5 5.5 5.5 5.5l1.2-1.4-2-1-.9.8a4 4 0 0 1-2.2-2.2l.8-.9-1-2z',
};
function Ic({ d, size = 18 }: { d: keyof typeof P; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={P[d]} />
    </svg>
  );
}

const VENTAJAS: { icon: keyof typeof P; titulo: string; texto: string }[] = [
  { icon: 'qr', titulo: 'Piden desde la mesa', texto: 'Escanean el QR, quitan o agregan ingredientes y el pedido llega solo.' },
  { icon: 'flame', titulo: 'La cocina, al instante', texto: 'Cada pedido aparece en la pantalla de cocina con sus notas para el chef.' },
  { icon: 'wallet', titulo: 'Cobra en Bs y $', texto: 'Pago móvil, Zelle, Binance, punto o efectivo, con la tasa del BCV del día.' },
];

/** WhatsApp de soporte de la plataforma (se configura en el servidor con SUPPORT_WHATSAPP). */
function useWhatsapp() {
  const [n, setN] = useState<string | null>(null);
  useEffect(() => { api<{ whatsapp: string | null }>('/public/plataforma', { auth: false }).then((r) => setN(r.whatsapp)).catch(() => {}); }, []);
  return n;
}
const linkWs = (n: string, texto: string) => `https://wa.me/${n}?text=${encodeURIComponent(texto)}`;
/** 584121234567 → +58 412-123-4567 */
const verNumero = (n: string) => (n.startsWith('58') && n.length === 12 ? `+58 ${n.slice(2, 5)}-${n.slice(5, 8)}-${n.slice(8)}` : `+${n}`);

function BotonWhatsapp({ numero, texto, children }: { numero: string; texto: string; children: ReactNode }) {
  return (
    <a className="ak-ws" href={linkWs(numero, texto)} target="_blank" rel="noopener noreferrer">
      <span className="ak-ws-ic"><Ic d="chat" size={20} /></span>
      <span>{children}<small>WhatsApp · {verNumero(numero)}</small></span>
    </a>
  );
}

/** Platos que flotan en la franja de color. */
function Platos({ cual }: { cual: 'top' | 'side' }) {
  const lista = cual === 'top' ? [Hamburguesa, Pizza, Arepa, Jugo] : [Hamburguesa, Arepa, Pizza, Papas, Jugo];
  return (
    <div className={`ak-food ${cual}`} aria-hidden>
      {lista.map((C, i) => <span key={i} className={`ak-plate p${i}`}><C /></span>)}
    </div>
  );
}

function Logo({ size = 44 }: { size?: number }) {
  return <span className="ak-logo" style={{ width: size, height: size, fontSize: size * 0.48 }}>K</span>;
}

function Reloj() {
  const [ahora, setAhora] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setAhora(new Date()), 30_000); return () => clearInterval(t); }, []);
  const dia = ahora.toLocaleDateString('es-VE', { weekday: 'long', day: 'numeric', month: 'long' });
  return (
    <div>
      <div className="ak-clock num">{ahora.toLocaleTimeString('es-VE', { hour: 'numeric', minute: '2-digit' })}</div>
      <div className="ak-date">{dia.charAt(0).toUpperCase() + dia.slice(1)}</div>
    </div>
  );
}

/** Estructura común: panel de marca (computadora) o franja de color (teléfono) + formulario. */
function AuthShell({ titulo, whatsapp, children }: { titulo: string; whatsapp: string | null; children: ReactNode }) {
  useEffect(() => { document.title = `${titulo} · KiosFood`; }, [titulo]);
  return (
    <div className="ak">
      <aside className="ak-side">
        <div className="ak-blob a" /><div className="ak-blob b" />
        <Platos cual="side" />
        <div className="ak-brand"><Logo /><div><div className="ak-name">KiosFood</div><div className="ak-tag">Menú QR · Pedidos · Caja</div></div></div>
        <div className="ak-pitch">
          <h2>Tu restaurante,<br />al ritmo de la cocina.</h2>
          <ul>
            {VENTAJAS.map((v) => (
              <li key={v.titulo}>
                <span className="ak-vic"><Ic d={v.icon} size={20} /></span>
                <span><b>{v.titulo}</b><span>{v.texto}</span></span>
              </li>
            ))}
          </ul>
        </div>
        <div className="ak-bottom">
          <Reloj />
          {whatsapp && <a className="ak-ws-side" href={linkWs(whatsapp, 'Hola, quiero saber más de KiosFood para mi restaurante')} target="_blank" rel="noopener noreferrer"><Ic d="chat" size={18} /> {verNumero(whatsapp)}</a>}
        </div>
      </aside>

      <main className="ak-main">
        <header className="ak-top">
          <Logo size={40} />
          <div><div className="ak-name">KiosFood</div><div className="ak-tag">Tu restaurante, al ritmo de la cocina</div></div>
          <Platos cual="top" />
        </header>
        <div className="ak-sheet">
          <div className="ak-form">{children}</div>
        </div>
      </main>
    </div>
  );
}

/** Campo con ícono a la izquierda (y, si se pasa, un botón a la derecha). */
function Campo({ id, label, icon, hint, end, children }: { id: string; label: string; icon: keyof typeof P; hint?: ReactNode; end?: ReactNode; children: ReactNode }) {
  return (
    <div className="ak-field">
      <label htmlFor={id}>{label}</label>
      <div className="ak-control">
        <span className="ak-ic"><Ic d={icon} /></span>
        {children}
        {end}
      </div>
      {hint}
    </div>
  );
}

/** Contraseña con "ver / ocultar" y aviso de mayúsculas activadas. */
function Clave({ id, label, value, onChange, nueva, hint }: { id: string; label: string; value: string; onChange: (v: string) => void; nueva?: boolean; hint?: ReactNode }) {
  const [ver, setVer] = useState(false);
  const [mayus, setMayus] = useState(false);
  const teclas = (e: KeyboardEvent) => setMayus(e.getModifierState?.('CapsLock') ?? false);
  return (
    <Campo id={id} label={label} icon="lock"
      end={<button type="button" className="ak-eye" onClick={() => setVer((v) => !v)} aria-label={ver ? 'Ocultar contraseña' : 'Ver contraseña'} aria-pressed={ver}><Ic d={ver ? 'eyeOff' : 'eye'} /></button>}
      hint={<>{mayus && <span className="ak-warn">Tienes las mayúsculas activadas</span>}{hint}</>}>
      <input id={id} type={ver ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={teclas} onKeyUp={teclas}
        autoComplete={nueva ? 'new-password' : 'current-password'} minLength={nueva ? 8 : undefined} required />
    </Campo>
  );
}

function mensaje(err: unknown) {
  if (err instanceof ApiError && err.status === 429) return 'Demasiados intentos. Espera unos minutos y vuelve a probar.';
  if (err instanceof TypeError) return 'Sin conexión con el servidor. Revisa tu internet.';
  return (err as Error).message;
}

const leerCorreo = () => { try { return localStorage.getItem('kf.correo') ?? ''; } catch { return ''; } };

export function LoginPage() {
  const { signIn, user } = useAuth();
  const nav = useNavigate();
  const [email, setEmail] = useState(leerCorreo);
  const [recordar, setRecordar] = useState(() => !!leerCorreo());
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const whatsapp = useWhatsapp();
  if (user) return <Navigate to="/panel" replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      signIn(await authApi.login(email.trim(), password));
      try { if (recordar) localStorage.setItem('kf.correo', email.trim().toLowerCase()); else localStorage.removeItem('kf.correo'); } catch { /* sin almacenamiento */ }
      nav('/panel', { replace: true });
    } catch (err) {
      setError(mensaje(err));
      setPassword('');
    } finally { setBusy(false); }
  }

  return (
    <AuthShell titulo="Entrar" whatsapp={whatsapp}>
      <h1 className="ak-h1">Entra a tu local</h1>
      <p className="ak-sub">Con el correo y la contraseña que te dio el dueño.</p>

      <form className="ak-stack" onSubmit={submit} noValidate={false}>
        <Campo id="email" label="Correo" icon="mail">
          <input id="email" type="email" inputMode="email" autoComplete="username" autoCapitalize="none" spellCheck={false}
            placeholder="tucorreo@ejemplo.com" required autoFocus={!email} value={email} onChange={(e) => setEmail(e.target.value)} />
        </Campo>
        <Clave id="pass" label="Contraseña" value={password} onChange={setPassword} />
        <label className="ak-check">
          <input type="checkbox" checked={recordar} onChange={(e) => setRecordar(e.target.checked)} />
          Recordar mi correo en este equipo
        </label>
        {error && <div className="ak-error" role="alert">{error}</div>}
        <button className="btn primary lg block ak-submit" disabled={busy}>{busy ? 'Entrando…' : <>Entrar <Ic d="arrow" /></>}</button>
      </form>

      <p className="ak-help">¿Olvidaste la contraseña? Pídele al dueño que te la cambie en <b>Ajustes → Personal</b>.</p>
      {whatsapp && <BotonWhatsapp numero={whatsapp} texto="Hola, necesito ayuda para entrar a KiosFood">¿Problemas para entrar? Escríbenos</BotonWhatsapp>}

      <div className="ak-divider"><span>¿Tienes un restaurante?</span></div>
      <Link to="/registro" className="btn lg block ak-alt"><Ic d="store" /> Registra tu negocio gratis</Link>

      <div className="ak-cliente">
        <span className="ak-vic sm"><Ic d="qr" /></span>
        <span><b>¿Eres cliente?</b> No necesitas cuenta: escanea el código QR de tu mesa para ver el menú y pedir.</span>
      </div>

      <p className="ak-foot"><Ic d="shield" size={14} /> Conexión segura. Tu sesión se cierra sola a los 7 días.</p>
    </AuthShell>
  );
}

export function RegisterPage() {
  const { signIn, user } = useAuth();
  const nav = useNavigate();
  const [f, setF] = useState({ businessName: '', name: '', email: '', password: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const whatsapp = useWhatsapp();
  if (user) return <Navigate to="/panel" replace />;
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const faltan = Math.max(0, 8 - f.password.length);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      signIn(await authApi.register({ ...f, email: f.email.trim(), businessName: f.businessName.trim(), name: f.name.trim() }));
      nav('/panel/ajustes?bienvenida=1', { replace: true });
    } catch (err) {
      setError(mensaje(err));
    } finally { setBusy(false); }
  }

  return (
    <AuthShell titulo="Registra tu negocio" whatsapp={whatsapp}>
      <h1 className="ak-h1">Registra tu negocio</h1>
      <p className="ak-sub">En 1 minuto. Tú quedas como <b>propietario</b> y luego agregas a tu equipo.</p>

      <form className="ak-stack" onSubmit={submit}>
        <Campo id="b" label="Nombre del negocio" icon="store">
          <input id="b" required minLength={2} maxLength={80} autoComplete="organization" placeholder="Ej: Perros & Burgers El Chamo" value={f.businessName} onChange={(e) => set('businessName')(e.target.value)} autoFocus />
        </Campo>
        <Campo id="n" label="Tu nombre" icon="user">
          <input id="n" required minLength={2} maxLength={60} autoComplete="name" placeholder="Como te verá tu equipo" value={f.name} onChange={(e) => set('name')(e.target.value)} />
        </Campo>
        <Campo id="e" label="Correo" icon="mail" hint={<span className="ak-hint">Con este correo entrarás al sistema.</span>}>
          <input id="e" type="email" inputMode="email" autoCapitalize="none" spellCheck={false} required autoComplete="email" placeholder="tucorreo@ejemplo.com" value={f.email} onChange={(e) => set('email')(e.target.value)} />
        </Campo>
        <Clave id="p" label="Contraseña" nueva value={f.password} onChange={set('password')}
          hint={<span className={`ak-hint ${f.password && !faltan ? 'ok' : ''}`}>
            {f.password && !faltan ? <><Ic d="check" size={14} /> Lista</> : faltan === 8 ? 'Mínimo 8 caracteres.' : `Faltan ${faltan} caracteres.`}
          </span>} />
        {error && <div className="ak-error" role="alert">{error}</div>}
        <button className="btn primary lg block ak-submit" disabled={busy}>{busy ? 'Creando tu cuenta…' : <>Crear mi cuenta <Ic d="arrow" /></>}</button>
      </form>

      {whatsapp && <div style={{ marginTop: 16 }}><BotonWhatsapp numero={whatsapp} texto="Hola, quiero registrar mi restaurante en KiosFood y tengo dudas">¿Dudas antes de empezar? Escríbenos</BotonWhatsapp></div>}

      <div className="ak-divider"><span>¿Ya tienes cuenta?</span></div>
      <Link to="/login" className="btn lg block ak-alt">Entrar a mi local</Link>

      <p className="ak-foot"><Ic d="shield" size={14} /> Tus datos y los de tu negocio no se comparten con nadie.</p>
    </AuthShell>
  );
}
