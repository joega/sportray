import QtQuick
import Quickshell
import Quickshell.Services.Notifications
import "../../model/TransitionDedupe.js" as TransitionDedupe
import "../../services" as Services

ShellRoot {
  id: root

  property int deliveries: 0
  property int openings: 0
  property var scoreNotification: null

  function require(condition, message) {
    if (!condition) throw new Error(message)
  }

  function fail(message) {
    console.error("NOTIFICATION_ACTION_TEST FAIL " + message)
    Qt.quit()
  }

  function game(score) {
    return {id: "nhl:score-101", league: "nhl", providerGameId: "score-101", isValid: true,
      startTime: "2042-07-21T01:30:00Z", status: "live", awayScore: score, homeScore: 0,
      awayTeam: {id: "nhl:away", abbreviation: "AWY"}, homeTeam: {id: "nhl:home", abbreviation: "HOM"}}
  }

  QtObject {
    id: settings
    readonly property bool ready: true
    readonly property var teamAlerts: ({gameStart: false, scoreChange: true, gameFinal: false,
      pregameReminder: false, closeGame: false})
    readonly property var settings: ({favoriteTeamIds: ["nhl:away", "nhl:home"], spoilerMode: true,
      teamNotifications: {"nhl:away": teamAlerts, "nhl:home": teamAlerts},
      notifications: {enabled: true, scoreChange: false}})
    readonly property var watchedGames: []
    property var dedupeState: TransitionDedupe.createDefaults()
    property int acceptanceAttempts: 0

    function acceptTransitionEvents(events, now) {
      acceptanceAttempts++
      var accepted = TransitionDedupe.acceptEvents(dedupeState, events, now)
      dedupeState = accepted.state
      return accepted.events
    }
  }

  Services.NotificationService {
    id: service
    settingsStore: settings
    games: [root.game(0)]

    onActionSessionChanged: {
      if (actionSession && root.deliveries === 0) sendTestNotification()
    }

    onGameActionRequested: target => {
      try {
        root.openings++
        root.require(root.openings === 1, "replayed an already consumed notification action")
        root.require(target.gameId === "nhl:score-101" && target.league === "nhl"
          && target.dateKey === "2042-07-20", "incorrect game and local date: " + JSON.stringify(target))
        // Disappearance and rediscovery can replay the same score transition.
        // The transition must reach dedupe without sending a second alert.
        service.games = []
        service.games = [root.game(0)]
        service.games = [root.game(1)]
        settle.start()
      } catch (error) { root.fail(error) }
    }
  }

  NotificationServer {
    actionsSupported: true
    onNotification: notification => {
      try {
        root.deliveries++
        const actions = Array.from(notification.actions)
        root.require(notification.appName === "Sportray", "incorrect notification application")
        if (root.deliveries === 1) {
          root.require(notification.summary === "Sportray · Test notification", "baseline emitted a score alert")
          root.require(actions.length === 0, "preview has a game action")
          Qt.callLater(function() { service.games = [root.game(1)] })
        } else if (root.deliveries === 2) {
          root.require(notification.summary === "Sportray · Game update"
            && notification.body === "AWY vs HOM · Scores and results hidden", "spoiler alert leaked a result")
          root.require(actions.length === 1 && actions[0].text === "Open game",
            "missing Open game action")
          notification.tracked = true
          root.scoreNotification = notification
          click.start()
        } else root.fail("dedupe allowed another notification")
      } catch (error) { root.fail(error) }
    }
  }

  Timer {
    id: click
    interval: 20
    repeat: true
    onTriggered: {
      try {
        if (service.activeDelivery) return
        const notification = root.scoreNotification
        const action = notification.actions[0]
        root.require(service.gameActions.length === 1 && service.gameActions[0].id === notification.id
          && service.gameActions[0].key === action.identifier, "standard Notify receipt was not associated with the action")
        stop()
        action.invoke()
        action.invoke()
      } catch (error) { root.fail(error) }
    }
  }

  Timer {
    id: settle
    interval: 350
    onTriggered: {
      try {
        root.require(root.deliveries === 2 && root.openings === 1 && service.gameActions.length === 0,
          "delivery or action replayed")
        root.require(settings.acceptanceAttempts === 2 && settings.dedupeState.fingerprints.length === 1,
          "score transitions did not use the same dedupe fingerprint")
        root.require(!service.activeDelivery && service.pendingDeliveries.length === 0,
          "duplicate transition left a pending delivery")
        console.log("NOTIFICATION_ACTION_TEST PASS")
        Qt.quit()
      } catch (error) { root.fail(error) }
    }
  }

  Timer { interval: 9000; running: true; onTriggered: root.fail("timed out before action or dedupe verification") }
}
