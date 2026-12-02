import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { authApi } from '../lib/api';
import { useAuth } from './AuthContext';

function Brand() {
  return <div className="brand" style={{ marginBottom: 20 }}><span className="brand-mark">K</span>KiosFood</div>;
}

export function LoginPage() {
  const { signIn, user } = useAuth();
  const nav = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to="/panel" replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      signIn(await authApi.login(email, password));
      nav('/panel');
    } catch (err) {
      setError((err as Error).message);
    } finally { setBusy(false); }
  }

  return (
    <div className="auth-wrap">
      <form className="auth-card" onSubmit={submit}>
        <Brand />
        <h2 style={{ fontSize: 22 }}>Entrar a tu local</h2>
        <p className="muted" style={{ marginTop: 4 }}>Dueños, cajeros, mesoneros y cocina.</p>
        <label className="label" htmlFor="email">Correo</label>
        <input id="email" className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <label className="label" htmlFor="pass">Contraseña</label>
        <input id="pass" className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        {error && <div className="error" style={{ marginTop: 14 }}>{error}</div>}
        <button className="btn primary lg block" style={{ marginTop: 18 }} disabled={busy}>{busy ? 'Entrando…' : 'Entrar'}</button>
        <p className="sm muted" style={{ marginTop: 16, textAlign: 'center' }}>¿Tu negocio no tiene cuenta? <Link to="/registro">Regístralo gratis</Link></p>
      </form>
    </div>
  );
}

export function RegisterPage() {
  const { signIn, user } = useAuth();
  const nav = useNavigate();
  const [f, setF] = useState({ businessName: '', name: '', email: '', password: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to="/panel" replace />;
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      signIn(await authApi.register(f));
      nav('/panel/ajustes?bienvenida=1');
    } catch (err) {
      setError((err as Error).message);
    } finally { setBusy(false); }
  }

  return (
    <div className="auth-wrap">
      <form className="auth-card" onSubmit={submit}>
        <Brand />
        <h2 style={{ fontSize: 22 }}>Registra tu negocio</h2>
        <p className="muted" style={{ marginTop: 4 }}>Tu menú QR, pedidos y cocina en una sola pantalla.</p>
        <label className="label" htmlFor="b">Nombre del negocio</label>
        <input id="b" className="input" required minLength={2} placeholder="Ej: Perros & Burgers El Chamo" value={f.businessName} onChange={set('businessName')} />
        <label className="label" htmlFor="n">Tu nombre</label>
        <input id="n" className="input" required minLength={2} autoComplete="name" value={f.name} onChange={set('name')} />
        <label className="label" htmlFor="e">Correo</label>
        <input id="e" className="input" type="email" required autoComplete="email" value={f.email} onChange={set('email')} />
        <label className="label" htmlFor="p">Contraseña (mínimo 8)</label>
        <input id="p" className="input" type="password" required minLength={8} autoComplete="new-password" value={f.password} onChange={set('password')} />
        {error && <div className="error" style={{ marginTop: 14 }}>{error}</div>}
        <button className="btn primary lg block" style={{ marginTop: 18 }} disabled={busy}>{busy ? 'Creando…' : 'Crear mi cuenta'}</button>
        <p className="sm muted" style={{ marginTop: 16, textAlign: 'center' }}>¿Ya tienes cuenta? <Link to="/login">Entrar</Link></p>
      </form>
    </div>
  );
}
