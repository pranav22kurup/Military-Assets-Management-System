import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { ThemePreference } from '@/types/api';

interface ThemeContextValue {
  preference: ThemePreference;
  resolvedTheme: 'light' | 'dark';
  applyPreference: (next: ThemePreference) => void;
}

const STORAGE_KEY = 'mams_theme_preference';

const ThemeContext = createContext<ThemeContextValue | null>(null);

function resolveSystemTheme(): 'light' | 'dark' {
  if (typeof window === 'undefined' || !window.matchMedia) return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function getInitialPreference(): ThemePreference {
  if (typeof window === 'undefined') return 'LIGHT';
  const stored = window.localStorage.getItem(STORAGE_KEY);
  if (stored === 'LIGHT' || stored === 'DARK' || stored === 'SYSTEM') return stored;
  return 'LIGHT';
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreference] = useState<ThemePreference>(getInitialPreference);
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>(() => {
    const initial = getInitialPreference();
    return initial === 'SYSTEM' ? resolveSystemTheme() : initial === 'DARK' ? 'dark' : 'light';
  });

  useEffect(() => {
    const apply = () => {
      const nextResolved =
        preference === 'SYSTEM' ? resolveSystemTheme() : preference === 'DARK' ? 'dark' : 'light';
      setResolvedTheme(nextResolved);
      document.documentElement.classList.toggle('dark', nextResolved === 'dark');
    };

    apply();
    window.localStorage.setItem(STORAGE_KEY, preference);

    if (preference === 'SYSTEM' && window.matchMedia) {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      const handler = () => apply();
      mq.addEventListener('change', handler);
      return () => mq.removeEventListener('change', handler);
    }
    return undefined;
  }, [preference]);

  return (
    <ThemeContext.Provider
      value={{
        preference,
        resolvedTheme,
        applyPreference: setPreference,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}
