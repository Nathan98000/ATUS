# Frontend (Phase 4, hardened in Phase 5) — American Time Use Explorer

A client-side React application through which a nontechnical user can explore
ATUS time-use estimates. It consumes the Phase 3 HTTP API as its **single
source of numerical truth**:

```text
UI components
    ↓
feature/state layer (builder state, TanStack Query server state)
    ↓
endpoints.ts → static snapshot (exact API responses, written at deploy)
            ↘ API client (src/api/client.ts — the only fetch to the API)
    ↓
[edge Worker, in the deployment]  →  Phase 3 HTTP API  →  Phase 2 analytical engine  →  PostgreSQL
```

The static snapshot holds byte-for-byte copies of earlier API responses for
the same data release; it never computes anything either.

The frontend presents analyses; it never performs them. No statistical
formula, no interpolation, no client-side difference or CI arithmetic exists
in this codebase — presentation-only unit formatting (`528.75` → “8h 49m”)
is the entire extent of numeric transformation (`src/utils/format.ts`).

## Technology

| Concern | Choice | Why (details in ADRs) |
| --- | --- | --- |
| Build/dev | Vite 8, TypeScript (strict) | standard, fast, no SSR needed ([ADR-007](adr/ADR-007-frontend-stack.md)) |
| UI | React 19 | ecosystem default, function components only |
| Routing | react-router 8 (declarative) | four routes; analyses live in URLs |
| Server state | TanStack Query 5 | caching, cancellation, race safety ([ADR-008](adr/ADR-008-server-state.md)) |
| Charts | hand-rolled SVG components | 2020 partial-year and gap correctness, CI bands, keyboard access, tiny bundle ([ADR-010](adr/ADR-010-visualization.md)) |
| Styling | plain CSS, design tokens in `src/styles/global.css`; one display face, Archivo (variable, self-hosted from `@fontsource-variable/archivo`, so `font-src 'self'` holds), for headings and the big numbers, body text in the system face | no framework needed at this size; no font service |
| Unit/component tests | Vitest + Testing Library + MSW | fixtures are captured real API payloads |
| E2E tests | Playwright | real API on the fixture database |
| Lint/format | oxlint (with jsx-a11y rules) + Prettier | template default, fast |

## Layout

```text
frontend/src/
  api/        generated.ts (OpenAPI-generated types), types.ts (aliases),
              apiBase.ts (same-origin default), client.ts (single HTTP
              boundary), compat.ts (API version check), resilience.ts
              (time-budgeted retries), serviceStatus.ts (waking + data
              version stores), snapshot.ts (static snapshot), prewake.ts,
              endpoints.ts, queries.ts
  domain/     siteName.ts, urlSpec.ts (shareable-URL encoding), describe.ts (titles,
              labels, plain-language interpretation), notes.ts (the API's
              warnings and unavailable reasons in plain language),
              presentError.ts,
              prewarm.ts (starter examples + prewarmed snapshot specs),
              dayParts.ts (the thirteen parts of the home page's whole day)
  deploy/     staticHeaders.ts (reads the _headers rules of the static host),
              shareImage.ts (the picture a shared link shows)
  features/
    about/       the About page's figures: AboutFigure (their frame),
                 DiaryFigure, WeekFigure, Year2020Figure, TenPeopleFigure
    activities/  lexicon.ts (client index), synonyms.ts (everyday words for
                 search), plainWords.ts (what the common activities cover, in a
                 few words), ActivityPicker, ActivityCategory (one category
                 of its list, opened), ActivityIcon (the tiles' drawings),
                 contents.ts + ActivityContents (“What's included”: every
                 activity a chart's category is made of)
    builder/     ControlsPanel (the controls beside the chart, with "Update
                 chart"), BuilderControls (statistic and years), ChartBar (the
                 line over the chart where the controls are below it),
                 drawnChart.ts (the chart on screen ⇄ the controls), state.ts
                 (the controls' state, "the builder" ⇄ request spec)
    home/        StarterPreview (a starter's answer), DayChart (where an
                 average day goes) — both from the snapshot only
    population/  PopulationFields (generated from population metadata),
                 compareGroups.ts ("compare by" / "split by" choices),
                 CompareGroupsPicker, SplitPicker
    results/     EstimateView, TrendView (+ SplitTrendView) + TrendChart,
                 CompareView + ComparisonChart, ChartFootnote, ShareButton,
                 combineYears + FewDiaries (a figure from few
                 diaries, and the latest years combined),
                 chartScale, useElementWidth
  components/ AppShell, ErrorBoundary, LoadingPanel, ErrorPanel, WarningBanner,
              useScreen (a phone; controls below the chart),
              ServiceNotice (waking / reload notices), ServiceInterruption
              (full-page paused-quota and incompatible-API states)
  pages/      Home, Chart (a chart and its controls), About, NotFound
  utils/      format.ts (precision policy), stableStringify.ts
  styles/     global.css (design tokens)
  test/       MSW server (+ snapshot publisher), captured fixtures, render helpers
frontend/e2e/
  *.spec.ts   Playwright suites; fixtures.ts (one visitor per test), helpers.ts
  deployed/   starter.deployed.ts: the post-deploy browser smoke
              (playwright.deployed.config.ts)
frontend/scripts/
  snapshot-requests.mjs  prints the prewarmed analysis requests for the snapshot
  check-bundle.mjs       the deploy guard on dist/ (API address, inline code,
                         <meta> CSP, _headers, the published openapi.json,
                         the share image)
  share-image.mjs        draws public/share-image.png from the running site
  api-types.mjs          generates / checks src/api/generated.ts
frontend/public/
  _headers               response headers of the static site (CSP, HSTS, cache rules)
  boot.css               styles the boot shell in index.html
  share-image.png        the 1200×630 picture every shared link shows
```

## API integration

- **Types are generated from the backend's own OpenAPI schema.**
  `python scripts/export_openapi.py` writes `frontend/openapi.json`;
  `npm run generate:api-types` regenerates `src/api/generated.ts`
  (`scripts/api-types.mjs`: openapi-typescript with
  `--default-non-nullable false`, so request properties that have a server
  default stay optional, then Prettier). Both artifacts are committed;
  regenerate and commit after any API schema change.
  `npm run check:api-types` fails when the committed file is not exactly what
  generation produces (audit F30: the old one-line script lacked the flag, and
  its output broke `tsc`). `src/api/types.ts` re-exports friendly aliases —
  the only names the app imports.
- **One client.** `apiRequest` owns the base URL, JSON handling, protocol
  headers and error translation.
  - **Base URL.** Empty by default: the app calls `/api/v1/...` on its own
    origin, which is how the public deployment works (one origin serves the
    SPA and proxies `/api`, ADR-011). `VITE_API_BASE_URL` opts into another
    origin and must be an absolute http(s) URL; any other value fails the
    build. So does an origin that the site's CSP (`connect-src` in
    `public/_headers`) does not allow: the built page enforces that policy
    and could never reach the API. There is no fallback to a developer
    address (audit F24). Only builds check the value: under `npm run dev`
    and in tests, a value that is not an absolute http(s) URL is ignored and
    the app calls its own origin (`resolveApiBase` in `src/api/apiBase.ts`).
  - **Errors** (`src/api/client.ts`). Every error status becomes an
    `ApiError` (status/code/message/details/request id/`retryAfterSeconds`),
    never a `NetworkError`. With the API's or the Worker's envelope the code
    is theirs (`unknown_error` if an envelope has a message but no code). An
    error body that is not JSON gets a synthesized code: `edge_daily_limit`
    for a 429 (the edge's daily request allowance is used up),
    `upstream_unavailable` for a 5xx (a host or proxy page),
    `malformed_response` for any other status; a JSON error body that is not
    an envelope is also `malformed_response`. `NetworkError` is only a request
    that gets no answer, exceeds its time limit, or returns a success status
    whose body is not JSON. `Retry-After` (seconds or an HTTP date; else
    `details.retry_after_seconds`; capped at 31 days) is kept on the error.
  - **Headers read.** `X-Analysis-Key`, `X-Cache` and `X-Data-Version` on
    success, `X-Request-ID` and `Retry-After` on errors. Across origins a
    browser only exposes them if the API lists them in
    `Access-Control-Expose-Headers` (the API does when CORS is on);
    same-origin, as in the planned deployment, it always does.
  - **Bodies.** Analysis specs are serialized once with `stableStringify`
    (sorted keys) and those exact bytes are sent, so one specification is
    always one byte sequence — the key of the edge cache and the snapshot.
- **Discovery-driven UI.** Years, measures, weight schemes, population
  dimensions and values, activity taxonomy, and presets all come from
  `/meta`, `/population/metadata`, and `/activities*` — nothing analytical
  is hard-coded. A capability the UI does not recognize is ignored (never a
  crash); one the server stops reporting disappears from the UI.
- The 556-entry lexicon (~70 KB) is fetched once per session and searched
  client-side — activity search performs zero network requests.

## Server state and caching

Metadata queries load once per page (`staleTime: Infinity`) and loaded
metadata never refetches in the background — not on window focus, not on
reconnect — because a focus refetch could wake a sleeping free-tier host for
nothing (audit F62). Coming back online refetches only a query whose last
attempt failed because the browser was offline; a final answer (an
`analysis_timeout`, a paused quota, a 422, an incompatible API) or a rate
limit whose `Retry-After` still runs is never re-sent by a reconnect — the
visitor decides (review round 2). Every query runs with `networkMode: "always"`: TanStack
Query's default pauses a query that starts while the browser is offline
before its function runs, which left a new analysis on "Calculating…" for as
long as the browser stayed offline, with no request and no message (review
round 1). The request now fails at once and is presented as offline. `/meta` is fetched with `cache: "no-cache"` when it comes
from the API, so a reload never pairs a `/meta` from the browser's HTTP cache
with newer data (F27); a deployed snapshot's `/meta` comes from an
immutable snapshot directory whose name includes a hash of the data version,
found through the `no-cache` pointer. TanStack
Query's own retries are off; `resilience.ts` retries instead (below).

**API compatibility.** `/meta` must report API major version `v1` and the
shape this build reads (`compat.ts`). Anything else — `v2`, a missing
version, a renamed field — is an `IncompatibleApiError`: never retried,
never papered over with defaults, and shown as one full-page state
("This page and the analysis service are out of step", with a reload
button) instead of crashing a route into the error boundary (F25). A `v1`
`/meta` that reports no loaded data (release `unloaded`, no years: the API's
answer before the first load) is not an incompatibility: it is shown as "No
survey data is loaded" with "Try again" (review round 2).

**Data version.** Every page is tagged with the data version its metadata
came from: `X-Data-Version` from the API (or the static snapshot's
`data_version`), else a `data_version` field in the `/meta` body, else the
legacy `<release>:run<id>` tag of APIs that report neither. Analysis results
are cached under

```text
['analysis', operation, analytics_version:data_version, canonicalSpecJSON]
```

— the same versioning rule as the server's own cache, so results of
different releases never share an entry. A loaded page does not learn of a
data swap by itself: every later response's `X-Data-Version` is compared
with the loaded one (`serviceStatus.ts`), and a difference shows a polite
"different data release — reload" notice. (Before Phase 5 the docs said the
key invalidated "by construction"; that only held after a reload, and only
with a globally unique data version — audit F06/F27.) The statistical
implementation is tracked the same way (review round 2): the page's `/meta`
`analytics_version` is compared with every later `X-Analytics-Version` and
with every result's own `analytics_version`, so a release that changes only
`ANALYTICS_VERSION` shows a notice in its own words ("a different version of
its statistical methods"). The cache key keeps the page's versions; a result
of another release or implementation is not hidden by it but announced by
the notice (results no longer list their `analytics_version` themselves:
the methodology panels and exports that did were removed in the 2026-10-22
design review; the About page names the page's). The notice offers
"Reload page" only when a reload would load that release: when the snapshot
pointer, read again with `no-cache`, now names it, or, without a usable
pointer, when the site's own `/api/v1/meta` (also `no-cache`) already
reports it (`snapshot.ts reloadLoadsVersion`). That is what a reload reads:
through the site the edge Worker answers a plain `/api/v1/meta` from its own
deployed snapshot, not from the API, so "no snapshot loaded" does not mean
"the reload gets the API's release" (review round 2). During a release switch the API serves
the new release before the deploy job publishes the new snapshot (ADR-013
step 8); every page load, a reload or a new tab alike, then reads the old
snapshot, so the notice instead says the service is switching releases,
that new results already come from the new one and that reloading does not
change that yet, with no button (review round 1). While it says so, the page
reads the pointer again every minute (only while the tab is visible; a
static file, never the Worker or the API), so a tab left open through the
switch offers the reload within a minute of the deploy job publishing the
new snapshot.

Analyses are retried automatically only in the cold-start cases below;
superseded requests are aborted via TanStack Query's signal, and stale
responses cannot overwrite newer ones because every spec is its own key.
A failed background refetch never unmounts the controls or hides a displayed
result: pages show a page-level error only while nothing is loaded (F26),
and "Try again" refetches every failed query (F63). Where only the list of
filters failed, the chart stays, and the controls offer their own "Try again"
(review round 7). The activity
picker fetches a failed activity list or preset list again when it opens
and from its own "Try again" (review round 2).

## Cold start, retries and service states

The free API host sleeps when idle and takes about a minute to wake
(ADR-011). The client therefore treats a slow or failing start as a wait,
not an error (`resilience.ts`, audit F11, F12, F64):

| Failure | Metadata GET | Analysis POST |
| --- | --- | --- |
| No answer / connection error, `service_waking`, `upstream_unavailable` (incl. any non-JSON 5xx page), other 502/504/52x | retried until 150 s have passed | same |
| `upstream_unavailable` whose `details.reason` is `origin_timeout` (a Cloudflare 524) or `broken_response`: the API may have taken the analysis | retried until 150 s | retried **once** (it joins the running computation or hits the API's cache), never re-sent for the whole budget |
| `overloaded` (also the edge's mapping of uvicorn's own connection-limit 503), `database_unavailable`, a 503 with an unknown code | retried until 150 s | retried **once** |
| `rate_limited` (429) with `Retry-After` | retried until 150 s | never (visitor decides) |
| `rate_limited` with `details.budget: "prefix"` (the edge's per-network daily allowance, waiting until 00:00 UTC) | never | never |
| client time-out (60 s per metadata attempt, 150 s per analysis) | retried until 150 s | never |
| anything else: every other 4xx, `analysis_timeout`, `data_version_mismatch`, `data_not_loaded`, `schema_not_initialized`, `daily_capacity_reached`, `database_paused`, `capacity_paused`, `api_paused`, `capacity_unavailable`, `edge_daily_limit`, an incompatible API, being offline | never | never |

Every wait honours `Retry-After` (at least 1 s); without it the backoff is
1, 2, 4, 8, 8, … s. A retry is not started when its wait would end after the
150 s budget. Being offline (`navigator.onLine` false) is not a cold start
and is not retried; a query started offline runs too (`networkMode:
"always"`), so it fails at once with "check your internet connection"
instead of pausing silently.

**Waking notice.** "Waking up the analysis service — free hosting sleeps
when idle; this can take up to a minute." appears when a metadata request
has been pending for 3 s, while an attempt has just failed as "waking" (or
with `database_unavailable`, a database resuming), or for up to 90 s after
the edge's prewake said the origin is waking, while an API call is pending.
Both time limits are decided by their own timers firing, never by
re-reading the clock in the timer (`serviceStatus.ts`): Firefox reduces and
jitters the precision of `Date.now()`, so a 3 s timer can read 2999 ms, and
the earlier re-check then left a Firefox cold start without its notice
(found by the first Firefox E2E runs).
It lives in a persistent `<output>` (polite live region) at the top of the
page, never moves focus, and comes with no progress bar — the service
reports no progress, so none is invented. A shared link whose analysis is
still waiting for `/meta` says "Preparing the analysis…", never
"Calculating…": no analysis has been sent yet.

**Prewake.** On user intent only — entering “Make a chart”, a first change of
the controls beside a chart (review round 7), or opening an analysis the static
snapshot does not hold — the app sends `GET /api/v1/wake`
(fire-and-forget, at most once per 10 minutes) so the host's spin-up
overlaps with the time spent building a spec. The edge Worker answers it
without touching the database. It is only sent where that Worker exists,
which a deployed snapshot indicates; development and E2E never send it.

**Presentations** (`domain/presentError.ts`, F13). The codes of the v1
contract and of the edge have public-facing copy:

| Code | Presentation |
| --- | --- |
| `invalid_spec`, `validation_error`, `malformed_json`, `invalid_analysis`, `unknown_activity`, `activity_not_found`, `unsupported_analysis`, `insufficient_data`, `payload_too_large` | the request is the problem: the API's own explanation, "Change this chart"; a 422's `details.errors[]` (`{location, message, type}`) become one line per field, e.g. "measure: Input should be …" |
| `rate_limited` | "Too many new analyses in a short time" with a `Retry-After` countdown on "Try again" (the ticking seconds are hidden from assistive technology; the message states the wait). The edge's per-network daily allowance (`details.budget: "prefix"`) instead says that the network's new analyses for today are used up and that the limit resets at 00:00 UTC (in local time), with no countdown and no "Try again"; any other wait over 15 minutes names the local time it ends |
| `daily_capacity_reached` | the service's shared capacity for new analyses is used up for today; resets at 00:00 UTC, shown in local time. A shared allowance: the API sends `details.scope: "daily"`, the edge governor `"global"` or `"daily"`; a per-network daily denial is `rate_limited` with budget `prefix` (above). The governor's heavy-only cap (`details.budget: "heavy"`) instead says that today's long analyses (8 or more year queries: 8+ years, 4+ for a comparison) are used up while analyses of up to 7 years (3 for a comparison) still run, and offers "Change this chart" (review round 2) |
| `overloaded`, `analysis_timeout`, `capacity_unavailable`, `data_version_mismatch`, `service_waking`, `upstream_unavailable`, `database_unavailable`, `schema_not_initialized`, `data_not_loaded` | specific temporary-problem copy with "Try again" (honouring `Retry-After`); `analysis_timeout` also offers "Change this chart". `upstream_unavailable` follows `details.reason`: `connect_failed`/`circuit_open` "could not be reached", `origin_timeout` "did not answer in time", `broken_response` "broke off", `not_configured` "not set up"; only `platform_error` (or a non-JSON 5xx) says the hosting provider answered. `service_waking` and the waking-class `upstream_unavailable` are shown only after the 150 s budget, so they say the service has not answered for more than 2 minutes and that its free hosting may be paused, for example until next month, instead of promising a temporary problem: a Render suspension looks exactly like this until the owner sets the edge's pause switch (`api_paused`, below; [security.md R13](security.md#accepted-risks)) |
| `database_paused`, `capacity_paused`, `api_paused`, `edge_daily_limit` | **full-page** "paused" state: free hosting quota used up, when it resets, what still works (starter examples and earlier analyses), a link home. A date is named only when the service says when the pause ends (`capacity_paused`: `resumes_at`/`Retry-After`; `api_paused`: `details.until`); `database_paused`'s fixed `Retry-After: 3600` only paces retries, so its page names no date. The governor's monthly compute budget (`capacity_paused` with `details.budget: "cu_month"`) also pauses while usage runs ahead of its pacing line, often for an hour or two early in the month, so its page says the pause spreads the month's free allowance and names when it lifts (a local time within the day, else a date), not "nearly used up … until it resets" (review round 2). `api_paused` is the owner's pause switch at the edge: "The analysis service is paused", worded by `details.reason` (the host used up this month's allowance, the host suspended it, or maintenance), and "It is not known yet when it will be back" without a date (review round 2) |
| `not_found`, `method_not_allowed`, `unsupported_media_type` | a request outside the HTTP contract, which the page never sends on purpose: most likely a page and a service from different versions, so the copy says to reload the page; no "Try again" (the retry policy treats these as final) |
| `forbidden_origin` | through the site the Worker always adds the edge secret, so this means the API does not accept it: the copy says the site's connection to the analysis service is misconfigured, a problem in the deployment and not in the visitor's analysis, and what still works; no "Try again" |
| incompatible API | **full-page** state with a reload button; another major version is named, and a `v1` `/meta` in a shape this build cannot read says so instead of "works with v1, but the service reported v1" |
| no data loaded (a `v1` `/meta` with release `unloaded` or no years, as the API answers before the first load) | the `data_not_loaded` copy ("No survey data is loaded") with "Try again", not the incompatible-API page |
| no answer (`NetworkError`) | "could not be reached" or "did not answer in time", with "Try again" |
| any other code (`internal_error`, `malformed_response`, `unknown_error`, a code this build does not know) | one generic copy, "Something went wrong while making this chart … This is a problem with the site, not with what you chose." (review round 7), with "Try again" (honouring `Retry-After`) |

**Boot fallback** (F65). `index.html` ships a shell inside `#root` that React
replaces when it starts. If the hashed bundle never loads (a stale page after
a deploy, a network failure, blocked scripts), the shell stays and
`public/boot.css` — unhashed, so it still loads — reveals "American Time Use Explorer did
not start" with a reload link after 10 s. CSS only: no inline script or style,
so the strict CSP is unchanged.

## Static snapshot

Each deploy publishes, next to the SPA, the exact API responses for all
metadata and about 160 prewarmed analyses (ADR-011, tier L0). Static files
never invoke the edge Worker, so they keep working when the API sleeps, when
a quota is exhausted, and when the Worker's daily allowance runs out.

```text
/snap/current.json                  no-cache pointer: snapshot_id, data_version, api_version, …
/snap/<snapshot_id>/manifest.json   immutable: { get: {"/api/v1/meta": file, …}, post: {k: entry}, files: {…} }
/snap/<snapshot_id>/get/…, post/<k>.json   exact API response bodies
```

`snapshot.ts` loads the pointer once per page. Missing, not JSON (the SPA
fallback answers a missing file with `index.html` and a 200), for another
API major version, or malformed → no snapshot, everything goes to the API.
Otherwise GET metadata listed in `get` comes from the snapshot, tagged with
the snapshot's data version. An analysis is served from it when `post` lists

```text
k = sha256_hex(path + "?" + query + "\n" + body)   (WebCrypto, UTF-8)
```

for the exact bytes the SPA would send — the same key the edge cache uses.
The result's analysis key is then the manifest's `analysis_key`. The manifest is always consulted first; files are never
probed. Any failure reading a listed file falls back to the API, and so does
every analysis on an origin without WebCrypto (plain http other than
localhost), where the key cannot be computed. `snapshot_id` is
`<api build[:12]>-<sha256(data_version)[:16]>` (`scripts/build_snapshot.py`).

The host answers a missing `/snap/<snapshot_id>/…` file with `index.html`
and the snapshot's one-year `immutable` Cache-Control, because `_headers`
rules match the request path, not the file that answers (observed under
`wrangler dev`, whose asset worker is Cloudflare's; review round 1). A
browser that asked for a file of a snapshot that was not deployed at that
moment — a tab left open across a deploy — would keep that HTML for a
year, also after a rollback deploys that snapshot id again. So a manifest
or data file whose body is not JSON is fetched once more with `cache:
"reload"`, which bypasses and replaces the cached copy, before the request
falls back to the API. The pointer is `no-cache` and is never re-fetched
this way.

`scripts/snapshot-requests.mjs` prints the request list the snapshot builder
(`scripts/build_snapshot.py`) sends, as `[{name, path, body, key}]`, with
`body` already serialized by the SPA's own `stableStringify` (send it
unchanged) and `key` as above. The specs come from `domain/prewarm.ts`:
the home page's starters, and the sleep estimate it linked until design review
round 7 (`EARLIER_STARTERS`: published links keep their bytes); for the
starter split by sex, each group's point-estimate trend and its 2020
partial-year estimate, in the bytes the split-trend page sends
(`splitTrendSpecs`; design review round 4); then — built by the analysis
builder's own `toRequest`, so the bytes match what visitors send — every
preset under every measure, a full-period trend per preset and per tier-1 category, a
latest-year estimate per tier-1 category, men vs women per preset and per
tier-1 category, each preset in 2020 under the pandemic weights (a
trend's partial year; 2019 under them went with "More options" in design
review round 5), the home page's whole day (`dayChartSpecs`; design review
round 7: thirteen latest-year estimates, `variance: "none"` as no bar shows an
interval, and for the twelve bars that open a chart its full-period trend
and that trend's 2020; without the trends stored, opening a bar took 14–29 s
on the local API), and each starter as the controls send it when it is asked for again (every default stated; for the two comparison starters
these bytes are otherwise in no list; review round 2) — 157 for the
2003–2025 release. Since review round 6 the children-at-home starter names
its groups “With children at home” and “Without children at home” (D10):
its bytes changed with them, so the snapshot each deploy builds holds the
new entry. Two passes:

```bash
node scripts/snapshot-requests.mjs --meta meta.json --activities activities.json
node scripts/snapshot-requests.mjs --canonical responses.json   # [{path, response}] of pass 1
```

The second pass prints each estimate/trend response's canonical `spec`: the
result page rewrites its URL to that spec, so share links copied from a
prewarmed result send those bytes. Needs Node ≥ 22.18 (it imports the SPA's
TypeScript modules directly).

## Shareable analyses

An analysis is fully described by `(operation, request spec)` — the API is
stateless. The URL encodes exactly that:

```text
/analysis/<operation>?spec=<base64url(UTF-8 JSON, keys sorted)>
```

- Changing the controls never touches the URL; pressing **Update chart**
  commits one history entry, and only for another chart than the one drawn.
- Opening a share link: decode → structural validation (nonsense links get a
  friendly error page) → POST → render. Refresh reproduces the analysis.
  Every field the page shows must have the JSON type the page reads it as,
  population values included (`has_household_children` a boolean, ages and
  `region` finite numbers, the diary dates `YYYY-MM-DD`, the rest strings):
  the API reads `"no"`, `"false"` or `"0"` as `false`, which the page would
  have labelled "with children at home", a string of digits as a Unix
  time, and a `1e400` the page shows arrives as `null` (review round 4).
- **Canonicalization:** after a successful estimate/trend run, the page
  rewrites the URL (history *replace*) using the API's canonical `spec` from
  the response, and seeds the query cache under the canonical key so the
  rewrite never refetches. Equivalent requests (differently ordered years or
  code lists, expanded presets) therefore converge on one canonical link —
  the same equivalence the backend's `X-Analysis-Key` hashes. Compare
  responses carry no single top-level spec, so compare links keep the
  sorted-keys request encoding.
- `X-Analysis-Key` is kept with each result as the analysis's
  deterministic identifier (no longer displayed since the methodology panel
  was removed); the spec in the URL is what reconstructs it. The key covers
  the data release, so it changes after a data swap; a result from the
  static snapshot carries the key recorded when the snapshot was generated;
  and a cross-origin API must expose the header (CORS
  `Access-Control-Expose-Headers`) or the result has none.
- A trend **split into groups** adds `&split=<dimension>&groups=<keys>`
  beside the spec (`urlSpec.ts parseSplit`; keys as `compareGroups.ts`
  names them, e.g. `sex` with `male,female`, `age` with `15-24,65%2B`). The
  spec stays exactly the API request; the page runs one point-estimate
  trend per group (`seriesSpec`: the group's filter in place of any on the
  same dimension, `variance: "none"`, about a tenth of a replicate trend's
  time) and does not rewrite such a link to a canonical spec. A malformed
  split is an invalid link; a split the release's population metadata does
  not offer is refused with its own message.
- The controls beside a chart are set from its spec
  (`features/builder/drawnChart.ts: controlsFor`, over `state.ts: fromRequest`)
  whenever another chart is opened: a link, Back or Forward. The page's own
  rewrites of a link, and “Update chart” itself, leave them as they are
  (review round 7).
- `/explore` is one more address of the same page: the first chart (sleeping,
  every year), under the heading “Make a chart”. Its URL stays `/explore`, and
  “Copy link” copies the chart's own. `/explore?op=…&spec=…`, where “Change this
  chart” led until review round 7, is rewritten to the chart's own link; one
  that cannot be read shows the first chart with a note that says so.
- **No short links** ([ADR-016](adr/ADR-016-short-share-links.md)): they
  would need server-side state — a store the edge Worker must reach to
  resolve every link, written from the same 1,000-writes/day KV quota as the
  result cache — whereas a long link keeps working on static files alone.
  Deferred; stateless compression of the spec is the first step if length
  ever matters.

## Exports (removed)

Result pages offered **Download CSV** and **Download JSON** from Phase 5
until the design review of 2026-10-22, which removed them with the
methodology panel and the exact-value tables: the site is for reading
charts. Every number a result shows still comes from the API response
unchanged; the API itself (and `docs/api.md`) remains the way to get exact
values and standard errors.

## Statistical presentation rules

- **2020 in a trend is a partial-year point** (design review of
  2026-10-22, amending ADR-004/ADR-010 for the explorer). The multi-year
  weights have no 2020, so the page sends a separate, explicit request for
  2020 alone under the pandemic weights (`features/results/partial2020.ts`:
  built from the trend's canonical spec, as the builder writes that
  estimate, with the preset's name — so the snapshot's prewarmed "pandemic
  weights" entries answer a preset's), one per line of a split trend. The
  answer is drawn as a **hollow point**, called “partial year” in the
  readout and the screen-reader table, with a note in the small print. The
  line does not run through it: since design review round 4 the steps to
  and from it are a thin dotted connector (`segmentPieces`), so a 2020 that may
  not compare exactly is not drawn as an ordinary year. The note is the
  owner's wording: “2020 (hollow point) data was not collected for the full
  year”; when the survey paused, and what the dotted lines are, is on the
  About page. If that request fails, 2020 falls back to
  the gap below.
- `estimate: null` (any other unavailable year, e.g. no respondents in a
  group) renders as a labeled gap band (“No data”); the line never crosses
  it, nothing is interpolated, and the chart's small print says why, with
  the API's reason in plain language — never zero.
- **The site sets the weights and the interval** (`analysisSettings` in
  `features/builder/state.ts`; design review round 5, which removed “More
  options”): every analysis asks for a 95% confidence interval from the
  replicate weights, under the standard multi-year weights — except an
  estimate or a comparison of 2020 (alone, or combined with 2019, the only
  other year they cover), which uses the pandemic weights and says it is a
  partial-year estimate. A trend always uses the multi-year weights; its
  2020 is the separate request above, and it says so on its chart, not in
  the controls (review round 4). A shared link written with other settings
  (90% or 99%, no interval, 2019 under the pandemic weights) runs under the
  site's and its URL is rewritten to say so (`withAnalysisSettings`); a
  setting the link leaves out counts as the API's default, so a link
  already under the site's settings — a home-page starter's — keeps its
  bytes and its snapshot entry. Several years combined is no longer offered
  in the controls; a link that combines years shows them under “Years to
  combine”, with “Use one year instead”, and 2020 combines only with 2019.
- **Filters are opt-in** (`PopulationFields`): “Everyone age 15 and over”
  until one is added from “+ Add a filter”, which offers only sex, age,
  employment, education, children in the household and day of week. Region,
  state and diary dates are never offered; a shared link that sets one (or
  a dimension the API adds later) still shows it as a row with a remove
  button. A row stays while it is edited, even when cleared. Age is offered
  as the comparison's bands ("25–34", "65 and over") with "Other range…"
  for two ages of one's own; a link's range that is no band opens as
  "Other range", so it shows (review round 4).
- **Activities under plain names**: the BLS definition qualifier (“(BLS
  table A-1 definition)”) is never shown — not in the picker, the headings
  or the sentences (`activityName`); where two presets would read the same
  (“Eating and drinking”), only the BLS-table one is offered
  (`offeredPresets`). The “n.e.c.” catch-alls and the “Data Codes” category
  are not offered in search or browsing (`isOffered`), nor is a category
  left with nothing else (0399); a selected category still includes them,
  and counts name the activities a visitor can see.
- **Activity names in plain words** (review round 4, `plainActivityName`):
  the survey's abbreviations spelled out (“HH” → “household”, “&” →
  “and”), Title Case as sentence case, and a few top-level categories under
  plain names keyed by the survey's exact name (“Volunteer Activities” →
  “Volunteering”); only letter case and those abbreviations change, and the
  request keeps the survey's own name. Search matches the survey's names,
  their plain forms, the presets' names and everyday words (`synonyms.ts`:
  “tv” → Watching TV, “chores” → Housework; review round 7 added words such
  as “shower”, “walking the dog”, “doctor” and “insomnia”), presets first, and among them
  a word that starts with the search before one that only contains it
  (review round 6: “work” listed Housework before Working). In the open list, the
  popular choices — the presets and four top-level categories (volunteering,
  sports and exercise, caring for household members, shopping) — are a name
  and a drawing each; what they cover is said in the search's results (the
  owner's choice). Under the closed menu there is
  nothing (the owner's choice), except that a link's own selection of codes
  still says how many it is (“3 codes, 1 excluded”; R14); a catch-all
  a preset lists itself (“Working, n.e.c.*”) is counted in “and N more”,
  never named (`included`; review round 6). A search that finds nothing
  says what the box finds and that the site has no results by state or
  city, and offers “Browse all categories”.
- Confidence intervals are shown on trends and comparisons, always by their
  name, “95% confidence interval” — never as a “likely range”, which a
  confidence interval is not (review round 5): the trend's shaded band, the
  comparison's whiskers and its difference's interval. One number shows none
  (the owner's choice): not in words, not on its figure and not in its
  cautions, and the API's note on an interval cut off at 0% or 100% is left
  out there (`withoutIntervalNotes`). Its request still asks for the
  interval, so earlier links, the snapshot's entries and a trend's 2020 stay
  the same request. The small print's key to the band or whiskers is their
  picture and “95% CI” (the owner's wording). The site does not spell the
  abbreviation out: the About page did (“How sure are the numbers?”: the
  method's coverage over repeated samples, sampling error only) until the
  owner removed that part. A trend split into groups draws no bands (it requests
  point estimates; a replicate-weight trend per group would cost about ten
  times as much, and two to six bands overlap). Readouts (tooltips) say values
  only.
- **A figure from few diaries says so** (review round 6, the owner's
  decision D7; `fewDiariesNote`, `fewDiariesTrendNote` in `domain/notes.ts`):
  under 100 diaries behind an estimate, a comparison's bar or any trend
  point (the API's `n_respondents`; nothing is computed from it), a caveat
  reads “Only 13 people's responses are behind this figure, too few to rely
  on.”, adding, when none of them did the activity, “None of them did this on
  their diary day.” A comparison's bar, which has its interval, says
  “diaries” and also that the interval can understate the uncertainty, and
  why it is 0 to 0. “Time among those who do it” is an average over only
  the people who did the activity, so since review round 7 its caveat and
  its small print count those (the API's `n_participants`; `behind`):
  “Only 11 of the people surveyed did this on their diary day, too few to
  rely on.” and “Based on the 11 people, of 6,146 surveyed, who did this on
  their diary day.” (dancing in 2025 had read “Based on 6,146 people's
  diaries” with no caveat). A one-year estimate or comparison then links to the
  same analysis over the latest three years combined, leaving out 2020 —
  or 2019 with 2020 for 2020 (`combineYearsLink`, under the site's
  settings): the remedy the controls no longer offer. A click
  is a request (combined years are not prewarmed); viewing costs none.
- API `warnings` always render visibly, in plain language
  (`domain/notes.ts`): caveats about the particular result (pooled years,
  the 2020 weighting — “2020 is a partial year. These figures cover only
  the weeks the survey ran normally…”, without “weights” since review round
  6 — a truncated interval, filter caveats) in the “Keep in mind” warning
  style, inside the result's card between the chart and its small print
  (review round 6: below the card they followed the source line) — or, for
  an estimate of zero because nobody surveyed did the activity, before the
  figure (review round 7). Such a zero has a caveat however many people were
  asked (“None of the 2,597 people surveyed did this on their diary day.”;
  `fewDiariesNote`), as
  nothing else on the page says what it rests on. Four notes are never
  shown, being true of every result of their kind and saying nothing about
  this one (`shownWarnings`): that activity codes are harmonized across years
  (review round 5), that a difference's standard error uses per-replicate
  differences (review round 7), that education comes from an earlier
  interview, and that a weekday's or a weekend's figure is the average such
  day (the last two are the owner's choice). The About page has the
  last two. A warning the module does not recognize is shown verbatim.
- **The small print** (`ChartFootnote`), in order: the key to the band or
  whiskers; any gap or partial year; what the result covers; the names a link
  chose (R14, below); the number of diaries behind the figures on a line of
  its own (“Based on 6,146 people's responses.” under one number, the owner's
  wording; “Diaries behind each bar: Men
  2,922 · Women 3,224.”); then the source line, exactly as the owner wrote
  it, with the graph's author: “Source: American Time Use Survey, U.S.
  Bureau of Labor Statistics. Graph by Nathan Nguyen · X: @NathanDNguyen”
  (`SourceLine`, also under the home page's chart; review round 5; since
  review round 6 the count no longer splits it, and “X: @NathanDNguyen”
  never breaks across lines). The site has no footer (the owner's choice): the
  About page says that this is not an official BLS product, and names the data
  release and the versions.
- **What a result covers** (`coverageNotes`, review round 7), one short line
  of the small print, each part only where it applies: that children at home are anyone under 18
  in the household, not only the person's own; that “Share who do it” is the
  share on an average day, not the share who ever do it; and that commuting
  among those who commute is the whole day's travel, there and back. It does
  not say what an activity includes (the owner's choice).
- Formatting precision policy (`utils/format.ts`): durations as h + m
  rounded to the minute, a whole hour as “9h” and axis ticks in the same
  form (“9h”, “9h 10m”, never “9h 00m”; review round 4), a negative one
  signed once (“−8m”, an interval's lower end for a small group; review
  round 6: it read “-1h -8m”); every line in the
  compact form (“Difference: 23m more a day for men (95% confidence interval: 14m to
  33m)”; review round 6: “3 hours 28 minutes … 184 to 233 minutes”), with a
  decimal of a minute only when both ends would otherwise read the same
  (detailed form: one decimal of minutes); axis tick labels with the fewest
  decimals at which each is its tick's exact value (review round 6: a
  phone's 2.5% steps read “3%” and “8%”), and a count's line end in the
  axis's short form (“277.7M”, never cut off);
  percentages one decimal (small nonzero values keep two significant digits
  rather than collapsing to “0.0”); SEs/CIs in the estimate's own scale and
  precision; a **difference** of two proportions is formatted in percentage
  points (pp), matching its SE — never as “%”. Confidence levels keep every
  digit (0.975 is “97.5%”, 0.999 “99.9%” — never rounded to another level)
  wherever a result names its level. Raw API values are never mutated in
  state.
- Filters are never active yet invisible. A comparison's filters for both
  groups sit under “Both groups”, one row each when set (from a link, or
  carried over from an estimate or trend), and the result names them in its
  “Both groups: …” details line under the heading (review round 3).
- Labels a link chose are set against what was computed (R14 in
  docs/security.md; `definitionNote`): a comparison whose group names are
  not the plain description of their filters says “Groups compared: <name>
  (<filters>)” in the small print — a plain description from before review
  round 6 (“With household children”) still counts as one
  (`isPlainGroupLabel`, the owner's decision D10) — and an activity name that is neither a
  preset's own (the selection exactly that preset) nor the survey's own
  name for its one activity code names its codes. The builder writes only
  those names, so since review round 5 its links carry no such note; the
  survey's names come from the activity list, read from the snapshot on
  the result page.
- Result headings (`resultHeading`) are the first lines of the chart's own
  card, so that a cropped picture of the card says what it shows and whom it
  covers (review round 7). The title says what the chart shows, never what
  it found: a sentence that answered the chart's question stood under it
  from review round 4 until the owner chose simpler titles. It is the
  activity's plain name and a comparison's two
  groups (“Housework: with and without children at home” where those are the
  builder's own two groups, “Sleeping: Men vs Women” otherwise); the details
  line is the statistic, the people and the years, once each: “Average time
  per day · Americans age 15 and over · 2003–2025”. A split trend names what
  its groups differ in (“Average time per day by education · …”), as its
  legend names the groups. Where the groups are ages, which need not cover
  everyone aged 15 and over, the people are “Americans”.
- One card (`.result-card`) holds the page from loading to answer, so the
  heading a click has focused stays in place. “Copy link” is at the card's
  top right, and under the card on a phone (`useNarrowScreen`: the order in the
  page, not only on screen, so the keyboard meets it there too), where an
  estimate's “See every year, 2003–2025” leads it. Where the title would have
  less than 19rem beside the buttons, they go on a line of their own; “Link
  copied.” appears under its button, so nothing moves.
- “What's included”, beside “Copy link” on every kind of chart, opens a panel
  at the page's right (the whole screen on a phone) that lists every activity
  the chart's category is made of, in the survey's groups (`ActivityContents`;
  the owner's choice of three designs). `contents.ts` reads them from the
  activity list by the API's own rule (a code selects what is under it, less
  what is excluded), so a preset's trips are listed and a link's own codes are
  too. It names the catch-all codes the picker leaves out, as “Other”: their
  time counts. It is not offered for a single activity, and asks the API for
  nothing: both lists are ones the page has already loaded. The panel is the
  browser's own modal `<dialog>`: the focus stays in it and goes back to the
  button, and Escape, its button, a click on the page behind or Back closes
  it.
- Words on a result read as English (review round 4): the population as
  people (`peoplePhrase`: “Americans age 15 and over”, “women ages 25–54”,
  “people with children under 18 at home”), “men” and “women” everywhere,
  the filter's choices included. A comparison's groups are named as people in
  its difference line only when a group's label is exactly the plain
  description of its own filters; any other label, a link's included,
  follows “for” as written (R14). Descriptive wording only: no causal claims,
  no significance language.
- One number is read as a phrase, “9h 2m per day, averaged over everyone” (an
  average over everyone is low for what few people do in a day), over its
  figure, which takes the card's width. It stood beside the figure, over its
  interval, until the interval went. Where most people surveyed did none, a
  line under the figure links to the same analysis as “Time among those who
  do it” (`participantsLink`): a click is one request, viewing costs none.
- A comparison's difference is stated in one data line under its bars
  (`describeDifference`), naming the larger group once and reading its 95%
  confidence interval from that group's side (review round 6):
  “Difference: less than a minute more a day for people with children under
  18 at home (95% confidence interval: 4m less to 4m more)”, “… 0.4
  percentage points higher on weekdays (95% confidence interval: 0.9 lower to
  1.7 higher)”.
- Each result is one chart (2026-10-22 design
  review, after the earlier Shiny app): an estimate's figure puts it in
  proportion (a duration as a stretch of a 24-hour day, a rate as dots
  among a hundred people, five rows of twenty, or ten of ten on a phone, a
  count against the whole population); the
  comparison chart is a bar chart from zero (`ComparisonChart`, HTML rather
  than SVG so labels wrap and text keeps its size), with values beside the
  bars; the trend chart draws at its container's measured width
  (`useElementWidth`), with clock-like ticks ("5h 10m"), ringed points and
  its latest value labeled at the line's end (hidden while the readout
  shows that year; the right margin fits the label, so none is cut off,
  and is given back to the plot when no label is drawn — review round 6).
  Year labels (`yearTicks`) are each year of a short trend and round years of
  a longer one, 2005, 2010, 2015, 2020, and always the last; a round year
  gives way where it would touch the last (review round 7: they counted from
  the first year, 2003, 2007, 2011…). A single line's points are drawn where
  they have 18px each, and otherwise only at partial years, the last year and
  the year under the cursor (review round 7: on a phone 23 rings nearly
  touched and hid the line). The scale fits the data and need
  not start at zero, which its axis labels show; a
  note under the chart, and the About page's “Reading a chart”, said so too until
  the owner removed them. A duration under an hour also draws the first hour of the
  day enlarged under the day bar (review round 6: 7 minutes was a sliver). A
  trend split into groups draws up to six lines, each
  its own colour and dash pattern (the series palette in `global.css`,
  validated together for colour-vision deficiency; no pattern is dots, which
  mean the steps to and from 2020: review round 7), with a legend above the
  chart and a readout listing every group at the year under the cursor.
  Since review round 4 its lines carry points only at their ends (and
  partial years, and the year under the cursor), 2px on a phone, and with
  up to four lines and room for them each line's end is labeled with its
  group and latest value — unless two labels would touch, when the legend
  alone names them (labels are never nudged off their lines).
- The controls ask a comparison for one “Compare by” dimension and two of
  its values (`CompareGroupsPicker`; group names are the values' plain
  descriptions); “Custom groups…” opens the two full group editors, and a
  link whose groups are not one such choice opens there. The
  two values stack under “Compare by” at full width (review round 4: beside
  it, on a phone, they shrank to 82px), and so do the two custom groups. A
  trend's split has the same choices under “Separate lines for” (“Nothing (one
  line)”, “Men and women”, …).
- **One page for a chart and its controls** (`ChartPage`; review round 7:
  every follow-up question meant leaving the chart for a page of its own). The
  controls are a 280px column and the chart is beside them, both on one
  1280×800 screen; the chart stays in view while longer controls scroll. Under
  56rem (`useStackedControls`) the chart comes first, under a line that says what
  it shows, with “Change” leading to the controls below it, two fields to a
  line on a tablet.
- The controls (`ControlsPanel`) ask for the kind of chart (“Over time”, “One
  number”, “Two groups”), “Activity”, “Who”, “Separate lines for”, “Show” (the
  statistic) and “Years” (one year for a number or a comparison; a trend's
  first year offers the years up to its last, and its last the years from its
  first on, so a range cannot run backwards — review round 6). There is no
  “More options” (review round 5): the weights and the interval are the site's
  (above). Request bytes are unchanged (`toRequest`), except that an activity
  that is exactly a preset is sent as that preset, which the snapshot holds
  (`stableActivity`).
- Nothing is sent until “Update chart”: a chart nobody has asked for before can
  take over ten seconds and counts toward the daily limits. Until then a line
  under the button says “The chart doesn't show this yet.”; pressing it for the
  chart already drawn sends nothing and says so.
- `/explore` opens on the first chart, not on an empty form. It is the default
  trend of the sleep preset, with its 2020 point: both are in the snapshot, so
  the page still makes no API request but the prewake
  (`serviceStates.test.tsx`).
- The activity list (`ActivityPicker`) needs more room than the column, so it
  opens over the chart; it closes on a choice, Escape, a click elsewhere or
  Tab past its end. Below the chart it opens in the page instead. The owner
  chose its design from three mockups (boxes inside boxes, names on two lines
  and a scrollbar within the list looked cramped): ten popular activities as
  tiles, five to a line, two on a phone and one on the narrowest screens,
  with the one chosen now filled (`aria-current`), over the seventeen
  categories by name alone, in three columns. A category opens in the list's
  place (`ActivityCategory`): “Everything in household activities” first,
  with what that covers (`plainWords.ts`), then its groups, each chosen whole
  or opened for its activities. A group of one activity does not open (search
  finds that activity); a category's only group, and the one that holds the
  current choice, are open from the start. The focus goes to the category's
  heading, and back to its button from “All activities”. The drawings are
  inline SVG of our own (`ActivityIcon`; a preset without one gets a clock).
  The tiles are one of each pair of near-twins (“Housework”, not also
  “Household activities”; “Working (main and other jobs)”, not also “Working
  and work-related activities”; search finds both).
- On a touch screen or a phone every button, menu and field is at least 44px
  tall (review round 7: they were 33 to 35px).
- The site's name is “American Time Use Explorer” (`domain/siteName.ts`, and
  `index.html` for the title before the app starts and the name a shared link
  shows). It was “ATUS Explorer” until design review round 7 (decision 3): the
  abbreviation meant nothing to a newcomer. It stands in the header, the page
  titles and the About page; messages say “this site”. Where the menu leaves too
  little room the name takes two lines, so the header stays one row. The web
  address, the repository and the API's title keep “ATUS”, and so does the About
  page for the survey, after its full name.
- One word for what the site makes: “chart” (review round 6, the owner's
  decision D8): “Make a chart” (the heading and title of `/explore` and, since review
  round 7, the menu's link to it and the home page's button: the menu said
  “Explore” and the button “Make your own chart”), “Update chart” (“Show chart”
  until review round 7), “Change this chart” (the controls' heading beside any
  other chart, and the button that leads to them on a phone and in the
  request-problem panels), “Each
  chart gets its own link to share.”, “Getting the chart ready…”, “Chart
  ready.” (the live region). “Analysis service” still names the server in
  the technical states, and “new analyses” the quotas.
- A result page's other states (review round 6): a link that opens no chart
  is a calm card — “This link doesn't open a chart”, the likely cause for a
  link cut off when it was copied (a base64 or a JSON that ends early:
  `CUT_OFF`), “Make a chart” and “Home” — and so is Not found; a link
  written with settings the site no longer uses says so above its chart
  (“This link was made with older settings. It now uses the site's current
  ones, so its numbers may differ slightly from when it was shared.”,
  carried in its history entry across the rewrite).
- A shared link's preview (review round 7: posted on X, a link had no
  picture and the site's name for a title) is the same for every link, as
  the site is one static page: the tags in `index.html`, titled “How
  Americans spend their time”, and `public/share-image.png`, the site's own
  sleep trend at 1200×630, drawn from the running site by
  `scripts/share-image.mjs` (its numbers are the API's; draw it again with
  each survey year). There is no `og:url`, which would make every chart's
  link one page to the sites that show previews. X wants the picture's full
  address, which only a deployment knows: `SITE_ORIGIN` at build time
  (`src/deploy/shareImage.ts`; docs/deployment.md). A build without it keeps
  the path.
- The home page's starter cards preview their answers from the static
  snapshot only (`snapshotAnalysis`): a home page visit never wakes the
  analysis service or spends its quota, and without a snapshot (development)
  the cards show their questions alone. A trend's card crosses 2020 with the
  charts' dotted link (its partial-year estimate is in the snapshot too). Its
  line has no axis, so the first and the latest year's figures stand under it
  (for the split one, in a row per line), and its height stands for at least a
  fifth of the highest value (`LEAST_SPAN`), so a small change stays small. The
  cards carry no icons: they repeated the picture beneath them (review round 7).
- The home page ends with those cards: the owner had “Good to know” removed.
  Four cards
  stand in a row, two and two under 70rem, one on a phone. On a screen taller
  than the page they grow into the room, up to 27rem.
- So does its chart, **where an average day goes** (`DayChart`; review round
  7, in place of a trend of household activities by sex, now the first
  starter card): thirteen bars, longest first with “Everything else” last,
  whose three longest make the answer above them. Each is an API estimate of
  its own, none worked out from the others, and each but the last opens its
  trend. The parts (`domain/dayParts.ts`) hold every activity code exactly
  once (a test checks the survey's list), so the unrounded figures add up to
  24 hours; the small print says so only when they do, and a day with a part
  missing is not drawn. The chart sits beside the headline on a wide screen,
  with the words a little above its middle. On a phone it comes last, after
  the title, one sentence and the button, so the button and the first bars
  are on the first screen. Its room is held while its figures load
  (`DayChartSpace`), so the words beside it do not jump. Without a snapshot it
  is not shown.
- **The About page shows as much as it says** (the owner's request: it was a
  wall of text). Each part is a few sentences beside a figure, under them on a
  narrow screen: a day's diary added up, how the sample is spread over the
  week, the days of 2020 with diaries, and one set of ten people counted by
  each statistic. The diary and the ten people are invented and say so in
  their note; the week and 2020 are the survey's design and calendar, and
  name the User's Guide's section. No figure holds an estimate, so the page
  asks the analysis service for nothing but its metadata. The figures are HTML
  and small SVGs, each with its meaning in text or an `aria-label`. The links
  under the title are plain `#part` links to headings that take the focus. The
  owner had three parts removed: confidence intervals, reading a chart, and
  privacy.
- Nine of the parts have names of the site's own (“Chores and cooking”,
  “Shopping and services”). `isBuiltInActivity` knows them by name and exact
  codes, so a chart opened from a bar carries no note about survey codes.
  The controls name it the same way, and say how many codes a link of another
  name leaves out. The same name on other codes is still a link's own name (R14).

## Accessibility

- Semantic landmarks, skip link, labeled controls, `:focus-visible` styles.
- Activity search is a WAI-ARIA combobox (arrow keys + Enter, Escape);
  the categories, and the groups of an opened one, are plain lists of buttons
  (`aria-expanded` on what opens a group).
- The trend chart is an interactive widget: one tab stop, arrow keys move a
  cursor through years (including unavailable ones), announced via a live
  region; the comparison chart and the estimate's figure are `role="img"`
  with a data summary; a trend's every value is also in a visually hidden
  table.
- Loading states are `<output>` (status) elements; errors are
  `role="alert"`; group colors are always paired with text labels. The
  analysis page announces through one persistent polite region of its own,
  so its loading panel is a plain container there, and the waking state is
  announced by the site-wide notice alone: each state is read once, not two
  or three times (review round 1).
- Service notices (waking, data release changed) live in persistent
  `<output>` regions, so text added later is announced politely; nothing
  moves focus. A `Retry-After` countdown is visual only (`aria-hidden`); the
  alert's text states the wait once.
- "Try again" replaces the panel that holds it, so `useRetryFocus` moves
  focus to the page's heading (`<h1 tabIndex={-1}>`; on Home, the starter
  examples' heading) before the retry and, until it settles, back to the
  heading the page then shows whenever focus fell to `<body>` (review
  round 1). `/explore` keeps its "Make a chart" heading mounted in the
  loading and error states too, so focus stays on it while a retry runs and
  after one that fails again (review round 2). The controls' own "Try again"
  returns focus to the controls' heading.
- After an in-app navigation (a link, Back/Forward) focus moves to
  the new page's `<h1>` (`AppShell`), so the change of page is announced and
  the next Tab continues from it. "Update chart" beside the chart leaves the
  focus on its button, so the next change is a Tab away, and the live region
  names the chart that is ready ("Chart ready: Sleeping. Average time per day
  · …"); below the chart it goes up to the chart and focuses its heading
  (review round 7). Not on the first page of a visit, and not
  when the analysis page only replaces its query string with the canonical
  spec (review round 2). When a full-page state (a paused quota or API, the
  edge's daily limit) then replaces the page and its focused heading, focus
  moves to the state's own heading instead of falling to `<body>`
  (`useKeepNavigationFocus`; review round 4). A link to a part of a page
  (`/about#year-2020`) moves focus, and
  the view, to that part's heading instead, also on the first page of a
  visit, when the browser cannot scroll to a part not yet drawn (review
  round 6).
- Playwright runs axe checks (no serious or critical violations) on the five
  main screens, the About page, the waking state, the incompatible-API, paused-quota and
  edge-limit pages, the data-release reload notice, the
  `data_version_mismatch` and rate-limit panels, plus
  keyboard checks of the primary workflow and of every new state's action.
  WebKit on macOS follows Safari's default of tabbing only between text
  fields, so Tab-order checks are skipped there (`tabReachesAllControls`);
  the controls are still operated from the keyboard. WebKit on Linux (CI,
  and the container browsers below) tabs to every control, so the checks run
  there.

## Testing

```bash
npm test          # unit/component tests (Vitest + Testing Library + MSW)
npm run test:e2e  # 87 Playwright runs: 55 tests in Chromium desktop, 6 mobile,
                  # and the 13 @core journeys again in Firefox and in WebKit
                  # (one desktop test runs only in stack mode)
npx playwright install firefox webkit   # once, for the cross-browser projects
../scripts/e2e_in_container.sh --project firefox   # Firefox where it cannot launch
                  # natively (macOS 27): browsers in the official Linux image
```

The E2E counts are the tests declared in `e2e/*.spec.ts` and the projects in
`playwright.config.ts`, as `npx playwright test --list` prints them; the CI
test report gives the per-run counts.
`tests/deploy/test_docs_accuracy_r2.py` compares the comment above with that
listing wherever `frontend/node_modules` is installed.

- Unit: formatters, URL spec round-trips (including non-ASCII labels and
  malformed links), controls ⇄ spec conversion, lexicon index, API
  client error mapping (envelopes, non-JSON 429/5xx, `Retry-After`,
  `X-Data-Version`, time-outs, exact body bytes), the API base and build
  configuration, the API version check, the retry policy and budget (fake
  clock), the waking and data-version stores (including a `Date.now()`
  that reads short when a timer fires, as Firefox's does), every error code's
  presentation, the snapshot (hit, miss, SPA-fallback, unsafe manifest, key
  equal to Node's sha256), the prewarm list (equal to the builder's own
  output), `snapshot-requests.mjs`, `check-bundle.mjs` and `api-types.mjs`
  run as scripts (the last also against a real production build: no inline
  code, the `<meta>` CSP first, `_headers` shipped; and `generated.ts`
  reproduced byte for byte), the `_headers` reader (Cloudflare matching,
  joining and detaching rules), the site's actual header and cache rules and
  `vite preview` applying them, the “compare by” and “split by” choices and
  split links, the numbers in the About page's figures, and the boot shell (no inline
  script/style; replaced by React).
- Component: ActivityPicker (search/keyboard/presets/categories, the choice
  marked, and the list over the chart: focus, Escape, closing by itself),
  ActivityContents (its groups and names, closing), the controls beside the chart
  (`ChartControls.test.tsx`: what they send, what opening another chart sets), warning and
  error panels (incl. the `Retry-After` countdown), TrendChart partial-year and gap
  rendering and keyboard access.
- Integration (MSW, fixtures = captured real payloads): result pages render
  estimates, confidence intervals, figures, notes and small print; split trends
  (one point-estimate request per group, legend, no canonical rewrite);
  URL canonicalization;
  API errors; invalid share links; the race test (a slow superseded response
  can never overwrite a newer one); and, through the whole app shell, the
  Phase 5 states — a delayed `/meta` (waking notice after 3 s, focus
  unmoved), `service_waking` and busy-pool starts that recover by
  themselves, "Preparing" instead of "Calculating", the incompatible API,
  paused quotas and the edge limit as single full pages, rate limits,
  one-retry transient 503s, timeouts, the data-release reload notice,
  no metadata refetch on focus or reconnect after 30 minutes, background
  refetch failures, "Try again" for every failed query, prewake, and
  and snapshot-served metadata.
- New survey year (brief §15, `src/pages/newSurveyYear.test.tsx`): with a
  `/meta` (or a static snapshot) announcing a release 0326 with years
  2003–2026 and its own data version, and no code change, the year pickers
  (single, pooled, trend) offer 2026 and default to it, the default trend is
  2003–2026, the home page's starters, the About page, the "View … trend" link
  and the prewarm list use 2026, results are cached under the 0326 version
  tag, and a shared link through 2026 opens unchanged (under the 0325
  release it loses 2026, with the note). The 2020 rules still hold: the
  controls' 2020 note follows the year and the weights, a trend through 2026
  shows 2020 as its partial-year point, pandemic weights stay 2019–2020
  only.
- E2E (real API + fixture database via `scripts/e2e_backend.py`; every
  expected number hand-computable; production build served same-origin
  under the production CSP): the full first-time-user scenario, the
  comparison scenario, share-link reproduction in a fresh browser context,
  refresh, the 2020 partial-year point, error handling incl. backend-down recovery after the
  cold-start budget (page clock), a follow-up question asked beside the chart,
  axe checks, keyboard operation, mobile viewport (the chart first, then its
  controls; 44px targets); and the Phase 5 states with page.route: delayed `/meta`,
  incompatible API, a data release switch (reload notice), a
  `data_version_mismatch` 503, paused database, edge daily limit, rate-limit
  countdown, the boot fallback with the bundle blocked; the home page's
  whole day from a snapshot made for the test (`withWholeDay`: axe, a bar
  followed from the keyboard, and on a phone the button and the first bar on
  the first screen); a trend split by sex; a release announcing 2026 through `/meta` (the year controls
  and starters offer it, the default estimate asks the real API for 2026,
  and the real 2019–2023 trend still shows 2020 as partial); and the headers to
  be deployed: every page carries the `_headers` rules and the `<meta>` CSP,
  bundles are served immutable, `/openapi.json` is served with its rules and
  equals `frontend/openapi.json`, and the core journeys run with every API
  request on the page's own origin. Every E2E
  test, in every project and in stack mode, collects the CSP violations and
  Permissions-Policy errors of every page in its browser context and fails
  on one (`e2e/fixtures.ts` `policyErrors`; the share test checks its fresh
  context too). Before review round 2 only the core-journeys test and the
  deployed smoke collected them, so the compare view, the share and JSON
  actions, the error, quota, waking and version pages, the boot fallback and
  the phone layout ran unchecked.
- Cross-browser: tests tagged `@core` — the first-time-user estimate, a
  follow-up question asked beside the chart, the comparison, share links (copy, refresh, invalid), the 2020 partial-year point and chart
  keyboard access, the split trend, the waking notice, and the headers/CSP
  journey — also run in Firefox and WebKit (`playwright.config.ts`). On the
  development machine (macOS 27) Playwright's Firefox build exits at launch
  with "Could not find profile folder", so Firefox runs there in the
  official Playwright Linux image (container browsers, below). On
  2026-10-21 every project passed that way: 63 of 63 runs (Chromium desktop
  35, mobile 2, Firefox 13, WebKit 13), and, as an extra check outside the
  configured projects, all 35 tests passed in Firefox and in WebKit. The
  first Firefox runs found one product bug, fixed with regression tests: the
  waking notice could fail to appear in Firefox (see "Cold start, retries
  and service states" — its 3 s timer re-read a `Date.now()` that Firefox
  reduces in precision and jitters; 8 failures in 200 runs of the waking
  journey before the fix, none in 200 after).
- Post-deploy smoke: `playwright.deployed.config.ts` runs `e2e/deployed/`
  (one Chromium journey, no retries, against `PUBLIC_BASE_URL`; `deploy.yml`
  runs it after a deploy). It has never run against a public URL, because
  nothing is deployed yet.

E2E ports default to 4173 (frontend) and 8137 (backend);
`E2E_FRONTEND_PORT` / `E2E_BACKEND_PORT` override them,
`ATUS_E2E_DATABASE_URL` selects the disposable database, and
`E2E_BACKEND_PYTHON` the backend's Python (default `../.venv/bin/python`).
`npx playwright test --project=desktop` runs Chromium only.

**Container browsers** (Firefox on macOS 27). `scripts/e2e_in_container.sh`
runs the same suite with its browsers in the official Playwright Linux image,
`mcr.microsoft.com/playwright:v<version>-noble`, where `<version>` is
`@playwright/test` in `frontend/package-lock.json` (now 1.66.1); the image is
pulled on first use. Run `npm ci` in `frontend/` first, then from the repo
root `scripts/e2e_in_container.sh --project firefox` (Firefox),
`scripts/e2e_in_container.sh` (every project), or any other `playwright
test` arguments. The container runs only `playwright run-server`, published
on 127.0.0.1, using the checkout's own Playwright (`frontend/node_modules`,
mounted read-only), so client, server and browser builds are one version; the
script refuses a `node_modules` or an image (`E2E_PLAYWRIGHT_IMAGE`, for
example pinned by digest) of another version. The test runner, the build,
`vite preview` and `scripts/e2e_backend.py` stay on the host exactly as in
`npm run test:e2e`: `E2E_BROWSER_SERVER` makes `playwright.config.ts` connect
every project to the container (`e2e/browserServer.ts`) with
`exposeNetwork: '<loopback>'`, so the browsers' requests for `localhost`
come back through the test runner and the app is served from the same
origin as in every other run (no `host.docker.internal`). The container is
removed on exit; it carries a per-run label, so a container that another run
started under the same name is never removed. `E2E_BROWSER_SERVER_PORT` (default 8139) and
`E2E_BROWSER_CONTAINER` (default `atus-e2e-browsers`) move it; the usual
`E2E_FRONTEND_PORT`, `E2E_BACKEND_PORT` and `ATUS_E2E_DATABASE_URL` pass
through, for example:

```bash
E2E_FRONTEND_PORT=4174 E2E_BACKEND_PORT=8138 E2E_BROWSER_SERVER_PORT=8140 \
  ATUS_E2E_DATABASE_URL=postgresql://atus:atus@localhost:5434/atus_e2e_firefox \
  scripts/e2e_in_container.sh --project firefox
```

Every project enforces the site's `Cross-Origin-Opener-Policy: same-origin`.
Up to Playwright 1.63 the `firefox` project turned it off in the test
browser (`browser.tabs.remote.useCrossOriginOpenerPolicy`): Playwright's
Firefox driver lost track of a navigation when Firefox replaced the browsing
context for COOP, so `page.goto` sometimes never resolved although the page
had loaded ([microsoft/playwright#42731](https://github.com/microsoft/playwright/issues/42731)),
rarely at first and then for many loads in a long-lived instance; it stalled
two tests in each of the first two CI runs. Playwright 1.64 fixed that, but
its WebKit reported a `style-src-attr` CSP violation for every `<select>`
([microsoft/playwright#43416](https://github.com/microsoft/playwright/issues/43416)),
so the setting stayed and that release was skipped. Playwright 1.66.1 has
neither problem (2026-12-24): without the setting, Firefox stalled in 0 of
1,200 fresh-context loads of a page with only that header (two instances of
600; 1.63 stalled in 36 of 190), the Firefox suite repeated 10 times passed
110 of 110, and WebKit reports no violation for a `<select>` (the 1.64 build
reports one on every load).

**Stack mode** (wave 2). With `E2E_BASE_URL` set, the same suite runs
against the production-mode stack through its edge and starts no server:
`scripts/smoke_stack.sh --edge --e2e` (docs/deployment.md, step 0) builds
this SPA same-origin, publishes it with the static snapshot under the Worker
(`wrangler dev`, local mode) in front of the production API on a serving
database built from the same fixture, and runs `desktop`, `mobile` and
`webkit`. Everything the deployment adds is in the path: the snapshot (most
metadata comes from `/snap/`), the KV cache, the governor, the Worker's
headers and the production limits. Two settings make the suite valid in both
modes (`e2e/fixtures.ts`): each test is its own visitor (`wrangler dev`
takes `CF-Connecting-IP` from the request when one is sent, so every test
sends its own address from 198.19.0.0/16, and the per-visitor limits apply
per test rather than to the whole suite), and tests that inject failures
into `/api/v1/meta` first hide the snapshot (`withoutSnapshot`), since the
deployed SPA would otherwise read `/meta` from `/snap/`. On 2026-12-25, at
1148545 (E2E suite: `frontend/e2e` tree 2f7e9ec7976c,
`frontend/playwright.config.ts` blob 4ada0afae03a), all 74 runs passed in
stack mode (Chromium desktop 55, mobile 6, WebKit 13), after the stack smoke
(15/15), the edge probe (13/13) and `deploy_smoke.py` (13/13, 17 requests),
with the API image built from that commit, and `deploy.yml`'s browser smoke
passed. That run followed the new About page: the tests that looked for its
parts on confidence intervals and on privacy, which the owner had removed, look
for others; no test was added. Before that, the same day, at daa0194, all 74
runs had passed, with the same counts, smoke, edge probe and
`deploy_smoke.py` results, on an API image built from that commit, and the
browser smoke passed. That run followed the activity list's tiles and category pages, which
the tests of that list now open, and “What's included”, for which it has a new
`@core` test. Before that, the same day, at 396cd61, all 72 runs had passed
(Chromium desktop 54, mobile 6, WebKit 12), with the same smoke, edge probe and
`deploy_smoke.py` results, on an API image built from that commit, and the
browser smoke passed. That run followed one number's page without its confidence interval:
the tests that read the interval there now read that it is absent, or the
number of people's responses, and the test of a result's link to the About
page opens that address itself; no test was added. Before that, the same day,
at 4548d7a, all 72 runs had passed, with the same counts, smoke, edge probe and
`deploy_smoke.py` results, on an API image built from that commit, and the
browser smoke passed. That run followed the charts' simpler titles and shorter small print:
the suite and the browser smoke read a chart's title and the new note on 2020
where they read its sentence and the old one; no test was added. Before that,
the same day, at 1f3dcf1, all 72 runs had passed, with the same counts, smoke,
edge probe and `deploy_smoke.py` results, on an API image built from that
commit, and the browser smoke passed. That run followed the site's new name,
which the suite and the browser smoke read in titles and headings, and the
shorter home page; no test was added. Before that, the same day, at 5e07d9d, all 72 runs had passed, with the
same counts, smoke, edge probe and `deploy_smoke.py` results, on an API image
built from that commit, and the browser smoke passed. That run followed batch 4 of design review round 7, which put a
chart's controls beside it: a new `@core` test asks a follow-up question
there, two mobile tests (the chart first, with “Change” leading to its
controls; 44px targets) replace the one of the summary bar, and the other
tests press “Update chart”. Before that, the same day, at 5b9ec6e, all 69
runs had passed (Chromium desktop 53, mobile 5, WebKit 11), with the same
smoke, edge probe and `deploy_smoke.py` results, on an API image built from
that commit, and the browser smoke passed. That run followed batch 3 of design review round 7, which added two
tests of the home page's whole day (a desktop one, with axe and a bar followed
from the keyboard, and a mobile one, the button and the first bar on the first
screen); the browser smoke and the tests that follow a starter now open “Who
watches more TV”, as the sleep card is gone. Before that, on 2026-12-24, at
7ffc250, all 67 runs had passed (Chromium desktop 52, mobile 4, WebKit 11),
with the same smoke, edge probe and `deploy_smoke.py` results, on an API image
built from that commit, and `deploy.yml`'s browser smoke
passed. That run followed the move to Playwright 1.66.1 and the end of the
`firefox` project's launch setting (above), which stack mode does not run;
the tests are the same. Before that, the same day, at 9132a82, all 67 runs
had passed (Chromium desktop 52, mobile 4, WebKit 11), with the same smoke,
edge probe and `deploy_smoke.py` results and the browser smoke, on an API
image built from that commit. That run followed batch 1 of design review round 7, which added no
test: the suite reads the new names and captions (“Make a chart”, “per day,
averaged over everyone”), and the builder's axe check also covers a search
that finds nothing. Before that, on 2026-10-23, at c880254, all 67 runs had
passed (Chromium desktop 52, mobile 4, WebKit 11), with the same smoke, edge
probe and `deploy_smoke.py` results and the browser smoke. That run was on the tree then
committed as c880254 (its suite exactly; the code differed only in two CSS
comments and unit-test titles), with the API image built from it under
8be59ec's label, whose API c880254 does not change. It followed design
review round 6, which added a mobile test (the summary bar keeps who and
when in view) and a desktop one (“What does 95% mean?” lands on its
section), and made a test's routes stop throwing after it ends: an earlier
run on that tree passed 66 and lost the next test to it. Before that, on
2026-10-23, at 6b2d24a, all 65 runs had passed (Chromium desktop 51, mobile
3, WebKit 11), after the stack smoke (15/15), the edge probe (13/13) and
`deploy_smoke.py` (13/13), with the API image built from that commit, and
`deploy.yml`'s browser smoke passed. That run followed the 2026-10-22 and 2026-10-23 design reviews, which removed
tests with the features they covered (the downloads, the exact values) and
added others. A run at 7cd7663 failed 4 of 65 where the static snapshot
answered what a test waited to see sent (a trend's 2020 estimate, an offline
starter), so those tests now leave the snapshot out (`withoutSnapshot`); a
run at d36876d passed the suite but not the browser smoke, which looked for
“minutes per day”, gone from the estimate page since b2fbc06. Before that,
on 2026-10-21, at 56b0a42, all 70 runs had passed (Chromium desktop 53,
mobile 3, WebKit 14), after the same smoke, edge probe and
`deploy_smoke.py` results, with the API image built from that commit. Two
suite changes came before that run: the
`firefox` project's launch setting (above), which stack mode does not run,
and the loading-state test of `e2e/explorer.spec.ts`. That test now also
delays the snapshot's analysis file, because a run at ff03ba8 failed it once
in 70: the default analysis came from `/snap/` within milliseconds, so the
loading state could vanish before the first check. Before that, at 46293d1, 70
of 70 had passed (Chromium desktop 53, mobile 3, WebKit 14), with the
review-round-4 test of `e2e/service-states.spec.ts` that reaches a paused
page through Analyze and checks that its heading has focus, after the same
smoke, edge probe and `deploy_smoke.py` results; the API image was built from
3dffe1a, whose API 46293d1 does not change. Earlier
that day, at 3a984fa, 68 of 68 had passed (Chromium desktop 52, mobile 3,
WebKit 13), after the review-round-2 merges: the edge's `api_paused` test of
`e2e/service-codes.spec.ts`, and the frontend's fixture that fails every test
on a CSP or Permissions-Policy violation, with its own test of that fixture,
included; at 9188bb6, 67 of 67 had passed
(Chromium desktop 51, mobile 3, WebKit 13), with the `api_paused` test; at
5beb6a4, 66 of 66 had passed (Chromium desktop 50, mobile 3, WebKit 13),
with the review-round-1 browser tests (`e2e/service-codes.spec.ts` and
others), and at f208719, 52 of 52 had
passed (Chromium desktop 37, mobile 2, WebKit 13), with
`e2e/new-survey-year.spec.ts` and the static `/openapi.json` test of
`e2e/service-states.spec.ts`; the first stack-mode run, on 2026-10-20,
passed 50 of 50 before those two tests existed. Firefox cannot launch on macOS 27 and ran in vite-preview mode through the
container browsers (above); a stack-mode Firefox run has not been made yet.
- An adversarial review fleet (96 agents: 8 code-dimension reviewers,
  3 live browser probes, an aggregator, and two independent refuters per
  finding) audited the implementation; 37 confirmed findings — including
  proportion-difference units, a day-type-unaware interpretation sentence,
  and line-drawing across non-contiguous trend years — were all fixed with
  regression tests (see docs/roadmap.md).

## Local development

```bash
docker compose up -d                      # PostgreSQL (once)
# load data: see README quickstart (atus download/extract/load)
atus api                                  # API on :8000

cd frontend
npm install
npm run dev                               # http://localhost:5173, /api proxied to :8000
```

The dev server (and `npm run preview`) forwards `/api` to
`ATUS_DEV_API_ORIGIN` (default `http://localhost:8000`), so the browser
talks to one origin and no CORS setup is needed. `frontend/.env.example`
documents both optional settings; use `.env.local` for machine-specific
development overrides. To call an API on another origin instead, set
`VITE_API_BASE_URL` to its absolute URL and list the frontend origin in the
API's `ATUS_API_CORS_ORIGINS` — do not work around CORS by disabling browser
security. That works under `npm run dev`, which has no CSP; a build for
another origin also needs that origin in `connect-src` in `public/_headers`,
or the build fails (and `npm run check:bundle` rejects such a policy for
deployment).

## Production build and deployment shape

`npm run build` type-checks and emits static assets into `frontend/dist/`:
one JS chunk, no SSR, no server runtime. Measured sizes: 390.4 kB JS /
120.0 kB gzip and 15.8 kB CSS / 4.0 kB gzip at commit 6411d73 (2026-10-20,
Phase 5 with exports; later commits changed the bundled code and it was
not re-measured); 365.0 / 110.8 kB JS in Sept 2026 (Phase 4). The planned
deployment (ADR-011) serves `dist/` as Cloudflare Workers static assets on
one origin, whose Worker proxies `/api/*` to the API — so the build calls
`/api/v1` on its own origin:

- **Configuration.** Builds read `VITE_*` variables from the process
  environment only; no `.env` file (not even `.env.local`) reaches a
  deployable bundle. A `VITE_API_BASE_URL` that is not an absolute http(s)
  URL fails the build, as does an absolute one whose origin the CSP's
  `connect-src` does not list (with the shipped `'self'`, any other origin):
  the built page enforces that policy, so it could never reach the API.
- **Response headers: `public/_headers`.** The static host applies this file
  (copied into `dist/`) to every static file; it does not apply to `/api`,
  whose headers the edge Worker sets. It is the single source of the site's
  header rules (`src/deploy/staticHeaders.ts` reads it):

  | Path | Headers |
  | --- | --- |
  | every static file | `Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`, `Strict-Transport-Security: max-age=31536000`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy` denying every powerful feature the site does not use (camera, microphone, geolocation, payment, USB, clipboard reads, …), `Cross-Origin-Opener-Policy: same-origin` |
  | `/assets/*` (hashed bundles) | `Cache-Control: public, max-age=31536000, immutable` |
  | `/`, `/index.html`, `/explore`, `/about`, `/analysis/*` | `Cache-Control: no-cache` |
  | `/snap/current.json`, `/openapi.json` | `Cache-Control: no-cache` |
  | `/snap/:snapshot/*` (a snapshot directory) | `Cache-Control: public, max-age=31536000, immutable` |

  The host joins a header set by two matching rules with a comma, so no two
  rules set the same header for one path (`/snap/*` would have joined
  `immutable` onto the pointer's `no-cache`). That a splat may follow a
  placeholder (`/snap/:snapshot/*`) is inferred from Cloudflare's docs, not
  stated; check it with curl after deploying (if the rule never matched,
  snapshot files would just be revalidated, never served stale). Other unhashed files
  (`boot.css`, icons) keep the host's default `max-age=0, must-revalidate`.
  The bundle names are Vite's defaults (`assets/[name]-[hash]`), unless
  `ASSET_SALT` in `src/deploy/assetNames.ts` is set: then every name also ends
  in `-<salt>`. The salt stays empty; the recovery after a Cloudflare
  compromise sets a fresh one, so the recovered build reuses no bundle name
  a browser may hold an attacker's immutable copy of (`boot.css` and the
  favicon keep their names; deployment.md "Rotation", item 5; security.md R17).
  The app needs nothing inline, no `data:` URL and nothing third-party;
  clipboard writes (the Share button) stay allowed for the page itself.
- **`<meta>` CSP backstop.** The build injects the same policy, minus
  `frame-ancestors` (which a `<meta>` CSP cannot carry; the header enforces
  it), as the first element of `index.html`, in case the host does not apply
  `_headers` to the SPA-fallback `index.html` (an unverified detail of
  ADR-011; check a deep link with curl after deploying). The dev server does
  not get it: Vite injects inline scripts there.
- **Published OpenAPI schema: `/openapi.json`.** The build copies
  `frontend/openapi.json` (written by `scripts/export_openapi.py`; the API
  types are generated from it) byte for byte to `dist/openapi.json` (the
  `atus-publish-openapi` plugin in `vite.config.ts`), so the static host
  serves the schema while the API's own `/openapi.json` stays off in
  production (ADR-011). It is a static file at the site root, not under
  `/api`: the edge Worker runs first only for `/api` and `/api/*`, so its
  route allowlist is never involved (a unit test checks `run_worker_first`
  in `edge/wrangler.jsonc`). Being unhashed, it gets `Cache-Control:
  no-cache`, so a deploy that changes the API is seen at once.
  `check:bundle` and an E2E test compare it with `frontend/openapi.json`.
- **Every E2E run uses the deployed headers.** `vite preview` applies the
  built `dist/_headers` to every non-`/api` response (a plugin in
  `vite.config.ts`), so the browser tests run under the exact CSP,
  Permissions-Policy and cache rules that will be deployed.
- **`npm run check:bundle`** (run on the deploy build) fails if `dist/`:
  still contains a development API address (`localhost:<port>`,
  `127.0.0.1:<port>`, `[::1]:<port>`; react-router's internal portless
  `http://localhost` URL base is not one); has an inline script, `<style>`,
  `style` attribute, inline event handler or `javascript:` URL in its HTML;
  lacks the `<meta>` CSP, or has one that differs from `_headers` or comes
  after a script or stylesheet; or lacks `_headers`, a security header on
  any HTML route, a strict CSP (`'none'` default, `'self'` scripts and
  connections, no `unsafe-*`, `data:` or wildcard, `frame-ancestors 'none'`),
  HSTS of at least a year, or the cache rules above; or if `openapi.json`
  is missing or differs from `frontend/openapi.json` by a single byte, or a
  `dist/api/` directory exists (the Worker answers every `/api` path first).
- **Deploys.** Hashed bundles may disappear after a new deploy while an old
  `index.html` is still open or cached; the boot shell then explains instead
  of showing a blank page, and a reload fetches the new `index.html` (never
  cached without revalidation). A data release switch shows the reload
  notice described above.
- **Static snapshot.** The deploy places `snap/` (generated by
  `scripts/build_snapshot.py`) next to the SPA's files; the SPA works
  without it.
- **Privacy.** No cookies, no browser storage, no third-party analytics or
  trackers. The service logs per request: request ID, route, status, timing,
  cache status, analysis key, and the client IP shortened to /24 (IPv4) or /48
  (IPv6), never request bodies. The providers' free plans keep those logs for
  7 days (Render; Cloudflare Workers Logs since 1 December 2026), and a new
  result is kept at the edge for up to 30 days without who asked
  ([security.md](security.md) C17, ADR-011, ADR-014). The About page said all
  this (“Your privacy”) until the owner removed that part; no page of the site
  says it now.

## Performance (measured, production build, Sept 2026)

These are the Phase 4 measurements against a local API; they were not
re-measured for Phase 5. Since then the page also requests `/boot.css` and
`/snap/current.json` (plus, when a snapshot is deployed, its manifest, which
then replaces the metadata API calls).

| Measurement | Value |
| --- | --- |
| Home page visually complete (local preview, full-DB API) | ~170 ms |
| DOMContentLoaded | ~54 ms |
| Bytes transferred for the home page | ~114 kB |
| Requests for the home page | 4 total, 1 API call (`/meta`) |
| Route transition to /explore | ~97 ms, 3 API calls (population metadata, lexicon, presets — then cached for the session) |
| Activity search keystrokes | 0 network requests |
| Analysis requests | only on **Update chart** — never per keystroke |

Slow analyses show an explanatory loading state. Uncached full-period
variance took about 11 s on the Phase 4 laptop; the Phase 5 audit measured
tens of seconds for the pre-Phase-5 code under free-tier emulation
([`evidence/phase5/01-audit-timed.md`](evidence/phase5/01-audit-timed.md)).
For the current code under the same emulation (2026-10-21,
[`../loadtests/results/2026-10-21-emulation.md`](../loadtests/results/2026-10-21-emulation.md)):
an uncached single-year estimate with replicate SEs took 0.99 s at p50 at
Neon's 0.25 CU floor and 79 ms at 2 CU; pooled 22-year and 23-year trend
worst cases took 21.4–21.8 s and 2.03–2.12 s; and the costliest request, the F66
broad selector compared by sex, 69–71 s at 0.25 CU. A cold container took
5.8 s at p50 to its first `/health` at 0.1 CPU, before Render's own spin-up
([cold-start A/B](../loadtests/results/2026-10-21-cold-start-ab.md)). In the
emulation runs, before the image precompiled its standard library, it took
13.1 s.
Repeated runs hit a cache (the static snapshot, the edge, or the API's
in-process cache).
