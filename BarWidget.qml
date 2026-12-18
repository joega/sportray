import QtQuick
import Quickshell
import Quickshell.Hyprland
import qs.Commons
import qs.Ui
import "model/BarPresentation.js" as BarPresentation
import "model/GameTime.js" as GameTime
import "model/BarPlacement.js" as BarPlacement
import "model/CountdownProjectionPolicy.js" as CountdownProjectionPolicy
import "model/Iconography.js" as Iconography
import "services" as Services
import "components"

BarWidget {
  id: root
  moduleName: "io.github.joega.sportray"

  readonly property var barPresentation: BarPresentation.build({
    mode: BarPresentation.modeForBar(root.bar),
    spoilerMode: root.hideAmbientScores,
    state: panelLoader.item ? panelLoader.item.barState : null,
    countdown: root.barCountdownProjection,
    games: panelLoader.item ? panelLoader.item.normalizedGames : [],
    favoriteTeamIds: panelLoader.item ? panelLoader.item.favoriteTeamIds : [],
    fullText: panelLoader.item ? panelLoader.item.barScoreText : "",
    tooltipText: panelLoader.item ? panelLoader.item.barTooltipText : "",
    liveFavorite: panelLoader.item ? panelLoader.item.barHasLiveFavorite : false,
    loading: panelLoader.item && panelLoader.item.fetchService
      ? panelLoader.item.fetchService.loading : false,
    hasData: panelLoader.item && panelLoader.item.fetchService
      ? panelLoader.item.fetchService.hasData : false,
    errorCode: panelLoader.item && panelLoader.item.fetchService
      ? panelLoader.item.fetchService.errorCode : ""
  })
  readonly property var barCountdownProjection: !root.hideAmbientScores && panelLoader.item
    ? CountdownProjectionPolicy.project({
        todayDateKey: panelLoader.item.ambientTodayDateKey,
        selectedDateKey: panelLoader.item.selectedDateKey,
        nowMs: panelLoader.item.ambientNowMs,
        favoriteTeamIds: panelLoader.item.favoriteTeamIds,
        hasData: panelLoader.item.hasData,
        errorCode: panelLoader.item.fetchService
          ? panelLoader.item.fetchService.errorCode : "",
        game: panelLoader.item.barState
          && panelLoader.item.barState.kind === "favorite-upcoming"
          ? panelLoader.item.barState.game : null
      }) : null
  readonly property string barIconName: !root.hideAmbientScores && panelLoader.item && panelLoader.item.barIconName
    ? panelLoader.item.barIconName : "soccerField"
  readonly property string barTooltipText: root.barPresentation.tooltipText || "Sportray"
  readonly property string barLabelText: root.barPresentation.label || ""
  readonly property bool fullMode: root.barPresentation.mode === "full"
  readonly property bool barHasLiveFavorite: root.barPresentation.hasLiveFavorite === true
  readonly property bool barHasUpcomingFavorite: root.barPresentation.hasUpcomingFavorite === true
  readonly property bool opened: panelLoader.item ? panelLoader.item.opened === true : false
  readonly property bool notificationPanelReady: !!panelLoader.item && root.notificationScreenName !== ""
  readonly property string notificationScreenName: {
    var window = fullButton.QsWindow.window
    return window && window.screen ? window.screen.name : ""
  }
  readonly property bool popoutSwitchClosing: panelLoader.item
    ? panelLoader.item.popoutSwitchClosing === true : false

  property string serviceToken: ""
  readonly property var sharedService: Services.SportrayService
  readonly property var settingsStore: root.sharedService.settingsStore
  // Hold ambient results until the existing preference has been loaded.
  readonly property bool hideAmbientScores: root.settingsStore?.ready !== true
    || root.settingsStore?.settings?.spoilerMode === true
  readonly property var tickerSettings: root.settingsStore && root.settingsStore.settings
    ? root.settingsStore.settings.ticker : ({enabled: true, position: "bottom", speed: "normal"})
  // Horizontal panels follow the configured bar region while anchoring to the
  // real button, whose item tree lets KeyboardPanel resolve the correct screen
  // and overlay layer.
  readonly property string barRegion: BarPlacement.regionForLayout(
    root.bar ? root.bar.layoutConfig : null, root.moduleName)
  readonly property var tickerGames: root.sharedService ? root.sharedService.ambientGames : []
  readonly property string tickerState: root.sharedService
    ? root.sharedService.ambientTickerState : "empty"
  readonly property var tickerReservation: ticketOverlay.visible
    ? {position: ticketOverlay.tickerPosition, height: ticketOverlay.implicitHeight} : null

  TicketOverlay {
    id: ticketOverlay
    gameTimeFormat: GameTime.forBar(root.bar?.layoutConfig,
      root.bar?.vertical === true, Qt.locale().timeFormat(Locale.ShortFormat))
    bar: root.bar
    targetScreen: fullButton.QsWindow.window ? fullButton.QsWindow.window.screen : null
    hostWidget: root
    games: root.tickerGames
    favoriteTeamIds: panelLoader.item ? panelLoader.item.favoriteTeamIds : []
    tickerState: root.tickerState
    spoilerMode: root.hideAmbientScores
    nowMs: root.sharedService ? root.sharedService.nowMs : Date.now()
    tickerEnabled: root.tickerSettings.enabled !== false
    tickerPosition: root.tickerSettings.position || "bottom"
    tickerSpeed: root.tickerSettings.speed || "normal"
    imageStore: root.sharedService ? root.sharedService.logoImageStore : null
  }

  readonly property string barPosition: root.bar ? String(root.bar.position || "") : ""
  // A wide panel opened from the right bar section should use the screen edge
  // as its horizontal anchor, rather than the first icon in that section.
  // Keep the normal trigger anchor for left/center sections and vertical bars.
  readonly property var panelAnchorItem: root.bar && BarPlacement.usesRightEdgeAnchor(
    root.barRegion, root.bar.vertical)
    ? rightEdgeAnchor : (root.fullMode ? fullButton : compactButton)

  function injectPanel() {
    var target = panelLoader.item
    if (!target) return
    if ("bar" in target) target.bar = root.bar
    if ("service" in target) target.service = root.sharedService
    if ("settingsStore" in target) target.settingsStore = root.settingsStore
    if ("barRegion" in target) target.barRegion = root.barRegion
    if ("anchorItem" in target) target.anchorItem = root.panelAnchorItem
    if ("hostWidget" in target) target.hostWidget = root
  }

  function open() {
    if (panelLoader.item) panelLoader.item.open()
  }

  function openGameFromNotification(target) {
    if (!root.notificationPanelReady || !root.bar || typeof root.bar.moduleWidgets !== "function") return
    var widgets = root.bar.moduleWidgets(root.moduleName).filter(function(widget) {
      return widget && widget.notificationPanelReady
    })
    var focused = Hyprland.focusedMonitor
    var destination = widgets.find(function(widget) { return widget.opened })
      || widgets.find(function(widget) { return focused && widget.notificationScreenName === focused.name })
      || widgets[0]
    if (destination === root) panelLoader.item.openNotificationGame(target)
  }

  Connections {
    target: root.sharedService.notificationService
    function onGameActionRequested(target) { root.openGameFromNotification(target) }
  }

  function close() {
    if (panelLoader.item) panelLoader.item.close()
  }

  function togglePanel() {
    if (panelLoader.item) panelLoader.item.toggle()
  }

  function closeForPopoutSwitch() {
    if (panelLoader.item) panelLoader.item.closeForPopoutSwitch()
  }

  implicitWidth: root.fullMode ? fullButton.implicitWidth : compactButton.implicitWidth
  implicitHeight: root.fullMode ? fullButton.implicitHeight : compactButton.implicitHeight

  onBarChanged: injectPanel()
  onSettingsChanged: injectPanel()
  onBarRegionChanged: injectPanel()
  onBarPositionChanged: injectPanel()
  onPanelAnchorItemChanged: injectPanel()

  TransformWatcher {
    id: panelAnchorWatcher
    a: fullButton.QsWindow.window ? fullButton.QsWindow.window.contentItem : null
    b: fullButton
  }

  // KeyboardPanel positions the card from the supplied item's center. This
  // one-pixel proxy at the bar window's right edge makes its existing clamp
  // produce a flush right edge without a host-specific alignment property.
  Item {
    id: rightEdgeAnchor
    visible: false
    width: 1
    height: root.height
    x: {
      panelAnchorWatcher.transform
      var window = fullButton.QsWindow.window
      if (!window || !window.contentItem) return root.width
      var position = fullButton.mapToItem(window.contentItem, 0, 0)
      return window.width - position.x
    }
  }

  Component.onCompleted: {
    root.serviceToken = root.sharedService.acquireWidget()
    root.injectPanel()
  }

  Component.onDestruction: {
    // Destroy views before their shared workers, including their panel context.
    panelLoader.active = false
    root.sharedService.releaseWidget(root.serviceToken)
  }

  Loader {
    id: panelLoader
    active: root.serviceToken !== ""
    source: Qt.resolvedUrl("Panel.qml")
    visible: false
    onLoaded: {
      root.injectPanel()
    }
  }

  BarIconButton {
    id: compactButton
    anchors.fill: parent
    bar: root.bar
    text: Iconography.displayText(root.barIconName, compactButton.fontFamily)
    tooltipText: root.barTooltipText
    onTooltipTextChanged: if (root.hideAmbientScores && tooltipHovered && root.bar)
      root.bar.showTooltip(compactButton, tooltipText)
    Accessible.name: root.barTooltipText
    Accessible.role: Accessible.Button
    visible: !root.fullMode

    Rectangle {
      anchors.top: parent.top
      anchors.right: parent.right
      anchors.topMargin: Style.space(3)
      anchors.rightMargin: Style.space(3)
      width: Style.space(5)
      height: width
      radius: width / 2
      color: root.barHasLiveFavorite ? Color.urgent : Color.accent
      visible: root.barHasLiveFavorite || root.barHasUpcomingFavorite
      Accessible.ignored: true
    }

    onPressed: function(buttonId) {
      if (buttonId === Qt.LeftButton) root.togglePanel()
    }

  }

  BarIconButton {
    id: fullButton
    anchors.fill: parent
    bar: root.bar
    text: Iconography.displayText(root.barIconName, fullButton.fontFamily)
    tooltipText: root.barTooltipText
    onTooltipTextChanged: if (root.hideAmbientScores && tooltipHovered && root.bar)
      root.bar.showTooltip(fullButton, tooltipText)
    Accessible.name: root.barTooltipText
    Accessible.role: Accessible.Button
    visible: root.fullMode

    Rectangle {
      anchors.top: parent.top
      anchors.right: parent.right
      anchors.topMargin: Style.space(3)
      anchors.rightMargin: Style.space(3)
      width: Style.space(5)
      height: width
      radius: width / 2
      color: root.barHasLiveFavorite ? Color.urgent : Color.accent
      visible: root.barHasLiveFavorite || root.barHasUpcomingFavorite
      Accessible.ignored: true
    }

    onPressed: function(buttonId) {
      if (buttonId === Qt.LeftButton) root.togglePanel()
    }
  }
}
