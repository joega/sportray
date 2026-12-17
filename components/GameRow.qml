import QtQuick
import QtQuick.Window
import "../model/UiTypography.js" as Typography
import "../model/UiContrast.js" as UiContrast
import qs.Commons as Commons
import qs.Ui
import "../model/Formatters.js" as Formatters
import "../model/GameTime.js" as GameTime
import "../model/ScoreChangePresentation.js" as ScoreChangePresentation
import "../model/GameOutcomePresentation.js" as GameOutcomePresentation
import "../model/LifecyclePolicy.js" as LifecyclePolicy

Item {
  id: root
  property bool showBettingOdds: true
  property bool resultsHidden: false

  required property var game
  property var settingsStore: null
  property var imageStore: null
  readonly property string awayLogoSource: root.imageStore && root.game.awayTeam && root.game.awayTeam.logoUrl
    ? root.imageStore.sourceFor(root.game.awayTeam.logoUrl) : ""
  readonly property string homeLogoSource: root.imageStore && root.game.homeTeam && root.game.homeTeam.logoUrl
    ? root.imageStore.sourceFor(root.game.homeTeam.logoUrl) : ""
  property double currentTime: Date.now()
  property bool stale: false
  property bool selected: false
  // Schedule cards keep the shared visual anatomy and View day footer.
  // Alerts and team links belong to the loaded score/detail routes.
  property bool scheduleCard: false
  property real scheduleFooterHeight: 0
  property string statusTextOverride: ""
  property string preferredTeamId: ""
  // Calendar rows pass an explicit bounded local-time label; the scoreboard
  // route keeps its own computed local start text.
  property string startTimeTextOverride: ""
  property string gameTimeFormat: ""
  readonly property bool childActionPressed: gameActions.pointerPressed || awayLink.pointerPressed || homeLink.pointerPressed
  readonly property bool popupOpen: gameActions.popupOpen
  readonly property bool inputActive: gameActions.inputActive
  property real awayScoreHighlight: 0
  property real homeScoreHighlight: 0
  property var scoreSnapshot: null
  property bool scoresInitialized: false
  property bool scoreReviewQueued: false
  readonly property var scoreCallbackOwner: LifecyclePolicy.createOwnerState()
  readonly property bool scorePulseAllowed: !root.resultsHidden && root.visible && root.Window.window !== null
    && root.Window.window.visible && !root.stale && !Commons.Style.reduceMotion

  function scoreOptions() {
    return {visible: root.scorePulseAllowed, stale: root.stale, reducedMotion: Commons.Style.reduceMotion}
  }
  function stopScorePulse() {
    awayScorePulse.stop()
    homeScorePulse.stop()
    root.awayScoreHighlight = 0
    root.homeScoreHighlight = 0
  }
  function queueScoreReview() {
    if (!root.scoresInitialized || root.scoreReviewQueued) return
    root.scoreReviewQueued = true
    var owner = root.scoreCallbackOwner
    var generation = owner.generation
    Qt.callLater(function() {
      if (!owner || owner.alive !== true || owner.generation !== generation) return
      root.scoreReviewQueued = false
      var result = ScoreChangePresentation.observe(root.scoreSnapshot, root.game, root.scoreOptions())
      if (!result.snapshot.eligible || !root.scoreSnapshot || root.scoreSnapshot.id !== result.snapshot.id)
        root.stopScorePulse()
      root.scoreSnapshot = result.snapshot
      if (result.awayChanged) { root.awayScoreHighlight = 1; awayScorePulse.restart() }
      if (result.homeChanged) { root.homeScoreHighlight = 1; homeScorePulse.restart() }
    })
  }
  onGameChanged: {
    if (root.scoresInitialized) {
      if (!root.game || !root.scoreSnapshot || root.game.id !== root.scoreSnapshot.id
          || !ScoreChangePresentation.snapshot(root.game, root.scoreOptions()).eligible) root.stopScorePulse()
      else {
        if (!ScoreChangePresentation.finiteScore(root.game.awayScore)) {
          awayScorePulse.stop(); root.awayScoreHighlight = 0
        }
        if (!ScoreChangePresentation.finiteScore(root.game.homeScore)) {
          homeScorePulse.stop(); root.homeScoreHighlight = 0
        }
      }
    }
    root.queueScoreReview()
  }
  onScorePulseAllowedChanged: if (root.scoresInitialized) {
    if (!root.scorePulseAllowed) {
      root.stopScorePulse()
      root.scoreSnapshot = ScoreChangePresentation.snapshot(root.game, root.scoreOptions())
    } else root.queueScoreReview()
  }
  Component.onCompleted: {
    root.scoresInitialized = true
    root.scoreSnapshot = ScoreChangePresentation.snapshot(root.game, root.scoreOptions())
  }
  Component.onDestruction: LifecyclePolicy.invalidate(root.scoreCallbackOwner)
  NumberAnimation {
    id: awayScorePulse
    target: root
    property: "awayScoreHighlight"
    from: 1
    to: 0
    duration: Commons.Style.duration(200)
    easing.type: Easing.OutCubic
  }
  NumberAnimation {
    id: homeScorePulse
    target: root
    property: "homeScoreHighlight"
    from: 1
    to: 0
    duration: Commons.Style.duration(200)
    easing.type: Easing.OutCubic
  }

  signal primaryActionRequested()
  signal teamScheduleRequested(string teamId)
  signal focusReturnRequested()

  width: parent ? parent.width : implicitWidth
  implicitHeight: card.height
  height: implicitHeight

  function resolvedStartTimeText(value) {
    var override = root.startTimeTextOverride.trim()
    return override !== "" ? override : GameTime.format(value, root.gameTimeFormat)
  }

  readonly property string awayLabel: Formatters.teamLabel(root.game.awayTeam)
  readonly property string homeLabel: Formatters.teamLabel(root.game.homeTeam)
  readonly property string awayScoreLabel: root.resultsHidden ? "" : Formatters.formatScoreboardTeamScore(root.game, "away")
  readonly property string homeScoreLabel: root.resultsHidden ? "" : Formatters.formatScoreboardTeamScore(root.game, "home")
  readonly property string oddsSuffix: !root.resultsHidden && root.showBettingOdds && root.game
    && root.game.status === "scheduled" && root.game.odds
    && typeof root.game.odds.details === "string" && root.game.odds.details !== ""
    ? " · " + root.game.odds.details : ""
  readonly property bool showHiddenResult: root.resultsHidden && root.game.status !== "scheduled"
  readonly property string hiddenResultLabel: root.stale ? "Retained · Results hidden" : "Results hidden"
  readonly property string detailLabel: root.showHiddenResult ? root.hiddenResultLabel
    : Formatters.formatGameStateLabel(root.game, {
    includeStartTime: root.game.status === "scheduled",
    startTimeText: root.resolvedStartTimeText(root.game.startTime) || "Time unavailable",
    stale: root.stale,
    now: root.currentTime
  }) + root.oddsSuffix
  readonly property bool awayIsFavorite: Boolean(root.game.presentation
    && root.game.presentation.awayIsFavorite)
  readonly property bool homeIsFavorite: Boolean(root.game.presentation
    && root.game.presentation.homeIsFavorite)
  readonly property bool favorite: root.awayIsFavorite || root.homeIsFavorite
  readonly property bool live: !root.resultsHidden && (root.game.status === "live" || root.game.status === "intermission")
  readonly property bool unavailable: root.game.status === "malformed" || root.game.status === "unknown"
  readonly property bool showLeagueContext: Boolean(root.game.presentation
    && root.game.presentation.showLeagueContext)
  readonly property string leagueLabel: root.game.presentation
    && root.game.presentation.leagueLabel ? root.game.presentation.leagueLabel : ""
  readonly property string stateLabel: root.detailLabel
  readonly property string venueName: root.game.venue || ""
  readonly property string broadcastLabel: Formatters.formatBroadcasts(root.game)
  readonly property string venueLabel: root.venueName ? "At " + root.venueName : ""
  readonly property string accessibleLabel: root.awayLabel + (root.resultsHidden ? "" : " " + root.awayScoreLabel)
    + " at " + root.homeLabel + (root.resultsHidden ? "" : " " + root.homeScoreLabel) + ". "
    + (root.awayIsFavorite ? "Favorite away team. " : "")
    + (root.homeIsFavorite ? "Favorite home team. " : "")
    + (root.outcome ? root.outcome.label + " for " + Formatters.teamLabel(root.leadTeam) + ". " : "")
    + root.stateLabel + ". " + (root.venueName ? "At " + root.venueName + ". " : "")
    + (root.broadcastLabel ? "TV and streaming: " + root.broadcastLabel + ". " : "")
    + (root.showLeagueContext ? root.leagueLabel + ". " : "")
    + (gameActions.alertsActive ? "Game alerts on. " : "")
    + (root.game && root.game.isValid === true ? (root.scheduleCard ? "View day. " : "View game details. ") : "")
    + (root.scheduleCard || root.resultsHidden ? "" : root.game.link ? "Open external game page." : "External game page unavailable.")

  function activatePrimaryAction() {
    if (root.game && root.game.isValid === true) root.primaryActionRequested()
  }

  function openSource() {
    gameActions.openSource()
  }

  function openActions() { gameActions.open() }
  function closeActions() { gameActions.close() }
  function focusActions() { return gameActions.focusTrigger() }
  function focusTeam(teamId) {
    if (root.scheduleCard) return false
    var target = root.game.awayTeam && root.game.awayTeam.id === teamId ? awayLink
      : root.game.homeTeam && root.game.homeTeam.id === teamId ? homeLink : null
    if (!target || !target.available) return false
    target.forceActiveFocus()
    return true
  }

  Accessible.name: root.accessibleLabel
  Accessible.description: root.detailLabel
  Accessible.role: root.game && root.game.isValid === true ? Accessible.Button : Accessible.StaticText
  // The whole-row accessible action intentionally reuses the same guarded
  // caller-owned route as the TapHandler/keyboard path (details or View day).
  // External-page actions remain separate.
  Accessible.onPressAction: root.activatePrimaryAction()
  readonly property bool leadAway: root.preferredTeamId && root.game.awayTeam
    && root.game.awayTeam.id === root.preferredTeamId ? true
    : root.preferredTeamId && root.game.homeTeam && root.game.homeTeam.id === root.preferredTeamId ? false
    : root.awayIsFavorite && !root.homeIsFavorite
  readonly property var leadTeam: root.leadAway ? root.game.awayTeam : root.game.homeTeam
  readonly property var outcome: root.resultsHidden ? null
    : GameOutcomePresentation.forTeam(root.game, root.leadTeam ? root.leadTeam.id : "")
  readonly property string leadLogoSource: root.leadAway ? root.awayLogoSource : root.homeLogoSource
  readonly property bool stacked: root.width < Commons.Style.space(280)
  readonly property string startLabel: root.resolvedStartTimeText(root.game.startTime) || "Time TBD"
  readonly property string resultLabel: root.resultsHidden || root.game.status === "scheduled" ? root.startLabel
    : root.leadAway ? root.awayScoreLabel + " – " + root.homeScoreLabel
    : root.homeScoreLabel + " – " + root.awayScoreLabel
  readonly property string cardStateLabel: (root.showHiddenResult ? root.hiddenResultLabel
    : root.statusTextOverride || Formatters.formatGameStateLabel(root.game, {
    includeStartTime: false, startTimeText: "Time unavailable", stale: root.stale, now: root.currentTime
  })) + root.oddsSuffix + (gameActions.alertsActive ? " · Alerts on" : "")
  readonly property bool inlineLeague: root.leagueLabel !== ""
    && leagueMetrics.advanceWidth <= names.width * 0.35
    && leadNameMetrics.advanceWidth + leagueMetrics.advanceWidth + Commons.Style.spacing.xs + 2 <= names.width
  readonly property bool inlineState: !root.stacked && stateMetrics.advanceWidth
    + (root.outcome ? outcomeBadge.implicitWidth + Commons.Style.spacing.xs : 0) + 1 <= resultArea.width
  readonly property color metadataColor: UiContrast.foreground(visual.muted, visual.ink, visual.surface)
  readonly property color stateColor: UiContrast.foreground(
    root.stale || (!root.resultsHidden && (root.unavailable || root.game.status === "postponed" || root.game.status === "canceled"))
      ? Commons.Color.urgent : root.live ? visual.accent : visual.muted, visual.ink, visual.surface)
  readonly property real logoSize: Commons.Style.space(34)
  PresentationTokens { id: visual }
  TextMetrics {
    id: leagueMetrics
    text: root.leagueLabel
    font.family: Typography.family
    font.pixelSize: Commons.Style.font.caption
  }
  TextMetrics {
    id: stateMetrics
    text: root.cardStateLabel
    font.family: Typography.family
    font.pixelSize: Commons.Style.font.caption
  }
  TextMetrics {
    id: leadNameMetrics
    text: root.leadAway ? awayLink.text : homeLink.text
    font.family: Typography.family
    font.pixelSize: visual.body
    font.bold: true
  }

  Rectangle {
    id: card
    width: parent.width
    height: cardContents.implicitHeight + Commons.Style.space(20)
    color: visual.surface
    radius: Commons.Style.cornerRadius > 0 ? Commons.Style.space(8) : 0
    border.width: root.selected ? Math.max(1, Commons.Style.space(2)) : 1
    border.color: root.selected ? visual.accent : visual.line

    Column {
      id: cardContents
      x: Commons.Style.space(10)
      y: Commons.Style.space(10)
      width: parent.width - x * 2
      spacing: Commons.Style.space(4)
      Item {
        id: matchup
        width: parent.width
        height: Math.max(root.logoSize, names.height, root.stacked ? 0 : resultArea.height)
        Rectangle {
          anchors.centerIn: logo
          width: logo.width + Commons.Style.space(4)
          height: width
          radius: width / 2
          color: logo.visible ? "#f5f5f5" : Qt.alpha(visual.ink, 0.06)
        }
        Image {
          id: logo
          width: root.logoSize
          height: width
          anchors.left: parent.left
          anchors.verticalCenter: parent.verticalCenter
          source: root.leadLogoSource
          sourceSize: Qt.size(width * 2, height * 2)
          fillMode: Image.PreserveAspectFit
          asynchronous: true
          cache: true
          visible: status === Image.Ready
        }
        Text {
          anchors.fill: logo
          textFormat: Text.PlainText
          text: Formatters.teamLabel(root.leadTeam).slice(0, 3)
          visible: !logo.visible
          font.family: Typography.family
          font.pixelSize: Commons.Style.font.caption
          font.bold: true
          color: visual.muted
          horizontalAlignment: Text.AlignHCenter
          verticalAlignment: Text.AlignVCenter
        }
        Text {
          textFormat: Text.PlainText
          anchors.right: logo.right
          anchors.bottom: logo.bottom
          text: root.favorite ? "★" : ""
          color: visual.accent
          font.family: Typography.family
          font.pixelSize: Commons.Style.font.caption
          font.bold: true
        }
        Item {
          id: names
          objectName: "gameMatchupNames"
          anchors.left: logo.right
          anchors.leftMargin: Commons.Style.space(10)
          width: Math.max(1, matchup.width - root.logoSize - Commons.Style.space(10)
            - (root.stacked ? 0 : resultArea.width + Commons.Style.space(10)))
          // Both canonical links retain their own identity even when the
          // followed team's perspective changes the visual order.
          TeamScheduleLink {
            id: awayLink
            enabled: !root.scheduleCard
            width: root.leadAway && leagueTag.visible ? Math.ceil(leadNameMetrics.advanceWidth) + 1 : parent.width
            team: root.game.awayTeam
            text: (root.leadAway ? "" : "vs ") + (team ? team.shortName || team.name || root.awayLabel : root.awayLabel)
            bold: root.leadAway
            fontSize: root.leadAway ? visual.body : Commons.Style.font.bodySmall
            foreground: root.leadAway ? visual.ink : visual.muted
            wrap: true
            y: root.leadAway ? 0 : homeLink.height
            onRequested: function(teamId) { root.teamScheduleRequested(teamId) }
          }
          TeamScheduleLink {
            id: homeLink
            enabled: !root.scheduleCard
            width: !root.leadAway && leagueTag.visible ? Math.ceil(leadNameMetrics.advanceWidth) + 1 : parent.width
            team: root.game.homeTeam
            text: (root.leadAway ? "at " : "") + (team ? team.shortName || team.name || root.homeLabel : root.homeLabel)
            bold: !root.leadAway
            fontSize: root.leadAway ? Commons.Style.font.bodySmall : visual.body
            foreground: root.leadAway ? visual.muted : visual.ink
            wrap: true
            y: root.leadAway ? awayLink.height : 0
            onRequested: function(teamId) { root.teamScheduleRequested(teamId) }
          }
          Text {
            id: leagueTag
            objectName: "gameLeague"
            visible: root.inlineLeague
            x: (root.leadAway ? awayLink.width : homeLink.width) + Commons.Style.spacing.xs
            y: Math.max(0, (Commons.Style.space(24) - implicitHeight) / 2)
            text: root.leagueLabel
            textFormat: Text.PlainText
            font.family: Typography.family
            font.pixelSize: Commons.Style.font.caption
            color: root.metadataColor
            Accessible.ignored: true
          }
          // Explicit geometry allows the same links to swap order without
          // destroying active focus during a score update.
          height: awayLink.height + homeLink.height
        }
        Item {
          id: resultArea
          anchors.right: parent.right
          anchors.verticalCenter: parent.verticalCenter
          width: Math.min(Commons.Style.space(102), matchup.width * 0.31)
          height: result.implicitHeight + (resultMeta.implicitHeight > 0 ? resultMeta.implicitHeight + Commons.Style.space(2) : 0)
          visible: !root.stacked
          Text {
            id: result
            objectName: "gameResult"
            width: parent.width
            text: root.resultLabel
            textFormat: Text.PlainText
            color: visual.ink
            font.family: Typography.family
            font.pixelSize: root.resultsHidden || root.game.status === "scheduled" ? visual.body : Commons.Style.font.heading
            font.features: ({"tnum": 1})
            font.bold: true
            horizontalAlignment: Text.AlignRight
            wrapMode: Text.Wrap
            Rectangle {
              anchors.fill: parent
              z: -1
              radius: Commons.Style.space(3)
              color: Qt.alpha(Commons.Color.accent, Math.max(root.awayScoreHighlight, root.homeScoreHighlight) * 0.12)
            }
          }
          Row {
            id: resultMeta
            anchors.right: parent.right
            y: result.implicitHeight + Commons.Style.space(2)
            spacing: Commons.Style.spacing.xs
            Text {
              objectName: "gameStateInline"
              visible: root.inlineState
              anchors.verticalCenter: parent.verticalCenter
              text: root.cardStateLabel
              textFormat: Text.PlainText
              font.family: Typography.family
              font.pixelSize: Commons.Style.font.caption
              color: root.stateColor
            }
            OutcomeBadge {
              id: outcomeBadge
              objectName: "gameOutcome"
              outcome: root.outcome
              retained: root.stale
              surface: visual.surface
            }
          }
        }
      }
      Item {
        width: parent.width
        height: Math.max(meta.implicitHeight, gameActions.implicitHeight)
        Column {
          id: meta
          width: parent.width - gameActions.width - Commons.Style.spacing.sm
          spacing: Commons.Style.space(2)
          Item {
            visible: root.stacked
            width: parent.width
            height: Math.max(stackedScore.implicitHeight, root.outcome ? stackedOutcome.implicitHeight : 0)
            Text {
              id: stackedScore
              objectName: "gameResultStacked"
              width: Math.max(1, parent.width - (root.outcome ? stackedOutcome.implicitWidth + Commons.Style.spacing.sm : 0))
              text: root.resultLabel
              textFormat: Text.PlainText
              font.family: Typography.family
              font.pixelSize: visual.body
              font.features: ({"tnum": 1})
              font.bold: true
              color: visual.ink
              wrapMode: Text.Wrap
              Rectangle {
                anchors.fill: parent
                z: -1
                radius: Commons.Style.space(3)
                color: Qt.alpha(Commons.Color.accent, Math.max(root.awayScoreHighlight, root.homeScoreHighlight) * 0.12)
              }
            }
            OutcomeBadge {
              id: stackedOutcome
              objectName: "gameOutcomeStacked"
              anchors.right: parent.right
              anchors.verticalCenter: parent.verticalCenter
              outcome: root.outcome
              retained: root.stale
              surface: visual.surface
            }
          }
          Text {
            id: detailText
            objectName: "gameMetadata"
            width: parent.width
            text: (!root.inlineLeague && root.leagueLabel ? root.leagueLabel + " · " : "")
              + (root.leadAway ? "Away" : "Home")
              + (root.broadcastLabel ? " · " + root.broadcastLabel : "")
            textFormat: Text.PlainText
            font.family: Typography.family
            font.pixelSize: Commons.Style.font.caption
            color: root.metadataColor
            wrapMode: Text.Wrap
          }
          Text {
            objectName: "gameStateFull"
            visible: !root.inlineState
            width: parent.width
            text: root.cardStateLabel
            textFormat: Text.PlainText
            font.family: Typography.family
            font.pixelSize: Commons.Style.font.caption
            color: root.stateColor
            wrapMode: Text.Wrap
          }
          Text {
            visible: root.venueName !== ""
            width: parent.width
            text: root.venueName
            textFormat: Text.PlainText
            font.family: Typography.family
            font.pixelSize: Commons.Style.font.caption
            color: visual.muted
            wrapMode: Text.Wrap
          }
          Text {
            visible: root.scheduleCard
            width: parent.width
            height: Math.max(implicitHeight, root.scheduleFooterHeight)
            text: "View day →"
            textFormat: Text.PlainText
            font.family: Typography.family
            font.pixelSize: Commons.Style.font.caption
            color: visual.accent
            verticalAlignment: Text.AlignVCenter
          }
        }
        GameActions {
          id: gameActions
          visible: !root.scheduleCard
          width: visible ? implicitWidth : 0
          height: visible ? implicitHeight : 0
          anchors.right: parent.right
          anchors.bottom: parent.bottom
          game: root.game
          settingsStore: root.showHiddenResult ? null : root.settingsStore
          currentTime: root.currentTime
          onTeamScheduleRequested: function(teamId) { root.teamScheduleRequested(teamId) }
          onFocusReturnRequested: root.focusReturnRequested()
        }
      }
    }
  }
}
