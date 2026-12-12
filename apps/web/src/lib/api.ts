import type { AuthResponse } from '@mesaqr/shared';


export const storage = {
  get(key: string): string | null {
    try { return localStorage.getItem(key); } catch { return null; }
  },
  set(key: string, value: string) {
    try { localStorage.setItem(key, value); } catch { /* modo privado */ }
  },
  remove(key: string) {
    try { localStorage.removeItem(key); } catch { /* modo privado */ }
  },
};

// La sesión ya NO se guarda en el navegador: viaja en una cookie httpOnly que el
// JavaScript de la página no puede leer. Se borra el token que guardaban versiones viejas.
storage.remove('mesaqr.token');

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

// ---------------------------------------------------------------- estado de la conexión
// Si se cae el internet, las acciones (marcar listo, cobrar, pedir…) se reintentan solas un rato
// con la misma "Idempotency-Key": si el servidor ya la había recibido, no se hace dos veces.
export interface EstadoRed { sinRed: boolean; pendientes: number }
let red: EstadoRed = { sinRed: typeof navigator !== 'undefined' && navigator.onLine === false, pendientes: 0 };
const oyentes = new Set<() => void>();
export function setRed(c: Partial<EstadoRed>) {
  const n = { ...red, ...c };
  if (n.sinRed === red.sinRed && n.pendientes === red.pendientes) return;
  red = n; oyentes.forEach((f) => f());
}
export const red$ = {
  get: () => red,
  subscribe: (f: () => void) => { oyentes.add(f); return () => { oyentes.delete(f); }; },
};
if (typeof window !== 'undefined') {
  window.addEventListener('offline', () => setRed({ sinRed: true }));
  window.addEventListener('online', () => window.dispatchEvent(new Event('kf:reintentar')));
}

/** Tiempo máximo que una acción se sigue reintentando sin internet. */
const REINTENTAR_MS = 90_000;

function clave(): string {
  try { return crypto.randomUUID(); } catch {
    return Array.from({ length: 24 }, () => Math.floor(Math.random() * 36).toString(36)).join('');
  }
}

/** Espera `ms` o hasta que vuelva el internet (lo que pase primero). */
function pausa(ms: number) {
  return new Promise<void>((r) => {
    const fin = () => { clearTimeout(t); window.removeEventListener('kf:reintentar', fin); r(); };
    const t = setTimeout(fin, ms);
    window.addEventListener('kf:reintentar', fin);
  });
}

/** Llama a la API (la cookie de sesión va sola). Lanza ApiError con el mensaje del servidor. */
export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown; auth?: boolean } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  let body: BodyInit | undefined;
  if (opts.body instanceof FormData) body = opts.body;
  else if (opts.body !== undefined) { headers['content-type'] = 'application/json'; body = JSON.stringify(opts.body); }
  const method = opts.method ?? (body ? 'POST' : 'GET');
  // las lecturas no se reintentan aquí (se recargan solas al volver la conexión)
  const reintenta = method !== 'GET';
  if (reintenta) headers['idempotency-key'] = clave();

  const inicio = Date.now();
  let res: Response | null = null;
  let esperando = false;
  try {
    for (let intento = 0; ; intento++) {
      try {
        res = await fetch(`/api${path}`, { method, headers, body, credentials: 'same-origin' });
        // 502/503/504: el servidor se está reiniciando (actualización) o el proxy no lo alcanza
        if (![502, 503, 504].includes(res.status)) break;
      } catch {
        res = null;
      }
      setRed({ sinRed: true });
      if (!reintenta || Date.now() - inicio > REINTENTAR_MS) break;
      if (!esperando) { esperando = true; setRed({ pendientes: red.pendientes + 1 }); }
      await pausa(Math.min(1000 * 2 ** intento, 8000));
    }
  } finally {
    if (esperando) setRed({ pendientes: Math.max(0, red.pendientes - 1) });
  }
  if (!res || [502, 503, 504].includes(res.status)) {
    throw new ApiError(0, 'Sin conexión. Revisa tu internet e intenta de nuevo.');
  }
  setRed({ sinRed: false });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && opts.auth !== false && path !== '/auth/login' && path !== '/auth/me') {
      window.dispatchEvent(new Event('mesaqr:logout'));
    }
    throw new ApiError(res.status, (data as { error?: string }).error ?? 'Ocurrió un error');
  }
  return data as T;
}

/** Adónde volver al salir: el link del equipo (si se entró con PIN en este equipo) o el login con correo. */
export function rutaEntrada() {
  const slug = storage.get('kf.equipo');
  return slug && storage.get('kf.entrada') === 'equipo' ? `/equipo/${slug}` : '/login';
}

export const authApi = {
  login: (email: string, password: string) => api<AuthResponse>('/auth/login', { body: { email, password }, auth: false }),
  register: (b: { businessName: string; name: string; email: string; password: string }) =>
    api<AuthResponse>('/auth/register', { body: b, auth: false }),
  me: () => api<Omit<AuthResponse, 'token'>>('/auth/me'),
  /** Equipo: entrar con el link del local, el usuario y el PIN */
  pin: (slug: string, username: string, pin: string) => api<AuthResponse>('/auth/pin', { body: { slug, username, pin }, auth: false }),
  equipo: (slug: string) => api<{ name: string; slug: string; logoUrl: string | null; primaryColor: string | null; suspended: boolean }>(`/auth/equipo/${encodeURIComponent(slug)}`, { auth: false }),
  logout: () => api('/auth/logout', { method: 'POST' }),
  logoutAll: () => api('/auth/logout-all', { method: 'POST' }),
  /** "Probar la demo": crea un restaurante de prueba solo para este visitante */
  demo: () => api<AuthResponse>('/auth/demo', { method: 'POST', auth: false }),
  /** En la demo: ver el sistema como otro rol */
  demoRol: (role: string) => api<AuthResponse>('/auth/demo/rol', { body: { role } }),
};
