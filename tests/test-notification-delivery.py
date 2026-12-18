#!/usr/bin/python3
"""Real, isolated Quickshell notification delivery; never sends a desktop toast."""

import hashlib
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
import tempfile
import time
import unittest
from native_test_artifacts import NativeArtifacts


ROOT = Path(__file__).resolve().parent.parent
SENDER = '''import json, os, signal, sys, time
from pathlib import Path
home = Path(os.environ["HOME"])
path = home / "sender-mode.json"
config = json.loads(path.read_text())
mode = config["modes"].pop(0)
path.write_text(json.dumps(config))
if mode == "stall": signal.signal(signal.SIGTERM, signal.SIG_IGN)
stat = Path("/proc/self/stat").read_bytes().rsplit(b")", 1)[1].split()
with (home / "sender-starts.jsonl").open("a") as log:
    log.write(json.dumps({"pid": os.getpid(), "start": stat[19].decode(),
                          "mode": mode, "argv": sys.argv[1:]}) + "\\n")
if mode == "stall":
    while True: time.sleep(.1)
time.sleep(.12)
sys.exit(7 if mode == "failure" else 0)
'''


def digest(value):
    return hashlib.sha256(value).hexdigest()


class NotificationDeliveryRuntimeTests(unittest.TestCase):
    def test_recovery_timeout_teardown_and_timed_snooze(self):
        with tempfile.TemporaryDirectory(prefix="sportray-notification-test-") as temporary:
            self.base = Path(temporary)
            self.home = self.base / "home"
            self.home.mkdir(mode=0o700)
            runtime = self.base / "runtime"
            runtime.mkdir(mode=0o700)
            config = self.base / "config"
            config.mkdir()
            shutil.copytree(ROOT / "model", config / "model")
            (config / "services").mkdir()
            shutil.copy2(ROOT / "services/NotificationService.qml", config / "services/NotificationService.qml")
            fixture = self.base / "sender.py"
            fixture.write_text(SENDER)
            model_path = config / "model/NotificationModel.js"
            original = model_path.read_text()
            token = '"/usr/bin/busctl"'
            self.assertEqual(original.count(token), 1, "fixed sender boundary changed")
            replacement = '"/usr/bin/python3", ' + json.dumps(str(fixture))
            instrumented = original.replace(token, replacement)
            model_path.write_text(instrumented)
            harness = (ROOT / "tests/runtime/notification-delivery.qml").read_text()
            (config / "shell.qml").write_text(harness.replace('"../../', '"'))
            self.evidence = {"sender_replacement_count": 1, "sender_prefix": ["/usr/bin/python3", str(fixture)],
                "source_hashes": {str(path.relative_to(config)): digest(path.read_bytes())
                    for directory in ("services", "model") for path in (config / directory).rglob("*") if path.is_file()},
                "notification_model_original_sha256": digest(original.encode()),
                "notification_model_instrumented_sha256": digest(instrumented.encode()),
                "notification_service_original_sha256": digest((ROOT / "services/NotificationService.qml").read_bytes())}
            self.evidence["sender_fixture_sha256"] = digest(SENDER.encode())
            self.evidence["harness_original_sha256"] = digest(harness.encode())
            self.evidence["harness_staged_sha256"] = digest((config / "shell.qml").read_bytes())
            self.assertEqual((config / "services/NotificationService.qml").read_bytes(),
                             (ROOT / "services/NotificationService.qml").read_bytes())
            self.sequence, self.cursor, self.pending = 0, 0, b""
            self.markers, self.tracked = [], {}
            (self.home / "control.json").write_text(json.dumps({"sequence": 0, "action": "inert"}))
            self.mode("success")
            environment = dict(os.environ)
            environment.update({"HOME": str(self.home), "XDG_RUNTIME_DIR": str(runtime),
                "XDG_CONFIG_HOME": str(self.home / ".config"), "XDG_CACHE_HOME": str(self.home / ".cache"),
                "XDG_STATE_HOME": str(self.home / ".local/state"), "QT_QPA_PLATFORM": "offscreen",
                "QT_QPA_PLATFORMTHEME": "", "QT_QUICK_CONTROLS_STYLE": "Basic", "QS_DISABLE_FILE_WATCHER": "1"})
            # The same-day snooze fixture starts in one minute. Use a second
            # zone near UTC midnight so it always stays on the fixture's slate.
            environment["TZ"] = "America/New_York" if time.gmtime().tm_hour == 23 else "UTC"
            for key in ("DISPLAY", "WAYLAND_DISPLAY", "DBUS_SESSION_BUS_ADDRESS", "HYPRLAND_INSTANCE_SIGNATURE",
                        "QS_CONFIG_NAME", "QS_MANIFEST"):
                environment.pop(key, None)
            captures = self.base / "captures"
            captures.mkdir()
            self.artifacts = NativeArtifacts(captures, subdirectory="notification-delivery", log_name="runtime.log")
            self.artifacts.write_json("source-evidence.json", self.evidence)
            self.artifacts.write_json("source-and-process-evidence.json", self.evidence)
            self.log_path = self.artifacts.log_path
            command = ["/usr/bin/quickshell", "-n", "--no-color", "-p", str(config)]
            metadata = {"schemaVersion": 1, "command": command, "status": "starting", "pid": None,
                        "startedAtUnixMs": int(time.time() * 1000)}
            self.artifacts.write_json("native-run.json", metadata)
            with self.log_path.open("wb") as output:
                self.process = subprocess.Popen(command,
                    env=environment, stdout=output, stderr=subprocess.STDOUT)
                metadata.update(status="running", pid=self.process.pid)
                self.artifacts.write_json("native-run.json", metadata)
                checks_passed = False
                try:
                    self.wait_marker("ready")
                    self.mode("failure", "success")
                    self.command("failure", "failure-recovered")
                    self.assertEqual([entry["mode"] for entry in self.entries()], ["failure", "success"])
                    self.assert_senders_stopped()
                    self.mode("success")
                    self.command("failed-start", "failed-start-recovered")
                    self.assertEqual(len(self.entries()), 3, "failed executable unexpectedly launched a sender")
                    self.assert_senders_stopped()
                    self.mode("stall", "success")
                    started = time.monotonic()
                    self.command("stall", "timeout-recovered", timeout=11)
                    self.assertGreaterEqual(time.monotonic() - started, 6.8)
                    self.assertLess(time.monotonic() - started, 11)
                    self.assertEqual([entry["mode"] for entry in self.entries()][-2:], ["stall", "success"])
                    self.assert_senders_stopped()
                    self.mode("stall", "success")
                    self.command("destroy-start", "destroy-started")
                    self.wait_sender_count(6)
                    active = self.entries()[-1]
                    self.assertTrue(self.is_live(active["pid"], active["start"]))
                    self.command("destroy", "destroyed")
                    self.assert_senders_stopped()
                    self.command("recreate", "recreated-quiet")
                    self.assertEqual(len(self.entries()), 6, "destroyed pending work replayed after recreation")
                    self.mode("success", "success", "success")
                    self.command("snooze", "snooze-verified")
                    snooze_sends = self.entries()[6:]
                    self.assertEqual(len(snooze_sends), 3)
                    self.assertEqual([entry["argv"][12] for entry in snooze_sends],
                        ["Sportray · Test notification", "Sportray · Test notification", "Sportray · Score change"])
                    self.assertIn("AWY 4–0 HOM", snooze_sends[-1]["argv"][13])
                    self.mode("success")
                    self.command("reminder-lead", "reminder-lead-verified")
                    reminders = self.entries()[9:]
                    self.assertEqual(len(reminders), 1)
                    self.assertEqual(reminders[0]["argv"][12], "Sportray · Upcoming game")
                    self.assertIn("Starts in 60 min", reminders[0]["argv"][13])
                    self.mode("success", "success", "success")
                    self.command("spoiler", "spoiler-verified")
                    spoiler_sends = self.entries()[10:]
                    self.assertEqual([entry["argv"][12] for entry in spoiler_sends],
                        ["Sportray · Test notification", "Sportray · Game update", "Sportray · Game update"])
                    self.assertEqual([entry["argv"][13] for entry in spoiler_sends[1:]],
                        ["AWY vs HOM · Scores and results hidden"] * 2)
                    self.mode("success", "success")
                    self.command("team-alerts", "team-alerts-verified")
                    team_alerts_sends = self.entries()[13:]
                    self.assertEqual([entry["argv"][12] for entry in team_alerts_sends],
                        ["Sportray · Test notification", "Sportray · Game update"])
                    self.assertEqual(team_alerts_sends[-1]["argv"][13], "AWY vs HOM · Scores and results hidden")
                    before_quiet_hours = len(self.entries())
                    self.mode("success", "success", "success", "success")
                    self.command("quiet-hours", "quiet-hours-verified")
                    quiet_hours_sends = self.entries()[before_quiet_hours:]
                    self.assertEqual([entry["argv"][12] for entry in quiet_hours_sends],
                        ["Sportray · Test notification"] * 3 + ["Sportray · Score change"])
                    self.assertIn("AWY 5–0 HOM", quiet_hours_sends[-1]["argv"][13])
                    self.command("finish", "PASS")
                    self.process.wait(timeout=3)
                    self.assertEqual(self.process.returncode, 0)
                    self.assert_senders_stopped()
                    self.check_log()
                    checks_passed = True
                finally:
                    if self.process.poll() is None:
                        self.process.terminate()
                        try:
                            self.process.wait(timeout=2)
                        except subprocess.TimeoutExpired:
                            self.process.kill()
                            self.process.wait(timeout=2)
                    for entry in self.entries():
                        if self.is_live(entry["pid"], entry["start"]):
                            os.kill(entry["pid"], signal.SIGKILL)
                    self.evidence["sender_starts"] = self.entries()
                    self.evidence["quickshell_exit"] = self.process.returncode
                    self.keep_artifacts()
                    metadata.update(status="finished" if checks_passed else "failed", checksPassed=checks_passed,
                                    returncode=self.process.returncode,
                                    finishedAtUnixMs=int(time.time() * 1000))
                    self.artifacts.write_json("native-run.json", metadata)

    def mode(self, *modes):
        (self.home / "sender-mode.json").write_text(json.dumps({"modes": list(modes)}))

    def entries(self):
        path = self.home / "sender-starts.jsonl"
        entries = [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []
        for entry in entries:
            self.tracked[entry["pid"]] = entry["start"]
        return entries

    @staticmethod
    def is_live(pid, start):
        try:
            fields = Path(f"/proc/{pid}/stat").read_bytes().rsplit(b")", 1)[1].split()
            return fields[19].decode() == start and fields[0] != b"Z"
        except FileNotFoundError:
            return False

    def read_output(self):
        with self.log_path.open("rb") as log:
            log.seek(self.cursor)
            chunk = log.read(1024 * 1024 + 1)
        self.cursor += len(chunk)
        self.assertLess(self.cursor, 1024 * 1024, "native output exceeded cap")
        self.pending += chunk
        while b"\n" in self.pending:
            line, self.pending = self.pending.split(b"\n", 1)
            self.assertNotIn(b"NOTIFICATION_TEST FAIL", line, self.log_path.read_text())
            marker = line.partition(b"NOTIFICATION_TEST ")[2].strip().decode()
            if marker:
                self.markers.append(marker)

    def wait_marker(self, marker, timeout=4):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            self.read_output()
            if marker in self.markers:
                self.markers.remove(marker)
                return
            self.assertIsNone(self.process.poll(), self.log_path.read_text())
            time.sleep(.02)
        self.fail("Missing " + marker + ":\n" + self.log_path.read_text())

    def command(self, action, marker, timeout=4):
        self.sequence += 1
        path = self.home / "control.json"
        temporary = path.with_suffix(".next")
        temporary.write_text(json.dumps({"sequence": self.sequence, "action": action}))
        temporary.replace(path)
        self.wait_marker(marker, timeout)

    def wait_sender_count(self, count):
        deadline = time.monotonic() + 2
        while time.monotonic() < deadline:
            if len(self.entries()) >= count:
                return
            self.read_output()
            time.sleep(.02)
        self.fail("Controlled sender did not start")

    def assert_senders_stopped(self):
        deadline = time.monotonic() + 2
        while time.monotonic() < deadline:
            self.entries()
            live = [pid for pid, start in self.tracked.items() if self.is_live(pid, start)]
            if not live:
                return
            self.read_output()
            time.sleep(.02)
        self.fail("Owned sender survived completion/teardown: " + str(live))

    def check_log(self):
        text = self.log_path.read_text()
        for forbidden in ("TypeError:", "ReferenceError:", "Binding loop detected", "Error loading configuration"):
            self.assertNotIn(forbidden, text)
        self.assertIn("Process failed to start", text, "fixture did not exercise native FailedToStart")
        for entry in self.entries():
            self.assertEqual(entry["argv"][:4], ["--user", "--timeout=5s", "--", "call"])
            self.assertEqual(entry["argv"][8], "susssasa{sv}i")
            self.assertEqual(entry["argv"][-6:], ["0", "1", "urgency", "y", "1", "-1"])

    def keep_artifacts(self):
        self.artifacts.write_json("source-and-process-evidence.json", self.evidence)


if __name__ == "__main__":
    unittest.main()
