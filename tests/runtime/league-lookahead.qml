import QtQuick
import QtTest
import Quickshell
import "../../services" as Services
import "../../model/TransportOutcome.js" as TransportOutcome

ShellRoot {
  id: root
  readonly property var service: Services.SportrayService

  Component.onCompleted: Qt.callLater(checks.run)

  TestCase {
    id: checks
    when: false

    function run() {
      var widget = root.service.acquireWidget()
      var panel = root.service.registerPanel()
      try {
        var fetch = root.service.fetchService
        function ownerFor(league) {
          return Array.from(fetch.children).find(function(child) { return child.leagueId === league })
        }
        function state(league) {
          return fetch.leagueStates.find(function(value) { return value.leagueId === league })
        }
        tryVerify(function() {
          return ["nhl", "nba", "nfl", "eng.1"].every(function(league) {
            return state(league)?.hasData && !state(league).loading
          })
        }, 4000)

        root.service.updatePanel(panel, true, "nba")
        wait(160)
        root.service.updatePanel(panel, true, "nfl")
        wait(160)
        root.service.updatePanel(panel, false, "")
        wait(1000)
        if (ownerFor("nba").lookaheadGeneration !== 0 || ownerFor("nfl").lookaheadGeneration !== 0)
          throw new Error("A league visited before closing admitted lookahead")

        root.service.updatePanel(panel, true, "eng.1")
        var scheduler = Array.from(fetch.children).find(function(child) { return "timerDueAtMs" in child })
        verify(scheduler)
        var scoreDeadline = scheduler.timerDueAtMs
        wait(160)
        root.service.updatePanel(panel, true, "nfl")
        wait(160)
        root.service.updatePanel(panel, true, "nba")
        compare(state("nba").nextGameStatus, "idle")
        tryCompare(root.service, "lookaheadLeagueId", "nba", 2500)
        tryVerify(function() { return state("nba").nextGameStatus === "ready" }, 3000)
        compare(state("nfl").nextGameStatus, "idle")
        compare(state("eng.1").nextGameStatus, "idle")
        compare(scheduler.timerDueAtMs, scoreDeadline)

        root.service.updatePanel(panel, true, "nfl")
        tryVerify(function() {
          return TransportOutcome.remaining(fetch.transportState, "https://site.api.espn.com/", Date.now()) > 0
        }, 3000)
        root.service.updatePanel(panel, true, "eng.1")
        tryVerify(function() { return state("eng.1").nextGameStatus === "unavailable" }, 3000)
        compare(scheduler.timerDueAtMs, scoreDeadline)

        var nhl = ownerFor("nhl")
        var nba = ownerFor("nba")
        verify(nhl && nba)
        var now = Date.now()
        // Make the existing timer and both league owners due without invoking Refresh.
        for (var owner of [nhl, nba]) {
          owner.lastSuccessMs = now - 86400000
          owner.nextEligibleAtMs = now - 1
        }
        scheduler.timerDueAtMs = now - 1
        root.service.updateClock(now)
        if (nba.errorCode !== "rate-limited")
          throw new Error("The due NBA score request bypassed the shared ESPN cooldown")
        tryVerify(function() { return nhl.lastSuccessMs >= now && !nhl.loading }, 3000,
          "The due NHL score request did not finish while ESPN was cooling down")
        console.log("LEAGUE_LOOKAHEAD_PASS")
        Qt.callLater(function() { Qt.quit() })
      } catch (error) {
        console.error("LEAGUE_LOOKAHEAD_FAIL " + error)
        Qt.callLater(function() { Qt.exit(1) })
      } finally {
        root.service.unregisterPanel(panel)
        root.service.releaseWidget(widget)
      }
    }
  }
}
