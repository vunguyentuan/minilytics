import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { classify } from '../src/shared/sources';
import { belongsTo, normalizePath } from '../src/worker/collect';
import { glanceType } from '../src/worker/glance';
import { verifyCreemSignature } from '../src/worker/lib/crypto';
import { parseCreemEvent } from '../src/worker/payments';
import { bucketLabels, resolveRange, startOfDay, tzOffset } from '../src/worker/lib/time';
import { isBot, parseUA } from '../src/worker/lib/ua';
import { cleanFunnel } from '../src/worker/stats';
import { buildTimeline, type TimelineItem } from '../src/dashboard/lib/timeline';

describe('classify', () => {
  it('maps t.co to X / social', () => {
    expect(classify({ referrerDomain: 't.co' })).toMatchObject({ source: 'X', channel: 'Organic Social' });
  });
  it('maps Google to organic search', () => {
    expect(classify({ referrerDomain: 'google.co.in' })).toMatchObject({ source: 'Google', channel: 'Organic Search' });
  });
  it('recognises AI assistants, including utm_source=chatgpt.com', () => {
    expect(classify({ referrerDomain: null, utmSource: 'chatgpt.com' })).toMatchObject({ source: 'ChatGPT', channel: 'AI' });
  });
  it('lets ref/utm tags win over the referrer', () => {
    expect(classify({ referrerDomain: 'google.com', ref: 'producthunt' })).toMatchObject({ source: 'Product Hunt' });
    expect(classify({ referrerDomain: null, ref: 'my-newsletter-42' })).toMatchObject({ source: 'my-newsletter-42', channel: 'Referral' });
  });
  it('detects paid and email by medium', () => {
    expect(classify({ referrerDomain: 'google.com', utmMedium: 'cpc' }).channel).toBe('Paid');
    expect(classify({ referrerDomain: null, utmSource: 'buttondown', utmMedium: 'email' }).channel).toBe('Email');
  });
  it('falls back to Direct', () => {
    expect(classify({ referrerDomain: null })).toMatchObject({ source: 'Direct/None', channel: 'Direct' });
  });
  it('does not confuse mail.google.com with Google search', () => {
    expect(classify({ referrerDomain: 'mail.google.com' })).toMatchObject({ source: 'Gmail', channel: 'Email' });
  });
});

describe('user agents', () => {
  it('parses common browsers', () => {
    expect(parseUA('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1')).toEqual({ browser: 'Mobile Safari', os: 'iOS', device: 'Mobile' });
    expect(parseUA('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Safari/537.36 Edg/129.0')).toEqual({ browser: 'Edge', os: 'Windows', device: 'Desktop' });
    expect(parseUA('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Mobile Safari/537.36').browser).toBe('Chrome');
  });
  it('flags bots', () => {
    expect(isBot('Mozilla/5.0 (compatible; Googlebot/2.1)')).toBe(true);
    expect(isBot('Mozilla/5.0 HeadlessChrome/120')).toBe(true);
    expect(isBot('')).toBe(true);
    expect(isBot('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/129 Safari/537.36')).toBe(false);
  });
});

describe('domains and paths', () => {
  it('accepts subdomains only', () => {
    expect(belongsTo('app.shipkit.dev', 'shipkit.dev')).toBe(true);
    expect(belongsTo('www.shipkit.dev', 'shipkit.dev')).toBe(true);
    expect(belongsTo('evilshipkit.dev', 'shipkit.dev')).toBe(false);
  });
  it('normalises paths', () => {
    expect(normalizePath('/pricing/')).toBe('/pricing');
    expect(normalizePath('/')).toBe('/');
    expect(normalizePath('/caf%C3%A9')).toBe('/café');
  });
});

describe('time ranges', () => {
  const now = Date.UTC(2026, 9, 23, 12, 0); // 23 Oct 2026 12:00 UTC
  it('computes timezone offsets', () => {
    expect(tzOffset('Asia/Kolkata', now)).toBe(330 * 60_000);
    expect(tzOffset('UTC', now)).toBe(0);
  });
  it('starts "today" at local midnight', () => {
    const r = resolveRange({ period: 'today' }, 'Asia/Kolkata', 0, now);
    expect(r.from).toBe(Date.UTC(2026, 9, 22, 18, 30));
    expect(r.granularity).toBe('hour');
  });
  it('last 30 days covers 30 local days', () => {
    const r = resolveRange({ period: '30d' }, 'UTC', 0, now);
    expect(r.from).toBe(startOfDay(now, 'UTC') - 29 * 86_400_000);
    expect(bucketLabels(r, 0)).toHaveLength(30);
  });
  it('custom ranges include the whole last day', () => {
    const r = resolveRange({ period: 'custom', from: '2026-10-01', to: '2026-10-07' }, 'UTC', 0, now);
    expect(r.to - r.from).toBe(7 * 86_400_000);
  });
  it('weekly buckets start on Monday', () => {
    const r = resolveRange({ period: '30d', granularity: 'week' }, 'UTC', 0, now);
    for (const l of bucketLabels(r, 0)) expect(new Date(l + 'T00:00:00Z').getUTCDay()).toBe(1);
  });
});

describe('Creem webhook signature', () => {
  const secret = 'whsec_creem_test_secret';
  const body = '{"eventType":"checkout.completed"}';
  const hex = createHmac('sha256', secret).update(body).digest('hex');
  it('accepts the hex HMAC Creem sends', async () => {
    expect(await verifyCreemSignature(secret, hex, body)).toBe(true);
    expect(await verifyCreemSignature(secret, `sha256=${hex}`, body)).toBe(true);
    expect(await verifyCreemSignature(secret, createHmac('sha256', secret).update(body).digest('base64'), body)).toBe(true);
  });
  it('rejects tampering, wrong secrets and missing headers', async () => {
    expect(await verifyCreemSignature(secret, hex, body + ' ')).toBe(false);
    expect(await verifyCreemSignature('other', hex, body)).toBe(false);
    expect(await verifyCreemSignature(secret, null, body)).toBe(false);
    expect(await verifyCreemSignature('', hex, body)).toBe(false);
  });
});

describe('Creem events', () => {
  const customer = { id: 'cust_1', object: 'customer', email: 'Jane@Acme.com', name: 'Jane', country: 'NL' };
  const product = { id: 'prod_1', name: 'Pro', price: 1000, currency: 'EUR' };

  it('reads a checkout: order amount net of tax, metadata, subscription', () => {
    const e = parseCreemEvent({
      eventType: 'checkout.completed',
      created_at: 1728734325927,
      object: {
        id: 'ch_1',
        object: 'checkout',
        order: { id: 'ord_1', amount: 1210, tax_amount: 210, currency: 'EUR', status: 'paid', created_at: '2024-10-12T11:58:33.097Z' },
        product,
        customer,
        subscription: { id: 'sub_1', object: 'subscription' },
        metadata: { ml_visitor_id: 'vid-12345678', ml_session_id: 'sid-12345678' },
      },
    });
    expect(e).toEqual({
      kind: 'payment',
      id: 'ord_1',
      ts: Date.parse('2024-10-12T11:58:33.097Z'),
      amount: 1000,
      currency: 'EUR',
      subscriptionId: 'sub_1',
      visitorId: 'vid-12345678',
      sessionId: 'sid-12345678',
      customerId: 'cust_1',
      email: 'jane@acme.com',
      name: 'Jane',
    });
  });

  it('keys a checkout on its transaction when the order names one', () => {
    const e = parseCreemEvent({ eventType: 'checkout.completed', object: { order: { id: 'ord_1', transaction: 'tran_1', amount: 500, currency: 'USD' } } });
    expect(e).toMatchObject({ kind: 'payment', id: 'tran_1', amount: 500 });
  });

  it('counts what was paid after a discount, not the list price', () => {
    const order = { id: 'ord_3', transaction: 'tran_3', amount: 14900, sub_total: 14900, discount_amount: 7450, amount_paid: 7450, tax_amount: 0, currency: 'USD' };
    expect(parseCreemEvent({ eventType: 'checkout.completed', object: { order } })).toMatchObject({ amount: 7450 });
    const taxed = { ...order, discount_amount: 0, amount_paid: 15831, tax_amount: 931 };
    expect(parseCreemEvent({ eventType: 'checkout.completed', object: { order: taxed } })).toMatchObject({ amount: 14900 });
  });

  it("understands Glance's glance_vid metadata", () => {
    const e = parseCreemEvent({ eventType: 'checkout.completed', object: { order: { id: 'ord_2', amount: 500 }, metadata: { glance_vid: 'abcdef0123456789' } } });
    expect(e).toMatchObject({ visitorId: 'abcdef0123456789' });
  });

  it('reads a renewal from subscription.paid, priced from the product when no transaction is attached', () => {
    const e = parseCreemEvent({
      eventType: 'subscription.paid',
      created_at: 1731412800000,
      object: {
        id: 'sub_1',
        object: 'subscription',
        product,
        customer,
        last_transaction_id: 'tran_9',
        last_transaction_date: '2024-11-12T12:00:00.000Z',
        metadata: { ml_visitor_id: 'vid-12345678' },
      },
    });
    expect(e).toMatchObject({ kind: 'payment', id: 'tran_9', amount: 1000, currency: 'EUR', subscriptionId: 'sub_1', ts: Date.parse('2024-11-12T12:00:00.000Z') });
  });

  it('reads refunds and disputes with the payments they reverse', () => {
    expect(
      parseCreemEvent({
        eventType: 'refund.created',
        object: { id: 'ref_1', refund_amount: 1000, refund_currency: 'EUR', transaction: { id: 'tran_1' }, order: { id: 'ord_1' }, created_at: 1738000000000 },
      }),
    ).toEqual({ kind: 'refund', id: 'ref_1', ts: 1738000000000, amount: 1000, currency: 'EUR', refersTo: ['tran_1', 'ord_1'] });
    expect(parseCreemEvent({ eventType: 'dispute.created', object: { id: 'dis_1', amount: 500, transaction: 'tran_2' } })).toMatchObject({
      kind: 'refund',
      amount: 500,
      refersTo: ['tran_2'],
    });
  });

  it('ignores events that move no money', () => {
    expect(parseCreemEvent({ eventType: 'subscription.active', object: { id: 'sub_1' } })).toBeNull();
    expect(parseCreemEvent({ eventType: 'checkout.completed', object: {} })).toBeNull();
  });
});

describe('Glance snippet compatibility', () => {
  it('maps Glance messages to event types', () => {
    expect(glanceType('pageview')).toBe('pageview');
    expect(glanceType('')).toBe('pageview');
    expect(glanceType('$ping')).toBe('ping');
    expect(glanceType('$identify')).toBe('identify');
    expect(glanceType('Outbound link')).toBe('outbound');
    expect(glanceType('signup')).toBe('goal');
    expect(glanceType('$reserved')).toBeNull();
  });
});

describe('visitor timeline', () => {
  const sessions = [
    { id: 's2', started_at: 2_000, last_seen_at: 2_500 },
    { id: 's1', started_at: 1_000, last_seen_at: 1_500 },
  ];
  // As the API sends them: newest first.
  const events = [
    { id: 5, session_id: 's2', ts: 2_100, type: 'goal', name: 'checkout', path: '/pricing' },
    { id: 4, session_id: 's2', ts: 2_100, type: 'pageview', name: null, path: '/pricing' },
    { id: 3, session_id: 's2', ts: 2_000, type: 'pageview', name: null, path: '/' },
    { id: 2, session_id: 's1', ts: 1_200, type: 'pageview', name: null, path: '/blog' },
    { id: 1, session_id: 's1', ts: 1_000, type: 'pageview', name: null, path: '/' },
  ];
  const label = (i: TimelineItem) => (i.kind === 'payment' ? `pay:${i.payment.id}` : `${i.event.type}:${i.event.name ?? i.event.path}`);

  it('reads oldest visit first, with steps in the order they happened', () => {
    const t = buildTimeline(sessions, events, []);
    expect(t.map((v) => v.session?.id)).toEqual(['s1', 's2']);
    expect(t[1].items.map(label)).toEqual(['pageview:/', 'pageview:/pricing', 'goal:checkout']);
  });

  it('places a payment at its time, inside one visit only', () => {
    // Paid at 2,050: between the first and second pageview of visit 2, and no session id on the payment.
    const t = buildTimeline(sessions, events, [{ id: 'p1', ts: 2_050, amount: 900, kind: 'payment' }]);
    expect(t[0].items.map(label)).not.toContain('pay:p1');
    expect(t[1].items.map(label)).toEqual(['pageview:/', 'pay:p1', 'pageview:/pricing', 'goal:checkout']);
  });

  it('trusts the session a payment names, and keeps payments made later in that visit', () => {
    const t = buildTimeline(sessions, events, [{ id: 'p2', ts: 9_000, amount: 900, kind: 'payment', session_id: 's1' }]);
    expect(t[0].items.map(label).at(-1)).toBe('pay:p2');
  });

  it('keeps payments from before any visit, and can flip to newest first', () => {
    const t = buildTimeline(sessions, events, [{ id: 'p0', ts: 10, amount: 1, kind: 'payment' }], 'desc');
    expect(t.map((v) => v.session?.id ?? null)).toEqual(['s2', 's1', null]);
    expect(t[0].items.map(label)).toEqual(['goal:checkout', 'pageview:/pricing', 'pageview:/']);
  });
});

describe('funnels', () => {
  it('needs a name and two valid steps', () => {
    expect(cleanFunnel({ name: 'x', steps: [{ type: 'page', value: '/' }] })).toBeNull();
    expect(cleanFunnel({ name: ' ', steps: [{ type: 'page', value: '/' }, { type: 'goal', value: 'buy' }] })).toBeNull();
    expect(cleanFunnel({ name: 'Signup', steps: [{ type: 'page', value: ' / ' }, { type: 'bogus', value: 'x' }, { type: 'goal', value: 'buy' }] })).toEqual({
      name: 'Signup',
      steps: [
        { type: 'page', value: '/' },
        { type: 'goal', value: 'buy' },
      ],
    });
  });
});
