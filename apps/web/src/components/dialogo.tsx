/**
 * Diálogos propios de la app (en lugar de prompt() y confirm() del navegador, que se ven
 * feos, muestran el dominio y en algunos teléfonos se bloquean).
 *
 *   const nombre = await preguntar({ titulo: 'Nueva categoría', placeholder: 'Ej: Bebidas' });
 *   if (await confirmar({ titulo: '¿Borrar la mesa?', peligro: true })) …
 *
 * <Dialogos /> debe estar montado una vez (lo hace el panel).
 */
import { useEffect, useRef, useState } from 'react';

interface Pregunta {
  titulo: string;
  texto?: string;
  /** si está, se pide escribir algo */
  campo?: { valor?: string; placeholder?: string; etiqueta?: string; minimo?: number; max?: number; sugerencias?: string[] };
  aceptar?: string;
  cancelar?: string;
  peligro?: boolean;
}
type Pendiente = Pregunta & { responder: (v: string | null) => void };

let mostrar: ((p: Pendiente) => void) | null = null;

function abrir(p: Pregunta) {
  return new Promise<string | null>((responder) => {
    if (!mostrar) { responder(null); return; }
    mostrar({ ...p, responder });
  });
}

/** Pide un texto. Devuelve null si se cancela. */
export function preguntar(p: Omit<Pregunta, 'campo'> & { valor?: string; placeholder?: string; etiqueta?: string; minimo?: number; max?: number; sugerencias?: string[] }) {
  const { valor, placeholder, etiqueta, minimo, max, sugerencias, ...resto } = p;
  return abrir({ ...resto, campo: { valor, placeholder, etiqueta, minimo, max, sugerencias } });
}

/** Pregunta sí o no. */
export async function confirmar(p: Pregunta | string) {
  return (await abrir(typeof p === 'string' ? { titulo: p } : p)) !== null;
}

export function Dialogos() {
  const [p, setP] = useState<Pendiente | null>(null);
  const [valor, setValor] = useState('');
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    mostrar = (n) => { setValor(n.campo?.valor ?? ''); setP(n); };
    return () => { mostrar = null; };
  }, []);
  useEffect(() => {
    if (!p) return;
    const t = setTimeout(() => (p.campo ? input.current?.select() : undefined), 30);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') cerrar(null); };
    window.addEventListener('keydown', onKey);
    return () => { clearTimeout(t); window.removeEventListener('keydown', onKey); };
  }); // eslint-disable-line react-hooks/exhaustive-deps

  if (!p) return null;
  function cerrar(v: string | null) { p!.responder(v); setP(null); }
  const minimo = p.campo?.minimo ?? 1;
  const vale = !p.campo || valor.trim().length >= minimo;
  const enviar = () => { if (vale) cerrar(p.campo ? valor.trim() : ''); };

  return (
    <div className="overlay center dlg-ov" onClick={() => cerrar(null)}>
      <form className="sheet dlg" role="dialog" aria-modal="true" aria-labelledby="dlg-t" onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => { e.preventDefault(); enviar(); }}>
        <h3 id="dlg-t">{p.titulo}</h3>
        {p.texto && <p className="dlg-txt">{p.texto}</p>}
        {p.campo && (
          <>
            {p.campo.etiqueta && <label className="label" htmlFor="dlg-i">{p.campo.etiqueta}</label>}
            <input id="dlg-i" ref={input} className="input" value={valor} placeholder={p.campo.placeholder} maxLength={p.campo.max ?? 80}
              list={p.campo.sugerencias?.length ? 'dlg-sug' : undefined} onChange={(e) => setValor(e.target.value)} autoComplete="off" />
            {!!p.campo.sugerencias?.length && (
              <div className="dlg-sug">
                {p.campo.sugerencias.map((s) => <button type="button" key={s} className="chip" onClick={() => setValor(s)}>{s}</button>)}
              </div>
            )}
          </>
        )}
        <div className="dlg-acc">
          <button type="button" className="btn" onClick={() => cerrar(null)}>{p.cancelar ?? 'Cancelar'}</button>
          <button type="submit" className={`btn ${p.peligro ? 'danger-solid' : 'primary'}`} disabled={!vale} autoFocus={!p.campo}>{p.aceptar ?? 'Aceptar'}</button>
        </div>
      </form>
    </div>
  );
}
