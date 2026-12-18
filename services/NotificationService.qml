import QtQuick
import Quickshell.Io
import "../model/DateModel.js" as DateModel
import "../model/CloseGamePolicy.js" as CloseGamePolicy
import "../model/NotificationModel.js" as NotificationModel
import "../model/NotificationDeliveryPolicy.js" as DeliveryPolicy
import "../model/LifecyclePolicy.js" as LifecyclePolicy
import "../model/PregameReminderPolicy.js" as PregameReminderPolicy
import "../model/SettingsModel.js" as SettingsModel
import "../model/TransitionDedupe.js" as TransitionDedupe
import "../model/TransitionDetector.js" as TransitionDetector

// Consumes only normalized games. Provider response parsing remains owned by
// the provider and league-fetch boundaries.
Item {
  id: root

  signal gameActionRequested(var target)

  property var games: []
  property var settingsStore: null
  property var previousGames: []
  property bool hasBaseline: false
  property bool hasReadyBaseline: false
  property var pendingDeliveries: []
  property var activeDelivery: null
  property var deliveryOutcome: ({status: "idle"})
  property string lastTestNotificationStatus: "idle"
  readonly property string testNotificationStatus: root.activeDelivery && !root.activeDelivery.event
    ? "sending" : root.pendingDeliveries.some(item => !item.delivery.event)
      ? "queued" : root.lastTestNotificationStatus
  property int droppedDeliveries: 0
  property int coalescedDeliveries: 0
  property bool stoppingDelivery: false
  property bool deliveryStarted: false
  readonly property var callbackOwner: LifecyclePolicy.createOwnerState()
  readonly property string actionHelperPath: decodeURIComponent(
    Qt.resolvedUrl("../scripts/notification-action-listener.py").toString().replace("file://", ""))
  readonly property bool actionListenerWanted: root.settingsStore?.ready === true
    && root.settingsStore.settings?.notifications?.enabled === true
  readonly property double snoozedUntilMs: SettingsModel.notificationSnoozeUntil(root.settingsStore?.settings)
  readonly property var quietHours: root.settingsStore?.settings?.notifications?.quietHours
  readonly property bool spoilerMode: root.settingsStore?.settings?.spoilerMode === true
  property string actionSession: ""
  property double actionSerial: 0
  property var gameActions: []
  property var sendingAction: null

  function applyQueue(result) {
    root.pendingDeliveries = result.pending
    root.droppedDeliveries += result.dropped + result.expired
    root.coalescedDeliveries += result.coalesced
  }

  function isQuiet(now) {
    return SettingsModel.quietHoursActive(root.settingsStore?.settings, now)
  }

  function refreshQuietHours(now) {
    if (root.pendingDeliveries.length && root.isQuiet(now)) root.discardQueuedGameAlerts()
  }

  function enqueue(deliveries, observedAt) {
    var now = Date.now()
    if ((root.snoozedUntilMs > now || root.isQuiet(now) || root.isQuiet(observedAt))
        && Array.isArray(deliveries)) {
      // Events arrive here after dedupe admission, including scheduled reminders
      // that stay eligible across snapshots. Muting only suppresses delivery.
      const previews = deliveries.filter(function(delivery) { return !delivery || !delivery.event })
      root.droppedDeliveries += deliveries.length - previews.length
      deliveries = previews
    }
    root.applyQueue(DeliveryPolicy.enqueue(root.pendingDeliveries, deliveries, now))
    root.drainQueue()
  }

  function discardQueuedGameAlerts() {
    var queued = root.pendingDeliveries
    var previews = queued.filter(function(item) { return !item.delivery.event })
    root.droppedDeliveries += queued.length - previews.length
    if (previews.length !== queued.length) root.pendingDeliveries = previews
  }

  function hideQueuedResults() {
    var games = root.currentGames()
    root.pendingDeliveries = root.pendingDeliveries.map(function(item) {
      var delivery = item.delivery
      if (!delivery.event || delivery.resultsHidden) return item
      var game = games.find(function(value) { return value && value.id === delivery.gameId })
      return Object.assign({}, item, {delivery: NotificationModel.hideDeliveryResult(delivery, game)})
    })
  }

  function currentGames() {
    return Array.isArray(root.games) ? root.games.slice() : []
  }

  function handleGamesChanged() {
    var current = root.currentGames()
    if (!root.hasBaseline) {
      root.previousGames = current
      root.hasBaseline = true
      return
    }

    // A snapshot arriving before settings load must still become the silent
    // baseline; it cannot be replayed as a startup notification later.
    if (!root.settingsStore || root.settingsStore.ready !== true) {
      root.previousGames = current
      return
    }

    // Reminders follow the same first-fetch suppression as transition alerts.
    // A startup snapshot must not become a notification merely because settings
    // finished loading after the scores arrived.
    if (!root.hasReadyBaseline) {
      root.previousGames = current
      root.hasReadyBaseline = true
      return
    }

    var previous = root.previousGames
    root.previousGames = current
    var nowMs = Date.now()
    var store = root.settingsStore
    var events = TransitionDetector.detectGames(previous, current).concat(
      root.pregameEvents(current, store, nowMs)
    ).concat(
      CloseGamePolicy.eligibleEvents(
        previous, current, store.settings,
        DateModel.localDateKey(new Date(nowMs)), store.watchedGames, nowMs, NotificationModel)
    )
    root.deliverEvents(events, current, store, nowMs)
  }

  function pregameEvents(current, store, nowMs) {
    return PregameReminderPolicy.eligibleEvents(current, store.settings, nowMs,
      DateModel.localDateKey(new Date(nowMs)), store.watchedGames, SettingsModel, NotificationModel)
  }

  function checkPregameReminders(nowMs) {
    var store = root.settingsStore
    if (!root.hasReadyBaseline || !store || store.ready !== true) return
    var current = root.currentGames()
    root.deliverEvents(root.pregameEvents(current, store, nowMs), current, store, nowMs)
  }

  function deliverEvents(events, current, store, nowMs) {
    if (events.length === 0 || typeof store.acceptTransitionEvents !== "function") return

    var deliveries = NotificationModel.buildDeliveries(
      events, current, store.settings, store.watchedGames, nowMs)
    if (deliveries.length === 0) return

    // Accept only events that pass favorite/watch and preference gating. The store
    // accepts these fingerprints before launch; failure must not replay them
    // or cause an unbounded retry loop.
    var accepted = store.acceptTransitionEvents(
      deliveries.map(function(delivery) { return delivery.event; }), Date.now())
    if (!Array.isArray(accepted) || accepted.length === 0) return

    var acceptedKeys = Object.create(null)
    for (var i = 0; i < accepted.length; i++) {
      var key = TransitionDedupe.fingerprintForEvent(accepted[i])
      if (key) acceptedKeys[key] = true
    }

    var ready = deliveries.filter(function(delivery) {
      if (acceptedKeys[delivery.fingerprint] !== true) return false
      delete acceptedKeys[delivery.fingerprint]
      return true
    })
    root.enqueue(ready, nowMs)
  }

  function drainQueue() {
    var now = Date.now()
    if (root.pendingDeliveries.length && (root.snoozedUntilMs > now || root.isQuiet(now)))
      root.discardQueuedGameAlerts()
    if (root.activeDelivery || notificationProcess.running) return
    root.applyQueue(DeliveryPolicy.prune(root.pendingDeliveries, now))
    if (!root.pendingDeliveries.length) return
    var next = root.pendingDeliveries[0].delivery
    root.pendingDeliveries = root.pendingDeliveries.slice(1)
    var action = null
    if (next.event) {
      var store = root.settingsStore
      var game = root.currentGames().find(function(value) { return value.id === next.gameId })
      if (!store || !store.ready || !NotificationModel.gameEventEnabled(
          next.event.type, game, store.settings, store.watchedGames, now)) {
        root.droppedDeliveries++
        root.deliveryOutcome = {status: "suppressed"}
        root.deferDrain()
        return
      }
      if (root.spoilerMode) next = NotificationModel.hideDeliveryResult(next, game)
      root.startActionListener()
      action = root.buildGameAction(game)
    }
    root.activeDelivery = next
    root.stoppingDelivery = false
    root.deliveryStarted = false
    root.deliveryOutcome = {status: "sending"}
    root.sendingAction = action
    notificationProcess.command = action
      ? NotificationModel.notificationArgv(next.headline, next.description, action.key) : next.argv
    notificationProcess.running = true
    deliveryDeadline.restart()
  }

  function finishDelivery(status, exitCode) {
    if (!root.activeDelivery) return
    deliveryDeadline.stop()
    deliveryKill.stop()
    var action = root.sendingAction
    root.sendingAction = null
    if (!root.activeDelivery.event) root.lastTestNotificationStatus = status
    root.activeDelivery = null
    root.deliveryOutcome = {status: status, exitCode: exitCode}
    if (status !== "delivered") console.warn("Sportray notification helper failed", status, exitCode)
    if (status === "delivered" && action && action.id > 0) {
      // The daemon owns notification lifetimes. Retain a bounded set for
      // actionable notifications in this daemon session only.
      root.gameActions = root.gameActions.slice(-63).concat([action])
      if (action.requestedId === action.id) root.openGameAction(action.id, action.key)
    }
    root.deferDrain()
  }

  function startActionListener() {
    if (root.actionListenerWanted && !actionListener.running) actionListener.running = true
  }

  function setActionSession(session) {
    if (root.actionSession === session) return
    root.actionSession = session
    root.actionSerial = 0
    root.gameActions = []
    root.sendingAction = null
  }

  function buildGameAction(game) {
    if (!root.actionListenerWanted || !root.actionSession || root.actionSerial >= 9999999999
        || game.isValid !== true || typeof game.league !== "string" || !game.league
        || typeof game.id !== "string" || !game.id.startsWith(game.league + ":")
        || game.id.length <= game.league.length + 1 || typeof game.startTime !== "string") return null
    var dateKey = DateModel.dateKeyFromTimestamp(game.startTime)
    if (!DateModel.isDateKey(dateKey)) return null
    root.actionSerial++
    return {
      key: "sportray.open-game." + root.actionSession + "." + root.actionSerial,
      target: {gameId: game.id, league: game.league, dateKey: dateKey},
      id: 0,
      requestedId: 0
    }
  }

  function readActionFrame(line) {
    if (!root.actionListenerWanted) return
    var session = /^ready ([0-9a-f]{32})$/.exec(line)
    if (session) {
      root.setActionSession(session[1])
      return
    }
    if (line === "unavailable") {
      root.setActionSession("")
      return
    }
    var activation = /^open ([1-9][0-9]{0,9}) (sportray\.open-game\.([0-9a-f]{32})\.[1-9][0-9]{0,9})$/.exec(line)
    if (activation && activation[3] === root.actionSession && Number(activation[1]) <= 4294967295)
      root.openGameAction(Number(activation[1]), activation[2])
  }

  function readDeliveryReceipt(line) {
    var receipt = /^u ([1-9][0-9]{0,9})$/.exec(line)
    if (root.sendingAction && receipt && Number(receipt[1]) <= 4294967295)
      root.sendingAction.id = Number(receipt[1])
  }

  function openGameAction(id, key) {
    var index = root.gameActions.findIndex(function(action) { return action.id === id && action.key === key })
    if (index < 0) {
      // A click may arrive before the Notify process has drained its reply.
      if (root.sendingAction && root.sendingAction.key === key) root.sendingAction.requestedId = id
      return
    }
    var action = root.gameActions[index]
    root.gameActions = root.gameActions.slice(0, index).concat(root.gameActions.slice(index + 1))
    root.gameActionRequested(action.target)
  }

  function deferDrain() {
    var owner = root.callbackOwner
    Qt.callLater(function() {
      if (!owner || !owner.alive) return
      // FailedToStart emits runningChanged but no exited on installed Quickshell.
      if (root.activeDelivery && !notificationProcess.running && !root.deliveryStarted)
        root.finishDelivery(root.stoppingDelivery ? "timeout" : "unavailable", -1)
      else root.drainQueue()
    })
  }

  // Settings preview deliberately bypasses event preferences and dedupe. It
  // exercises the same desktop notification interface and typed argv boundary as
  // real alerts without changing persisted notification state.
  function sendTestNotification() {
    var delivery = NotificationModel.buildTestDelivery()
    root.lastTestNotificationStatus = "not-sent"
    root.enqueue([delivery])
  }

  onGamesChanged: root.handleGamesChanged()
  onSpoilerModeChanged: if (root.spoilerMode) root.hideQueuedResults()
  onQuietHoursChanged: root.refreshQuietHours(Date.now())
  onSnoozedUntilMsChanged: {
    if (root.snoozedUntilMs > Date.now()) root.discardQueuedGameAlerts()
  }
  onActionListenerWantedChanged: {
    if (root.actionListenerWanted) root.startActionListener()
    else {
      root.setActionSession("")
      actionListener.running = false
    }
  }

  Connections {
    target: root.settingsStore
    function onReadyChanged() { root.handleGamesChanged() }
  }

  Component.onCompleted: {
    root.handleGamesChanged()
    root.startActionListener()
  }

  Process {
    id: actionListener
    command: ["/usr/bin/python3", "-I", "-B", root.actionHelperPath]
    stdout: SplitParser {
      onRead: data => root.readActionFrame(data)
    }
    onRunningChanged: if (!running) root.setActionSession("")
  }

  Process {
    id: notificationProcess
    objectName: "notificationProcess"
    running: false

    stdout: SplitParser {
      onRead: data => root.readDeliveryReceipt(data)
    }
    onStarted: root.deliveryStarted = true
    onRunningChanged: if (!running) root.deferDrain()
    onExited: function(exitCode, exitStatus) {
      root.finishDelivery(root.stoppingDelivery ? "timeout"
        : exitCode === 0 && exitStatus === 0 ? "delivered" : "failed", exitCode)
    }
  }

  Timer {
    id: deliveryDeadline
    objectName: "notificationDeadline"
    interval: 6000
    onTriggered: {
      root.stoppingDelivery = true
      if (notificationProcess.running) notificationProcess.signal(15)
      deliveryKill.restart()
    }
  }
  Timer {
    id: deliveryKill
    objectName: "notificationKill"
    interval: 1000
    onTriggered: if (notificationProcess.running) notificationProcess.signal(9)
  }

  Component.onDestruction: {
    LifecyclePolicy.invalidate(root.callbackOwner)
    deliveryDeadline.stop()
    deliveryKill.stop()
    root.pendingDeliveries = []
    if (actionListener.running) actionListener.running = false
    if (notificationProcess.running) notificationProcess.running = false
  }
}
