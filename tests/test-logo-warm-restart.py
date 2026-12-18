#!/usr/bin/python3
"""Verify a persistent logo cache using two isolated Quickshell processes."""

from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import shutil
import tempfile
import unittest

from native_test_artifacts import NativeArtifacts


ROOT = Path(__file__).resolve().parent.parent
FIXTURES = ROOT / "tests" / "runtime"
QUICKSHELL = "/usr/bin/quickshell"
LOGO_BASE = "https://a.espncdn.com/i/teamlogos/nhl/500/"
REFERENCE = ("services/SportrayService.qml", "services/LogoImageStore.qml",
             "services/FetchService.qml", "services/PollScheduler.qml",
             "services/NotificationService.qml", "model/AssetUrlPolicy.js",
             "model/LogoWarmPlan.js", "model/TicketPresentation.js", "scripts/provider-pacing.py")


class LogoWarmRestartTests(unittest.TestCase):
    def test_warm_restart_uses_cached_logos_while_live_polls_and_alerts_continue(self):
        with tempfile.TemporaryDirectory(prefix="sportray-logo-restart-") as temporary:
            base = Path(temporary)
            home, config, runtime, captures = (base / name for name in ("home", "config", "runtime", "captures"))
            for directory in (home, config, runtime, captures):
                directory.mkdir(mode=0o700)
            events = home / "events.jsonl"
            fixture = FIXTURES / "logo-warm-restart-helper.py"
            self.stage(config, home, fixture)
            # Keep both shell processes on one fixture date regardless of the
            # host clock's proximity to midnight.
            offset = (datetime.now(timezone.utc).hour - 6) % 24
            environment = {"HOME": str(home), "PATH": "/usr/bin:/bin", "TZ": f"LOGO{offset}",
                           "XDG_RUNTIME_DIR": str(runtime), "XDG_CONFIG_HOME": str(home / ".config"),
                           "XDG_STATE_HOME": str(home / ".local/state"), "XDG_CACHE_HOME": str(home / ".cache"),
                           "XDG_DATA_HOME": str(home / ".local/share"), "QT_QPA_PLATFORM": "offscreen",
                           "QT_QUICK_BACKEND": "software", "QS_DISABLE_FILE_WATCHER": "1",
                           "DBUS_SESSION_BUS_ADDRESS": "unix:path=" + str(runtime / "absent-bus"),
                           "SPORTRAY_LOGO_TEST_EVENTS": str(events)}
            baselines = {}
            for phase, timeout in (("cold", 15), ("warm", 65)):
                artifacts = NativeArtifacts(captures, subdirectory="logo-warm-restart-" + phase,
                                            log_name="quickshell.log")
                expected = {name: hashlib.sha256((ROOT / name).read_bytes()).hexdigest() for name in REFERENCE}
                self.assertEqual(expected, {name: hashlib.sha256((config / name).read_bytes()).hexdigest()
                                            for name in REFERENCE})
                self.assertEqual((ROOT / "scripts/logo-image-helper.py").read_bytes(),
                                 (config / "scripts/logo-image-real.py").read_bytes())
                artifacts.write_json("source-evidence.json", {"phase": phase, "productionSha256": expected,
                    "copiedLogoHelperSha256": hashlib.sha256((config / "scripts/logo-image-real.py").read_bytes()).hexdigest(),
                    "instrumentation": "Local NHL transport and notification sender. The real logo helper uses a fake HTTPS connection."})
                try:
                    run = artifacts.run([QUICKSHELL, "-n", "--no-color", "-p", str(config)],
                        env={**environment, "SPORTRAY_LOGO_TEST_PHASE": phase}, timeout=timeout)
                finally:
                    artifacts.preserve_file(events)
                log = artifacts.transcript
                self.assertEqual(run.returncode, 0, log)
                for forbidden in ("LOGO_RESTART_FAIL", "TypeError:", "ReferenceError:", "Binding loop detected",
                                  "Error loading configuration", "Sportray notification helper failed"):
                    self.assertNotIn(forbidden, log)
                record = self.parse_baseline(log)
                self.assertEqual(record["cadence"], "panel-live")
                self.assertEqual(record["beforeLogoLookups"], record["afterLogoLookups"])
                baselines[phase] = record
                artifacts.write_json("score-baseline.json", record)
                if phase == "warm":
                    self.assertIn("LOGO_RESTART_FRESH_SCORE", log)
            self.assertEqual(baselines["cold"]["logoSources"], baselines["warm"]["logoSources"])
            protocol = [json.loads(line) for line in events.read_text().splitlines()]
            self.assert_protocol(protocol, baselines)

    def stage(self, config, home, fixture):
        for directory in ("services", "model", "providers", "scripts"):
            shutil.copytree(ROOT / directory, config / directory, ignore=shutil.ignore_patterns("__pycache__"))
        settings_dir = home / ".local/state/omarchy/settings"
        settings_dir.mkdir(parents=True, mode=0o700)
        settings = settings_dir / "sportray.json"
        settings.write_text(json.dumps({"schemaVersion": 3, "enabledLeagues": ["nhl"],
            "followedLeagueIds": ["nhl"], "favoriteTeamIds": ["nhl:54"], "favoriteTeamReviewIds": [],
            "notifications": {"enabled": True, "gameStart": False, "scoreChange": True,
                "gameFinal": False, "closeGame": False, "pregameReminder": False},
            "ticker": {"enabled": True, "position": "bottom", "speed": "normal"}}))
        settings.chmod(0o600)
        game = json.loads((ROOT / "fixtures/globalcalendar/daily-nhl.json").read_text())["games"][0]
        (home / "logo-warm-restart-game.json").write_text(json.dumps(game))
        harness = (FIXTURES / "logo-warm-restart.qml").read_text().replace('"../../services"', '"services"')
        (config / "shell.qml").write_text(harness)
        scripts = config / "scripts"
        (scripts / "logo-image-helper.py").rename(scripts / "logo-image-real.py")
        for name in ("logo-image-helper.py", "provider-transport-helper.py", "logo-test-notification.py"):
            shutil.copy2(fixture, scripts / name)
        notification_model = config / "model/NotificationModel.js"
        source = notification_model.read_text()
        sender = '"/usr/bin/busctl", "--user", "--timeout=5s", "--", "call",'
        self.assertEqual(source.count(sender), 1)
        replacement = '"/usr/bin/python3", ' + json.dumps(str(scripts / "logo-test-notification.py")) + ','
        notification_model.write_text(source.replace(sender, replacement))

    def parse_baseline(self, transcript):
        prefix = "LOGO_RESTART_BASELINE "
        rows = [json.loads(line.split(prefix, 1)[1]) for line in transcript.splitlines() if prefix in line]
        self.assertEqual(len(rows), 1, transcript)
        self.assertEqual(len(set(rows[0]["logoSources"])), 2)
        self.assertTrue(all(source.startswith("data:image/png;base64,") for source in rows[0]["logoSources"]))
        return rows[0]

    def assert_protocol(self, protocol, baselines):
        def events(phase, kind):
            return [event for event in protocol if (event["phase"], event["kind"]) == (phase, kind)]

        for phase in ("cold", "warm"):
            self.assertCountEqual([entry["url"] for entry in events(phase, "logo-helper")],
                                  [LOGO_BASE + "vgk.png", LOGO_BASE + "edm.png"])
        self.assertCountEqual([entry["path"] for entry in events("cold", "logo-download")],
                              ["/i/teamlogos/nhl/500/vgk.png", "/i/teamlogos/nhl/500/edm.png"])
        self.assertEqual(events("warm", "logo-download"), [])
        self.assertEqual([entry["goals"] for entry in events("cold", "score-poll")], [1])
        self.assertEqual(events("cold", "notification"), [])
        polls = events("warm", "score-poll")
        self.assertEqual([entry["goals"] for entry in polls], [1, 1, 2])
        expected = baselines["warm"]["intervalMs"] / 1000
        for previous, following in zip(polls, polls[1:]):
            self.assertAlmostEqual(following["time"] - previous["time"], expected, delta=3)
        alerts = events("warm", "notification")
        self.assertEqual(len(alerts), 1)
        self.assertEqual(alerts[0]["summary"], "Sportray · Score change")
        self.assertIn("2–1", alerts[0]["body"])
        self.assertGreaterEqual(alerts[0]["time"], polls[-1]["time"])


if __name__ == "__main__":
    unittest.main()
