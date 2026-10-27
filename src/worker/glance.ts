import type { Context } from 'hono';
import { belongsTo, geoOf, ingest, type Payload } from './collect';
import { getSite, type AppEnv } from './env';
import { randomId } from './lib/crypto';
import { TZ_COUNTRY } from './lib/tz';
import { isBot } from './lib/ua';

/**
 * Compatibility with the Glance snippet (public/glance.js), so sites that embed
 * <script src=".../glance.js" data-site="site_..."> keep reporting without a code change.
 *
 * Glance keeps only a visitor cookie, so visits are cut here after 30 minutes of inactivity, and its
 * 30-second heartbeat ("$ping") is turned into engaged time.
 */

const SESSION_MS = 30 * 60_000;
// Glance sends a heartbeat every 30 seconds while someone is active; a longer gap was idle time.
const MAX_GAP_MS = 60_000;

interface GlanceBody {
  s?: unknown; // site id
  n?: unknown; // "pageview", "$ping", "$identify" or a custom event name
  u?: unknown; // page URL
  r?: unknown; // referrer
  w?: unknown; // screen width
  tz?: unknown; // browser time zone
  x?: unknown; // event properties / identify traits
  v?: unknown; // visitor cookie, absent with data-cookieless
}

const text = (v: unknown, n = 255): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null);

async function sha256Hex(s: string): Promise<string> {
  const sum = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(sum), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Map Glance's message onto a Minilytics event type, or null to drop it. */
export function glanceType(name: string): Payload['t'] | null {
  if (name === '' || name === 'pageview') return 'pageview';
  if (name === '$ping') return 'ping';
  if (name === '$identify') return 'identify';
  if (name === 'Outbound link') return 'outbound';
  if (name.startsWith('$')) return null;
  return 'goal';
}

export async function handleGlanceCollect(c: Context<AppEnv>) {
  // Glance always answers 202, so the endpoint can't be used to probe which site ids exist.
  c.header('Cache-Control', 'no-store');
  const accepted = () => c.body(null, 202);

  const raw = await c.req.text();
  if (raw.length > 4096) return accepted();
  let body: GlanceBody;
  try {
    body = JSON.parse(raw);
  } catch {
    return accepted();
  }
  if (!body || typeof body !== 'object') return accepted();

  const ua = c.req.header('user-agent') ?? '';
  if (isBot(ua)) return accepted();
  const site = await getSite(c.env.DB, text(body.s, 64) ?? '');
  if (!site) return accepted();
  let url: URL;
  try {
    url = new URL(String(body.u));
  } catch {
    return accepted();
  }
  if (!belongsTo(url.hostname, site.domain)) return accepted();

  const name = typeof body.n === 'string' ? body.n.trim() : '';
  const t = glanceType(name);
  if (!t) return accepted();
  const x = body.x && typeof body.x === 'object' && !Array.isArray(body.x) ? (body.x as Record<string, unknown>) : null;
  const now = Date.now();

  // The persistent cookie when there is one; otherwise (data-cookieless) a day-scoped hash nobody can reverse.
  let vid = typeof body.v === 'string' && /^[\w.-]{12,64}$/.test(body.v) ? body.v : null;
  if (!vid) {
    const ip = c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || c.req.header('cf-connecting-ip') || '';
    const day = new Date(now).toISOString().slice(0, 10);
    vid = 'h-' + (await sha256Hex(`${c.env.SESSION_SECRET}|${day}|${site.id}|${ip}|${ua}`)).slice(0, 30);
  }

  const last = await c.env.DB.prepare(
    'SELECT id, last_seen_at FROM sessions WHERE site_id = ? AND visitor_id = ? ORDER BY last_seen_at DESC LIMIT 1',
  )
    .bind(site.id, vid)
    .first<{ id: string; last_seen_at: number }>();
  const open = !!last && now - last.last_seen_at < SESSION_MS;
  const gap = open ? Math.max(0, Math.min(MAX_GAP_MS, now - last!.last_seen_at)) : 0;
  const sid = open ? last!.id : 'g-' + randomId(12);

  const geo = geoOf(c);
  const tz = text(body.tz, 64);
  if (!geo.country && tz && TZ_COUNTRY[tz]) geo.country = TZ_COUNTRY[tz];

  const base: Payload = { w: site.id, t, u: url.href, r: text(body.r, 2000) ?? '', vid, sid, sw: Number(body.w) || undefined };
  const send = (p: Partial<Payload>) => ingest(c.env.DB, site, { ...base, ...p }, url, ua, geo, now);

  if (t === 'ping') {
    // A heartbeat never opens a visit.
    if (open && gap > 0) await send({ d: gap });
    return accepted();
  }
  if (t === 'identify') {
    const p = { user_id: text(x?.id, 128), email: text(x?.email, 200), name: text(x?.name, 128) };
    if (p.user_id || p.email || p.name) await send({ p });
    return accepted();
  }
  // Time since the last hit was spent on the previous page.
  if (gap > 0) await send({ t: 'ping', d: gap });
  if (t === 'outbound') {
    const target = text(x?.url, 500);
    if (target) await send({ n: target });
  } else if (t === 'goal') {
    await send({ n: name.slice(0, 64), p: x ?? undefined });
  } else {
    await send({});
  }
  return accepted();
}
