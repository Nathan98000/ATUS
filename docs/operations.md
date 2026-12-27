# Operations

This document covers how the ATUS platform is run on the $0 stack (Cloudflare Workers Free, Render Free, Neon Free, GitHub; [ADR-011](adr/ADR-011-hosting.md)). It has three parts:

- [Phase 5 audit](#phase-5-audit-2026-10-20): what was found before any Phase 5 change, and what became of each finding.
- [Equivalence criterion (§9)](#equivalence-criterion-9): when the serving database and the full database count as giving the same answers, where that is checked, and the results.
- [Runbooks](#runbooks): deploy, rollback, data releases, restores, incidents, secrets, quotas and provider changes.

**Status: deployed on 2026-12-26** at <https://american-time-use.nathandnguyen.workers.dev>. Everything below has run locally: unit and integration tests, the production-mode compose stack, its free-tier emulation profile and local deploy rehearsals. Against the providers, these have run (2026-12-26): the data release (its immutable GitHub release, the restore into Neon and a replay against it from the owner's machine), the first Worker deploy, the approved deploys, the monitors and the post-deploy replay (2026-12-27 UTC). No rollback, rotation or incident runbook has been needed there yet. Performance numbers for the fixed code come from the local emulation runs of 2026-10-21 ([`../loadtests/results/2026-10-21-emulation.md`](../loadtests/results/2026-10-21-emulation.md)) and the calibration taken from them ([ADR-012, "Calibration (§13)"](adr/ADR-012-load-and-quota-protection.md#calibration-13)). The audit's timed numbers measure the code as it was before the fixes.

## Phase 5 audit (2026-10-20)

Before Phase 5 changed anything, an audit read the code at commit 387fc2d, ran experiments against scratch databases and measured the API and the database at the free tiers' sizes. Two independent checkers tried to refute each finding. 71 findings (F) and 14 recorded facts (I) remained: 1 blocker, 12 high, 28 medium, 30 low and 14 info. The tables below say what each number that the code, the tests and the other documents cite stands for, and what became of it.

The full report (evidence, severities, fixes with their tests, corrected claims) was removed from this page on 2026-12-25 and is [this file at fa1cc4f](https://github.com/Nathan98000/ATUS/blob/fa1cc4f345a4ce241fc55ecd2648f50cdb4e8a0b/docs/operations.md#phase-5-audit-2026-10-20). Its raw outputs are [`docs/evidence/phase5/audit/` at the same commit](https://github.com/Nathan98000/ATUS/tree/fa1cc4f345a4ce241fc55ecd2648f50cdb4e8a0b/docs/evidence/phase5/audit). The baseline test results ([`evidence/phase5/00-baseline.md`](evidence/phase5/00-baseline.md)) and the timed measurements ([`evidence/phase5/01-audit-timed.md`](evidence/phase5/01-audit-timed.md)) are still here. They describe the code before the fixes; for the fixed code see the [emulation record](../loadtests/results/2026-10-21-emulation.md).

"Fixed" means changed in code, configuration or docs; the full report names the tests. On the providers, only the protections listed in [security.md](security.md)'s status have been observed so far.

### Findings F01–F71

| Id | Finding at 387fc2d | Outcome |
|---|---|---|
| F01 | Nothing bounds one request's database time | Fixed: timeouts, a request deadline and admission lanes (ADR-012) |
| F02 | About 50 concurrent database requests stall the whole API | Fixed: async routes, one thread hop per transaction, bounded requests in flight |
| F03 | No limit on the request body | Fixed: 64 KiB in the API and in the Worker |
| F04 | 422 answers are uncapped and echo the input | Fixed: at most 20 errors, bounded strings, gzip |
| F05 | The pool hands out connections the server has closed | Fixed: each checkout is checked |
| F06 | `data_version` repeats across databases | Fixed: globally unique, written in the data's own commit (ADR-013) |
| F07 | No rate limit, authentication or trusted proxy | Fixed: edge secret, per-client buckets, the edge governor (ADR-012, ADR-015) |
| F08 | `atus load` blocks every read while it runs | Fixed: shadow schema and a short switch (ADR-013) |
| F09 | No Dockerfile, production compose or deploy configuration | Fixed |
| F10 | Worst-case analyses take 47–52 s at 0.25 CU | Partly fixed: bounded, and about 21–22 s under emulation, except F66's |
| F11 | No cold-start message in the SPA | Fixed: a waking notice after 3 s of pending metadata |
| F12 | The SPA gives up after about 3 s | Fixed: retries for up to 150 s |
| F13 | Quota and proxy errors all show one generic message | Fixed: every code has its own |
| F14 | Cache hits and invalid requests still query the database | Fixed: an in-process data snapshot; they run no SQL |
| F15 | The cache key depends on how a request is spelled | Partly fixed: codes and years are canonical and identical requests in flight share one computation; keying on the resolved computation is deferred (ADR-012) |
| F16 | `/ready` is public and queries the database | Fixed: needs the ops token |
| F17 | Pool sizes are hard-coded | Fixed: set from the environment |
| F18 | Prepared statements may not survive a transaction pooler | Fixed: configurable; tested through PgBouncer without the tests marked `direct_connection` ([deployment.md step 0](deployment.md#0-rehearse-the-whole-stack-locally)) |
| F19 | `atus load` can deadlock with analyses | Fixed: reader lock order, bounded waits |
| F20 | The data and its `succeeded` status commit separately | Fixed: one commit |
| F21 | REPEATABLE READ requests can see truncated tables as empty | Fixed: the switch waits for older transactions; the snapshot read locks first |
| F22 | One database error fails every later benchmark | Fixed: a savepoint per benchmark (ADR-013) |
| F23 | Served text hard-codes the "2003-25" lexicon | Fixed: it names the loaded release; one OpenAPI example still shows 0325 output |
| F24 | An empty API address silently means localhost | Fixed: it means same-origin; anything invalid fails the build |
| F25 | The SPA does not check the API's version | Fixed: a full-page state |
| F26 | A failed background refetch loses the visitor's edits | Fixed: a page error only while nothing is loaded |
| F27 | A tab keeps an old data version after a switch | Fixed: `no-cache` metadata and a reload notice |
| F28 | No Python lock file | Fixed: hash-locked requirements |
| F29 | No dependency audit, image scan or Dependabot | Fixed; CodeQL and Dependabot alerts are owner settings ([step 4.4](deployment.md#4-github-repository-nathan98000atus-stays-public)) |
| F30 | The generated API types cannot be regenerated | Fixed: a checked script, and drift checks in CI |
| F31 | `.gitignore` misses some secret files | Fixed |
| F32 | The development database listens on every interface | Fixed: 127.0.0.1 |
| F33 | Docker's 64 MiB `/dev/shm` fails concurrent analyses | Fixed: 1 GB; reported as `overloaded` |
| F34 | Every database error becomes one 503 | Fixed: distinct codes with `Retry-After` (ADR-012) |
| F35 | One or two analyses saturate 0.25 CU | Fixed: at most two at once, one of them heavy |
| F36 | A database that stops answering hangs requests | Fixed: connect timeout, keepalives, deadline |
| F37 | JIT is about half of the worst case | Fixed: `jit=off` everywhere |
| F38 | Parallel query doubles the worst case at 0.25 CU | Accepted: `ATUS_API_MAX_PARALLEL_WORKERS` stays unset, as `0` is slower at 2 CU (ADR-012 "Calibration (§13)") |
| F39 | Single-year requests aggregate all 23 years | Fixed: the year pushdown, with a materialized CTE ([Results](#results)) |
| F40 | A purely relative tolerance fails at zero variance | Fixed: the scale floor ([Equivalence criterion](#equivalence-criterion-9)) |
| F41 | What the local emulation cannot show about Neon and Render | Partly measured: the replay passed on the live site ([deployment.md step 9](deployment.md#9-quota-budgeted-post-deploy-replay)); the rest is open (ADR-011 "Unknowns to measure after deploy") |
| F42 | No security headers, no compression | Fixed; not yet seen on a provider |
| F43 | The interactive API docs are public | Fixed: off in production ([security.md](security.md#production-exposure-decisions)) |
| F44 | A missing database URL falls back to the development one | Fixed: production refuses to start |
| F45 | CORS hides the contract headers | Fixed: exposed in development; production is same-origin |
| F46 | Error answers drop headers such as `Allow` | Fixed |
| F47 | `HEAD` answers 405 | Fixed |
| F48 | Redirects are built from the Host header | Fixed: no trailing-slash redirects |
| F49 | Slow clients are never timed out | Partly fixed: connections and request heads are bounded; the missing head-read timeout is accepted (ADR-012) |
| F50 | A NUL in a search answers 500 | Fixed: 422 |
| F51 | An empty database leaks an operator hint | Fixed: 503 `data_not_loaded` |
| F52 | Shutdown waits for abandoned analyses | Fixed: they are cancelled |
| F53 | Abandoned requests are logged as 200 | Fixed: one access line with `disconnected` (ADR-014) |
| F54 | No tests of the pool, threads, limits or other browsers | Fixed |
| F55 | Release and year literals in scripts and tests | Fixed: one registry entry; `frontend/src/pages/newSurveyYear.test.tsx` and `frontend/e2e/new-survey-year.spec.ts` feed a new year ([New ATUS year](#new-atus-year)) |
| F56 | `atus migrate` works only from a checkout | Fixed: the image ships no migrations and never changes the schema |
| F57 | Full-database commands accept a serving database | Fixed: they refuse it |
| F58 | CI uses retired Node 20 actions | Fixed: every action pinned by commit |
| F59 | CI lacks permissions, timeouts and drift checks | Fixed |
| F60 | `scripts/e2e_backend.py` drops any schema it is pointed at | Fixed: only a local `atus_e2e` database |
| F61 | The About page says nothing about logs | Fixed, then removed by the owner (2026-12-25); see [security.md](security.md) C17 |
| F62 | Returning to a tab can wake sleeping hosts | Fixed: loaded metadata is never refetched |
| F63 | "Try again" refetches one of two failed queries | Fixed |
| F64 | A passing 503 on an analysis is shown at once | Fixed: one retry |
| F65 | A blank page if the bundle does not load | Fixed: a boot shell |
| F66 | The costliest analyses are broad activity selectors | Partly fixed: in the replay, the equivalence diffs and the restore checks; the cost classes ignore breadth, which is accepted (ADR-012, ADR-015) |
| F67 | The API's cold start takes 7–11 s at 0.1 CPU | Fixed: no database work at start; not measured on Render |
| F68 | Memory pressure at 0.25 CU | Accepted: at most 567 MiB of 1 GiB under emulation |
| F69 | Gaps in the API docs | Fixed |
| F70 | Errors in the frontend docs | Fixed |
| F71 | Stale README, architecture and database docs | Fixed |

### Recorded facts I01–I14

| Id | Fact | Where the design uses it |
|---|---|---|
| I01 | Adding up each person's minutes per activity code first changes no result | the serving build |
| I02 | The all-NULL and all-zero replicate rows can be left out | the serving build |
| I03 | The tables, columns and keys the engine and the API read are known | `src/atus_pipeline/serving/contract.py` |
| I04 | The prototype serving database is about 0.6 GB and matches the full one | the build's hashes; the restore's physical-order check |
| I05 | The API never writes | a read-only role and read-only transactions; large objects are the exception ([security.md R16](security.md#accepted-risks)) |
| I06 | The site runs under a strict CSP | `frontend/public/_headers`; every E2E test fails on a violation |
| I07 | Answers leak no traces, SQL or connection strings | log redaction |
| I08 | The pool sends no idle traffic | `min_size=0`; whether Neon then suspends is unverified (ADR-011) |
| I09 | The API needs about 70 MB for well-formed traffic | the body cap; 76.1 MiB at most under emulation |
| I10 | A connection was released only after the answer was sent | transactions now end before it |
| I11 | The pool's waiting gauge counts requests that timed out | never alert on it alone (ADR-014) |
| I12 | An estimate without variance has an SE of about 8e-12 | the scale floor (F40) |
| I13 | No git tags; the version was defined twice | one source, `atus_pipeline.__version__`; no tag exists yet |
| I14 | Analyses wait for `/meta` | Explore fetches the lexicon in parallel |

### What remains open

- **Confirmation on Neon** of the numbers the fixed code gave under local emulation (F10, F35, F38, F66, F68, I09; [`../loadtests/results/2026-10-21-emulation.md`](../loadtests/results/2026-10-21-emulation.md), [ADR-012, "Calibration (§13)"](adr/ADR-012-load-and-quota-protection.md#calibration-13)): the emulation does not reproduce Neon's autoscaler, pageserver reads, wake from suspend or the Render↔Neon round trip, so only the live site can confirm the timeout and lanes. The post-deploy replay of 2026-12-27 UTC ran within them, the pooled F66 request included; the F66 compare is still to be measured.
- **Measured only after a deploy** (F41, F42 and I06 on the real hosts, F67's Render spin-up, I08): [deployment.md steps 8–10](deployment.md#8-prove-the-deployment) and ADR-011 "Unknowns to measure after deploy".
- **Deferred or accepted by decision:** F15 (cache key on the resolved computation), F49 (no head-read timeout), F66 (cost class ignores selector breadth).
- **Owner settings** (F29, F31): CodeQL default setup, Dependabot alerts, and confirming secret scanning and push protection ([owner step 4.4](deployment.md#4-github-repository-nathan98000atus-stays-public)).

## Equivalence criterion (§9)

The serving database, the engine's year pushdown, the static snapshot and the edge cache must not change any served number, beyond the floating-point noise of summation order. This section defines when two answers are equivalent. `src/atus_pipeline/serving/equivalence.py` implements it, and ADR-013 Decision 10 refers here.

### Definition

Two answers to the same specification (from the full and the serving database, or from two renderings of a query) are equivalent when all of the following hold:

1. **Exactly equal, with the same JSON type.** This covers every result field except the three below: point estimates (`value`), `n_respondents`, `n_participants`, `weighted_population_per_day`, `days_in_period`, labels, years, the echoed `spec`, `warnings` and `analytics_version`. It also covers the key set at every level and the length of every list.
2. **Standard errors and CI bounds** (`standard_error`, `ci_lower`, `ci_upper`; `TOLERANT_FIELDS`):

   ```text
   |a - b| <= 1e-12 * max(|a|, |b|, S)        (REL_TOL = 1e-12)
   ```

   S is the largest absolute point value of the estimate the field belongs to, and of the estimates that enclose it. For a comparison's `difference`, S also includes both groups' estimates. If either value is not a number (for example `null`), the field is compared exactly. A non-finite value (NaN, ±inf) matches only the same non-finite value, and S is taken over finite point values only (review round 4: before, a NaN or infinite SE or CI bound passed as equal to any finite one).
3. **Errors are identical.** At engine level, the exception class and message must match (`"<Class>: <message>"`). Over HTTP, the status code and the whole error body (`code`, `message`, `details`) must match.
4. **Raw sufficient statistics** (`compare_statistics`, used to compare two SQL renderings). The row count, column count, year, counts and `numeric` sums are exactly equal, and so is the length of every replicate array. Each replicate `float8` sum is within `1e-12 ×` the largest finite absolute value in its replicate array, with the same non-finite rule as item 2.
5. **HTTP only** (`scripts/equivalence/httpdiff.py`):
   - These headers must be identical: `Content-Type`, `Cache-Control`, `X-Analytics-Version` and `X-Response-Format`.
   - Every Phase 5 answer's `X-Data-Version` must equal the version its server reported at start.
   - **Whitelisted** (may differ): the body keys `data_version` and `analysis_key` at any depth, and the headers `X-Data-Version`, `X-Analysis-Key`, `X-Request-ID`, `X-Cache`, `Server-Timing`, `Date` and `Content-Length`. Each has a written justification in `WHITELIST` and `WHITELISTED_HEADERS`.
   - **Deliberately compared exactly:** `/meta`'s `ingestion_run_id`, `last_ingested_at`, `release`, `respondents` and `years`. The serving build copies the source run's provenance.
   - **Phase 1–4 vs Phase 5 code on the same database (pair a–b):** a difference passes only when exactly one of eight named changes explains it. They are `validation_details_capped`, `preset_max_length`, `payload_too_large`, `unsupported_media_type`, `malformed_json_parser_limit`, `control_characters_rejected`, `lexicon_wording` and `health_reports_build` (`INTENDED_DIFFERENCES`). Domain errors have no such entry, so their code and message must be identical.

### Why these bounds

- **Point values, counts and populations get no tolerance.** They come from integer minutes and `numeric(18,6)` weights. Their sums are exact in any order, and the serving database keeps those types (ADR-013 Decision 6).
- **Replicate sums are `float8`, summed in plan order.** Any plan change reorders them: parallel workers, a different join, or the serving database's physical layout. Measured differences:
  - replicate sums, Phase 2–4 SQL vs the pushdown: up to 1.43e-14 relative on the full database and 1.11e-14 on the serving database (ADR-013 Decision 9). With parallel query off: 1.34e-14 (audit probe);
  - standard errors, two runs on the full database: up to 8.57e-14 relative;
  - standard errors, full vs serving: up to 1.28e-13 relative, and 6.24e-13 on near-universal participation ([the audit report](https://github.com/Nathan98000/ATUS/blob/fa1cc4f345a4ce241fc55ecd2648f50cdb4e8a0b/docs/operations.md#phase-5-audit-2026-10-20), "Brief statements corrected by measurement").
- **1e-12 sits above every measured value.** A real data change moves results by many orders of magnitude more. `tests/integration/test_equivalence_harness.py` shows that one changed episode, and one replicate weight off by 1e-6, are each caught.
- **The scale floor S (F40, I12).** An estimate whose true variance is 0 reports floating-point noise around 0 as its "standard error". Examples are all 18 tier-1 codes, which sum to 1,440 minutes, and a population compared with itself. On 1,440 minutes the audit measured 7.83e-12 vs 7.93e-12: 1.31e-2 relative, which a purely relative bound rejects. Scaled by S = 1,440, the difference is about 7e-17. The floor also widens the margin for near-universal participation, where the relative SE difference (6.24e-13) is within a factor of two of the bound.

### What it does not cover

- **Build identity.** `data_version`, `analysis_key` and the headers that carry them differ between any two databases by design. They identify a build; they are not statistics.
- **Performance.** Nothing in the harness is timed. Capacity answers (429, and 503 `overloaded`, `database_unavailable` or `daily_capacity_reached`) are retried, not compared. `analysis_timeout` and a missing answer count as failures. Performance is measured by the load tests ([`../loadtests/results/2026-10-21-emulation.md`](../loadtests/results/2026-10-21-emulation.md)).
- **Agreement with BLS.** The 24 benchmarks cover that: `atus validate-analytics`, `tests/data_quality/test_analytics_benchmarks.py`, `tests/data_quality/test_api_benchmarks.py`, and `scripts/replay_deployed.py` against a site.
- **The full database itself.** `atus validate-db` and `tests/data_quality/test_full_database.py` check it; both fail on a serving database by design.
- **Every possible specification.** Equivalence is shown for the specifications that ran: the seeded extremes, seeded random samples and the 544-specification corpus. It is not proven for all specifications.
- **A deployed host.** A local pass says nothing about one. The deploy smoke and the post-deploy replay apply the same criterion there.

### Where it is enforced

| Check | What it compares | When it runs |
|---|---|---|
| `tests/unit/test_serving_equivalence.py` | the criterion itself: exact fields, the tolerance, the scale floor, comparison scaling, non-finite values, errors, raw statistics (extra columns and replicates included), the seed specifications | CI (`ci.yml` backend) |
| `tests/unit/test_equivalence_harness.py` | the HTTP rules: whitelist, intended differences and their negative cases, headers, retries | CI |
| `tests/unit/ops/test_deploy_smoke.py`, `tests/unit/ops/test_replay_deployed.py` | the deploy-time comparisons: plan-order noise passes, a value outside the criterion fails | CI |
| `tests/unit/analytics/test_year_pushdown_sql.py` | the Phase 2–4 SQL itself: the current template's rendering without the pushdown equals, byte for byte, what the Phase 1–4 code (387fc2d) rendered, frozen in `tests/unit/analytics/phase4_queries.json` for shapes covering every branch of the query, so the checks below that render the Phase 2–4 SQL from the current template compare against the real one; the pushdown and `MATERIALIZED` are the only differences | CI (`ci.yml` backend) |
| `tests/integration/test_year_pushdown.py` | Phase 2–4 SQL vs the current SQL: raw statistics for the extremes plus 250 random specifications, and engine outputs for 120, on the randomized and the hand-computed fixtures | CI (integration) |
| `tests/integration/test_serving_build.py` | full vs serving fixture database: engine results and API responses | CI (integration) |
| `tests/integration/test_equivalence_harness.py` | real servers b and c, on a fixture full database and a serving database built from it; a mutated serving copy must be caught | CI (integration) |
| `atus compare-serving-db [--specs 200] [--seed 20261020] [--report FILE]` | engine-level randomized diff of the full database (`$ATUS_DATABASE_URL`) against the serving one (`$ATUS_SERVING_DATABASE_URL`). Both are read only with `jit=off`. It refuses one database on both sides, a serving database as the full side and an unmarked database as the serving side, and prints both data versions (review round 3; `test_serving_build.py::test_compare_refuses_to_compare_a_database_with_itself`, `::test_compare_fails_on_a_serving_copy_that_differs`) | each release, on the build and on the drill ([runbooks](#serving-db-build-and-restore)) |
| `scripts/equivalence/run.sh` | three-way HTTP replay: a = Phase 1–4 API (387fc2d) on the full database, b = Phase 5 on the full database, c = Phase 5 on the serving database. Corpus: `docs/evidence/phase5/equivalence/specs/` | each release, against its local [restore drill](#restore-drill), never against Neon (the harness refuses a database that is not on this machine); and after any engine SQL change ([`scripts/equivalence/README.md`](../scripts/equivalence/README.md)) |
| `ATUS_DATA_QUALITY=1 pytest tests/data_quality/test_query_plans.py` | full database, opt-in: the seven hazard specifications scan `atus.activities` only inside the materialized CTE, answer within the 85 s budget, and match the Phase 2–4 sufficient statistics | after any engine SQL change |
| `scripts/ops/deploy_smoke.py --recompute 2` (`deploy.yml`) | two home-page starters served from the static snapshot vs recomputed live through the Worker, with request bytes unique to the run (a whitespace nonce), so no edge-cache entry can answer them; an `X-Cache: edge` answer fails, and a quota refusal is OWED ([Deploy](#deploy) step 6). Until review round 4 the bytes were the same on every deploy of a release, so from its second deploy on the edge cache answered (`smoke-recompute-answered-from-kv`) | every deploy |
| `scripts/replay_deployed.py --expected FILE` | every replayed response vs a recording from the full database | after a deploy, quota-budgeted |

### Results

All runs below were local. Nothing has been compared on a deployed host.

| Run | Scope | Result |
|---|---|---|
| Year pushdown, read only (ADR-013 Decision 9) | full database: 71 specifications, 202,272 values; serving database: 161 specifications, 530,892 values | counts and `numeric` sums identical; largest replicate-sum difference 1.43e-14 (full) and 1.11e-14 (serving) |
| `atus compare-serving-db`, restore drill of build `20261020T224252Z-a7420a5c` (ADR-013 Decision 8) | 161 specifications (extremes plus 150 random, seed 20261020), 9,671 values; full database vs the drill read as `atus_api` | all equivalent. Largest relative SE/CI difference 3.33e-13 on non-degenerate estimates; scaled differences within 1.66e-15 |
| HTTP, first run (c8f83a0; b and c at 1bb1d6f) | 544 specifications, 84 GETs ([`evidence/phase5/equivalence/`](evidence/phase5/equivalence/README.md)) | **543/544 and 84/84.** No statistic differed in any pair. The failure: `population-071`, where b (Phase 5, full database) answered 503 `analysis_timeout` at the harness's 600 s limit. Cause: a plan regression from the year pushdown on the full database. The planner underestimated the correlated filters (year, `pandemic_weight > 0`, diary dates) and chose a nested loop that re-ran the activity aggregate once per respondent. An EXPLAIN survey found the same plan for 32 specifications. Largest scaled difference 7.03e-15 (a–b), 4.02e-15 (b–c) |
| HTTP, supplementary run on ca2f5cc | same corpus | 544/544. The timeout is intermittent; the plan hazard was unchanged |
| Fix, 9afd1b4 | `WITH activity_minutes AS MATERIALIZED`: the aggregate is computed once, as in the Phase 2–4 plan. The same rows are aggregated and joined, so no value changes | `tests/data_quality/test_query_plans.py`; `tests/unit/analytics/test_year_pushdown_sql.py` |
| HTTP, final run ([`final-9afd1b4/`](evidence/phase5/equivalence/final-9afd1b4/README.md), committed in 928f50e) | 544 specifications, 84 GETs | **PASS: 544/544 and 84/84**, 0 mismatches, 0 server errors. a–b: 621 equivalent and 7 intended differences, all on GETs (`lexicon_wording` 5, `control_characters_rejected` 1, `health_reports_build` 1). b–c: 628 equivalent. Largest scaled SE/CI difference 4.24e-15 (a–b) and 2.79e-15 (b–c), against the 1e-12 bound. The summary records the code as 283f819: the run started from a working tree that already held the fix, which was committed as 9afd1b4 right after launch with no further edits |
| Deploy rehearsal ([deployment.md step 7](deployment.md#7-first-approved-deploy-ci)) | `deploy_smoke.py --require-snapshot --recompute 2` against `wrangler dev` and the restored release | both starters equivalent between the snapshot and the live answer |
| Replay rehearsal ([deployment.md step 9](deployment.md#9-quota-budgeted-post-deploy-replay)) | `replay_deployed.py`: full database (recording) vs the restored release as `atus_api` | 24/24 benchmarks; all 27 compared responses equivalent; largest scaled difference 1.59e-15 |

## Runbooks

### Conventions

- **Placeholders.** `SITE=https://american-time-use.<account-subdomain>.workers.dev` is the public URL, the repository variable `PUBLIC_BASE_URL`. `ORIGIN=https://<service>.onrender.com` is the API host; it is never published.
- **Secrets** live only in the provider stores and in your files `~/.config/atus/edge.env` and `~/.config/atus/neon*.env` (mode 600; [configuration reference](deployment.md#owner-files-configatus-chmod-600)). Load a value into the environment without printing it, for example:

  ```bash
  export EDGE_OPS_TOKEN="$(grep '^OPS_TOKEN=' ~/.config/atus/edge.env | cut -d= -f2-)"
  ```

  Never put a secret on a command line, in chat or in an issue. Values in `neon*.env` that contain `?` or `&` are stored single-quoted; copy them without the quotes.
- **After every "Save and deploy"** (and any other Render deploy not made by `deploy.yml`): wait until Render → Events shows it live, then check that the API still runs the `live` build. Render does not document which image an image-backed service pulls then; with the Image URL at `:live` ([owner step 2.7](deployment.md#2-render-free-web-service)) it is the last digest a deploy verified, and `deep-check.yml` checks the build every 6 hours. By hand (listing package versions needs the `read:packages` scope: `gh auth refresh -s read:packages` once):

  ```bash
  build="$(GH_TOKEN="$(gh auth token)" python scripts/ops/github_ops.py live-build --owner nathan98000 --package atus-api | cut -d= -f2)"
  RENDER_ORIGIN="$ORIGIN" python scripts/ops/render_deploy.py wait --expect-build "$build"
  ```

  Never use Render's Manual Deploy instead of `deploy.yml`: it skips the smoke.
- **Quota.** Every request to `$SITE/api/...` is one Worker request (100,000 a day, account-wide). `/api/health` can wake Render, never Neon. Steps marked **(wakes Neon)** spend Neon compute.
- **Status.** None of these runbooks has run against a provider. Local rehearsals are cited where they exist.

### Deploy

The procedure is [deployment.md step 7](deployment.md#7-first-approved-deploy-ci). For the very first deploy, follow "Bootstrap" there.

1. **Check before you start:** CI is green on the commit (a push to `main`; a tag must point at a commit CI ran on, on `main`), and the release manifest names a published release. `deploy.yml`'s preflight refuses otherwise, and says what happened to the commit's CI. If it failed at a security check, see [The image scan blocks a deploy](#the-image-scan-blocks-a-deploy) or [A dependency audit blocks a deploy](#a-dependency-audit-blocks-a-deploy). If it is still running, wait for it and re-run the deploy. Not every commit on `main` gets a CI run: a push of several commits runs CI on its head only, and a run still waiting is cancelled when a newer push to `main` queues (`ci.yml`'s concurrency). For a cancelled run, re-run it (`gh run rerun <id>`) and then the deploy; otherwise tag a commit whose CI passed, such as the head of `main`:

   ```bash
   python scripts/ops/release_manifest.py check --require-published
   ```

2. **Start the workflow.** Either push a tag or run it by hand from `main`. The tag must be `vMAJOR.MINOR.PATCH`. It is not compared with `atus_pipeline.__version__`; keep them in step by hand.

   ```bash
   git tag -a v0.2.0 -m "<summary>" && git push origin v0.2.0
   # or
   gh workflow run deploy.yml --ref main -f reason="<why>"
   gh run watch
   ```

3. The `preflight`, `build`, `push` and `snapshot` jobs run unattended.
4. **Approve the `deploy` job** (Actions → the run → Review deployments → `production`). It then:
   - checks that the Cloudflare token still works (`wrangler deployments status`, read only) and stops, with nothing changed, if it does not;
   - records the rollback targets;
   - calls the Render deploy hook with the image digest and waits until `/health` reports this commit;
   - runs `wrangler deploy` with the release vars;
   - runs `deploy_smoke.py` (at most 30 requests) and one browser journey;
   - writes the rollback notes into the run summary.
5. **Check:** the run summary, Render → Events (the deploy is live), Cloudflare → Workers → `american-time-use` → Deployments, and the edge monitor, with the snapshot and data from the "This run" column of the summary's Rollback table:

   ```bash
   python scripts/ops/monitors.py edge --base-url "$SITE" \
       --expect-snapshot-id <snapshot> --expect-data-version <data>
   ```

6. **If a smoke check fails, the new version is already live:** the Render hook and the Worker deploy both come before the smoke. Go to [Rollback](#rollback), using the summary's table, unless the only rows that did not pass are OWED (the first item below). The smoke first waits up to a minute for the new release to reach the colo it talks to (check `propagation`), so a `snapshot` or `edge_health` failure after that wait is not propagation lag. If `propagation` shows WARN and only those two checks failed, run `python scripts/ops/monitors.py edge --base-url "$SITE" --expect-snapshot-id <snapshot> --expect-data-version <data>` once before rolling back, with the snapshot and data from the "This run" column of the summary's Rollback table: when it passes, the release arrived late and nothing needs rolling back, but the run is not finished ("To keep the new version" below). Without them it passes on the previous release too, which is what the failed checks reported, so never conclude from a bare `monitors.py edge` that this release is served (review round 4).
   - **OWED is not a reason to roll back.** When the quota governor refuses the smoke's live recompute (`daily_capacity_reached`, `capacity_paused` or `rate_limited`, as in a conservative-mode day's last hours or while the month's allowance is paused), the starters are reported `[OWED] ... not recomputed`, with the budget and the time it resumes, and the smoke ends `smoke: 0 failed, ... live recompute(s) owed` with exit status 3 (the run's error is titled "Live recompute owed (no rollback)"). Every other check passed and the release is serving: keep it. The job still fails, so `promote` does not tag a digest no live analysis has run on yet. Once the budget resumes (00:00 UTC for a daily budget; `resumes_at` for `capacity_paused`, which can be days away: `GET /api/_ops/budget`, as in [A quota is exhausted](#a-quota-is-exhausted)), finish the run as under "To keep the new version" below, whose re-run repeats the recompute. `capacity_unavailable` (the governor failed) and every other refusal stay FAIL. Review round 4, `smoke-fails-on-governor-refusal`; `tests/unit/ops/test_deploy_smoke.py`.
   - **A failed smoke skips `browser-smoke` and `promote`** (a failed browser journey, in `browser-smoke`, skips `promote`). Render then runs this run's digest while the GHCR tags `live` and `deployed-<commit>` still name the previous one. Until they move, `deep-check.yml` fails every 6 hours (`[FAIL] api_health: build <this commit>, expected <previous commit>`), and a Render deploy not made through the hook (the "Save and deploy" of a rotation, a release switch or a data rollback) can bring back the previous image, which the [Conventions](#conventions) check would then call correct.
   - **To keep the new version** (the late-arrival case above), finish the run: Actions → the run → **Re-run failed jobs** (`gh run rerun <run id> --failed`), and approve `deploy` if GitHub asks. Its confirmation lists every job it re-runs, the downstream ones included (github.blog/2022-03-16-save-time-partial-re-runs-github-actions, read 2026-10-21): it should be `deploy`, `browser-smoke` and `promote` (only the last two after a failed browser journey), and never `build` or `push`, which would make a new digest. A re-run of `deploy` calls the hook again (its log says `deploy hook accepted <digest>`: check that it is the digest under "This run" in the first attempt's table), repeats the smoke, then runs the browser journey and `promote`. Its own Rollback table names this deploy as "before this run"; keep the first attempt's. As in [Rollback](#rollback), first check that no other Deploy run is in progress or waiting for approval (one concurrency group). Otherwise run the browser smoke by hand ([deployment.md step 8](deployment.md#8-prove-the-deployment)) and tag this run's digest ("This run" in the table) with both `live` and `deployed-<commit>` by hand, as in [Rollback](#rollback).
   - **To roll back after a failed smoke**, roll back the API as well as the edge: `live` still names the API image from before this run, so no tag needs to move. If you roll back only the edge and keep the new API, tag its digest by hand as above.

"Re-run all jobs" builds and pushes a new digest of the same commit. `/health` cannot show that change, so the wait step warns instead of waiting; confirm the deploy in Render → Events.

### Rollback

The summary of every Deploy run has a "Rollback" table: the build, image digest and Worker versions that ran before it. The commands are also in [deployment.md "Rollback"](deployment.md#rollback).

- **API image.** Read the hook URL into the shell without echoing it (`read -rs RENDER_DEPLOY_HOOK_URL && export RENDER_DEPLOY_HOOK_URL`, then paste from your password manager). Then:

  ```bash
  python scripts/ops/render_deploy.py trigger --image-ref ghcr.io/nathan98000/atus-api@sha256:<previous digest>
  RENDER_ORIGIN="$ORIGIN" python scripts/ops/render_deploy.py wait --expect-build <previous commit sha>
  ```

  Then move the GHCR tag `live` back. `live` is the Image URL Render's service is configured with ([owner step 2.7](deployment.md#2-render-free-web-service)); until it moves, `deep-check.yml` fails on the build, and a Render deploy not made through the hook would bring back the image you rolled away from. After a deploy whose smoke failed, `promote` never ran and `live` still names the image you rolled back to: nothing moves ([Deploy](#deploy) step 6).
  - **Within 30 days of the Deploy run that deployed that digest:** Actions → that run → job `promote` → Re-run. GitHub re-runs a job only "up to 30 days after its initial run" (docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs, read 2026-10-21). **First check that no other Deploy run is in progress or waiting for approval** (`gh run list --workflow deploy.yml --limit 5`): `deploy.yml`'s deploys share one concurrency group (`deploy-production`), so the re-run would wait behind that run, possibly for days if it waits for approval, and a later Deploy dispatch would cancel the waiting re-run. Reject the pending run's deployment (that run → Review deployments → Reject) or cancel it (`gh run cancel <id>`), or move the tag by hand as below.
  - **Later, or while another Deploy run is pending, by hand** (what `promote` does; needs the `write:packages` scope on your gh token, `gh auth refresh -s write:packages` once):

    ```bash
    gh auth token | docker login ghcr.io -u Nathan98000 --password-stdin
    docker buildx imagetools create --prefer-index=false \
      --tag ghcr.io/nathan98000/atus-api:live ghcr.io/nathan98000/atus-api@sha256:<previous digest>
    docker buildx imagetools inspect ghcr.io/nathan98000/atus-api:live   # Digest: sha256:<previous digest>
    docker logout ghcr.io
    ```

    If `inspect` shows another digest, the tag names a new manifest: stop and point Render's Image URL at `ghcr.io/nathan98000/atus-api@sha256:<previous digest>` instead, until the next deploy's `promote` (then set it back to `:live`).

    A digest whose Deploy run never reached `promote` (a failed smoke whose release you keep, [Deploy](#deploy) step 6) has no `deployed-<commit>` tag yet: before `docker logout`, run the same `create` with `--tag ghcr.io/nathan98000/atus-api:deployed-<its commit sha>` as well, and `inspect` that tag too. `deep-check.yml` reads the commit it expects from the `live` digest's `deployed-` tag, and fails without one.

  GHCR keeps the newest 20 digests and `live` (`ghcr-cleanup.yml`). Render's dashboard can also roll back to an earlier deploy.
- **Edge** (SPA, snapshot, Worker and its vars; needs `npx --no-install wrangler login` or `CLOUDFLARE_API_TOKEN`):

  ```bash
  cd edge
  npx --no-install wrangler deployments list                      # find the previous version id
  npx --no-install wrangler versions view <version id> --json \
    | jq -r '.resources.bindings[] | select(.name == "SNAPSHOT_ID" or .name == "DATA_VERSION") | "\(.name) \(.text)"'
  npx --no-install wrangler rollback <version id> --message "rollback"
  cd .. && python scripts/ops/monitors.py edge --base-url "$SITE" \
      --expect-snapshot-id <its SNAPSHOT_ID> --expect-data-version <its DATA_VERSION>
  ```

  `versions view` prints the vars of the version you roll back to (read only; the locked wrangler reads them from Cloudflare's API, not yet run against it). "This run" in the summary of the Deploy run that deployed that version names the same two. With them, `monitors.py edge` fails unless the edge serves that release; without them it passes on any consistent edge, the one you rolled away from included (review round 4).

  - **Changed secrets.** If wrangler asks you to confirm because "The following secrets have changed since version … was deployed", confirming redeploys that version **with its old secret values**. After an edge-secret rotation, the old `EDGE_AUTH_SECRET` is no longer in the API's `ATUS_EDGE_SECRETS`, so every proxied request would get 403 `forbidden_origin`. An old `RENDER_ORIGIN`, or a revoked `NEON_API_KEY` (the governor then falls back to conservative mode), comes back the same way.
    - Decline, and pick a version deployed after the secret change (`npx --no-install wrangler deployments list`).
    - If only an older version will do, first make the API accept the old edge secret as well: Render `ATUS_EDGE_SECRETS=<current>,<EDGE_AUTH_SECRET_PREVIOUS from edge.env>`, "Save and deploy", wait until it is live. Then confirm.
    - Do not count on fixing it afterwards: `wrangler secret put` (4.148) refuses to edit a secret while a version other than the latest is deployed. Roll forward with a new deploy, then rotate again.
  - **Check one analysis through the site** as well as `monitors.py edge`, which never reaches the origin with the edge secret.

- **Keep the API and edge on the same data version.** If the two deploys carry different `DATA_VERSION`s, roll back the data binding as well (next item). Otherwise the edge cache stores nothing and the SPA shows its reload notice.
- **Browsers may hold HTML under rolled-back URLs.** Between a deploy and its rollback, a request for a file of the other version (`/snap/<snapshot_id>/…`, `/assets/<hash>.js`) gets the SPA's `index.html` with the one-year `immutable` Cache-Control of its path (`frontend/public/_headers`). The SPA re-fetches such a snapshot file once with `cache: "reload"`, so the snapshot recovers by itself. A bundle cached that way does not: that browser shows the boot fallback ("ATUS Explorer did not start") until its cache is cleared. Only a page that loaded during the gap and requested the other version's hashed bundle is affected; the SPA has a single entry bundle and no lazy chunks.
- **Data: the release switch in reverse** (ADR-013 "Rollback"). Steps 1 and 2 need no build, scan or CI, so they work even while [the image scan blocks every deploy](#the-image-scan-blocks-a-deploy), and they bring the API and the edge back to one release within minutes, instead of leaving them on different releases for a whole CI run and snapshot job.
  1. In Render → Environment, set `ATUS_DATABASE_URL` back to the previous project's `atus_api` DSN and `ATUS_EXPECTED_DATA_VERSION` to that release's `data_version`, together, then "Save and deploy", and wait until Render → Events shows it live.
  2. Roll the edge back right away, to the Worker version that ran before the release's deploy (the "Rollback" table of that Deploy run, "Before this run"; or `npx --no-install wrangler deployments list`): `cd edge && npx --no-install wrangler rollback <version id> --message "data rollback"`, as in the Edge item above. It restores the Worker's `DATA_VERSION`, `SNAPSHOT_ID` and the old snapshot, so the API and the edge agree again within minutes. If wrangler says secrets have changed since that version, read the Edge item first: after a release switch the changed secret is normally the new project's `NEON_API_KEY`, which the rollback then puts back as it was; decline if any other secret (an edge-secret rotation) is listed.
  3. Make `releases/current.json` on `main` name the previous release again (`git checkout <commit of the previous release> -- releases/current.json`). If the governor reads Neon usage, set `NEON_PROJECT_ID` in `edge/wrangler.jsonc` back too. Commit and push. Until this lands, every deploy from `main` would publish the newer release again.
  4. Wait until CI on that push has passed (`gh run watch`): `deploy.yml`'s preflight refuses a commit without a successful `ci.yml` run on a push to `main`. Then `gh workflow run deploy.yml --ref main -f reason="data rollback to <tag>"` and approve, so `main`, the Worker's code and the snapshot agree. It rebuilds and scans the image: if a red CI run or the scan blocks it, the rollback from steps 1-2 stays in place meanwhile.
  5. If the governor reads Neon usage: step 2's version may carry the previous project's `NEON_API_KEY`, but nothing else keeps it (wrangler cannot read a Worker secret back, and `edge.env` holds the newer project's key), so create a new project-scoped key for the previous project in Neon, load it with `npx --no-install wrangler secret put NEON_API_KEY` once step 4 has deployed (wrangler refuses to edit a secret while an older version is deployed), and revoke the newer project's key. Otherwise the governor may poll the previous project with the newer project's key: every poll fails, and once its last figures are a day old it runs in conservative mode (a daily ceiling of 2.903 CU-h instead of 10).
  6. Check that `curl -s "$SITE/api/_edge/health"` shows the previous `data_version`.

  Keep the newer project; it is deleted only with the owner's approval.
- **API host:** see [Render suspends the service](#render-suspends-the-service).

### The image scan blocks a deploy

`image.yml`'s Trivy step fails the image job on any HIGH or CRITICAL vulnerability in the image that has a fix, and when Trivy cannot download its vulnerability database. `ci.yml` then fails too (`e2e-stack` needs the image), so `deploy.yml`'s preflight refuses the commit, and `deploy.yml`'s own build (always from scratch) fails at the same step. Every deploy stops: code, a data release's switch, and the `deploy.yml` step of a data rollback.

1. **Read the scan step** (Actions → the run → job Image → "Scan the image"): the package, the vulnerability and its fixed version. No table but a download or network error is transient: re-run the job later.
2. **Fix forward when you can.**
   - A Debian package of the base image: bump the base digest (`python:3.12-slim@sha256:…` on both `FROM` lines of `Dockerfile` and in `ARG PYTHON_DIGEST`). Dependabot proposes it after its 7-day cooldown; by hand, `docker buildx imagetools inspect python:3.12-slim` shows the current digest. The Dockerfile never runs `apt-get upgrade`, so the fix arrives only with a rebuilt upstream image.
   - A Python wheel: bump it in the locks (`requirements/compile.sh --upgrade-package <name>`).
3. **Otherwise accept it for a short, recorded time.** Only when the advisory shows that the vulnerable code is not reachable in the API, add it to `.trivyignore` in a pull request: a comment with the date, who reviewed it and why, then the ID with an expiry at most 31 days out (`CVE-2026-12345 exp:2026-12-02`; the file's header has the format). Trivy stops ignoring it on that date; `tests/deploy/test_supply_chain.py` refuses an entry without a reason or with a later expiry. Remove the entry with the fix. The SARIF report still lists accepted entries.
4. **Rollbacks need no pipeline.** The API rolls back through the Render deploy hook and the edge through `wrangler rollback` ([Rollback](#rollback)); neither builds or scans. A data rollback's steps 1-2 are those two; its manifest commit and `deploy.yml` run can wait until the scan passes.

### A dependency audit blocks a deploy

`ci.yml` audits what the deployed artifacts run: `pip-audit` of `requirements/api.lock.txt` (job Supply chain), and `npm audit --omit=dev` of the SPA's runtime packages at high and above (job Frontend) and of the Worker's at every severity (job Edge Worker). Each fails on a known advisory whether or not a fixed version exists. The push run then fails, so `deploy.yml`'s preflight (`github_ops.py deploy-gate`) refuses the commit: every deploy stops, hotfixes and the `deploy.yml` step of a data rollback included. The running service is not affected. Each audit runs through `deploy/ci/audit_gate.py` with its own reviewed allowlist (review round 3; before, a disclosed advisory with no fix blocked every deploy until someone edited `ci.yml`).

1. **Read the failed step** (Actions → the run → the job → its audit step): the package, the advisory ID and whether a fixed version exists. For npm the gate prints a `[FAIL]` line per advisory; pip-audit prints its own table. An error from the registry or the advisory service (no table, no `[FAIL]` line) is transient: re-run the job.
2. **Fix forward when you can.**
   - Python: `requirements/compile.sh --upgrade-package <name>`, then commit the locks.
   - npm: `npm update <name>` in `frontend/` or `edge/` (or a new range in its `package.json`), then commit `package-lock.json`.
3. **Otherwise accept it for a short, recorded time.** Only when the advisory shows that the vulnerable code is not reachable in what that tree ships (the API, the SPA bundle, the Worker), add it in a pull request to the allowlist of the job that failed: `.pip-audit-ignore` (the API lock), `frontend/.npm-audit-ignore` or `edge/.npm-audit-ignore`. Write a comment with the date, who reviewed it and why, then the ID with an expiry at most 31 days out (`GHSA-xxxx-xxxx-xxxx exp:2026-12-02`). pip-audit takes a `GHSA-`, `CVE-` or `PYSEC-` ID and also matches an advisory's aliases; npm takes the `GHSA-` ID from the advisory's github.com/advisories URL. `deploy/ci/audit_gate.py` stops accepting an entry on its expiry date and refuses a file with an entry that has no reason or a later expiry (so does `tests/deploy/test_supply_chain.py`). Remove the entry with the fix: for npm, the gate notes an entry that no longer matches anything.
4. **Rollbacks need no pipeline**, as for the image scan ([The image scan blocks a deploy](#the-image-scan-blocks-a-deploy), step 4).

### Serving-DB build and restore

Background: ADR-013 Decisions 6–8 and [deployment.md steps 1, 2 and 5](deployment.md#1-build-the-serving-db-and-its-release-artifact). The full database is only read.

**Build** (your machine):

1. **Start a new, empty PostgreSQL 16 database.** For example, the stack's `db` service under its own compose project. It creates database `atus` owned by the non-superuser `neondb_owner`, on `127.0.0.1:5470` (or `ATUS_STACK_DB_PORT`):

   ```bash
   cp deploy/stack/stack.env.example .env.stack     # then fill in every empty ATUS_STACK_* secret; .env.* is gitignored
   python3 -c 'import secrets; print(secrets.token_urlsafe(32))'   # one fresh value per secret
   docker compose -p atus-build --env-file .env.stack -f docker-compose.prod.yml up -d --wait db
   ```

2. **Build and dump.** Export `ATUS_SERVING_DATABASE_URL` (the `neondb_owner` DSN of that database). `ATUS_DATABASE_URL` is the full database. Then:

   ```bash
   atus build-serving-db --artifact-dir ~/atus-artifacts/<release>-<UTC date> --report build-report.json
   atus compare-serving-db --specs 200 --report compare-report.json
   ATUS_DATABASE_URL="$ATUS_SERVING_DATABASE_URL" atus verify-serving-db \
       --manifest ~/atus-artifacts/<dir>/atus-serving-<release>-<build_id>.manifest.json --explain
   ```

   The build refuses a source that has no passing `validate-db` and `validate-analytics` results recorded for its loaded data. With `--artifact-dir` it first resolves and runs `pg_dump` (local, else the `postgres` image through Docker), so a missing client stops it while the target is still empty. It writes the dump, `.sha256` and manifest right after the build, and the `--report` before the dump. A built target refuses a second build, so if the dump still fails (a full disk, an image pull), drop and recreate the target as an empty database and run the build again. Run `atus validate-analytics` only on restored copies: it writes to `validation_results`.
3. **Check the size.** Compare the manifest's sizes with the provider limit. The restore enforces `--size-limit-bytes`, default 1,000,000,000.

**Restore into Neon** (owner; [deployment.md step 5](deployment.md#5-load-the-serving-db-into-neon-owner)). Use one new project per release, over the direct endpoint, never `-pooler`. Keep one secrets file per project, so that a rollback still has the previous project's DSN. Prefer the file to an exported `ATUS_OWNER_DATABASE_URL`: the restore takes the exported one first, and refuses when it names another database than the file's (the API role's credentials are written to the file).

```bash
# ~/.config/atus/neon-<release>-<build8>.env (mode 600) holds
#   ATUS_OWNER_DATABASE_URL='postgresql://neondb_owner:...@ep-....neon.tech:5432/atus?sslmode=verify-full&sslrootcert=system'
scripts/ops/restore_serving_db.sh --artifact ~/atus-artifacts/<dir>/atus-serving-<release>-<build_id>.dump \
    --secrets-file ~/.config/atus/neon-<release>-<build8>.env --report restore-report.json
```

This step **(wakes Neon)**. Do not pass `--verify-content-hash` on Neon: it re-reads every row, which costs about the data's size in egress. The script writes `ATUS_API_DB_PASSWORD` and `ATUS_API_DATABASE_URL` into the secrets file. The report has the checks, the metered size and each step's duration (`seconds`).

TLS needs the system's CA roots on your machine. The script finds them itself (macOS `/etc/ssl/cert.pem`) unless `SSL_CERT_FILE` names another bundle, and hands them to the `postgres:16` docker client when there is no local `pg_restore`/`psql` 16 or newer ([deployment.md, "TLS to the database"](deployment.md#tls-to-the-database)). On a machine without a system bundle, `export SSL_CERT_FILE=<CA bundle>` first. "certificate verify failed" means no roots were found (or the server is not the one named); never work around it with `sslmode=require`, which the restore upgrades to `verify-full` for any remote host anyway (review round 3).

**Restore after a lost project.** The release artifact is the backup.

1. Create a new Neon project ([owner steps 3.2–3.4](deployment.md#3-neon-free)).
2. Fetch and verify the published assets:

   ```bash
   python scripts/ops/release_manifest.py fetch --out ~/atus-artifacts/restore
   ```

3. Restore as above.
4. Set only `ATUS_DATABASE_URL` on Render ("Save and deploy"). The same artifact carries the same `data_version`, so `ATUS_EXPECTED_DATA_VERSION`, the snapshot and the Worker's release vars do not change, and neither does its cache scope (step 6).
5. Update `NEON_PROJECT_ID` and `NEON_API_KEY` if the governor uses them.
6. **If a credential leaked** (the `neondb_owner` DSN or `NEON_API_KEY`, [deployment.md "Rotation"](deployment.md#rotation) item 7), bump `EPOCH` in `edge/wrangler.jsonc` and deploy once step 4 is live. Otherwise the Worker keeps serving every result KV stored from the old project (`X-Cache: edge`) for up to 30 days, whatever the leak changed there. Step 4's restart empties the API's in-process cache, and the snapshot is built from the release dump. After a project lost without a leak, the cached results are the release's own: keep them (review round 4).

**Re-apply roles** on a restored serving database (for example after a role change in `scripts/ops/roles.sql`):

```bash
scripts/ops/restore_serving_db.sh --artifact <the release dump> --secrets-file <that project's file> --roles-only
```

It refuses a database without the serving marker. It also never replaces the API role's password unasked: when the secrets file holds no `ATUS_API_DB_PASSWORD` (a wrong `--secrets-file`, or none at that path while `ATUS_OWNER_DATABASE_URL` is exported) and the role exists, it stops before changing anything; pass the file the restore wrote, or `--rotate-api-password` to rotate on purpose. When it gives an existing role a new password, it first locks the role out (`NOLOGIN`) and ends its open sessions, and applies `roles.sql` (which sets `LOGIN` again) only once none is left; if one cannot be ended it stops there, the role still locked out, and says how to end them (review round 3). Its checks read the planner statistics from `pg_stats`, which a Neon suspend keeps, so it passes after a suspend too. Whenever `roles.sql` set a new password (`--rotate-api-password`, or a first run), the output says so in a note, whether the checks then passed, failed, or the run stopped with an error after `roles.sql` (the new password is in effect anyway), and only the file's `ATUS_API_DATABASE_URL` works from then on: update Render's `ATUS_DATABASE_URL`.

**Finish a restore that failed after `pg_restore`** (for example `roles.sql` refused by the provider: the error shows PostgreSQL's reason). `pg_restore` had committed, so rerunning the restore is refused ("the target database is not empty", with a pointer to this). Fix the cause, then run the same command with `--roles-only`: it applies `roles.sql`, writes the API credentials, runs `VACUUM (ANALYZE)` because the tables have no planner statistics yet, and runs every check. A new database (a new Neon project) is never needed for this.

### Data release

The normative procedure is ADR-013 "Release procedure on the free stack (§15)". Command by command:

1. **Full database.**

   ```bash
   atus download && atus extract && atus validate-source && atus migrate \
     && atus load --validate && atus validate-db && atus validate-analytics
   ```

   Then record the expected answers from a local API on the full database, and stop that API again: step 5 starts another one on the same port, which cannot bind while this one runs.

   ```bash
   atus api &
   python scripts/replay_deployed.py --base-url http://127.0.0.1:8000 --record ~/atus-artifacts/expected-<release>.json
   kill %1
   ```

2. **Build and prove:** [Serving-DB build and restore](#serving-db-build-and-restore), then the [Restore drill](#restore-drill), which includes the HTTP equivalence harness.
3. **Publish (owner).** Create an immutable GitHub release with the dump, its `.sha256` and the manifest. Then name it in the repository:

   ```bash
   gh release create data-<release>-<build_id> <dump> <dump>.sha256 <manifest> \
       --title "Serving database <release> (<build_id>)" --notes "<data_version>"
   python scripts/ops/release_manifest.py write --artifact-dir <artifact dir> --tag data-<release>-<build_id>
   python scripts/ops/release_manifest.py check --require-published
   ```

   Commit `releases/current.json` (and `NEON_PROJECT_ID` in `edge/wrangler.jsonc` if used). Data release tags do not match `v*`, so they deploy nothing.
4. **New Neon project and restore (owner):** [Serving-DB build and restore](#serving-db-build-and-restore). Never restore a second copy into the current project: two copies exceed its 1 GB.
5. **Smoke a local API against the new project (wakes Neon).** Start `atus api &` (development mode, loopback) with `ATUS_DATABASE_URL` set to that project's `ATUS_API_DATABASE_URL` (`verify-full` + `system`: `atus api` sets `SSL_CERT_FILE` to the system bundle when it is unset, as the restore does), then replay against it with the release's `data_version` (the manifest from step 3), and stop it:

   ```bash
   python scripts/replay_deployed.py --base-url http://127.0.0.1:8000 \
       --expected ~/atus-artifacts/expected-<release>.json \
       --expect-data-version "$(jq -r .data_version releases/current.json)" --report replay-local.json
   kill %1
   ```

   `--expect-data-version` fails the replay unless the new project answered. Without it, an API still running from step 1 (the full database) would answer instead, compare the full database with itself, and pass; the replay also fails when the site reports the data version the expected file was recorded from.

6. **Switch.**
   1. Push the commit from step 3. Wait until CI on that push has passed (`gh run watch`; `deploy.yml`'s preflight refuses the commit until then), then run `gh workflow run deploy.yml --ref main -f reason="data release <tag>"`.
   2. While `deploy` waits for approval (its snapshot is already built), set Render's `ATUS_DATABASE_URL` and `ATUS_EXPECTED_DATA_VERSION` (the manifest's `data_version`) together, "Save and deploy", and wait until Render → Events shows it live. Until the next step the API answers with the new version while every page load still reads the old snapshot, and the Worker stores nothing in KV. Every visitor who opens an analysis the snapshot does not hold — in an open tab, after a reload, or in a new tab — gets it from the new release next to starter examples and descriptions from the old one, and sees a notice that the service is switching data releases and that reloading does not change that yet (no "Reload page" button: a reload loads the same old snapshot). After `deploy` publishes the new snapshot, the notice in open tabs offers the reload within about a minute (each visible tab re-reads the pointer every minute), and the reload then helps. Keep this window short: approve `deploy` as soon as Render shows the switch live.
   3. If used, load the new project's `NEON_API_KEY` with `npx --no-install wrangler secret put NEON_API_KEY`.
   4. Approve `deploy`. Its wait step refuses to publish anything at the edge unless Render's `/health` reports the new `ATUS_EXPECTED_DATA_VERSION`, and its smoke checks `X-Data-Version`. From the push in 6.1 on, every deploy from `main` carries the new release: a hotfix approved before the Render switch fails at that wait (nothing is published at the edge).
7. **Verify (at most 40 requests; wakes Neon):**

   ```bash
   python scripts/replay_deployed.py --base-url "$SITE" --expected ~/atus-artifacts/expected-<release>.json \
       --expect-data-version "$(jq -r .data_version releases/current.json)" --report replay.json
   ```

8. **Keep the previous project** until the owner approves its deletion. Rollback is in [Rollback](#rollback), "Data".

### New ATUS year

A new multi-year file (for example 2003–2026, release `0326`) is a data release with extra steps first. They are in ADR-013 "New ATUS year procedure" and [docs/source-data.md "Adding the next release"](source-data.md#adding-the-next-release-eg-20032026-0326):

1. Read BLS's release notes and "Changes between data files".
2. Add `multiyear_release("0326", first_year=2003, last_year=2026, expected_rows={...})` to `_REGISTRY` in `src/atus_pipeline/sources.py`. The counts come from each new `*_info.txt`.
3. Generate the lexicon and review the diff against `activity_lexicon_0325.csv`. Add its counts to `tests/unit/test_lexicon_reference.py`. Review the presets in `src/atus_pipeline/analytics/spec.py` and the benchmark codes for retired or renamed codes.

   ```bash
   python scripts/extract_lexicon.py <lexiconnoex0326.pdf> data/reference/activity_lexicon_0326.csv
   ```

4. Run the pipeline with `ATUS_RELEASE=0326`.
5. **Benchmarks.** Run the 24 existing benchmarks unchanged. If BLS revised a published value, record the revision; never edit an expectation to make it pass. Add the new year's published Table A-1 values as new benchmarks in `src/atus_pipeline/analytics/benchmarks.py`.
6. Continue with the [Data release](#data-release) runbook. Re-check the serving database's size against the provider limit: release 0325 uses 65% of 10^9 B after a restore (ADR-013).
7. **Frontend.** Years, the default year and the year pickers come from `/meta`; in production that is the static snapshot, which `scripts/build_snapshot.py` builds from the release's `/meta`. No frontend change is expected. `frontend/src/pages/newSurveyYear.test.tsx` and `frontend/e2e/new-survey-year.spec.ts` serve a `0326` `/meta` with years through 2026 and check that every year control follows it and that 2020 stays a gap (b2e44a5). After the deploy, still check that the year pickers list the new year. The picture a shared link shows holds the latest numbers: draw it again with `node scripts/share-image.mjs <site>` in `frontend/`, against a local site over the new data, and commit it.

### Restore drill

Restore every release artifact once, as production will, into a fresh cluster with Neon's Postgres major and a non-superuser owner not named `atus`. Do this before publishing. ADR-013 Decision 8 records the 2026-10-20 drill (illustrative timings on a shared laptop). The timed drill ran alone on 2026-10-21: the restore tool took 15.6 s of wall time (`pg_restore` 8.0 s, `VACUUM (ANALYZE)` 1.3 s, the serving checks with the full content hash 5.2 s), all 22 checks passed, and `sum(pg_database_size)` was 649,903,180 B ([record, section 3](../loadtests/results/2026-10-21-emulation.md#3-a-restore-drill-timed)). It used the stack's unconstrained `postgres:16`, so the time does not transfer to Neon.

1. **A fresh cluster.** The stack's `db` service: `postgres:16`, `jit=off`, owner `neondb_owner`. Set `ATUS_STACK_DB_PORT` if another stack already uses port 5470.

   ```bash
   docker compose -p atus-drill --env-file .env.stack -f docker-compose.prod.yml up -d --wait db
   ```

2. **A drill secrets file.** In an editor, create `~/.config/atus/drill.env` (mode 600) with `ATUS_OWNER_DATABASE_URL='postgresql://neondb_owner:<ATUS_STACK_OWNER_PASSWORD>@127.0.0.1:<port>/atus'`.
3. **Restore and check.** The report holds each step's duration and the total.

   ```bash
   scripts/ops/restore_serving_db.sh --artifact <dump> --secrets-file ~/.config/atus/drill.env \
       --verify-content-hash --report drill-report.json
   ```

4. **Prove it.** Run `atus validate-analytics` and the benchmark tests with `ATUS_DATABASE_URL` set to the drill's owner DSN:

   ```bash
   atus validate-analytics
   ATUS_DATA_QUALITY=1 pytest tests/data_quality/test_analytics_benchmarks.py tests/data_quality/test_api_benchmarks.py
   ```

   `compare-serving-db` prints both data versions, and refuses (exit 1, nothing compared) when both sides name the same database, when the full side is a serving database, or when the serving side has no serving marker: an `ATUS_DATABASE_URL` left on the drill would otherwise compare the drill with itself and pass (review round 3). Then, with `ATUS_DATABASE_URL` set back to the full database and `ATUS_SERVING_DATABASE_URL` set to the drill's `ATUS_API_DATABASE_URL`:

   ```bash
   atus compare-serving-db --specs 150 --report compare-drill.json
   scripts/equivalence/run.sh setup        # once: the 387fc2d baseline
   scripts/equivalence/run.sh --specs docs/evidence/phase5/equivalence/specs --out <dir> \
       --serving-secrets-file ~/.config/atus/drill.env --jobs 1
   ```

   Never run `atus validate-db` or `tests/data_quality/test_full_database.py` on the drill: they check the full database and fail by design.
5. **Tear down:**

   ```bash
   docker compose -p atus-drill --env-file .env.stack -f docker-compose.prod.yml down -v
   ```

   Then delete `drill.env`.
6. **Optionally smoke the image on the same dump**, after the teardown: the stack's `dump` profile restores it into a stack of its own and runs the smoke probe against it. Not while the drill runs: that stack's `db` publishes the same `127.0.0.1:${ATUS_STACK_DB_PORT}` as the drill's (5470 by default). Nor in the drill's own project (`-p atus-drill`) to share its database: there the stack's `roles` service would re-apply `roles.sql` with the stack's `ATUS_STACK_API_DB_PASSWORD`, replacing the `atus_api` password that `drill.env` holds. Set `ATUS_STACK_DUMP` in `.env.stack` to the dump, then:

   ```bash
   docker compose -p atus-drill-smoke --env-file .env.stack -f docker-compose.prod.yml --profile dump up -d --wait api
   docker compose -p atus-drill-smoke --env-file .env.stack -f docker-compose.prod.yml --profile smoke run --rm smoke
   docker compose -p atus-drill-smoke --env-file .env.stack -f docker-compose.prod.yml --profile dump --profile smoke down -v
   ```

   The teardown names both profiles: a plain `down -v` leaves the exited `restore` container behind. This is the same check as [deployment.md step 2](deployment.md#2-restore-drill).

### Incident first steps

1. **Find which tier fails.** These use at most 10 Worker requests (the deep check retries through a cold start) and none reach Neon:

   ```bash
   curl -sS -o /dev/null -w '%{http_code}\n' "$SITE/"          # static floor: never invokes the Worker
   curl -sS "$SITE/api/_edge/health"                            # Worker alive; DATA_VERSION, SNAPSHOT_ID
   python scripts/ops/monitors.py deep --base-url "$SITE"       # /api/health -> Render /health (may wake Render)
   python scripts/ops/monitors.py quota --base-url "$SITE"      # governor budgets; needs EDGE_OPS_TOKEN
   ```

2. **Read the error code** of a failing request (browser network panel: `error.code`, `details.reason`, `details.budget`) and look it up below.
3. **Look at the providers:**
   - Render → the service → Events (deploys, restarts, "Image Pull Failed", suspension notices) and Logs. The logs are one JSON access line per request (`status`, `error`, `db_ms`, `request_id`, `edge_authenticated`) plus a metrics event every 5 minutes while requests arrive; Render keeps them for 7 days.
   - Cloudflare → Workers → `american-time-use` → Logs (one line per `/api` request with outcome, origin status and `Server-Timing`) and Deployments.
   - Neon → the release project: compute state, Monitoring, usage (compute hours, network transfer, storage), any quota notice.
   - GitHub → Actions: the latest monitor runs, and the latest Deploy run's summary.
   - Email notices from Render, Neon, Cloudflare and GitHub.
4. **Ask the origin directly, if needed.** This bypasses the Worker and costs Render outbound. Export `ATUS_OPS_TOKEN` from `edge.env` first.

   ```bash
   curl -sS "$ORIGIN/health"                                               # build; touches nothing
   curl -sS -H "Authorization: Bearer $ATUS_OPS_TOKEN" "$ORIGIN/metrics"   # counters since the process started
   curl -sS -H "Authorization: Bearer $ATUS_OPS_TOKEN" "$ORIGIN/ready"     # data_version vs expected; reads the DB (can wake Neon) only when its snapshot is older than ATUS_API_SNAPSHOT_TTL_S (600 s), so check snapshot_age_s
   ```

5. **Contain:**
   - roll back if the incident started with a deploy;
   - rotate any secret that may have leaked;
   - for quota problems, follow [A quota is exhausted](#a-quota-is-exhausted).

   Do not redeploy blind.
6. **Write down** the times (UTC), the codes and what you changed. If a limit changes, update ADR-012 or ADR-015 and `docs/deployment.md`.

| Symptom | Likely cause | Next step |
|---|---|---|
| `$SITE/` fails | Cloudflare, or a broken Worker deploy | Cloudflare status; Deployments; edge [rollback](#rollback) |
| `/api/*` gives a non-JSON 429 (the SPA says "daily request allowance reached"), or Cloudflare's Error 1027 page with another status (a 5xx looks like a cold start to the SPA, another 4xx like a generic error) | Worker 100,000 requests/day used | [quota runbook](#a-quota-is-exhausted) |
| 503 `service_waking` | Render spinning up, or suspended (its answer then is undocumented; [security.md R13](security.md#accepted-risks)) | normal if it lasts about a minute; if it persists, Render → Events and [Render suspends the service](#render-suspends-the-service), and set the [pause switch](#pausing-the-api) |
| 503 `api_paused` | the owner's pause switch is on (`/api/_edge/health` shows `api_paused`) | intended while the API is paused; [Pausing the API](#pausing-the-api) to clear it |
| 502 `upstream_unavailable`, `reason` `not_configured` (Workers Logs: `origin_not_configured`, for either cause) | Worker secret `RENDER_ORIGIN` missing or invalid, or `EDGE_AUTH_SECRET` missing | `npx --no-install wrangler secret list` in `edge/` shows which name is absent; put it from `edge.env` (`wrangler secret put RENDER_ORIGIN` or `EDGE_AUTH_SECRET`) |
| `upstream_unavailable`, `reason` `connect_failed`, `circuit_open` or `platform_error` | Render down, suspended, or image pull failed | Render → Events; [Render suspends the service](#render-suspends-the-service) |
| `upstream_unavailable`, `reason` `origin_timeout` | a 524: the origin held the request past the proxy timeout | Render logs for `analysis_timeout` and `db_ms` |
| 403 `forbidden_origin` through the site | the Worker's `EDGE_AUTH_SECRET` is not in the API's `ATUS_EDGE_SECRETS` (a rotation step skipped) | [rotation](#rotating-tokens-and-secrets), edge secret |
| 503 `capacity_unavailable` | governor error, Durable Object quota, or `IP_HMAC_KEY` missing (`ip_hmac_key_not_configured` in Workers Logs) | Workers Logs; [quota runbook](#a-quota-is-exhausted) |
| 503 `daily_capacity_reached`; 429 `rate_limited` with `budget: "prefix"` or `"metadata"` | the governor's daily caps (by design), or the API's own backstop cap (`atus_daily_cap_used` on `/metrics`), which counts only analyses that reached the engine ([ADR-012](adr/ADR-012-load-and-quota-protection.md#daily-cap-process-wide-backstop)) and resets on a restart | quota report; [deployment.md "Scraping-burst scenarios"](deployment.md#scraping-burst-scenarios) |
| 503 `capacity_paused` | the governor's monthly Neon pacing | [quota runbook](#a-quota-is-exhausted) |
| 503 `database_paused` | Neon compute or egress quota exhausted | [quota runbook](#a-quota-is-exhausted) |
| 503 `database_unavailable` | Neon unreachable, wrong credentials or TLS failure | Neon console; Render logs (driver class, SQLSTATE); Render's `ATUS_DATABASE_URL`. The governor refunds these answers, so no network is locked out and the day's compute is not spent while the connection fails (ADR-015 amendments, review round 3); the API gives back its own daily-cap unit and analysis token for each (ADR-012, review round 4) |
| 503 `data_version_mismatch` | Render's `ATUS_EXPECTED_DATA_VERSION` differs from the database's | finish or reverse the release switch ([Rollback](#rollback), "Data") |
| 503 `data_not_loaded` or `schema_not_initialized` | `ATUS_DATABASE_URL` points at the wrong or an empty database | the DSN vs the restored project |
| 503 `overloaded` or `analysis_timeout` | load, or a slow plan | Render logs `db_ms`; `/metrics`; compare with the emulation's numbers ([`../loadtests/results/2026-10-21-emulation.md`](../loadtests/results/2026-10-21-emulation.md): at 0.25 CU sheds start at 4 concurrent clients, and the F66 compare takes 69–71 s of the 85 s timeout) |
| no monitor emails, no recent monitor runs | scheduled workflows disabled | [Scheduled workflows were disabled](#scheduled-workflows-were-disabled) |
| deep check fails with `[FAIL] api_health: build <X>, expected <Y>` | Render runs another image than the one tagged `live`: a deploy that failed after its Render hook (a smoke, or the wait or `wrangler deploy`; `promote` skipped), an API rollback whose tag has not moved yet, or a Render deploy not made through the hook that brought back another image. A deep check during a deploy may see the old build: re-run it first | if X is the build you mean to run, move the tags: [Deploy](#deploy) step 6, or [Rollback](#rollback) after an API rollback; otherwise redeploy the `live` digest through the hook ([Rollback](#rollback), API image, with build Y) |
| deep check fails at "Which build should run (the `live` tag)" | the run's token may not read the package's versions (401/403), or no version is tagged `live` | [The deep check cannot read the live tag](#the-deep-check-cannot-read-the-live-tag) |

### Rotating tokens and secrets

The procedures are in [deployment.md "Rotation"](deployment.md#rotation). `tests/deploy/test_packaging_files.py::test_every_secret_has_a_rotation_entry` keeps that list complete. Commands and checks:

| Secret | Commands | Check afterwards | Visitors |
|---|---|---|---|
| Edge secret (`EDGE_AUTH_SECRET` / `ATUS_EDGE_SECRETS`) | `scripts/ops/gen_edge_secrets.sh --rotate EDGE_AUTH_SECRET` (keeps the old value as `EDGE_AUTH_SECRET_PREVIOUS`, the value the Worker sends until the `wrangler secret put` below, and refuses another such rotation until `--finish-rotation`) → Render `ATUS_EDGE_SECRETS=<new>,<old>` (`<old>` = `EDGE_AUTH_SECRET_PREVIOUS`), Save and deploy, wait for live → in `edge/`: `grep '^EDGE_AUTH_SECRET=' ~/.config/atus/edge.env \| cut -d= -f2- \| npx --no-install wrangler secret put EDGE_AUTH_SECRET` → Render `ATUS_EDGE_SECRETS=<new>`, Save and deploy → `gen_edge_secrets.sh --finish-rotation` | `monitors.py deep`; one analysis on the site; `curl -s -o /dev/null -w '%{http_code}' "$ORIGIN/api/v1/meta"` still prints 403 | none, if the order is kept |
| Worker `OPS_TOKEN` (GitHub `EDGE_OPS_TOKEN`) | `gen_edge_secrets.sh --rotate OPS_TOKEN` → `grep '^OPS_TOKEN=' ~/.config/atus/edge.env \| cut -d= -f2- \| npx --no-install wrangler secret put OPS_TOKEN` → `grep '^OPS_TOKEN=' ~/.config/atus/edge.env \| cut -d= -f2- \| gh secret set EDGE_OPS_TOKEN --env ops` (and `--env production` if set there) | `gh workflow run quota-report.yml` | none |
| API `ATUS_OPS_TOKEN` | `gen_edge_secrets.sh --rotate ATUS_OPS_TOKEN` → Render env, Save and deploy | `/metrics` with the new bearer | none |
| `atus_api` password | `scripts/ops/restore_serving_db.sh --artifact <release dump> --secrets-file <project file> --roles-only --rotate-api-password` (it first locks the role out and ends its open sessions, then resets every setting of the role; review round 3) → copy the new `ATUS_API_DATABASE_URL` to Render's `ATUS_DATABASE_URL`, Save and deploy (the restart empties the API's in-process cache). If it may have leaked, then bump `EPOCH` in `edge/wrangler.jsonc` and deploy: the holder could change the role's settings, output precision among them, and KV would keep serving results computed under them for up to 30 days, since nothing else changes its scope (review round 4) | the restore's `[PASS] restore: API role settings are roles.sql's alone`, `[PASS] restore: API role's earlier sessions ended` and `[PASS] serving: no large objects` (roles.sql prints how many large objects of the role it removed; review round 4) (if it stops because a session could not be ended, restart the compute: Neon → the branch → Postgres database → Computes → the compute's menu → Restart compute, which ends every connection; then run it again); `monitors.py deep`, then one uncached analysis (wakes Neon) | the API cannot connect between the two steps (503 `database_unavailable`); do it while idle |
| Cloudflare API token (90-day TTL) | a new Custom token with the same scope ([owner step 1.5](deployment.md#1-cloudflare-workers-free)) → check it in `edge/`: `read -rs CLOUDFLARE_API_TOKEN && export CLOUDFLARE_API_TOKEN` (paste; nothing is shown), `test -n "$CLOUDFLARE_API_TOKEN" && CLOUDFLARE_ACCOUNT_ID=<Account ID> npx --no-install wrangler deployments status` (authenticates, changes nothing; `wrangler deploy --dry-run` never authenticates, and without the `test -n` an empty paste would fall back to your OAuth login), `unset CLOUDFLARE_API_TOKEN` → `gh secret set CLOUDFLARE_API_TOKEN --env production` (paste at the prompt) → delete the old token. If it leaked (or the Cloudflare account did), then in this order ([deployment.md "Rotation"](deployment.md#rotation), item 5): look for versions you did not deploy with `npx --no-install wrangler deployments list`; replace them with a `deploy.yml` deploy of a new commit that sets a fresh `ASSET_SALT` (`openssl rand -hex 8`) in `frontend/src/deploy/assetNames.ts`, never with `wrangler rollback`; straight after, rotate every Worker secret, since code deployed with the token can read and set them all: `IP_HMAC_KEY` first, which invalidates every KV entry and moves the Worker to a fresh governor instance, so nothing that code wrote counts any more (ADR-015), then `OPS_TOKEN`, the edge secret `EDGE_AUTH_SECRET` and, if set, `NEON_API_KEY` with its restore into a new project (the rows here), and put `RENDER_ORIGIN` again; set the pause switch's `API_PAUSED_UNTIL` and `API_PAUSED_REASON` again with `deploy.yml` (`pause-api` or `resume-api`), since the token can change them ([Pausing the API](#pausing-the-api)). Do not rely on an `EPOCH` bump (its next value is public), and never roll back to a version from before the rotation | the next Deploy run, which repeats the read check before the Render hook (an expired or revoked token stops it there, nothing changed) and proves the deploy permission at `wrangler deploy` | none |
| Cloudflare analytics token (optional, 90-day TTL) | a new Custom token with Account Analytics: Read on this account ([owner step 4.3](deployment.md#4-github-repository-nathan98000atus-stays-public)) → `gh secret set CLOUDFLARE_ANALYTICS_TOKEN --env ops` (paste at the prompt) → delete the old token | `gh workflow run quota-report.yml`: the "Worker requests today" line passes | none |
| Render deploy hook | Render → Settings → Deploy Hook → Regenerate (the old URL stops at once) → `gh secret set RENDER_DEPLOY_HOOK_URL --env production` | the next Deploy run | none |
| `IP_HMAC_KEY` | `gen_edge_secrets.sh --rotate IP_HMAC_KEY` → `wrangler secret put IP_HMAC_KEY` piped as above, best soon after 00:00 UTC | `monitors.py quota` | the Worker moves to a fresh governor instance, so every count restarts and the day can admit up to its daily budgets again; every KV entry is orphaned and computed again on its next request |
| Neon owner password, `NEON_API_KEY` | reset in the Neon console and update the project's `neon*.env`; revoke and re-create the key, then `npx --no-install wrangler secret put NEON_API_KEY`. If either may have leaked (or the Cloudflare deploy token while the key was set), restore the release into a new project ([Serving-DB build and restore](#serving-db-build-and-restore), "Restore after a lost project"), switch Render's `ATUS_DATABASE_URL` to it, then bump `EPOCH` in `edge/wrangler.jsonc` and deploy (the same release keeps its `data_version`, so KV would keep serving results computed on the old project for up to 30 days; review round 4), re-create the key for the new project, and ask to delete the old one. A content-hash check of the old project is no substitute: an owner can change what `atus_api` computes without changing any row (a row-level security policy, a `search_path` setting), and that check re-reads rows only (review round 3) | `monitors.py quota` (last poll error); after a leak, the new project's restore passed and `monitors.py deep` reads its data version | a leak: none, if the switch follows the release procedure |

After a suspected leak, rotate first: the secret, and every secret it exposes ([security.md, "Leaked tokens"](security.md#10-leaked-tokens)). Then look for use in Render logs, Workers Logs and Neon ([deployment.md "Rotation"](deployment.md#rotation)). What each leaked secret allows is in [security.md, "Leaked tokens"](security.md#10-leaked-tokens).

### A quota is exhausted

Every exhaustion degrades toward the static floor: the SPA, the snapshot (starters, presets, metadata, about 160 prewarmed analyses) and KV-cached results. With no card on file, no provider bills. **Never add a card, start a trial or upgrade.** The limits and what visitors see are in [deployment.md "Free-tier budget"](deployment.md#free-tier-budget) and ["Failure modes and degradation"](deployment.md#failure-modes-and-degradation).

| Quota | Signal | Action |
|---|---|---|
| Worker requests, 100,000/day, account-wide | Before: the daily quota report's "Worker requests today" line above 70% of the pro-rated allowance (only with the optional analytics token, owner step 4.3). After: `/api` answers a non-JSON 429 (the SPA's daily-allowance page), or Cloudflare's Error 1027 page with another status, which the SPA retries as a cold start (5xx) or shows as a generic error (4xx) | Wait for 00:00 UTC. Find the source in Workers Logs (deployment.md scenarios S1–S3). Nothing at $0 can rate-limit before the Worker runs (ADR-011 accepted risk 4) |
| KV reads or writes | none visible; more misses | wait for 00:00 UTC |
| Durable Object requests or rows written | 503 `capacity_unavailable` for new analyses | wait for 00:00 UTC; `/api/_ops/budget` may fail too |
| Governor daily caps | 503 `daily_capacity_reached` (`budget` `global`, `heavy`, `cu_day`, `egress_day`, `metadata`); 429 `budget: "prefix"` (a network's 60 analyses, 300 admissions or fifth of the day's compute, which its metadata lookups spend too when they wake Neon) or `"metadata"`. Metadata lookups get the same compute and egress denials as analyses | Working as designed; wait for 00:00 UTC. If real visitors often hit `cu_day`, `egress_day` or their network's compute share without a Neon key, give the governor Neon's usage figures: commit the project id as `NEON_PROJECT_ID` in `edge/wrangler.jsonc` and deploy it with `deploy.yml` (a dashboard value does not survive the next deploy: `keep_vars` is not set), then load the project-scoped key with `npx --no-install wrangler secret put NEON_API_KEY` ([owner step 3.6](deployment.md#3-neon-free)). The governor polls only with both, so check that `/api/_ops/budget` reports the mode `ground_truth`, not `conservative`. With fresh usage figures the daily ceiling is 10 CU-h instead of 2.903, and egress is checked against Neon's own month-to-date figure (ADR-015). `metadata` means clients are sending query strings or unknown codes: the SPA never does; check that the deploy set `SNAPSHOT_ID` (the Worker answers plain metadata GETs from the snapshot only then) |
| Governor monthly pacing | 503 `capacity_paused` (`budget` `egress` or `cu_month`) with `resumes_at` | Wait for `resumes_at`. If it happens every month, apply the calibration lever ([deployment.md step 10](deployment.md#10-week-1-calibration)): lower the compute's maximum CU and set `NEON_MAX_CU` in `edge/src/constants.ts` to match |
| Neon compute (100 CU-h) or egress (5 GB) | Before: with `NEON_API_KEY`, the daily quota report's "Neon CU-h, month to date" line above 70% of the governor's pacing allowance, or its egress line above 70% of the pro-rated 5 GB. Without the key nothing automated warns (look at the Neon console). After: 503 `database_paused`; the SPA's paused page | Wait for the next Neon consumption period (Neon console, or the Neon `period_end` in `/api/_ops/budget` when `NEON_API_KEY` is set). Then find out why the governor did not stop first |
| Neon storage (1 GB per project) | owner writes fail (`validate-analytics`); the API is unaffected | Never keep two copies in one project; a release goes into a new project |
| Render outbound (5 GB/month) | Before: nothing automated (no monitor can read it without an account-wide Render API key), and nothing prompts you: the weekly look at the workspace's usage is an item of the [owner checklist](deployment.md#owner-checklist), which you open yourself (the schedule check's run summary holds it, but a passing run sends no email). After: services suspended until the 1st (Render email or dashboard). Render's answer while suspended is undocumented: the Worker answers `service_waking` or `upstream_unavailable`, and the SPA shows the waking notice, then "still not answering … may be paused" — it cannot tell a suspension from a cold start ([security.md R13](security.md#accepted-risks)) | Set the [pause switch](#pausing-the-api) until the 1st (UTC) with reason `render_quota`: visitors then get one page saying the API is paused until then. Wait. Find the cause in Render logs (direct hits show `edge_authenticated: false` and 403) and in `/api/_ops/budget` (`metadata.origin_calls`, `analyses.refunded`; ADR-015 "Render outbound through the Worker"). Never pay; never recreate the service |
| Render pipeline minutes | deploys wait; the running service keeps serving | Wait for the next month. Image deploys build nothing; whether pulls count is undocumented |
| Render instance hours | cannot run out with one service | never add a second Free web service |
| Workers Logs | edge logs stop until 00:00 UTC | none needed |

**Levers that need no code change** (Render env, "Save and deploy"): `ATUS_API_DAILY_ANALYSIS_CAP` (minimum 1), `ATUS_API_RATE_ANALYSIS` and `ATUS_API_MAX_INFLIGHT`. They are per process and reset on every restart. The governor's limits are constants in `edge/src/constants.ts`; changing them is a code change and a deploy. The [pause switch](#pausing-the-api) stops everything that would reach Render at the edge without a code change; it is meant for a known API outage (a Render suspension, maintenance), not for pacing a quota.

### Render suspends the service

This means Render's discretionary suspension for "uncommonly high" traffic that the service initiates (ADR-011 accepted risk 1). It is not the monthly bandwidth pause, which ends on the 1st.

1. **Confirm** in Render → the service, and in Render's email. The deep monitor fails, and analyses answer `service_waking` or `upstream_unavailable`: what a suspended service answers is undocumented. Visitors see the waking notice for 150 s per novel analysis, then "The analysis service is still not answering … may be paused" ([security.md R13](security.md#accepted-risks)).
2. **Set the pause switch** with reason `render_suspended` and `paused_until=unknown` ([Pausing the API](#pausing-the-api)): visitors then get one page saying the API is paused, instead of those waits. Clear it with `resume-api` when the service is back.
3. **Do not:**
   - pay, add a card or upgrade;
   - recreate the service, or create another one in this or a new workspace. Render's AUP forbids attempts to "bypass, circumvent, or defeat" its restrictions (ADR-011 "Must-not-do list").

   Delete nothing without the owner's approval.
4. **What keeps working:** the static SPA, the snapshot and KV-cached results. Neon and the release are unaffected.
5. **Owner decision: fail over to the ADR-011 fallback** (Vercel Hobby; [ADR-011 "Fallback"](adr/ADR-011-hosting.md#fallback-the-runner-up-p3s-api-host-vercel-hobby)). **The fallback is not implemented** ([ADR-011 amendment](adr/ADR-011-hosting.md#fallback-p3-vercel-hobby-a-documented-procedure-not-ready)). The repository has none of its preconditions: no Vercel entry module, no `vercel.json`, no `deploy-vercel` job, no Vercel budgets or in-flight gating in the governor, no origin mode with the protection-bypass header. The Worker reads its origin only from the secret `RENDER_ORIGIN` (`edge/src/upstream.ts`), not `API_ORIGIN` or `GATE_INFLIGHT`. `wrangler secret put RENDER_ORIGIN` can point it at another HTTPS origin, but for Vercel that alone is not enough. Failing over is therefore implementation work first, then ADR-011's switch procedure, which includes the owner accepting Vercel's terms and stopping at any card prompt.
6. Until then, the site serves only the static floor and cached results, and the paused page for anything else.

### Pausing the API

The owner's switch for a known API outage: Render suspended the service until next month (its outbound allowance used up) or at its discretion, or it is down for maintenance. What a suspended Render service answers is undocumented, so without the switch visitors get the cold-start flow, up to 150 s of waking notices per novel analysis ([security.md R13](security.md#accepted-risks)). With it, the Worker answers every request that would reach Render with 503 `api_paused` and the date, without calling Render or the governor, and the SPA shows one page: "The analysis service is paused", why, until when, and what still works. The static site, the snapshot (starters, presets, metadata, prewarmed analyses), KV-cached results, `/api/_edge/health` and `/api/_ops/budget` keep working.

```bash
# Render's outbound allowance is used up: paused until the 1st of next month (UTC midnight)
gh workflow run deploy.yml --ref main -f operation=pause-api -f paused_until=2026-12-01 -f pause_reason=render_quota
# A discretionary suspension, no end known
gh workflow run deploy.yml --ref main -f operation=pause-api -f paused_until=unknown -f pause_reason=render_suspended
# Clear it
gh workflow run deploy.yml --ref main -f operation=resume-api
```

Then approve the `production` environment. Only job `api-switch` runs: it checks the inputs (`scripts/ops/api_pause.py secrets`), changes the optional Worker secrets `API_PAUSED_UNTIL` and `API_PAUSED_REASON` with `wrangler secret bulk` (one new Worker version with the same code, site and snapshot; nothing is built and Render is not called, so it works while Render is suspended), and waits until `/api/_edge/health` reports the new `api_paused` state (`api_pause.py verify`, at most 6 requests).

- **It never waits behind a Deploy run.** `pause-api` and `resume-api` have their own concurrency group (`deploy-production-switch`; review round 3), so a Deploy run that is in progress or waiting for approval (a data release leaves one waiting while Render is switched) neither delays nor cancels them. GitHub keeps one pending run per group: if you dispatch the switch several times while one of its runs is still going (waiting for approval counts), only the latest runs after it, so the last values you dispatched win; reject a waiting run whose values you have since corrected. A deploy running at the same time keeps the switch (next item), but its post-deploy smoke then fails at `api_paused`; deploy again after `resume-api`.

- **`paused_until`** is a UTC date (`YYYY-MM-DD`, meaning midnight) or time (`YYYY-MM-DDTHH:MMZ`), or `unknown`. From that time on the Worker forwards requests again by itself, with no new version: give the time Render's allowance resets. With `unknown`, the switch stays on until `resume-api`.
- **`pause_reason`** picks the wording: `render_quota` (the host used up this month's allowance; new analyses resume when it resets), `render_suspended` (the host suspended the service), `maintenance`.
- **Deploys keep it.** `wrangler deploy` keeps every secret, the switch included. A deploy's post-deploy smoke goes through the Worker, so while the switch is on it fails at once (`[FAIL] api_paused`, with `api_health`, the starters and the origin lock not checked, so it sends Render nothing; `scripts/ops/deploy_smoke.py`). Clear the switch (`resume-api`) before deploying once Render is back.
- **Monitors** report it as `WARN`, not as a failure: `edge-check.yml` from `/api/_edge/health`, and `deep-check.yml` stops after one `api_paused` answer instead of waiting out its budget.
- **Edge rollbacks** bring back the switch of the version rolled back to ([deployment.md "Rollback"](deployment.md#rollback), step 4). After a rollback, `wrangler secret bulk` refuses to change secrets until the latest version is deployed again.

### A provider changes its free tier

1. **Notice periods.** Neon's terms treat continued use as consent and allow termination on 30 days' notice. GHCR promises at least a month's notice. Render may suspend "for any reason". Workers Logs changes on 2026-12-01 (already in the budget). Decide before a change takes effect.
2. **Compare the terms.** Re-read the cited pages ([ADR-011 "Cited free-tier terms"](adr/ADR-011-hosting.md#cited-free-tier-terms-all-accessed-2026-10-20); each has a URL and an access date) and write down what changed.
3. **Recompute the budget:** the [deployment.md budget tables](deployment.md#free-tier-budget) (limit, projected use, headroom, on exhaustion) and the Neon CU-hour scenarios. Then the values that encode a limit:
   - the governor constants in `edge/src/constants.ts` (`NEON_MONTHLY_CU_HOURS`, `DAILY_CU_HOURS_*`, `PACING_*`, `EGRESS_STOP_BYTES`, `GLOBAL_DAILY_ANALYSES`, `HEAVY_DAILY_ANALYSES`, `PREFIX_DAILY_*`, `NEON_MAX_CU`);
   - the API defaults (ADR-012);
   - the restore's `--size-limit-bytes`;
   - the quota report's 70% threshold (`scripts/ops/monitors.py`);
   - the Workers static-asset limits checked in `deploy.yml`.
4. **If $0 without a card still holds:** change the constants, the budget table and ADR-011's citation (new date), then deploy.
5. **If it no longer holds** (a card required, a quota too small, a limit that would bill): stop and report to the owner. The options are in ADR-011 "Rejected alternatives" and "Fallback". A new hosting choice is a new ADR that supersedes ADR-011.

### The deep check cannot read the live tag

`deep-check.yml` compares the build `/health` reports with the commit of the GHCR digest tagged `live`, read with the run's own `GITHUB_TOKEN` (`packages: read`). Its step "Which build should run" fails the check when that lookup cannot work, because a check that silently stopped comparing would never warn that Render runs another image:

- **HTTP 401 or 403.** The token may not read the package's versions. GitHub does not document that a repository's `GITHUB_TOKEN` can list a user-owned package's versions ([ADR-011](adr/ADR-011-hosting.md), "Not exercised against GHCR"), so the first deep check after owner step 4.1 is the test. In GitHub → your profile → Packages → `atus-api` → Package settings → **Manage Actions access**, make sure `Nathan98000/ATUS` is listed with the Admin role ([owner step 4.5](deployment.md#4-github-repository-nathan98000atus-stays-public)): add it with Admin if it is missing, and never lower it to Read. Read only downloads: `deploy.yml`'s `push` and `promote` upload the image and its tags, and `ghcr-cleanup.yml` deletes versions, so with Read the next deploy fails at `push`, a `promote` re-run cannot move `live`, and the cleanup still fails (review round 4). Then `gh workflow run deep-check.yml`. `ghcr-cleanup.yml` lists the same versions, so it fails the same way, and the same entry is what it needs. If the repository already has Admin and the lookup is still refused, the role is not the cause: this is the undocumented case [ADR-011](adr/ADR-011-hosting.md) names ("Not exercised against GHCR").
- **No version is tagged `live`** (or the package is missing, or the `live` digest has no `deployed-<commit>` tag, which the check reads the same way). The monitors start only after the first deploy's `promote` job tagged one, so this means the tag was deleted, `promote` never passed, or `live` was moved by hand without `deployed-<commit>`: re-run `promote` of the last good Deploy run, or move the tags by hand as in [Rollback](#rollback).
- **No reply, 429 or 5xx.** GitHub is having a moment: the step passes with an empty build, the health check runs without it and the run shows the warning "Build not compared". Nothing to do unless it repeats.

To read the tag yourself: `GH_TOKEN="$(gh auth token)" python scripts/ops/github_ops.py live-build --owner nathan98000 --package atus-api --require-live`.

### Scheduled workflows were disabled

GitHub disables scheduled workflows after 60 days without repository activity, and it can delay or drop scheduled runs. `schedules-check.yml` (weekly) fails when a schedule is not active, when a monitor's last scheduled run is far older than its cadence, or when `main` has had no commit for 28 days (pushes to Dependabot's branches do not count: GitHub does not say whether they are activity). When it fails, or monitor runs stop:

```bash
gh workflow list --all                      # which workflows are disabled
gh workflow enable edge-check.yml           # repeat for each disabled one: deep-check.yml,
                                            # quota-report.yml, ghcr-cleanup.yml, schedules-check.yml
gh workflow run schedules-check.yml         # confirm, or locally:
GH_TOKEN="$(gh auth token)" python scripts/ops/github_ops.py schedules --repo Nathan98000/ATUS
```

If the cause was inactivity, push a commit to `main`. Failure emails for a scheduled workflow go to the user who last changed its `cron` line ([owner step 4.4](deployment.md#4-github-repository-nathan98000atus-stays-public)).
