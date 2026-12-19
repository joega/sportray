#!/usr/bin/python3
"""Exercise real Quickshell owner lifetime without the desktop or network."""

from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import selectors
import shutil
import subprocess
import tempfile
import time
import unittest
from native_test_artifacts import NativeArtifacts


ROOT = Path(__file__).resolve().parent.parent

# These replace helpers only inside each isolated config copy. No production
# injection switch, endpoint, notification helper or desktop shell is used.
LOGGING_HELPER = '''import json, os, sys, time
from pathlib import Path
home = Path(os.environ["HOME"])
with (home / "helper-starts.jsonl").open("a") as output:
    output.write(json.dumps({"pid": os.getpid(), "kind": Path(__file__).name}) + "\\n")
'''
SLEEPING_HELPER = LOGGING_HELPER + "time.sleep(30)\n"
NHL_SCORES_HELPER = LOGGING_HELPER + r'''import re
match = re.fullmatch(r"https://api-web\.nhle\.com/v1/score/(\d{4}-\d{2}-\d{2})", sys.argv[1])
if match is None:
    raise SystemExit("expected the NHL daily scoreboard")
snapshot = home / "next-score.json"
games = [dict(json.loads(snapshot.read_text()), gameDate=match[1])] if snapshot.exists() else []
print(json.dumps({"currentDate": match[1], "games": games}))
'''
SETTINGS_WRAPPER = '''import json, os, runpy, sys, time
from pathlib import Path
home = Path(os.environ["HOME"])
mode = json.loads((home / "helper-mode.json").read_text())
delay = mode.get(sys.argv[1], 0)
if delay:
    with (home / "helper-starts.jsonl").open("a") as output:
        output.write(json.dumps({"pid": os.getpid(), "kind": "settings-" + sys.argv[1]}) + "\\n")
    time.sleep(delay)
runpy.run_path(str(Path(__file__).with_name("settings-state-real.py")), run_name="__main__")
'''
AGENDA_TRANSPORT = r'''import json
import os
from pathlib import Path
import re
import sys
home = Path(os.environ["HOME"])
url = sys.argv[1]
with (home / "agenda-requests.jsonl").open("a") as output:
    output.write(json.dumps([os.environ["SPORTRAY_AGENDA_RESTART_PHASE"], url]) + "\n")
if re.fullmatch(r"https://api-web\.nhle\.com/v1/score/\d{4}-\d{2}-\d{2}", url):
    print(json.dumps({"currentDate": url[-10:], "games": []}))
elif re.fullmatch(r"https://api-web\.nhle\.com/v1/club-schedule/VGK/month/\d{4}-\d{2}", url):
    body = json.loads((home / "schedule.json").read_text())
    if body["currentMonth"] != url[-7:]:
        body.update(currentMonth=url[-7:], games=[])
    print(json.dumps(body))
else:
    raise SystemExit("Unexpected agenda request")
'''


LEAGUE_LOOKAHEAD_TRANSPORT = r'''import json, os, re, sys
from pathlib import Path
home = Path(os.environ["HOME"])
url = sys.argv[1]
if match := re.fullmatch(r"https://api-web\.nhle\.com/v1/score/(\d{4}-\d{2}-\d{2})", url):
    target, body = "daily:nhl", {"currentDate": match[1], "games": []}
elif match := re.fullmatch(r"https://site\.api\.espn\.com/apis/site/v2/sports/(basketball/nba|football/nfl|soccer/eng\.1)/scoreboard\?dates=(\d{8})(-\d{8})?", url):
    league = match[1].split("/")[1]
    target, body = ("ahead:" if match[3] else "daily:") + league, {"events": []}
    if target == "ahead:nba":
        body = json.loads((home / "nba-scheduled.json").read_text())
        day = match[2]
        body["events"][0]["date"] = f"{day[:4]}-{day[4:6]}-{day[6:]}T19:00:00Z"
    elif target == "ahead:nfl":
        body = {"sportrayTransport": 1, "code": "rate-limited", "status": 429, "retryAfterMs": 60000}
else:
    raise SystemExit(f"Unexpected fixture request: {url}")
with (home / "league-requests.log").open("a") as output:
    print(target, file=output)
print(json.dumps(body))
if target == "ahead:nfl":
    raise SystemExit(4)
'''


class ServiceLifecycleTests(unittest.TestCase):
    def test_shared_workers_stop_and_settings_survive_reenable(self):
        self.exercise(stalled=False)

    def test_stalled_write_has_bounded_shutdown(self):
        self.exercise(stalled=True)

    def test_team_notification_edits_keep_provider_pacing(self):
        self.exercise(stalled=False, alert_preferences="team-alerts")

    def test_quiet_hours_keeps_the_scheduled_score_refresh(self):
        self.exercise(stalled=False, alert_preferences="quiet-hours")

    def test_favorite_agenda_reopens_after_restart_without_schedule_requests(self):
        with tempfile.TemporaryDirectory(prefix="sportray-agenda-restart-") as temporary:
            base = Path(temporary)
            home, runtime, config, captures = (base / name for name in ("home", "runtime", "config", "captures"))
            for directory in (home, runtime, config, captures):
                directory.mkdir(mode=0o700)
            for name in ("services", "model", "providers", "scripts"):
                shutil.copytree(ROOT / name, config / name)
            harness = (ROOT / "tests/runtime/favorite-agenda-restart.qml").read_text().replace('"../../', '"')
            (config / "shell.qml").write_text(harness)
            scripts = config / "scripts"
            (scripts / "provider-transport-helper.py").write_text(AGENDA_TRANSPORT)
            (scripts / "logo-image-helper.py").write_text("raise SystemExit(4)\n")
            settings = home / ".local/state/omarchy/settings"
            settings.mkdir(parents=True, mode=0o700)
            (settings / "sportray.json").write_text(json.dumps({"schemaVersion": 3,
                "enabledLeagues": ["nhl"], "favoriteTeamIds": ["nhl:54"]}))
            shutil.copy2(ROOT / "fixtures/upcoming/nhl-vgk-2026-11.json", home / "schedule.json")
            state_file = home / ".cache/sportray/calendar/favorites-agenda.json"
            environment = {"HOME": str(home), "PATH": "/usr/bin:/bin", "XDG_RUNTIME_DIR": str(runtime),
                           "XDG_STATE_HOME": str(home / ".local/state"), "XDG_CACHE_HOME": str(home / ".cache"),
                           "XDG_CONFIG_HOME": str(home / ".config"), "QT_QPA_PLATFORM": "offscreen",
                           "QT_QUICK_BACKEND": "software", "QS_DISABLE_FILE_WATCHER": "1",
                           "TZ": "America/New_York", "LANG": "C.UTF-8"}
            contents = None
            for phase in ("cold", "warm"):
                artifacts = NativeArtifacts(captures, subdirectory="favorite-agenda-restart-" + phase,
                                            log_name="runtime.log")
                run = artifacts.run(["/usr/bin/quickshell", "-n", "--no-color", "-p", str(config)],
                    env={**environment, "SPORTRAY_AGENDA_RESTART_PHASE": phase}, timeout=15)
                artifacts.preserve_file(home / "agenda-requests.jsonl")
                self.assertEqual(run.returncode, 0, artifacts.transcript)
                self.assertIn("FAVORITE_AGENDA_RESTART_PASS " + phase, artifacts.transcript)
                self.assertNotIn("FAVORITE_AGENDA_RESTART_FAIL", artifacts.transcript)
                self.assertTrue(state_file.is_file())
                if phase == "cold":
                    contents = state_file.read_bytes()
                    self.assertTrue(json.loads(contents)["windows"][0]["state"]["entries"])
                else:
                    self.assertEqual(state_file.read_bytes(), contents)
            requests = [json.loads(line) for line in (home / "agenda-requests.jsonl").read_text().splitlines()]
            self.assertEqual([phase for phase, url in requests if "/score/" in url], ["cold", "warm"])
            self.assertEqual([phase for phase, url in requests if "/club-schedule/" in url], ["cold"])
            self.assertEqual(len(requests), 3)

    def test_league_cycling_defers_lookahead_and_preserves_score_polling(self):
        with tempfile.TemporaryDirectory(prefix="sportray-league-nav-") as temporary:
            base = Path(temporary)
            home, runtime, config, captures = (base / name for name in ("home", "run", "config", "captures"))
            for directory in (home, runtime, config, captures):
                directory.mkdir(mode=0o700)
            for name in ("services", "model", "providers", "scripts"):
                shutil.copytree(ROOT / name, config / name)
            harness = (ROOT / "tests/runtime/league-lookahead.qml").read_text().replace('"../../', '"')
            (config / "shell.qml").write_text(harness)
            (config / "scripts/provider-transport-helper.py").write_text(LEAGUE_LOOKAHEAD_TRANSPORT)
            (config / "scripts/logo-image-helper.py").write_text("raise SystemExit(4)\n")
            settings = home / ".local/state/omarchy/settings"
            settings.mkdir(parents=True, mode=0o700)
            (settings / "sportray.json").write_text(json.dumps({"schemaVersion": 3,
                "enabledLeagues": ["nhl", "nba", "nfl", "eng.1"], "favoriteTeamIds": []}))
            shutil.copy2(ROOT / "fixtures/espn/raw/nba-scheduled.json", home / "nba-scheduled.json")
            env = {"HOME": str(home), "PATH": "/usr/bin:/bin", "XDG_RUNTIME_DIR": str(runtime),
                   "QT_QPA_PLATFORM": "offscreen", "QT_QUICK_BACKEND": "software",
                   "QS_DISABLE_FILE_WATCHER": "1", "TZ": "America/New_York", "LANG": "C.UTF-8"}
            artifacts = NativeArtifacts(captures, subdirectory="league-lookahead", log_name="runtime.log")
            requests_log = home / "league-requests.log"
            try:
                result = artifacts.run(["/usr/bin/quickshell", "-n", "--no-color", "-p", str(config)],
                                       env=env, timeout=20)
            finally:
                artifacts.preserve_file(requests_log)
            self.assertEqual(result.returncode, 0, artifacts.transcript)
            self.assertIn("LEAGUE_LOOKAHEAD_PASS", artifacts.transcript)
            self.assertNotIn("LEAGUE_LOOKAHEAD_FAIL", artifacts.transcript)
            requests = requests_log.read_text().splitlines()
            self.assertCountEqual(requests[:4], ["daily:nhl", "daily:nba", "daily:nfl", "daily:eng.1"])
            self.assertEqual(requests[4:], ["ahead:nba", "ahead:nfl", "daily:nhl"])

    def exercise(self, stalled, alert_preferences=""):
        with tempfile.TemporaryDirectory(prefix="sportray-lifecycle-test-") as temporary:
            base = Path(temporary)
            home = base / "home"
            home.mkdir(mode=0o700)
            runtime = base / "runtime"
            runtime.mkdir(mode=0o700)
            config = base / "config"
            config.mkdir()
            for name in ("services", "model", "providers", "scripts"):
                shutil.copytree(ROOT / name, config / name)
            harness = (ROOT / "tests/runtime/service-lifecycle.qml").read_text()
            # The fixture is lintable in-tree, then relocates beside the copied
            # production services for this isolated real-Quickshell process.
            (config / "shell.qml").write_text(harness.replace(
                'import "../../services" as Services', 'import "services" as Services').replace(
                'import "../../model/', 'import "model/'))
            scripts = config / "scripts"
            provider_helper = NHL_SCORES_HELPER if alert_preferences else SLEEPING_HELPER
            (scripts / "provider-transport-helper.py").write_text(provider_helper)
            (scripts / "logo-image-helper.py").write_text(SLEEPING_HELPER)
            shutil.copy2(scripts / "settings-state-helper.py", scripts / "settings-state-real.py")
            (scripts / "settings-state-helper.py").write_text(SETTINGS_WRAPPER)
            (home / "control.json").write_text(json.dumps({"sequence": 0, "action": "inert"}))
            (home / "helper-mode.json").write_text("{}")
            environment = dict(os.environ)
            environment.update({
                "HOME": str(home), "XDG_RUNTIME_DIR": str(runtime),
                "XDG_CONFIG_HOME": str(home / ".config"),
                "XDG_CACHE_HOME": str(home / ".cache"),
                "XDG_STATE_HOME": str(home / ".local/state"),
                "QT_QPA_PLATFORM": "offscreen", "QT_QPA_PLATFORMTHEME": "",
                "QT_QUICK_CONTROLS_STYLE": "Basic", "QS_DISABLE_FILE_WATCHER": "1",
            })
            for name in ("DISPLAY", "WAYLAND_DISPLAY", "QS_CONFIG_NAME", "QS_MANIFEST"):
                environment.pop(name, None)
            captures = base / "captures"
            captures.mkdir()
            case = alert_preferences or ("stalled" if stalled else "normal")
            artifacts = NativeArtifacts(captures, subdirectory="service-lifecycle-" + case,
                                        log_name="runtime.log")
            evidence = {"schemaVersion": 1, "instrumentation": {
                "scripts/provider-transport-helper.py": "local NHL scores fixture" if alert_preferences
                    else "sleeping owned-process fixture",
                "scripts/logo-image-helper.py": "sleeping owned-process fixture",
                "scripts/settings-state-helper.py": "delay wrapper around copied production helper"},
                "productionSha256": {str(path.relative_to(ROOT)): hashlib.sha256(path.read_bytes()).hexdigest()
                    for directory in ("services", "model", "providers", "scripts")
                    for path in (ROOT / directory).rglob("*")
                    if path.is_file() and (path.suffix in (".qml", ".js", ".py") or path.name == "qmldir")},
                "stagedSha256": {str(path.relative_to(config)): hashlib.sha256(path.read_bytes()).hexdigest()
                    for directory in ("services", "model", "providers", "scripts")
                    for path in (config / directory).rglob("*")
                    if path.is_file() and (path.suffix in (".qml", ".js", ".py") or path.name == "qmldir")},
                "harnessOriginalSha256": hashlib.sha256(harness.encode()).hexdigest(),
                "harnessStagedSha256": hashlib.sha256((config / "shell.qml").read_bytes()).hexdigest()}
            artifacts.write_json("source-evidence.json", evidence)
            command = ["/usr/bin/quickshell", "-n", "--no-color", "-p", str(config)]
            metadata = {"schemaVersion": 1, "command": command, "status": "starting", "pid": None,
                        "startedAtUnixMs": int(time.time() * 1000)}
            artifacts.write_json("native-run.json", metadata)
            with artifacts.log_path.open("wb", buffering=0) as self.raw_log:
                process = subprocess.Popen(command,
                    env=environment, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
                metadata.update(status="running", pid=process.pid)
                artifacts.write_json("native-run.json", metadata)
                self.transcript = bytearray()
                self.pending = b""
                self.markers = []
                self.sequence = 0
                self.tracked = {}
                checks_passed = False
                try:
                    with selectors.DefaultSelector() as selector:
                        selector.register(process.stdout, selectors.EVENT_READ)
                        self.selector = selector
                        self.process = process
                        self.home = home
                        self.wait_marker("inert")
                        self.assertFalse((home / ".local/state/omarchy/settings").exists())
                        self.assert_no_children()
                        self.command("acquire", "ready")
                        self.command("release-one", "one-retained")
                        if alert_preferences == "team-alerts":
                            self.check_team_notification_pacing(artifacts)
                        elif alert_preferences == "quiet-hours":
                            self.check_quiet_hours_pacing(artifacts)
                        else:
                            self.check_worker_lifecycle(stalled)
                    checks_passed = True
                finally:
                    if process.poll() is None:
                        process.terminate()
                        try:
                            process.wait(timeout=2)
                        except subprocess.TimeoutExpired:
                            process.kill()
                    process.wait(timeout=2)
                    process.stdout.close()
                    metadata.update(status="finished" if checks_passed else "failed", checksPassed=checks_passed,
                                    returncode=process.returncode, finishedAtUnixMs=int(time.time() * 1000))
                    artifacts.write_json("native-run.json", metadata)

    def check_worker_lifecycle(self, stalled):
        self.command("work", "work-started")
        self.wait_helpers({"provider-transport-helper.py", "logo-image-helper.py"})
        self.mode(write=30 if stalled else 0.2)
        start = time.monotonic()
        self.command("release-stall" if stalled else "release-persist", "workers-stopped")
        self.wait_marker("drained")
        self.assertLess(time.monotonic() - start, 4.5)
        self.assert_helpers_stopped()
        self.assert_no_children()
        state_path = self.home / ".local/state/omarchy/settings/sportray.json"
        state = json.loads(state_path.read_text())
        self.assertEqual(state["ticker"]["speed"], "normal" if stalled else "fast")
        if not stalled:
            self.mode()
            self.command("acquire", "ready")
            self.command("release-one", "one-retained")
            self.mode(write=0.2)
            self.command("drain-reacquire", "reacquired")
            self.mode(read=0.2, write=0.2)
            self.command("release-read", "workers-stopped")
            self.wait_marker("read-drained")
            self.assert_helpers_stopped()
            self.assert_no_children()
            state = json.loads(state_path.read_text())
            self.assertEqual(state["ticker"]["speed"], "normal")
            self.mode()
        self.command("rapid", "rapid-stopped")
        self.assert_helpers_stopped()
        self.assert_no_children()

    def check_team_notification_pacing(self, artifacts):
        state_path = self.home / ".local/state/omarchy/settings/sportray.json"
        self.command("team-alerts-prepare", "team-alerts-prepare-done")
        before = json.loads(state_path.read_text())
        self.assertEqual(before["favoriteTeamIds"], ["nhl:6"])
        self.assertNotIn("teamNotifications", before)
        initial_helpers = self.collect_helpers()
        self.assertEqual([entry["kind"] for entry in initial_helpers], ["provider-transport-helper.py"])
        self.command("team-alerts-configure", "team-alerts-configure-done")
        configured = json.loads(state_path.read_text())
        self.assertEqual(configured.pop("teamNotifications"), {"nhl:6": {
            "gameStart": False, "scoreChange": True, "gameFinal": False,
            "pregameReminder": False, "closeGame": False}})
        self.assertEqual(configured, before)
        self.assertEqual(self.collect_helpers(), initial_helpers)
        self.command("team-alerts-reset", "team-alerts-reset-done")
        self.assertEqual(json.loads(state_path.read_text()), before)
        self.assertEqual(self.collect_helpers(), initial_helpers)
        artifacts.write_json("team-alerts-pacing.json", {"initialProviderLaunches": len(initial_helpers),
            "providerLaunchesDuringEdits": 0, "samePollingDeadline": True,
            "extraRefreshRequests": 0, "persistedAndReset": True})

    def check_quiet_hours_pacing(self, artifacts):
        self.command("team-alerts-prepare", "team-alerts-prepare-done")
        state_path = self.home / ".local/state/omarchy/settings/sportray.json"
        baseline = json.loads(state_path.read_text())
        self.assertNotIn("quietHours", baseline["notifications"])
        initial_helpers = self.collect_helpers()
        self.assertEqual([entry["kind"] for entry in initial_helpers], ["provider-transport-helper.py"])

        now = datetime.now()
        wall_minute = now.hour * 60 + now.minute
        start, end = (wall_minute - 360) % 1440, (wall_minute + 360) % 1440
        edited_end = (end + 30) % 1440
        for enabled, end_minutes in [(True, end), (True, edited_end), (False, edited_end), (True, edited_end)]:
            schedule = {"enabled": enabled, "startMinutes": start, "endMinutes": end_minutes}
            self.command("quiet-hours-edit", "quiet-hours-edit-done", **schedule)
            saved = json.loads(state_path.read_text())
            self.assertEqual(saved["notifications"].pop("quietHours"), schedule)
            self.assertEqual(saved, baseline)
            self.assertEqual(self.collect_helpers(), initial_helpers)

        fixture = json.loads((ROOT / "fixtures/globalcalendar/daily-nhl.json").read_text())["games"][0]
        fixture.update(gameState="LIVE", startTimeUTC=datetime.now(timezone.utc).isoformat())
        fixture["awayTeam"]["score"], fixture["homeTeam"]["score"] = 2, 1
        (self.home / "next-score.json").write_text(json.dumps(fixture))
        self.command("quiet-hours-due", "quiet-hours-due-done")
        launches = self.collect_helpers()
        self.assertEqual([entry["kind"] for entry in launches[len(initial_helpers):]],
                         ["provider-transport-helper.py"])
        artifacts.write_json("quiet-hours-pacing.json", {"initialProviderLaunches": len(initial_helpers),
            "providerLaunchesDuringEdits": 0, "extraRefreshRequests": 0, "samePollingDeadline": True,
            "providerLaunchesForDuePoll": len(launches) - len(initial_helpers), "liveScoreDuringQuietHours": [2, 1]})

    def mode(self, **values):
        (self.home / "helper-mode.json").write_text(json.dumps(values))

    def command(self, action, expected, **fields):
        self.sequence += 1
        path = self.home / "control.json"
        temporary = path.with_suffix(".next")
        temporary.write_text(json.dumps({"sequence": self.sequence, "action": action, **fields}))
        temporary.replace(path)
        self.wait_marker(expected)

    def read_output(self):
        if not self.selector.select(timeout=0.02):
            return
        chunk = os.read(self.process.stdout.fileno(), 65536)
        self.raw_log.write(chunk)
        self.raw_log.flush()
        self.assertTrue(chunk, self.transcript.decode(errors="replace"))
        self.transcript.extend(chunk)
        self.assertLess(len(self.transcript), 1024 * 1024)
        self.pending += chunk
        while b"\n" in self.pending:
            line, self.pending = self.pending.split(b"\n", 1)
            self.assertNotIn(b"LIFECYCLE_TEST FAIL", line, self.transcript.decode(errors="replace"))
            for forbidden in (b"TypeError:", b"ReferenceError:", b"Binding loop detected", b"Error loading configuration"):
                self.assertNotIn(forbidden, line, self.transcript.decode(errors="replace"))
            marker = line.partition(b"LIFECYCLE_TEST ")[2].strip().decode()
            if marker:
                self.markers.append(marker)

    def wait_marker(self, expected):
        deadline = time.monotonic() + 8
        while time.monotonic() < deadline:
            if expected in self.markers:
                self.markers.remove(expected)
                return
            self.read_output()
        self.fail("Missing " + expected + ":\n" + self.transcript.decode(errors="replace"))

    def collect_helpers(self):
        log = self.home / "helper-starts.jsonl"
        entries = [json.loads(line) for line in log.read_text().splitlines()] if log.exists() else []
        for entry in entries:
            pid = entry["pid"]
            if pid in self.tracked:
                continue
            try:
                stat = Path(f"/proc/{pid}/stat").read_bytes().rsplit(b")", 1)[1].split()
                self.tracked[pid] = stat[19]
            except FileNotFoundError:
                pass
        return entries

    def wait_helpers(self, kinds):
        deadline = time.monotonic() + 2
        while time.monotonic() < deadline:
            entries = self.collect_helpers()
            if kinds.issubset({entry["kind"] for entry in entries}):
                return
            self.read_output()
        self.fail("Fixture helpers did not start: " + str(entries))

    def assert_helpers_stopped(self):
        self.collect_helpers()
        deadline = time.monotonic() + 2
        while time.monotonic() < deadline:
            live = []
            for pid, start in self.tracked.items():
                try:
                    fields = Path(f"/proc/{pid}/stat").read_bytes().rsplit(b")", 1)[1].split()
                    if fields[19] == start:
                        live.append(pid)
                except FileNotFoundError:
                    pass
            if not live:
                return
            self.read_output()
        self.fail("Owned fixture helpers survive teardown: " + str(live))

    def assert_no_children(self):
        deadline = time.monotonic() + 2
        while time.monotonic() < deadline:
            children = Path(f"/proc/{self.process.pid}/task/{self.process.pid}/children").read_text().strip()
            if not children:
                return
            self.read_output()
        self.fail("Isolated shell retains child processes: " + children)


if __name__ == "__main__":
    unittest.main()
