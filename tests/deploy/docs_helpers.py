"""Paths and small text helpers shared by the tests that hold the docs to the code."""

from __future__ import annotations

import re
from pathlib import Path

import yaml

from .conftest import REPO_ROOT

DOCS_DIR = REPO_ROOT / "docs"
ADR = DOCS_DIR / "adr"
DOCS = sorted([REPO_ROOT / "README.md", *DOCS_DIR.glob("*.md"), *ADR.glob("*.md")])
API_DOC = DOCS_DIR / "api.md"
DEPLOYMENT = DOCS_DIR / "deployment.md"
FRONTEND = DOCS_DIR / "frontend.md"
OPERATIONS = DOCS_DIR / "operations.md"
SECURITY = DOCS_DIR / "security.md"
ADR_011 = ADR / "ADR-011-hosting.md"
ADR_012 = ADR / "ADR-012-load-and-quota-protection.md"
ADR_013 = ADR / "ADR-013-data-releases-and-serving-db.md"
ADR_014 = ADR / "ADR-014-observability.md"
ADR_015 = ADR / "ADR-015-edge-cache-snapshot-and-governor.md"
EVIDENCE = DOCS_DIR / "evidence" / "phase5"
ENV_PRODUCTION = REPO_ROOT / ".env.production.example"
WORKFLOWS = REPO_ROOT / ".github" / "workflows"
SCRIPTS = REPO_ROOT / "scripts"
ROLES_SQL = REPO_ROOT / "scripts" / "ops" / "roles.sql"
SMOKE = REPO_ROOT / "scripts" / "ops" / "deploy_smoke.py"
CONFIG = REPO_ROOT / "src" / "atus_pipeline" / "config.py"
RUNNER = REPO_ROOT / "src" / "atus_pipeline" / "api" / "analysis_runner.py"
CHECKS = REPO_ROOT / "src" / "atus_pipeline" / "serving" / "checks.py"
RESTORE = REPO_ROOT / "src" / "atus_pipeline" / "serving" / "restore.py"
SERVING_CLI = REPO_ROOT / "src" / "atus_pipeline" / "serving_cli.py"
PHASE4_FIXTURE = "tests/unit/analytics/phase4_queries.json"
EDGE = REPO_ROOT / "edge"
EDGE_SRC = REPO_ROOT / "edge" / "src"
WRANGLER = EDGE / "wrangler.jsonc"
FRONTEND_DIR = REPO_ROOT / "frontend"
#: Files whose regression notes quote the old wrangler commands on purpose.
WRANGLER_SCAN_SKIP = ("tests/", "edge/test/")


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def _flat(text: str) -> str:
    """One line, single spaces, no backticks: wording checks ignore wrapping and code spans."""
    return re.sub(r"\s+", " ", text.replace("`", ""))


def _section(text: str, start: str, end: str | None = None) -> str:
    begin = text.index(start)
    return text[begin:text.index(end, begin + len(start))] if end else text[begin:]


def _between(text: str, start: str, *ends: str) -> str:
    """From `start` to the first of `ends` that follows it (or to the end)."""
    begin = text.index(start)
    stops = [i for i in (text.find(end, begin + len(start)) for end in ends) if i >= 0]
    return text[begin:min(stops)] if stops else text[begin:]


def _step(section: str, number: int) -> str:
    """Numbered step ``number`` of a runbook section (up to the next top-level step)."""
    begin = section.index(f"\n{number}. ")
    following = re.search(rf"\n{number + 1}\. ", section[begin:])
    return section[begin:begin + following.start()] if following else section[begin:]


def _row(text: str, first_cell: str) -> str:
    rows = [line for line in text.splitlines() if line.startswith(f"| {first_cell} |")]
    assert len(rows) == 1, (first_cell, rows)
    return rows[0]


def _name(path: Path) -> str:
    return str(path.relative_to(REPO_ROOT))


def _workflow(name: str) -> dict:
    return yaml.safe_load(_read(WORKFLOWS / name))


def _steps(job: dict) -> list[dict]:
    return job.get("steps") or []


def _deploy_steps() -> list[dict]:
    return _workflow("deploy.yml")["jobs"]["deploy"]["steps"]
