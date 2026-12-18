import QtQuick
import Quickshell
import "../../services" as Services

// Two separate processes use this scene with the same isolated HOME. Only the
// production coordinator can initiate logo warmup and score polling.
ShellRoot {
  id: root

  readonly property var service: Services.SportrayService
  readonly property var fetch: service.fetchService
  readonly property var store: service.logoImageStore
  readonly property var scheduler: fetch ? Array.from(fetch.children).find(function(child) {
    return "timerDueAtMs" in child
  }) : null
  readonly property bool restarting: Quickshell.env("SPORTRAY_LOGO_TEST_PHASE") === "warm"
  readonly property string logoBase: "https://a.espncdn.com/i/teamlogos/nhl/500/"
  property double deadlineBeforeLookups: 0
  property double visibleSince: 0
  property bool reportedBaseline: false

  Component.onCompleted: {
    service.acquireWidget()
    service.acquireWidget()
    service.updatePanel(service.registerPanel(), true, "")
  }

  Image {
    id: favoriteLogo
    cache: false
    source: root.store ? root.store.sourceFor(root.logoBase + "vgk.png") : ""
  }

  Image {
    id: opponentLogo
    cache: false
    source: root.store ? root.store.sourceFor(root.logoBase + "edm.png") : ""
  }

  function fail(message) {
    console.error("LOGO_RESTART_FAIL " + message)
    Qt.exit(1)
  }

  Timer {
    interval: 25
    repeat: true
    running: true
    onTriggered: {
      var scheduler = root.scheduler
      var fetch = root.fetch
      if (!scheduler || !fetch.hasData || fetch.loading || scheduler.cadenceKind !== "panel-live") return
      var game = fetch.games[0]
      var alerts = root.service.notificationService
      if (!game || !alerts.hasReadyBaseline) return

      // Arbitrary consumer lookups must stay read-only. This URL is absent
      // from the score fixture and favorites and must never reach the helper.
      var absent = root.store.sourceFor(root.logoBase + "car.png")
      if (absent !== "") { root.fail("unrequested consumer logo was admitted"); return }

      if (!root.deadlineBeforeLookups) root.deadlineBeforeLookups = scheduler.timerDueAtMs
      if (favoriteLogo.status !== Image.Ready || opponentLogo.status !== Image.Ready) return
      if (!root.visibleSince) root.visibleSince = Date.now()

      if (!root.reportedBaseline && Date.now() - root.visibleSince >= 300) {
        if (scheduler.timerDueAtMs !== root.deadlineBeforeLookups || game.awayScore !== 1
            || alerts.activeDelivery || alerts.pendingDeliveries.length
            || root.service.settingsStore.transitionDedupe.fingerprints.length) {
          root.fail("loading and looking up logos changed the score deadline or alert baseline")
          return
        }
        root.reportedBaseline = true
        console.log("LOGO_RESTART_BASELINE " + JSON.stringify({
          cadence: scheduler.cadenceKind, intervalMs: scheduler.intervalMs,
          beforeLogoLookups: root.deadlineBeforeLookups, afterLogoLookups: scheduler.timerDueAtMs,
          logoSources: [favoriteLogo.source.toString(), opponentLogo.source.toString()]
        }))
        if (!root.restarting) { Qt.quit(); return }
      }

      if (root.reportedBaseline && game.awayScore === 2 && alerts.deliveryOutcome.status === "delivered"
          && !alerts.activeDelivery && alerts.pendingDeliveries.length === 0
          && !root.service.settingsStore.writePending) {
        if (root.service.settingsStore.transitionDedupe.fingerprints.length !== 1) {
          root.fail("normal polling did not produce exactly one fresh score transition")
          return
        }
        console.log("LOGO_RESTART_FRESH_SCORE")
        Qt.quit()
      }
    }
  }
}
