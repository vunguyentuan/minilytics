import { useCallback, useEffect, useState } from 'react';
import { api } from './api';

/**
 * Responses by url, newest last. Coming back to a period, tab or page shows what it showed before right away
 * while a fresh copy loads, instead of a skeleton.
 */
const cache = new Map<string, unknown>();
const MAX_ENTRIES = 150;
const STORE_PREFIX = 'ml:cache:';

function remember(url: string, data: unknown, persist: boolean) {
  cache.delete(url);
  cache.set(url, data);
  if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value!);
  if (persist) {
    try {
      localStorage.setItem(STORE_PREFIX + url, JSON.stringify(data));
    } catch {}
  }
}

function recall(url: string, persist: boolean): unknown {
  if (cache.has(url)) return cache.get(url);
  if (!persist) return undefined;
  try {
    const raw = localStorage.getItem(STORE_PREFIX + url);
    if (raw === null) return undefined;
    const data = JSON.parse(raw);
    cache.set(url, data);
    return data;
  } catch {
    return undefined;
  }
}

/** Forgets every response, kept or not. Called on sign-out. */
export function clearApiCache() {
  cache.clear();
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(STORE_PREFIX)) localStorage.removeItem(k);
  } catch {}
}

/**
 * Fetch `url` whenever it changes (or `reloadKey` bumps). `null` skips fetching.
 * A response seen before for `url` is returned at once and refreshed in the background. Otherwise the previous
 * url's data stays available while the new one loads; `fresh` says whether `data` belongs to the current url.
 * `persist` keeps the response across visits (in localStorage): only for responses without secrets.
 */
export function useApi<T>(url: string | null, reloadKey = 0, { persist = false } = {}) {
  const [state, setState] = useState<{ url: string | null; data: T | null }>(() => ({
    url,
    data: url ? ((recall(url, persist) as T | undefined) ?? null) : null,
  }));
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!url) return;
    let alive = true;
    setLoading(true);
    setError(null);
    api<T>(url)
      .then((d) => {
        remember(url, d, persist);
        if (alive) setState({ url, data: d });
      })
      .catch((e) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [url, reloadKey, nonce, persist]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  // On a url change, a remembered response stands in until the request above answers.
  const hit = url !== null && state.url !== url ? (recall(url, persist) as T | undefined) : undefined;
  if (hit !== undefined) return { data: hit, fresh: true, error, loading, reload };
  return { data: state.data, fresh: state.url === url && state.data !== null, error, loading, reload };
}
