#!/usr/bin/env python3
"""Deterministic Sportray validation with durable evidence; no desktop mutations."""
from __future__ import annotations

import argparse
import ast
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass, field
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time

ROOT = Path(__file__).resolve().parent.parent
PROFILES = ("portable", "qt", "omarchy")
CASES = ("light", "dark", "narrow", "scaled", "narrow-large")
PRIVATE_NAMES = {"AGENTS.md", "CLAUDE.md", "roadmap.md", "competition.md",
    "NEXT_SESSION_PROMPT.md", "POPUP_UX_DIRECTION.md", "PUBLIC_CONSUMPTION_REVIEW.md",
    "LEVEL_THE_FIELD_SPRINT.md"}
PRIVATE_DIRS = {".git", ".agents", ".codex", ".aws", ".hive", ".claude", ".gstack",
    ".wrangler", "node_modules", "__pycache__"}
ROOT_FILES = {"README.md", "CHANGELOG.md", "LICENSE", "manifest.json", "Panel.qml",
    "BarWidget.qml", "preview.png", ".gitignore"}
PUBLIC_SUFFIXES = {"components": {".qml"}, "services": {".qml", ""},
    "model": {".js"}, "providers": {".js"}, "fixtures": {".json"},
    "scripts": {".py", ".sh"}, "tests": {".py", ".sh", ".js", ".qml", ".fixture"},
    "tools": {".py", ".sh", ".qml", ".js", ".json", ".fixture"},
    "screenshots": {".png"}}
MAX_LOG_BYTES = 32 * 1024 * 1024


@dataclass(frozen=True)
class Step:
    name: str
    argv: tuple[str, ...]
    profile: str = "portable"
    kind: str = "exit"
    timeout: float = 60
    minimum: int = 1
    markers: tuple[str, ...] = ()
    native_markers: tuple[str, ...] = ()
    env: dict[str, str] = field(default_factory=dict)


def public_path(name: str) -> bool:
    path = Path(name)
    parts = path.parts
    if not parts or path.is_absolute() or ".." in parts:
        return False
    if any(part in PRIVATE_DIRS or part in PRIVATE_NAMES or part.startswith(".env")
           or Path(part).stem.lower() in {"secrets", "credentials", "tokens"} for part in parts):
        return False
    if len(parts) == 1:
        return name in ROOT_FILES
    if any(part.startswith(".") for part in parts) and parts[0] != ".github":
        return False
    if parts[0] == ".github":
        return len(parts) == 3 and parts[1] == "workflows" and path.suffix in {".yml", ".yaml"}
    return parts[0] in PUBLIC_SUFFIXES and path.suffix in PUBLIC_SUFFIXES[parts[0]] \
        and (path.suffix != "" or path.name == "qmldir")


def git_output(root: Path, *args: str) -> str | None:
    try:
        result = subprocess.run(["git", "-C", str(root), *args], stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL, timeout=5, check=False)
        return result.stdout.decode(errors="replace") if result.returncode == 0 else None
    except (OSError, subprocess.TimeoutExpired):
        return None


def source_snapshot(root: Path) -> dict:
    top = git_output(root, "rev-parse", "--show-toplevel")
    in_git = bool(top and Path(top.strip()).resolve() == root.resolve())
    listing = git_output(root, "ls-files", "--cached", "--others", "--exclude-standard", "-z") if in_git else None
    names = sorted(set(listing.split("\0")) if listing is not None else
                   (str(path.relative_to(root)) for path in root.rglob("*") if path.is_file()))
    hashes = {}
    for name in names:
        if not public_path(name):
            continue
        path = root / name
        if path.is_symlink() or not path.resolve().is_relative_to(root.resolve()):
            raise ValueError("Public source may not be a symlink: " + name)
        if not path.is_file():
            continue
        digest = hashlib.sha256()
        with path.open("rb") as stream:
            for chunk in iter(lambda: stream.read(65536), b""):
                digest.update(chunk)
        hashes[name] = digest.hexdigest()
    if not hashes:
        raise ValueError("No public source files found")
    tree_hash = hashlib.sha256("".join(name + "\0" + value + "\n" for name, value in hashes.items()).encode()).hexdigest()
    dirty = []
    if in_git:
        entries = (git_output(root, "status", "--porcelain=v1", "--untracked-files=all", "-z") or "").split("\0")
        index = 0
        while index < len(entries):
            entry = entries[index]
            index += 1
            if len(entry) < 4:
                continue
            status, name = entry[:2], entry[3:]
            if public_path(name):
                dirty.append({"status": status, "path": name})
            if "R" in status or "C" in status:
                index += 1
    return {"git_available": in_git, "commit": ((git_output(root, "rev-parse", "HEAD") or "").strip() or None) if in_git else None,
        "git_tree": ((git_output(root, "rev-parse", "HEAD^{tree}") or "").strip() or None) if in_git else None,
        "dirty_public_paths": dirty, "sha256": tree_hash, "files": hashes}


def atomic_json(path: Path, data: dict) -> None:
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(json.dumps(data, indent=2, sort_keys=True) + "\n")
    temporary.replace(path)


def terminate_group(process: subprocess.Popen, grace: float = .5) -> None:
    """Only this runner's new-session child group; never global process names."""
    try:
        os.killpg(process.pid, signal.SIGTERM)
    except ProcessLookupError:
        return
    deadline = time.monotonic() + grace
    while time.monotonic() < deadline:
        try:
            os.killpg(process.pid, 0)
        except ProcessLookupError:
            return
        time.sleep(.02)
    try:
        os.killpg(process.pid, signal.SIGKILL)
    except ProcessLookupError:
        pass


def parse_evidence(step: Step, text: str, native: Path) -> dict:
    if re.search(r"(?:^|\n)(?:FAIL!?\s|FAILED\b|ERROR:|SKIP\s)", text) \
            or re.search(r"\bskipped\s*=\s*[1-9]", text, re.I):
        raise ValueError("Failure or skipped-test marker in output")
    for marker in step.markers:
        if marker not in text:
            raise ValueError("Missing completion marker: " + marker)
    counts = {}
    if step.kind == "unittest":
        matches = re.findall(r"Ran (\d+) tests? in ", text)
        if not matches or int(matches[-1]) < max(1, step.minimum) or not re.search(r"^OK\s*$", text, re.M):
            raise ValueError("Missing successful nonzero unittest total")
        counts["tests"] = int(matches[-1])
    elif step.kind == "qt":
        totals = re.findall(r"Totals:\s*(\d+) passed,\s*(\d+) failed,\s*(\d+) skipped,\s*(\d+) blacklisted", text)
        if not totals or any(int(passed) < max(1, step.minimum) or int(failed) or int(skipped) or int(blacklisted)
                             for passed, failed, skipped, blacklisted in totals):
            raise ValueError("Missing nonzero clean Qt totals")
        counts["tests"] = sum(int(row[0]) for row in totals)
    elif step.kind == "js":
        counts["pass_lines"] = len(re.findall(r"^ok(?: - | \d+ - )", text, re.M))
        reports = [int(value) for value in re.findall(r"(\d+) checks passed", text)]
        counts["reported_checks"] = sum(reports)
        if counts["pass_lines"] < max(1, step.minimum) or any(value <= 0 for value in reports):
            raise ValueError("Missing nonzero JavaScript test results")
    elif step.kind == "syntax":
        match = re.search(r"SYNTAX_PASS (\d+)", text)
        if not match or int(match[1]) < max(1, step.minimum):
            raise ValueError("No source syntax checks executed")
        counts["files"] = int(match[1])
    if step.native_markers:
        logs = sorted(native.rglob("*.log"))
        combined = []
        remaining = MAX_LOG_BYTES
        for path in logs:
            size = path.stat().st_size
            if size > remaining:
                raise ValueError("Native evidence exceeds log bound")
            remaining -= size
            combined.append(path.read_text(errors="replace"))
        evidence = "\n".join(combined)
        for marker in step.native_markers:
            if marker not in evidence:
                raise ValueError("Missing durable native completion marker: " + marker)
        counts["native_cases"] = len(step.native_markers)
    return counts


class ValidationRunner:
    def __init__(self, root: Path, artifacts: Path, profile: str = "portable", jobs: int = 1):
        self.root, self.artifacts = root.resolve(), artifacts.resolve()
        if self.artifacts.is_relative_to(self.root):
            raise ValueError("Artifacts must be outside the source checkout")
        if self.artifacts.exists() and any(self.artifacts.iterdir()):
            raise ValueError("Artifact directory must be new or empty")
        self.artifacts.mkdir(parents=True, mode=0o700, exist_ok=True)
        self.profile, self.jobs = profile, jobs
        self.stop = threading.Event()
        self.received_signal = None
        self.signal_handlers = {}
        self.summary = {"schema_version": 1, "profile": profile, "status": "preparing",
            "started_at": time.time(), "artifacts": str(self.artifacts), "jobs": jobs,
            "versions": {"python": sys.version, "platform": platform.platform()}, "steps": []}
        self.save()

    def save(self):
        atomic_json(self.artifacts / "summary.json", self.summary)

    def install_signal_handlers(self):
        if self.signal_handlers or threading.current_thread() is not threading.main_thread():
            return
        def interrupted(number, _frame):
            self.received_signal = number
            self.stop.set()
        for number in (signal.SIGINT, signal.SIGTERM):
            self.signal_handlers[number] = signal.signal(number, interrupted)

    def restore_signal_handlers(self):
        for number, handler in self.signal_handlers.items():
            signal.signal(number, handler)
        self.signal_handlers = {}

    def version(self, name: str, argv: list[str]):
        local_handlers = not self.signal_handlers
        self.install_signal_handlers()
        directory = self.artifacts / "versions"
        directory.mkdir(exist_ok=True)
        log_path = directory / (name + ".log")
        reason, code = None, None
        try:
            with log_path.open("wb") as output:
                try:
                    if self.stop.is_set():
                        reason = "interrupted"
                    else:
                        process = subprocess.Popen(argv, cwd=self.root, stdout=output, stderr=subprocess.STDOUT,
                            start_new_session=True, env=dict(os.environ, QT_QPA_PLATFORM="offscreen"))
                        started = time.monotonic()
                        while process.poll() is None:
                            if self.stop.is_set():
                                reason = "interrupted"
                            elif time.monotonic() - started >= 5:
                                reason = "timeout"
                            elif output.tell() > MAX_LOG_BYTES:
                                reason = "log_limit"
                            if reason:
                                terminate_group(process)
                                break
                            time.sleep(.02)
                        code = process.wait(timeout=2)
                        terminate_group(process, grace=.1)
                except (OSError, subprocess.TimeoutExpired) as error:
                    output.write(str(error).encode())
                    reason = "error"
            if log_path.stat().st_size > MAX_LOG_BYTES:
                reason = "log_limit"
            with log_path.open("rb") as stream:
                output_text = stream.read(8192).decode(errors="replace")
            self.summary["versions"][name] = {"argv": argv, "exit_code": code,
                "status": reason or ("passed" if code == 0 else "failed"), "output": output_text}
            if reason == "interrupted":
                self.summary.update(status="interrupted", signal=self.received_signal, finished_at=time.time())
            self.save()
            if reason == "interrupted":
                raise InterruptedError("Version probe interrupted")
            if reason in {"timeout", "log_limit", "error"}:
                raise ValueError("Version probe failed: " + name + " (" + reason + ")")
        finally:
            if local_handlers:
                self.restore_signal_handlers()

    def execute(self, step: Step) -> dict:
        directory = self.artifacts / "steps" / step.name
        native = directory / "native"
        native.mkdir(parents=True, mode=0o700)
        result = {"name": step.name, "profile": step.profile, "argv": list(step.argv),
            "started_at": time.time(), "status": "running", "log": str(directory / "output.log"), "counts": {}}
        atomic_json(directory / "step.json", result)
        started = time.monotonic()
        environment = {key: value for key, value in os.environ.items() if not key.startswith("SPORTRAY_")}
        for key in ("DISPLAY", "WAYLAND_DISPLAY", "HYPRLAND_INSTANCE_SIGNATURE", "DBUS_SESSION_BUS_ADDRESS", "QS_CONFIG_NAME", "QS_MANIFEST"):
            environment.pop(key, None)
        environment.update({"PYTHONUNBUFFERED": "1", "PYTHONDONTWRITEBYTECODE": "1",
            "QT_QPA_PLATFORM": "offscreen", "QT_QUICK_BACKEND": "software", "QT_QPA_PLATFORMTHEME": "",
            "SPORTRAY_TEST_ARTIFACT_DIR": str(native), **step.env})
        reason = None
        with (directory / "output.log").open("wb") as output:
            try:
                if self.stop.is_set():
                    reason = "interrupted"
                    result["started_process"] = False
                else:
                    process = subprocess.Popen(step.argv, cwd=self.root, env=environment, stdout=output,
                        stderr=subprocess.STDOUT, start_new_session=True)
                    result["started_process"] = True
                    while process.poll() is None:
                        if self.stop.is_set():
                            reason = "interrupted"
                        elif time.monotonic() - started >= step.timeout:
                            reason = "timeout"
                        elif output.tell() > MAX_LOG_BYTES:
                            reason = "log_limit"
                        if reason:
                            terminate_group(process)
                            break
                        time.sleep(.05)
                    result["exit_code"] = process.wait(timeout=2)
                    # A child which exits must not strand descendants from its group.
                    terminate_group(process, grace=.1)
            except (OSError, subprocess.TimeoutExpired) as error:
                result["error"] = str(error)
                reason = "error"
        result["duration_seconds"] = round(time.monotonic() - started, 3)
        if (directory / "output.log").stat().st_size > MAX_LOG_BYTES:
            reason = "log_limit"
        result["status"] = reason or ("passed" if result.get("exit_code") == 0 else "failed")
        if result["status"] == "passed":
            try:
                result["counts"] = parse_evidence(step, (directory / "output.log").read_text(errors="replace"), native)
            except (ValueError, OSError) as error:
                result["status"], result["error"] = "failed", str(error)
        atomic_json(directory / "step.json", result)
        print(result["status"].upper() + " " + step.name + " (" + str(result["duration_seconds"]) + "s)", flush=True)
        return result

    def run(self, steps: list[Step]) -> int:
        self.install_signal_handlers()
        try:
            if not steps:
                raise ValueError("No validation steps selected")
            if len({step.name for step in steps}) != len(steps):
                raise ValueError("Validation step names must be unique")
            before = source_snapshot(self.root)
            atomic_json(self.artifacts / "source.json", before)
            self.summary.update(status="running", source_sha256=before["sha256"],
                source_commit=before["commit"], dirty_public_paths=before["dirty_public_paths"])
            self.save()
            for profile in PROFILES:
                selected = [step for step in steps if step.profile == profile]
                if not selected or self.stop.is_set():
                    continue
                with ThreadPoolExecutor(max_workers=self.jobs) as pool:
                    futures = {pool.submit(self.execute, step): step for step in selected}
                    for future in as_completed(futures):
                        try:
                            result = future.result()
                            self.summary["steps"].append(result)
                            if futures[future].kind == "qt" and result["status"] == "passed":
                                with Path(result["log"]).open("rb") as stream:
                                    text = stream.read(8192).decode(errors="replace")
                                runtime = re.search(r"QtTest library ([\d.]+), Qt ([\d.]+)", text)
                                if runtime:
                                    self.summary["versions"]["qt-runtime"] = {"QtTest": runtime[1], "Qt": runtime[2]}
                        except Exception as error:
                            self.summary["steps"].append({"name": futures[future].name, "status": "error", "error": str(error)})
                        self.save()
                if any(item["status"] != "passed" for item in self.summary["steps"]):
                    break
            after = source_snapshot(self.root)
            self.summary["ending_source_sha256"] = after["sha256"]
            self.summary["source_unchanged"] = before["files"] == after["files"]
            if self.received_signal:
                self.summary.update(status="interrupted", signal=self.received_signal)
                code = 128 + self.received_signal
            elif len(self.summary["steps"]) != len(steps) or not self.summary["source_unchanged"] \
                    or any(item["status"] != "passed" for item in self.summary["steps"]):
                self.summary["status"], code = "failed", 1
            else:
                self.summary["status"], code = "passed", 0
            return code
        except Exception as error:
            self.summary.update(status="failed", error=str(error))
            return 1
        finally:
            self.restore_signal_handlers()
            self.summary["finished_at"] = time.time()
            self.save()


def method_count(path: Path) -> int:
    count = sum(isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and node.name.startswith("test_")
                for node in ast.walk(ast.parse(path.read_text())))
    if not count:
        raise ValueError("No test methods found: " + str(path))
    return count


def build_steps(root: Path, profile: str, node: str | None = None) -> list[Step]:
    node = node or os.environ.get("NODE_BIN") or shutil.which("node") or "node"
    python = sys.executable
    steps = [Step("javascript", ("/bin/bash", "tests/run-js-tests.sh"), kind="js", timeout=90,
                  markers=("JavaScript fixtures passed.",), env={"NODE_BIN": node})]
    for name, marker in (("upcoming-provider", "Upcoming provider:"), ("global-calendar-provider", "Global calendar provider:"),
                         ("favorite-agenda", "Favorite agenda:"), ("espn-team-identity", "ESPN team identity:")):
        steps.append(Step(name, (node, "tests/test-" + name + ".js"), kind="js", markers=(marker,)))
    for name in ("settings-state-helper", "calendar-cache-helper", "provider-transport-helper", "logo-image-helper",
                 "native-test-artifacts", "validation-runner"):
        path = root / "tests" / ("test-" + name + ".py")
        steps.append(Step(name, (python, str(path)), kind="unittest", minimum=method_count(path), timeout=60))
    steps.extend([Step("summon-helper", ("/bin/bash", "tests/test-summon-helper.sh"), markers=("summon helper tests passed",)),
                  Step("plain-text", (python, "tests/audit-qml-text-formats.py"), markers=("QML text-format audit passed",))])
    files = [str(root / name) for name in source_snapshot(root)["files"] if Path(name).suffix in {".py", ".sh"}]
    syntax = "import pathlib,subprocess,sys\nfor name in sys.argv[1:]:\n p=pathlib.Path(name)\n if p.suffix=='.py': compile(p.read_bytes(),str(p),'exec')\n else: subprocess.run(['/bin/bash','-n',str(p)],check=True)\nprint('SYNTAX_PASS',len(sys.argv)-1)"
    steps.append(Step("syntax", (python, "-c", syntax, *files), kind="syntax", minimum=len(files)))
    if profile == "portable":
        return steps
    names = []
    for path in sorted((root / "tests/qml").glob("tst_*.qml")):
        match = re.search(r'\bname:\s*"([^"]+)"', path.read_text())
        if match:
            names.append("::" + match[1] + "::cleanupTestCase()")
    steps.append(Step("qt-fixtures", ("/bin/bash", "tests/test-logo-image-store.sh"), "qt", "qt", 90,
        minimum=3, markers=tuple(names)))
    for name in ("action-feedback", "global-calendar", "team-schedule-admission", "upcoming-calendar", "upcoming-lookahead"):
        path = root / "tests" / ("test-" + name + ".py")
        steps.append(Step("qt-" + name, (python, str(path)), "qt", "unittest", 70, method_count(path)))
    if profile == "qt":
        return steps
    native = {"agenda-presentation": tuple("AGENDA_PRESENTATION_PASS " + case for case in CASES),
        "game-card-presentation": tuple("CARDS_PASS " + case for case in CASES),
        "matchup-scoreboard": ("MATCHUP_SCOREBOARD_PASS 400/12", "MATCHUP_SCOREBOARD_PASS 320/12",
                               "MATCHUP_SCOREBOARD_PASS 400/16", "MATCHUP_SCOREBOARD_PASS 320/16"),
        "rendered-views": ("VIEWS_TEST PASS",), "score-change-presentation": tuple("SCORE_CHANGE_PASS " + case for case in CASES),
        "service-lifecycle": (), "logo-warm-restart": (), "settings-store": (),
        "setup-presentation": tuple("SETUP_PRESENTATION_PASS " + case for case in CASES),
        "status-notice": tuple("STATUS_NOTICE_PASS " + case for case in CASES),
        "ticker-presentation": tuple("TICKER_PRESENTATION_PASS " + case for case in CASES),
        "notification-delivery": (), "notification-action-listener": ()}
    for name, markers in native.items():
        path = root / "tests" / ("test-" + name + ".py")
        interpreter = "/usr/bin/python3" if name == "notification-action-listener" else python
        steps.append(Step(name, (interpreter, str(path)), "omarchy", "unittest", 240,
            method_count(path), native_markers=markers))
    for case in CASES:
        steps.append(Step("ui-" + case, (python, "tests/test-ui-presentation.py"), "omarchy", "unittest", 180,
            native_markers=("UI_PRESENTATION_PASS " + case,), env={"SPORTRAY_UI_CASE": case}))
    for case in ("light", "narrow-large"):
        steps.append(Step("diagnostics-ui-" + case, (python, "tests/test-ui-presentation.py"),
            "omarchy", "unittest", 90, native_markers=("DIAGNOSTICS_UI_PASS " + case,),
            env={"SPORTRAY_UI_CASE": case, "SPORTRAY_UI_FLOW": "diagnostics"}))
        steps.append(Step("nba-leaders-ui-" + case, (python, "tests/test-ui-presentation.py"),
            "omarchy", "unittest", 90, native_markers=("NBA_LEADERS_UI_PASS " + case,),
            env={"SPORTRAY_UI_CASE": case, "SPORTRAY_UI_FLOW": "nba-leaders"}))
        steps.append(Step("nhl-goals-ui-" + case, (python, "tests/test-ui-presentation.py"),
            "omarchy", "unittest", 90, native_markers=("NHL_GOALS_UI_PASS " + case,),
            env={"SPORTRAY_UI_CASE": case, "SPORTRAY_UI_FLOW": "nhl-goals"}))
        steps.append(Step("recent-form-ui-" + case, (python, "tests/test-ui-presentation.py"),
            "omarchy", "unittest", 90, native_markers=("RECENT_FORM_UI_PASS " + case,),
            env={"SPORTRAY_UI_CASE": case, "SPORTRAY_UI_FLOW": "recent-form"}))
        steps.append(Step("season-records-ui-" + case, (python, "tests/test-ui-presentation.py"),
            "omarchy", "unittest", 90, native_markers=("SEASON_RECORDS_UI_PASS " + case,),
            env={"SPORTRAY_UI_CASE": case, "SPORTRAY_UI_FLOW": "season-records"}))
        steps.append(Step("first-run-ui-" + case, (python, "tests/test-ui-presentation.py"),
            "omarchy", "unittest", 90, native_markers=("FIRST_RUN_UI_PASS " + case,),
            env={"SPORTRAY_UI_CASE": case, "SPORTRAY_UI_FLOW": "first-run"}))
        steps.append(Step("spoiler-ui-" + case, (python, "tests/test-ui-presentation.py"), "omarchy", "unittest", 90,
            native_markers=("SPOILER_UI_PASS " + case,),
            env={"SPORTRAY_UI_CASE": case, "SPORTRAY_UI_FLOW": "spoilers"}))
        steps.append(Step("team-notifications-ui-" + case, (python, "tests/test-ui-presentation.py"),
            "omarchy", "unittest", 90, native_markers=("TEAM_NOTIFICATIONS_UI_PASS " + case,),
            env={"SPORTRAY_UI_CASE": case, "SPORTRAY_UI_FLOW": "team-notifications"}))
        steps.append(Step("quiet-hours-ui-" + case, (python, "tests/test-ui-presentation.py"),
            "omarchy", "unittest", 90, native_markers=("QUIET_HOURS_UI_PASS " + case,),
            env={"SPORTRAY_UI_CASE": case, "SPORTRAY_UI_FLOW": "quiet-hours"}))
    qml = [str(root / name) for name in source_snapshot(root)["files"]
           if Path(name).suffix == ".qml" and (name.startswith(("components/", "services/")) or name in {"Panel.qml", "BarWidget.qml"})]
    steps.extend([Step("qml-lint", ("/usr/lib/qt6/bin/qmllint", "-I", "{imports}", *qml), "omarchy", timeout=120),
                  Step("plugin-manifest", ("omarchy", "plugin", "validate", str(root)), "omarchy")])
    return steps


def preflight(runner: ValidationRunner, steps: list[Step]) -> list[Step]:
    required = [os.environ.get("NODE_BIN") or "node", "/bin/bash", "/usr/bin/python3", "git"]
    if runner.profile in {"qt", "omarchy"}:
        required.append("/usr/lib/qt6/bin/qmltestrunner")
    if runner.profile == "omarchy":
        required += ["/usr/bin/quickshell", "/usr/lib/qt6/bin/qmllint", "/usr/bin/dbus-daemon", "omarchy", "jq", "fc-match"]
    missing = [name for name in required if not shutil.which(name)]
    if missing:
        raise ValueError("Missing dependencies for " + runner.profile + ": " + ", ".join(missing))
    runner.version("node", [os.environ.get("NODE_BIN") or "node", "--version"])
    runner.version("bash", ["/bin/bash", "--version"])
    runner.version("git", ["git", "--version"])
    if runner.profile in {"qt", "omarchy"}:
        runner.version("qt-runner", ["/usr/lib/qt6/bin/qmltestrunner", "-help"])
        qtpaths = shutil.which("qtpaths6") or shutil.which("qtpaths") or \
            ("/usr/lib/qt6/bin/qtpaths" if Path("/usr/lib/qt6/bin/qtpaths").is_file() else None)
        if qtpaths:
            runner.version("qt", [qtpaths, "--qt-version"])
    if runner.profile == "omarchy":
        shell = Path("/usr/share/omarchy/shell")
        for name in ("Ui/KeyboardPanel.qml", "Commons/Style.qml", "Commons/Color.qml"):
            if not (shell / name).is_file():
                raise ValueError("Installed Omarchy source missing: " + str(shell / name))
        imports = runner.artifacts / "imports"
        imports.mkdir()
        (imports / "qs").symlink_to(shell, target_is_directory=True)
        steps = [Step(**{**step.__dict__, "argv": tuple(str(imports) if arg == "{imports}" else arg for arg in step.argv)}) for step in steps]
        for name, argv in (("quickshell", ["/usr/bin/quickshell", "--version"]),
                           ("qml-lint", ["/usr/lib/qt6/bin/qmllint", "--version"]),
                           ("omarchy", ["omarchy-version"])):
            runner.version(name, argv)
        for font, token in (("Adwaita Sans", "adwaita sans"), ("JetBrainsMono Nerd Font", "jetbrains")):
            name = "font-" + token.split()[0]
            runner.version(name, ["fc-match", "-f", "%{family}\n", font])
            if token not in runner.summary["versions"][name]["output"].lower():
                raise ValueError("Required native font missing: " + font)
    return steps


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--profile", choices=PROFILES, default="portable")
    parser.add_argument("--artifacts", type=Path, help="new or empty directory outside the checkout (default: unique /tmp directory)")
    parser.add_argument("--jobs", type=int, choices=range(1, 5), default=1, metavar="1..4")
    parser.add_argument("--list", action="store_true", help="print planned checks without executing them")
    args = parser.parse_args(argv)
    runner = None
    try:
        if args.list:
            for step in build_steps(ROOT, args.profile):
                print(json.dumps({"name": step.name, "profile": step.profile, "argv": step.argv}))
            return 0
        artifacts = args.artifacts or Path(tempfile.mkdtemp(prefix="sportray-check-"))
        runner = ValidationRunner(ROOT, artifacts, args.profile, args.jobs)
        print("Artifacts: " + str(runner.artifacts), flush=True)
        runner.install_signal_handlers()
        steps = preflight(runner, build_steps(ROOT, args.profile))
        code = runner.run(steps)
        print(runner.summary["status"].upper() + " profile=" + args.profile + " summary=" + str(runner.artifacts / "summary.json"), flush=True)
        return code
    except (OSError, ValueError, SyntaxError) as error:
        if runner:
            runner.summary.update(status="interrupted" if runner.received_signal else "failed",
                error=str(error), finished_at=time.time())
            if runner.received_signal:
                runner.summary["signal"] = runner.received_signal
            runner.save()
        print("Validation failed: " + str(error), file=sys.stderr)
        return 128 + runner.received_signal if runner and runner.received_signal else 1
    finally:
        if runner:
            runner.restore_signal_handlers()


if __name__ == "__main__":
    raise SystemExit(main())
