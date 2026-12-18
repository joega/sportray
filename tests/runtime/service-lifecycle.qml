import QtQuick
import Quickshell
import Quickshell.Io
import "../../services" as Services
import "../../model/SettingsModel.js" as SettingsModel

// A test-only command file coordinates assertions with the Python runner.
// Production owners and Quickshell.Io are real; only copied network helpers
// are replaced by fixed, local, sleeping fixtures in the isolated test home.
ShellRoot {
  id: root
  readonly property var service: Services.SportrayService
  property int sequence: -1
  property string phase: ""
  property string firstToken: ""
  property string secondToken: ""
  property var firstFetch: null
  property var firstStore: null
  property double releaseAt: 0
  readonly property string teamId: "nhl:6"
  property var alertScheduler: null
  property double alertDeadline: 0
  property int alertRefreshRequests: 0
  property string alertRefreshReason: ""
  property double alertSettleAt: 0
  property double alertClockAt: 0

  function fail(message) {
    console.error("LIFECYCLE_TEST FAIL " + message)
    root.phase = "failed"
  }

  function require(condition, message) {
    if (!condition) throw new Error(message)
  }

  function stopped() {
    return !service.active && service.widgetCount === 0
      && service.fetchService === null && service.standingsService === null
      && service.notificationService === null && service.logoImageStore === null
  }

  function reply(message) { console.log("LIFECYCLE_TEST " + message) }

  function checkAlertPolling() {
    require(root.alertScheduler.timerDueAtMs === root.alertDeadline,
      "alert edits changed the polling deadline")
    require(root.alertRefreshRequests === 0, "alert edits requested an extra poll")
    require(service.fetchService.hasData && !service.fetchService.loading,
      "alert edits disturbed the settled scores")
  }

  function execute(command) {
    try {
      if (command.action === "inert") {
        require(stopped() && service.settingsStore === null, "singleton eagerly starts work")
        reply("inert")
      } else if (command.action === "acquire") {
        firstToken = service.acquireWidget()
        firstFetch = service.fetchService
        firstStore = service.settingsStore
        secondToken = service.acquireWidget()
        require(firstToken !== secondToken && service.widgetCount === 2, "consumer token count")
        require(firstFetch !== null && firstFetch === service.fetchService, "workers not shared")
        require(firstStore !== null && firstStore === service.settingsStore, "settings not shared")
        phase = "ready"
      } else if (command.action === "release-one") {
        service.releaseWidget(firstToken)
        service.releaseWidget(firstToken)
        require(service.widgetCount === 1 && service.fetchService === firstFetch,
          "one consumer or duplicate release tears down another consumer")
        reply("one-retained")
      } else if (command.action === "team-alerts-prepare") {
        require(service.settingsStore.setFavoriteTeam(root.teamId, true, "Boston Bruins"),
          "could not add a favorite for the team alert check")
        root.phase = "team-alerts-prepare"
      } else if (command.action === "team-alerts-configure" || command.action === "team-alerts-reset") {
        root.checkAlertPolling()
        var customize = command.action === "team-alerts-configure"
        require(service.settingsStore.setTeamNotificationsCustomized(root.teamId, customize),
          "could not change the team alert mode")
        if (customize) require(service.settingsStore.toggleTeamNotification(root.teamId, "scoreChange"),
          "could not change the favorite's score-change alert")
        root.alertSettleAt = Date.now() + 200
        root.phase = command.action
      } else if (command.action === "quiet-hours-edit") {
        root.checkAlertPolling()
        require(service.settingsStore.setNotificationQuietHours(command.enabled, command.startMinutes, command.endMinutes),
          "could not update the quiet hours schedule")
        service.updateClock(root.alertClockAt)
        root.alertSettleAt = Date.now() + 200
        root.phase = command.action
      } else if (command.action === "quiet-hours-due") {
        root.checkAlertPolling()
        require(SettingsModel.quietHoursActive(service.settingsStore.settings, root.alertClockAt),
          "the due poll must run inside quiet hours")
        require(service.fetchService.games.length === 0, "the startup slate should be empty")
        var nhl = Array.from(service.fetchService.children).find(function(child) { return child.leagueId === "nhl" })
        require(nhl, "the NHL score owner was unavailable")
        // Model the elapsed deadlines while keeping the real single-shot timer armed.
        // The normal clock path, rather than a manual refresh, must consume them.
        nhl.lastSuccessMs = Date.now() - 180000
        nhl.nextEligibleAtMs = Date.now() - 1
        root.alertScheduler.timerDueAtMs = root.alertClockAt - 1
        service.updateClock(root.alertClockAt)
        service.updateClock(root.alertClockAt)
        require(root.alertRefreshRequests === 1 && root.alertRefreshReason === "timer",
          "the due clock tick did not request exactly one normal poll")
        root.phase = command.action
      } else if (command.action === "work") {
        // Mark the outgoing notification baseline without emitting an event.
        // A subsequent acquire must not inherit an earlier worker's games.
        service.notificationService.previousGames = [{id: "old-worker-sentinel"}]
        require(service.standingsService.load("nhl", false), "standings did not start")
        service.logoImageStore.sourceFor("https://a.espncdn.com/i/teamlogos/nhl/500/car.png")
        reply("work-started")
      } else if (command.action === "release-persist" || command.action === "release-stall") {
        service.settingsStore.setTicker("speed", "slow")
        service.settingsStore.setTicker("speed", "fast")
        require(service.settingsStore.writePending && service.settingsStore.pendingWrite !== null,
          "fixture did not queue settings writes")
        releaseAt = Date.now()
        service.releaseWidget(secondToken)
        require(stopped(), "last consumer retains periodic workers")
        require(service.settingsStore !== null && service.settingsStore.shuttingDown,
          "accepted writes were dropped immediately")
        phase = command.action === "release-stall" ? "stalled-drain" : "drain"
        reply("workers-stopped")
      } else if (command.action === "drain-reacquire") {
        service.settingsStore.setTicker("speed", "slow")
        service.settingsStore.setTicker("speed", "fast")
        var retainedStore = service.settingsStore
        service.releaseWidget(secondToken)
        require(stopped() && service.settingsStore === retainedStore, "drain precondition")
        firstToken = service.acquireWidget()
        service.releaseWidget(secondToken)
        require(service.widgetCount === 1 && service.fetchService !== null, "reacquire owner count")
        require(service.settingsStore === retainedStore && !retainedStore.shuttingDown,
          "reacquire duplicates settings or leaves watcher shut down")
        phase = "reacquired"
      } else if (command.action === "release-read") {
        service.settingsStore.reloadSettings()
        require(service.settingsStore.helperOperation === "read", "reload did not start")
        service.settingsStore.setTicker("speed", "slow")
        service.settingsStore.setTicker("speed", "normal")
        require(service.settingsStore.pendingWrite !== null, "read/write handoff not queued")
        service.releaseWidget(firstToken)
        require(stopped(), "read drain keeps periodic workers")
        phase = "read-drain"
        reply("workers-stopped")
      } else if (command.action === "rapid") {
        require(stopped() && service.settingsStore === null, "rapid teardown precondition")
        for (var i = 0; i < 4; i++) {
          var token = service.acquireWidget()
          service.fetchService.deferCallback(function() { root.fail("destroyed fetch callback ran") })
          service.releaseWidget(token)
        }
        phase = "rapid"
      }
    } catch (error) { fail(String(error)) }
  }

  Connections {
    target: root.alertScheduler
    function onRefreshRequested(reason) {
      root.alertRefreshRequests++
      root.alertRefreshReason = reason
    }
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
        if (phase === "ready" || phase === "reacquired") {
          var store = service.settingsStore
          if (!store || !store.ready || store.helperOperation !== "" || store.writePending) return
          require(service.notificationService.hasBaseline, "missing silent notification baseline")
          require(service.notificationService.previousGames.length === 0,
            "notification baseline survived worker teardown")
          require(service.notificationService.pendingDeliveries.length === 0,
            "startup replays notification deliveries")
          if (phase === "reacquired") require(store.settings.ticker.speed === "fast", "queued write lost")
          reply(phase)
          phase = ""
        } else if (phase.indexOf("team-alerts-") === 0 || phase === "quiet-hours-edit") {
          var teamStore = service.settingsStore
          if (teamStore.helperOperation !== "" || teamStore.writePending || teamStore.readQueued
              || Date.now() < root.alertSettleAt) return
          if (phase === "team-alerts-prepare") {
            if (!service.fetchService.hasData || service.fetchService.loading) return
            var scheduler = Array.from(service.fetchService.children).find(function(child) {
              return "timerDueAtMs" in child
            })
            require(scheduler && scheduler.timerDueAtMs > Date.now() + 3000,
              "isolated idle polling deadline did not settle")
            root.alertDeadline = scheduler.timerDueAtMs
            root.alertScheduler = scheduler
            root.alertClockAt = service.nowMs
          }
          root.checkAlertPolling()
          console.log("ALERTS_POLLING " + JSON.stringify({stage: phase, deadline: root.alertDeadline,
            refreshRequests: root.alertRefreshRequests}))
          reply(phase + "-done")
          phase = ""
        } else if (phase === "quiet-hours-due") {
          if (!service.fetchService.hasData || service.fetchService.loading) return
          var games = service.fetchService.games
          require(games.length === 1 && games[0].awayScore === 2 && games[0].homeScore === 1,
            "the due provider response did not update scores during quiet hours")
          require(root.alertRefreshRequests === 1, "applying the new scores requested another poll")
          reply(phase + "-done")
          phase = ""
        } else if (phase === "drain" || phase === "stalled-drain" || phase === "read-drain") {
          require(stopped(), "worker restarted during settings drain")
          if (service.settingsStore !== null) return
          if (phase === "stalled-drain") require(Date.now() - releaseAt >= 2300,
            "stalled helper bypassed bounded drain window")
          reply(phase === "read-drain" ? "read-drained" : "drained")
          phase = ""
        } else if (phase === "rapid") {
          require(stopped() && service.settingsStore === null, "rapid teardown leaked owners")
          phase = ""
          reply("rapid-stopped")
        }
      } catch (error) { fail(String(error)) }
    }
  }
}
