"""What the docs say about secrets, leaks and visitors' privacy matches the code and the workflows.

Each test's docstring starts with the review finding it keeps fixed. Where a statement
has a source of truth (code, a workflow, a script, a recorded measurement), the test reads
that too, so a change there fails here until the docs follow. Read-only; needs neither
Docker nor the network.
"""

from __future__ import annotations

import re
from pathlib import Path

from .conftest import REPO_ROOT, worker_env_names, wrangler_vars
from .docs_helpers import (
    ADR,
    ADR_011,
    ADR_013,
    ADR_014,
    ADR_015,
    CHECKS,
    DEPLOYMENT,
    DOCS_DIR,
    EDGE,
    EDGE_SRC,
    ENV_PRODUCTION,
    FRONTEND_DIR,
    OPERATIONS,
    RESTORE,
    ROLES_SQL,
    SECURITY,
    SERVING_CLI,
    WORKFLOWS,
    WRANGLER,
    _between,
    _flat,
    _name,
    _read,
    _row,
    _section,
    _step,
)

FLUSH = "bump EPOCH in edge/wrangler.jsonc and deploy"


RESTORE_TESTS = REPO_ROOT / "tests" / "integration" / "test_serving_restore.py"


def _rotation_item(number: int) -> str:
    rotation = _section(_read(DEPLOYMENT), "### Rotation", "### TLS to the database")
    return _flat(_section(rotation, f"\n{number}. **", f"\n{number + 1}. **"))


DATABASE_DOC = DOCS_DIR / "database.md"


def test_c2_names_the_ops_bearer_exception_to_edge_authentication():
    """c2-edge-auth-scope-inaccurate: /ready and /metrics accept the ops bearer alone."""
    middleware = _read(REPO_ROOT / "src" / "atus_pipeline" / "api" / "middleware.py")
    assert 'OPS_PATHS = frozenset({"/ready", "/metrics"})' in middleware
    assert "and not (path in OPS_PATHS and ops_authorized(headers, settings))" in middleware
    text = _read(SECURITY)
    c2 = _flat(_section(text, "**C2. Edge authentication at the API.**", "Code:"))
    first = c2.split(" - ")[1]
    assert "/ready" in first and "/metrics" in first and "ATUS_OPS_TOKEN" in first
    boundary = _row(text, "Worker → API")
    assert "/ready" in boundary and "ATUS_OPS_TOKEN" in boundary
    lock = _flat(_section(text, "- **The origin lock.**", "- **`/health`.**"))
    assert "/ready" in lock and "/metrics" in lock


def test_the_not_configured_incident_row_names_both_worker_secrets():
    """incident-not-configured-incomplete: index.ts answers not_configured for either."""
    index = _read(REPO_ROOT / "edge" / "src" / "index.ts")
    assert "if (target === null || !env.EDGE_AUTH_SECRET) {" in index
    row = next(line for line in _read(OPERATIONS).splitlines()
               if line.startswith("|") and "not_configured" in line)
    for needle in ("RENDER_ORIGIN", "EDGE_AUTH_SECRET", "origin_not_configured"):
        assert needle in row, needle


def _workflow_secrets() -> set[str]:
    names: set[str] = set()
    for path in WORKFLOWS.glob("*.yml"):
        names |= set(re.findall(r"secrets\.([A-Z][A-Z0-9_]*)", _read(path)))
    names.discard("GITHUB_TOKEN")
    assert {"CLOUDFLARE_API_TOKEN", "EDGE_OPS_TOKEN"} <= names
    return names


def test_the_configuration_reference_names_every_secret_the_workflows_read():
    """analytics-token-missing-from-config-reference: it claims to list exactly the names
    .github/workflows/ reads."""
    secrets = _workflow_secrets()
    reference = _section(_read(DEPLOYMENT), "### GitHub (repository variable and environments)",
                         "### Owner files")
    rows = set(re.findall(r"^\| `([A-Z][A-Z0-9_]*)` \|", reference, re.MULTILINE))
    assert secrets <= rows, secrets - rows
    usage = _section(reference, "**Which workflow uses which name.**")
    template = _section(_read(ENV_PRODUCTION), "# 4. GitHub")
    for name in sorted(secrets):
        assert name in usage, name
        assert name in template, name
    leaked = _section(_read(SECURITY), "### 10. Leaked tokens", "## Production exposure")
    for name in sorted(secrets):
        if re.search(r"TOKEN|KEY|HOOK|SECRET|PASSWORD", name):
            assert f"`{name}`" in leaked, name


def _worker_secrets() -> set[str]:
    """Every `env.NAME` the Worker reads that is neither a var nor a binding."""
    wrangler = _read(WRANGLER)
    bindings = set(re.findall(r'"binding":\s*"([A-Z][A-Z0-9_]*)"', wrangler))
    bindings |= set(re.findall(r'\{\s*"name":\s*"([A-Z][A-Z0-9_]*)",\s*"class_name"', wrangler))
    secrets = worker_env_names() - wrangler_vars() - bindings
    assert {"EDGE_AUTH_SECRET", "OPS_TOKEN", "IP_HMAC_KEY", "RENDER_ORIGIN"} <= secrets, secrets
    return secrets


def test_a_cloudflare_token_leak_rotates_every_worker_secret():
    """cf-token-leak-keeps-worker-secrets: Worker code deployed with the token can read
    every Worker secret from `env` and send it anywhere, then be rolled back."""
    secrets = _worker_secrets()
    security = _read(SECURITY)
    row = _row(security, "`CLOUDFLARE_API_TOKEN`")
    for name in secrets:
        assert f"`{name}`" in row, name
    intro = _flat(_section(security, "### 10. Leaked tokens", "| Secret |"))
    assert "every secret" in intro
    rotation = _flat(_section(_read(DEPLOYMENT), "### Rotation", "### TLS to the database"))
    item = _between(rotation, "5. **Cloudflare API token**", "6. **Render deploy hook")
    for name in secrets:
        assert name in item, name
    assert "EPOCH" in item and "wrangler deployments list" in item
    assert "every secret it exposes" in _between(rotation, "**If a secret leaks:**", "###")
    cloudflare = next(line for line in _read(OPERATIONS).splitlines()
                      if line.startswith("| Cloudflare API token"))
    for name in secrets - {"RENDER_ORIGIN"}:
        assert name in cloudflare, name
    l1 = next(line for line in _read(ADR_015).splitlines() if line.startswith("- **L1:**"))
    assert "every Worker secret" in l1
    location = _row(_read(DEPLOYMENT), "**Worker secret**")
    assert "readable by any code deployed to the Worker" in location


def test_a_neon_key_or_owner_leak_checks_the_served_statistics():
    """cf-token-leak-keeps-worker-secrets: editor rights on the project (NEON_API_KEY) or
    the owner DSN can alter the statistics; the runbooks must restore. Review round 3
    (post-leak-check-blind-to-rls): the owner-run content-hash check they offered as the
    alternative re-reads rows only and passes on a database altered through its catalog,
    so a restore into a new project is now the only answer (below)."""
    cli = _read(REPO_ROOT / "src" / "atus_pipeline" / "serving_cli.py")
    assert '@click.option("--content-hash"' in cli
    rotation = _flat(_section(_read(DEPLOYMENT), "### Rotation", "### TLS to the database"))
    item = _between(rotation, "7. **Neon owner password and project key.**", "8. **",
                    "**If a secret leaks:**")
    assert "verify-serving-db --manifest" not in item, item
    assert "Do not rely on atus verify-serving-db --content-hash" in item, item
    assert "atus_api" in item and "Restore after a lost project" in item
    security = _read(SECURITY)
    for first in ("`NEON_API_KEY` (optional)", "`neondb_owner` DSN"):
        row = _row(security, first)
        assert "verify-serving-db" not in row and "new" in row and "project" in row, first
    neon = next(line for line in _read(OPERATIONS).splitlines()
                if line.startswith("| Neon owner password"))
    assert "verify-serving-db" not in neon and "Restore after a lost project" in neon


ASSET_NAMES = REPO_ROOT / "frontend" / "src" / "deploy" / "assetNames.ts"


def _rotation_item_5() -> str:
    rotation = _flat(_section(_read(DEPLOYMENT), "### Rotation", "### TLS to the database"))
    return _between(rotation, "5. **Cloudflare API token**", "6. **Render deploy hook")


def test_the_code_tags_kv_entries_and_names_the_governor_with_ip_hmac_key():
    """The source of truth the docs below describe."""
    cache = _read(EDGE_SRC / "cache.ts")
    assert "export async function entryTag(" in cache
    assert "timingSafeEqualText(metadata.tag, expected)" in cache
    index = _read(EDGE_SRC / "index.ts")
    assert "const scope = env.IP_HMAC_KEY ? await cacheScope(env) : null" in index
    admission = _read(EDGE_SRC / "admission.ts")
    assert "export async function governorName(secret: string)" in admission
    assert "idFromName(await governorName(env.IP_HMAC_KEY))" in admission
    assert "GOVERNOR_NAME" not in _read(EDGE_SRC / "governor.ts")
    assert re.search(r"^export const ASSET_SALT = '[0-9a-f]{0,32}'$", _read(ASSET_NAMES), re.M)


def test_a_compromise_is_recovered_in_order_without_an_epoch_bump():
    """Your code first, from a new commit with a fresh ASSET_SALT (never a rollback);
    then every Worker secret, IP_HMAC_KEY first; never back across the rotation; and
    no reliance on EPOCH, whose next value is public."""
    item = _rotation_item_5()
    assert "bump EPOCH in edge/wrangler.jsonc and deploy" not in item
    assert "Do not rely on an EPOCH bump" in item
    order = ["wrangler deployments list", "ASSET_SALT", "frontend/src/deploy/assetNames.ts",
             "openssl rand -hex 8", "Not wrangler rollback",
             "rotate every Worker secret: IP_HMAC_KEY first", "put RENDER_ORIGIN again",
             "Never roll back to a version from before step 3"]
    positions = [item.index(needle) for needle in order]
    assert positions == sorted(positions), dict(zip(order, positions, strict=True))
    for needle in ("no entry that version wrote verifies", "fresh instance", "back to back",
                   "new SNAPSHOT_ID", "security.md R17",
                   # Such a version may delete a required secret, so that wrangler refuses
                   # the deploy; a secret put then deploys that version's code with the value.
                   "a throwaway value for it", "never put a value you keep"):
        assert needle in item, needle
    # The salt renames the bundles only: the page still names /boot.css and /favicon.svg
    # (index.html), which such a version may have sent as immutable too.
    assert "never asks for a file whose name" not in item
    assert "(the page, /boot.css, /favicon.svg)" in item


def test_the_other_runbooks_and_the_threat_model_say_the_same():
    cloudflare = _flat(next(line for line in _read(OPERATIONS).splitlines()
                            if line.startswith("| Cloudflare API token (90-day TTL)")))
    assert "bump EPOCH" not in cloudflare and "Do not rely on an EPOCH bump" in cloudflare
    assert cloudflare.index("ASSET_SALT") < cloudflare.index("IP_HMAC_KEY first")
    assert "never with wrangler rollback" in cloudflare

    security = _read(SECURITY)
    token = _flat(_row(security, "`CLOUDFLARE_API_TOKEN`"))
    assert "bump EPOCH (" not in token
    for needle in ("ASSET_SALT", "IP_HMAC_KEY first", "invalidates every KV entry (C10)",
                   "fresh governor instance (C6)", "R17"):
        assert needle in token, needle
    c10 = _flat(_section(security, "**C10. KV store gate.**", "Code:"))
    assert "**Tag.**" in c10 and "IP_HMAC_KEY" in c10 and "does not verify" in c10
    c6 = _flat(_section(security, "**C6. Quota governor**", "Code:"))
    assert "named by an HMAC of IP_HMAC_KEY" in c6 and "Neon ground truth" in c6
    assert "(one SQLite Durable Object, global)" not in c6
    # Without the key no tag can be checked, so KV hits stop too (compromise.test.ts).
    assert "a missing IP_HMAC_KEY, except that KV hits stop too" in c6
    api = _flat(_row(_read(DOCS_DIR / "api.md"), "503 | `capacity_unavailable`"))
    assert "the edge cache is off too" in api
    frontend = _flat(_read(DOCS_DIR / "frontend.md"))
    assert "ASSET_SALT in src/deploy/assetNames.ts" in frontend
    risks = _section(security, "## Accepted risks", "\n## ")
    numbers = [int(n) for n in re.findall(r"^\*\*R(\d+)\.", risks, re.M)]
    assert numbers == list(range(1, len(numbers) + 1)), numbers
    r17 = _flat(risks[risks.index("**R17."):])
    assert "ASSET_SALT" in r17 and "SNAPSHOT_ID" in r17 and "service worker" in r17
    assert "never asks for a name such a version could have filled" not in r17
    assert "/boot.css and /favicon.svg" in r17 and "cache: 'no-cache'" in r17
    index_html = _read(REPO_ROOT / "frontend" / "index.html")
    unhashed = set(re.findall(r'(?:href|src)="(/[^"/]+\.(?:css|svg|js))"', index_html))
    assert unhashed == {"/boot.css", "/favicon.svg"}, unhashed

    adr = _read(ADR_015)
    l1 = _flat(next(line for line in adr.splitlines() if line.startswith("- **L1:**")))
    assert "bump EPOCH." not in l1 and "IP_HMAC_KEY first" in l1
    governor = _flat(_section(adr, "### Quota governor", "**Who is charged.**"))
    assert "named global." not in governor and "IP_HMAC_KEY" in governor
    assert "## Amendments (review round 4" in adr
    assert "named `global`," not in _read(ADR_011)


def test_every_leak_that_can_alter_served_results_flushes_the_edge_cache():
    """leak-recovery-keeps-tampered-kv-results: a leaked neondb_owner DSN or NEON_API_KEY
    (restore of the same release into a new project) or atus_api password (roles.sql
    again) can alter what the API computes without changing a row, yet none of those
    runbooks changed an input of the Worker's CACHE_SCOPE: every analysis KV stored
    meanwhile stayed servable (X-Cache: edge) for up to 30 days. Only the Cloudflare-token
    runbook bumped EPOCH. Every such runbook now bumps it too, and the docs no longer claim
    that no cached result can outlive a database or that a leaked API string cannot change
    what is served. The Cloudflare-token runbook itself no longer relies on EPOCH, whose
    next value is public: its recovery rotates IP_HMAC_KEY first, which invalidates every
    KV entry (the edge's round-4 fix, above)."""
    cache = _read(EDGE_SRC / "cache.ts")
    scope = re.search(r"export async function cacheScope\(.*?\n\}", cache, re.S).group(0)
    # a restore of the same release changes none of these but EPOCH
    assert re.findall(r"env\.(\w+)", scope) == [
        "EPOCH", "API_VERSION", "ANALYTICS_VERSION", "DATA_VERSION", "RESPONSE_FORMAT"]
    assert "export const KV_TTL_SECONDS = 30 * 24 * 60 * 60" in _read(EDGE_SRC / "constants.ts")
    # the API's own cache lives in the process, so the switch's restart empties it
    assert "the cache is lost on every restart" in _flat(
        _read(REPO_ROOT / "src" / "atus_pipeline" / "api" / "cache.py"))

    deployment = _read(DEPLOYMENT)
    rotation = _section(deployment, "### Rotation", "### TLS to the database")
    for number in (2, 7):
        assert FLUSH in _flat(_step(rotation, number)), number
    cloudflare = _flat(_step(rotation, 5))
    assert FLUSH not in cloudflare and "IP_HMAC_KEY first" in cloudflare
    for number in (2, 7):
        step = _flat(_step(rotation, number))
        assert "X-Cache: edge" in step and "up to 30 days" in step, number
        assert "empties the API's in-process cache" in step, number

    operations = _read(OPERATIONS)
    rows = _section(operations, "### Rotating tokens and secrets", "### A quota is exhausted")
    for secret in ("atus_api password", "Cloudflare API token (90-day TTL)",
                   "Neon owner password, NEON_API_KEY"):
        (row,) = [line for line in rows.splitlines()
                  if _flat(line).startswith(f"| {secret} |")]
        if secret.startswith("Cloudflare"):
            assert FLUSH not in _flat(row) and "IP_HMAC_KEY first" in _flat(row), secret
        else:
            assert FLUSH in _flat(row), secret
    lost = _flat(_section(operations, "**Restore after a lost project.**",
                          "**Re-apply roles**"))
    assert FLUSH in lost and "X-Cache: edge" in lost
    assert "the Worker vars and the snapshot do not change" not in lost

    security = _read(SECURITY)
    for secret in ("`atus_api` password (in `ATUS_DATABASE_URL`)", "`neondb_owner` DSN",
                   "`NEON_API_KEY` (optional)"):
        assert "bump EPOCH" in _flat(_row(security, secret)), secret
    assert "IP_HMAC_KEY first" in _flat(_row(security, "`CLOUDFLARE_API_TOKEN`"))
    poisoning = _flat(_section(security, "### 7. Cache poisoning", "### 8. Header injection"))
    assert "passes the store gate like any other" in poisoning and "bump EPOCH" in poisoning
    # the accepted risks that name such a recovery name the flush too
    r4 = _flat(_section(security, "**R4. Role defaults", "**R5."))
    r6 = _flat(_section(security, "**R6. Neon project-scoped key", "**R7."))
    assert "EPOCH bump" in r4 and "EPOCH bump" in r6

    architecture = _flat(_read(DOCS_DIR / "architecture.md"))
    assert "a cached result can never be served for a different database" not in architecture
    assert "A restore of the same release artifact keeps its data_version" in architecture
    adr = _flat(_read(ADR / "ADR-013-data-releases-and-serving-db.md"))
    assert "a leaked API connection string cannot change data." not in adr
    assert "No cache crosses versions" not in adr
    assert "No cache crosses releases." in adr and "bump EPOCH" in adr


def test_a_leaked_owner_credential_is_answered_with_a_new_project_only():
    """post-leak-check-blind-to-rls: after a leak of the owner DSN or NEON_API_KEY the
    runbooks offered an owner-run `verify-serving-db --content-hash` as the alternative
    to a restore into a new project, and operations.md's "check afterwards" was "the
    content-hash check passes". That check re-hashes rows only, as the connecting role:
    a row-level security policy aimed at atus_api (which the owner bypasses) or a
    search_path setting with a shadow function changes what the API computes and passes
    it, and re-running roles.sql removes neither. The new project is now the only
    answer, and every place says why the check is no substitute."""
    security = _read(SECURITY)
    for secret in ("`neondb_owner` DSN", "`NEON_API_KEY` (optional)"):
        row = _flat(_row(security, secret))
        assert "verify-serving-db" not in row, secret
        assert "new Neon project" in row or "new project" in row, secret
    owner = _flat(_row(security, "`neondb_owner` DSN"))
    assert "without changing any row" in owner and "row-level security" in owner
    assert "re-running roles.sql undoes none of it" in owner

    item = _rotation_item(7)
    assert "atus verify-serving-db --manifest" not in item          # no command to run
    assert "Restore the sha256-verified release dump into a new project" in item
    assert "Do not rely on atus verify-serving-db --content-hash" in item
    assert "or the Cloudflare deploy token while NEON_API_KEY was set" in item
    assert "Or skip the check" not in item
    assert "calls for a restore into a new project, item 7" in _flat(_read(DEPLOYMENT))
    assert "with its data check" not in _read(DEPLOYMENT) + _read(OPERATIONS)

    row = _flat(_row(_read(OPERATIONS), "Neon owner password, `NEON_API_KEY`"))
    assert "the content-hash check passes" not in row
    assert "restore the release into a new project" in row and "no substitute" in row
    # The check itself says what it covers.
    assert "covers row contents only" in _flat(_read(CHECKS))
    assert "Row contents only" in _flat(_read(SERVING_CLI))


def test_the_api_password_leak_and_its_rotation_are_described_as_they_are():
    """api-role-persists-changes-past-rotation: the atus_api role can set its own
    defaults and password and hold its 10 connections; security.md listed reads and
    compute only, and the rotation runbook said open connections keep working. The
    rotation now resets every setting of the role (roles.sql), checks
    pg_db_role_setting, and ends the role's sessions; the docs say so and name the
    proof."""
    sql = _read(ROLES_SQL)
    assert 'ALTER ROLE :"api_role" RESET ALL;' in sql
    assert 'ALTER ROLE :"api_role" IN DATABASE :"DBNAME" RESET ALL;' in sql
    restore = _read(RESTORE)
    assert "def role_settings_check(" in restore and "def end_sessions(" in restore

    row = _flat(_row(_read(SECURITY), "`atus_api` password (in `ATUS_DATABASE_URL`)"))
    assert "ALTER ROLE atus_api [IN DATABASE atus] SET" in row
    assert "hold all 10 of its connections" in row
    assert "resets every setting of the role" in row and "ends the role's open sessions" \
        in row
    r4 = _flat(_section(_read(SECURITY), "**R4.", "**R5."))
    test = "test_a_rotation_undoes_what_a_leaked_api_password_could_change"
    assert test in r4 and f"def {test}(" in _read(RESTORE_TESTS)

    item = _rotation_item(2)
    assert "open connections keep working" not in item
    assert "ends the role's open sessions" in item and "Restart compute" in item
    # Review r3 verification: locked out and ended *before* roles.sql, or a
    # session left open re-sets the password or settings right after it.
    assert "first locks the role out (NOLOGIN)" in item
    assert "stops before roles.sql" in item and "then run step 1 again" in item
    assert "def lock_out_api_role(" in restore
    held = "test_a_holder_who_keeps_changing_the_role_cannot_outlast_the_rotation"
    assert held in r4 and f"def {held}(" in _read(RESTORE_TESTS)
    row = _flat(_row(_read(OPERATIONS), "`atus_api` password"))
    assert "[PASS] restore: API role settings are roles.sql's alone" in row
    assert "[PASS] restore: API role's earlier sessions ended" in row
    roles = _flat(_read(ADR / "ADR-013-data-releases-and-serving-db.md"))
    assert "resets every setting of the role, role-wide and for the database" in roles
    assert "first locks the role out (ALTER ROLE ... NOLOGIN)" in roles


def test_no_document_says_the_api_role_cannot_write_at_all():
    """api-role-can-write-large-objects: any role can create large objects (no privilege
    controls them), so atus_api could store data in the serving DB after turning its
    read-only default off, while roles.sql's closing message, security.md C9, R4 and the
    leaked-password row said it could not write. roles.sql now removes the role's large
    objects and fails on any; the docs name the exposure as R16."""
    roles = _read(ROLES_SQL)
    closing = [line for line in roles.splitlines()
               if line.startswith("\\echo roles.sql: :api_role")]
    assert len(closing) == 1
    assert "cannot write, create objects" not in closing[0]
    assert "large objects" in closing[0] and "R16" in closing[0]
    assert "FROM pg_largeobject_metadata" in roles and "lo_unlink" in roles
    assert "AS large_objects_ok" in roles

    security = _read(SECURITY)
    c9 = _flat(_section(security, "**C9. ", "**C10. "))
    assert "Large objects are the exception (R16)" in c9
    row = _flat(_row(security, "`atus_api` password (in `ATUS_DATABASE_URL`)"))
    assert "No writes to data (C9)" not in row
    assert "large objects up to the project's storage limit (R16)" in row
    r4 = _flat(_section(security, "**R4. ", "**R5. "))
    assert "privileges still refuse every write." not in r4
    assert "They do not refuse large objects" in r4
    r16 = _flat(_section(security, "**R16. ", "**R17. "))
    for needle in ("EXECUTE to PUBLIC", "must be owner of large object", "ADMIN OPTION",
                   "serving: no large objects", "test_a_rotation_removes_the_large_objects"):
        assert needle in r16, needle

    assert '"no large objects"' in _read(CHECKS)
    assert "Large objects are the exception" in _flat(_read(DATABASE_DOC))
    assert "a test proves the role cannot write any table" in _flat(_read(ADR_011))
    assert "cannot change data." not in _read(ADR_013)
    rotation = _flat(_section(_read(DEPLOYMENT), "### Rotation", "### TLS to the database"))
    assert "removes the large objects the role stored" in rotation
    assert "serving: no large objects" in _flat(_row(_read(OPERATIONS), "`atus_api` password"))


def test_workers_invocation_logs_are_off_as_the_privacy_statements_require():
    """invocation-logs-vs-privacy-claims: C17 says full IPs are never logged;
    Cloudflare's invocation records may hold request headers."""
    wrangler = _read(REPO_ROOT / "edge" / "wrangler.jsonc")
    assert re.search(r'"invocation_logs":\s*false', wrangler)
    assert "enabled in `edge/wrangler.jsonc`" not in _read(SECURITY)
    section = _flat(_section(_read(ADR_014), "### Workers invocation logs"))
    assert "invocation_logs: false" in section and "turns them off" in section
    # the check that would allow them back has to be possible while they are off
    assert "nothing is recorded while they are off" in section


def test_purged_prefix_rows_are_described_as_recoverable_for_30_days():
    """governor-hmac-retention-overstated: the day key is derived from the static
    IP_HMAC_KEY, and the purge is a DELETE in a Durable Object whose storage has 30 days
    of point-in-time recovery."""
    admission = _read(EDGE / "src" / "admission.ts")
    assert "hmac(new TextEncoder().encode(secret), `atus-ip-prefix|${utcDay(now)}`)" in admission
    governor = _read(EDGE / "src" / "governor.ts")
    assert "this.sql.exec('DELETE FROM prefixes WHERE day < ?', today)" in governor
    security = _read(SECURITY)
    row = _flat(_row(security, "`IP_HMAC_KEY`"))
    assert "already deleted" not in row
    assert "point-in-time recovery" in row and "30 days" in row
    c17 = _flat(_section(security, "**C17. Visitor privacy.**", "Code:"))
    assert "point-in-time recovery" in c17 and "30 days" in c17
    assert "developers.cloudflare.com/durable-objects/api/sqlite-storage-api" in c17
    adr = _read(ADR_015)
    assert "the key rotates every UTC day" not in _flat(adr)
    governor_text = _flat(_section(adr, "### Quota governor", "**Cost class.**"))
    assert "point-in-time recovery" in governor_text and "30 days" in governor_text


_RAW_HTML_OR_STORAGE = re.compile(
    r"document\.cookie|cookieStore|localStorage|sessionStorage|indexedDB|"
    r"dangerouslySetInnerHTML|innerHTML|outerHTML\s*=|insertAdjacentHTML|document\.write")


def _spa_sources() -> list[Path]:
    """The SPA's shipped sources: frontend/src without tests and test setup, and index.html."""
    src = FRONTEND_DIR / "src"
    files = [path for path in sorted(src.rglob("*.ts*"))
             if not re.search(r"\.test\.tsx?$", path.name)
             and "test" not in path.relative_to(src).parts[:-1]]
    return [*files, FRONTEND_DIR / "index.html"]


def test_the_spa_sets_no_cookies_uses_no_web_storage_and_writes_no_raw_html():
    """security-status-overclaims-tests: C17 (no cookies, no Web Storage) and abuse case 4
    (no raw HTML from link labels) were stated by inspection only."""
    sources = _spa_sources()
    assert len(sources) > 30
    hits = [f"{_name(path)}:{number}: {line.strip()}" for path in sources
            for number, line in enumerate(_read(path).splitlines(), 1)
            if _RAW_HTML_OR_STORAGE.search(line)]
    assert hits == []


def test_every_documented_token_check_refuses_an_empty_token():
    """cf-token-first-proven-after-render-switch: an empty paste leaves
    CLOUDFLARE_API_TOKEN empty, and wrangler then falls back to the owner's own OAuth
    login (owner step 1.3.1), so the check would pass without testing the token. Every
    owner-run `wrangler deployments status` tests for an empty token first."""
    deployment = _read(DEPLOYMENT)
    owner = _section(deployment, "5. **Account API Tokens", "### 2. Render")
    rotation = _section(deployment, "5. **Cloudflare API token**", "6. **Render deploy")
    row = next(line for line in _read(OPERATIONS).splitlines()
               if line.startswith("| Cloudflare API token (90-day TTL)"))
    command = "npx --no-install wrangler deployments status"
    for where, text in (("owner step 1.5", _flat(owner)), ("rotation item 5", _flat(rotation)),
                        ("operations.md row", _flat(row))):
        before = [re.sub(r"CLOUDFLARE_ACCOUNT_ID=(<[^>]*>|\S+) $", "", text[:match.start()])[-40:]
                  for match in re.finditer(re.escape(command), text)]
        assert before, where
        assert all(b.endswith('test -n "$CLOUDFLARE_API_TOKEN" && ') for b in before), \
            (where, before)
