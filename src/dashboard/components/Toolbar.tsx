import { useEffect, useState } from 'react';
import type { Overview, Query, Site } from '../lib/api';
import { dayInTz } from '../lib/format';
import { CalendarIcon, ChevronDown, ChevronLeft, ChevronRight, FilterIcon, RefreshIcon } from './glyphs';
import { Dropdown, Kbd, MenuDivider, MenuItem } from './ui';

export const PERIODS: { value: string; label: string; key?: string }[] = [
  { value: 'today', label: 'Today', key: 'T' },
  { value: 'yesterday', label: 'Yesterday', key: 'Y' },
  { value: '24h', label: 'Last 24 hours', key: 'D' },
  { value: '48h', label: 'Last 2 days' },
  { value: '7d', label: 'Last 7 days', key: 'W' },
  { value: '30d', label: 'Last 30 days', key: 'M' },
  { value: '90d', label: 'Last 90 days', key: 'Q' },
  { value: '12m', label: 'Last 12 months', key: 'L' },
  { value: 'all', label: 'All time', key: 'A' },
];

const GRANULARITIES = [
  { value: 'hour', label: 'Hourly', short: 'Hour' },
  { value: 'day', label: 'Daily', short: 'Day' },
  { value: 'week', label: 'Weekly', short: 'Week' },
  { value: 'month', label: 'Monthly', short: 'Month' },
];

const fmtDay = (d: string, year = false) =>
  new Date(d + 'T00:00:00Z').toLocaleDateString('en', { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' });

export function periodLabel(q: Query) {
  if (q.period !== 'custom' || !q.from) return PERIODS.find((p) => p.value === q.period)?.label ?? 'Last 30 days';
  const to = q.to ?? q.from;
  if (q.from === to) return fmtDay(q.from, q.from.slice(0, 4) !== String(new Date().getFullYear()));
  const sameYear = q.from.slice(0, 4) === to.slice(0, 4);
  return `${fmtDay(q.from, !sameYear)} – ${fmtDay(to, !sameYear || to.slice(0, 4) !== String(new Date().getFullYear()))}`;
}

/** Moves the dashboard one period back (-1) or forward (1). Returns false when there's nowhere to go. */
export function shiftPeriod(dir: -1 | 1, overview: Overview | null, site: Site, update: (p: Partial<Query>) => void) {
  if (!overview) return false;
  const { from, to } = overview.range;
  const span = Math.max(to - from, 86_400_000);
  const nf = from + dir * span;
  if (nf > Date.now() || (dir === 1 && to >= Date.now() - 60_000)) return false;
  const nt = nf + span - 1;
  update({ period: 'custom', from: dayInTz(nf, site.timezone), to: dayInTz(Math.min(nt, Date.now()), site.timezone) });
  return true;
}

export function Toolbar({
  site,
  q,
  update,
  overview,
  onRefresh,
  loading,
  onFilter,
}: {
  site: Site;
  q: Query;
  update: (p: Partial<Query>) => void;
  overview: Overview | null;
  onRefresh: () => void;
  loading: boolean;
  onFilter: () => void;
}) {
  const today = dayInTz(Date.now(), site.timezone);
  const [from, setFrom] = useState(q.from ?? '');
  const [to, setTo] = useState(q.to ?? '');
  useEffect(() => {
    setFrom(q.from ?? '');
    setTo(q.to ?? '');
  }, [q.from, q.to]);

  const canForward = overview ? overview.range.to < Date.now() - 60_000 : false;
  const g = q.granularity ?? overview?.range.granularity ?? 'day';
  const spanDays = overview ? (overview.range.to - overview.range.from) / 86_400_000 : 30;

  // Shadow under the bar once the page scrolls under it.
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);

  return (
    <div
      className={`sticky top-0 z-30 -mx-3 px-3 py-2.5 transition-[background-color,box-shadow] sm:-mx-6 sm:px-6 ${
        scrolled ? 'bg-paper/85 shadow-[0_1px_0_rgb(var(--stone-200))] backdrop-blur-md' : ''
      }`}
    >
      <div className="flex items-center gap-2">
        <div className="flex h-10 min-w-0 flex-1 items-stretch rounded-xl border border-stone-200 bg-white shadow-card sm:h-11 sm:flex-none">
          <button
            className="flex w-9 shrink-0 items-center justify-center rounded-l-xl text-stone-500 transition hover:bg-stone-50 hover:text-ink sm:w-10"
            onClick={() => shiftPeriod(-1, overview, site, update)}
            aria-label="Previous period"
            title="Previous period (←)"
          >
            <ChevronLeft size={18} />
          </button>
          <Dropdown
            title="Date range"
            width="w-64"
            button={
              <button className="flex min-w-0 flex-1 items-center justify-center gap-2 border-x border-stone-200 px-3 text-[15px] font-medium transition hover:bg-stone-50 sm:min-w-[170px] sm:px-4 sm:text-base">
                <CalendarIcon size={16} className="hidden shrink-0 text-stone-400 sm:block" />
                <span className="truncate">{periodLabel(q)}</span>
                <ChevronDown size={15} className="shrink-0 text-stone-400" />
              </button>
            }
          >
            {(close) => (
              <>
                {PERIODS.map((p) => (
                  <MenuItem
                    key={p.value}
                    active={q.period === p.value}
                    hint={p.key && <Kbd>{p.key}</Kbd>}
                    onClick={() => {
                      close();
                      update({ period: p.value, granularity: undefined });
                    }}
                  >
                    {p.label}
                  </MenuItem>
                ))}
                <MenuDivider />
                <form
                  className="space-y-2 p-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!from || !to) return;
                    close();
                    update({ period: 'custom', from: to < from ? to : from, to: to < from ? from : to, granularity: undefined });
                  }}
                >
                  <div className="text-xs font-medium text-stone-500">Custom range</div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-xs text-stone-500">
                      From
                      <input type="date" className="input mt-0.5 px-2 py-1.5" max={today} value={from} onChange={(e) => setFrom(e.target.value)} />
                    </label>
                    <label className="text-xs text-stone-500">
                      To
                      <input type="date" className="input mt-0.5 px-2 py-1.5" max={today} value={to} onChange={(e) => setTo(e.target.value)} />
                    </label>
                  </div>
                  <button className="btn-dark w-full py-2" disabled={!from || !to}>
                    Apply
                  </button>
                </form>
              </>
            )}
          </Dropdown>
          <button
            className="flex w-9 shrink-0 items-center justify-center rounded-r-xl text-stone-500 transition hover:bg-stone-50 hover:text-ink disabled:opacity-30 sm:w-10"
            onClick={() => shiftPeriod(1, overview, site, update)}
            disabled={!canForward}
            aria-label="Next period"
            title="Next period (→)"
          >
            <ChevronRight size={18} />
          </button>
        </div>

        <Dropdown
          title="Group the chart by"
          width="w-44"
          button={
            <button className="btn h-10 shrink-0 gap-1.5 px-3 sm:h-11 sm:px-4 sm:text-base" aria-label="Chart interval">
              <span className="sm:hidden">{GRANULARITIES.find((x) => x.value === g)?.short}</span>
              <span className="hidden sm:inline">{GRANULARITIES.find((x) => x.value === g)?.label}</span>
              <ChevronDown size={15} className="text-stone-400" />
            </button>
          }
        >
          {(close) =>
            GRANULARITIES.map((x) => {
              const disabled = (x.value === 'hour' && spanDays > 7.05) || (x.value === 'month' && spanDays < 28) || (x.value === 'week' && spanDays < 7);
              return disabled ? (
                <div key={x.value} className="menu-item cursor-not-allowed opacity-40" title="Not available for this date range">
                  {x.label}
                </div>
              ) : (
                <MenuItem
                  key={x.value}
                  active={g === x.value}
                  onClick={() => {
                    close();
                    update({ granularity: x.value });
                  }}
                >
                  {x.label}
                </MenuItem>
              );
            })
          }
        </Dropdown>

        <button className="btn h-10 shrink-0 px-3 sm:h-11 sm:px-4 sm:text-base" onClick={onFilter} aria-label="Add a filter" title="Add a filter (F)">
          <FilterIcon size={16} className="text-stone-500" />
          <span className="hidden sm:inline">Filter</span>
        </button>

        <button className="btn hidden h-11 w-11 shrink-0 px-0 sm:inline-flex" onClick={onRefresh} aria-label="Refresh" title="Refresh (R)">
          <RefreshIcon size={17} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>
    </div>
  );
}
