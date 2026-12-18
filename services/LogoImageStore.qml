import QtQuick
import Quickshell.Io
import "../model/AssetUrlPolicy.js" as AssetUrlPolicy

// Views read the session cache. Only the shared data owner can warm it, through
// one helper that checks the persistent cache before opening a connection.
Item {
  id: root

  property var warmUrls: []
  property var sources: Object.create(null)
  property var sourceOrder: []
  property var plannedUrls: []
  property var queuedUrls: []
  property string activeUrl: ""
  property string output: ""
  property bool ownerDestroyed: false
  readonly property int maxEntries: 96
  readonly property int maxDataUrlChars: 350000
  readonly property string helperPath: decodeURIComponent(
    Qt.resolvedUrl("../scripts/logo-image-helper.py").toString().replace("file://", ""))

  function sourceFor(url) {
    if (typeof url !== "string" || url.length === 0) return ""
    var current = root.sources[url]
    return typeof current === "string" ? current : ""
  }

  function warm(urls) {
    var plan = []
    for (var i = 0; i < urls.length && plan.length < root.maxEntries; i++) {
      var url = AssetUrlPolicy.safeLogoUrl(urls[i])
      if (url && plan.indexOf(url) === -1) plan.push(url)
    }
    root.plannedUrls = plan
    root.queuedUrls = plan.filter(function(url) {
      return root.activeUrl !== url && typeof root.sources[url] !== "string"
    })
    root.startNext()
  }

  function setResult(url, value) {
    var next = Object.assign(Object.create(null), root.sources)
    var order = root.sourceOrder.filter(function(key) { return key !== url })
    if (order.length >= root.maxEntries) {
      var evicted = order.findIndex(function(key) { return root.plannedUrls.indexOf(key) === -1 })
      if (evicted < 0) return
      delete next[order[evicted]]
      order.splice(evicted, 1)
    }
    next[url] = value
    order.push(url)
    root.sourceOrder = order
    root.sources = next
  }

  function startNext() {
    if (root.ownerDestroyed || logoHelper.running || root.activeUrl !== "" || root.queuedUrls.length === 0) return
    root.activeUrl = root.queuedUrls[0]
    root.queuedUrls = root.queuedUrls.slice(1)
    root.output = ""
    logoHelper.command = ["/usr/bin/python3", "-I", "-S", root.helperPath, "--warm", root.activeUrl]
    logoHelper.running = true
  }

  // Settings and independently finishing league requests can update the plan
  // together. Give the newest snapshot a chance to replace stale queued URLs.
  onWarmUrlsChanged: {
    root.queuedUrls = []
    warmDelay.restart()
  }
  Component.onCompleted: warmDelay.restart()

  Timer {
    id: warmDelay
    interval: 150
    onTriggered: root.warm(root.warmUrls)
  }

  Process {
    id: logoHelper
    running: false
    stdout: SplitParser {
      splitMarker: ""
      onRead: function(chunk) {
        if (root.output.length + String(chunk).length > root.maxDataUrlChars) {
          root.output = ""
          logoHelper.running = false
          return
        }
        root.output += String(chunk)
      }
    }
    onExited: function(exitCode) {
      if (root.ownerDestroyed) return
      var url = root.activeUrl
      root.activeUrl = ""
      if (exitCode === 0 && /^data:image\/(png|jpeg|webp);base64,/.test(root.output)
          && root.output.length <= root.maxDataUrlChars)
        root.setResult(url, root.output)
      else root.setResult(url, "")
      root.output = ""
      root.startNext()
    }
  }

  Component.onDestruction: {
    root.ownerDestroyed = true
    warmDelay.stop()
    if (logoHelper.running) logoHelper.running = false
  }
}
