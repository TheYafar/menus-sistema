/**
 * Ajustes → Tu link y cómo se ve al compartirlo.
 * El dueño escoge su link (/p/su-nombre), el logo, una portada, la frase, la descripción, el color
 * y el mensaje con el que lo comparte. A la derecha ve cómo queda en WhatsApp antes de mandarlo.
 */
import { useEffect, useState } from 'react';
import { LINK_RE, LINKS_RESERVADOS, limpiarLink, type TenantPublicDTO } from '@mesaqr/shared';
import { api } from '../lib/api';
import { compressImage } from '../lib/image';
import { MENSAJE_COMPARTIR, linkPedidos, textoCompartir, waLink } from '../lib/externo';
import { confirmar } from '../components/dialogo';
import { useAuth } from '../auth/AuthContext';
import { usePanel } from './PanelContext';

const DESCRIPCION = 'Mira nuestro menú y haz tu pedido desde el teléfono.';
const IDEAS = ['🍔 Las mejores burgers de la ciudad', '🔥 Pide aquí y te lo llevamos', 'Sabor casero, directo a tu mesa', '🛵 Delivery rápido · Pide en 1 minuto'];

async function subir(file: File, lado: number) {
  const fd = new FormData();
  // JPEG: lo muestran bien WhatsApp, Instagram y Facebook en la vista previa
  fd.append('file', await compressImage(file, lado, 0.85, 'jpeg'));
  return (await api<{ url: string }>('/uploads', { body: fd })).url;
}

export function LinkCatalogoBox() {
  const { tenant, setTenant, user } = useAuth();
  const { show } = usePanel();
  const [f, setF] = useState(() => datos(tenant));
  const [linkEscrito, setLink] = useState(tenant?.slug ?? '');
  // mientras escribe puede quedar un guion al final ("perros-"): no cuenta
  const link = linkEscrito.replace(/-+$/, '');
  const [estado, setEstado] = useState<{ ok: boolean; texto: string } | null>(null);
  const [subiendo, setSubiendo] = useState<'logo' | 'portada' | null>(null);
  const [guardando, setGuardando] = useState(false);
  const esDueno = user?.role === 'OWNER';

  useEffect(() => { setF(datos(tenant)); setLink(tenant?.slug ?? ''); }, [tenant?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // ¿está libre el link? (espera a que deje de escribir)
  useEffect(() => {
    if (!tenant || link === tenant.slug) { setEstado(null); return; }
    if (!LINK_RE.test(link)) { setEstado({ ok: false, texto: 'De 3 a 40 letras, números o guiones (sin espacios ni ñ).' }); return; }
    if (LINKS_RESERVADOS.has(link)) { setEstado({ ok: false, texto: 'Ese link está reservado. Prueba con otro.' }); return; }
    setEstado(null);
    const t = setTimeout(() => {
      api<{ disponible: boolean; motivo: string | null }>(`/tenant/link/disponible?slug=${encodeURIComponent(link)}`)
        .then((r) => setEstado(r.disponible ? { ok: true, texto: '¡Disponible!' } : { ok: false, texto: r.motivo ?? 'No disponible' }))
        .catch(() => {});
    }, 400);
    return () => clearTimeout(t);
  }, [link, tenant]);

  if (!tenant) return null;
  const cambios = JSON.stringify(f) !== JSON.stringify(datos(tenant));
  const host = location.host;

  async function guardar() {
    setGuardando(true);
    try {
      setTenant(await api<TenantPublicDTO>('/tenant', { method: 'PATCH', body: f }));
      show('Guardado. Así se verá tu link al compartirlo.', 'ok');
    } catch (e) { show((e as Error).message, 'err'); }
    finally { setGuardando(false); }
  }

  async function guardarLink() {
    if (!(await confirmar({
      titulo: `¿Cambiar tu link a /p/${link}?`,
      texto: `El link anterior (/p/${tenant!.slug}) seguirá funcionando y llevará al nuevo, así no se pierden los que ya compartiste. Si imprimiste el QR del link, no hace falta reimprimirlo. El link del equipo también cambia a /equipo/${link}.`,
      aceptar: 'Cambiar link',
    }))) return;
    try {
      setTenant(await api<TenantPublicDTO>('/tenant/link', { method: 'PUT', body: { slug: link } }));
      setEstado(null);
      show('¡Link cambiado!', 'ok');
    } catch (e) { show((e as Error).message, 'err'); }
  }

  async function foto(cual: 'logo' | 'portada', file: File) {
    setSubiendo(cual);
    try {
      const url = await subir(file, cual === 'logo' ? 512 : 1200);
      // el logo se guarda al instante (se usa en todo el sistema); la portada con "Guardar"
      if (cual === 'logo') { setTenant(await api<TenantPublicDTO>('/tenant', { method: 'PATCH', body: { logoUrl: url } })); show('Logo actualizado', 'ok'); }
      else setF((x) => ({ ...x, shareImageUrl: url }));
    } catch (e) { show((e as Error).message, 'err'); }
    finally { setSubiendo(null); }
  }

  const url = linkPedidos(tenant.slug);
  const titulo = f.shareTitle || tenant.name;
  const descripcion = f.shareDescription || DESCRIPCION;
  const imagen = f.shareImageUrl || tenant.logoUrl;
  const mensaje = `${f.shareMessage || MENSAJE_COMPARTIR} ${url}`;

  return (
    <div className="panelbox" id="link" style={{ gridColumn: '1 / -1' }}>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        <b style={{ fontSize: 16 }}>Tu link y cómo se ve al compartirlo</b><div className="spacer" />
        <button className="btn primary" disabled={!cambios || guardando} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar'}</button>
      </div>
      <p className="xs dim" style={{ marginTop: 4 }}>Es el link de tu catálogo: tus clientes ven el menú y piden. Cuando lo mandes por WhatsApp, Instagram o Facebook aparece tu logo (o tu portada) con tu frase.</p>

      <div className="lc-grid">
        <div className="stack" style={{ gap: 14 }}>
          <div>
            <label className="label" htmlFor="lc-link">Tu link</label>
            <div className="lc-link">
              <span className="lc-pre">{host}/p/</span>
              <input id="lc-link" className="num" autoCapitalize="none" spellCheck={false} maxLength={40} value={linkEscrito} disabled={!esDueno}
                onBlur={() => setLink(link)}
                onChange={(e) => setLink(limpiarLink(e.target.value))} />
            </div>
            {estado && <p className="xs" style={{ marginTop: 4, color: estado.ok ? 'var(--teal)' : 'var(--red)', fontWeight: 700 }}>{estado.texto}</p>}
            {link !== tenant.slug && esDueno && <button className="btn sm primary" style={{ marginTop: 6 }} disabled={!estado?.ok} onClick={guardarLink}>Usar este link</button>}
            {!esDueno && <p className="xs dim" style={{ marginTop: 4 }}>Solo el propietario puede cambiar el link.</p>}
          </div>

          <div className="lc-fotos">
            <div>
              <span className="label">Logo</span>
              <label className="lc-foto lc-logo">
                {tenant.logoUrl ? <img src={tenant.logoUrl} alt="Logo" /> : <span>{subiendo === 'logo' ? '…' : '+ Logo'}</span>}
                <input type="file" accept="image/*" hidden onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ''; if (x) foto('logo', x); }} />
              </label>
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <span className="label">Portada (opcional)</span>
              <label className="lc-foto lc-portada">
                {f.shareImageUrl ? <img src={f.shareImageUrl} alt="Portada" /> : <span>{subiendo === 'portada' ? 'Subiendo…' : '+ Foto grande de tu comida o tu local'}</span>}
                <input type="file" accept="image/*" hidden onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ''; if (x) foto('portada', x); }} />
              </label>
              {f.shareImageUrl && <button className="btn sm ghost" style={{ marginTop: 4 }} onClick={() => setF({ ...f, shareImageUrl: null })}>Quitar portada</button>}
              <p className="xs dim" style={{ marginTop: 4 }}>Horizontal se ve mejor (como 1200 × 630). Sin portada, se muestra tu logo.</p>
            </div>
          </div>

          <div>
            <label className="label" htmlFor="lc-t">Frase principal <span className="dim">({(f.shareTitle ?? '').length}/70)</span></label>
            <input id="lc-t" className="input" maxLength={70} placeholder={tenant.name} value={f.shareTitle ?? ''} onChange={(e) => setF({ ...f, shareTitle: e.target.value })} />
            <div className="lc-ideas">{IDEAS.map((i) => <button key={i} type="button" className="chip" onClick={() => setF({ ...f, shareTitle: i })}>{i}</button>)}</div>
          </div>
          <div>
            <label className="label" htmlFor="lc-d">Descripción <span className="dim">({(f.shareDescription ?? '').length}/160)</span></label>
            <textarea id="lc-d" className="input" rows={2} maxLength={160} placeholder={DESCRIPCION} value={f.shareDescription ?? ''} onChange={(e) => setF({ ...f, shareDescription: e.target.value })} />
          </div>
          <div>
            <label className="label" htmlFor="lc-m">Mensaje al compartir</label>
            <input id="lc-m" className="input" maxLength={300} placeholder={MENSAJE_COMPARTIR} value={f.shareMessage ?? ''} onChange={(e) => setF({ ...f, shareMessage: e.target.value })} />
            <p className="xs dim" style={{ marginTop: 4 }}>Va antes del link cuando lo compartes desde aquí.</p>
          </div>
          <div>
            <span className="label">Color de tu catálogo</span>
            <div className="row" style={{ gap: 8 }}>
              <input type="color" aria-label="Color" value={f.primaryColor ?? '#FF5A1F'} onChange={(e) => setF({ ...f, primaryColor: e.target.value })} style={{ width: 48, height: 38, border: 0, background: 'none' }} />
              <span className="num dim">{f.primaryColor ?? '#FF5A1F'}</span>
            </div>
          </div>
        </div>

        <div>
          <span className="label">Así se ve en WhatsApp</span>
          <div className="lc-chat">
            <div className="lc-burbuja">
              <div className={`lc-card ${f.shareImageUrl ? 'grande' : ''}`}>
                {imagen && <img src={imagen} alt="" />}
                <div className="lc-card-t">
                  <b>{titulo}</b>
                  <span>{descripcion}</span>
                  <small>{host}</small>
                </div>
              </div>
              <div className="lc-texto">{f.shareMessage || MENSAJE_COMPARTIR} <span className="lc-url">{url}</span></div>
              <div className="lc-hora">{new Date().toLocaleTimeString('es-VE', { hour: 'numeric', minute: '2-digit' })} ✓✓</div>
            </div>
          </div>
          {cambios && <p className="xs" style={{ marginTop: 6, color: 'var(--accent)', fontWeight: 700 }}>Toca Guardar para que se vea así.</p>}
          <div className="row" style={{ gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
            <button className="btn sm" onClick={() => navigator.clipboard?.writeText(url).then(() => show('Link copiado', 'ok')).catch(() => {})}>Copiar link</button>
            <a className="btn sm ok" href={waLink(null, cambios ? mensaje : textoCompartir(tenant))} target="_blank" rel="noreferrer">Compartir por WhatsApp</a>
            <a className="btn sm" href={url} target="_blank" rel="noreferrer">Abrir mi catálogo</a>
            <a className="btn sm" href="/api/externos/qr.svg" target="_blank" rel="noreferrer">QR</a>
          </div>
          <p className="xs dim" style={{ marginTop: 8 }}>WhatsApp guarda la vista previa de un link por un tiempo: en chats donde ya lo mandaste puede seguir saliendo la anterior. En chats nuevos sale la nueva.</p>
        </div>
      </div>
    </div>
  );
}

function datos(t: TenantPublicDTO | null) {
  return {
    shareTitle: t?.shareTitle ?? null,
    shareDescription: t?.shareDescription ?? null,
    shareImageUrl: t?.shareImageUrl ?? null,
    shareMessage: t?.shareMessage ?? null,
    primaryColor: t?.primaryColor ?? null,
  };
}
