import QtQuick
import "../model/UiTypography.js" as Typography
import qs.Commons
import qs.Commons as Commons
import qs.Ui
import "../model/LifecyclePolicy.js" as LifecyclePolicy

Item {
  id: root
  PresentationTokens { id: visual }

  required property var settingsStore
  property var imageStore: null
  required property var teams
  required property var leagues
  required property var notificationService
  property var fetchService: null
  property int settingsRevision: 0
  property double clockNowMs: Date.now()
  property string gameTimeFormat: ""
  property string destination: "sports"
  property int sectionCursor: 0
  property int displayCursor: 0
  property bool contentFocused: false
  property bool compact: false
  property var callbackOwner: null
  readonly property var localCallbackOwner: LifecyclePolicy.createOwnerState()

  readonly property var destinations: [
    {id: "sports", label: "Sports & leagues", shortLabel: "Sports"},
    {id: "teams", label: "Favorite teams", shortLabel: "Teams"},
    {id: "notifications", label: "Notifications", shortLabel: "Alerts"},
    {id: "ticker", label: "Ticker", shortLabel: "Ticker"},
    {id: "display", label: "Display", shortLabel: "Display"},
    {id: "diagnostics", label: "Diagnostics", shortLabel: "Status"}
  ]
  readonly property bool inputActive: favoriteTeams.inputActive
    || (root.destination === "notifications" && notificationSettings.inputActive)
  readonly property bool contentHasFocus: root.contentFocused
  readonly property bool canReorderFavorite: root.destination === "teams" && root.contentFocused && !root.inputActive

  signal escapeRequested()
  signal contentBoundsRequested(real top, real bottom)
  signal contentFocusRequested()

  function handleTextKey(text) {
    if (root.destination !== "teams" || root.inputActive) return false
    if ((text === "v" || text === "V") && root.contentFocused) {
      root.reviewLeagues()
      return true
    }
    if (text === "f" || text === "F") {
      root.contentFocused = true
      favoriteTeams.openLeagueFilter()
      return true
    }
    if (text === "/") {
      root.contentFocused = true
      favoriteTeams.focusSearch()
      return true
    }
    return false
  }

  function reviewLeagues(leagueId) {
    if (leagueId) sportsSettings.focusEnable(leagueId)
    root.selectDestination("sports")
    root.contentFocusRequested()
    root.deferCallback(root.ensureCursorVisible)
  }

  implicitHeight: hubColumn.implicitHeight
  height: visible ? implicitHeight : 0
  width: parent ? parent.width : implicitWidth

  function destinationIndex(value) {
    for (var i = 0; i < root.destinations.length; i++)
      if (root.destinations[i].id === value) return i
    return 0
  }

  function selectDestination(value) {
    var index = root.destinationIndex(value)
    root.sectionCursor = index
    root.destination = root.destinations[index].id
    root.contentFocused = true
    root.deferCallback(root.focusContent)
  }

  function deferCallback(callback) {
    if (typeof callback !== "function") return
    var owner = root.callbackOwner || root.localCallbackOwner
    var generation = LifecyclePolicy.captureGeneration(owner)
    Qt.callLater(function() {
      if (!owner || owner.alive !== true || owner.generation !== generation) return
      callback()
    })
  }

  function moveCursor(dx, dy) {
    if (dx !== 0) {
      root.sectionCursor = Math.max(0, Math.min(root.destinations.length - 1,
        root.sectionCursor + dx))
      root.contentFocused = false
      return
    }
    if (!root.contentFocused) {
      root.sectionCursor = Math.max(0, Math.min(root.destinations.length - 1,
        root.sectionCursor + dy))
      return
    }
    if (root.destination === "sports") sportsSettings.moveCursor(dy)
    else if (root.destination === "teams") favoriteTeams.moveCursor(dy)
    else if (root.destination === "notifications") notificationSettings.moveCursor(dy)
    else if (root.destination === "ticker") tickerSettings.moveCursor(dy)
    else if (root.destination === "diagnostics") diagnostics.moveCursor(dy)
    else root.displayCursor = Math.max(0, Math.min(1, root.displayCursor + dy))
    root.deferCallback(root.ensureCursorVisible)
  }

  function activateCursor() {
    if (!root.contentFocused) {
      root.selectDestination(root.destinations[root.sectionCursor].id)
      return
    }
    if (root.destination === "sports") sportsSettings.activateCursor()
    else if (root.destination === "teams") favoriteTeams.activateCursor()
    else if (root.destination === "notifications") notificationSettings.activateCursor()
    else if (root.destination === "ticker") tickerSettings.activateCursor()
    else if (root.destination === "diagnostics") diagnostics.activateCursor()
    else {
      var toggle = root.displayCursor === 0 ? spoilerToggle : oddsToggle
      if (toggle.enabled) toggle.clicked()
    }
  }

  function reorderFavorite(delta) {
    if (root.canReorderFavorite) favoriteTeams.reorderCursor(delta)
  }

  function focusContent() {
    root.contentFocused = true
    if (root.destination === "teams" && !favoriteTeams.focusFavoriteReview()) favoriteTeams.focusSearch()
  }

  function ensureCursorVisible() {
    var content = root.destination === "teams" ? favoriteTeams
      : root.destination === "sports" ? sportsSettings
      : root.destination === "notifications" ? notificationSettings
      : root.destination === "ticker" ? tickerSettings
      : root.destination === "diagnostics" ? diagnostics
      : root.displayCursor === 0 ? spoilerToggle : oddsToggle
    var bounds = root.destination === "display" ? {top: 0, bottom: content.height} : content.cursorBounds()
    var origin = content.mapToItem(root, 0, 0)
    root.contentBoundsRequested(origin.y + bounds.top, origin.y + bounds.bottom)
  }

  function reset(destination) {
    root.displayCursor = 0
    diagnostics.cursorIndex = 0
    favoriteTeams.beginSession()
    root.destination = destination || "sports"
    root.sectionCursor = root.destinationIndex(root.destination)
    root.contentFocused = false
  }

  Component.onDestruction: LifecyclePolicy.invalidate(root.localCallbackOwner)

  Column {
    id: hubColumn
    width: parent.width
    spacing: Style.spacing.md

    Item {
      id: sectionTabBlock
      width: parent.width
      height: sectionTabs.height + sectionDivider.height

      Row {
        id: sectionTabs
        width: parent.width
        spacing: 0

        Repeater {
          model: root.destinations

          Button {
            id: tabButton
            required property var modelData
            required property int index
            width: sectionTabs.width / root.destinations.length
            text: modelData.shortLabel
            selected: root.destination === modelData.id
            foreground: root.destination === modelData.id ? visual.accent : visual.muted
            hasCursor: !root.contentFocused && root.sectionCursor === index
            focusable: true
            fontFamily: Typography.family
            fontSize: root.compact ? Commons.Style.font.bodySmall : visual.body
            horizontalPadding: Style.spacing.xs
            radius: 0
            color: activeFocus ? Style.focusFillFor(foreground, Commons.Color.accent)
              : hot ? Style.hoverFillFor(foreground, Commons.Color.accent) : "transparent"
            borderSpec: activeFocus ? Border.controlSpec("focus", foreground, Commons.Color.accent)
              : hasCursor ? Border.controlSpec("hover-cursor", foreground, Commons.Color.accent) : Border.none()
            onClicked: root.selectDestination(modelData.id)
            Accessible.name: modelData.label
            Accessible.role: Accessible.PageTab
            Accessible.selected: root.destination === modelData.id

            Rectangle {
              anchors.horizontalCenter: parent.horizontalCenter
              width: parent.width * 0.58
              anchors.bottom: parent.bottom
              height: Math.max(1, Style.normalBorderWidth)
              radius: 1
              color: root.destination === tabButton.modelData.id ? visual.accent : "transparent"
            }
          }
        }
      }

      Rectangle {
        id: sectionDivider
        y: sectionTabs.height
        width: parent.width
        height: Math.max(1, Style.normalBorderWidth)
        color: visual.line
      }
    }

    SportsSettings {
      id: sportsSettings
      width: hubColumn.width
      visible: root.destination === "sports"
      leagues: root.leagues
      settingsStore: root.settingsStore
      settingsRevision: root.settingsRevision
    }

    TeamPicker {
      id: favoriteTeams
      width: hubColumn.width
      visible: root.destination === "teams"
      teams: root.teams
      leagues: root.leagues
      settings: root.settingsStore
      settingsRevision: root.settingsRevision
      callbackOwner: root.callbackOwner
      imageStore: root.imageStore
      onEscapeRequested: root.escapeRequested()
      onBrowseRequested: {
        root.contentFocused = true
        root.contentFocusRequested()
      }
      onReviewLeaguesRequested: root.reviewLeagues()
    }

    SettingsView {
      id: notificationSettings
      width: hubColumn.width
      visible: root.destination === "notifications"
      settingsStore: root.settingsStore
      notificationService: root.notificationService
      teams: root.teams
      settingsRevision: root.settingsRevision
      clockNowMs: root.clockNowMs
      gameTimeFormat: root.gameTimeFormat
      onSnoozedChanged: if (visible && cursorIndex === snoozeCursor)
        root.deferCallback(root.ensureCursorVisible)
      onPickerClosed: root.contentFocusRequested()
    }

    TickerSettings {
      id: tickerSettings
      width: hubColumn.width
      visible: root.destination === "ticker"
      settingsStore: root.settingsStore
      settingsRevision: root.settingsRevision
    }

    SettingsToggle {
      id: spoilerToggle
      objectName: "spoilerModeToggle"
      width: hubColumn.width
      visible: root.destination === "display"
      enabled: root.settingsStore?.ready === true
      label: "Spoiler mode"
      description: "Hide scores and results. Reveal individual matchups in Game details."
      checked: root.settingsStore?.settings?.spoilerMode === true
      hasCursor: visible && root.contentFocused && root.displayCursor === 0
      onClicked: {
        root.displayCursor = 0
        root.settingsStore.setSpoilerMode(!checked)
      }
    }

    SettingsToggle {
      id: oddsToggle
      objectName: "bettingOddsToggle"
      width: hubColumn.width
      visible: root.destination === "display"
      enabled: root.settingsStore?.ready === true
      label: "Show betting odds"
      description: "Display betting lines, totals, and bookmaker names where available."
      checked: root.settingsStore?.settings?.hideBettingOdds !== true
      hasCursor: visible && root.contentFocused && root.displayCursor === 1
      onClicked: {
        root.displayCursor = 1
        root.settingsStore.setBettingOddsVisible(!checked)
      }
    }

    DiagnosticsView {
      id: diagnostics
      width: hubColumn.width
      visible: root.destination === "diagnostics"
      leagues: root.leagues
      enabledLeagues: root.settingsStore?.settings?.enabledLeagues || []
      fetchService: root.fetchService
      notificationService: root.notificationService
      clockNowMs: root.clockNowMs
      gameTimeFormat: root.gameTimeFormat
      contentFocused: root.contentFocused
      onContentFocusRequested: root.contentFocusRequested()
    }
  }
}
