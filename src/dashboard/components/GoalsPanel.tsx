import { useEffect, useId, useState, type ReactNode } from 'react';
import { api, qs, type BreakdownRow } from '../lib/api';
import { useDash } from '../lib/context';
import { downloadCsv } from '../lib/csv';
import { confirmDialog, toast } from '../lib/feedback';
import { countryName, fmtAgo, fmtDateTime, fmtDuration, fmtNumber, fmtPct, shortId } from '../lib/format';
import { useLocalStorage } from '../lib/hooks';
import { useApi } from '../lib/useApi';
import { CoinsIcon, DownloadIcon, PencilIcon, PlusIcon, SearchIcon, TargetIcon, TrashIcon, UsersIcon, XIcon } from './glyphs';
import { Avatar, BrowserIcon, DeviceIcon, Flag, OSIcon, SourceIcon } from './Icons';
import { Empty, ErrorNote, Link, Segmented, Spinner } from './ui';

type Tab = 'journey' | 'user' | 'goal' | 'funnel';

const TABS: { value: Tab; label: string }[] = [
  { value: 'journey', label: 'Customers' },
  { value: 'user', label: 'Visitors' },
  { value: 'goal', label: 'Goals' },
  { value: 'funnel', label: 'Funnels' },
];

export function GoalsPanel({ totalVisitors }: { totalVisitors: number }) {
  const [tab, setTab] = useLocalStorage<Tab>('ml:conversions-tab', 'journey');
  const [search, setSearch] = useState('');
  const [exporter, setExporter] = useState<(() => void) | null>(null);
  const searchable = tab === 'user' || tab === 'journey';
  return (
    <section className="card min-w-0 p-2 sm:p-3" aria-label="Conversions">
      <div className="flex flex-wrap items-center gap-2 pb-3">
        <Segmented value={tab} options={TABS} onChange={(t) => (setTab(t), setSearch(''))} />
        {searchable && (
          <div className="flex w-full items-center gap-1 sm:ml-auto sm:w-auto">
            <div className="relative flex-1 sm:w-60 sm:flex-none">
              <SearchIcon size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
              <input
                className="input py-1.5 pl-8 pr-8"
                placeholder={tab === 'journey' ? 'Search customers…' : 'Search visitors…'}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search"
              />
              {search && (
                <button className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-stone-400 hover:text-ink" onClick={() => setSearch('')} aria-label="Clear search">
                  <XIcon size={14} />
                </button>
              )}
            </div>
            {exporter && (
              <button className="icon-btn" onClick={exporter} title="Download as CSV" aria-label="Download as CSV">
                <DownloadIcon size={16} />
              </button>
            )}
          </div>
        )}
      </div>
      {tab === 'journey' && <Journey search={search} setExporter={setExporter} />}
      {tab === 'user' && <Users search={search} setExporter={setExporter} />}
      {tab === 'goal' && <Goals totalVisitors={totalVisitors} />}
      {tab === 'funnel' && <Funnels />}
    </section>
  );
}

function ListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-2 px-1">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 py-2">
          <div className="skeleton h-11 w-11 rounded-full" />
          <div className="flex-1 space-y-2">
            <div className="skeleton h-3.5 w-40" />
            <div className="skeleton h-3 w-64 max-w-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

function Badge({ children }: { children: ReactNode }) {
  return <span className="badge border border-revenue/30 bg-revenueSoft/50 text-revenue">{children}</span>;
}

function VisitorCell({ id, name, email, country, city, device, os, browser, badge }: Record<string, any>) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Avatar id={id} size={42} />
      <div className="min-w-0">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate font-medium">{name || email || `Visitor ${shortId(id)}`}</span>
          {badge}
        </div>
        <div className="mt-0.5 flex min-w-0 items-center gap-x-2.5 overflow-hidden whitespace-nowrap text-[13px] text-stone-500">
          <span className="flex min-w-0 items-center gap-1">
            <Flag cc={country} size={14} />
            <span className="truncate">
              {city ? `${city}, ` : ''}
              {countryName(country)}
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-1" title={device}>
            <DeviceIcon name={device} size={14} /> <span className="hidden sm:inline">{device}</span>
          </span>
          <span className="flex shrink-0 items-center gap-1" title={os}>
            <OSIcon name={os} size={14} /> <span className="hidden lg:inline">{os}</span>
          </span>
          <span className="flex shrink-0 items-center gap-1" title={browser}>
            <BrowserIcon name={browser} size={14} /> <span className="hidden lg:inline">{browser}</span>
          </span>
        </div>
      </div>
    </div>
  );
}

function matches(r: Record<string, any>, search: string) {
  if (!search) return true;
  const s = search.toLowerCase();
  return ['name', 'email', 'pay_email', 'pay_name', 'source', 'country', 'city', 'visitor_id', 'utm_campaign', 'ref'].some(
    (k) => String(r[k] ?? '').toLowerCase().includes(s) || (k === 'country' && countryName(r[k]).toLowerCase().includes(s)),
  );
}

function ShowMore({ total, shown, onClick }: { total: number; shown: number; onClick: () => void }) {
  if (total <= shown) return null;
  return (
    <button className="mx-auto mt-2 block rounded-lg px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-stone-500 transition hover:bg-stone-100 hover:text-ink" onClick={onClick}>
      Show more · {total - shown} left
    </button>
  );
}

function SourceCell({ source, domain, sub }: { source: string | null; domain: string | null; sub?: string | null }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <SourceIcon source={source} domain={domain} />
      <div className="min-w-0">
        <div className="truncate">{source ?? 'Direct/None'}</div>
        {sub && <div className="truncate text-xs text-stone-500">{sub}</div>}
      </div>
    </div>
  );
}

const JOURNEY_COLS = 'md:grid-cols-[minmax(0,2.2fr)_minmax(0,1.4fr)_90px_120px_130px]';

function Journey({ search, setExporter }: { search: string; setExporter: (f: (() => void) | null) => void }) {
  const { site, q, reloadKey, money, openVisitor, decimals } = useDash();
  const [limit, setLimit] = useState(10);
  const { data, error, reload } = useApi<any[]>(`/api/sites/${site.id}/customers?${qs(q)}`, reloadKey);
  const rows = (data ?? []).filter((r) => matches(r, search));

  useEffect(() => {
    if (!data?.length) return setExporter(null);
    setExporter(() => () =>
      downloadCsv(
        `${site.domain}-customers.csv`,
        ['Date', 'Name', 'Email', 'Amount', 'Currency', 'Renewal', 'Source', 'Campaign', 'Ref', 'Country', 'Device', 'Visits before paying', 'First seen'],
        data.map((r) => [
          new Date(r.ts).toISOString(),
          r.name ?? r.pay_name,
          r.email ?? r.pay_email,
          (r.amount / 10 ** decimals).toFixed(decimals),
          r.currency,
          r.renewal ? 'yes' : 'no',
          r.session_id ? r.source : 'Not attributed',
          r.utm_campaign,
          r.ref,
          r.country,
          r.device,
          r.visits,
          r.first_seen ? new Date(r.first_seen).toISOString() : '',
        ]),
      ),
    );
    return () => setExporter(null);
  }, [data, site.domain, decimals, setExporter]);

  if (error && !data) return <ErrorNote message={error} onRetry={reload} />;
  if (!data) return <ListSkeleton />;
  if (!data.length)
    return (
      <Empty
        icon={<CoinsIcon />}
        title="No payments in this period"
        action={
          !site.creem_webhook_secret && (
            <Link to={`/site/${site.id}/settings#revenue`} className="btn">
              Connect Creem
            </Link>
          )
        }
      >
        {site.creem_webhook_secret
          ? 'When someone pays, they show up here with the source that brought them.'
          : 'Connect Creem to see who paid and which tweet, article or search brought them.'}
      </Empty>
    );

  return (
    <div>
      <div className={`hidden gap-3 px-3 pb-2 text-sm text-stone-500 md:grid ${JOURNEY_COLS}`}>
        <span>Customer</span>
        <span>Source</span>
        <span>Spent</span>
        <span>Time to pay</span>
        <span>Paid at</span>
      </div>
      <ul>
        {rows.slice(0, search ? undefined : limit).map((r) => (
          <li key={r.id} className="border-t border-stone-100">
            <button
              className={`grid w-full grid-cols-1 gap-x-3 gap-y-2 rounded-xl px-3 py-3 text-left transition md:items-center md:py-3.5 ${JOURNEY_COLS} ${
                r.visitor_id ? 'hover:bg-stone-50' : 'cursor-default'
              }`}
              onClick={() => r.visitor_id && openVisitor(r.visitor_id)}
              disabled={!r.visitor_id}
            >
              <VisitorCell
                id={r.visitor_id ?? r.id}
                name={r.name ?? r.pay_name}
                email={r.email ?? r.pay_email}
                country={r.country}
                city={null}
                device={r.device}
                os={r.os}
                browser={r.browser}
                badge={<Badge>{r.renewal ? 'Renewal' : 'Customer'}</Badge>}
              />
              <div className="flex min-w-0 items-center justify-between gap-3 pl-[54px] text-[15px] md:contents md:pl-0">
                <span className="min-w-0">
                  {r.session_id ? (
                    <SourceCell source={r.source} domain={r.referrer_domain} sub={r.utm_campaign || r.ref} />
                  ) : (
                    <span className="text-stone-400" title="The payment had no visitor id and no email we could match">
                      Not attributed
                    </span>
                  )}
                </span>
                <span className="shrink-0 font-semibold text-revenue md:text-ink">{money(r.amount)}</span>
                <span className="hidden md:block">
                  {r.first_seen ? fmtAgo(r.ts - r.first_seen) : '—'}
                  {r.visits > 0 && <span className="block text-xs text-stone-500">{r.visits} visit{r.visits > 1 ? 's' : ''}</span>}
                </span>
                <span className="hidden text-stone-600 md:block">{fmtDateTime(r.ts, site.timezone)}</span>
              </div>
              <div className="pl-[54px] text-xs text-stone-500 md:hidden">
                {fmtDateTime(r.ts, site.timezone)}
                {r.first_seen ? ` · paid after ${fmtAgo(r.ts - r.first_seen)}` : ''}
                {r.visits > 0 ? ` · ${r.visits} visit${r.visits > 1 ? 's' : ''}` : ''}
              </div>
            </button>
          </li>
        ))}
      </ul>
      {search && !rows.length && <p className="py-8 text-center text-sm text-stone-400">No customers match “{search}”</p>}
      {!search && <ShowMore total={rows.length} shown={limit} onClick={() => setLimit((l) => l + 25)} />}
    </div>
  );
}

const USER_COLS = 'md:grid-cols-[minmax(0,2.2fr)_minmax(0,1.3fr)_60px_60px_80px_90px_100px]';

function Users({ search, setExporter }: { search: string; setExporter: (f: (() => void) | null) => void }) {
  const { site, q, reloadKey, money, openVisitor, decimals } = useDash();
  const [limit, setLimit] = useState(10);
  const { data, error, reload } = useApi<any[]>(`/api/sites/${site.id}/visitors?${qs(q)}`, reloadKey);
  const rows = (data ?? []).filter((r) => matches(r, search));

  useEffect(() => {
    if (!data?.length) return setExporter(null);
    setExporter(() => () =>
      downloadCsv(
        `${site.domain}-visitors.csv`,
        ['Visitor id', 'Name', 'Email', 'Source', 'Country', 'City', 'Device', 'OS', 'Browser', 'Visits', 'Pageviews', 'Time on site (s)', 'Spent', 'Last seen'],
        data.map((r) => [
          r.visitor_id,
          r.name,
          r.email,
          r.source,
          r.country,
          r.city,
          r.device,
          r.os,
          r.browser,
          r.sessions,
          r.pageviews,
          Math.round(r.duration / 1000),
          (r.spent / 10 ** decimals).toFixed(decimals),
          new Date(r.last_seen).toISOString(),
        ]),
      ),
    );
    return () => setExporter(null);
  }, [data, site.domain, decimals, setExporter]);

  if (error && !data) return <ErrorNote message={error} onRetry={reload} />;
  if (!data) return <ListSkeleton />;
  if (!data.length) return <Empty icon={<UsersIcon />} title="No visitors in this period" />;
  return (
    <div>
      <div className={`hidden gap-3 px-3 pb-2 text-sm text-stone-500 md:grid ${USER_COLS}`}>
        <span>Visitor</span>
        <span>Source</span>
        <span className="text-right">Visits</span>
        <span className="text-right">Pages</span>
        <span className="text-right">Time</span>
        <span className="text-right">Spent</span>
        <span className="text-right">Last seen</span>
      </div>
      <ul>
        {rows.slice(0, search ? undefined : limit).map((r) => (
          <li key={r.visitor_id} className="border-t border-stone-100">
            <button className={`grid w-full grid-cols-1 gap-x-3 gap-y-1.5 rounded-xl px-3 py-3 text-left transition hover:bg-stone-50 md:items-center ${USER_COLS}`} onClick={() => openVisitor(r.visitor_id)}>
              <VisitorCell
                id={r.visitor_id}
                name={r.name}
                email={r.email}
                country={r.country}
                city={r.city}
                device={r.device}
                os={r.os}
                browser={r.browser}
                badge={r.spent > 0 ? <Badge>Customer</Badge> : null}
              />
              <span className="hidden min-w-0 md:block">
                <SourceCell source={r.source} domain={r.referrer_domain} />
              </span>
              <span className="hidden text-right tabular-nums md:block">{r.sessions}</span>
              <span className="hidden text-right tabular-nums md:block">{r.pageviews}</span>
              <span className="hidden text-right tabular-nums md:block">{fmtDuration(r.duration)}</span>
              <span className="hidden text-right tabular-nums md:block">{r.spent ? money(r.spent) : '—'}</span>
              <span className="hidden text-right text-stone-500 md:block">{fmtAgo(Date.now() - r.last_seen)} ago</span>
              <div className="flex flex-wrap items-center gap-x-2 pl-[54px] text-xs text-stone-500 md:hidden">
                <span className="flex items-center gap-1">
                  <SourceIcon source={r.source} domain={r.referrer_domain} size={13} />
                  {r.source}
                </span>
                <span>· {r.sessions} visit{r.sessions > 1 ? 's' : ''}</span>
                <span>· {r.pageviews} page{r.pageviews === 1 ? '' : 's'}</span>
                {r.spent > 0 && <span className="font-medium text-revenue">· {money(r.spent)}</span>}
                <span>· {fmtAgo(Date.now() - r.last_seen)} ago</span>
              </div>
            </button>
          </li>
        ))}
      </ul>
      {search && !rows.length && <p className="py-8 text-center text-sm text-stone-400">No visitors match “{search}”</p>}
      {!search && <ShowMore total={rows.length} shown={limit} onClick={() => setLimit((l) => l + 25)} />}
    </div>
  );
}

function Goals({ totalVisitors }: { totalVisitors: number }) {
  const { site, q, reloadKey, money, addFilter } = useDash();
  const { data, error, reload } = useApi<BreakdownRow[]>(`/api/sites/${site.id}/breakdown?${qs(q, { dim: 'goal' })}`, reloadKey);
  if (error && !data) return <ErrorNote message={error} onRetry={reload} />;
  if (!data) return <ListSkeleton rows={3} />;
  if (!data.length)
    return (
      <Empty
        icon={<TargetIcon />}
        title="No goals yet"
        action={
          <Link to={`/site/${site.id}/settings#goals`} className="btn">
            How to track goals
          </Link>
        }
      >
        Add <code>data-ml-goal="signup_click"</code> to any button, or call <code>window.minilytics('goal', 'signup')</code>.
      </Empty>
    );
  const max = Math.max(1, ...data.map((g) => g.visitors));
  return (
    <div>
      <div className="grid grid-cols-[minmax(0,1fr)_70px_80px] gap-3 px-3 pb-2 text-sm text-stone-500 sm:grid-cols-[minmax(0,1fr)_80px_100px_90px_100px]">
        <span>Goal</span>
        <span className="text-right">Visitors</span>
        <span className="hidden text-right sm:block">Completions</span>
        <span className="text-right">Conversion</span>
        <span className="hidden text-right sm:block">Revenue</span>
      </div>
      <ul>
        {data.map((g) => (
          <li key={g.label} className="border-t border-stone-100">
            <button
              className="grid w-full grid-cols-[minmax(0,1fr)_70px_80px] items-center gap-3 rounded-xl px-3 py-3 text-left transition hover:bg-stone-50 sm:grid-cols-[minmax(0,1fr)_80px_100px_90px_100px]"
              onClick={() => addFilter('goal', g.label ?? '')}
              title="Filter to visitors who completed this goal"
            >
              <span className="min-w-0">
                <span className="block truncate font-medium">🎯 {g.label}</span>
                <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-stone-100">
                  <span className="block h-full rounded-full bg-visitors" style={{ width: `${(g.visitors / max) * 100}%` }} />
                </span>
              </span>
              <span className="text-right tabular-nums">{fmtNumber(g.visitors)}</span>
              <span className="hidden text-right tabular-nums sm:block">{fmtNumber(g.pageviews ?? 0)}</span>
              <span className="text-right tabular-nums">{totalVisitors ? fmtPct(g.visitors / totalVisitors, 1) : '—'}</span>
              <span className="hidden text-right tabular-nums sm:block">{g.revenue ? money(g.revenue) : '—'}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

interface FunnelDef {
  id: string;
  name: string;
  steps: { type: 'page' | 'goal'; value: string }[];
}

function Funnels() {
  const { site, q, reloadKey } = useDash();
  const [version, setVersion] = useState(0);
  const { data: funnels, error, reload } = useApi<FunnelDef[]>(`/api/sites/${site.id}/funnels`, version);
  const [selected, setSelected] = useLocalStorage<string | null>(`ml:funnel:${site.id}`, null);
  const [editing, setEditing] = useState<FunnelDef | 'new' | null>(null);
  const current = funnels?.find((f) => f.id === selected) ?? funnels?.[0];
  const { data: stats } = useApi<(FunnelDef['steps'][0] & { visitors: number })[]>(
    current ? `/api/sites/${site.id}/funnels/${current.id}/stats?${qs(q)}` : null,
    reloadKey + version,
  );

  if (error && !funnels) return <ErrorNote message={error} onRetry={reload} />;
  if (!funnels) return <ListSkeleton rows={2} />;
  if (editing || !funnels.length)
    return (
      <FunnelForm
        initial={editing && editing !== 'new' ? editing : undefined}
        onDone={(id) => {
          setEditing(null);
          if (id) setSelected(id);
          setVersion((v) => v + 1);
        }}
        canCancel={funnels.length > 0}
      />
    );

  const top = stats?.[0]?.visitors || 0;
  const last = stats?.[stats.length - 1]?.visitors ?? 0;
  return (
    <div className="px-1 pb-2 sm:px-2">
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <select className="input w-auto min-w-0 max-w-full flex-1 py-1.5 sm:flex-none" value={current?.id} onChange={(e) => setSelected(e.target.value)} aria-label="Funnel">
          {funnels.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
        {current && (
          <>
            <button className="icon-btn" onClick={() => setEditing(current)} title="Edit funnel" aria-label="Edit funnel">
              <PencilIcon size={15} />
            </button>
            <button
              className="icon-btn hover:text-red-600"
              title="Delete funnel"
              aria-label="Delete funnel"
              onClick={async () => {
                if (!(await confirmDialog({ title: `Delete “${current.name}”?`, body: 'The funnel definition is removed. Your visitor data is not affected.', confirmLabel: 'Delete', danger: true }))) return;
                await api(`/api/sites/${site.id}/funnels/${current.id}`, { method: 'DELETE' });
                setSelected(null);
                setVersion((v) => v + 1);
                toast('Funnel deleted');
              }}
            >
              <TrashIcon size={15} />
            </button>
          </>
        )}
        <button className="btn py-1.5 sm:ml-auto" onClick={() => setEditing('new')}>
          <PlusIcon size={15} /> New funnel
        </button>
      </div>

      {stats && top > 0 && (
        <div className="mb-4 text-sm text-stone-500">
          <span className="text-2xl font-semibold text-ink">{fmtPct(last / top, 1)}</span> of visitors who started went all the way through ({fmtNumber(last)} of{' '}
          {fmtNumber(top)}).
        </div>
      )}

      {!stats ? (
        <div className="skeleton h-48" />
      ) : (
        <>
          {/* Phones: one row per step. */}
          <ol className="space-y-3 md:hidden">
            {stats.map((s, i) => {
              const pct = top ? s.visitors / top : 0;
              const prev = i ? stats[i - 1].visitors : s.visitors;
              return (
                <li key={i}>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate font-medium">
                      {i + 1}. {s.type === 'goal' ? '🎯 ' : ''}
                      {s.value}
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {fmtNumber(s.visitors)} <span className="text-stone-400">· {fmtPct(pct)}</span>
                    </span>
                  </div>
                  <div className="mt-1 h-3 overflow-hidden rounded-full bg-stone-100">
                    <div className="h-full rounded-full bg-visitors/80 transition-[width] duration-500" style={{ width: `${Math.max(pct * 100, 1)}%` }} />
                  </div>
                  {i > 0 && prev > 0 && <div className="mt-0.5 text-xs text-red-500">−{fmtPct(1 - s.visitors / prev)} dropped here</div>}
                </li>
              );
            })}
          </ol>
          {/* Wider screens: columns. */}
          <div className="hidden gap-3 md:grid" style={{ gridTemplateColumns: `repeat(${Math.max(1, stats.length)}, minmax(0, 1fr))` }}>
            {stats.map((s, i) => {
              const pct = top ? s.visitors / top : 0;
              const prev = i ? stats[i - 1].visitors : s.visitors;
              return (
                <div key={i} className="min-w-0">
                  <div className="flex h-48 items-end overflow-hidden rounded-xl bg-stone-50">
                    <div className="w-full rounded-xl bg-visitors/70 transition-[height] duration-500" style={{ height: `${Math.max(pct * 100, 2)}%` }} />
                  </div>
                  <div className="mt-2 truncate text-sm font-medium" title={s.value}>
                    {i + 1}. {s.type === 'goal' ? '🎯 ' : ''}
                    {s.value}
                  </div>
                  <div className="text-sm text-stone-600">
                    {fmtNumber(s.visitors)} visitors · {fmtPct(pct)}
                  </div>
                  {i > 0 && <div className="text-xs text-red-500">−{prev ? fmtPct(1 - s.visitors / prev) : '0%'} drop-off</div>}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

function FunnelForm({ initial, onDone, canCancel }: { initial?: FunnelDef; onDone: (id?: string) => void; canCancel: boolean }) {
  const { site } = useDash();
  const listId = useId();
  const [name, setName] = useState(initial?.name ?? 'Signup funnel');
  const [steps, setSteps] = useState<FunnelDef['steps']>(
    initial?.steps ?? [
      { type: 'page', value: '/' },
      { type: 'page', value: '/pricing' },
      { type: 'goal', value: 'checkout' },
    ],
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (i: number, patch: Partial<FunnelDef['steps'][0]>) => setSteps((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  // Suggest pages and goals seen in the last 90 days.
  const recent = { period: '90d', filters: {} };
  const { data: pages } = useApi<BreakdownRow[]>(`/api/sites/${site.id}/breakdown?${qs(recent, { dim: 'page', limit: 200 })}`);
  const { data: goals } = useApi<BreakdownRow[]>(`/api/sites/${site.id}/breakdown?${qs(recent, { dim: 'goal', limit: 200 })}`);

  return (
    <form
      className="max-w-xl space-y-3 px-1 pb-2 sm:px-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        try {
          const f = initial
            ? await api<FunnelDef>(`/api/sites/${site.id}/funnels/${initial.id}`, { method: 'PUT', json: { name, steps } })
            : await api<FunnelDef>(`/api/sites/${site.id}/funnels`, { method: 'POST', json: { name, steps } });
          toast(initial ? 'Funnel saved' : 'Funnel created');
          onDone(f.id);
        } catch (err) {
          setError((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="font-semibold">{initial ? 'Edit funnel' : 'New funnel'}</div>
      <p className="text-sm text-stone-500">
        Steps are counted in order per visitor. Page paths support wildcards like <code>/blog/*</code>.
      </p>
      <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Funnel name" aria-label="Funnel name" required />
      <datalist id={`${listId}-page`}>{pages?.map((p) => p.label && <option key={p.label} value={p.label} />)}</datalist>
      <datalist id={`${listId}-goal`}>{goals?.map((g) => g.label && <option key={g.label} value={g.label} />)}</datalist>
      <ol className="space-y-2">
        {steps.map((s, i) => (
          <li key={i} className="flex items-center gap-2">
            <span className="w-5 shrink-0 text-right text-sm text-stone-400">{i + 1}</span>
            <select className="input w-24 shrink-0 px-2" value={s.type} onChange={(e) => set(i, { type: e.target.value as 'page' | 'goal' })} aria-label={`Step ${i + 1} type`}>
              <option value="page">Page</option>
              <option value="goal">Goal</option>
            </select>
            <input
              className="input min-w-0"
              value={s.value}
              list={`${listId}-${s.type}`}
              onChange={(e) => set(i, { value: e.target.value })}
              placeholder={s.type === 'page' ? '/pricing' : 'signup'}
              aria-label={`Step ${i + 1} ${s.type}`}
            />
            <button type="button" className="icon-btn" onClick={() => setSteps((x) => x.filter((_, j) => j !== i))} disabled={steps.length <= 2} aria-label={`Remove step ${i + 1}`}>
              <XIcon size={15} />
            </button>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-2 pt-1">
        <button type="button" className="btn" onClick={() => setSteps((s) => [...s, { type: 'page', value: '' }])} disabled={steps.length >= 10}>
          <PlusIcon size={15} /> Step
        </button>
        <button className="btn-dark" disabled={busy}>
          {busy && <Spinner size={14} />} {initial ? 'Save funnel' : 'Create funnel'}
        </button>
        {canCancel && (
          <button type="button" className="btn" onClick={() => onDone()}>
            Cancel
          </button>
        )}
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
    </form>
  );
}
