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
}
