pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls as QQC
import qs.Commons as Commons
import "../model/UiTypography.js" as Typography

// Canonical team navigation. The caller owns selection, requests and preferences.
FocusScope {
  id: root
  property var teams: []
  property string allTeamsLabel: "All teams"
  property bool nativeTabNavigation: false
  property bool downToControls: false
  property string selectedTeamId: ""
  property var imageStore: null
  property var teamLogos: ({})
  readonly property var options: [{id: "", label: root.allTeamsLabel, logoUrl: "", enabled: true}].concat(root.teams)
  readonly property bool inputActive: root.activeFocus && root.visible
  property int layoutRevision: 0
  readonly property real naturalContentWidth: {
    var revision = root.layoutRevision
    var total = Math.max(0, tabs.count - 1) * tabRow.spacing
    for (var i = 0; i < tabs.count; i++) {
      var item = tabs.itemAt(i)
      if (item) total += item.naturalWidth
    }
    return total
  }
  readonly property bool overflowing: root.naturalContentWidth > root.width + 1
  signal teamSelected(string teamId)
  signal exitRequested()
  signal panelSwitchRequested(int direction)
  signal controlNavigationRequested(int direction)
  signal helpRequested()
  implicitHeight: Commons.Style.space(42)
  clip: true
  Accessible.role: Accessible.PageTabList
  Accessible.name: "Favorite teams"
  PresentationTokens { id: visual }

  function reveal(item) {
    if (!item) return
    rail.contentX = Math.max(0, Math.min(Math.max(0, rail.contentWidth - rail.width),
      item.x < rail.contentX ? item.x : item.x + item.width > rail.contentX + rail.width
        ? item.x + item.width - rail.width : rail.contentX))
  }
  function focusSelected() {
    var item = root.selectedTab()
    if (item) { item.forceActiveFocus(); root.reveal(item) }
  }
  function selectedTab() {
    for (var i = 0; i < tabs.count; i++) {
      var item = tabs.itemAt(i)
      if (item && item.teamId === root.selectedTeamId) return item
    }
    return null
  }
  function scrollRail(direction) {
    rail.contentX = Math.max(0, Math.min(Math.max(0, rail.contentWidth - rail.width),
      rail.contentX + (direction < 0 ? -1 : 1) * Math.max(1, rail.width * 0.8)))
  }
  function handleTab(event, direction) {
    if (root.nativeTabNavigation) root.controlNavigationRequested(direction)
    else root.panelSwitchRequested(direction)
  }
  function moveSelection(delta) {
    if (!root.options.length) return
    var index = root.options.findIndex(function(option) { return option.id === root.selectedTeamId })
    index = Math.max(0, Math.min(root.options.length - 1, index + delta))
    root.teamSelected(root.options[index].id)
    root.focusSelected()
  }
  Keys.onLeftPressed: root.moveSelection(-1)
  Keys.onRightPressed: root.moveSelection(1)
  Keys.onDownPressed: {
    if (root.downToControls) root.controlNavigationRequested(1)
    else root.exitRequested()
  }
  Keys.onUpPressed: root.exitRequested()
  Keys.onEscapePressed: root.exitRequested()
  Keys.onTabPressed: function(event) { root.handleTab(event, 1) }
  Keys.onBacktabPressed: function(event) { root.handleTab(event, -1) }
  Keys.onPressed: function(event) {
    if (event.text === "?") { root.helpRequested(); event.accepted = true }
  }
  onSelectedTeamIdChanged: root.reveal(root.selectedTab())

  Rectangle { anchors.bottom: parent.bottom; width: parent.width; height: 1; color: visual.line }
  SemanticActionButton {
    id: previousTeams
    objectName: "previousTeams"
    anchors.left: parent.left
    anchors.verticalCenter: parent.verticalCenter
    size: Commons.Style.space(28)
    visible: root.overflowing
    enabled: rail.contentX > 1
    iconName: "chevronLeft"
    tooltipText: "Scroll teams left"
    onClicked: root.scrollRail(-1)
  }
  SemanticActionButton {
    id: nextTeams
    objectName: "nextTeams"
    anchors.right: parent.right
    anchors.verticalCenter: parent.verticalCenter
    size: Commons.Style.space(28)
    visible: root.overflowing
    enabled: rail.contentX + rail.width < rail.contentWidth - 1
    iconName: "chevronRight"
    tooltipText: "Scroll teams right"
    onClicked: root.scrollRail(1)
  }
  Flickable {
    id: rail
    objectName: "teamRailViewport"
    anchors.fill: parent
    anchors.leftMargin: root.overflowing ? previousTeams.width + Commons.Style.spacing.xxs : 0
    anchors.rightMargin: root.overflowing ? nextTeams.width + Commons.Style.spacing.xxs : 0
    contentWidth: tabRow.width
    contentHeight: height
    boundsBehavior: Flickable.StopAtBounds
    flickableDirection: Flickable.HorizontalFlick
    clip: true
    onWidthChanged: root.reveal(root.selectedTab())
    onContentWidthChanged: root.reveal(root.selectedTab())
    QQC.ScrollBar.horizontal: QQC.ScrollBar { policy: QQC.ScrollBar.AsNeeded }
    Row {
      id: tabRow
      height: rail.height
      spacing: Commons.Style.space(8)
      // Newly created delegates share the default position until layout.
      // Wait for real positions so the store only sees visible favorites.
      onPositioningComplete: {
        for (var i = 0; i < tabs.count; i++) {
          var tabItem = tabs.itemAt(i)
          if (tabItem) tabItem.positioned = true
        }
      }
      Repeater {
        id: tabs
        model: root.options
        onItemAdded: root.layoutRevision++
        onItemRemoved: root.layoutRevision++
        Item {
          id: tab
          required property var modelData
          readonly property string teamId: modelData.id
          readonly property bool current: teamId === root.selectedTeamId
          property bool positioned: false
          readonly property bool logoInView: root.visible && positioned && rail.width > 0
            && x < rail.contentX + rail.width && x + width > rail.contentX
          readonly property real naturalWidth: Math.max(Commons.Style.space(88), label.implicitWidth
            + (teamId ? Commons.Style.space(22) + Commons.Style.space(6) : 0) + Commons.Style.space(16))
          width: Math.min(rail.width, naturalWidth)
          height: tabRow.height
          activeFocusOnTab: !root.nativeTabNavigation || current || activeFocus
          Accessible.role: Accessible.PageTab
          Accessible.name: modelData.label
          Accessible.selected: current
          Accessible.onPressAction: root.teamSelected(tab.teamId)
          Keys.onReturnPressed: root.teamSelected(tab.teamId)
          Keys.onEnterPressed: root.teamSelected(tab.teamId)
          Keys.onSpacePressed: root.teamSelected(tab.teamId)
          Keys.onTabPressed: function(event) { root.handleTab(event, 1) }
          Keys.onBacktabPressed: function(event) { root.handleTab(event, -1) }
          onActiveFocusChanged: if (activeFocus) root.reveal(tab)
          Rectangle {
            anchors.fill: parent
            anchors.bottomMargin: Commons.Style.space(4)
            radius: Commons.Style.cornerRadius
            color: tab.activeFocus ? Qt.alpha(visual.accent, 0.12)
              : pointer.containsMouse ? Qt.alpha(visual.ink, 0.05) : "transparent"
            border.width: tab.activeFocus ? 1 : 0
            border.color: visual.accent
          }
          Image {
            id: logo
            objectName: "teamTabLogo"
            x: Commons.Style.space(8)
            anchors.verticalCenter: parent.verticalCenter
            width: tab.teamId ? Commons.Style.space(22) : 0
            height: width
            readonly property string logoUrl: tab.modelData.logoUrl || root.teamLogos[tab.teamId] || ""
            source: tab.logoInView && root.imageStore && logoUrl ? root.imageStore.sourceFor(logoUrl) : ""
            sourceSize: Qt.size(width * 2, height * 2)
            fillMode: Image.PreserveAspectFit
            asynchronous: true
            visible: status === Image.Ready
          }
          Text {
            anchors.fill: logo
            visible: tab.teamId !== "" && !logo.visible
            text: tab.modelData.abbreviation || ""
            textFormat: Text.PlainText
            horizontalAlignment: Text.AlignHCenter
            verticalAlignment: Text.AlignVCenter
            color: visual.muted
            font.family: Typography.family
            font.pixelSize: Commons.Style.font.caption
            fontSizeMode: Text.HorizontalFit
            minimumPixelSize: 7
            Accessible.ignored: true
          }
          Text {
            id: label
            x: tab.teamId ? logo.x + logo.width + Commons.Style.space(6) : Commons.Style.space(8)
            width: parent.width - x - Commons.Style.space(8)
            anchors.verticalCenter: parent.verticalCenter
            text: tab.modelData.label
            textFormat: Text.PlainText
            font.family: Typography.family
            font.pixelSize: Commons.Style.font.body
            font.bold: tab.current
            color: tab.current ? visual.ink : visual.muted
            elide: Text.ElideRight
          }
          Rectangle {
            anchors.bottom: parent.bottom
            width: parent.width
            height: Commons.Style.space(3)
            color: visual.accent
            visible: tab.current
          }
          MouseArea {
            id: pointer
            anchors.fill: parent
            hoverEnabled: true
            cursorShape: Qt.PointingHandCursor
            onClicked: {
              tab.forceActiveFocus()
              root.teamSelected(tab.teamId)
            }
          }
        }
      }
    }
  }
}
