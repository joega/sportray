import QtQuick
import QtTest
import "../../model/DateModel.js" as DateModel

TestCase {
  id: testCase
  name: "PollSchedulerCadence"

  function scheduler() {
    var component = Qt.createComponent(Qt.resolvedUrl("../../services/PollScheduler.qml"))
    compare(component.status, Component.Ready, component.errorString())
    return createTemporaryObject(component, testCase, {panelOpen: true})
  }

  function test_emptyToLiveBringsIdleDeadlineForward() {
    var owner = scheduler()
    verify(owner.timerDueAtMs > Date.now() + 60 * 60 * 1000)
    owner.games = [{id: "nhl:1", status: "live"}]
    verify(owner.timerDueAtMs <= Date.now() + 22000, "live slate retained the idle deadline")
    compare(owner.cadenceKind, "panel-live")
  }

  function test_shorterRetrySurvivesCadenceChange() {
    var owner = scheduler()
    owner.scheduleRetry(5000)
    var retryAt = owner.timerDueAtMs
    owner.games = [{id: "nhl:1", status: "live"}]
    compare(owner.cadenceKind, "panel-live")
    compare(owner.timerDueAtMs, retryAt)
  }

  function test_earlyLiveTickRearmsAtLeagueEligibility() {
    var schedulerOwner = scheduler()
    schedulerOwner.games = [{id: "nhl:1", status: "live"}]
    var component = Qt.createComponent(Qt.resolvedUrl("../../services/LeagueFetch.qml"))
    compare(component.status, Component.Ready, component.errorString())
    var now = Date.now()
    var owner = createTemporaryObject(component, testCase, {
      leagueId: "nhl", displayName: "NHL", dateKey: DateModel.localDateKey(new Date(now)),
      leagueEnabled: true, panelOpen: true, games: schedulerOwner.games,
      hasData: true, lastSuccessMs: now - 18000, nextEligibleAtMs: now + 2000
    })
    verify(owner !== null)
    owner.retryRequested.connect(schedulerOwner.scheduleRetry)
    var process = findChild(owner, "fixtureProcess")
    verify(process !== null)
    // The timer is early because the previous fetch finished after it started.
    verify(!owner.refresh("timer"))
    compare(process.starts, 0)
    verify(schedulerOwner.timerDueAtMs >= owner.nextEligibleAtMs)
    verify(schedulerOwner.timerDueAtMs < owner.nextEligibleAtMs + 500,
      "the early tick skipped the entire live interval")

    // A completion-based refresh still respects a later failure backoff.
    owner.consecutiveFailures = 1
    owner.retryNotBeforeMs = now + 60000
    var earlierTick = schedulerOwner.timerDueAtMs
    verify(!owner.refresh("timer"))
    compare(process.starts, 0)
    compare(schedulerOwner.timerDueAtMs, earlierTick)
  }

  function test_allLeagueBackoffSkipsWakeupsWithoutDelayingHealthyScores() {
    var component = Qt.createComponent(Qt.resolvedUrl("../../services/FetchService.qml"))
    compare(component.status, Component.Ready, component.errorString())
    var now = Date.now()
    var owner = createTemporaryObject(component, testCase, {
      settingsReady: true, panelOpen: true,
      selectedDateKey: DateModel.localDateKey(new Date(now))
    })
    verify(owner !== null)
    owner.enabledLeagues = ["nhl", "nba"]
    var children = Array.from(owner.children)
    var poll = children.find(function(child) { return "timerDueAtMs" in child })
    var nhl = children.find(function(child) { return child.leagueId === "nhl" })
    var nba = children.find(function(child) { return child.leagueId === "nba" })
    verify(poll && nhl && nba)
    verify(nhl.leagueEnabled && nba.leagueEnabled)
    owner.games = [{id: "nhl:1", status: "live"}]

    nhl.retryNotBeforeMs = now + 60000
    verify(poll.timerDueAtMs <= Date.now() + 22000, "NHL retry blocked the healthy NBA cadence")
    nba.retryNotBeforeMs = now + 120000
    compare(owner.allLeaguesRetryAtMs, nhl.retryNotBeforeMs)
    compare(poll.allLeaguesRetryAtMs, nhl.retryNotBeforeMs)
    compare(poll.timerDueAtMs, nhl.retryNotBeforeMs, "shared timer ignored the all-league retry floor")
    poll.scheduleRetry(1000)
    compare(poll.timerDueAtMs, nhl.retryNotBeforeMs)

    nba.retryNotBeforeMs = 0
    verify(poll.timerDueAtMs <= Date.now() + 22000, "healthy NBA did not restore normal cadence")
  }
}
