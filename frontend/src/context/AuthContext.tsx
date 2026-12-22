import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { apiRequest, setAccessToken, setApiAuthHandlers } from '@/api/client';
import { useTheme } from '@/context/ThemeContext';
import type { AuthUser, ThemePreference } from '@/types/api';

interface AuthContextValue {
  user: AuthUser | null;
  accessToken: string | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
  updateThemePreference: (themePreference: ThemePreference) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const { applyPreference } = useTheme();
  const queryClient = useQueryClient();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [accessToken, setTokenState] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const clearSession = useCallback(() => {
    setAccessToken(null);
    setTokenState(null);
    setUser(null);
    queryClient.clear();
  }, [queryClient]);

  useEffect(() => {
    setApiAuthHandlers({
      getToken: () => accessToken,
      onRefresh: (token) => {
        setTokenState(token);
      },
      onLogout: clearSession,
    });
  }, [accessToken, clearSession]);

  // Attempt silent session restoration via HttpOnly refresh cookie on initial load
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiRequest<{ data: { accessToken: string; user: AuthUser } }>(
          '/auth/refresh',
          { method: 'POST', skipAuthRefresh: true },
        );
        if (!active) return;
        setAccessToken(res.data.accessToken);
        setTokenState(res.data.accessToken);
        setUser(res.data.user);
        applyPreference(res.data.user.themePreference);
      } catch {
        if (active) clearSession();
      } finally {
        if (active) setIsLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [applyPreference, clearSession]);

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await apiRequest<{ data: { accessToken: string; user: AuthUser } }>(
        '/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({ email, password }),
          skipAuthRefresh: true,
        },
      );
      queryClient.clear();
      setAccessToken(res.data.accessToken);
      setTokenState(res.data.accessToken);
      setUser(res.data.user);
      applyPreference(res.data.user.themePreference);
      return res.data.user;
    },
    [applyPreference, queryClient],
  );

  const logout = useCallback(async () => {
    try {
      await apiRequest('/auth/logout', { method: 'POST', skipAuthRefresh: true });
    } catch {
      // Ignore network errors on logout
    } finally {
      clearSession();
    }
  }, [clearSession]);

  const updateThemePreference = useCallback(
    async (themePreference: ThemePreference) => {
      // Apply instantly for responsive feedback, then persist to PostgreSQL
      applyPreference(themePreference);
      const res = await apiRequest<{ data: AuthUser }>('/auth/preferences', {
        method: 'PATCH',
        body: JSON.stringify({ themePreference }),
      });
      setUser(res.data);
      applyPreference(res.data.themePreference);
    },
    [applyPreference],
  );

  return (
    <AuthContext.Provider
      value={{ user, accessToken, isLoading, login, logout, updateThemePreference }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
