"""Local provider and notification fixtures for the isolated service soak."""

from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import sys
import time


def append_event(kind, **details):
    with Path(os.environ["SOAK_EVENTS"]).open("a") as stream:
        stream.write(json.dumps({"kind": kind, "monotonic": time.monotonic(), **details}) + "\n")


def main():
    home = Path(os.environ["HOME"])
    phase = json.loads((home / "phase.json").read_text())
    if Path(sys.argv[0]).name == "soak-notification.py":
        headline = sys.argv[-8]
        notification = {"Sportray · Score change": "score", "Sportray · Final": "final"}.get(headline, "unexpected")
        details = {"description": sys.argv[-7]} if os.environ.get("SOAK_PROFILE") == "mixed" else {}
        append_event("notification", event=notification, phase=phase["name"], cycle=phase["cycle"], **details)
        return 0

    match = re.fullmatch(r"https://api-web\.nhle\.com/v1/score/(\d{4}-\d{2}-\d{2})", sys.argv[1])
    if match is None:
        raise ValueError("soak only admits the NHL daily score route")
    name, cycle = phase["name"], phase["cycle"]
    append_event("request-start", phase=name, cycle=cycle, pid=os.getpid())
    if name == "offline":
        print(json.dumps({"sportrayTransport": 1, "code": "offline", "status": 0, "retryAfterMs": 0}))
        append_event("request-finish", phase=name, cycle=cycle, pid=os.getpid(), outcome="offline")
        return 4

    day = match[1]
    games = []
    if name != "idle":
        game = json.loads((home / "game.json").read_text())
        change = home / f"live-{cycle}"
        score = 2 if change.exists() or name == "recovered" else 1
        if name == "live":
            change.touch()
        start = datetime.fromisoformat(day + "T06:00:00").astimezone(timezone.utc)
        game.update(id=2026020385 + cycle, gameDate=day, startTimeUTC=start.isoformat(),
                    gameState="FINAL" if name == "recovered" else "LIVE")
        game["awayTeam"]["score"] = score
        game["homeTeam"]["score"] = 1
        games.append(game)
    print(json.dumps({"currentDate": day, "games": games}))
    append_event("request-finish", phase=name, cycle=cycle, pid=os.getpid(), outcome="ok")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
