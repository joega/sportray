import QtQuick
import QtQuick.Window
import QtQuick.Controls as QQC
import qs.Commons as Commons
import qs.Ui
import "../model/CalendarModel.js" as CalendarModel
import "../model/AgendaPresentation.js" as AgendaPresentation
import "../providers/LeagueCatalog.js" as LeagueCatalog
import "../model/DateModel.js" as DateModel
import "../model/GameTime.js" as GameTime
import "../model/UiTypography.js" as Typography
import "../model/UiContrast.js" as UiContrast
import "../model/LifecyclePolicy.js" as LifecyclePolicy
import "../model/NoticePresentation.js" as NoticePresentation

// Calendar and team agenda presentation of normalized schedule entries. The shared schedule
// owner supplies coverage and data; this view emits navigation intent only.
FocusScope {
  id: root
  property bool showBettingOdds: true
  property var resultsHiddenFor: null

  property var teamOptions: []
  property var scheduleTeams: []
  property var favoriteTeamIds: []
  property var teamLogos: ({})
  property string teamId: ""
  property string gameTimeFormat: ""
  property string viewId: "upcoming"
  property bool globalMode: root.teamId === ""
  property bool globalSelectionEmpty: false
  property string selectedDateKey: ""
  property string todayDateKey: ""
  property double currentTime: Date.now()
  property string monthKey: ""
  property var scheduleState: ({})
  property var imageStore: null
  property string focusedDateKey: ""
  property var pendingContext: null
  property string lastFocusKind: "dates"
  property string lastAgendaGameId: ""
  readonly property var callbackOwner: LifecyclePolicy.createOwnerState()
  readonly property string displayedMonthKey: CalendarModel.monthKey(root.monthKey
    || root.selectedDateKey || root.todayDateKey)
  readonly property var dateKeys: CalendarModel.monthDateKeys(root.displayedMonthKey)
  readonly property bool stateMatchesTeam: root.scheduleState !== null && root.scheduleState !== undefined
    && root.scheduleState.teamId === root.teamId
  readonly property bool loading: root.stateMatchesTeam && root.scheduleState.loading === true
  readonly property bool entriesOverflow: root.stateMatchesTeam && Array.isArray(root.scheduleState.entries)
    && root.scheduleState.entries.length > (root.globalMode ? 2048 : 256)
  readonly property string anchorDateKey: root.selectedDateKey || root.todayDateKey
  readonly property bool completeFromAnchor: root.stateMatchesTeam && root.scheduleState.hasData === true
    && root.scheduleState.loading !== true && root.scheduleState.stale !== true
    && root.scheduleState.partial !== true && DateModel.isDateKey(root.scheduleState.coverageStart || "")
    && root.scheduleState.coverageStart <= root.anchorDateKey
    && DateModel.isDateKey(root.scheduleState.coverageEnd || "")
    && (!root.nextEntry || root.nextEntry.dateKey <= root.scheduleState.coverageEnd)
  readonly property bool chooserOpen: teamPicker.popupOpen
  readonly property bool inputActive: teamScope.activeFocus || root.chooserOpen
  readonly property var entries: root.sortedEntries()
  readonly property var upcomingEntries: root.entries.filter(function(entry) {
    var status = entry.game.status
    return entry.dateKey >= root.anchorDateKey
      && (status === "scheduled" || status === "live" || status === "intermission")
  })
  readonly property var nextEntry: root.upcomingEntries.length ? root.upcomingEntries[0] : null
  readonly property var laterEntries: root.upcomingEntries.slice(1)
  readonly property bool globalDayLoaded: root.globalMode && root.stateMatchesTeam
    && root.scheduleState.dateKey === (root.selectedDateKey || root.todayDateKey)
    && root.scheduleState.hasData === true
  readonly property var daySummaries: root.globalMode && root.stateMatchesTeam
    && Array.isArray(root.scheduleState.daySummaries) ? root.scheduleState.daySummaries.slice(0, 8) : []
  readonly property var selectedDayEntries: root.entriesOn(root.selectedDateKey || root.todayDateKey)
  readonly property var teamProjection: AgendaPresentation.projectTeam(root.entries, root.teamId,
    root.viewId, root.anchorDateKey, root.todayDateKey, GameTime.dayLabel)
  readonly property var agendaEntries: root.globalMode ? root.selectedDayEntries : root.teamProjection.entries
  readonly property var agendaSectionLabels: root.globalMode ? [] : root.teamProjection.labels
  readonly property string windowStartKey: root.stateMatchesTeam && DateModel.isDateKey(root.scheduleState.coverageStart || "")
    ? root.scheduleState.coverageStart : root.anchorDateKey
  readonly property real cellHeight: Math.max(Commons.Style.space(32), Commons.Style.font.body + Commons.Style.space(15))
  readonly property real cellWidth: Math.max(1, (root.width - Commons.Style.spacing.xxs * 6) / 7)
  readonly property bool requestFailed: root.stateMatchesTeam && (root.scheduleState.failed === true
    || (root.scheduleState.failed === undefined && !root.loading
      && root.scheduleState.hasData !== true && Boolean(root.scheduleState.errorSummary)))
  readonly property string statusMessage: {
    if (!root.teamOptions.length) return "Follow a league or team to see its games here."
    if (!root.stateMatchesTeam) return root.globalMode ? "Loading followed leagues…" : "Loading team schedule…"
    if (root.entriesOverflow) return "Schedule unavailable. Retry to load it again."
    if (root.scheduleState.errorSummary) return root.scheduleState.errorSummary
    if (root.loading) return root.scheduleState.hasData ? "Updating the listed games…"
      : root.globalMode ? "Loading games for this date…" : "Finding upcoming games…"
    if (root.scheduleState.stale) return "Showing the last listed games. Refresh to check for changes."
    if (root.scheduleState.partial) return "Some dates are not available yet. Listed games are still shown."
    if (root.globalMode && !root.globalDayLoaded) return "Select a day to load its games."
    if (root.scheduleState.hasData !== true)
      return root.entries.length ? "More games may be added to this schedule." : "Schedule is not available yet."
    if (!root.globalMode && !root.upcomingEntries.length) return "No upcoming games are listed in this schedule."
    return ""
  }
  readonly property var notice: NoticePresentation.noticeFor({
    kind: "schedule", contextKey: root.globalMode ? "global:" + root.selectedDateKey
      : "team:" + root.teamId + ":" + root.viewId + ":" + root.windowStartKey,
    loading: root.loading || !root.stateMatchesTeam,
    hasData: root.stateMatchesTeam && root.scheduleState.hasData === true && !root.entriesOverflow,
    stale: root.stateMatchesTeam && root.scheduleState.stale === true,
    partial: root.stateMatchesTeam && root.scheduleState.partial === true,
    failed: root.requestFailed || root.entriesOverflow,
    emptySelection: root.globalMode && root.globalSelectionEmpty,
    unloaded: root.globalMode && !root.globalDayLoaded && !root.loading,
    empty: !root.globalMode && root.stateMatchesTeam && root.scheduleState.hasData === true
      && !root.agendaEntries.length,
    summary: !root.globalMode && !root.agendaEntries.length
      ? root.viewId === "results" ? "No recent results listed" : "No upcoming games listed" : "",
    errorSummary: root.entriesOverflow ? "Schedule unavailable. Retry to load it again."
      : root.stateMatchesTeam ? root.scheduleState.errorSummary || "" : "",
    lastSuccessAt: root.stateMatchesTeam ? root.scheduleState.lastSuccessAt || "" : ""
  }, root.currentTime)

  signal helpRequested()
  signal headerFocusRequested()
  signal teamSelected(string teamId)
  signal viewSelected(string viewId)
  signal monthRequested(string monthKey)
  signal daySelected(string dateKey)
  signal windowRequested(string startDateKey)
  signal dateSelected(string dateKey)
  signal detailsRequested(var entry, bool stale)
  signal closeRequested()
  signal retryRequested()

  PresentationTokens { id: visual }

  implicitWidth: Commons.Style.space(368)
  implicitHeight: contentColumn.implicitHeight + teamChrome.implicitHeight + Commons.Style.spacing.md
  clip: true

  function sortedEntries() {
    if (!root.stateMatchesTeam || !Array.isArray(root.scheduleState.entries)) return []
    // The data boundary rejects overflow rather than presenting it as complete.
    if (root.scheduleState.entries.length > (root.globalMode ? 2048 : 256)) return []
    if (root.globalMode && !root.globalDayLoaded) return []
    var seen = Object.create(null)
    return root.scheduleState.entries.filter(function(entry) {
      if (!entry || !entry.game || entry.game.isValid !== true
          || !DateModel.isDateKey(entry.dateKey) || !entry.game.id) return false
      var game = entry.game
      if (!root.globalMode && (!game.awayTeam || game.awayTeam.id !== root.teamId)
          && (!game.homeTeam || game.homeTeam.id !== root.teamId)) return false
      if (seen[game.id]) return false
      seen[game.id] = true
      return game.status !== "canceled" && game.status !== "malformed" && game.status !== "unknown"
    }).slice().sort(function(left, right) {
      if (left.dateKey !== right.dateKey) return left.dateKey < right.dateKey ? -1 : 1
      var leftTime = left.timeKnown === false ? Infinity : Date.parse(left.game.startTime)
      var rightTime = right.timeKnown === false ? Infinity : Date.parse(right.game.startTime)
      if (!isFinite(leftTime)) leftTime = Infinity
      if (!isFinite(rightTime)) rightTime = Infinity
      if (leftTime !== rightTime) return leftTime < rightTime ? -1 : 1
      return left.game.id < right.game.id ? -1 : left.game.id > right.game.id ? 1 : 0
    })
  }

  function entriesOn(dateKey) {
    return root.entries.filter(function(entry) { return entry.dateKey === dateKey })
  }

  function entryTime(entry) {
    if (!entry || entry.timeKnown === false) return "Time TBD"
    return GameTime.format(entry.game.startTime, root.gameTimeFormat) || "Time TBD"
  }

  function relativeLabel(dateKey) {
    var distance = DateModel.calendarDistance(dateKey, root.todayDateKey)
    if (distance === 0) return "Today"
    if (distance === 1) return "Tomorrow"
    return distance !== null && distance > 1 ? "In " + distance + " days" : ""
  }

  function teamLabel(team) {
    return team ? team.shortName || team.name || team.abbreviation || "Team unavailable" : "Team unavailable"
  }

  function selectedTeam(entry) {
    if (!entry) return null
    return entry.game.awayTeam && entry.game.awayTeam.id === root.teamId
      ? entry.game.awayTeam : entry.game.homeTeam
  }

  function opponent(entry) {
    if (!entry) return ""
    return entry.game.awayTeam && entry.game.awayTeam.id === root.teamId
      ? "at " + root.teamLabel(entry.game.homeTeam) : "vs " + root.teamLabel(entry.game.awayTeam)
  }

  function matchup(entry) {
    if (!entry) return ""
    return root.globalMode ? root.teamLabel(entry.game.awayTeam) + " at " + root.teamLabel(entry.game.homeTeam)
      : root.opponent(entry)
  }

  function agendaDetail(entry) {
    if (!entry) return ""
    var prefix = root.globalMode ? String(entry.game.league || "").toUpperCase() + " · "
      : DateModel.shortDateLabel(entry.dateKey) + " · "
    var status = entry.game.status
    return prefix + (status === "final" ? "Final" : status === "postponed" ? "Postponed"
      : status === "live" && !root.loading && root.scheduleState.stale !== true ? "Live" : root.entryTime(entry))
  }

  function agendaTime(entry) {
    if (!entry || !entry.game) return "Time TBD"
    var status = entry.game.status
    if (status === "final") return "Final"
    if (status === "postponed") return "Postponed"
    if ((status === "live" || status === "intermission") && !root.loading && root.scheduleState.stale !== true)
      return status === "live" ? "Live" : "Intermission"
    return root.entryTime(entry)
  }

  function agendaLeague(entry) {
    var league = entry && entry.game ? LeagueCatalog.getLeague(entry.game.league) : null
    return league ? league.displayName : "League unavailable"
  }

  function changeWindow(delta) {
    var next = DateModel.addDays(root.windowStartKey, delta * 35)
    if (next && !(root.viewId === "results" && next > DateModel.addDays(root.todayDateKey, -34)))
      root.windowRequested(next)
  }

  function selectDay(dateKey) {
    if (!DateModel.isDateKey(dateKey)) return
    root.focusedDateKey = dateKey
    root.daySelected(dateKey)
  }

  function logoSource(entry) {
    var team = root.selectedTeam(entry)
    return team && team.logoUrl && root.imageStore ? root.imageStore.sourceFor(team.logoUrl) : ""
  }

  function daySummary(dateKey) {
    for (var index = 0; index < root.daySummaries.length; index++) {
      var summary = root.daySummaries[index]
      if (summary && summary.dateKey === dateKey) return summary
    }
    return null
  }

  function listedCount(dateKey) {
    var count = root.entriesOn(dateKey).length
    var summary = root.daySummary(dateKey)
    return Math.max(count, summary && Number(summary.count) > 0 ? Number(summary.count) : 0)
  }

  function cellName(dateKey) {
    var count = root.listedCount(dateKey)
    var summary = root.daySummary(dateKey)
    var currentDay = root.globalDayLoaded && dateKey === (root.selectedDateKey || root.todayDateKey)
    var loaded = currentDay || (summary && summary.loaded === true)
    var complete = (summary && summary.complete === true) || (currentDay
      && root.scheduleState.coverageComplete === true && root.scheduleState.stale !== true)
    var result = DateModel.shortDateLabel(dateKey)
    if (count) result += ", " + count + (count === 1 ? " listed game" : " listed games")
    else if (root.globalMode && loaded && !complete) result += ", no listed games; coverage incomplete"
    else if (root.globalMode && !complete) result += ", not loaded"
    else result += ", no listed game"
    if (dateKey === root.todayDateKey) result += ", today"
    if (dateKey === root.selectedDateKey) result += ", selected date"
    return result
  }

  function defer(callback) {
    var owner = root.callbackOwner
    var generation = LifecyclePolicy.captureGeneration(owner)
    Qt.callLater(function() {
      if (owner && owner.alive === true && owner.generation === generation && root.visible) callback()
    })
  }

  function currentFocusContext() {
    var focusKind = scheduleTeamTabs.inputActive ? "teams" : upcomingViewButton.activeFocus || resultsViewButton.activeFocus ? "view" : root.inputActive ? "selector"
      : calendarKeys.activeFocus ? "dates" : ""
    var gameId = root.lastAgendaGameId
    for (var i = 0; i < root.agendaEntries.length; i++) {
      var row = agendaRepeater.itemAt(i)
      if (row && (row.activeFocus || row.detailsFocused)) {
        focusKind = row.detailsFocused ? "agenda-details" : "agenda"
        gameId = row.gameId
        break
      }
    }
    if (scheduleNotice.activeFocus) focusKind = "notice"
    return focusKind ? {focusKind: focusKind, gameId: gameId} : null
  }

  function captureContext() {
    var focus = root.currentFocusContext() || {focusKind: root.lastFocusKind, gameId: root.lastAgendaGameId}
    var row = focus.focusKind === "agenda-details" ? root.agendaRow(focus.gameId) : null
    return {teamId: root.teamId, viewId: root.viewId, selectedDateKey: root.selectedDateKey,
      scrollY: viewport.contentY, focusedDateKey: root.focusedDateKey,
      focusKind: focus.focusKind, gameId: focus.gameId,
      rowY: row ? row.mapToItem(viewport, 0, 0).y : null, noticeExpanded: scheduleNotice.expanded,
      noticeAction: scheduleNotice.activeAction}
  }

  function agendaRow(gameId) {
    var index = root.agendaEntries.findIndex(function(entry) { return entry.game.id === gameId })
    return index < 0 ? null : agendaRepeater.itemAt(index)
  }

  function restoreContext(context) {
    if (!context) return
    root.pendingContext = context
    root.restorePendingContext()
  }

  function restorePendingContext() {
    var context = root.pendingContext
    if (!context || !root.visible || !root.stateMatchesTeam || root.loading) return
    if (context.teamId !== root.teamId || context.selectedDateKey !== root.selectedDateKey
        || (!root.globalMode && AgendaPresentation.normalizeView(context.viewId) !== root.viewId)) {
      root.pendingContext = null
      return
    }
    if (root.globalMode && root.scheduleState.dateKey !== root.selectedDateKey
        && root.scheduleState.failed !== true) return
    if (!root.globalMode && root.scheduleState.coverageStart !== root.selectedDateKey
        && root.scheduleState.failed !== true) return
    root.focusedDateKey = DateModel.isDateKey(context.focusedDateKey) ? context.focusedDateKey : root.selectedDateKey
    root.lastAgendaGameId = context.gameId || ""
    scheduleNotice.expanded = context.noticeExpanded === true
    scheduleNotice.activeAction = context.noticeAction || ""
    root.defer(function() {
      if (root.pendingContext !== context || !root.stateMatchesTeam || root.loading) return
      // Parent hiding temporarily removes positioner children. Rebuild their
      // geometry before clamping a saved viewport to the content extent.
      scheduleViewSegments.forceLayout()
      teamRangeControls.forceLayout()
      contentColumn.forceLayout()
      var target = root.globalMode ? calendarKeys : root.viewId === "results" ? resultsViewButton : upcomingViewButton
      if (context.focusKind === "teams" && !root.globalMode) target = null
      else if (context.focusKind === "selector") target = teamPicker
      else if (context.focusKind === "notice" && root.notice.visible) target = scheduleNotice
      var details = context.focusKind === "agenda-details"
      var row = (details || context.focusKind === "agenda") ? root.agendaRow(context.gameId) : null
      if (row) target = row
      if (context.focusKind === "teams" && !root.globalMode) scheduleTeamTabs.focusSelected()
      else if (details && row) row.focusDetails()
      else if (target) target.forceActiveFocus()
      var scrollY = Number(context.scrollY) || 0
      if (details && row && typeof context.rowY === "number" && isFinite(context.rowY))
        scrollY = viewport.contentY + row.mapToItem(viewport, 0, 0).y - context.rowY
      viewport.contentY = Math.max(0, Math.min(scrollY,
        Math.max(0, viewport.contentHeight - viewport.height)))
      root.pendingContext = null
    })
  }

  function focusCalendar() {
    if (root.pendingContext) { root.restorePendingContext(); return }
    if (teamPicker.popupOpen) return
    if (!DateModel.isDateKey(root.focusedDateKey) || root.dateKeys.indexOf(root.focusedDateKey) === -1)
      root.focusedDateKey = root.dateKeys.indexOf(root.selectedDateKey) !== -1 ? root.selectedDateKey
        : root.dateKeys.indexOf(root.todayDateKey) !== -1 ? root.todayDateKey : root.displayedMonthKey
    if (root.globalMode) { calendarKeys.forceActiveFocus(); root.ensureVisible(dateGrid) }
    else {
      if (root.viewId === "results") resultsViewButton.forceActiveFocus()
      else upcomingViewButton.forceActiveFocus()
      viewport.contentY = 0
    }
  }

  function focusTeamTabs() {
    if (!root.globalMode) scheduleTeamTabs.focusSelected()
  }

  function focusAgenda() {
    var target = null
    for (var i = 0; i < root.agendaEntries.length; i++) {
      if (!target || root.agendaEntries[i].game.id === root.lastAgendaGameId) target = agendaRepeater.itemAt(i)
      if (root.agendaEntries[i].game.id === root.lastAgendaGameId) break
    }
    if (target) { target.forceActiveFocus(); root.ensureVisible(target) }
  }

  function changeMonth(delta) {
    var next = CalendarModel.addMonths(root.displayedMonthKey, delta)
    if (!next) return
    root.focusedDateKey = next
    root.monthRequested(next)
    root.defer(root.focusCalendar)
  }

  function moveDate(delta) {
    var current = DateModel.isDateKey(root.focusedDateKey) ? root.focusedDateKey
      : root.selectedDateKey || root.todayDateKey || root.displayedMonthKey
    var next = DateModel.addDays(current, delta)
    if (!next) return
    root.focusedDateKey = next
    if (CalendarModel.monthKey(next) !== root.displayedMonthKey)
      root.monthRequested(CalendarModel.monthKey(next))
    root.defer(root.focusCalendar)
  }

  function ensureVisible(item) {
    if (!item) return
    var inside = false
    for (var parent = item; parent; parent = parent.parent) {
      if (parent === viewport.contentItem) { inside = true; break }
      if (parent === root) break
    }
    if (!inside) return
    var top = item.mapToItem(viewport, 0, 0).y
    var bottom = top + item.height
    if (top < 0) viewport.contentY = Math.max(0, viewport.contentY + top)
    else if (item.height <= viewport.height && bottom > viewport.height)
      viewport.contentY = Math.max(0, Math.min(viewport.contentHeight - viewport.height,
        viewport.contentY + bottom - viewport.height))
  }

  function ownsItem(item) {
    for (var depth = 0; item && depth < 64; depth++, item = item.parent)
      if (item === root) return true
    return false
  }

  onSelectedDateKeyChanged: root.focusedDateKey = root.selectedDateKey
  onMonthKeyChanged: root.defer(root.focusCalendar)
  onViewIdChanged: {
    root.lastFocusKind = "view"
    root.lastAgendaGameId = ""
    root.pendingContext = null
  }
  onTeamIdChanged: {
    root.lastFocusKind = "dates"
    root.lastAgendaGameId = ""
    root.focusedDateKey = root.selectedDateKey || root.todayDateKey
    // Native Dropdown updates its own value when selected. Keep subsequent
    // caller-owned selection changes visible after that binding is replaced.
    if (teamPicker && teamPicker.value !== root.teamId) teamPicker.value = root.teamId
  }
  onScheduleStateChanged: if (root.pendingContext) root.defer(root.restorePendingContext)
  onVisibleChanged: if (visible) root.defer(root.focusCalendar)
  Component.onCompleted: root.defer(root.focusCalendar)
  Component.onDestruction: LifecyclePolicy.invalidate(root.callbackOwner)

  Keys.priority: Keys.BeforeItem
  Keys.onPressed: function(event) {
    root.pendingContext = null
    if (teamPicker.popupOpen || scheduleTeamTabs.inputActive) return
    if (!root.globalMode && event.key === Qt.Key_B) {
      root.focusTeamTabs()
      event.accepted = true
      return
    }
    if (event.key === Qt.Key_Escape) {
      root.closeRequested()
      event.accepted = true
      return
    }
    if (root.inputActive || scheduleNotice.activeFocus) return
    if (!root.globalMode) {
      if (event.key === Qt.Key_PageUp) root.changeWindow(-1)
      else if (event.key === Qt.Key_PageDown) root.changeWindow(1)
      else return
      event.accepted = true
      return
    }
    if (event.key === Qt.Key_PageUp) root.changeMonth(-1)
    else if (event.key === Qt.Key_PageDown) root.changeMonth(1)
    else if (event.key === Qt.Key_Left) root.moveDate(-1)
    else if (event.key === Qt.Key_Right) root.moveDate(1)
    else if (event.key === Qt.Key_Up) root.moveDate(-7)
    else if (event.key === Qt.Key_Down) root.moveDate(7)
    else if ((event.key === Qt.Key_Return || event.key === Qt.Key_Enter || event.key === Qt.Key_Space)
        && calendarKeys.activeFocus && DateModel.isDateKey(root.focusedDateKey))
      root.selectDay(root.focusedDateKey)
    else return
    event.accepted = true
  }

  Connections {
    target: root.Window.window
    function onActiveFocusItemChanged() {
      var window = root.Window.window
      if (window && root.ownsItem(window.activeFocusItem)) {
        var focus = root.currentFocusContext()
        if (focus) { root.lastFocusKind = focus.focusKind; root.lastAgendaGameId = focus.gameId }
        root.ensureVisible(window.activeFocusItem)
      }
    }
  }

  Item {
    id: calendarKeys
    focus: true
    activeFocusOnTab: true
  }

  TapHandler { onPressedChanged: if (pressed) root.pendingContext = null }

  Item {
    id: teamChrome
    width: parent.width
    implicitHeight: (root.globalMode ? teamScope.height : scheduleTeamTabs.height) + (root.globalMode ? 0
      : scheduleViewTabs.height + teamRangeControls.height + Commons.Style.spacing.md * 2)
    height: implicitHeight

    FocusScope {
      id: teamScope
      y: 0
      width: parent.width
      visible: root.globalMode
      height: visible ? teamPicker.implicitHeight : 0
      Dropdown {
        id: teamPicker
        anchors.fill: parent
        label: "Schedule"
        showLabel: false
        value: root.teamId
        options: root.teamOptions
        fontFamily: Typography.family
        onChanged: function(value) { root.teamSelected(value) }
        onPopupOpenChanged: if (!popupOpen) root.defer(root.focusCalendar)
        Accessible.name: "Choose all followed leagues or a team schedule"
        Accessible.role: Accessible.ComboBox
        Accessible.onPressAction: teamPicker.open()
      }
    }

    TeamTabs {
      id: scheduleTeamTabs
      objectName: "scheduleTeamTabs"
      y: 0
      width: parent.width
      height: visible ? implicitHeight : 0
      visible: !root.globalMode
      allTeamsLabel: "Calendar"
      nativeTabNavigation: true
      teams: root.scheduleTeams
      teamLogos: root.teamLogos
      imageStore: root.imageStore
      selectedTeamId: root.teamId
      Accessible.name: "Team schedules"
      onTeamSelected: function(teamId) { root.teamSelected(teamId) }
      onExitRequested: {
        if (root.viewId === "results") resultsViewButton.forceActiveFocus()
        else upcomingViewButton.forceActiveFocus()
      }
      onHelpRequested: root.helpRequested()
      onControlNavigationRequested: function(direction) {
        if (direction > 0) upcomingViewButton.forceActiveFocus()
        else root.headerFocusRequested()
      }
    }

    Item {
      id: scheduleViewTabs
      objectName: "scheduleViewSwitch"
      readonly property real inset: Commons.Style.space(2)
      readonly property real segmentGap: Commons.Style.space(2)
      y: scheduleTeamTabs.height + Commons.Style.spacing.md
      // Measure both labels at their selected weight so changing modes does
      // not shift the group or its neighboring controls.
      implicitWidth: (Math.ceil(Math.max(upcomingViewMetrics.advanceWidth, resultsViewMetrics.advanceWidth)) + 1) * 2
        + upcomingViewButton.textHorizontalPadding * 4 + inset * 2 + segmentGap
      width: Math.min(parent.width, implicitWidth)
      visible: !root.globalMode
      height: visible ? Commons.Style.space(36) : 0
      Accessible.role: Accessible.PageTabList
      Accessible.name: "Team schedule view"
      TextMetrics {
        id: upcomingViewMetrics
        text: upcomingViewButton.text
        font.family: upcomingViewButton.fontFamily
        font.pixelSize: upcomingViewButton.textFontSize
        font.bold: true
      }
      TextMetrics {
        id: resultsViewMetrics
        text: resultsViewButton.text
        font.family: resultsViewButton.fontFamily
        font.pixelSize: resultsViewButton.textFontSize
        font.bold: true
      }
      Rectangle {
        objectName: "scheduleViewTrack"
        anchors.fill: parent
        color: visual.surface
        radius: Commons.Style.cornerRadius
        border.width: 1
        border.color: visual.line
      }
      Row {
        id: scheduleViewSegments
        anchors.fill: parent
        anchors.margins: scheduleViewTabs.inset
        spacing: scheduleViewTabs.segmentGap
        SemanticActionButton {
          id: upcomingViewButton
          width: (parent.width - parent.spacing) / 2
          height: parent.height
          text: "Upcoming"
          textFontSize: Commons.Style.font.bodySmall
          textBold: root.viewId === "upcoming"
          selected: root.viewId === "upcoming"
          focusable: true
          Accessible.name: "Upcoming games"
          Accessible.role: Accessible.PageTab
          Accessible.selected: root.viewId === "upcoming"
          onClicked: root.viewSelected("upcoming")
          Keys.onRightPressed: root.viewSelected("results")
          Keys.onDownPressed: root.focusAgenda()
          KeyNavigation.tab: resultsViewButton
          Keys.onBacktabPressed: root.focusTeamTabs()
        }
        SemanticActionButton {
          id: resultsViewButton
          width: (parent.width - parent.spacing) / 2
          height: parent.height
          text: "Recent results"
          textFontSize: Commons.Style.font.bodySmall
          textBold: root.viewId === "results"
          selected: root.viewId === "results"
          focusable: true
          Accessible.name: "Recent results"
          Accessible.role: Accessible.PageTab
          Accessible.selected: root.viewId === "results"
          onClicked: root.viewSelected("results")
          Keys.onLeftPressed: root.viewSelected("upcoming")
          Keys.onDownPressed: root.focusAgenda()
          KeyNavigation.tab: previousWindow
        }
      }
    }

    Row {
      id: teamRangeControls
      y: scheduleTeamTabs.height + scheduleViewTabs.height + Commons.Style.spacing.md * 2
      width: parent.width
      visible: !root.globalMode
      spacing: Commons.Style.spacing.sm
      SemanticActionButton {
        id: previousWindow
        iconName: "chevronLeft"
        size: Commons.Style.space(28)
        tooltipText: "Previous 35 days"
        focusable: true
        onClicked: root.changeWindow(-1)
      }
      Text {
        width: Math.max(0, parent.width - previousWindow.width - nextWindow.width - parent.spacing * 2)
        height: Math.max(previousWindow.height, implicitHeight)
        text: GameTime.dayLabel(root.windowStartKey) + " – "
          + GameTime.dayLabel(DateModel.addDays(root.windowStartKey, 34), false, true)
        textFormat: Text.PlainText
        color: visual.muted
        font.family: Typography.family
        font.pixelSize: Commons.Style.font.caption
        wrapMode: Text.WordWrap
        verticalAlignment: Text.AlignVCenter
        horizontalAlignment: Text.AlignHCenter
      }
      SemanticActionButton {
        id: nextWindow
        iconName: "chevronRight"
        size: Commons.Style.space(28)
        tooltipText: "Next 35 days"
        enabled: root.viewId !== "results" || root.windowStartKey < DateModel.addDays(root.todayDateKey, -34)
        focusable: true
        onClicked: root.changeWindow(1)
      }
    }

  }

  Flickable {
    id: viewport
    anchors.left: parent.left
    anchors.right: parent.right
    anchors.bottom: parent.bottom
    anchors.top: teamChrome.bottom
    anchors.topMargin: Commons.Style.spacing.md
    contentWidth: width
    contentHeight: contentColumn.implicitHeight
    clip: true
    boundsBehavior: Flickable.StopAtBounds
    interactive: contentHeight > height
    onMovementStarted: root.pendingContext = null
    QQC.ScrollBar.vertical: QQC.ScrollBar { policy: QQC.ScrollBar.AsNeeded }

    Column {
      id: contentColumn
      width: viewport.width
      spacing: Commons.Style.spacing.md

      Row {
        visible: root.globalMode
        width: parent.width
        spacing: Commons.Style.spacing.sm
        Text {
          objectName: "calendarMonthTitle"
          width: Math.max(0, parent.width - previousMonth.width - nextMonth.width - todayButton.width - parent.spacing * 3)
          height: previousMonth.height
          text: DateModel.isDateKey(root.displayedMonthKey)
            ? Qt.formatDate(DateModel.parseDateKey(root.displayedMonthKey), width < Commons.Style.space(120) ? "MMM yyyy" : "MMMM yyyy") : "Calendar"
          textFormat: Text.PlainText
          color: Commons.Color.popups.text
          font.family: Typography.family
          font.pixelSize: visual.section
          font.weight: Font.DemiBold
          verticalAlignment: Text.AlignVCenter
          elide: Text.ElideRight
        }
        SemanticActionButton {
          id: previousMonth
          iconName: "chevronLeft"
          size: Commons.Style.space(28)
          tooltipText: "Previous month"
          focusable: true
          onClicked: root.changeMonth(-1)
        }
        SemanticActionButton {
          id: todayButton
          text: "Today"
          textFontSize: Commons.Style.font.bodySmall
          tooltipText: "Return calendar to today"
          focusable: true
          onClicked: {
            root.selectDay(root.todayDateKey)
            root.defer(root.focusCalendar)
          }
        }
        SemanticActionButton {
          id: nextMonth
          iconName: "chevronRight"
          size: Commons.Style.space(28)
          tooltipText: "Next month"
          focusable: true
          onClicked: root.changeMonth(1)
        }
      }

      Row {
        visible: root.globalMode
        width: parent.width
        spacing: Commons.Style.spacing.xxs
        Repeater {
          model: ["M", "T", "W", "T", "F", "S", "S"]
          Text {
            required property string modelData
            width: root.cellWidth
            text: modelData
            textFormat: Text.PlainText
            color: visual.muted
            font.family: Typography.family
            font.pixelSize: Commons.Style.font.caption
            horizontalAlignment: Text.AlignHCenter
            Accessible.ignored: true
          }
        }
      }

      Grid {
        id: dateGrid
        visible: root.globalMode
        width: parent.width
        columns: 7
        rowSpacing: Commons.Style.spacing.xxs
        columnSpacing: Commons.Style.spacing.xxs
        Repeater {
          model: root.dateKeys
          BorderSurface {
            id: dayCell
            required property string modelData
            readonly property bool selectedDay: modelData === root.selectedDateKey
            readonly property bool today: modelData === root.todayDateKey
            readonly property bool inMonth: CalendarModel.monthKey(modelData) === root.displayedMonthKey
            readonly property bool hasCursor: calendarKeys.activeFocus && modelData === root.focusedDateKey
            width: root.cellWidth
            height: root.cellHeight
            color: selectedDay ? Commons.Style.selectedFillFor(Commons.Color.popups.text, Commons.Color.accent)
              : dayHover.hovered ? Commons.Style.hoverFillFor(Commons.Color.popups.text, Commons.Color.accent) : "transparent"
            borderSpec: hasCursor ? Commons.Border.controlSpec("focus", Commons.Color.popups.text, Commons.Color.accent)
              : today ? Commons.Border.controlSpec("normal", Commons.Color.popups.text, Commons.Color.accent) : Commons.Border.none()
            radius: visual.radius
            Text {
              anchors.horizontalCenter: parent.horizontalCenter
              y: Commons.Style.spacing.xxs
              text: String(Number(dayCell.modelData.slice(-2)))
              textFormat: Text.PlainText
              color: dayCell.inMonth ? Commons.Color.popups.text
                : UiContrast.foreground(Qt.alpha(Commons.Color.popups.text, 0.85), Commons.Color.popups.text,
                  UiContrast.composite(dayCell.color, Commons.Color.popups.background))
              font.family: Typography.family
              font.pixelSize: Commons.Style.font.body
              font.weight: dayCell.selectedDay || dayCell.today ? Font.DemiBold : Font.Normal
            }
            Rectangle {
              width: Commons.Style.space(4)
              height: width
              radius: width / 2
              anchors.horizontalCenter: parent.horizontalCenter
              anchors.bottom: parent.bottom
              anchors.bottomMargin: Commons.Style.spacing.xs
              color: Commons.Color.accent
              visible: root.listedCount(dayCell.modelData) > 0
            }
            HoverHandler { id: dayHover }
            MouseArea {
              anchors.fill: parent
              cursorShape: Qt.PointingHandCursor
              onClicked: root.selectDay(dayCell.modelData)
            }
            Accessible.name: root.cellName(modelData)
            Accessible.role: Accessible.Button
            Accessible.selected: selectedDay
            Accessible.onPressAction: root.selectDay(dayCell.modelData)
          }
        }
      }

      Row {
        visible: root.globalMode
        spacing: Commons.Style.spacing.sm
        Rectangle {
          width: Commons.Style.space(4)
          height: width
          radius: width / 2
          color: Commons.Color.accent
          anchors.verticalCenter: parent.verticalCenter
        }
        Text {
          text: "Loaded game day"
          textFormat: Text.PlainText
          color: visual.muted
          font.family: Typography.family
          font.pixelSize: Commons.Style.font.caption
        }
      }

      Text {
        width: parent.width
        visible: root.globalMode && root.statusMessage !== "Select a day to load its games."
        text: "Select a day to load its games."
        textFormat: Text.PlainText
        color: visual.muted
        font.family: Typography.family
        font.pixelSize: Commons.Style.font.caption
        wrapMode: Text.WordWrap
      }


      StatusNotice {
        id: scheduleNotice
        width: parent.width
        notice: root.notice
        onRetryRequested: root.retryRequested()
        onBoundsChanged: root.defer(function() { if (scheduleNotice.expanded) root.ensureVisible(scheduleNotice) })
      }


      Column {
        width: parent.width
        visible: root.globalMode || !root.loading
        spacing: Commons.Style.spacing.sm
        GameGroupHeading {
          width: parent.width
          visible: root.globalMode
          text: DateModel.shortDateLabel(root.selectedDateKey || root.todayDateKey)
        }
        Text {
          width: parent.width
          visible: root.globalMode && root.globalDayLoaded && root.agendaEntries.length === 0 && !root.loading && !root.requestFailed
          text: "No games are listed in the loaded data."
          textFormat: Text.PlainText
          color: visual.muted
          font.family: Typography.family
          font.pixelSize: Commons.Style.font.bodySmall
          wrapMode: Text.WordWrap
        }
        Text {
          width: parent.width
          visible: !root.globalMode && !root.loading && !root.requestFailed && root.stateMatchesTeam
            && root.scheduleState.hasData === true && root.agendaEntries.length === 0
          text: root.viewId === "results" ? "No completed games are listed in this range."
            : "No upcoming games are listed in this range."
          textFormat: Text.PlainText
          color: visual.muted
          font.family: Typography.family
          font.pixelSize: Commons.Style.font.bodySmall
          wrapMode: Text.Wrap
        }
        SemanticActionButton {
          visible: root.globalMode
          text: "View day"
          tooltipText: "Open scores for the selected date"
          textFontSize: Commons.Style.font.bodySmall
          focusable: true
          onClicked: root.dateSelected(root.selectedDateKey || root.todayDateKey)
        }
        Repeater {
          id: agendaRepeater
          model: root.agendaEntries
          AgendaGameRow {
            required property int index
            showBettingOdds: root.showBettingOdds
            resultsHidden: root.resultsHiddenFor ? root.resultsHiddenFor(modelData.game, modelData.dateKey) : false
            width: parent.width
            teamId: root.teamId
            favoriteTeamIds: root.favoriteTeamIds
            currentTime: root.currentTime
            sectionLabel: root.globalMode ? "" : root.agendaSectionLabels[index] || ""
            timeText: root.agendaTime(modelData)
            leagueLabel: root.agendaLeague(modelData)
            stale: root.loading || root.scheduleState.stale === true
            imageStore: root.imageStore
            detailsEnabled: !root.globalMode
            onActivated: function(dateKey) { root.dateSelected(dateKey) }
            onDetailsRequested: function(entry, stale) {
              root.lastAgendaGameId = gameId
              root.lastFocusKind = "agenda-details"
              root.detailsRequested(entry, stale)
            }
          }
        }
      }
    }
  }
}
