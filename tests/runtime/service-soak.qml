import QtQuick
import Quickshell
import Quickshell.Io
import "../../services" as Services

ShellRoot {
  id: root
  readonly property var service: Services.SportrayService
  property int sequence: -1
  property string widget: ""
  property string secondaryWidget: ""
  property var sharedFetch: null
  property string panel: ""

  function execute(command) {
    if (command.action === "acquire") {
      widget = service.acquireWidget()
      sharedFetch = service.fetchService
      panel = service.registerPanel()
      if (command.open === true) service.updatePanel(panel, true, "")
    } else if (command.action === "attach") {
      secondaryWidget = service.acquireWidget()
      if (service.widgetCount !== 2 || service.fetchService !== sharedFetch)
        throw new Error("second widget did not reuse the fetch owner")
    } else if (command.action === "detach") {
      service.releaseWidget(secondaryWidget)
      if (service.widgetCount !== 1 || service.fetchService !== sharedFetch)
        throw new Error("releasing the second widget replaced the fetch owner")
      secondaryWidget = ""
    } else if (command.action === "phase") {
      service.updatePanel(panel, command.open, "")
      if (typeof command.quiet === "boolean") {
        var now = new Date()
        var minute = now.getHours() * 60 + now.getMinutes()
        if (!service.settingsStore.setNotificationQuietHours(command.quiet,
            (minute + 1425) % 1440, (minute + 15) % 1440))
          throw new Error("quiet hours fixture setting was not accepted")
      }
      if (command.refresh !== false) service.fetchService.requestRefresh("manual")
    } else if (command.action === "disable") {
      service.unregisterPanel(panel)
      sharedFetch = null
      service.releaseWidget(widget)
      widget = ""
      if (service.active || service.fetchService || service.standingsService
          || service.logoImageStore || service.notificationService)
        throw new Error("last widget release retained a worker")
    } else if (command.action !== "sample") {
      throw new Error("unknown soak command")
    }

    var fetch = service.fetchService
    var state = fetch && fetch.leagueStates.find(function(league) { return league.leagueId === "nhl" })
    var game = fetch && fetch.games.length > 0 ? fetch.games[0] : null
    var scheduler = fetch && Array.from(fetch.children).find(function(child) { return "timerDueAtMs" in child })
    var pollDueInMs = scheduler ? scheduler.timerDueAtMs - Date.now() : null
    var leagues = fetch ? fetch.leagueStates.filter(function(league) {
      return fetch.enabledLeagues.indexOf(league.leagueId) !== -1
    }).map(function(league) {
      var game = league.games && league.games[0]
      return {id: league.leagueId, status: game ? game.status : "",
        score: game ? game.awayScore : null, hasData: league.hasData === true,
        stale: league.stale === true, error: league.errorCode || "",
        snapshotAgeMs: league.lastSuccessAt ? Date.now() - Date.parse(league.lastSuccessAt) : null}
    }) : []
    console.log("SOAK_SAMPLE " + JSON.stringify({sequence: command.sequence,
      widgets: service.widgetCount, panelOpen: service.panelOpen,
      settingsReady: Boolean(service.settingsStore && service.settingsStore.ready),
      settingsPresent: Boolean(service.settingsStore),
      status: game ? game.status : "", score: game ? game.awayScore : null,
      hasData: Boolean(state && state.hasData), stale: Boolean(state && state.stale),
      error: state ? state.errorCode : "", dateKey: service.selectedDateKey,
      leagues: leagues,
      quiet: service.notificationService ? service.notificationService.isQuiet(Date.now()) : false,
      cadence: scheduler ? scheduler.cadenceKind : "", pollDueInMs: pollDueInMs,
      snapshotAgeMs: state && state.lastSuccessAt ? Date.now() - Date.parse(state.lastSuccessAt) : null}))
  }

  FileView {
    path: Quickshell.env("HOME") + "/control.json"
    watchChanges: true
    printErrors: false
    onFileChanged: reload()
    onLoaded: {
      try {
        var command = JSON.parse(text())
        if (command.sequence <= root.sequence) return
        root.sequence = command.sequence
        root.execute(command)
      } catch (error) {
        console.error("SOAK_FAIL " + String(error))
        Qt.exit(1)
      }
    }
  }
}
