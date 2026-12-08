#!/usr/bin/python3
"""Portable evidence durability checks with real, isolated child processes."""

import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

from native_test_artifacts import NativeArtifacts


class NativeArtifactTests(unittest.TestCase):
    def test_sources_precede_child_and_captures_survive_failure(self):
        with tempfile.TemporaryDirectory() as temporary:
            base = Path(temporary)
            captures = base / "captures"
            captures.mkdir()
            (captures / "source-evidence.json").write_text('{"sha256":"fixture"}')
            with patch.dict(os.environ, {"SPORTRAY_TEST_ARTIFACT_DIR": str(base / "artifacts")}):
                artifacts = NativeArtifacts(captures, subdirectory="case", log_name="native.log")
                artifacts.write_json("extra-evidence.json", {"copiedByteForByte": True})
                script = ("import json,os;from pathlib import Path;"
                          "p=Path(os.environ['SPORTRAY_TEST_CAPTURE']);"
                          "assert json.loads((p/'source-evidence.json').read_text())['sha256']=='fixture';"
                          "assert json.loads((p/'extra-evidence.json').read_text())['copiedByteForByte'];"
                          "(p/'partial.png').write_bytes(b'capture-before-failure');"
                          "print('native failure detail',flush=True);raise SystemExit(7)")
                result = artifacts.run([sys.executable, "-c", script], env=os.environ, timeout=3)
            self.assertEqual(result.returncode, 7)
            self.assertIn("native failure detail", artifacts.transcript)
            self.assertEqual((artifacts.directory / "partial.png").read_bytes(), b"capture-before-failure")
            evidence = json.loads(artifacts.run_path.read_text())
            self.assertEqual(evidence["status"], "finished")
            self.assertEqual(evidence["returncode"], 7)

    def test_timeout_keeps_log_manifest_and_reaps_child(self):
        with tempfile.TemporaryDirectory() as temporary:
            captures = Path(temporary)
            artifacts = NativeArtifacts(captures, subdirectory="timeout", log_name="native.log")
            with self.assertRaises(subprocess.TimeoutExpired):
                artifacts.run([sys.executable, "-u", "-c", "import time;print('before timeout');time.sleep(30)"],
                              env=os.environ, timeout=.15)
            self.assertIn("before timeout", artifacts.transcript)
            evidence = json.loads(artifacts.run_path.read_text())
            self.assertEqual(evidence["status"], "timed-out")
            self.assertIsNotNone(evidence["returncode"])
            self.assertFalse(Path(f"/proc/{evidence['pid']}").exists())

    def test_sigterm_keeps_live_child_evidence_after_temporary_cleanup(self):
        with tempfile.TemporaryDirectory() as temporary:
            base = Path(temporary)
            output = base / "durable"
            script = '''import os,sys,tempfile,unittest
from pathlib import Path
sys.path.insert(0, sys.argv[1])
from native_test_artifacts import NativeArtifacts
class InterruptedTest(unittest.TestCase):
    def test_native(self):
        with self.subTest(layout='interrupted'), tempfile.TemporaryDirectory() as temporary:
            captures=Path(temporary)
            (captures/'source-evidence.json').write_text('{"beforeLaunch":true}')
            artifacts=NativeArtifacts(captures,subdirectory='interrupted',log_name='native.log')
            child="import os,time;from pathlib import Path;p=Path(os.environ['SPORTRAY_TEST_CAPTURE']);(p/'partial.png').write_bytes(b'partial');print('started',flush=True);time.sleep(30)"
            artifacts.run([sys.executable,'-c',child],env=os.environ,timeout=40)
        raise AssertionError('unittest swallowed cancellation and continued')
unittest.main(argv=['fixture'])
'''
            environment = dict(os.environ, SPORTRAY_TEST_ARTIFACT_DIR=str(output))
            process = subprocess.Popen([sys.executable, "-c", script, str(Path(__file__).parent)],
                                       env=environment, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            target = output / "interrupted"
            try:
                deadline = time.monotonic() + 3
                while time.monotonic() < deadline:
                    if (target / "native.log").exists() and "started" in (target / "native.log").read_text():
                        break
                    self.assertIsNone(process.poll(), "fixture wrapper exited before interruption")
                    time.sleep(.02)
                else:
                    self.fail("fixture child did not start")
                before = json.loads((target / "native-run.json").read_text())
                self.assertEqual(before["status"], "running")
                os.kill(process.pid, signal.SIGTERM)
                self.assertEqual(process.wait(timeout=3), 143)
                after = json.loads((target / "native-run.json").read_text())
                self.assertEqual(after["status"], "interrupted")
                self.assertEqual(after["interruptedSignal"], signal.SIGTERM)
                self.assertFalse(Path(f"/proc/{before['pid']}").exists())
                self.assertEqual((target / "partial.png").read_bytes(), b"partial")
                self.assertTrue(json.loads((target / "source-evidence.json").read_text())["beforeLaunch"])
                self.assertIn("started", (target / "native.log").read_text())
            finally:
                if process.poll() is None:
                    process.kill()
                    process.wait(timeout=2)


if __name__ == "__main__":
    unittest.main()
