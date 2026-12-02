import { useCallback, useEffect, useState } from 'react';
import { api } from './api';

/**
 * Fetch `url` whenever it changes (or `reloadKey` bumps). `null` skips fetching.
 * While a new url loads, the previous data stays available; `fresh` says whether it belongs to the current url.
 */
export function useApi<T>(url: string | null, reloadKey = 0) {
  const [state, setState] = useState<{ url: string | null; data: T | null }>({ url: null, data: null });
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!url) return;
    let alive = true;
    setLoading(true);
    setError(null);
    api<T>(url)
      .then((d) => alive && setState({ url, data: d }))
      .catch((e) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [url, reloadKey, nonce]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return { data: state.data, fresh: state.url === url, error, loading, reload };
}
