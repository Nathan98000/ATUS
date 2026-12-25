"""The docs of the API, its settings and its statistics match the code.

Each test's docstring starts with the review finding it keeps fixed. Where a statement
has a source of truth (code, a workflow, a script, a recorded measurement), the test reads
that too, so a change there fails here until the docs follow. Read-only; needs neither
Docker nor the network.
"""

from __future__ import annotations

import json
import re

from .conftest import REPO_ROOT
from .docs_helpers import (
    ADR_011,
    ADR_012,
    ADR_013,
    ADR_015,
    API_DOC,
    CONFIG,
    DEPLOYMENT,
    DOCS,
    DOCS_DIR,
    ENV_PRODUCTION,
    OPERATIONS,
    PHASE4_FIXTURE,
    RUNNER,
    SECURITY,
    _flat,
    _name,
    _read,
    _row,
    _section,
)

SNAPSHOT_DB_TESTS = REPO_ROOT / "tests" / "integration" / "api" / "test_snapshot_db.py"


API_INIT = REPO_ROOT / "src" / "atus_pipeline" / "api" / "__init__.py"


PROTECTION = REPO_ROOT / "src" / "atus_pipeline" / "api" / "protection.py"


PIN_TEST = REPO_ROOT / "tests" / "unit" / "api" / "test_response_format.py"


def test_ready_is_described_as_answering_from_a_snapshot_within_its_ttl():
    """ready-database-ok-within-ttl: strict mode skips pinning and stale-if-error but still
    answers from a TTL-fresh snapshot, with a fixed `"database": "ok"`."""
    snapshot = _read(REPO_ROOT / "src" / "atus_pipeline" / "api" / "snapshot.py")
    usable = _section(snapshot, "def _usable(", "def _stale_fallback(")
    assert usable.index("if now < self._fresh_until:") < \
        usable.index("if strict or not self._trusted:")
    health = _read(REPO_ROOT / "src" / "atus_pipeline" / "api" / "routes" / "health.py")
    assert "strict=True" in health and '"database": "ok"' in health
    for path in DOCS:
        assert "reports the database as it is now" not in _flat(_read(path)), _name(path)
    security = _read(SECURITY)
    for first in ("`ATUS_OPS_TOKEN`", "`/ready`"):
        row = _flat(_row(security, first))
        assert "every call" not in row and "Each /ready call queries" not in row, row
        assert "ATUS_API_SNAPSHOT_TTL_S" in row, row
    adr = _flat(_section(_read(ADR_012), "**Stale if error.**", "- **What it makes free.**"))
    assert "ATUS_API_SNAPSHOT_TTL_S" in adr and "snapshot_age_s" in adr
    api = _flat(_read(API_DOC))
    ready = api[api.index("/ready never uses a pinned or stale snapshot"):][:400]
    assert "ATUS_API_SNAPSHOT_TTL_S" in ready and "snapshot_age_s" in ready
    runbook = next(line for line in _read(OPERATIONS).splitlines() if '"$ORIGIN/ready"' in line)
    assert "ATUS_API_SNAPSHOT_TTL_S" in runbook


def test_the_dry_run_is_not_said_to_see_a_data_change():
    """dry-run-stale-snapshot-422: the dry run answers from the snapshot before the
    reload guard runs, so "exactly the error the computation would raise first" held
    only on the snapshot's data, and "uncached analyses detect a change themselves"
    not for those the dry run refuses. Both statements now name the window."""
    runner = _flat(_read(RUNNER).split('"""', 2)[1])
    assert "exactly the error the computation would raise first on the snapshot's data" \
        in runner
    assert "a year or activity code the load added is refused against the stale snapshot" \
        in runner and "never invalidates it itself" in runner
    adr = _read(ADR_012)
    dry_run = _flat(_section(adr, "- **Dry run.**", "- **Reload guard.**"))
    assert "would raise first on the snapshot's data" in dry_run
    assert "cannot see data that changed after the snapshot was read" in dry_run
    stale = _flat(_section(adr, "- **A stale snapshot**", "- **Snapshot reads after"))
    assert "but only those the dry run lets through" in stale
    assert "that 422 never invalidates the snapshot itself" in stale
    test = "test_a_code_the_load_added_is_refused_until_the_snapshot_is_renewed"
    assert test in stale and f"def {test}(" in _read(SNAPSHOT_DB_TESTS)


def test_the_docs_say_which_analyses_keep_their_daily_cap_unit():
    """daily-cap-charged-for-db-failures: the API took a daily-cap unit before the
    analysis transaction opened and never gave it back, so an outage used up the day;
    ADR-012 and operations.md said the day's compute was not spent and blamed every
    daily_capacity_reached on the governor. The runner now refunds a computation that
    fails before the engine starts, and the docs say so."""
    assert "def refund(self)" in _read(PROTECTION)
    assert "daily_cap.refund()" in _read(RUNNER)
    cap = _flat(_section(_read(ADR_012), "### Daily cap (process-wide backstop)",
                         "### Admission lanes"))
    assert "Only computations that ran keep their unit." in cap
    for code in ("database_unavailable", "database_paused", "overloaded", "data_version_mismatch"):
        assert code in cap, code
    operations = _read(OPERATIONS)
    row = _flat(_row(operations, '503 `daily_capacity_reached`; 429 `rate_limited` with '
                                 '`budget: "prefix"` or `"metadata"`'))
    assert "the API's own backstop cap" in row and "resets on a restart" in row
    unavailable = _flat(_row(operations, "503 `database_unavailable`"))
    assert "the API gives back its own daily-cap unit and analysis token" in unavailable
    assert "fails before the engine starts" in _flat(_read(API_DOC))


def test_the_request_bucket_is_described_as_every_request_except_health():
    """rate-requests-every-other-route: analyses spend both buckets."""
    middleware = _read(REPO_ROOT / "src" / "atus_pipeline" / "api" / "middleware.py")
    assert 'RATE_LIMIT_EXEMPT_PATHS = frozenset({"/health"})' in middleware
    text = _read(DEPLOYMENT)
    for row in (_row(text, "`ATUS_API_RATE_REQUESTS`"), _row(text, "API per-IP token buckets")):
        assert "every other" not in row and "except `/health`" in row, row
    template = _flat(_read(ENV_PRODUCTION))
    assert "every other route" not in template and "except /health" in template


def test_the_l2_cache_key_is_described_as_implemented():
    """l2-cache-key-resolved-computation: resolved-computation keying is deferred (F15)."""
    cache = _read(REPO_ROOT / "src" / "atus_pipeline" / "api" / "cache.py")
    assert ("(operation, canonical\nanalysis specification, analytics version, data version)"
            in cache)
    for path in (ADR_011, ADR_015):
        row = _row(_read(path), "**L2 API in-process LRU**")
        assert "canonical spec" in row and "deferred" in row, _name(path)


def test_the_docs_say_what_the_response_format_pin_covers():
    """response-format-pin-misses-engine-output: the pin fingerprinted stub results only,
    while api.md and the RESPONSE_FORMAT docstring said any warning or label change
    without a bump fails CI. The pin now covers the real engine's responses to a fixed
    set of requests, and the docs say that and what it leaves out."""
    pin = _read(PIN_TEST)
    assert "ENGINE_PINNED" in pin and "ENGINE_REQUESTS" in pin
    row = _flat(_row(_read(API_DOC), "`X-Response-Format` (`1`)"))
    assert "the real engine's responses to a fixed set of requests" in row
    assert "add a request to ENGINE_REQUESTS" in row
    docstring = _flat(_read(API_INIT))
    assert "ENGINE_REQUESTS" in docstring


def _descriptions(node):
    if isinstance(node, dict):
        for key, value in node.items():
            if key == "description" and isinstance(value, str):
                yield value
            else:
                yield from _descriptions(value)
    elif isinstance(node, list):
        for value in node:
            yield from _descriptions(value)


def test_adr_013_agrees_that_the_openapi_descriptions_are_release_neutral():
    """adr013-vs-ops-f23-openapi-text: only an example response's warning names 2003-25."""
    schema = json.loads(_read(REPO_ROOT / "frontend" / "openapi.json"))
    assert not [d for d in _descriptions(schema) if "2003-25" in d]
    assert "2003-25" in _read(REPO_ROOT / "frontend" / "openapi.json")   # the example's warning
    text = _flat(_read(ADR_013))
    assert "OpenAPI descriptions still name" not in text
    assert not re.search(r'lexicon"? in a description', text)
    assert "example response" in _flat(_section(_read(ADR_013), "### Still open"))


def test_the_api_configuration_reference_states_the_database_tls_rule():
    """api-md-omits-tls-refusal: production refuses a URL that does not verify the server."""
    config = _read(REPO_ROOT / "src" / "atus_pipeline" / "config.py")
    assert 'VERIFYING_SSLMODES' in config and '"ATUS_DATABASE_TLS"' in config
    api = _read(DOCS_DIR / "api.md")
    url = _row(api, "`ATUS_DATABASE_URL`")
    assert "verify-full" in url and "`verify-ca` is refused" in url
    tls = _row(api, "`ATUS_DATABASE_TLS`")
    assert "local-stack-only" in tls and "deployment.md#tls-to-the-database" in tls
    assert "sslmode" in _row(api, "`ATUS_ENV`")


def test_no_document_offers_verify_ca_as_an_alternative():
    """verify-ca-accepted-without-hostname-check: production accepts only verify-full,
    and every line of the docs that names verify-ca says why it is refused."""
    assert 'VERIFYING_SSLMODES = ("verify-full",)' in _read(CONFIG)
    named = 0
    for path in (*DOCS, ENV_PRODUCTION):
        for line in _read(path).splitlines():
            if "verify-ca" in line:
                named += 1
                assert "host name" in line, (_name(path), line[:160])
    assert named >= 4          # api.md, deployment.md, security.md R11, the template


def test_the_pool_size_references_name_the_api_roles_connection_limit():
    """pool-ceiling-cites-server-not-role-limit: atus_api's CONNECTION LIMIT binds first."""
    limit = int(re.search(r"CONNECTION LIMIT (\d+)",
                          _read(REPO_ROOT / "scripts" / "ops" / "roles.sql")).group(1))
    row = _flat(_row(_read(DEPLOYMENT), "`ATUS_API_POOL_MAX_SIZE`"))
    assert f"CONNECTION LIMIT {limit}" in row and f"2 × ATUS_API_POOL_MAX_SIZE ≤ {limit}" in row
    lines = _read(ENV_PRODUCTION).splitlines()
    end = lines.index("ATUS_API_POOL_MAX_SIZE=4")
    start = end
    while lines[start - 1].startswith("#"):
        start -= 1
    comment = _flat(" ".join(lines[start:end]).replace("#", " "))
    assert f"CONNECTION LIMIT {limit}" in comment and f"2 x pool <= {limit}" in comment, comment


def test_verify_serving_db_is_not_documented_as_reading_the_serving_url():
    """verify-serving-db-env-var-wrong: it defaults to ATUS_DATABASE_URL."""
    cli = _read(REPO_ROOT / "src" / "atus_pipeline" / "serving_cli.py")
    verify = _section(cli, "def verify_serving_db(", "\n@click.command")
    assert "SERVING_URL_ENV" not in verify and "settings.database_url" in verify
    row = _row(_read(DEPLOYMENT), "`ATUS_SERVING_DATABASE_URL`")
    assert "verify-serving-db" not in row
    template = [line for line in _read(ENV_PRODUCTION).splitlines()
                if line.startswith("# ATUS_SERVING_DATABASE_URL=")]
    assert len(template) == 1 and "verify-serving-db" not in template[0]


def test_the_phase_2_4_sql_the_docs_cite_is_the_frozen_one():
    """phase24-sql-baseline-not-pinned: the docs cite the pushdown tests as proof that the
    SQL differs from the Phase 2-4 query only by the pushdown, but every check rendered
    that query from the current template. The frozen 387fc2d rendering now anchors it,
    and the evidence statements say so."""
    fixture = json.loads(_read(REPO_ROOT / PHASE4_FIXTURE))
    assert "387fc2d" in fixture["source"] and len(fixture["queries"]) >= 10
    test = _read(REPO_ROOT / "tests" / "unit" / "analytics" / "test_year_pushdown_sql.py")
    assert "def test_the_non_pushdown_rendering_is_the_frozen_phase_4_query(" in test
    analytics = _flat(_read(DOCS_DIR / "analytics.md"))
    assert f"frozen in {PHASE4_FIXTURE}" in analytics
    row = _row(_read(OPERATIONS), "`tests/unit/analytics/test_year_pushdown_sql.py`")
    assert "387fc2d" in row and PHASE4_FIXTURE in row and "byte for byte" in row
    plans = _read(REPO_ROOT / "tests" / "data_quality" / "test_query_plans.py")
    assert "held to the text 387fc2d rendered" in _flat(plans.split('"""', 2)[1])
