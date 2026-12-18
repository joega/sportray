pragma ComponentBehavior: Bound

import QtQuick
import "../model/SettingsModel.js" as SettingsModel
import "../model/UiTypography.js" as Typography
import qs.Commons
import qs.Ui

Column {
  id: root
  PresentationTokens { id: visual }

  required property var settingsStore
  property int settingsRevision: 0
  property int cursorIndex: -1
  property double currentTime: Date.now()
  property string timeFormat: ""

  readonly property var schedule: {
    var revision = root.settingsRevision
    return SettingsModel.notificationQuietHours(root.settingsStore?.settings)
  }
  readonly property bool active: {
    var revision = root.settingsRevision
    return SettingsModel.quietHoursActive(root.settingsStore?.settings, root.currentTime)
  }
  property Item openPicker: null
  readonly property bool inputActive: root.openPicker !== null
  readonly property var timeOptions: {
    var minutes = []
    for (let value = 0; value < 1440; value += 30) minutes.push(value)
    for (const saved of [root.schedule.startMinutes, root.schedule.endMinutes]) {
      if (saved % 30 !== 0 && minutes.indexOf(saved) === -1) minutes.push(saved)
    }
    minutes.sort(function(left, right) { return left - right })
    return minutes.map(function(value) { return {value: value, label: root.formatTime(value)} })
  }

  signal cursorRequested(int index)
  signal pickerClosed()

  spacing: Style.spacing.sm

  function formatTime(minutes) {
    var locale = Qt.locale()
    var date = new Date(2000, 0, 15, Math.floor(minutes / 60), minutes % 60)
    return date.toLocaleTimeString(locale, root.timeFormat || locale.timeFormat(Locale.ShortFormat))
  }

  function itemAt(index) {
    if (index === 0) return quietHoursToggle
    return endpointPicker.itemAt(index - 1)
  }

  function activateCursor() {
    var item = root.itemAt(root.cursorIndex)
    if (!item?.enabled) return
    if (root.cursorIndex === 0) quietHoursToggle.clicked()
    else item.open()
  }

  function save(enabled, start, end) {
    if (root.settingsStore?.ready === true)
      return root.settingsStore.setNotificationQuietHours(enabled, start, end)
    return false
  }

  SettingsToggle {
    id: quietHoursToggle
    objectName: "quietHoursToggle"
    width: parent.width
    enabled: root.settingsStore?.ready === true
    label: "Quiet hours"
    description: "Pause game alerts daily in local time. Alerts resume with new events."
    checked: root.schedule.enabled
    hasCursor: root.cursorIndex === 0
    onClicked: {
      root.cursorRequested(0)
      root.save(!root.schedule.enabled, root.schedule.startMinutes, root.schedule.endMinutes)
    }
  }

  Row {
    id: endpoints
    width: parent.width
    spacing: Style.spacing.sm

    Repeater {
      id: endpointPicker
      model: ["Start", "End"]

      Dropdown {
        id: timeChoice
        required property int index
        required property string modelData
        readonly property bool isStart: index === 0
        readonly property int minutes: isStart ? root.schedule.startMinutes : root.schedule.endMinutes
        readonly property int otherMinutes: isStart ? root.schedule.endMinutes : root.schedule.startMinutes
        objectName: "quietHours" + modelData
        width: (endpoints.width - endpoints.spacing) / 2
        height: implicitHeight
        enabled: root.settingsStore?.ready === true
        label: modelData
        value: String(minutes)
        options: root.timeOptions.filter(function(option) { return option.value !== timeChoice.otherMinutes })
        fontFamily: Typography.family
        hasCursor: root.cursorIndex === index + 1
        // The host Dropdown writes its value on selection, replacing the binding.
        onMinutesChanged: timeChoice.value = String(minutes)
        onChanged: function(value) {
          var selected = Number(value)
          if (!root.save(root.schedule.enabled, isStart ? selected : otherMinutes, isStart ? otherMinutes : selected))
            timeChoice.value = String(minutes)
        }
        onPopupOpenChanged: {
          if (popupOpen) {
            root.openPicker = timeChoice
            root.cursorRequested(index + 1)
          } else if (root.openPicker === timeChoice) {
            root.openPicker = null
            if (root.visible) root.pickerClosed()
          }
        }
        Accessible.name: "Quiet hours " + modelData.toLowerCase()
        Accessible.description: root.formatTime(minutes)
        Accessible.role: Accessible.ComboBox
        Accessible.onPressAction: if (timeChoice.enabled) timeChoice.open()
      }
    }
  }

  Text {
    objectName: "quietHoursStatus"
    width: parent.width
    visible: root.active || root.schedule.endMinutes < root.schedule.startMinutes
    text: root.active ? "Quiet hours active until " + root.formatTime(root.schedule.endMinutes)
      : "Ends the following day."
    textFormat: Text.PlainText
    color: visual.muted
    font.family: Typography.family
    font.pixelSize: Style.font.bodySmall
    wrapMode: Text.WordWrap
  }
}
