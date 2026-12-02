import { useEffect, useSyncExternalStore } from 'react';
import { useMediaQuery } from './hooks';

export type ThemePref = 'system' | 'light' | 'dark';
const KEY = 'ml:theme';
const listeners = new Set<() => void>();

function read(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

export function setTheme(t: ThemePref) {
  try {
    localStorage.setItem(KEY, t);
  } catch {}
  listeners.forEach((l) => l());
}

/** The saved preference, and whether dark is showing right now. Keeps <html class="dark"> in step. */
export function useTheme() {
  const pref = useSyncExternalStore((cb) => {
    listeners.add(cb);
    return () => listeners.delete(cb);
  }, read);
  const systemDark = useMediaQuery('(prefers-color-scheme: dark)');
  const dark = pref === 'dark' || (pref === 'system' && systemDark);
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
  }, [dark]);
  return { pref, dark, setTheme };
}

/** Whether dark mode is showing, for code that needs literal colors (charts). */
export function useIsDark() {
  return useTheme().dark;
}
