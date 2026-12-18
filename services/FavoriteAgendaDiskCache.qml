import QtQuick
import Quickshell.Io
import "../model/FavoriteAgendaDiskPolicy.js" as DiskPolicy
import "../model/DateModel.js" as DateModel
import "../model/GameModel.js" as GameModel

Item {
  id: root
  property var records: Object.create(null)
  property bool ready: false
  property bool dirty: false
  property string operation: ""
  property string payload: ""
  property string output: ""
  property bool rejected: false
  property bool halted: false
  readonly property string helperPath: decodeURIComponent(
    Qt.resolvedUrl("../scripts/calendar-cache-helper.py").toString().replace("file://", ""))

  function remember(record) {
    if (root.halted) return
    const now = Date.now()
    const window = DiskPolicy.windowFor(record, now, DateModel, GameModel)
    if (!window) return
    const additions = {[DiskPolicy.keyFor(window.state)]: window}
    root.records = DiskPolicy.merge(root.records, additions, now)
    root.dirty = true
    root.flush()
  }

  function start(mode) {
    root.operation = mode
    root.output = ""
    root.rejected = false
    helper.command = ["/usr/bin/python3", "-I", "-S", root.helperPath, mode, "favorites-agenda.json"]
    helper.running = true
    deadline.restart()
  }

  function flush() {
    if (!root.ready || root.halted || root.operation || helper.running || !root.dirty) return
    root.records = DiskPolicy.merge(root.records, {}, Date.now())
    root.payload = DiskPolicy.serialize(root.records)
    root.dirty = false
    root.start("write")
  }

  Process {
    id: helper
    running: false
    stdinEnabled: true
    stdout: SplitParser {
      splitMarker: ""
      onRead: function(chunk) {
        const part = String(chunk)
        if (root.rejected) return
        if (root.output.length + part.length > DiskPolicy.MAX_TEXT_CHARS) {
          root.rejected = true
          root.output = ""
          helper.signal(9)
          return
        }
        root.output += part
      }
    }
    onStarted: if (root.operation === "write") write(root.payload + "\u0000")
    onExited: function(exitCode) {
      deadline.stop()
      if (root.halted) return
      if (root.operation === "read") {
        const now = Date.now()
        const loaded = exitCode === 0 && !root.rejected
          ? DiskPolicy.parse(root.output, now, DateModel, GameModel) : {}
        // A team can finish loading while the initial disk read is pending.
        root.records = DiskPolicy.merge(loaded, root.records, now)
        root.ready = true
      }
      root.operation = ""
      root.output = ""
      root.payload = ""
      flushTimer.restart()
    }
  }

  Timer { id: flushTimer; interval: 0; onTriggered: root.flush() }
  Timer {
    id: deadline
    interval: 5000
    onTriggered: {
      // A program that cannot start may never emit exited. Abandon this
      // cache owner so a late signal cannot finish a replacement operation.
      root.halted = true
      root.ready = true
      root.operation = ""
      root.output = ""
      root.payload = ""
      if (helper.running) helper.signal(9)
      helper.running = false
    }
  }

  Component.onCompleted: root.start("read")
  Component.onDestruction: if (helper.running) helper.signal(9)
}
