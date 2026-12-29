import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { hasPermission, type RolePermissions, type UserRole } from '@qiyas/shared';
import { apiRequest } from '../lib/api';

export interface SessionUser {
  id: string;
  tenantId: string;
  email: string;
  fullName: string;
  role: UserRole;
}

export interface TenantBrief {
  id: string;
  companyName: string;
  defaultEmirate: string;
  currency: string;
  vatRatePct: number;
  minGrossMarginPct: number;
}

export interface LayaStatus {
  live: boolean;
  engine: 'laya-serve' | 'fallback-rules';
  baseUrl: string;
  minConfidence: number;
  message: string;
}

interface AuthContextValue {
  user: SessionUser | null;
  tenant: TenantBrief | null;
  laya: LayaStatus | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  can: <K extends keyof RolePermissions>(perm: K) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [tenant, setTenant] = useState<TenantBrief | null>(null);
  const [laya, setLaya] = useState<LayaStatus | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const data = await apiRequest<{ user: SessionUser; tenant: TenantBrief; laya: LayaStatus }>(
        '/api/v1/auth/me',
      );
      setUser(data.user);
      setTenant(data.tenant);
      setLaya(data.laya);
    } catch {
      setUser(null);
      setTenant(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const login = useCallback(
    async (email: string, password: string) => {
      await apiRequest('/api/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      await refresh();
    },
    [refresh],
  );

  const logout = useCallback(async () => {
    await apiRequest('/api/v1/auth/logout', { method: 'POST' });
    setUser(null);
    setTenant(null);
  }, []);

  const can = useCallback(
    <K extends keyof RolePermissions>(perm: K) =>
      user ? hasPermission(user.role, perm) : false,
    [user],
  );

  return (
    <AuthContext.Provider value={{ user, tenant, laya, loading, login, logout, refresh, can }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
