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

/** Llama a la API (la cookie de sesión va sola). Lanza ApiError con el mensaje del servidor. */
export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown; auth?: boolean } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  let body: BodyInit | undefined;
  if (opts.body instanceof FormData) body = opts.body;
  else if (opts.body !== undefined) { headers['content-type'] = 'application/json'; body = JSON.stringify(opts.body); }

  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method: opts.method ?? (body ? 'POST' : 'GET'), headers, body, credentials: 'same-origin' });
  } catch {
    throw new ApiError(0, 'Sin conexión. Revisa tu internet e intenta de nuevo.');
  }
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

export const authApi = {
  login: (email: string, password: string) => api<AuthResponse>('/auth/login', { body: { email, password }, auth: false }),
  register: (b: { businessName: string; name: string; email: string; password: string }) =>
    api<AuthResponse>('/auth/register', { body: b, auth: false }),
  me: () => api<Omit<AuthResponse, 'token'>>('/auth/me'),
  logout: () => api('/auth/logout', { method: 'POST' }),
  logoutAll: () => api('/auth/logout-all', { method: 'POST' }),
  /** "Probar la demo": crea un restaurante de prueba solo para este visitante */
  demo: () => api<AuthResponse>('/auth/demo', { method: 'POST', auth: false }),
  /** En la demo: ver el sistema como otro rol */
  demoRol: (role: string) => api<AuthResponse>('/auth/demo/rol', { body: { role } }),
};
