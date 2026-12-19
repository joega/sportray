pragma Singleton

import QtQuick
import "../model/TransportOutcome.js" as TransportOutcome
import "../model/DateModel.js" as DateModel
import "../model/MonitorOwnership.js" as MonitorOwnership
import "../model/AmbientGamesPolicy.js" as AmbientGamesPolicy
import "../model/PollPolicy.js" as PollPolicy
import "../model/FollowingPresentation.js" as FollowingPresentation
import "../model/LogoWarmPlan.js" as LogoWarmPlan
import "../model/TicketPresentation.js" as TicketPresentation
import "../providers/EspnTeamCatalog.js" as EspnTeamCatalog

// Omarchy creates one bar-widget item per screen. This singleton is the only
// owner of stateful work, so those view instances cannot duplicate requests,
// notification transition baselines, or writes to the preference file.
Item {
  id: root

  property string selectedDateKey: DateModel.localDateKey(new Date())
  property string todayDateKey: DateModel.localDateKey(new Date())
  property string overnightDateKey: ""
  readonly property string ambientScoreDateKey: root.overnightDateKey || root.todayDateKey
  property var ambientGameSnapshot: []
  property double nowMs: Date.now()
  // Calendar remains in-tree for later rework but is not a production route.
  readonly property bool calendarFeatureEnabled: false
  property int nextPanelToken: 0
  property var panelContexts: MonitorOwnership.emptyContexts()
  readonly property bool panelOpen: MonitorOwnership.anyPanelOpen(root.panelContexts)
  readonly property string requestedLookaheadLeagueId: root.active
    ? MonitorOwnership.lookaheadLeagueId(root.panelContexts) : ""
  property string lookaheadLeagueId: ""
  property var widgetTokens: ({})
  property int nextWidgetToken: 0
  property bool drainingSettings: false
  readonly property int widgetCount: Object.keys(root.widgetTokens).length
  readonly property bool active: root.widgetCount > 0
  readonly property var settingsStore: settingsLoader.item
  readonly property var fetchService: workers.item ? workers.item.fetchService : null
  readonly property var standingsService: workers.item ? workers.item.standingsService : null
  readonly property var notificationService: workers.item ? workers.item.notificationService : null
  readonly property var logoImageStore: workers.item ? workers.item.logoImageStore : null
  readonly property var ambientGames: AmbientGamesPolicy.project(
    root.fetchService ? root.fetchService.games : [], root.selectedDateKey,
    root.ambientScoreDateKey, root.ambientGameSnapshot)
  readonly property string ambientTickerState: root.fetchService && root.fetchService.loading && !root.fetchService.hasData
    ? "loading" : root.fetchService && root.fetchService.errorCode !== "" && !root.fetchService.hasData
      ? "offline" : ambientGames.length > 0 ? "ready" : "empty"

  // QML singletons outlive widget Loaders. Only the coordinator survives the
  // last consumer; all periodic/network/notification work is loader-owned.
  function acquireWidget() {
    if (!root.active) {
      root.nowMs = Date.now()
      root.overnightDateKey = ""
      root.todayDateKey = DateModel.localDateKey(new Date(root.nowMs))
      root.selectedDateKey = root.todayDateKey
      root.ambientGameSnapshot = []
      if (root.settingsStore) root.settingsStore.resume()
    }
    var token = "widget-" + (++root.nextWidgetToken)
    var next = Object.assign({}, root.widgetTokens)
    next[token] = true
    root.widgetTokens = next
    root.drainingSettings = false
    settingsDeadline.stop()
    return token
  }

  function releaseWidget(token) {
    if (!root.widgetTokens[token]) return
    if (root.widgetCount === 1 && root.settingsStore) {
      // Finish already accepted writes, but stop watching/reading immediately.
      root.drainingSettings = root.settingsStore.writePending
        || root.settingsStore.pendingWrite !== null
      root.settingsStore.beginShutdown()
      if (root.drainingSettings) settingsDeadline.restart()
    }
    var next = Object.assign({}, root.widgetTokens)
    delete next[token]
    root.widgetTokens = next
    if (!root.active) {
      root.panelContexts = MonitorOwnership.emptyContexts()
      root.overnightDateKey = ""
      root.ambientGameSnapshot = []
      root.finishSettingsDrain()
    }
  }

  function finishSettingsDrain() {
    if (root.active || !root.drainingSettings) return
    if (!root.settingsStore || (!root.settingsStore.writePending
        && root.settingsStore.pendingWrite === null
        && root.settingsStore.helperOperation === "")) {
      root.drainingSettings = false
      settingsDeadline.stop()
    }
  }

  function registerPanel() {
    root.nextPanelToken += 1
    var token = "panel-" + root.nextPanelToken
    root.panelContexts = MonitorOwnership.updateContext(root.panelContexts, token, false, "")
    return token
  }

  function updatePanel(token, open, lookaheadLeague) {
    root.panelContexts = MonitorOwnership.updateContext(root.panelContexts, token, open, lookaheadLeague)
  }

  function unregisterPanel(token) {
    var wasOpen = root.panelContexts[token]?.open === true
    root.panelContexts = MonitorOwnership.removeContext(root.panelContexts, token)
    if (wasOpen && !root.panelOpen) Qt.callLater(root.restoreAfterPanelRemoval)
  }

  function restoreAfterPanelRemoval() {
    // Let the widget release its workers and any replacement panel open first.
    var fetch = root.fetchService
    if (!root.active || !fetch || root.panelOpen || root.selectedDateKey === root.ambientScoreDateKey) return
    var date = root.ambientScoreDateKey
    var games = root.ambientGames
    var cadence = PollPolicy.selectCadence(games, fetch.favoriteTeamIds, false, Date.now(),
      PollPolicy.seedForGames(games), date, root.todayDateKey)
    fetch.dateRestoreDelayMs = Math.min(cadence.intervalMs, PollPolicy.BACKGROUND_LIVE_INTERVAL_MS)
    try {
      root.selectedDateKey = date
    } finally {
      fetch.dateRestoreDelayMs = 0
    }
  }

  function captureAmbientGames() {
    if (root.selectedDateKey === root.ambientScoreDateKey && root.fetchService)
      root.ambientGameSnapshot = root.fetchService.games.slice()
  }

  function updateClock(now) {
    root.nowMs = now
    var fetch = root.fetchService
    if (!fetch) return
    var selectedDate = root.selectedDateKey
    var alerts = root.notificationService
    if (alerts) alerts.refreshQuietHours(now)
    root.updateScoreDate(DateModel.localDateKey(new Date(now)), fetch)
    // Cached schedules can enter a reminder window between provider polls.
    if (alerts && root.selectedDateKey === root.todayDateKey) alerts.checkPregameReminders(now)
    // Changing dates already starts the normal date refresh.
    if (root.selectedDateKey === selectedDate) fetch.refreshIfDue(now)
  }

  function updateScoreDate(today, fetch) {
    if (today !== root.todayDateKey) {
      var date = root.ambientScoreDateKey
      var followsDate = root.selectedDateKey === date || root.selectedDateKey === root.todayDateKey
      // Keep the known live slate on its original provider date. No second
      // fetch path is needed, and an old slate cannot carry a second night.
      var carry = PollPolicy.hasOvernightLiveGame(root.ambientGames, date, today)
      root.overnightDateKey = carry ? date : ""
      if (!carry) root.ambientGameSnapshot = []
      root.todayDateKey = today
      if (followsDate && !carry) root.selectedDateKey = today
      return
    }
    if (!root.overnightDateKey || root.selectedDateKey !== root.overnightDateKey
        || root.panelOpen || !fetch.hasData || fetch.loading
        || PollPolicy.hasOvernightLiveGame(fetch.games, root.overnightDateKey, today)) return
    // Let the existing sender finish the final before replacing its slate.
    var alerts = root.notificationService
    if (alerts && (alerts.activeDelivery || alerts.pendingDeliveries.length > 0)) return
    root.overnightDateKey = ""
    root.ambientGameSnapshot = []
    root.selectedDateKey = today
  }

  // Arrow navigation can visit several empty leagues. Admit only the settled
  // selection and leave the ordinary panel-open score cadence independent.
  onRequestedLookaheadLeagueIdChanged: {
    root.lookaheadLeagueId = ""
    if (root.requestedLookaheadLeagueId) lookaheadSettle.restart()
    else lookaheadSettle.stop()
  }

  Timer {
    id: lookaheadSettle
    interval: 750
    onTriggered: root.lookaheadLeagueId = root.requestedLookaheadLeagueId
  }

  Timer {
    id: settingsDeadline
    interval: 2500
    onTriggered: root.drainingSettings = false
  }

  Loader {
    id: settingsLoader
    active: root.active || root.drainingSettings
    sourceComponent: SettingsStore {}
  }

  Connections {
    target: root.settingsStore
    function onHelperOperationChanged() { Qt.callLater(root.finishSettingsDrain) }
    function onWritePendingChanged() { Qt.callLater(root.finishSettingsDrain) }
  }

  Loader {
    id: workers
    active: root.active
    sourceComponent: Item {
      id: workerServices
      readonly property var transportState: TransportOutcome.createState()
      readonly property var fetchService: fetchService
      readonly property var standingsService: standingsService
      readonly property var notificationService: notificationServiceImpl
      readonly property var logoImageStore: logoImageStoreImpl

      Timer {
        interval: 60000
        repeat: true
        running: true
        onTriggered: root.updateClock(Date.now())
      }

      FetchService {
        id: fetchService
        transportState: workerServices.transportState
        calendarFeatureEnabled: root.calendarFeatureEnabled
        settingsReady: root.settingsStore ? root.settingsStore.ready : false
        enabledLeagues: root.settingsStore && root.settingsStore.settings
          ? root.settingsStore.settings.enabledLeagues : []
        favoriteTeamIds: root.settingsStore && root.settingsStore.settings
          ? root.settingsStore.settings.favoriteTeamIds : []
        followedLeagueIds: root.settingsStore && root.settingsStore.settings
          ? root.settingsStore.settings.followedLeagueIds : []
        selectedDateKey: root.selectedDateKey
        lookaheadLeagueId: root.lookaheadLeagueId
        panelOpen: root.panelOpen
      }

      StandingsFetch { id: standingsService; transportState: workerServices.transportState }

      NotificationService {
        id: notificationServiceImpl
        settingsStore: root.settingsStore
        games: root.selectedDateKey === root.todayDateKey
          || root.selectedDateKey === root.overnightDateKey ? fetchService.games : []
      }

      LogoImageStore {
        id: logoImageStoreImpl
        readonly property var favoriteTeams: FollowingPresentation.teamTabs(fetchService.favoriteTeamIds,
          fetchService.enabledScheduleTeams, fetchService.enabledLeagues, EspnTeamCatalog.catalogLogoUrl)
        warmUrls: {
          if (!fetchService.settingsReady) return []
          var preferences = root.settingsStore.settings
          var scoreGames = root.panelOpen ? fetchService.games : root.ambientGames
          var tickerEntries = preferences.ticker.enabled && root.ambientTickerState === "ready"
            ? TicketPresentation.selectEntries(root.ambientGames, fetchService.favoriteTeamIds,
                root.nowMs, preferences.spoilerMode === true) : []
          return LogoWarmPlan.build(favoriteTeams, FollowingPresentation.teamLogos(root.ambientGames),
            fetchService.leagueStates, tickerEntries, scoreGames, root.panelOpen ? standingsService.rows : [],
            root.panelOpen ? (fetchService.upcomingState.entries || []) : [])
        }
      }
    }
  }

  Connections {
    target: root.fetchService
    function onGamesChanged() { root.captureAmbientGames() }
  }
}
