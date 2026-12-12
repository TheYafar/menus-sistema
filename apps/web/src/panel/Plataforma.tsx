/**
 * Negocios y planes (solo administradores de KiosFood).
 *
 * Todos los negocios registrados con su plan, si están al día, en prueba o vencidos, y cuánto
 * usan el sistema. Desde aquí se registran pagos (suman meses a "pagado hasta"), se cambia el
 * plan, se dejan notas y se suspende o reactiva un negocio. Abajo, los planes que se venden.
 */
import { useMemo, useState } from 'react';
import { confirmar, preguntar } from '../components/dialogo';
import { fmtUsd, parseAmountToCents, type EstadoNegocio, type NegocioDTO, type PlanDTO, type PlanPaymentDTO } from '@mesaqr/shared';
import { api } from '../lib/api';
import { useData } from '../lib/hooks';
import { Sheet } from '../components/ui';
import { usePanel } from './PanelContext';

const ESTADO: Record<EstadoNegocio, { txt: string; tag: string }> = {
  PRUEBA: { txt: 'En prueba', tag: 't-blue' },
  AL_DIA: { txt: 'Al día', tag: 't-teal' },
  VENCIDO: { txt: 'Vencido', tag: 't-red' },
  SUSPENDIDO: { txt: 'Suspendido', tag: 't-gray' },
};
type Filtro = 'TODOS' | EstadoNegocio;

const fecha = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('es-VE', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const dias = (iso: string) => Math.ceil((new Date(iso).getTime() - Date.now()) / 86400_000);
function cuando(iso: string | null) {
  if (!iso) return 'nunca';
  const d = -dias(iso) + 1;
  return d <= 0 ? 'hoy' : d === 1 ? 'ayer' : `hace ${d} días`;
}
/** "vence en 5 días", "venció hace 3 días" */
function vence(n: NegocioDTO) {
  if (n.estado === 'SUSPENDIDO') return 'Suspendido';
  const iso = n.paidUntil ?? n.trialEndsAt;
  const d = dias(iso);
  const que = n.paidUntil ? 'Pagado' : 'Prueba';
  if (d < 0) return `${que}: venció hace ${-d} día${d === -1 ? '' : 's'}`;
  return `${que}: ${d === 0 ? 'vence hoy' : `vence en ${d} día${d === 1 ? '' : 's'}`}`;
}

export function Plataforma() {
  const negocios = useData(() => api<NegocioDTO[]>('/plataforma/negocios'));
  const planes = useData(() => api<PlanDTO[]>('/plataforma/planes'));
  const [filtro, setFiltro] = useState<Filtro>('TODOS');
  const [q, setQ] = useState('');
  const [abierto, setAbierto] = useState<string | null>(null);
  const [plan, setPlan] = useState<PlanDTO | 'nuevo' | null>(null);

  const lista = negocios.data ?? [];
  const cuenta = (e: EstadoNegocio) => lista.filter((n) => n.estado === e).length;
  const mensual = lista.filter((n) => n.estado === 'AL_DIA').reduce((s, n) => s + (n.plan?.priceCents ?? 0), 0);
  const activos7 = lista.filter((n) => n.lastOrderAt && dias(n.lastOrderAt) > -7).length;
  const filtrados = useMemo(() => {
    const t = q.trim().toLowerCase();
    return lista
      .filter((n) => filtro === 'TODOS' || n.estado === filtro)
      .filter((n) => !t || [n.name, n.slug, n.owner?.name, n.owner?.email, n.plan?.name].some((x) => x?.toLowerCase().includes(t)));
  }, [lista, filtro, q]);
  const negocio = lista.find((n) => n.id === abierto) ?? null;
  const recargar = () => { void negocios.reload(); void planes.reload(); };

  if (negocios.error) return <div className="empty">{negocios.error}</div>;

  return (
    <>
      <div className="kpis">
        <div className="kpi"><div className="l">Negocios registrados</div><div className="v num">{lista.length}</div><div className="s">{activos7} con pedidos en los últimos 7 días</div></div>
        <div className="kpi"><div className="l">Al día</div><div className="v num" style={{ color: 'var(--teal)' }}>{cuenta('AL_DIA')}</div><div className="s">{fmtUsd(mensual)} al mes en planes</div></div>
        <div className="kpi"><div className="l">En prueba</div><div className="v num">{cuenta('PRUEBA')}</div><div className="s">Todavía no han pagado</div></div>
        <div className="kpi"><div className="l">Vencidos</div><div className="v num" style={{ color: cuenta('VENCIDO') ? 'var(--red)' : undefined }}>{cuenta('VENCIDO')}</div><div className="s">{cuenta('SUSPENDIDO')} suspendidos</div></div>
      </div>

      <div className="panelbox" style={{ marginBottom: 14 }}>
        <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
          <input className="input" style={{ flex: '1 1 220px' }} placeholder="Buscar negocio, dueño, correo o plan" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar" />
          <nav className="seg" style={{ background: 'var(--s2)', borderRadius: 12, padding: 3 }} aria-label="Estado">
            {(['TODOS', 'AL_DIA', 'PRUEBA', 'VENCIDO', 'SUSPENDIDO'] as Filtro[]).map((f) => (
              <button type="button" key={f} aria-pressed={filtro === f} className={filtro === f ? 'active' : ''} onClick={() => setFiltro(f)}>
                {f === 'TODOS' ? 'Todos' : ESTADO[f].txt}
              </button>
            ))}
          </nav>
        </div>
      </div>

      {negocios.loading && !lista.length && <div className="empty">Cargando…</div>}
      <div className="pf-lista">
        {filtrados.map((n) => (
          <button key={n.id} className="panelbox pf-neg" onClick={() => setAbierto(n.id)}>
            <div className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="pf-nombre">{n.name}</div>
                <div className="xs muted pf-corta">{n.owner ? [n.owner.name, n.owner.email].filter(Boolean).join(" · ") : "Sin dueño"}</div>
              </div>
              <span className={`tag ${ESTADO[n.estado].tag}`}>{ESTADO[n.estado].txt}</span>
            </div>
            <div className="pf-datos">
              <span><b>{n.plan?.name ?? 'Sin plan'}</b>{n.plan ? ` · ${fmtUsd(n.plan.priceCents)}/mes` : ''}</span>
              <span className={n.estado === 'VENCIDO' ? 'pf-mal' : ''}>{vence(n)}</span>
            </div>
            <div className="pf-uso xs muted">
              <span>{n.tables} mesas</span><span>{n.users} usuarios</span><span>{n.orders30d} pedidos (30 días)</span><span>Último pedido: {cuando(n.lastOrderAt)}</span>
            </div>
            {n.adminNote && <div className="pf-nota xs">📝 {n.adminNote}</div>}
          </button>
        ))}
      </div>
      {!negocios.loading && !filtrados.length && <div className="empty">{lista.length ? 'Ningún negocio coincide' : 'Todavía no hay negocios registrados'}</div>}

      <div className="row" style={{ margin: '26px 2px 10px', gap: 8 }}>
        <b style={{ fontSize: 18 }}>Planes</b>
        <div className="spacer" />
        <button className="btn primary sm" onClick={() => setPlan('nuevo')}>+ Nuevo plan</button>
      </div>
      <div className="pf-planes">
        {(planes.data ?? []).map((p) => (
          <button key={p.id} className="panelbox pf-plan" onClick={() => setPlan(p)} style={{ opacity: p.active ? 1 : 0.55 }}>
            <div className="row" style={{ gap: 8 }}><b style={{ fontSize: 16 }}>{p.name}</b>{!p.active && <span className="tag t-gray">No se ofrece</span>}</div>
            <div className="pf-precio num">{fmtUsd(p.priceCents)}<span className="xs muted"> /mes</span></div>
            {p.description && <div className="xs muted">{p.description}</div>}
            <div className="xs" style={{ marginTop: 6 }}>{p.maxTables ? `Hasta ${p.maxTables} mesas · ` : ''}<b>{p.tenants}</b> negocio{p.tenants === 1 ? '' : 's'}</div>
          </button>
        ))}
        {planes.data && !planes.data.length && <div className="empty" style={{ gridColumn: '1 / -1' }}>Crea tus planes (por ejemplo: Básico $15/mes, Pro $30/mes) para asignarlos a los negocios</div>}
      </div>

      {negocio && <FichaNegocio n={negocio} planes={planes.data ?? []} onClose={() => setAbierto(null)} onCambio={recargar} />}
      {plan && <EditarPlan plan={plan === 'nuevo' ? null : plan} onClose={() => setPlan(null)} onCambio={recargar} />}
    </>
  );
}

function FichaNegocio({ n, planes, onClose, onCambio }: { n: NegocioDTO; planes: PlanDTO[]; onClose: () => void; onCambio: () => void }) {
  const { show } = usePanel();
  const pagos = useData(() => api<PlanPaymentDTO[]>(`/plataforma/negocios/${n.id}/pagos`), [n.id]);
  const [planId, setPlanId] = useState(n.plan?.id ?? planes.find((p) => p.active)?.id ?? '');
  const elegido = planes.find((p) => p.id === planId);
  const [meses, setMeses] = useState('1');
  const [monto, setMonto] = useState(elegido ? String(elegido.priceCents / 100) : '');
  const [notaPago, setNotaPago] = useState('');
  const [nota, setNota] = useState(n.adminNote ?? '');
  const [ocupado, setOcupado] = useState(false);

  async function hacer(fn: () => Promise<unknown>, ok: string) {
    setOcupado(true);
    try { await fn(); show(ok, 'ok'); onCambio(); void pagos.reload(); } catch (e) { show((e as Error).message, 'err'); } finally { setOcupado(false); }
  }
  const cambiarPlan = (id: string) => {
    setPlanId(id);
    const p = planes.find((x) => x.id === id);
    if (p) setMonto(String(((p.priceCents * (Number(meses) || 1)) / 100)));
  };
  const cambiarMeses = (m: string) => {
    setMeses(m);
    if (elegido) setMonto(String((elegido.priceCents * (Number(m) || 1)) / 100));
  };
  const registrarPago = () => {
    const cents = parseAmountToCents(monto);
    if (cents === null) return show('Escribe el monto cobrado', 'err');
    void hacer(() => api(`/plataforma/negocios/${n.id}/pagos`, { body: { months: Number(meses) || 1, amountCents: cents, planId: planId || undefined, note: notaPago || undefined } }), 'Pago registrado');
    setNotaPago('');
  };
  const patch = (body: object, ok: string) => hacer(() => api(`/plataforma/negocios/${n.id}`, { method: 'PATCH', body }), ok);

  return (
    <Sheet title={n.name} onClose={onClose}>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
        <span className={`tag ${ESTADO[n.estado].tag}`}>{ESTADO[n.estado].txt}</span>
        <span className="xs muted">{vence(n)}</span>
      </div>
      <div className="pf-ficha">
        <div><span className="xs muted">Dueño</span><b>{n.owner?.name ?? '—'}</b>{n.owner?.email && <a className="xs" href={`mailto:${n.owner.email}`}>{n.owner.email}</a>}</div>
        <div><span className="xs muted">Registrado</span><b>{fecha(n.createdAt)}</b><span className="xs muted">/{n.slug}</span></div>
        <div><span className="xs muted">Pagado hasta</span><b>{fecha(n.paidUntil)}</b><span className="xs muted">Prueba hasta {fecha(n.trialEndsAt)}</span></div>
        <div><span className="xs muted">Uso (30 días)</span><b>{n.orders30d} pedidos</b><span className="xs muted">{fmtUsd(n.sales30dCents)} vendidos · {n.tables} mesas · {n.users} usuarios</span></div>
      </div>

      <h4 className="pf-h">Registrar pago</h4>
      <label className="label" htmlFor="pf-plan">Plan</label>
      <select id="pf-plan" className="select" value={planId} onChange={(e) => cambiarPlan(e.target.value)}>
        <option value="">Sin plan</option>
        {planes.filter((p) => p.active || p.id === planId).map((p) => <option key={p.id} value={p.id}>{p.name} · {fmtUsd(p.priceCents)}/mes</option>)}
      </select>
      <div className="row" style={{ gap: 10, marginTop: 8 }}>
        <div style={{ flex: 1 }}><label className="label" htmlFor="pf-m">Meses</label>
          <select id="pf-m" className="select" value={meses} onChange={(e) => cambiarMeses(e.target.value)}>{[1, 2, 3, 6, 12].map((m) => <option key={m} value={m}>{m} {m === 1 ? 'mes' : 'meses'}</option>)}</select></div>
        <div style={{ flex: 1 }}><label className="label" htmlFor="pf-monto">Monto cobrado ($)</label>
          <input id="pf-monto" className="input" inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value)} /></div>
      </div>
      <label className="label" htmlFor="pf-np">Referencia (opcional)</label>
      <input id="pf-np" className="input" placeholder="Pago móvil 0102…, Zelle, efectivo" value={notaPago} maxLength={300} onChange={(e) => setNotaPago(e.target.value)} />
      <button className="btn primary block" style={{ marginTop: 10 }} disabled={ocupado} onClick={registrarPago}>
        Registrar pago y sumar {meses} {meses === '1' ? 'mes' : 'meses'}
      </button>
      {n.plan?.id !== planId && (
        <button className="btn block" style={{ marginTop: 8 }} disabled={ocupado} onClick={() => patch({ planId: planId || null }, 'Plan cambiado')}>Solo cambiar el plan (sin pago)</button>
      )}

      {!!pagos.data?.length && (
        <>
          <h4 className="pf-h">Pagos</h4>
          <div className="pf-pagos">
            {pagos.data.map((p, i) => (
              <div key={p.id} className="row" style={{ gap: 8 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <b className="num">{fmtUsd(p.amountCents)}</b> <span className="xs muted">· {p.months} {p.months === 1 ? 'mes' : 'meses'}{p.planName ? ` · ${p.planName}` : ''}</span>
                  <div className="xs muted">{fecha(p.createdAt)} → hasta {fecha(p.paidUntil)}{p.note ? ` · ${p.note}` : ''}</div>
                </div>
                {i === 0 && <button className="btn sm ghost" disabled={ocupado} onClick={async () => (await confirmar({ titulo: '¿Borrar este pago?', texto: '"Pagado hasta" vuelve a la fecha anterior.', aceptar: 'Borrar', peligro: true })) && hacer(() => api(`/plataforma/negocios/${n.id}/pagos/${p.id}`, { method: 'DELETE' }), 'Pago borrado')}>Borrar</button>}
              </div>
            ))}
          </div>
        </>
      )}

      <h4 className="pf-h">Nota interna</h4>
      <textarea className="textarea" rows={2} placeholder="Teléfono, acuerdos, cuándo paga…" value={nota} maxLength={1000} onChange={(e) => setNota(e.target.value)} />
      {nota !== (n.adminNote ?? '') && <button className="btn sm" style={{ marginTop: 6 }} disabled={ocupado} onClick={() => patch({ adminNote: nota.trim() || null }, 'Nota guardada')}>Guardar nota</button>}

      <h4 className="pf-h">Acceso</h4>
      {n.suspended ? (
        <button className="btn primary block" disabled={ocupado} onClick={() => patch({ suspended: false }, 'Negocio reactivado')}>Reactivar negocio</button>
      ) : (
        <>
          <p className="xs muted" style={{ marginBottom: 8 }}>Si lo suspendes, su personal no puede entrar al panel y los QR de sus mesas muestran que no está disponible. No se borra nada: al reactivarlo queda todo igual.</p>
          <button className="btn danger block" disabled={ocupado} onClick={async () => (await confirmar({ titulo: `¿Suspender ${n.name}?`, texto: 'Su personal no podrá entrar y sus QR mostrarán "menú no disponible".', aceptar: 'Suspender', peligro: true })) && patch({ suspended: true }, 'Negocio suspendido')}>Suspender negocio</button>
        </>
      )}
      {!n.paidUntil && (
        <button className="btn sm ghost" style={{ marginTop: 10 }} disabled={ocupado} onClick={() => patch({ trialEndsAt: new Date(Math.max(Date.now(), new Date(n.trialEndsAt).getTime()) + 7 * 86400_000).toISOString() }, 'Prueba extendida 7 días')}>
          Extender la prueba 7 días
        </button>
      )}
    </Sheet>
  );
}

function EditarPlan({ plan, onClose, onCambio }: { plan: PlanDTO | null; onClose: () => void; onCambio: () => void }) {
  const { show } = usePanel();
  const [name, setName] = useState(plan?.name ?? '');
  const [precio, setPrecio] = useState(plan ? String(plan.priceCents / 100) : '');
  const [desc, setDesc] = useState(plan?.description ?? '');
  const [mesas, setMesas] = useState(plan?.maxTables ? String(plan.maxTables) : '');
  const [active, setActive] = useState(plan?.active ?? true);

  async function guardar() {
    const priceCents = parseAmountToCents(precio || '0');
    if (priceCents === null) return show('Precio inválido', 'err');
    const body = { name: name.trim(), priceCents, description: desc.trim() || null, maxTables: mesas ? Number(mesas) : null, active };
    try {
      await api(plan ? `/plataforma/planes/${plan.id}` : '/plataforma/planes', { method: plan ? 'PATCH' : 'POST', body });
      show(plan ? 'Plan guardado' : 'Plan creado', 'ok'); onCambio(); onClose();
    } catch (e) { show((e as Error).message, 'err'); }
  }
  async function borrar() {
    if (!plan || !(await confirmar({ titulo: `¿Borrar el plan ${plan.name}?`, aceptar: 'Borrar', peligro: true }))) return;
    try { await api(`/plataforma/planes/${plan.id}`, { method: 'DELETE' }); show('Plan borrado', 'ok'); onCambio(); onClose(); } catch (e) { show((e as Error).message, 'err'); }
  }

  return (
    <Sheet title={plan ? `Plan ${plan.name}` : 'Nuevo plan'} onClose={onClose} center
      footer={<button className="btn primary lg block" disabled={!name.trim()} onClick={guardar}>Guardar</button>}>
      <label className="label" htmlFor="pl-n">Nombre</label>
      <input id="pl-n" className="input" placeholder="Básico, Pro…" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
      <div className="row" style={{ gap: 10 }}>
        <div style={{ flex: 1 }}><label className="label" htmlFor="pl-p">Precio al mes ($)</label>
          <input id="pl-p" className="input" inputMode="decimal" placeholder="15" value={precio} onChange={(e) => setPrecio(e.target.value)} /></div>
        <div style={{ flex: 1 }}><label className="label" htmlFor="pl-m">Máx. de mesas</label>
          <input id="pl-m" className="input" inputMode="numeric" placeholder="Sin límite" value={mesas} onChange={(e) => setMesas(e.target.value.replace(/\D/g, ''))} /></div>
      </div>
      <label className="label" htmlFor="pl-d">Qué incluye (opcional)</label>
      <textarea id="pl-d" className="textarea" rows={2} value={desc} maxLength={300} onChange={(e) => setDesc(e.target.value)} />
      <label className="row" style={{ gap: 8, marginTop: 10, cursor: 'pointer' }}>
        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> <span>Se ofrece a negocios nuevos</span>
      </label>
      {plan && <button className="btn sm danger" style={{ marginTop: 14 }} onClick={borrar}>Borrar plan</button>}
    </Sheet>
  );
}
