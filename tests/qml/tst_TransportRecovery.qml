import QtQuick
import QtTest
import "../../model/TransportOutcome.js" as TransportOutcome

TestCase {
  id: testCase
  name: "TransportRecovery"
  property var owners: []
  property var shared: null

  function file(path) {
    var xhr = new XMLHttpRequest()
    xhr.open("GET", Qt.resolvedUrl("../../fixtures/" + path), false)
    xhr.send()
    return xhr.responseText
  }
  function create(service, properties) {
    var component = Qt.createComponent(Qt.resolvedUrl("../../services/" + service + ".qml"))
    compare(component.status, Component.Ready, component.errorString())
    var owner = component.createObject(testCase, properties || {})
    verify(owner !== null)
    // createObject's initial-property QVariant conversion copies nested maps;
    // production bindings share the JS object directly.
    owner.transportState = shared
    verify(owner.transportState === shared)
    owners = owners.concat([owner])
    return owner
  }
  function league(id) {
    return create("LeagueFetch", {leagueId: id, displayName: id, dateKey: "2026-11-24", leagueEnabled: true})
  }
  function failure(code, status, delay) {
    return JSON.stringify({sportrayTransport: 1, code: code, status: status, retryAfterMs: delay || 0})
  }
  function init() { failOnWarning(/.?/); shared = TransportOutcome.createState(); owners = [] }
  function cleanup() { owners.forEach(function(owner) { owner.destroy() }); wait(0); owners = []; shared = null }

  function test_scoresKeepLastGoodAndCooldownAcrossRetryDateAndOwners() {
    var owner = league("nba"), proc = findChild(owner, "fixtureProcess")
    verify(owner.refresh("manual"))
    proc.finish(0, file("globalcalendar/daily-nba.json"))
    verify(owner.hasData)
    var ids = owner.games.map(function(game) { return game.id })
    verify(ids.length > 0)
    verify(owner.refresh("manual"))
    ignoreWarning("Sportray league fetch nba rate-limited")
    proc.finish(4, failure("rate-limited", 429, 120000))
    verify(owner.stale)
    compare(owner.games.map(function(game) { return game.id }), ids)
    verify(owner.errorSummary.indexOf("pause") !== -1)
    verify(!owner.refresh("manual"))
    compare(proc.starts, 2)
    owner.dateKey = "2026-11-25"
    compare(proc.starts, 2)
    verify(!owner.refresh("manual"))
    var table = create("StandingsFetch"), tableProc = findChild(table, "fixtureProcess")
    verify(!table.load("nfl", true))
    compare(tableProc.starts, 0)
    compare(table.errorCode, "rate-limited")
    // A different provider host remains available, even in the same session.
    var hockey = league("nhl"), hockeyProc = findChild(hockey, "fixtureProcess")
    verify(hockey.refresh("manual"))
    compare(hockeyProc.starts, 1)
    shared.cooldowns = {}
    verify(owner.refresh("manual"))
    proc.finish(0, JSON.stringify({events: [], day: {date: "2026-11-25"}}))
    compare(owner.errorCode, "")
    verify(!owner.stale)
  }

  function test_timeoutOfflineAndReconnectRetainTableWithoutAcceptingFailureBody() {
    var owner = create("StandingsFetch"), proc = findChild(owner, "fixtureProcess")
    var sample = JSON.parse(file("espn/standings/nfl.json"))
    verify(owner.load("nfl", true))
    proc.finish(0, JSON.stringify(sample.payload))
    var ids = owner.rows.map(function(row) { return row.team.id })
    verify(ids.length > 0)
    verify(owner.refresh("nfl"))
    proc.finish(4, failure("timeout", 0))
    compare(owner.errorCode, "timeout")
    verify(owner.errorSummary.indexOf("timed out") !== -1)
    compare(owner.rows.map(function(row) { return row.team.id }), ids)
    verify(owner.stale)
    verify(owner.refresh("nfl"))
    proc.finish(4, failure("offline", 0))
    compare(owner.errorCode, "offline")
    verify(owner.refresh("nfl"))
    // Nonzero exit must never accept even a complete, valid provider table.
    proc.finish(4, JSON.stringify(sample.payload))
    compare(owner.errorCode, "unavailable")
    verify(owner.stale)
    compare(owner.rows.map(function(row) { return row.team.id }), ids)
    verify(owner.refresh("nfl"))
    proc.finish(0, JSON.stringify(sample.payload))
    verify(!owner.stale)
    compare(owner.errorCode, "")
  }

  function test_oversizeStandingsCannotTurnItsSuffixIntoRetryMetadata() {
    var owner = create("StandingsFetch"), proc = findChild(owner, "fixtureProcess")
    verify(owner.load("nfl", true))
    proc.stdout.read(new Array(699052).join("x"))
    proc.finish(4, failure("rate-limited", 429, 120000))
    compare(owner.errorCode, "invalid-data")
    compare(TransportOutcome.remaining(shared, "https://site.api.espn.com/", Date.now()), 0)
    verify(owner.refresh("nfl"))
  }

  function test_503FloorBlocksScoreAndLookaheadWithoutHoldingRequestSlot() {
    var table = create("StandingsFetch"), proc = findChild(table, "fixtureProcess")
    verify(table.load("nhl", true))
    proc.finish(4, failure("server", 503, 90000))
    compare(table.errorCode, "server")
    verify(!table.refresh("nhl"))
    compare(proc.starts, 1)
    var hockey = league("nhl"), score = findChild(hockey, "fixtureProcess")
    verify(!hockey.refresh("manual"))
    compare(score.starts, 0)
    // A clean empty view may start lookahead without first trying scores.
    var upcoming = league("nhl"), daily = findChild(upcoming, "fixtureProcess")
    daily.objectName = "score"
    var ahead = findChild(upcoming, "fixtureProcess")
    upcoming.lookaheadEnabled = true
    compare(ahead.starts, 0)
    compare(upcoming.nextGameStatus, "unavailable")
    verify(!upcoming.networkBusy)
  }

  function test_calendarSkipsCoolingHostContinuesHealthyAndRetainsGamesOnRetry() {
    var owner = create("CalendarFetch", {upcomingEnabled: true,
      enabledLeagues: ["nhl", "nba", "nfl"], followedLeagueIds: ["nba", "nfl", "nhl"]})
    var proc = findChild(owner, "fixtureProcess")
    verify(owner.requestGlobal("popup", "2026-11-24", true))
    // Seed last-good data across all three league requests.
    var count = 0
    while (proc.running) {
      var request = owner.planWindows[owner.planIndex]
      proc.finish(0, file("globalcalendar/daily-" + request.leagueId + ".json"))
      wait(0); count++
      verify(count <= 3)
    }
    compare(count, 3)
    var ids = owner.upcomingState.entries.map(function(entry) { return entry.game.id })
    verify(ids.length > 0)
    // Cool ESPN without marking its previously loaded results as empty.
    TransportOutcome.record(shared, "https://site.api.espn.com/", {code: "rate-limited", status: 429, retryAfterMs: 120000}, Date.now())
    var starts = proc.starts
    verify(owner.requestGlobal("popup", "2026-11-24", true))
    tryCompare(proc, "running", true)
    compare(owner.planWindows[owner.planIndex].leagueId, "nhl")
    compare(proc.starts, starts + 1)
    proc.finish(0, file("globalcalendar/daily-nhl.json")); wait(0)
    verify(!owner.upcomingState.loading)
    verify(owner.upcomingState.failed && owner.upcomingState.partial && owner.upcomingState.stale)
    compare(owner.upcomingState.entries.map(function(entry) { return entry.game.id }).sort(), ids.slice().sort())
    verify(owner.upcomingState.errorSummary.indexOf("pause") !== -1)
    compare(owner.upcomingLockedLeagues.length, 0)
    compare(owner.planKind, "")
    compare(proc.starts, starts + 1)
  }

  function test_supersededResponsesStillApplyTheirPhysicalRequestCooldown() {
    var table = create("StandingsFetch"), tableProc = findChild(table, "fixtureProcess")
    verify(table.load("nfl", true))
    verify(table.load("nba", true))
    tableProc.finish(4, failure("rate-limited", 429, 90000))
    compare(tableProc.starts, 1)
    compare(table.leagueId, "nba")
    verify(!table.loading)
    compare(table.errorCode, "rate-limited")
    shared.cooldowns = {}
    var score = league("nhl"), scoreProc = findChild(score, "fixtureProcess")
    verify(score.refresh("manual"))
    score.dateKey = "2026-11-25"
    scoreProc.finish(4, failure("rate-limited", 429, 90000))
    compare(scoreProc.starts, 1)
    compare(score.errorCode, "rate-limited")
    verify(!score.loading)
    shared.cooldowns = {}
    var calendar = create("CalendarFetch", {upcomingEnabled: true,
      enabledLeagues: ["nba"], followedLeagueIds: ["nba"]})
    var calendarProc = findChild(calendar, "fixtureProcess")
    verify(calendar.requestGlobal("popup", "2026-11-24", true))
    verify(calendar.requestGlobal("popup", "2026-11-25", true))
    calendarProc.finish(4, failure("rate-limited", 429, 90000))
    tryCompare(calendar, "planKind", "")
    compare(calendarProc.starts, 1)
    compare(calendar.upcomingState.coverageStart, "2026-11-25")
    verify(calendar.upcomingState.failed && !calendar.upcomingState.loading)
    compare(calendar.upcomingLockedLeagues.length, 0)
  }
}
