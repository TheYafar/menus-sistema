import type { AuthResponse } from '@mesaqr/shared';

const TOKEN_KEY = 'mesaqr.token';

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

export const getToken = () => storage.get(TOKEN_KEY);
export const setToken = (t: string | null) => (t ? storage.set(TOKEN_KEY, t) : storage.remove(TOKEN_KEY));

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** Llama a la API. Si hay sesión, envía el token. Lanza ApiError con el mensaje del servidor. */
export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown; auth?: boolean } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  const token = opts.auth === false ? null : getToken();
  if (token) headers.authorization = `Bearer ${token}`;
  let body: BodyInit | undefined;
  if (opts.body instanceof FormData) body = opts.body;
  else if (opts.body !== undefined) { headers['content-type'] = 'application/json'; body = JSON.stringify(opts.body); }

  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method: opts.method ?? (body ? 'POST' : 'GET'), headers, body });
  } catch {
    throw new ApiError(0, 'Sin conexión. Revisa tu internet e intenta de nuevo.');
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && token && path !== '/auth/login') {
      setToken(null);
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
};

/** Descarga un recurso protegido (ej. QR) como URL local. */
export async function fetchBlobUrl(path: string): Promise<string> {
  const res = await fetch(`/api${path}`, { headers: { authorization: `Bearer ${getToken() ?? ''}` } });
  if (!res.ok) throw new ApiError(res.status, 'No se pudo cargar');
  return URL.createObjectURL(await res.blob());
}
