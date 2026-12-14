import AsyncStorage from '@react-native-async-storage/async-storage';
import type { UserRole } from '@batterypro/shared';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

import { apiRequest } from '@/services/api';

const STORAGE_KEY = 'batterypro_auth_session_v1';

export interface ErpUser {
  id: string;
  fullName: string;
  email: string;
  phone?: string | null;
  role: UserRole;
  dealerId?: string | null;
  lastLoginAt?: string | null;
  dealer?: {
    id: string;
    name: string;
    code: string;
    outstandingBalance: string | number;
  } | null;
}

interface AuthContextValue {
  token: string | null;
  user: ErpUser | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  adminLogin: (email: string, password: string, adminPin: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<ErpUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void (async () => {
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as { token: string; user: ErpUser };
          if (parsed.token && parsed.user) {
            setToken(parsed.token);
            setUser(parsed.user);
          }
        }
      } catch {
        // Ignore corrupt cache
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const persistSession = useCallback(async (res: { token: string; user: ErpUser }) => {
    setToken(res.token);
    setUser(res.user);
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(res));
  }, []);

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await apiRequest<{ token: string; user: ErpUser }>('/api/auth/login', {
        method: 'POST',
        body: { email, password },
      });
      await persistSession(res);
    },
    [persistSession],
  );

  const adminLogin = useCallback(
    async (email: string, password: string, adminPin: string) => {
      const res = await apiRequest<{ token: string; user: ErpUser }>('/api/auth/admin/login', {
        method: 'POST',
        body: { email, password, adminPin },
      });
      await persistSession(res);
    },
    [persistSession],
  );

  const logout = useCallback(async () => {
    setToken(null);
    setUser(null);
    await AsyncStorage.removeItem(STORAGE_KEY);
  }, []);

  return (
    <AuthContext.Provider value={{ token, user, loading, login, adminLogin, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
