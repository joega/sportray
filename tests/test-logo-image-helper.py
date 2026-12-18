#!/usr/bin/python3
"""Fixture-driven safety coverage for validated local team-logo acquisition."""

import importlib.util
from concurrent.futures import ThreadPoolExecutor
from contextlib import nullcontext
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from threading import Event
import time
import unittest
from unittest.mock import Mock, patch


ROOT = Path(__file__).resolve().parent.parent
SPEC = importlib.util.spec_from_file_location("logo_image", ROOT / "scripts" / "logo-image-helper.py")
logo_image = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(logo_image)
FIXTURE = json.loads((ROOT / "fixtures" / "logo-image-helper" / "cases.json").read_text())


def png(width, height):
    return b"\x89PNG\r\n\x1a\n" + b"\x00\x00\x00\rIHDR" + width.to_bytes(4, "big") + height.to_bytes(4, "big") + b"\x08\x06\x00\x00\x00"


class Response:
    def __init__(self, status, body, length=None):
        self.status, self.body, self.length, self.offset = status, body, length, 0
        self.fp = None
    def getheader(self, name): return self.length if name == "Content-Length" else None
    def read(self, amount):
        result = self.body[self.offset:self.offset + amount]
        self.offset += len(result)
        return result


class Connection:
    def __init__(self, response): self.response, self.closed = response, False
    def request(self, *args, **kwargs): pass
    def getresponse(self): return self.response
    def close(self): self.closed = True


class LogoImageHelperTests(unittest.TestCase):
    def factory(self, response):
        connection = Connection(response)
        return (lambda *args, **kwargs: connection), connection

    def test_valid_png_becomes_local_data_url(self):
        factory, connection = self.factory(Response(200, png(32, 32)))
        result = logo_image.data_url(FIXTURE["allowedUrl"], factory)
        self.assertTrue(result.startswith("data:image/png;base64,"))
        self.assertTrue(connection.closed)

    def test_rejects_hostile_urls_and_redirects(self):
        for value in FIXTURE["hostileUrls"]:
            with self.assertRaises(logo_image.ImageError): logo_image.validate_url(value)
        factory, _ = self.factory(Response(FIXTURE["redirectStatus"], b""))
        with self.assertRaises(logo_image.ImageError): logo_image.fetch(FIXTURE["allowedUrl"], factory)

    def test_rejects_oversized_malformed_and_invalid_dimensions(self):
        factory, _ = self.factory(Response(200, b"x" * FIXTURE["oversizedBytes"]))
        with self.assertRaises(logo_image.ImageError): logo_image.fetch(FIXTURE["allowedUrl"], factory)
        with self.assertRaises(logo_image.ImageError): logo_image.validate_image(b"<svg/>")
        with self.assertRaises(logo_image.ImageError): logo_image.validate_image(
            png(FIXTURE["invalidWidth"], FIXTURE["invalidHeight"]))

    def test_cli_rejects_unsafe_url_without_logging_it(self):
        unsafe = "https://owner:do-not-log@unsafe.invalid/private?token=hidden"
        for mode in ([], ["--warm"]):
            with self.subTest(mode=mode):
                result = subprocess.run([sys.executable, "-I", "-S", str(SPEC.origin), *mode, unsafe],
                                        capture_output=True, timeout=4)
                self.assertEqual(result.returncode, 4)
                self.assertEqual(result.stdout, b"")
                self.assertIn(b"unapproved origin", result.stderr)
                for private in (b"do-not-log", b"unsafe.invalid", b"hidden"):
                    self.assertNotIn(private, result.stderr)


class LogoCacheTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.home = Path(temporary.name)
        self.env = dict(os.environ, HOME=str(self.home), XDG_RUNTIME_DIR=str(self.home / "no-provider-slot"))
        self.enterContext(patch.dict(os.environ, self.env))
        self.cache = self.home / ".cache/sportray/logos"
        self.url = FIXTURE["allowedUrl"]
        self.reserve = Mock(side_effect=lambda _: nullcontext(Mock()))
        self.enterContext(patch.dict(logo_image.PACING, {"reserve": self.reserve}))
        self.connection = Mock(side_effect=lambda *args, **kwargs: Connection(Response(200, png(32, 32))))

    def warm(self, url=None):
        return logo_image.warm_data_url(url or self.url, self.connection)

    def test_warm_restart_uses_validated_disk_hit_without_provider_slot(self):
        first = self.warm()
        (entry,) = tuple(self.cache.glob("*.img"))
        self.assertEqual(entry.read_bytes(), png(32, 32))
        self.assertEqual(entry.stat().st_mode & 0o777, 0o600)
        self.assertEqual(self.cache.stat().st_mode & 0o777, 0o700)
        self.assertEqual(self.warm(), first)
        launched = subprocess.run([sys.executable, "-I", "-S", str(SPEC.origin), "--warm", self.url],
                                  env=self.env, capture_output=True, timeout=4, check=True)
        self.assertEqual(launched.stdout.decode(), first)
        self.assertFalse((self.home / "no-provider-slot").exists())
        self.assertEqual(self.connection.call_count, 1)
        self.reserve.assert_called_once()

    def test_expired_entry_refreshes_and_handles_provider_failure(self):
        first = self.warm()
        (entry,) = tuple(self.cache.glob("*.img"))
        stale_time = int(time.time()) - logo_image.CACHE_LIFETIME_SECONDS - 10
        os.utime(entry, (stale_time, stale_time))
        self.connection.side_effect = lambda *args, **kwargs: Connection(Response(429, b""))
        self.assertEqual(self.warm(), first)
        self.assertEqual(entry.stat().st_mtime, stale_time)
        self.connection.side_effect = lambda *args, **kwargs: Connection(Response(200, png(64, 64)))
        refreshed = self.warm()
        self.assertNotEqual(refreshed, first)
        self.assertEqual(self.warm(), refreshed)
        self.assertEqual(self.connection.call_count, 3)

    def test_overlapping_cold_lookups_download_once(self):
        network_started = Event()
        cache_contended = Event()
        network_ready = Event()
        real_lock = logo_image.lock_cache

        def lock_cache(directory):
            if network_started.is_set():
                cache_contended.set()
            return real_lock(directory)

        def connection_factory(*args, **kwargs):
            network_started.set()
            if not network_ready.wait(timeout=2):
                raise AssertionError("cache contention was not exercised")
            return Connection(Response(200, png(32, 32)))

        self.connection.side_effect = connection_factory
        with patch.object(logo_image, "lock_cache", side_effect=lock_cache), ThreadPoolExecutor(2) as pool:
            first = pool.submit(self.warm)
            self.assertTrue(network_started.wait(timeout=2))
            second = pool.submit(self.warm)
            try:
                self.assertTrue(cache_contended.wait(timeout=2))
            finally:
                network_ready.set()
            self.assertEqual(first.result(timeout=2), second.result(timeout=2))
        self.assertEqual(self.connection.call_count, 1)

    def test_unsafe_or_corrupt_entries_are_not_returned(self):
        first = self.warm()
        (entry,) = tuple(self.cache.glob("*.img"))
        entry.write_bytes(b"<svg/>")
        self.assertEqual(self.warm(), first)
        entry.unlink()
        outside = self.home / "outside.img"
        outside.write_bytes(png(64, 64))
        outside.chmod(0o600)
        entry.symlink_to(outside)
        self.assertEqual(self.warm(), first)
        self.assertEqual(outside.read_bytes(), png(64, 64))
        self.assertEqual(entry.read_bytes(), png(32, 32))
        self.assertEqual(self.connection.call_count, 3)

    def test_symlinked_cache_parent_is_not_followed(self):
        destination = self.home / "outside"
        destination.mkdir(mode=0o700)
        (self.home / ".cache").symlink_to(destination, target_is_directory=True)
        self.assertTrue(self.warm().startswith("data:image/png;base64,"))
        self.assertEqual(list(destination.iterdir()), [])

    def test_entry_budget_evicts_the_oldest_logo(self):
        with patch.object(logo_image, "MAX_CACHE_ENTRIES", 2):
            self.warm()
            (oldest,) = tuple(self.cache.glob("*.img"))
            old_time = int(time.time()) - 10
            os.utime(oldest, (old_time, old_time))
            for url in (self.url + "?second", self.url + "?third"):
                self.warm(url)
            self.assertFalse(oldest.exists())
            self.assertEqual(len(list(self.cache.glob("*.img"))), 2)
            self.assertEqual(len(list(self.cache.iterdir())), 2)

    def test_random_publication_recovers_only_safe_interrupted_cache_files(self):
        self.warm()
        interrupted = self.cache / (".logo-" + "a" * 32 + ".tmp")
        interrupted.write_bytes(b"partial")
        interrupted.chmod(0o600)
        unknown = self.cache / "user.tmp"
        unknown.write_bytes(b"unrelated")
        outside = self.home / "untouched"
        outside.write_bytes(b"unrelated outside")
        symlink = self.cache / (".logo-" + "b" * 32 + ".tmp")
        symlink.symlink_to(outside)
        with patch.object(logo_image.os, "replace", wraps=os.replace) as publication:
            self.warm(self.url + "?second")
        temporary_name, _ = publication.call_args.args
        self.assertRegex(temporary_name, logo_image.CACHE_TEMP_NAME)
        self.assertNotEqual(temporary_name, interrupted.name)
        self.assertFalse(interrupted.exists())
        self.assertFalse((self.cache / temporary_name).exists())
        self.assertEqual(unknown.read_bytes(), b"unrelated")
        self.assertTrue(symlink.is_symlink())
        self.assertEqual(outside.read_bytes(), b"unrelated outside")


if __name__ == "__main__": unittest.main()
