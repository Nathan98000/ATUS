"""deploy.yml's deploy job and pause switch, and the runbooks that describe them.

Each test's docstring starts with the review finding it keeps fixed. Where a statement
has a source of truth (code, a workflow, a script, a recorded measurement), the test reads
that too, so a change there fails here until the docs follow. Read-only; needs neither
Docker nor the network.
"""

from __future__ import annotations

import os
import re
import shutil
import stat
import subprocess

import pytest
import yaml

from .conftest import REPO_ROOT
from .docs_helpers import (
    DEPLOYMENT,
    OPERATIONS,
    SECURITY,
    SMOKE,
    WORKFLOWS,
    _deploy_steps,
    _flat,
    _read,
    _section,
    _step,
    _steps,
    _workflow,
)


def test_the_edge_release_is_published_only_over_an_origin_bound_to_it():
    """no-prepublish-data-version-check: the deploy checked only the origin's build before
    wrangler deploy, so a run approved before the Render switch published the new
    release's snapshot and DATA_VERSION over an API still serving the old one."""
    deploy = _workflow("deploy.yml")["jobs"]["deploy"]
    runs = [step.get("run", "") for step in _steps(deploy)]
    (wait,) = [i for i, run in enumerate(runs)
               if run.startswith("python scripts/ops/render_deploy.py wait")]
    (publish,) = [i for i, run in enumerate(runs) if re.search(r"wrangler deploy(?!ments)", run)]
    assert wait < publish
    assert '--expect-data-version "$DATA_VERSION"' in runs[wait]
    assert deploy["env"]["DATA_VERSION"] == "${{ needs.snapshot.outputs.data_version }}"
    source = _read(REPO_ROOT / "src" / "atus_pipeline" / "api" / "routes" / "health.py")
    assert "expected_data_version=settings.expected_data_version" in source
    step = _flat(_section(_read(DEPLOYMENT), "**The deploy job.**", "A push to `main`"))
    assert "expected_data_version" in step and "nothing is published at the edge" in step


DEPLOY_SECRETS = ("RENDER_DEPLOY_HOOK_URL", "RENDER_ORIGIN", "CLOUDFLARE_API_TOKEN",
                  "CLOUDFLARE_ACCOUNT_ID", "EDGE_OPS_TOKEN")


def test_the_job_holding_deploy_secrets_runs_no_test_or_browser_tooling():
    """deploy-job-runs-dev-toolchain-before-secrets: the deploy job installed the whole dev
    lock and ran vitest (and later the frontend tree and Playwright) in the job that holds
    CLOUDFLARE_API_TOKEN and the Render deploy hook."""
    workflow = _workflow("deploy.yml")
    holders = {job_id for job_id, job in workflow["jobs"].items()
               if any(f"secrets.{name}" in yaml.safe_dump(job) for name in DEPLOY_SECRETS)}
    # api-switch (the owner's pause switch, review round 2 edge) holds the
    # Cloudflare token for `wrangler secret bulk`, behind the same approval.
    assert holders == {"deploy", "api-switch"}
    for holder in sorted(holders):
        runs = "\n".join(step.get("run", "") for step in _steps(workflow["jobs"][holder])
                         if step.get("name") != "Rollback notes")
        for tool in ("vitest", "playwright", "requirements/dev.lock.txt", "frontend"):
            assert tool not in runs, (holder, tool)
        used = {step.get("uses") for step in _steps(workflow["jobs"][holder])}
        assert "./.github/actions/python-env" not in used, holder  # it installs the dev lock
    runs = "\n".join(step.get("run", "") for step in _steps(workflow["jobs"]["deploy"])
                     if step.get("name") != "Rollback notes")
    assert "-r requirements/api.lock.txt" in runs
    for job_id, tool in (("edge-config", "vitest run --project node"),
                         ("browser-smoke", "playwright.deployed.config.ts")):
        job = workflow["jobs"][job_id]
        assert "environment" not in job and "secrets." not in yaml.safe_dump(job), job_id
        assert tool in yaml.safe_dump(job, width=1000), job_id
    assert "edge-config" in workflow["jobs"]["deploy"]["needs"]
    assert "browser-smoke" in workflow["jobs"]["promote"]["needs"]


def _index(steps: list[dict], marker: str) -> int:
    """The first step whose script contains ``marker`` (the rollback notes, last, quote
    several commands)."""
    return next(i for i, step in enumerate(steps) if marker in step.get("run", ""))


def test_the_cloudflare_token_is_proven_before_the_render_hook():
    """cf-token-first-proven-after-render-switch: the only use of CLOUDFLARE_API_TOKEN
    before the Render deploy hook was `wrangler deployments status` in a
    continue-on-error step that discarded stderr and ended in `|| true`, so an expired,
    revoked or wrong-account token first failed the job at `wrangler deploy`, after Render
    had switched to the new image: a half deploy. The check is now fatal and comes first."""
    steps = _deploy_steps()
    check = _index(steps, "wrangler deployments status")
    hook = _index(steps, "render_deploy.py trigger")
    assert check < hook < _index(steps, "npx --no-install wrangler deploy \\")
    step = steps[check]
    assert "continue-on-error" not in step and "if" not in step
    assert "|| true" not in step["run"] and "/dev/null" not in step["run"]
    assert step["env"]["CLOUDFLARE_API_TOKEN"] == "${{ secrets.CLOUDFLARE_API_TOKEN }}"
    assert step["env"]["CLOUDFLARE_ACCOUNT_ID"] == "${{ secrets.CLOUDFLARE_ACCOUNT_ID }}"
    # Every step between it and the hook may fail only without consequence.
    for between in steps[check + 1:hook]:
        assert "CLOUDFLARE_API_TOKEN" not in str(between.get("env", {})), between["name"]
    # The rollback notes still read what it recorded.
    assert 'worker-before.json"' in step["run"]
    notes = steps[_index(steps, "### Rollback (docs/deployment.md")]
    assert "$RUNNER_TEMP/worker-before.json" in notes["run"]


def _smoke_step() -> dict:
    (step,) = [s for s in _deploy_steps() if "scripts/ops/deploy_smoke.py" in s.get("run", "")]
    return step


@pytest.mark.parametrize("smoke_status", [0, 1, 3])
def test_the_deploy_job_reports_an_owed_recompute_without_calling_for_a_rollback(
        tmp_path, smoke_status):
    """smoke-fails-on-governor-refusal: deploy.yml's smoke step, run with a stand-in
    `python` that exits like deploy_smoke.py. Exit 3 (OWED: the quota governor refused the
    live recompute) still fails the job, so promote never tags a digest no live analysis
    ran on, but says it is not a reason to roll back."""
    if shutil.which("bash") is None:
        pytest.skip("needs bash")
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    stub = bin_dir / "python"
    stub.write_text(f"#!/bin/sh\necho \"smoke args: $*\"\nexit {smoke_status}\n")
    stub.chmod(stub.stat().st_mode | stat.S_IEXEC)
    summary = tmp_path / "summary.md"
    env = {"PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}", "RUNNER_TEMP": str(tmp_path),
           "GITHUB_STEP_SUMMARY": str(summary), "PUBLIC_BASE_URL": "https://site.invalid",
           "GITHUB_SHA": "0" * 40, "DATA_VERSION": "dv", "SNAPSHOT_ID": "snap",
           "EDGE_OPS_TOKEN": "", "RENDER_ORIGIN": ""}
    result = subprocess.run(["bash", "-e", "-c", _smoke_step()["run"]], env=env,
                            capture_output=True, text=True, timeout=30, check=False)
    assert result.returncode == smoke_status
    assert "--recompute 2" in result.stdout and "--require-snapshot" in result.stdout
    owed = "::error title=Live recompute owed (no rollback)::"
    if smoke_status == 3:
        assert owed in result.stdout
        assert "not a reason to roll back" in summary.read_text()
    else:
        assert owed not in result.stdout and not summary.exists()
    script = _read(SMOKE)
    assert "EXIT_RECOMPUTE_OWED = 3" in script


def test_an_owed_recompute_skips_promote_and_the_runbook_keeps_the_release():
    """smoke-fails-on-governor-refusal: Deploy step 6 sent every failed smoke to Rollback,
    a data release's included."""
    jobs = yaml.safe_load(_read(WORKFLOWS / "deploy.yml"))["jobs"]
    assert "deploy" in jobs["promote"]["needs"] and "if" not in jobs["promote"]
    (notes,) = [s["run"] for s in _deploy_steps() if s.get("name") == "Rollback notes"]
    assert "**Smoke failed only with OWED rows** (exit 3" in notes
    assert "Deploy step 6" in notes
    step = _flat(_step(_section(_read(OPERATIONS), "### Deploy", "### Rollback"), 6))
    for text in ("unless the only rows that did not pass are OWED",
                 "OWED is not a reason to roll back", "exit status 3",
                 "daily_capacity_reached, capacity_paused or rate_limited",
                 "capacity_unavailable (the governor failed) and every other refusal stay FAIL",
                 "promote does not tag a digest no live analysis has run on yet",
                 'finish the run as under "To keep the new version"'):
        assert text in step, text
    script = _read(SMOKE)
    assert 'QUOTA_REFUSALS = frozenset({"rate_limited", "daily_capacity_reached", ' \
           '"capacity_paused"})' in script


def test_the_docs_describe_a_recompute_the_edge_cache_cannot_answer():
    """smoke-recompute-answered-from-kv: the docs said the smoke's different bytes kept
    the edge cache from answering; they differed from the snapshot's only, and every
    deploy of a release sent the same ones."""
    deployment = _flat(_read(DEPLOYMENT))
    assert "recomputed live with different request bytes (so the edge cache cannot " \
           "answer)" not in deployment
    assert "recomputed live with request bytes unique to the run" in deployment
    assert "an X-Cache: edge answer now fails the check" in deployment
    row = next(line for line in _read(OPERATIONS).splitlines()
               if line.startswith("| `scripts/ops/deploy_smoke.py --recompute 2`"))
    assert "with different request bytes |" not in row
    assert "unique to the run" in _flat(row) and "X-Cache: edge answer fails" in _flat(row)
    script = _read(SMOKE)
    assert "json.dumps(spec, indent=1).encode()" not in script
    assert "recompute_body(spec, self.nonce)" in script
    assert "secrets.randbits(NONCE_BITS)" in script


def github_expression(expression: str, context: dict) -> object:
    """Evaluate the small subset of GitHub's expression syntax a concurrency group uses
    (``&&``, ``||``, ``==``, ``!=``, parentheses, string literals, dotted context names).
    GitHub's ``&&``/``||`` return an operand, as Python's ``and``/``or`` do."""
    inner = re.fullmatch(r"\$\{\{(.*)\}\}", expression.strip(), re.DOTALL)
    if not inner:
        return expression
    names = {}

    def name(match: re.Match) -> str:
        key = f"_v{len(names)}"
        names[key] = context.get(match.group(0))
        return key

    python = re.sub(r"'[^']*'|[A-Za-z_][A-Za-z0-9_.-]*",
                    lambda m: m.group(0) if m.group(0).startswith("'") else name(m),
                    inner.group(1))
    python = python.replace("&&", " and ").replace("||", " or ")
    return eval(python, {"__builtins__": {}}, names)  # noqa: S307 (test-only, literal input)


@pytest.mark.parametrize(("event", "operation", "group"), [
    ("push", None, "deploy-production"),                     # a v* tag
    ("workflow_dispatch", "deploy", "deploy-production"),
    ("workflow_dispatch", "pause-api", "deploy-production-switch"),
    ("workflow_dispatch", "resume-api", "deploy-production-switch"),
])
def test_the_pause_switch_has_its_own_concurrency_group(event, operation, group):
    """pause-switch-queued-behind-pending-deploy: pause-api and resume-api (job api-switch)
    shared deploy.yml's one workflow-level group, so the emergency switch waited behind any
    Deploy run in progress or awaiting approval (up to 30 days), and a later dispatch
    cancelled it while it waited. Deploys (and re-runs of their promote job) keep their
    group; the switch has its own, still never cancelling a running switch."""
    deploy = _workflow("deploy.yml")
    concurrency = deploy["concurrency"]
    assert concurrency["cancel-in-progress"] is False
    context = {"github.event_name": event, "inputs.operation": operation}
    assert github_expression(concurrency["group"], context) == group
    # The jobs a pause operation runs are exactly the ones its group covers.
    switch = deploy["jobs"]["api-switch"]
    assert switch["if"] == \
        "${{ github.event_name == 'workflow_dispatch' && inputs.operation != 'deploy' }}"
    assert all("concurrency" not in job for job in deploy["jobs"].values())


def test_the_pause_runbooks_say_the_switch_does_not_wait_for_deploys():
    """pause-switch-queued-behind-pending-deploy: 'Pausing the API' (the runbook every
    containment step points to) says the switch never waits behind a deploy and what
    happens to a deploy running at the same time; the rollback's promote caveat names the
    deploys' group, not 'one' group for the whole workflow."""
    operations = _read(OPERATIONS)
    runbook = _flat(_section(operations, "### Pausing the API", "\n### "))
    for needle in ("own concurrency group (deploy-production-switch;",
                   "never waits behind a Deploy run",
                   "only the latest runs"):
        assert needle in runbook, needle
    rollback = _flat(_section(operations, "### Rollback", "- **Edge**"))
    assert "deploy.yml's deploys share one concurrency group (deploy-production)" in rollback
    assert "has one workflow-level concurrency group" not in rollback
    step = _flat(_section(_read(DEPLOYMENT), "### Rollback", "- **Data:**"))
    assert "the deploys' concurrency group (deploy-production)" in step
    assert "one concurrency group" not in step
    workflow = _read(WORKFLOWS / "deploy.yml")
    assert "(one concurrency group)" not in workflow
    header = _flat(workflow[:workflow.index("\nname:")])
    assert "its own concurrency group" in header
    r13 = _flat(_section(_read(SECURITY), "**R13.", "**R14."))
    assert "its own concurrency group" in r13
