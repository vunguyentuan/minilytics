export interface TimelineEvent {
  id?: number;
  session_id: string;
  ts: number;
  type: string;
  name: string | null;
  path: string;
  props?: string | null;
}

export interface TimelinePayment {
  id: string;
  ts: number;
  amount: number;
  kind: string;
  renewal?: number;
  session_id?: string | null;
}

export interface TimelineSession {
  id: string;
  started_at: number;
  last_seen_at: number;
  [k: string]: any;
}

export type TimelineItem = { kind: 'event'; ts: number; event: TimelineEvent } | { kind: 'payment'; ts: number; payment: TimelinePayment };

export interface TimelineVisit<S extends TimelineSession = TimelineSession> {
  /** Null for payments that came before any recorded visit. */
  session: S | null;
  items: TimelineItem[];
}

/**
 * One visitor's journey: each visit with its pageviews, clicks and payments in the order they happened.
 * A payment sits in the visit it names, else in the last visit that started before it, so it appears exactly once.
 * `order` flips both the visits and the steps inside them, so the whole list reads one way.
 */
export function buildTimeline<S extends TimelineSession>(
  sessions: S[],
  events: TimelineEvent[],
  payments: TimelinePayment[],
  order: 'asc' | 'desc' = 'asc',
): TimelineVisit<S>[] {
  const visits = [...sessions].sort((a, b) => a.started_at - b.started_at).map((s) => ({ session: s as S | null, items: [] as TimelineItem[] }));
  const byId = new Map(visits.map((v) => [v.session!.id, v]));
  const orphans: TimelineItem[] = [];

  for (const e of events) {
    const item: TimelineItem = { kind: 'event', ts: e.ts, event: e };
    (byId.get(e.session_id)?.items ?? orphans).push(item);
  }
  for (const p of payments) {
    const item: TimelineItem = { kind: 'payment', ts: p.ts, payment: p };
    let visit = p.session_id ? byId.get(p.session_id) : undefined;
    if (!visit) {
      for (const v of visits) if (v.session!.started_at <= p.ts) visit = v;
    }
    (visit?.items ?? orphans).push(item);
  }

  // Same-millisecond ties: event ids follow insertion order; a payment comes after the clicks that led to it.
  const rank = (i: TimelineItem) => (i.kind === 'payment' ? Number.MAX_SAFE_INTEGER : (i.event.id ?? 0));
  const cmp = (a: TimelineItem, b: TimelineItem) => a.ts - b.ts || rank(a) - rank(b);
  const out: TimelineVisit<S>[] = orphans.length ? [{ session: null, items: orphans }, ...visits] : visits;
  for (const v of out) v.items.sort(cmp);
  if (order === 'desc') {
    out.reverse();
    for (const v of out) v.items.reverse();
  }
  return out;
}
