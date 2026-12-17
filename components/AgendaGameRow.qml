pragma ComponentBehavior: Bound
import QtQuick
import qs.Commons as Commons
import "../model/AgendaPresentation.js" as AgendaPresentation
import "../model/DateModel.js" as DateModel
import "../model/GameTime.js" as GameTime
import "../model/SpoilerPresentation.js" as SpoilerPresentation

Item {
  id: root
  property bool showBettingOdds: true
  property bool resultsHidden: false
  required property var modelData
  property string teamId: ""
  property string sectionLabel: ""
  property string timeText: ""
  property string leagueLabel: ""
  property bool stale: false
  property var favoriteTeamIds: []
  property double currentTime: Date.now()
  property var imageStore: null
  property bool detailsEnabled: false
  readonly property var game: root.modelData && root.modelData.game ? root.modelData.game : ({})
  readonly property string gameId: root.game.id || ""
  readonly property string dateKey: root.modelData ? root.modelData.dateKey || "" : ""
  readonly property bool globalMode: root.teamId === ""
  readonly property var opposing: AgendaPresentation.opponent(root.modelData, root.teamId)
  readonly property bool detailsAvailable: root.detailsEnabled && root.game.isValid === true
    && root.gameId !== "" && DateModel.isDateKey(root.dateKey)
  readonly property bool detailsFocused: detailsButton.activeFocus
  objectName: "agenda:" + root.gameId
  signal activated(string dateKey)
  signal detailsRequested(var entry, bool stale)

  function focusDetails() {
    if (root.detailsAvailable) detailsButton.forceActiveFocus()
    else root.forceActiveFocus()
  }

  width: parent ? parent.width : implicitWidth
  implicitHeight: (root.sectionLabel ? groupLabel.implicitHeight + Commons.Style.spacing.sm : 0)
    + scheduleCard.implicitHeight
  height: implicitHeight
  activeFocusOnTab: true
  Keys.onReturnPressed: root.activated(root.dateKey)
  Keys.onEnterPressed: root.activated(root.dateKey)
  Keys.onSpacePressed: root.activated(root.dateKey)
  Keys.onRightPressed: function(event) {
    event.accepted = root.activeFocus && root.detailsAvailable
    if (event.accepted) root.focusDetails()
  }
  Accessible.role: Accessible.Button
  Accessible.name: (root.sectionLabel ? root.sectionLabel + ". " : "")
    + GameTime.dayLabel(root.dateKey, true) + (root.leagueLabel ? ". " + root.leagueLabel : "") + ". "
    + (root.globalMode ? AgendaPresentation.teamLabel(root.game.awayTeam) + " at " + AgendaPresentation.teamLabel(root.game.homeTeam)
      : root.opposing ? root.opposing.prefix + " " + AgendaPresentation.teamLabel(root.opposing.team) : "Matchup unavailable")
    + ". " + AgendaPresentation.teamLabel(scheduleCard.leadTeam) + ": " + scheduleCard.resultLabel
    + ", " + scheduleCard.cardStateLabel
    + (scheduleCard.outcome ? ", " + scheduleCard.outcome.label
      + " for " + AgendaPresentation.teamLabel(scheduleCard.leadTeam) : "")
    + (scheduleCard.awayIsFavorite ? ". Favorite away team" : "")
    + (scheduleCard.homeIsFavorite ? ". Favorite home team" : "")
    + (scheduleCard.broadcastLabel ? ". TV and streaming: " + scheduleCard.broadcastLabel : "")
    + (scheduleCard.venueName ? ". At " + scheduleCard.venueName : "")
    + (root.stale ? ". Retained schedule" : "") + ". View day."
  Accessible.onPressAction: root.activated(root.dateKey)

  GameGroupHeading {
    id: groupLabel
    width: parent.width
    visible: root.sectionLabel !== ""
    text: root.sectionLabel
    Accessible.ignored: true
  }

  GameRow {
    id: scheduleCard
    objectName: "scheduleMatchup"
    showBettingOdds: root.showBettingOdds
    resultsHidden: root.resultsHidden
    y: root.sectionLabel ? groupLabel.implicitHeight + Commons.Style.spacing.sm : 0
    width: parent.width
    game: AgendaPresentation.cardGame(root.resultsHidden ? SpoilerPresentation.matchup(root.game) : root.game,
      root.leagueLabel, root.globalMode ? root.favoriteTeamIds : undefined)
    scheduleCard: true
    scheduleFooterHeight: root.detailsAvailable ? detailsButton.implicitHeight : 0
    preferredTeamId: root.teamId
    imageStore: root.imageStore
    currentTime: root.currentTime
    stale: root.stale
    selected: root.activeFocus || root.detailsFocused
    startTimeTextOverride: root.resultsHidden && root.game.status !== "scheduled"
      ? (root.modelData.timeKnown === false ? "Time TBD" : "") : root.timeText
    statusTextOverride: !root.resultsHidden && root.game.status === "final" && root.game.statusDetail
      && root.game.statusDetail !== "Final" && root.game.statusDetail !== "FINAL"
      ? (root.stale ? "Retained · " : "") + "Final · " + root.game.statusDetail : ""
    Accessible.ignored: true
    onPrimaryActionRequested: root.activated(root.dateKey)
    MouseArea {
      anchors.fill: parent
      cursorShape: Qt.PointingHandCursor
      onClicked: { root.forceActiveFocus(); root.activated(root.dateKey) }
    }
  }

  SemanticActionButton {
    id: detailsButton
    objectName: "agendaDetails"
    visible: root.detailsAvailable
    enabled: visible
    width: implicitWidth
    height: implicitHeight
    anchors.right: scheduleCard.right
    anchors.bottom: scheduleCard.bottom
    anchors.margins: Commons.Style.space(10)
    text: "Details"
    textFontSize: Commons.Style.font.caption
    tooltipText: "Open game details"
    focusable: true
    Accessible.name: "Details for " + AgendaPresentation.teamLabel(root.game.awayTeam)
      + " at " + AgendaPresentation.teamLabel(root.game.homeTeam) + ", " + GameTime.dayLabel(root.dateKey, true)
    Keys.onLeftPressed: root.forceActiveFocus()
    onClicked: {
      root.focusDetails()
      root.detailsRequested(root.modelData, root.stale)
    }
  }
}
