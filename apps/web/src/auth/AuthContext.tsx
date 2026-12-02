import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { desactivarPush } from '../lib/push';
import type { AuthResponse, TenantPublicDTO, UserDTO } from '@mesaqr/shared';
import { authApi } from '../lib/api';

interface AuthState {
  user: UserDTO | null;
  tenant: TenantPublicDTO | null;
  ready: boolean;
  signIn: (r: Omit<AuthResponse, 'token'>) => void;
  signOut: () => void;
  setTenant: (t: TenantPublicDTO) => void;
}

const Ctx = createContext<AuthState | null>(null);

/** Sesión del personal. La sesión vive en una cookie httpOnly: aquí solo se guarda quién es. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserDTO | null>(null);
  const [tenant, setTenant] = useState<TenantPublicDTO | null>(null);
  const [ready, setReady] = useState(false);
  // el menú del cliente no necesita sesión: no se consulta ahí
  const esCliente = typeof window !== 'undefined' && window.location.pathname.startsWith('/m/');

  const forget = useCallback(() => { setUser(null); setTenant(null); }, []);
  const signOut = useCallback(() => {
    // este equipo deja de recibir avisos de este usuario (antes de cerrar la sesión)
    void desactivarPush().catch(() => {}).finally(() => { forget(); authApi.logout().catch(() => {}); });
  }, [forget]);

  useEffect(() => {
    if (esCliente) { setReady(true); return; }
    authApi.me()
      .then((r) => { setUser(r.user); setTenant(r.tenant); })
      .catch(() => forget())
      .finally(() => setReady(true));
  }, [esCliente, forget]);

  useEffect(() => {
    const h = () => forget();
    window.addEventListener('mesaqr:logout', h);
    return () => window.removeEventListener('mesaqr:logout', h);
  }, [forget]);

  const signIn = (r: Omit<AuthResponse, 'token'>) => { setUser(r.user); setTenant(r.tenant); };

  return <Ctx.Provider value={{ user, tenant, ready, signIn, signOut, setTenant }}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAuth fuera de AuthProvider');
  return c;
}
