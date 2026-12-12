import { useEffect, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { problemaClave } from '@mesaqr/shared';
import { ApiError, api, authApi, storage } from '../lib/api';
import { Ic, P } from '../components/icons';
import { Arepa, Hamburguesa, Jugo, Papas, Pizza } from '../components/comidas';
import { useAuth } from './AuthContext';


const VENTAJAS: { icon: keyof typeof P; titulo: string; texto: string }[] = [
  { icon: 'qr', titulo: 'Piden desde la mesa', texto: 'Escanean el QR, quitan o agregan ingredientes y el pedido llega solo.' },
  { icon: 'flame', titulo: 'La cocina, al instante', texto: 'Cada pedido aparece en la pantalla de cocina con sus notas para el chef.' },
  { icon: 'wallet', titulo: 'Cobra en Bs y $', texto: 'Pago móvil, Zelle, Binance, punto o efectivo, con la tasa del BCV del día.' },
];

/** WhatsApp de soporte de la plataforma (se configura en el servidor con SUPPORT_WHATSAPP). */
interface Plataforma { whatsapp: string | null; email: string | null; correo: boolean }
let plataforma: Promise<Plataforma> | null = null;
function usePlataforma() {
  const [p, setP] = useState<Plataforma | null>(null);
  useEffect(() => {
    plataforma ??= api<Plataforma>('/public/plataforma', { auth: false }).catch(() => { plataforma = null; return { whatsapp: null, email: null, correo: false }; });
    plataforma.then(setP);
  }, []);
  return p;
}
function useWhatsapp() { return usePlataforma()?.whatsapp ?? null; }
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

/**
 * "Probar la demo": crea un restaurante de prueba solo para quien lo toca (menú, mesas, cocina,
 * caja, inventario, reportes y pedidos en vivo) y entra como dueño. Se borra solo en 24 horas.
 */
export function BotonDemo() {
  const { signIn } = useAuth();
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function probar() {
    setBusy(true); setError(null);
    try { signIn(await authApi.demo()); nav('/panel/resumen', { replace: true }); }
    catch (err) { setError(mensaje(err)); setBusy(false); }
  }
  return (
    <>
      <button type="button" className="btn lg block ak-demo" onClick={probar} disabled={busy}>
        <Ic d="flame" />
        <span className="ak-demo-t">
          <b>{busy ? 'Preparando tu restaurante de prueba…' : 'Probar la demo'}</b>
          {!busy && <span>Sin registrarte · todos los módulos con datos de ejemplo</span>}
        </span>
        {!busy && <Ic d="arrow" />}
      </button>
      {error && <div className="ak-error" role="alert" style={{ marginTop: 8 }}>{error}</div>}
    </>
  );
}

export function LoginPage() {
  const { signIn, user } = useAuth();
  const nav = useNavigate();
  // mientras escribe la clave, el panel ya va bajando (al entrar no hay que esperarlo)
  useEffect(() => { const t = setTimeout(() => { void import('../panel/PanelLayout').catch(() => {}); }, 1500); return () => clearTimeout(t); }, []);
  const [email, setEmail] = useState(leerCorreo);
  const [recordar, setRecordar] = useState(() => !!leerCorreo());
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const whatsapp = useWhatsapp();
  const [params] = useSearchParams();
  if (user) return <Navigate to="/panel" replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      signIn(await authApi.login(email.trim(), password));
      storage.set('kf.entrada', 'correo');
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
      <p className="ak-sub">Dueños y encargados, con su correo y contraseña.</p>

      <Link to={equipoGuardado() ? `/equipo/${equipoGuardado()}` : '/equipo'} className="ak-equipo">
        <span className="ak-vic sm"><Ic d="user" /></span>
        <span><b>¿Eres mesonero, caja, cocina o repartidor?</b><small>Entra con tu usuario y tu PIN</small></span>
        <Ic d="arrow" />
      </Link>

      {params.get('clave') === 'nueva' && <div className="ak-ok-box" style={{ marginTop: 16 }}><Ic d="check" size={22} /><div><b>Contraseña cambiada</b><span>Entra con tu contraseña nueva.</span></div></div>}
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

      <p className="ak-help"><Link to={`/olvide${email ? `?e=${encodeURIComponent(email.trim())}` : ''}`}>¿Olvidaste tu contraseña?</Link></p>
      {whatsapp && <BotonWhatsapp numero={whatsapp} texto="Hola, necesito ayuda para entrar a KiosFood">¿Problemas para entrar? Escríbenos</BotonWhatsapp>}

      <div className="ak-divider"><span>¿Tienes un restaurante?</span></div>
      <BotonDemo />
      <Link to="/registro" className="btn lg block ak-alt" style={{ marginTop: 10 }}><Ic d="store" /> Registra tu negocio gratis</Link>

      <div className="ak-cliente">
        <span className="ak-vic sm"><Ic d="qr" /></span>
        <span><b>¿Eres cliente?</b> No necesitas cuenta: escanea el código QR de tu mesa para ver el menú y pedir.</span>
      </div>

      <p className="ak-foot"><Ic d="shield" size={14} /> Conexión segura. Tu sesión se cierra sola a los 7 días.</p>
      <div className="legal-links"><Link to="/terminos">Términos</Link><Link to="/privacidad">Privacidad</Link></div>
    </AuthShell>
  );
}

export function RegisterPage() {
  const { signIn, user } = useAuth();
  const nav = useNavigate();
  const [f, setF] = useState({ businessName: '', name: '', email: '', password: '', password2: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const whatsapp = useWhatsapp();
  if (user) return <Navigate to="/panel" replace />;
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const faltan = Math.max(0, 8 - f.password.length);
  const debil = f.password.length >= 8 ? problemaClave(f.password, { email: f.email, negocio: f.businessName }) : null;
  const [acepta, setAcepta] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (f.password !== f.password2) { setError('Las contraseñas no coinciden. Escríbela igual en los dos campos.'); return; }
    if (debil) { setError(debil); return; }
    if (!acepta) { setError('Para crear tu cuenta, acepta los Términos y la Política de privacidad.'); return; }
    setBusy(true); setError(null);
    const { password2: _, ...datos } = f;
    try {
      signIn(await authApi.register({ ...datos, email: f.email.trim(), businessName: f.businessName.trim(), name: f.name.trim() }));
      nav('/panel/ajustes?bienvenida=1', { replace: true });
    } catch (err) {
      setError(mensaje(err));
    } finally { setBusy(false); }
  }

  return (
    <AuthShell titulo="Registra tu negocio" whatsapp={whatsapp}>
      <h1 className="ak-h1">Registra tu negocio</h1>
      <p className="ak-sub">En 1 minuto. Tú quedas como <b>propietario</b> y luego agregas a tu equipo.</p>
      <div className="ak-aviso">
        <b>¿Trabajas en un local?</b> No registres un negocio nuevo: el dueño te crea tu usuario y tu PIN, y entras por el <Link to="/equipo">link del equipo</Link>.
      </div>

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
          hint={<span className={`ak-hint ${f.password && !faltan && !debil ? 'ok' : ''}`} style={debil ? { color: 'var(--red)' } : undefined}>
            {debil ?? (f.password && !faltan ? <><Ic d="check" size={14} /> Lista</> : faltan === 8 ? 'Mínimo 8 caracteres.' : `Faltan ${faltan} caracteres.`)}
          </span>} />
        <Clave id="p2" label="Repite la contraseña" nueva value={f.password2} onChange={set('password2')}
          hint={f.password2 ? <span className={`ak-hint ${f.password2 === f.password ? 'ok' : ''}`}>
            {f.password2 === f.password ? <><Ic d="check" size={14} /> Coinciden</> : 'Todavía no coinciden.'}
          </span> : undefined} />
        <label className="ak-check" style={{ alignItems: 'flex-start' }}>
          <input type="checkbox" checked={acepta} onChange={(e) => setAcepta(e.target.checked)} style={{ marginTop: 3 }} />
          <span>Acepto los <Link to="/terminos" target="_blank">Términos de uso</Link> y la <Link to="/privacidad" target="_blank">Política de privacidad</Link>.</span>
        </label>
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

// ---------------------------------------------------------------- entrada del equipo

interface Reciente { username: string; name: string }
/** Local de este equipo (tablet o teléfono) y quiénes entraron aquí, para entrar con un toque. */
export const equipoGuardado = () => storage.get('kf.equipo');
function recientes(slug: string): Reciente[] {
  try { return (JSON.parse(storage.get(`kf.equipo.${slug}`) ?? '[]') as Reciente[]).slice(0, 8); } catch { return []; }
}
function recordar(slug: string, r: Reciente) {
  storage.set('kf.equipo', slug);
  storage.set('kf.entrada', 'equipo');
  storage.set(`kf.equipo.${slug}`, JSON.stringify([r, ...recientes(slug).filter((x) => x.username !== r.username)].slice(0, 8)));
}
function olvidar(slug: string, username: string) {
  storage.set(`kf.equipo.${slug}`, JSON.stringify(recientes(slug).filter((x) => x.username !== username)));
}

/** Saca el link del local de lo que pegue la persona ("https://…/equipo/el-chamo", "/p/el-chamo" o "el-chamo"). */
function linkDe(texto: string) {
  const t = texto.trim().toLowerCase();
  const m = /\/(?:equipo|p)\/([a-z0-9-]+)/.exec(t);
  return m ? m[1] : t.replace(/[^a-z0-9-]/g, '');
}

/**
 * /equipo/:slug — el mesonero, la caja, la cocina y el repartidor entran aquí con su usuario y su PIN.
 * No hace falta correo, y el mismo nombre de usuario puede existir en otro local sin chocar.
 */
export function EquipoPage() {
  const { slug: slugUrl } = useParams();
  const { signIn, user } = useAuth();
  const nav = useNavigate();
  const whatsapp = useWhatsapp();
  const slug = slugUrl ?? '';
  const [local, setLocal] = useState<{ name: string; slug: string; logoUrl: string | null; primaryColor: string | null; suspended: boolean } | null>(null);
  const [noExiste, setNoExiste] = useState(false);
  const [codigo, setCodigo] = useState('');
  const [lista, setLista] = useState<Reciente[]>(() => (slug ? recientes(slug) : []));
  const [username, setUsername] = useState(() => (slug ? recientes(slug)[0]?.username ?? '' : ''));
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!slug) return;
    setNoExiste(false); setLocal(null);
    authApi.equipo(slug).then((l) => {
      setLocal(l);
      // si el local cambió su link, se queda el nuevo
      if (l.slug !== slug) nav(`/equipo/${l.slug}`, { replace: true });
    }).catch((e) => { if (e instanceof ApiError && e.status === 404) setNoExiste(true); });
  }, [slug, nav]);
  useEffect(() => { if (slug) { const r = recientes(slug); setLista(r); setUsername((u) => u || r[0]?.username || ''); } }, [slug]);

  // escribir el PIN con el teclado físico también
  useEffect(() => {
    const k = (e: globalThis.KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (/^\d$/.test(e.key)) setPin((p) => (p.length < 6 ? p + e.key : p));
      else if (e.key === 'Backspace') setPin((p) => p.slice(0, -1));
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  if (user) return <Navigate to="/panel" replace />;

  // sin link: pedir el del local
  if (!slug) {
    const guardado = equipoGuardado();
    if (guardado) return <Navigate to={`/equipo/${guardado}`} replace />;
    return (
      <AuthShell titulo="Entrada del equipo" whatsapp={whatsapp}>
        <h1 className="ak-h1">Entrada del equipo</h1>
        <p className="ak-sub">Para mesoneros, caja, cocina y repartidores. Pídele al dueño el <b>link del equipo</b> de tu local y ábrelo, o pégalo aquí.</p>
        <form className="ak-stack" onSubmit={(e) => { e.preventDefault(); const l = linkDe(codigo); if (l) nav(`/equipo/${l}`); }}>
          <Campo id="cod" label="Link o nombre del local" icon="store">
            <input id="cod" autoCapitalize="none" spellCheck={false} required placeholder="Ej: kiosfood…/equipo/el-chamo" value={codigo} onChange={(e) => setCodigo(e.target.value)} autoFocus />
          </Campo>
          <button className="btn primary lg block ak-submit">Continuar <Ic d="arrow" /></button>
        </form>
        <div className="ak-divider"><span>¿Eres el dueño o encargado?</span></div>
        <Link to="/login" className="btn lg block ak-alt"><Ic d="mail" /> Entrar con mi correo</Link>
      </AuthShell>
    );
  }

  async function entrar(e?: FormEvent) {
    e?.preventDefault();
    if (!username.trim()) { setError('Escribe tu usuario'); return; }
    if (pin.length < 4) { setError('El PIN tiene de 4 a 6 números'); return; }
    setBusy(true); setError(null);
    try {
      const r = await authApi.pin(local?.slug ?? slug, username.trim().toLowerCase(), pin);
      recordar(r.tenant.slug, { username: username.trim().toLowerCase(), name: r.user.name });
      nav('/panel', { replace: true });
      signIn(r);
    } catch (err) {
      setPin('');
      setError(err instanceof ApiError && (err.status === 423 || err.status === 429 || err.status === 401 || err.status === 403) ? err.message : mensaje(err));
    } finally { setBusy(false); }
  }
  const tecla = (d: string) => { setError(null); setPin((p) => (p.length < 6 ? p + d : p)); };

  return (
    <AuthShell titulo={local ? `Equipo · ${local.name}` : 'Entrada del equipo'} whatsapp={whatsapp}>
      {noExiste ? (
        <>
          <h1 className="ak-h1">No encontramos ese local</h1>
          <p className="ak-sub">Revisa el link que te pasó el dueño. Tiene que verse así: <b>…/equipo/nombre-del-local</b></p>
          <button className="btn lg block ak-alt" style={{ marginTop: 18 }} onClick={() => { storage.remove('kf.equipo'); nav('/equipo', { replace: true }); }}>Escribir otro link</button>
        </>
      ) : (
        <>
          <div className="eq-local">
            {local?.logoUrl ? <img src={local.logoUrl} alt="" /> : <span className="eq-ini" style={local?.primaryColor ? { background: local.primaryColor } : undefined}>{local?.name?.[0] ?? '·'}</span>}
            <div><div className="eq-de">Equipo de</div><div className="eq-nombre">{local?.name ?? 'Cargando…'}</div></div>
          </div>

          <form className="ak-stack" onSubmit={entrar} style={{ marginTop: 18 }}>
            {lista.length > 0 && (
              <div>
                <div className="eq-label">¿Quién eres?</div>
                <div className="eq-chips">
                  {lista.map((r) => (
                    <span key={r.username} className={`eq-chip ${r.username === username ? 'on' : ''}`}>
                      <button type="button" onClick={() => { setUsername(r.username); setPin(''); setError(null); }}>
                        <span className="eq-av">{r.name[0]}</span>{r.name.split(' ')[0]}
                      </button>
                      <button type="button" className="eq-x" aria-label={`Quitar a ${r.name} de este equipo`} onClick={() => { olvidar(slug, r.username); setLista(recientes(slug)); if (username === r.username) setUsername(''); }}>×</button>
                    </span>
                  ))}
                </div>
              </div>
            )}
            <Campo id="usr" label="Usuario" icon="user">
              <input id="usr" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="username" required placeholder="Ej: maria" value={username}
                onChange={(e) => { setUsername(e.target.value.toLowerCase().replace(/\s/g, '')); setError(null); }} />
            </Campo>
            <div>
              <div className="eq-label">PIN</div>
              <div className="eq-dots" aria-live="polite" aria-label={`${pin.length} números escritos`}>
                {Array.from({ length: Math.max(4, pin.length) }, (_, i) => <span key={i} className={i < pin.length ? 'on' : ''} />)}
              </div>
              <div className="eq-keys">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <button type="button" key={d} onClick={() => tecla(d)}>{d}</button>)}
                <button type="button" className="eq-k-alt" onClick={() => setPin('')} aria-label="Borrar todo">Borrar</button>
                <button type="button" onClick={() => tecla('0')}>0</button>
                <button type="button" className="eq-k-alt" onClick={() => setPin((p) => p.slice(0, -1))} aria-label="Borrar un número">⌫</button>
              </div>
            </div>
            {local?.suspended && <div className="ak-error" role="alert">Este local está suspendido. Habla con el dueño.</div>}
            {error && <div className="ak-error" role="alert">{error}</div>}
            <button className="btn primary lg block ak-submit" disabled={busy || pin.length < 4}>{busy ? 'Entrando…' : <>Entrar <Ic d="arrow" /></>}</button>
          </form>

          <p className="ak-help">¿Olvidaste tu PIN o tu usuario? Pídele al dueño o al encargado que te lo cambie en <b>Ajustes → Personal</b>.</p>
          <div className="ak-divider"><span>¿Eres el dueño o encargado?</span></div>
          <Link to="/login" className="btn lg block ak-alt"><Ic d="mail" /> Entrar con mi correo</Link>
        </>
      )}
    </AuthShell>
  );
}

// ---------------------------------------------------------------- olvidé mi contraseña

export function OlvidePage() {
  const [params] = useSearchParams();
  const p = usePlataforma();
  const [email, setEmail] = useState(params.get('e') ?? leerCorreo());
  const [estado, setEstado] = useState<'form' | 'enviado' | 'sin-correo'>('form');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const whatsapp = p?.whatsapp ?? null;

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try { await api('/auth/olvide', { body: { email: email.trim() }, auth: false }); setEstado('enviado'); }
    catch (err) {
      if (err instanceof ApiError && err.status === 501) setEstado('sin-correo');
      else setError(mensaje(err));
    } finally { setBusy(false); }
  }

  return (
    <AuthShell titulo="Recuperar contraseña" whatsapp={whatsapp}>
      <h1 className="ak-h1">Recupera tu contraseña</h1>
      {estado === 'form' && <>
        <p className="ak-sub">Escribe el correo con el que entras y te mandamos un link para crear una contraseña nueva.</p>
        <form className="ak-stack" onSubmit={enviar}>
          <Campo id="oe" label="Correo" icon="mail">
            <input id="oe" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} required autoFocus placeholder="tucorreo@ejemplo.com" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Campo>
          {error && <div className="ak-error" role="alert">{error}</div>}
          <button className="btn primary lg block ak-submit" disabled={busy}>{busy ? 'Enviando…' : <>Mandarme el link <Ic d="arrow" /></>}</button>
        </form>
        <p className="ak-help">¿Eres del equipo y entras con PIN? Pídele al dueño o al encargado un PIN nuevo.</p>
      </>}
      {estado === 'enviado' && <>
        <div className="ak-ok-box">
          <Ic d="mail" size={22} />
          <div><b>Revisa tu correo</b><span>Si <b>{email.trim()}</b> tiene una cuenta, te llegó un link que sirve por 30 minutos. Si no lo ves, busca en <b>Spam</b> o <b>Promociones</b>.</span></div>
        </div>
        <button className="btn lg block ak-alt" style={{ marginTop: 14 }} onClick={() => setEstado('form')}>No me llegó: enviarlo otra vez</button>
      </>}
      {estado === 'sin-correo' && <>
        <p className="ak-sub">La recuperación por correo todavía no está activa. Escríbenos y te ayudamos a entrar.</p>
        {whatsapp && <BotonWhatsapp numero={whatsapp} texto={`Hola, olvidé la contraseña de KiosFood. Mi correo es ${email.trim()}`}>Escríbenos por WhatsApp</BotonWhatsapp>}
      </>}
      <div className="ak-divider"><span>¿La recordaste?</span></div>
      <Link to="/login" className="btn lg block ak-alt">Volver a entrar</Link>
    </AuthShell>
  );
}

export function RestablecerPage() {
  const [params] = useSearchParams();
  const token = params.get('t') ?? '';
  const nav = useNavigate();
  const whatsapp = useWhatsapp();
  const [info, setInfo] = useState<{ vale: boolean; email: string | null } | null>(null);
  const [c1, setC1] = useState('');
  const [c2, setC2] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!token) { setInfo({ vale: false, email: null }); return; }
    api<{ vale: boolean; email: string | null }>(`/auth/restablecer?t=${encodeURIComponent(token)}`, { auth: false }).then(setInfo).catch(() => setInfo({ vale: false, email: null }));
  }, [token]);
  const debil = c1.length >= 8 ? problemaClave(c1, { email: info?.email ?? undefined }) : null;
  const faltan = Math.max(0, 8 - c1.length);

  async function guardar(e: FormEvent) {
    e.preventDefault();
    if (c1 !== c2) { setError('Las contraseñas no coinciden.'); return; }
    if (c1.length < 8 || debil) { setError(debil ?? 'Mínimo 8 caracteres.'); return; }
    setBusy(true); setError(null);
    try {
      const r = await api<{ email: string | null }>('/auth/restablecer', { body: { token, password: c1 }, auth: false });
      if (r.email) storage.set('kf.correo', r.email);
      storage.set('kf.entrada', 'correo');
      nav('/login?clave=nueva', { replace: true });
    } catch (err) { setError(mensaje(err)); } finally { setBusy(false); }
  }

  return (
    <AuthShell titulo="Contraseña nueva" whatsapp={whatsapp}>
      <h1 className="ak-h1">Crea tu contraseña nueva</h1>
      {!info ? <p className="ak-sub">Revisando el link…</p> : !info.vale ? <>
        <p className="ak-sub">Este link ya no sirve: venció (dura 30 minutos) o ya se usó.</p>
        <Link to="/olvide" className="btn primary lg block ak-submit" style={{ marginTop: 18 }}>Pedir un link nuevo</Link>
      </> : <>
        <p className="ak-sub">Para <b>{info.email}</b>. Al guardarla se cierran las sesiones abiertas en otros equipos.</p>
        <form className="ak-stack" onSubmit={guardar}>
          <Clave id="n1" label="Contraseña nueva" nueva value={c1} onChange={setC1}
            hint={<span className={`ak-hint ${c1 && !faltan && !debil ? 'ok' : ''}`} style={debil ? { color: 'var(--red)' } : undefined}>
              {debil ?? (c1 && !faltan ? <><Ic d="check" size={14} /> Lista</> : faltan === 8 ? 'Mínimo 8 caracteres.' : `Faltan ${faltan} caracteres.`)}
            </span>} />
          <Clave id="n2" label="Repite la contraseña" nueva value={c2} onChange={setC2}
            hint={c2 ? <span className={`ak-hint ${c2 === c1 ? 'ok' : ''}`}>{c2 === c1 ? <><Ic d="check" size={14} /> Coinciden</> : 'Todavía no coinciden.'}</span> : undefined} />
          {error && <div className="ak-error" role="alert">{error}</div>}
          <button className="btn primary lg block ak-submit" disabled={busy}>{busy ? 'Guardando…' : <>Guardar y entrar <Ic d="arrow" /></>}</button>
        </form>
      </>}
    </AuthShell>
  );
}

// ---------------------------------------------------------------- página no encontrada

export function NoEncontrada() {
  useEffect(() => { document.title = 'Página no encontrada · KiosFood'; }, []);
  return (
    <div className="auth-wrap">
      <div className="auth-card" style={{ textAlign: 'center', maxWidth: 420 }}>
        <div style={{ fontSize: 44, fontWeight: 900, color: 'var(--accent)', letterSpacing: '-.04em' }}>404</div>
        <h1 style={{ fontSize: 22, marginTop: 6 }}>Esta página no existe</h1>
        <p className="muted" style={{ marginTop: 8 }}>Revisa que el link esté bien escrito. Si eres cliente de un restaurante, escanea otra vez el QR de tu mesa o pídele el link al local.</p>
        <Link className="btn primary lg block" style={{ marginTop: 18 }} to="/">Ir al inicio</Link>
      </div>
    </div>
  );
}
