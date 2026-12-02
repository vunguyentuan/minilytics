import { useMemo, useRef, useState, type ReactNode } from 'react';
import { qs, type BreakdownRow } from '../lib/api';
import { useDash } from '../lib/context';
import { downloadCsv } from '../lib/csv';
import { dimByKey, type DimDef } from '../lib/dims';
import { countryName, fmtNumber, fmtPct } from '../lib/format';
import { useIsMobile, useLocalStorage } from '../lib/hooks';
import { useApi } from '../lib/useApi';
import { ChevronDown, DownloadIcon, ExpandIcon, ExternalIcon, InboxIcon, SearchIcon } from './glyphs';
import { BrowserIcon, ChannelIcon, DeviceIcon, Favicon, Flag, OSIcon, SourceIcon } from './Icons';
import { Dropdown, Empty, ErrorNote, MenuItem, Modal } from './ui';

/** How each dimension's label and icon are shown. */
export function renderLabel(dim: string, row: Pick<BreakdownRow, 'label' | 'extra'>): ReactNode {
  const l = row.label;
  const text = (s: ReactNode) => <span className="truncate">{s}</span>;
  switch (dim) {
    case 'channel':
      return (
        <>
          <ChannelIcon channel={l} />
          {text(l)}
        </>
      );
    case 'source':
      return (
        <>
          <SourceIcon source={l} domain={row.extra} />
          {text(l ?? 'Direct/None')}
        </>
      );
    case 'country':
      return (
        <>
          <Flag cc={l} />
          {text(countryName(l))}
        </>
      );
    case 'region':
    case 'city':
      return (
        <>
          <Flag cc={row.extra ?? null} />
          {text(l ?? 'Unknown')}
        </>
      );
    case 'browser':
      return (
        <>
          <BrowserIcon name={l} />
          {text(l ?? 'Unknown')}
        </>
      );
    case 'os':
      return (
        <>
          <OSIcon name={l} />
          {text(l ?? 'Unknown')}
        </>
      );
    case 'device':
      return (
        <>
          <DeviceIcon name={l} />
          {text(l ?? 'Unknown')}
        </>
      );
    case 'hostname':
      return (
        <>
          <Favicon domain={l} />
          {text(l)}
        </>
      );
    case 'goal':
      return text(l ? <>🎯 {l}</> : <span className="text-stone-400">(none)</span>);
    case 'exit_link': {
      let host: string | null = null;
      try {
        host = l ? new URL(l).hostname : null;
      } catch {}
      return (
        <>
          <Favicon domain={host} />
          {text(l?.replace(/^https?:\/\/(www\.)?/, ''))}
        </>
      );
    }
    default:
      return text(l ?? <span className="text-stone-400">(none)</span>);
  }
}

type Sort = 'visitors' | 'revenue';

function useSorted(rows: BreakdownRow[], sort: Sort) {
  return useMemo(() => [...rows].sort((a, b) => (b[sort] ?? 0) - (a[sort] ?? 0) || b.visitors - a.visitors), [rows, sort]);
}

function Bars({ rows, def, sort, limit, onPick, total }: { rows: BreakdownRow[]; def: DimDef; sort: Sort; limit: number; onPick: (r: BreakdownRow) => void; total: number }) {
  const { money, site } = useDash();
  const sorted = useSorted(rows, sort);
  const shown = sorted.slice(0, limit);
  const maxV = Math.max(1, ...rows.map((r) => r.visitors));
  const maxR = Math.max(1, ...rows.map((r) => r.revenue));
  const hasRevenue = rows.some((r) => r.revenue > 0);

  return (
    <ul className="space-y-1">
      {shown.map((r, i) => {
        const vw = (r.visitors / maxV) * (hasRevenue ? 62 : 100);
        const rw = hasRevenue ? (Math.max(0, r.revenue) / maxR) * 38 : 0;
        const Tag = def.filter ? 'button' : 'div';
        return (
          <li key={`${r.label}-${i}`} className="group relative">
            <Tag
              className={`relative flex h-10 w-full items-center rounded-lg text-left outline-none ${def.filter ? 'cursor-pointer focus-visible:ring-2 focus-visible:ring-stone-400' : ''}`}
              onClick={def.filter ? () => onPick(r) : undefined}
              title={def.filter ? undefined : (r.label ?? undefined)}
            >
              <span className="absolute inset-0 flex overflow-hidden rounded-lg" aria-hidden="true">
                <span className="bg-visitorsSoft transition-[width] duration-500" style={{ width: `${vw}%`, minWidth: r.visitors ? 4 : 0 }} />
                {rw > 0 && <span className="bg-revenueSoft transition-[width] duration-500" style={{ width: `${rw}%` }} />}
              </span>
              <span className="absolute inset-0 hidden rounded-lg ring-1 ring-stone-300/70 [@media(hover:hover)]:group-hover:block" aria-hidden="true" />
              <span className="relative flex min-w-0 flex-1 items-center gap-2.5 px-3 text-[15px]">
                {renderLabel(def.dim, r)}
              </span>
              {hasRevenue && (
                <span className={`relative w-[68px] shrink-0 text-right text-sm tabular-nums ${sort === 'revenue' ? 'font-semibold text-ink' : 'text-revenue'}`}>
                  {r.revenue ? money(r.revenue, true) : <span className="text-stone-300">—</span>}
                </span>
              )}
              <span className={`relative w-[78px] shrink-0 pr-3 text-right text-[15px] tabular-nums ${sort === 'visitors' ? 'font-semibold' : 'text-stone-500'}`}>
                {fmtNumber(r.visitors)}
              </span>
            </Tag>
            {def.path && r.label && (
              <a
                href={`https://${site.domain}${r.label}`}
                target="_blank"
                rel="noreferrer noopener"
                className="absolute top-1/2 hidden -translate-y-1/2 rounded-md bg-white p-1 text-stone-400 shadow-card hover:text-ink [@media(hover:hover)]:group-hover:inline-flex"
                style={{ right: (hasRevenue ? 68 : 0) + 82 }}
                aria-label={`Open ${r.label} on ${site.domain}`}
                title="Open page"
              >
                <ExternalIcon size={13} />
              </a>
            )}
            <div className="row-tip pointer-events-none absolute left-1/2 top-full z-20 mt-1 w-64 -translate-x-1/2 rounded-xl bg-ink px-3 py-2 text-xs text-white shadow-pop">
              <div className="mb-1 truncate font-medium">{r.label ?? '(none)'}</div>
              <TipRow label="Visitors" value={`${fmtNumber(r.visitors)}${total ? ` · ${fmtPct(r.visitors / total, 1)}` : ''}`} />
              {r.pageviews !== undefined && def.dim === 'page' && <TipRow label="Pageviews" value={fmtNumber(r.pageviews)} />}
              <TipRow label="Revenue" value={money(r.revenue)} />
              <TipRow label="Customers" value={String(r.customers)} />
              <TipRow label="Conversion" value={r.visitors ? fmtPct(r.customers / r.visitors, 1) : '—'} />
              <TipRow label="Revenue/visitor" value={r.visitors ? money(r.revenue / r.visitors) : '—'} />
              {def.filter && <div className="mt-1 opacity-60">Click to filter the dashboard</div>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function TipRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="opacity-60">{label}</span>
      {value}
    </div>
  );
}

/** A card of breakdown tabs (Channel / Referrer / …). Extra dimensions sit in a "More" menu. */
export function Panel({ tabs, more = [], title }: { tabs: string[]; more?: string[]; title: string }) {
  const { site, q, reloadKey, addFilter } = useDash();
  const mobile = useIsMobile();
  const [active, setActive] = useLocalStorage(`ml:panel:${tabs[0]}`, tabs[0]);
  const dim = [...tabs, ...more].includes(active) ? active : tabs[0];
  const def = dimByKey(dim);
  const [sort, setSort] = useState<Sort>('visitors');
  const [details, setDetails] = useState(false);
  const { data, fresh, loading, error, reload } = useApi<BreakdownRow[]>(`/api/sites/${site.id}/breakdown?${qs(q, { dim })}`, reloadKey);

  // Old rows from another tab would render with the wrong icons, so show a skeleton instead of them.
  const loadedDim = useRef(dim);
  if (fresh) loadedDim.current = dim;
  const rows = data && (fresh || loadedDim.current === dim) ? data : null;
  const limit = mobile ? 8 : 10;
  const total = rows?.reduce((a, r) => a + r.visitors, 0) ?? 0;
  const hasRevenue = !!rows?.some((r) => r.revenue > 0);

  const pick = (r: BreakdownRow) => {
    if (!def.filter) return;
    setDetails(false);
    addFilter(def.filter, r.label ?? '');
  };

  const moreActive = more.includes(dim);

  return (
    <section className="card flex min-w-0 flex-col p-2 sm:p-3 lg:min-h-[530px]" aria-label={title}>
      <div className="flex items-center justify-between gap-2 pb-2">
        <div className="tabs min-w-0" role="tablist">
          {tabs.map((t) => (
            <button key={t} role="tab" aria-selected={t === dim} className={`tab ${t === dim ? 'tab-active' : ''}`} onClick={() => setActive(t)}>
              {dimByKey(t).label}
            </button>
          ))}
          {more.length > 0 && (
            <Dropdown
              title={`More ${title.toLowerCase()}`}
              width="w-48"
              button={
                <button className={`tab flex items-center gap-1 ${moreActive ? 'tab-active' : ''}`}>
                  {moreActive ? def.label : 'More'}
                  <ChevronDown size={13} />
                </button>
              }
            >
              {(close) =>
                more.map((t) => (
                  <MenuItem
                    key={t}
                    active={t === dim}
                    onClick={() => {
                      close();
                      setActive(t);
                    }}
                  >
                    {dimByKey(t).label}
                  </MenuItem>
                ))
              }
            </Dropdown>
          )}
        </div>
        <button className="icon-btn" onClick={() => setDetails(true)} aria-label={`View all ${def.label.toLowerCase()} rows`} title="View all" disabled={!rows?.length}>
          <ExpandIcon size={16} />
        </button>
      </div>

      {rows && rows.length > 0 && (
        <div className="flex items-center px-3 pb-1 text-xs font-medium text-stone-400">
          <span className="flex-1">{def.label}</span>
          {hasRevenue && (
            <button className={`w-[68px] whitespace-nowrap text-right transition hover:text-ink ${sort === 'revenue' ? 'text-ink' : ''}`} onClick={() => setSort('revenue')} aria-pressed={sort === 'revenue'}>
              Revenue{sort === 'revenue' && ' ↓'}
            </button>
          )}
          <button className={`w-[78px] whitespace-nowrap pr-3 text-right transition hover:text-ink ${sort === 'visitors' ? 'text-ink' : ''}`} onClick={() => setSort('visitors')} aria-pressed={sort === 'visitors'}>
            Visitors{sort === 'visitors' && hasRevenue && ' ↓'}
          </button>
        </div>
      )}

      <div className={`flex-1 transition-opacity ${loading && rows && !fresh ? 'opacity-50' : ''}`}>
        {error && !rows && <ErrorNote message={error} onRetry={reload} />}
        {!rows && !error && (
          <div className="space-y-1">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="skeleton h-10" style={{ width: `${92 - i * 12}%` }} />
            ))}
          </div>
        )}
        {rows && rows.length === 0 && (
          <Empty icon={<InboxIcon />} title="Nothing here yet">
            {dim === 'goal'
              ? 'No goals in this period.'
              : dim === 'campaign' || dim.startsWith('utm_') || dim === 'keyword' || dim === 'ref'
                ? 'Tag your links with utm_campaign or ?ref= to see them here. Use the link builder in Settings.'
                : 'No visits in this period.'}
          </Empty>
        )}
        {rows && rows.length > 0 && <Bars rows={rows} def={def} sort={sort} limit={limit} onPick={pick} total={total} />}
      </div>

      {rows && rows.length > limit && (
        <button className="mx-auto mt-2 flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-stone-500 transition hover:bg-stone-100 hover:text-ink" onClick={() => setDetails(true)}>
          View all {rows.length}
        </button>
      )}

      {details && rows && <DetailsModal rows={rows} def={def} onClose={() => setDetails(false)} onPick={pick} />}
    </section>
  );
}

type DetailSort = 'label' | 'visitors' | 'revenue' | 'conv' | 'rpv';

function DetailsModal({ rows, def, onClose, onPick }: { rows: BreakdownRow[]; def: DimDef; onClose: () => void; onPick: (r: BreakdownRow) => void }) {
  const { money, site, decimals } = useDash();
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<{ key: DetailSort; desc: boolean }>({ key: 'visitors', desc: true });
  const val = (r: BreakdownRow, k: DetailSort) =>
    k === 'label' ? (r.label ?? '').toLowerCase() : k === 'conv' ? (r.visitors ? r.customers / r.visitors : 0) : k === 'rpv' ? (r.visitors ? r.revenue / r.visitors : 0) : r[k];
  const shown = useMemo(() => {
    const s = search.toLowerCase();
    const label = (r: BreakdownRow) => (def.dim === 'country' ? `${countryName(r.label)} ${r.label}` : (r.label ?? '')).toLowerCase();
    return rows
      .filter((r) => !s || label(r).includes(s))
      .sort((a, b) => {
        const x = val(a, sort.key);
        const y = val(b, sort.key);
        return (x < y ? -1 : x > y ? 1 : 0) * (sort.desc ? -1 : 1);
      });
  }, [rows, search, sort, def.dim]);

  const th = (k: DetailSort, label: string, cls = '') => (
    <th className={`pb-2 font-medium ${cls}`} aria-sort={sort.key === k ? (sort.desc ? 'descending' : 'ascending') : undefined}>
      <button className={`transition hover:text-ink ${sort.key === k ? 'text-ink' : ''}`} onClick={() => setSort({ key: k, desc: sort.key === k ? !sort.desc : k !== 'label' })}>
        {label}
        {sort.key === k && (sort.desc ? ' ↓' : ' ↑')}
      </button>
    </th>
  );

  const exportCsv = () =>
    downloadCsv(
      `${site.domain}-${def.dim}.csv`,
      [def.label, 'Visitors', 'Revenue', 'Customers', 'Conversion rate', 'Revenue per visitor'],
      shown.map((r) => [
        def.dim === 'country' ? countryName(r.label) : (r.label ?? ''),
        r.visitors,
        (r.revenue / 10 ** decimals).toFixed(decimals),
        r.customers,
        r.visitors ? (r.customers / r.visitors).toFixed(4) : '',
        r.visitors ? (r.revenue / r.visitors / 10 ** decimals).toFixed(decimals) : '',
      ]),
    );

  return (
    <Modal
      open
      onClose={onClose}
      title={def.label}
      subtitle={`${rows.length} rows${def.filter ? ' · tap a row to filter' : ''}`}
      width="sm:max-w-3xl"
      actions={
        <button className="btn-ghost" onClick={exportCsv} title="Download as CSV">
          <DownloadIcon size={16} /> <span className="hidden sm:inline">CSV</span>
        </button>
      }
    >
      <div className="relative mb-4">
        <SearchIcon size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
        <input className="input pl-9" placeholder={`Search ${def.label.toLowerCase()}…`} value={search} onChange={(e) => setSearch(e.target.value)} autoFocus={!('ontouchstart' in window)} />
      </div>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-stone-500">
            {th('label', def.label)}
            {th('visitors', 'Visitors', 'text-right')}
            {th('revenue', 'Revenue', 'text-right')}
            {th('conv', 'Conv.', 'hidden text-right sm:table-cell')}
            {th('rpv', 'Rev/visitor', 'hidden text-right sm:table-cell')}
          </tr>
        </thead>
        <tbody>
          {shown.map((r, i) => (
            <tr key={i} className={`border-t border-stone-100 ${def.filter ? 'cursor-pointer hover:bg-stone-50' : ''}`} onClick={() => onPick(r)}>
              <td className="max-w-0 py-2.5 pr-2">
                <div className="flex min-w-0 items-center gap-2">{renderLabel(def.dim, r)}</div>
              </td>
              <td className="w-20 py-2.5 text-right tabular-nums">{fmtNumber(r.visitors)}</td>
              <td className="w-24 py-2.5 text-right tabular-nums">{money(r.revenue)}</td>
              <td className="hidden w-20 py-2.5 text-right tabular-nums sm:table-cell">{r.visitors ? fmtPct(r.customers / r.visitors, 1) : '—'}</td>
              <td className="hidden w-24 py-2.5 text-right tabular-nums sm:table-cell">{r.visitors ? money(r.revenue / r.visitors) : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!shown.length && <p className="py-8 text-center text-sm text-stone-400">No matches for “{search}”</p>}
    </Modal>
  );
}
