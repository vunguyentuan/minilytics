import { useEffect, useRef, useState, type ReactNode } from 'react';
import { NotFound } from '../App';
import { ArrowLeftIcon, CheckIcon, ExternalIcon, EyeIcon, EyeOffIcon, RefreshIcon, SparkleIcon } from '../components/glyphs';
import { Header } from '../components/Header';
import { Code, CopyButton, Link, Spinner } from '../components/ui';
import { buildAiPrompt } from '../lib/aiPrompt';
import { api, SITE_LIST, type InstallStatus, type Site } from '../lib/api';
import { confirmDialog, toast } from '../lib/feedback';
import { fmtAgo } from '../lib/format';
import { useDocumentTitle, useNow, useVisibleInterval } from '../lib/hooks';
import { navigate } from '../lib/router';
import { useApi } from '../lib/useApi';
import { CURRENCIES, TimezoneSelect } from './Sites';

const SECTIONS = [
  { id: 'install', label: 'Install' },
  { id: 'goals', label: 'Goals' },
  { id: 'revenue', label: 'Revenue' },
  { id: 'api', label: 'Server API' },
  { id: 'links', label: 'Link builder' },
  { id: 'general', label: 'General' },
  { id: 'danger', label: 'Danger zone' },
];

function Section({ id, title, desc, children, tone }: { id: string; title: ReactNode; desc?: ReactNode; children: ReactNode; tone?: 'danger' }) {
  return (
    <section id={id} className={`card scroll-mt-20 p-5 sm:p-6 lg:scroll-mt-6 ${tone === 'danger' ? 'border-red-200 dark:border-red-900/60' : ''}`}>
      <h2 className="text-lg font-semibold">{title}</h2>
      {desc && <p className="mt-1 text-sm text-stone-500">{desc}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

export function Settings({ siteId }: { siteId: string }) {
  const [site, setSite] = useState<Site | null>(null);
  const [loadError, setLoadError] = useState('');
  const { data: sites } = useApi<Site[]>(SITE_LIST, 0, { persist: true });
  const origin = window.location.origin;
  const welcome = new URLSearchParams(window.location.search).has('welcome');
  useDocumentTitle(site ? `Settings · ${site.name}` : 'Settings');

  useEffect(() => {
    api<Site>(`/api/sites/${siteId}`).then(setSite, (e) => setLoadError(e.message));
  }, [siteId]);

  // Jump to #revenue etc. once the page has rendered.
  useEffect(() => {
    if (site && window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
  }, [!!site]);

  if (loadError) return <NotFound message={loadError === 'site not found' ? "This website doesn't exist, or it was deleted." : loadError} />;
  if (!site)
    return (
      <>
        <Header narrow />
        <div className="mx-auto max-w-5xl space-y-4 px-3 sm:px-6">
          <div className="skeleton h-8 w-48" />
          <div className="skeleton h-40 rounded-2xl" />
          <div className="skeleton h-80 rounded-2xl" />
        </div>
      </>
    );

  const snippet = `<script\n  defer\n  data-website-id="${site.id}"\n  src="${origin}/js/script.js"\n></script>`;
  const webhookUrl = `${origin}/api/webhooks/creem/${site.id}`;

  return (
    <>
      <Header site={site} sites={sites ?? [site]} narrow />
      <main className="mx-auto max-w-5xl px-3 pb-16 sm:px-6">
        <div className="mb-4 mt-1 flex items-center justify-between gap-3 sm:mt-3">
          <div className="flex min-w-0 items-center gap-2">
            <Link to={`/site/${site.id}`} className="icon-btn -ml-2" aria-label="Back to the dashboard" title="Back to the dashboard">
              <ArrowLeftIcon size={18} />
            </Link>
            <h1 className="truncate text-2xl font-semibold tracking-tight">Settings</h1>
          </div>
          <Link to={`/site/${site.id}`} className="btn shrink-0">
            Open dashboard
          </Link>
        </div>

        <div className="lg:grid lg:grid-cols-[180px_minmax(0,1fr)] lg:gap-8">
          <SectionNav />
          <div className="min-w-0 space-y-4 sm:space-y-5">
            {welcome && (
              <div className="card flex items-start gap-3 border-emerald-200 bg-emerald-50/60 p-4 text-sm dark:border-emerald-900/60 dark:bg-emerald-950/30">
                <CheckIcon size={18} className="mt-0.5 shrink-0 text-emerald-600" />
                <div>
                  <div className="font-medium">{site.name} is added.</div>
                  <div className="text-stone-600">Install the script below, then open your site once. This page notices the first visit by itself.</div>
                </div>
              </div>
            )}

            <SetupStatus site={site} />
            <AiSetup site={site} origin={origin} />

            <Section id="install" title="Install the tracking script" desc={<>Paste this in the <code>&lt;head&gt;</code> of every page on {site.domain} (and its subdomains).</>}>
              <Code>{snippet}</Code>
              <details className="group mt-4 text-sm">
                <summary className="cursor-pointer font-medium">Next.js / React example</summary>
                <div className="mt-3">
                  <Code>{`// app/layout.tsx
import Script from 'next/script';

<head>
  <Script defer data-website-id="${site.id}" src="${origin}/js/script.js" strategy="afterInteractive" />
</head>`}</Code>
                </div>
              </details>
              <details className="mt-3 text-sm">
                <summary className="cursor-pointer font-medium">Beat ad blockers (recommended for accuracy)</summary>
                <p className="mt-2 text-stone-600">Ad blockers can block third-party analytics domains. Serve the script and endpoint from your own domain with a rewrite, then point the script at it:</p>
                <div className="mt-3">
                  <Code>{`// next.config.js
async rewrites() {
  return [
    { source: '/stats/script.js', destination: '${origin}/js/script.js' },
    { source: '/stats/event', destination: '${origin}/api/event' },
  ];
}

<script defer data-website-id="${site.id}" data-api="/stats/event" src="/stats/script.js"></script>`}</Code>
                </div>
              </details>
              <p className="mt-4 text-sm text-stone-500">
                Exclude your own visits: open <code className="break-all">https://{site.domain}/?ml_ignore=true</code> once in each browser you use.
              </p>
            </Section>

            <Section id="goals" title="Track button clicks & goals" desc="Goals show up in the Goals tab and can be used in funnels and filters.">
              <Code>{`<!-- Any element: a click sends the goal -->
<button data-ml-goal="signup_click">Get started</button>

<!-- Extra details are attached as properties -->
<a href="/pricing" data-ml-goal="pricing_click" data-ml-goal-plan="pro">Pricing</a>

<script>
  // From your own code
  window.minilytics('goal', 'signup', { plan: 'pro' });

  // After login: attach a name/email to the visitor
  window.minilytics('identify', { user_id: '123', email: 'jane@acme.com', name: 'Jane' });
</script>`}</Code>
              <p className="mt-3 text-sm text-stone-500">Outbound link clicks are tracked automatically (Pages → Exit link).</p>
            </Section>

            <Section id="revenue" title="Connect Creem (revenue attribution)" desc="Payments are linked to the visitor who paid and credited to the source that brought them.">
              <ol className="space-y-5 text-sm">
                <Step n={1}>
                  In Creem → <b>Developers → Webhooks</b>, add this endpoint. Minilytics uses <code>checkout.completed</code>, <code>subscription.paid</code>,{' '}
                  <code>refund.created</code> and <code>dispute.created</code>:
                  <div className="mt-2">
                    <Code wrap>{webhookUrl}</Code>
                  </div>
                </Step>
                <Step n={2}>
                  Paste the webhook's <b>signing secret</b>:
                  <WebhookSecret site={site} onSaved={setSite} />
                </Step>
                <Step n={3}>
                  Pass the visitor cookies as metadata when you create a checkout (this is what makes attribution exact):
                  <div className="mt-2">
                    <Code>{`import { cookies } from 'next/headers';

const jar = await cookies();

const res = await fetch('https://api.creem.io/v1/checkouts', {
  method: 'POST',
  headers: { 'x-api-key': process.env.CREEM_API_KEY!, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    product_id: 'prod_xxx',
    success_url: 'https://${site.domain}/thanks',
    metadata: {
      ml_visitor_id: jar.get('ml_vid')?.value ?? '',
      ml_session_id: jar.get('ml_sid')?.value ?? '',
    },
  }),
});
const { checkout_url } = await res.json();`}</Code>
                  </div>
                  <p className="mt-2 text-stone-500">
                    In the browser you can read the ids with <code>window.minilytics.attribution()</code>. Pages still on the Glance snippet can keep passing{' '}
                    <code>glance.metadata()</code>; its <code>glance_vid</code> is understood too.
                  </p>
                  <p className="mt-2 text-stone-500">
                    Fallbacks if metadata is missing: the customer's email is matched to visitors you <code>identify()</code>, and renewals are matched to the customer's first
                    payment.
                  </p>
                </Step>
              </ol>
            </Section>

            <Section id="api" title="Other payment providers / server-side API" desc="Send payments or goals from your backend using this site's API key.">
              <ApiKey site={site} onRotated={(k) => setSite({ ...site, api_key: k })} />
              <div className="mt-3">
                <Code>{`curl -X POST ${origin}/api/v1/payments \\
  -H "Authorization: Bearer ${site.api_key}" \\
  -H "Content-Type: application/json" \\
  -d '{"transaction_id":"txn_123","amount":29.99,"currency":"${site.currency}","visitor_id":"<ml_vid cookie>","email":"jane@acme.com"}'

curl -X POST ${origin}/api/v1/goals \\
  -H "Authorization: Bearer ${site.api_key}" \\
  -H "Content-Type: application/json" \\
  -d '{"visitor_id":"<ml_vid cookie>","name":"signup"}'`}</Code>
              </div>
            </Section>

            <LinkBuilder domain={site.domain} />
            <General site={site} onSaved={setSite} />

            <Section id="danger" title="Danger zone" tone="danger" desc="Deleting removes the site and every visit, event and payment recorded for it. This can't be undone.">
              <button
                className="btn border-red-200 text-red-600 hover:bg-red-50 dark:border-red-900/60 dark:hover:bg-red-950/40"
                onClick={async () => {
                  const ok = await confirmDialog({
                    title: `Delete ${site.name}?`,
                    body: 'All visits, events, payments and funnels for this site are deleted permanently. The tracking script on your site stops being recorded.',
                    confirmLabel: 'Delete site and data',
                    danger: true,
                    typeToConfirm: site.domain,
                  });
                  if (!ok) return;
                  try {
                    await api(`/api/sites/${siteId}`, { method: 'DELETE' });
                    toast(`${site.name} deleted`);
                    navigate('/');
                  } catch (e) {
                    toast((e as Error).message, 'error');
                  }
                }}
              >
                Delete site and all data
              </button>
            </Section>
          </div>
        </div>
      </main>
    </>
  );
}

function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-stone-100 text-xs font-semibold text-stone-600">{n}</span>
      <div className="min-w-0 flex-1">{children}</div>
    </li>
  );
}

/** Section links: a sidebar on desktop, a scrolling row of pills on phones. Highlights the section in view. */
function SectionNav() {
  const [active, setActive] = useState('install');
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const els = SECTIONS.map((s) => document.getElementById(s.id)).filter(Boolean) as HTMLElement[];
    const io = new IntersectionObserver(
      (entries) => {
        const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top) setActive(top.target.id);
      },
      { rootMargin: '-80px 0px -60% 0px' },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    row.current?.querySelector(`[data-id="${active}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [active]);
  const go = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
    window.history.replaceState(null, '', `#${id}`);
  };
  return (
    <nav aria-label="Settings sections" className="sticky top-0 z-20 -mx-3 mb-4 bg-paper/90 px-3 py-2 backdrop-blur-md sm:-mx-6 sm:px-6 lg:top-6 lg:mx-0 lg:mb-0 lg:self-start lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
      <div ref={row} className="no-scrollbar flex gap-1 overflow-x-auto lg:flex-col">
        {SECTIONS.map((s) => (
          <button
            key={s.id}
            data-id={s.id}
            onClick={() => go(s.id)}
            className={`shrink-0 rounded-lg px-3 py-1.5 text-left text-sm transition ${
              active === s.id ? 'bg-white font-medium text-ink shadow-card lg:bg-stone-100 lg:shadow-none' : 'text-stone-500 hover:text-ink'
            } ${s.id === 'danger' ? 'lg:mt-4 lg:text-red-600' : ''}`}
          >
            {s.label}
          </button>
        ))}
      </div>
    </nav>
  );
}

/** Checks the site has reported in: polls every 5s until the first event, then every minute. */
function SetupStatus({ site }: { site: Site }) {
  const { data, reload, loading } = useApi<InstallStatus>(`/api/sites/${site.id}/status`);
  const installed = !!data?.lastEventAt;
  useVisibleInterval(reload, data && !installed ? 5_000 : 60_000);
  const now = useNow(10_000);
  const ago = (t: number) => `${fmtAgo(Math.max(0, now - t))} ago`;

  const items: { ok: boolean | null; title: string; detail: ReactNode; href?: string }[] = [
    {
      ok: data ? installed : null,
      title: installed ? 'Script installed' : 'Waiting for the first visit…',
      detail: installed ? (
        `Last event ${ago(data!.lastEventAt!)}`
      ) : (
        <>
          Install the script, then{' '}
          <a className="font-medium text-ink underline underline-offset-2" href={`https://${site.domain}`} target="_blank" rel="noreferrer noopener">
            open {site.domain}
          </a>
          . Visits from localhost are ignored.
        </>
      ),
      href: '#install',
    },
    {
      ok: data ? data.goals30d > 0 : null,
      title: data?.goals30d ? 'Goals tracked' : 'No goals yet',
      detail: data?.goals30d ? `${data.goals30d} completions in the last 30 days` : 'Optional: mark signup and checkout buttons as goals.',
      href: '#goals',
    },
    {
      ok: data ? data.webhookConfigured && !!data.lastPaymentAt : null,
      title: !data?.webhookConfigured ? 'Creem not connected' : data.lastPaymentAt ? 'Creem connected' : 'Creem connected, no payments yet',
      detail: !data?.webhookConfigured ? 'Add the webhook to credit revenue to sources.' : data.lastPaymentAt ? `Last payment ${ago(data.lastPaymentAt)}` : 'Payments appear after the next checkout.',
      href: '#revenue',
    },
  ];

  return (
    <div className="card p-4 sm:p-5">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-semibold">Setup</h2>
        <button className="icon-btn h-8 w-8" onClick={reload} aria-label="Check again" title="Check again">
          <RefreshIcon size={15} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>
      <ul className="grid gap-2 sm:grid-cols-3">
        {items.map((it) => (
          <li key={it.title}>
            <a
              href={it.href}
              onClick={(e) => {
                e.preventDefault();
                document.getElementById(it.href!.slice(1))?.scrollIntoView({ behavior: 'smooth' });
              }}
              className="flex h-full gap-3 rounded-xl bg-stone-50 p-3 transition hover:bg-stone-100"
            >
              <span
                className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                  it.ok === null ? 'bg-stone-200' : it.ok ? 'bg-emerald-500 text-[#fff]' : 'border-2 border-dashed border-stone-300'
                }`}
              >
                {it.ok && <CheckIcon size={12} strokeWidth={3} />}
                {it.ok === false && it.href === '#install' && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-500" />}
              </span>
              <span className="min-w-0 text-sm">
                <span className="block font-medium">{it.title}</span>
                <span className="block text-stone-500">{it.detail}</span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

function WebhookSecret({ site, onSaved }: { site: Site; onSaved: (s: Site) => void }) {
  const [editing, setEditing] = useState(!site.creem_webhook_secret);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  if (!editing)
    return (
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <span className="flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-sm font-medium text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
          <CheckIcon size={15} /> Secret saved
        </span>
        <button className="text-sm font-medium text-stone-500 underline-offset-2 hover:text-ink hover:underline" onClick={() => setEditing(true)}>
          Replace secret
        </button>
      </div>
    );
  return (
    <form
      className="mt-2 flex flex-col gap-2 sm:flex-row"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          const s = await api<Site>(`/api/sites/${site.id}`, { method: 'PATCH', json: { creem_webhook_secret: value } });
          onSaved(s);
          setValue('');
          setEditing(!s.creem_webhook_secret);
          toast(value ? 'Webhook secret saved' : 'Webhook secret removed');
        } catch (err) {
          toast((err as Error).message, 'error');
        } finally {
          setBusy(false);
        }
      }}
    >
      <input
        className="input font-mono"
        type="password"
        placeholder="whsec_..."
        value={value}
        onChange={(e) => setValue(e.target.value)}
        autoComplete="off"
        aria-label="Creem webhook signing secret"
      />
      <div className="flex gap-2">
        <button className="btn-dark shrink-0" disabled={busy || !value.trim()}>
          {busy && <Spinner size={14} />} Save
        </button>
        {site.creem_webhook_secret && (
          <button type="button" className="btn shrink-0" onClick={() => setEditing(false)}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

function ApiKey({ site, onRotated }: { site: Site; onRotated: (key: string) => void }) {
  const [shown, setShown] = useState(false);
  const key = site.api_key ?? ''; // always there: this page loads the site from /api/sites/:id
  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      <div className="relative flex-1">
        <input className="input pr-10 font-mono" readOnly value={shown ? key : '•'.repeat(Math.min(key.length, 28))} aria-label="API key" onFocus={(e) => shown && e.target.select()} />
        <button className="absolute right-1 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-stone-400 hover:text-ink" onClick={() => setShown(!shown)} aria-label={shown ? 'Hide API key' : 'Show API key'}>
          {shown ? <EyeOffIcon size={16} /> : <EyeIcon size={16} />}
        </button>
      </div>
      <div className="flex gap-2">
        <CopyButton text={key} className="btn flex-1 sm:flex-none" onCopied={() => toast('API key copied')} />
        <button
          className="btn flex-1 sm:flex-none"
          onClick={async () => {
            const ok = await confirmDialog({
              title: 'Rotate the API key?',
              body: 'A new key is created and the old one stops working immediately. Update any server that sends payments or goals.',
              confirmLabel: 'Rotate key',
              danger: true,
            });
            if (!ok) return;
            try {
              const r = await api<{ api_key: string }>(`/api/sites/${site.id}/rotate-key`, { method: 'POST' });
              onRotated(r.api_key);
              setShown(true);
              toast('New API key created');
            } catch (e) {
              toast((e as Error).message, 'error');
            }
          }}
        >
          <RefreshIcon size={15} /> Rotate
        </button>
      </div>
    </div>
  );
}

function General({ site, onSaved }: { site: Site; onSaved: (s: Site) => void }) {
  const initial = { name: site.name, domain: site.domain, timezone: site.timezone, currency: site.currency };
  const [form, setForm] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dirty = (Object.keys(initial) as (keyof typeof initial)[]).some((k) => form[k] !== initial[k]);
  const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch });

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    const on = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', on);
    return () => window.removeEventListener('beforeunload', on);
  }, [dirty]);

  return (
    <Section id="general" title="General">
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError('');
          try {
            const s = await api<Site>(`/api/sites/${site.id}`, { method: 'PATCH', json: form });
            onSaved(s);
            setForm({ name: s.name, domain: s.domain, timezone: s.timezone, currency: s.currency });
            toast('Settings saved');
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="g-name">
              Name
            </label>
            <input id="g-name" className="input" value={form.name} onChange={(e) => set({ name: e.target.value })} />
          </div>
          <div>
            <label className="label" htmlFor="g-domain">
              Domain
            </label>
            <input id="g-domain" className="input" value={form.domain} onChange={(e) => set({ domain: e.target.value })} inputMode="url" autoCapitalize="off" spellCheck={false} />
          </div>
          <div>
            <label className="label" htmlFor="g-tz">
              Timezone
            </label>
            <TimezoneSelect id="g-tz" value={form.timezone} onChange={(timezone) => set({ timezone })} />
            <p className="mt-1 text-xs text-stone-500">Days and hours on the dashboard follow this timezone.</p>
          </div>
          <div>
            <label className="label" htmlFor="g-cur">
              Revenue currency
            </label>
            <select id="g-cur" className="input" value={form.currency} onChange={(e) => set({ currency: e.target.value })}>
              {(CURRENCIES.includes(form.currency) ? CURRENCIES : [form.currency, ...CURRENCIES]).map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
        </div>
        {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
        <div className="mt-4 flex items-center gap-3">
          <button className="btn-dark" disabled={!dirty || busy}>
            {busy && <Spinner size={14} />} Save changes
          </button>
          {dirty && (
            <button type="button" className="btn-ghost" onClick={() => setForm(initial)}>
              Discard
            </button>
          )}
        </div>
      </form>
    </Section>
  );
}

/** One-click prompt for the owner's coding AI, so it can install everything in their codebase. */
function AiSetup({ site, origin }: { site: Site; origin: string }) {
  const [open, setOpen] = useState(false);
  const prompt = buildAiPrompt(site, origin);
  return (
    <section className="card border-violet-200 bg-gradient-to-br from-violet-50 to-white p-5 dark:border-violet-900/50 dark:from-violet-950/40 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <SparkleIcon size={18} className="text-violet-500" /> Set up with AI
          </h2>
          <p className="mt-1 max-w-lg text-sm text-stone-600">
            Copy this prompt into Claude Code, Cursor or any coding AI opened in your project. It installs the script, connects Creem attribution, identifies users and adds
            button goals, using this site's real values.
          </p>
        </div>
        <CopyButton text={prompt} label="Copy AI prompt" className="btn-dark shrink-0" onCopied={() => toast('Prompt copied. Paste it into your coding AI.')} />
      </div>
      <button className="mt-3 text-sm font-medium text-violet-700 hover:underline dark:text-violet-300" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {open ? 'Hide prompt' : 'Preview prompt'}
      </button>
      {open && <pre className="code mt-3 max-h-96 whitespace-pre-wrap">{prompt}</pre>}
      <p className="mt-3 text-xs text-stone-500">The AI handles the code. You still connect the Creem webhook yourself (below), because that's done in Creem's dashboard.</p>
    </section>
  );
}

const PRESETS = [
  { label: 'X / Twitter', source: 'x', medium: 'social' },
  { label: 'LinkedIn', source: 'linkedin', medium: 'social' },
  { label: 'Reddit', source: 'reddit', medium: 'social' },
  { label: 'YouTube', source: 'youtube', medium: 'video' },
  { label: 'Medium', source: 'medium', medium: 'article' },
  { label: 'Newsletter', source: 'newsletter', medium: 'email' },
  { label: 'Product Hunt', source: 'producthunt', medium: 'referral' },
  { label: 'Hacker News', source: 'hackernews', medium: 'social' },
  { label: 'Threads', source: 'threads', medium: 'social' },
];

/** Build a tagged link per tweet / article, so each one shows up separately in Campaign. */
function LinkBuilder({ domain }: { domain: string }) {
  const [url, setUrl] = useState(`https://${domain}/`);
  const [preset, setPreset] = useState(PRESETS[0]);
  const [campaign, setCampaign] = useState('');
  let built = '';
  try {
    const u = new URL(url);
    u.searchParams.set('utm_source', preset.source);
    u.searchParams.set('utm_medium', preset.medium);
    if (campaign) u.searchParams.set('utm_campaign', campaign.trim().toLowerCase().replace(/\s+/g, '-'));
    built = u.toString();
  } catch {}
  return (
    <Section
      id="links"
      title="Link builder"
      desc="X, Medium and others hide which exact post sent a visitor. Use a tagged link in each post and it shows up by name in Sources → Campaign, with the revenue it made."
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="sm:col-span-3">
          <label className="label" htmlFor="lb-url">
            Page
          </label>
          <input id="lb-url" className="input" value={url} onChange={(e) => setUrl(e.target.value)} inputMode="url" autoCapitalize="off" spellCheck={false} />
        </div>
        <div>
          <label className="label" htmlFor="lb-where">
            Where you post it
          </label>
          <select id="lb-where" className="input" value={preset.label} onChange={(e) => setPreset(PRESETS.find((p) => p.label === e.target.value)!)}>
            {PRESETS.map((p) => (
              <option key={p.label}>{p.label}</option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="lb-campaign">
            Post name (campaign)
          </label>
          <input id="lb-campaign" className="input" placeholder="launch-tweet, seo-guide-article…" value={campaign} onChange={(e) => setCampaign(e.target.value)} />
        </div>
      </div>
      {built ? (
        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-stretch">
          <code className="code flex-1 whitespace-pre-wrap break-all !pr-4">{built}</code>
          <div className="flex gap-2 sm:flex-col">
            <CopyButton text={built} label="Copy link" className="btn-dark flex-1" onCopied={() => toast('Link copied')} />
            <a href={built} target="_blank" rel="noreferrer noopener" className="btn flex-1">
              <ExternalIcon size={15} /> Test
            </a>
          </div>
        </div>
      ) : (
        <p className="mt-3 text-sm text-red-600">Enter a full URL, like https://{domain}/pricing</p>
      )}
      <p className="mt-2 text-xs text-stone-500">
        Shorter alternative: <code>?ref=launch-tweet</code> also works and shows up as a ref tag.
      </p>
    </Section>
  );
}
