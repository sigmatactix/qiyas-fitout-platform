import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export type QiyasThemeId = 'teal' | 'limestone' | 'slate' | 'brass';
export type ColorMode = 'auto' | 'light' | 'dark';

export interface ThemeMeta {
  id: QiyasThemeId;
  name: string;
  description: string;
  lightSwatch: string;
  darkSwatch: string;
  lightCanvas: string;
}

export const QIYAS_THEMES: ThemeMeta[] = [
  {
    id: 'teal',
    name: 'Architectural teal',
    description: 'Drafting teal on cool limestone — default studio identity.',
    lightSwatch: '#0f5c5e',
    darkSwatch: '#53b8ba',
    lightCanvas: '#f4f6f6',
  },
  {
    id: 'limestone',
    name: 'Warm limestone',
    description: 'Muted walnut bronze on warm alabaster stone.',
    lightSwatch: '#7c4f28',
    darkSwatch: '#dfa36e',
    lightCanvas: '#f6f3ee',
  },
  {
    id: 'slate',
    name: 'Drafting slate',
    description: 'Blueprint cobalt on crisp engineering paper.',
    lightSwatch: '#214f84',
    darkSwatch: '#78aef0',
    lightCanvas: '#f2f5f9',
  },
  {
    id: 'brass',
    name: 'Desert brass',
    description: 'Burnished architectural brass on bone neutral surfaces.',
    lightSwatch: '#755712',
    darkSwatch: '#e0b853',
    lightCanvas: '#f6f4ee',
  },
];

const THEME_KEY = 'qiyas.theme';
const MODE_KEY = 'qiyas.colorMode';

function readStoredTheme(): QiyasThemeId {
  try {
    const val = localStorage.getItem(THEME_KEY);
    if (val === 'teal' || val === 'limestone' || val === 'slate' || val === 'brass') return val;
  } catch {
    // ignore storage failures
  }
  return 'teal';
}

function readStoredMode(): ColorMode {
  try {
    const val = localStorage.getItem(MODE_KEY);
    if (val === 'auto' || val === 'light' || val === 'dark') return val;
  } catch {
    // ignore storage failures
  }
  return 'auto';
}

function getSystemIsDark(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

interface ThemeContextValue {
  theme: QiyasThemeId;
  colorMode: ColorMode;
  resolvedMode: 'light' | 'dark';
  setTheme: (next: QiyasThemeId) => void;
  setColorMode: (next: ColorMode) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<QiyasThemeId>(readStoredTheme);
  const [colorMode, setColorModeState] = useState<ColorMode>(readStoredMode);
  const [systemDark, setSystemDark] = useState<boolean>(getSystemIsDark);

  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  const resolvedMode: 'light' | 'dark' = colorMode === 'auto' ? (systemDark ? 'dark' : 'light') : colorMode;

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.dataset.colorMode = resolvedMode;
    root.style.colorScheme = resolvedMode;
  }, [theme, resolvedMode]);

  const setTheme = useCallback((next: QiyasThemeId) => {
    setThemeState(next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  const setColorMode = useCallback((next: ColorMode) => {
    setColorModeState(next);
    try {
      localStorage.setItem(MODE_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  const value = useMemo(
    () => ({ theme, colorMode, resolvedMode, setTheme, setColorMode }),
    [theme, colorMode, resolvedMode, setTheme, setColorMode],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}
