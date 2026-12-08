import QtQuick
import qs.Commons as Commons
import "../model/UiTypography.js" as Typography
import "../model/UiContrast.js" as Contrast

// Passive result marker. The containing card owns the accessible description
// and all input; a badge never creates another action or focus stop.
Rectangle {
  id: root
  property var outcome: null
  property bool retained: false
  property color surface: visual.surface
  readonly property color tone: root.retained ? visual.muted
    : root.outcome && root.outcome.kind === "loss" ? Commons.Color.urgent : Commons.Color.accent
  readonly property color labelColor: Contrast.foreground(root.tone, visual.ink, root.color)
  visible: root.outcome !== null
  implicitHeight: Math.max(Commons.Style.space(18), label.implicitHeight + Commons.Style.space(4))
  implicitWidth: Math.max(implicitHeight, label.implicitWidth + Commons.Style.space(8))
  width: implicitWidth
  height: implicitHeight
  radius: height / 2
  color: Qt.tint(root.surface, Qt.alpha(root.tone, root.retained ? 0.08 : 0.12))
  border.width: 1
  border.color: Qt.alpha(root.tone, 0.2)
  Accessible.ignored: true
  PresentationTokens { id: visual }
  Text {
    id: label
    objectName: "outcomeBadgeText"
    anchors.centerIn: parent
    text: root.outcome ? root.outcome.shortLabel : ""
    textFormat: Text.PlainText
    Accessible.ignored: true
    font.family: Typography.family
    font.pixelSize: Commons.Style.font.caption
    font.weight: Font.DemiBold
    color: root.labelColor
  }
}
