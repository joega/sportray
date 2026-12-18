"""Isolated helper boundaries for the installed-Quickshell restart fixture."""

from datetime import datetime, timezone
import http.client
import io
import json
import os
from pathlib import Path
import re
import runpy
import struct
import sys
import time
import zlib


EVENTS = Path(os.environ["SPORTRAY_LOGO_TEST_EVENTS"])
PHASE = os.environ["SPORTRAY_LOGO_TEST_PHASE"]
LOGO_PATHS = ("/i/teamlogos/nhl/500/vgk.png", "/i/teamlogos/nhl/500/edm.png")


def record(kind, **fields):
    with EVENTS.open("a") as output:
        output.write(json.dumps(dict(kind=kind, phase=PHASE, time=time.monotonic(), **fields)) + "\n")


def png(rgb):
    def chunk(kind, data):
        return (struct.pack(">I", len(data)) + kind + data
                + struct.pack(">I", zlib.crc32(kind + data)))

    return (b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(b"\x00" + rgb)) + chunk(b"IEND", b""))


class LocalLogoResponse(io.BytesIO):
    status = 200
    fp = None

    def getheader(self, name):
        return str(self.getbuffer().nbytes) if name == "Content-Length" else None


class LocalLogoConnection:
    def __init__(self, host, *, port, timeout):
        if host != "a.espncdn.com" or port != 443 or timeout <= 0:
            raise ValueError("unexpected fixture logo host")
        self.response = None

    def request(self, method, path, *, headers):
        record("logo-download", path=path)
        if method != "GET" or path not in LOGO_PATHS:
            raise ValueError("unexpected fixture logo URL")
        color = b"\xff\x80\x00" if path == LOGO_PATHS[0] else b"\x00\x80\xff"
        self.response = LocalLogoResponse(png(color))

    def getresponse(self):
        return self.response

    def close(self):
        if self.response is not None:
            self.response.close()


def warm_logo():
    if len(sys.argv) != 3 or sys.argv[1] != "--warm":
        raise ValueError("expected the isolated logo warmer invocation")
    record("logo-helper", url=sys.argv[2])
    # The copied production CLI still performs disk lookup, validation and
    # per-host pacing. Only its HTTPS connection is replaced.
    http.client.HTTPSConnection = LocalLogoConnection
    runpy.run_path(str(Path(__file__).with_name("logo-image-real.py")), run_name="__main__")


def score_response():
    if len(sys.argv) != 2:
        raise ValueError("expected one score URL")
    match = re.fullmatch(r"https://api-web\.nhle\.com/v1/score/(\d{4}-\d{2}-\d{2})", sys.argv[1])
    if not match:
        raise ValueError("expected only the NHL daily route")
    day = match[1]
    lines = EVENTS.read_text().splitlines() if EVENTS.exists() else []
    history = (json.loads(line) for line in lines)
    calls = sum(event["kind"] == "score-poll" and event["phase"] == PHASE for event in history)
    goals = 2 if PHASE == "warm" and calls >= 2 else 1
    record("score-poll", date=day, goals=goals)
    game_path = Path(os.environ["HOME"]) / "logo-warm-restart-game.json"
    game = json.loads(game_path.read_text())
    start = datetime.fromisoformat(day + "T06:00:00").astimezone(timezone.utc)
    game.update(gameDate=day, startTimeUTC=start.isoformat(), gameState="LIVE")
    game["awayTeam"]["score"] = goals
    game["homeTeam"]["score"] = 1
    print(json.dumps({"currentDate": day, "games": [game]}))


if __name__ == "__main__":
    script = Path(__file__).name
    if script == "logo-image-helper.py":
        warm_logo()
    elif script == "provider-transport-helper.py":
        score_response()
    elif script == "logo-test-notification.py":
        record("notification", summary=sys.argv[9], body=sys.argv[10])
        print("u 1")
    else:
        raise ValueError("unrecognized fixture helper invocation")
