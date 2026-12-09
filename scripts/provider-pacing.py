"""Serialize and space HTTPS requests to each reviewed Sportray host."""

from contextlib import contextmanager
from datetime import timezone
from email.utils import parsedate_to_datetime
import fcntl
import os
import stat
import struct
import time


JSON_HOSTS = frozenset(("site.api.espn.com", "api-web.nhle.com", "statsapi.mlb.com"))
LOGO_HOSTS = frozenset(("a.espncdn.com", "assets.nhle.com"))
START_GAP_NS = 3_000_000_000
SLOT_WAIT_NS = 30_000_000_000
DEFAULT_RATE_LIMIT_MS = 60_000
MAX_RETRY_AFTER_MS = 24 * 60 * 60 * 1000
RETRY_STATUSES = (429, 503)
DIRECTORY_FLAGS = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC
RECORD = struct.Struct("!QH")  # Monotonic deadline in nanoseconds, HTTP status or 0.


class PacingError(Exception):
    def __init__(self, message, status=0, retry_after_ms=0):
        super().__init__(message)
        self.status = status
        self.retry_after_ms = retry_after_ms


def retry_after_ms(value, now_seconds=None):
    if not isinstance(value, str) or len(value) > 128 or not value.isascii():
        return None
    text = value.strip()
    if not text or any(ord(char) < 32 or ord(char) == 127 for char in text):
        return None
    if text.isdecimal():
        return min(MAX_RETRY_AFTER_MS, int(text) * 1000)
    try:
        date = parsedate_to_datetime(text)
        if date.tzinfo is None:
            date = date.replace(tzinfo=timezone.utc)
        now = time.time() if now_seconds is None else now_seconds
        return max(0, min(MAX_RETRY_AFTER_MS, int((date.timestamp() - now) * 1000)))
    except (ValueError, TypeError, OverflowError, OSError):
        return None


def response_pause_ms(status, retry_after):
    delay = retry_after_ms(retry_after)
    if status == 429:
        return max(DEFAULT_RATE_LIMIT_MS, delay or 0)
    if status == 503:
        return DEFAULT_RATE_LIMIT_MS if delay is None else delay
    return 0


@contextmanager
def pacing_directory():
    path = os.environ.get("XDG_RUNTIME_DIR", "")
    if not os.path.isabs(path) or any(part in (".", "..") for part in path.split("/")):
        raise PacingError("private runtime directory unavailable")
    uid = os.getuid()
    current = os.open("/", DIRECTORY_FLAGS)
    try:
        system_owner = os.fstat(current).st_uid
        for part in filter(None, path.split("/")):
            child = os.open(part, DIRECTORY_FLAGS, dir_fd=current)
            os.close(current)
            current = child
            info = os.fstat(current)
            if info.st_uid not in (uid, system_owner):
                raise PacingError("runtime path has an untrusted owner")
            system_sticky = info.st_uid == system_owner and info.st_mode & stat.S_ISVTX
            if info.st_mode & 0o022 and not system_sticky:
                raise PacingError("runtime path is writable by another user")
        check_private_directory(current, uid)
        try:
            os.mkdir("sportray-https", 0o700, dir_fd=current)
        except FileExistsError:
            pass
        directory = os.open("sportray-https", DIRECTORY_FLAGS, dir_fd=current)
        try:
            check_private_directory(directory, uid)
            yield directory
        finally:
            os.close(directory)
    finally:
        os.close(current)


def check_private_directory(fd, uid):
    info = os.fstat(fd)
    if info.st_uid != uid or stat.S_IMODE(info.st_mode) != 0o700:
        raise PacingError("private runtime directory unavailable")


class Reservation:
    def __init__(self, fd):
        self.fd = fd
        self.paused = False

    def write_deadline(self, deadline_ns, status):
        # This fixed-size record belongs to the locked descriptor. An invalid
        # or partial record fails closed before any new request can start.
        record = RECORD.pack(deadline_ns, status)
        if os.pwrite(self.fd, record, 0) != len(record):
            raise PacingError("provider deadline write failed")

    def pause(self, status, delay_ms):
        if status in RETRY_STATUSES and delay_ms > 0:
            delay_ns = min(delay_ms, MAX_RETRY_AFTER_MS) * 1_000_000
            self.write_deadline(time.monotonic_ns() + max(START_GAP_NS, delay_ns), status)
            self.paused = True


def acquire(lock, expires):
    while True:
        remaining_ns = expires - time.monotonic_ns()
        if remaining_ns <= 0:
            raise PacingError("provider request slot busy")
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            return
        except BlockingIOError:
            time.sleep(min(0.25, remaining_ns / 1_000_000_000))


@contextmanager
def reserve(host):
    if host not in JSON_HOSTS and host not in LOGO_HOSTS:
        raise PacingError("unknown provider host")
    expires = time.monotonic_ns() + SLOT_WAIT_NS
    try:
        with pacing_directory() as directory:
            flags = os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC
            lock = os.open(host + ".gate", flags, 0o600, dir_fd=directory)
            try:
                info = os.fstat(lock)
                if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid()
                        or info.st_nlink != 1 or stat.S_IMODE(info.st_mode) != 0o600):
                    raise PacingError("invalid provider lock file")
                acquire(lock, expires)
                raw = os.pread(lock, RECORD.size + 1, 0)
                if raw and len(raw) != RECORD.size:
                    raise PacingError("invalid provider deadline record")
                ready, status = RECORD.unpack(raw) if raw else (0, 0)
                remaining_ns = ready - time.monotonic_ns()
                if status not in (0, *RETRY_STATUSES) or remaining_ns > MAX_RETRY_AFTER_MS * 1_000_000:
                    raise PacingError("invalid provider deadline record")
                if status in RETRY_STATUSES and remaining_ns > 0:
                    delay_ms = (remaining_ns + 999_999) // 1_000_000
                    raise PacingError("provider asked us to pause", status, delay_ms)
                while remaining_ns > 0:
                    if ready >= expires:
                        raise PacingError("provider request slot busy")
                    time.sleep(remaining_ns / 1_000_000_000)
                    remaining_ns = ready - time.monotonic_ns()
                now = time.monotonic_ns()
                if now >= expires:
                    raise PacingError("provider request slot busy")
                reservation = Reservation(lock)
                # Keep a deadline even if this helper is killed during the
                # request, then pace from completion when it exits normally.
                reservation.write_deadline(now + START_GAP_NS, 0)
                try:
                    yield reservation
                finally:
                    if not reservation.paused:
                        reservation.write_deadline(time.monotonic_ns() + START_GAP_NS, 0)
            finally:
                os.close(lock)
    except OSError as error:
        raise PacingError("provider pacing storage unavailable") from error
