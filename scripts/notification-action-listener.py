#!/usr/bin/python3
"""Forward Sportray action signals from the session notification daemon."""

import re
import secrets

from gi.repository import Gio, GLib


NOTIFICATIONS = "org.freedesktop.Notifications"
NOTIFICATION_PATH = "/org/freedesktop/Notifications"
ACTION = "ActionInvoked"
MAX_ACTION_PAYLOAD_BYTES = 128


class NotificationActions:
    def __init__(self):
        self.connection = None
        self.subscription = 0
        self.owner = None
        self.action_pattern = None

    def appeared(self, connection, _name, owner):
        nonce = secrets.token_hex(16)
        self.connection = connection
        self.owner = owner
        self.action_pattern = re.compile(r"sportray\.open-game\." + nonce + r"\.[1-9][0-9]{0,9}")
        self.subscription = connection.signal_subscribe(
            owner, NOTIFICATIONS, ACTION, NOTIFICATION_PATH, None,
            Gio.DBusSignalFlags.NONE, self.invoked,
        )
        # Order the match rule before reporting readiness, and confirm that the
        # name still belongs to the unique connection we subscribed to.
        try:
            current_owner = connection.call_sync(
                "org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus",
                "GetNameOwner", GLib.Variant("(s)", (NOTIFICATIONS,)), GLib.VariantType.new("(s)"),
                Gio.DBusCallFlags.NONE, 1000, None,
            ).get_child_value(0).get_string()
        except GLib.Error:
            current_owner = None
        if current_owner == owner:
            print(f"ready {nonce}", flush=True)
        else:
            self.vanished(connection, _name)

    def vanished(self, _connection, _name):
        self.owner = None
        self.action_pattern = None
        if self.subscription:
            self.connection.signal_unsubscribe(self.subscription)
            self.subscription = 0
        self.connection = None
        print("unavailable", flush=True)

    def invoked(self, _connection, sender, _path, _interface, _member, payload, *_user_data):
        if (not self.action_pattern or sender != self.owner or payload.get_type_string() != "(us)"
                or payload.get_size() > MAX_ACTION_PAYLOAD_BYTES):
            return
        notification_id = payload.get_child_value(0).get_uint32()
        action = payload.get_child_value(1).get_string()
        if notification_id and self.action_pattern.fullmatch(action):
            print(f"open {notification_id} {action}", flush=True)


def main():
    actions = NotificationActions()
    watch = Gio.bus_watch_name(
        Gio.BusType.SESSION, NOTIFICATIONS, Gio.BusNameWatcherFlags.NONE,
        actions.appeared, actions.vanished,
    )
    try:
        GLib.MainLoop().run()
    finally:
        Gio.bus_unwatch_name(watch)


if __name__ == "__main__":
    main()
