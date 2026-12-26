"""The deploy, rollback, data-release and new-year runbooks agree with the workflows and scripts.

Each test's docstring starts with the review finding it keeps fixed. Where a statement
has a source of truth (code, a workflow, a script, a recorded measurement), the test reads
that too, so a change there fails here until the docs follow. Read-only; needs neither
Docker nor the network.
"""

from __future__ import annotations

import re
from pathlib import Path

import pytest
import yaml

from .conftest import REPO_ROOT
from .docs_helpers import (
    DEPLOYMENT,
    DOCS,
    EDGE,
    OPERATIONS,
    SCRIPTS,
    WORKFLOWS,
    WRANGLER_SCAN_SKIP,
    _flat,
    _name,
    _read,
    _row,
    _section,
    _step,
)
from .test_dependabot import repository_files


def test_the_bootstrap_commits_the_kv_namespace_id_before_the_run_is_dispatched():
    """bootstrap-kv-id-after-dispatch: the deploy job checks out the dispatched commit
    and refuses the placeholder id, so the id must be on main before the run starts."""
    deploy = _read(WORKFLOWS / "deploy.yml")
    assert re.search(r'grep -Eq \'"id": \*"0\{32\}"\' wrangler\.jsonc', deploy)
    text = _read(DEPLOYMENT)
    bootstrap = _section(text, "**Bootstrap: the very first deploy.**", "### 8. Prove")
    dispatch = bootstrap.index("**Actions → Deploy → Run workflow**")
    before = _flat(bootstrap[:dispatch])
    assert "kv namespace create" in before
    assert re.search(r"commit and push [^.]*\bto main\b", before)
    step_132 = next(line for line in text.splitlines()
                    if "npx --no-install wrangler kv namespace create" in line
                    and line.lstrip().startswith("2."))
    assert "Bootstrap" in step_132 and "commit" in step_132


def test_the_first_worker_deploy_builds_the_spa_and_installs_the_locked_wrangler_first():
    """owner-first-wrangler-deploy-missing-prereqs: wrangler.jsonc publishes
    ../frontend/dist, which a fresh clone lacks."""
    assert '"directory": "../frontend/dist"' in _read(REPO_ROOT / "edge" / "wrangler.jsonc")
    text = _read(DEPLOYMENT)
    for start, end in (("### 1. Cloudflare (Workers Free)", "4. **Worker → Settings → Builds:**"),
                       ("### 6. First Worker deploy (owner)", "- **What CI asserts")):
        part = _flat(_section(text, start, end))
        deploy = part.index("wrangler deploy")
        assert 0 <= part.find("npm run build") < deploy, start
        assert 0 <= part.find("cd edge && npm ci") < deploy, start


KV_CREATE = re.compile(r"wrangler\s+kv\s+namespace\s+create\b[^`\n]*")


WRANGLER_CLI = REPO_ROOT / "edge" / "node_modules" / "wrangler" / "wrangler-dist" / "cli.js"


def _kv_create_commands() -> dict[str, list[str]]:
    found: dict[str, list[str]] = {}
    for path in repository_files(REPO_ROOT):
        relative = path.relative_to(REPO_ROOT).as_posix()
        if relative.startswith(WRANGLER_SCAN_SKIP) or not path.is_file():
            continue
        try:
            text = path.read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError):
            continue
        for command in KV_CREATE.findall(text):
            found.setdefault(relative, []).append(command)
    return found


def test_every_kv_namespace_create_keeps_wrangler_out_of_the_config():
    """kv-namespace-create-default-prompt-breaks-ci: run interactively as documented,
    `wrangler kv namespace create <name>` asks whether to add the namespace to
    edge/wrangler.jsonc (default yes) and under which binding (default: one derived from
    the name), so the default answers append a second KV binding. config.test.ts allows
    only RESULT_CACHE: CI on the owner's push failed and preflight refused the bootstrap
    deploy. Every instruction now passes --update-config=false."""
    config_test = _read(REPO_ROOT / "edge" / "test" / "node" / "config.test.ts")
    assert re.search(r"kv_namespaces\?\.map\(.*?\)\)\.toEqual\(\[\s*'RESULT_CACHE',\s*\]\)",
                     config_test)
    commands = _kv_create_commands()
    assert set(commands) == {"docs/deployment.md", "edge/wrangler.jsonc"}, commands
    assert len(commands["docs/deployment.md"]) == 3      # step 1.3.2, the guide, Bootstrap 2
    for path, found in commands.items():
        for command in found:
            assert "--update-config=false" in command, (path, command)
    step = next(line for line in _read(DEPLOYMENT).splitlines()
                if line.lstrip().startswith("2. `npx --no-install wrangler kv namespace create"))
    assert "second KV binding" in step and "edge/test/node/config.test.ts" in step


@pytest.mark.skipif(not WRANGLER_CLI.is_file(), reason="needs npm ci in edge/")
def test_the_locked_wrangler_asks_to_edit_the_config_unless_told_not_to():
    """The source of the finding in the locked wrangler: createdResourceConfig writes
    to the config when --binding or --update-config says so, and otherwise asks, with
    yes as the default answer and a derived binding name."""
    cli = Path(WRANGLER_CLI).read_text(encoding="utf-8")
    # wrangler's bundler numbers these names or not, depending on the release.
    assert re.search(r"defaults\d*\?\.binding \?\? defaults\d*\?\.updateConfig "
                     r"\?\? await confirm\d*\(\"Would you like Wrangler to add it on your "
                     r"behalf\?\", \{\s*defaultValue: true,", cli)
    assert re.search(r'"update-config": \{\s*type: "boolean"', cli)


def test_the_monitors_repository_variable_is_set_only_after_the_site_is_verified():
    """monitors-fail-during-bootstrap: the monitors run as soon as the repository variable
    exists, so the deploy job gets its own copy as a production environment variable."""
    for name in ("edge-check.yml", "deep-check.yml", "quota-report.yml"):
        assert "if: ${{ vars.PUBLIC_BASE_URL != '' }}" in _read(WORKFLOWS / name), name
    text = _read(DEPLOYMENT)
    github = _flat(_section(text, "### 4. GitHub (repository", "### 5. Verification"))
    assert "now, as an environment variable of production" in github
    assert "only after step 8 has verified the site, as a repository variable" in github
    prove = _flat(_section(text, "### 8. Prove the deployment", "### 9."))
    assert "repository variable PUBLIC_BASE_URL" in prove
    for path in (DEPLOYMENT, WORKFLOWS / "edge-check.yml", WORKFLOWS / "deep-check.yml"):
        assert "(before the first deploy)" not in _flat(_read(path)), _name(path)
    reference = _section(text, "### GitHub (repository variable and environments)",
                         "### Owner files")
    assert "environment `production`" in _row(reference, "`PUBLIC_BASE_URL`")


_CI_WAIT = re.compile(r"until CI|once CI|CI (?:on|for) (?:that|this) (?:push|commit)")


def test_every_push_then_dispatch_waits_for_ci_first():
    """runbooks-dispatch-before-ci-gate: preflight's deploy-gate refuses a commit until a
    ci.yml push run on main has passed for it."""
    deploy = _read(WORKFLOWS / "deploy.yml")
    assert "github_ops.py deploy-gate" in deploy
    gate = _read(REPO_ROOT / "scripts" / "ops" / "github_ops.py")
    # The refusal names what happened to the commit's CI run (review round 2,
    # ci-concurrency-strands-main-commits); a pending run is waited for.
    assert "run for {sha[:12]} on a push to {branch}" in gate
    assert "wait until it passes, then re-run" in gate
    procedures = (
        (DEPLOYMENT, "**Bootstrap: the very first deploy.**", "### 8. Prove",
         "**Actions → Deploy → Run workflow**"),
        (OPERATIONS, "6. **Switch.**", "7. **Verify", "gh workflow run deploy.yml"),
        (OPERATIONS, "- **Data: the release switch in reverse**", "- **API host:**",
         "gh workflow run deploy.yml"),
        (DEPLOYMENT, "- **Data:** the release switch in reverse", "- **API host:**",
         "gh workflow run deploy.yml"),
        (WORKFLOWS / "deploy.yml", "- **Data:**", "EOF", "gh workflow run deploy.yml"),
    )
    for path, start, end, dispatch in procedures:
        procedure = _flat(_section(_read(path), start, end))
        before = procedure[:procedure.index(dispatch)]
        push = before.lower().find("push")   # the procedure's push step comes first
        assert push >= 0, (_name(path), start)
        assert _CI_WAIT.search(before[push:]), (_name(path), start, before[push:])


def test_the_deploy_runbook_says_not_every_main_commit_gets_ci():
    """ci-concurrency-strands-main-commits: ci.yml's push concurrency cancels a pending
    main run when a newer push queues, and a multi-commit push runs CI on its head only,
    while Deploy step 1 said only to wait for CI. The runbook now says how to recover
    (github_ops.py's refusal is tested in tests/unit/ops/test_github_ops.py)."""
    ci = yaml.safe_load(_read(WORKFLOWS / "ci.yml"))
    assert ci["concurrency"]["cancel-in-progress"] == "${{ github.event_name == 'pull_request' }}"
    step = _flat(_step(_section(_read(OPERATIONS), "### Deploy", "### Rollback"), 1))
    for text in ("runs CI on its head only", "cancelled when a newer push", "gh run rerun",
                 "tag a commit whose CI passed"):
        assert text in step, text


def test_the_manual_edge_levers_change_wrangler_jsonc_and_no_test():
    """epoch-prewake-levers-blocked-by-config-test: the docs have the owner bump EPOCH (a
    full edge-cache flush; a step of the leaked-token runbook) or set PREWAKE to off in
    edge/wrangler.jsonc and deploy, but config.test.ts pinned EPOCH '1' and PREWAKE 'on'
    and 8 (EPOCH) or 11 (PREWAKE) worker tests inherited the file's values, so CI and
    deploy.yml's edge-config job refused the commit. The config test now accepts the
    levers, the worker tests pin them, and the docs say no test changes."""
    config_test = _read(EDGE / "test" / "node" / "config.test.ts")
    levers = re.search(r"const OWNER_LEVERS: Record<string, RegExp> = \{\n(.*?)\n\}",
                       config_test, re.DOTALL)
    assert levers
    names = re.findall(r"^  ([A-Z_]+): /", levers.group(1), re.MULTILINE)
    assert names == ["EPOCH", "PREWAKE", "NEON_PROJECT_ID"]
    release = _read(EDGE / "test" / "release.ts")
    for name in [*names, "RESPONSE_FORMAT"]:
        assert re.search(rf"^  {name}: '[^']*',$", release, re.MULTILINE), name
    vitest = _read(EDGE / "vitest.config.ts")
    assert "import { TEST_RELEASE } from './test/release'" in vitest
    assert "bindings: { ...TEST_SECRETS, ...TEST_RELEASE }" in vitest
    # The vars the docs call manual are exactly the levers.
    table = _section(_read(DEPLOYMENT), "| Var | Set by |", "These are all the vars")
    manual = re.findall(r"^\| `([A-Z_]+)` \| `edge/wrangler\.jsonc`[^|]*\|[^|]*\|[^|]*\| manually",
                        table, re.MULTILINE)
    assert manual == ["EPOCH", "PREWAKE"] and set(manual) < set(names)
    asserts = _flat(_section(_read(DEPLOYMENT), "- **What CI asserts on `edge/wrangler.jsonc`",
                             "- **Names**"))
    for name in names:
        assert name in asserts, name
    assert "changes edge/wrangler.jsonc alone" in asserts
    assert "keep their safe defaults, except NEON_PROJECT_ID" not in asserts


def test_a_failed_smoke_says_how_to_move_the_live_tags():
    """failed-smoke-leaves-live-tag-behind: the Render hook deploys the new digest before
    the smoke, and `promote` (which moves `live` and `deployed-<commit>`) needs the
    smoke's job and has no `if:`, so a failed smoke leaves Render on a digest `live` does
    not name. Deploy step 6 said "nothing needs rolling back" after a late-propagation
    pass and stopped: deep-check then failed every 6 h, and a later "Save and deploy"
    could bring back the previous image. The runbooks now finish the run or move both
    tags, and the deep check's build mismatch has an incident entry."""
    jobs = yaml.safe_load(_read(WORKFLOWS / "deploy.yml"))["jobs"]
    promote = jobs["promote"]
    assert {"deploy", "browser-smoke"} <= set(promote["needs"])
    assert jobs["browser-smoke"]["needs"] == "deploy"
    assert "if" not in promote, "promote now runs after a failed smoke: revise Deploy step 6"
    runs = [step.get("run", "") for step in jobs["deploy"]["steps"]]
    (hook,) = [i for i, run in enumerate(runs)
               if run.startswith("python scripts/ops/render_deploy.py trigger")]
    (wait,) = [i for i, run in enumerate(runs)
               if run.startswith("python scripts/ops/render_deploy.py wait")]
    # `wrangler deploy` itself, not the token check's `wrangler deployments status`
    (edge,) = [i for i, run in enumerate(runs)
               if re.match(r"npx --no-install wrangler deploy(\s|$)", run)]
    (smoke,) = [i for i, run in enumerate(runs) if "scripts/ops/deploy_smoke.py" in run]
    # Render runs the new digest before the wait, the edge deploy and the smoke: a failure
    # of any of them, or of the browser journey, skips promote
    assert hook < wait < edge < smoke

    operations = _read(OPERATIONS)
    step = _flat(_step(_section(operations, "### Deploy", "### Rollback"), 6))
    for text in ("the Render hook and the Worker deploy both come before the smoke",
                 "A failed smoke skips browser-smoke and promote",
                 "a failed browser journey, in browser-smoke, skips promote",
                 "(only the last two after a failed browser journey)",
                 "Re-run failed jobs", "gh run rerun <run id> --failed",
                 "both live and deployed-<commit> by hand",
                 "roll back the API as well as the edge",
                 "If you roll back only the edge and keep the new API"):
        assert text in step, text
    # the deep check's own failure line (monitors.py through httpcheck.Report)
    monitors = _read(SCRIPTS / "ops" / "monitors.py")
    assert 'report.fail("api_health", f"build {build}, expected {expect_build}")' in monitors
    assert 'print(f"[{status}] {name}" + (f": {detail}" if detail else "")' in \
        _read(SCRIPTS / "ops" / "httpcheck.py")
    assert "[FAIL] api_health: build <this commit>, expected <previous commit>" in step

    # by hand, a digest that never reached promote needs its deployed- tag too: the deep
    # check reads the commit it expects from it (github_ops.live_build)
    github_ops = _read(SCRIPTS / "ops" / "github_ops.py")
    assert 'DEPLOYED_PREFIX = "deployed-"' in github_ops and "def live_build" in github_ops
    rollback = _flat(_section(operations, "### Rollback", "### The image scan blocks a deploy"))
    assert "--tag ghcr.io/nathan98000/atus-api:deployed-<its commit sha>" in rollback
    assert "After a deploy whose smoke failed, promote never ran" in rollback
    row = _flat(_row(operations, "deep check fails with `[FAIL] api_health: build <X>, "
                                 "expected <Y>`"))
    assert ("a deploy that failed after its Render hook (a smoke, or the wait or wrangler "
            "deploy; promote skipped)") in row and "step 6" in row
    assert "without deployed-<commit>" in _flat(_section(
        operations, "### The deep check cannot read the live tag", "### Scheduled"))

    deployment = _flat(_read(DEPLOYMENT))
    assert "A failed smoke skips browser-smoke and promote (a failed browser journey skips " \
        "promote)" in deployment
    assert "After a deploy whose smoke failed, promote never ran" in deployment
    assert "stays bound to its old data, and promote does not run, so live keeps naming the " \
        "previous image" in deployment


EXPECT = "--expect-snapshot-id"


def test_the_edge_monitor_confirms_the_release_wherever_it_decides_one():
    """deploy-step6-edge-monitor-cannot-confirm-release: Deploy step 6 concluded from a
    passing `monitors.py edge` that a late release had arrived, and the edge rollbacks used
    it as their only identity check, but it took no expected release and passed on the
    previous one, exactly what the failed smoke had reported. It now takes the release's
    snapshot id and data version (tests/unit/ops/test_monitors.py), and every runbook that
    decides from it which release is served passes them."""
    monitors = _read(SCRIPTS / "ops" / "monitors.py")
    assert '"--expect-snapshot-id"' in monitors and '"--expect-data-version"' in monitors
    assert "the static pointer names another release" in monitors

    operations = _read(OPERATIONS)
    deploy = _section(operations, "### Deploy", "### Rollback")
    step = _flat(_step(deploy, 6))
    assert 'monitors.py edge --base-url "$SITE" --expect-snapshot-id <snapshot> ' \
        "--expect-data-version <data>" in step
    assert 'This run" column of the summary\'s Rollback table' in step
    assert "Without them it passes on the previous release too" in step
    edge = _section(operations, "- **Edge** (SPA, snapshot", "- **Keep the API and edge")
    assert "wrangler versions view <version id> --json" in edge
    assert re.search(r"monitors\.py edge --base-url \"\$SITE\" \\\n\s+--expect-snapshot-id "
                     r"<its SNAPSHOT_ID> --expect-data-version <its DATA_VERSION>", edge)

    rollback = _flat(_section(_read(DEPLOYMENT), "- **Edge (SPA, snapshot, Worker and its vars):**",
                              "- **Data:**"))
    assert "monitors.py edge --base-url https://american-time-use.<sub>.workers.dev " \
        "--expect-snapshot-id " \
        "<its SNAPSHOT_ID> --expect-data-version <its DATA_VERSION>" in rollback
    assert "wrangler versions view <version id> --json" in rollback

    jobs = yaml.safe_load(_read(WORKFLOWS / "deploy.yml"))["jobs"]
    (notes,) = [s["run"] for s in jobs["deploy"]["steps"] if s.get("name") == "Rollback notes"]
    assert "monitors.py edge --base-url $PUBLIC_BASE_URL" in notes
    for line in notes.splitlines():
        if "monitors.py edge" in line:
            assert EXPECT in line and "--expect-data-version" in line, line
    assert "wrangler versions view <version id> --json" in notes

    # every edge check of the Deploy and Rollback runbooks names the release it expects
    commands = re.findall(r"monitors\.py edge (?:\\\n|[^`\n])*",
                          _section(operations, "### Deploy", "### The image scan blocks"))
    assert len(commands) == 3, commands             # step 5, step 6, Rollback's Edge
    for command in commands:
        assert EXPECT in command and "--expect-data-version" in command, command


def test_the_edge_rollback_handles_wranglers_changed_secrets_prompt():
    """edge-rollback-restores-old-secrets: confirming the prompt restores old secrets."""
    for path, start, end in ((OPERATIONS, "- **Edge** (SPA, snapshot", "- **Keep the API and edge"),
                             (DEPLOYMENT, "- **Edge (SPA, snapshot", "- **Data:**")):
        edge = _flat(_section(_read(path), start, end))
        assert "secrets have changed" in edge, _name(path)
        assert "EDGE_AUTH_SECRET" in edge and "wrangler secret put" in edge, _name(path)
    summary = _flat(_section(_read(WORKFLOWS / "deploy.yml"), "- **Edge:**", "- **Data:**"))
    assert "secrets have changed" in summary and "decline" in summary


def test_the_data_rollback_dispatches_from_main_after_restoring_current_json():
    """data-rollback-doc-conflict: preflight runs only main or a vX.Y.Z tag, so deploy.yml
    cannot run 'at the commit' of the previous release without rolling the code back."""
    deploy = _read(WORKFLOWS / "deploy.yml")
    assert 'elif [ "$REF_NAME" != main ]; then' in deploy
    stale = "at the commit whose releases/current.json names the previous release"
    for path in [*DOCS, WORKFLOWS / "deploy.yml"]:
        assert stale not in _flat(_read(path)), _name(path)
    for path in (DEPLOYMENT, WORKFLOWS / "deploy.yml"):
        flat = _flat(_read(path))
        assert "-- releases/current.json" in flat, _name(path)
        assert "gh workflow run deploy.yml --ref main" in flat, _name(path)


def test_the_rollback_says_a_promote_rerun_waits_behind_a_pending_deploy():
    """promote-rerun-queues-behind-pending-deploy: deploy.yml has one workflow-level
    concurrency group, so re-running `promote` of an earlier run (the documented way to
    move `live` back after an API rollback) waits behind any Deploy run in progress or
    awaiting approval, and a later dispatch cancels it. Every place that gives that step
    says so and offers the way out (reject the pending run, or move the tag by hand)."""
    deploy = yaml.safe_load(_read(WORKFLOWS / "deploy.yml"))
    # Deploys, whose promote job the re-run belongs to, share deploy-production; only
    # the pause switch has a group of its own (test_deploy_workflow.py).
    assert deploy["concurrency"]["cancel-in-progress"] is False
    assert deploy["concurrency"]["group"].endswith("|| 'deploy-production' }}")
    assert all("concurrency" not in job for job in deploy["jobs"].values())
    api = _flat(_section(_read(OPERATIONS), "### Rollback", "- **Edge**"))
    assert "no other Deploy run is in progress or waiting for approval" in api
    for text in ("Reject", "gh run cancel", "while another Deploy run is pending, by hand"):
        assert text in api, text
    rollback = _section(_read(DEPLOYMENT), "### Rollback", "- **Data:**")
    step = _flat(rollback[rollback.index("3. move the GHCR tag `live` back"):])
    assert "while another Deploy run is in progress or waiting for approval" in step
    assert "imagetools create" in step and "rejecting that pending run" in step
    summary = _flat(_read(WORKFLOWS / "deploy.yml"))
    assert "While another Deploy run is in progress or waits for approval, that re-run waits" \
        in summary


def test_the_data_release_replays_prove_which_database_answered():
    """replay-local-smoke-proves-wrong-db: step 1 left the full-database API on :8000, so
    step 5's API on the new project could not bind and the smoke replayed the full
    database against itself. Step 1 stops its API; steps 5 and 7 name the release's
    data version, which replay_deployed.py checks."""
    release = _section(_read(OPERATIONS), "### Data release", "### New ATUS year")
    record = _step(release, 1)
    assert record.index("--record") < record.index("kill %1")
    for number in (5, 7):
        replay = _step(release, number)
        assert "replay_deployed.py" in replay and "--expect-data-version" in replay, number
    assert "kill %1" in _step(release, 5)
    site = _flat(_section(_read(DEPLOYMENT), "### 9. Quota-budgeted post-deploy replay",
                          "- **What it sends.**"))
    assert "--expected expected-<release>.json --expect-data-version" in site
    script = _read(REPO_ROOT / "scripts" / "replay_deployed.py")
    assert '"--expect-data-version"' in script and "def check_data_version" in script


def test_the_new_year_runbook_names_the_frontend_tests_that_feed_a_new_year():
    """ops-newyear-frontend-gap-stale: b2e44a5 added the tests the runbook said were missing."""
    tests = ("frontend/src/pages/newSurveyYear.test.tsx", "frontend/e2e/new-survey-year.spec.ts")
    for path in tests:
        assert (REPO_ROOT / path).is_file(), path
    text = _read(OPERATIONS)
    runbook = _section(text, "### New ATUS year", "### Restore drill")
    assert "no test feeds" not in runbook and "**Gap:**" not in runbook
    for path in tests:
        assert path in runbook, path
