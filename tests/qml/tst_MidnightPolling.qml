import QtQuick
import QtTest
import "../../services" as Services
import "../../model/DateModel.js" as DateModel
import "../../model/SettingsModel.js" as SettingsModel
import "../../model/StateModel.js" as StateModel
import "../../model/TransitionDedupe.js" as TransitionDedupe
import "../../model/WatchPolicy.js" as WatchPolicy

TestCase {
  id: testCase
  name: "MidnightPolling"
  readonly property var service: Services.SportrayService
  property string widget: ""
  property var score: null
  property var game: null
  property var request: null
  property var settingsProcess: null
  property string settingsBody: ""
  property string previousDay: ""
  property string today: ""
  property double midnightMs: 0

  function init() {
    failOnWarning(/.?/)
    midnightMs = new Date().setHours(0, 0, 0, 0)
    today = DateModel.localDateKey(new Date(midnightMs))
    previousDay = DateModel.addDays(today, -1)
    widget = service.acquireWidget()
    settingsProcess = findChild(service.settingsStore, "fixtureProcess")
    var settings = SettingsModel.createDefaults()
    settings.favoriteTeamIds = ["nhl:54"]
    settings.notifications.enabled = true
    settings.notifications.scoreChange = true
    settings.notifications.gameFinal = true
    settingsBody = JSON.stringify(StateModel.createState(settings, TransitionDedupe.createDefaults(),
      SettingsModel, TransitionDedupe, Date.now(), [], WatchPolicy))
    settingsProcess.finish(0, settingsBody)
    settingsProcess.finish(0, settingsBody)
    verify(service.settingsStore.ready)

    score = Array.from(service.fetchService.children).find(function(child) { return child.leagueId === "nhl" })
    request = findChild(score, "fixtureProcess")
    var xhr = new XMLHttpRequest()
    xhr.open("GET", Qt.resolvedUrl("../../fixtures/globalcalendar/daily-nhl.json"), false)
    xhr.send()
    game = JSON.parse(xhr.responseText).games[0]
    game.gameDate = previousDay
    var start = DateModel.parseDateKey(previousDay)
    start.setHours(23, 0, 0, 0)
    game.startTimeUTC = start.toISOString()

    service.todayDateKey = previousDay
    service.selectedDateKey = previousDay
    if (score.stoppingRequest) request.finish(9, "")
    verify(request.running)
    verify(request.command[2].endsWith("/score/" + previousDay))
  }

  function cleanup() {
    if (settingsProcess) {
      for (var i = 0; settingsProcess.running && i < 4; i++)
        settingsProcess.finish(0, service.settingsStore.helperOperation === "read" ? settingsBody : "")
    }
    if (widget) service.releaseWidget(widget)
    widget = ""
    score = null
    request = null
    settingsProcess = null
    wait(0)
  }

  function finishGame(status, goals) {
    game.gameState = status
    game.awayTeam.score = goals
    game.homeTeam.score = 1
    request.finish(0, JSON.stringify({currentDate: previousDay, games: [game]}))
    tryCompare(service.fetchService, "loading", false)
  }

  function letScoreIntervalElapse() {
    score.lastSuccessMs = Date.now() - 180000
    score.nextEligibleAtMs = Date.now() - 1
  }

  function test_liveSlateReachesFinalAcrossMidnightWithoutSkippingCooldown() {
    finishGame("LIVE", 1)
    var sender = findChild(service.notificationService, "notificationProcess")
    compare(sender.starts, 0, "startup replayed an alert")

    service.updateClock(midnightMs + 60000)
    compare(service.todayDateKey, today)
    compare(service.selectedDateKey, previousDay)
    compare(service.ambientScoreDateKey, previousDay)
    compare(service.ambientGames[0].status, "live")
    var starts = request.starts
    verify(!score.refresh("timer"), "midnight bypassed the normal score interval")
    compare(request.starts, starts)

    letScoreIntervalElapse()
    verify(score.refresh("timer"))
    verify(request.command[2].endsWith("/score/" + previousDay))
    finishGame("LIVE", 2)
    tryCompare(sender, "starts", 1)
    verify(sender.command.indexOf("Sportray · Score change") >= 0)

    letScoreIntervalElapse()
    verify(score.refresh("timer"))
    ignoreWarning("Sportray league fetch nhl rate-limited")
    request.finish(4, JSON.stringify({sportrayTransport: 1, code: "rate-limited", status: 429, retryAfterMs: 90000}))
    tryCompare(service.fetchService, "stale", true)
    starts = request.starts
    service.updateClock(midnightMs + 120000)
    compare(service.selectedDateKey, previousDay)
    verify(!score.refresh("timer"))
    verify(!score.refresh("manual"))
    compare(request.starts, starts)

    // Expire both existing gates without a real network call or wall-clock wait.
    score.transportState.cooldowns = {}
    score.retryNotBeforeMs = Date.now() - 1
    verify(score.refresh("timer"))
    finishGame("FINAL", 2)
    tryVerify(function() { return service.notificationService.pendingDeliveries.length === 1 })
    service.updateClock(midnightMs + 180000)
    compare(service.selectedDateKey, previousDay, "rollover dropped a queued final")
    sender.finish(0, "")
    tryCompare(sender, "starts", 2)
    verify(sender.command.indexOf("Sportray · Final") >= 0)
    sender.finish(0, "")
    tryCompare(service.notificationService, "activeDelivery", null)

    var panel = service.registerPanel()
    service.updatePanel(panel, true, "")
    service.updateClock(midnightMs + 240000)
    compare(service.selectedDateKey, previousDay, "rollover moved an open result view")
    service.unregisterPanel(panel)
    service.updateClock(midnightMs + 300000)
    compare(service.selectedDateKey, today)
    compare(service.overnightDateKey, "")
    verify(request.command[2].endsWith("/score/" + today))
    compare(sender.starts, 2)
  }

  function test_finalSlateRollsWithoutAnotherPreviousDayPoll() {
    finishGame("FINAL", 2)
    var scheduler = Array.from(service.fetchService.children).find(function(child) { return "timerDueAtMs" in child })
    scheduler.timerDueAtMs = midnightMs - 1
    var starts = request.starts
    service.updateClock(midnightMs + 60000)
    compare(service.selectedDateKey, today)
    compare(service.overnightDateKey, "")
    compare(request.starts, starts + 1)
    verify(request.command[2].endsWith("/score/" + today))
  }

  function test_explicitDateSelectionSurvivesRollover() {
    finishGame("LIVE", 1)
    var browseDate = DateModel.addDays(previousDay, -1)
    service.selectedDateKey = browseDate
    var starts = request.starts
    service.updateClock(midnightMs + 60000)
    compare(service.selectedDateKey, browseDate)
    compare(service.ambientScoreDateKey, previousDay)
    compare(service.ambientGames[0].status, "live")
    compare(request.starts, starts, "rollover started a second score request while browsing")
  }

  function test_wakeCatchesUpAnOverduePollOnceAndKeepsTheLiveSlate() {
    finishGame("LIVE", 1)
    var panel = service.registerPanel()
    service.updatePanel(panel, true, "")
    var scheduler = Array.from(service.fetchService.children).find(function(child) { return "timerDueAtMs" in child })
    var now = Date.now()
    scheduler.timerDueAtMs = now + 2000
    var starts = request.starts
    service.updateClock(now)
    compare(request.starts, starts, "wake refreshed before eligibility")

    // Let the wall-clock deadlines elapse while the real Qt timer is armed.
    letScoreIntervalElapse()
    scheduler.timerDueAtMs = now - 120000
    service.updateClock(now)
    compare(request.starts, starts + 1, "wake left an overdue poll waiting on the old timer")
    compare(service.selectedDateKey, previousDay)
    verify(service.panelOpen)
    verify(request.command[2].endsWith("/score/" + previousDay))

    service.updateClock(now)
    verify(!score.refreshQueued, "the same missed deadline queued another fetch")
    compare(request.starts, starts + 1)

    ignoreWarning("Sportray league fetch nhl rate-limited")
    request.finish(4, JSON.stringify({sportrayTransport: 1, code: "rate-limited", status: 429, retryAfterMs: 90000}))
    tryCompare(service.fetchService, "stale", true)
    var retryAt = scheduler.timerDueAtMs
    verify(retryAt > now + 60000)
    service.updateClock(Date.now())
    compare(request.starts, starts + 1, "wake bypassed the provider pause")
    compare(scheduler.timerDueAtMs, retryAt)
    compare(service.ambientGames[0].awayScore, 1)
    service.unregisterPanel(panel)
  }
}
