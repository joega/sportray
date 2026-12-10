#!/usr/bin/python3
"""Exercise the production action listener against a private session bus."""

from contextlib import contextmanager
import os
from pathlib import Path
import selectors
import shutil
import subprocess
import tempfile
import time
import unittest

from gi.repository import Gio, GLib


ROOT = Path(__file__).resolve().parent.parent
BUS_NAME = "org.freedesktop.DBus"
BUS_PATH = "/org/freedesktop/DBus"
NOTIFICATIONS = "org.freedesktop.Notifications"
NOTIFICATION_PATH = "/org/freedesktop/Notifications"


@contextmanager
def running_process(argv, **kwargs):
    process = subprocess.Popen(argv, stdout=subprocess.PIPE, **kwargs)
    try:
        yield process
    finally:
        if process.poll() is None:
            process.terminate()
        try:
            process.wait(timeout=3)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=3)
        process.stdout.close()


def wait_line(stream):
    result = bytearray()
    deadline = time.monotonic() + 3
    with selectors.DefaultSelector() as selector:
        selector.register(stream, selectors.EVENT_READ)
        while len(result) < 256 and selector.select(timeout=max(0, deadline - time.monotonic())):
            byte = os.read(stream.fileno(), 1)
            if byte == b"\n":
                return result.decode("ascii")
            if not byte:
                break
            result.extend(byte)
    raise AssertionError(f"No complete protocol line: {result!r}")


def peer(address):
    return Gio.DBusConnection.new_for_address_sync(
        address,
        Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION,
        None,
        None,
    )


def bus_call(connection, member, arguments, result_type):
    return connection.call_sync(
        BUS_NAME, BUS_PATH, BUS_NAME, member, arguments, GLib.VariantType.new(result_type),
        Gio.DBusCallFlags.NO_AUTO_START, 1000, None,
    ).unpack()[0]


def emit(connection, notification_id, key, path=NOTIFICATION_PATH, signature="(us)"):
    connection.emit_signal(
        None, path, NOTIFICATIONS, "ActionInvoked", GLib.Variant(signature, (notification_id, key)),
    )
    bus_call(connection, "GetId", None, "(s)")


@contextmanager
def private_bus():
    with tempfile.TemporaryDirectory(prefix="sportray-action-bus-") as temporary:
        address = f"unix:path={temporary}/bus"
        with running_process([
            "/usr/bin/dbus-daemon", "--session", "--nofork", f"--address={address}", "--print-address=1",
        ]) as daemon:
            if wait_line(daemon.stdout).split(",guid=", 1)[0] != address:
                raise AssertionError("Unexpected D-Bus address")
            yield Path(temporary), address


class NotificationActionListenerTests(unittest.TestCase):
    def test_accepts_only_typed_signals_from_current_notification_daemon(self):
        with private_bus() as (_, address):
            old_daemon = peer(address)
            new_daemon = peer(address)
            environment = dict(os.environ, DBUS_SESSION_BUS_ADDRESS=address)
            with running_process([
                "/usr/bin/python3", "-I", str(ROOT / "scripts/notification-action-listener.py"),
            ], env=environment) as listener:
                self.assertEqual(wait_line(listener.stdout), "unavailable")
                request_name = GLib.Variant("(su)", (NOTIFICATIONS, 0))
                self.assertEqual(bus_call(old_daemon, "RequestName", request_name, "(u)"), 1)
                first_ready = wait_line(listener.stdout)
                self.assertRegex(first_ready, r"^ready [0-9a-f]{32}$")
                action_prefix = f"sportray.open-game.{first_ready.split()[1]}."
                first_action = action_prefix + "1"
                emit(new_daemon, 1, first_action)
                emit(old_daemon, 0, first_action)
                emit(old_daemon, 1, first_action, path="/wrong/path")
                emit(old_daemon, 1, first_action, signature="(is)")
                emit(old_daemon, 1, action_prefix + "01")
                emit(old_daemon, 1, first_action + "0" * 10)
                emit(old_daemon, 1, first_action + "0" * 200)
                emit(old_daemon, 1, "default")
                emit(old_daemon, 4294967295, first_action)
                self.assertEqual(wait_line(listener.stdout), f"open 4294967295 {first_action}")

                release_name = GLib.Variant("(s)", (NOTIFICATIONS,))
                self.assertEqual(bus_call(old_daemon, "ReleaseName", release_name, "(u)"), 1)
                self.assertEqual(wait_line(listener.stdout), "unavailable")
                self.assertEqual(bus_call(new_daemon, "RequestName", request_name, "(u)"), 1)
                second_ready = wait_line(listener.stdout)
                self.assertRegex(second_ready, r"^ready [0-9a-f]{32}$")
                self.assertNotEqual(second_ready, first_ready)
                second_action = f"sportray.open-game.{second_ready.split()[1]}.1234567890"
                emit(old_daemon, 1, second_action)
                emit(new_daemon, 1, first_action)
                emit(new_daemon, 1, second_action)
                self.assertEqual(wait_line(listener.stdout), f"open 1 {second_action}")
            for connection in (old_daemon, new_daemon):
                connection.close_sync(None)

    def test_real_quickshell_delivery_receipt_click_and_dedupe(self):
        with private_bus() as (temporary, address):
            home = temporary / "home"
            runtime = temporary / "runtime"
            config = temporary / "config"
            home.mkdir(mode=0o700)
            runtime.mkdir(mode=0o700)
            config.mkdir()
            shutil.copytree(ROOT / "model", config / "model")
            for filename in ("scripts/notification-action-listener.py", "services/NotificationService.qml"):
                target = config / filename
                target.parent.mkdir()
                shutil.copyfile(ROOT / filename, target)
            harness = (ROOT / "tests/runtime/notification-action.qml").read_text()
            (config / "shell.qml").write_text(harness.replace('"../../', '"'))
            environment = dict(os.environ, DBUS_SESSION_BUS_ADDRESS=address,
                HOME=str(home), XDG_CONFIG_HOME=str(home / ".config"), XDG_CACHE_HOME=str(home / ".cache"),
                XDG_STATE_HOME=str(home / ".local/state"), XDG_DATA_HOME=str(home / ".local/share"),
                XDG_RUNTIME_DIR=str(runtime), QT_QPA_PLATFORM="offscreen", QT_QPA_PLATFORMTHEME="",
                QS_DISABLE_FILE_WATCHER="1", TZ="America/New_York")
            for key in ("DISPLAY", "WAYLAND_DISPLAY", "HYPRLAND_INSTANCE_SIGNATURE", "QS_CONFIG_NAME", "QS_MANIFEST"):
                environment.pop(key, None)
            completed = subprocess.run(["/usr/bin/quickshell", "-n", "--no-color", "-p", str(config)],
                env=environment, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=12)
            self.assertEqual(completed.returncode, 0, completed.stdout)
            self.assertNotIn("NOTIFICATION_ACTION_TEST FAIL", completed.stdout)
            self.assertIn("NOTIFICATION_ACTION_TEST PASS", completed.stdout)


if __name__ == "__main__":
    unittest.main()
