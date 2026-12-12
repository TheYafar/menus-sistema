/**
 * Ajustes → Diseño de tu catálogo. El dueño escoge plantilla, color, fondo, letra, cómo se ven los
 * productos, la portada y qué información muestra. A la derecha ve su catálogo real en un teléfono,
 * cambiando al instante, antes de guardar.
 */
import { useEffect, useRef, useState } from 'react';
import {
  PLANTILLAS, temaCatalogo, type CatalogoTema, type EstiloCatalogo, type LetraCatalogo, type TenantPublicDTO, type VistaCatalogo,
} from '@mesaqr/shared';
import { api } from '../lib/api';
import { useAuth } from '../auth/AuthContext';
import { usePanel } from './PanelContext';
import { cargarLetra } from '../customer/temaCatalogo';

const COLORES = ['#FF5A1F', '#E63946', '#E64980', '#9C36B5', '#5F3DC4', '#2F80ED', '#0C8599', '#0FA968', '#FFB020', '#9C5B3B', '#C9A227', '#212529'];
const ESTILO: Record<EstiloCatalogo, { nombre: string; fondo: string; tarjeta: string }> = {
  crema: { nombre: 'Crema', fondo: '#FFF7EE', tarjeta: '#FFFFFF' },
  claro: { nombre: 'Blanco', fondo: '#FFFFFF', tarjeta: '#F2F2F4' },
  color: { nombre: 'Tu color', fondo: 'color', tarjeta: '#FFFFFF' },
  oscuro: { nombre: 'Oscuro', fondo: '#100D14', tarjeta: '#251E2E' },
};
const LETRA: Record<LetraCatalogo, { nombre: string; font: string }> = {
  moderna: { nombre: 'Moderna', font: 'Inter, system-ui, sans-serif' },
  elegante: { nombre: 'Elegante', font: "'Playfair Display', Georgia, serif" },
  divertida: { nombre: 'Divertida', font: "'Fredoka', sans-serif" },
  fuerte: { nombre: 'Fuerte', font: "'Oswald', sans-serif" },
};
const VISTA: Record<VistaCatalogo, { nombre: string; ayuda: string }> = {
  lista: { nombre: 'Lista', ayuda: 'Foto pequeña y descripción' },
  cuadricula: { nombre: 'Cuadrícula', ayuda: 'Dos por fila, foto cuadrada' },
  grande: { nombre: 'Fotos grandes', ayuda: 'Ideal si tienes buenas fotos' },
};
const ANUNCIOS = ['🔥 2x1 en hamburguesas los martes', '🛵 Delivery gratis en pedidos desde $15', '⭐ Nuevo: prueba nuestro combo de la casa', '🎉 10% de descuento pagando en divisas'];

export function DisenoCatalogoBox() {
  const { tenant, setTenant } = useAuth();
  const { show } = usePanel();
  const [tema, setTema] = useState<CatalogoTema>(() => temaCatalogo(tenant?.catalogo));
  const [color, setColor] = useState(tenant?.primaryColor ?? '#FF5A1F');
  const [guardando, setGuardando] = useState(false);
  const marco = useRef<HTMLIFrameElement>(null);

  useEffect(() => { setTema(temaCatalogo(tenant?.catalogo)); setColor(tenant?.primaryColor ?? '#FF5A1F'); }, [tenant?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // las 4 letras se ven en sus botones
  useEffect(() => { (Object.keys(LETRA) as LetraCatalogo[]).forEach((l) => cargarLetra(l)); }, []);

  // la vista previa (mismo sitio) recibe el diseño sin guardar
  const datos = { catalogo: tema, primaryColor: color };
  const enviar = () => marco.current?.contentWindow?.postMessage({ tipo: 'kf-tema', datos }, location.origin);
  useEffect(enviar); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const on = (e: MessageEvent) => { if (e.origin === location.origin && e.source === marco.current?.contentWindow && e.data?.tipo === 'kf-listo') enviar(); };
    window.addEventListener('message', on);
    return () => window.removeEventListener('message', on);
  });

  if (!tenant) return null;
  const guardado = JSON.stringify({ catalogo: temaCatalogo(tenant.catalogo), primaryColor: tenant.primaryColor ?? '#FF5A1F' });
  const cambios = JSON.stringify({ catalogo: tema, primaryColor: color }) !== guardado;
  const set = <K extends keyof CatalogoTema>(k: K, v: CatalogoTema[K]) => setTema((t) => ({ ...t, [k]: v }));
  const txt = (k: 'anuncio' | 'horario' | 'direccion' | 'mapsUrl' | 'instagram' | 'cerradoTexto') =>
    (e: React.ChangeEvent<HTMLInputElement>) => set(k, e.target.value || null);

  async function guardar() {
    setGuardando(true);
    try {
      const t = await api<TenantPublicDTO>('/tenant', { method: 'PATCH', body: { catalogo: tema, primaryColor: color } });
      setTenant(t);
      setTema(temaCatalogo(t.catalogo));
      show('¡Listo! Tu catálogo ya se ve así.', 'ok');
    } catch (e) { show((e as Error).message, 'err'); }
    finally { setGuardando(false); }
  }

  return (
    <div className="panelbox" id="diseno" style={{ gridColumn: '1 / -1' }}>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        <b style={{ fontSize: 16 }}>Diseño de tu catálogo</b><div className="spacer" />
        {cambios && <button className="btn ghost" onClick={() => { setTema(temaCatalogo(tenant.catalogo)); setColor(tenant.primaryColor ?? '#FF5A1F'); }}>Deshacer</button>}
        <button className="btn primary" disabled={!cambios || guardando} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar diseño'}</button>
      </div>
      <p className="xs dim" style={{ marginTop: 4 }}>Así lo ven tus clientes cuando abren tu link. Prueba lo que quieras: nada cambia hasta que toques Guardar.</p>

      <div className="dc-grid">
        <div className="stack" style={{ gap: 18 }}>
          <section>
            <span className="label">Empieza con una plantilla</span>
            <div className="dc-plantillas">
              {PLANTILLAS.map((p) => {
                const e = ESTILO[p.tema.estilo ?? 'crema'];
                return (
                  <button key={p.id} type="button" className="dc-plantilla" onClick={() => { setTema((t) => ({ ...t, ...p.tema })); setColor(p.color); }}>
                    <span className="dc-mini" style={{ background: e.fondo === 'color' ? `color-mix(in srgb, ${p.color} 12%, #fff)` : e.fondo }}>
                      <i style={{ background: p.color }} />
                      <em style={{ background: e.tarjeta }} /><em style={{ background: e.tarjeta }} />
                    </span>
                    <b style={{ fontFamily: LETRA[p.tema.letra ?? 'moderna'].font }}>{p.nombre}</b>
                  </button>
                );
              })}
            </div>
          </section>

          <section>
            <span className="label">Color principal</span>
            <div className="dc-colores">
              {COLORES.map((c) => (
                <button key={c} type="button" className={`dc-color${color.toLowerCase() === c.toLowerCase() ? ' on' : ''}`} style={{ background: c }} aria-label={`Color ${c}`} onClick={() => setColor(c)} />
              ))}
              <label className="dc-color dc-otro" title="Otro color">
                <input type="color" value={color} onChange={(e) => setColor(e.target.value)} aria-label="Escoger otro color" />
                <span>+</span>
              </label>
            </div>
          </section>

          <section>
            <span className="label">Fondo</span>
            <div className="dc-opciones c4">
              {(Object.keys(ESTILO) as EstiloCatalogo[]).map((k) => (
                <button key={k} type="button" className={`dc-op${tema.estilo === k ? ' on' : ''}`} onClick={() => set('estilo', k)}>
                  <span className="dc-fondo" style={{ background: ESTILO[k].fondo === 'color' ? `color-mix(in srgb, ${color} 14%, #fff)` : ESTILO[k].fondo }}>
                    <em style={{ background: ESTILO[k].tarjeta }} /><i style={{ background: color }} />
                  </span>
                  {ESTILO[k].nombre}
                </button>
              ))}
            </div>
          </section>

          <section>
            <span className="label">Letra de los títulos</span>
            <div className="dc-opciones c4">
              {(Object.keys(LETRA) as LetraCatalogo[]).map((k) => (
                <button key={k} type="button" className={`dc-op${tema.letra === k ? ' on' : ''}`} onClick={() => set('letra', k)}>
                  <span className="dc-letra" style={{ fontFamily: LETRA[k].font, textTransform: k === 'fuerte' ? 'uppercase' : undefined }}>{tenant.name.slice(0, 12) || 'Aa'}</span>
                  {LETRA[k].nombre}
                </button>
              ))}
            </div>
          </section>

          <section>
            <span className="label">Cómo se ven tus productos</span>
            <div className="dc-opciones c3">
              {(Object.keys(VISTA) as VistaCatalogo[]).map((k) => (
                <button key={k} type="button" className={`dc-op${tema.vista === k ? ' on' : ''}`} onClick={() => set('vista', k)}>
                  <span className={`dc-vista dc-vista-${k}`}><em /><em /><em /><em /></span>
                  {VISTA[k].nombre}
                  <small>{VISTA[k].ayuda}</small>
                </button>
              ))}
            </div>
          </section>

          <div className="dc-dos">
            <section>
              <span className="label">Portada</span>
              <div className="dc-seg">
                <button type="button" className={tema.portada === 'grande' ? 'on' : ''} onClick={() => set('portada', 'grande')}>Grande</button>
                <button type="button" className={tema.portada === 'compacta' ? 'on' : ''} onClick={() => set('portada', 'compacta')}>Compacta</button>
              </div>
            </section>
            <section>
              <span className="label">Esquinas</span>
              <div className="dc-seg">
                <button type="button" className={tema.bordes === 'redondos' ? 'on' : ''} onClick={() => set('bordes', 'redondos')}>Redondas</button>
                <button type="button" className={tema.bordes === 'rectos' ? 'on' : ''} onClick={() => set('bordes', 'rectos')}>Rectas</button>
              </div>
            </section>
          </div>
          <p className="xs dim" style={{ marginTop: -10 }}>La foto de portada, el logo y la frase se cambian arriba, en <a href="#link">Tu link</a>.</p>

          <section className="stack" style={{ gap: 10 }}>
            <span className="label" style={{ marginBottom: 0 }}>Mostrar</span>
            <label className="row dc-sw"><span style={{ flex: 1 }}>Precio en bolívares debajo del precio en $</span>
              <button type="button" className={`switch ${tema.verBs ? 'on' : ''}`} onClick={() => set('verBs', !tema.verBs)} aria-label="Mostrar precio en bolívares" /></label>
            <label className="row dc-sw"><span style={{ flex: 1 }}>Buscador del menú</span>
              <button type="button" className={`switch ${tema.buscador ? 'on' : ''}`} onClick={() => set('buscador', !tema.buscador)} aria-label="Mostrar buscador" /></label>
          </section>

          <section>
            <label className="label" htmlFor="dc-anuncio">Anuncio destacado <span className="dim">(opcional · {(tema.anuncio ?? '').length}/120)</span></label>
            <input id="dc-anuncio" className="input" maxLength={120} placeholder="Ej: 🔥 2x1 en hamburguesas los martes" value={tema.anuncio ?? ''} onChange={txt('anuncio')} />
            <div className="lc-ideas">{ANUNCIOS.map((a) => <button key={a} type="button" className="chip" onClick={() => set('anuncio', a)}>{a}</button>)}</div>
          </section>

          <section className="dc-dos">
            <div>
              <label className="label" htmlFor="dc-horario">Horario</label>
              <input id="dc-horario" className="input" maxLength={80} placeholder="Lun a Sáb · 6 p. m. a 11 p. m." value={tema.horario ?? ''} onChange={txt('horario')} />
            </div>
            <div>
              <label className="label" htmlFor="dc-ig">Instagram</label>
              <input id="dc-ig" className="input" maxLength={60} placeholder="@tulocal" autoCapitalize="none" value={tema.instagram ?? ''} onChange={txt('instagram')} />
            </div>
            <div>
              <label className="label" htmlFor="dc-dir">Dirección</label>
              <input id="dc-dir" className="input" maxLength={120} placeholder="Av. Principal, C.C. Plaza, local 4" value={tema.direccion ?? ''} onChange={txt('direccion')} />
            </div>
            <div>
              <label className="label" htmlFor="dc-maps">Link de Google Maps <span className="dim">(opcional)</span></label>
              <input id="dc-maps" className="input" maxLength={500} placeholder="https://maps.app.goo.gl/…" autoCapitalize="none" value={tema.mapsUrl ?? ''} onChange={txt('mapsUrl')} />
            </div>
          </section>
          <section>
            <label className="label" htmlFor="dc-cerrado">Aviso cuando no estás recibiendo pedidos</label>
            <input id="dc-cerrado" className="input" maxLength={160} placeholder="Ahora no estamos recibiendo pedidos por aquí" value={tema.cerradoTexto ?? ''} onChange={txt('cerradoTexto')} />
            <p className="xs dim" style={{ marginTop: 4 }}>Ej: “Abrimos hoy a las 6 p. m. ¡Te esperamos!”. El botón de WhatsApp sale solo si configuraste tu número.</p>
          </section>
        </div>

        <div className="dc-previa">
          <span className="label">Vista previa en vivo</span>
          <div className="dc-telefono">
            <iframe ref={marco} title="Vista previa de tu catálogo" src={`/p/${tenant.slug}?vista=panel`} onLoad={enviar} />
          </div>
          <div className="row" style={{ justifyContent: 'center', gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
            <a className="btn sm" href={`/p/${tenant.slug}`} target="_blank" rel="noreferrer">Abrir mi catálogo</a>
            {cambios && <span className="xs" style={{ color: 'var(--accent)', fontWeight: 700 }}>Sin guardar</span>}
          </div>
        </div>
      </div>
    </div>
  );
}
