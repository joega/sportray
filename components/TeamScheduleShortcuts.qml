import QtQuick
import qs.Commons as Commons

// Explicit navigation from a selected Following team, independent of its
// loaded-day games. The panel owns admission, requests, and return context.
FocusScope {
  id: root
  property string teamName: "Selected team"
  readonly property bool inputActive: root.visible && root.enabled && root.activeFocus
  signal viewRequested(string viewId)
  signal exitRequested()
  signal teamsFocusRequested()
  signal panelSwitchRequested(int direction)
  signal helpRequested()
  implicitHeight: actions.implicitHeight

  function focusView(viewId) {
    if (!root.visible || !root.enabled) return
    if (viewId === "results") resultsButton.forceActiveFocus()
    else upcomingButton.forceActiveFocus()
  }

  Keys.onLeftPressed: root.focusView("upcoming")
  Keys.onRightPressed: root.focusView("results")
  Keys.onUpPressed: root.teamsFocusRequested()
  Keys.onDownPressed: root.exitRequested()
  Keys.onEscapePressed: root.exitRequested()
  Keys.onTabPressed: root.panelSwitchRequested(1)
  Keys.onBacktabPressed: root.panelSwitchRequested(-1)
  Keys.onPressed: function(event) {
    if (event.text === "?") { root.helpRequested(); event.accepted = true }
    else if (event.key === Qt.Key_B) { root.teamsFocusRequested(); event.accepted = true }
  }

  Flow {
    id: actions
    width: parent.width
    spacing: Commons.Style.spacing.sm
    SemanticActionButton {
      id: upcomingButton
      objectName: "followingUpcoming"
      width: Math.min(implicitWidth, actions.width)
      text: "Upcoming →"
      textFontSize: Commons.Style.font.bodySmall
      tooltipText: "Open " + root.teamName + " upcoming schedule"
      bordered: true
      focusable: true
      Keys.onTabPressed: root.panelSwitchRequested(1)
      Keys.onBacktabPressed: root.panelSwitchRequested(-1)
      onClicked: root.viewRequested("upcoming")
      Accessible.name: "Open " + root.teamName + " upcoming schedule"
      Accessible.role: Accessible.Button
    }
    SemanticActionButton {
      id: resultsButton
      objectName: "followingResults"
      width: Math.min(implicitWidth, actions.width)
      text: "Recent results →"
      textFontSize: Commons.Style.font.bodySmall
      tooltipText: "Open " + root.teamName + " recent results"
      bordered: true
      focusable: true
      Keys.onTabPressed: root.panelSwitchRequested(1)
      Keys.onBacktabPressed: root.panelSwitchRequested(-1)
      onClicked: root.viewRequested("results")
      Accessible.name: "Open " + root.teamName + " recent results"
      Accessible.role: Accessible.Button
    }
  }
}
