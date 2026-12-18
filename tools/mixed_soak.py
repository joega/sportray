"""Mixed NHL, NBA and NFL workload and acceptance checks for the service soak."""

from collections import Counter, defaultdict
import json
import math
import shutil
import statistics
import time

from check import ROOT, atomic_json


HOSTS = {"nhl": "api-web.nhle.com", "nba": "site.api.espn.com", "nfl": "site.api.espn.com"}
AWAY = {"nhl": "VGK", "nba": "OKC", "nfl": "ARI"}
SCHEDULE = (("steady", 10), ("muted", 10), ("unmuted", 8), ("cooldown", 40),
            ("recovered", 70), ("final", 12))


def stage(home, config):
    scripts = config / "scripts"
    (scripts / "provider-transport-helper.py").rename(scripts / "production-transport.py")
    shutil.copy2(ROOT / "tests/runtime/mixed-soak-transport.py", scripts / "provider-transport-helper.py")
    # This workload covers delivery and dedupe with the local sender. The
    # separate private-bus check owns notification action listeners.
    (scripts / "notification-action-listener.py").write_text('print("unavailable", flush=True)\n')
    nhl = json.loads((ROOT / "fixtures/globalcalendar/daily-nhl.json").read_text())["games"][0]
    atomic_json(home / "seed-nhl.json", nhl)
    for league in ("nba", "nfl"):
        seed = json.loads((ROOT / f"fixtures/espn/raw/{league}-live.json").read_text())["events"][0]
        atomic_json(home / f"seed-{league}.json", seed)


def verify_snapshot(name, result, require):
    final = result["finalState"]
    states = {state["id"]: state for state in final["leagues"]}
    if name == "disabled":
        require(final["widgets"] == 0 and not final["settingsPresent"] and not states,
                "mixed soak retained a service after disabling")
        require(result["requestStarts"] == result["notificationStarts"] == 0,
                "disabled mixed service continued requesting or notifying")
        return
    require(set(states) == set(HOSTS), f"{name}: enabled league snapshots differ: {states}")
    require(final["quiet"] == (name == "muted"), f"{name}: unexpected quiet hours state")
    expected = {
        "steady": (1, 91, 14), "muted": (2, 93, 17), "unmuted": (2, 93, 17),
        "cooldown": (3, 93, 17), "recovered": (3, 95, 20), "final": (3, 95, 20),
    }
    for league, score in zip(HOSTS, expected[name]):
        state = states[league]
        stale = name == "cooldown" and league != "nhl"
        require(state["hasData"] and state["score"] == score
                and state["status"] == ("final" if name == "final" else "live")
                and state["stale"] == stale and state["error"] == ("rate-limited" if stale else ""),
                f"{name}: unexpected {league} snapshot {state}")


def timing(values):
    return {"count": len(values), "min": round(min(values), 3), "median": round(statistics.median(values), 3),
            "max": round(max(values), 3), "total": round(sum(values), 3)}


def verify_trace(events, cycles, require):
    active, released, counts = {}, {}, Counter()
    attempted = {}
    helper_times, wire_times, host_gaps = defaultdict(list), defaultdict(list), defaultdict(list)
    limited, resumes = {}, {}
    starts, notices = [], []
    for event in events:
        kind = event["kind"]
        if kind == "notification":
            notices.append(event)
            continue
        host, when, pid = event.get("host"), event["monotonic"], event.get("pid")
        if kind == "attempt-start":
            require(pid not in attempted, f"duplicate fixture helper attempt {event}")
            attempted[pid] = event
            continue
        if kind == "attempt-finish":
            earlier = attempted.pop(pid, None)
            require(earlier and earlier["host"] == host and event["exitCode"] in (0, 4),
                    f"unexpected fixture helper completion {event}")
            helper_times[host].append(when - earlier["monotonic"])
            continue
        require(kind in ("request-start", "request-finish"), f"unexpected mixed fixture event {event}")
        require(HOSTS[event["league"]] == host, f"fixture route escaped its provider host: {event}")
        if kind == "request-start":
            require(host not in active and pid in attempted, f"overlapping or untracked mixed helper for {host}")
            prior = released.get(host)
            if prior:
                gap = when - prior["monotonic"]
                paused = prior["status"] == 429
                require(gap >= (60 if paused else 3), f"provider deadline bypassed for {host}")
                host_gaps[host].append(gap)
                if paused:
                    resumes[prior["cycle"]] = round(gap, 3)
            active[host] = event
            starts.append(event)
            counts[event["league"]] += 1
        else:
            earlier = active.pop(host, None)
            require(earlier and earlier["pid"] == pid and event["status"] in (200, 429),
                    f"unexpected fixture request completion {event}")
            wire_times[event["league"]].append(when - earlier["monotonic"])
            if event["status"] == 429:
                key = event["cycle"]
                require(key not in limited and host == HOSTS["nba"], f"unexpected rate limit: {event}")
                limited[key] = when
            released[host] = event
    require(not active and not attempted, "mixed helpers did not settle")
    require(set(resumes) == set(limited), "a paused provider did not resume")
    require(len(limited) == cycles, "mixed fixture did not exercise a 429 in every cycle")
    for cycle, when in limited.items():
        require(any(event["league"] == "nhl" and event["cycle"] == cycle
                    and when < event["monotonic"] < when + 60 for event in starts),
                f"cycle {cycle + 1} had no NHL progress during ESPN cooldown")
        expected = Counter({("cooldown", "VGK", "score"): 1,
            ("recovered", "OKC", "score"): 1, ("recovered", "ARI", "score"): 1,
            **{("final", team, "final"): 1 for team in AWAY.values()}})
        actual = Counter((event["phase"], event["description"].split(" ", 1)[0], event["event"])
                         for event in notices if event["cycle"] == cycle)
        require(actual == expected, f"cycle {cycle + 1} delivered {dict(actual)}, expected {dict(expected)}")
    return {"requestsByLeague": dict(counts), "rateLimits": len(limited), "deliveredAlerts": len(notices),
            "wireWallSecondsByLeague": {key: timing(values) for key, values in wire_times.items()},
            "helperWallSecondsByHost": {key: timing(values) for key, values in helper_times.items()},
            "completionGapSecondsByHost": {key: timing(values) for key, values in host_gaps.items()},
            "rateLimitResumeSecondsByCycle": resumes}


def recovered_evidence(phases, events, require):
    evidence = []
    for result in phases:
        if result["phase"] != "recovered":
            continue
        cycle = result["cycle"]
        counts = Counter(row["league"] for row in events if row["kind"] == "request-start"
                         and row["cycle"] == cycle and row["phase"] == "recovered")
        # With the popup open and live games on every league, a 20s period is
        # the fastest ordinary cadence. Leave two requests for phase-edge and
        # cooldown recovery effects, which do not steady-state poll.
        ceiling = math.ceil(result["seconds"] / 20) + 2
        require(set(counts) == set(HOSTS) and max(counts.values()) <= ceiling,
                f"recovered cycle {cycle + 1} requests exceeded {ceiling} per league: {counts}")
        row = {key: result[key] for key in ("cycle", "seconds", "meanCpuPercentOfOneCore",
               "rssKiB", "mainThreadContextSwitchesPerSecond", "maxSnapshotAgeMs")}
        row.update(requestsByLeague=dict(counts), requestCeilingPerLeague=ceiling)
        evidence.append(row)
    return evidence


def run(args, report, soak, require):
    def phase(name, cycle, duration, begin):
        result = soak.measure(name, cycle, duration, args.sample_seconds, begin)
        report["phases"].append(result)
        atomic_json(args.artifacts / "summary.json", report)
        verify_snapshot(name, result, require)

    for cycle in range(args.cycles):
        for name, duration in SCHEDULE:
            if name == "recovered":
                duration += args.seconds / args.cycles - sum(seconds for _, seconds in SCHEDULE)

            def begin():
                atomic_json(soak.home / "phase.json", {"name": name, "cycle": cycle})
                if name == "steady" and cycle == 0:
                    soak.command("acquire", open=True)
                elif name == "muted":
                    soak.command("phase", open=True, quiet=True)
                elif name == "unmuted":
                    soak.command("phase", open=True, quiet=False)
                elif name == "recovered":
                    soak.command("phase", open=True, refresh=False)
                else:
                    soak.command("phase", open=True)
                if name == "cooldown":
                    # Refresh again while the ESPN host is paused. NHL can
                    # continue and the production transport must deny ESPN.
                    time.sleep(8)
                    soak.command("phase", open=True)

            phase(name, cycle, duration, begin)
    phase("disabled", args.cycles - 1, 35, lambda: soak.command("disable"))
    events = soak.events()
    report["mixedEvidence"] = verify_trace(events, args.cycles, require)
    report["mixedEvidence"]["recoveredResourcesByCycle"] = recovered_evidence(report["phases"], events, require)
