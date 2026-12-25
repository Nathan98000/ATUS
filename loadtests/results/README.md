# Load-test results

The written records of the load tests. Their data (the compact exports below) was removed from the repository on 2026-12-25 and stays in its history, at fa1cc4f; `git restore --source fa1cc4f -- loadtests/results/raw` brings it back.

`python3 loadtests/run.py export <bundle> --to loadtests/out/<name>` copies a bundle's compact results. Raw bundles (per-request records, database and API logs, `docker stats` streams) stay outside the repository; [`../README.md`](../README.md#reading-a-bundle) describes them.

Each exported run is a directory:

| File | Timed run | Dry run |
|---|---|---|
| `environment.json` | machine, image, limits, DB settings, ran-alone verdicts, scenario list | the same |
| `<scenario>/analysis.json` | per-endpoint counts, latency percentiles, throughput, Server-Timing | — |
| `<scenario>/db_time.json` | PostgreSQL-logged DB time between markers | — |
| `<scenario>/stats_summary.json`, `cgroup.json` | API and DB CPU and memory | — |
| `<scenario>/summary.json` | k6's end-of-test summary | — |
| `<scenario>/functional.json` | — | statuses, error codes and X-Cache outcomes only |
| `cold_start/cold_start.json` | per-repetition timings and their summary (per image in an A/B: `by_image`) | whether every start reached `/api/v1/meta` |

`python3 loadtests/analyze.py <exported directory>` prints any of them as tables.

**Dry runs are not measurements.** They exist to prove that the scripts work against the real serving database. Their records carry no latency, and nothing in them may be quoted as performance.

## Index

| Record | Kind | What it shows |
|---|---|---|
| [`2026-10-21-dryrun/`](https://github.com/Nathan98000/ATUS/tree/fa1cc4f345a4ce241fc55ecd2648f50cdb4e8a0b/loadtests/results/2026-10-21-dryrun) (at fa1cc4f) | dry run (not timed) | every scenario, the three DB profiles, the laptop baseline and the cold start run end to end against the real serving dump |
| [`2026-10-21-emulation.md`](2026-10-21-emulation.md) with [`raw/`](https://github.com/Nathan98000/ATUS/tree/fa1cc4f345a4ce241fc55ecd2648f50cdb4e8a0b/loadtests/results/raw) (at fa1cc4f) | **timed** | the restore drill, cold starts, every scenario at 0.25 CU and 2 CU, the laptop baseline, saturation sweeps, lane calibration, the `statement_timeout` calibration, the recommendations and the calibration applied in ADR-012 (brief §13, §10) |
| [`2026-10-21-cold-start-ab.md`](2026-10-21-cold-start-ab.md) with [`raw/20261021T102143Z-coldstart/`](https://github.com/Nathan98000/ATUS/tree/fa1cc4f345a4ce241fc55ecd2648f50cdb4e8a0b/loadtests/results/raw/20261021T102143Z-coldstart) (at fa1cc4f) | **timed** | cold start at 0.1 CPU, alternating an image built before commit 5844ab7 (precompiled standard library) with one built after it, n=8 each at 0.25 CU; summarized in the emulation record's section 14 |

`raw/` held the timed bundles exported by `loadtests/export_raw.py` (compact: no logs, no secrets; per-request rows as `requests.csv.gz`, `docker stats` as `docker_stats.csv.gz`), the restore drill's report, and the precondition snapshots. `python3 loadtests/report.py` regenerates every table of the timed record from it.
