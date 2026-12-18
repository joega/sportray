#!/usr/bin/env python3
"""Measure the real Sportray service owners with isolated NHL and mixed-league replays in Quickshell."""

import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import shutil
import signal
import statistics
import subprocess
import tempfile
import time

from check import ROOT, atomic_json, source_snapshot, terminate_group
import mixed_soak


SHELL = Path("/usr/bin/quickshell")
PHASES = (("idle", 0.18), ("live", 0.32), ("offline", 0.27), ("recovered", 0.23))
BAD_LOG = ("SOAK_FAIL", "TypeError:", "ReferenceError:", "Binding loop detected",
           "Error loading configuration", "Unable to assign")


def stage(base, artifacts, profile):
    home, config, runtime = (base / name for name in ("home", "config", "runtime"))
    for path in (home, config, runtime):
        path.mkdir(mode=0o700)
    for directory in ("services", "model", "providers", "scripts"):
        shutil.copytree(ROOT / directory, config / directory, ignore=shutil.ignore_patterns("__pycache__"))
    harness = (ROOT / "tests/runtime/service-soak.qml").read_text()
    (config / "shell.qml").write_text(harness.replace('"../../services"', '"services"'))
    helper = ROOT / "tests/runtime/soak-helper.py"
    if profile == "mixed":
        mixed_soak.stage(home, config)
    else:
        shutil.copy2(helper, config / "scripts/provider-transport-helper.py")
    shutil.copy2(helper, config / "scripts/soak-notification.py")
    (config / "scripts/logo-image-helper.py").write_text("raise SystemExit(4)\n")
    notification = config / "model/NotificationModel.js"
    model = notification.read_text()
    executable = '"/usr/bin/busctl", "--user", "--timeout=5s", "--", "call",'
    if model.count(executable) != 1:
        raise ValueError("Notification executable boundary changed. Review the fixture adapter.")
    notification.write_text(model.replace(executable, '"/usr/bin/python3", '
        + json.dumps(str(config / "scripts/soak-notification.py")) + ","))
    seed = json.loads((ROOT / "fixtures/globalcalendar/daily-nhl.json").read_text())
    atomic_json(home / "game.json", seed["games"][0])
    state = home / ".local/state/omarchy/settings"
    state.mkdir(mode=0o700, parents=True)
    settings = state / "sportray.json"
    leagues = ["nhl", "nba", "nfl"] if profile == "mixed" else ["nhl"]
    favorites = ["nhl:54", "nba:25", "nfl:33"] if profile == "mixed" else ["nhl:54"]
    atomic_json(settings, {"schemaVersion": 2, "enabledLeagues": leagues,
        "followedLeagueIds": leagues, "favoriteTeamIds": favorites,
        "notifications": {"enabled": True, "gameStart": False, "scoreChange": True,
                          "gameFinal": True, "pregameReminder": False, "closeGame": False},
        "ticker": {"enabled": False, "position": "bottom", "speed": "normal"}})
    settings.chmod(0o600)
    atomic_json(home / "control.json", {"action": "sample", "sequence": 0})
    atomic_json(home / "phase.json", {"name": "steady" if profile == "mixed" else "idle", "cycle": 0})
    # Rotate the fixture's local clock to the morning so a normal run measures
    # one score date. Civil time changes require their own scenario.
    offset = (datetime.now(timezone.utc).hour - 6) % 24
    environment = {"HOME": str(home), "PATH": "/usr/bin:/bin", "TZ": f"SOAK{offset}",
        "XDG_RUNTIME_DIR": str(runtime), "XDG_CONFIG_HOME": str(home / ".config"),
        "XDG_STATE_HOME": str(home / ".local/state"), "XDG_CACHE_HOME": str(home / ".cache"),
        "XDG_DATA_HOME": str(home / ".local/share"), "QT_QPA_PLATFORM": "offscreen",
        "QT_QUICK_BACKEND": "software", "QS_DISABLE_FILE_WATCHER": "1",
        "SOAK_EVENTS": str(artifacts / "events.jsonl"), "SOAK_PROFILE": profile}
    return home, config, environment


def resources(pid):
    proc = Path("/proc") / str(pid)
    fields = (proc / "stat").read_text().rsplit(")", 1)[1].split()
    status = (proc / "status").read_text().splitlines()
    cpu_ticks = int(fields[11]) + int(fields[12])
    rss = next(int(line.split()[1]) for line in status if line.startswith("VmRSS:"))
    switches = sum(int(line.split()[1]) for line in status if line.startswith(
        ("voluntary_ctxt_switches:", "nonvoluntary_ctxt_switches:")))
    return {"cpuSeconds": cpu_ticks / os.sysconf("SC_CLK_TCK"), "rssKiB": rss,
            "mainThreadContextSwitches": switches}


class Soak:
    def __init__(self, home, artifacts, process):
        self.home = home
        self.artifacts = artifacts
        self.process = process
        self.sequence = 0
        self.started = time.monotonic()
        self.log = (artifacts / "quickshell.log").open()

    def command(self, action="sample", **fields):
        self.sequence += 1
        atomic_json(self.home / "control.json", {"sequence": self.sequence, "action": action, **fields})
        deadline = time.monotonic() + 8
        while time.monotonic() < deadline:
            for line in self.log:
                if any(marker in line for marker in BAD_LOG):
                    raise RuntimeError(line.strip())
                if "SOAK_SAMPLE " in line:
                    sample = json.loads(line.split("SOAK_SAMPLE ", 1)[1])
                    if sample["sequence"] == self.sequence:
                        return sample
            if self.process.poll() is not None:
                raise RuntimeError(f"Quickshell exited with {self.process.returncode}")
            time.sleep(0.025)
        raise RuntimeError(f"Quickshell did not acknowledge {action}")

    def events(self):
        path = self.artifacts / "events.jsonl"
        return [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []

    def measure(self, name, cycle, seconds, sample_seconds, begin=None):
        print(f"Measuring {name} for {seconds:g}s (cycle {cycle + 1})", flush=True)
        start = time.monotonic()
        first = resources(self.process.pid)
        if begin is not None:
            begin()
        samples = []
        while True:
            sample = self.command()
            now = time.monotonic()
            sample.update(resources(self.process.pid), phase=name, cycle=cycle,
                          monotonic=now, elapsedSeconds=round(now - self.started, 3))
            samples.append(sample)
            with (self.artifacts / "samples.jsonl").open("a") as stream:
                stream.write(json.dumps(sample) + "\n")
            if now >= start + seconds:
                break
            time.sleep(min(sample_seconds, start + seconds - now))
        last = samples[-1]
        elapsed = last["monotonic"] - start
        ages = [s["snapshotAgeMs"] for s in samples if s["snapshotAgeMs"] is not None]
        memory = [s["rssKiB"] for s in samples]
        events = [event for event in self.events() if start <= event["monotonic"] <= last["monotonic"]]
        return {"phase": name, "cycle": cycle, "samples": len(samples), "seconds": round(elapsed, 3),
            "meanCpuPercentOfOneCore": round(100 * (last["cpuSeconds"] - first["cpuSeconds"]) / elapsed, 4),
            "rssKiB": {"first": memory[0], "last": memory[-1], "median": statistics.median(memory), "peak": max(memory)},
            "mainThreadContextSwitchesPerSecond": round(
                (last["mainThreadContextSwitches"] - first["mainThreadContextSwitches"]) / elapsed, 3),
            "maxSnapshotAgeMs": max(ages, default=None),
            "requestStarts": sum(event["kind"] == "request-start" for event in events),
            "notificationStarts": sum(event["kind"] == "notification" for event in events),
            "finalState": last}


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def verify_phase(name, result):
    final = result["finalState"]
    if name == "idle":
        require(final["hasData"] and not final["status"] and not final["stale"], "idle did not settle with a known empty slate")
        require(result["requestStarts"] <= 2, "idle polling exceeded two requests")
    elif name == "live":
        require(final["status"] == "live" and final["score"] == 2 and not final["stale"], "live polling did not apply the score update")
    elif name == "offline":
        require(final["status"] == "live" and final["score"] == 2 and final["stale"] and final["error"],
                "offline phase did not retain and mark the live score")
    elif name == "recovered":
        require(final["status"] == "final" and not final["stale"] and not final["error"], "feed did not recover to a fresh final")
    else:
        require(final["widgets"] == 0 and not final["settingsPresent"], "last widget release retained its settings owner")
        require(result["requestStarts"] == 0 and result["notificationStarts"] == 0, "disabled service continued requesting or notifying")


def run_nhl(args, report, soak, home):
    artifacts = args.artifacts
    for cycle in range(args.cycles):
        for name, fraction in PHASES:
            def begin_phase():
                atomic_json(home / "phase.json", {"name": name, "cycle": cycle})
                if name == "idle" and cycle == 0:
                    soak.command("acquire")
                    return
                if name == "live":
                    soak.command("attach")
                if name == "offline":
                    soak.command("detach")
                soak.command("phase", open=name == "live")

            result = soak.measure(name, cycle, args.seconds * fraction / args.cycles,
                                  args.sample_seconds, begin_phase)
            report["phases"].append(result)
            atomic_json(artifacts / "summary.json", report)
            verify_phase(name, result)
    result = soak.measure("disabled", args.cycles - 1, 35, args.sample_seconds,
                          lambda: soak.command("disable"))
    report["phases"].append(result)
    verify_phase("disabled", result)
    events = soak.events()
    for cycle in range(args.cycles):
        alerts = [event["event"] for event in events if event["kind"] == "notification" and event["cycle"] == cycle]
        require(alerts == ["score", "final"], f"cycle {cycle + 1} delivered {alerts}, expected score and final")
    active = None
    for event in events:
        if event["kind"] == "request-start":
            require(active is None, "overlapping NHL provider helpers")
            active = event["pid"]
        elif event["kind"] == "request-finish":
            require(active == event["pid"], "provider finish did not match its request")
            active = None
    require(active is None, "a provider helper did not settle")


def run(args, report):
    artifacts = args.artifacts
    source = source_snapshot(ROOT)
    atomic_json(artifacts / "source.json", source)
    report["quickshell"] = subprocess.check_output([str(SHELL), "--version"], text=True, timeout=5).strip()
    report["sourceSha256"] = source["sha256"]
    with tempfile.TemporaryDirectory(prefix="sportray-soak-") as temporary:
        home, config, environment = stage(Path(temporary), artifacts, args.profile)
        report["timezone"] = environment["TZ"]
        atomic_json(artifacts / "summary.json", report)
        with (artifacts / "quickshell.log").open("wb") as output:
            process = subprocess.Popen([str(SHELL), "-n", "--no-color", "-p", str(config)],
                env=environment, stdout=output, stderr=subprocess.STDOUT, start_new_session=True)
            soak = Soak(home, artifacts, process)
            try:
                report["phases"].append(soak.measure("baseline", 0, 3, args.sample_seconds))
                require(not soak.events(), "inert service started work")
                if args.profile == "mixed":
                    mixed_soak.run(args, report, soak, require)
                else:
                    run_nhl(args, report, soak, home)
                require(source_snapshot(ROOT)["files"] == source["files"], "public source changed during the soak")
            finally:
                soak.log.close()
                terminate_group(process)
                process.wait(timeout=3)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--artifacts", type=Path, required=True, help="new directory outside the checkout")
    parser.add_argument("--profile", choices=("nhl", "mixed"), default="nhl",
                        help="fixture workload (default: nhl)")
    parser.add_argument("--seconds", type=int, default=28800, help="active workload duration (default: eight hours)")
    parser.add_argument("--cycles", type=int, choices=range(1, 9), default=2)
    parser.add_argument("--sample-seconds", type=int, choices=range(1, 61), default=15)
    args = parser.parse_args()
    if not 150 * args.cycles <= args.seconds <= 28800:
        parser.error("allow at least 150 seconds per cycle and at most eight hours")
    args.artifacts = args.artifacts.resolve()
    if args.artifacts.is_relative_to(ROOT) or args.artifacts.exists():
        parser.error("choose a new artifact directory outside the checkout")
    args.artifacts.mkdir(parents=True, mode=0o700)
    report = {"status": "running", "startedAt": datetime.now(timezone.utc).isoformat(),
              "profile": args.profile, "seconds": args.seconds, "cycles": args.cycles, "phases": []}

    def interrupted(_number, _frame):
        raise KeyboardInterrupt

    signal.signal(signal.SIGTERM, interrupted)
    try:
        run(args, report)
        report["status"] = "passed"
        return 0
    except KeyboardInterrupt:
        report["status"] = "interrupted"
        return 130
    except (OSError, ValueError, RuntimeError, subprocess.SubprocessError) as error:
        report.update(status="failed", error=str(error))
        return 1
    finally:
        report["finishedAt"] = datetime.now(timezone.utc).isoformat()
        atomic_json(args.artifacts / "summary.json", report)
        print(f"{report['status']}: {report.get('error', args.artifacts / 'summary.json')}", flush=True)


if __name__ == "__main__":
    raise SystemExit(main())
