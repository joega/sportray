#!/usr/bin/python3
"""Fetch one approved team logo and emit a validated local data URL."""

import base64
from contextlib import contextmanager
import fcntl
import hashlib
import http.client
import os
from pathlib import Path
import re
import runpy
import secrets
import socket
import stat
import sys
import time
from urllib.parse import urlsplit


MAX_BYTES = 256 * 1024
MAX_WIDTH = 1024
MAX_HEIGHT = 1024
MAX_PIXELS = MAX_WIDTH * MAX_HEIGHT
DEADLINE_SECONDS = 10
MAX_CACHE_ENTRIES = 192
CACHE_LIFETIME_SECONDS = 30 * 24 * 60 * 60
CACHE_LOCK_WAIT_SECONDS = 2
CACHE_PARTS = (".cache", "sportray", "logos")
CACHE_NAME = re.compile(r"[0-9a-f]{64}\.img\Z")
CACHE_TEMP_NAME = re.compile(r"\.logo-[0-9a-f]{32}\.tmp\Z")
DIRECTORY_FLAGS = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC
PACING = runpy.run_path(str(Path(__file__).with_name("provider-pacing.py")))
ALLOWED_HOSTS = PACING["LOGO_HOSTS"]


class ImageError(Exception):
    def __init__(self, message, status=0, retry_after_ms=0):
        super().__init__(message)
        self.status = status
        self.retry_after_ms = retry_after_ms


def validate_url(value):
    if (not isinstance(value, str) or not value or len(value) > 4096 or not value.isascii()
            or any(ord(character) < 33 or ord(character) == 127 or character == "\\" for character in value)):
        raise ImageError("invalid URL")
    try:
        parsed = urlsplit(value)
        port = parsed.port
    except ValueError as error:
        raise ImageError("invalid URL") from error
    if (parsed.scheme.lower() != "https" or not parsed.hostname or parsed.username
            or parsed.password or parsed.hostname.lower() not in ALLOWED_HOSTS
            or port not in (None, 443)):
        raise ImageError("unapproved origin")
    return parsed


def remaining(deadline):
    value = deadline - time.monotonic()
    if value <= 0:
        raise ImageError("deadline exceeded")
    return value


def apply_read_deadline(response, deadline):
    raw = getattr(getattr(response, "fp", None), "raw", None)
    stream_socket = getattr(raw, "_sock", None)
    if stream_socket is not None:
        stream_socket.settimeout(remaining(deadline))


def png_dimensions(data):
    if len(data) < 24 or data[:8] != b"\x89PNG\r\n\x1a\n" or data[12:16] != b"IHDR":
        raise ImageError("malformed PNG")
    return int.from_bytes(data[16:20], "big"), int.from_bytes(data[20:24], "big"), "image/png"


def jpeg_dimensions(data):
    if len(data) < 4 or data[:2] != b"\xff\xd8":
        raise ImageError("malformed JPEG")
    offset = 2
    while offset < len(data):
        while offset < len(data) and data[offset] == 0xff:
            offset += 1
        if offset >= len(data):
            break
        marker = data[offset]
        offset += 1
        if marker in (0xd8, 0xd9) or 0xd0 <= marker <= 0xd7:
            continue
        if offset + 2 > len(data):
            break
        size = int.from_bytes(data[offset:offset + 2], "big")
        if size < 2 or offset + size > len(data):
            break
        if marker in (0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf):
            if size < 8:
                break
            return (int.from_bytes(data[offset + 5:offset + 7], "big"),
                    int.from_bytes(data[offset + 3:offset + 5], "big"), "image/jpeg")
        offset += size
    raise ImageError("malformed JPEG")


def webp_dimensions(data):
    if len(data) < 30 or data[:4] != b"RIFF" or data[8:12] != b"WEBP":
        raise ImageError("malformed WebP")
    kind = data[12:16]
    if kind == b"VP8X" and len(data) >= 30:
        return (1 + int.from_bytes(data[24:27], "little"),
                1 + int.from_bytes(data[27:30], "little"), "image/webp")
    if kind == b"VP8 " and len(data) >= 30 and data[23:26] == b"\x9d\x01\x2a":
        return (int.from_bytes(data[26:28], "little") & 0x3fff,
                int.from_bytes(data[28:30], "little") & 0x3fff, "image/webp")
    if kind == b"VP8L" and len(data) >= 25 and data[20] == 0x2f:
        bits = int.from_bytes(data[21:25], "little")
        return ((bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1, "image/webp")
    raise ImageError("malformed WebP")


def validate_image(data):
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        width, height, mime = png_dimensions(data)
    elif data.startswith(b"\xff\xd8"):
        width, height, mime = jpeg_dimensions(data)
    elif data.startswith(b"RIFF"):
        width, height, mime = webp_dimensions(data)
    else:
        raise ImageError("unapproved image format")
    if not width or not height or width > MAX_WIDTH or height > MAX_HEIGHT or width * height > MAX_PIXELS:
        raise ImageError("image dimensions rejected")
    return mime


def fetch(value, connection_factory=http.client.HTTPSConnection):
    parsed = validate_url(value)
    deadline = time.monotonic() + DEADLINE_SECONDS
    path = parsed.path or "/"
    if parsed.query:
        path += "?" + parsed.query
    connection = None
    try:
        connection = connection_factory(parsed.hostname, port=443, timeout=remaining(deadline))
        connection.request("GET", path, headers={"Accept": "image/png,image/jpeg,image/webp", "User-Agent": "Sportray/1"})
        response = connection.getresponse()
        if response.status < 200 or response.status >= 300:
            delay = 0
            if response.status in PACING["RETRY_STATUSES"]:
                delay = PACING["response_pause_ms"](response.status, response.getheader("Retry-After"))
            raise ImageError("HTTP status rejected", response.status, delay)
        length = response.getheader("Content-Length")
        if length is not None and (not length.isdecimal() or int(length) > MAX_BYTES):
            raise ImageError("image exceeds byte cap")
        chunks, total = [], 0
        while True:
            apply_read_deadline(response, deadline)
            chunk = response.read(min(8192, MAX_BYTES + 1 - total))
            if not chunk:
                break
            total += len(chunk)
            if total > MAX_BYTES:
                raise ImageError("image exceeds byte cap")
            chunks.append(chunk)
        return b"".join(chunks)
    except (OSError, http.client.HTTPException, socket.timeout) as error:
        raise ImageError("image transport failed") from error
    finally:
        if connection is not None:
            connection.close()


def data_url(value, connection_factory=http.client.HTTPSConnection):
    return encode_image(fetch(value, connection_factory))


def encode_image(data):
    return "data:" + validate_image(data) + ";base64," + base64.b64encode(data).decode("ascii")


@contextmanager
def paced_logo(host):
    try:
        with PACING["reserve"](host) as reservation:
            try:
                yield
            except ImageError as error:
                reservation.pause(error.status, error.retry_after_ms)
                raise
    except PACING["PacingError"] as error:
        raise ImageError(str(error)) from error


def download(url, host, connection_factory):
    with paced_logo(host):
        data = fetch(url, connection_factory)
        return data, encode_image(data)


@contextmanager
def cache_directory():
    home = os.environ.get("HOME", "")
    parts = tuple(filter(None, home.split("/")))
    if not home.startswith("/") or not parts or any(part in (".", "..") for part in parts):
        raise OSError("invalid logo cache HOME")
    uid = os.getuid()
    directory = os.open("/", DIRECTORY_FLAGS)
    try:
        system_uid = os.fstat(directory).st_uid
        for index, part in enumerate(parts + CACHE_PARTS):
            try:
                child = os.open(part, DIRECTORY_FLAGS, dir_fd=directory)
            except FileNotFoundError:
                if index < len(parts):
                    raise
                try:
                    os.mkdir(part, 0o700, dir_fd=directory)
                except FileExistsError:
                    pass
                child = os.open(part, DIRECTORY_FLAGS, dir_fd=directory)
            os.close(directory)
            directory = child
            info = os.fstat(directory)
            trusted_sticky = info.st_uid == system_uid and info.st_mode & stat.S_ISVTX
            if info.st_uid not in (uid, system_uid) or (info.st_mode & 0o022 and not trusted_sticky):
                raise OSError("unsafe logo cache parent")
            if index >= len(parts) - 1 and (info.st_uid != uid or info.st_mode & 0o022):
                raise OSError("unsafe logo cache directory")
        if stat.S_IMODE(info.st_mode) != 0o700:
            raise OSError("logo cache directory is not private")
        yield directory
    finally:
        os.close(directory)


def owned_cache_file(info):
    return (stat.S_ISREG(info.st_mode) and info.st_uid == os.getuid() and info.st_nlink == 1
            and stat.S_IMODE(info.st_mode) == 0o600)


def cached_image(directory, name):
    try:
        flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC
        with os.fdopen(os.open(name, flags, dir_fd=directory), "rb") as stream:
            info = os.fstat(stream.fileno())
            if not owned_cache_file(info) or not 0 < info.st_size <= MAX_BYTES:
                return "", False
            data = stream.read(MAX_BYTES + 1)
        if len(data) != info.st_size or len(data) > MAX_BYTES:
            return "", False
        return encode_image(data), 0 <= time.time() - info.st_mtime < CACHE_LIFETIME_SECONDS
    except (OSError, ImageError):
        return "", False


def lock_cache(directory):
    until = time.monotonic() + CACHE_LOCK_WAIT_SECONDS
    while True:
        try:
            fcntl.flock(directory, fcntl.LOCK_EX | fcntl.LOCK_NB)
            return True
        except BlockingIOError:
            remaining_time = until - time.monotonic()
            if remaining_time <= 0:
                return False
            time.sleep(min(remaining_time, 0.05))


def same_cache_file(directory, name, original):
    try:
        current = os.stat(name, dir_fd=directory, follow_symlinks=False)
    except FileNotFoundError:
        return False
    return (owned_cache_file(current) and current.st_dev == original.st_dev
            and current.st_ino == original.st_ino)


def plan_cache_write(directory, name):
    # The directory lock is held, so a safe temporary from another helper is
    # left over from an interrupted write. Leave unrelated files untouched.
    names = []
    abandoned = []
    with os.scandir(directory) as entries:
        for index, entry in enumerate(entries):
            if index > MAX_CACHE_ENTRIES + 16:
                raise OSError("logo cache directory exceeds its entry budget")
            if CACHE_NAME.fullmatch(entry.name) and entry.name != name:
                info = entry.stat(follow_symlinks=False)
                names.append((info.st_mtime_ns, entry.name, info))
            elif CACHE_TEMP_NAME.fullmatch(entry.name):
                info = entry.stat(follow_symlinks=False)
                if owned_cache_file(info) and info.st_size <= MAX_BYTES:
                    abandoned.append((entry.name, info))
    for key, info in abandoned:
        if same_cache_file(directory, key, info):
            os.unlink(key, dir_fd=directory)
    return sorted(names)[:max(0, len(names) - MAX_CACHE_ENTRIES + 1)]


def save_image(directory, name, data):
    evictions = plan_cache_write(directory, name)
    pending = ".logo-" + secrets.token_hex(16) + ".tmp"
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW | os.O_CLOEXEC
    fd = os.open(pending, flags, 0o600, dir_fd=directory)
    temporary = None
    try:
        with os.fdopen(fd, "wb") as stream:
            os.fchmod(stream.fileno(), 0o600)
            temporary = os.fstat(stream.fileno())
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        if not same_cache_file(directory, pending, temporary):
            raise OSError("logo cache temporary changed before publication")
        for _, key, info in evictions:
            if not same_cache_file(directory, key, info):
                raise OSError("unsafe logo cache eviction candidate")
            os.unlink(key, dir_fd=directory)
        os.replace(pending, name, src_dir_fd=directory, dst_dir_fd=directory)
        pending = None
        os.fsync(directory)
    finally:
        if pending is not None and temporary is not None and same_cache_file(directory, pending, temporary):
            os.unlink(pending, dir_fd=directory)


def warm_data_url(value, connection_factory=http.client.HTTPSConnection):
    host = validate_url(value).hostname
    name = hashlib.sha256(value.encode("ascii")).hexdigest() + ".img"
    try:
        with cache_directory() as directory:
            cached, fresh = cached_image(directory, name)
            if fresh:
                return cached
            if not lock_cache(directory):
                if cached:
                    return cached
                raise ImageError("logo cache is busy")
            # Another helper may have published this logo while we waited.
            cached, fresh = cached_image(directory, name)
            if fresh:
                return cached
            try:
                data, result = download(value, host, connection_factory)
            except ImageError:
                if cached:
                    return cached
                raise
            try:
                save_image(directory, name, data)
            except OSError:
                pass
            return result
    except OSError:
        # A misconfigured or read-only cache does not disable safe logo loading.
        return download(value, host, connection_factory)[1]


def main(argv):
    if len(argv) == 3 and argv[1] == "--warm":
        sys.stdout.write(warm_data_url(argv[2]))
    elif len(argv) == 2:
        url = argv[1]
        with paced_logo(validate_url(url).hostname):
            sys.stdout.write(data_url(url))
    else:
        raise ImageError("one URL is required")


if __name__ == "__main__":
    try:
        main(sys.argv)
    except ImageError as error:
        print("sportray logo rejected: " + str(error), file=sys.stderr)
        sys.exit(4)
