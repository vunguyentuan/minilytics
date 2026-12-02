import { useSyncExternalStore, type ReactNode } from 'react';

/** Tiny global stores for toasts and confirm dialogs, so any component can raise one. */
function store<T>(initial: T) {
  let state = initial;
  const ls = new Set<() => void>();
  return {
    get: () => state,
    set(next: T) {
      state = next;
      ls.forEach((l) => l());
    },
    subscribe(l: () => void) {
      ls.add(l);
      return () => ls.delete(l);
    },
  };
}

export interface Toast {
  id: number;
  message: ReactNode;
  kind: 'info' | 'success' | 'error';
}
export const toasts = store<Toast[]>([]);
let nextId = 1;

export function toast(message: ReactNode, kind: Toast['kind'] = 'success', ms = kind === 'error' ? 5000 : 2400) {
  const id = nextId++;
  toasts.set([...toasts.get().slice(-2), { id, message, kind }]);
  setTimeout(() => dismissToast(id), ms);
}
export function dismissToast(id: number) {
  toasts.set(toasts.get().filter((t) => t.id !== id));
}
export const useToasts = () => useSyncExternalStore(toasts.subscribe, toasts.get);

export interface ConfirmOptions {
  title: string;
  body?: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  /** The user must type this exact text to enable the confirm button. */
  typeToConfirm?: string;
}
export const confirmState = store<(ConfirmOptions & { resolve: (ok: boolean) => void }) | null>(null);

/** In-app replacement for window.confirm(): resolves true when confirmed. */
export function confirmDialog(opts: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => confirmState.set({ ...opts, resolve }));
}
export const useConfirmState = () => useSyncExternalStore(confirmState.subscribe, confirmState.get);
