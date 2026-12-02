import { Component, useEffect, useState, type ReactNode } from 'react';
import { Logo } from './components/Logo';
import { ConfirmHost, Toaster } from './components/ui';
import { api } from './lib/api';
import { navigate, usePath } from './lib/router';
import { clearApiCache } from './lib/useApi';
import { useTheme } from './lib/theme';
import { Dashboard } from './pages/Dashboard';
import { Login } from './pages/Login';
import { Settings } from './pages/Settings';
import { Sites } from './pages/Sites';

export { navigate };

const AUTH_HINT = 'ml:signed-in';

export function App() {
  const path = usePath();
  // Signed in last time: render straight away so the page's data loads alongside the login check instead of
  // after it. If the cookie has expired, the check (or any 401) brings the login form back.
  const [auth, setAuthState] = useState<boolean | null>(() => (localStorage.getItem(AUTH_HINT) ? true : null));
  useTheme(); // keeps the dark class in step with the system setting

  useEffect(() => {
    const setAuth = (v: boolean) => {
      setAuthState(v);
      try {
        if (v) localStorage.setItem(AUTH_HINT, '1');
        else localStorage.removeItem(AUTH_HINT);
      } catch {}
      if (!v) clearApiCache();
    };
    api<{ loggedIn: boolean }>('/api/auth/me').then(
      (r) => setAuth(r.loggedIn),
      () => setAuthState((a) => a ?? false), // offline: keep showing what we have
    );
    const out = () => setAuth(false);
    const login = () => setAuth(true);
    window.addEventListener('ml:logout', out);
    window.addEventListener('ml:login', login);
    return () => {
      window.removeEventListener('ml:logout', out);
      window.removeEventListener('ml:login', login);
    };
  }, []);

  let page: ReactNode;
  if (auth === null) page = <Boot />;
  else if (!auth) page = <Login onLogin={() => window.dispatchEvent(new Event('ml:login'))} />;
  else {
    const settings = /^\/site\/([\w-]+)\/settings\/?$/.exec(path);
    const site = /^\/site\/([\w-]+)\/?$/.exec(path);
    if (settings) page = <Settings key={settings[1]} siteId={settings[1]} />;
    else if (site) page = <Dashboard key={site[1]} siteId={site[1]} />;
    else if (path === '/' || path === '') page = <Sites />;
    else page = <NotFound />;
  }

  return (
    <ErrorBoundary>
      {page}
      <Toaster />
      <ConfirmHost />
    </ErrorBoundary>
  );
}

function Boot() {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center">
      <div className="animate-pulse opacity-60">
        <Logo />
      </div>
    </div>
  );
}

export function NotFound({ message = "This page doesn't exist." }: { message?: string }) {
  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-4 px-6 text-center">
      <Logo />
      <p className="text-stone-500">{message}</p>
      <button className="btn" onClick={() => navigate('/')}>
        Back to your websites
      </button>
    </div>
  );
}

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-3 px-6 text-center">
        <Logo />
        <p className="mt-2 font-medium">Something went wrong.</p>
        <p className="max-w-md text-sm text-stone-500">{this.state.error.message}</p>
        <button className="btn mt-2" onClick={() => window.location.reload()}>
          Reload
        </button>
      </div>
    );
  }
}
