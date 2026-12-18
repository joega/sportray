import QtQuick
import Quickshell
import Quickshell.Io
import "../../services" as Services
import "../../model/NotificationModel.js" as NotificationModel
import "../../model/TransitionDedupe.js" as TransitionDedupe

// Only the copied model's fixed sender executable is instrumented by Python.
// Queue, watchdog, callbacks and Quickshell.Io.Process are production sources.
ShellRoot {
  id: root
  property int sequence: -1
  property string phase: ""
  property var outcomes: []
  property var destroyedOwner: null
  property double phaseStarted: 0
  property int processExits: 0
  property var observedProcess: null
  property var scheduledGame: null
  property double snoozeDeadline: 0
  property string quietScoreStart: ""
  property double quietEnd: 0

  function require(condition, message) {
    if (!condition) throw new Error(message)
  }
  function fail(message) {
    root.phase = "failed"
    console.error("NOTIFICATION_TEST FAIL " + message)
  }
  function reply(message) { console.log("NOTIFICATION_TEST " + message) }
  function child(name) {
    if (!serviceLoader.item) return null
    for (var item of serviceLoader.item.data) {
      if (item.objectName === name) return item
    }
    return null
  }
  function idle() {
    var service = serviceLoader.item
    return service && service.activeDelivery === null
      && service.pendingDeliveries.length === 0 && !root.child("notificationProcess").running
  }
  function expectRecovery(firstStatus, marker) {
    if (!root.idle()) return
    var finished = root.outcomes.filter(function(status) { return status !== "sending" })
    require(JSON.stringify(finished) === JSON.stringify([firstStatus, "delivered"]),
      marker + " outcomes: " + JSON.stringify(root.outcomes))
    require(root.processExits === (firstStatus === "unavailable" ? 1 : 2),
      marker + " emitted unexpected native exited count: " + root.processExits)
    require(serviceLoader.item.testNotificationStatus === "delivered",
      marker + " did not report the successful test notification")
    root.phase = ""
    root.reply(marker)
  }
  function fixtureGame(id, status, score, startTime) {
    return {id: "nhl:" + id, league: "nhl", providerGameId: id, isValid: true, status: status,
      startTime: startTime, awayScore: score, homeScore: score === null ? null : 0,
      awayTeam: {id: "nhl:away", abbreviation: "AWY"}, homeTeam: {id: "nhl:home", abbreviation: "HOM"}}
  }
  function updateSnoozeScore(service, score) {
    var live = root.fixtureGame("snooze-score", "live", score, new Date().toISOString())
    service.games = root.scheduledGame ? [live, root.scheduledGame] : [live]
  }
  function exerciseSnooze(service) {
    require(root.idle(), "snooze precondition")
    root.outcomes = []
    root.processExits = 0
    root.updateSnoozeScore(service, 0)
    service.sendTestNotification()
    var submitted = service.activeDelivery
    root.updateSnoozeScore(service, 1)
    service.sendTestNotification()
    require(submitted && service.pendingDeliveries.length === 2, "expected queued score and preview")

    store.setSnoozeUntil(Date.now() + 60000)
    require(service.activeDelivery === submitted && service.pendingDeliveries.length === 1
      && !service.pendingDeliveries[0].delivery.event, "snooze retracted the active sender or retained a queued score")
    root.scheduledGame = root.fixtureGame("snooze-pregame", "scheduled", null, new Date(Date.now() + 60000).toISOString())
    root.updateSnoozeScore(service, 2)
    service.sendTestNotification()
    require(service.pendingDeliveries.length === 1 && !service.pendingDeliveries[0].delivery.event,
      "snoozed events displaced the requested preview")
    require(store.dedupeState.fingerprints.length === 3, "the snoozed score and pregame reminder missed dedupe admission")

    store.setSnoozeUntil(0)
    root.updateSnoozeScore(service, 1)
    root.updateSnoozeScore(service, 2)
    require(service.pendingDeliveries.length === 1 && !service.pendingDeliveries[0].delivery.event,
      "early resume replayed a snoozed alert or lost the preview")

    root.snoozeDeadline = Date.now() + 350
    store.setSnoozeUntil(root.snoozeDeadline)
    root.updateSnoozeScore(service, 3)
    require(store.dedupeState.fingerprints.length === 4 && service.pendingDeliveries.length === 1,
      "timed snooze lost dedupe or queued the score")
    root.phase = "snooze-expiry"
  }
  function exerciseReminderLead(service) {
    require(root.idle(), "reminder precondition")
    root.processExits = 0
    // Hold the reminder clock on a local midday. Setting the future snapshot
    // itself cannot deliver a reminder through the service's real-time path.
    var now = new Date(2040, 5, 2, 12).getTime()
    var minute = 60000
    var first = root.fixtureGame("clock-pregame", "scheduled", null, new Date(now + 70 * minute).toISOString())
    var muted = root.fixtureGame("clock-muted-pregame", "scheduled", null, new Date(now + 68 * minute).toISOString())
    var initialCount = store.dedupeState.fingerprints.length

    store.setReminderLead(15)
    service.games = [first]
    service.checkPregameReminders(now + 10 * minute)
    require(root.idle() && store.dedupeState.fingerprints.length === initialCount,
      "the short lead admitted a reminder outside its window")
    store.setReminderLead(60)
    service.checkPregameReminders(now + 10 * minute)
    require(service.activeDelivery && service.activeDelivery.gameId === first.id
      && store.dedupeState.fingerprints.length === initialCount + 1,
      "clock tick did not admit the cached game at its selected lead")

    store.setReminderLead(15)
    store.setSnoozeUntil(Date.now() + 60 * minute)
    service.games = [first, muted]
    service.checkPregameReminders(now + 55 * minute)
    require(service.pendingDeliveries.length === 0 && store.dedupeState.fingerprints.length === initialCount + 2,
      "clock tick replayed the first reminder or failed to discard the muted reminder")
    store.setSnoozeUntil(0)
    service.checkPregameReminders(now + 56 * minute)
    require(service.pendingDeliveries.length === 0 && store.dedupeState.fingerprints.length === initialCount + 2,
      "clock tick replayed a reminder on resume")
    root.phase = "reminder-lead-delivered"
  }
  function exerciseSpoilers(service) {
    require(root.idle(), "spoiler precondition")
    root.processExits = 0
    var startTime = new Date().toISOString()
    service.games = [root.fixtureGame("spoiler-score", "live", 0, startTime)]
    service.sendTestNotification()
    service.games = [root.fixtureGame("spoiler-score", "live", 7, startTime)]
    require(service.pendingDeliveries.length === 1, "expected one queued score")
    var pending = service.pendingDeliveries[0]
    require(pending.delivery.description.includes("AWY 7–0 HOM"), "default mode did not show score")
    store.settings = Object.assign({}, store.settings, {spoilerMode: true})
    var hidden = service.pendingDeliveries[0]
    require(hidden.delivery.resultsHidden && hidden.queuedAtMs === pending.queuedAtMs
      && hidden.delivery.fingerprint === pending.delivery.fingerprint, "masking a queued alert changed its admission")
    // Turning the setting off again while the sender is occupied cannot expose
    // scores from the alert that was already masked.
    store.settings = Object.assign({}, store.settings, {spoilerMode: false})
    require(service.pendingDeliveries[0].delivery.resultsHidden, "queued score was unmasked")
    root.phase = "spoiler-queued"
  }
  function setTeamScoreAlerts(enabled) {
    var flags = {gameStart: false, scoreChange: enabled, gameFinal: false,
      pregameReminder: false, closeGame: false}
    store.settings = Object.assign({}, store.settings, {favoriteTeamIds: ["nhl:away", "nhl:home"],
      teamNotifications: {"nhl:away": flags, "nhl:home": flags},
      notifications: Object.assign({}, store.settings.notifications, {scoreChange: false})})
  }
  function exerciseTeamAlerts(service) {
    require(root.idle(), "team alerts precondition")
    root.processExits = 0
    var live = root.fixtureGame("team-alerts-score", "live", 0, new Date().toISOString())
    root.setTeamScoreAlerts(true)
    service.games = [live]
    service.sendTestNotification()
    live = Object.assign({}, live, {awayScore: 1})
    service.games = [live]
    require(service.pendingDeliveries.length === 1, "two enabled favorites queued more than one score")
    var queued = service.pendingDeliveries[0].delivery
    var fingerprint = queued.fingerprint
    service.deliverEvents([queued.event, queued.event], [live], store, Date.now())
    require(service.pendingDeliveries.length === 1 && service.pendingDeliveries[0].delivery.fingerprint === fingerprint,
      "replaying the transition duplicated a queued score")
    root.setTeamScoreAlerts(false)
    root.phase = "team-score-suppressed"
  }
  function quietScore(score) {
    return root.fixtureGame("quiet-hours-score", "live", score, root.quietScoreStart)
  }
  function admitted(fingerprint) {
    return store.dedupeState.fingerprints.some(function(entry) { return entry.fingerprint === fingerprint })
  }
  function exerciseQuietHours(service) {
    require(root.idle(), "quiet hours precondition")
    root.processExits = 0
    root.quietScoreStart = new Date().toISOString()
    store.settings = {favoriteTeamIds: ["nhl:away"], notifications: {
      enabled: true, gameStart: true, scoreChange: true, gameFinal: true,
      pregameReminder: true, closeGame: false}}
    service.games = [root.quietScore(0)]
    service.sendTestNotification()
    var preview = service.activeDelivery
    service.games = [root.quietScore(1)]
    service.sendTestNotification()
    require(preview && service.pendingDeliveries.length === 2,
      "quiet hours fixture did not queue a score and preview")

    var now = new Date()
    var minute = now.getHours() * 60 + now.getMinutes()
    store.setQuietHours((minute + 1435) % 1440, (minute + 5) % 1440)
    require(service.activeDelivery === preview && service.pendingDeliveries.length === 1
      && !service.pendingDeliveries[0].delivery.event,
      "enabling active quiet hours kept a waiting score or dropped a preview")
    service.games = [root.quietScore(2)]
    require(service.pendingDeliveries.length === 1 && !service.pendingDeliveries[0].delivery.event
      && root.admitted("nhl:quiet-hours-score:score:1:0") && root.admitted("nhl:quiet-hours-score:score:2:0"),
      "quiet hours lost score fingerprints or queued a skipped score")
    root.phase = "quiet-previews-delivered"
  }
  function exerciseQuietHoursBoundary(service) {
    require(root.processExits === 2, "quiet hours did not preserve both previews")
    // The observed clock can cross a boundary while the real sender clock
    // stays comfortably outside the configured hours on all test hosts.
    var now = new Date()
    var startHour = now.getHours() >= 11 && now.getHours() < 14 ? 22 : 12
    var endHour = startHour === 22 ? 7 : 13
    var start = new Date(2040, 5, startHour === 22 ? 1 : 2, startHour).getTime()
    root.quietEnd = new Date(2040, 5, 2, endHour).getTime()
    store.setQuietHours(startHour * 60, endHour * 60)
    service.sendTestNotification()
    var preview = service.activeDelivery
    service.games = [root.quietScore(3)]
    require(preview && service.pendingDeliveries.length === 1, "outside-hours score did not queue")
    service.refreshQuietHours(start)
    require(service.activeDelivery === preview && service.pendingDeliveries.length === 0,
      "crossing the quiet-hours start retained a queued game alert")

    var reminder = root.fixtureGame("quiet-hours-pregame", "scheduled", null,
      new Date(root.quietEnd + 600000).toISOString())
    service.games = [root.quietScore(3), reminder]
    service.checkPregameReminders(root.quietEnd - 1)
    require(service.pendingDeliveries.length === 0 && root.admitted("nhl:quiet-hours-pregame:pregame"),
      "a reminder inside quiet hours was queued or not recorded")
    service.refreshQuietHours(root.quietEnd)
    service.checkPregameReminders(root.quietEnd)
    service.games = []
    service.games = [root.quietScore(2)]
    service.games = [root.quietScore(3)]
    require(service.pendingDeliveries.length === 0 && root.admitted("nhl:quiet-hours-score:score:3:0"),
      "a score or still-eligible reminder replayed at the quiet-hours end")
    root.phase = "quiet-boundary-preview-delivered"
  }
  function exerciseQuietHoursSnooze(service) {
    require(root.processExits === 3, "quiet-hours boundary emitted a skipped automatic alert")
    store.setSnoozeUntil(Date.now() + 60000)
    service.refreshQuietHours(root.quietEnd)
    service.games = [root.quietScore(4)]
    require(root.idle() && root.admitted("nhl:quiet-hours-score:score:4:0"),
      "ending quiet hours bypassed the overlapping snooze")
    store.setSnoozeUntil(0)
    service.games = []
    service.games = [root.quietScore(3)]
    service.games = [root.quietScore(4)]
    require(root.idle(), "resuming after quiet hours and snooze replayed a score")
    service.games = [root.quietScore(5)]
    root.phase = "quiet-fresh-score-delivered"
  }
  function execute(command) {
    try {
      var service = serviceLoader.item
      if (command.action === "failure") {
        require(root.idle(), "failure precondition")
        root.outcomes = []
        root.processExits = 0
        service.sendTestNotification()
        service.sendTestNotification()
        root.phase = "failure"
      } else if (command.action === "failed-start") {
        require(root.idle(), "failed-start precondition")
        root.outcomes = []
        root.processExits = 0
        var missing = NotificationModel.buildTestDelivery()
        missing.argv = [Quickshell.env("HOME") + "/sender-does-not-exist"]
        service.enqueue([missing])
        service.sendTestNotification()
        root.phase = "failed-start"
      } else if (command.action === "stall") {
        require(root.idle(), "stall precondition")
        root.outcomes = []
        root.processExits = 0
        require(root.child("notificationDeadline").interval === 6000, "production deadline changed")
        require(root.child("notificationKill").interval === 1000, "production kill grace changed")
        root.phaseStarted = Date.now()
        service.sendTestNotification()
        service.sendTestNotification()
        root.phase = "stall"
      } else if (command.action === "destroy-start") {
        require(root.idle(), "destruction precondition")
        root.outcomes = []
        service.sendTestNotification()
        service.sendTestNotification()
        root.phase = "destroy-start"
      } else if (command.action === "destroy") {
        require(service.activeDelivery !== null && service.pendingDeliveries.length === 1,
          "destruction must discard both active and queued delivery")
        root.destroyedOwner = service.callbackOwner
        service.deferDrain()
        service.deferDrain()
        root.observedProcess = null
        serviceLoader.active = false
        require(serviceLoader.item === null, "notification owner survived Loader teardown")
        require(!root.destroyedOwner.alive, "destroyed callbacks were not invalidated")
        root.reply("destroyed")
      } else if (command.action === "recreate") {
        root.outcomes = []
        serviceLoader.active = true
        root.phase = "recreate"
      } else if (command.action === "snooze") {
        root.exerciseSnooze(service)
      } else if (command.action === "reminder-lead") {
        root.exerciseReminderLead(service)
      } else if (command.action === "spoiler") {
        root.exerciseSpoilers(service)
      } else if (command.action === "team-alerts") {
        root.exerciseTeamAlerts(service)
      } else if (command.action === "quiet-hours") {
        root.exerciseQuietHours(service)
      } else if (command.action === "finish") {
        require(root.idle(), "final delivery queue not idle")
        root.reply("PASS")
        Qt.quit()
      }
    } catch (error) { root.fail(String(error)) }
  }

  QtObject {
    id: store
    property bool ready: true
    property var settings: ({favoriteTeamIds: ["nhl:away"], notifications: {
      enabled: true, gameStart: true, scoreChange: true, gameFinal: true,
      pregameReminder: false, closeGame: false}})
    property var watchedGames: []
    property var dedupeState: TransitionDedupe.createDefaults()
    function acceptTransitionEvents(events, now) {
      var accepted = TransitionDedupe.acceptEvents(dedupeState, events, now)
      dedupeState = accepted.state
      return accepted.events
    }
    function setSnoozeUntil(untilMs) {
      store.settings = Object.assign({}, store.settings, {notifications: Object.assign({}, store.settings.notifications,
        {pregameReminder: true, snoozedUntilMs: untilMs})})
    }
    function setReminderLead(minutes) {
      store.settings = Object.assign({}, store.settings, {notifications: Object.assign({}, store.settings.notifications,
        {pregameReminderLeadMinutes: minutes})})
    }
    function setQuietHours(startMinutes, endMinutes) {
      store.settings = Object.assign({}, store.settings, {notifications: Object.assign({}, store.settings.notifications,
        {quietHours: {enabled: true, startMinutes: startMinutes, endMinutes: endMinutes}})})
    }
  }
  Loader {
    id: serviceLoader
    active: true
    sourceComponent: Services.NotificationService { settingsStore: store }
    onLoaded: root.observedProcess = root.child("notificationProcess")
  }
  Connections {
    target: serviceLoader.item
    function onDeliveryOutcomeChanged() {
      root.outcomes = root.outcomes.concat([serviceLoader.item.deliveryOutcome.status])
    }
  }
  Connections {
    target: root.observedProcess
    function onExited(exitCode, exitStatus) { root.processExits++ }
  }
  FileView {
    id: control
    path: Quickshell.env("HOME") + "/control.json"
    watchChanges: true
    printErrors: false
    onFileChanged: reload()
    onLoaded: {
      var command = JSON.parse(text())
      if (command.sequence <= root.sequence) return
      root.sequence = command.sequence
      root.execute(command)
    }
  }
  Timer {
    interval: 20
    repeat: true
    running: true
    onTriggered: {
      try {
        if (root.phase === "failure") root.expectRecovery("failed", "failure-recovered")
        else if (root.phase === "failed-start") root.expectRecovery("unavailable", "failed-start-recovered")
        else if (root.phase === "stall" && root.idle()) {
          require(Date.now() - root.phaseStarted >= 6800, "TERM-resistant sender bypassed kill grace")
          root.expectRecovery("timeout", "timeout-recovered")
        } else if (root.phase === "destroy-start") {
          var process = root.child("notificationProcess")
          if (process.running && Number(process.processId) > 0) {
            require(serviceLoader.item.pendingDeliveries.length === 1, "queued preview missing")
            root.phase = ""
            root.reply("destroy-started")
          }
        } else if (root.phase === "recreate" && serviceLoader.item) {
          require(root.idle(), "new notification service inherited pending work")
          require(serviceLoader.item.previousGames.length === 0, "new owner inherited a baseline")
          // Discovering a final after recreation is a silent initial snapshot.
          serviceLoader.item.games = [{id: "nhl:already-final", league: "nhl",
            providerGameId: "already-final", isValid: true, status: "final",
            awayScore: 2, homeScore: 1, awayTeam: {id: "nhl:away", abbreviation: "AWY"},
            homeTeam: {id: "nhl:home", abbreviation: "HOM"}}]
          root.phaseStarted = Date.now()
          root.phase = "quiet-recreate"
        } else if (root.phase === "quiet-recreate" && Date.now() - root.phaseStarted >= 400) {
          require(root.idle() && root.outcomes.length === 0, "destroyed or baseline delivery replayed")
          root.phase = ""
          root.reply("recreated-quiet")
        } else if (root.phase === "snooze-expiry" && Date.now() >= root.snoozeDeadline && root.idle()) {
          root.require(root.processExits === 2, "snooze failed to preserve both preview sends")
          root.updateSnoozeScore(serviceLoader.item, 4)
          root.phase = "snooze-delivered"
        } else if (root.phase === "snooze-delivered" && root.idle()) {
          root.require(root.processExits === 3 && serviceLoader.item.deliveryOutcome.status === "delivered",
            "the next score did not deliver after snooze expired")
          root.phase = ""
          root.reply("snooze-verified")
        } else if (root.phase === "reminder-lead-delivered" && root.idle()) {
          root.require(root.processExits === 1 && serviceLoader.item.deliveryOutcome.status === "delivered",
            "the clock-driven reminder failed or delivered more than once")
          root.phase = ""
          root.reply("reminder-lead-verified")
        } else if (root.phase === "spoiler-queued" && root.idle()) {
          root.require(root.processExits === 2, "masked queue did not send preview and score")
          store.settings = Object.assign({}, store.settings, {spoilerMode: true})
          var live = serviceLoader.item.games[0]
          serviceLoader.item.games = [Object.assign({}, live, {status: "final", statusDetail: "AWY won in OT"})]
          root.phase = "spoiler-final"
        } else if (root.phase === "spoiler-final" && root.idle()) {
          root.require(root.processExits === 3, "masked final was lost or replayed")
          root.phase = ""
          root.reply("spoiler-verified")
        } else if (root.phase === "team-score-suppressed" && root.idle()) {
          var service = serviceLoader.item
          root.require(root.processExits === 1 && service.deliveryOutcome.status === "suppressed",
            "a queued score ignored the latest team preferences")
          var game = service.games[0]
          service.games = [Object.assign({}, game, {awayScore: 0})]
          root.setTeamScoreAlerts(true)
          service.games = [game]
          root.require(root.idle(), "reenabling team alerts replayed a suppressed score")
          service.games = [Object.assign({}, game, {awayScore: 2})]
          root.phase = "team-score-delivered"
        } else if (root.phase === "team-score-delivered" && root.idle()) {
          root.require(root.processExits === 2 && serviceLoader.item.deliveryOutcome.status === "delivered",
            "the next score failed to deliver once")
          root.phase = ""
          root.reply("team-alerts-verified")
        } else if (root.phase === "quiet-previews-delivered" && root.idle()) {
          root.exerciseQuietHoursBoundary(serviceLoader.item)
        } else if (root.phase === "quiet-boundary-preview-delivered" && root.idle()) {
          root.exerciseQuietHoursSnooze(serviceLoader.item)
        } else if (root.phase === "quiet-fresh-score-delivered" && root.idle()) {
          root.require(root.processExits === 4 && serviceLoader.item.deliveryOutcome.status === "delivered",
            "the first new score outside quiet hours did not deliver once")
          root.phase = ""
          root.reply("quiet-hours-verified")
        }
      } catch (error) { root.fail(String(error)) }
    }
  }
  Component.onCompleted: root.reply("ready")
}
