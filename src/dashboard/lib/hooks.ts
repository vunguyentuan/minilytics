import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (cb: () => void) => {
      const m = window.matchMedia(query);
      m.addEventListener('change', cb);
      return () => m.removeEventListener('change', cb);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
}

/** Phones: dropdowns and dialogs become bottom sheets. */
export const useIsMobile = () => useMediaQuery('(max-width: 639px)');
/** A mouse or trackpad, as opposed to touch. */
export const useFinePointer = () => useMediaQuery('(hover: hover) and (pointer: fine)');

export function useDocumentTitle(title: string | null | undefined) {
  useEffect(() => {
    if (title) document.title = title === 'Minilytics' ? title : `${title} · Minilytics`;
  }, [title]);
}

export function useLocalStorage<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? initial : (JSON.parse(raw) as T);
    } catch {
      return initial;
    }
  });
  const set = useCallback(
    (v: T) => {
      setValue(v);
      try {
        localStorage.setItem(key, JSON.stringify(v));
      } catch {}
    },
    [key],
  );
  return [value, set] as const;
}

/** True when typing in a field, so single-key shortcuts don't fire. */
export function isTyping(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  return !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
}

/** Single-key shortcuts, ignored while typing, with a modifier held, or while a dialog or menu is open. */
export function useHotkeys(map: Record<string, (e: KeyboardEvent) => void>, enabled = true) {
  const ref = useRef(map);
  ref.current = map;
  useEffect(() => {
    if (!enabled) return;
    const on = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e) || e.defaultPrevented) return;
      if (document.querySelector('[role="dialog"],[role="menu"]')) return;
      const key = e.key === '/' && e.shiftKey ? '?' : e.key;
      const fn = ref.current[key] ?? ref.current[key.toLowerCase()];
      if (fn) {
        e.preventDefault();
        fn(e);
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [enabled]);
}

/** Calls `fn` every `ms` while the tab is visible, and right away when it becomes visible after `ms`. */
export function useVisibleInterval(fn: () => void, ms: number | null) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (ms === null) return;
    let last = Date.now();
    const tick = () => {
      if (document.visibilityState !== 'visible') return;
      last = Date.now();
      ref.current();
    };
    const id = window.setInterval(tick, ms);
    const onVis = () => document.visibilityState === 'visible' && Date.now() - last >= ms && tick();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [ms]);
}

/** Re-renders every `ms`, for "x minutes ago" labels. */
export function useNow(ms = 30_000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return now;
}
