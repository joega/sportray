import QtQuick
import "../model/TransportOutcome.js" as TransportOutcome
import "../model/LifecyclePolicy.js" as LifecyclePolicy
import "../providers/NhlTeamCatalog.js" as NhlTeamCatalog
import "../providers/EspnTeamCatalog.js" as EspnTeamCatalog
import "../model/ScoreboardModel.js" as ScoreboardModel
import "../model/CalendarCachePolicy.js" as CalendarCachePolicy
import "../model/CalendarModel.js" as CalendarModel
import "../model/DateModel.js" as DateModel
import "../model/TeamSchedulePolicy.js" as TeamSchedulePolicy

Item {
  id: root
  property var transportState: TransportOutcome.createState()

  property var enabledLeagues: ["nhl"]
  property bool settingsReady: false
  property var favoriteTeamIds: []
  property var followedLeagueIds: []
  property string transientScheduleTeamId: ""
  property string transientScheduleOwner: ""
  property string selectedDateKey: ""
  property int dateRestoreDelayMs: 0
  property string lookaheadLeagueId: ""
  property bool panelOpen: false
  property bool calendarOpen: false
  property bool calendarFeatureEnabled: false
  property var leagueStates: []
  property var calendarStates: []
  property var games: []
  property bool hasData: false
  property bool loading: false
  property bool stale: false
  property string errorCode: ""
  property string errorSummary: ""
  property int partialErrorCount: 0
  property string lastSuccessAt: ""
  property string lastAttemptAt: ""
  property string calendarMonthKey: ""
  property int calendarStatesRevision: 0
  property string rehydrationAttemptedKey: ""
  // One league fetch completion fires several property signals in sequence
  // (games, loading, stale, error, timestamps). Coalesce those bursts into a
  // single aggregate recompose per event loop turn.
  property bool aggregateUpdatePending: false

  readonly property var callbackOwner: LifecyclePolicy.createOwnerState()
  readonly property double allLeaguesRetryAtMs: {
    var owners = [nhlFetch, nflFetch, mlbFetch, nbaFetch, ncaafFetch, eplFetch, mlsFetch, ncaabFetch]
    var earliest = Infinity
    for (var i = 0; i < owners.length; i++) {
      var owner = owners[i]
      if (!owner || !owner.leagueEnabled) continue
      var deadline = owner.retryNotBeforeMs
      if (!(deadline > 0) || !isFinite(deadline)) return 0
      earliest = Math.min(earliest, deadline)
    }
    return isFinite(earliest) ? earliest : 0
  }

  function deferCallback(callback) {
    var owner = root.callbackOwner
    var generation = LifecyclePolicy.captureGeneration(owner)
    Qt.callLater(function() {
      if (LifecyclePolicy.canRun(owner, generation)) callback()
    })
  }

  Component.onDestruction: LifecyclePolicy.invalidate(root.callbackOwner)

  function requestAggregateUpdate() {
    if (root.aggregateUpdatePending) return
    root.aggregateUpdatePending = true
    root.deferCallback(function() {
      root.aggregateUpdatePending = false
      root.updateAggregateState()
    })
  }
  readonly property var upcomingState: calendarFetch.upcomingState
  readonly property var favoriteAgendaSessions: calendarFetch.favoriteAgendaSessions
  readonly property var favoriteAgendaCache: calendarFetch.upcomingCache
  readonly property var savedFavoriteAgendaCache: calendarFetch.savedFavoriteAgendaCache
  readonly property string favoriteAgendaLoadingOwner: calendarFetch.favoriteAgendaRun ? calendarFetch.favoriteAgendaRun.owner : ""
  readonly property int favoriteAgendaRequestLimit: calendarFetch.favoriteAgendaRequestLimit
  readonly property var enabledScheduleTeams: NhlTeamCatalog.listTeams().concat(
    EspnTeamCatalog.listTeamsForLeagues(root.enabledLeagues)).filter(function(team) {
      return root.enabledLeagues.indexOf(team.league) !== -1
    })
  readonly property var upcomingCatalogTeams: root.enabledScheduleTeams.filter(function(team) {
    return root.favoriteTeamIds.indexOf(team.id) !== -1 || team.id === root.transientScheduleTeamId
  })
  readonly property var upcomingBusyLeagues: [nhlFetch, nflFetch, mlbFetch, nbaFetch,
    ncaafFetch, eplFetch, mlsFetch, ncaabFetch].filter(function(fetch) {
      return fetch && fetch.networkBusy
    }).map(function(fetch) { return fetch.leagueId })

  function requestUpcoming(owner, teamId, startDate, endDate, force) {
    if (!root.settingsReady || !root.panelOpen || !owner || root.calendarFeatureEnabled
        || !DateModel.isDateKey(startDate) || !DateModel.isDateKey(endDate)
        || DateModel.calendarDistance(endDate, startDate) < 0
        || DateModel.calendarDistance(endDate, startDate) > 34
        || !TeamSchedulePolicy.resolve(teamId, root.enabledScheduleTeams, root.enabledLeagues)
        || !calendarFetch.validUpcomingSelection(teamId, startDate, endDate, root.enabledScheduleTeams)) return false
    var previousTeam = root.transientScheduleTeamId, previousOwner = root.transientScheduleOwner
    root.transientScheduleOwner = owner
    root.transientScheduleTeamId = teamId
    var accepted = calendarFetch.requestUpcoming(owner, teamId, startDate, endDate, force === true)
    if (!accepted) {
      root.transientScheduleTeamId = previousTeam
      root.transientScheduleOwner = previousOwner
    }
    return accepted
  }

  function cancelUpcoming(owner) {
    var canceled = calendarFetch.cancelUpcoming(owner)
    if (canceled && (!owner || owner === root.transientScheduleOwner)) {
      root.transientScheduleOwner = ""
      root.transientScheduleTeamId = ""
    }
    return canceled
  }
  function requestFavoriteAgenda(owner, startDate, endDate, filterId) {
    if (!root.settingsReady || !root.panelOpen || root.calendarFeatureEnabled) return false
    return calendarFetch.requestFavoriteAgenda(owner, startDate, endDate, filterId)
  }

  function endFavoriteAgenda(owner) {
    calendarFetch.endFavoriteAgenda(owner)
  }

  function requestGlobalCalendar(owner, dateKey, force) {
    if (!root.settingsReady || !root.panelOpen) return false
    var accepted = calendarFetch.requestGlobal(owner, dateKey, force === true)
    if (accepted) {
      root.transientScheduleOwner = ""
      root.transientScheduleTeamId = ""
    }
    return accepted
  }
  onPanelOpenChanged: if (!root.panelOpen) root.cancelUpcoming()

  readonly property var calendarScheduleState: calendarFetch.snapshotFor("nhl")
  readonly property bool calendarCacheReady: calendarDiskCache.ready
  readonly property bool calendarRehydrating: calendarFetch.rehydrating
  readonly property string calendarRehydrationStatus: calendarFetch.rehydrationStatus
  readonly property int calendarRehydrationCompleted: calendarFetch.rehydrationCompleted
  readonly property int calendarRehydrationTotal: calendarFetch.rehydrationTotal

  function isLeagueEnabled(leagueId) {
    return Array.isArray(root.enabledLeagues) && root.enabledLeagues.indexOf(leagueId) !== -1
  }

  function refresh(reason) {
    var refreshReason = reason || "manual"
    var started = false
    started = nhlFetch.refresh(refreshReason) || started
    started = nflFetch.refresh(refreshReason) || started
    started = mlbFetch.refresh(refreshReason) || started
    started = nbaFetch.refresh(refreshReason) || started
    started = ncaafFetch.refresh(refreshReason) || started
    started = eplFetch.refresh(refreshReason) || started
    started = mlsFetch.refresh(refreshReason) || started
    started = ncaabFetch.refresh(refreshReason) || started
    return started
  }

  function requestRefresh(reason) {
    return pollScheduler.requestRefresh(reason || "manual")
  }

  function refreshIfDue(now) {
    pollScheduler.refreshIfDue(now)
  }

  function monthNeedsHydration(monthKey) {
    if (!root.calendarFeatureEnabled) return false
    var requested = DateModel.monthKey(monthKey)
    var dates = CalendarModel.monthDateKeys(requested)
    var leagues = calendarFetch.eligibleLeagues()
    if (!requested || dates.length !== 42 || leagues.length === 0) return false
    return calendarDiskCache.shouldRequestMonth(leagues, dates)
  }

  function requestCalendarMonth(monthKey) {
    if (!root.calendarFeatureEnabled) return false
    var requested = DateModel.monthKey(monthKey)
    root.calendarMonthKey = requested
    if (!requested || !root.monthNeedsHydration(requested)) return false
    if (calendarFetch.rehydrating && calendarFetch.rehydrationMonthKey === requested)
      return false
    return calendarFetch.requestMonth(requested)
  }

  function calendarKnownLeagueIds() {
    return calendarFetch.eligibleLeagues()
  }

  function maybeStartCalendarRehydration() {
    if (!root.calendarFeatureEnabled || !root.settingsReady || !calendarDiskCache.ready
        || root.enabledLeagues.length === 0)
      return false
    var dates = calendarDiskCache.windowDateKeys()
    var leagues = calendarFetch.eligibleLeagues()
    if (!dates.length || leagues.length === 0) return false
    var monthKey = DateModel.monthKey(dates[Math.floor(dates.length / 2)] || dates[0])
    var signature = dates[0] + ":" + dates[dates.length - 1] + "|" + leagues.slice().sort().join(",")
    if (root.rehydrationAttemptedKey === signature) return false
    var coverage = calendarDiskCache.coverageFor(leagues, dates)
    console.log("Sportray calendar rehydration coverage", signature,
      coverage ? coverage.availableCount : -1,
      coverage ? coverage.requiredCount : -1)
    if (!coverage || coverage.needsHydration !== true) {
      root.rehydrationAttemptedKey = signature
      return false
    }
    if (!monthKey || !calendarFetch.requestRehydration(monthKey)) return false
    root.rehydrationAttemptedKey = signature
    return true
  }

  function syncCalendarOpen() {
    if (!root.calendarFeatureEnabled || !root.calendarOpen) {
      calendarFetch.cancelSchedule()
      return
    }
    var monthKey = DateModel.monthKey(root.selectedDateKey)
    if (!monthKey) return
    root.requestCalendarMonth(monthKey)
  }

  function refreshCalendarStates(persist) {
    root.calendarStates = root.buildCalendarStates()
    root.calendarStatesRevision++
    if (persist === true) calendarDiskCache.persistStates(root.calendarStates)
  }

  function calendarProjectionActive() {
    return root.calendarFeatureEnabled
      && (root.calendarOpen || calendarFetch.rehydrating || calendarFetch.planKind !== "")
  }

  function cancelCalendarSchedule() {
    calendarFetch.cancelSchedule()
  }

  function buildLeagueStates() {
    if (!nhlFetch || !nflFetch || !mlbFetch || !nbaFetch || !ncaafFetch || !eplFetch || !mlsFetch || !ncaabFetch
        || typeof nhlFetch.snapshot !== "function") return []
    return [nhlFetch.snapshot(), nflFetch.snapshot(), mlbFetch.snapshot(), nbaFetch.snapshot(),
      ncaafFetch.snapshot(), eplFetch.snapshot(), mlsFetch.snapshot(), ncaabFetch.snapshot()]
  }

  function buildCalendarStates() {
    if (!nhlFetch || !nflFetch || !mlbFetch || !nbaFetch || !ncaafFetch || !eplFetch || !mlsFetch || !ncaabFetch
        || typeof nhlFetch.calendarSnapshot !== "function") return []
    var liveNhl = nhlFetch.calendarSnapshot()
    var scheduleNhl = calendarFetch.snapshotFor("nhl")
    var mergedNhl = CalendarCachePolicy.mergeState(
      CalendarCachePolicy.mergeState(liveNhl, scheduleNhl), calendarDiskCache.snapshotFor("nhl"))
    var liveStates = [mergedNhl, nflFetch.calendarSnapshot(), mlbFetch.calendarSnapshot(),
      nbaFetch.calendarSnapshot(), ncaafFetch.calendarSnapshot(), eplFetch.calendarSnapshot(),
      mlsFetch.calendarSnapshot(), ncaabFetch.calendarSnapshot()]
    return liveStates.map(function(state) {
      var schedule = state.leagueId === "nhl" ? scheduleNhl
        : calendarFetch.snapshotFor(state.leagueId)
      var merged = state.leagueId === "nhl" ? state : CalendarCachePolicy.mergeState(state, schedule)
      return CalendarCachePolicy.mergeState(merged, calendarDiskCache.snapshotFor(state.leagueId))
    })
  }

  function updateAggregateState() {
    var states = root.buildLeagueStates()
    root.leagueStates = states
    if (root.calendarProjectionActive()) root.refreshCalendarStates(false)
    var composed = ScoreboardModel.compose(states, root.enabledLeagues, [], null, root.selectedDateKey)
    root.games = composed.games
    root.hasData = composed.hasData
    root.loading = composed.loading
    root.stale = states.some(function(state) { return state.stale === true })
    root.errorCode = states.some(function(state) { return state.errorCode !== "" })
      ? "partial-data" : ""
    root.errorSummary = states.map(function(state) { return state.errorSummary || "" })
      .filter(function(value) { return value !== "" })[0] || ""
    root.partialErrorCount = states.reduce(function(total, state) {
      return total + (Number(state.partialErrorCount) || 0)
    }, 0)
    var timestamps = states.map(function(state) { return state.lastSuccessAt || "" })
    root.lastSuccessAt = timestamps.filter(function(value) { return value !== "" }).sort().pop() || ""
    var attempts = states.map(function(state) { return state.lastAttemptAt || "" })
    root.lastAttemptAt = attempts.filter(function(value) { return value !== "" }).sort().pop() || ""
  }

  onEnabledLeaguesChanged: {
    if (root.transientScheduleTeamId && !TeamSchedulePolicy.resolve(root.transientScheduleTeamId,
        root.enabledScheduleTeams, root.enabledLeagues)) root.cancelUpcoming()
    root.updateAggregateState()
    root.refreshCalendarStates(false)
    root.deferCallback(function() { root.maybeStartCalendarRehydration() })
  }


  onSettingsReadyChanged: {
    if (!root.settingsReady) root.cancelUpcoming()
    root.deferCallback(function() { root.maybeStartCalendarRehydration() })
  }

  onSelectedDateKeyChanged: root.updateAggregateState()

  onCalendarOpenChanged: {
    if (root.calendarOpen) root.refreshCalendarStates(false)
    root.deferCallback(function() { root.syncCalendarOpen() })
  }

  Component.onCompleted: {
    root.updateAggregateState()
    root.refreshCalendarStates(false)
    root.deferCallback(function() { root.maybeStartCalendarRehydration() })
  }

  Connections {
    target: calendarFetch
    function onCurrentStateChanged() {
      root.updateAggregateState()
      root.refreshCalendarStates(true)
    }
  }

  Connections {
    target: calendarDiskCache
    function onReadyChanged() {
      root.updateAggregateState()
      root.refreshCalendarStates(false)
      root.deferCallback(function() { root.maybeStartCalendarRehydration() })
      if (root.calendarOpen) root.deferCallback(function() { root.syncCalendarOpen() })
    }
  }

  Connections {
    target: pollScheduler
    function onRefreshRequested(reason) { root.refresh(reason) }
  }

  Connections {
    target: nhlFetch
    function onRetryRequested(delayMs) { pollScheduler.scheduleRetry(delayMs) }
    function onLeagueEnabledChanged() { root.requestAggregateUpdate() }
    function onGamesChanged() { root.requestAggregateUpdate() }
    function onLoadingChanged() { root.requestAggregateUpdate() }
    function onStaleChanged() { root.requestAggregateUpdate() }
    function onErrorCodeChanged() { root.requestAggregateUpdate() }
    function onPartialErrorCountChanged() { root.requestAggregateUpdate() }
    function onLastSuccessAtChanged() { root.requestAggregateUpdate() }
    function onLastAttemptAtChanged() { root.requestAggregateUpdate() }
    function onErrorSummaryChanged() { root.requestAggregateUpdate() }
    function onNextGameChanged() { root.requestAggregateUpdate() }
    function onNextGameDateKeyChanged() { root.requestAggregateUpdate() }
    function onNextGameStatusChanged() { root.requestAggregateUpdate() }
  }

  Connections {
    target: nflFetch
    function onRetryRequested(delayMs) { pollScheduler.scheduleRetry(delayMs) }
    function onLeagueEnabledChanged() { root.requestAggregateUpdate() }
    function onGamesChanged() { root.requestAggregateUpdate() }
    function onLoadingChanged() { root.requestAggregateUpdate() }
    function onStaleChanged() { root.requestAggregateUpdate() }
    function onErrorCodeChanged() { root.requestAggregateUpdate() }
    function onPartialErrorCountChanged() { root.requestAggregateUpdate() }
    function onLastSuccessAtChanged() { root.requestAggregateUpdate() }
    function onLastAttemptAtChanged() { root.requestAggregateUpdate() }
    function onErrorSummaryChanged() { root.requestAggregateUpdate() }
    function onNextGameChanged() { root.requestAggregateUpdate() }
    function onNextGameDateKeyChanged() { root.requestAggregateUpdate() }
    function onNextGameStatusChanged() { root.requestAggregateUpdate() }
  }

  Connections {
    target: mlbFetch
    function onRetryRequested(delayMs) { pollScheduler.scheduleRetry(delayMs) }
    function onLeagueEnabledChanged() { root.requestAggregateUpdate() }
    function onGamesChanged() { root.requestAggregateUpdate() }
    function onLoadingChanged() { root.requestAggregateUpdate() }
    function onStaleChanged() { root.requestAggregateUpdate() }
    function onErrorCodeChanged() { root.requestAggregateUpdate() }
    function onPartialErrorCountChanged() { root.requestAggregateUpdate() }
    function onLastSuccessAtChanged() { root.requestAggregateUpdate() }
    function onLastAttemptAtChanged() { root.requestAggregateUpdate() }
    function onErrorSummaryChanged() { root.requestAggregateUpdate() }
    function onNextGameChanged() { root.requestAggregateUpdate() }
    function onNextGameDateKeyChanged() { root.requestAggregateUpdate() }
    function onNextGameStatusChanged() { root.requestAggregateUpdate() }
  }

  Connections {
    target: nbaFetch
    function onRetryRequested(delayMs) { pollScheduler.scheduleRetry(delayMs) }
    function onLeagueEnabledChanged() { root.requestAggregateUpdate() }
    function onGamesChanged() { root.requestAggregateUpdate() }
    function onLoadingChanged() { root.requestAggregateUpdate() }
    function onStaleChanged() { root.requestAggregateUpdate() }
    function onErrorCodeChanged() { root.requestAggregateUpdate() }
    function onPartialErrorCountChanged() { root.requestAggregateUpdate() }
    function onLastSuccessAtChanged() { root.requestAggregateUpdate() }
    function onLastAttemptAtChanged() { root.requestAggregateUpdate() }
    function onErrorSummaryChanged() { root.requestAggregateUpdate() }
    function onNextGameChanged() { root.requestAggregateUpdate() }
    function onNextGameDateKeyChanged() { root.requestAggregateUpdate() }
    function onNextGameStatusChanged() { root.requestAggregateUpdate() }
  }

  Connections {
    target: ncaafFetch
    function onRetryRequested(delayMs) { pollScheduler.scheduleRetry(delayMs) }
    function onLeagueEnabledChanged() { root.requestAggregateUpdate() }
    function onGamesChanged() { root.requestAggregateUpdate() }
    function onLoadingChanged() { root.requestAggregateUpdate() }
    function onStaleChanged() { root.requestAggregateUpdate() }
    function onErrorCodeChanged() { root.requestAggregateUpdate() }
    function onPartialErrorCountChanged() { root.requestAggregateUpdate() }
    function onLastSuccessAtChanged() { root.requestAggregateUpdate() }
    function onLastAttemptAtChanged() { root.requestAggregateUpdate() }
    function onErrorSummaryChanged() { root.requestAggregateUpdate() }
    function onNextGameChanged() { root.requestAggregateUpdate() }
    function onNextGameDateKeyChanged() { root.requestAggregateUpdate() }
    function onNextGameStatusChanged() { root.requestAggregateUpdate() }
  }

  Connections {
    target: eplFetch
    function onRetryRequested(delayMs) { pollScheduler.scheduleRetry(delayMs) }
    function onLeagueEnabledChanged() { root.requestAggregateUpdate() }
    function onGamesChanged() { root.requestAggregateUpdate() }
    function onLoadingChanged() { root.requestAggregateUpdate() }
    function onStaleChanged() { root.requestAggregateUpdate() }
    function onErrorCodeChanged() { root.requestAggregateUpdate() }
    function onPartialErrorCountChanged() { root.requestAggregateUpdate() }
    function onLastSuccessAtChanged() { root.requestAggregateUpdate() }
    function onLastAttemptAtChanged() { root.requestAggregateUpdate() }
    function onErrorSummaryChanged() { root.requestAggregateUpdate() }
    function onNextGameChanged() { root.requestAggregateUpdate() }
    function onNextGameDateKeyChanged() { root.requestAggregateUpdate() }
    function onNextGameStatusChanged() { root.requestAggregateUpdate() }
  }

  Connections {
    target: mlsFetch
    function onRetryRequested(delayMs) { pollScheduler.scheduleRetry(delayMs) }
    function onLeagueEnabledChanged() { root.requestAggregateUpdate() }
    function onGamesChanged() { root.requestAggregateUpdate() }
    function onLoadingChanged() { root.requestAggregateUpdate() }
    function onStaleChanged() { root.requestAggregateUpdate() }
    function onErrorCodeChanged() { root.requestAggregateUpdate() }
    function onPartialErrorCountChanged() { root.requestAggregateUpdate() }
    function onLastSuccessAtChanged() { root.requestAggregateUpdate() }
    function onLastAttemptAtChanged() { root.requestAggregateUpdate() }
    function onErrorSummaryChanged() { root.requestAggregateUpdate() }
    function onNextGameChanged() { root.requestAggregateUpdate() }
    function onNextGameDateKeyChanged() { root.requestAggregateUpdate() }
    function onNextGameStatusChanged() { root.requestAggregateUpdate() }
  }

  Connections {
    target: ncaabFetch
    function onRetryRequested(delayMs) { pollScheduler.scheduleRetry(delayMs) }
    function onLeagueEnabledChanged() { root.requestAggregateUpdate() }
    function onGamesChanged() { root.requestAggregateUpdate() }
    function onLoadingChanged() { root.requestAggregateUpdate() }
    function onStaleChanged() { root.requestAggregateUpdate() }
    function onErrorCodeChanged() { root.requestAggregateUpdate() }
    function onPartialErrorCountChanged() { root.requestAggregateUpdate() }
    function onLastSuccessAtChanged() { root.requestAggregateUpdate() }
    function onLastAttemptAtChanged() { root.requestAggregateUpdate() }
    function onErrorSummaryChanged() { root.requestAggregateUpdate() }
    function onNextGameChanged() { root.requestAggregateUpdate() }
    function onNextGameDateKeyChanged() { root.requestAggregateUpdate() }
    function onNextGameStatusChanged() { root.requestAggregateUpdate() }
  }

  PollScheduler {
    id: pollScheduler
    games: root.games
    favoriteTeamIds: root.favoriteTeamIds
    enabledLeagues: root.enabledLeagues
    selectedDateKey: root.selectedDateKey
    panelOpen: root.panelOpen
    allLeaguesRetryAtMs: root.allLeaguesRetryAtMs
  }

  CalendarFetch {
    transportState: root.transportState
    id: calendarFetch
    upcomingEnabled: root.settingsReady && root.panelOpen
    favoriteTeamIds: root.favoriteTeamIds
    upcomingCatalogTeams: root.upcomingCatalogTeams
    followedLeagueIds: root.followedLeagueIds
    upstreamBusyLeagues: root.upcomingBusyLeagues
    calendarEnabled: root.calendarFeatureEnabled && root.enabledLeagues.length > 0
    calendarFeatureEnabled: root.calendarFeatureEnabled
    enabledLeagues: root.enabledLeagues
    calendarCacheReady: calendarDiskCache.ready
    diskCache: calendarDiskCache
    agendaDiskCache: favoriteAgendaDiskCache
  }

  CalendarDiskCache { id: calendarDiskCache }
  FavoriteAgendaDiskCache { id: favoriteAgendaDiskCache }

  LeagueFetch {
    transportState: root.transportState
    id: nhlFetch
    leagueId: "nhl"
    externalRequestBusy: calendarFetch.upcomingLockedLeagues.indexOf("nhl") !== -1
    displayName: "NHL"
    dateKey: root.selectedDateKey
    dateRestoreDelayMs: root.dateRestoreDelayMs
    leagueEnabled: root.isLeagueEnabled("nhl")
    favoriteTeamIds: root.favoriteTeamIds
    panelOpen: root.panelOpen
    jitterUnit: pollScheduler.jitterUnit
    lookaheadEnabled: root.panelOpen && root.lookaheadLeagueId === "nhl"
  }

  LeagueFetch {
    transportState: root.transportState
    id: nflFetch
    leagueId: "nfl"
    externalRequestBusy: calendarFetch.upcomingLockedLeagues.indexOf("nfl") !== -1
    displayName: "NFL"
    dateKey: root.selectedDateKey
    dateRestoreDelayMs: root.dateRestoreDelayMs
    leagueEnabled: root.isLeagueEnabled("nfl")
    favoriteTeamIds: root.favoriteTeamIds
    panelOpen: root.panelOpen
    jitterUnit: pollScheduler.jitterUnit
    lookaheadEnabled: root.panelOpen && root.lookaheadLeagueId === "nfl"
  }

  LeagueFetch {
    transportState: root.transportState
    id: mlbFetch
    leagueId: "mlb"
    externalRequestBusy: calendarFetch.upcomingLockedLeagues.indexOf("mlb") !== -1
    displayName: "MLB"
    dateKey: root.selectedDateKey
    dateRestoreDelayMs: root.dateRestoreDelayMs
    leagueEnabled: root.isLeagueEnabled("mlb")
    favoriteTeamIds: root.favoriteTeamIds
    panelOpen: root.panelOpen
    jitterUnit: pollScheduler.jitterUnit
    lookaheadEnabled: root.panelOpen && root.lookaheadLeagueId === "mlb"
  }

  LeagueFetch {
    transportState: root.transportState
    id: nbaFetch
    leagueId: "nba"
    externalRequestBusy: calendarFetch.upcomingLockedLeagues.indexOf("nba") !== -1
    displayName: "NBA"
    dateKey: root.selectedDateKey
    dateRestoreDelayMs: root.dateRestoreDelayMs
    leagueEnabled: root.isLeagueEnabled("nba")
    favoriteTeamIds: root.favoriteTeamIds
    panelOpen: root.panelOpen
    jitterUnit: pollScheduler.jitterUnit
    lookaheadEnabled: root.panelOpen && root.lookaheadLeagueId === "nba"
  }

  LeagueFetch {
    transportState: root.transportState
    id: ncaafFetch
    leagueId: "college-football"
    externalRequestBusy: calendarFetch.upcomingLockedLeagues.indexOf("college-football") !== -1
    displayName: "NCAA Football"
    dateKey: root.selectedDateKey
    dateRestoreDelayMs: root.dateRestoreDelayMs
    leagueEnabled: root.isLeagueEnabled("college-football")
    favoriteTeamIds: root.favoriteTeamIds
    panelOpen: root.panelOpen
    jitterUnit: pollScheduler.jitterUnit
    lookaheadEnabled: root.panelOpen && root.lookaheadLeagueId === "college-football"
  }

  LeagueFetch {
    transportState: root.transportState
    id: eplFetch
    leagueId: "eng.1"
    externalRequestBusy: calendarFetch.upcomingLockedLeagues.indexOf("eng.1") !== -1
    displayName: "Premier League"
    dateKey: root.selectedDateKey
    dateRestoreDelayMs: root.dateRestoreDelayMs
    leagueEnabled: root.isLeagueEnabled("eng.1")
    favoriteTeamIds: root.favoriteTeamIds
    panelOpen: root.panelOpen
    jitterUnit: pollScheduler.jitterUnit
    lookaheadEnabled: root.panelOpen && root.lookaheadLeagueId === "eng.1"
  }

  LeagueFetch {
    transportState: root.transportState
    id: mlsFetch
    leagueId: "usa.1"
    externalRequestBusy: calendarFetch.upcomingLockedLeagues.indexOf("usa.1") !== -1
    displayName: "MLS"
    dateKey: root.selectedDateKey
    dateRestoreDelayMs: root.dateRestoreDelayMs
    leagueEnabled: root.isLeagueEnabled("usa.1")
    favoriteTeamIds: root.favoriteTeamIds
    panelOpen: root.panelOpen
    jitterUnit: pollScheduler.jitterUnit
    lookaheadEnabled: root.panelOpen && root.lookaheadLeagueId === "usa.1"
  }

  LeagueFetch {
    transportState: root.transportState
    id: ncaabFetch
    leagueId: "mens-college-basketball"
    externalRequestBusy: calendarFetch.upcomingLockedLeagues.indexOf("mens-college-basketball") !== -1
    displayName: "NCAA Men's Basketball"
    dateKey: root.selectedDateKey
    dateRestoreDelayMs: root.dateRestoreDelayMs
    leagueEnabled: root.isLeagueEnabled("mens-college-basketball")
    favoriteTeamIds: root.favoriteTeamIds
    panelOpen: root.panelOpen
    jitterUnit: pollScheduler.jitterUnit
    lookaheadEnabled: root.panelOpen && root.lookaheadLeagueId === "mens-college-basketball"
  }
}
