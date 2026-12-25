"""docs/frontend.md matches the SPA's code and the Playwright configuration.

Each test's docstring starts with the review finding it keeps fixed. Where a statement
has a source of truth (code, a workflow, a script, a recorded measurement), the test reads
that too, so a change there fails here until the docs follow. Read-only; needs neither
Docker nor the network.
"""

from __future__ import annotations

import os
import re
import subprocess
from collections import Counter
from pathlib import Path

import pytest

from .conftest import REPO_ROOT
from .docs_helpers import (
    DEPLOYMENT,
    DOCS,
    FRONTEND,
    FRONTEND_DIR,
    _flat,
    _name,
    _read,
    _row,
    _section,
)


def _sentences(path: Path):
    """(paragraph start line, sentence) pairs, prose only: fenced code is skipped."""
    fenced = False
    paragraph: list[str] = []
    start = 0
    lines = _read(path).splitlines()
    for number, line in enumerate([*lines, ""], 1):
        if re.match(r"^\s*(```|~~~)", line):
            fenced = not fenced
            continue
        if fenced:
            continue
        if line.strip() == "" or line.lstrip().startswith(("- ", "* ", "| ")) or \
                re.match(r"^\s*\d+\. ", line):
            for sentence in re.split(r"(?<=[.;:])\s+", _flat(" ".join(paragraph))):
                if sentence:
                    yield start, sentence
            paragraph, start = [], number
        paragraph.append(line)


def test_only_pending_metadata_starts_the_3_s_waking_notice():
    """waking-notice-3s-analysis-claim: no doc says an analysis shows the notice after 3 s."""
    status = _read(REPO_ROOT / "frontend" / "src" / "api" / "serviceStatus.ts")
    assert "export const SLOW_METADATA_MS = 3_000" in status
    assert re.search(r"kind === 'metadata'\s*\?\s*schedule\(SLOW_METADATA_MS", status)
    wrong = []
    for path in DOCS:
        for number, sentence in _sentences(path):
            if re.search(r"\bwak", sentence, re.I) and "after 3 s" in sentence \
                    and not re.search(r"metadata|/meta\b", sentence):
                wrong.append(f"{_name(path)}:{number}: {sentence}")
    assert wrong == []


def test_only_a_non_json_429_is_named_the_daily_request_allowance():
    """nonjson-error-mapping-overclaim: client.ts maps a non-JSON 429 to edge_daily_limit,
    a non-JSON 5xx to upstream_unavailable (a cold start) and any other 4xx to
    malformed_response; nothing recognises a 1027 page by its body."""
    client = _read(REPO_ROOT / "frontend" / "src" / "api" / "client.ts")
    body = _section(client, "function nonJsonError(", "\n}\n")
    assert re.search(r"if \(status === 429\) \{\s*return new ApiError\(\s*429,\s*"
                     r"'edge_daily_limit'", body)
    assert re.search(r"if \(status >= 500\) \{\s*return new ApiError\(\s*status,\s*"
                     r"'upstream_unavailable'", body)
    assert "'malformed_response'" in body and "1027" not in client
    wrong = []
    for path in DOCS:
        for number, sentence in _sentences(path):
            if re.search(r"429/4xx/5xx|429 or (?:error |a )?1027|both handled in code|"
                         r"Both are handled in code", sentence):
                wrong.append(f"{_name(path)}:{number}: {sentence}")
    assert wrong == []
    text = _read(DEPLOYMENT)
    assert "only a non-JSON 429" in _row(text, "Worker requests (account-wide)")
    exhausted = _row(text, "Worker 100k/day exhausted")
    assert "non-JSON 429" in exhausted and "upstream_unavailable" in exhausted


def test_frontend_md_states_the_configured_playwright_runs():
    """frontend-md-e2e-counts-stale: the comment said 65 runs (37 desktop, 2 mobile)."""
    block = _section(_read(FRONTEND), "npm run test:e2e", "npx playwright install")
    match = re.search(r"# (\d+) Playwright runs: (\d+) tests in Chromium desktop, (\d+) mobile,"
                      r"\s*#\s*and the (\d+) @core journeys again in Firefox and in WebKit", block)
    assert match, block
    total, desktop, mobile, core = map(int, match.groups())
    assert total == desktop + mobile + 2 * core
    playwright = FRONTEND_DIR / "node_modules" / ".bin" / "playwright"
    if not playwright.exists():
        pytest.skip("needs frontend/node_modules (npm ci in frontend/)")
    env = {key: value for key, value in os.environ.items()
           if key not in ("E2E_BASE_URL", "E2E_BROWSER_SERVER")}
    result = subprocess.run([str(playwright), "test", "--list"], cwd=FRONTEND_DIR, env=env,
                            capture_output=True, text=True, timeout=180, check=False)
    assert result.returncode == 0, result.stderr[-2000:]
    listed = Counter(re.findall(r"^\s*\[(\w+)\] ›", result.stdout, re.MULTILINE))
    assert listed == {"desktop": desktop, "mobile": mobile, "firefox": core, "webkit": core}
