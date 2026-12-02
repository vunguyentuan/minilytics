import { Component, useEffect, useState, type ReactNode } from 'react';
import { Logo } from './components/Logo';
import { ConfirmHost, Toaster } from './components/ui';
import { api } from './lib/api';
import { navigate, usePath } from './lib/router';
import { useTheme } from './lib/theme';
import { Dashboard } from './pages/Dashboard';
import { Login } from './pages/Login';
import { Settings } from './pages/Settings';
import { Sites } from './pages/Sites';

export { navigate };

export function App() {
  const path = usePath();
  const [auth, setAuth] = useState<boolean | null>(null);
  useTheme(); // keeps the dark class in step with the system setting

  useEffect(() => {
    api<{ loggedIn: boolean }>('/api/auth/me').then((r) => setAuth(r.loggedIn), () => setAuth(false));
    const out = () => setAuth(false);
    window.addEventListener('ml:logout', out);
    return () => window.removeEventListener('ml:logout', out);
  }, []);

  let page: ReactNode;
  if (auth === null) page = <Boot />;
  else if (!auth) page = <Login onLogin={() => setAuth(true)} />;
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
