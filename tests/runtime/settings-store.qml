import QtQuick
import Quickshell

// Run by test-settings-store.py with an isolated HOME and runtime directory.
// Load only SettingsStore: no desktop shell, providers, windows or IPC hooks.
ShellRoot {
  id: root
  property var store: null
  property var watcher: null
  readonly property bool testFavoriteMigration: Quickshell.env("SPORTRAY_TEST_FAVORITE_MIGRATION") === "1"
  property string stage: Quickshell.env("SPORTRAY_TEST_SETTINGS_PHASE")
    || (testFavoriteMigration ? "migration" : "creation")
  property int ticks: 0

  function fail(message) {
    console.error("SETTINGS_TEST FAIL " + message)
    poll.stop()
  }

  Component.onCompleted: {
    // The Python runner copies this harness to the isolated config root.
    var component = Qt.createComponent(Qt.resolvedUrl("services/SettingsStore.qml"))
    if (component.status !== Component.Ready) {
      fail(component.errorString())
      return
    }
    store = component.createObject(root)
    if (!store) { fail("store creation"); return }
    // Inspect the existing metadata watcher without adding a production hook
    // or requesting FileView.text()/data(), which would itself initiate a read.
    for (var i = 0; i < store.data.length; i++) {
      var item = store.data[i]
      if ("watchChanges" in item && item.watchChanges === true) watcher = item
    }
    if (!watcher) { fail("watcher not found"); return }
    poll.start()
  }

  Timer {
    id: poll
    interval: 20
    repeat: true
    onTriggered: {
      if (++root.ticks > 400) { root.fail("timeout at " + root.stage); return }
      if (root.watcher.preload || root.watcher.loaded) {
        root.fail("FileView content preload at " + root.stage)
        return
      }
      if (!root.store.ready || root.store.helperOperation !== "" || root.store.writePending) return
      if (root.watcher.path !== root.store.statePath) { root.fail("watcher path not admitted"); return }
      if (root.stage === "save-quiet-hours" && root.store.loadStatus === "valid") {
        if (root.store.settings.notifications.quietHours !== undefined
            || root.store.setNotificationQuietHours(true, 0, 0)
            || !root.store.setNotificationQuietHours(true, 1350, 390)
            || !root.store.toggleNotification("gameFinal")) {
          root.fail("quiet-hours defaults, invalid range, or saved edits")
          return
        }
        root.stage = "quiet-hours-saved"
      } else if (root.stage === "reload-quiet-hours" && root.store.loadStatus === "valid") {
        var quiet = root.store.settings.notifications.quietHours
        if (!quiet || !quiet.enabled || quiet.startMinutes !== 1350 || quiet.endMinutes !== 390
            || !root.store.setNotificationQuietHours(false, quiet.startMinutes, quiet.endMinutes)) {
          root.fail("saved quiet hours did not survive restart")
          return
        }
        root.stage = "quiet-hours-disabled"
      } else if (root.stage === "quiet-hours-saved" || root.stage === "quiet-hours-disabled") {
        console.log("SETTINGS_TEST " + root.stage)
        stop()
      } else if (root.stage === "save-team-alerts" && root.store.loadStatus === "valid") {
        var store = root.store
        if (store.settings.teamNotifications !== undefined
            || !store.setFavoriteTeam("nhl:6", true, "Bruins")
            || !store.toggleNotification("gameFinal")
            || !store.setTeamNotificationsCustomized("nhl:6", true)
            || !store.toggleTeamNotification("nhl:6", "scoreChange")
            || !store.setFavoriteTeam("nhl:6", false, "Bruins")
            || store.settings.teamNotifications !== undefined
            || !store.undoFeedback()
            || store.settings.teamNotifications?.["nhl:6"]?.scoreChange !== true) {
          root.fail("team notification defaults, customize, and favorite Undo")
          return
        }
        root.stage = "team-alerts-saved"
      } else if (root.stage === "reload-team-alerts" && root.store.loadStatus === "valid") {
        var flags = root.store.settings.teamNotifications?.["nhl:6"]
        if (!flags || !flags.scoreChange || !flags.gameFinal || root.store.settings.notifications.scoreChange
            || !root.store.setTeamNotificationsCustomized("nhl:6", false)) {
          root.fail("saved team notification flags did not survive restart")
          return
        }
        root.stage = "team-alerts-reset"
      } else if (root.stage === "team-alerts-saved" || root.stage === "team-alerts-reset") {
        console.log("SETTINGS_TEST " + root.stage)
        stop()
      } else if (root.stage === "migration" && root.store.loadStatus === "valid") {
        var settings = root.store.settings
        if (JSON.stringify(settings.favoriteTeamIds) !== '["mlb:2"]'
            || JSON.stringify(settings.favoriteTeamReviewIds) !== '["nfl:6","nba:18"]'
            || !settings.notifications.enabled) {
          root.fail("legacy favorite migration")
          return
        }
        if (!root.store.resolveFavoriteReview("nfl:6", "nfl:3")) {
          root.fail("explicit favorite selection")
          return
        }
        root.stage = "selection"
      } else if (root.stage === "selection" && root.store.loadStatus === "valid") {
        console.log("SETTINGS_TEST favorite-migration")
        stop()
      } else if (root.stage === "creation" && root.store.loadStatus === "valid") {
        // Initial missing-file recovery writes defaults. A valid reload proves
        // the real parent-directory watcher delivered file-creation notification.
        root.stage = "atomic"
        console.log("SETTINGS_TEST created")
      } else if (root.stage === "atomic" && root.store.settings.ticker.speed === "slow") {
        root.stage = "change"
        console.log("SETTINGS_TEST atomic")
      } else if (root.stage === "change" && root.store.settings.ticker.speed === "fast") {
        root.stage = "rearm"
        console.log("SETTINGS_TEST changed")
      } else if (root.stage === "rearm" && root.store.settings.ticker.speed === "normal") {
        console.log("SETTINGS_TEST PASS")
        stop()
      }
    }
  }
}
