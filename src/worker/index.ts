import { Hono, type Context, type Next } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { cors } from 'hono/cors';
import { handleEvent } from './collect';
import { forgetSite, getSite, type AppEnv, type Site } from './env';
import { passwordsMatch, randomId, signToken, verifyToken } from './lib/crypto';
import { handleGlanceCollect } from './glance';
import { currencyDecimals, handleCreemWebhook, handleGoalApi, handlePaymentApi } from './payments';
import { breakdown, cleanFunnel, customers, funnel, installStatus, live, makeCtx, overview, visitorProfile, visitors } from './stats';

const app = new Hono<AppEnv>();
const AUTH_COOKIE = 'ml_auth';
const AUTH_DAYS = 30;
const MAX_FAILURES = 10;
const LOCKOUT_MS = 15 * 60_000;

// The dashboard API takes the login cookie, which browsers also attach to requests from sibling subdomains
// (www.example.com is "same site" as a.example.com). Refuse writes that a browser says came from another origin.
const sameOriginWrites = async (c: Context<AppEnv>, next: Next) => {
  const origin = c.req.header('origin');
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && origin && origin !== new URL(c.req.url).origin) {
    return c.json({ error: 'cross-origin request refused' }, 403);
  }
  await next();
};
app.use('/api/auth/*', sameOriginWrites);
app.use('/api/sites', sameOriginWrites);
app.use('/api/sites/*', sameOriginWrites);

// ---------- public: tracking, webhooks, server-side API

app.use('/api/event', cors({ origin: '*', allowMethods: ['POST', 'OPTIONS'], maxAge: 86400 }));
app.post('/api/event', handleEvent);
app.post('/api/webhooks/creem/:siteId', handleCreemWebhook);

// Glance compatibility: sites still running the Glance snippet (/glance.js) post here, and Creem webhooks
// registered against Glance keep their URL.
app.use('/api/v1/collect', cors({ origin: '*', allowMethods: ['POST', 'OPTIONS'], maxAge: 86400 }));
app.post('/api/v1/collect', handleGlanceCollect);
app.post('/api/v1/creem/webhook/:siteId', handleCreemWebhook);
app.post('/api/v1/payments', handlePaymentApi);
app.post('/api/v1/goals', handleGoalApi);

// ---------- login

/** Signing with the password as well as the secret means changing ADMIN_PASSWORD signs everyone out. */
const cookieKey = (c: Context<AppEnv>) => `${c.env.SESSION_SECRET}\u0000${c.env.ADMIN_PASSWORD}`;

async function isLoggedIn(c: Context<AppEnv>) {
  if (!c.env.SESSION_SECRET || !c.env.ADMIN_PASSWORD) return false;
  const value = await verifyToken(cookieKey(c), getCookie(c, AUTH_COOKIE));
  return !!value && Number(value.split('.')[1]) > Date.now();
}

app.post('/api/auth/login', async (c) => {
  if (!c.env.ADMIN_PASSWORD || !c.env.SESSION_SECRET) {
    return c.json({ error: 'Set ADMIN_PASSWORD and SESSION_SECRET (see README).' }, 500);
  }
  // Lock an IP out after too many wrong passwords, so a public dashboard can't be brute-forced.
  const ip = c.req.header('cf-connecting-ip') ?? 'unknown';
  const now = Date.now();
  const recent = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM login_failures WHERE ip = ? AND ts > ?')
    .bind(ip, now - LOCKOUT_MS)
    .first<{ n: number }>();
  if ((recent?.n ?? 0) >= MAX_FAILURES) {
    return c.json({ error: 'Too many wrong attempts. Try again in 15 minutes.' }, 429);
  }
  const { password } = await c.req.json<{ password?: string }>().catch(() => ({ password: undefined }));
  if (!password || !(await passwordsMatch(password, c.env.ADMIN_PASSWORD))) {
    await c.env.DB.batch([
      c.env.DB.prepare('INSERT INTO login_failures (ip, ts) VALUES (?, ?)').bind(ip, now),
      c.env.DB.prepare('DELETE FROM login_failures WHERE ts < ?').bind(now - LOCKOUT_MS),
    ]);
    await new Promise((r) => setTimeout(r, 500));
    return c.json({ error: 'Wrong password' }, 401);
  }
  await c.env.DB.prepare('DELETE FROM login_failures WHERE ip = ?').bind(ip).run();
  const expires = Date.now() + AUTH_DAYS * 86_400_000;
  setCookie(c, AUTH_COOKIE, await signToken(cookieKey(c), `admin.${expires}`), {
    httpOnly: true,
    secure: new URL(c.req.url).protocol === 'https:',
    sameSite: 'Lax',
    path: '/',
    maxAge: AUTH_DAYS * 86_400,
  });
  return c.json({ ok: true });
});

app.post('/api/auth/logout', (c) => {
  deleteCookie(c, AUTH_COOKIE, { path: '/' });
  return c.json({ ok: true });
});

app.get('/api/auth/me', async (c) => c.json({ loggedIn: await isLoggedIn(c) }));

// ---------- dashboard API (login required)

const requireAuth = async (c: Context<AppEnv>, next: Next) => {
  if (!(await isLoggedIn(c))) return c.json({ error: 'unauthorized' }, 401);
  await next();
};
app.use('/api/sites', requireAuth);
app.use('/api/sites/*', requireAuth);

// Stats reads take the site from the per-isolate cache: every dashboard request would otherwise spend a D1
// round trip on it before its real queries, queued behind the other panels' queries. Writes and the
// settings page read it fresh.
const loadSite = async (c: Context<AppEnv>, next: Next) => {
  const id = c.req.param('id')!;
  const cached = c.req.method === 'GET' && /^\/api\/sites\/[^/]+\/./.test(c.req.path);
  const site = cached
    ? await getSite(c.env.DB, id)
    : await c.env.DB.prepare('SELECT * FROM sites WHERE id = ?').bind(id).first<Site>();
  if (!site) return c.json({ error: 'site not found' }, 404);
  c.set('site', site);
  await next();
};
app.use('/api/sites/:id', loadSite);
app.use('/api/sites/:id/*', loadSite);

function cleanDomain(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/[/?#].*$/, '');
}

function validTimezone(tz: string) {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const publicSite = (s: Site) => ({ ...s, creem_webhook_secret: s.creem_webhook_secret ? '••••••••' : null });

app.get('/api/sites', async (c) => {
  // ?lite=1: just the list, for the site switcher on the dashboard and settings pages. No secrets, so the
  // dashboard can keep it between visits and start loading stats before this call returns.
  if (c.req.query('lite')) {
    const res = await c.env.DB.prepare('SELECT * FROM sites ORDER BY created_at').all<Site>();
    return c.json(
      res.results.map(({ api_key: _, ...s }) => ({ ...s, creem_webhook_secret: s.creem_webhook_secret ? '••••••••' : null, decimals: currencyDecimals(s.currency) })),
    );
  }
  const now = Date.now();
  const DAY = 86_400_000;
  // `site_id IN (SELECT id FROM sites)` lets SQLite seek the (site_id, time) indexes per site instead of
  // scanning every session ever recorded.
  const [sites, stats, days, revenue] = await c.env.DB.batch([
    c.env.DB.prepare('SELECT * FROM sites ORDER BY created_at'),
    c.env.DB.prepare(
      `SELECT site_id, COUNT(DISTINCT visitor_id) AS visitors,
              COUNT(DISTINCT CASE WHEN last_seen_at > ? THEN visitor_id END) AS online
       FROM sessions WHERE site_id IN (SELECT id FROM sites) AND started_at > ? GROUP BY site_id`,
    ).bind(now - 5 * 60_000, now - DAY),
    // Visitors per rolling 24h over the last 14 days, for the sparkline on each site card.
    c.env.DB.prepare(
      `SELECT site_id, CAST((? - started_at) / ${DAY} AS INTEGER) AS d, COUNT(DISTINCT visitor_id) AS visitors
       FROM sessions WHERE site_id IN (SELECT id FROM sites) AND started_at > ? GROUP BY site_id, d`,
    ).bind(now, now - 14 * DAY),
    c.env.DB.prepare(
      'SELECT site_id, COALESCE(SUM(amount), 0) AS revenue FROM payments WHERE site_id IN (SELECT id FROM sites) AND ts > ? GROUP BY site_id',
    ).bind(now - 30 * DAY),
  ]);
  const by = new Map((stats.results as any[]).map((r) => [r.site_id, r]));
  const rev = new Map((revenue.results as any[]).map((r) => [r.site_id, r.revenue as number]));
  const spark = new Map<string, number[]>();
  for (const r of days.results as any[]) {
    if (r.d < 0 || r.d > 13) continue;
    if (!spark.has(r.site_id)) spark.set(r.site_id, Array(14).fill(0));
    spark.get(r.site_id)![13 - r.d] = r.visitors;
  }
  return c.json(
    (sites.results as unknown as Site[]).map((s) => ({
      ...publicSite(s),
      visitors24h: by.get(s.id)?.visitors ?? 0,
      online: by.get(s.id)?.online ?? 0,
      revenue30d: rev.get(s.id) ?? 0,
      decimals: currencyDecimals(s.currency),
      spark: spark.get(s.id) ?? Array(14).fill(0),
    })),
  );
});

app.post('/api/sites', async (c) => {
  const b = await c.req.json<Partial<Site>>().catch(() => ({}) as Partial<Site>);
  const domain = cleanDomain(b.domain ?? '');
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) return c.json({ error: 'Enter a domain like example.com' }, 400);
  const tz = b.timezone && validTimezone(b.timezone) ? b.timezone : 'UTC';
  const site: Site = {
    id: randomId(8),
    name: (b.name || domain).slice(0, 100),
    domain,
    timezone: tz,
    currency: (b.currency || 'USD').toUpperCase().slice(0, 3),
    api_key: 'ml_' + randomId(16),
    creem_webhook_secret: null,
    created_at: Date.now(),
  };
  await c.env.DB.prepare(
    'INSERT INTO sites (id, name, domain, timezone, currency, api_key, creem_webhook_secret, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(site.id, site.name, site.domain, site.timezone, site.currency, site.api_key, null, site.created_at)
    .run();
  return c.json(publicSite(site));
});

app.get('/api/sites/:id', (c) => c.json(publicSite(c.get('site'))));

app.patch('/api/sites/:id', async (c) => {
  const site = c.get('site');
  const b = await c.req.json<Partial<Site>>().catch(() => ({}) as Partial<Site>);
  const next = { ...site };
  if (typeof b.name === 'string' && b.name.trim()) next.name = b.name.trim().slice(0, 100);
  if (typeof b.domain === 'string') {
    const d = cleanDomain(b.domain);
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)) return c.json({ error: 'Enter a domain like example.com' }, 400);
    next.domain = d;
  }
  if (typeof b.timezone === 'string') {
    if (!validTimezone(b.timezone)) return c.json({ error: 'Unknown timezone' }, 400);
    next.timezone = b.timezone;
  }
  if (typeof b.currency === 'string' && /^[A-Za-z]{3}$/.test(b.currency)) next.currency = b.currency.toUpperCase();
  if (typeof b.creem_webhook_secret === 'string' && !b.creem_webhook_secret.includes('•')) {
    next.creem_webhook_secret = b.creem_webhook_secret.trim() || null;
  }
  await c.env.DB.prepare('UPDATE sites SET name = ?, domain = ?, timezone = ?, currency = ?, creem_webhook_secret = ? WHERE id = ?')
    .bind(next.name, next.domain, next.timezone, next.currency, next.creem_webhook_secret, site.id)
    .run();
  forgetSite(site.id);
  return c.json(publicSite(next));
});

app.post('/api/sites/:id/rotate-key', async (c) => {
  const key = 'ml_' + randomId(16);
  await c.env.DB.prepare('UPDATE sites SET api_key = ? WHERE id = ?').bind(key, c.get('site').id).run();
  forgetSite(c.get('site').id);
  return c.json({ api_key: key });
});

app.delete('/api/sites/:id', async (c) => {
  const id = c.get('site').id;
  await c.env.DB.batch(
    ['events', 'sessions', 'visitors', 'payments', 'funnels'].map((t) =>
      c.env.DB.prepare(`DELETE FROM ${t} WHERE site_id = ?`).bind(id),
    ).concat(c.env.DB.prepare('DELETE FROM sites WHERE id = ?').bind(id)),
  );
  forgetSite(id);
  return c.json({ ok: true });
});

// ---------- stats

app.get('/api/sites/:id/overview', async (c) => c.json(await overview(makeCtx(c))));

app.get('/api/sites/:id/breakdown', async (c) => {
  try {
    return c.json(await breakdown(makeCtx(c), c.req.query('dim') ?? 'source', Number(c.req.query('limit')) || 100));
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
});

app.get('/api/sites/:id/live', async (c) => c.json(await live(c.env.DB, c.get('site'))));
app.get('/api/sites/:id/status', async (c) => c.json(await installStatus(c.env.DB, c.get('site'))));
app.get('/api/sites/:id/customers', async (c) => c.json(await customers(makeCtx(c))));
app.get('/api/sites/:id/visitors', async (c) => c.json(await visitors(makeCtx(c))));
app.get('/api/sites/:id/visitors/:vid', async (c) =>
  c.json(await visitorProfile(c.env.DB, c.get('site'), c.req.param('vid'))),
);

app.get('/api/sites/:id/funnels', async (c) => {
  const res = await c.env.DB.prepare('SELECT * FROM funnels WHERE site_id = ? ORDER BY created_at').bind(c.get('site').id).all();
  return c.json(res.results.map((f: any) => ({ ...f, steps: JSON.parse(f.steps) })));
});

const FUNNEL_ERROR = 'A funnel needs a name and at least 2 steps';

app.post('/api/sites/:id/funnels', async (c) => {
  const f = cleanFunnel(await c.req.json().catch(() => ({})));
  if (!f) return c.json({ error: FUNNEL_ERROR }, 400);
  const id = randomId(8);
  await c.env.DB.prepare('INSERT INTO funnels (id, site_id, name, steps, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(id, c.get('site').id, f.name, JSON.stringify(f.steps), Date.now())
    .run();
  return c.json({ id, ...f });
});

app.put('/api/sites/:id/funnels/:fid', async (c) => {
  const f = cleanFunnel(await c.req.json().catch(() => ({})));
  if (!f) return c.json({ error: FUNNEL_ERROR }, 400);
  const res = await c.env.DB.prepare('UPDATE funnels SET name = ?, steps = ? WHERE id = ? AND site_id = ?')
    .bind(f.name, JSON.stringify(f.steps), c.req.param('fid'), c.get('site').id)
    .run();
  if (!res.meta.changes) return c.json({ error: 'funnel not found' }, 404);
  return c.json({ id: c.req.param('fid'), ...f });
});

app.delete('/api/sites/:id/funnels/:fid', async (c) => {
  await c.env.DB.prepare('DELETE FROM funnels WHERE id = ? AND site_id = ?').bind(c.req.param('fid'), c.get('site').id).run();
  return c.json({ ok: true });
});

app.get('/api/sites/:id/funnels/:fid/stats', async (c) => {
  const f = await c.env.DB.prepare('SELECT * FROM funnels WHERE id = ? AND site_id = ?')
    .bind(c.req.param('fid'), c.get('site').id)
    .first<{ steps: string }>();
  if (!f) return c.json({ error: 'funnel not found' }, 404);
  return c.json(await funnel(makeCtx(c), JSON.parse(f.steps)));
});

app.all('/api/*', (c) => c.json({ error: 'not found' }, 404));

// Everything else is the dashboard (static files).
app.all('*', (c) => c.env.ASSETS.fetch(c.req.raw));

export default app;
