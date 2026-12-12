/**
 * Ajustes → Personal: el dueño agrega a su equipo con un USUARIO y un PIN (sin correo) y les pasa
 * el link del equipo del local. Así nadie tiene que registrar un negocio ni inventar un correo, y
 * "maria" en este local no choca con "maria" en otro.
 */
import { useState } from 'react';
import { PIN_RE, ROLE_LABEL, USUARIO_RE, pinDebil, sugerirUsuario, type Role, type UserDTO } from '@mesaqr/shared';
import { api, authApi } from '../lib/api';
import { useData } from '../lib/hooks';
import { linkEquipo, waLink } from '../lib/externo';
import { confirmar, preguntar } from '../components/dialogo';
import { Sheet } from '../components/ui';
import { useAuth } from '../auth/AuthContext';
import { usePanel } from './PanelContext';

const ROLES: Role[] = ['WAITER', 'CASHIER', 'KITCHEN', 'DRIVER', 'MANAGER'];

/** PIN de 4 números al azar que no sea fácil de adivinar. */
function pinAlAzar(): string {
  const n = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(n);
    const p = String(n[0] % 10000).padStart(4, '0');
    if (!pinDebil(p)) return p;
  }
}

interface Datos { name: string; username: string; pin: string; role: Role }

export function PersonalBox() {
  const { tenant, user } = useAuth();
  const { show } = usePanel();
  const users = useData(() => api<UserDTO[]>('/users'), []);
  const vacio = (): Datos & { email: string; password: string; conCorreo: boolean; usuarioEditado: boolean } =>
    ({ name: '', username: '', pin: pinAlAzar(), role: 'WAITER', email: '', password: '', conCorreo: false, usuarioEditado: false });
  const [nu, setNu] = useState(vacio);
  const [busy, setBusy] = useState(false);
  const [credencial, setCredencial] = useState<Datos | null>(null);
  if (!tenant) return null;
  const link = linkEquipo(tenant.slug);
  const esDueno = user?.role === 'OWNER';

  const errorForm = !nu.name.trim() ? 'Escribe el nombre'
    : !USUARIO_RE.test(nu.username) ? 'El usuario va en minúsculas, sin espacios ni acentos (ej. maria o juan.p)'
    : !PIN_RE.test(nu.pin) ? 'El PIN son de 4 a 6 números'
    : pinDebil(nu.pin) ? 'Ese PIN es muy fácil de adivinar. Toca "Otro" para generar uno.'
    : nu.conCorreo && (!nu.email.includes('@') || nu.password.length < 8) ? 'Pon el correo y una contraseña de 8 o más'
    : null;

  async function agregar() {
    if (errorForm) return show(errorForm, 'err');
    setBusy(true);
    try {
      await api('/users', { body: { name: nu.name.trim(), username: nu.username, pin: nu.pin, role: nu.role, ...(nu.conCorreo ? { email: nu.email.trim(), password: nu.password } : {}) } });
      setCredencial({ name: nu.name.trim(), username: nu.username, pin: nu.pin, role: nu.role });
      setNu(vacio());
      users.reload();
    } catch (e) { show((e as Error).message, 'err'); }
    finally { setBusy(false); }
  }

  async function nuevoPin(u: UserDTO) {
    const pin = await preguntar({
      titulo: `PIN nuevo para ${u.name}`,
      texto: 'Sus sesiones abiertas se cierran y entra con este PIN. Si estaba bloqueado, se desbloquea.',
      etiqueta: 'PIN (4 a 6 números)', valor: pinAlAzar(), aceptar: 'Guardar PIN', max: 6, minimo: 4,
    });
    if (pin == null) return;
    if (!PIN_RE.test(pin.trim()) || pinDebil(pin.trim())) return show('Usa de 4 a 6 números que no sean fáciles (como 1234 o 0000)', 'err');
    let username = u.username;
    if (!username) {
      // personal viejo que entraba solo con correo: se le pone usuario
      const sug = sugerirUsuario(u.name);
      const r = await preguntar({ titulo: `Usuario para ${u.name}`, etiqueta: 'Usuario (minúsculas, sin espacios)', valor: sug, aceptar: 'Guardar', max: 24, minimo: 2 });
      if (r == null) return;
      username = r.trim().toLowerCase();
    }
    try {
      await api(`/users/${u.id}`, { method: 'PATCH', body: { pin: pin.trim(), ...(u.username ? {} : { username }) } });
      users.reload();
      setCredencial({ name: u.name, username: username!, pin: pin.trim(), role: u.role });
    } catch (e) { show((e as Error).message, 'err'); }
  }

  async function activar(u: UserDTO) {
    if (u.active && !(await confirmar({ titulo: `¿Desactivar a ${u.name}?`, texto: 'Se le cierra la sesión al instante y ya no puede entrar. Lo puedes volver a activar cuando quieras.', aceptar: 'Desactivar', peligro: true }))) return;
    try { await api(`/users/${u.id}`, { method: 'PATCH', body: { active: !u.active } }); users.reload(); }
    catch (e) { show((e as Error).message, 'err'); }
  }

  const textoCredencial = (c: Datos) =>
    `Hola ${c.name.split(' ')[0]}, ya tienes acceso a ${tenant.name} como ${ROLE_LABEL[c.role].toLowerCase()}.\n\n1) Abre este link: ${link}\n2) Usuario: ${c.username}\n3) PIN: ${c.pin}\n\nNo le pases tu PIN a nadie.`;

  return (
    <div className="panelbox" style={{ gridColumn: '1 / -1' }}>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        <b style={{ fontSize: 16 }}>Personal</b><div className="spacer" />
        <button className="btn sm" style={{ whiteSpace: 'normal', textAlign: 'left' }} title="Si perdiste un teléfono o una tablet con la sesión abierta" onClick={async () => {
          if (!(await confirmar({ titulo: '¿Cerrar sesión en todos los equipos?', texto: 'Incluido este. Tendrás que volver a entrar en cada uno.', aceptar: 'Cerrar sesiones', peligro: true }))) return;
          await authApi.logoutAll().catch(() => {}); window.location.href = '/login';
        }}>🔒 Cerrar mi sesión en todos los dispositivos</button>
      </div>

      <div className="per-pasos">
        <div><span>1</span>Agrega a cada persona con un <b>usuario</b> y un <b>PIN</b>. No necesita correo.</div>
        <div><span>2</span>Pásale el <b>link del equipo</b> (o que escanee el QR). Ahí entra con su usuario y su PIN.</div>
        <div><span>3</span>En una tablet compartida, cada uno toca su nombre, pone su PIN y al terminar toca <b>Salir</b>.</div>
      </div>

      <div className="per-link">
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="xs dim">Link del equipo de {tenant.name}</div>
          <div className="num b" style={{ wordBreak: 'break-all' }}>{link}</div>
          <div className="row" style={{ gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
            <button className="btn sm" onClick={() => navigator.clipboard?.writeText(link).then(() => show('Link copiado', 'ok')).catch(() => show('No se pudo copiar', 'err'))}>Copiar</button>
            <a className="btn sm ok" href={waLink(null, `Entra al sistema de ${tenant.name} aquí: ${link}`)} target="_blank" rel="noreferrer">Enviar por WhatsApp</a>
            <a className="btn sm" href="/api/externos/qr.svg?para=equipo" target="_blank" rel="noreferrer">QR para imprimir</a>
          </div>
        </div>
      </div>

      <div className="tscroll"><table className="t" style={{ marginTop: 12 }}>
        <thead><tr><th>Nombre</th><th>Entra con</th><th>Rol</th><th>Estado</th><th /></tr></thead>
        <tbody>
          {users.data?.map((u) => (
            <tr key={u.id}>
              <td className="sb">{u.name}</td>
              <td className="muted">{u.role === 'OWNER' ? u.email : [u.username && <span key="u" className="num">{u.username} + PIN</span>, u.email && <div key="e" className="xs">{u.email}</div>]}</td>
              <td>{u.role === 'OWNER' ? 'Propietario' : ROLE_LABEL[u.role]}</td>
              <td>{!u.active ? <span className="tag t-gray">Inactivo</span> : u.pinLocked ? <span className="tag t-red" title="Se equivocó 10 veces con el PIN">Bloqueado</span> : <span className="tag t-teal">Activo</span>}</td>
              <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{u.role !== 'OWNER' && (u.role !== 'MANAGER' || esDueno) && (
                <>
                  <button className="btn sm" onClick={() => nuevoPin(u)}>{u.pinSet ? 'PIN nuevo' : 'Ponerle PIN'}</button>{' '}
                  <button className="btn sm ghost" onClick={() => activar(u)}>{u.active ? 'Desactivar' : 'Activar'}</button>
                </>
              )}</td>
            </tr>
          ))}
        </tbody>
      </table></div>

      <div className="per-form">
        <b>Agregar a alguien</b>
        <div className="per-grid">
          <label><span className="label">Nombre</span>
            <input className="input" placeholder="Ej: María Pérez" maxLength={80} value={nu.name}
              onChange={(e) => setNu({ ...nu, name: e.target.value, username: nu.usuarioEditado ? nu.username : sugerirUsuario(e.target.value) })} /></label>
          <label><span className="label">Usuario</span>
            <input className="input num" autoCapitalize="none" spellCheck={false} placeholder="maria" maxLength={24} value={nu.username}
              onChange={(e) => setNu({ ...nu, username: e.target.value.toLowerCase().replace(/\s/g, ''), usuarioEditado: true })} /></label>
          <label><span className="label">Rol</span>
            <select className="select" value={nu.role} onChange={(e) => setNu({ ...nu, role: e.target.value as Role })}>
              {ROLES.filter((r) => r !== 'MANAGER' || esDueno).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
            </select></label>
          <label><span className="label">PIN</span>
            <div className="row" style={{ gap: 6 }}>
              <input className="input num" inputMode="numeric" maxLength={6} value={nu.pin} onChange={(e) => setNu({ ...nu, pin: e.target.value.replace(/\D/g, '') })} style={{ flex: 1, minWidth: 0, letterSpacing: '.2em', fontWeight: 800 }} />
              <button type="button" className="btn sm" onClick={() => setNu({ ...nu, pin: pinAlAzar() })}>Otro</button>
            </div></label>
        </div>
        <label className="row xs" style={{ marginTop: 10, gap: 8 }}>
          <input type="checkbox" checked={nu.conCorreo} onChange={(e) => setNu({ ...nu, conCorreo: e.target.checked })} />
          También puede entrar con correo y contraseña (opcional, útil para el encargado)
        </label>
        {nu.conCorreo && (
          <div className="per-grid" style={{ marginTop: 8 }}>
            <input className="input" type="email" placeholder="Correo" value={nu.email} onChange={(e) => setNu({ ...nu, email: e.target.value })} />
            <input className="input" type="password" autoComplete="new-password" placeholder="Contraseña (mín. 8)" value={nu.password} onChange={(e) => setNu({ ...nu, password: e.target.value })} />
          </div>
        )}
        <button className="btn primary" style={{ marginTop: 12 }} disabled={busy || !nu.name.trim()} onClick={agregar}>{busy ? 'Agregando…' : 'Agregar'}</button>
        {nu.name.trim() && errorForm && <p className="xs" style={{ color: 'var(--red)', marginTop: 6 }}>{errorForm}</p>}
      </div>

      {credencial && (
        <Sheet title={`Listo: ${credencial.name.split(' ')[0]} ya puede entrar`} onClose={() => setCredencial(null)}>
          <p className="muted sm">Pásale estos datos. El PIN solo se ve ahora: si se le olvida, le pones uno nuevo.</p>
          <div className="per-cred">
            <div><span>Link</span><b className="num" style={{ wordBreak: 'break-all' }}>{link}</b></div>
            <div><span>Usuario</span><b className="num">{credencial.username}</b></div>
            <div><span>PIN</span><b className="num" style={{ letterSpacing: '.25em', fontSize: 22 }}>{credencial.pin}</b></div>
            <div><span>Rol</span><b>{ROLE_LABEL[credencial.role]}</b></div>
          </div>
          <div className="row" style={{ gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
            <a className="btn ok" href={waLink(null, textoCredencial(credencial))} target="_blank" rel="noreferrer">Enviar por WhatsApp</a>
            <button className="btn" onClick={() => navigator.clipboard?.writeText(textoCredencial(credencial)).then(() => show('Copiado', 'ok')).catch(() => {})}>Copiar</button>
            <button className="btn primary" onClick={() => setCredencial(null)}>Listo</button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
