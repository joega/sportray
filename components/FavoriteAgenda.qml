pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls as QQC
import qs.Commons as Commons
import "../model/DateModel.js" as DateModel
import "../model/GameTime.js" as GameTime
import "../model/UiTypography.js" as Typography
import "../providers/LeagueCatalog.js" as LeagueCatalog

FocusScope {
  id: root
  property bool showBettingOdds: true
  property var resultsHiddenFor: null
  objectName: "favoriteAgenda"

  property var projection: ({entries: [], coverage: [], summary: ""})
  property string viewId: "upcoming"
  property string windowStart: ""
  property string todayDateKey: ""
  property string filterId: ""
  property string gameTimeFormat: ""
  property var teams: []
  property var favoriteTeamIds: []
  property var imageStore: null
  property double currentTime: Date.now()
  property int remaining: 0
  property bool loading: false
  property bool canLoad: false

  signal viewRequested(string viewId)
  signal filterRequested(string teamId)
  signal windowRequested(int direction)
  signal loadRequested()
  signal dayRequested(string dateKey, string leagueId)
  signal detailsRequested(var entry, bool stale)
  signal helpRequested()
  signal headerFocusRequested()

  readonly property var entries: projection && projection.entries ? projection.entries : []
  readonly property var coverage: projection && projection.coverage ? projection.coverage : []
  readonly property bool inputActive: visible && activeFocus
  property bool coverageOpen: false
  property string lastGameId: ""
  property bool lastGameDetails: false
  property var pendingContext: null
  property bool restoreScheduled: false
  implicitHeight: chrome.implicitHeight + Commons.Style.spacing.sm + Commons.Style.space(260)

  PresentationTokens { id: visual }

  function focusTeamTabs() { teamTabs.focusSelected() }

  function focusCalendar() {
    if (root.viewId === "results") results.forceActiveFocus()
    else upcoming.forceActiveFocus()
  }

  function captureContext() {
    var index = root.entries.findIndex(function(entry) { return entry.game.id === root.lastGameId })
    var row = index < 0 ? null : games.itemAtIndex(index)
    return {gameId: root.lastGameId, details: root.lastGameDetails, rowY: row ? row.y - games.contentY : null,
      scrollY: games.contentY - games.originY, coverageOpen: root.coverageOpen,
      coverageY: teamCoverage.contentY - teamCoverage.originY}
  }

  function restoreContext(context) {
    root.pendingContext = context
    root.coverageOpen = Boolean(context && context.coverageOpen)
    root.scheduleRestore()
  }

  function scheduleRestore() {
    if (root.restoreScheduled || !root.pendingContext || !root.visible) return
    root.restoreScheduled = true
    Qt.callLater(root.applyRestore)
  }

  function applyRestore() {
    root.restoreScheduled = false
    if (!root.visible || !root.pendingContext || games.height <= 0) return
    var context = root.pendingContext
    root.pendingContext = null
    if (root.coverageOpen) {
      coverageButton.forceActiveFocus()
      teamCoverage.forceLayout()
      teamCoverage.contentY = root.clampContent(teamCoverage, teamCoverage.originY + Number(context.coverageY || 0))
      return
    }
    var index = root.entries.findIndex(function(entry) { return entry.game.id === context.gameId })
    if (index >= 0 && root.focusGame(index, ListView.Beginning, context.details === true)) {
      const row = games.itemAtIndex(index)
      if (row && typeof context.rowY === "number" && isFinite(context.rowY))
        games.contentY = root.clampContent(games, row.y - context.rowY)
      return
    }
    root.focusCalendar()
    games.contentY = root.clampContent(games, games.originY + Number(context.scrollY || 0))
  }

  function clampContent(list, position) {
    return Math.max(list.originY, Math.min(list.originY + Math.max(0, list.contentHeight - list.height), position))
  }

  function focusGame(index, placement, details) {
    if (!root.entries.length || index < 0 || index >= root.entries.length) return false
    games.currentIndex = index
    games.positionViewAtIndex(index, placement)
    games.forceLayout()
    var row = games.itemAtIndex(index)
    if (!row) return false
    if (details) row.focusDetails()
    else row.forceActiveFocus()
    return true
  }

  function focusContent() {
    if (root.coverageOpen) { teamCoverage.forceActiveFocus(); return }
    var index = root.entries.findIndex(function(entry) { return entry.game.id === root.lastGameId })
    if (!root.focusGame(Math.max(0, index), ListView.Contain)) {
      if (loadButton.enabled) loadButton.forceActiveFocus()
      else coverageButton.forceActiveFocus()
    }
  }

  function rangeLabel() {
    if (!DateModel.isDateKey(root.windowStart)) return ""
    var end = DateModel.addDays(root.windowStart, 34)
    return GameTime.dayLabel(root.windowStart) + " – " + GameTime.dayLabel(end, false, true)
  }

  function statusLabel(status) {
    switch (status) {
    case "complete": return "Loaded"
    case "partial": return "Partial schedule"
    case "stale": return "Retained schedule"
    case "failed": return "Update failed"
    case "disabled": return "League disabled"
    case "unavailable": return "Schedule unavailable"
    default: return "Not loaded"
    }
  }

  function entryTime(entry) {
    if (entry.timeKnown === false) return "Time TBD"
    return GameTime.format(entry.game.startTime, root.gameTimeFormat) || "Time TBD"
  }

  onVisibleChanged: root.scheduleRestore()
  onWindowStartChanged: {
    if (root.pendingContext) return
    root.lastGameId = ""
    root.lastGameDetails = false
    games.positionViewAtBeginning()
  }
  onFilterIdChanged: {
    if (root.pendingContext) return
    root.lastGameId = ""
    root.lastGameDetails = false
    games.positionViewAtBeginning()
  }

  Keys.onPressed: function(event) {
    if (event.text === "?") root.helpRequested()
    else if (event.key === Qt.Key_B) root.focusTeamTabs()
    else if (event.key === Qt.Key_PageUp) root.windowRequested(-1)
    else if (event.key === Qt.Key_PageDown && nextWindow.enabled) root.windowRequested(1)
    else return
    event.accepted = true
  }

  Column {
    id: chrome
    width: parent.width
    spacing: Commons.Style.spacing.sm

    TeamTabs {
      id: teamTabs
      objectName: "favoriteAgendaTeams"
      width: parent.width
      allTeamsLabel: "All favorites"
      teams: root.teams
      imageStore: root.imageStore
      selectedTeamId: root.filterId
      nativeTabNavigation: true
      downToControls: true
      Accessible.name: "Filter favorite schedules by team"
      onTeamSelected: function(teamId) { root.filterRequested(teamId) }
      onControlNavigationRequested: function(direction) {
        if (direction < 0) root.headerFocusRequested()
        else root.focusCalendar()
      }
      onExitRequested: root.focusCalendar()
      onHelpRequested: root.helpRequested()
    }

    Item {
      id: modes
      objectName: "favoriteAgendaViewSwitch"
      readonly property real inset: Commons.Style.space(2)
      width: Math.min(parent.width, implicitWidth)
      implicitWidth: Math.ceil(Math.max(upcomingMetrics.advanceWidth, resultsMetrics.advanceWidth)) * 2
        + upcoming.textHorizontalPadding * 4 + inset * 5 + 2
      height: Math.max(upcoming.implicitHeight, results.implicitHeight) + inset * 2
      Accessible.role: Accessible.PageTabList
      Accessible.name: "Favorite schedule view"

      TextMetrics {
        id: upcomingMetrics
        text: upcoming.text
        font.family: upcoming.fontFamily
        font.pixelSize: upcoming.textFontSize
        font.bold: true
      }
      TextMetrics {
        id: resultsMetrics
        text: results.text
        font.family: results.fontFamily
        font.pixelSize: results.textFontSize
        font.bold: true
      }
      Rectangle {
        anchors.fill: parent
        color: visual.surface
        border.color: visual.line
        border.width: 1
        radius: Commons.Style.cornerRadius
      }
      Row {
        anchors.fill: parent
        anchors.margins: modes.inset
        spacing: modes.inset
        SemanticActionButton {
          id: upcoming
          objectName: "favoriteAgendaUpcoming"
          width: (parent.width - parent.spacing) / 2
          height: parent.height
          text: "Upcoming"
          textBold: root.viewId === "upcoming"
          selected: root.viewId === "upcoming"
          textFontSize: Commons.Style.font.bodySmall
          focusable: true
          Accessible.role: Accessible.PageTab
          Accessible.name: "Favorite upcoming games"
          Accessible.selected: selected
          KeyNavigation.tab: results
          Keys.onBacktabPressed: root.focusTeamTabs()
          Keys.onRightPressed: { root.viewRequested("results"); results.forceActiveFocus() }
          Keys.onDownPressed: root.focusContent()
          onClicked: root.viewRequested("upcoming")
        }
        SemanticActionButton {
          id: results
          objectName: "favoriteAgendaResults"
          width: (parent.width - parent.spacing) / 2
          height: parent.height
          text: "Recent results"
          textBold: root.viewId === "results"
          selected: root.viewId === "results"
          textFontSize: Commons.Style.font.bodySmall
          focusable: true
          Accessible.role: Accessible.PageTab
          Accessible.name: "Favorite recent results"
          Accessible.selected: selected
          KeyNavigation.tab: previousWindow.enabled ? previousWindow : nextWindow.enabled ? nextWindow
            : loadButton.enabled ? loadButton : coverageButton.enabled ? coverageButton : null
          Keys.onLeftPressed: { root.viewRequested("upcoming"); upcoming.forceActiveFocus() }
          Keys.onDownPressed: root.focusContent()
          onClicked: root.viewRequested("results")
        }
      }
    }

    Row {
      id: range
      width: parent.width
      spacing: Commons.Style.spacing.sm
      SemanticActionButton {
        id: previousWindow
        objectName: "favoriteAgendaPreviousWindow"
        iconName: "chevronLeft"
        size: Commons.Style.space(28)
        tooltipText: "Previous 35 days"
        enabled: root.viewId === "results" || root.windowStart > root.todayDateKey
        focusable: true
        onClicked: root.windowRequested(-1)
      }
      Text {
        width: Math.max(0, range.width - previousWindow.width - nextWindow.width - range.spacing * 2)
        height: Math.max(implicitHeight, previousWindow.height)
        text: root.rangeLabel()
        textFormat: Text.PlainText
        color: visual.muted
        font.family: Typography.family
        font.pixelSize: Commons.Style.font.caption
        horizontalAlignment: Text.AlignHCenter
        verticalAlignment: Text.AlignVCenter
        wrapMode: Text.WordWrap
      }
      SemanticActionButton {
        id: nextWindow
        objectName: "favoriteAgendaNextWindow"
        iconName: "chevronRight"
        size: Commons.Style.space(28)
        tooltipText: "Next 35 days"
        enabled: root.viewId !== "results" || root.windowStart < DateModel.addDays(root.todayDateKey, -34)
        focusable: true
        onClicked: root.windowRequested(1)
      }
    }

    Flow {
      id: actions
      width: parent.width
      spacing: Commons.Style.spacing.sm
      SemanticActionButton {
        id: loadButton
        objectName: "favoriteAgendaLoad"
        text: root.loading ? "Loading schedules…" : "Load schedules"
        tooltipText: root.loading ? "Loading favorite schedules" : "Load schedules. " + root.remaining + " requests left this visit"
        textFontSize: Commons.Style.font.bodySmall
        bordered: true
        focusable: true
        enabled: root.canLoad && !root.loading && root.remaining > 0
        onClicked: root.loadRequested()
        Keys.onDownPressed: root.focusContent()
      }
      SemanticActionButton {
        id: coverageButton
        objectName: "favoriteAgendaCoverage"
        text: root.coverageOpen ? "Show games" : "Coverage"
        tooltipText: root.coverageOpen ? "Show games" : "Show schedule coverage for each favorite"
        textFontSize: Commons.Style.font.bodySmall
        focusable: true
        bordered: true
        selected: root.coverageOpen
        enabled: root.coverage.length > 0
        onClicked: root.coverageOpen = !root.coverageOpen
        Keys.onDownPressed: root.focusContent()
      }
      Text {
        height: Math.max(loadButton.height, implicitHeight)
        text: root.remaining > 0 ? root.remaining + " requests left" : "Request limit reached"
        textFormat: Text.PlainText
        color: visual.muted
        font.family: Typography.family
        font.pixelSize: Commons.Style.font.caption
        verticalAlignment: Text.AlignVCenter
      }
    }

    Text {
      objectName: "favoriteAgendaSummary"
      width: parent.width
      visible: text !== ""
      text: root.projection ? root.projection.summary || "" : ""
      textFormat: Text.PlainText
      color: visual.muted
      font.family: Typography.family
      font.pixelSize: Commons.Style.font.caption
      wrapMode: Text.Wrap
    }
  }

  Item {
    id: viewport
    anchors.left: parent.left
    anchors.right: parent.right
    anchors.top: chrome.bottom
    anchors.bottom: parent.bottom
    anchors.topMargin: Commons.Style.spacing.sm
    clip: true

    ListView {
      id: games
      objectName: "favoriteAgendaGames"
      anchors.fill: parent
      visible: !root.coverageOpen
      model: root.entries
      spacing: Commons.Style.spacing.sm
      boundsBehavior: Flickable.StopAtBounds
      clip: true
      keyNavigationEnabled: false
      QQC.ScrollBar.vertical: QQC.ScrollBar { policy: QQC.ScrollBar.AsNeeded }
      onHeightChanged: root.scheduleRestore()
      onMovementStarted: root.pendingContext = null
      delegate: AgendaGameRow {
        id: row
        showBettingOdds: root.showBettingOdds
        resultsHidden: root.resultsHiddenFor ? root.resultsHiddenFor(modelData.game, modelData.dateKey) : false
        required property int index
        width: games.width
        teamId: root.filterId
        sectionLabel: modelData.sectionLabel || ""
        timeText: root.entryTime(modelData)
        leagueLabel: {
          var metadata = LeagueCatalog.getLeague(game.league)
          return metadata ? metadata.displayName : (game.league || "").toUpperCase()
        }
        stale: modelData.stale === true
        imageStore: root.imageStore
        favoriteTeamIds: root.favoriteTeamIds
        currentTime: root.currentTime
        detailsEnabled: true
        onActiveFocusChanged: if (activeFocus) {
          root.lastGameId = row.gameId
          root.lastGameDetails = false
        }
        onDetailsFocusedChanged: if (detailsFocused) {
          root.lastGameId = row.gameId
          root.lastGameDetails = true
        }
        onActivated: function(dateKey) {
          root.lastGameId = row.gameId
          root.lastGameDetails = false
          root.dayRequested(dateKey, row.game.league || "")
        }
        onDetailsRequested: function(entry, stale) {
          root.lastGameId = row.gameId
          root.lastGameDetails = true
          root.detailsRequested(entry, stale)
        }
        Keys.onUpPressed: {
          if (!root.focusGame(row.index - 1, ListView.Contain)) root.focusCalendar()
        }
        Keys.onDownPressed: root.focusGame(row.index + 1, ListView.Contain)
        Keys.onPressed: function(event) {
          if (event.key === Qt.Key_Home) root.focusGame(0, ListView.Beginning)
          else if (event.key === Qt.Key_End) root.focusGame(games.count - 1, ListView.End)
          else return
          event.accepted = true
        }
      }
    }

    Text {
      anchors.left: parent.left
      anchors.right: parent.right
      anchors.top: parent.top
      anchors.topMargin: Commons.Style.spacing.sm
      visible: !root.coverageOpen && !root.entries.length
      text: root.loading ? "Loading favorite schedules…"
        : !root.coverage.length ? "Add a favorite team to see its schedule."
        : root.coverage.every(function(team) {
            return (root.filterId && team.id !== root.filterId) || team.status === "complete"
          }) ? "No games in this range."
        : root.canLoad ? "Load schedules to see published games."
        : "No cached games for this range."
      color: visual.muted
      textFormat: Text.PlainText
      font.family: Typography.family
      font.pixelSize: Commons.Style.font.bodySmall
      wrapMode: Text.Wrap
    }

    ListView {
      id: teamCoverage
      objectName: "favoriteAgendaCoverageList"
      anchors.fill: parent
      visible: root.coverageOpen
      model: root.coverage
      spacing: Commons.Style.spacing.sm
      boundsBehavior: Flickable.StopAtBounds
      clip: true
      keyNavigationEnabled: false
      Keys.onUpPressed: contentY = root.clampContent(teamCoverage, contentY - Commons.Style.space(36))
      Keys.onDownPressed: contentY = root.clampContent(teamCoverage, contentY + Commons.Style.space(36))
      QQC.ScrollBar.vertical: QQC.ScrollBar { policy: QQC.ScrollBar.AsNeeded }
      delegate: Text {
        required property var modelData
        width: teamCoverage.width
        text: (modelData.label || modelData.id) + " · " + root.statusLabel(modelData.status)
        textFormat: Text.PlainText
        color: visual.ink
        font.family: Typography.family
        font.pixelSize: Commons.Style.font.bodySmall
        wrapMode: Text.Wrap
        Accessible.role: Accessible.StaticText
        Accessible.name: text
      }
    }
  }
}
