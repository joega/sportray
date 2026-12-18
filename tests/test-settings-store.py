#!/usr/bin/python3
"""Exercise the installed real Quickshell Io boundary in an isolated test home."""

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


class SettingsStoreRuntimeTests(unittest.TestCase):
    def test_existing_parent_metadata_watcher_and_helper_reload(self):
        self.exercise_metadata_watcher(parent_exists=True)

    def test_first_install_metadata_watcher_and_helper_reload(self):
        self.exercise_metadata_watcher(parent_exists=False)

    def test_legacy_favorites_migrate_before_explicit_choice(self):
        self.exercise_metadata_watcher(parent_exists=True, favorite_migration=True)

    def test_team_notification_preferences_survive_restart(self):
        self.exercise_metadata_watcher(parent_exists=True, phases=("save-team-alerts", "reload-team-alerts"))

    def test_quiet_hours_survive_restart(self):
        self.exercise_metadata_watcher(parent_exists=True, phases=("save-quiet-hours", "reload-quiet-hours"))

    def exercise_metadata_watcher(self, parent_exists, favorite_migration=False, phases=()):
        with tempfile.TemporaryDirectory(prefix="sportray-settings-test-") as temporary:
            isolated = Path(temporary)
            fixture_home = isolated / "home"
            fixture_home.mkdir(mode=0o700)
            state_dir = fixture_home / ".local/state/omarchy/settings"
            # Both normal startup and a genuinely fresh settings hierarchy.
            # No owner state is copied; only the real helper may create it.
            if parent_exists:
                state_dir.mkdir(parents=True, mode=0o700)
            else:
                self.assertFalse(state_dir.exists())
            state_file = state_dir / "sportray.json"
            if favorite_migration:
                state_file.write_text(json.dumps({
                    "schemaVersion": 2, "enabledLeagues": ["nhl", "nfl", "nba", "mlb"],
                    "followedLeagueIds": ["mlb"], "favoriteTeamIds": ["nfl:6", "mlb:2", "nba:18"],
                    "notifications": {"enabled": True}, "transitionDedupe": {"schemaVersion": 1, "fingerprints": []},
                    "watchedGames": [],
                }))
            runtime_dir = isolated / "runtime"
            runtime_dir.mkdir(mode=0o700)
            config_dir = isolated / "config"
            (config_dir / "services").mkdir(parents=True)
            (config_dir / "scripts").mkdir()
            shutil.copy2(ROOT / "tests/runtime/settings-store.qml", config_dir / "shell.qml")
            shutil.copy2(ROOT / "services/SettingsStore.qml", config_dir / "services/SettingsStore.qml")
            shutil.copy2(ROOT / "scripts/settings-state-helper.py",
                config_dir / "scripts/settings-state-helper.py")
            shutil.copytree(ROOT / "model", config_dir / "model")
            environment = dict(os.environ)
            environment.update({
                "HOME": str(fixture_home), "XDG_RUNTIME_DIR": str(runtime_dir),
                "XDG_CONFIG_HOME": str(fixture_home / ".config"),
                "XDG_CACHE_HOME": str(fixture_home / ".cache"),
                "XDG_STATE_HOME": str(fixture_home / ".local/state"),
                "QT_QPA_PLATFORM": "offscreen", "QT_QPA_PLATFORMTHEME": "",
                "QT_QUICK_CONTROLS_STYLE": "Basic", "QS_DISABLE_FILE_WATCHER": "1",
                "SPORTRAY_TEST_FAVORITE_MIGRATION": "1" if favorite_migration else "",
            })
            for name in ("WAYLAND_DISPLAY", "DISPLAY", "QS_CONFIG_NAME", "QS_MANIFEST"):
                environment.pop(name, None)
            command = ["/usr/bin/quickshell", "-n", "--no-color", "-p",
                str(config_dir)]
            captures = isolated / "captures"
            captures.mkdir()
            case = ("favorite-migration" if favorite_migration
                    else "existing-parent" if parent_exists else "first-install")
            if phases:
                for phase in phases:
                    environment["SPORTRAY_TEST_SETTINGS_PHASE"] = phase
                    self.run_native_case(command, state_file, environment, config_dir, captures, phase, False)
            else:
                self.run_native_case(command, state_file, environment, config_dir, captures, case, favorite_migration)

    def run_native_case(self, command, state_file, environment, config_dir, captures, case, favorite_migration):
        artifacts = NativeArtifacts(captures, subdirectory="settings-store-" + case,
            log_name="runtime.log")
        artifacts.write_json("source-evidence.json", {"schemaVersion": 1,
            "productionSha256": {str(path.relative_to(ROOT)): hashlib.sha256(path.read_bytes()).hexdigest()
                for path in [ROOT / "services/SettingsStore.qml", ROOT / "scripts/settings-state-helper.py",
                             *list((ROOT / "model").glob("*.js"))]},
            "stagedSha256": {str(path.relative_to(config_dir)): hashlib.sha256(path.read_bytes()).hexdigest()
                for path in [config_dir / "services/SettingsStore.qml", config_dir / "scripts/settings-state-helper.py",
                             *list((config_dir / "model").glob("*.js"))]},
            "harnessSha256": hashlib.sha256((config_dir / "shell.qml").read_bytes()).hexdigest()})
        metadata = {"schemaVersion": 1, "command": command, "status": "starting", "pid": None,
                    "startedAtUnixMs": int(time.time() * 1000)}
        artifacts.write_json("native-run.json", metadata)
        with artifacts.log_path.open("wb", buffering=0) as raw_log:
            process = subprocess.Popen(command, env=environment,
                stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
            metadata.update(status="running", pid=process.pid)
            artifacts.write_json("native-run.json", metadata)
            checks_passed = False
            try:
                self.observe(process, state_file, environment, raw_log, favorite_migration)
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

    def observe(self, process, state_file, environment, raw_log, favorite_migration):
        transcript = bytearray()
        pending = b""
        stages = []
        deadline = time.monotonic() + 12
        with selectors.DefaultSelector() as selector:
            selector.register(process.stdout, selectors.EVENT_READ)
            while time.monotonic() < deadline:
                if not selector.select(timeout=0.1):
                    continue
                chunk = os.read(process.stdout.fileno(), 65536)
                raw_log.write(chunk)
                raw_log.flush()
                if not chunk:
                    break
                transcript.extend(chunk)
                self.assertLess(len(transcript), 1024 * 1024, "test output exceeded cap")
                pending += chunk
                while b"\n" in pending:
                    line, pending = pending.split(b"\n", 1)
                    self.assertNotIn(b"SETTINGS_TEST FAIL", line, transcript.decode(errors="replace"))
                    marker = line.partition(b"SETTINGS_TEST ")[2].strip().decode()
                    if favorite_migration and marker == "favorite-migration":
                        state = json.loads(state_file.read_text())
                        self.assertEqual(state["schemaVersion"], 3)
                        self.assertEqual(state["favoriteTeamIds"], ["mlb:2", "nfl:3"])
                        self.assertEqual(state["favoriteTeamReviewIds"], ["nba:18"])
                        self.assertEqual(state["followedLeagueIds"], ["mlb"])
                        self.assertTrue(state["notifications"]["enabled"])
                        return
                    phase = environment.get("SPORTRAY_TEST_SETTINGS_PHASE")
                    if marker == "team-alerts-saved" and phase == "save-team-alerts":
                        state = json.loads(state_file.read_text())
                        self.assertEqual(state["favoriteTeamIds"], ["nhl:6"])
                        self.assertEqual(state["teamNotifications"], {"nhl:6": {
                            "gameStart": False, "scoreChange": True, "gameFinal": True,
                            "pregameReminder": False, "closeGame": False,
                        }})
                        self.assertFalse(state["notifications"]["scoreChange"])
                        return
                    if marker == "team-alerts-reset" and phase == "reload-team-alerts":
                        state = json.loads(state_file.read_text())
                        self.assertEqual(state["favoriteTeamIds"], ["nhl:6"])
                        self.assertNotIn("teamNotifications", state)
                        self.assertTrue(state["notifications"]["gameFinal"])
                        self.assertFalse(state["notifications"]["scoreChange"])
                        return
                    if (marker, phase) in (("quiet-hours-saved", "save-quiet-hours"),
                                           ("quiet-hours-disabled", "reload-quiet-hours")):
                        state = json.loads(state_file.read_text())
                        self.assertEqual(state["notifications"]["quietHours"], {
                            "enabled": phase == "save-quiet-hours", "startMinutes": 1350, "endMinutes": 390,
                        })
                        self.assertTrue(state["notifications"]["gameFinal"])
                        return
                    if marker not in ("created", "atomic", "changed", "PASS"):
                        continue
                    stages.append(marker)
                    if marker == "PASS":
                        self.assertEqual(stages, ["created", "atomic", "changed", "PASS"])
                        return
                    previous = state_file.read_bytes()
                    state = json.loads(previous)
                    state["ticker"]["speed"] = {
                        "created": "slow", "atomic": "fast", "changed": "normal"
                    }[marker]
                    raw = json.dumps(state) + "\n"
                    if marker == "atomic":
                        # Slow -> fast has equal length. Do not truncate and
                        # briefly expose an empty document to the live watcher.
                        payload = raw.encode()
                        self.assertEqual(len(payload), len(previous))
                        fd = os.open(state_file, os.O_WRONLY)
                        try:
                            self.assertEqual(os.pwrite(fd, payload, 0), len(payload))
                            os.fsync(fd)
                        finally:
                            os.close(fd)
                    else:
                        # Exercise real descriptor-bound atomic publication.
                        result = subprocess.run(["/usr/bin/python3", "-I", "-S",
                            str(ROOT / "scripts/settings-state-helper.py"),
                            "write", "--data", raw], env=environment, timeout=2,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                        self.assertEqual(result.returncode, 0)
        self.fail("real SettingsStore test incomplete:\n" + transcript.decode(errors="replace"))


if __name__ == "__main__":
    unittest.main()
