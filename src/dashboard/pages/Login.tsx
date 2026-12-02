import { useRef, useState } from 'react';
import { EyeIcon, EyeOffIcon } from '../components/glyphs';
import { Logo } from '../components/Logo';
import { Spinner } from '../components/ui';
import { api } from '../lib/api';
import { useDocumentTitle } from '../lib/hooks';

export function Login({ onLogin }: { onLogin: () => void }) {
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useDocumentTitle('Sign in');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/api/auth/login', { method: 'POST', json: { password } });
      onLogin();
    } catch (err) {
      setError((err as Error).message);
      form.current?.animate(
        [{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(0)' }],
        { duration: 280 },
      );
      input.current?.select();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-[radial-gradient(ellipse_at_top,rgb(var(--revenue-soft)/0.6),transparent_60%)] px-4">
      <form ref={form} onSubmit={submit} className="card w-full max-w-sm p-7 shadow-pop sm:p-8">
        <Logo />
        <h1 className="mt-6 text-2xl font-semibold tracking-tight">Welcome back</h1>
        <p className="mt-1 text-sm text-stone-500">See which tweet, article or search made you money.</p>
        <label className="label mt-6" htmlFor="pw">
          Password
        </label>
        <div className="relative">
          <input
            ref={input}
            id="pw"
            type={show ? 'text' : 'password'}
            className="input pr-10"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoFocus
            autoComplete="current-password"
            aria-invalid={!!error}
            aria-describedby={error ? 'pw-error' : undefined}
          />
          <button
            type="button"
            className="absolute right-1 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-stone-400 hover:text-ink"
            onClick={() => setShow(!show)}
            aria-label={show ? 'Hide password' : 'Show password'}
          >
            {show ? <EyeOffIcon size={16} /> : <EyeIcon size={16} />}
          </button>
        </div>
        {error && (
          <p id="pw-error" className="mt-2 text-sm text-red-600" role="alert">
            {error}
          </p>
        )}
        <button className="btn-dark mt-6 w-full py-2.5" disabled={busy || !password}>
          {busy && <Spinner size={14} />}
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </div>
  );
}
