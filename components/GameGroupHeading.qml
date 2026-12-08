import QtQuick
import qs.Commons as Commons
import "../model/UiTypography.js" as Typography

// Quiet list structure. An Item owns the measured text height so virtual
// delegates can wrap labels without a QQuickText height dependency loop.
Item {
  id: root
  property alias text: label.text
  objectName: "gameGroupHeading"
  implicitHeight: label.implicitHeight
  height: implicitHeight
  Accessible.role: Accessible.Heading
  Accessible.name: root.text
  PresentationTokens { id: visual }
  Text {
    id: label
    objectName: "gameGroupLabel"
    width: parent.width
    textFormat: Text.PlainText
    color: visual.muted
    font.family: Typography.family
    font.pixelSize: Commons.Style.font.bodySmall
    font.weight: Font.DemiBold
    wrapMode: Text.Wrap
    Accessible.ignored: true
  }
}
