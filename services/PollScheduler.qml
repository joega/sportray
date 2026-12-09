import QtQuick
import "../model/PollPolicy.js" as PollPolicy
import "../model/DateModel.js" as DateModel

// One timer for the whole fetch service. The scheduler emits refresh intent;
// FetchService remains the owner of the existing per-league request processes.
Item {
  id: root

  property var games: []
  property var favoriteTeamIds: []
  property var enabledLeagues: []
  property string selectedDateKey: ""
  property bool panelOpen: false
  property bool initialized: false
  property double nowMs: Date.now()
  property double timerDueAtMs: 0
  property double allLeaguesRetryAtMs: 0
  readonly property real jitterUnit: Math.random()

  readonly property int jitterSeed: PollPolicy.seedForGames(root.games)
  readonly property var cadence: PollPolicy.selectCadence(
    root.games, root.favoriteTeamIds, root.panelOpen, root.nowMs, root.jitterSeed,
    root.selectedDateKey, DateModel.localDateKey(new Date(root.nowMs)))
  readonly property int intervalMs: PollPolicy.spreadIntervalMs(
    root.cadence.intervalMs, root.jitterUnit)
  readonly property string cadenceKind: root.cadence.kind

  signal refreshRequested(string reason)

  function armTimer(requestedDueAt, now) {
    var dueAt = pollTimer.running && root.timerDueAtMs > 0
      ? PollPolicy.earliestDeadline(root.timerDueAtMs, requestedDueAt)
      : requestedDueAt
    // Retained live scores still select a live cadence. When every enabled
    // league is in backoff, the first legal retry is a better wakeup time.
    if (root.allLeaguesRetryAtMs > now) dueAt = Math.max(dueAt, root.allLeaguesRetryAtMs)
    if (pollTimer.running && dueAt === root.timerDueAtMs) return
    root.timerDueAtMs = dueAt
    pollTimer.interval = PollPolicy.delayUntil(dueAt, now)
    pollTimer.restart()
  }

  function restartTimer() {
    var now = Date.now()
    root.armTimer(now + root.intervalMs, now)
  }

  function scheduleRetry(delayMs) {
    var delay = Math.max(1, Number(delayMs) || 1)
    var now = Date.now()
    root.armTimer(now + delay, now)
  }

  function requestRefresh(reason) {
    root.nowMs = Date.now()
    console.debug("Sportray polling", reason, root.cadenceKind, root.intervalMs)
    root.restartTimer()
    root.refreshRequested(reason)
  }

  function refreshIfDue(now) {
    if (!pollTimer.running || root.enabledLeagues.length === 0 || root.timerDueAtMs <= 0
        || now < Math.max(root.timerDueAtMs, root.allLeaguesRetryAtMs)) return
    // A suspended session can advance wall time while the relative Qt timer
    // is still armed. Consume the missed deadline once through the normal path.
    pollTimer.stop()
    root.requestRefresh("timer")
  }

  function manualRefresh() {
    root.requestRefresh("manual")
  }

  // Input change handlers can run before the cadence binding has updated.
  // Rearm when the interval itself changes so a live slate shortens idle polling.
  onIntervalMsChanged: {
    if (root.initialized) root.restartTimer()
  }

  onAllLeaguesRetryAtMsChanged: {
    if (!root.initialized) return
    var now = Date.now()
    root.armTimer(root.allLeaguesRetryAtMs > now ? root.allLeaguesRetryAtMs : now + root.intervalMs, now)
  }

  onEnabledLeaguesChanged: {
    if (root.initialized) root.requestRefresh("enabled-leagues-changed")
  }

  Component.onCompleted: {
    root.initialized = true
    root.requestRefresh("initialization")
  }

  Component.onDestruction: pollTimer.stop()

  Timer {
    id: pollTimer
    repeat: false
    interval: root.intervalMs
    onTriggered: root.requestRefresh("timer")
  }
}
