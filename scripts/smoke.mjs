// End-to-end smoke test against a running `wrangler dev` (default http://localhost:8787).
import crypto from 'node:crypto';

const BASE = process.env.BASE ?? 'http://localhost:8787';
const PASSWORD = process.env.ADMIN_PASSWORD ?? 'change-me';
let cookie = '';
const assert = (cond, msg) => {
  if (!cond) throw new Error('FAIL: ' + msg);
  console.log('ok -', msg);
};

async function call(path, opts = {}) {
  const res = await fetch(BASE + path, {
    ...opts,
    headers: { 'content-type': 'application/json', cookie, ...(opts.headers ?? {}) },
  });
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch { body = text; }
  return { status: res.status, body };
}

const ua = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Safari/537.36';
const event = (siteId, payload) =>
  fetch(BASE + '/api/event', { method: 'POST', headers: { 'content-type': 'text/plain', 'user-agent': ua }, body: JSON.stringify({ w: siteId, ...payload }) });

assert((await call('/api/sites')).status === 401, 'dashboard API needs login');
assert((await call('/api/auth/login', { method: 'POST', body: JSON.stringify({ password: 'nope' }) })).status === 401, 'wrong password rejected');
assert((await call('/api/auth/login', { method: 'POST', body: JSON.stringify({ password: PASSWORD }) })).status === 200, 'login');

assert((await call('/api/sites', { method: 'POST', headers: { origin: 'https://evil.example' }, body: JSON.stringify({ domain: 'x.com' }) })).status === 403, 'cross-origin dashboard writes refused');
assert((await call('/api/sites', { headers: { origin: 'https://evil.example' } })).status === 200, 'reads are unaffected by the origin check');
const site = (await call('/api/sites', { method: 'POST', body: JSON.stringify({ domain: 'https://www.smoke-test.com/', name: 'Smoke', timezone: 'Asia/Kolkata' }) })).body;
assert(site.domain === 'smoke-test.com', 'domain is normalised');
assert((await call(`/api/sites/${site.id}`, { method: 'PATCH', headers: { origin: BASE }, body: JSON.stringify({ name: 'Smoke' }) })).status === 200, 'same-origin dashboard writes allowed');

const vid = crypto.randomUUID(), sid = crypto.randomUUID();
let r = await event(site.id, { t: 'pageview', u: 'https://smoke-test.com/?utm_campaign=launch-tweet', r: 'https://t.co/abc', vid, sid, sw: 1440 });
assert(r.status === 202, 'pageview accepted');
r = await event(site.id, { t: 'pageview', u: 'https://evil.com/', r: '', vid, sid });
assert(r.status === 403, 'other domains rejected');
r = await fetch(BASE + '/api/event', { method: 'POST', headers: { 'user-agent': 'Googlebot/2.1' }, body: JSON.stringify({ w: site.id, t: 'pageview', u: 'https://smoke-test.com/', vid, sid }) });
assert(r.status === 202, 'bots silently dropped');
await event(site.id, { t: 'pageview', u: 'https://app.smoke-test.com/pricing/', r: 'https://smoke-test.com/', vid, sid });
await event(site.id, { t: 'goal', u: 'https://app.smoke-test.com/pricing', n: 'checkout_click', p: { plan: 'pro' }, vid, sid });
await event(site.id, { t: 'outbound', u: 'https://app.smoke-test.com/pricing', n: 'https://www.creem.io/payment/prod_1', vid, sid });
await event(site.id, { t: 'ping', u: 'https://app.smoke-test.com/pricing', d: 42000, vid, sid });
await event(site.id, { t: 'identify', u: 'https://app.smoke-test.com/pricing', p: { email: 'Jane@Acme.com', name: 'Jane Doe' }, vid, sid });

// A second, bouncing visitor from Google
await event(site.id, { t: 'pageview', u: 'https://smoke-test.com/blog/seo-article', r: 'https://www.google.com/', vid: crypto.randomUUID(), sid: crypto.randomUUID() });

// Creem webhook, signed with a hex HMAC of the body
const secret = 'whsec_' + crypto.randomBytes(16).toString('hex');
await call(`/api/sites/${site.id}`, { method: 'PATCH', body: JSON.stringify({ creem_webhook_secret: secret }) });
async function creem(payload, sign = true, path = `/api/webhooks/creem/${site.id}`) {
  const body = JSON.stringify(payload);
  const sig = crypto.createHmac('sha256', secret).update(body).digest('hex');
  return fetch(BASE + path, { method: 'POST', headers: { 'creem-signature': sign ? sig : 'bad', 'content-type': 'application/json' }, body });
}
const now = new Date().toISOString();
const customer = { id: 'cust_1', object: 'customer', email: 'jane@acme.com', name: 'Jane Doe' };
const pay = {
  id: 'evt_1', eventType: 'checkout.completed', created_at: Date.now(),
  object: {
    id: 'ch_1', object: 'checkout', customer, product: { id: 'prod_1', price: 4900, currency: 'USD' },
    order: { id: 'ord_smoke_1', amount: 4900, currency: 'USD', status: 'paid', created_at: now },
    subscription: { id: 'sub_smoke', object: 'subscription' },
    metadata: { ml_visitor_id: vid, ml_session_id: sid },
  },
};
assert((await creem(pay, false)).status === 401, 'bad webhook signature rejected');
assert((await creem(pay)).status === 200, 'webhook accepted');
assert((await creem(pay)).status === 200, 'duplicate webhook is fine');
// The subscription's first payment is announced again by subscription.paid, under the transaction id
const subPaid = await creem({
  id: 'evt_2', eventType: 'subscription.paid', created_at: Date.now(),
  object: { id: 'sub_smoke', object: 'subscription', customer, product: { id: 'prod_1', price: 4900, currency: 'USD' }, last_transaction_id: 'tran_smoke_1', last_transaction_date: now, metadata: { ml_visitor_id: vid } },
});
assert((await subPaid.json()).duplicate === true, "subscription.paid for the first payment isn't counted twice");
// A repeat purchase with no metadata gets linked through the customer id, then refunded
await creem({ ...pay, id: 'evt_3', object: { ...pay.object, subscription: null, metadata: {}, order: { ...pay.object.order, id: 'ord_smoke_2' } } });
await creem({ id: 'evt_4', eventType: 'refund.created', created_at: Date.now(), object: { id: 'ref_1', refund_amount: 4900, refund_currency: 'USD', order: { id: 'ord_smoke_2' }, customer } });
assert((await creem(pay, false, `/api/v1/creem/webhook/${site.id}`)).status === 401, "Glance's webhook path is served and verified");

const o = (await call(`/api/sites/${site.id}/overview?period=today`)).body;
assert(o.current.visitors === 2, `2 visitors (got ${o.current.visitors})`);
assert(o.current.pageviews === 3, `3 pageviews (got ${o.current.pageviews})`);
assert(o.current.revenue === 4900, `net revenue 49.00 after refund (got ${o.current.revenue})`);
assert(o.current.customers === 1, 'one customer (renewal not double counted)');
assert(Math.abs(o.current.bounceRate - 0.5) < 1e-9, 'bounce rate 50%');
assert(o.current.avgDuration === 21000, `avg session time 21s (got ${o.current.avgDuration})`);
assert(o.online === 2, 'two online');

const src = (await call(`/api/sites/${site.id}/breakdown?period=today&dim=source`)).body;
const x = src.find((s) => s.label === 'X');
assert(x && x.revenue === 4900 && x.customers === 1, 'revenue credited to X');
assert(src.some((s) => s.label === 'Google' && s.revenue === 0), 'Google visit, no revenue');
const camp = (await call(`/api/sites/${site.id}/breakdown?period=today&dim=campaign`)).body;
assert(camp.some((c) => c.label === 'launch-tweet' && c.revenue === 4900), 'campaign "launch-tweet" made the money');
const pages = (await call(`/api/sites/${site.id}/breakdown?period=today&dim=page`)).body;
assert(pages.some((p) => p.label === '/pricing'), 'trailing slash normalised (/pricing)');
const goals = (await call(`/api/sites/${site.id}/breakdown?period=today&dim=goal`)).body;
assert(goals[0]?.label === 'checkout_click' && goals[0].revenue === 4900, 'goal with revenue');
const host = (await call(`/api/sites/${site.id}/breakdown?period=today&dim=hostname`)).body;
assert(host.length === 1 && host[0].label === 'smoke-test.com', 'session hostname is the entry host');

const filtered = (await call(`/api/sites/${site.id}/overview?period=today&filters=${encodeURIComponent(JSON.stringify({ source: 'Google' }))}`)).body;
assert(filtered.current.visitors === 1 && filtered.current.revenue === 0, 'filter by referrer');
const byPage = (await call(`/api/sites/${site.id}/overview?period=today&filters=${encodeURIComponent(JSON.stringify({ page: '/pricing' }))}`)).body;
assert(byPage.current.visitors === 1, 'filter by visited page');

const cust = (await call(`/api/sites/${site.id}/customers?period=today`)).body;
assert(cust.length === 2 && cust.some((c) => c.renewal === 1), 'journey lists payment + renewal');
const prof = (await call(`/api/sites/${site.id}/visitors/${vid}`)).body;
assert(prof.visitor.email === 'jane@acme.com' && prof.events.length === 4 && prof.payments.length === 3, 'visitor profile');

const f = (await call(`/api/sites/${site.id}/funnels`, { method: 'POST', body: JSON.stringify({ name: 'Buy', steps: [{ type: 'page', value: '/' }, { type: 'page', value: '/pric*' }, { type: 'goal', value: 'checkout_click' }] }) })).body;
const fs = (await call(`/api/sites/${site.id}/funnels/${f.id}/stats?period=today`)).body;
assert(fs.map((s) => s.visitors).join(',') === '1,1,1', `funnel 1,1,1 (got ${fs.map((s) => s.visitors)})`);
const fe = await call(`/api/sites/${site.id}/funnels/${f.id}`, { method: 'PUT', body: JSON.stringify({ name: 'Buy (edited)', steps: [{ type: 'page', value: '/' }, { type: 'goal', value: 'checkout_click' }] }) });
assert(fe.status === 200 && fe.body.steps.length === 2, 'funnel edited');
assert((await call(`/api/sites/${site.id}/funnels/nope`, { method: 'PUT', body: JSON.stringify({ name: 'x', steps: fe.body.steps }) })).status === 404, 'editing a missing funnel is a 404');
assert((await call(`/api/sites/${site.id}/funnels/${f.id}`, { method: 'PUT', body: JSON.stringify({ name: 'x', steps: [] }) })).status === 400, 'funnel edit validated');

const liveNow = (await call(`/api/sites/${site.id}/live`)).body;
assert(liveNow.length >= 1 && liveNow.every((v) => v.visitor_id), `live visitors listed (got ${liveNow.length})`);
const st = (await call(`/api/sites/${site.id}/status`)).body;
assert(st.lastEventAt > 0 && st.goals30d >= 1, 'install status sees events and goals');
const cmp = (await call(`/api/sites/${site.id}/overview?period=7d`)).body;
assert(cmp.series.every((b) => 'prevVisitors' in b && 'prevBucket' in b), 'overview carries the previous period for comparison');
const list = (await call('/api/sites')).body;
const mine = list.find((x) => x.id === site.id);
assert(mine.spark.length === 14 && mine.spark[13] >= 1 && typeof mine.revenue30d === 'number', 'site list has a sparkline and revenue');

const apiPay = await fetch(BASE + '/api/v1/payments', { method: 'POST', headers: { authorization: `Bearer ${site.api_key}`, 'content-type': 'application/json' }, body: JSON.stringify({ transaction_id: 't1', amount: 10.5, visitor_id: vid }) });
assert((await apiPay.json()).attributed === true, 'generic payments API attributes');

for (const p of ['today', 'yesterday', '24h', '48h', '7d', '30d', '90d', '12m', 'all']) {
  const res = await call(`/api/sites/${site.id}/overview?period=${p}`);
  assert(res.status === 200 && res.body.series.length > 0, `period ${p} (${res.body.series.length} buckets, ${res.body.range.granularity})`);
}
for (const g of ['hour', 'day', 'week', 'month']) {
  const res = await call(`/api/sites/${site.id}/overview?period=30d&granularity=${g}`);
  assert(res.status === 200, `granularity ${g} -> ${res.body.range.granularity}`);
}

// Sites still running the Glance snippet
const js = await fetch(BASE + '/glance.js');
assert(js.ok && (await js.text()).includes('data-site'), 'glance.js is served');
const glance = (body) =>
  fetch(BASE + '/api/v1/collect', { method: 'POST', headers: { 'content-type': 'text/plain', 'user-agent': ua }, body: JSON.stringify({ s: site.id, u: 'https://smoke-test.com/docs', r: 'https://news.ycombinator.com/', w: 1440, tz: 'Europe/London', v: 'glancevisitor0001', t: 'Docs', ...body }) });
assert((await glance({ n: 'pageview' })).status === 202, 'Glance pageview accepted');
assert((await glance({ n: '$ping' })).status === 202, 'Glance ping accepted');
assert((await glance({ n: 'download', x: { plan: 'pro' } })).status === 202, 'Glance custom event accepted');
assert((await glance({ s: 'site_nope', n: 'pageview' })).status === 202, 'unknown Glance site still answers 202');
const g = (await call(`/api/sites/${site.id}/overview?period=today`)).body;
assert(g.current.visitors === 3, `Glance visitor counted (got ${g.current.visitors})`);
const gs = (await call(`/api/sites/${site.id}/breakdown?period=today&dim=source`)).body;
assert(gs.some((r) => r.label === 'Hacker News'), 'Glance referrer classified');
const gg = (await call(`/api/sites/${site.id}/breakdown?period=today&dim=goal`)).body;
assert(gg.some((r) => r.label === 'download'), 'Glance custom event is a goal');
const gp = (await call(`/api/sites/${site.id}/visitors/glancevisitor0001`)).body;
assert(gp.events.length === 2, `Glance visit has its pageview and event in one session (got ${gp.events.length})`);

await call(`/api/sites/${site.id}`, { method: 'DELETE' });
assert((await call(`/api/sites/${site.id}`)).status === 404, 'site deleted');
console.log('\nAll smoke tests passed');
