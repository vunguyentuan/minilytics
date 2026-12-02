import { useState } from 'react';
import { Area, Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Kpis, Overview } from '../lib/api';
import { useDash } from '../lib/context';
import { bucketLabel, fmtDuration, fmtNumber, fmtPct } from '../lib/format';
import { useFinePointer, useIsMobile, useLocalStorage } from '../lib/hooks';
import { useIsDark } from '../lib/theme';

type Metric = 'visitors' | 'revenue' | 'previous';

function Change({ cur, prev, invert = false, fmt }: { cur: number; prev: number; invert?: boolean; fmt: (n: number) => string }) {
  if (!prev) return <span className="text-xs text-stone-400">—</span>;
  const pct = (cur - prev) / prev;
  if (!Number.isFinite(pct)) return null;
  const flat = Math.abs(pct) < 0.005;
  const up = pct >= 0;
  const good = invert ? !up : up;
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-xs font-medium ${flat ? 'text-stone-400' : good ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500 dark:text-red-400'}`}
      title={`${fmt(prev)} in the previous period`}
    >
      {flat ? '±0%' : `${up ? '↑' : '↓'} ${pct >= 10 ? `${Math.round(cur / prev)}×` : `${Math.abs(Math.round(pct * 100))}%`}`}
    </span>
  );
}

export function OverviewCard({ data, onZoom }: { data: Overview | null; onZoom?: (bucket: string) => void }) {
  const { money } = useDash();
  const mobile = useIsMobile();
  const fine = useFinePointer();
  const dark = useIsDark();
  const [hidden, setHidden] = useLocalStorage<Record<Metric, boolean>>('ml:chart-hidden', { visitors: false, revenue: false, previous: false });
  const toggle = (m: Metric) => setHidden({ ...hidden, [m]: !hidden[m] });
  const c = data?.current;
  const p = data?.previous;

  const kpis: { key: keyof Kpis; label: string; fmt: (n: number) => string; invert?: boolean; metric?: Metric; dot?: string }[] = [
    { key: 'visitors', label: 'Visitors', fmt: fmtNumber, metric: 'visitors', dot: 'bg-visitors' },
    { key: 'revenue', label: 'Revenue', fmt: (n) => money(n, true), metric: 'revenue', dot: 'bg-revenue' },
    { key: 'conversionRate', label: 'Conversion', fmt: (n) => fmtPct(n, n >= 0.1 ? 0 : 2) },
    { key: 'revenuePerVisitor', label: 'Revenue/visitor', fmt: (n) => money(n) },
    { key: 'bounceRate', label: 'Bounce rate', fmt: (n) => fmtPct(n), invert: true },
    { key: 'avgDuration', label: 'Session time', fmt: fmtDuration },
  ];

  const g = data?.range.granularity ?? 'day';
  const canZoom = !!onZoom && fine && g !== 'hour';
  const hasPrev = !!data?.series.some((s) => (s.prevVisitors ?? 0) > 0 || (s.prevRevenue ?? 0) > 0);
  const hasRevenue = !!data?.series.some((s) => s.revenue !== 0);
  const tick = { fill: dark ? '#7a746e' : '#a8a29e', fontSize: mobile ? 11 : 12 };

  return (
    <div className="card overflow-hidden">
      <div className="grid grid-cols-2 gap-px bg-stone-100 sm:grid-cols-3 lg:grid-cols-6">
        {kpis.map((k) => {
          const content = (
            <>
              <div className="flex items-center gap-1.5 text-[13px] text-stone-500 sm:text-sm">
                {k.dot && <span className={`h-2.5 w-2.5 rounded-sm transition ${k.dot} ${hidden[k.metric!] ? 'opacity-25' : ''}`} />}
                <span className="truncate">{k.label}</span>
              </div>
              {c && p ? (
                <>
                  <div className="mt-0.5 truncate text-[22px] font-semibold leading-tight tracking-tight sm:mt-1 sm:text-[28px]">{k.fmt(c[k.key])}</div>
                  <Change cur={c[k.key]} prev={p[k.key]} invert={k.invert} fmt={k.fmt} />
                </>
              ) : (
                <>
                  <div className="skeleton mt-1.5 h-7 w-20 sm:h-8" />
                  <div className="skeleton mt-1.5 h-3 w-10" />
                </>
              )}
            </>
          );
          const cls = 'min-w-0 bg-white px-4 py-3 text-left sm:px-5 sm:py-4';
          return k.metric ? (
            <button
              key={k.key}
              className={`${cls} transition hover:bg-stone-50`}
              onClick={() => toggle(k.metric!)}
              aria-pressed={!hidden[k.metric]}
              title="Show or hide on the chart"
            >
              {content}
            </button>
          ) : (
            <div key={k.key} className={cls}>
              {content}
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-x-1 gap-y-1 border-t border-stone-100 px-3 pt-3 sm:px-5">
        <LegendChip on={!hidden.visitors} onClick={() => toggle('visitors')} swatch={<span className="h-2.5 w-2.5 rounded-sm bg-visitors" />}>
          Visitors
        </LegendChip>
        <LegendChip on={!hidden.revenue} onClick={() => toggle('revenue')} swatch={<span className="h-2.5 w-2.5 rounded-sm bg-revenue" />}>
          Revenue
        </LegendChip>
        <LegendChip
          on={!hidden.previous}
          onClick={() => toggle('previous')}
          swatch={<span className="w-3 border-t-2 border-dashed border-stone-400" />}
          disabled={!hasPrev}
        >
          Previous period
        </LegendChip>
        {canZoom && <span className="ml-auto hidden text-xs text-stone-400 md:inline">Click the chart to zoom in</span>}
      </div>

      <div className="h-[230px] px-1 pb-2 pt-3 sm:h-[320px] sm:px-3 sm:pb-3">
        {data ? (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={data.series}
              margin={{ top: 5, right: mobile ? 8 : 4, left: 0, bottom: 0 }}
              onClick={canZoom ? (s) => s?.activeLabel && onZoom!(String(s.activeLabel)) : undefined}
              style={canZoom ? { cursor: 'zoom-in' } : undefined}
            >
              <defs>
                <linearGradient id="vis" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#8dbdf0" stopOpacity={dark ? 0.25 : 0.35} />
                  <stop offset="100%" stopColor="#8dbdf0" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke={dark ? '#2c2927' : '#efedea'} strokeDasharray="4 4" />
              <XAxis dataKey="bucket" tickFormatter={(b) => bucketLabel(b, g)} tick={tick} axisLine={false} tickLine={false} minTickGap={mobile ? 16 : 24} />
              <YAxis yAxisId="v" tick={tick} axisLine={false} tickLine={false} width={mobile ? 32 : 44} allowDecimals={false} tickFormatter={(v) => fmtNumber(v)} hide={hidden.visitors} />
              <YAxis
                yAxisId="r"
                orientation="right"
                tick={tick}
                axisLine={false}
                tickLine={false}
                width={56}
                tickFormatter={(v) => money(v, true)}
                hide={hidden.revenue || mobile || !hasRevenue}
                // Headroom keeps revenue bars in the lower part of the chart, under the visitors line.
                domain={[0, (max: number) => Math.max(1, Math.ceil(max * 1.6))]}
              />
              <Tooltip
                cursor={{ fill: dark ? 'rgba(255,255,255,0.04)' : 'rgba(28,25,23,0.03)' }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const d = payload[0].payload as Overview['series'][0];
                  const showPrev = !hidden.previous && hasPrev && d.prevBucket;
                  return (
                    <div className="card min-w-[200px] px-4 py-3 text-sm shadow-pop">
                      <div className="mb-2 font-medium">{bucketLabel(d.bucket, g, true)}</div>
                      <Row color="bg-visitors" label="Visitors" value={fmtNumber(d.visitors)} prev={showPrev ? fmtNumber(d.prevVisitors ?? 0) : undefined} />
                      <Row color="bg-stone-300" label="Pageviews" value={fmtNumber(d.pageviews)} />
                      <Row color="bg-revenue" label="Revenue" value={money(d.revenue)} prev={showPrev ? money(d.prevRevenue ?? 0) : undefined} />
                      {d.payments > 0 && <Row color="bg-revenueSoft" label="Payments" value={String(d.payments)} />}
                      {showPrev && <div className="mt-2 border-t border-stone-100 pt-1.5 text-xs text-stone-400">Grey: {bucketLabel(d.prevBucket!, g, true)}</div>}
                      {canZoom && <div className="mt-1 text-xs text-stone-400">Click to zoom in</div>}
                    </div>
                  );
                }}
              />
              {!hidden.revenue && <Bar yAxisId="r" dataKey="revenue" fill="#e07b5f" radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />}
              {!hidden.previous && !hidden.visitors && hasPrev && (
                <Line yAxisId="v" type="monotone" dataKey="prevVisitors" stroke={dark ? '#5c5752' : '#c9c4bf'} strokeWidth={1.75} strokeDasharray="5 4" dot={false} activeDot={false} isAnimationActive={false} />
              )}
              {!hidden.visitors && (
                <Area
                  yAxisId="v"
                  type="monotone"
                  dataKey="visitors"
                  stroke="#7cb1ea"
                  strokeWidth={2.5}
                  fill="url(#vis)"
                  dot={false}
                  activeDot={{ r: 4, fill: '#7cb1ea', stroke: dark ? '#1c1a19' : '#fff', strokeWidth: 2 }}
                  isAnimationActive={false}
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        ) : (
          <div className="skeleton mx-2 h-full" />
        )}
      </div>
    </div>
  );
}

function LegendChip({ on, onClick, swatch, children, disabled }: { on: boolean; onClick: () => void; swatch: React.ReactNode; children: React.ReactNode; disabled?: boolean }) {
  return (
    <button
      className={`flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium transition hover:bg-stone-100 disabled:pointer-events-none disabled:opacity-40 ${on ? 'text-stone-600' : 'text-stone-400 line-through decoration-stone-300'}`}
      onClick={onClick}
      aria-pressed={on}
      disabled={disabled}
    >
      <span className={`flex items-center ${on ? '' : 'opacity-30'}`}>{swatch}</span>
      {children}
    </button>
  );
}

function Row({ color, label, value, prev }: { color: string; label: string; value: string; prev?: string }) {
  return (
    <div className="flex items-center justify-between gap-6 py-0.5">
      <span className="flex items-center gap-2 text-stone-500">
        <span className={`h-2.5 w-2.5 rounded-sm ${color}`} />
        {label}
      </span>
      <span className="font-medium">
        {value}
        {prev !== undefined && <span className="ml-1.5 text-xs font-normal text-stone-400">{prev}</span>}
      </span>
    </div>
  );
}
