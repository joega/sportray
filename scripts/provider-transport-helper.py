#!/usr/bin/python3
"""Bounded, no-redirect HTTPS transport for Sportray provider JSON."""

import http.client
import json
from pathlib import Path
import runpy
import socket
import ssl
import sys
import time
from urllib.parse import urlsplit


MAX_BYTES = 2 * 1024 * 1024
DEADLINE_SECONDS = 10
PACING = runpy.run_path(str(Path(__file__).with_name("provider-pacing.py")))
ALLOWED_HOSTS = PACING["JSON_HOSTS"]
MAX_RETRY_AFTER_MS = PACING["MAX_RETRY_AFTER_MS"]
retry_after_ms = PACING["retry_after_ms"]
ERROR_CODES = frozenset(("timeout", "offline", "tls", "rate-limited", "server",
                         "unavailable", "invalid-data", "rejected"))


class TransportError(Exception):
    def __init__(self, code, status=0, retry_after_ms=0):
        self.code = code if code in ERROR_CODES else "unavailable"
        self.status = status if type(status) is int and 100 <= status <= 599 else 0
        self.retry_after_ms = max(0, min(MAX_RETRY_AFTER_MS, retry_after_ms)) if type(retry_after_ms) is int else 0
        super().__init__(self.code)

    def envelope(self):
        return {"sportrayTransport": 1, "code": self.code, "status": self.status,
                "retryAfterMs": self.retry_after_ms}


def validate_url(value):
    if not isinstance(value, str) or len(value) > 4096 or any(ord(c) < 32 or ord(c) == 127 for c in value):
        raise TransportError("rejected")
    try:
        parsed = urlsplit(value)
        port = parsed.port
    except ValueError as error:
        raise TransportError("rejected") from error
    if (parsed.scheme.lower() != "https" or not parsed.hostname or parsed.username
            or parsed.password or parsed.hostname.lower() not in ALLOWED_HOSTS
            or port not in (None, 443)):
        raise TransportError("rejected")
    return parsed


def remaining(deadline):
    value = deadline - time.monotonic()
    if value <= 0:
        raise TransportError("timeout")
    return value


def apply_read_deadline(response, deadline):
    raw = getattr(getattr(response, "fp", None), "raw", None)
    stream_socket = getattr(raw, "_sock", None)
    if stream_socket is not None:
        stream_socket.settimeout(remaining(deadline))


def fetch(value, connection_factory=http.client.HTTPSConnection):
    parsed = validate_url(value)
    deadline = time.monotonic() + DEADLINE_SECONDS
    path = parsed.path or "/"
    if parsed.query:
        path += "?" + parsed.query
    connection = None
    try:
        connection = connection_factory(parsed.hostname, port=443, timeout=remaining(deadline))
        connection.request("GET", path, headers={"Accept": "application/json", "User-Agent": "Sportray/1"})
        response = connection.getresponse()
        if response.status < 200 or response.status >= 300:
            if response.status == 429:
                delay = PACING["response_pause_ms"](429, response.getheader("Retry-After"))
                raise TransportError("rate-limited", 429, delay)
            if 500 <= response.status <= 599:
                delay = PACING["response_pause_ms"](503, response.getheader("Retry-After")) if response.status == 503 else 0
                raise TransportError("server", response.status, delay)
            raise TransportError("unavailable", response.status)
        length = response.getheader("Content-Length")
        if length is not None and (not isinstance(length, str) or not length.isascii()
                                   or not length.isdecimal() or len(length) > 10 or int(length) > MAX_BYTES):
            raise TransportError("invalid-data", response.status)
        chunks = []
        total = 0
        while True:
            apply_read_deadline(response, deadline)
            chunk = response.read(min(8192, MAX_BYTES + 1 - total))
            if not chunk:
                break
            total += len(chunk)
            if total > MAX_BYTES:
                raise TransportError("invalid-data", response.status)
            chunks.append(chunk)
        return b"".join(chunks)
    except (TimeoutError, socket.timeout) as error:
        raise TransportError("timeout") from error
    except ssl.SSLError as error:
        raise TransportError("tls") from error
    except OSError as error:
        raise TransportError("offline") from error
    except (http.client.HTTPException, UnicodeError) as error:
        raise TransportError("invalid-data") from error
    finally:
        if connection is not None:
            try:
                connection.close()
            except (OSError, http.client.HTTPException):
                pass


def main(argv):
    if len(argv) != 2:
        raise TransportError("rejected")
    url = argv[1]
    host = validate_url(url).hostname
    try:
        with PACING["reserve"](host) as reservation:
            try:
                body = fetch(url)
            except TransportError as error:
                reservation.pause(error.status, error.retry_after_ms)
                raise
    except PACING["PacingError"] as error:
        code = {429: "rate-limited", 503: "server"}.get(error.status, "unavailable")
        raise TransportError(code, error.status, error.retry_after_ms) from error
    sys.stdout.buffer.write(body)


if __name__ == "__main__":
    try:
        main(sys.argv)
    except TransportError as error:
        # A failed request emits no provider bytes. The fixed, bounded schema
        # lets existing streaming consumers retain actionable failure identity.
        print(json.dumps(error.envelope(), separators=(",", ":")))
        print("sportray transport failed: " + error.code, file=sys.stderr)
        sys.exit(4)
