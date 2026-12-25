"""Hash-locked installs, the locked wrangler, and the audit and image-scan allowlists.

Each test's docstring starts with the review finding it keeps fixed. Where a statement
has a source of truth (code, a workflow, a script, a recorded measurement), the test reads
that too, so a change there fails here until the docs follow. Read-only; needs neither
Docker nor the network.
"""

from __future__ import annotations

import importlib.util
import json
import os
import re
import subprocess
import sys
from datetime import date, timedelta
from pathlib import Path

import pytest

from .conftest import REPO_ROOT
from .docs_helpers import (
    DEPLOYMENT,
    DOCS_DIR,
    OPERATIONS,
    SECURITY,
    WORKFLOWS,
    WRANGLER_SCAN_SKIP,
    _flat,
    _read,
    _section,
    _workflow,
)
from .test_dependabot import repository_files

#: A wrangler command that lets npx download wrangler instead of refusing to.
UNLOCKED_WRANGLER = re.compile(rb"npx\s+(?:-y\s+)?wrangler\S*")


def unlocked_wrangler_commands(root: Path = REPO_ROOT) -> dict[str, list[str]]:
    """Every unlocked wrangler command in the repository's files (as git lists them:
    the docs, the config templates and comments, the scripts, the workflows)."""
    found: dict[str, list[str]] = {}
    for path in repository_files(root):
        relative = path.relative_to(root).as_posix()
        if relative.startswith(WRANGLER_SCAN_SKIP) or not path.is_file():
            continue
        hits = UNLOCKED_WRANGLER.findall(path.read_bytes())
        if hits:
            found[relative] = [hit.decode(errors="replace") for hit in hits]
    return found


def test_the_owner_runs_only_the_wrangler_the_lockfile_installed():
    """owner-credential-tools-unpinned: owner step 1.3 (and its copies in the deploy
    guide and Bootstrap) ran `npx wrangler@4 login` from the repository root before
    `npm ci` in edge/, so npx downloaded whatever wrangler 4.x was newest and that
    performed the OAuth login. Every wrangler command now runs with `--no-install`
    (npx refuses to download), and each login follows `npm ci` in edge/.

    Review round 2 verification: the check read six files, and the config template
    (.env.production.example) and edge/wrangler.jsonc's comments still told the owner
    `npx wrangler secret put` and `npx wrangler kv namespace create`. It now reads every
    file of the repository."""
    assert unlocked_wrangler_commands() == {}
    logins = [line for line in _read(DEPLOYMENT).splitlines() if "wrangler login" in line]
    assert len(logins) == 3                    # step 1.3.1, the guide's 6, Bootstrap 2
    for line in logins:
        assert "npx --no-install wrangler login" in line
        assert 0 <= line.index("cd edge && npm ci") < line.index("wrangler login"), line
    security = _flat(_read(DOCS_DIR / "security.md"))
    assert "wrangler login" in security and "serving/pgtools.py" in security


def test_the_unlocked_wrangler_scan_reads_every_file_but_the_tests(tmp_path):
    if subprocess.run(["git", "init", "-q", str(tmp_path)], capture_output=True,
                      check=False).returncode != 0:
        pytest.skip("git is not available")
    for name, text in ((".env.production.example", "# (`npx wrangler secret put NAME`)\n"),
                       ("edge/wrangler.jsonc", "// `npx -y wrangler@4 login`\n"),
                       ("docs/ok.md", "`npx --no-install wrangler login`\n"),
                       ("tests/deploy/test_x.py", "# it ran `npx wrangler@4 login`\n"),
                       ("edge/test/node/x.test.ts", "// was `npx wrangler deploy`\n")):
        (tmp_path / name).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / name).write_text(text)
    assert unlocked_wrangler_commands(tmp_path) == {
        ".env.production.example": ["npx wrangler"],
        "edge/wrangler.jsonc": ["npx -y wrangler@4"],
    }


TRIVY_ENTRY = re.compile(r"^(?P<id>(?:CVE-\d{4}-\d{4,}|GHSA(?:-[23456789cfghjmpqrvwx]{4}){3}))"
                         r" exp:(?P<exp>\d{4}-\d{2}-\d{2})$")


TRIVY_HORIZON_DAYS = 31


def trivyignore_problems(text: str, today: date) -> list[str]:
    """Every entry of .trivyignore: one ID with an expiry at most 31 days out, after a
    comment that gives the reason (pure; the policy of operations.md's runbook)."""
    problems, reason = [], False
    for number, line in enumerate(text.splitlines(), 1):
        stripped = line.strip()
        if not stripped:
            reason = False
        elif stripped.startswith("#"):
            reason = len(stripped.lstrip("# ")) >= 10
        else:
            match = TRIVY_ENTRY.match(stripped)
            if not match:
                problems.append(f"line {number}: not '<CVE or GHSA id> exp:YYYY-MM-DD'")
                continue
            if not reason:
                problems.append(f"line {number}: {match['id']} has no reason comment above it")
            if date.fromisoformat(match["exp"]) > today + timedelta(days=TRIVY_HORIZON_DAYS):
                problems.append(f"line {number}: {match['id']} expires more than "
                                f"{TRIVY_HORIZON_DAYS} days out")
    return problems


def test_the_image_scan_has_a_reviewed_expiring_allowlist():
    """trivy-gate-blocks-data-rollback: a newly fixable HIGH/CRITICAL CVE (or a failed
    Trivy DB download) blocked every deploy, the data rollback's deploy included, with
    no override and no runbook."""
    image = _read(WORKFLOWS / "image.yml")
    (gate,) = [line for line in image.splitlines() if "--exit-code 1" in line]
    assert "trivy image" in gate and "--ignorefile .trivyignore" in gate
    assert "--ignorefile /dev/null" in image      # the SARIF report lists everything
    assert trivyignore_problems(_read(REPO_ROOT / ".trivyignore"), date.today()) == []
    # The policy itself.
    today = date(2026, 11, 2)
    good = ("# 2026-11-02 owner: libfoo, not reachable from the API\n"
            "CVE-2026-12345 exp:2026-12-02\n")
    assert trivyignore_problems(good, today) == []
    assert trivyignore_problems("CVE-2026-12345 exp:2026-12-02\n", today)        # no reason
    assert trivyignore_problems("# a reason, reviewed\nCVE-2026-12345\n", today)  # no expiry
    assert trivyignore_problems("# a reason, reviewed\nCVE-2026-12345 exp:2027-06-01\n",
                                today)                                           # too far


def test_a_scan_blocked_deploy_has_a_runbook_and_rollbacks_skip_the_pipeline():
    """trivy-gate-blocks-data-rollback: the runbook, and the data rollback rolls the edge
    back with wrangler rollback (no build, no scan) before the manifest and deploy steps."""
    operations = _read(OPERATIONS)
    runbook = _flat(_section(operations, "### The image scan blocks a deploy", "\n### "))
    for needed in (".trivyignore", "exp:", "PYTHON_DIGEST", "compile.sh",
                   "Render deploy hook", "wrangler rollback"):
        assert needed in runbook, needed
    data = _section(operations, "- **Data: the release switch in reverse**", "- **API host:**")
    assert data.index("wrangler rollback") < data.index("releases/current.json") \
        < data.index("gh workflow run deploy.yml")
    assert "#the-image-scan-blocks-a-deploy" in data
    deployment = _section(_read(DEPLOYMENT), "- **Data:** the release switch in reverse",
                          "- **API host:**")
    assert deployment.index("wrangler rollback") < deployment.index("gh workflow run deploy.yml")


#: ci.yml job -> (gate kind, its allowlist, the audit's own arguments after `--`).
AUDIT_GATES = {
    "supply-chain": ("pip", ".pip-audit-ignore",
                     "--strict --require-hashes --disable-pip -r requirements/api.lock.txt"),
    "frontend": ("npm", "frontend/.npm-audit-ignore", "--omit=dev"),
    "edge": ("npm", "edge/.npm-audit-ignore", "--omit=dev"),
}


@pytest.fixture(scope="module")
def gate():
    spec = importlib.util.spec_from_file_location(
        "audit_gate", REPO_ROOT / "deploy" / "ci" / "audit_gate.py")
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


@pytest.mark.parametrize("job_id", sorted(AUDIT_GATES))
def test_every_dependency_audit_has_a_reviewed_expiring_allowlist(job_id):
    """audit-gates-have-no-exception-path: pip-audit and npm audit failed on any advisory,
    fixed or not, with no reviewed exception path like .trivyignore, so one disclosed but
    unfixed advisory in a runtime dependency failed every push run and deploy.yml's
    preflight refused every deploy, hotfixes included. Each audit now runs through
    deploy/ci/audit_gate.py with its own allowlist, under the .trivyignore policy."""
    kind, allowlist, audit_args = AUDIT_GATES[job_id]
    job = _workflow("ci.yml")["jobs"][job_id]
    runs = [step["run"].strip() for step in job["steps"] if "run" in step]
    assert not [run for run in runs if re.match(r"(pip-audit|npm audit)\b", run)], runs
    (command,) = [run for run in runs if "audit_gate.py" in run]
    workdir = job.get("defaults", {}).get("run", {}).get("working-directory")
    prefix = "../" if workdir else ""
    ignore = allowlist[len(workdir) + 1:] if workdir else allowlist
    level = " --audit-level high" if job_id == "frontend" else ""
    assert command == (f"python3 {prefix}deploy/ci/audit_gate.py {kind} --ignore-file "
                       f"{ignore}{level} -- {audit_args}")
    assert (REPO_ROOT / allowlist).is_file()


@pytest.mark.parametrize("allowlist", sorted({gate[1] for gate in AUDIT_GATES.values()}))
def test_the_committed_audit_allowlists_follow_the_policy(gate, allowlist):
    kind = next(k for k, path, _ in AUDIT_GATES.values() if path == allowlist)
    entries, problems = gate.parse_allowlist(_read(REPO_ROOT / allowlist), date.today(), kind)
    assert problems == []
    assert all(entry.active(date.today()) for entry in entries), "remove expired entries"


def test_the_audit_allowlist_policy(gate):
    today = date(2026, 11, 2)
    good = ("# 2026-11-02 owner: libfoo, not reachable from the API\n"
            "GHSA-68fv-2mgg-jv7q exp:2026-12-02\n")
    assert gate.parse_allowlist(good, today, "npm") == (
        [gate.Entry("GHSA-68fv-2mgg-jv7q", date(2026, 12, 2), 2)], [])
    pip = ("# 2026-11-02 owner: reviewed, no fix\nCVE-2026-12345 exp:2026-11-30\n"
           "PYSEC-2026-7 exp:2026-11-30\n")
    assert gate.parse_allowlist(pip, today, "pip")[1] == []
    for bad in ("GHSA-68fv-2mgg-jv7q exp:2026-12-02\n",                           # no reason
                "# a reason, reviewed\nGHSA-68fv-2mgg-jv7q\n",                     # no expiry
                "# a reason, reviewed\nGHSA-68fv-2mgg-jv7q exp:2027-06-01\n",      # too far
                "# a reason, reviewed\nGHSA-68fv-2mgg-jv7q exp:2026-13-01\n",      # no date
                "# a reason, reviewed\nCVE-2026-12345 exp:2026-12-01\n",           # not npm's
                "# reason\nGHSA-68fv-2mgg-jv7q exp:2026-12-01\n"):                 # too short
        assert gate.parse_allowlist(bad, today, "npm")[1], bad
    expired = gate.Entry("GHSA-68fv-2mgg-jv7q", date(2026, 11, 2), 2)
    assert not expired.active(today)  # stops counting on its expiry date, as Trivy's


def _fake_tool(tmp_path: Path, monkeypatch, name: str, stdout: str, status: int) -> Path:
    """An executable ``name`` first on PATH that records its arguments, prints ``stdout``
    and exits with ``status``; returns where it records the arguments."""
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir(exist_ok=True)
    (tmp_path / f"{name}.out").write_text(stdout)
    script = bin_dir / name
    script.write_text(f"#!/bin/sh\nprintf '%s\\n' \"$@\" > '{tmp_path}/{name}.argv'\n"
                      f"cat '{tmp_path}/{name}.out'\nexit {status}\n")
    script.chmod(0o755)
    monkeypatch.setenv("PATH", f"{bin_dir}{os.pathsep}{os.environ['PATH']}")
    return tmp_path / f"{name}.argv"


def _allowlist(tmp_path: Path, text: str) -> Path:
    path = tmp_path / "audit-ignore"
    path.write_text(text)
    return path


def test_pip_audit_gets_the_unexpired_entries_as_ignore_vuln(gate, tmp_path, monkeypatch,
                                                             capsys):
    argv = _fake_tool(tmp_path, monkeypatch, "pip-audit", "", 0)
    allowlist = _allowlist(tmp_path, "# 2026-11-02 owner: no fix, not reachable\n"
                                     "PYSEC-2026-7 exp:2026-11-30\n"
                                     "GHSA-68fv-2mgg-jv7q exp:2026-11-02\n")
    args = ["pip", "--ignore-file", str(allowlist), "--", "--strict", "-r", "api.lock.txt"]
    assert gate.main(args, today=date(2026, 11, 2)) == 0
    assert argv.read_text().split() == ["--strict", "-r", "api.lock.txt",
                                        "--ignore-vuln", "PYSEC-2026-7"]
    out = capsys.readouterr().out
    assert "PYSEC-2026-7 accepted until 2026-11-30" in out
    assert "GHSA-68fv-2mgg-jv7q EXPIRED on 2026-11-02" in out
    _fake_tool(tmp_path, monkeypatch, "pip-audit", "", 1)  # a finding not accepted
    assert gate.main(args, today=date(2026, 11, 2)) == 1


def _npm_report(*advisories: tuple[str, str, str]) -> str:
    """An ``npm audit --json`` report (auditReportVersion 2) with one package per
    (package, GHSA id, severity), plus a dependent that names it only by package."""
    vulnerabilities: dict = {}
    for package, ghsa, severity in advisories:
        entry = vulnerabilities.setdefault(package, {"name": package, "severity": severity,
                                                     "via": [], "effects": ["parent"]})
        entry["via"].append({"source": 1241209, "name": package, "dependency": package,
                             "title": f"{package} advisory", "severity": severity,
                             "url": f"https://github.com/advisories/{ghsa}"})
    if advisories:
        vulnerabilities["parent"] = {"name": "parent", "severity": "high",
                                     "via": [advisories[0][0]], "effects": []}
    return json.dumps({"auditReportVersion": 2, "vulnerabilities": vulnerabilities,
                       "metadata": {"vulnerabilities": {"total": len(advisories)}}})


@pytest.mark.parametrize(("advisories", "allowlist", "level", "status", "expected"), [
    # Not accepted: fails, as npm audit --audit-level would.
    ([("source-map-js", "GHSA-68fv-2mgg-jv7q", "high")], "", "high", 1,
     "[FAIL] GHSA-68fv-2mgg-jv7q high source-map-js"),
    # Accepted until its expiry.
    ([("source-map-js", "GHSA-68fv-2mgg-jv7q", "high")],
     "# 2026-11-02 owner: dev path only\nGHSA-68fv-2mgg-jv7q exp:2026-11-20\n", "high", 0,
     "[ACCEPTED until 2026-11-20] GHSA-68fv-2mgg-jv7q"),
    # Expired: fails again.
    ([("source-map-js", "GHSA-68fv-2mgg-jv7q", "high")],
     "# 2026-10-02 owner: dev path only\nGHSA-68fv-2mgg-jv7q exp:2026-11-02\n", "high", 1,
     "[FAIL] GHSA-68fv-2mgg-jv7q"),
    # Below the frontend's level: not gated; the edge gates every severity.
    ([("brace-expansion", "GHSA-q2hr-2g5m-vwhr", "moderate")], "", "high", 0,
     "1 advisory(ies) below --audit-level high"),
    ([("brace-expansion", "GHSA-q2hr-2g5m-vwhr", "moderate")], "", "info", 1,
     "[FAIL] GHSA-q2hr-2g5m-vwhr moderate"),
    # One package, two advisories: accepting one does not accept the other.
    ([("brace-expansion", "GHSA-qhr7-859c-m2p7", "high"),
      ("brace-expansion", "GHSA-6j4f-fj2g-mc7p", "high")],
     "# 2026-11-02 owner: reviewed\nGHSA-qhr7-859c-m2p7 exp:2026-11-20\n", "high", 1,
     "[FAIL] GHSA-6j4f-fj2g-mc7p"),
    ([], "", "info", 0, "npm audit gate: passed (0 advisory(ies) in the report)"),
])
def test_the_npm_gate(gate, tmp_path, monkeypatch, capsys, advisories, allowlist, level,
                      status, expected):
    argv = _fake_tool(tmp_path, monkeypatch, "npm", _npm_report(*advisories),
                      1 if advisories else 0)
    path = _allowlist(tmp_path, allowlist)
    args = ["npm", "--ignore-file", str(path), "--audit-level", level, "--", "--omit=dev"]
    assert gate.main(args, today=date(2026, 11, 2)) == status
    assert expected in capsys.readouterr().out
    assert argv.read_text().split() == ["audit", "--json", "--omit=dev"]


@pytest.mark.parametrize("stdout", [
    json.dumps({"error": {"code": "ENOTFOUND", "summary": "request to registry failed"}}),
    "npm ERR! something else",
    json.dumps({"auditReportVersion": 1, "advisories": {}}),
])
def test_the_npm_gate_fails_when_the_audit_does(gate, tmp_path, monkeypatch, stdout):
    _fake_tool(tmp_path, monkeypatch, "npm", stdout, 1)
    path = _allowlist(tmp_path, "")
    assert gate.main(["npm", "--ignore-file", str(path), "--", "--omit=dev"]) == 1


def test_a_broken_or_missing_allowlist_stops_the_gate(gate, tmp_path, monkeypatch, capsys):
    argv = _fake_tool(tmp_path, monkeypatch, "pip-audit", "", 0)
    bad = _allowlist(tmp_path, "GHSA-68fv-2mgg-jv7q exp:2027-06-01\n")
    assert gate.main(["pip", "--ignore-file", str(bad), "--", "-r", "x"]) == 2
    assert "no reason comment" in capsys.readouterr().err
    assert gate.main(["pip", "--ignore-file", str(tmp_path / "missing"), "--", "-r", "x"]) == 2
    assert not argv.exists()  # the audit never ran


def test_a_blocking_dependency_audit_has_a_runbook():
    """audit-gates-have-no-exception-path: operations.md's 'scan blocks a deploy' runbook
    covered Trivy only."""
    operations = _read(OPERATIONS)
    runbook = _flat(_section(operations, "### A dependency audit blocks a deploy", "\n### "))
    for needle in (".pip-audit-ignore", "frontend/.npm-audit-ignore", "edge/.npm-audit-ignore",
                   "deploy/ci/audit_gate.py", "exp:", "at most 31 days out",
                   "requirements/compile.sh --upgrade-package", "deploy-gate",
                   "#the-image-scan-blocks-a-deploy"):
        assert needle in runbook, needle
    assert "[A dependency audit blocks a deploy](#a-dependency-audit-blocks-a-deploy)" in \
        _section(operations, "### Deploy", "### Rollback")
    r10 = _flat(_section(_read(SECURITY), "**R10.", "**R11."))
    assert ".pip-audit-ignore" in r10 and "audit_gate.py" in r10
    assert "a deploy blocked by the image scan or a dependency audit" in _read(DEPLOYMENT)


def _pip_installs(path: Path) -> list[str]:
    """Every `pip install ... -r <lock>` command of a workflow or action, continuations joined."""
    text = _read(path).replace("\\\n", " ")
    return [re.sub(r"\s+", " ", line.strip()) for line in text.splitlines()
            if "pip install" in line and " -r " in line]


def test_every_hash_locked_install_takes_binary_wheels_only():
    """security.md C19 says Python installs are binary wheels only; only the Dockerfile
    passed --only-binary, so a future sdist-only pin would have been built (its code run)
    in CI and in the deploy job."""
    files = [*WORKFLOWS.glob("*.yml"), *(WORKFLOWS.parent / "actions").glob("*/action.yml")]
    installs = [cmd for path in sorted(files) for cmd in _pip_installs(path)]
    assert len(installs) >= 3  # the shared environment, the CI tools, the deploy job's API lock
    for command in installs:
        assert "--require-hashes" in command and "--only-binary=:all:" in command, command
    assert "--only-binary=:all:" in _read(REPO_ROOT / "Dockerfile")
    c19 = _flat(_section(_read(DOCS_DIR / "security.md"), "**C19. Supply chain.**", "**C20."))
    assert "--only-binary=:all:" in c19
