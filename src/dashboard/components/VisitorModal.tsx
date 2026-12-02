import { useMemo } from 'react';
import { useDash } from '../lib/context';
import { countryName, fmtAgo, fmtDateTime, fmtDuration, shortId } from '../lib/format';
import { useLocalStorage } from '../lib/hooks';
import { buildTimeline, type TimelineEvent } from '../lib/timeline';
import { useApi } from '../lib/useApi';
import { Avatar, BrowserIcon, DeviceIcon, Flag, OSIcon, SourceIcon } from './Icons';
import { CopyButton, ErrorNote, Modal, Segmented } from './ui';

interface Profile {
  visitor: { id: string; first_seen: number; name: string | null; email: string | null; user_id: string | null } | null;
  sessions: any[];
  events: TimelineEvent[];
  payments: any[];
}

export function VisitorModal({ visitorId, onClose }: { visitorId: string | null; onClose: () => void }) {
  const { site, money } = useDash();
  // The parent remounts this per visitor (key), so `data` always belongs to `visitorId`.
  const { data: p, error, reload } = useApi<Profile>(visitorId ? `/api/sites/${site.id}/visitors/${visitorId}` : null);
  const last = p?.sessions[0];
  const firstSession = p?.sessions[p.sessions.length - 1];
  const paid = p?.payments.reduce((a, x) => a + x.amount, 0) ?? 0;
  const firstPayment = p?.payments.filter((x) => x.kind === 'payment').at(-1);
  const pageviews = p?.sessions.reduce((a, s) => a + (s.pageviews ?? 0), 0) ?? 0;
  const time = (ts: number) => new Intl.DateTimeFormat('en', { timeZone: site.timezone, hour: 'numeric', minute: '2-digit' }).format(ts);

  const [order, setOrder] = useLocalStorage<'asc' | 'desc'>('ml:timeline-order', 'asc');
  const timeline = useMemo(() => (p ? buildTimeline(p.sessions, p.events, p.payments, order) : []), [p, order]);

  return (
    <Modal open={!!visitorId} onClose={onClose} width="sm:max-w-3xl" title="Visitor">
      {error && !p && <ErrorNote message={error} onRetry={reload} />}
      {!p && !error && (
        <div className="space-y-4">
          <div className="flex items-center gap-4">
            <div className="skeleton h-16 w-16 rounded-full" />
            <div className="space-y-2">
              <div className="skeleton h-5 w-40" />
              <div className="skeleton h-3.5 w-64" />
            </div>
          </div>
          <div className="skeleton h-20" />
          <div className="skeleton h-40" />
        </div>
      )}
      {p && (
        <div>
          <div className="flex items-center gap-4">
            <Avatar id={visitorId!} size={60} />
            <div className="min-w-0">
              <div className="truncate text-xl font-semibold">{p.visitor?.name || p.visitor?.email || `Visitor ${shortId(visitorId!)}`}</div>
              {p.visitor?.email && (
                <div className="flex items-center gap-1 text-sm text-stone-500">
                  <span className="truncate">{p.visitor.email}</span>
                  <CopyButton text={p.visitor.email} iconOnly label="Copy email" className="icon-btn h-7 w-7" />
                </div>
              )}
              {last && (
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-stone-500">
                  <span className="flex items-center gap-1">
                    <Flag cc={last.country} size={15} /> {last.city ? `${last.city}, ` : ''}
                    {countryName(last.country)}
                  </span>
                  <span className="flex items-center gap-1">
                    <DeviceIcon name={last.device} size={15} /> {last.device}
                  </span>
                  <span className="flex items-center gap-1">
                    <OSIcon name={last.os} size={15} /> {last.os}
                  </span>
                  <span className="flex items-center gap-1">
                    <BrowserIcon name={last.browser} size={15} /> {last.browser}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
            <Stat label="First came from" value={firstSession?.source ?? '—'} />
            <Stat label="Visits · pages" value={`${p.sessions.length} · ${pageviews}`} />
            <Stat label="Total spent" value={money(paid)} accent={paid > 0} />
            <Stat label="Time to first payment" value={firstPayment && p.visitor ? fmtAgo(firstPayment.ts - p.visitor.first_seen) : '—'} />
          </div>
          {p.visitor && (
            <p className="mt-2 text-xs text-stone-400">
              First seen {fmtDateTime(p.visitor.first_seen, site.timezone)}
              {p.visitor.user_id && <> · User id {p.visitor.user_id}</>}
            </p>
          )}

          {p.payments.length > 0 && (
            <div className="mt-5 rounded-xl bg-revenueSoft/40 p-4 text-sm">
              <div className="mb-2 font-semibold">Payments</div>
              {p.payments.map((x) => (
                <div key={x.id} className="flex justify-between gap-3 py-0.5">
                  <span>
                    {fmtDateTime(x.ts, site.timezone)} · {x.kind === 'refund' ? 'Refund' : x.renewal ? 'Renewal' : 'Payment'}
                  </span>
                  <span className="font-medium tabular-nums">{money(x.amount)}</span>
                </div>
              ))}
            </div>
          )}

          <div className="mb-3 mt-6 flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-stone-500">Journey</h3>
            <Segmented
              size="sm"
              value={order}
              onChange={setOrder}
              options={[
                { value: 'asc', label: 'First visit first' },
                { value: 'desc', label: 'Latest first' },
              ]}
            />
          </div>
          <ol className="space-y-6">
            {timeline.map(({ session: s, items }, vi) => (
              <li key={s?.id ?? 'before'} className="relative border-l-2 border-stone-100 pl-5">
                <div className={`absolute -left-[7px] top-1 h-3 w-3 rounded-full ring-4 ring-white ${s ? 'bg-visitors' : 'bg-stone-300'}`} />
                {s ? (
                  <>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                      <span className="font-semibold">
                        {order === 'asc' ? `Visit ${vi + 1}` : `Visit ${timeline.filter((t) => t.session).length - vi}`}
                      </span>
                      <span className="text-stone-500">{fmtDateTime(s.started_at, site.timezone)}</span>
                      <span className="flex items-center gap-1.5 rounded-md bg-stone-100 px-2 py-0.5">
                        <SourceIcon source={s.source} domain={s.referrer_domain} size={14} /> {s.source}
                      </span>
                      {s.utm_campaign && <span className="badge bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">campaign: {s.utm_campaign}</span>}
                      {s.ref && <span className="badge bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">ref: {s.ref}</span>}
                      <span className="text-stone-400">{fmtDuration(s.duration)}</span>
                    </div>
                    {s.referrer && <div className="mt-0.5 truncate text-xs text-stone-400">from {s.referrer}</div>}
                  </>
                ) : (
                  <div className="text-sm font-semibold text-stone-500">Before the first recorded visit</div>
                )}
                <ol className="mt-2 space-y-1 text-sm">
                  {items.map((it) =>
                    it.kind === 'event' ? (
                      <li key={`e${it.event.id ?? it.ts}-${it.event.type}-${it.event.name ?? it.event.path}`} className="flex items-start gap-2">
                        <span className="w-16 shrink-0 text-xs leading-5 text-stone-400">{time(it.ts)}</span>
                        <span className="min-w-0 break-words">
                          {it.event.type === 'pageview' && <span className="text-stone-700">📄 {it.event.path}</span>}
                          {it.event.type === 'goal' && (
                            <span className="font-medium text-violet-700 dark:text-violet-300">
                              🎯 {it.event.name} <span className="font-normal text-stone-400">on {it.event.path}</span>
                            </span>
                          )}
                          {it.event.type === 'outbound' && <span className="text-stone-600">↗ Left to {it.event.name?.replace(/^https?:\/\//, '')}</span>}
                        </span>
                      </li>
                    ) : (
                      <li key={`p${it.payment.id}`} className="flex items-start gap-2">
                        <span className="w-16 shrink-0 text-xs leading-5 text-stone-400">{time(it.ts)}</span>
                        <span className={`font-semibold ${it.payment.kind === 'refund' ? 'text-red-500' : 'text-revenue'}`}>
                          💰 {it.payment.kind === 'refund' ? 'Refunded' : it.payment.renewal ? 'Renewed' : 'Paid'} {money(it.payment.amount)}
                        </span>
                      </li>
                    ),
                  )}
                  {!items.length && <li className="text-xs text-stone-400">No pages recorded</li>}
                </ol>
              </li>
            ))}
          </ol>
        </div>
      )}
    </Modal>
  );
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="min-w-0 rounded-xl bg-stone-50 px-3.5 py-2.5 sm:px-4 sm:py-3">
      <div className="truncate text-xs text-stone-500">{label}</div>
      <div className={`mt-0.5 truncate font-semibold ${accent ? 'text-revenue' : ''}`}>{value}</div>
    </div>
  );
}
