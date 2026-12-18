import QtQuick
import QtTest

TestCase {
  id: testCase
  name: "LogoImageStore"

  property var store: null
  property var consumers: []
  property var extraStores: []
  readonly property string firstUrl: "https://a.espncdn.com/i/teamlogos/nhl/500/bos.png"
  readonly property string secondUrl: "https://a.espncdn.com/i/teamlogos/nhl/500/nyr.png"
  readonly property string imageData: "data:image/png;base64,iVBORw0KGgo="

  Component {
    id: consumerComponent
    QtObject {
      property var imageStore: null
      property string url: ""
      readonly property string source: imageStore ? imageStore.sourceFor(url) : ""
    }
  }

  function init() {
    failOnWarning(/.?/)
    var component = Qt.createComponent(Qt.resolvedUrl("../../services/LogoImageStore.qml"))
    compare(component.status, Component.Ready, component.errorString())
    // Hold the existing helper boundary idle; these tests drive cache results
    // deterministically and never fetch images from the network.
    store = component.createObject(testCase, {activeUrl: "test:busy"})
    verify(store !== null)
    consumers = []
    extraStores = []
  }

  function cleanup() {
    for (var i = 0; i < consumers.length; i++) consumers[i].destroy()
    consumers = []
    for (var j = 0; j < extraStores.length; j++) extraStores[j].destroy()
    extraStores = []
    if (store) store.destroy()
    store = null
    wait(0)
  }

  function consumer(url) {
    var item = consumerComponent.createObject(testCase, {imageStore: store, url: url})
    consumers.push(item)
    return item
  }

  function test_bindingOnlyLooksUpCachedSources() {
    var process = findChild(store, "fixtureProcess")
    store.activeUrl = ""
    var first = consumer(firstUrl)
    var second = consumer(first.url)
    compare(first.source, "")
    compare(second.source, "")
    wait(200)
    compare(store.queuedUrls.length, 0)
    compare(process.starts, 0)
    store.setResult(firstUrl, imageData)
    compare(first.source, imageData)
    compare(second.source, imageData)
  }

  function test_helperSerializesRepeatedRequests() {
    var process = findChild(store, "fixtureProcess")
    store.activeUrl = ""
    var first = consumer(firstUrl)
    var duplicate = consumer(firstUrl)
    var second = consumer(secondUrl)
    store.warmUrls = [firstUrl, firstUrl, secondUrl, "https://example.invalid/logo.png"]
    compare(process.starts, 0)
    tryCompare(process, "starts", 1)
    compare(process.command.slice(-2), ["--warm", firstUrl])
    // A cache update reevaluates the still-pending bindings. Neither an active
    // request nor the queued URL may be admitted a second time.
    store.setResult("test:unrelated", "")
    wait(0)
    compare(process.starts, 1)
    compare(store.queuedUrls, [secondUrl])
    process.finish(0, imageData)
    compare(first.source, imageData)
    compare(duplicate.source, imageData)
    compare(process.starts, 2)
    compare(process.command[process.command.length - 1], secondUrl)
    process.finish(4, "")
    compare(second.source, "")
    wait(0)
    compare(process.starts, 2)
    compare(store.queuedUrls.length, 0)
    compare(store.sourceFor(secondUrl), "")
    store.warmUrls = [secondUrl, firstUrl]
    wait(200)
    compare(process.starts, 2)
  }

  function test_newPlanReplacesQueuedLogos() {
    var process = findChild(store, "fixtureProcess")
    store.activeUrl = ""
    store.warmUrls = [firstUrl, secondUrl]
    tryCompare(process, "starts", 1)
    var replacement = "https://a.espncdn.com/i/teamlogos/nhl/500/tor.png"
    store.warmUrls = [firstUrl, replacement]
    process.finish(0, imageData)
    compare(process.starts, 1)
    tryCompare(process, "starts", 2)
    compare(process.command.slice(-2), ["--warm", replacement])
  }

  function test_result_data() {
    return [
      {tag: "validated raster", exitCode: 0, output: imageData, expected: imageData},
      {tag: "helper failure", exitCode: 4, output: "", expected: ""},
      {tag: "unexpected output", exitCode: 0, output: "https://example.invalid/logo.png", expected: ""},
      {tag: "oversized output", exitCode: 0,
        output: "data:image/png;base64," + new Array(350002).join("x"), expected: ""}
    ]
  }

  function test_result(data) {
    var process = findChild(store, "fixtureProcess")
    store.activeUrl = ""
    var item = consumer(firstUrl)
    store.warmUrls = [firstUrl]
    tryCompare(process, "starts", 1)
    process.finish(data.exitCode, data.output)
    compare(item.source, data.expected)
    compare(store.sources[firstUrl], data.expected)
    // Empty strings are negative cache entries, not another request.
    for (var i = 0; i < 10; i++) compare(store.sourceFor(firstUrl), data.expected)
    wait(0)
    compare(process.starts, 1)
  }

  function test_recycledConsumerTracksUrlAndStore() {
    var item = consumer(firstUrl)
    store.setResult(firstUrl, imageData)
    compare(item.source, imageData)
    item.url = secondUrl
    compare(item.source, "")
    store.setResult(secondUrl, imageData + "second")
    compare(item.source, imageData + "second")
    var component = Qt.createComponent(Qt.resolvedUrl("../../services/LogoImageStore.qml"))
    var other = component.createObject(testCase, {activeUrl: "test:busy"})
    extraStores.push(other)
    item.imageStore = other
    compare(item.source, "")
    other.setResult(secondUrl, imageData)
    compare(item.source, imageData)
  }

  function test_pendingQueueAndCacheStayBounded() {
    var process = findChild(store, "fixtureProcess")
    var urls = []
    for (var i = 0; i < store.maxEntries * 3; i++) {
      var url = "https://a.espncdn.com/i/teamlogos/test/" + i + ".png"
      urls.push(url, url)
    }
    store.warmUrls = urls
    tryVerify(function() { return store.queuedUrls.length === store.maxEntries })
    compare(process.starts, 0)
    store.setResult(urls[0], imageData)
    for (var j = 0; j < store.maxEntries + 10; j++) store.setResult("test:cache-" + j, "")
    compare(Object.keys(store.sources).length, store.maxEntries)
    compare(store.sourceFor(urls[0]), imageData)
    store.warmUrls = [urls[0], urls[2]]
    tryCompare(store, "queuedUrls", [urls[2]])
    store.activeUrl = ""
    store.startNext()
    compare(process.starts, 1)
    process.finish(0, imageData)
    compare(store.queuedUrls.length, 0)
    compare(store.sourceFor(urls[2]), imageData)
    compare(Object.keys(store.sources).length, store.maxEntries)
  }

  function test_destroyBeforeWarmTimer() {
    store.warmUrls = [firstUrl]
    store.destroy()
    store = null
    wait(200)
  }
}
