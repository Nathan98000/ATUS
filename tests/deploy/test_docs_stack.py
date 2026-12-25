"""The docs of the local stack, the image gate and the drills match the scripts and compose files.

Each test's docstring starts with the review finding it keeps fixed. Where a statement
has a source of truth (code, a workflow, a script, a recorded measurement), the test reads
that too, so a change there fails here until the docs follow. Read-only; needs neither
Docker nor the network.
"""

from __future__ import annotations

import ast
import re

from .conftest import REPO_ROOT
from .docs_helpers import DEPLOYMENT, DOCS, OPERATIONS, SCRIPTS, _flat, _name, _read, _section


def test_every_copy_of_the_stack_template_says_to_fill_in_its_secrets():
    """runbook-cp-template-not-runnable: the template's secrets are empty and compose
    interpolates them all, even for `up db`."""
    template = _read(REPO_ROOT / "deploy" / "stack" / "stack.env.example")
    assert re.search(r"^ATUS_STACK_OPS_TOKEN=$", template, re.MULTILINE)
    copies = [(path, line) for path in DOCS for line in _read(path).splitlines()
              if "cp deploy/stack/stack.env.example" in line]
    assert len(copies) >= 2
    for path, line in copies:
        assert "fill in" in line, f"{_name(path)}: {line}"


def test_the_image_description_names_every_check_image_check():
    """image-description-stale-after-5844ab7: the stdlib precompile and the bytecode and
    startup_imports checks."""
    gate = _read(REPO_ROOT / "deploy" / "ci" / "check_image.py")
    checks = re.findall(r"^  (\w+)\s{2,}", _section(gate, "Checks:\n", "\n\nThe database"),
                        re.MULTILINE)
    assert {"bytecode", "startup_imports", "health_no_db", "detector"} <= set(checks)
    assert "compileall" in _read(REPO_ROOT / "Dockerfile")
    image = _section(_read(DEPLOYMENT), "### 3. The image", "### 4. Accounts")
    listed = _section(image, "- **`check_image.py`**", "- **Strict.**")
    for check in checks:
        assert f"`{check}`" in listed, check
    contents = _flat(_section(image, "- **What is in it.**", "- **What is not in it:**"))
    assert "compileall" in contents and "standard library" in contents


def test_the_image_gate_checks_the_image_the_guide_builds():
    """image-gate-tag-mismatch: the build tagged `atus-api` (:latest), the gate checked
    `atus-api:local`."""
    image = _section(_read(DEPLOYMENT), "### 3. The image", "### 4. Accounts")
    built = re.search(r"docker buildx build [^`]*?-t (\S+) \.`", image).group(1)
    gated = re.search(r"python deploy/ci/check_image\.py (\S+)", image).group(1)
    assert built == gated and ":" in built, (built, gated)


def _compose_project(line: str) -> str:
    match = re.search(r"\s-p (\S+)", line)
    return match.group(1) if match else "atus-stack"


def test_the_dump_smoke_never_shares_the_drills_port_and_is_torn_down():
    """drill-step5-port-conflict: the stack's db publishes the drill db's port, its roles
    service resets atus_api's password, and `down -v` needs the profile."""
    compose = _read(REPO_ROOT / "docker-compose.prod.yml")
    assert "name: atus-stack" in compose
    assert '"127.0.0.1:${ATUS_STACK_DB_PORT-5470}:5432"' in compose
    assert "ATUS_API_ROLE_PASSWORD: ${ATUS_STACK_API_DB_PASSWORD" in compose
    drill = _section(_read(OPERATIONS), "### Restore drill", "### Incident first steps")
    teardown = drill.index("-p atus-drill --env-file .env.stack -f docker-compose.prod.yml down -v")
    dump_up = [match.start() for match in re.finditer(r"--profile dump up", drill)]
    assert dump_up and min(dump_up) > teardown
    # The password reset happens only where the stack shares the drill's database,
    # that is in the drill's own project; a project of its own has a db of its own.
    (reset,) = [sentence for sentence in re.split(r"(?<=\.) ", _flat(drill))
                if "ATUS_STACK_API_DB_PASSWORD" in sentence]
    assert "-p atus-drill" in reset and "drill.env" in reset, reset
    step_2 = _section(_read(DEPLOYMENT), "### 2. Restore drill", "### 3. The image")
    for section in (drill, step_2):
        lines = [line for line in section.splitlines() if "docker compose" in line]
        ups = [line for line in lines if "--profile dump" in line and " up " in line]
        downs = [line for line in lines if "down -v" in line]
        assert ups
        for up in ups:
            project = _compose_project(up)
            assert any(_compose_project(down) == project and "--profile dump" in down
                       and "--profile smoke" in down for down in downs), up


#: What failed or errored when `scripts/smoke_stack.sh --integration-via-pgbouncer` ran
#: all of tests/integration through PgBouncer at cd9ad7e (20 failed, 79 errors): a whole
#: module, a class, or one test (module, class, function).
FAILED_THROUGH_PGBOUNCER = [
    ("test_serving_restore.py", None, None),
    ("test_reload_switch.py", None, None),
    ("api/test_protection_db.py", "TestStaleConnections", None),
    ("test_equivalence_harness.py", None,
     "test_a_changed_serving_database_is_caught_with_json_paths"),
    *(("test_serving_contract.py", None, name) for name in (
        "test_the_role_cannot_read_outside_the_contract",
        "test_the_engine_reads_only_contract_columns",
        "test_every_endpoint_works_within_the_contract",
        "test_benchmarks_record_their_results_within_the_contract")),
    *(("test_serving_build.py", None, name) for name in (
        "test_the_content_hash_changes_with_the_data",
        "test_an_unconvertible_replicate_weight_stops_the_build",
        "test_a_failed_build_into_an_empty_database_leaves_it_empty",
        "test_an_omitted_row_that_an_estimate_would_read_stops_the_build",
        "test_the_build_requires_recorded_validation_by_default",
        "test_only_results_recorded_since_the_data_went_live_validate_it",
        "test_a_select_only_role_can_build_from_the_source",
        "test_the_commands_build_verify_and_compare")),
]


def _marked(node: ast.AST) -> bool:
    return any("pytest.mark.direct_connection" in ast.unparse(d)
               for d in getattr(node, "decorator_list", []))


def _direct_connection(module: str, cls: str | None, function: str | None) -> bool:
    tree = ast.parse(_read(REPO_ROOT / "tests" / "integration" / module))
    for node in tree.body:
        if isinstance(node, ast.Assign) and any(
                isinstance(t, ast.Name) and t.id == "pytestmark" for t in node.targets):
            if "pytest.mark.direct_connection" in ast.unparse(node.value):
                return True
    if function is None and cls is None:
        return False
    (owner,) = [n for n in tree.body if isinstance(n, ast.ClassDef) and n.name == cls] \
        if cls else [tree]
    if cls and _marked(owner):
        return True
    if function is None:
        return False
    (test,) = [n for n in owner.body if isinstance(n, ast.FunctionDef) and n.name == function]
    return _marked(test)


def test_the_pooler_rehearsal_leaves_out_what_no_transaction_pooler_supports():
    """pgbouncer-rehearsal-now-fails, pgbouncer-rehearsal-green: the brief §10 rehearsal
    ran all of tests/integration through PgBouncer and failed on the tests that create
    roles or template databases, set startup options, terminate backends or hold
    session-level locks. They are marked ``direct_connection`` and the rehearsal deselects
    them; its exit status is pytest's (pipefail through the redaction), and the docs
    record that it was 0."""
    pyproject = _read(REPO_ROOT / "pyproject.toml")
    assert '"direct_connection: ' in pyproject            # a registered marker
    unmarked = [entry for entry in FAILED_THROUGH_PGBOUNCER if not _direct_connection(*entry)]
    assert unmarked == []
    smoke = _read(SCRIPTS / "smoke_stack.sh")
    assert "set -euo pipefail" in smoke
    assert re.search(r'-m pytest tests/integration -m "not direct_connection" -q '
                     r'-p no:cacheprovider \\\n\s+2>&1 \| redact\nfi', smoke)

    pooler = _flat(_section(_read(DEPLOYMENT), "- **Through a transaction pooler**",
                            "- **The image gate"))
    assert "direct_connection" in pooler and "deselect" in pooler
    assert re.search(r"Measured on 2026-\d\d-\d\d .*\*\*exited 0, \d+ passed, \d+ deselected\*\*",
                     pooler)


def test_the_equivalence_harness_is_documented_against_the_local_drill_only():
    """equivalence-harness-readme-targets-neon: the README (and replay.py's docstring) gave
    the Neon project's secrets file as the serving target of the 544-spec replay, a
    high-volume probe of a free provider (brief §5). Both now name the local drill, the
    harness refuses a database that is not on this machine (tests/unit/
    test_equivalence_harness.py), and the README says so."""
    readme = _read(SCRIPTS / "equivalence" / "README.md")
    replay = _read(SCRIPTS / "equivalence" / "replay.py")
    docstring = ast.get_docstring(ast.parse(replay))
    for text in (readme, docstring):
        targets = re.findall(r"--serving-secrets-file\s+(\S+)", text)
        assert targets and all("neon" not in t for t in targets), targets
        assert "~/.config/atus/drill.env" in targets
        assert "replay_deployed.py" in text and "--allow-remote-database" in text
    assert '"--allow-remote-database"' in replay and "def is_local_database" in replay
    flat = _flat(readme)
    assert "Never point it at a provider's database (Neon)" in flat
    assert "refuses a database that is not on this machine" in flat
