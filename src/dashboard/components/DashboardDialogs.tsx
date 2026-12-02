import { useMemo, useState } from 'react';
import { qs, type BreakdownRow, type LiveVisitor } from '../lib/api';
import { useDash } from '../lib/context';
import { DIMS, type DimDef } from '../lib/dims';
import { countryName, fmtAgo, fmtNumber, shortId } from '../lib/format';
import { useNow, useVisibleInterval } from '../lib/hooks';
import { useApi } from '../lib/useApi';
import { ChevronLeft, ChevronRight, SearchIcon, UsersIcon } from './glyphs';
import { Avatar, DeviceIcon, Flag, SourceIcon } from './Icons';
import { renderLabel } from './Panel';
import { Empty, ErrorNote, Kbd, Modal } from './ui';

/** Pick a dimension, then a value, to filter the whole dashboard. */
export function FilterPicker({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [dim, setDim] = useState<DimDef | null>(null);
  const close = () => {
    setDim(null);
    onClose();
  };
  return (
    <Modal
      open={open}
      onClose={close}
      width="sm:max-w-lg"
      title={
        dim ? (
          <span className="flex items-center gap-1">
            <button className="icon-btn -ml-2 h-8 w-8" onClick={() => setDim(null)} aria-label="Back">
              <ChevronLeft size={18} />
            </button>
            {dim.label}
          </span>
        ) : (
          'Filter by'
        )
      }
    >
      {dim ? <ValuePicker def={dim} onDone={close} /> : <DimList onPick={setDim} />}
    </Modal>
  );
}

function DimList({ onPick }: { onPick: (d: DimDef) => void }) {
  const { q } = useDash();
  const groups = ['Source', 'Location', 'Technology', 'Behavior'] as const;
  return (
    <div className="space-y-4">
      {groups.map((g) => (
        <div key={g}>
          <div className="mb-1 text-xs font-semibold uppercase tracking-wider text-stone-400">{g}</div>
          <div className="grid grid-cols-2 gap-1">
            {DIMS.filter((d) => d.group === g && d.filter).map((d) => (
              <button key={d.dim} className="flex items-center justify-between rounded-xl px-3 py-2.5 text-left text-sm transition hover:bg-stone-100" onClick={() => onPick(d)}>
                <span>
                  {d.label}
                  {q.filters[d.filter!] !== undefined && <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-revenue align-middle" title="Active filter" />}
                </span>
                <ChevronRight size={15} className="text-stone-300" />
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function ValuePicker({ def, onDone }: { def: DimDef; onDone: () => void }) {
  const { site, q, addFilter } = useDash();
  const [search, setSearch] = useState('');
  // Values come from the current view, minus this dimension's own filter so other values stay pickable.
  const { [def.filter!]: _, ...others } = q.filters;
  const { data, error, reload } = useApi<BreakdownRow[]>(`/api/sites/${site.id}/breakdown?${qs({ ...q, filters: others }, { dim: def.dim, limit: 500 })}`);
  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    const text = (r: BreakdownRow) => (def.dim === 'country' ? `${countryName(r.label)} ${r.label}` : (r.label ?? '')).toLowerCase();
    return (data ?? []).filter((r) => !s || text(r).includes(s));
  }, [data, search, def.dim]);
  const pick = (v: string) => {
    addFilter(def.filter!, v);
    onDone();
  };
  const exact = search.trim() && !rows.some((r) => (r.label ?? '').toLowerCase() === search.trim().toLowerCase());

  return (
    <div>
      <form
        className="relative mb-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (rows.length === 1) pick(rows[0].label ?? '');
          else if (search.trim()) pick(search.trim());
        }}
      >
        <SearchIcon size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
        <input className="input pl-9" placeholder={`Search ${def.label.toLowerCase()}…`} value={search} onChange={(e) => setSearch(e.target.value)} autoFocus={!('ontouchstart' in window)} />
      </form>
      {error && <ErrorNote message={error} onRetry={reload} />}
      {!data && !error && (
        <div className="space-y-1">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="skeleton h-10" />
          ))}
        </div>
      )}
      <ul className="-mx-2 max-h-[55dvh] overflow-y-auto sm:max-h-[50vh]">
        {exact && def.dim !== 'country' && (
          <li>
            <button className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm transition hover:bg-stone-100" onClick={() => pick(search.trim())}>
              Filter by “<span className="font-medium">{search.trim()}</span>”
            </button>
          </li>
        )}
        {rows.map((r, i) => (
          <li key={i}>
            <button className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[15px] transition hover:bg-stone-100" onClick={() => pick(r.label ?? '')}>
              <span className="flex min-w-0 flex-1 items-center gap-2.5">{renderLabel(def.dim, r)}</span>
              <span className="shrink-0 text-sm tabular-nums text-stone-400">{fmtNumber(r.visitors)}</span>
            </button>
          </li>
        ))}
      </ul>
      {data && !rows.length && !exact && <p className="py-6 text-center text-sm text-stone-400">Nothing in this period</p>}
    </div>
  );
}

/** Who is on the site right now, refreshed every 15 seconds. */
export function LiveModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { site, openVisitor } = useDash();
  const { data, error, reload } = useApi<LiveVisitor[]>(open ? `/api/sites/${site.id}/live` : null);
  useVisibleInterval(reload, open ? 15_000 : null);
  const now = useNow(5_000);
  const pages = useMemo(() => {
    const m = new Map<string, number>();
    for (const v of data ?? []) if (v.page) m.set(v.page, (m.get(v.page) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  }, [data]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      width="sm:max-w-xl"
      title={
        <span className="flex items-center gap-2">
          <span className="relative flex h-2.5 w-2.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-500 opacity-60" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-green-500" />
          </span>
          {data ? `${data.length} online now` : 'Online now'}
        </span>
      }
      subtitle="Visitors active in the last 5 minutes · updates every 15s"
    >
      {error && !data && <ErrorNote message={error} onRetry={reload} />}
      {!data && !error && <div className="skeleton h-40" />}
      {data && !data.length && (
        <Empty icon={<UsersIcon />} title="Nobody right now">
          This view updates on its own while it's open.
        </Empty>
      )}
      {pages.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-1.5">
          {pages.map(([p, n]) => (
            <span key={p} className="badge max-w-full bg-visitorsSoft px-2 py-1 text-[13px] font-normal text-ink">
              <span className="truncate">{p}</span>
              <span className="font-semibold">{n}</span>
            </span>
          ))}
        </div>
      )}
      <ul className="-mx-2">
        {data?.map((v) => (
          <li key={v.visitor_id}>
            <button className="flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left transition hover:bg-stone-50" onClick={() => openVisitor(v.visitor_id)}>
              <Avatar id={v.visitor_id} size={38} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate font-medium">{v.name || v.email || `Visitor ${shortId(v.visitor_id)}`}</span>
                  <span className="shrink-0 text-xs text-stone-400">{fmtAgo(Math.max(0, now - v.last_seen_at))} ago</span>
                </div>
                <div className="mt-0.5 flex min-w-0 items-center gap-2 text-[13px] text-stone-500">
                  <span className="truncate font-mono text-xs text-ink">{v.page ?? '—'}</span>
                </div>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1 text-xs text-stone-500">
                <span className="flex items-center gap-1">
                  <SourceIcon source={v.source} domain={v.referrer_domain} size={13} />
                  <span className="max-w-[90px] truncate">{v.source}</span>
                </span>
                <span className="flex items-center gap-1">
                  <Flag cc={v.country} size={13} />
                  <DeviceIcon name={v.device} size={13} />
                </span>
              </div>
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

const SHORTCUTS: [string[], string][] = [
  [['T'], 'Today'],
  [['Y'], 'Yesterday'],
  [['D'], 'Last 24 hours'],
  [['W'], 'Last 7 days'],
  [['M'], 'Last 30 days'],
  [['Q'], 'Last 90 days'],
  [['L'], 'Last 12 months'],
  [['A'], 'All time'],
  [['←', '→'], 'Previous / next period'],
  [['F'], 'Add a filter'],
  [['X'], 'Clear filters'],
  [['O'], 'Who is online'],
  [['R'], 'Refresh'],
  [['S'], 'Site settings'],
  [['?'], 'This list'],
];

export function ShortcutsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Keyboard shortcuts" width="sm:max-w-md">
      <ul className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
        {SHORTCUTS.map(([keys, label]) => (
          <li key={label} className="flex items-center justify-between gap-3 text-sm">
            <span className="text-stone-600">{label}</span>
            <span className="flex gap-1">
              {keys.map((k) => (
                <Kbd key={k}>{k}</Kbd>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

