"""The quota tables and the monitoring docs match the governor, the monitors and their schedules.

Each test's docstring starts with the review finding it keeps fixed. Where a statement
has a source of truth (code, a workflow, a script, a recorded measurement), the test reads
that too, so a change there fails here until the docs follow. Read-only; needs neither
Docker nor the network.
"""

from __future__ import annotations

import re

import yaml

from .conftest import REPO_ROOT
from .docs_helpers import (
    ADR_011,
    ADR_014,
    ADR_015,
    DEPLOYMENT,
    DOCS,
    EDGE,
    EVIDENCE,
    OPERATIONS,
    SECURITY,
    WORKFLOWS,
    WRANGLER,
    _flat,
    _name,
    _read,
    _row,
    _section,
    _step,
)

SPIKE_TEST = REPO_ROOT / "edge" / "test" / "worker" / "spike-day.test.ts"


def _spike_results() -> dict[str, tuple[int, int, int]]:
    """mode -> (admitted, first denial after s, refused), as the edge test asserts them."""
    found = re.findall(
        r"toEqual\(\{\s*mode: '(\w+)',\s*admitted: (\d+),\s*firstDenialAfterS: ([\d_]+),"
        r"\s*budgets: \{ cu_day: (\d+) \}", _read(SPIKE_TEST))
    results = {mode: (int(a), int(s.replace("_", "")), int(r)) for mode, a, s, r in found}
    assert set(results) == {"conservative", "ground_truth"}
    for admitted, _, refused in results.values():
        assert admitted + refused == 300
    return results


def test_the_spike_day_states_what_the_governor_refuses():
    """spike-day-refused-by-governor: the budget assumed the spike day fully served."""
    results = _spike_results()
    text = _read(DEPLOYMENT)
    spike = _flat(_section(text, "### The spike day under the governor", "## Scraping-burst"))
    assert "edge/test/worker/spike-day.test.ts" in spike
    for admitted, seconds, refused in results.values():
        assert f"{admitted} of 300" in spike
        assert f"{seconds:,} s" in spike
        assert f"{refused} ({round(100 * refused / 300)}%)" in spike
    assert "daily_capacity_reached" in spike and "cu_day" in spike
    failure = _row(text, "Governor daily cap reached")
    assert "spike day" in failure and "The spike day under the governor" in failure
    for name in ("KV writes", "Durable Object requests"):
        assert "The spike day under the governor" in _row(text, name), name
    consequences = _flat(_section(_read(ADR_015), "## Consequences", "## Failure modes"))
    for admitted, _, _ in results.values():
        assert f"{admitted} of 300" in consequences
    # ADR-015's KV table: writes follow admissions, so the spike day writes only the admitted
    kv_writes = _row(_read(ADR_015), "writes")
    assert "300 spike" not in kv_writes
    assert all(f"{admitted}" in kv_writes for admitted, _, _ in results.values())


def _crons() -> dict[str, str]:
    crons = {}
    for path in sorted(WORKFLOWS.glob("*.yml")):
        match = re.search(r'^\s*- cron: "([^"]+)"', _read(path), re.MULTILINE)
        if match:
            crons[path.name] = match.group(1)
    return crons


def test_the_budget_counts_the_monitors_and_the_workers_cpu_work_as_configured():
    """budget-table-count-inaccuracies: the deep check makes up to --max-requests Worker
    requests; five workflows are scheduled; the Worker parses JSON."""
    crons = _crons()
    assert crons["edge-check.yml"] == "17,47 * * * *" and crons["deep-check.yml"] == "17 */6 * * *"
    assert crons["quota-report.yml"].endswith("* * *")       # daily
    # The deep check builds its arguments in a bash array (the optional
    # --expect-build of the `live` tag), so the budget is not on the
    # `monitors.py deep` line itself.
    deep_check = _read(WORKFLOWS / "deep-check.yml")
    assert "monitors.py deep" in deep_check
    budgets = re.findall(r"--max-requests (\d+)", deep_check)
    assert len(budgets) == 1, budgets
    deep = int(budgets[0])
    monitoring = 48 * 1 + 4 * deep + 1
    text = _read(DEPLOYMENT)
    assert f"1–{deep} Worker requests" in _row(text, "Monitoring")
    worker = _row(text, "Worker requests (account-wide)")
    assert f"up to {monitoring} from monitoring" in worker
    assert f"{60 + monitoring} on a typical day" in worker
    assert "no JSON parsing" not in text
    assert "JSON parse" in _row(text, "Worker CPU per request")
    scheduled = _row(text, "Scheduled workflows")
    assert f"{len(crons)} schedules" in scheduled
    for name in crons:
        assert name in scheduled, name


def test_the_health_outbound_bound_uses_the_measured_answer_size():
    """health-outbound-bound-understated: the bound assumed ~0.5 KB per /api/health
    answer; the production-mode API alone sends more."""
    evidence = _read(EVIDENCE / "review-r2-bytes" / "health_bytes.txt")
    # Byte counts only: the record must not carry the API's Server-Timing durations.
    assert re.search(r"^\d+ server-timing: ", evidence, re.MULTILINE)
    assert not re.search(r"dur=\d", evidence), "unmasked Server-Timing duration"
    totals = set(re.findall(r"^TOTAL (\d+) B", evidence, re.MULTILINE))
    assert len(totals) == 1, totals
    size = int(totals.pop())
    month = size * 100_000 * 31 / 1e9
    worst = 0.74 + 0.6 + month
    margin = (5e9 - (0.74 + 0.6 + month) * 1e9) / (100_000 * 31)
    adr = _flat(_section(_read(ADR_015), "- **Render outbound through the Worker.**",
                         "## Verification"))
    assert "~0.5 KB" not in adr
    assert f"{size} B" in adr and f"≈ {month:.1f} GB a month" in adr, adr
    assert f"about {worst:.1f} GB of the 5 GB" in adr
    assert f"less than about {round(margin, -2):.0f} B" in adr and "unmeasured" in adr
    assert "review-r2-bytes" in adr
    row = _row(_read(DEPLOYMENT), "Outbound bandwidth (includes API→DB traffic the service "
                                  "initiates; inbound not billed)")
    assert "1.5 GB" not in row and "2.8 GB" not in row
    assert f"≤ ~{month:.1f} GB" in row and f"≈ {worst:.1f} GB in all" in row
    assert f"less than about {round(margin, -2):.0f} B" in row
    unknowns = _section(_read(ADR_011), "## Unknowns to measure after deploy", "## Amendments")
    assert "/api/health" in _row(unknowns, "Render outbound and Neon `data_transfer_bytes` per "
                                           "uncached analysis (checks the ~40 KB and ~80 KB "
                                           "estimates)")


def test_the_workers_logs_projection_is_one_event_per_worker_request():
    """workers-logs-projection-predates-invocation-logs-off: ~420/day assumed invocation
    logs; the Worker writes one line per /api request and nothing else."""
    calls = [f"{_name(path)}: {line.strip()}" for path in sorted((EDGE / "src").rglob("*.ts"))
             for line in _read(path).splitlines() if re.search(r"\bconsole\.\w+\(", line)]
    assert calls == ["edge/src/index.ts: console.log(JSON.stringify(log))"], calls
    assert re.search(r'"invocation_logs":\s*false', _read(WRANGLER))
    text = _read(DEPLOYMENT)
    worker = _row(text, "Worker requests (account-wide)")
    typical = re.search(r"up to ([\d,]+) on a typical day", worker).group(1)
    spike = re.search(r"up to ([\d,]+) on the spike day", worker).group(1)
    logs = _row(text, "Workers Logs")
    assert "~420" not in logs and "2,800" not in logs
    assert f"up to {typical} events/day typical" in logs and f"{spike} on the spike day" in logs
    assert "invocation logs are off" in logs


def test_only_navigations_and_existing_files_skip_the_worker():
    """static-paths-invoke-worker: with a Worker script and SPA not_found_handling, a
    non-navigation request that matches no file invokes the Worker and is metered."""
    wrangler = _read(WRANGLER)
    assert '"main": "src/index.ts"' in wrangler
    assert '"not_found_handling": "single-page-application"' in wrangler
    assert "(free, never invokes the Worker)" not in wrangler
    adr = _read(ADR_011)
    flow = _flat(_section(adr, "2. **Static paths.**", "3. **`/api` and `/api/*`.**"))
    assert "never invoke the Worker and never count toward" not in flow
    assert "Sec-Fetch-Mode: navigate" in flow and "non-navigation" in flow
    consequences = _flat(_section(adr, "- **Quota failures.**", "- **What novel analyses pay.**"))
    assert "non-navigation" in consequences
    unknowns = _section(adr, "## Unknowns to measure after deploy", "## Amendments")
    assert "Sec-Fetch-Mode" in unknowns
    text = _read(DEPLOYMENT)
    diagram = _section(text, "```mermaid", "```\n\n**Trust boundaries:**")
    static = next(line for line in diagram.splitlines() if "Free, not metered" in line)
    assert "navigation" in static, static
    assert "non-navigation" in _row(text, "Worker requests (account-wide)")
    snapshot = _section(_read(ADR_015), "### Static snapshot (L0)", "```text")
    assert "non-navigation" in snapshot


def test_the_ground_truth_lever_names_both_neon_settings():
    """quota-runbook-omits-neon-project-id: the governor polls Neon only with both the key
    and a committed NEON_PROJECT_ID."""
    governor = _read(EDGE / "src" / "governor.ts")
    configured = _section(governor, "private neonConfigured(): boolean {", "\n  }\n")
    assert "this.env.NEON_API_KEY" in configured and "this.env.NEON_PROJECT_ID" in configured
    # Empty (conservative mode) or the release's project; its form is held by
    # edge/test/node/config.test.ts.
    assert re.search(r'"NEON_PROJECT_ID":\s*"[A-Za-z0-9-]*"', _read(WRANGLER))
    row = _row(_read(OPERATIONS), "Governor daily caps")
    assert "NEON_PROJECT_ID" in row and "edge/wrangler.jsonc" in row
    assert "ground_truth" in row and "/api/_ops/budget" in row


def _owner_checklist() -> tuple[str, list[str]]:
    """(heading, items) of the schedules-check run summary's owner checklist."""
    workflow = _read(WORKFLOWS / "schedules-check.yml")
    block = _section(workflow, "cat >> \"$GITHUB_STEP_SUMMARY\" <<'EOF'", "\n          EOF")
    heading = re.search(r"^\s*### (.+)$", block, re.MULTILINE).group(1)
    items: list[str] = []
    for line in block.splitlines()[2:]:
        stripped = line.strip()
        if stripped.startswith("- "):
            items.append(stripped[2:])
        elif re.match(r"^(Weekly|Monthly)\b.*:$", stripped):
            continue
        elif items and stripped:
            items[-1] += " " + stripped
    return heading, [_flat(item) for item in items]


def test_the_owner_checklist_is_documented_as_something_the_owner_opens():
    """weekly-reminder-never-delivered: the checklist is only the summary of a run that
    normally passes, and owner step 4.4 emails failed runs only."""
    assert "Only notify for failed workflows" in _read(DEPLOYMENT)
    heading, items = _owner_checklist()
    assert len(items) >= 5
    assert 'docs/deployment.md, "Monitoring and alerting"' in heading
    text = _read(DEPLOYMENT)
    monitoring = _section(text, "### Monitoring and alerting ($0)")
    checklist = _flat(_section(monitoring, "#### Owner checklist"))
    for item in items:
        assert item in checklist, item
    assert "no email" in checklist and "Actions → Schedules check" in checklist
    # the workflow's own backstop for a disabled schedule check
    assert "a monthly look at the Actions tab" in _read(WORKFLOWS / "schedules-check.yml")
    assert "Actions tab" in checklist
    wrong = []
    for path in [*DOCS, WORKFLOWS / "quota-report.yml", WORKFLOWS / "schedules-check.yml"]:
        flat = _flat(_read(path))
        for phrase in re.findall(r"summary reminds[^.]*|reminds (?:you|the owner)[^.]*|"
                                 r"the weekly reminder[^.]*", flat):
            wrong.append(f"{_name(path)}: {phrase}")
    assert wrong == []
    # every place that sends the owner to look points at the checklist
    assert "#owner-checklist" in _section(text, "- **Not monitored: Render outbound bandwidth**",
                                          "- **Email.**")
    outbound = _row(_read(OPERATIONS), "Render outbound (5 GB/month)")
    assert "deployment.md#owner-checklist" in outbound
    risks = _read(SECURITY)
    for start, end in (("**R2.", "**R3."), ("**R3.", "**R4.")):
        assert "deployment.md#owner-checklist" in _section(risks, start, end), start


def test_the_schedule_check_is_documented_as_a_weekly_workflow_that_only_alerts():
    """schedules-check-cadence-docs-stale: since review round 1 it runs weekly with a
    read-only token and re-enables nothing."""
    workflow = _read(WORKFLOWS / "schedules-check.yml")
    cron = re.search(r'- cron: "([^"]+)"', workflow).group(1)
    assert cron.split()[2:] == ["*", "*", "1"], cron
    assert "actions: read" in workflow and "actions: write" not in workflow
    text = _read(DEPLOYMENT)
    scheduled = _row(text, "Scheduled workflows")
    assert "`schedules-check.yml` (weekly)" in scheduled
    assert "(monthly)" not in scheduled and "re-enables" not in scheduled
    assert "operations.md#scheduled-workflows-were-disabled" in scheduled
    minutes = _row(text, "Actions minutes (standard runners)")
    assert "4–5 schedule checks" in minutes and "1 schedule check" not in minutes
    disabled = _row(text, "GitHub schedules auto-disabled")
    assert "operations.md#scheduled-workflows-were-disabled" in disabled
    for path in DOCS:
        assert "monthly runbook" not in _flat(_read(path)), _name(path)
    check = _row(_read(ADR_014), "Schedule check")
    assert "weekly" in check and "re-enables auto-disabled" not in check
    adr = _read(ADR_011)
    grafted = next(line for line in adr.splitlines()
                   if line.startswith("| Daily quota-report workflow"))
    assert "weekly" in grafted
    risks = _flat(_section(adr, "### Other risks and their mitigations", "## Consequences"))
    assert "schedules-check.yml" in risks and "review round 2" in risks


def test_the_deep_check_runbook_keeps_the_repository_admin_on_the_package():
    """deep-check-runbook-read-role: on a 401/403 the runbook said to add the repository
    to the package's Manage Actions access with the Read role, and that ghcr-cleanup fails
    the same way. Read can only download: deploy.yml's push and promote upload the image
    and its tags, and the cleanup deletes versions (Admin, owner step 4.5), so following
    it on the existing entry broke the next deploy and fixed nothing for the cleanup."""
    jobs = yaml.safe_load(_read(WORKFLOWS / "deploy.yml"))["jobs"]
    for name in ("push", "promote"):
        assert jobs[name]["permissions"]["packages"] == "write", name
    cleanup = _read(WORKFLOWS / "ghcr-cleanup.yml")
    (job,) = yaml.safe_load(cleanup)["jobs"].values()
    assert job["permissions"]["packages"] == "write"
    header = _flat("".join(line.lstrip("#") for line in cleanup.splitlines(keepends=True)
                           if line.startswith("#")))
    assert "the Admin role" in header and "owner step 4.5" in header

    owner = _flat(_step(_section(_read(DEPLOYMENT), "### 4. GitHub", "### 5. Verification"), 5))
    assert "**Manage Actions access:** Nathan98000/ATUS with role **Admin**" in owner

    runbook = _flat(_section(_read(OPERATIONS), "### The deep check cannot read the live tag",
                             "### Scheduled workflows were disabled"))
    assert "with the Read role" not in runbook
    assert "listed with the Admin role" in runbook and "never lower it to Read" in runbook
    assert "owner step 4.5" in runbook
