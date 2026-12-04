import { useEffect, useState } from 'react';
import type { EventoWhatsapp, WhatsappConfigDTO } from '@mesaqr/shared';
import { api } from '../lib/api';
import { useData } from '../lib/hooks';
import { usePanel } from './PanelContext';

const EVENTOS: { k: EventoWhatsapp; label: string; ej: string }[] = [
  { k: 'RECIBIDO', label: 'Pedido recibido', ej: 'con el link para seguirlo' },
  { k: 'LISTO', label: 'Listo para retirar', ej: 'solo pedidos para retirar' },
  { k: 'EN_CAMINO', label: 'Va en camino', ej: 'cuando el repartidor sale' },
  { k: 'ENTREGADO', label: 'Entregado', ej: 'gracias + pedir su opinión' },
];
const EVENTO_LABEL: Record<string, string> = { RECIBIDO: 'Recibido', LISTO: 'Listo', EN_CAMINO: 'En camino', ENTREGADO: 'Entregado', PRUEBA: 'Prueba' };

/** Ajustes: WhatsApp automático con la API oficial de Meta. */
export function WhatsappBox() {
  const { show } = usePanel();
  const data = useData(() => api<WhatsappConfigDTO>('/whatsapp'), []);
  const [f, setF] = useState<{ on: boolean; id: string; token: string; tpl: string; lang: string; ev: EventoWhatsapp[] } | null>(null);
  const [prueba, setPrueba] = useState('');
  const [resultado, setResultado] = useState<{ ok: boolean; via: string; error?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const d = data.data;
    if (d) setF({ on: d.enabled, id: d.phoneNumberId ?? '', token: '', tpl: d.template ?? '', lang: d.templateLang, ev: d.eventos });
  }, [data.data]);
  if (!f || !data.data) return null;
  const d = data.data;

  async function guardar() {
    try {
      await api('/whatsapp', { method: 'PUT', body: { enabled: f!.on, phoneNumberId: f!.id.trim() || null, token: f!.token.trim() || undefined, template: f!.tpl.trim(), templateLang: f!.lang.trim() || 'es', eventos: f!.ev } });
      data.reload(); show('WhatsApp guardado', 'ok');
    } catch (e) { show((e as Error).message, 'err'); }
  }
  async function probar() {
    setBusy(true); setResultado(null);
    try { setResultado(await api('/whatsapp/prueba', { body: { to: prueba } })); data.reload(); }
    catch (e) { setResultado({ ok: false, via: '', error: (e as Error).message }); } finally { setBusy(false); }
  }

  return (
    <div className="panelbox" id="whatsapp" style={{ gridColumn: '1 / -1' }}>
      <div className="row"><b style={{ fontSize: 16 }}>WhatsApp automático</b><span className="tag" style={{ marginLeft: 6 }}>API oficial</span><div className="spacer" /><button className="btn primary" onClick={guardar}>Guardar</button></div>
      <p className="xs dim" style={{ marginTop: 4 }}>KiosFood le escribe solo al cliente de un pedido para llevar: “recibimos tu pedido”, “está listo”, “va en camino”… desde el número de WhatsApp Business de tu local.</p>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(320px, 100%), 1fr))', gap: 14, marginTop: 12 }}>
        <div className="stack">
          <label className="row" style={{ gap: 10 }}><input type="checkbox" checked={f.on} onChange={(e) => setF({ ...f, on: e.target.checked })} /><b>Mandar los avisos automáticos</b></label>
          <div>
            <label className="label" htmlFor="wa-id">ID del número de teléfono</label>
            <input id="wa-id" className="input num" inputMode="numeric" placeholder="Ej. 109876543210987" value={f.id} onChange={(e) => setF({ ...f, id: e.target.value })} />
          </div>
          <div>
            <label className="label" htmlFor="wa-tok">Token de acceso</label>
            <input id="wa-tok" className="input" type="password" autoComplete="off" placeholder={d.tokenGuardado ? '•••••••• guardado (pega uno nuevo para cambiarlo)' : 'Pega aquí el token permanente'} value={f.token} onChange={(e) => setF({ ...f, token: e.target.value })} />
            <p className="xs dim" style={{ marginTop: 4 }}>Se guarda cifrado y no se vuelve a mostrar.</p>
          </div>
          <div className="row" style={{ gap: 8 }}>
            <div style={{ flex: 2 }}>
              <label className="label" htmlFor="wa-tpl">Plantilla (fuera de las 24 h)</label>
              <input id="wa-tpl" className="input" placeholder="aviso_pedido" value={f.tpl} onChange={(e) => setF({ ...f, tpl: e.target.value })} />
            </div>
            <div style={{ flex: 1 }}>
              <label className="label" htmlFor="wa-lang">Idioma</label>
              <input id="wa-lang" className="input" placeholder="es" value={f.lang} onChange={(e) => setF({ ...f, lang: e.target.value })} />
            </div>
          </div>
          <div>
            <div className="label">Qué avisos manda</div>
            <div className="stack" style={{ gap: 4 }}>
              {EVENTOS.map((e) => (
                <label key={e.k} className="row sm" style={{ gap: 8 }}>
                  <input type="checkbox" checked={f.ev.includes(e.k)} onChange={(x) => setF({ ...f, ev: x.target.checked ? [...f.ev, e.k] : f.ev.filter((y) => y !== e.k) })} />
                  {e.label} <span className="xs dim">· {e.ej}</span>
                </label>
              ))}
            </div>
          </div>
        </div>

        <div className="stack">
          <div className="card" style={{ padding: 12, background: 'var(--s2)', border: 0 }}>
            <b className="sm">¿Cuánto cuesta?</b>
            <ul className="xs muted" style={{ margin: '6px 0 0', paddingLeft: 16 }}>
              <li>KiosFood no cobra nada extra por esto.</li>
              <li><b>Gratis</b> dentro de las 24 h después de que el cliente te escribe (por ejemplo, cuando te manda el resumen del pedido).</li>
              <li>Fuera de esas 24 h se usa tu plantilla aprobada y <b>Meta cobra por mensaje</b> según su tarifa para Venezuela. <a href="https://developers.facebook.com/docs/whatsapp/pricing" target="_blank" rel="noreferrer">Ver precios de Meta</a>.</li>
              <li>Meta te pide una forma de pago en tu cuenta de WhatsApp Business.</li>
            </ul>
          </div>
          <details>
            <summary className="sm b" style={{ cursor: 'pointer' }}>Cómo conectarlo (una sola vez, ~20 min)</summary>
            <ol className="xs muted" style={{ marginTop: 6, paddingLeft: 18 }}>
              <li>Entra a <b>developers.facebook.com</b>, crea una app de tipo <b>Negocios</b> y agrégale <b>WhatsApp</b>.</li>
              <li>En WhatsApp → <b>Configuración de la API</b>, agrega y verifica el número de tu local. Copia el <b>ID del número de teléfono</b>. <i>Ese número queda para la API: usa uno aparte del WhatsApp de tu teléfono.</i></li>
              <li>En <b>business.facebook.com</b> → Configuración → <b>Usuarios del sistema</b>, crea uno, asígnale la app y genera un <b>token permanente</b> con el permiso <code>whatsapp_business_messaging</code>. Pégalo aquí.</li>
              <li>En WhatsApp Manager → <b>Plantillas</b>, crea una de categoría <b>Utilidad</b>, idioma Español, llamada <code>aviso_pedido</code>, con el texto:<br /><code>Actualización de tu pedido en {'{{1}}'}: {'{{2}}'}</code><br />Cuando Meta la apruebe, escribe su nombre arriba.</li>
              <li>Guarda y manda una prueba a tu propio número.</li>
            </ol>
          </details>
          <div>
            <label className="label" htmlFor="wa-prueba">Probar: enviar un mensaje a</label>
            <div className="row" style={{ gap: 6 }}>
              <input id="wa-prueba" className="input num" type="tel" placeholder="0414-1234567" value={prueba} onChange={(e) => setPrueba(e.target.value)} />
              <button className="btn" disabled={busy || !d.tokenGuardado || prueba.replace(/\D/g, '').length < 7} onClick={probar}>{busy ? 'Enviando…' : 'Enviar prueba'}</button>
            </div>
            {!d.tokenGuardado && <p className="xs dim" style={{ marginTop: 4 }}>Primero guarda el ID y el token.</p>}
            {resultado && (resultado.ok
              ? <div className="sm" style={{ color: 'var(--teal)', marginTop: 6, fontWeight: 700 }}>✓ Enviado{resultado.via === 'PLANTILLA' ? ' (con la plantilla)' : ''}. Revisa ese WhatsApp.</div>
              : <div className="error" style={{ marginTop: 6 }}>No se envió: {resultado.error}{/24|131047|Re-engagement/i.test(resultado.error ?? '') ? ' — ese número no te ha escrito en las últimas 24 h: escríbele primero desde él o configura la plantilla.' : ''}</div>)}
          </div>
          {d.ultimos.length > 0 && (
            <div>
              <div className="label">Últimos envíos <span className="dim" style={{ fontWeight: 400 }}>· 30 días: {d.enviados30d} enviados{d.fallidos30d ? `, ${d.fallidos30d} con error` : ''}</span></div>
              <div className="stack" style={{ gap: 3 }}>
                {d.ultimos.slice(0, 8).map((m, i) => (
                  <div key={i} className="row xs" style={{ gap: 6 }}>
                    <span style={{ color: m.ok ? 'var(--teal)' : 'var(--red)' }} aria-label={m.ok ? 'enviado' : 'error'}>{m.ok ? '✓' : '✕'}</span>
                    <span className="num dim">{new Date(m.createdAt).toLocaleString('es-VE', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span>
                    <span>{EVENTO_LABEL[m.evento] ?? m.evento}</span>
                    <span className="num dim">{m.to}</span>
                    {!m.ok && <span className="dim" style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={m.error ?? ''}>{m.error}</span>}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
