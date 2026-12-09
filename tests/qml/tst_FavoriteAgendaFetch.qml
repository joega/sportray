import QtQuick
import QtTest
import "../../providers/NhlTeamCatalog.js" as NhlTeams

TestCase {
  id: testCase
  name: "FavoriteAgendaFetch"
  property var calendar
  property var process
  readonly property string owner: "panel-1"
  readonly property string start: "2026-11-24"
  readonly property string end: "2026-12-28"

  function init() {
    failOnWarning(/.?/)
    var component = Qt.createComponent(Qt.resolvedUrl("../../services/CalendarFetch.qml"))
    compare(component.status, Component.Ready, component.errorString())
    calendar = createTemporaryObject(component, testCase, {
      upcomingEnabled: true,
      enabledLeagues: ["nhl"],
      favoriteTeamIds: ["nhl:54", "nhl:6", "nhl:8", "nhl:10", "nhl:3"],
      upcomingCatalogTeams: NhlTeams.listTeams()
    })
    verify(calendar)
    process = findChild(calendar, "fixtureProcess")
    verify(process)
  }

  function request(token, teamId) {
    return calendar.requestFavoriteAgenda(token, start, end, teamId || "")
  }

  function finishWindow() {
    var url = process.command[process.command.length - 1]
    var month = url.split("/").pop()
    var body = {currentMonth: month, games: []}
    if (url.indexOf("/VGK/month/2026-11") !== -1) {
      var xhr = new XMLHttpRequest()
      xhr.open("GET", Qt.resolvedUrl("../../fixtures/upcoming/nhl-vgk-2026-11.json"), false)
      xhr.send()
      body = JSON.parse(xhr.responseText)
    }
    process.finish(0, JSON.stringify(body))
  }

  function test_wholePlansShareOneProcessAndSpendEightOncePerVisit() {
    compare(process.starts, 0)
    verify(request(owner))
    compare(process.starts, 1)
    compare(calendar.favoriteAgendaSessions[owner].remaining, 0)
    verify(!request(owner, "nhl:3"))
    verify(!request("panel-2", "nhl:3"))
    for (var i = 1; i <= 8; i++) {
      tryCompare(process, "starts", i)
      verify(process.running)
      finishWindow()
    }
    tryCompare(calendar, "favoriteAgendaRun", null)
    compare(process.starts, 8)
    var session = calendar.favoriteAgendaSessions[owner]
    compare(Object.keys(session.windows).length, 4)
    verify(session.windows["nhl:54"].state.entries.length > 0)
    verify(session.windows["nhl:6"].state.partial)
    calendar.cancelUpcoming(owner)
    verify(!calendar.requestFavoriteAgenda(owner, "2027-01-01", "2027-02-04", ""))
    compare(process.starts, 8)
    calendar.endFavoriteAgenda(owner)
    verify(!calendar.favoriteAgendaSessions[owner])
    verify(!request(owner, "nhl:54"), "fresh exact cached window costs no requests")
    verify(request(owner, "nhl:3"), "new popup visit can load an uncached favorite")
    compare(process.starts, 9)
  }

  function test_cooldownBlocksRemainingSameHostPlansAndPreservesCharge() {
    verify(request(owner))
    compare(process.starts, 1)
    process.finish(4, JSON.stringify({sportrayTransport: 1, code: "rate-limited", status: 429, retryAfterMs: 90000}))
    tryCompare(calendar, "favoriteAgendaRun", null)
    compare(process.starts, 1)
    var session = calendar.favoriteAgendaSessions[owner]
    compare(session.remaining, 0)
    compare(Object.keys(session.windows).length, 4)
    verify(session.windows["nhl:54"].state.failed)
    verify(!session.windows["nhl:54"].state.coverageComplete)
    calendar.endFavoriteAgenda(owner)
    verify(!request("panel-2", "nhl:3"), "new popup still respects shared cooldown")
    compare(process.starts, 1)
  }

  function test_leaveCancelsPendingWorkAndRejectsLateResult() {
    verify(request(owner, "nhl:54"))
    compare(calendar.favoriteAgendaSessions[owner].remaining, 6)
    process.deferSignalExit = true
    calendar.cancelUpcoming(owner)
    compare(calendar.favoriteAgendaRun, null)
    compare(calendar.favoriteAgendaSessions[owner].remaining, 6)
    // Deliver the stopped generation after its owner left the agenda.
    finishWindow()
    wait(0)
    compare(process.starts, 1)
    compare(Object.keys(calendar.favoriteAgendaSessions[owner].windows).length, 0)
  }
}
