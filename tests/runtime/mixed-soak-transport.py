"""Serve local HTTPS fixtures below the real transport and host pacing boundary."""
from datetime import datetime, timezone
import http.client
import io
import json
import os
from pathlib import Path
import re
import runpy
import sys
import time
from urllib.parse import urlsplit


HOME = Path(os.environ["HOME"])
SCOREBOARD_ROUTES = {
    "api-web.nhle.com": (r"/v1/score/(\d{4}-\d{2}-\d{2})", "nhl"),
    "site.api.espn.com": (r"/apis/site/v2/sports/(football/nfl|basketball/nba)/scoreboard\?dates=(\d{8})", None),
}
SCORE = {
    "steady": (1, 91, 14), "muted": (2, 93, 17), "unmuted": (2, 93, 17),
    "cooldown": (3, 95, 20), "recovered": (3, 95, 20), "final": (3, 95, 20),
}


def trace(kind, **fields):
    entry = {"kind": kind, "monotonic": time.monotonic(), "pid": os.getpid(), **fields}
    with open(os.environ["SOAK_EVENTS"], "a", encoding="utf-8") as stream:
        stream.write(json.dumps(entry) + "\n")


def raw_body(league, day, phase, cycle):
    game = json.loads((HOME / f"seed-{league}.json").read_text())
    start = datetime.fromisoformat(day + "T06:00:00").astimezone(timezone.utc).isoformat()
    score = SCORE[phase][("nhl", "nba", "nfl").index(league)]
    final = phase == "final"
    if league == "nhl":
        game.update(id=game["id"] + cycle, gameDate=day, startTimeUTC=start,
                    gameState="FINAL" if final else "LIVE")
        game["awayTeam"]["score"] = score
        game["homeTeam"]["score"] = 1
        return {"currentDate": day, "games": [game]}

    game.update(id=str(int(game["id"]) + cycle), date=start)
    competition = game["competitions"][0]
    competition["id"] = game["id"]
    if final:
        competition["status"]["type"].update(state="post", completed=True, name="STATUS_FINAL",
                                             detail="Final", shortDetail="Final")
    away = next(team for team in competition["competitors"] if team["homeAway"] == "away")
    away["score"] = str(score)
    return {"events": [game]}


class FixtureResponse:
    def __init__(self, status, body):
        self.status = status
        self.body = io.BytesIO(body)
        self.fields = {"Content-Length": str(len(body)), "Retry-After": "60"}

    def getheader(self, key):
        return self.fields.get(key)

    def read(self, length):
        return self.body.read(length)


class FixtureConnection:
    def __init__(self, host, *, port, timeout):
        self.host = host
        self.fields = None
        if host not in SCOREBOARD_ROUTES or port != 443 or timeout <= 0:
            trace("unexpected-request", host=host)
            raise RuntimeError("unknown mixed soak transport host")

    def request(self, method, path, *, headers):
        pattern, league = SCOREBOARD_ROUTES[self.host]
        match = re.fullmatch(pattern, path)
        if method != "GET" or not match or headers.get("Accept") != "application/json":
            trace("unexpected-request", host=self.host, path=path)
            raise RuntimeError("unknown mixed soak score route")
        if league is None:
            league = match[1].rsplit("/", 1)[1]
            day = datetime.strptime(match[2], "%Y%m%d").date().isoformat()
        else:
            day = match[1]
        control = json.loads((HOME / "phase.json").read_text())
        name, cycle = control["name"], control["cycle"]
        self.fields = {"host": self.host, "league": league, "phase": name, "cycle": cycle}
        trace("request-start", **self.fields)
        self.status = 200
        if name == "cooldown" and league in ("nba", "nfl"):
            marker = HOME / f"rate-limited-{cycle}"
            try:
                # The copied production host lock is held across this boundary.
                marker.touch(exist_ok=False)
            except FileExistsError:
                pass
            else:
                self.status = 429
        if self.status == 200:
            self.body = json.dumps(raw_body(league, day, name, cycle)).encode()
        else:
            self.body = b""

    def getresponse(self):
        time.sleep(0.12)
        return FixtureResponse(self.status, self.body)

    def close(self):
        if self.fields is not None:
            trace("request-finish", **self.fields, status=self.status)


def main():
    # Replace the socket factory in this fixture process only. The copied
    # production main function still owns URL admission, bounds and pacing.
    http.client.HTTPSConnection = FixtureConnection
    url = urlsplit(sys.argv[1])
    phase = json.loads((HOME / "phase.json").read_text())
    fields = {"host": url.hostname, "phase": phase["name"], "cycle": phase["cycle"]}
    trace("attempt-start", **fields)
    exit_code = 1
    try:
        runpy.run_path(str(Path(__file__).with_name("production-transport.py")), run_name="__main__")
        exit_code = 0
    except SystemExit as error:
        exit_code = error.code
        raise
    finally:
        trace("attempt-finish", **fields, exitCode=exit_code)


if __name__ == "__main__":
    main()
