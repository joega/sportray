import QtQuick
import QtTest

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
}
