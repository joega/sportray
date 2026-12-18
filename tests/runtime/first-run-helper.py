"""Serve local scoreboard and logo responses to the clean-profile UI fixture."""

import copy
from datetime import date
import json
import os
from pathlib import Path
import re
import sys


FIXTURES = Path(os.environ["SPORTRAY_FIRST_RUN_DIR"])


def record(kind, **fields):
    with (FIXTURES / "first-run-requests.jsonl").open("a") as output:
        output.write(json.dumps(dict(kind=kind, **fields)) + "\n")


def scoreboard(url):
    nhl = re.fullmatch(r"https://api-web\.nhle\.com/v1/score/(\d{4}-\d{2}-\d{2})", url)
    nba = re.fullmatch(r"https://site\.api\.espn\.com/apis/site/v2/sports/basketball/nba/scoreboard\?dates=(\d{8})", url)
    if nhl:
        record("score", league="nhl", day=nhl[1])
        print(json.dumps({"currentDate": nhl[1], "games": []}))
        return 0
    if not nba:
        record("unexpected", url=url)
        return 4

    day = date.fromisoformat(nba[1])
    record("score", league="nba", day=day.isoformat())
    age = (date.today() - day).days
    if age >= 2:
        print(json.dumps({"sportrayTransport": 1, "code": "offline", "status": 0, "retryAfterMs": 0}))
        return 4
    fixture = json.loads((FIXTURES / "first-run-nba.json").read_text())
    source = next(game for game in fixture["events"] if game["id"] == "401909315")
    fixture["events"] = []
    if age == 0:
        for index in range(12):
            game = copy.deepcopy(source)
            start = f"{day.isoformat()}T{17 + index // 2:02}:{(index % 2) * 30:02}Z"
            game.update(id=str(int(source["id"]) + index), date=start)
            game["competitions"][0].update(id=game["id"], date=start)
            fixture["events"].append(game)
    print(json.dumps(fixture))
    return 0


if Path(__file__).name == "logo-image-helper.py":
    if len(sys.argv) != 3 or sys.argv[1] != "--warm":
        raise SystemExit(2)
    record("logo", url=sys.argv[2])
    # Use a local one-pixel PNG so the real image store can settle its queue.
    print("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgaPgPAAIDAYAkYfWXAAAAAElFTkSuQmCC")
else:
    raise SystemExit(scoreboard(sys.argv[1]))
