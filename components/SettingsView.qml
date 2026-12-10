import QtQuick
import "../model/UiTypography.js" as Typography
import "../model/SettingsModel.js" as SettingsModel
import qs.Commons
import qs.Commons as Commons
import qs.Ui

Item {
  id: root
  PresentationTokens { id: visual }

  required property var settingsStore
  required property var notificationService
  property int settingsRevision: 0
  property int cursorIndex: 0
  property double nowMs: Date.now()
  readonly property double snoozeUntil: SettingsModel.notificationSnoozeUntil(root.settingsStore?.settings)
  readonly property bool snoozed: root.snoozeUntil > root.nowMs
  readonly property bool snoozeAvailable: root.settingsStore?.ready === true
    && (root.snoozed || root.isEnabled("enabled"))
  readonly property var leadOptions: SettingsModel.PREGAME_REMINDER_LEAD_OPTIONS
  readonly property int leadMinutes: SettingsModel.pregameReminderLeadMinutes(root.settingsStore?.settings)
  readonly property int leadCursor: root.preferenceOptions.length
  readonly property int snoozeCursor: root.leadCursor + 1
  readonly property int previewCursor: root.snoozeCursor + (root.snoozeAvailable ? 1 : 0)

  readonly property var preferenceOptions: [
    {key: "enabled", label: "Notifications", description: "Allow Sportray to send desktop notifications."},
    {key: "gameStart", label: "Game starts", description: "When a favorite or watched game goes live."},
    {key: "scoreChange", label: "Score changes", description: "When a favorite or watched game score changes."},
    {key: "gameFinal", label: "Game finals", description: "When a favorite or watched game ends."},
    {key: "pregameReminder", label: "Pregame reminders", description: "Before a favorite or watched game starts."},
    {key: "closeGame", label: "Close-game alerts", description: "When a favorite or watched game is within one score."}
  ]

  implicitHeight: settingsColumn.implicitHeight
  height: visible ? implicitHeight : 0
  width: parent ? parent.width : implicitWidth

  onSnoozeUntilChanged: root.nowMs = Date.now()
  onVisibleChanged: if (root.visible) root.nowMs = Date.now()
  onPreviewCursorChanged: root.cursorIndex = Math.min(root.cursorIndex, root.previewCursor)

  Timer {
    running: root.visible && root.snoozed
    interval: Math.max(1, Math.min(60000, root.snoozeUntil - root.nowMs))
    repeat: true
    onTriggered: root.nowMs = Date.now()
  }

  function notificationSettings() {
    var revision = root.settingsRevision
    if (!root.settingsStore || !root.settingsStore.settings)
      return null
    return root.settingsStore.settings.notifications || null
  }

  function isEnabled(key) {
    var notifications = root.notificationSettings()
    return notifications !== null && notifications[key] === true
  }

  function moveCursor(delta) {
    root.cursorIndex = Math.max(0, Math.min(root.previewCursor, root.cursorIndex + delta))
  }

  function cursorBounds() {
    var item = preferenceRepeater.itemAt(root.cursorIndex)
    if (root.cursorIndex === root.previewCursor) item = testNotificationButton
    else if (root.cursorIndex === root.snoozeCursor) item = snoozeControls
    else if (root.cursorIndex === root.leadCursor) item = leadControls
    if (!item) return {top: 0, bottom: 0}
    var point = item.mapToItem(root, 0, 0)
    return {top: point.y, bottom: point.y + item.height}
  }

  function activateCursor() {
    if (root.cursorIndex === root.previewCursor) {
      root.sendTestNotification()
      return
    }
    if (root.cursorIndex === root.snoozeCursor) {
      root.toggleSnooze()
      return
    }
    if (root.cursorIndex === root.leadCursor) {
      var next = (root.leadOptions.indexOf(root.leadMinutes) + 1) % root.leadOptions.length
      root.selectLeadMinutes(root.leadOptions[next])
      return
    }
    var option = root.preferenceOptions[root.cursorIndex]
    if (option && root.settingsStore && typeof root.settingsStore.toggleNotification === "function")
      root.settingsStore.toggleNotification(option.key)
  }

  function toggle(key) {
    if (root.settingsStore && typeof root.settingsStore.toggleNotification === "function")
      root.settingsStore.toggleNotification(key)
  }

  function sendTestNotification() {
    if (root.notificationService
        && typeof root.notificationService.sendTestNotification === "function")
      root.notificationService.sendTestNotification()
  }

  function toggleSnooze() {
    root.nowMs = Date.now()
    if (!root.snoozeAvailable) return
    if (root.snoozed) root.settingsStore.resumeNotifications()
    else root.settingsStore.snoozeNotifications()
  }

  function selectLeadMinutes(minutes) {
    if (root.settingsStore?.ready !== true) return
    root.cursorIndex = root.leadCursor
    root.settingsStore.setPregameReminderLeadMinutes(minutes)
  }

  Column {
    id: settingsColumn
    width: parent.width
    spacing: Style.spacing.sm

    Text {
      textFormat: Text.PlainText
      width: parent.width
      text: "Alerts for your favorite teams and watched games."
      color: visual.muted
      font.family: Typography.family
      font.pixelSize: Style.font.bodySmall
      wrapMode: Text.WordWrap
    }

    Repeater {
      id: preferenceRepeater
      model: root.preferenceOptions

      delegate: SettingsToggle {
        required property var modelData
        required property int index
        width: settingsColumn.width
        label: modelData.label
        description: modelData.description
        checked: root.isEnabled(modelData.key)
        hasCursor: index === root.cursorIndex
        onClicked: root.toggle(modelData.key)
      }
    }

    Column {
      id: leadControls
      width: settingsColumn.width
      spacing: Style.spacing.xs

      Text {
        width: parent.width
        text: "Pregame reminder lead time"
        textFormat: Text.PlainText
        color: visual.ink
        font.family: Typography.family
        font.pixelSize: Style.font.bodySmall
        font.bold: true
        wrapMode: Text.WordWrap
      }

      Row {
        id: leadChoices
        width: parent.width
        spacing: Style.spacing.xs

        Repeater {
          model: root.leadOptions

          Button {
            required property int modelData
            width: (leadChoices.width - leadChoices.spacing * (root.leadOptions.length - 1)) / root.leadOptions.length
            text: modelData + " min"
            fontFamily: Typography.family
            fontSize: Style.font.bodySmall
            selected: root.leadMinutes === modelData
            foreground: selected ? visual.accent : visual.ink
            hasCursor: root.cursorIndex === root.leadCursor && selected
            focusable: true
            onClicked: root.selectLeadMinutes(modelData)
            Accessible.name: "Remind " + modelData + " minutes before the game"
            Accessible.role: Accessible.RadioButton
            Accessible.checkable: true
            Accessible.checked: selected
            Accessible.onPressAction: root.selectLeadMinutes(modelData)
          }
        }
      }
    }

    Column {
      id: snoozeControls
      width: settingsColumn.width
      spacing: Style.spacing.xs
      visible: root.snoozeAvailable

      Text {
        id: snoozeStatus
        textFormat: Text.PlainText
        width: parent.width
        visible: root.snoozed
        text: root.snoozed ? "Snoozed until " + Qt.formatDateTime(new Date(root.snoozeUntil), "MMM d, h:mm AP t") : ""
        color: visual.muted
        font.family: Typography.family
        font.pixelSize: Style.font.bodySmall
        wrapMode: Text.WordWrap
      }

      SemanticActionButton {
        id: snoozeButton
        width: parent.width
        height: Style.space(36)
        text: root.snoozed ? "Resume alerts" : "Snooze for 1 hour"
        hasCursor: root.snoozeAvailable && root.cursorIndex === root.snoozeCursor
        textFontSize: Style.font.bodySmall
        textBold: true
        foreground: visual.accent
        onClicked: root.toggleSnooze()
        Accessible.name: root.snoozed ? text + ". " + snoozeStatus.text : text
        Accessible.role: Accessible.Button
      }
    }

    SemanticActionButton {
      id: testNotificationButton
      width: settingsColumn.width
      height: Style.space(36)
      text: "Send test notification"
      hasCursor: root.cursorIndex === root.previewCursor
      textFontSize: Style.font.bodySmall
      textBold: true
      foreground: visual.accent
      bordered: false
      tooltipText: "Send a test notification"
      onClicked: root.sendTestNotification()
      Accessible.name: "Send test notification"
      Accessible.role: Accessible.Button
    }

    Text {
      textFormat: Text.PlainText
      width: parent.width
      text: "Sends a preview even when alerts are disabled or snoozed."
      color: visual.muted
      font.family: Typography.family
      font.pixelSize: Style.font.bodySmall
      wrapMode: Text.WordWrap
    }
  }
}
