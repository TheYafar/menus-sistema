import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { AuthResponse, TenantPublicDTO, UserDTO } from '@mesaqr/shared';
import { authApi, getToken, setToken } from '../lib/api';

interface AuthState {
  user: UserDTO | null;
  tenant: TenantPublicDTO | null;
  token: string | null;
  ready: boolean;
  signIn: (r: AuthResponse) => void;
  signOut: () => void;
  setTenant: (t: TenantPublicDTO) => void;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setTok] = useState<string | null>(getToken());
  const [user, setUser] = useState<UserDTO | null>(null);
  const [tenant, setTenant] = useState<TenantPublicDTO | null>(null);
  const [ready, setReady] = useState(!getToken());

  const signOut = useCallback(() => {
    setToken(null);
    setTok(null);
    setUser(null);
    setTenant(null);
  }, []);

  useEffect(() => {
    if (!token) { setReady(true); return; }
    authApi.me()
      .then((r) => { setUser(r.user); setTenant(r.tenant); })
      .catch(() => signOut())
      .finally(() => setReady(true));
  }, [token, signOut]);

  useEffect(() => {
    const h = () => signOut();
    window.addEventListener('mesaqr:logout', h);
    return () => window.removeEventListener('mesaqr:logout', h);
  }, [signOut]);

  const signIn = (r: AuthResponse) => {
    setToken(r.token);
    setTok(r.token);
    setUser(r.user);
    setTenant(r.tenant);
  };

  return <Ctx.Provider value={{ user, tenant, token, ready, signIn, signOut, setTenant }}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAuth fuera de AuthProvider');
  return c;
}
