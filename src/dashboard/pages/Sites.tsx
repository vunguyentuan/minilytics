import { useEffect, useMemo, useState } from 'react';
import { CodeIcon, CoinsIcon, PlusIcon, SettingsIcon, SparkleIcon } from '../components/glyphs';
import { Header } from '../components/Header';
import { Favicon } from '../components/Icons';
import { Empty, ErrorNote, Link, Modal, Spinner } from '../components/ui';
import { api, type Site } from '../lib/api';
import { toast } from '../lib/feedback';
import { fmtMoney, fmtNumber } from '../lib/format';
import { useDocumentTitle, useVisibleInterval } from '../lib/hooks';
import { navigate } from '../lib/router';
import { useApi } from '../lib/useApi';

export function Sites() {
  const { data: sites, error, reload } = useApi<Site[]>('/api/sites');
  const [adding, setAdding] = useState(() => new URLSearchParams(window.location.search).has('add'));
  useDocumentTitle('Websites');
  useVisibleInterval(reload, 60_000);

  useEffect(() => {
    if (sites && !sites.length) setAdding(true);
  }, [sites]);

  const closeAdd = () => {
    setAdding(false);
    if (window.location.search) window.history.replaceState(null, '', '/');
  };

  return (
    <>
      <Header narrow />
      <main className="mx-auto max-w-5xl px-3 pb-12 sm:px-6">
        <div className="mt-4 flex items-end justify-between gap-3 sm:mt-8">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Your websites</h1>
            {sites && sites.length > 0 && (
              <p className="mt-1 text-sm text-stone-500">
                {fmtNumber(sites.reduce((a, s) => a + (s.visitors24h ?? 0), 0))} visitors in the last 24 hours across {sites.length} site
                {sites.length > 1 ? 's' : ''}
              </p>
            )}
          </div>
          {sites && sites.length > 0 && (
            <button className="btn-dark shrink-0" onClick={() => setAdding(true)}>
              <PlusIcon size={16} /> <span className="hidden sm:inline">Add website</span>
              <span className="sm:hidden">Add</span>
            </button>
          )}
        </div>

        {error && !sites && (
          <div className="mt-6">
            <ErrorNote message={error} onRetry={reload} />
          </div>
        )}

        <div className="mt-6 grid gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
          {!sites && !error && [0, 1, 2].map((i) => <div key={i} className="skeleton h-[188px] rounded-2xl" />)}
          {sites?.map((s) => <SiteCard key={s.id} site={s} />)}
          {sites && !sites.length && (
            <div className="card col-span-full">
              <Empty
                icon={<SparkleIcon />}
                title="Add your first website"
                action={
                  <button className="btn-dark" onClick={() => setAdding(true)}>
                    <PlusIcon size={16} /> Add website
                  </button>
                }
              >
                Three steps: add the domain, paste one script tag (or let your coding AI do it), and connect Creem to see which sources make you money.
              </Empty>
              <ol className="grid gap-3 border-t border-stone-100 p-5 text-sm sm:grid-cols-3">
                {[
                  [<PlusIcon size={16} key="i" />, 'Add your domain', 'One dashboard per website; subdomains count as the same site.'],
                  [<CodeIcon size={16} key="i" />, 'Install the script', 'One line in your <head>, or copy the AI prompt into Claude Code or Cursor.'],
                  [<CoinsIcon size={16} key="i" />, 'Connect Creem', 'Payments get credited to the tweet, article or search that brought the buyer.'],
                ].map(([icon, title, body], i) => (
                  <li key={i} className="flex gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-stone-100 text-stone-500">{icon}</span>
                    <span>
                      <span className="block font-medium">{title}</span>
                      <span className="text-stone-500">{body}</span>
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      </main>
      <AddSite open={adding} onClose={closeAdd} />
    </>
  );
}

function SiteCard({ site: s }: { site: Site }) {
  const spark = s.spark ?? [];
  const week = spark.slice(-7).reduce((a, n) => a + n, 0);
  const prevWeek = spark.slice(0, 7).reduce((a, n) => a + n, 0);
  const change = prevWeek ? (week - prevWeek) / prevWeek : null;
  return (
    <div className="card group relative flex flex-col p-5 transition hover:-translate-y-0.5 hover:shadow-pop">
      <Link to={`/site/${s.id}`} className="absolute inset-0 rounded-2xl" aria-label={`Open ${s.name} dashboard`}>
        <span className="sr-only">{s.name}</span>
      </Link>
      <div className="flex items-center gap-3">
        <Favicon domain={s.domain} size={28} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{s.name}</div>
          <div className="truncate text-sm text-stone-500">{s.domain}</div>
        </div>
        <Link to={`/site/${s.id}/settings`} className="icon-btn relative z-10 -mr-2 -mt-1 opacity-70 hover:opacity-100" aria-label={`${s.name} settings`} title="Settings">
          <SettingsIcon size={17} />
        </Link>
      </div>
      <div className="pointer-events-none mt-4 flex items-end justify-between gap-3">
        <div>
          <div className="text-2xl font-semibold tabular-nums">{fmtNumber(s.visitors24h ?? 0)}</div>
          <div className="text-xs text-stone-500">visitors · last 24h</div>
        </div>
        <Sparkline values={spark} />
      </div>
      <div className="pointer-events-none mt-4 flex items-center justify-between border-t border-stone-100 pt-3 text-sm">
        <span className="flex items-center gap-1.5 text-stone-600">
          <span className={`h-2 w-2 rounded-full ${s.online ? 'animate-pulse bg-green-500' : 'bg-stone-300'}`} />
          {s.online ?? 0} online
        </span>
        <span className="flex items-center gap-3">
          {change !== null && Math.abs(change) >= 0.01 && (
            <span className={`text-xs font-medium ${change > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'}`} title="Visitors this week vs the week before">
              {change > 0 ? '↑' : '↓'} {Math.abs(Math.round(change * 100))}% wk
            </span>
          )}
          {(s.revenue30d ?? 0) !== 0 && (
            <span className="font-medium text-revenue" title="Revenue in the last 30 days">
              {fmtMoney(s.revenue30d!, s.currency, s.decimals ?? 2, true)}
              <span className="ml-1 text-xs font-normal text-stone-400">30d</span>
            </span>
          )}
        </span>
      </div>
    </div>
  );
}

function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2 || !values.some((v) => v > 0)) return <div className="h-10 w-28 rounded-lg bg-stone-50" aria-hidden="true" />;
  const max = Math.max(...values);
  const pts = values.map((v, i) => [(i / (values.length - 1)) * 100, 36 - (v / max) * 32] as const);
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  return (
    <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="h-10 w-28 overflow-visible" aria-label="Visitors over the last 14 days">
      <path d={`${line} L100,40 L0,40 Z`} fill="#8dbdf0" fillOpacity=".18" />
      <path d={line} fill="none" stroke="#7cb1ea" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'NZD', 'CHF', 'SEK', 'NOK', 'DKK', 'PLN', 'INR', 'SGD', 'HKD', 'JPY', 'KRW', 'CNY', 'BRL', 'MXN', 'ZAR', 'AED', 'TRY', 'IDR', 'VND', 'PHP', 'THB', 'MYR'];

export function timezones(): string[] {
  try {
    return (Intl as any).supportedValuesOf('timeZone') as string[];
  } catch {
    return ['UTC', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Los_Angeles', 'Asia/Kolkata', 'Asia/Singapore', 'Asia/Tokyo', 'Australia/Sydney'];
  }
}

export function TimezoneSelect({ value, onChange, id }: { value: string; onChange: (v: string) => void; id?: string }) {
  const zones = useMemo(() => {
    const z = timezones();
    return z.includes(value) ? z : [value, ...z];
  }, [value]);
  return (
    <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)}>
      {zones.map((z) => (
        <option key={z} value={z}>
          {z.replace(/_/g, ' ')}
        </option>
      ))}
    </select>
  );
}

function AddSite({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [domain, setDomain] = useState('');
  const [name, setName] = useState('');
  const [timezone, setTimezone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
  const [currency, setCurrency] = useState('USD');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const clean = domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[/?#].*$/, '');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const site = await api<Site>('/api/sites', { method: 'POST', json: { domain, name, timezone, currency } });
      toast(`${site.name} added`);
      navigate(`/site/${site.id}/settings?welcome=1`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Add a website" width="sm:max-w-md">
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className="label" htmlFor="add-domain">
            Domain
          </label>
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <input
                id="add-domain"
                className="input pl-10"
                placeholder="example.com"
                value={domain}
                onChange={(e) => setDomain(e.target.value)}
                autoFocus
                inputMode="url"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                required
              />
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2">
                <Favicon domain={/\.[a-z]{2,}$/.test(clean) ? clean : null} size={18} />
              </span>
            </div>
          </div>
          <p className="mt-1 text-xs text-stone-500">Subdomains (app.example.com) are tracked under the same site.</p>
        </div>
        <div>
          <label className="label" htmlFor="add-name">
            Name <span className="font-normal text-stone-400">(optional)</span>
          </label>
          <input id="add-name" className="input" placeholder={clean || 'My SaaS'} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="grid gap-3 sm:grid-cols-[1fr_120px]">
          <div>
            <label className="label" htmlFor="add-tz">
              Timezone
            </label>
            <TimezoneSelect id="add-tz" value={timezone} onChange={setTimezone} />
          </div>
          <div>
            <label className="label" htmlFor="add-cur">
              Currency
            </label>
            <select id="add-cur" className="input" value={currency} onChange={(e) => setCurrency(e.target.value)}>
              {CURRENCIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button className="btn-dark w-full py-2.5" disabled={!domain || busy}>
          {busy && <Spinner size={14} />} Add website
        </button>
      </form>
    </Modal>
  );
}
