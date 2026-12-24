# filazo

## Free and Pro features

Library organization, reviews, manual imports/sync and text journal entries are available on Free, with no entry-count paywall. Pro unlocks the entire calendar (including date writes), automatic daily platform sync, web search in chat, a private journal retrospective at `/account/retrospective`, and larger media/AI allowances. `/account/billing` displays the current comparison.

Defaults are 100 MiB / 1024 MiB of saved journal media, 5,000 / 20,000 chat tokens per rolling 24 hours and 1 / 10 transcription calls per rolling 24 hours (Free / Pro). Configure `FREE_JOURNAL_STORAGE_MIB`, `PRO_JOURNAL_STORAGE_MIB`, `FREE_CHAT_DAILY_TOKENS`, `PRO_CHAT_DAILY_TOKENS`, `FREE_VOICE_DAILY_CALLS` and `PRO_VOICE_DAILY_CALLS` in the deployment environment. AI administrator limits still apply, including disabled features and spend ceilings. Storage counts saved images and audio across all diary entries; deleting saved media frees space. It does not reset monthly. Concurrent saves serialize per user before checking capacity and writing attachments. Upload tokens are also capped by remaining capacity and existing abuse limits.

Access uses the same manual grant or paid-through subscription policy as billing, with test/live isolation. Canceling at period end retains Pro until the paid period ends. After expiry, notes and existing media remain readable/editable, even above the Free storage limit; text-only entries still work. New media requires available space. Scheduled Steam work rechecks access before each batch and suspends after expiry; manual sync remains available. Automatic sync requires the existing `PLATFORM_SYNC_ENABLED`, provider configuration and workers, respects platform failures, slows after 14 days of inactivity and pauses after 60 days. Calendar integrations with external agendas and reminders are not included in this release.

Verify plan boundaries and concurrent storage using `node scripts/qa/run-steam-sync-check.mjs scripts/qa/pro-features-check.ts`; this creates and removes an isolated PostgreSQL schema and stubs provider calls. Normal `npm test`, `npm run typecheck` and `npm run lint` also apply.

A calm, personal game library. Filazo gathers games from multiple sources into one canonical catalog, so a title imported from Steam, PlayStation, Xbox, or CSV resolves to the same game instead of producing duplicates.

## Stack

- Next.js 16 (App Router) and React 19
- TypeScript, Tailwind CSS 4, and Prisma 6
- PostgreSQL
- Signed cookie sessions

## What it does

- Maintains a personal catalog of owned, wishlist, backlog, and currently played games.
- Syncs Steam libraries, PlayStation purchases/trophies, and Xbox achievement/recent-title history.
- Imports generic, PlayStation, and Xbox CSV exports; photo import is available when AI is configured.
- Enriches titles with optional IGDB, HowLongToBeat, and Steam-provided Metacritic metadata.
- Offers game pages, journals, reviews, completion tracking, play-next suggestions, and an optional AI assistant.
- Classifies games as campaign, ongoing, hybrid, or unknown; the profile structure filter is opt-in and starts inactive.
- Supports English and Brazilian Portuguese.
- Exposes a read-only library API for the admin's own sites, authenticated with admin-created API keys.

Game structure uses main-story estimates and story-completion trophies as campaign evidence; solo or cooperative play alone does not establish a campaign. Automatic classifications are recalculated from current evidence, while manual choices retain their value and provenance. Existing titles with missing game modes become eligible for metadata enrichment on library sync and queued metadata work, respecting the seven-day retry interval. An empty modes response is considered fetched and does not trigger repeated searches. Apply the current schema with `npm run db:init` before deploying this feature.

> **Catalog rule:** `Game` is the shared canonical record. `GameProviderLink` maps a provider's IDs to it, and `UserGameEntry` stores a person's ownership, progress, and status. New integrations must use this resolution flow.

Filazo is publicly available to every authenticated account. The former beta application tables and admin views remain only as historical operational data; they no longer gate platform access or subscriptions.

Feedback from signed-in users is attached to their account; authentication failure reports may be submitted anonymously so a person can contact support before a session is established.

## Account plans

`User.plan` is the **manual grant**: `FREE` by default or `PRO` when granted by an admin. Paid access is stored separately in `BillingSubscription`. Effective Pro access is a manual grant OR an eligible, paid subscription in the current payment environment. Billing never overwrites manual grants. Pro provides the calendar, automatic sync, retrospective, storage and AI benefits. Library, reviews and text journal remain available on Free.

Admins can search accounts and grant or revoke manual Pro at `/admin/plans`. Both the page and its server action verify the signed-in admin; changing a grant does not charge the user or cancel their subscription. Stale forms cannot overwrite a concurrent grant change. The effective plan is shown on the profile Home tab. Users open `/account/billing` from the header, mobile account menu or plan link on their profile.

For future exclusive features, call `requireProAccess()` from `src/lib/pro-access.ts` inside the server action or route handler before doing any protected work. It verifies the session, reads the current account from the database, and throws `ProRequiredError` (`code: PRO_REQUIRED`) for Free accounts. Handle that error with localized upgrade messaging (and HTTP 403 in an API). `hasProAccess(user)` from `src/lib/account-plans.ts` is available for rendering; hiding UI alone is not authorization. Admin and former beta status do not automatically grant Pro.

Before running the updated app, apply `prisma/migrations/20260911120000_add_account_plan/migration.sql` and `prisma/migrations/20260911160000_add_stripe_billing/migration.sql` through your migration workflow (once each), or run `npm run db:init` for schema bootstrap, then `npm run db:generate`. The billing migration only creates billing tables and indexes. It does not change any existing user's plan. `npm run db:check` verifies compatibility.

### Stripe setup: Brazil, R$ 4.99/month

The first offer is a monthly card subscription in BRL at **499 centavos**. Price, currency, interval and quantity are validated on the server; clients cannot supply them. Checkout uses Portuguese, collects a billing address, disables adaptive currency conversion, and requires confirmation of Brazilian residence and the recurring charge before proceeding. This is a customer declaration, not IP geofencing or a restriction to Brazilian-issued cards. Pix and boleto are not enabled in this version.

1. Configure a Stripe account and set a **test** `STRIPE_SECRET_KEY` in your local `.env`. Keep `STRIPE_BILLING_ENABLED=false`. Never put secret keys in `NEXT_PUBLIC_*` variables.
2. Run `npm run billing:setup`. It creates/reuses the R$ 4.99 monthly price and a dedicated customer portal configuration. Save its returned `STRIPE_PRO_MONTHLY_PRICE_ID` and `STRIPE_PORTAL_CONFIGURATION_ID` in `.env`. The script does not enable checkout or create a subscription.
3. Run `npm run billing:listen` in a separate terminal alongside `npm run dev`. It runs the pinned official Stripe CLI through npm, forwards test notifications to port 3001, and saves `STRIPE_WEBHOOK_SECRET` directly in the ignored local `.env` without printing it. Keep the listener running during local payment tests; restart it after restarting your computer. It accepts test keys only and does not enable checkout. For a deployed endpoint, register `/api/billing/webhook` in Stripe Workbench using the API version printed by `billing:setup` (currently `2026-08-26.dahlia`).
4. Subscribe to `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `customer.subscription.paused`, `customer.subscription.resumed`, `invoice.paid`, `invoice.payment_failed`, and `invoice.payment_action_required`.
5. Set `APP_URL=http://localhost:3001`, `STRIPE_BILLING_MODE=test`, and `STRIPE_BILLING_ENABLED=true` for local test checkout. Test successful payment, declined payment, additional card authentication, renewal, cancellation, and duplicate webhook delivery. Test-mode records cannot grant live-mode access.
6. To launch, configure live credentials and the HTTPS production `APP_URL`, then run `npm run billing:setup -- --live` with the live key to create the live price/portal. Configure the live webhook and its own signing secret. Set the live IDs, `STRIPE_BILLING_MODE=live`, and enable checkout only after verifying the integration. Production requires a live key regardless of `STRIPE_BILLING_MODE`; Vercel Preview can use test mode.

Required environment variables are listed in `.env.example`. Missing configuration or disabled checkout leaves the library and manual Pro grants working. Disabling checkout does not disable webhooks, payment status checks or subscription management, so existing customers can still cancel. The portal must allow payment-method updates and cancellation **at period end**, with subscription price changes disabled; the server verifies this configuration before checkout or portal access.

Checkout sessions and customers use deterministic idempotency keys and a per-customer database lock, so concurrent clicks and retries after database failures reuse the same Stripe objects. Existing non-terminal subscriptions block another purchase. A signed-in customer can only open their own checkout and portal.

The webhook verifies Stripe's signature against the raw body, then synchronizes the latest subscription under the same database lock. A unique event record and subscription update commit together; failures return HTTP 500 for retry. Notifications received out of order read current provider state. Only paid invoice lines for the recognized subscription item extend `paidThrough`; an active subscription without a paid invoice or a successful redirect cannot activate Pro. Unknown products and mismatched customers are never granted access. `active` and `past_due` subscriptions only retain access while the paid period remains valid; canceled, unpaid, paused, incomplete and expired subscriptions do not. There is no extra grace period after a failed renewal.

On the return page, short polling waits for webhook confirmation. The authenticated **Check payment status** action reconciles provider state if a notification is delayed. `BillingCustomer` and `BillingSubscription` separate test/live data; webhook records retain only event identifiers/type/mode, not full payment payloads. Card details stay with Stripe. Refund handling is manual in Stripe for this initial release; a refund alone does not cancel a subscription, so access decisions accompanying a refund must also update/cancel the subscription. No automatic refund workflow is implemented.

References: [Stripe subscriptions](https://docs.stripe.com/billing/subscriptions/webhooks), [webhook handling](https://docs.stripe.com/webhooks), [customer portal](https://docs.stripe.com/customer-management).

## Requirements

- Node.js 22.5 or newer (CI uses Node 26)
- npm
- PostgreSQL

## Get started

```bash
npm install
cp .env.example .env
# Set DATABASE_URL and AUTH_SECRET in .env
npm run db:init
npm run dev
```

The app runs at [http://localhost:3001](http://localhost:3001).

### Required environment variables

```env
DATABASE_URL="postgresql://USER:***@HOST:5432/filazo?schema=public"
APP_URL="http://localhost:3001"
AUTH_SECRET="a-long-random-secret"
```

`DATABASE_URL` must be PostgreSQL; SQLite `file:` URLs are rejected. See [`.env.example`](./.env.example) for every optional integration and operational setting.

### Optional integrations

| Capability | Variables / setup |
| --- | --- |
| Steam owned-library sync | `STEAM_API_KEY` (Steam sign-in itself uses OpenID) |
| Google sign-in and account creation | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` |
| Xbox account sync | `XBOX_CLIENT_ID`, `XBOX_CLIENT_SECRET` |
| Experimental GOG browser sync | `GOG_CLIENT_ID`, `GOG_CLIENT_SECRET`, optionally `GOG_REDIRECT_URI` |
| Game metadata | `IGDB_CLIENT_ID`, `IGDB_CLIENT_SECRET` |
| Approval email | `RESEND_API_KEY`, `BETA_APPROVAL_FROM_EMAIL` |
| Feedback conversations | Uses the approval email configuration to notify users and support about replies |
| AI features | `OPENAI_API_KEY` or `OPENROUTER_KEY` |
| Store prices, preorders and subscription availability | Canonical game pages use direct store/catalog lookups; AI credentials are only needed by the legacy free-form purchase assistant |
| Library chat web search | Uses the configured OpenAI or OpenRouter key and model; no separate search key required |
| Private journal media and catalog photos | a private Vercel Blob store and `BLOB_READ_WRITE_TOKEN` |

PlayStation sync exchanges a user-provided NPSSO for encrypted tokens and discards the NPSSO. GOG opens the login on GOG's site, validates a short-lived `state`, accepts the final redirect URL pasted by the user, and stores only encrypted OAuth tokens. The GOG integration uses undocumented Galaxy endpoints, imports only games owned directly on GOG, and can break if those endpoints change. CSV imports do not need provider credentials. Missing optional credentials disable only the relevant feature; catalog imports and sync continue where possible.

Feedback cards include a two-way comment thread for identified users. The user can reply while the card is open; moving it to `DONE` or `DECLINED` closes the conversation. Run `npm run db:init` after deploying schema changes so the `FeedbackComment` table is available.

The board statuses are `NEW`, `IN_REVIEW`, `WAITING`, `DONE`, and `DECLINED`. `WAITING` (Aguardando) keeps the conversation open and sends the same status-change notification as other moves. Apply the `20260909180000_add_feedback_waiting_status` migration or the existing `npm run db:init` schema bootstrap before using it.

### Game page localization

Game detail pages separate public information, your experience, and community activity. For signed-in users viewing Portuguese, the synopsis is translated using the configured AI provider, the assistant-summary enable switch/output limit, and the existing daily spend budget. Successful translations are cached per user in `AssistantRun` with status `GAME_SUMMARY_TRANSLATED`, keyed by canonical game ID, locale, and a hash of the original synopsis. Updated source text invalidates the cache. `Game.summary` stays unchanged. Missing credentials, disabled AI, exhausted budget, or incomplete output show a localized fallback with the original English synopsis. Personal notes and imported reviews retain their original language. No database migration or new environment variable is required.

### Library chat web search

Ask the library chat to search the internet for game announcements, unfamiliar titles, or current information. It calls `search_web` only when needed, then shows clickable provider-supplied sources alongside the answer. Searches receive a short public query, without attaching the chat history or library. Search results do not add or modify catalog games.

OpenRouter uses its [web plugin](https://openrouter.ai/docs/guides/features/plugins/web-search) with the Exa engine and up to five results. Direct OpenAI uses [Responses web search](https://developers.openai.com/api/docs/guides/tools-web-search) with the configured model, which must support that tool. Other compatible gateways keep library chat but return a clear search-unavailable result. Provider failures, timeouts, and missing citations do not become uncited claims of a successful search.

Each reply allows one search, with a 25-second search timeout and at most 1,600 search output tokens. Search tokens count toward the existing daily chat allowance. A separate budget reservation includes an estimated USD 0.01 search fee plus model token estimates; this is an application estimate, not an exact provider bill. Failed requests retain the reservation as other AI failures do. The chat reserves its last step for a written answer, with at least two steps even if the admin setting is one.

Before a search, the app reserves 5,600 tokens (4,000 estimated input plus 1,600 output). If the remaining rolling daily chat allowance or spending allowance cannot cover the reservation, the search is not sent. The chat displays the specific quota reason instead of reporting a web outage, and records `webSearchBudgetReason` in the chat budget output for diagnosis. Actual provider token usage replaces the search estimate after a successful call.

### Store and preorder search

In the purchase decision form or on a game's **Where to buy** tab, choose a store region, then use **Find stores and prices**. A canonical game page checks official store/catalog data directly: Steam's store endpoints, PlayStation Store product pages, Microsoft's Xbox catalog and official subscription catalogs such as PlayStation Plus and Xbox Game Pass. The form's platform field does not filter store searches; each result identifies its own platform and edition alongside its source link, availability and lookup time. Only explicitly sourced prices in the selected region's currency can be copied into the price field. Announced/wishlist-only pages are distinguished from confirmed preorders; missing prices remain unconfirmed. Changing title or region clears previous results and cancels the browser request; changing the form's platform keeps the store results visible.

Game-page lookups do not require an AI provider or make model calls. The direct adapters use provider IDs already attached to the canonical `Game` when available, then fall back to deterministic title lookup on the Steam store API or Microsoft's public Display Catalog endpoint. PlayStation product/concept pages and the official subscription catalogs are fetched and parsed defensively, with title matching, region/currency checks and source URLs. The Display Catalog is a public storefront data endpoint rather than a user-authenticated purchase API, so the implementation treats unavailable or changed responses as a partial lookup.

The legacy free-form purchase-decision form still uses the configured AI web-search provider because it does not have a canonical game ID; `OPENROUTER_KEY` takes precedence, `OPENAI_MODEL` selects the model, and `AI_PROVIDER_BASE_URL` / `OPENAI_BASE_URL` retain their existing behavior. Custom gateways must forward web-search tools and source citations. That path rechecks readable store page text to identify delivery terms, availability and prices; unrelated titles, upgrades, account access and gift-card promotions are excluded. Server-side retrieval is restricted to the known storefront domains in `src/lib/assistant/marketplace-search.ts`, including redirects. A discovered listing that cannot be read or verified remains as an unconfirmed link with no price. Failure in one group preserves the other groups' results, and the UI discloses incomplete searches. If all searches fail, the API returns a retryable error.

Game-page lookups are stored in `GameMarketplaceSnapshot`, keyed by canonical game and region, so a successful refresh becomes visible to every visitor. The page renders the cached offers and the last checked date/time without another provider call; selecting **Update prices** returns the shared snapshot when it is still fresh. Freshness is six hours, and explicit refreshes are limited to three per game per rolling 24 hours across all users. The authenticated requester also passes the normal assistant burst limit. Apply the additive `prisma/migrations/20260915120000_add_game_marketplace_snapshots/migration.sql` before deploying this feature.

The game page also has a **Steam reviews** tab. It loads the public `appreviews` endpoint on demand, restricted to the platform's configured language (`english` or `brazilian`), ranks a bounded set of reviews by Steam's weighted helpfulness score, removes Steam markup before rendering, and links back to Steam. Successful results are shared in `GameSteamReviewSnapshot` per canonical game and language for 12 hours; refreshes are limited to three per game and language per rolling 24 hours plus a short burst limit. Apply the additive `prisma/migrations/20260915150000_add_steam_review_snapshots/migration.sql` and the follow-up `prisma/migrations/20260915160000_add_steam_review_languages/migration.sql` before deploying this feature.

API refreshes require a signed-in user. A canonical game refresh does not reserve AI budget and is limited by the shared marketplace abuse rule: three explicit refreshes per game per rolling 24 hours across all users, in addition to the signed-in assistant burst limit. The legacy free-form path remains recorded as `assistant_marketplace` and uses the existing AI budget. There is no catalog mutation, but public snapshots are persisted for sharing. Search results are not exhaustive, subscription catalogs can change, and final prices and availability must be confirmed at the store.

Provider references: [OpenAI web search](https://developers.openai.com/api/docs/guides/tools-web-search), [OpenRouter web search](https://openrouter.ai/docs/guides/features/plugins/web-search).

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the local server on port 3001 |
| `npm run lint` | Run ESLint |
| `npm run typecheck` | Generate Next types and run TypeScript without emitting files |
| `npm test` | Run the Node test suite |
| `npm run build` | Create a production build |
| `npm run db:init` | Validate `DATABASE_URL` and apply the Prisma schema |
| `npm run db:generate` | Generate Prisma Client |
| `npm run db:check` | Read-only compatibility check for all client tables, columns and enum values |

Before opening a pull request, run:

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

GitHub Actions runs the same checks for pull requests and pushes to `master`.

## Architecture map

```text
src/
  app/                 routes, server actions, and API handlers
  components/          interface components
  lib/catalog.ts       canonical resolution, imports, and platform sync
  lib/providers/       provider contracts and adapters
  lib/assistant/       recommendation and library-assistant logic
  lib/steam.ts         Steam OpenID and Web API integration
  lib/playstation.ts   PlayStation token and library integration
  lib/xbox.ts          Microsoft/Xbox OAuth and sync
  lib/gog.ts           experimental GOG browser OAuth and owned-library sync
  lib/igdb.ts          optional metadata enrichment
prisma/schema.prisma   data model
prisma/migrations/     migration history
scripts/init-db.mjs    database bootstrap guard
```

Read [`AGENTS.md`](./AGENTS.md) before changing catalog resolution, provider integrations, schema, or UI. It documents the product constraints and implementation rules.

## Deployment

### Bot and abuse protection

On 2026-10-07, the additional active WAF rule `Filazo - bloquear ShapBot` was published: User Agent contains `ShapBot` → Deny, without an IP-wide persistent action. A matching production request returned HTTP 403 with `x-vercel-mitigated: deny`. The rule targets that crawler, leaving the existing managed protection and other bots' policies unchanged. Keep this rule when updating the firewall snapshot below.

Game pages cache canonical public details, SEO metadata and prepared recommendations in the Next.js Data Cache, tagged `game:<slug>`. Signed-in members read a copy revalidated after five minutes. Anonymous visitors (mostly crawlers) read a separate copy that never expires by time, so their visits do not query the database; code that writes public game data calls `revalidateGamePage(slug)` (`src/lib/public-game-cache.ts`) and the next visit rebuilds it. The metadata worker, the discovery worker, upcoming-release refreshes and the Steam review and store price refreshes do this today. Imports that attach links to existing games and completion-time recalculations from story detection reach visitors at the next enrichment; members see them within five minutes. Add the call to any new writer of public game fields. Database dates are restored after serialization. Missing games and failed database reads are not persisted as successful cache entries. Personal entries, imported user reviews, journals and member-only community activity are read outside that cache for each authenticated visitor; HTML remains dynamic and must not be given shared CDN cache headers. Function invocations still happen on allowed page requests. Vercel keeps Data Cache entries across deployments while their key is unchanged; changing a cached loader in `src/lib/game-detail-cache.ts` starts those copies over. No schema or environment changes are required.

`robots.txt` turns away commercial SEO and data crawlers that bring no visitors (PetalBot, SemrushBot, AhrefsBot, Amazonbot, meta-externalagent, ExaSearchBot, Bytespider). Search engines, AI assistants and link previews stay allowed. Crawlers that ignore `robots.txt` need a firewall rule instead.

Vercel's automatic DDoS mitigation stays enabled. The project's published WAF configuration enables Bot Protection in **Challenge** mode, limits `/login` and `/feedback` POSTs to 30/minute/IP, and limits Server Action requests and search/assistant/upload API bursts to 120/minute/IP. `scripts/security/vercel-firewall.json` records the initial configuration applied on 2026-09-14 and the later ShapBot deny rule. Do not blindly PUT this snapshot over later firewall changes: read the active configuration and pending drafts, merge the intended changes, and review before publishing.

Narrow WAF exceptions allow GETs to the named internal workers with an Authorization header, and POSTs to the Stripe webhook with a signature header. These exceptions **do not authenticate requests**: the application still validates the secret/signature before work. They skip project WAF checks only, preserving system DDoS mitigation. Verified crawlers use Vercel's managed classification; no spoofable user-agent allowlist or global Attack Mode is enabled.

The application adds atomic PostgreSQL counters shared across instances and retained across restarts. Limits in `src/lib/abuse-policy.ts` are: login 30 attempts/network and 10/email per 15 minutes; anonymous support 3/hour/network; signed-in feedback 10/hour/account and replies 20/hour/account; game search 60/minute/account; assistant API requests 10/minute/account (in addition to AI budgets); CSV imports 3/hour/account; upload token requests 10/minute/account, with 50 token authorizations per 24 hours/account; upload deletion 20/minute/account. Windows start on the first attempt, reset after expiry, and denied attempts do not prolong them. Earlier reservations remain consumed if a later check fails. Rotating accounts/IPs can still spread usage; these limits complement the edge firewall.

Apply the additive `prisma/migrations/20260914160000_abuse_limits/migration.sql` **before deploying** this code, then generate Prisma Client. `db:init` includes the same table for bootstrap, and `db:check` rejects a database missing it. No new service or secret is needed. IPs, email addresses and account IDs are HMAC-hashed with `AUTH_SECRET` before persistence, and counters are separated by environment. On Vercel, only the platform's `x-vercel-forwarded-for` is trusted. Elsewhere, leave `RATE_LIMIT_TRUSTED_IP_HEADER` empty unless a trusted ingress overwrites that header and direct origin access is blocked; with no trusted IP all anonymous traffic shares one conservative bucket. IPv6 addresses share their /64 bucket. Database failures block the protected operation; APIs return 503 and Retry-After, and quota exhaustion returns 429 and Retry-After. Server Actions show localized retry messages.

Journal image tokens are capped at **10 MiB**, audio tokens use the configured audio limit, and size is checked again when attaching media. Tokens expire in five minutes and cannot overwrite files or select random suffixes. Quotas count token authorizations, including abandoned uploads, not successful saves. Journal upload/delete JSON is capped at 8 KiB while streaming; assistant chat at 128 KiB and the other assistant APIs at 8 KiB.

Catalog photos upload directly from the browser to the same private Blob store through `/api/catalog/upload` (16 KiB token-request limit). Only file references cross the Server Action boundary. Both token issuance and import enforce the authenticated owner's `imports/<userId>/<uuid>.<extension>` path. Import checks Blob metadata, bounded file bytes and image signatures; the authenticated `/uploads/imports/...` route serves the owner's audit images. Admin photo size/count settings are checked before upload and on the server. Files remain in private Blob storage for the import audit, including partial imports; abandoned uploads consume upload quota and may remain in storage. Existing disk-based audit files retain their old URLs. No schema migration is required.

CSV imports accept at most **1 MiB of UTF-8 data**, with checks before reading/parsing in the browser and again on the server. Larger files must be split. Server Actions allow **4 MiB** to leave room for form encoding and metadata, below the Vercel request limit; this does not make photo uploads depend on that limit.

The authenticated `/api/internal/abuse-cleanup` cron runs in each worker window (four times a day) and removes at most 5,000 counters expired for over a day per invocation. Configure the same schedule on self-hosted deployments. No global cleanup runs during ordinary user requests. `npm run test:abuse-limits` creates an isolated PostgreSQL schema and verifies concurrent workers, expiry, quota isolation, retention and fail-closed behavior; it does not generate attack traffic against production.

`npm run db:abuse-limits` applies only this reviewed additive migration in a transaction, with a short lock timeout. For the initial Vercel release, a deployment-specific build command runs `npm run db:abuse-limits && npm run build` using Vercel's existing production credentials, before the schema compatibility check. The normal project build command remains `npm run build`; this does not automatically apply unrelated migrations.

Deploy on Vercel or another host capable of reaching PostgreSQL. Set at least `APP_URL`, `AUTH_SECRET`, and `DATABASE_URL`. Apply reviewed schema changes **before** deploying the code that uses them (`npm run db:init` is available for schema bootstrap).

`npm run build` generates Prisma Client and runs `db:check` before Next.js builds. A missing table, column, enum value, or unreachable database fails the deployment so an incompatible build cannot replace the live version. Vercel builds also fail if `DATABASE_URL` is missing. Offline local/CI builds may skip the database check when no URL is configured; CI separately exercises it against isolated PostgreSQL. Build overrides must retain this prebuild step. This check is read-only and does not apply migrations or guarantee protection against outages after deployment.

For the game-structure release, apply `prisma/migrations/20260910180000_game_completion_structure/migration.sql` and `prisma/migrations/20260910181000_complete_provider_enums/migration.sql` before deploying. These scripts only add missing columns/types/enum values, preserve existing records, and can be rerun safely. User-facing database errors are localized site-failure messages; technical diagnostics stay in monitoring. The profile fallback offers retry and the configured Discord support link, which does not depend on database access.

Runtime exceptions are reported to the `emada/filazo` Sentry project. Handled database failures are tagged with their route, operation, and Prisma error code without attaching user data or HTTP request bodies. Connect the official Sentry integration in Vercel so production builds can upload source maps without committing `SENTRY_AUTH_TOKEN`.

Steam imports run in the background. The Sources action saves a `PlatformSyncRun` and returns immediately; users can navigate away or close the tab. A server worker stores the Steam response once and commits canonical resolution, ownership and the cursor together for each game. Runs use bounded batches with expiring leases, automatic backoff and recovery after a process restart. Duplicate clicks reuse the active run. After repeated failures, a manual retry resumes the saved snapshot in a new audit run. Disconnecting the Steam account cancels its queued work. Optional metadata is enriched separately through `GameMetadataJob`.

Before deploying this change, apply `prisma/migrations/20260909190000_background_steam_sync/migration.sql`, `prisma/migrations/20260910124000_steam_user_game_provider_links/migration.sql`, and `prisma/migrations/20260910170000_add_gog_browser_sync/migration.sql` to existing databases (or run `npm run db:init` when bootstrapping the current schema), and generate the Prisma client normally. The provider-link migration creates the existing `UserGameProviderLink` model on databases that did not receive it through `db push`; it is safe to apply if the table already exists. Stop local Next processes before regenerating the client on Windows. Do not generate an engine-free client for a direct PostgreSQL URL.

Production requires `CRON_SECRET`, `APP_URL` and the schedules in `vercel.json` for `/api/internal/steam-sync-worker` and `/api/internal/game-metadata-worker`. Both endpoints require `Authorization: Bearer <CRON_SECRET>` and must be invoked by server infrastructure, even with no open browsers. They continue accepted manual imports when `PLATFORM_SYNC_ENABLED=false`. The initial batch runs through Next.js `after`; while work is due (or a short retry is about to be), each worker starts the next invocation itself (see [Background work and database cost](#background-work-and-database-cost)), and the worker windows four times a day handle longer retries and recovery. On hosts without Vercel Cron, configure an equivalent authenticated scheduler. Worker leases last 90 seconds; interrupted work becomes eligible after expiry. Deployments use `VERCEL_ENV` (or `NODE_ENV` outside Vercel) to separate development, preview and production workers; use separate databases per environment as usual. Preview deployments require their own scheduler for sustained imports, because Vercel Cron runs only in production.

`npm run dev` starts the app and independent local worker polling; queued jobs resume when the dev server restarts. It generates a private temporary cron secret if one is not configured. Production uses the configured secret. The account timeout setting applies to PlayStation and Xbox; Steam uses checkpointed execution windows instead of a timeout for the whole library.

Automated daily provider sync is disabled by default. To enable it, set `PLATFORM_SYNC_ENABLED=true` and verify `/api/internal/platform-sync`, which enqueues Steam work and retains the existing PlayStation/Xbox flow. GOG scheduling is separately opt-in with `PLATFORM_SYNC_GOG_ENABLED=true` because it depends on undocumented endpoints. Do not expose the cron secret in URLs, client code, logs, or monitoring labels. The complete sync settings are documented in [`.env.example`](./.env.example) and [`vercel.json`](./vercel.json).

Run `npm run test:steam-sync` with a PostgreSQL `DATABASE_URL` to verify queue concurrency, interruption/recovery, canonical matching, retries and libraries larger than one batch. The harness creates a uniquely named isolated schema and removes it afterwards; it uses fake provider responses and does not import into real users' libraries or contact Steam/metadata services.

### Background work and database cost

Neon bills compute for every hour it is awake and suspends it only after five minutes without queries (connections left idle do not count; running queries, opening or closing connections, open transactions and autovacuum do). The goal is that the database runs only while people use the site, plus a few short windows a day:

- **Scheduled work** runs in four windows a day, in the first minutes of 03:00, 09:00, 15:00 and 21:00 UTC (00h, 06h, 12h and 18h in Brasília).
- **Anonymous traffic** (crawlers, link previews, uptime checks) is served from the Data Cache: the home showcase is rebuilt at most every six hours, catalog browse pages daily, and game pages only after their data changes (see Bot and abuse protection).
- **Open tabs** do not poll on their own: a pending sync refreshes the page only while the tab is visible and was used in the last ten minutes.

| Endpoint | Schedule (UTC) |
| --- | --- |
| `steam-sync-worker`, `playstation-sync-worker`, `game-metadata-worker`, `platform-sync` | 03:00, 09:00, 15:00, 21:00 |
| `sync-monitor`, `game-discovery-worker` | 03:01, 09:01, 15:01, 21:01 |
| `abuse-cleanup`, `calendar-refresh` | 03:02, 09:02, 15:02, 21:02 |
| `calendar-releases` | daily, 03:02 |

User-triggered work does not wait for those windows. When a Steam/PlayStation/metadata worker finishes its time budget with work still due, it starts its next invocation itself with an authenticated request to `APP_URL` (`src/lib/worker-continuation.ts`). Steam and PlayStation chains also wait for retries due within five minutes (their transient-failure backoff is 15 seconds to 2 minutes), so a manual import that hits a short provider error does not sit until the next window. A finished library sync starts metadata enrichment, and the platform scheduler starts the workers for runs it queued. Chains are bounded (60 hops) and stop when the queue is empty or a pass made no progress, so failing providers wait for the next window instead of being retried continuously. Longer backoffs and lease recovery are picked up by the next window, up to six hours later. Without `APP_URL` or `CRON_SECRET`, continuation is skipped and the windows alone drive the queues. Vercel keeps the started invocation running after the caller stops waiting because request cancellation is opt-in; do not enable `supportsCancellation` for `/api/internal/*`. The project firewall must let authenticated GETs reach every continued worker, including `/api/internal/playstation-sync-worker`.

Work that runs without anyone asking is slower with four windows: automatic daily syncs (Pro) start up to `PLATFORM_SYNC_BATCH_SIZE` accounts per window (default 24), daily calendars refresh up to 100 users per window, related-game discovery advances once per window, and the stalled-sync alert waits six hours and 45 minutes.

Adding a scheduled job: run it inside the existing windows (`tests/database-cost.test.mjs` enforces this). Any endpoint that queries the database every few minutes, or any anonymous page that reads it on every visit, keeps the compute awake permanently.

### Sync incident monitoring

Apply `prisma/migrations/20260910140000_sync_incident_monitoring/migration.sql` once to existing databases before deploying the monitor (or use `npm run db:init` for a fresh/current schema). Generate the Prisma client normally afterwards. This adds incident membership, email delivery state, real progress timestamps and system feedback comments; it preserves existing feedback and library data. Vercel runs `npm run db:sync-monitor` before every build to repair the `Feedback.userId` ownership rule required by system-owned incidents; it is idempotent and fails the deployment if the database cannot be updated.

The authenticated `/api/internal/sync-monitor` cron runs in each worker window (one minute after the queue workers) independently of the import workers and `PLATFORM_SYNC_ENABLED`. It only processes production runs and does nothing in development or preview. A terminal failure or six hours and 45 minutes without progress (more than one worker interval) opens an admin-only BUG card in `/admin/feedback`; intentional provider backoff is respected. Steam application credential failures are grouped across users. The scan uses a persistent cursor and a lease, so larger account sets are covered over successive bounded invocations. It reads open incident memberships once per batch, never loads run snapshots, and does not rewrite an incident whose member state, error and progress are unchanged. On other hosts, schedule this endpoint with the same `Authorization: Bearer <CRON_SECRET>` header.

Each incident sends an email to `ADMIN_EMAIL` using the existing `RESEND_API_KEY`, `BETA_APPROVAL_FROM_EMAIL`, `BETA_APPROVAL_REPLY_TO` and `APP_URL` settings. Delivery state is persisted, retries use backoff and a stable provider idempotency key, and ordinary progress does not send more email. If email is missing or unavailable, the card still exists and `/admin/sync` shows the delivery failure. System comments record changed errors, retries, recovery and disconnection. Recovery leaves the card open until an admin closes it; closing acknowledges that run, while a new failed run can open a new incident.

The protected `/admin/sync` page shows affected users, progress, errors, recovered incidents awaiting closure and recent production runs. It refreshes every 30 seconds while visible and warns if the monitor has not completed a scan recently. Run `npm run test:sync-monitor` for isolated PostgreSQL checks covering concurrent scans, grouping, email retries, recovery, closure, recurrence, disconnects and stalled work. All email deliveries are simulated. The PostgreSQL test harness uses Neon's direct hostname for schema isolation, since schema DDL needs session continuity; see [Neon connection pooling](https://neon.com/docs/connect/connection-pooling).

## Localization and product direction

### Observed play calendar

The calendar uses provider-reported first-play dates when available (currently PlayStation), with manual corrections taking priority, and persists completion estimates based on each game's recent observed playtime. Opening the page never recalculates a prediction. Initial imports are baselines, not historical sessions: estimates need at least seven days of observations, use up to 28 days, and include idle days. Missing main-story duration, stale provider data, pauses, ongoing games and exceeded duration averages are explained instead of producing dates. Unsynced games support an editable daily minute total.

Apply `prisma/migrations/20260915120000_observed_play_calendar/migration.sql` before deploying this branch, then run `npm run db:generate`. The migration adds observations, persisted estimates, sessions, per-user refresh state, cited release announcements and personal subscriptions; it does not rewrite existing starts or library records. The later release-source migration stores all official source URLs for each announcement. Local `npm run db:init` also includes these tables. Do not run schema bootstrap on the shared database just to preview the branch.

Also apply `prisma/migrations/20260915190000_provider_play_dates/migration.sql` and regenerate the client. `UserGamePlayDate` preserves known play dates by user, canonical game and platform on each Steam/PlayStation/Xbox synchronization. The calendar immediately reads dates from existing personal snapshots without a backfill or page-load writes. Steam's last-play timestamp and Xbox's title-hub last-play timestamp are activity, never start dates; trophy/achievement-only timestamps are excluded. Only first/last dates explicitly supplied are recorded, not the intervening days. Manual start corrections remain separate, and no imported game is automatically marked as currently playing. All calendar day labels use UTC.

Enable `CALENDAR_WORKERS_ENABLED=true` after migration. `/api/internal/calendar-refresh` checks in each worker window for users who have not received their automatic update that UTC day (bounded batches of 100 and a 45-second work budget). Each user has a separate additional manual update per UTC day; PostgreSQL transaction locks protect concurrent requests and roll back the allowance on failure. The manual trigger recalculates from the latest accepted counters; source synchronization stays in Sources. Workers are disabled on Vercel previews. Both endpoints require `Authorization: Bearer <CRON_SECRET>`.

`/api/internal/calendar-releases` runs at 03:02 UTC, in the first worker window. Enable `CALENDAR_RELEASE_SEARCH_ENABLED=true` to allow one global AI web-search attempt per day using the existing provider/key/model. Custom gateways without web search are unsupported. Search covers general releases across PC, consoles and mobile, requests at most eight source-cited game announcements, and returns each game once with grouped platforms and source URLs. It rechecks a bounded selection of subscribed announcements. No other news categories appear. Imprecise dates cannot be added to the calendar. Updates to an announcement affect all personal subscriptions without creating new library entries or changing the canonical game's general release date. Public game names only are sent to the search provider; no user account data or personal notes are included. Usage is recorded in `CalendarReleaseRun`, separately from users' chat budgets and the current admin personal-budget totals. The search is also charged to the [shared daily AI cap](#shared-daily-ai-cap) and is skipped for that day when it does not fit. Failed attempts keep existing announcements and resume on the next day.

Release dates additionally require a recognized official domain and an exact release excerpt in the fetched page containing the title, platform and full date. News-site URLs are rejected even if the model labels them primary. Blocked/unreadable pages are omitted. The known-domain list is in `src/lib/calendar-release-evidence.ts`; storefront coverage includes small publishers' games, but arbitrary studio domains are not fetched. Search does not guarantee exhaustive coverage.

Users can also add personal calendar events with a title, UTC date and optional note. These events are stored per user, appear in the monthly calendar, and can be removed by their owner. Apply `prisma/migrations/20260915210000_manual_calendar_events/migration.sql` before deploying this feature, then run `npm run db:generate`.

Run `npm run test:calendar` with a PostgreSQL `DATABASE_URL` for isolated schema tests with simulated providers. Run the focused policy/search tests with `node --experimental-strip-types --test src/lib/calendar-policy.test.ts src/lib/calendar-release-search.test.ts src/lib/calendar-release-evidence.test.ts`. See [the calendar assessment](docs/calendar-redesign.md) for the original problems, algorithm and limitations.

### Shared daily AI cap

`AI_GLOBAL_DAILY_SPEND_LIMIT_USD` caps the estimated AI spend of the whole app per UTC day, on top of the per-person limits. The default is USD 0.50. `0` stops all budgeted AI calls; an invalid value uses the default. Change it in the deployment environment and redeploy.

The cap uses one row per day and environment in the existing `AbuseLimitBucket` table, so it needs no migration. An allowed call adds one atomic write, without reading other people's records, and calls that report token usage add a second write that replaces the estimate. Requests refused by a personal limit never reach the shared counter. When the cap is reached, chat, player profile, photo import and store search say so and give the reset time; the assistant summary, next picks and synopsis translation use their existing fallbacks, and voice notes are saved without a transcript.

Token prices need no configuration. The app reads the configured model's price from OpenRouter's [model catalog](https://openrouter.ai/docs/guides/overview/models) once a day, also when calls go directly to OpenAI, and only the model name is sent in that case. If the lookup fails, it keeps the last known price or uses the list price of `gpt-5.4-mini`, and tries again after ten minutes. `AI_ESTIMATED_INPUT_USD_PER_1M_TOKENS` and `AI_ESTIMATED_OUTPUT_USD_PER_1M_TOKENS` are optional overrides for models missing from the catalog. These prices also apply to the per-person spend limit and the admin estimates.

Amounts are still estimates: audio, images and calls that report no token usage can cost more or less. A spending limit in the provider's account is still the only hard stop on the invoice. Run `npm run test:ai-global-budget` with a PostgreSQL `DATABASE_URL` to check the counter in an isolated schema.

### Administrator platform dashboard

AI spending shows completed-run estimates in USD for the selected period and today, plus separate pending reservations and failed-run estimates, with a per-feature breakdown. It reuses the budget calculation and configured token rates, prefers reported usage and falls back to reservation estimates. These figures are not provider invoices and cover only `AI_BUDGET_*` records; diagnostic records are excluded to prevent double counting. Dates use operation creation in UTC. The reader pages through cost metadata only, without loading prompts or responses. This addition requires no database migration.

`/admin` includes an administrator-only dashboard with 7/30/90-day filters, user and canonical game counts, daily growth, DAU/WAU/MAU, library adoption, recent catalog additions, connected accounts, metadata queue health and recorded failures. Existing admin tools and user preview remain available. All aggregates require the configured admin identity, execute in a consistent database snapshot, and recent lists are limited to eight records.

Apply `prisma/migrations/20260914120000_admin_platform_dashboard/migration.sql` through the normal migration workflow before running this version against an existing database; `npm run db:init` includes the same schema for local bootstrap. Run `npm run db:generate` after updating. The new tables are `UserDailyActivity` and `PlatformError`; no additional environment variables are required. Do not bootstrap a shared remote database just to preview a local branch.

Activity is deduplicated by authenticated user and UTC calendar day, including admins, and collected on session access. Anonymous visits are excluded. It does not infer historical DAU from `lastActiveAt`; historical windows are partial until enough days have been collected. The first observed activity day is shown in the dashboard, with earlier days marked unavailable. WAU/MAU always cover 7/30 UTC days through today; the period filter applies to growth and failure lists. All times use UTC. User/game counts describe surviving database records. Library additions count surviving user/game pairs by their earliest entry, so multiple statuses do not inflate them; deletion and re-addition history is not retained. Deleting a user cascades to daily activity records.

The Next.js Node.js request-error hook records only the route template, context type, hashed error fingerprint, environment and timestamp. It preserves Sentry reporting without storing raw errors, URLs, headers, payloads or user identifiers in `PlatformError`. Browser and Edge errors and full diagnostics remain in Sentry. Both telemetry writes are best-effort and never block authentication on failure; telemetry/database outages can leave gaps. Error records currently remain until explicitly removed by an operator; there is no automatic retention job in user requests.

Sync and metadata queues and server errors use the running environment (`VERCEL_ENV`, falling back to `NODE_ENV`); user, catalog, import and AI metrics reflect the connected database. Sync/import failures use their last update, AI failures use creation time, and server errors use capture time. Counters represent records rather than deduplicated incidents; retry state and retention can change old period results. Failed import rows are counted separately, including partial imports.

Validate using `node scripts/qa/run-steam-sync-check.mjs scripts/qa/admin-dashboard-check.ts`, which creates and removes an isolated PostgreSQL schema and makes no external provider calls. Also run `npm run lint` and `npm run typecheck`.

The interface ships in English and `pt-BR`. The locale is stored in the `filazo-locale` cookie; routes are not locale-prefixed.

Filazo is intentionally a calm catalog rather than a productivity dashboard. Preserve the canonical catalog model and the editorial, low-pressure interface when extending the product. Design tokens and voice guidance live in [`docs/`](./docs/).

### User data isolation

Connecting Steam, PlayStation, Xbox, or GOG never transfers an existing integration between users. Conflicting connections fail without changing either user's records; concurrent first connections are protected by the provider/account unique constraint. Imported reviews likewise retain their original owner, and conflicting reviews are skipped.

Game detail reads select personal entries, reviews (up to 20), and the displayed entry's latest journal page only for the signed-in user. The community section loads at most six other users with only the public shelf fields it displays. Page metadata uses a separate, minimal query. Viewing a game does not refresh catalog metadata; imports and the scheduled metadata worker retain that responsibility. The library's time estimate uses only the viewer's library, with no live cross-user benchmark.

Run `npm run test:user-isolation` against a disposable local PostgreSQL instance using `DATABASE_URL`. It creates an isolated schema, checks concurrent account linking, review ownership, anonymous and authenticated game reads, then removes the test schema. It does not call external providers. Run `npm run lint` and `npm run typecheck` as well.

## Library read API

Only the admin account (`ADMIN_EMAIL` in `src/lib/beta-access.ts`) can create read-only API keys, under **Admin → API** (`/admin/api`), so the admin's own sites can list the admin's library. Up to five keys are kept. Keys are `flz_` followed by 32 random bytes. The full key appears once at creation; only its SHA-256 hash and a short display prefix are stored in `ApiToken`. Revoking a key deletes it immediately. `lastUsedAt` is updated at most once per hour. The API also rejects any key whose owner is not the admin, so keys other accounts created before creation became admin-only stay inert.

```bash
curl -H "Authorization: Bearer flz_..." "$APP_URL/api/v1/library?status=playing,completed&limit=50"
```

`GET /api/v1/library` returns `{ data, nextCursor }`. Every query is filtered by the key owner's `userId` in the database. `status` takes a comma-separated list of lowercase `UserGameStatus` values; `limit` is 1–100 (default 50). Pass `nextCursor` back as `cursor` until it is `null`. Each entry includes status, platform, playtime, play/finish dates, completion percent, favorite and physical-copy flags, and public canonical game fields with an absolute game-page URL. Notes, intents, abandon reasons, raw provider data and connected-account details are never returned. Responses are `no-store`. Each key is limited to 120 requests per minute through the shared abuse limiter (429 with `Retry-After`), and key creation is limited to 10 per user per hour. Call the API from a server: keys must never be shipped in browser code, and the endpoint does not enable CORS.

Apply the additive `prisma/migrations/20261001120000_add_api_tokens/migration.sql` before deploying (or `npm run db:init` for bootstrap), then run `npm run db:generate`. No new environment variables are required; game URLs use `APP_URL`.

## Public catalog

`/catalog` lets visitors browse canonical games without signing in. GET search (`q`, up to 100 characters) and previous/next links (`page`, 1–1000) return 24 games per page, ordered by normalized title and slug. Queries select only public card fields and never read personal entries, import records or reviews, contact providers, or mutate data. Search variations are noindex; browse pages remain indexable. Browse pages are the same for everyone and are served from the Data Cache for up to a day, so new games can take that long to appear there; searches always read the database. Personal library routes keep their existing authentication and robots restrictions.


### Library identity and shared status

Automatic metadata matching uses Steam app IDs through the metadata provider's external identity mapping. Other title-only matches require one exact, platform-compatible candidate; ambiguous homonyms are left without enrichment. Existing metadata identities are refreshed by ID and cannot be replaced by title search. Completion-time matches cannot redirect a canonical game.

The audited September 2026 homonym repair is separate from imports: `node --import tsx scripts/repair-reported-catalog-identities.ts` previews the five reported Steam identities. Add `--apply` only after reviewing that preview. It verifies live external IDs, writes a private local snapshot under `~/.filazo-backups/catalog-identities` (outside build files), rejects concurrent changes after the backup, and applies the repair transactionally. Personal entry IDs, status, playtime, notes and diary attachments are retained; Resident Evil 2 original/remake records are split only with source identity evidence. Mixed or unproven entries are listed for review and left unchanged. The repair is idempotent and requires no schema migration. Tests run through `node scripts/qa/run-steam-sync-check.mjs scripts/qa/catalog-identity-check.ts` and `node scripts/qa/run-steam-sync-check.mjs scripts/qa/catalog-identity-repair-check.ts` in disposable schemas.

A user's catalog contains one `UserGameEntry` per canonical game and normalized platform (`userId + gameId + platformKey`). Steam, GOG and Windows aliases share the PC identity. A missing platform is not evidence of an additional purchase. The single shelf status is shown as “Na estante” (“On the shelf”) and persisted as `OWNED`; legacy `BACKLOG` values are normalized on import/write and by `db:library-status`, including databases that already received the platform migration. Status is shared by all of that user's platform copies; playtime, achievements and source/account data stay with the relevant copy. `statusChangedAt` records explicit choices. Imports, repeat syncs and automatic story detection preserve those choices. All entry creation goes through `upsertLibraryCopy`; status writes use `setLibraryGameStatus` inside the same transaction/lock.

Existing databases require **a coordinated maintenance release**, because previous clients depend on the old status-based unique index:

1. Back up the database and pause the old application and sync workers.
2. From this release, install dependencies and generate Prisma Client, then run `npm run db:library-status` against the intended database.
3. Run `npm run db:check`, deploy this release, and resume the application/workers. Do not restart an old release against the migrated database.

The migration runs in one transaction and is idempotent. It consolidates same-platform and unspecified-platform duplicates, preferring evidence of a personal status choice over a sync-created OWNED row. It keeps distinct platforms, moves journals/media and reviews, merges daily totals without double counting, and preserves the original records and conflicting derived values in the retained entry's private `rawData.catalogMergeArchive`. Existing notes, favorites and manual hours survive. Historical timestamps are the best available evidence; every new explicit status change has its own timestamp. Review affected accounts after rollout. Restoring the old schema requires the pre-release backup; a git rollback alone is insufficient.

`npm run db:init` applies this migration before schema bootstrap on existing databases. Preview builds deliberately do not mutate a shared production library. Use a dedicated preview database or an isolated schema. `npm run test:library-status` exercises migration, ownership, all statuses, concurrent imports and multi-platform persistence in a disposable PostgreSQL schema.

### PlayStation background synchronization

Manual PlayStation imports enqueue persisted work and return immediately. The first batch is started with `after`; `/api/internal/playstation-sync-worker` continues it immediately while work is due or a short retry is about to be, and its worker windows (four a day) handle longer retries and recovery, using `CRON_SECRET`. Each game and its cursor commit in the same transaction. Failed or expired worker leases resume the saved snapshot, and progress is visible through the existing source status UI. Metadata enrichment is queued separately.

The worker completes accepted manual imports for Free and Pro accounts even when `PLATFORM_SYNC_ENABLED=false`. Pro entitlement is still required to enqueue and execute periodic `SCHEDULED` refreshes. A bounded recovery pass also requeues legacy manual PlayStation runs that ended with `LEASE_EXPIRED`, only if that run is still the latest attempt for its account. Authentication failures remain terminal and require reconnecting the account.

No database migration is required: the queue uses the existing `PlatformSyncRun` checkpoint fields. Deploy the worker and its cron together. Local `npm run dev` polls the new worker; standalone previews need a scheduler for sustained background work. `npm run test:playstation-sync` validates interrupted imports, free-plan recovery, concurrent workers, canonical matching, ownership and manual-status preservation using a disposable PostgreSQL schema.

### Platform provenance and legacy duplicates

Supported platforms in game metadata are not evidence of a user's purchase. Queue search leaves new copies unspecified, and manual add starts with an empty platform field. Existing copies keep their platform when queued. Older forms cannot send their former automatic default as a new purchase.

`UserGameEntry.rawData.libraryPlatformEvidence` records a versioned origin (`sync`, `user`, `import`, or `unspecified`), the platform key and, for sync, the provider/account/game identity. Explicit selection is retained with `selectedByUser`. Unspecified records are adopted by sync; two confirmed platform copies remain separate. A changed label on the same recorded provider identity reuses its copy unless the person explicitly selected its platform. Legacy records without provenance remain unclassified; metadata order is never used to classify them.

The maintenance-only `node --import tsx scripts/repair-library-platforms.ts --plan=<private-plan.json>` previews owner-confirmed legacy Xbox-label duplicates. The plan contains `userId` and `pairs` of `duplicateId`/`survivorId`. `--apply` requires matching direct Steam/PlayStation identifiers, the same canonical game/user/status, a verified survivor account, and no conflicting personal choices. Ambiguous or separately confirmed copies are rejected for review. This is not a global cleanup or a login/sync side effect.

Before writing, the command saves a complete private backup under `~/.filazo-backups/library-platforms/`; transactional locks and a snapshot hash prevent changes since the backup. Diaries/media/reviews are retained, personal fields and queue slots are transferred, duplicate daily totals are not added together, and archived originals remain on the survivor. Repeating the plan is safe. No schema migration is needed. Regression check: `node scripts/qa/run-steam-sync-check.mjs scripts/qa/library-platform-check.ts` (isolated PostgreSQL only).

### Xbox history pagination

Xbox sync reads every achievements-history page using the opaque `pagingInfo.continuationToken`; `maxItems=100` is only a page size. Short or empty pages with a continuation token are followed. TitleHub history is requested without the previous `maxItems=200` cutoff, and any continuation returned by that service is followed too. Results are deduplicated by Xbox title ID before canonical catalog resolution.

Both sources must finish before the catalog import starts. Missing pagination information in the achievements response, malformed pages, repeated tokens, HTTP failures and cancellation fail the read instead of reporting a truncated history as successful. Rate-limit retry hints are preserved. History reads have a 30-second timeout and respect the platform worker's cancellation signal. `historyPagination: "complete"` records a completed history fetch in the account metadata; the obsolete `titleHistoryLimit` is no longer written. Progress refresh for an individual game uses the same complete history reader.

This imports available played/achievement history, not proof of every purchase or every never-played game. No database migration or new environment variables are required. Tests: `node --experimental-strip-types --test src/lib/xbox-history.test.ts` (mocked provider responses, no production mutations).

Protocol references: [Microsoft title history pagination](https://learn.microsoft.com/en-us/gaming/gdk/docs/reference/live/rest/uri/titlehistory/uri-titlehistoryusersxuidhistorytitlesgetv2) and [Playnite's TitleHub history request without a maxItems cutoff](https://github.com/JosefNemec/PlayniteExtensions/blob/master/source/Libraries/XboxLibrary/Services/XboxAccountClient.cs).

### Related game discovery

The game-page suggestions are prepared by the signed `/api/internal/game-discovery-worker` cron, which runs in each worker window (four times a day) and refreshes the source game's public page after publishing. It uses the existing `GameMetadataJob` queue under an environment-specific `:discovery` scope, separately from metadata/import jobs, with claims, leases and retry backoff. Only games kept in at least one library are discovery sources; titles imported only as recommendations do not get their own recommendations, so the worker cannot crawl the provider's whole similarity graph. Each source keeps one queue row, rescheduled for its next refresh after success, so seeding never scans provider JSON. Rows for games no longer in any library are dropped when they come due. IGDB credentials and `CRON_SECRET` are required; no additional schema migration is needed. Other hosts should schedule the same authenticated endpoint.

The worker combines provider-related titles with specific gameplay keywords, themes, perspective and game modes. Gameplay families (for example soulslike, metroidvania or deckbuilding) dominate broad genres; popularity only breaks equal affinity scores. Known gameplay conflicts, DLC and add-on expansions are excluded, and alternate editions/remasters of the same parent occupy one recommendation slot. These versions remain distinct canonical games and user purchases.

Up to six qualifying candidates go through canonical catalog resolution, including titles not yet in filazo. Prepared recommendations, reasons and public feature profiles live in the canonical IGDB `GameProviderLink.rawData.gameDiscovery` cache, refreshed every 60 days (snapshots prepared earlier keep their original 14-day date once). Page reads are bounded, use only public catalog fields, do not call providers or write data, and keep the last complete snapshot during an outage. No weak genre-only filler is shown; pending games temporarily omit this optional section. SEO indexability rules are independent of recommendation eligibility.

### Email registration security

Email signup requires `RESEND_API_KEY` and `EMAIL_AUTH_FROM_EMAIL` (or the existing `BETA_APPROVAL_FROM_EMAIL` sender). Set `APP_URL` to the public origin used for confirmation links. Missing configuration or rejected delivery fails closed; Google sign-in remains available.

Apply the reviewed additive `20261002000000_secure_email_registration` migration through your normal deployment process before deploying the new code, then run `npm run db:generate`. It adds `PendingEmailRegistration` and nullable `User.passwordVerifiedAt`, without changing personal records or treating legacy passwords as verified. `npm run db:init` is a broad development bootstrap that also runs library-status migration logic and `prisma db push`; it is not a production alternative for applying only this auth migration.

Signup stores pending hashed credentials, never an active User or session. Confirmation expires after 30 minutes, requires the initiating browser's HttpOnly cookie, and requires a form submission; opening a link alone does not create an account. Open the emailed link in the same browser where signup started. Ignore unsolicited confirmation messages. Re-registering replaces only the same email's pending attempt.

All existing account emails are rejected by unauthenticated signup. Returning Google/YouTube identities use their verified subject. Automatic linking by email requires a password proven through the new confirmation flow. Legacy password-only collisions need original-method sign-in and authenticated support reconciliation; they are never silently merged. Legacy passwords attached to OAuth accounts, and legacy admin passwords, cannot sign in without verified credential provenance. Ordinary legacy password-only accounts retain access to their existing records.

This release invalidates all old session tokens once through an authentication-policy claim. Everyone must sign in again; keep `AUTH_SECRET` unchanged. Future password reset or account linking must require identity proof and preserve account ownership. Never log confirmation URLs, proof tokens, or password hashes. Expired pending records may be removed by scheduled maintenance; normal signup only replaces its own email record.

For race/rollback QA, set `EMAIL_AUTH_QA_DATABASE_URL` explicitly to a disposable local PostgreSQL instance and run `npm run test:email-auth`. This harness never loads `.env`, rejects remote hosts, creates a random schema, and drops it afterward. It sends no mail and calls no external identity provider.

## License

Released under the [MIT License](LICENSE).
