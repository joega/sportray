pragma ComponentBehavior: Bound
import QtQuick
import qs.Commons as Commons
import "../model/AgendaPresentation.js" as AgendaPresentation
import "../model/DateModel.js" as DateModel
import "../model/UiTypography.js" as Typography

Item {
  id: root
  required property var modelData
  property string teamId: ""
  property string sectionLabel: ""
  property string timeText: ""
  property string leagueLabel: ""
  property bool stale: false
  property var favoriteTeamIds: []
  property double currentTime: Date.now()
  property var imageStore: null
  readonly property var game: root.modelData && root.modelData.game ? root.modelData.game : ({})
  readonly property string gameId: root.game.id || ""
  readonly property string dateKey: root.modelData ? root.modelData.dateKey || "" : ""
  readonly property bool globalMode: root.teamId === ""
  readonly property var opposing: AgendaPresentation.opponent(root.modelData, root.teamId)
  objectName: "agenda:" + root.gameId
  signal activated(string dateKey)
  PresentationTokens { id: visual }

  width: parent ? parent.width : implicitWidth
  implicitHeight: (root.sectionLabel ? groupLabel.implicitHeight + Commons.Style.spacing.sm : 0)
    + scheduleCard.implicitHeight
  height: implicitHeight
  activeFocusOnTab: true
  Keys.onReturnPressed: root.activated(root.dateKey)
  Keys.onEnterPressed: root.activated(root.dateKey)
  Keys.onSpacePressed: root.activated(root.dateKey)
  Accessible.role: Accessible.Button
  Accessible.name: (root.sectionLabel ? root.sectionLabel + ". " : "")
    + DateModel.shortDateLabel(root.dateKey) + (root.leagueLabel ? ". " + root.leagueLabel : "") + ". "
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

  Text {
    id: groupLabel
    width: parent.width
    visible: root.sectionLabel !== ""
    text: root.sectionLabel
    textFormat: Text.PlainText
    color: visual.ink
    font.family: Typography.family
    font.pixelSize: visual.section
    font.weight: Font.DemiBold
    Accessible.ignored: true
  }

  GameRow {
    id: scheduleCard
    objectName: "scheduleMatchup"
    y: root.sectionLabel ? groupLabel.implicitHeight + Commons.Style.spacing.sm : 0
    width: parent.width
    game: AgendaPresentation.cardGame(root.game, root.leagueLabel,
      root.globalMode ? root.favoriteTeamIds : undefined)
    scheduleCard: true
    preferredTeamId: root.teamId
    imageStore: root.imageStore
    currentTime: root.currentTime
    stale: root.stale
    selected: root.activeFocus
    startTimeTextOverride: root.timeText
    statusTextOverride: root.game.status === "final" && root.game.statusDetail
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
}
