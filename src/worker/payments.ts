import type { Context } from 'hono';
import { getSite, type AppEnv, type Site } from './env';
import { verifyCreemSignature } from './lib/crypto';

export function currencyDecimals(currency: string): number {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

interface PaymentInput {
  id: string;
  provider: string;
  ts: number;
  amount: number; // minor units; negative for refunds
  kind: 'payment' | 'refund';
  currency: string;
  visitorId?: string | null;
  sessionId?: string | null;
  customerId?: string | null;
  email?: string | null;
  name?: string | null;
  renewal?: boolean;
  subscriptionId?: string | null;
}

/**
 * Sources that are a step inside your own product rather than a way people found you, e.g. the
 * "Upgrade" link in a desktop app (`?ref=app`). They only get the credit when nothing else did.
 */
export const INTERNAL_SOURCES = ['app'];

/** SQL ordering for the visit that gets a sale's credit (see attribute()). */
export const CREDIT_ORDER = `(channel != 'Direct' AND source NOT IN (${INTERNAL_SOURCES.map((s) => `'${s}'`).join(', ')})) DESC,
         (channel != 'Direct') DESC, started_at DESC`;

/**
 * Work out which visitor paid and which visit gets the credit.
 * Credit goes to the visitor's last visit that came from somewhere (last non-direct touch),
 * so "saw a tweet, came back directly 17 days later and paid" is credited to the tweet.
 * In-product sources (INTERNAL_SOURCES) rank below real ones.
 */
async function attribute(db: D1Database, site: Site, p: PaymentInput) {
  let visitorId = p.visitorId ?? null;
  let renewal = !!p.renewal;

  if (p.customerId || p.email) {
    const prev = await db
      .prepare(
        `SELECT visitor_id FROM payments WHERE site_id = ? AND kind = 'payment' AND visitor_id IS NOT NULL
           AND ((customer_id IS NOT NULL AND customer_id = ?) OR (email IS NOT NULL AND email = ?))
         ORDER BY ts ASC LIMIT 1`,
      )
      .bind(site.id, p.customerId ?? null, p.email ?? null)
      .first<{ visitor_id: string }>();
    if (prev) {
      visitorId ??= prev.visitor_id;
      // Same customer paid before: a subscription renewal or repeat purchase.
      if (p.kind === 'payment') renewal = true;
    }
  }
  if (!visitorId && p.email) {
    const v = await db
      .prepare('SELECT id FROM visitors WHERE site_id = ? AND email = ? ORDER BY first_seen DESC LIMIT 1')
      .bind(site.id, p.email)
      .first<{ id: string }>();
    visitorId = v?.id ?? null;
  }

  let sessionId: string | null = null;
  if (visitorId) {
    const s = await db
      .prepare(
        `SELECT id FROM sessions WHERE site_id = ? AND visitor_id = ? AND started_at <= ?
         ORDER BY ${CREDIT_ORDER} LIMIT 1`,
      )
      .bind(site.id, visitorId, p.ts + 60_000)
      .first<{ id: string }>();
    sessionId = s?.id ?? p.sessionId ?? null;
  }
  return { visitorId, sessionId, renewal };
}

export async function recordPayment(db: D1Database, site: Site, p: PaymentInput) {
  const { visitorId, sessionId, renewal } = await attribute(db, site, p);
  const stmts = [
    db
      .prepare(
        `INSERT OR IGNORE INTO payments (id, site_id, provider, ts, amount, kind, currency, visitor_id, session_id, customer_id, email, name, renewal, subscription_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        p.id,
        site.id,
        p.provider,
        p.ts,
        p.amount,
        p.kind,
        p.currency.toUpperCase(),
        visitorId,
        sessionId,
        p.customerId ?? null,
        p.email ?? null,
        p.name ?? null,
        renewal ? 1 : 0,
        p.subscriptionId ?? null,
      ),
  ];
  // A payment tells us who an anonymous visitor really is.
  if (visitorId && p.kind === 'payment' && (p.email || p.name)) {
    stmts.push(
      db.prepare('INSERT OR IGNORE INTO visitors (site_id, id, first_seen) VALUES (?, ?, ?)').bind(site.id, visitorId, p.ts),
      db
        .prepare('UPDATE visitors SET email = COALESCE(email, ?), name = COALESCE(name, ?) WHERE site_id = ? AND id = ?')
        .bind(p.email ?? null, p.name ?? null, site.id, visitorId),
    );
  }
  await db.batch(stmts);
  return { visitorId, sessionId };
}

const str = (v: unknown) => (typeof v === 'string' && v ? v : null);

function pickMeta(meta: Record<string, unknown> | undefined, keys: string[]): string | null {
  if (!meta) return null;
  for (const k of keys) if (str(meta[k])) return meta[k] as string;
  return null;
}

type Obj = Record<string, any>;

const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null);

/** Creem names related objects either by id or as the nested object itself. */
const idOf = (v: unknown): string | null => str(v) ?? str(obj(v)?.id);

/** Creem timestamps are millisecond epochs on webhooks and ISO strings on some objects. */
function creemTime(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v > 1e11 ? v : v * 1000;
  if (typeof v === 'string' && v) {
    const t = Date.parse(v);
    return Number.isNaN(t) ? null : t;
  }
  return null;
}

/**
 * What a sale was worth after discounts and before tax, in minor units.
 * `sub_total` is the price *before* the discount, so a half-price deal would
 * count double; what was actually paid, less tax, comes first.
 */
export function netAmount(o: Obj | null): number | null {
  if (!o) return null;
  const tax = Math.max(0, Number(o.tax_amount) || 0);
  const paid = Number(o.amount_paid);
  if (o.amount_paid != null && Number.isFinite(paid)) return Math.max(0, paid - tax);
  const sub = Number(o.sub_total);
  if (sub > 0) return Math.max(0, sub - (Number(o.discount_amount) || 0));
  const amount = Number(o.amount);
  if (!Number.isFinite(amount) || !amount) return null;
  return tax > 0 && tax < amount ? amount - tax : amount;
}

export type CreemEvent =
  | {
      kind: 'payment';
      id: string;
      ts: number;
      amount: number;
      currency: string | null;
      subscriptionId: string | null;
      visitorId: string | null;
      sessionId: string | null;
      customerId: string | null;
      email: string | null;
      name: string | null;
    }
  | { kind: 'refund'; id: string; ts: number; amount: number | null; currency: string | null; refersTo: string[] }
  | null;

/**
 * Turn a Creem webhook into the payment or refund it records. Revenue events are checkout.completed,
 * subscription.paid, refund.created and dispute.created; anything else returns null.
 */
export function parseCreemEvent(event: Obj, now = Date.now()): CreemEvent {
  const type = str(event.eventType) ?? str(event.type);
  const o = obj(event.object) ?? obj(event.data) ?? {};
  const eventTs = creemTime(event.created_at) ?? now;

  if (type === 'checkout.completed' || type === 'subscription.paid') {
    const order = obj(o.order);
    const sub = type === 'subscription.paid' ? o : obj(o.subscription);
    const lastTxn = type === 'subscription.paid' ? obj(o.last_transaction) : null;
    const product = obj(o.product) ?? obj(order?.product);
    const customer = obj(o.customer) ?? obj(order?.customer);
    const meta: Obj = { ...obj(customer?.metadata), ...obj(sub?.metadata), ...obj(order?.metadata), ...obj(o.metadata) };

    let id: string | null;
    let ts: number;
    let amount: number | null;
    let currency: string | null;
    if (type === 'checkout.completed') {
      id = idOf(order?.transaction) ?? idOf(o.transaction) ?? str(order?.id) ?? str(o.id);
      ts = creemTime(order?.created_at) ?? eventTs;
      amount = netAmount(order) ?? netAmount(o);
      currency = str(order?.currency) ?? str(o.currency) ?? str(product?.currency);
    } else {
      // A subscription names its latest transaction; the amount is on it when Creem includes it,
      // otherwise the product's price stands in.
      const txnId = str(o.last_transaction_id) ?? idOf(o.last_transaction);
      ts = creemTime(o.last_transaction_date) ?? creemTime(lastTxn?.created_at) ?? eventTs;
      id = txnId ?? (str(o.id) ? `${o.id}:${ts}` : null);
      amount = netAmount(lastTxn) ?? (Number(product?.price) || null);
      currency = str(lastTxn?.currency) ?? str(product?.currency) ?? str(o.currency);
    }
    if (!id || amount == null) return null;
    return {
      kind: 'payment',
      id,
      ts,
      amount,
      currency,
      subscriptionId: type === 'subscription.paid' ? str(o.id) : idOf(o.subscription) ?? idOf(order?.subscription),
      visitorId: pickMeta(meta, ['ml_visitor_id', 'visitor_id', 'glance_vid']),
      sessionId: pickMeta(meta, ['ml_session_id', 'session_id']),
      customerId: idOf(o.customer) ?? idOf(order?.customer),
      email: str(customer?.email)?.toLowerCase() ?? null,
      name: str(customer?.name),
    };
  }

  if (type === 'refund.created' || type === 'dispute.created') {
    const id = str(o.id);
    if (!id) return null;
    const amount = Number(o.refund_amount ?? o.amount);
    const refersTo = [idOf(o.transaction), idOf(obj(o.order)?.transaction), idOf(o.order)].filter((v): v is string => !!v);
    return {
      kind: 'refund',
      id,
      ts: creemTime(o.created_at) ?? eventTs,
      amount: Number.isFinite(amount) && amount > 0 ? amount : null,
      currency: str(o.refund_currency) ?? str(o.currency),
      refersTo,
    };
  }
  return null;
}

/** How close a subscription.paid must be to an existing payment of the same subscription to be that payment. */
const FIRST_PAYMENT_WINDOW_MS = 60 * 60_000;

/** Creem webhook: POST /api/webhooks/creem/:siteId (and Glance's old /api/v1/creem/webhook/:siteId) */
export async function handleCreemWebhook(c: Context<AppEnv>) {
  const site = await getSite(c.env.DB, c.req.param('siteId')!);
  if (!site) return c.json({ error: 'unknown site' }, 404);
  if (!site.creem_webhook_secret) return c.json({ error: 'webhook secret not configured for this site' }, 400);

  const body = await c.req.text();
  if (!(await verifyCreemSignature(site.creem_webhook_secret, c.req.header('creem-signature') ?? null, body))) {
    return c.json({ error: 'invalid signature' }, 401);
  }
  let event: Obj;
  try {
    event = JSON.parse(body);
  } catch {
    return c.json({ error: 'body is not JSON' }, 400);
  }
  const parsed = parseCreemEvent(event);
  const db = c.env.DB;

  if (parsed?.kind === 'payment') {
    let renewal = false;
    if (parsed.subscriptionId) {
      const near = await db
        .prepare(
          `SELECT
             COUNT(CASE WHEN ts BETWEEN ? AND ? THEN 1 END) AS same,
             COUNT(CASE WHEN ts < ? THEN 1 END) AS earlier
           FROM payments WHERE site_id = ? AND subscription_id = ? AND kind = 'payment' AND id != ?`,
        )
        .bind(
          parsed.ts - FIRST_PAYMENT_WINDOW_MS,
          parsed.ts + FIRST_PAYMENT_WINDOW_MS,
          parsed.ts - FIRST_PAYMENT_WINDOW_MS,
          site.id,
          parsed.subscriptionId,
          parsed.id,
        )
        .first<{ same: number; earlier: number }>();
      // A subscription's first payment is announced by both checkout.completed and subscription.paid, in either
      // order and not always under the same id; renewals are a billing period apart, so a payment this close is it.
      if ((near?.same ?? 0) > 0) return c.json({ ok: true, duplicate: true });
      renewal = (near?.earlier ?? 0) > 0;
    }
    await recordPayment(db, site, {
      id: parsed.id,
      provider: 'creem',
      ts: parsed.ts,
      amount: parsed.amount,
      kind: 'payment',
      currency: parsed.currency ?? site.currency,
      visitorId: parsed.visitorId,
      sessionId: parsed.sessionId,
      customerId: parsed.customerId,
      email: parsed.email,
      name: parsed.name,
      renewal,
      subscriptionId: parsed.subscriptionId,
    });
  } else if (parsed?.kind === 'refund') {
    const ids = parsed.refersTo.length ? parsed.refersTo : [''];
    const original = await db
      .prepare(
        `SELECT * FROM payments WHERE site_id = ? AND kind = 'payment' AND id IN (${ids.map(() => '?').join(', ')})
         ORDER BY ts ASC LIMIT 1`,
      )
      .bind(site.id, ...ids)
      .first<{ visitor_id: string | null; session_id: string | null; currency: string; amount: number; customer_id: string | null; email: string | null; name: string | null; subscription_id: string | null }>();
    const amount = parsed.amount ?? original?.amount ?? 0;
    if (amount) {
      await db
        .prepare(
          `INSERT OR IGNORE INTO payments (id, site_id, provider, ts, amount, kind, currency, visitor_id, session_id, customer_id, email, name, subscription_id)
           VALUES (?, ?, 'creem', ?, ?, 'refund', ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          parsed.id,
          site.id,
          parsed.ts,
          -Math.abs(amount),
          (parsed.currency ?? original?.currency ?? site.currency).toUpperCase(),
          original?.visitor_id ?? null,
          original?.session_id ?? null,
          original?.customer_id ?? null,
          original?.email ?? null,
          original?.name ?? null,
          original?.subscription_id ?? null,
        )
        .run();
    }
  }
  // Every other event type is acknowledged so Creem doesn't retry it.
  return c.json({ ok: true });
}

async function siteFromApiKey(c: Context<AppEnv>): Promise<Site | null> {
  const key = c.req.header('authorization')?.replace(/^Bearer\s+/i, '');
  if (!key) return null;
  return c.env.DB.prepare('SELECT * FROM sites WHERE api_key = ?').bind(key).first<Site>();
}

/**
 * Generic payments API, for any provider without a built-in integration.
 * POST /api/v1/payments  Authorization: Bearer <site api key>
 * { "transaction_id": "...", "amount": 29.99, "currency": "USD", "visitor_id": "<ml_vid cookie>", "email": "..." }
 */
export async function handlePaymentApi(c: Context<AppEnv>) {
  const site = await siteFromApiKey(c);
  if (!site) return c.json({ error: 'invalid api key' }, 401);
  const b = await c.req.json<Record<string, unknown>>().catch(() => null);
  if (!b || !str(b.transaction_id) || typeof b.amount !== 'number') {
    return c.json({ error: 'transaction_id (string) and amount (number, e.g. 29.99) are required' }, 400);
  }
  const currency = (str(b.currency) ?? site.currency).toUpperCase();
  const minor = Math.round((b.amount as number) * 10 ** currencyDecimals(currency));
  const refunded = b.refunded === true;
  const res = await recordPayment(c.env.DB, site, {
    id: `${site.id}:${b.transaction_id}${refunded ? ':refund' : ''}`,
    provider: 'api',
    ts: typeof b.timestamp === 'string' ? Date.parse(b.timestamp) || Date.now() : Date.now(),
    amount: refunded ? -Math.abs(minor) : minor,
    kind: refunded ? 'refund' : 'payment',
    currency,
    visitorId: str(b.visitor_id),
    sessionId: str(b.session_id),
    customerId: str(b.customer_id),
    email: str(b.email)?.toLowerCase() ?? null,
    name: str(b.name),
    renewal: b.renewal === true,
  });
  return c.json({ ok: true, attributed: !!res.sessionId, visitor_id: res.visitorId });
}

/**
 * Server-side goals (e.g. "signup" from your backend).
 * POST /api/v1/goals  { "visitor_id": "...", "name": "signup" }
 */
export async function handleGoalApi(c: Context<AppEnv>) {
  const site = await siteFromApiKey(c);
  if (!site) return c.json({ error: 'invalid api key' }, 401);
  const b = await c.req.json<Record<string, unknown>>().catch(() => null);
  const vid = str(b?.visitor_id);
  const name = str(b?.name)?.slice(0, 64);
  if (!vid || !name) return c.json({ error: 'visitor_id and name are required' }, 400);
  const s = await c.env.DB.prepare(
    'SELECT id, exit_page FROM sessions WHERE site_id = ? AND visitor_id = ? ORDER BY started_at DESC LIMIT 1',
  )
    .bind(site.id, vid)
    .first<{ id: string; exit_page: string }>();
  if (!s) return c.json({ error: 'visitor not found' }, 404);
  const now = Date.now();
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE sessions SET goals = goals + 1 WHERE site_id = ? AND id = ?').bind(site.id, s.id),
    c.env.DB.prepare(
      "INSERT INTO events (site_id, session_id, visitor_id, ts, type, name, path, props) VALUES (?, ?, ?, ?, 'goal', ?, ?, ?)",
    ).bind(site.id, s.id, vid, now, name, s.exit_page, b?.props ? JSON.stringify(b.props).slice(0, 1000) : null),
  ]);
  return c.json({ ok: true });
}
