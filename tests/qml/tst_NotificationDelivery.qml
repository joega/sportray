import QtQuick
import QtTest
import "../../services" as Services

TestCase {
  name: "NotificationDelivery"
  Component { id: component; Services.NotificationService {} }
  property var service: null
  property var process: null
  QtObject { id: disabledStore; property bool ready: true; property var settings: ({notifications:{enabled:false}}); property var watchedGames: [] }
  function init() {
    service=component.createObject(this)
    process=findChild(service,"notificationProcess")
  }
  function cleanup() { service.destroy(); service=null; process=null; wait(0) }
  function test_boundedPreviewsAndFailureRecovery() {
    service.sendTestNotification()
    compare(process.starts,1)
    for(var i=0;i<100;i++)service.sendTestNotification()
    compare(service.pendingDeliveries.length,1)
    compare(service.coalescedDeliveries,99)
    process.finish(1,"");wait(0)
    compare(process.starts,2)
    compare(service.pendingDeliveries.length,0)
    process.finish(0,"");wait(0)
    compare(service.deliveryOutcome.status,"delivered")
    compare(service.activeDelivery,null)
  }
  function test_timeoutWaitsForExitBeforeNextDelivery() {
    process.deferSignalExit=true
    service.sendTestNotification();service.sendTestNotification()
    findChild(service,"notificationDeadline").triggered()
    compare(process.signalsSent[0],15)
    compare(process.starts,1)
    findChild(service,"notificationKill").triggered()
    compare(process.signalsSent[1],9)
    compare(process.starts,1)
    process.finish(9,"");wait(0)
    compare(process.starts,2)
    process.finish(0,"");wait(0)
    compare(service.deliveryOutcome.status,"delivered")
  }
  function test_expiredPendingDoesNotReplay() {
    service.sendTestNotification()
    service.pendingDeliveries=[{delivery:{argv:["fixture"]},queuedAtMs:Date.now()-120001}]
    process.finish(0,"");wait(0)
    compare(process.starts,1)
    compare(service.pendingDeliveries.length,0)
    compare(service.droppedDeliveries,1)
  }
  function test_changedPreferencesSuppressPendingRealAlertsButNotPreview() {
    service.settingsStore=disabledStore
    service.sendTestNotification()
    service.enqueue([{gameId:"nhl:1",event:{type:"game-final"},argv:["fixture"]}])
    service.sendTestNotification()
    process.finish(0,"")
    tryCompare(process,"starts",2)
    compare(service.droppedDeliveries,1)
    process.finish(0,"");wait(0)
    compare(service.deliveryOutcome.status,"delivered")
  }
}
