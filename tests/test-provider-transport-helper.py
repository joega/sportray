#!/usr/bin/python3
"""Fixture-driven provider transport safety coverage without live network I/O."""

import importlib.util
import json
import os
from pathlib import Path
import select
import socket
import ssl
import subprocess
import tempfile
from unittest.mock import patch
import unittest


ROOT = Path(__file__).resolve().parent.parent
SPEC = importlib.util.spec_from_file_location("transport", ROOT / "scripts" / "provider-transport-helper.py")
transport = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(transport)
FIXTURE = json.loads((ROOT / "fixtures" / "transport-helper" / "cases.json").read_text())

# Exercise the real entry points and their kernel locks. Replace only HTTPS
# and image/JSON parsing with a local stand-in in each child process.
PACED_CLI = """
import json, runpy, sys, time
module = runpy.run_path(sys.argv[1])
action, url = sys.argv[2:]
start = lambda: print(time.monotonic_ns(), file=sys.stderr, flush=True)
is_logo = 'ImageError' in module
def fixture(_url):
    start()
    if action == 'hold' and sys.stdin.read(1) != 'x':
        raise RuntimeError('test did not release its connection')
    if action == 'cooldown':
        if is_logo:
            raise module['ImageError']('fixture limited', 429, 7200000)
        raise module['TransportError']('rate-limited', 429, 7200000)
    start()
    return 'fixture-image' if is_logo else b'{"fixture":true}'
entry = module['main']
entry.__globals__['data_url' if is_logo else 'fetch'] = fixture
try:
    entry([sys.argv[1], url])
except (module['ImageError'] if is_logo else module['TransportError']) as error:
    if not is_logo:
        print(json.dumps(error.envelope()))
    sys.exit(4)
"""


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
        self.assertEqual(transport.retry_after_ms("Mon, 07 Sep 2026 14:00:00 GMT", now), 7200000)
        self.assertEqual(transport.retry_after_ms("Wed, 09 Sep 2026 14:00:00 GMT", now), transport.MAX_RETRY_AFTER_MS)
        for value in [None, 2, "", "-1", "1.5", "tomorrow", "9" * 129, "１２０", "120\nInjected: x"]:
            with self.subTest(value=value): self.assertIsNone(transport.retry_after_ms(value, now))
        for value in [None, "invalid", "0", "-1", "1"]:
            factory, _ = self.factory(Response(429, b"", headers={"Retry-After": value}))
            with self.assertRaises(transport.TransportError) as caught: transport.fetch(FIXTURE["allowedUrl"], factory)
            self.assertEqual(caught.exception.retry_after_ms, 60000)
        factory, _ = self.factory(Response(503, b"", headers={"Retry-After": "garbage"}))
        with self.assertRaises(transport.TransportError) as caught: transport.fetch(FIXTURE["allowedUrl"], factory)
        self.assertEqual(caught.exception.retry_after_ms, 60000)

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

    def launch_paced(self, runtime, url, action="ok", script="provider-transport-helper.py"):
        process = subprocess.Popen(["/usr/bin/python3", "-I", "-S", "-c", PACED_CLI,
            str(ROOT / "scripts" / script), action, url], stdin=subprocess.PIPE,
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
            env={"XDG_RUNTIME_DIR": str(runtime)})

        def cleanup():
            if process.poll() is None:
                process.kill()
            process.wait(timeout=3)
            for stream in (process.stdin, process.stdout, process.stderr):
                stream.close()

        self.addCleanup(cleanup)
        return process

    def test_hosts_serialize_and_leave_space_between_requests(self):
        with tempfile.TemporaryDirectory() as runtime:
            espn = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard"
            first = self.launch_paced(runtime, espn, "hold")
            self.assertTrue(select.select([first.stderr], [], [], 3)[0], "first origin did not start")
            first_start = int(first.stderr.readline())
            second = self.launch_paced(runtime, "https://site.api.espn.com/apis/v2/sports/football/nfl/standings")
            hockey = self.launch_paced(runtime, "https://api-web.nhle.com/v1/score/2026-12-08")
            output, timing = hockey.communicate(timeout=3)
            self.assertEqual((hockey.returncode, json.loads(output)), (0, {"fixture": True}))
            hockey_start, hockey_end = map(int, timing.splitlines())
            self.assertGreaterEqual(hockey_start, first_start)
            self.assertFalse(select.select([second.stderr], [], [], 0)[0], "same host started while busy")
            _, timing = first.communicate(input="x", timeout=3)
            first_end = int(timing.strip())
            self.assertLess(hockey_end, first_end)
            _, timing = second.communicate(timeout=6)
            self.assertEqual((first.returncode, second.returncode), (0, 0))
            second_start, _ = map(int, timing.splitlines())
            self.assertGreaterEqual(second_start - first_end, transport.PACING["START_GAP_NS"])

    def test_retry_after_blocks_fresh_helpers_on_json_and_logo_origins(self):
        with tempfile.TemporaryDirectory() as runtime:
            for script, url in (("provider-transport-helper.py", FIXTURE["allowedUrl"]),
                                ("logo-image-helper.py", "https://a.espncdn.com/i/teamlogos/nhl/500/car.png")):
                with self.subTest(script=script):
                    first = self.launch_paced(runtime, url, "cooldown", script)
                    _, first_timing = first.communicate(timeout=3)
                    self.assertEqual(first.returncode, 4)
                    self.assertTrue(first_timing.strip().isdigit())
                    next_request = self.launch_paced(runtime, url, script=script)
                    output, timing = next_request.communicate(timeout=3)
                    self.assertEqual(next_request.returncode, 4)
                    self.assertEqual(timing, "", "paused origin reached the network fixture")
                    if script == "provider-transport-helper.py":
                        outcome = json.loads(output)
                        self.assertEqual(outcome["status"], 429)
                        self.assertGreater(outcome["retryAfterMs"], 7190000)

    def test_pacing_fails_closed_on_unsafe_runtime_storage(self):
        with tempfile.TemporaryDirectory() as runtime:
            root = Path(runtime)
            destination = root / "underlying"
            destination.mkdir(mode=0o700)
            (root / "link").symlink_to(destination, target_is_directory=True)
            store = destination / "sportray-https"
            store.mkdir(mode=0o700)
            sentinel = root / "sentinel"
            sentinel.write_text("preserve these bytes")
            poisoned = store / "site.api.espn.com.gate"
            poisoned.symlink_to(sentinel)
            for path in (root / "missing", root / "link", destination):
                request = self.launch_paced(path, FIXTURE["allowedUrl"])
                output, timing = request.communicate(timeout=3)
                self.assertEqual((request.returncode, timing), (4, ""))
                self.assertEqual(json.loads(output)["code"], "unavailable")
            self.assertEqual(sentinel.read_text(), "preserve these bytes")
            self.assertTrue(poisoned.is_symlink())

    def test_waiting_for_a_busy_slot_has_a_deadline(self):
        reserve = transport.PACING["reserve"]
        error = transport.PACING["PacingError"]
        with tempfile.TemporaryDirectory() as runtime, patch.dict(os.environ, {"XDG_RUNTIME_DIR": runtime}):
            with reserve("site.api.espn.com"):
                with patch.dict(reserve.__wrapped__.__globals__, {"SLOT_WAIT_NS": 20_000_000}):
                    with self.assertRaisesRegex(error, "slot busy"):
                        with reserve("site.api.espn.com"):
                            self.fail("second request entered the occupied slot")


if __name__ == "__main__": unittest.main()
