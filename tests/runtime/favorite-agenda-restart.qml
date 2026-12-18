import QtQuick
import Quickshell
import "../../services" as Services
import "../../model/FavoriteAgenda.js" as Agenda
import "../../providers/NhlTeamCatalog.js" as NhlTeams

ShellRoot {
  id: root
  readonly property var service: Services.SportrayService
  readonly property string phase: Quickshell.env("SPORTRAY_AGENDA_RESTART_PHASE")
  readonly property string team: "nhl:54"
  readonly property string first: "2026-11-02"
  readonly property string last: "2026-11-28"
  readonly property string key: root.team + ":" + root.first + ":" + root.last
  property int state: 0
  property string widget: ""
  property string panel: ""

  Component.onCompleted: root.widget = root.service.acquireWidget()

  function require(condition, detail) {
    if (!condition) throw new Error(detail)
  }

  function projection(fetch, view, age) {
    return Agenda.project({favoriteTeamIds: [root.team], enabledLeagues: ["nhl"],
      catalog: NhlTeams.listTeams(), startDate: root.first, endDate: root.last,
      todayDateKey: "2026-11-24", nowMs: Date.now() + age, viewId: view,
      sharedCache: fetch.favoriteAgendaCache, savedCache: fetch.savedFavoriteAgendaCache})
  }

  function finish() {
    root.service.fetchService.endFavoriteAgenda(root.panel)
    root.service.unregisterPanel(root.panel)
    root.service.releaseWidget(root.widget)
    console.log("FAVORITE_AGENDA_RESTART_PASS " + root.phase)
    Qt.quit()
  }

  Timer {
    running: true
    interval: 50
    repeat: true
    onTriggered: {
      try {
        const fetch = root.service.fetchService
        if (!root.service.settingsStore?.ready || !fetch?.hasData) return
        if (root.state === 0) {
          root.panel = root.service.registerPanel()
          root.service.updatePanel(root.panel, true, "")
          if (root.phase === "cold") root.require(fetch.requestFavoriteAgenda(root.panel,
            root.first, root.last, root.team), "The explicit load was not accepted.")
          root.state = 1
          return
        }
        const saved = fetch.savedFavoriteAgendaCache[root.key]
        if (!saved || fetch.favoriteAgendaLoadingOwner) return
        root.require(saved.state.coverageComplete, "The loaded window lost complete coverage.")

        if (root.phase === "cold") {
          if (root.state++ < 10) return
          root.require(fetch.favoriteAgendaSessions[root.panel].remaining < 8,
            "The provider plan did not spend its popup allowance.")
        } else {
          const upcoming = root.projection(fetch, "upcoming", 0)
          const results = root.projection(fetch, "results", 0)
          root.require(upcoming.entries.length > 0 && results.entries.length > 0
            && upcoming.coverage[0].status === "complete" && !upcoming.entries[0].stale,
            "Upcoming and Recent results did not reopen with fresh saved coverage.")
          const aged = root.projection(fetch, "results", 15 * 60 * 1000)
          root.require(aged.entries.length > 0 && aged.coverage[0].status === "stale" && aged.entries[0].stale,
            "Expired refresh freshness was not shown as retained.")
          root.require(!fetch.requestFavoriteAgenda(root.panel, root.first, root.last, root.team)
            && !fetch.favoriteAgendaSessions[root.panel] && fetch.favoriteAgendaRequestLimit === 8,
            "A warm agenda used its explicit request allowance.")
          root.require(fetch.requestUpcoming(root.panel, root.team, root.first, root.last, false)
            && fetch.upcomingState.hasData && !fetch.upcomingState.loading,
            "The selected favorite did not reuse its exact fresh window.")
        }
        root.finish()
      } catch (error) {
        console.error("FAVORITE_AGENDA_RESTART_FAIL " + error)
        Qt.exit(1)
      }
    }
  }
}
