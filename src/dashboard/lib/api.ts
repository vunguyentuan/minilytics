export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T = any>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      credentials: 'same-origin',
      headers: init?.json !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
    });
  } catch {
    throw new ApiError(0, navigator.onLine === false ? "You're offline" : "Couldn't reach the server");
  }
  const data: any = await res.json().catch(() => ({}));
  if (res.status === 401 && !path.startsWith('/api/auth')) {
    window.dispatchEvent(new Event('ml:logout'));
  }
  if (!res.ok) throw new ApiError(res.status, data.error ?? res.statusText);
  return data as T;
}

/** The site list without stats or secrets, for the site switcher. Safe to keep in localStorage. */
export const SITE_LIST = '/api/sites?lite=1';

export interface Site {
  id: string;
  name: string;
  domain: string;
  timezone: string;
  currency: string;
  /** Only from /api/sites/:id and the full /api/sites list, never from SITE_LIST. */
  api_key?: string;
  creem_webhook_secret: string | null;
  created_at: number;
  visitors24h?: number;
  online?: number;
  revenue30d?: number;
  decimals?: number;
  /** Visitors per day over the last 14 days, oldest first. */
  spark?: number[];
}

export interface Kpis {
  visitors: number;
  sessions: number;
  pageviews: number;
  bounceRate: number;
  avgDuration: number;
  revenue: number;
  payments: number;
  customers: number;
  conversionRate: number;
  revenuePerVisitor: number;
}

export interface Overview {
  range: { from: number; to: number; granularity: 'hour' | 'day' | 'week' | 'month' };
  currency: string;
  decimals: number;
  current: Kpis;
  previous: Kpis;
  online: number;
  series: {
    bucket: string;
    visitors: number;
    pageviews: number;
    revenue: number;
    payments: number;
    /** The matching bucket of the previous period, for the comparison line. */
    prevBucket: string | null;
    prevVisitors: number | null;
    prevRevenue: number | null;
  }[];
}

export interface BreakdownRow {
  label: string | null;
  visitors: number;
  pageviews?: number;
  revenue: number;
  customers: number;
  extra?: string | null;
}

export type Filters = Record<string, string>;

export interface Query {
  period: string;
  from?: string;
  to?: string;
  granularity?: string;
  filters: Filters;
}

export function qs(q: Query, extra: Record<string, string | number> = {}) {
  const p = new URLSearchParams();
  p.set('period', q.period);
  if (q.from) p.set('from', q.from);
  if (q.to) p.set('to', q.to);
  if (q.granularity) p.set('granularity', q.granularity);
  if (Object.keys(q.filters).length) p.set('filters', JSON.stringify(q.filters));
  for (const [k, v] of Object.entries(extra)) p.set(k, String(v));
  return p.toString();
}

export interface InstallStatus {
  lastEventAt: number | null;
  lastPaymentAt: number | null;
  goals30d: number;
  webhookConfigured: boolean;
}

export interface LiveVisitor {
  visitor_id: string;
  session_id: string;
  started_at: number;
  last_seen_at: number;
  pageviews: number;
  source: string;
  referrer_domain: string | null;
  channel: string;
  country: string | null;
  city: string | null;
  device: string | null;
  os: string | null;
  browser: string | null;
  name: string | null;
  email: string | null;
  page: string | null;
}
