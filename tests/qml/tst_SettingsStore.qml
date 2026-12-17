import QtQuick
import QtTest
import "../../model/SettingsModel.js" as SettingsModel
import "../../model/StateModel.js" as StateModel
import "../../model/TransitionDedupe.js" as TransitionDedupe
import "../../model/WatchPolicy.js" as WatchPolicy

TestCase {
  id: testCase
  name: "SettingsStore"
  property var store: null
  property var process: null
  property var watcher: null

  function stateText(speed) {
    var settings = SettingsModel.createDefaults()
    settings.ticker.speed = speed || "normal"
    return JSON.stringify(StateModel.createState(settings, TransitionDedupe.createDefaults(),
      SettingsModel, TransitionDedupe, Date.now(), [], WatchPolicy))
  }

  function init() {
    failOnWarning(/.?/)
    var component = Qt.createComponent(Qt.resolvedUrl("../../services/SettingsStore.qml"))
    compare(component.status, Component.Ready, component.errorString())
    store = component.createObject(testCase)
    verify(store !== null)
    process = findChild(store, "fixtureProcess")
    watcher = findChild(store, "fixtureFileView")
    verify(process !== null)
    verify(watcher !== null)
  }

  function cleanup() {
    if (store) store.destroy()
    store = null
    process = null
    watcher = null
    wait(0)
  }

  function armWatcher(code, text) {
    compare(watcher.path, "")
    process.finish(code, text)
    compare(watcher.path, store.statePath)
    compare(store.ready, false)
    compare(store.helperOperation, "read")
    compare(process.command, ["/usr/bin/python3", store.helperPath, "read"])
    compare(process.starts, 2)
  }

  function loadInitialState(code, text) {
    armWatcher(code, text)
    process.finish(code, text)
  }

  function test_startupUsesOnlyHelperForContents() {
    compare(watcher.preload, false)
    compare(watcher.watchChanges, true)
    compare(watcher.path, "")
    compare(process.starts, 1)
    compare(process.command, ["/usr/bin/python3", store.helperPath, "read"])
    loadInitialState(0, stateText("slow"))
    compare(store.loadStatus, "valid")
    compare(store.settings.ticker.speed, "slow")
    compare(process.starts, 2)
  }

  function test_changeNotificationReloadsOnlyAfterActiveWrite() {
    loadInitialState(0, stateText("slow"))
    store.setTicker("speed", "fast")
    compare(store.helperOperation, "write")
    compare(JSON.parse(process.command[4]).ticker.speed, "fast")
    // File replacement notifications during a write coalesce into one read.
    watcher.fileChanged()
    watcher.fileChanged()
    compare(process.starts, 3)
    compare(store.readQueued, true)
    process.finish(0, "")
    compare(process.starts, 4)
    compare(store.helperOperation, "read")
    process.finish(0, stateText("normal"))
    compare(store.settings.ticker.speed, "normal")
    compare(store.readQueued, false)
    compare(process.starts, 4)
  }

  function test_notificationsKeepSerializedLatestWrite() {
    loadInitialState(0, stateText("slow"))
    store.setTicker("speed", "normal")
    store.setTicker("speed", "fast")
    watcher.fileChanged()
    compare(process.starts, 3)
    process.finish(0, "")
    compare(process.starts, 4)
    compare(store.helperOperation, "write")
    compare(JSON.parse(process.command[4]).ticker.speed, "fast")
    process.finish(0, "")
    compare(store.helperOperation, "read")
    process.finish(0, stateText("fast"))
    compare(store.settings.ticker.speed, "fast")
    compare(store.writePending, false)
    compare(store.pendingWrite, null)
  }

  function test_bettingOddsPersistThroughTickerWritesAndReloads() {
    loadInitialState(0, stateText("slow"))
    compare(store.settings.hideBettingOdds, undefined)
    var enabled = store.settings.enabledLeagues
    var followed = store.settings.followedLeagueIds
    verify(store.setBettingOddsVisible(false))
    compare(store.settings.hideBettingOdds, true)
    verify(store.settings.enabledLeagues === enabled && store.settings.followedLeagueIds === followed)
    var hidden = JSON.parse(process.command[4])
    compare(hidden.hideBettingOdds, true)
    verify(store.setTicker("speed", "fast"))
    process.finish(0, "")
    var saved = JSON.parse(process.command[4])
    compare(saved.hideBettingOdds, true)
    compare(saved.ticker.speed, "fast")
    watcher.fileChanged()
    process.finish(0, "")
    process.finish(0, JSON.stringify(saved))
    compare(store.settings.hideBettingOdds, true)
    verify(store.settings.enabledLeagues === enabled && store.settings.followedLeagueIds === followed)
    verify(store.setBettingOddsVisible(true))
    compare(store.settings.hideBettingOdds, undefined)
    var visible = JSON.parse(process.command[4])
    compare(visible.hideBettingOdds, undefined)
    compare(visible.ticker.speed, "fast")
    compare(visible.notifications, hidden.notifications)
    compare(visible.favoriteTeamIds, hidden.favoriteTeamIds)
  }

  function test_timedSnoozePersistsAndCanResume() {
    var saved = JSON.parse(stateText())
    saved.notifications.enabled = true
    saved.notifications.scoreChange = true
    loadInitialState(0, JSON.stringify(saved))
    compare(SettingsModel.notificationSnoozeUntil(store.settings), 0)

    var startedAt = Date.now()
    verify(store.snoozeNotifications())
    var snoozed = process.command[4]
    var until = JSON.parse(snoozed).notifications.snoozedUntilMs
    verify(until >= startedAt + 3600000 && until <= Date.now() + 3600000)
    verify(!store.snoozeNotifications())
    compare(JSON.parse(snoozed).notifications.scoreChange, true)
    process.finish(0, "")

    watcher.fileChanged()
    process.finish(0, snoozed)
    compare(SettingsModel.notificationSnoozeUntil(store.settings), until)
    verify(store.resumeNotifications())
    compare(JSON.parse(process.command[4]).notifications.snoozedUntilMs, undefined)
    compare(JSON.parse(process.command[4]).notifications.scoreChange, true)
    compare(SettingsModel.notificationSnoozeUntil(store.settings), 0)
  }

  function test_resumeSnoozePreservesConcurrentPreferenceChanges() {
    var saved = JSON.parse(stateText())
    saved.notifications.enabled = true
    saved.notifications.snoozedUntilMs = Date.now() + 3600000
    loadInitialState(0, JSON.stringify(saved))

    watcher.fileChanged()
    verify(store.resumeNotifications())
    saved.notifications.gameStart = true
    process.finish(0, JSON.stringify(saved))
    var merged = JSON.parse(process.command[4])
    compare(merged.notifications.gameStart, true)
    compare(merged.notifications.snoozedUntilMs, undefined)
  }

  function test_pregameLeadPersistsAndDefaultsWithoutChangingOtherAlerts() {
    var saved = JSON.parse(stateText())
    saved.notifications.enabled = true
    saved.notifications.snoozedUntilMs = Date.now() + 3600000
    loadInitialState(0, JSON.stringify(saved))
    compare(SettingsModel.pregameReminderLeadMinutes(store.settings), 30)
    verify(!store.setPregameReminderLeadMinutes("60"))
    verify(!store.setPregameReminderLeadMinutes(45))
    verify(store.setPregameReminderLeadMinutes(60))
    var written = process.command[4]
    var notifications = JSON.parse(written).notifications
    compare(notifications.pregameReminderLeadMinutes, 60)
    compare(notifications.pregameReminder, false)
    compare(notifications.enabled, true)
    compare(notifications.snoozedUntilMs, saved.notifications.snoozedUntilMs)
    process.finish(0, "")

    watcher.fileChanged()
    process.finish(0, written)
    compare(SettingsModel.pregameReminderLeadMinutes(store.settings), 60)
    watcher.fileChanged()
    verify(store.setPregameReminderLeadMinutes(30))
    notifications.gameStart = true
    saved.notifications = notifications
    process.finish(0, JSON.stringify(saved))
    var merged = JSON.parse(process.command[4]).notifications
    compare(merged.pregameReminderLeadMinutes, undefined)
    compare(merged.gameStart, true)
    compare(merged.snoozedUntilMs, saved.notifications.snoozedUntilMs)
    compare(SettingsModel.pregameReminderLeadMinutes(store.settings), 30)
  }

  function test_favoriteOrderPersistsWithoutChangingLeagueLists() {
    var state = JSON.parse(stateText())
    state.favoriteTeamIds = ["nhl:6", "nfl:17", "nhl:12"]
    state.followedLeagueIds = ["nhl"]
    loadInitialState(0, JSON.stringify(state))
    var enabled = store.settings.enabledLeagues
    var followed = store.settings.followedLeagueIds
    verify(!store.moveFavoriteTeam("nhl:6", "up"))
    compare(process.starts, 2)
    verify(store.moveFavoriteTeam("nfl:17", "up"))
    var payload = process.command[4]
    compare(JSON.parse(payload).favoriteTeamIds, ["nfl:17", "nhl:6", "nhl:12"])
    verify(store.settings.enabledLeagues === enabled && store.settings.followedLeagueIds === followed)
    process.finish(0, "")
    watcher.fileChanged()
    process.finish(0, payload)
    compare(store.settings.favoriteTeamIds, ["nfl:17", "nhl:6", "nhl:12"])
    verify(store.settings.enabledLeagues === enabled && store.settings.followedLeagueIds === followed)
    verify(!store.feedbackAction)
  }

  function test_queuedFavoriteOrderRebasesOverExternalChange() {
    var state = JSON.parse(stateText())
    state.favoriteTeamIds = ["nhl:6", "nhl:12", "nhl:13"]
    loadInitialState(0, JSON.stringify(state))
    watcher.fileChanged()
    verify(store.moveFavoriteTeam("nhl:6", "down"))
    verify(store.moveFavoriteTeam("nhl:6", "down"))
    state.favoriteTeamIds = ["nhl:10", "nhl:6", "nhl:12"]
    state.notifications.scoreChange = true
    process.finish(0, JSON.stringify(state))
    var payload = JSON.parse(process.command[4])
    compare(payload.favoriteTeamIds, ["nhl:10", "nhl:12", "nhl:6"])
    compare(payload.notifications.scoreChange, true)
  }

  function test_recovery_data() {
    return [
      {tag: "missing", code: 2, text: "", status: "missing"},
      {tag: "malformed", code: 0, text: "{invalid", status: "invalid-json"}
    ]
  }

  function test_recovery(data) {
    loadInitialState(data.code, data.text)
    compare(store.ready, true)
    compare(store.loadStatus, data.status)
    compare(store.recovered, true)
    compare(store.helperOperation, "write")
    compare(JSON.parse(process.command[4]).schemaVersion, SettingsModel.SCHEMA_VERSION)
    process.finish(0, "")
    // The real watcher supplies this signal after creation/replacement. Here
    // only its delivery into the actual store's helper path is under test.
    watcher.fileChanged()
    compare(store.helperOperation, "read")
    process.finish(0, stateText("slow"))
    compare(store.loadStatus, "valid")
    compare(store.settings.ticker.speed, "slow")
  }

  function test_legacyFavoriteReview_data() {
    return [{tag: "schema-1", version: 1}, {tag: "schema-2", version: 2}]
  }

  function test_legacyFavoriteReview(data) {
    var legacy = JSON.parse(stateText())
    legacy.schemaVersion = data.version
    legacy.favoriteTeamIds = ["nhl:6", "nfl:6", "nba:20", "nfl:17"]
    delete legacy.favoriteTeamReviewIds
    loadInitialState(0, JSON.stringify(legacy))
    compare(store.loadStatus, "migrated")
    compare(store.settings.favoriteTeamIds, ["nhl:6", "nfl:17"])
    compare(store.settings.favoriteTeamReviewIds, ["nfl:6", "nba:20"])
    verify(!store.isFavoriteTeam("nfl:6"))
    verify(!store.isFavoriteTeam("nfl:3"))
    compare(store.helperOperation, "write")
    var migrated = process.command[4]
    compare(JSON.parse(migrated).schemaVersion, 3)
    compare(JSON.parse(migrated).favoriteTeamReviewIds, ["nfl:6", "nba:20"])
    process.finish(0, "")
    watcher.fileChanged()
    process.finish(0, migrated)
    compare(store.loadStatus, "valid")
    compare(store.helperOperation, "")
    verify(!store.resolveFavoriteReview("nfl:6", "nfl:17"))
    verify(!store.resolveFavoriteReview("nfl:6"))
    verify(store.resolveFavoriteReview("nfl:6", "nfl:6"))
    process.finish(0, "")
    verify(store.resolveFavoriteReview("nba:20", ""))
    var resolved = process.command[4]
    compare(JSON.parse(resolved).favoriteTeamIds, ["nhl:6", "nfl:17", "nfl:6"])
    compare(JSON.parse(resolved).favoriteTeamReviewIds, [])
    process.finish(0, "")
    watcher.fileChanged()
    process.finish(0, resolved)
    compare(store.loadStatus, "valid")
    verify(store.isFavoriteTeam("nfl:6"))
  }

  function test_reviewSurvivesPendingPreferenceChanges() {
    var saved = JSON.parse(stateText())
    saved.favoriteTeamReviewIds = ["nfl:6", "nba:20"]
    loadInitialState(0, JSON.stringify(saved))
    watcher.fileChanged()
    verify(store.setTicker("speed", "fast"))
    verify(store.toggleNotification("gameStart"))
    verify(store.resolveFavoriteReview("nfl:6", "nfl:3"))
    saved.enabledLeagues.push("mlb")
    saved.favoriteTeamReviewIds.push("mlb:3")
    process.finish(0, JSON.stringify(saved))
    compare(store.helperOperation, "write")
    var merged = JSON.parse(process.command[4])
    compare(merged.enabledLeagues, ["nhl", "mlb"])
    compare(merged.favoriteTeamIds, ["nfl:3"])
    compare(merged.favoriteTeamReviewIds, ["nba:20", "mlb:3"])
    compare(merged.ticker.speed, "fast")
    compare(merged.notifications.gameStart, true)
  }

  function test_reviewSelectionCannotExceedFavoritesLimit() {
    var saved = JSON.parse(stateText())
    saved.favoriteTeamReviewIds = ["nfl:6"]
    for (var i = 1; i <= 31; i++) saved.favoriteTeamIds.push("nhl:" + i)
    loadInitialState(0, JSON.stringify(saved))
    watcher.fileChanged()
    verify(store.resolveFavoriteReview("nfl:6", "nfl:3"))
    saved.favoriteTeamIds.push("nhl:32")
    process.finish(0, JSON.stringify(saved))
    compare(store.helperOperation, "write")
    compare(JSON.parse(process.command[4]).favoriteTeamIds, saved.favoriteTeamIds)
    compare(JSON.parse(process.command[4]).favoriteTeamReviewIds, ["nfl:6"])
    process.finish(0, "")
    verify(!store.resolveFavoriteReview("nfl:6", "nfl:3"))
    compare(store.settings.favoriteTeamReviewIds, ["nfl:6"])
  }

  function test_futureStateRemainsOpaqueUntilCompatibleReload() {
    var future = " {\"schemaVersion\":99,\"privateFutureField\":true}\n"
    loadInitialState(0, future)
    compare(store.loadStatus, "unsupported-schema")
    compare(store.preservedRawStateText, future)
    store.setTicker("speed", "fast")
    compare(process.starts, 2)
    watcher.fileChanged()
    process.finish(0, stateText("slow"))
    compare(store.preservedRawStateText, "")
    compare(store.loadStatus, "valid")
    compare(store.settings.ticker.speed, "slow")
    store.setTicker("speed", "normal")
    compare(store.helperOperation, "write")
  }

  function test_rejectedObjectCannotBeOverwritten() {
    ignoreWarning("Sportray settings state rejected")
    loadInitialState(4, "")
    compare(store.loadStatus, "rejected")
    compare(store.ready, true)
    store.setTicker("speed", "fast")
    compare(process.starts, 2)
    compare(store.writePending, false)
    watcher.fileChanged()
    process.finish(0, stateText("slow"))
    compare(store.loadStatus, "valid")
    compare(store.preservedRawStateText, "")
  }

  function test_initialSnapshotCannotOverwriteReplacement_data() {
    return [
      {tag: "valid", code: 0, text: stateText("slow"), status: "valid"},
      {tag: "future", code: 0, text: "{\"schemaVersion\":99}", status: "unsupported-schema"},
      {tag: "rejected", code: 4, text: "", status: "rejected"}
    ]
  }

  function test_initialSnapshotCannotOverwriteReplacement(data) {
    // The first missing snapshot may be obsolete by the time the helper has
    // created the parent and the metadata watcher is admitted. Reconcile before
    // any automatic recovery write can replace externally published state.
    armWatcher(2, "")
    if (data.code === 4) ignoreWarning("Sportray settings state rejected")
    process.finish(data.code, data.text)
    compare(store.loadStatus, data.status)
    compare(store.ready, true)
    compare(process.starts, 2)
    compare(store.helperOperation, "")
    compare(store.writePending, false)
    if (data.status === "valid") compare(store.settings.ticker.speed, "slow")
    if (data.status === "unsupported-schema") compare(store.preservedRawStateText, data.text)
  }

  function test_helperReadFailureKeepsExistingParentWatcherRecoverable() {
    armWatcher(5, "")
    ignoreWarning("Sportray settings helper failed read")
    process.finish(5, "")
    compare(store.ready, false)
    compare(watcher.path, store.statePath)
    watcher.fileChanged()
    compare(store.helperOperation, "read")
    process.finish(0, stateText("slow"))
    compare(store.ready, true)
    compare(store.loadStatus, "valid")
    compare(store.settings.ticker.speed, "slow")
    compare(process.starts, 3)
  }
  function test_shutdownReadAdmission_data() {
    return [
      {tag: "compatible", code: 0, text: stateText("slow"), writes: true},
      {tag: "missing", code: 2, text: "", writes: true},
      {tag: "future", code: 0, text: '{"schemaVersion":99}', writes: false},
      {tag: "rejected", code: 4, text: "", writes: false},
      {tag: "failed", code: 5, text: "", writes: false}
    ]
  }

  function test_shutdownReadAdmission(data) {
    loadInitialState(0, stateText("normal"))
    watcher.fileChanged()
    store.setTicker("speed", "fast")
    compare(store.helperOperation, "read")
    verify(store.pendingWrite !== null)
    store.beginShutdown()
    compare(watcher.watchChanges, false)
    if (data.code === 4) ignoreWarning("Sportray settings state rejected")
    if (data.code === 5) ignoreWarning("Sportray settings helper failed read")
    var starts = process.starts
    process.finish(data.code, data.text)
    compare(process.starts, starts + (data.writes ? 1 : 0))
    if (data.writes) {
      compare(store.helperOperation, "write")
      compare(JSON.parse(process.command[4]).ticker.speed, "fast")
      process.finish(0, "")
    }
    compare(store.helperOperation, "")
    compare(store.writePending, false)
    compare(store.pendingWrite, null)
    store.reloadSettings()
    compare(process.starts, starts + (data.writes ? 1 : 0))
  }

}
