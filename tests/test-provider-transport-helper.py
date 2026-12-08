#!/usr/bin/python3
"""Fixture-driven provider transport safety coverage without live network I/O."""

import importlib.util
import json
from pathlib import Path
import socket
import ssl
import subprocess
from unittest.mock import patch
import unittest


ROOT = Path(__file__).resolve().parent.parent
SPEC = importlib.util.spec_from_file_location("transport", ROOT / "scripts" / "provider-transport-helper.py")
transport = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(transport)
FIXTURE = json.loads((ROOT / "fixtures" / "transport-helper" / "cases.json").read_text())


class Response:
    def __init__(self, status, body, length=None, headers=None, read_error=None):
        self.status, self.body, self.length, self.offset = status, body, length, 0
        self.headers, self.read_error = headers or {}, read_error
        self.fp = None
    def getheader(self, name): return self.length if name == "Content-Length" else self.headers.get(name)
    def read(self, amount):
        if self.read_error:
            raise self.read_error
        result = self.body[self.offset:self.offset + amount]
        self.offset += len(result)
        return result


class Connection:
    def __init__(self, response): self.response, self.calls, self.closed = response, [], False
    def request(self, *args, **kwargs): self.calls.append((args, kwargs))
    def getresponse(self): return self.response
    def close(self): self.closed = True


class Socket:
    def __init__(self): self.timeout = None
    def settimeout(self, value): self.timeout = value


class ProviderTransportHelperTests(unittest.TestCase):
    def factory(self, response):
        connection = Connection(response)
        return (lambda *args, **kwargs: connection), connection

    def test_fixture_normal_origin_and_body(self):
        factory, connection = self.factory(Response(200, FIXTURE["normalBody"].encode()))
        self.assertEqual(transport.fetch(FIXTURE["allowedUrl"], factory), FIXTURE["normalBody"].encode())
        self.assertEqual(connection.calls[0][0], ("GET", "/apis/site/v2/sports/football/nfl/scoreboard?dates=20260906"))
        self.assertTrue(connection.closed)

    def test_rejects_non_exact_origins_and_redirects(self):
        for value in ("http://site.api.espn.com/x", "https://site.api.espn.com.evil/x",
                      "https://user@site.api.espn.com/x", "https://site.api.espn.com:444/x",
                      "https://site.api.espn.com:not-a-port/x"):
            with self.assertRaises(transport.TransportError): transport.validate_url(value)
        factory, connection = self.factory(Response(FIXTURE["redirectStatus"], b""))
        with self.assertRaises(transport.TransportError): transport.fetch(FIXTURE["allowedUrl"], factory)
        self.assertTrue(connection.closed)

    def test_rejects_chunked_oversize_and_applies_remaining_socket_deadline(self):
        factory, connection = self.factory(Response(200, b"x" * FIXTURE["oversizedBytes"]))
        with self.assertRaises(transport.TransportError) as error: transport.fetch(FIXTURE["allowedUrl"], factory)
        self.assertEqual(error.exception.code, "invalid-data")
        self.assertTrue(connection.closed)
        sock = Socket()
        response = type("R", (), {"fp": type("F", (), {"raw": type("Raw", (), {"_sock": sock})()})()})()
        transport.apply_read_deadline(response, transport.time.monotonic() + 1)
        self.assertGreater(sock.timeout, 0)

    def test_http_failures_keep_safe_categories_and_close_without_reading_body(self):
        for status, expected, delay in [(429, "rate-limited", 60000), (503, "server", 120000),
                                         (500, "server", 0), (403, "unavailable", 0), (302, "unavailable", 0)]:
            with self.subTest(status=status):
                response = Response(status, b"private server body", headers={"Retry-After": "120"} if status == 503 else {})
                factory, connection = self.factory(response)
                with self.assertRaises(transport.TransportError) as caught:
                    transport.fetch(FIXTURE["allowedUrl"], factory)
                self.assertEqual(caught.exception.envelope(), {"sportrayTransport": 1, "code": expected,
                    "status": status, "retryAfterMs": delay})
                self.assertEqual(response.offset, 0)
                self.assertTrue(connection.closed)
                self.assertNotIn("private", json.dumps(caught.exception.envelope()))

    def test_retry_after_seconds_dates_and_untrusted_headers_are_bounded(self):
        now = 1788782400  # 2026-09-07T12:00:00Z
        self.assertEqual(transport.retry_after_ms("120", now), 120000)
        self.assertEqual(transport.retry_after_ms("9" * 128, now), transport.MAX_RETRY_AFTER_MS)
        self.assertEqual(transport.retry_after_ms("Mon, 07 Sep 2026 12:02:00 GMT", now), 120000)
        self.assertEqual(transport.retry_after_ms("Mon, 07 Sep 2026 11:00:00 GMT", now), 0)
        self.assertEqual(transport.retry_after_ms("Mon, 07 Sep 2026 14:00:00 GMT", now), transport.MAX_RETRY_AFTER_MS)
        for value in [None, 2, "", "-1", "1.5", "tomorrow", "9" * 129, "１２０", "120\nInjected: x"]:
            with self.subTest(value=value): self.assertIsNone(transport.retry_after_ms(value, now))
        for value in [None, "invalid", "0", "-1", "1"]:
            factory, _ = self.factory(Response(429, b"", headers={"Retry-After": value}))
            with self.assertRaises(transport.TransportError) as caught: transport.fetch(FIXTURE["allowedUrl"], factory)
            self.assertEqual(caught.exception.retry_after_ms, 60000)
        factory, _ = self.factory(Response(503, b"", headers={"Retry-After": "garbage"}))
        with self.assertRaises(transport.TransportError) as caught: transport.fetch(FIXTURE["allowedUrl"], factory)
        self.assertEqual(caught.exception.retry_after_ms, 0)

    def test_oversized_and_malformed_length_headers_reject_before_body_read(self):
        for length in [str(transport.MAX_BYTES + 1), "9" * 10000, "-1", "1.5", "３", 12]:
            factory, connection = self.factory(Response(200, b"not read", length=length))
            with self.assertRaises(transport.TransportError) as caught: transport.fetch(FIXTURE["allowedUrl"], factory)
            self.assertEqual(caught.exception.code, "invalid-data")
            self.assertEqual(connection.response.offset, 0)
            self.assertTrue(connection.closed)

    def test_read_and_connect_failures_are_typed_and_close_resources(self):
        cases = [(socket.timeout("private timeout"), "timeout"), (ssl.SSLError("private TLS"), "tls"),
                 (socket.gaierror("private DNS"), "offline"), (OSError("private reset"), "offline"),
                 (transport.http.client.IncompleteRead(b"secret"), "invalid-data")]
        for failure, expected in cases:
            with self.subTest(failure=expected):
                factory, connection = self.factory(Response(200, b"", read_error=failure))
                with self.assertRaises(transport.TransportError) as caught: transport.fetch(FIXTURE["allowedUrl"], factory)
                self.assertEqual(caught.exception.code, expected)
                self.assertTrue(connection.closed)
                self.assertNotIn("private", str(caught.exception))
                def failed_connection(*args, **kwargs): raise failure
                with self.assertRaises(transport.TransportError) as caught: transport.fetch(FIXTURE["allowedUrl"], failed_connection)
                self.assertEqual(caught.exception.code, expected)

    def test_absolute_deadline_still_rejects_work_and_closes_the_connection(self):
        factory, connection = self.factory(Response(200, b"{}"))
        with patch.object(transport.time, "monotonic", side_effect=[100, 100, 111]):
            with self.assertRaises(transport.TransportError) as caught:
                # Supply a socket so the existing per-read deadline is exercised.
                connection.response.fp = type("F", (), {"raw": type("Raw", (), {"_sock": Socket()})()})()
                transport.fetch(FIXTURE["allowedUrl"], factory)
        self.assertEqual(caught.exception.code, "timeout")
        self.assertTrue(connection.closed)

    def test_cli_failure_envelope_is_tiny_and_never_exposes_input(self):
        secret = "https://user:do-not-echo@evil.invalid/private?token=secret"
        result = subprocess.run(["/usr/bin/python3", str(ROOT / "scripts/provider-transport-helper.py"), secret],
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=3)
        self.assertEqual(result.returncode, 4)
        self.assertLessEqual(len(result.stdout), 1024)
        self.assertEqual(json.loads(result.stdout), {"sportrayTransport": 1, "code": "rejected", "status": 0, "retryAfterMs": 0})
        self.assertNotIn(b"secret", result.stdout + result.stderr)
        self.assertNotIn(b"evil.invalid", result.stdout + result.stderr)


if __name__ == "__main__": unittest.main()
