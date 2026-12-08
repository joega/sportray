#!/usr/bin/env python3
"""Exercise runner failure, interruption, evidence and privacy with owned fixtures."""
import contextlib
import importlib.util
import io
import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import tempfile
import time
import unittest
from unittest import mock

CHECK = Path(__file__).resolve().parent.parent / "tools/check.py"
SPEC = importlib.util.spec_from_file_location("sportray_validation_check", CHECK)
check = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = check
SPEC.loader.exec_module(check)


class ValidationRunnerTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="sportray-validation-test-")
        self.base = Path(self.temporary.name)
        self.source = self.base / "source"
        self.source.mkdir()
        (self.source / "README.md").write_text("Fixture source\n")
        self.serial = 0

    def tearDown(self):
        self.temporary.cleanup()

    def runner(self):
        self.serial += 1
        return check.ValidationRunner(self.source, self.base / ("artifacts-" + str(self.serial)))

    def step(self, source, kind="exit", **options):
        return check.Step("fixture", (sys.executable, "-u", "-c", source), kind=kind, **options)

    def run_steps(self, runner, steps):
        with contextlib.redirect_stdout(io.StringIO()):
            code = runner.run(steps)
        return code, json.loads((runner.artifacts / "summary.json").read_text())

    def test_success_records_raw_output_counts_source_and_argv(self):
        runner = self.runner()
        step = self.step("print('durable fixture output'); print('Ran 2 tests in 0.01s\\n\\nOK')", "unittest", minimum=2)
        code, summary = self.run_steps(runner, [step])
        self.assertEqual(code, 0)
        self.assertEqual(summary["status"], "passed")
        self.assertTrue(summary["source_unchanged"])
        result = summary["steps"][0]
        self.assertEqual(result["argv"], list(step.argv))
        self.assertEqual(result["counts"]["tests"], 2)
        self.assertIn("durable fixture output", Path(result["log"]).read_text())
        self.assertTrue((runner.artifacts / "source.json").is_file())

    def test_nonzero_child_cannot_publish_success(self):
        runner = self.runner()
        code, summary = self.run_steps(runner, [self.step("print('before failure'); raise SystemExit(7)")])
        self.assertEqual(code, 1)
        self.assertEqual(summary["steps"][0]["exit_code"], 7)
        self.assertEqual(summary["status"], "failed")
        self.assertIn("before failure", Path(summary["steps"][0]["log"]).read_text())

    def test_zero_skipped_and_failed_totals_are_rejected(self):
        examples = [("unittest", "Ran 0 tests in 0.01s\n\nOK"),
            ("unittest", "Ran 1 test in 0.01s\n\nOK (skipped=1)"),
            ("qt", "Totals: 0 passed, 0 failed, 0 skipped, 0 blacklisted"),
            ("qt", "Totals: 2 passed, 1 failed, 0 skipped, 0 blacklisted"),
            ("qt", "Totals: 2 passed, 0 failed, 1 skipped, 0 blacklisted"),
            ("js", "JavaScript fixtures passed."), ("syntax", "SYNTAX_PASS 0")]
        for kind, output in examples:
            with self.subTest(kind=kind, output=output):
                runner = self.runner()
                code, summary = self.run_steps(runner, [self.step("print(" + repr(output) + ")", kind, minimum=0)])
                self.assertEqual(code, 1)
                self.assertEqual(summary["steps"][0]["status"], "failed")

    def test_missing_native_evidence_and_empty_plan_fail(self):
        runner = self.runner()
        code, summary = self.run_steps(runner, [self.step("print('Ran 1 test in 0.01s\\n\\nOK')",
            "unittest", native_markers=("REAL_NATIVE_PASS",))])
        self.assertEqual(code, 1)
        self.assertIn("durable native completion", summary["steps"][0]["error"])
        runner = self.runner()
        code, summary = self.run_steps(runner, [])
        self.assertEqual(code, 1)
        self.assertIn("No validation steps", summary["error"])

    def test_timeout_kills_owned_descendants_and_keeps_log(self):
        runner = self.runner()
        source = "import subprocess,sys,time; child=subprocess.Popen([sys.executable,'-c','import time; time.sleep(30)']); print(child.pid,flush=True); time.sleep(30)"
        code, summary = self.run_steps(runner, [self.step(source, timeout=.35)])
        self.assertEqual(code, 1)
        result = summary["steps"][0]
        self.assertEqual(result["status"], "timeout")
        child = int(Path(result["log"]).read_text().strip())
        path = Path("/proc") / str(child) / "stat"
        self.assertTrue(not path.exists() or path.read_text().rsplit(")", 1)[1].split()[0] == "Z",
                        "owned descendant survived timeout")

    def test_sigterm_finalizes_summary_and_preserves_running_output(self):
        artifacts = self.base / "interrupted"
        loader = "import importlib.util,sys; from pathlib import Path; spec=importlib.util.spec_from_file_location('runner',sys.argv[1]); module=importlib.util.module_from_spec(spec); sys.modules[spec.name]=module; spec.loader.exec_module(module); runner=module.ValidationRunner(Path(sys.argv[2]),Path(sys.argv[3])); raise SystemExit(runner.run([module.Step('slow',(sys.executable,'-u','-c',\"import time; print('native output before interrupt',flush=True); time.sleep(30)\"),timeout=35),module.Step('must-not-start',(sys.executable,'-c',\"from pathlib import Path; Path('forbidden-effect').write_text('launched')\"))]))"
        process = subprocess.Popen([sys.executable, "-u", "-c", loader, str(CHECK), str(self.source), str(artifacts)],
                                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            log = artifacts / "steps/slow/output.log"
            deadline = time.monotonic() + 5
            while time.monotonic() < deadline and (not log.exists() or not log.stat().st_size):
                time.sleep(.02)
            self.assertTrue(log.exists() and log.stat().st_size > 0, "fixture did not begin")
            process.send_signal(signal.SIGTERM)
            self.assertEqual(process.wait(timeout=5), 128 + signal.SIGTERM)
            summary = json.loads((artifacts / "summary.json").read_text())
            self.assertEqual(summary["status"], "interrupted")
            steps = {step["name"]: step for step in summary["steps"]}
            self.assertEqual(steps["slow"]["status"], "interrupted")
            self.assertEqual(steps["must-not-start"]["status"], "interrupted")
            self.assertFalse(steps["must-not-start"]["started_process"])
            self.assertFalse((self.source / "forbidden-effect").exists())
            self.assertIn("native output before interrupt", log.read_text())
        finally:
            if process.poll() is None:
                process.kill()
                process.wait(timeout=2)

    def test_private_files_and_ancestor_git_identity_are_excluded(self):
        for name in ("roadmap.md", "AGENTS.md", ".env", ".git/config", ".codex/private.json", "fixtures/credentials.json"):
            path = self.source / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text("private fixture content")
        (self.source / "model").mkdir()
        (self.source / "model/Public.js").write_text("var value=1;\n")
        with mock.patch.object(check, "git_output", return_value=str(self.base) + "\n"):
            snapshot = check.source_snapshot(self.source)
        self.assertFalse(snapshot["git_available"])
        self.assertIsNone(snapshot["commit"])
        self.assertIsNone(snapshot["git_tree"])
        self.assertEqual(set(snapshot["files"]), {"README.md", "model/Public.js"})

    def test_source_change_invalidates_successful_child(self):
        runner = self.runner()
        source = "from pathlib import Path; Path('README.md').write_text('changed fixture'); print('child completed')"
        code, summary = self.run_steps(runner, [self.step(source)])
        self.assertEqual(code, 1)
        self.assertEqual(summary["steps"][0]["status"], "passed")
        self.assertFalse(summary["source_unchanged"])

    def test_missing_dependency_error_is_durable_without_running_steps(self):
        for name in ("settings-state-helper", "calendar-cache-helper", "provider-transport-helper", "logo-image-helper",
                     "native-test-artifacts", "validation-runner"):
            path = self.source / "tests" / ("test-" + name + ".py")
            path.parent.mkdir(exist_ok=True)
            path.write_text("def test_fixture(): pass\n")
        artifacts = self.base / "missing-tool"
        with mock.patch.object(check, "ROOT", self.source), \
             mock.patch.dict(os.environ, {"NODE_BIN": "/missing-fixture-node"}), \
             contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(check.main(["--profile", "portable", "--artifacts", str(artifacts)]), 1)
        summary = json.loads((artifacts / "summary.json").read_text())
        self.assertEqual(summary["status"], "failed")
        self.assertIn("Missing dependencies", summary["error"])
        self.assertEqual(summary["steps"], [])

    def test_fast_completed_oversize_logs_fail_before_parsing(self):
        original_read = Path.read_text
        def guarded_read(path, *args, **kwargs):
            if path.name == "output.log" and path.stat().st_size > 128:
                self.fail("oversize rejected log was read in full")
            return original_read(path, *args, **kwargs)
        for kind in ("exit", "qt"):
            runner = self.runner()
            with mock.patch.object(check, "MAX_LOG_BYTES", 128), mock.patch.object(Path, "read_text", guarded_read):
                code, summary = self.run_steps(runner, [self.step("print('x'*1024)", kind)])
            self.assertEqual(code, 1)
            self.assertEqual(len(summary["steps"]), 1)
            self.assertEqual(summary["steps"][0]["status"], "log_limit")
        runner = self.runner()
        with mock.patch.object(check, "MAX_LOG_BYTES", 128), self.assertRaisesRegex(ValueError, "log_limit"):
            runner.version("large", [sys.executable, "-c", "print('x'*1024)"])
        self.assertEqual(runner.summary["versions"]["large"]["status"], "log_limit")

    def test_inherited_artifact_paths_do_not_reach_child(self):
        sentinel = self.base / "private-fixture"
        sentinel.write_text("private sentinel fixture")
        runner = self.runner()
        source = "import os; assert 'SPORTRAY_TEST_BROWSER_LOG' not in os.environ; assert 'SPORTRAY_TEST_CAPTURE' not in os.environ; assert os.environ['SPORTRAY_TEST_ARTIFACT_DIR'].endswith('/native'); print('isolated')"
        with mock.patch.dict(os.environ, {"SPORTRAY_TEST_BROWSER_LOG": str(sentinel), "SPORTRAY_TEST_CAPTURE": str(sentinel)}):
            code, _ = self.run_steps(runner, [self.step(source)])
        self.assertEqual(code, 0)
        for path in runner.artifacts.rglob("*"):
            if path.is_file():
                self.assertNotIn(b"private sentinel fixture", path.read_bytes())

    def test_preflight_sigterm_stops_version_child_and_finalizes_summary(self):
        artifacts = self.base / "preflight-interrupted"
        loader = "import importlib.util,sys; from pathlib import Path; spec=importlib.util.spec_from_file_location('runner',sys.argv[1]); module=importlib.util.module_from_spec(spec); sys.modules[spec.name]=module; spec.loader.exec_module(module); module.ROOT=Path(sys.argv[2]); module.build_steps=lambda *args: []; module.preflight=lambda runner,steps: runner.version('slow',[sys.executable,'-u','-c',\"import os,time; print(os.getpid(),flush=True); time.sleep(30)\"]); raise SystemExit(module.main(['--artifacts',sys.argv[3]]))"
        process = subprocess.Popen([sys.executable, "-u", "-c", loader, str(CHECK), str(self.source), str(artifacts)],
                                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            log = artifacts / "versions/slow.log"
            deadline = time.monotonic() + 5
            while time.monotonic() < deadline and (not log.exists() or not log.stat().st_size):
                time.sleep(.02)
            self.assertTrue(log.exists() and log.stat().st_size > 0, "version probe did not begin")
            child = int(log.read_text().strip())
            process.send_signal(signal.SIGTERM)
            self.assertEqual(process.wait(timeout=5), 128 + signal.SIGTERM)
            summary = json.loads((artifacts / "summary.json").read_text())
            self.assertEqual(summary["status"], "interrupted")
            self.assertEqual(summary["versions"]["slow"]["status"], "interrupted")
            self.assertFalse(Path("/proc", str(child)).exists(), "version child survived interruption")
        finally:
            if process.poll() is None:
                process.kill()
                process.wait(timeout=2)


if __name__ == "__main__":
    unittest.main()
