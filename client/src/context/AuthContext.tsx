import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch, getStoredToken, setStoredToken } from '../api/client';
import type { User } from '../types';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  alertCount: number;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshAlertCount: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [alertCount, setAlertCount] = useState(0);

  const refreshAlertCount = useCallback(async () => {
    try {
      const res = await apiFetch<{ count: number }>('/api/alerts/count');
      setAlertCount(res.count);
    } catch {
      setAlertCount(0);
    }
  }, []);

  useEffect(() => {
    let active = true;
    async function hydrate() {
      if (!getStoredToken()) {
        // Still check cookie session if present
        try {
          const res = await apiFetch<{ user: User }>('/api/auth/me');
          if (active) {
            setUser(res.user);
          }
        } catch {
          if (active) setUser(null);
        } finally {
          if (active) setLoading(false);
        }
        return;
      }

      try {
        const res = await apiFetch<{ user: User }>('/api/auth/me');
        if (active) setUser(res.user);
      } catch {
        setStoredToken(null);
        if (active) setUser(null);
      } finally {
        if (active) setLoading(false);
      }
    }
    hydrate();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (user?.role === 'recruiter') {
      refreshAlertCount();
    } else {
      setAlertCount(0);
    }
  }, [user, refreshAlertCount]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await apiFetch<{ user: User; token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setStoredToken(res.token);
    setUser(res.user);
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore network error during logout
    }
    setStoredToken(null);
    setUser(null);
    setAlertCount(0);
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, alertCount, login, logout, refreshAlertCount }}>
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
