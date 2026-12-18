pragma ComponentBehavior: Bound

import QtQuick
import qs.Commons as Commons
import "../model/DateModel.js" as DateModel
import "../model/DiagnosticsPresentation.js" as DiagnosticsPresentation
import "../model/GameTime.js" as GameTime
import "../model/TransportOutcome.js" as TransportOutcome
import "../model/UiTypography.js" as Typography

Item {
  id: root
  objectName: "diagnosticsView"

  required property var leagues
  required property var enabledLeagues
  required property var fetchService
  required property var notificationService
  required property double clockNowMs
  required property string gameTimeFormat
  property bool contentFocused: false
  property int cursorIndex: 0

  readonly property var rows: root.visible ? DiagnosticsPresentation.scoreboardRows(root.leagues,
    root.enabledLeagues, root.fetchService?.leagueStates || [], root.fetchService?.transportState,
    root.clockNowMs, TransportOutcome.remaining) : []
  readonly property string testStatus: root.notificationService?.testNotificationStatus || ""

  signal contentFocusRequested()

  PresentationTokens { id: visual }

  implicitHeight: content.implicitHeight
  height: visible ? implicitHeight : 0

  function timestamp(value) {
    var date = new Date(value)
    return GameTime.dateLabel(date) + " · " + GameTime.format(date.toISOString(), root.gameTimeFormat)
  }

  function moveCursor(delta) {
    root.cursorIndex = Math.max(0, Math.min(root.rows.length, root.cursorIndex + delta))
  }

  onRowsChanged: root.moveCursor(0)

  function activateCursor() {
    if (root.cursorIndex === 0 && preview.enabled) root.notificationService.sendTestNotification()
  }

  function cursorBounds() {
    var item = root.cursorIndex === 0 ? previewArea : scoreboardRows.itemAt(root.cursorIndex - 1)
    return item ? {top: item.y, bottom: item.y + item.height} : {top: 0, bottom: 0}
  }

  Column {
    id: content
    width: root.width
    spacing: Commons.Style.spacing.md

    Column {
      id: previewArea
      width: parent.width
      spacing: Commons.Style.spacing.xs

      SemanticActionButton {
        id: preview
        objectName: "diagnosticTestNotification"
        width: previewArea.width
        height: implicitHeight
        text: "Send test notification"
        textFontSize: Commons.Style.font.bodySmall
        enabled: typeof root.notificationService?.sendTestNotification === "function"
          && root.testStatus !== "sending" && root.testStatus !== "queued"
        hasCursor: root.contentFocused && root.cursorIndex === 0
        onClicked: {
          root.cursorIndex = 0
          root.contentFocusRequested()
          root.activateCursor()
        }
        Accessible.name: text
      }

      Text {
        objectName: "diagnosticNotificationOutcome"
        width: previewArea.width
        text: DiagnosticsPresentation.testNotificationLabel(root.testStatus)
        visible: text !== ""
        textFormat: Text.PlainText
        wrapMode: Text.WordWrap
        color: visual.muted
        font.family: Typography.family
        font.pixelSize: Commons.Style.font.bodySmall
      }
    }

    Text {
      width: parent.width
      text: !root.rows.length ? "No sports or leagues are enabled."
        : DateModel.isDateKey(root.fetchService?.selectedDateKey)
          ? "Score updates · " + GameTime.dayLabel(root.fetchService.selectedDateKey, false) : "Score updates"
      textFormat: Text.PlainText
      wrapMode: Text.WordWrap
      color: visual.ink
      font.family: Typography.family
      font.pixelSize: Commons.Style.font.body
      font.weight: Font.DemiBold
    }

    Repeater {
      id: scoreboardRows
      model: root.rows

      Rectangle {
        id: row
        required property var modelData
        required property int index
        width: content.width
        height: labels.implicitHeight + Commons.Style.spacing.md * 2
        radius: visual.radius
        color: visual.surface
        border.width: root.contentFocused && root.cursorIndex === index + 1 ? 1 : 0
        border.color: visual.accent

        Column {
          id: labels
          anchors.left: parent.left
          anchors.right: parent.right
          anchors.top: parent.top
          anchors.margins: Commons.Style.spacing.md
          spacing: Commons.Style.spacing.xs

          Text {
            width: labels.width
            text: row.modelData.label
            textFormat: Text.PlainText
            wrapMode: Text.WordWrap
            color: visual.ink
            font.family: Typography.family
            font.pixelSize: Commons.Style.font.body
            font.weight: Font.DemiBold
          }

          Text {
            width: labels.width
            text: row.modelData.status
            textFormat: Text.PlainText
            wrapMode: Text.WordWrap
            color: visual.ink
            font.family: Typography.family
            font.pixelSize: Commons.Style.font.bodySmall
          }

          Text {
            width: labels.width
            text: isFinite(Date.parse(row.modelData.lastSuccessAt))
              ? "Last successful update " + root.timestamp(row.modelData.lastSuccessAt) : "No successful update yet"
            textFormat: Text.PlainText
            wrapMode: Text.WordWrap
            color: visual.muted
            font.family: Typography.family
            font.pixelSize: Commons.Style.font.bodySmall
          }

          Text {
            width: labels.width
            visible: row.modelData.retryAtMs > 0
            text: visible ? "Retry eligible after " + root.timestamp(row.modelData.retryAtMs) : ""
            textFormat: Text.PlainText
            wrapMode: Text.WordWrap
            color: visual.muted
            font.family: Typography.family
            font.pixelSize: Commons.Style.font.bodySmall
          }
        }
      }
    }
  }
}
