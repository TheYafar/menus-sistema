import { useEffect, useState } from 'react';
import { confirmar, preguntar } from '../components/dialogo';
import { useSearchParams, Link } from 'react-router-dom';
import { PAYMENT_METHODS, ROLE_LABEL, fmtUsd, formatCents, parseAmountToCents, type DeliveryZoneDTO, type PedidosOnlineDTO, type PaymentMethodDTO, type Role, type TenantPublicDTO, type UserDTO } from '@mesaqr/shared';
import { MethodBadge } from './Caja';
import { api, authApi } from '../lib/api';
import { useData } from '../lib/hooks';
import { useAuth } from '../auth/AuthContext';
import { usePanel } from './PanelContext';
import { FidelidadBox } from './FidelidadAjustes';
import { WhatsappBox } from './WhatsappAjustes';
import { linkPedidos, waLink } from '../lib/externo';

export function Ajustes() {
  const { tenant, setTenant } = useAuth();
  const { show, menu, tables } = usePanel();
  const [params] = useSearchParams();
  const [name, setName] = useState(tenant?.name ?? '');
  const [color, setColor] = useState(tenant?.primaryColor ?? '#FF5A1F');
  const users = useData(() => api<UserDTO[]>('/users'), []);
  const [nu, setNu] = useState({ name: '', email: '', password: '', role: 'WAITER' as Role });

  async function saveBusiness() {
    try { setTenant(await api<TenantPublicDTO>('/tenant', { method: 'PATCH', body: { name, primaryColor: color } })); show('Datos guardados', 'ok'); }
    catch (e) { show((e as Error).message, 'err'); }
  }
  async function uploadLogo(file: File) {
    const fd = new FormData();
    fd.append('file', file);
    try {
      const { url } = await api<{ url: string }>('/uploads', { body: fd });
      setTenant(await api<TenantPublicDTO>('/tenant', { method: 'PATCH', body: { logoUrl: url } }));
      show('Logo actualizado', 'ok');
    } catch (e) { show((e as Error).message, 'err'); }
  }
  async function addUser() {
    try { await api('/users', { body: nu }); setNu({ name: '', email: '', password: '', role: 'WAITER' }); users.reload(); show('Usuario creado', 'ok'); }
    catch (e) { show((e as Error).message, 'err'); }
  }

  const steps = [
    { done: !!tenant?.rateBsCents, text: 'Tasa del día (automática del BCV)' },
    { done: menu.some((c) => c.products.length), text: 'Carga tu menú', to: '/panel/menu' },
    { done: tables.length > 0, text: 'Crea tus mesas e imprime los QR', to: '/panel/mesas' },
    { done: (users.data?.length ?? 0) > 1, text: 'Agrega a tu personal (mesoneros, cocina, caja)' },
  ];

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(340px, 100%), 1fr))', gap: 14, alignItems: 'start' }}>
      {(params.get('bienvenida') || steps.some((s) => !s.done)) && (
        <div className="panelbox" style={{ gridColumn: '1 / -1', borderColor: 'var(--accent)' }}>
          <b style={{ fontSize: 16 }}>Pon tu local a funcionar en 4 pasos</b>
          <div className="row" style={{ flexWrap: 'wrap', marginTop: 10, gap: 10 }}>
            {steps.map((s, i) => (
              <div key={i} className="chip" style={{ borderColor: s.done ? 'var(--teal)' : undefined }}>
                <span style={{ color: s.done ? 'var(--teal)' : 'var(--accent)', fontWeight: 900 }}>{s.done ? '✓' : i + 1}</span>
                {s.to && !s.done ? <Link to={s.to}>{s.text}</Link> : <span className={s.done ? 'dim' : ''}>{s.text}</span>}
              </div>
            ))}
          </div>
        </div>
      )}

      <RateBox />

      <div className="panelbox">
        <b style={{ fontSize: 16 }}>Tu negocio</b>
        <label className="label">Nombre</label>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
        <label className="label">Color principal del menú</label>
        <div className="row"><input type="color" value={color} onChange={(e) => setColor(e.target.value)} style={{ width: 48, height: 38, border: 0, background: 'none' }} /><span className="num dim">{color}</span></div>
        <label className="label">Logo</label>
        <div className="row">
          {tenant?.logoUrl && <img src={tenant.logoUrl} alt="" style={{ width: 48, height: 48, borderRadius: 10, objectFit: 'cover' }} />}
          <label className="btn sm">Subir logo<input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => e.target.files?.[0] && uploadLogo(e.target.files[0])} /></label>
        </div>
        <button className="btn primary" style={{ marginTop: 14 }} onClick={saveBusiness}>Guardar</button>
      </div>

      <PaymentMethodsBox />

      <PedidosOnlineBox />

      <FidelidadBox />

      <WhatsappBox />

      <div className="panelbox" style={{ gridColumn: '1 / -1' }}>
        <div className="row" style={{ flexWrap: 'wrap' }}><b style={{ fontSize: 16 }}>Personal</b><div className="spacer" />
          <button className="btn sm" style={{ whiteSpace: 'normal', textAlign: 'left' }} title="Si perdiste un teléfono o una tablet con la sesión abierta" onClick={async () => {
            if (!(await confirmar({ titulo: '¿Cerrar sesión en todos los equipos?', texto: 'Incluido este. Tendrás que volver a entrar en cada uno.', aceptar: 'Cerrar sesiones', peligro: true }))) return;
            await authApi.logoutAll().catch(() => {}); window.location.href = '/login';
          }}>🔒 Cerrar mi sesión en todos los dispositivos</button></div>
        <p className="xs dim" style={{ marginTop: 4 }}>Cada persona entra con su correo. El <b>encargado</b> maneja menú, precios, inventario y caja; el <b>cajero</b> verifica pagos; el <b>mesonero</b> atiende la sala; <b>cocina</b> ve sus comandas; el <b>repartidor</b> ve sus entregas de delivery. Si desactivas a alguien o le cambias el rol, su sesión se cierra al instante.</p>
        <div className="tscroll"><table className="t" style={{ marginTop: 10 }}>
          <thead><tr><th>Nombre</th><th>Correo</th><th>Rol</th><th>Estado</th><th /></tr></thead>
          <tbody>
            {users.data?.map((u) => (
              <tr key={u.id}>
                <td className="sb">{u.name}</td><td className="muted">{u.email}</td><td>{ROLE_LABEL[u.role]}</td>
                <td>{u.active ? <span className="tag t-teal">Activo</span> : <span className="tag t-gray">Inactivo</span>}</td>
                <td style={{ textAlign: 'right' }}>{u.role !== 'OWNER' && (
                  <button className="btn sm" onClick={async () => { try { await api(`/users/${u.id}`, { method: 'PATCH', body: { active: !u.active } }); users.reload(); } catch (e) { show((e as Error).message, 'err'); } }}>{u.active ? 'Desactivar' : 'Activar'}</button>
                )}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
        <div className="row" style={{ marginTop: 14, flexWrap: 'wrap', gap: 8 }}>
          <input className="input" style={{ flex: 1, minWidth: 150 }} placeholder="Nombre" value={nu.name} onChange={(e) => setNu({ ...nu, name: e.target.value })} />
          <input className="input" style={{ flex: 1, minWidth: 180 }} type="email" placeholder="Correo" value={nu.email} onChange={(e) => setNu({ ...nu, email: e.target.value })} />
          <input className="input" style={{ flex: 1, minWidth: 150 }} type="password" placeholder="Contraseña (mín. 8)" value={nu.password} onChange={(e) => setNu({ ...nu, password: e.target.value })} />
          <select className="select" style={{ width: 150 }} value={nu.role} onChange={(e) => setNu({ ...nu, role: e.target.value as Role })}>
            {(['MANAGER', 'CASHIER', 'WAITER', 'KITCHEN', 'DRIVER'] as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </select>
          <button className="btn primary" onClick={addUser}>Agregar</button>
        </div>
      </div>
    </div>
  );
}

function PaymentMethodsBox() {
  const { show } = usePanel();
  const data = useData(() => api<PaymentMethodDTO[]>('/payment-methods'), []);
  const [draft, setDraft] = useState<PaymentMethodDTO[] | null>(null);
  const list = draft ?? data.data ?? [];
  const set = (kind: string, patch: Partial<PaymentMethodDTO>) => setDraft(list.map((m) => (m.kind === kind ? { ...m, ...patch } : m)));

  async function save() {
    try { await api('/payment-methods', { method: 'PUT', body: list }); setDraft(null); data.reload(); show('Métodos de pago guardados', 'ok'); }
    catch (e) { show((e as Error).message, 'err'); }
  }

  return (
    <div className="panelbox" style={{ gridColumn: '1 / -1' }}>
      <div className="row"><b style={{ fontSize: 16 }}>Métodos de pago</b><div className="spacer" /><button className="btn primary" disabled={!draft} onClick={save}>Guardar</button></div>
      <p className="xs dim" style={{ marginTop: 4 }}>Lo que actives aparece en el teléfono del cliente al pagar, con tus datos y un botón para copiarlos. Zelle, Binance y efectivo en dólares cobran IGTF 3%.</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(300px, 100%), 1fr))', gap: 12, marginTop: 12 }}>
        {list.map((m) => {
          const info = PAYMENT_METHODS[m.kind];
          return (
            <div key={m.kind} className="card" style={{ borderTop: `4px solid ${m.enabled ? info.color : 'var(--line)'}`, opacity: m.enabled ? 1 : .75 }}>
              <div className="row">
                <MethodBadge kind={m.kind} size={30} />
                <b style={{ flex: 1 }}>{info.label}</b>
                {info.igtf && <span className="tag t-sun">IGTF</span>}
                <button className={`switch ${m.enabled ? 'on' : ''}`} onClick={() => set(m.kind, { enabled: !m.enabled })} aria-label={`Activar ${info.label}`} />
              </div>
              {m.enabled && info.fields.map((f) => (
                <div key={f.key}>
                  <label className="label">{f.label}</label>
                  <input className="input" placeholder={f.placeholder} value={m.details[f.key] ?? ''} onChange={(e) => set(m.kind, { details: { ...m.details, [f.key]: e.target.value } })} />
                </div>
              ))}
              {m.enabled && !info.fields.length && <p className="xs dim" style={{ marginTop: 8 }}>Se cobra en el local. El cliente avisa desde su teléfono y la caja confirma.</p>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

interface RateState {
  vigente: { rateBsCents: number; exactaBsCents: number; fechaValor: string; source: string } | null;
  publicada: { rateBsCents: number; fechaValor: string } | null;
  actualizado: string | null; desactualizada: boolean; mode: 'BCV' | 'MANUAL'; tenantRateBsCents: number; tenantRateUpdatedAt: string | null;
}

/** Tasa del día: automática del BCV (portado de KiosPOS). Solo el propietario la corrige a mano. */
function RateBox() {
  const { user, setTenant } = useAuth();
  const { show } = usePanel();
  const st = useData(() => api<RateState>('/rates/bcv'), []);
  const [manual, setManual] = useState('');
  const isOwner = user?.role === 'OWNER';
  const d = st.data;
  const fecha = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('es-VE', { weekday: 'long', day: 'numeric', month: 'long' });

  async function corregir() {
    const cents = parseAmountToCents(manual);
    if (!cents) return show('Escribe la tasa, ej: 245,50', 'err');
    try { setTenant(await api<TenantPublicDTO>('/tenant/rate', { method: 'PUT', body: { rateBsCents: cents } })); setManual(''); st.reload(); show('Tasa corregida a mano', 'ok'); }
    catch (e) { show((e as Error).message, 'err'); }
  }
  async function volver() {
    try { setTenant(await api<TenantPublicDTO>('/tenant/rate/auto', { method: 'POST' })); st.reload(); show('Volviste a la tasa automática del BCV', 'ok'); }
    catch (e) { show((e as Error).message, 'err'); }
  }

  return (
    <div className="panelbox">
      <div className="row"><b style={{ fontSize: 16 }}>Tasa del día</b><div className="spacer" />
        {d && <span className={`tag ${d.mode === 'BCV' ? 't-teal' : 't-sun'}`}>{d.mode === 'BCV' ? 'Automática · BCV' : 'Corregida a mano'}</span>}</div>
      <div className="num" style={{ fontSize: 30, fontWeight: 900, marginTop: 6 }}>Bs {formatCents(d?.tenantRateBsCents ?? 0)} <span className="sm dim" style={{ fontWeight: 600 }}>por $1</span></div>
      {d?.vigente ? (
        <p className="xs dim" style={{ marginTop: 2 }}>
          BCV: Bs {formatCents(d.vigente.exactaBsCents)} (fecha valor {fecha(d.vigente.fechaValor)}{d.vigente.source !== 'BCV' ? ', vía respaldo' : ''}), redondeada hacia arriba al bolívar.
          {d.publicada && d.publicada.fechaValor !== d.vigente.fechaValor && ` El BCV ya publicó Bs ${formatCents(d.publicada.rateBsCents)} para el ${fecha(d.publicada.fechaValor)}.`}
        </p>
      ) : (
        <p className="xs" style={{ marginTop: 2, color: 'var(--red)' }}>Todavía no se pudo leer la tasa del BCV. {isOwner ? 'Puedes cargarla a mano mientras tanto.' : 'Avísale al propietario.'}</p>
      )}
      {d?.desactualizada && d.vigente && <p className="xs" style={{ color: '#C27C00' }}>La tasa del BCV tiene varios días sin actualizarse.</p>}
      {isOwner ? (
        <>
          <label className="label">Corregir a mano (solo el propietario)</label>
          <div className="row"><input className="input num" inputMode="decimal" value={manual} onChange={(e) => setManual(e.target.value)} placeholder="245,50" /><button className="btn" onClick={corregir}>Usar esta</button></div>
          {d?.mode === 'MANUAL' && <button className="btn primary block" style={{ marginTop: 10 }} onClick={volver}>Volver a la tasa automática del BCV</button>}
        </>
      ) : (
        <p className="xs dim" style={{ marginTop: 8 }}>Solo el propietario puede corregir la tasa.</p>
      )}
    </div>
  );
}

/** Link de pedidos para llevar: retiro, delivery por zonas y el WhatsApp del local. */
function PedidosOnlineBox() {
  const { show } = usePanel();
  const { tenant } = useAuth();
  const data = useData(() => api<PedidosOnlineDTO>('/pedidos-online'), []);
  const [draft, setDraft] = useState<Omit<PedidosOnlineDTO, 'zones'> | null>(null);
  const [zona, setZona] = useState({ name: '', fee: '' });
  const listo = !!data.data;
  // viene de "Configurar" en Delivery: bajar hasta aquí
  useEffect(() => { if (listo && location.hash === '#pedidos') document.getElementById('pedidos')?.scrollIntoView({ behavior: 'smooth' }); }, [listo]);
  const d = draft ?? data.data;
  if (!d || !tenant) return <div className="panelbox" id="pedidos"><b style={{ fontSize: 16 }}>Pedidos para llevar</b><div className="empty" style={{ marginTop: 10 }}>{data.error ?? 'Cargando…'}</div></div>;
  const zonas = data.data?.zones ?? [];
  const url = linkPedidos(tenant.slug);
  const set = (patch: Partial<typeof d>) => setDraft({ onlineEnabled: d.onlineEnabled, pickupEnabled: d.pickupEnabled, deliveryEnabled: d.deliveryEnabled, whatsapp: d.whatsapp, ...patch });

  async function guardar() {
    try { await api('/pedidos-online', { method: 'PUT', body: d }); setDraft(null); data.reload(); show('Pedidos para llevar guardados', 'ok'); }
    catch (e) { show((e as Error).message, 'err'); }
  }
  async function agregarZona() {
    const feeCents = parseAmountToCents(zona.fee || '0');
    if (feeCents == null) return show('Monto inválido', 'err');
    try { await api('/zonas', { body: { name: zona.name, feeCents } }); setZona({ name: '', fee: '' }); data.reload(); }
    catch (e) { show((e as Error).message, 'err'); }
  }
  async function editarZona(z: DeliveryZoneDTO, patch: Partial<DeliveryZoneDTO>) {
    try { await api(`/zonas/${z.id}`, { method: 'PATCH', body: patch }); data.reload(); }
    catch (e) { show((e as Error).message, 'err'); }
  }
  async function cambiarPrecio(z: DeliveryZoneDTO, campo: 'feeCents' | 'driverPayCents' = 'feeCents') {
    const v = await preguntar(campo === 'feeCents'
      ? { titulo: `Delivery a ${z.name}`, etiqueta: 'Lo que paga el cliente, en $', valor: formatCents(z.feeCents), aceptar: 'Guardar', max: 12 }
      : { titulo: `Repartidor · ${z.name}`, etiqueta: 'Lo que gana el repartidor por cada entrega, en $', valor: formatCents(z.driverPayCents), aceptar: 'Guardar', max: 12 });
    if (v == null) return;
    const cents = parseAmountToCents(v);
    if (cents == null) return show('Monto inválido', 'err');
    editarZona(z, { [campo]: cents });
  }
  async function borrarZona(z: DeliveryZoneDTO) {
    if (!(await confirmar({ titulo: `¿Borrar la zona ${z.name}?`, aceptar: 'Borrar', peligro: true }))) return;
    try { await api(`/zonas/${z.id}`, { method: 'DELETE' }); data.reload(); } catch (e) { show((e as Error).message, 'err'); }
  }

  return (
    <div className="panelbox" id="pedidos" style={{ gridColumn: '1 / -1' }}>
      <div className="row"><b style={{ fontSize: 16 }}>Pedidos para llevar y delivery</b><div className="spacer" /><button className="btn primary" disabled={!draft} onClick={guardar}>Guardar</button></div>
      <p className="xs dim" style={{ marginTop: 4 }}>Tus clientes piden desde un link (sin descargar nada): eligen retiro en el local o delivery, y al terminar te mandan el resumen por WhatsApp. Los pedidos llegan a cocina y a la pestaña Delivery.</p>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(300px, 100%), 1fr))', gap: 14, marginTop: 12 }}>
        <div className="stack">
          <label className="row"><input type="checkbox" checked={d.onlineEnabled} onChange={(e) => set({ onlineEnabled: e.target.checked })} /> <b>Recibir pedidos por el link</b></label>
          <label className="row"><input type="checkbox" checked={d.pickupEnabled} onChange={(e) => set({ pickupEnabled: e.target.checked })} /> Retiro en el local</label>
          <label className="row"><input type="checkbox" checked={d.deliveryEnabled} onChange={(e) => set({ deliveryEnabled: e.target.checked })} /> Delivery</label>
          <div>
            <label className="label" htmlFor="po-wa">WhatsApp del local</label>
            <input id="po-wa" className="input" type="tel" placeholder="0414-555-1234" value={d.whatsapp ?? ''} onChange={(e) => set({ whatsapp: e.target.value })} />
            <p className="xs dim" style={{ marginTop: 4 }}>A este número llega el resumen de cada pedido.</p>
          </div>
          {data.data?.onlineEnabled && (
            <div className="card" style={{ padding: 10 }}>
              <div className="xs dim">Tu link de pedidos</div>
              <div className="num b" style={{ wordBreak: 'break-all' }}>{url}</div>
              <div className="row" style={{ gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                <button className="btn sm" onClick={() => navigator.clipboard?.writeText(url).then(() => show('Link copiado', 'ok')).catch(() => {})}>Copiar</button>
                <a className="btn sm ok" href={waLink(null, `¡Haz tu pedido aquí! 👉 ${url}`)} target="_blank" rel="noreferrer">Compartir</a>
                <a className="btn sm" href="/api/externos/qr.svg" target="_blank" rel="noreferrer">QR para imprimir</a>
              </div>
            </div>
          )}
        </div>

        <div>
          <div className="label">Zonas de delivery</div>
          {zonas.length > 0 && <div className="row xs dim" style={{ gap: 8, marginBottom: 4 }}><span style={{ flex: 1 }}>Zona</span><span>Cliente paga</span><span>Repartidor gana</span><span style={{ width: 98 }} /></div>}
          {!zonas.length && <p className="xs dim">Sin zonas, el delivery no tiene costo fijo (lo acuerdas por WhatsApp). Con zonas, el cliente elige la suya y se suma al total.</p>}
          <div className="stack" style={{ gap: 6 }}>
            {zonas.map((z) => (
              <div key={z.id} className="row" style={{ gap: 8, opacity: z.active ? 1 : .55 }}>
                <span style={{ flex: 1 }}>{z.name}</span>
                <button className="btn sm num" title="Lo que paga el cliente" onClick={() => cambiarPrecio(z)}>{fmtUsd(z.feeCents)}</button>
                <button className="btn sm num ghost" title="Lo que gana el repartidor por entrega" aria-label={`El repartidor gana ${fmtUsd(z.driverPayCents)} en ${z.name}`} onClick={() => cambiarPrecio(z, 'driverPayCents')}>🛵 {fmtUsd(z.driverPayCents)}</button>
                <button className="btn sm ghost" onClick={() => editarZona(z, { active: !z.active })}>{z.active ? 'Pausar' : 'Activar'}</button>
                <button className="btn sm ghost" aria-label={`Borrar ${z.name}`} onClick={() => borrarZona(z)}>✕</button>
              </div>
            ))}
          </div>
          <div className="row" style={{ gap: 6, marginTop: 10 }}>
            <input className="input" style={{ flex: 2, minWidth: 0 }} placeholder="Zona (ej. Centro)" maxLength={50} value={zona.name} onChange={(e) => setZona({ ...zona, name: e.target.value })} />
            <input className="input num" style={{ flex: 1, minWidth: 0 }} inputMode="decimal" placeholder="$ 2,00" value={zona.fee} onChange={(e) => setZona({ ...zona, fee: e.target.value })} />
            <button className="btn primary" disabled={zona.name.trim().length < 2} onClick={agregarZona}>+</button>
          </div>
        </div>
      </div>
    </div>
  );
}
