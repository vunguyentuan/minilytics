import { useCallback, useMemo, useState } from 'react';
import { NotFound } from '../App';
import { FilterPicker, LiveModal, ShortcutsModal } from '../components/DashboardDialogs';
import { GoalsPanel } from '../components/GoalsPanel';
import { XIcon } from '../components/glyphs';
import { Header } from '../components/Header';
import { OverviewCard } from '../components/OverviewCard';
import { Panel, renderLabel } from '../components/Panel';
import { shiftPeriod, Toolbar } from '../components/Toolbar';
import { Link } from '../components/ui';
import { VisitorModal } from '../components/VisitorModal';
import { qs, SITE_LIST, type Overview, type Site } from '../lib/api';
import { DashContext, type Dash } from '../lib/context';
import { FILTERS } from '../lib/dims';
import { dayInTz, fmtMoney, fmtNumber } from '../lib/format';
import { useDocumentTitle, useHotkeys, useVisibleInterval } from '../lib/hooks';
import { navigate } from '../lib/router';
import { useApi } from '../lib/useApi';
import { useQueryState } from '../lib/useQueryState';

/** Periods that end now, so new data keeps arriving and auto-refresh is worth it. */
const LIVE_PERIODS = new Set(['today', '24h', '48h', '7d', '30d', '90d', '12m', 'all']);

function addDays(day: string, n: number) {
  const d = new Date(day + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function Dashboard({ siteId }: { siteId: string }) {
  const [q, update] = useQueryState();
  const [reloadKey, setReloadKey] = useState(0);
  const [visitor, setVisitor] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'filter' | 'live' | 'shortcuts' | null>(null);
  const { data: sites, error: sitesError } = useApi<Site[]>(SITE_LIST, 0, { persist: true });
  const site = sites?.find((s) => s.id === siteId);
  // Doesn't wait for the site list: both load at once.
  const { data: overview, loading } = useApi<Overview>(`/api/sites/${siteId}/overview?${qs(q)}`, reloadKey);
  useDocumentTitle(site?.name);

  const refresh = useCallback(() => setReloadKey((k) => k + 1), []);
  useVisibleInterval(refresh, LIVE_PERIODS.has(q.period) ? 60_000 : null);

  const addFilter = useCallback((key: string, value: string) => update({ filters: { ...q.filters, [key]: value } }), [q.filters, update]);
  const removeFilter = (key: string) => {
    const { [key]: _, ...rest } = q.filters;
    update({ filters: rest });
  };

  const dash: Dash | null = useMemo(() => {
    if (!site) return null;
    const decimals = overview?.decimals ?? site.decimals ?? 2;
    return {
      site,
      q,
      reloadKey,
      decimals,
      money: (minor, compact) => fmtMoney(minor, site.currency, decimals, compact),
      addFilter,
      openVisitor: setVisitor,
    };
  }, [site, q, reloadKey, overview?.decimals, addFilter]);

  const setPeriod = (period: string) => update({ period, granularity: undefined });
  useHotkeys(
    {
      t: () => setPeriod('today'),
      y: () => setPeriod('yesterday'),
      d: () => setPeriod('24h'),
      w: () => setPeriod('7d'),
      m: () => setPeriod('30d'),
      q: () => setPeriod('90d'),
      l: () => setPeriod('12m'),
      a: () => setPeriod('all'),
      ArrowLeft: () => site && shiftPeriod(-1, overview, site, update),
      ArrowRight: () => site && shiftPeriod(1, overview, site, update),
      r: refresh,
      f: () => setDialog('filter'),
      x: () => update({ filters: {} }),
      o: () => setDialog('live'),
      s: () => navigate(`/site/${siteId}/settings`),
      '?': () => setDialog('shortcuts'),
    },
    !!site,
  );

  const zoom = (bucket: string) => {
    if (!site || !overview) return;
    const g = overview.range.granularity;
    let from: string;
    let to: string;
    if (g === 'day') from = to = bucket;
    else if (g === 'week') (from = bucket), (to = addDays(bucket, 6));
    else if (g === 'month') (from = `${bucket}-01`), (to = addDays(addDays(`${bucket}-01`, 32).slice(0, 8) + '01', -1));
    else return;
    const today = dayInTz(Date.now(), site.timezone);
    update({ period: 'custom', from, to: to > today ? today : to, granularity: undefined });
  };

  if (sitesError && !sites) return <NotFound message={sitesError} />;
  if (sites && !site) return <NotFound message="This website doesn't exist, or it was deleted." />;
  if (!dash || !site) return <DashboardSkeleton />;

  const filters = Object.entries(q.filters);
  const online = overview?.online;

  return (
    <DashContext.Provider value={dash}>
      <Header
        site={site}
        sites={sites}
        onShortcuts={() => setDialog('shortcuts')}
        right={
          <button
            className="flex h-9 items-center gap-2 rounded-xl px-2.5 text-sm font-medium text-stone-600 transition hover:bg-stone-100 hover:text-ink"
            onClick={() => setDialog('live')}
            title="Who is online (O)"
          >
            <span className="relative flex h-2 w-2">
              {!!online && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-500 opacity-60" />}
              <span className={`relative inline-flex h-2 w-2 rounded-full ${online ? 'bg-green-500' : 'bg-stone-300'}`} />
            </span>
            <span className="tabular-nums">{online === undefined ? '–' : fmtNumber(online)}</span>
            <span className="hidden sm:inline">online</span>
          </button>
        }
      />
      <main className="mx-auto max-w-[1480px] px-3 pb-10 sm:px-6">
        <Toolbar site={site} q={q} update={update} overview={overview} onRefresh={refresh} loading={loading} onFilter={() => setDialog('filter')} />

        {filters.length > 0 && (
          <div className="no-scrollbar -mx-3 mb-1 mt-1 flex items-center gap-2 overflow-x-auto px-3 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
            {filters.map(([k, v]) => (
              <span key={k} className="flex shrink-0 animate-pop-in items-center gap-1.5 rounded-xl border border-stone-200 bg-white py-1 pl-3 pr-1 text-sm shadow-card">
                <span className="text-stone-500">{FILTERS[k]?.label ?? k} is</span>
                <span className="flex max-w-[220px] items-center gap-1.5 font-medium">{renderLabel(FILTERS[k]?.dim ?? k, { label: v || null })}</span>
                <button className="rounded-lg p-1 text-stone-400 transition hover:bg-stone-100 hover:text-ink" onClick={() => removeFilter(k)} aria-label={`Remove ${FILTERS[k]?.label ?? k} filter`}>
                  <XIcon size={14} />
                </button>
              </span>
            ))}
            {filters.length > 1 && (
              <button className="shrink-0 px-2 text-sm text-stone-500 underline-offset-2 hover:text-ink hover:underline" onClick={() => update({ filters: {} })}>
                Clear all
              </button>
            )}
          </div>
        )}

        <div className="mt-2">
          <OverviewCard data={overview} onZoom={zoom} />
        </div>

        <div className="mt-4 grid gap-4 sm:mt-5 sm:gap-5 lg:grid-cols-2">
          <Panel title="Sources" tabs={['channel', 'source', 'campaign']} more={['keyword', 'ref', 'utm_source', 'utm_medium', 'utm_content']} />
          <Panel title="Locations" tabs={['country', 'region', 'city']} />
          <Panel title="Pages" tabs={['page', 'entry_page', 'exit_link']} more={['exit_page', 'hostname']} />
          <Panel title="Technology" tabs={['browser', 'os', 'device']} />
        </div>

        <div className="mt-4 sm:mt-5">
          <GoalsPanel totalVisitors={overview?.current.visitors ?? 0} />
        </div>

        <footer className="mt-8 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center text-xs text-stone-400">
          <span>Times in {site.timezone}</span>·<span>Revenue in {site.currency}</span>·
          <Link to={`/site/${site.id}/settings`} className="underline-offset-2 hover:text-ink hover:underline">
            Settings & install
          </Link>
          <span className="hidden sm:inline">
            · Press <kbd className="kbd">?</kbd> for shortcuts
          </span>
        </footer>
      </main>
      <VisitorModal key={visitor ?? 'none'} visitorId={visitor} onClose={() => setVisitor(null)} />
      <FilterPicker open={dialog === 'filter'} onClose={() => setDialog(null)} />
      <LiveModal open={dialog === 'live'} onClose={() => setDialog(null)} />
      <ShortcutsModal open={dialog === 'shortcuts'} onClose={() => setDialog(null)} />
    </DashContext.Provider>
  );
}

function DashboardSkeleton() {
  return (
    <div className="mx-auto max-w-[1480px] px-3 sm:px-6">
      <div className="flex h-14 items-center gap-3 sm:h-16">
        <div className="skeleton h-7 w-7" />
        <div className="skeleton h-5 w-32" />
      </div>
      <div className="skeleton mt-2.5 h-10 w-full sm:h-11 sm:w-96" />
      <div className="skeleton mt-4 h-[420px] rounded-2xl sm:h-[440px]" />
      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <div className="skeleton h-80 rounded-2xl" />
        <div className="skeleton h-80 rounded-2xl" />
      </div>
    </div>
  );
}
