# Minilytics

Revenue-first web analytics for your own websites, inspired by DataFast. It shows where visitors came from (which
tweet, article, Google page or AI assistant), what they did, and **which source made you money**. It runs on
Cloudflare's free plan.

![Dashboard](docs/dashboard.png)

## What it tracks

- **Visitors, revenue, conversion rate, revenue per visitor, bounce rate, session time**, each with a % change against the previous period
- A chart of visitors (line) and revenue (bars), hourly, daily, weekly or monthly, with the previous period as a dashed line. Click a day, week or month to zoom in
- Date ranges: today, yesterday, last 24h, last 2 days, 7/30/90 days, 12 months, all time and custom, with ‹ › to step back and forward
- **Where visitors come from**: channel, referrer (X, Google, ChatGPT, Reddit…), campaign (`utm_campaign`), keyword (`utm_term`), `?ref=` tags, UTM source, medium and content
- **Where they are and what they use**: country, region, city, browser, OS, device
- **What they did**: pages, entry and exit pages, exit links (outbound clicks), button clicks and custom goals, funnels (create, edit, delete)
- **Who paid**: every customer with their source, amount and time to convert, and a full visitor journey in order (visit → pages → clicks → payment)
- **Who is online now**, with the page each visitor is on, updating every 15 seconds
- Click any row, or use **Filter**, to filter the whole dashboard (for example "only visitors from the launch tweet"). The back button undoes a filter or zoom
- Export any breakdown, the customer list or the visitor list as CSV
- Multiple websites, one login, each with a 14-day sparkline on the websites page

## Using the dashboard

- Works on phones: menus and dialogs open as bottom sheets, and you can add it to your home screen as an app
- Light, dark or automatic theme (menu at the top right)
- Updates itself every minute while you look at a period that includes today
- Settings shows a setup checklist that notices the first visit, goals and Creem payments as they arrive
- Keyboard shortcuts (press <kbd>?</kbd>): <kbd>T</kbd> today, <kbd>Y</kbd> yesterday, <kbd>W</kbd> 7 days, <kbd>M</kbd> 30 days,
  <kbd>←</kbd> <kbd>→</kbd> previous / next period, <kbd>F</kbd> filter, <kbd>X</kbd> clear filters, <kbd>O</kbd> who is online,
  <kbd>R</kbd> refresh, <kbd>S</kbd> settings

<p>
  <img src="docs/visitor.png" alt="A visitor's journey, from the tweet to the payment" width="68%" />
  <img src="docs/mobile.png" alt="The dashboard on a phone" width="28%" />
</p>

## Deploy for free (about 10 minutes)

Every person deploys **their own copy** on their own free Cloudflare account. Your data stays on your account, and you
get your own dashboard with its own password.

You need a free [Cloudflare account](https://dash.cloudflare.com/sign-up), [Node.js 20+](https://nodejs.org) and Git.
Run these commands in a terminal on your computer. You only do this once; afterwards the app runs on Cloudflare.

**1. Download the code and log in to Cloudflare**

```bash
git clone https://github.com/surendrapandar/minilytics.git
cd minilytics
npm install
npx wrangler login          # opens your browser; click "Allow"
```

**2. Create the database**

```bash
npx wrangler d1 create minilytics
```

If Wrangler asks *"Would you like Wrangler to add it on your behalf?"*, answer **No**. Answer **No** to the optional
"Cloudflare skills" questions too. Then copy the printed `database_id` and paste it into `wrangler.jsonc`, replacing
`00000000-0000-0000-0000-000000000000`. There must be exactly **one** entry under `d1_databases`, with `"binding": "DB"`.

**3. Set your password and a signing secret**

```bash
npx wrangler secret put ADMIN_PASSWORD     # the password you'll log in with (use a strong one)
npx wrangler secret put SESSION_SECRET     # any long random text, e.g. the output of: openssl rand -hex 32
```

Typing is hidden; that's normal. If asked *"There doesn't seem to be a Worker called minilytics… create it?"*, answer **Yes**.

**4. Deploy**

```bash
npm run deploy
```

This builds the dashboard, creates the database tables and deploys. It prints your link, e.g.
`https://minilytics.<you>.workers.dev`. Open it, log in, add a website and copy its script tag. Each site's Settings
page also has a **Copy AI prompt** button that lets Claude Code / Cursor do the install in your codebase for you.

If you see `fetch failed`, it's a network hiccup (VPN, proxy, Wi-Fi). Run `npm run deploy` again.

You can attach a custom domain such as `analytics.yourdomain.com` in Cloudflare → Workers & Pages → minilytics →
Settings → Domains & Routes.

**Updating later**

```bash
git stash          # keeps your database_id edit in wrangler.jsonc safe
git pull
git stash pop
npm run deploy
```

### What the free plan covers

| Cloudflare free limit | What it means here |
| --- | --- |
| 100,000 Worker requests/day | About 100k tracked events per day across all sites. The script and dashboard files are static and don't count. |
| 100,000 D1 rows written/day | About 10k pageviews per day |
| 5M D1 rows read/day | A dashboard load reads roughly 10 times the sessions in the range, so with 10k visitors/month that's hundreds of loads a day |
| 5 GB D1 storage | Years of data at side-project traffic |

At 5–10k visitors a month you'll use a few percent of this. If you outgrow it, Cloudflare's Workers Paid plan is $5/month.

## Install on a website

```html
<script defer data-website-id="SITE_ID" src="https://YOUR-MINILYTICS-HOST/js/script.js"></script>
```

- **Button clicks / goals:** `<button data-ml-goal="signup_click">`, or `window.minilytics('goal', 'signup', { plan: 'pro' })`
- **Identify logged-in users:** `window.minilytics('identify', { user_id, email, name })`
- **Ignore your own visits:** open `https://yoursite.com/?ml_ignore=true` once per browser
- **Single-page apps** (Next.js, React Router…) are handled automatically
- **Subdomains:** `app.yoursite.com` and `yoursite.com` share the same visitor, because the cookie is set on the root domain

### Tracking a specific tweet / article

X, Medium, LinkedIn and others hide which exact post sent someone; the referrer only says `t.co` or `medium.com`.
To see the exact post, tag each link. Settings has a link builder for this:

```
https://yoursite.com/?utm_source=x&utm_medium=social&utm_campaign=launch-tweet
https://yoursite.com/?ref=launch-tweet            (short version)
```

For SEO, Google never shares the search keyword, but **Entry page** with the **Google** referrer tells you which
article people found you through.

## Revenue attribution with Creem

1. In Creem → Developers → Webhooks, add `https://YOUR-HOST/api/webhooks/creem/SITE_ID`. Minilytics uses
   `checkout.completed`, `subscription.paid`, `refund.created` and `dispute.created`; other events are acknowledged
   and ignored. Paste the webhook's signing secret into the site settings.
2. Pass the visitor cookies as metadata when creating a checkout:

```ts
const jar = await cookies(); // next/headers
await fetch('https://api.creem.io/v1/checkouts', {
  method: 'POST',
  headers: { 'x-api-key': process.env.CREEM_API_KEY!, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    product_id: 'prod_xxx',
    metadata: { ml_visitor_id: jar.get('ml_vid')?.value ?? '', ml_session_id: jar.get('ml_sid')?.value ?? '' },
  }),
});
```

Static Creem payment links can't carry metadata; payments through them are attributed by matching the customer's
email to visitors you `identify()`.

Amounts are recorded after discounts and before tax. A subscription's first payment is announced by both
`checkout.completed` and `subscription.paid`; it's counted once, and later `subscription.paid` events are renewals.
When a renewal event carries no transaction amount, the product's price is used.

**How credit is given:** a payment goes to the paying visitor's last visit that came from a real source (last non-direct
touch). So "clicked a tweet, came back directly 17 days later and paid" is credited to the tweet. If metadata is
missing, the customer's email is matched to visitors you identified, and renewals are linked to the customer's first payment.
Refunds are subtracted from revenue.

Other providers can use the generic API (the key is in site settings):

```bash
curl -X POST https://YOUR-HOST/api/v1/payments -H "Authorization: Bearer ml_..." -H "Content-Type: application/json" \
  -d '{"transaction_id":"txn_1","amount":29.99,"currency":"USD","visitor_id":"<ml_vid cookie>","email":"jane@acme.com"}'
```

## Glance compatibility

Sites that still embed the [Glance](https://github.com/chrisgreg/glance) snippet keep working against this deployment:

- `/glance.js` serves the Glance snippet and `POST /api/v1/collect` accepts its events. Create the site with the same id
  as the snippet's `data-site` (sites created in the dashboard get new ids). Visits are cut after 30 minutes of
  inactivity, the 30-second heartbeat counts as engaged time, `glance()` events become goals, `glance.identify()`
  names the visitor, and outbound clicks show under Exit links.
- Creem webhooks registered at Glance's `/api/v1/creem/webhook/SITE_ID` are served too, and `glance_vid` in checkout
  metadata attributes the payment like `ml_visitor_id`.

Data stored by Glance isn't imported.

## Accuracy notes

No analytics tool is 100% accurate. These are the main gaps and how this project handles them:

- **Ad blockers** block some analytics domains. Proxy the script through your own domain (Settings shows a Next.js
  rewrite). Payments are always recorded by the webhook, even when the visitor's browser blocked tracking.
- **Safari** keeps cookies set by JavaScript for at most 7 days. A Safari visitor who returns after more than a week counts as new. The
  email fallback above recovers most of these payments.
- **Bots** are filtered by user agent and the `navigator.webdriver` flag.
- Revenue is recorded in the currency Creem charged; it isn't converted to the site's currency.

## Local development

```bash
cp .dev.vars.example .dev.vars        # password: change-me
npm run db:migrate:local
npm run build && npm run dev:api      # http://localhost:8787
npm run dev:web                       # optional: hot-reloading dashboard on http://localhost:5173
                                      # (or `npm run dev` for both at once)

npm run seed                          # optional: 30 days of demo data ("ShipKit" site)
npm test                              # unit tests
npm run smoke                         # end-to-end test against the running dev server
```

## How it's built

- `public/js/script.js`: the tracker, 7 KB (about 3 KB gzipped). It handles cookies, pageviews, engaged time, goals, and outbound links
- `src/worker`: a Hono app on Cloudflare Workers that handles event ingestion, the Creem webhook, the payments and goals API, and stats queries on D1 (SQLite)
- `src/dashboard`: the React dashboard (Vite, Tailwind, Recharts), served as static files by the same Worker
- `migrations/`: the database schema

## Contributing

Issues and pull requests are welcome. Before opening a PR, run `npm run typecheck && npm test`.

## License

[MIT](LICENSE): free to use, modify and self-host, including commercially.
