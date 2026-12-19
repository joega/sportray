import QtQuick
import QtQuick.Window
import QtTest as Test
import Quickshell
import qs.Commons as Commons
import "../.." as Plugin
import "../../components" as Components
import "../../services" as Services
import "../../model/SettingsModel.js" as SettingsModel
import "../../model/FavoriteIdentity.js" as FavoriteIdentity
import "../../model/DateModel.js" as DateModel
import "../../model/UiContrast.js" as UiContrast
import "../../providers/NhlTeamCatalog.js" as NhlTeamCatalog
import "../../providers/EspnTeamCatalog.js" as EspnTeamCatalog
import "../../providers/NhlProvider.js" as NhlProvider
import "../../providers/EspnProvider.js" as EspnProvider
import "../../providers/UpcomingScheduleProvider.js" as UpcomingScheduleProvider

// Most cases use illustrative state. First run uses the real shared worker
// and persisted settings in an isolated HOME with local helper responses.
ShellRoot {
  id: root
  property var sample: null
  property var logoSources: ({})
  readonly property var fixtureOdds: ({details: "Fixture -3.5", overUnder: 43.5, provider: "Fixture Sportsbook"})
  property var uiCase: ({name: "light", width: 400, fontSize: 12})
  readonly property double demoNow: sample ? Date.parse(sample.now) : 0

  function readJson(path) { return JSON.parse(readText(path)) }
  function readText(path) {
    var request = new XMLHttpRequest()
    request.open("GET", Qt.resolvedUrl(path), false)
    request.send()
    if (!request.responseText) throw new Error("Empty capture input: " + path)
    return request.responseText
  }

  QtObject {
    id: store
    property bool ready: true
    property string preservedRawStateText: ""
    property var settings: root.sample ? root.sample.settings : SettingsModel.createDefaults()
    property var watchedGames: []
    property int watchCalls: 0
    property int favoriteCalls: 0
    property var favoriteReviewCalls: []
    property var tickerCalls: []
    property int oddsWrites: 0
    function setSpoilerMode(enabled) {
      var next = Object.assign({}, settings)
      if (enabled) next.spoilerMode = true
      else delete next.spoilerMode
      settings = next
    }
    function setBettingOddsVisible(visible) {
      var next = Object.assign({}, settings)
      if (visible) delete next.hideBettingOdds
      else next.hideBettingOdds = true
      settings = next
      oddsWrites++
    }
    property var leagueCalls: []
    property var feedbackAction: null
    readonly property bool canUndoFeedback: Boolean(feedbackAction && !feedbackAction.undone)
    property var undoAttempts: []
    property int successfulUndos: 0
    function undoFeedback(expectedId) {
      undoAttempts = undoAttempts.concat([expectedId])
      if (!canUndoFeedback || expectedId !== feedbackAction.id) return false
      successfulUndos++
      feedbackAction = {id: expectedId + 1, summary: "Change undone", undone: true, severity: "info"}
      return true
    }
    function dismissFeedback() { feedbackAction = null }
    function toggleLeague(league) {
      leagueCalls = leagueCalls.concat([league])
      settings = SettingsModel.toggleLeague(settings, league)
      return true
    }
    function setTicker(key, value) {
      tickerCalls = tickerCalls.concat([{key: key, value: value}])
      settings = Object.assign({}, settings,
        {ticker: Object.assign({}, settings.ticker, {[key]: value})})
    }
    function snoozeNotifications() {
      settings = Object.assign({}, settings, {notifications: Object.assign({}, settings.notifications,
        {snoozedUntilMs: Date.now() + 3600000})})
    }
    function resumeNotifications() {
      var notifications = Object.assign({}, settings.notifications)
      delete notifications.snoozedUntilMs
      settings = Object.assign({}, settings, {notifications: notifications})
    }
    function setPregameReminderLeadMinutes(minutes) {
      settings = Object.assign({}, settings, {notifications: Object.assign({}, settings.notifications,
        {pregameReminderLeadMinutes: minutes})})
    }
    function setNotificationQuietHours(enabled, startMinutes, endMinutes) {
      var quiet = SettingsModel.normalizeQuietHours({enabled: enabled, startMinutes: startMinutes, endMinutes: endMinutes})
      if (!quiet) return false
      settings = Object.assign({}, settings, {notifications: Object.assign({}, settings.notifications, {quietHours: quiet})})
      return true
    }
    function setTeamNotificationsCustomized(id, customized) {
      settings = SettingsModel.setTeamNotificationsCustomized(settings, id, customized)
    }
    function toggleTeamNotification(id, key) {
      settings = SettingsModel.toggleTeamNotification(settings, id, key)
    }
    function isLeagueEnabled(league) { return settings.enabledLeagues.indexOf(league) !== -1 }
    function toggleWatch(game) {
      watchCalls++
      return true
    }
    function toggleFavoriteTeam(id) {
      favoriteCalls++
      var ids = settings.favoriteTeamIds.slice()
      var index = ids.indexOf(id)
      if (index === -1) ids.push(id)
      else ids.splice(index, 1)
      settings = Object.assign({}, settings, {favoriteTeamIds: ids})
      return true
    }
    function moveFavoriteTeam(id, direction) {
      var updated = SettingsModel.moveFavoriteTeam(settings, id, direction)
      if (JSON.stringify(updated.favoriteTeamIds) === JSON.stringify(settings.favoriteTeamIds)) return false
      settings = updated
      return true
    }
    function resolveFavoriteReview(legacyId, chosenId) {
      var next = SettingsModel.resolveFavoriteReview(settings, legacyId, chosenId, FavoriteIdentity)
      if (next.favoriteTeamReviewIds.length === settings.favoriteTeamReviewIds.length) return false
      favoriteReviewCalls = favoriteReviewCalls.concat([[legacyId, chosenId]])
      settings = next
      return true
    }
  }
  QtObject {
    id: fetch
    property var transportState: ({})
    property var leagueStates: root.sample ? root.sample.settings.enabledLeagues.map(function(league) {
      return {leagueId: league, displayName: league.toUpperCase(),
        games: root.sample.games.filter(function(game) { return game.league === league }),
        // Retained NHL rows plus its notice exercise mixed delegate geometry
        // when detail/settings temporarily hide the entire score surface.
        hasData: true, loading: false, stale: league === "nhl",
        errorCode: league === "nhl" ? "unavailable" : "",
        errorSummary: league === "nhl" ? "Fixture interruption" : "",
        partialErrorCount: 0, lastSuccessAt: root.sample.now, lastAttemptAt: root.sample.now,
        nextGame: null, nextGameDateKey: "", nextGameStatus: "idle"}
    }) : []
    property var games: root.sample ? root.sample.games : []
    property bool hasData: true
    property bool loading: false
    property string errorCode: ""
    property string errorSummary: ""
    property bool calendarOpen: false
    property var calendarStates: []
    property int calendarStatesRevision: 0
    property bool calendarCacheReady: true
    property bool calendarRehydrating: false
    property string calendarRehydrationStatus: "idle"
    property int calendarRehydrationCompleted: 0
    property int calendarRehydrationTotal: 0
    property int refreshCalls: 0
    function requestRefresh(reason) { refreshCalls++; return true }
    function cancelCalendarSchedule() {}
    property var upcomingRequests: []
    property var globalRequests: []
    property var favoriteAgendaRequests: []
    property var favoriteAgendaSessions: ({})
    property var favoriteAgendaCache: ({})
    property string favoriteAgendaLoadingOwner: ""
    property int favoriteAgendaRequestLimit: 8
    function requestFavoriteAgenda(owner, first, last, filterId) {
      favoriteAgendaRequests = favoriteAgendaRequests.concat([{owner: owner, first: first, last: last, filter: filterId}])
      var teamId = filterId || store.settings.favoriteTeamIds[0]
      var original = root.sample.games.find(function(game) {
        return game.awayTeam.id === teamId || game.homeTeam.id === teamId
      })
      if (!original) return false
      var entries = []
      var past = last <= root.sample.dateKey
      for (var i = 0; i < 12; i++) {
        var date = DateModel.addDays(past ? last : first, past ? -i : i)
        var game = Object.assign({}, original, {id: original.league + ":favorite-fixture-" + i,
          startTime: date + "T20:00:00Z", status: past ? "final" : "scheduled",
          statusDetail: past ? "Final" : null, awayScore: past ? 3 : null, homeScore: past ? 2 : null})
        if (!past && i === 0) game.odds = root.fixtureOdds
        entries.push({game: game, dateKey: date, timeKnown: i !== 1})
      }
      var sessions = Object.assign({}, favoriteAgendaSessions)
      var current = sessions[owner] || {remaining: 8, windows: {}}
      var windows = Object.assign({}, current.windows)
      windows[teamId] = {updatedAtMs: root.demoNow + 30000, ttlMs: 900000, state: {teamId: teamId,
        coverageStart: first, coverageEnd: last, coverageComplete: false, entries: entries}}
      sessions[owner] = {remaining: current.remaining - 2, windows: windows}
      favoriteAgendaSessions = sessions
      return true
    }
    function endFavoriteAgenda(owner) {
      var sessions = Object.assign({}, favoriteAgendaSessions)
      delete sessions[owner]
      favoriteAgendaSessions = sessions
    }
    property var upcomingCancellations: []
    property var upcomingState: ({owner: "", teamId: "", loading: false, hasData: false,
      partial: false, stale: false, entries: [], errorSummary: "", coverageStart: "", coverageEnd: ""})
    function requestUpcoming(owner, teamId, first, last, force) {
      upcomingRequests = upcomingRequests.concat([{owner: owner, teamId: teamId,
        startDate: first, endDate: last, force: force === true}])
      var original = root.sample.games.filter(function(game) {
        return game.awayTeam.id === teamId || game.homeTeam.id === teamId
      })[0]
      if (!original) {
        // Admit any canonical enabled catalog team, including a nonfavorite
        // opponent absent from today's score fixture. Never change preferences.
        var catalog = NhlTeamCatalog.listTeams()
        store.settings.enabledLeagues.forEach(function(league) {
          if (league !== "nhl") catalog = catalog.concat(EspnTeamCatalog.listTeams(league))
        })
        var team = catalog.filter(function(value) { return value.id === teamId })[0]
        if (!team) return false
        var leagueGame = root.sample.games.filter(function(game) { return game.league === team.league })[0]
        if (!leagueGame) return false
        original = JSON.parse(JSON.stringify(leagueGame))
        original.awayTeam = team
      }
      var results = last <= root.sample.dateKey
      var entries = [21, 22, 23, 24, 25, 26, 28, 30].map(function(distance, index) {
        var date = DateModel.addDays(root.sample.dateKey, results ? -index * 3 : distance)
        var game = JSON.parse(JSON.stringify(original))
        game.id = game.league + (results ? ":result-fixture-" : ":calendar-fixture-") + index
        game.providerGameId = (results ? "result-fixture-" : "calendar-fixture-") + index
        game.startTime = date + "T20:00:00Z"
        game.endTime = null
        game.status = results ? "final" : "scheduled"
        game.statusDetail = results ? "Final" : null
        game.period = 0
        game.periodLabel = null
        game.clock = null
        game.awayScore = results ? 3 : null
        game.homeScore = results ? 2 : null
        if (!results && index === 0) game.odds = root.fixtureOdds
        return {game: game, dateKey: date, timeKnown: results || index === 0}
      }).filter(function(entry) { return entry.dateKey >= first && entry.dateKey <= last })
      upcomingState = {owner: owner, scope: "team", teamId: teamId, loading: false, hasData: true,
        partial: false, stale: false, entries: entries, errorSummary: "",
        coverageStart: first, coverageEnd: last, coverageComplete: true, lastSuccessAt: root.sample.now}
      return true
    }
    function requestGlobalCalendar(owner, dateKey, force) {
      var followed = store.settings.followedLeagueIds.filter(function(id) {
        return store.settings.enabledLeagues.indexOf(id) !== -1
      })
      globalRequests = globalRequests.concat([{owner: owner, dateKey: dateKey,
        leagues: followed.slice(), force: force === true}])
      var entries = root.sample.games.filter(function(game) {
        return followed.indexOf(game.league) !== -1
      }).map(function(original, index) {
        var game = JSON.parse(JSON.stringify(original))
        game.id = game.league + ":global-ui-" + index
        game.providerGameId = "global-ui-" + index
        game.startTime = dateKey + "T20:00:00Z"
        if (game.status === "scheduled") game.odds = root.fixtureOdds
        return {game: game, dateKey: dateKey, timeKnown: true}
      })
      upcomingState = {owner: owner, scope: "global", teamId: "", dateKey: dateKey,
        loading: false, hasData: followed.length > 0, partial: followed.length > 0,
        failed: false, stale: false, entries: entries,
        daySummaries: followed.length ? [{dateKey: dateKey, count: entries.length,
          loaded: true, partial: true, stale: false, complete: false}] : [],
        errorSummary: followed.length ? "Listed games from followed leagues. Some schedules may be incomplete."
          : "Follow a league in Sports & leagues to see its games here.",
        coverageStart: dateKey, coverageEnd: dateKey, coverageComplete: false}
      return true
    }
    function cancelUpcoming(owner) {
      upcomingCancellations = upcomingCancellations.concat([owner])
      upcomingState = Object.assign({}, upcomingState, {loading: false})
      return true
    }
  }
  QtObject {
    id: table
    property string leagueId: "nhl"
    property var groups: root.sample ? root.sample.standings.groups : []
    property var rows: root.sample ? root.sample.standings.rows : []
    property var season: null
    property bool hasData: true
    property bool loading: false
    property bool stale: false
    property string errorCode: ""
    property string errorSummary: ""
    property string lastSuccessAt: root.sample ? root.sample.now : ""
    property int loadCalls: 0
    function load(league, force) { loadCalls++; leagueId = league; return true }
    property int refreshCalls: 0
    function refresh(league) { refreshCalls++; return load(league, true) }
    function snapshot() { return {leagueId: leagueId, groups: groups, rows: rows, hasData: hasData,
      season: season, loading: loading, stale: stale, errorCode: errorCode,
      errorSummary: errorSummary, lastSuccessAt: lastSuccessAt} }
  }
  Component { id: standingsFixtureParser; Services.StandingsFetch {} }
  QtObject {
    id: alerts
    property string testNotificationStatus: "idle"
    property int testCalls: 0
    function sendTestNotification() {
      testCalls++
      testNotificationStatus = "queued"
    }
  }
  QtObject {
    id: logos
    readonly property var observations: ({enabled: false, requested: []})
    function sourceFor(url) {
      if (observations.enabled) observations.requested.push(url)
      return root.logoSources[url] || ""
    }
  }
  QtObject {
    id: service
    property var settingsStore: store
    property var fetchService: fetch
    property var standingsService: table
    property var notificationService: alerts
    property var logoImageStore: logos
    property bool calendarFeatureEnabled: false
    property double nowMs: root.demoNow
    property string todayDateKey: root.sample ? root.sample.dateKey : ""
    readonly property string ambientScoreDateKey: todayDateKey
    property string selectedDateKey: todayDateKey
    property int dateSelections: 0
    onSelectedDateKeyChanged: dateSelections++
    function registerPanel() { return "readme" }
    function updatePanel(token, open, league) {}
    function unregisterPanel(token) {}
  }

  // Full production Panel presentation in the existing capture-only host. The
  // real Wayland PanelWindow, providers and persistent settings are excluded.
  Window {
    id: window
    visible: true
    width: root.uiCase.width
    height: 640
    color: Commons.Color.popups.background
    Item { id: surface; anchors.fill: parent }
    QtObject {
      id: clockBar
      property var layoutConfig: ({center: [{id: "omarchy.clock", format: "dddd h:mm AP"}]})
      property bool vertical: false
      property color barForeground: Commons.Color.foreground
    }
    Timer { interval: 300; running: true; onTriggered: checks.run() }
    Test.TestCase {
      id: checks
      when: false

      function check(value, message) { if (!value) throw new Error(message || "Verification failed") }
      function same(actual, expected, message) {
        if (actual !== expected) throw new Error((message || "Values differ") + ": " + actual + " != " + expected)
      }
      function items(object, predicate, seen, found) {
        if (!object || seen.indexOf(object) !== -1 || seen.length > 6000) return found
        seen.push(object)
        if (predicate(object)) found.push(object)
        var keys = ["children", "contentItem", "data"]
        for (var k = 0; k < keys.length; k++) {
          var value = object[keys[k]]
          if (!value) continue
          if (typeof value.length === "number") {
            for (var i = 0; i < value.length; i++) items(value[i], predicate, seen, found)
          } else items(value, predicate, seen, found)
        }
        return found
      }
      function findAll(object, predicate) { return items(object, predicate, [], []) }
      function find(object, predicate) { var result = findAll(object, predicate); return result.length ? result[0] : null }
      function textItem(object, value) {
        return find(object, function(item) { return "text" in item && item.text === value && item.visible })
      }
      function capture(name, item) {
        var done = false, saved = false
        ;(item || surface).grabToImage(function(result) {
          saved = result.saveToFile(Quickshell.env("SPORTRAY_TEST_CAPTURE") + "/" + name + ".png")
          done = true
        })
        tryVerify(function() { return done }, 5000)
        check(saved, "Could not save " + name)
      }
      function settle(panel, openingPanel) {
        panel.testClock.stop()
        panel.nowMs = root.demoNow
        if (Quickshell.env("SPORTRAY_UI_FLOW") === "first-run") { wait(340); return }
        panel.panelHeightRecalculationPending = false
        // Let the initial layout finish before fixing the viewport height.
        if (openingPanel) wait(300)
        // Keep the fixture viewport fixed and process queued focus and layout work.
        panel.testHost.contentHeight = 640
        wait(40)
      }
      function naturalKey(panel, value, modifiers) {
        // Preserve the actual editor/popup/catcher focus owner. This is used
        // for handoff tests so forcing focus cannot hide an unreachable route.
        keyClick(value, modifiers || Qt.NoModifier)
        settle(panel)
      }
      function key(panel, value) {
        panel.testCatcher.forceActiveFocus()
        naturalKey(panel, value)
      }
      function visibleGame(panel, league) {
        var list = panel.testList
        for (var i = 0; i < panel.displayRows.length; i++) {
          if (panel.displayRows[i].kind !== "game" || (league && panel.displayRows[i].game.league !== league)) continue
          list.positionViewAtIndex(i, ListView.Beginning)
          wait(60)
          var delegate = list.itemAtIndex(i)
          var row = find(delegate, function(item) { return "awayLabel" in item && "childActionPressed" in item && item.visible })
          if (row) return {index: i, row: row}
        }
        check(false, "No visible rendered game row")
      }
      function rowViewportY(panel, rowId) {
        // ListView's origin/contentY may shift as virtual rows are measured.
        // The canonical row's rendered position is the user's scroll context.
        var index = panel.displayRows.findIndex(function(row) { return row.rowId === rowId })
        check(index >= 0, "Restored row no longer exists: " + rowId)
        var delegate = panel.testList.itemAtIndex(index)
        check(delegate !== null, "Restored row is outside the rendered viewport: " + rowId)
        return delegate.mapToItem(panel.testList, 0, 0).y
      }
      function checkActionFeedback(panel) {
        // Exercise only the public feedback interface here. The real store's
        // field reconciliation, persistence and Undo policy have separate Qt tests.
        panel.selectDate(root.sample.dateKey)
        panel.selectDestination("following")
        fetch.leagueStates = root.sample.settings.enabledLeagues.map(function(league) {
          return {leagueId: league, displayName: league.toUpperCase(),
            games: root.sample.games.filter(function(game) { return game.league === league }),
            hasData: true, loading: false, stale: false, errorCode: "", errorSummary: "",
            lastSuccessAt: root.sample.now}
        })
        settle(panel)
        var index = panel.displayRows.findIndex(function(row) { return row.kind === "game" && row.game.league === "nhl" })
        check(index >= 0, "Feedback fixture has no game anchor")
        panel.setSelectedRow(index)
        panel.testCatcher.forceActiveFocus()
        settle(panel)
        // Measure the feedback overlay after the virtualized score list
        // has updated its estimated height for the replacement scores.
        wait(300)
        var rowId = panel.selectedRowId, beforeY = rowViewportY(panel, rowId)
        var height = panel.testList.height, contentHeight = panel.testList.contentHeight
        var focus = window.activeFocusItem
        var preferences = JSON.stringify(store.settings)
        var undos = store.successfulUndos
        function publish(id) {
          store.feedbackAction = {id: id, kind: "favorite", targetId: "nhl:6",
            summary: "Fixture favorite changed", undone: false, severity: "info"}
        }
        publish(101); wait(40)
        check(panel.testFeedback.visible && panel.testFeedback.canUndo, "Action feedback is not visible or actionable")
        same(panel.testList.height, height, "Feedback resized the score viewport")
        same(panel.testList.contentHeight, contentHeight, "Feedback changed score-list layout")
        same(panel.selectedRowId, rowId, "Feedback changed selected row")
        check(Math.abs(rowViewportY(panel, rowId) - beforeY) < 1, "Feedback moved the anchored row")
        same(window.activeFocusItem, focus, "Feedback stole keyboard focus")
        var undo = find(panel.testFeedback, function(item) {
          return item.visible && "tooltipText" in item && item.tooltipText === "Undo last change (Ctrl+Z)"
        })
        check(undo !== null, "Visible feedback has no explicit Undo action")
        store.feedbackAction = {id: 101, summary: "a".repeat(128) + " added to favorites", undone: false, severity: "info"}
        wait(30)
        var message = textItem(panel.testFeedback, store.feedbackAction.summary)
        check(message !== null && message.paintedWidth <= message.width + 1,
          "Unbroken feedback text escaped its assigned width")
        var messagePoint = message.mapToItem(panel.testFeedback, 0, 0)
        var undoPoint = undo.mapToItem(panel.testFeedback, 0, 0)
        check(messagePoint.x + message.paintedWidth < undoPoint.x
          && messagePoint.y + message.paintedHeight <= panel.testFeedback.height,
          "Long feedback overlapped Undo or escaped the footer")
        publish(101); wait(30)
        mouseClick(undo, undo.width / 2, undo.height / 2, Qt.LeftButton, Qt.NoModifier, 20)
        wait(40)
        same(store.successfulUndos, undos + 1, "Pointer Undo did not activate exactly once")
        check(!panel.detailOpen && !panel.gameActionsOpen, "Undo also opened a game action")
        same(window.activeFocusItem, focus, "Pointer Undo stole score focus")
        publish(201); wait(30)
        mousePress(undo, undo.width / 2, undo.height / 2, Qt.LeftButton, Qt.NoModifier, 20)
        publish(202)
        mouseRelease(undo, undo.width / 2, undo.height / 2, Qt.LeftButton, Qt.NoModifier, 20)
        wait(40)
        same(store.successfulUndos, undos + 1, "A stale Undo press undid the replacement action")
        same(store.undoAttempts[store.undoAttempts.length - 1], 201, "Undo release lost its captured action ID")
        publish(301)
        panel.testCatcher.forceActiveFocus()
        keyClick(Qt.Key_Z, Qt.ControlModifier); settle(panel)
        same(store.successfulUndos, undos + 2, "Ctrl+Z did not undo the visible action")
        publish(401)
        naturalKey(panel, Qt.Key_Menu)
        check(panel.gameActionsOpen, "Menu ownership fixture did not open")
        keyClick(Qt.Key_Question); wait(30)
        check(!panel.helpOpen && panel.gameActionsOpen, "Game actions leaked Question to Help")
        keyClick(Qt.Key_Z, Qt.ControlModifier); wait(30)
        same(store.successfulUndos, undos + 2, "Game actions leaked Ctrl+Z to global Undo")
        check(panel.gameActionsOpen, "Ctrl+Z unexpectedly closed Game actions")
        naturalKey(panel, Qt.Key_Escape)
        mouseClick(panel.testLeaguePicker, panel.testLeaguePicker.width / 2,
          panel.testLeaguePicker.height / 2, Qt.LeftButton, Qt.NoModifier, 20)
        settle(panel)
        check(panel.testLeaguePicker.popupOpen, "League dropdown ownership fixture did not open")
        keyClick(Qt.Key_Question); wait(30)
        check(!panel.helpOpen && panel.testLeaguePicker.popupOpen, "League dropdown leaked Question to Help")
        keyClick(Qt.Key_Z, Qt.ControlModifier); wait(30)
        same(store.successfulUndos, undos + 2, "League dropdown leaked Ctrl+Z to global Undo")
        naturalKey(panel, Qt.Key_Escape)
        panel.openUtility("teams"); settle(panel)
        var picker = find(panel.testHub, function(item) {
          return item.visible && "focusSearch" in item && "query" in item
        })
        check(picker !== null, "Editor ownership fixture has no team search")
        picker.focusSearch(); wait(30)
        check(picker.inputActive && panel.testCatcher.blocked, "Team search did not acquire editor ownership")
        keyClick(Qt.Key_A); keyClick(Qt.Key_B)
        var typed = picker.query
        keyClick(Qt.Key_Z, Qt.ControlModifier); wait(30)
        same(store.successfulUndos, undos + 2, "Search editor leaked Ctrl+Z to global Undo")
        check(picker.inputActive, "Ctrl+Z left the search editor")
        check(picker.query !== typed, "Search editor did not process its own Undo")
        naturalKey(panel, Qt.Key_Escape)
        store.dismissFeedback(); settle(panel)
        check(!panel.testFeedback.visible, "Dismissed feedback remains visible")
        same(panel.testList.height, height, "Feedback dismissal resized the score viewport")
        same(panel.selectedRowId, rowId, "Feedback dismissal changed selected row")
        check(Math.abs(rowViewportY(panel, rowId) - beforeY) < 1, "Feedback dismissal moved the anchored row")
        same(JSON.stringify(store.settings), preferences, "Feedback presentation changed preferences")
      }
      function shortcutKeys(panel) {
        var values = []
        panel.shortcutGroups.forEach(function(group) {
          group.rows.forEach(function(row) { values.push(row.keys) })
        })
        return values
      }
      function checkHelp(panel, expected, absent) {
        var owner = window.activeFocusItem
        var before = {selected: panel.selectedRowId, offset: panel.testList.contentY,
          detailOffset: panel.testDetail.captureContext().scrollY, refresh: fetch.refreshCalls,
          date: panel.selectedDateKey, preferences: JSON.stringify(store.settings)}
        keyClick(Qt.Key_Question); settle(panel)
        check(panel.helpOpen && panel.testShortcutPopup.opened && panel.testCatcher.blocked,
          "Question key did not open modal keyboard help")
        var keys = shortcutKeys(panel)
        expected.forEach(function(value) { check(keys.indexOf(value) !== -1, "Help lacks context key " + value) })
        absent.forEach(function(value) { check(keys.indexOf(value) === -1, "Help advertises inactive key " + value) })
        var popup = panel.testShortcutPopup
        var point = popup.parent.mapToItem(window.contentItem, popup.x, popup.y)
        check(popup.width > 0 && popup.height > 0 && point.x >= -1 && point.y >= -1
          && point.x + popup.width <= window.width + 1 && point.y + popup.height <= window.height + 1,
          "Keyboard help exceeds the panel window")
        var scroll = find(popup.contentItem, function(item) {
          return "contentHeight" in item && "contentY" in item && "boundsBehavior" in item
        })
        check(scroll !== null && scroll.height > 0, "Help has no bounded native scroll surface")
        keyClick(Qt.Key_End); wait(30)
        if (scroll.contentHeight > scroll.height + 1)
          check(scroll.contentY > 0, "End did not reveal overflowing help")
        keyClick(Qt.Key_Home); wait(30)
        same(scroll.contentY, 0, "Home did not return help to the top")
        var attempts = store.undoAttempts.length
        keyClick(Qt.Key_R); keyClick(Qt.Key_G); keyClick(Qt.Key_Z, Qt.ControlModifier); wait(30)
        same(store.undoAttempts.length, attempts, "Help leaked Ctrl+Z to action Undo")
        same(fetch.refreshCalls, before.refresh, "Help leaked R to underlying refresh")
        same(panel.selectedDateKey, before.date, "Help changed the underlying date")
        check(panel.helpOpen, "Content keys unexpectedly closed Help")
        keyClick(Qt.Key_Escape); settle(panel)
        check(!panel.helpOpen && panel.opened, "Help Escape closed the owning panel")
        same(window.activeFocusItem, owner, "Help did not restore the exact prior focus owner")
        same(panel.selectedRowId, before.selected, "Help changed row selection")
        check(Math.abs(panel.testList.contentY - before.offset) < 1, "Help moved the score viewport")
        check(Math.abs(panel.testDetail.captureContext().scrollY - before.detailOffset) < 1, "Help moved the detail viewport")
        same(JSON.stringify(store.settings), before.preferences, "Help changed preferences")
      }
      function checkSetupAndHelp(panel) {
        var preferences = JSON.stringify(store.settings)
        var savedFeedback = store.feedbackAction
        store.feedbackAction = {id: 501, summary: "Fixture active Undo during Help", undone: false, severity: "info"}
        panel.selectDestination("following"); settle(panel)
        panel.testCatcher.forceActiveFocus()
        checkHelp(panel, ["F", "G", "N", "Ctrl+Z"], ["V"])
        panel.selectDestination("nhl"); panel.openStandings(); settle(panel)
        panel.testCatcher.forceActiveFocus()
        checkHelp(panel, ["S", "N"], ["F", "G", "Menu / Shift+F10"])
        panel.toggleStandings(); settle(panel)
        var game = visibleGame(panel, "nhl")
        panel.setSelectedRow(game.index); panel.openGameDetail(game.row.game); settle(panel)
        panel.testCatcher.forceActiveFocus()
        checkHelp(panel, ["Home / End", "Page Up / Down"], ["F", "G", "R", "N"])
        panel.closeDetail(); settle(panel)
        panel.openUpcomingCalendar(); settle(panel)
        checkHelp(panel, ["Arrows", "Page Up / Down", "R"], ["F", "V"])
        panel.closeSchedule(); settle(panel)
        panel.openTeamSchedule("nhl:6"); settle(panel)
        checkHelp(panel, ["Page Up / Down", "R"], ["Arrows", "F", "V"])
        panel.closeSchedule(); settle(panel)
        panel.openUtility("teams"); settle(panel)
        var picker = find(panel.testHub, function(item) { return "setupGuideVisible" in item && "query" in item })
        check(picker !== null, "Teams setup picker is missing")
        naturalKey(panel, Qt.Key_Return)
        check(picker.inputActive, "Activating Teams did not enter its search editor")
        check(!panel.testUtilityScroll.interactive, "Teams acquired the outer scrolling owner")
        picker.clearSearch(); picker.focusSearch(); wait(30)
        keyClick(Qt.Key_Question); settle(panel)
        same(picker.query, "?", "Question key did not remain literal search text")
        check(!panel.helpOpen && picker.inputActive, "Question text opened help over search")
        keyClick(Qt.Key_V); wait(30)
        same(panel.testHub.destination, "teams", "Editor V unexpectedly reviewed leagues")
        var editor = window.activeFocusItem
        check(panel.testHelpButton.visible, "Settings has no pointer-accessible Help action")
        mouseClick(panel.testHelpButton, panel.testHelpButton.width / 2,
          panel.testHelpButton.height / 2, Qt.LeftButton, Qt.NoModifier, 20); settle(panel)
        check(panel.helpOpen && shortcutKeys(panel).indexOf("V") !== -1, "Header Help did not show Teams context")
        keyClick(Qt.Key_Escape); settle(panel)
        same(window.activeFocusItem, editor, "Header Help did not restore the exact search editor")
        check(picker.inputActive, "Header Help lost editor ownership")
        picker.clearSearch(); naturalKey(panel, Qt.Key_Down)
        checkHelp(panel, ["F", "/", "V"], ["G"])
        naturalKey(panel, Qt.Key_V)
        same(panel.testHub.destination, "sports", "Browse V did not review leagues")
        same(panel.settingsDestination, "sports", "Root retained the stale Teams settings destination")
        same(panel.testUtilityScroll.interactive, panel.testUtilityScroll.contentHeight > panel.testUtilityScroll.height,
          "Review leagues did not hand outer scrolling to Sports")
        check(panel.testUtilityScroll.contentHeight > panel.testUtilityScroll.height,
          "Long leagues fixture does not exercise outer scrolling")
        checkHelp(panel, ["Arrows"], ["V", "F", "G"])
        panel.testHub.selectDestination("teams"); settle(panel)
        check(!panel.testUtilityScroll.interactive, "Returning to Teams retained outer scrolling")
        var review = findChild(picker, "reviewLeaguesButton")
        check(review !== null, "Teams has no explicit Review leagues control")
        mouseClick(review, review.width / 2, review.height / 2, Qt.LeftButton, Qt.NoModifier, 20); settle(panel)
        same(panel.testHub.destination, "sports", "Pointer Review leagues did not open Sports")
        check(panel.testUtilityScroll.interactive, "Pointer Review leagues left outer scrolling disabled")
        same(JSON.stringify(store.settings), preferences, "Help/Review navigation changed preferences")
        panel.closeUtility(); settle(panel)

        store.feedbackAction = savedFeedback

        // Run the real first-use empty action and the integrated TeamPicker,
        // restoring only disposable in-memory fixture state afterward.
        var savedSettings = store.settings, savedStates = fetch.leagueStates, savedGames = fetch.games
        store.settings = Object.assign({}, savedSettings, {favoriteTeamIds: [], enabledLeagues: [], followedLeagueIds: []})
        fetch.leagueStates = []; fetch.games = []
        panel.selectDestination("following"); settle(panel)
        check(textItem(panel, "Make this your scoreboard") !== null, "Actual empty Following lacks setup guidance")
        var empty = panel.displayRows.findIndex(function(row) { return row.kind === "empty" && row.action && row.action.type === "choose-teams" })
        check(empty >= 0 && panel.displayRows[empty].action.label === "Choose teams", "First-use action is unclear")
        panel.setSelectedRow(empty); panel.testCatcher.forceActiveFocus(); naturalKey(panel, Qt.Key_Return)
        check(panel.settingsOpen && panel.testHub.destination === "teams", "Choose teams did not reach Teams Settings")
        check(picker.setupGuideVisible && picker.selectedCount === 0, "First-use Teams lacks its setup guide")
        naturalKey(panel, Qt.Key_Return)
        naturalKey(panel, Qt.Key_Down)
        var beforeHeight = picker.implicitHeight
        naturalKey(panel, Qt.Key_Return)
        check(picker.setupGuideVisible && picker.selectedCount === 1, "First favorite collapsed session guidance")
        same(picker.implicitHeight, beforeHeight, "First favorite shifted the integrated Teams layout")
        picker.cursorIndex = picker.visibleTeams.length - 1; picker.ensureCursorVisible(); wait(60)
        var bounds = picker.cursorBounds(), origin = picker.mapToItem(panel.testUtilityScroll, 0, 0)
        check(origin.y + bounds.top >= -1 && origin.y + bounds.bottom <= panel.testUtilityScroll.height + 1,
          "Last team row is clipped by the integrated settings viewport")
        panel.closeUtility(); settle(panel)
        store.settings = savedSettings; fetch.leagueStates = savedStates; fetch.games = savedGames
        panel.selectDestination("following"); settle(panel)
        same(JSON.stringify(store.settings), preferences, "First-use presentation did not restore in-memory preferences")
      }
      function checkScheduleSurface(panel, heading) {
        var page = panel.testSchedulePage
        check(panel.scheduleOpen && page.visible, "Schedule did not become the visible panel destination: "
          + JSON.stringify({open: panel.scheduleOpen, visible: page.visible, parentVisible: page.parent.visible,
            settings: panel.settingsOpen, details: panel.detailOpen, opened: panel.opened,
            parentHeight: page.parent.height, height: page.height}))
        check(!panel.testScoreContent.visible, "Scores remain visible behind the schedule page")
        check(!panel.testDetail.visible, "Game details remain visible behind the schedule page")
        same(panel.testHeaderTitle.text, heading, "Schedule did not own the shared header")
        check(!panel.testHeaderTitle.truncated, "Shared page title is clipped")
        same(findAll(panel, function(item) {
          return item.visible && "textFormat" in item && item.text === heading
            && item.font.pixelSize >= panel.testHeaderTitle.font.pixelSize
        }).length, 1, "Schedule has a duplicate title")
        var point = page.mapToItem(window.contentItem, 0, 0)
        check(page.width > 0 && page.height > 0 && point.x >= -1 && point.y >= -1
          && point.x + page.width <= window.width + 1 && point.y + page.height <= window.height + 1,
          "Schedule page exceeds the shared panel body")
        check(!panel.gameActionsOpen, "Game actions remain open over the schedule page")
      }
      function checkSchedulePage(panel) {
        var calendar = panel.testUpcomingCalendar
        var originalDate = panel.selectedDateKey
        var originalRowId = panel.selectedRowId
        var originalScrollOffset = panel.testList.contentY - panel.testList.originY
        var futureDate = DateModel.addDays(root.sample.dateKey, 21)
        var calls = fetch.refreshCalls
        var cancels = fetch.upcomingCancellations.length
        var priorTeamRequests = fetch.upcomingRequests.length
        check(panel.testCalendarButton.visible, "Calendar button is unavailable")
        naturalKey(panel, Qt.Key_G)
        check(panel.scheduleOpen && panel.opened && calendar.globalMode, "G must open the global calendar: "
          + JSON.stringify({schedule: panel.scheduleOpen, opened: panel.opened,
            globalMode: calendar.globalMode, team: panel.upcomingTeamId, settings: panel.settingsOpen,
            details: panel.detailOpen, standings: panel.standingsOpen, focus: panel.testCatcher.activeFocus,
            blocked: panel.testCatcher.blocked, history: panel.navigationStack}))
        check(panel.testCatcher.blocked, "Calendar did not take keyboard ownership")
        check(calendar.width > 0 && calendar.width <= root.uiCase.width, "Calendar exceeds viewport width")
        checkScheduleSurface(panel, "Calendar")
        same(fetch.upcomingRequests.length, priorTeamRequests, "Default global calendar requested a favorite-team schedule")
        check(fetch.globalRequests.length > 0, "Global calendar did not request its selected day")
        same(fetch.globalRequests[0].leagues.join(","), store.settings.followedLeagueIds.join(","),
          "Global calendar must admit followed leagues independently of favorites")
        same(calendar.selectedDateKey, originalDate)
        check(calendar.globalDayLoaded && calendar.agendaEntries.length > 0, "Global selected-day agenda missing")
        check(findAll(calendar, function(item) { return item.visible && "selectedDay" in item }).length === 42,
          "Global calendar must show its complete month grid")
        var globalCardRows=findAll(calendar,function(item){return item.visible&&"gameId" in item&&"dateKey" in item&&item.activeFocusOnTab})
        same(globalCardRows.length,calendar.agendaEntries.length,"Global cards lost or duplicated a listed game")
        for(var agendaRow of globalCardRows){
          var dayCard=find(agendaRow,function(item){return "scheduleCard" in item&&item.scheduleCard})
          check(dayCard!==null,"Global calendar retained a legacy matchup row")
          var awayFavorite=store.settings.favoriteTeamIds.indexOf(dayCard.game.awayTeam.id)!==-1
          var homeFavorite=store.settings.favoriteTeamIds.indexOf(dayCard.game.homeTeam.id)!==-1
          same(dayCard.leadAway,awayFavorite&&!homeFavorite,"Global card perspective differs from Following")
        }
        var globalOddsRow = globalCardRows.find(function(row) { return row.game.odds })
        checkAgendaOdds(calendar, globalOddsRow ? globalOddsRow.gameId : "")
        capture("calendar-global", window.contentItem)
        var leaguesAction = find(panel, function(item) {
          return item.visible && "tooltipText" in item && item.tooltipText === "Choose followed leagues"
        })
        check(leaguesAction !== null, "Global calendar lost its shared-header Leagues action")
        mouseClick(leaguesAction, leaguesAction.width / 2, leaguesAction.height / 2,
          Qt.LeftButton, Qt.NoModifier, 20)
        settle(panel)
        check(panel.settingsOpen && !panel.testSchedulePage.visible,
          "Calendar Leagues did not hand the panel to Settings " + JSON.stringify({settings:panel.settingsOpen,schedule:panel.scheduleOpen,
            opened:panel.opened,details:panel.detailOpen,buttonWidth:leaguesAction.width,buttonHeight:leaguesAction.height,
            position:leaguesAction.mapToItem(window.contentItem,0,0),focus:panel.testCatcher.activeFocus, blocked:panel.testCatcher.blocked}))
        same(panel.testHub.destination, "sports", "Leagues opened the wrong settings destination")
        naturalKey(panel, Qt.Key_Escape)
        checkScheduleSurface(panel, "Calendar")
        same(calendar.selectedDateKey, originalDate, "Leagues Settings return lost the preview day")
        var refreshSchedule = find(panel, function(item) {
          return item.visible && "tooltipText" in item && item.tooltipText === "Refresh schedule"
        })
        check(refreshSchedule !== null, "Schedule has no context-specific header refresh")
        var beforeRefresh = fetch.globalRequests.length
        mouseClick(refreshSchedule, refreshSchedule.width / 2, refreshSchedule.height / 2,
          Qt.LeftButton, Qt.NoModifier, 20)
        settle(panel)
        check(fetch.globalRequests.length > beforeRefresh
          && fetch.globalRequests[fetch.globalRequests.length - 1].force === true,
          "Schedule header refresh did not update its current day")
        same(fetch.refreshCalls, calls, "Schedule header refresh updated hidden scores")
        mouseMove(window.contentItem, 2, window.height - 2, 20)
        naturalKey(panel, Qt.Key_BracketLeft)
        naturalKey(panel, Qt.Key_BracketRight)
        naturalKey(panel, Qt.Key_T)
        naturalKey(panel, Qt.Key_S)
        naturalKey(panel, Qt.Key_R)
        same(panel.selectedDateKey, originalDate, "Schedule text keys changed hidden score date")
        check(!panel.standingsOpen && !panel.settingsOpen, "Schedule keys changed a hidden panel route")
        same(fetch.refreshCalls, calls, "Schedule R refreshed hidden scores")
        var requestCount = fetch.globalRequests.length
        naturalKey(panel, Qt.Key_Right)
        same(fetch.globalRequests.length, requestCount, "Moving a date cursor must not request that day yet")
        naturalKey(panel, Qt.Key_Return)
        var previewDate = DateModel.addDays(originalDate, 1)
        same(calendar.selectedDateKey, previewDate, "Enter did not preview the focused day")
        same(panel.selectedDateKey, originalDate, "Day preview committed the score date")
        var originalMonth = calendar.displayedMonthKey
        naturalKey(panel, Qt.Key_PageDown)
        check(calendar.displayedMonthKey !== originalMonth, "PageDown did not browse global month")
        same(calendar.selectedDateKey, calendar.displayedMonthKey, "Month navigation must preview its first day")
        same(panel.selectedDateKey, originalDate, "Month preview changed hidden score date")
        var globalJump = find(calendar, function(item) {
          return item.visible && "tooltipText" in item && item.tooltipText === "Open scores for the selected date"
        })
        check(globalJump !== null, "Global calendar has no View day")
        for (var tab = 0; tab < 20 && !globalJump.activeFocus; tab++) naturalKey(panel, Qt.Key_Tab)
        check(globalJump.activeFocus, "Global View day is not reachable by native Tab")
        var committedDate = calendar.selectedDateKey
        naturalKey(panel, Qt.Key_Return)
        check(!panel.scheduleOpen && panel.opened, "Global View day must return to scores")
        same(panel.selectedDateKey, committedDate)
        same(panel.activeDestination, "following", "Global View day must open Following")
        naturalKey(panel, Qt.Key_Escape)
        check(panel.scheduleOpen && calendar.globalMode, "Back from View day did not restore global calendar")
        same(calendar.selectedDateKey, committedDate, "Back lost preview date")
        var globalCardRow=find(calendar,function(item){return item.visible&&"gameId" in item&&"dateKey" in item&&item.activeFocusOnTab})
        check(globalCardRow!==null,"Global day has no card action")
        globalCardRow.forceActiveFocus();settle(panel)
        var globalCardContext=calendar.captureContext(), beforeCardGlobal=fetch.globalRequests.length
        naturalKey(panel,Qt.Key_Return)
        check(!panel.scheduleOpen&&panel.activeDestination==="following","Global card did not open Following scores")
        same(panel.selectedDateKey,committedDate,"Global card opened a different date")
        naturalKey(panel,Qt.Key_Escape)
        check(panel.scheduleOpen&&calendar.globalMode,"Global card Back lost Calendar")
        same(calendar.captureContext().gameId,globalCardContext.gameId,"Global card Back lost exact action")
        check(Math.abs(calendar.captureContext().scrollY-globalCardContext.scrollY)<1,"Global card Back lost viewport")
        check(fetch.globalRequests.slice(beforeCardGlobal).every(function(request){return request.dateKey===committedDate&&!request.force}),
          "Global card View day/Back requested a different or forced calendar day")
        same(fetch.upcomingRequests.length,priorTeamRequests,"Global card started a team-schedule request")
        naturalKey(panel, Qt.Key_Escape)
        check(!panel.scheduleOpen && panel.opened, "Calendar Escape did not restore scores")
        same(panel.selectedDateKey, originalDate)
        same(panel.selectedRowId, originalRowId, "Calendar Back changed score selection")
        if (!originalRowId) check(Math.abs(panel.testList.contentY - panel.testList.originY - originalScrollOffset) < 1,
          "Calendar Back lost unselected normalized scroll position")

        // Native focus traverses the selector, featured Next, controls and all
        // later rows. No direct focus calls or programmatic page opening.
        naturalKey(panel, Qt.Key_G)
        check(calendar.globalMode, "Every G opening must start in global mode")
        var teamPicker = find(calendar, function(item) {
          return item.visible && "popupOpen" in item && "options" in item
        })
        check(teamPicker !== null && teamPicker.options[0].value === "", "Global selector option missing")
        naturalKey(panel, Qt.Key_Tab)
        naturalKey(panel, Qt.Key_Return)
        check(teamPicker.popupOpen && panel.scheduleOpen, "Native Tab/Enter cannot open schedule selector")
        var expectedTeam = teamPicker.options[1].value
        keyClick(Qt.Key_Down)
        keyClick(Qt.Key_Return)
        settle(panel)
        same(calendar.teamId, expectedTeam)
        check(!calendar.globalMode && !teamPicker.popupOpen && panel.scheduleOpen, "Team selection lost schedule-page ownership")
        checkScheduleSurface(panel, "Team schedule")
        same(fetch.upcomingState.scope, "team")
        check(fetch.upcomingRequests.every(function(request) {
          return request.owner === panel.panelToken && request.teamId
            && DateModel.calendarDistance(request.endDate, request.startDate) === 34
        }), "Team intents are not owner-scoped 35-day windows")
        check(findAll(calendar, function(item) { return item.visible && "selectedDay" in item }).length === 0,
          "Team agenda must not retain a visible month grid")
        same(calendar.selectedDateKey, root.sample.dateKey, "Team schedule must anchor at Today")
        same(calendar.nextEntry.dateKey, futureDate, "Upcoming list did not bridge the21-day/month gap")
        same(calendar.agendaEntries.length, 8, "Uniform team agenda lost or duplicated games")
        check(calendar.agendaEntries.every(function(entry) { return entry.game.status === "scheduled" }), "Upcoming mixed completed results")
        check(find(calendar, function(item) { return item.visible && "text" in item && item.text === "Recent results" }) !== null,
          "Team agenda lost its view switch")
        checkAgendaOdds(calendar, calendar.agendaEntries[0].game.id)
        capture("upcoming", window.contentItem)
        var lastDate = calendar.agendaEntries[calendar.agendaEntries.length - 1].dateKey
        var lastRow = find(calendar, function(item) {
          return item.visible && item.activeFocusOnTab && "modelData" in item
            && item.modelData && item.modelData.dateKey === lastDate
        })
        check(lastRow !== null, "Last later game was not rendered")
        for (tab = 0; tab < 25 && !lastRow.activeFocus; tab++) {
          keyClick(Qt.Key_Tab)
          wait(35)
        }
        check(lastRow.activeFocus, "Later game beyond the sixth is unreachable by native Tab")
        var point = lastRow.mapToItem(window.contentItem, 0, 0)
        check(point.y >= -1 && point.y + lastRow.height <= window.height + 1,
          "Last focused agenda row is outside the schedule viewport")
        var agendaContext = calendar.captureContext()
        panel.openUtility("notifications")
        settle(panel)
        naturalKey(panel, Qt.Key_Escape)
        check(panel.scheduleOpen && calendar.teamId === expectedTeam, "Settings lost team agenda")
        var restoredAgenda = calendar.captureContext()
        same(restoredAgenda.focusKind, agendaContext.focusKind, "Settings lost agenda focus kind")
        same(restoredAgenda.gameId, agendaContext.gameId, "Settings lost focused agenda game")
        check(Math.abs(restoredAgenda.scrollY - agendaContext.scrollY) < 1, "Settings lost agenda scroll")
        checkAgendaDetails(panel, calendar, findChild(calendar, "agenda:" + restoredAgenda.gameId), false, true)
        naturalKey(panel, Qt.Key_PageDown)
        same(calendar.windowStartKey, DateModel.addDays(originalDate, 35), "Team PageDown did not browse35days")
        same(panel.selectedDateKey, originalDate)
        naturalKey(panel, Qt.Key_PageUp)
        same(calendar.nextEntry.dateKey, futureDate)
        var firstRow = find(calendar, function(item) {
          return item.visible && item.activeFocusOnTab && "modelData" in item
            && item.modelData && item.modelData.game && item.modelData.game.id === calendar.agendaEntries[0].game.id
        })
        check(firstRow !== null, "First upcoming game was not rendered")
        var networkCard=find(firstRow,function(item){return "broadcastLabel" in item && "scheduleCard" in item && item.scheduleCard})
        check(networkCard!==null && networkCard.broadcastLabel!=="", "Team schedule lost fixture broadcast networks")
        check(firstRow.Accessible.name.indexOf("TV and streaming: "+networkCard.broadcastLabel)!==-1,
          "View day action lost accessible broadcast networks")
        firstRow.forceActiveFocus()
        naturalKey(panel, Qt.Key_Return)
        check(!panel.scheduleOpen && panel.opened, "Team View day must return to scores")
        same(panel.selectedDateKey, futureDate)
        same(panel.activeDestination, expectedTeam.split(":")[0], "Team View day must select its league")
        naturalKey(panel, Qt.Key_Escape)
        check(panel.scheduleOpen && calendar.teamId === expectedTeam, "Back from team View day lost team agenda")
        same(calendar.nextEntry.dateKey, futureDate)
        var resultsButton = find(calendar, function(item) {
          return item.visible && "text" in item && item.text === "Recent results" && "clicked" in item
        })
        var beforeMode = calendar.captureContext()
        mouseClick(resultsButton, resultsButton.width / 2, resultsButton.height / 2)
        settle(panel)
        same(panel.upcomingViewId, "results", "Native results tab did not change schedule mode")
        same(calendar.viewId, "results")
        same(calendar.windowStartKey, DateModel.addDays(originalDate, -34), "Results did not request the past35days")
        same(fetch.upcomingRequests[fetch.upcomingRequests.length-1].endDate, originalDate)
        same(panel.selectedDateKey, originalDate, "Results tab changed the hidden score date")
        same(calendar.agendaEntries.length, 8, "Results lost normalized final games")
        check(calendar.agendaEntries.every(function(entry) { return entry.game.status === "final" }), "Results mixed upcoming games")
        var resultEntry = calendar.agendaEntries[calendar.agendaEntries.length-1]
        var resultRow = find(calendar, function(item) {
          return item.visible && item.activeFocusOnTab && "modelData" in item && item.modelData && item.modelData.game
            && item.modelData.game.id === resultEntry.game.id
        })
        capture("team-results", window.contentItem)
        resultRow.forceActiveFocus(); settle(panel)
        checkAgendaDetails(panel, calendar, resultRow, true, false)
        var resultContext = calendar.captureContext()
        naturalKey(panel, Qt.Key_Return)
        same(panel.selectedDateKey, resultEntry.dateKey, "Results View day selected the wrong local date")
        check(!panel.scheduleOpen)
        naturalKey(panel, Qt.Key_Escape)
        same(panel.upcomingViewId, "results", "Back lost Recent results mode")
        same(calendar.captureContext().gameId, resultContext.gameId, "Results Back lost canonical focus")
        check(Math.abs(calendar.captureContext().scrollY-resultContext.scrollY)<1, "Results Back lost its viewport")
        panel.openUtility("notifications"); settle(panel)
        naturalKey(panel, Qt.Key_Escape)
        same(panel.upcomingViewId, "results", "Settings lost Recent results mode")
        same(calendar.captureContext().gameId, resultContext.gameId, "Settings lost result focus")
        var upcomingButton = find(calendar, function(item) {
          return item.visible && "text" in item && item.text === "Upcoming" && "clicked" in item
        })
        mouseClick(upcomingButton, upcomingButton.width/2, upcomingButton.height/2); settle(panel)
        same(calendar.windowStartKey, beforeMode.selectedDateKey, "Mode switch lost the upcoming window")
        check(Math.abs(calendar.captureContext().scrollY-beforeMode.scrollY)<1, "Mode switch lost the upcoming viewport")
        mouseClick(resultsButton, resultsButton.width/2, resultsButton.height/2); settle(panel)
        same(calendar.windowStartKey, resultContext.selectedDateKey, "Mode switch lost results window")
        check(Math.abs(calendar.captureContext().scrollY-resultContext.scrollY)<1, "Mode switch lost results viewport")
        // The schedule rail owns team selection, keeps the current mode, and
        // restores each team's independent window/game/viewport. One team is
        // requested at a time through the existing owner.
        var rail = findChild(calendar, "scheduleTeamTabs")
        check(rail && rail.visible && rail.allTeamsLabel === "Calendar", "Team schedule rail missing or advertising an aggregate")
        check(!teamPicker.visible, "Team mode retained a duplicate selector")
        check(rail.options.length > 2 && rail.options.every(function(team) { return team.enabled }), "Schedule rail lost enabled favorites")
        var preferences = JSON.stringify(store.settings)
        var beforeTeams = calendar.captureContext()
        var secondTeam = rail.options.filter(function(team) { return team.id && team.id !== expectedTeam })[0].id
        var secondTab = find(rail, function(item) { return item.visible && "teamId" in item && item.teamId === secondTeam && "current" in item })
        check(secondTab, "Second schedule team was not rendered")
        rail.reveal(secondTab); wait(30)
        mouseClick(secondTab, secondTab.width/2, secondTab.height/2); settle(panel)
        same(calendar.teamId, secondTeam, "Team tab did not select its canonical schedule")
        same(calendar.viewId, "results", "Changing teams reset Recent results")
        same(calendar.windowStartKey, beforeTeams.selectedDateKey, "New team lost the compared date range")
        check(rail.inputActive, "Switching teams lost keyboard ownership of the rail")
        same(fetch.upcomingRequests[fetch.upcomingRequests.length-1].teamId, secondTeam)
        var originalTab = find(rail, function(item) { return item.visible && "teamId" in item && item.teamId === expectedTeam && "current" in item })
        rail.reveal(originalTab); wait(30)
        mouseClick(originalTab, originalTab.width/2, originalTab.height/2); settle(panel)
        same(calendar.teamId, expectedTeam)
        same(calendar.captureContext().gameId, beforeTeams.gameId, "Team switch lost the remembered result")
        check(Math.abs(calendar.captureContext().scrollY-beforeTeams.scrollY)<1, "Team switch lost the remembered viewport")
        check(rail.inputActive, "Restored team stole focus from its rail")
        naturalKey(panel, Qt.Key_Down)
        check(resultsButton.activeFocus, "Down from team rail did not reach the selected view")
        naturalKey(panel, Qt.Key_B)
        check(rail.inputActive, "B did not reach the team rail")
        var teamIndex=rail.options.findIndex(function(team) { return team.id === expectedTeam })
        var direction=teamIndex < rail.options.length-1 ? Qt.Key_Right : Qt.Key_Left
        var adjacent=rail.options[teamIndex+(direction===Qt.Key_Right?1:-1)].id
        naturalKey(panel, direction)
        same(calendar.teamId, adjacent, "Arrow did not select the adjacent schedule team")
        same(calendar.viewId, "results")
        check(rail.inputActive, "Arrow switching abandoned team navigation")
        naturalKey(panel, direction===Qt.Key_Right?Qt.Key_Left:Qt.Key_Right)
        same(calendar.teamId, expectedTeam)
        // Rapid selections cannot let a deferred earlier team reclaim focus.
        rail.teamSelected(secondTeam); rail.teamSelected(expectedTeam); settle(panel)
        same(calendar.teamId, expectedTeam)
        check(rail.inputActive && calendar.stateMatchesTeam, "Rapid team switching restored an obsolete selection")
        naturalKey(panel, Qt.Key_Tab)
        check(upcomingButton.activeFocus || resultsButton.activeFocus, "Native Tab did not leave the team rail for view controls")
        naturalKey(panel, Qt.Key_B)
        naturalKey(panel, Qt.Key_Backtab, Qt.ShiftModifier)
        check(!rail.inputActive && window.activeFocusItem !== null,
          "Backtab did not leave the team rail for the header")
        naturalKey(panel, Qt.Key_B)
        check(rail.inputActive, "Header B did not return to schedule team navigation")
        naturalKey(panel, Qt.Key_Down)
        check(resultsButton.activeFocus, "Rail Down lost the selected view after header focus")
        same(JSON.stringify(store.settings), preferences, "Schedule tabs changed preferences")
        check(panel.upcomingViewContexts.length <= 16, "Schedule navigation memory exceeded its bound")
        naturalKey(panel, Qt.Key_Escape)
        same(panel.selectedDateKey, originalDate)
        naturalKey(panel, Qt.Key_G)
        check(calendar.globalMode && panel.scheduleOpen, "Team selection leaked into next global opening")
        naturalKey(panel, Qt.Key_Escape)
        check(!panel.scheduleOpen && panel.opened, "Escape must keep host open")
        check(fetch.upcomingCancellations.length > cancels, "Schedule exit did not cancel its owner")
        var savedSettings = store.settings
        store.settings = Object.assign({}, savedSettings, {favoriteTeamIds: []})
        naturalKey(panel, Qt.Key_G)
        check(panel.scheduleOpen && calendar.globalMode && calendar.agendaEntries.length > 0,
          "Global calendar requires favorites despite followed leagues")
        naturalKey(panel, Qt.Key_Escape)
        store.settings = Object.assign({}, savedSettings, {favoriteTeamIds: [], followedLeagueIds: []})
        naturalKey(panel, Qt.Key_G)
        check(panel.scheduleOpen && calendar.globalMode && calendar.agendaEntries.length === 0,
          "No-followed global calendar shows games outside admission")
        check(calendar.teamOptions.length === 1 && calendar.teamOptions[0].value === "",
          "No-favorites calendar lost global selector")
        check(textItem(calendar, "Follow leagues to see their games") !== null
          || calendar.notice.summary.toLowerCase().indexOf("follow") !== -1,
          "No-followed global calendar lost its guidance")
        naturalKey(panel, Qt.Key_Escape)
        store.settings = savedSettings
        settle(panel)
        // Restore only the fixture route; every calendar assertion above used
        // real keyboard events and actual production signal handlers.
        panel.selectDestination("following")
        settle(panel)
      }
      function checkFollowingPolish(panel) {
        var originalSettings = JSON.stringify(store.settings)
        var projection = panel.followingProjection
        var allGames = panel.resultRows.filter(function(row) { return row.kind === "game" })
        same(projection.counts.all, allGames.length, "Overview count differs from existing Following union")
        same(projection.counts.live, allGames.filter(function(row) {
          return row.game.status === "live" || row.game.status === "intermission"
        }).length, "Live count differs from union")
        check(panel.testFollowingOverview.visible && projection.summary.indexOf("loaded games") !== -1,
          "Limited mixed slate summary did not qualify its counts")
        check(allGames.every(function(row) { return row.game.presentation.showLeagueContext }),
          "Mixed Following cards lost league context")
        naturalKey(panel, Qt.Key_F)
        same(panel.followingFilterId, "live", "F did not select Live")
        check(panel.resultRows.filter(function(row) { return row.kind === "game" }).every(function(row) {
          return row.game.status === "live" || row.game.status === "intermission"
        }), "Live admitted another game state")
        naturalKey(panel, Qt.Key_F)
        same(panel.followingFilterId, "favorites", "F did not select Favorites")
        var favorites = panel.resultRows.filter(function(row) { return row.kind === "game" })
        check(favorites.length > 10 && favorites.every(function(row) { return row.game.presentation.isFavorite }),
          "Favorites differs from favorite-side membership")
        naturalKey(panel, Qt.Key_Down)
        var index = -1
        for (var i = panel.displayRows.length - 1; i >= 0; i--) {
          var candidate = panel.displayRows[i]
          if (candidate.kind === "game" && candidate.game.league === "nhl"
              && store.settings.favoriteTeamIds.indexOf(candidate.game.awayTeam.id) === -1) { index = i; break }
        }
        check(index >= 0, "Missing nonfavorite away team in filtered busy fixture")
        panel.setSelectedRow(index)
        for (var pass = 0; pass < 3; pass++) {
          panel.testList.forceLayout()
          panel.testList.positionViewAtIndex(index, ListView.Center)
          wait(80)
        }
        var selected = panel.selectedRowId, scroll = panel.testList.contentY
        var selectedCard = find(panel.testList.itemAtIndex(index), function(item) { return item.visible && "awayLabel" in item })
        var beforeCardY = selectedCard.mapToItem(panel.testList, 0, 0).y
        check(scroll > 0, "Filtered fixture did not overflow")
        panel.testCatcher.forceActiveFocus()
        naturalKey(panel, Qt.Key_Return)
        check(panel.detailOpen, "Filtered Enter did not open detail")
        var detail = panel.testDetail
        naturalKey(panel, Qt.Key_F)
        same(panel.followingFilterId, "favorites", "Detail F changed hidden Following filter")
        naturalKey(panel, Qt.Key_Down)
        same(detail.cursorActions[detail.cursorIndex].id, "away-schedule")
        var nonfavorite = detail.game.awayTeam.id
        check(store.settings.favoriteTeamIds.indexOf(nonfavorite) === -1, "Away fixture must be nonfavorite")
        var snapshot = detail.captureContext()
        var favoriteCalls = store.favoriteCalls
        naturalKey(panel, Qt.Key_Return)
        check(panel.scheduleOpen && panel.upcomingTeamId === nonfavorite,
          "Nonfavorite detail team did not open agenda")
        checkScheduleSurface(panel, "Team schedule")
        same(panel.testUpcomingCalendar.windowStartKey, root.sample.dateKey, "Team schedule did not start Today")
        naturalKey(panel, Qt.Key_Escape)
        check(panel.detailOpen && !panel.scheduleOpen, "Team Back lost detail origin")
        same(detail.focusId, snapshot.focusId, "Team Back lost semantic detail action")
        same(store.favoriteCalls, favoriteCalls, "Team navigation mutated favorites")
        panel.openUtility("notifications")
        settle(panel)
        check(panel.settingsOpen, "Detail Settings did not open")
        var utilitySnapshot = panel.utilityReturnContext
        check(utilitySnapshot && utilitySnapshot.surface === "detail" && utilitySnapshot.detailGame,
          "Settings did not capture detail frame: " + JSON.stringify(utilitySnapshot))
        var hiddenDetailCursor = detail.cursorIndex
        check(panel.testCatcher.activeFocus && !panel.testCatcher.blocked,
          "Detail Settings did not acquire keyboard focus")
        var settingsCursor = panel.testHub.sectionCursor
        naturalKey(panel, Qt.Key_Down)
        same(panel.testHub.sectionCursor, Math.min(settingsCursor + 1, panel.testHub.destinations.length - 1),
          "Settings Down did not move visible section cursor")
        naturalKey(panel, Qt.Key_Return)
        check(panel.testHub.contentFocused, "Settings Enter did not reach visible settings content")
        same(detail.cursorIndex, hiddenDetailCursor, "Settings Down moved hidden detail cursor")
        naturalKey(panel, Qt.Key_Escape)
        check(panel.detailOpen && !panel.settingsOpen, "Settings return lost detail")
        same(detail.focusId, snapshot.focusId, "Settings return lost detail action")
        naturalKey(panel, Qt.Key_Escape)
        check(!panel.detailOpen && panel.followingFilterId === "favorites", "Detail Back lost Favorites")
        same(panel.selectedRowId, selected, "Filtered Back lost selected game")
        check(Math.abs(rowViewportY(panel, selected) - beforeCardY) < 1,
          "Filtered Back moved selected row: " + beforeCardY + " -> " + rowViewportY(panel, selected) + " list " + JSON.stringify({contentY:panel.testList.contentY,originY:panel.testList.originY,contentHeight:panel.testList.contentHeight,height:panel.testList.height,scroll:scroll}))
        panel.openUtility("notifications")
        settle(panel)
        naturalKey(panel, Qt.Key_F)
        same(panel.followingFilterId, "favorites", "Settings F changed hidden Following filter")
        naturalKey(panel, Qt.Key_Escape)
        same(panel.followingFilterId, "favorites")
        same(panel.selectedRowId, selected)
        check(Math.abs(rowViewportY(panel, selected) - beforeCardY) < 1, "Filtered Settings return lost row position")
        naturalKey(panel, Qt.Key_Menu)
        check(panel.gameActionsOpen && panel.testCatcher.blocked, "Selected Menu did not open")
        naturalKey(panel, Qt.Key_Return)
        check(panel.scheduleOpen && panel.upcomingTeamId === nonfavorite,
          "Score menu did not open nonfavorite agenda")
        naturalKey(panel, Qt.Key_Escape)
        same(panel.followingFilterId, "favorites")
        same(panel.selectedRowId, selected, "Score menu Back lost row")
        check(Math.abs(rowViewportY(panel, selected) - beforeCardY) < 1, "Score menu Back lost row position")
        naturalKey(panel, Qt.Key_F)
        same(panel.followingFilterId, "all", "F did not complete filter cycle")
        panel.selectDestination("nhl")
        settle(panel)
        check(!panel.testFollowingOverview.visible, "Overview leaked into league view")
        naturalKey(panel, Qt.Key_F)
        same(panel.followingFilterId, "all", "League F changed hidden Following filter")
        panel.selectDestination("following")
        settle(panel)
        same(JSON.stringify(store.settings), originalSettings, "Presentation navigation changed preferences")
        same(panel.navigationStack.length, 0, "Completed Back routes leaked history")
      }
      function checkFavoriteTeamLogos(panel) {
        var preferences = store.settings, leagueStates = fetch.leagueStates, logoSources = root.logoSources
        var first = "nba:2", last = "eng.1:382"
        var celtics = "https://a.espncdn.com/i/teamlogos/nba/500/bos.png"
        var city = "https://a.espncdn.com/i/teamlogos/soccer/500/382.png"
        var pixel = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMQ7XACAAGVAOB3/DECAAAAAElFTkSuQmCC"
        var fixtures = {}
        fixtures[celtics] = pixel
        fixtures[city] = pixel
        root.logoSources = fixtures
        fetch.leagueStates = leagueStates.map(function(state) { return Object.assign({}, state, {games: []}) })
        panel.close()
        settle(panel)
        logos.observations.requested = []
        logos.observations.enabled = true
        store.settings = Object.assign({}, preferences, {favoriteTeamIds: [first,"nhl:6","mlb:2","nfl:17",last]})
        settle(panel)
        check(logos.observations.requested.indexOf(celtics) === -1, "The closed popup requested a favorite logo")
        panel.open()
        settle(panel)
        var rail = panel.testTeamTabs
        var firstTab = find(rail, function(item) { return "teamId" in item && item.teamId === first })
        var lastTab = find(rail, function(item) { return "teamId" in item && item.teamId === last })
        check(firstTab && lastTab, "Fixture did not render the favorite tabs")
        var firstLogo = findChild(firstTab, "teamTabLogo")
        var lastLogo = findChild(lastTab, "teamTabLogo")
        same(firstLogo.status, Image.Ready, "Visible Celtics logo depended on the scoreboard")
        check(logos.observations.requested.indexOf(city) === -1, "Offscreen favorite requested a logo on open")
        var next = findChild(rail, "nextTeams")
        for (var step = 0; step < 6 && next.enabled; step++) {
          mouseClick(next, next.width/2, next.height/2)
          wait(30)
        }
        settle(panel)
        check(logos.observations.requested.indexOf(city) !== -1, "Scrolling did not admit the newly visible logo")
        same(lastLogo.status, Image.Ready, "Scrolled logo did not render")
        same(panel.followingTeamId, "", "Logo admission changed the selected team")
        logos.observations.enabled = false
        root.logoSources = logoSources
        store.settings = preferences
        fetch.leagueStates = leagueStates
        settle(panel)
      }
      function checkFavoriteOrdering(panel) {
        var saved = store.settings
        var initial = ["nfl:17", "nhl:6", "mlb:2"]
        store.settings = Object.assign({}, saved, {favoriteTeamIds: initial})
        panel.selectDestination("following")
        panel.setFollowingTeam("nhl:6")
        var toggleCount = store.favoriteCalls
        panel.openUtility("teams")
        wait(85)
        var requests = agendaRequestCounts()
        var picker = find(panel.testHub, function(item) { return "favoriteIds" in item && "visibleTeams" in item })
        check(picker && picker.visible, "Favorite team picker missing")
        picker.clearSearch()
        picker.setLeagueFilter("all")
        same(picker.visibleTeams.slice(0, 3).map(function(team) { return team.id }).join(","), initial.join(","),
          "Picker did not show saved favorite order")
        keyClick(Qt.Key_Return)
        tryVerify(function() { return picker.inputActive }, 800, "Teams search did not receive focus")
        keyClick(Qt.Key_Down, Qt.ControlModifier)
        same(store.settings.favoriteTeamIds.join(","), initial.join(","), "The search field reordered a favorite")
        if (!picker.inputActive) picker.focusSearch()
        keyClick(Qt.Key_Down)
        tryVerify(function() { return panel.testCatcher.activeFocus }, 800, "Browse did not return focus to the panel")
        keyClick(Qt.Key_Down)
        same(picker.visibleTeams[picker.cursorIndex].id, "nhl:6")
        keyClick(Qt.Key_Up, Qt.ControlModifier)
        tryVerify(function() { return store.settings.favoriteTeamIds[0] === "nhl:6" }, 800,
          "Ctrl+Up did not move the selected favorite")
        same(picker.visibleTeams[picker.cursorIndex].id, "nhl:6", "Keyboard reorder lost the selected team")
        var firstRow = findChild(picker, "favoritePickerTeam-nhl:6")
        var up = firstRow ? findChild(firstRow, "favoriteMoveUp") : null
        check(up && !up.enabled, "First favorite can still move up")
        mouseClick(up, up.width / 2, up.height / 2, Qt.LeftButton, Qt.NoModifier, 20)
        same(store.favoriteCalls, toggleCount, "An unavailable move toggled the favorite underneath it")
        keyClick(Qt.Key_Down, Qt.ControlModifier)
        tryVerify(function() { return store.settings.favoriteTeamIds[1] === "nhl:6" }, 800,
          "Ctrl+Down did not move the selected favorite")
        wait(55)
        var row = findChild(picker, "favoritePickerTeam-nhl:6")
        var down = row ? findChild(row, "favoriteMoveDown") : null
        check(down && down.enabled && down.Accessible.name.indexOf("Boston Bruins") !== -1,
          "Move down did not expose a named accessible action")
        mouseClick(down, down.width / 2, down.height / 2, Qt.LeftButton, Qt.NoModifier, 20)
        var expected = ["nfl:17", "mlb:2", "nhl:6"]
        tryVerify(function() { return store.settings.favoriteTeamIds[2] === "nhl:6" }, 800,
          "Pointer did not save the new favorite order")
        same(picker.visibleTeams[picker.cursorIndex].id, "nhl:6", "Pointer reorder lost the selected team")
        same(store.favoriteCalls, toggleCount, "Reordering toggled a favorite")
        same(JSON.stringify(store.settings.enabledLeagues), JSON.stringify(saved.enabledLeagues))
        same(JSON.stringify(store.settings.followedLeagueIds), JSON.stringify(saved.followedLeagueIds))
        keyClick(Qt.Key_Escape)
        tryVerify(function() { return !panel.settingsOpen }, 800, "Back did not leave Favorite teams")
        same(panel.followingTeamId, "nhl:6", "Reordering changed the active Following team")
        same(panel.testTeamTabs.options.slice(1).map(function(team) { return team.id }).join(","), expected.join(","),
          "Following tabs lost the saved order")
        same(panel.testFavoriteAgenda.teams.map(function(team) { return team.id }).join(","), expected.join(","),
          "All-favorites agenda tabs lost the saved order")
        var activeOrder = expected.filter(function(id) { return saved.enabledLeagues.indexOf(id.split(":")[0]) !== -1 })
        same(panel.testUpcomingCalendar.scheduleTeams.map(function(team) { return team.id }).join(","), activeOrder.join(","),
          "Team schedule tabs lost the saved order")
        same(panel.testUpcomingCalendar.teamOptions.slice(1).map(function(team) { return team.value }).join(","), activeOrder.join(","),
          "Calendar selector lost the saved order")
        same(agendaRequestCounts(), requests, "Favorite reordering started provider work")
        store.settings = saved
        panel.setFollowingTeam("")
      }

      function checkFavoriteReview(panel) {
        var preferences = store.settings
        store.favoriteReviewCalls = []
        store.settings = Object.assign({}, preferences, {
          favoriteTeamIds: ["nhl:6", "mlb:2"],
          favoriteTeamReviewIds: ["nfl:6", "nba:18"]
        })
        panel.selectDestination("following")
        panel.testCatcher.forceActiveFocus()
        settle(panel)
        var entry = findChild(panel, "reviewSavedFavorites")
        check(entry && entry.visible, "Following did not offer review for ambiguous favorites")
        same(entry.text, "Review saved favorites (2)")
        same(JSON.stringify(panel.favoriteTeamIds), '["nhl:6","mlb:2"]', "A pending ID became an active favorite")

        naturalKey(panel, Qt.Key_V)
        check(panel.settingsOpen && panel.settingsDestination === "teams", "Review did not open Favorite teams")
        var review = findChild(panel, "favoriteTeamReview")
        check(review && review.visible && review.activeFocus, "Keyboard review did not focus the prompt")
        var chicago = findChild(review, "favoriteReviewTeam-nfl:3")
        var dallas = findChild(review, "favoriteReviewTeam-nfl:6")
        check(chicago && dallas && chicago.enabled && dallas.enabled, "Missing one of the two choices")
        same(chicago.text, "Keep Chicago Bears")
        same(dallas.text, "Keep Dallas Cowboys")
        naturalKey(panel, Qt.Key_Down)
        check(chicago.activeFocus, "Down did not focus the first choice")
        naturalKey(panel, Qt.Key_Return)
        same(JSON.stringify(store.settings.favoriteTeamIds), '["nhl:6","mlb:2","nfl:3"]')
        same(JSON.stringify(store.settings.favoriteTeamReviewIds), '["nba:18"]')
        check(review.activeFocus, "The next unresolved favorite lost keyboard focus")
        var discard = findChild(review, "discardFavoriteReview")
        check(discard && discard.visible, "The next unresolved favorite cannot be discarded")
        mouseClick(discard, discard.width / 2, discard.height / 2)
        settle(panel)
        same(JSON.stringify(store.favoriteReviewCalls), '[["nfl:6","nfl:3"],["nba:18",""]]')
        same(JSON.stringify(store.settings.favoriteTeamIds), '["nhl:6","mlb:2","nfl:3"]')
        check(!review.visible, "Review stayed open after the final decision")
        panel.closeUtility()
        settle(panel)
        check(!entry.visible, "Following retained a review prompt with no pending choices")
        store.settings = preferences
        settle(panel)
      }
      function checkTeamTabs(panel) {
        panel.selectDestination("following")
        panel.setFollowingFilter("all")
        panel.setFollowingTeam("")
        panel.testCatcher.forceActiveFocus()
        settle(panel)
        var settings = store.settings
        var preferences = JSON.stringify(settings)
        var originalStates = fetch.leagueStates
        var rail = panel.testTeamTabs
        check(rail.visible && rail.height > 0, "Following lost its favorite-team tabs")
        same(rail.options.length, panel.followingTeams.length + 1, "Team tabs differ from canonical favorites")
        same(rail.options[0].id, "", "All teams must lead the favorite-team tabs")
        check(rail.options.length > 2, "Team rail fixture needs multiple favorites")
        var firstTeamId = rail.options[1].id
        var secondTeamId = rail.options[2].id
        var requestCounts = [fetch.refreshCalls, fetch.globalRequests.length, fetch.upcomingRequests.length]
        var nextTeams = findChild(rail, "nextTeams")
        var previousTeams = findChild(rail, "previousTeams")
        check(rail.overflowing && nextTeams.visible && nextTeams.enabled, "Following overflow needs a discoverable scroll action")
        mouseClick(nextTeams, nextTeams.width/2, nextTeams.height/2); wait(20)
        same(panel.followingTeamId, "", "Team scrolling changed Following selection")
        check(previousTeams.enabled, "Scrolled favorites cannot return left")
        mouseClick(previousTeams, previousTeams.width/2, previousTeams.height/2); wait(20)
        same(JSON.stringify([fetch.refreshCalls, fetch.globalRequests.length, fetch.upcomingRequests.length]),
          JSON.stringify(requestCounts), "Team scrolling started provider or schedule work")
        naturalKey(panel, Qt.Key_B)
        check(rail.inputActive && panel.testCatcher.blocked, "B did not transfer keyboard ownership to team tabs")
        naturalKey(panel, Qt.Key_Right)
        same(panel.followingTeamId, firstTeamId, "Right did not select the first favorite team")
        check(rail.inputActive, "Selecting a team stole focus from the team rail")
        var filteredGames = panel.resultRows.filter(function(row) { return row.kind === "game" })
        check(filteredGames.length > 0 && filteredGames.every(function(row) {
          return row.game.awayTeam.id === firstTeamId || row.game.homeTeam.id === firstTeamId
        }), "Team tab admitted another team's game")
        var focusedTab = find(rail, function(item) { return "teamId" in item && item.teamId === firstTeamId })
        check(focusedTab && focusedTab.activeFocus, "Selected favorite tab has no active focus")
        fetch.leagueStates = originalStates.map(function(state) {
          return Object.assign({}, state, {games: state.games.map(function(game) {
            return Object.assign({}, game, {clock: "00:01"})
          })})
        })
        settle(panel)
        same(find(rail, function(item) { return "teamId" in item && item.teamId === firstTeamId }), focusedTab,
          "Score polling rebuilt the active team tab")
        check(focusedTab.activeFocus && rail.inputActive, "Score polling stole team-tab keyboard focus")
        fetch.leagueStates = originalStates
        settle(panel)
        naturalKey(panel, Qt.Key_Right)
        same(panel.followingTeamId, secondTeamId, "Right did not advance between favorite teams")
        naturalKey(panel, Qt.Key_Left)
        same(panel.followingTeamId, firstTeamId, "Left did not restore the previous favorite team")
        naturalKey(panel, Qt.Key_Down)
        check(panel.testTeamScheduleShortcuts.inputActive && panel.testCatcher.blocked,
          "Down from a selected team did not reach its schedule shortcuts")
        naturalKey(panel, Qt.Key_Down)
        check(!rail.inputActive && panel.testCatcher.activeFocus && !panel.testCatcher.blocked,
          "Down did not return keyboard ownership to scores")
        naturalKey(panel, Qt.Key_B)
        naturalKey(panel, Qt.Key_Escape)
        check(panel.opened && !rail.inputActive && panel.testCatcher.activeFocus,
          "Escape from team tabs closed the panel or lost score focus")
        same(panel.followingTeamId, firstTeamId, "Leaving the rail cleared the chosen team")

        // The team rail owns arrows but keeps shell Tab, help, and Undo routes.
        naturalKey(panel, Qt.Key_B)
        naturalKey(panel, Qt.Key_Question, Qt.ShiftModifier)
        check(panel.helpOpen, "Team tabs lost contextual keyboard help")
        naturalKey(panel, Qt.Key_Escape)
        check(rail.inputActive && panel.opened, "Help did not return focus to the team rail")
        var switchDirections = []
        function recordSwitch(direction) { switchDirections.push(direction) }
        rail.panelSwitchRequested.connect(recordSwitch)
        naturalKey(panel, Qt.Key_Tab)
        naturalKey(panel, Qt.Key_Backtab, Qt.ShiftModifier)
        rail.panelSwitchRequested.disconnect(recordSwitch)
        same(JSON.stringify(switchDirections), JSON.stringify([1, -1]), "Team tabs lost shell Tab/Backtab routes")
        var oldFeedback = store.feedbackAction
        var undoCount = store.successfulUndos
        store.feedbackAction = {id: 909, summary: "Fixture team favorite changed", undone: false, severity: "info"}
        naturalKey(panel, Qt.Key_Z, Qt.ControlModifier)
        same(store.successfulUndos, undoCount + 1, "Team tabs swallowed global Undo")
        store.feedbackAction = oldFeedback
        naturalKey(panel, Qt.Key_Down)

        // Page to a visible pointer target before selecting it. No direct
        // signal or root-filter call substitutes for the rendered controls.
        panel.setFollowingTeam("")
        settle(panel)
        var tab = find(rail, function(item) { return "teamId" in item && item.teamId === firstTeamId })
        check(tab !== null, "First favorite tab has no native pointer target")
        var viewport = findChild(rail, "teamRailViewport")
        for (var attempt = 0; attempt < rail.options.length * 2; attempt++) {
          var target = tab.mapToItem(viewport, tab.width/2, tab.height/2)
          if (target.x >= 0 && target.x < viewport.width) break
          var scrollButton = target.x < 0 ? previousTeams : nextTeams
          check(scrollButton.enabled, "Offscreen team has no usable scroll arrow")
          mouseClick(scrollButton, scrollButton.width/2, scrollButton.height/2); wait(20)
        }
        var target = tab.mapToItem(viewport, tab.width/2, tab.height/2)
        check(target.x >= 0 && target.x < viewport.width, "Team scrolling did not expose the pointer target")
        mouseClick(tab, tab.width / 2, tab.height / 2)
        settle(panel)
        same(panel.followingTeamId, firstTeamId, "Pointer team tab did not filter scores")
        naturalKey(panel, Qt.Key_Down)
        var teamIndex = panel.displayRows.findIndex(function(row) { return row.kind === "game" })
        if (panel.testTeamScheduleShortcuts.inputActive) naturalKey(panel, Qt.Key_Down)
        check(teamIndex >= 0, "Selected team has no detail route")
        panel.setSelectedRow(teamIndex)
        settle(panel)
        var selectedId = panel.selectedRowId
        var beforeY = rowViewportY(panel, selectedId)
        naturalKey(panel, Qt.Key_Return)
        check(panel.detailOpen, "Team-filtered card did not open details")
        naturalKey(panel, Qt.Key_B)
        same(panel.followingTeamId, firstTeamId, "Detail B changed hidden team tabs")
        check(!rail.inputActive, "Detail B focused the hidden team rail")
        naturalKey(panel, Qt.Key_Escape)
        same(panel.followingTeamId, firstTeamId, "Detail Back lost the chosen favorite team")
        same(panel.selectedRowId, selectedId, "Detail Back lost the chosen team's game")
        check(Math.abs(rowViewportY(panel, selectedId) - beforeY) < 1,
          "Detail Back moved the team-filtered card")
        panel.openUtility("notifications")
        settle(panel)
        naturalKey(panel, Qt.Key_B)
        same(panel.followingTeamId, firstTeamId, "Settings B changed hidden team tabs")
        check(!rail.inputActive, "Settings B focused hidden team tabs")
        naturalKey(panel, Qt.Key_Escape)
        same(panel.followingTeamId, firstTeamId, "Settings Back lost the chosen favorite team")
        same(panel.selectedRowId, selectedId, "Settings Back lost the chosen team's game")
        check(Math.abs(rowViewportY(panel, selectedId) - beforeY) < 1,
          "Settings Back moved the team-filtered card")
        panel.setFollowingTeam("")
        settle(panel)
        panel.setFollowingTeam(firstTeamId)
        settle(panel)
        same(panel.selectedRowId, selectedId, "Changing team tabs lost per-team selected game")
        check(Math.abs(rowViewportY(panel, selectedId) - beforeY) < 1,
          "Changing team tabs lost per-team viewport")

        fetch.leagueStates = originalStates.map(function(state) {
          return Object.assign({}, state, {games: [], stale: false, loading: false,
            hasData: true, errorCode: "", errorSummary: ""})
        })
        settle(panel)
        same(panel.followingTeamId, firstTeamId, "An empty loaded day discarded the chosen team")
        same(rail.options.length, panel.followingTeams.length + 1, "Empty day removed favorite tabs")
        check(panel.resultRows.some(function(row) { return row.kind === "empty" && row.action && row.action.type === "show-all" }),
          "Team's empty loaded day lost its Show all recovery")
        var showAll = find(panel.testList, function(item) {
          return item.visible && "text" in item && item.text === "Show all games" && "clicked" in item
        })
        check(showAll !== null, "Empty team filter has no rendered Show all action")
        mouseClick(showAll, showAll.width / 2, showAll.height / 2)
        settle(panel)
        same(panel.followingTeamId, "", "Show all did not clear the selected team")
        same(panel.followingFilterId, "all", "Show all did not restore the All state filter")
        fetch.leagueStates = originalStates
        settle(panel)
        panel.setFollowingTeam(firstTeamId)
        var firstLeague = firstTeamId.split(":")[0]
        store.settings = Object.assign({}, settings, {
          enabledLeagues: settings.enabledLeagues.filter(function(id) { return id !== firstLeague }),
          followedLeagueIds: settings.followedLeagueIds.filter(function(id) { return id !== firstLeague })})
        settle(panel)
        var disabledTeam = panel.followingTeams.filter(function(team) { return team.id === firstTeamId })[0]
        check(disabledTeam && disabledTeam.enabled === false && disabledTeam.label.indexOf("Scores disabled") !== -1,
          "Disabled favorite vanished or lost its explicit scores-disabled label")
        same(panel.followingTeamId, firstTeamId, "Disabling a league discarded the chosen favorite team")
        check(panel.resultRows.every(function(row) { return row.kind !== "game" || row.game.league !== firstLeague }),
          "Disabled team's filter admitted disabled scores")
        store.settings = Object.assign({}, settings, {
          favoriteTeamIds: settings.favoriteTeamIds.filter(function(id) { return id !== firstTeamId })})
        settle(panel)
        same(panel.followingTeamId, "", "Removing the selected favorite left an orphaned team filter")
        check(!panel.followingTeams.some(function(team) { return team.id === firstTeamId }),
          "Removing a favorite left its old tab")
        store.settings = settings
        settle(panel)
        panel.setFollowingTeam(firstTeamId)
        panel.close(); panel.open(); settle(panel)
        same(panel.followingTeamId, "", "Reopening the panel did not reset team filtering to All teams")
        same(JSON.stringify(store.settings), preferences, "Team navigation changed saved preferences")
        same(JSON.stringify([fetch.refreshCalls, fetch.globalRequests.length, fetch.upcomingRequests.length]),
          JSON.stringify(requestCounts), "Team filtering started an extra provider or schedule request")
        same(panel.navigationStack.length, 0, "Team-filtered Back routes leaked navigation history")
      }
      function checkFollowingScheduleShortcuts(panel) {
        panel.selectDestination("following"); panel.setFollowingTeam("");panel.setFollowingFilter("all");settle(panel)
        var controls=panel.testTeamScheduleShortcuts, rail=panel.testTeamTabs
        var settings=store.settings, preferences=JSON.stringify(settings), states=fetch.leagueStates
        var scoreDate=panel.selectedDateKey, teamId=panel.followingTeams.filter(function(team){return team.enabled})[0].id
        check(controls.visible,"All teams lost its favorite agenda shortcuts")
        panel.setFollowingTeam(teamId);settle(panel)
        check(controls.visible&&controls.height>0,"Selected favorite lost its schedule shortcuts")
        var upcoming=findChild(controls,"followingUpcoming"), results=findChild(controls,"followingResults")
        for(var button of [upcoming,results]){
          var point=button.mapToItem(controls,0,0)
          check(point.x>=-1&&point.y>=-1&&point.x+button.width<=controls.width+1&&point.y+button.height<=controls.height+1,
            "Schedule shortcut escaped adaptive layout")
          var label=find(button,function(item){return item.visible&&"paintedWidth"in item&&item.text===button.text})
          check(label&&label.paintedWidth<=button.width+1,"Schedule shortcut text clipped")
        }
        panel.testCatcher.forceActiveFocus();naturalKey(panel,Qt.Key_B);naturalKey(panel,Qt.Key_Down)
        check(upcoming.activeFocus&&controls.inputActive&&panel.testCatcher.blocked,"Keyboard route did not reach schedule shortcuts")
        naturalKey(panel,Qt.Key_Right);check(results.activeFocus,"Right did not choose Recent results shortcut")
        naturalKey(panel,Qt.Key_Up);check(rail.inputActive,"Up did not restore team rail")
        naturalKey(panel,Qt.Key_Down)
        var directions=[]
        function record(direction){directions.push(direction)}
        controls.panelSwitchRequested.connect(record)
        naturalKey(panel,Qt.Key_Tab);naturalKey(panel,Qt.Key_Backtab,Qt.ShiftModifier)
        controls.panelSwitchRequested.disconnect(record)
        same(JSON.stringify(directions),JSON.stringify([1,-1]),"Schedule shortcuts swallowed shell Tab routes")
        var feedback=store.feedbackAction, undoCount=store.successfulUndos
        store.feedbackAction={id:910,summary:"Fixture favorite change",undone:false,severity:"info"}
        naturalKey(panel,Qt.Key_Z,Qt.ControlModifier)
        same(store.successfulUndos,undoCount+1,"Schedule shortcuts swallowed global Undo")
        store.feedbackAction=feedback
        naturalKey(panel,Qt.Key_Question,Qt.ShiftModifier)
        check(panel.helpOpen,"Schedule shortcuts lost contextual help")
        naturalKey(panel,Qt.Key_Escape);check(controls.inputActive,"Help did not restore shortcut focus")
        naturalKey(panel,Qt.Key_Down);check(panel.testCatcher.activeFocus&&!panel.testCatcher.blocked,"Down did not restore scores")

        function checkOpen(mode,before){
          check(panel.scheduleOpen&&panel.upcomingTeamId===teamId,"Shortcut did not open the selected canonical team")
          same(panel.upcomingViewId,mode,"Shortcut opened wrong schedule mode")
          same(fetch.upcomingRequests.length,before+1,"Shortcut started more than one schedule intent")
          var request=fetch.upcomingRequests[before]
          same(request.teamId,teamId)
          same(request.startDate,mode==="results"?DateModel.addDays(panel.todayDateKey,-34):panel.todayDateKey,"Shortcut used selected score date instead of current schedule window")
          same(request.endDate,DateModel.addDays(request.startDate,34),"Shortcut lost 35-day window")
        }
        var selectedId=panel.selectedRowId, selectedY=selectedId?rowViewportY(panel,selectedId):0
        var before=fetch.upcomingRequests.length
        mouseClick(results,results.width/2,results.height/2);settle(panel);checkOpen("results",before)
        naturalKey(panel,Qt.Key_Escape)
        check(!panel.scheduleOpen&&results.activeFocus,"Back lost Recent results chrome focus")
        same(panel.followingTeamId,teamId);same(panel.selectedDateKey,scoreDate);same(panel.selectedRowId,selectedId)
        if(selectedId)check(Math.abs(rowViewportY(panel,selectedId)-selectedY)<1,"Shortcut Back moved loaded-day score context")

        fetch.leagueStates=states.map(function(state){return Object.assign({},state,{games:[],loading:false,stale:false,hasData:true,errorCode:"",errorSummary:""})})
        function checkCompactRecovery(){
          var emptyIndex=panel.displayRows.findIndex(function(row){return row.kind==="empty"})
          var emptyDelegate=panel.testList.itemAtIndex(emptyIndex)
          check(emptyDelegate!==null,"Empty-day recovery delegate was not rendered")
          var fitted=panel.testHost.fittedContentHeight(panel.panelContentHeightRequest,Commons.Style.space(740))
          var compactBody=fitted-(panel.testHost.height-panel.testList.height)
          check(compactBody>=emptyDelegate.height-1,"Compact panel request clips empty-day recovery: "+compactBody+" < "+emptyDelegate.height)
        }
        // Allow the production resize timer to settle without the fixed-viewport
        // helper clearing its pending measurement request.
        panel.selectDate(DateModel.addDays(panel.todayDateKey,-10));panel.setFollowingFilter("all");wait(700)
        checkCompactRecovery()
        capture("following-team",window.contentItem)
        panel.setFollowingFilter("live");settle(panel)
        var emptyDate=panel.selectedDateKey
        check(!panel.resultRows.some(function(row){return row.kind==="game"}),"Empty-day fixture retained games")
        check(controls.visible,"Empty day removed selected team's schedule shortcuts")
        panel.testCatcher.forceActiveFocus();naturalKey(panel,Qt.Key_B);naturalKey(panel,Qt.Key_Down)
        before=fetch.upcomingRequests.length;naturalKey(panel,Qt.Key_Return);checkOpen("upcoming",before)
        keyClick(Qt.Key_Escape);wait(700)
        check(upcoming.activeFocus&&!panel.scheduleOpen,"Empty-day Back lost Upcoming shortcut focus")
        checkCompactRecovery()
        same(panel.followingTeamId,teamId);same(panel.followingFilterId,"live");same(panel.selectedDateKey,emptyDate)
        naturalKey(panel,Qt.Key_Right);before=fetch.upcomingRequests.length
        naturalKey(panel,Qt.Key_Return);checkOpen("results",before)
        keyClick(Qt.Key_Escape);wait(700)
        check(results.activeFocus&&!panel.scheduleOpen,"Empty-day Back lost results shortcut focus")
        checkCompactRecovery()
        same(panel.followingTeamId,teamId);same(panel.followingFilterId,"live");same(panel.selectedDateKey,emptyDate)
        var league=teamId.split(":")[0]
        store.settings=Object.assign({},settings,{enabledLeagues:settings.enabledLeagues.filter(function(id){return id!==league})});settle(panel)
        check(!controls.visible,"Disabled league exposed schedule shortcuts")
        before=fetch.upcomingRequests.length
        check(!panel.openTeamSchedule(teamId,"following-results","results"),"Disabled team admitted direct schedule")
        same(fetch.upcomingRequests.length,before,"Disabled shortcut started provider work")
        store.settings=Object.assign({},settings,{favoriteTeamIds:settings.favoriteTeamIds.filter(function(id){return id!==teamId})});settle(panel)
        check(panel.followingTeamId===""&&controls.visible,"Removed favorite did not return to the all-favorites shortcuts")
        store.settings=settings;fetch.leagueStates=states;panel.selectDate(scoreDate)
        panel.setFollowingTeam("");panel.setFollowingFilter("all");panel.testCatcher.forceActiveFocus();settle(panel)
        same(JSON.stringify(store.settings),preferences,"Schedule shortcuts changed preferences")
        same(panel.navigationStack.length,0,"Schedule shortcuts leaked Back frames")
      }

      function agendaRequestCounts(includeCancellations) {
        return JSON.stringify([fetch.refreshCalls, fetch.upcomingRequests.length, fetch.globalRequests.length,
          fetch.favoriteAgendaRequests.length, includeCancellations === false ? 0 : fetch.upcomingCancellations.length,
          service.dateSelections])
      }

      function checkAgendaOdds(schedule, gameId) {
        var row = findChild(schedule, "agenda:" + gameId)
        var card = row ? findChild(row, "scheduleMatchup") : null
        var odds = root.fixtureOdds.details
        check(card && card.cardStateLabel.includes(odds) && row.Accessible.name.includes(odds),
          "Scheduled odds should be visible and accessible by default")
        var requests = agendaRequestCounts()
        var startTime = card.game.startTime
        store.setBettingOddsVisible(false)
        wait(85)
        row = findChild(schedule, "agenda:" + gameId)
        card = row ? findChild(row, "scheduleMatchup") : null
        check(card && !card.cardStateLabel.includes(odds) && !row.Accessible.name.includes(odds),
          "Hidden odds remained in a schedule card or its accessible name")
        same(card.game.startTime, startTime, "Hiding odds changed the schedule time")
        same(card.game.odds.details, odds, "The presentation preference modified the source odds")
        same(agendaRequestCounts(), requests, "Odds setting requested a schedule refresh")
        store.setBettingOddsVisible(true)
        wait(65)
        row = findChild(schedule, "agenda:" + gameId)
        check(row && row.Accessible.name.includes(odds), "Re-enabling odds did not restore the schedule label")
        same(agendaRequestCounts(), requests, "Restoring odds requested provider work")
      }

      function checkAgendaDetails(panel, schedule, row, pointer, nestedTeam) {
        check(row !== null, "Could not locate the loaded Details row")
        var entry = row.modelData
        var date = panel.selectedDateKey
        var depth = panel.navigationStack.length
        var requests = agendaRequestCounts()
        row.forceActiveFocus()
        keyClick(Qt.Key_Right)
        var details = findChild(row, "agendaDetails")
        tryVerify(function() { return details && details.activeFocus }, 800,
          "Right did not focus the schedule Details action")
        wait(65)
        var before = schedule.captureContext()
        same(before.gameId, entry.game.id, "Details did not capture the intended game")
        check(before.scrollY > 0, "Details fixture did not exercise a scrolled viewport")
        if (pointer) {
          mouseClick(details, details.width / 2, details.height / 2, Qt.LeftButton, Qt.NoModifier, 20)
        } else keyClick(Qt.Key_Return)
        tryVerify(function() { return panel.detailOpen && !panel.scheduleOpen }, 800,
          "Schedule Details did not open its own view")
        wait(65)
        same(panel.navigationStack.length, depth + 1, "Details activated more than one route")
        same(panel.detailState.game.id, entry.game.id, "Schedule Details lost the canonical matchup")
        same(panel.detailDateKey, entry.dateKey, "Schedule Details used the wrong game date")
        same(panel.selectedDateKey, date, "Details changed the scoreboard date")
        check(!panel.detailState.stale && !panel.detailState.missing,
          "Current schedule details were labeled as missing or retained on a different scoreboard day")
        if (entry.timeKnown === false) check(textItem(panel.testDetail, "Time TBD") !== null,
          "Schedule details displayed a fabricated start time")
        same(agendaRequestCounts(), requests, "Opening Details started or canceled provider work")
        if (nestedTeam) {
          var matchup = panel.detailState.game
          var otherTeam = matchup.homeTeam.id === panel.upcomingTeamId ? matchup.awayTeam.id : matchup.homeTeam.id
          var teamsBefore = fetch.upcomingRequests.length
          check(panel.openTeamSchedule(otherTeam), "Details could not open an opponent's schedule")
          wait(90)
          same(fetch.upcomingRequests.length, teamsBefore + 1, "Opponent link did not make its usual schedule request")
          keyClick(Qt.Key_Escape)
          tryVerify(function() { return panel.detailOpen && panel.detailState.game.id === entry.game.id }, 800,
            "Returning from the opponent's schedule lost the original details")
          tryVerify(function() {
            for (var item = window.activeFocusItem; item; item = item.parent)
              if (item === panel.testDetail || item === panel.testCatcher) return true
            return false
          }, 800, "Details did not recover keyboard focus")
          requests = agendaRequestCounts()
        }
        keyClick(Qt.Key_Escape)
        tryVerify(function() {
          var restoredRow = findChild(schedule, "agenda:" + entry.game.id)
          var restoredDetails = restoredRow ? findChild(restoredRow, "agendaDetails") : null
          return panel.scheduleOpen && !panel.detailOpen && restoredDetails && restoredDetails.activeFocus
        }, 800, "Back did not return to the schedule and focus Details")
        wait(65)
        same(panel.navigationStack.length, depth, "Back leaked a Details history frame")
        var after = schedule.captureContext()
        same(after.gameId, before.gameId, "Back lost the original Details game")
        var restoredRow = findChild(schedule, "agenda:" + entry.game.id)
        var restoredDetails = restoredRow ? findChild(restoredRow, "agendaDetails") : null
        check(restoredDetails && restoredDetails.activeFocus, "Back lost the Details action focus")
        check(Math.abs(after.scrollY - before.scrollY) < 1, "Back shifted the schedule scroll position: "
          + JSON.stringify(before) + " -> " + JSON.stringify(after))
        check(Math.abs(after.rowY - before.rowY) < 1, "Back shifted the game within its viewport: "
          + before.rowY + " -> " + after.rowY)
        same(agendaRequestCounts(), requests, "Returning from Details started or canceled provider work")
        keyClick(Qt.Key_Left)
        wait(65)
      }

      function checkFavoriteAgenda(panel, testSpoilers) {
        panel.selectDestination("following"); panel.setFollowingTeam(""); panel.setFollowingFilter("all"); settle(panel)
        var shortcut = findChild(panel.testTeamScheduleShortcuts, "followingResults")
        var counts = [fetch.favoriteAgendaRequests.length, fetch.upcomingRequests.length, fetch.globalRequests.length]
        mouseClick(shortcut, shortcut.width / 2, shortcut.height / 2); settle(panel)
        var agenda = panel.testFavoriteAgenda
        var games = findChild(agenda, "favoriteAgendaGames")
        var load = findChild(agenda, "favoriteAgendaLoad")
        check(panel.favoriteAgendaOpen && agenda.visible && panel.scheduleSurface === "favorites", "All teams did not open the favorite agenda")
        same(findChild(agenda, "favoriteAgendaTeams").imageStore, logos, "Favorite agenda lost its shared logo store")
        same(panel.favoriteAgendaViewId, "results")
        same(panel.favoriteAgendaStart, DateModel.addDays(panel.todayDateKey, -34))
        same(agenda.entries.length, 0, "Cold agenda showed unverified games")
        check(agenda.coverage.some(function(team) { return team.status === "unloaded" }), "Cold agenda hid unknown coverage")
        naturalKey(panel, Qt.Key_PageUp)
        same(panel.favoriteAgendaStart, DateModel.addDays(panel.todayDateKey, -69), "Agenda range did not move 35 days")
        var upcoming = findChild(agenda, "favoriteAgendaUpcoming")
        mouseClick(upcoming, upcoming.width / 2, upcoming.height / 2); settle(panel)
        same(panel.favoriteAgendaViewId, "upcoming")
        same(fetch.favoriteAgendaRequests.length, counts[0], "Opening or switching the agenda requested schedules")
        mouseClick(load, load.width / 2, load.height / 2); settle(panel)
        same(fetch.favoriteAgendaRequests.length, counts[0] + 1, "Load schedules did not submit one intent")
        same(panel.favoriteAgendaRemaining, 6)
        same(agenda.entries.length, 12)
        checkAgendaOdds(agenda, agenda.entries[0].game.id)
        var teamId = fetch.favoriteAgendaSessions[panel.panelToken].windows[store.settings.favoriteTeamIds[0]].state.teamId
        same(agenda.coverage.find(function(team) { return team.id === teamId }).status, "partial",
          "A partial schedule published between panel ticks was shown as retained")
        check(agenda.entries.every(function(entry) { return !entry.stale }),
          "A schedule published between panel ticks showed stale cards")
        agenda.filterRequested(teamId); settle(panel)
        same(panel.favoriteAgendaFilterId, teamId)
        check(agenda.focusGame(4, ListView.Beginning), "Could not locate a virtualized agenda row")
        wait(60)
        var target = agenda.entries[4]
        checkAgendaDetails(panel, agenda, findChild(games, "agenda:" + target.game.id), false, false)
        var context = agenda.captureContext()
        check(Boolean(context.gameId), "Agenda row did not capture canonical focus")
        naturalKey(panel, Qt.Key_Return)
        check(!panel.scheduleOpen, "View day did not show scores")
        same(panel.activeDestination, target.game.league)
        same(panel.selectedDateKey, target.dateKey)
        naturalKey(panel, Qt.Key_Escape)
        check(panel.favoriteAgendaOpen && games.visible, "Back did not restore the favorite agenda")
        same(panel.favoriteAgendaFilterId, teamId)
        same(panel.favoriteAgendaViewId, "upcoming")
        same(agenda.captureContext().gameId, context.gameId, "Back lost its agenda selection")
        check(Math.abs(agenda.captureContext().rowY - context.rowY) < 1, "Back shifted the agenda viewport")
        same(JSON.stringify([fetch.favoriteAgendaRequests.length, fetch.upcomingRequests.length, fetch.globalRequests.length]),
          JSON.stringify([counts[0] + 1, counts[1], counts[2]]), "Favorite agenda navigation requested extra schedules")
        var results = findChild(agenda, "favoriteAgendaResults")
        mouseClick(results, results.width / 2, results.height / 2); settle(panel)
        mouseClick(load, load.width / 2, load.height / 2); settle(panel)
        check(agenda.entries.every(function(entry) { return entry.game.status === "final" }) && agenda.entries.length === 12,
          "Recent results did not render confirmed finals")
        same(panel.favoriteAgendaRemaining, 4, "Switching to results reset the popup allowance")
        var resultGameId = agenda.entries[5].game.id
        if (testSpoilers) {
          var providerWork = agendaRequestCounts()
          store.setSpoilerMode(true)
          wait(90)
          check(agenda.focusGame(5, ListView.Beginning), "Could not locate a hidden recent game")
          wait(60)
          var hiddenAgenda = findChild(games, "agenda:" + resultGameId)
          var hiddenScheduleCard = hiddenAgenda ? findChild(hiddenAgenda, "scheduleMatchup") : null
          check(hiddenScheduleCard && hiddenScheduleCard.resultsHidden && hiddenScheduleCard.outcome === null
            && hiddenAgenda.Accessible.name.includes("Results hidden") && !hiddenAgenda.Accessible.name.includes("3 – 2"),
            "Favorite agenda leaked a result or its outcome in the accessible label")
          store.setSpoilerMode(false)
          wait(80)
          same(agendaRequestCounts(), providerWork, "Spoiler mode requested new data for a loaded agenda")
        }
        check(agenda.focusGame(5, ListView.Beginning), "Could not locate a virtualized recent result")
        checkAgendaDetails(panel, agenda, findChild(games, "agenda:" + resultGameId), true, false)
        capture("favorite-agenda")
        naturalKey(panel, Qt.Key_Escape)
        check(!panel.scheduleOpen && shortcut.activeFocus, "Back lost the Following shortcut")
        panel.close(); panel.open(); settle(panel)
        check(!fetch.favoriteAgendaSessions[panel.panelToken], "Panel close retained the favorite agenda session")
      }
      function checkGameGroupHeadings(panel) {
        var headings = findAll(panel.testList, function(item) {
          return item.visible && item.objectName === "gameGroupHeading"
        })
        check(headings.length > 0, "Busy scores lost their game groups")
        for (var heading of headings) {
          var label = findChild(heading, "gameGroupLabel")
          check(label.paintedWidth <= heading.width + 1 && label.paintedHeight <= heading.height + 1,
            "Score group label clips: " + heading.text)
          check(UiContrast.contrastRatio(label.color, Commons.Color.popups.background) >= 4.5,
            "Quiet group label lost readable contrast")
          check(!heading.activeFocusOnTab, "Group label added a keyboard stop")
        }
        var component = Qt.createComponent(Qt.resolvedUrl("../../components/GameGroupHeading.qml"))
        same(component.status, Component.Ready, component.errorString())
        var probe = component.createObject(surface, {width: panel.testList.width, visible: false, text: "Today"})
        check(probe !== null, component.errorString())
        wait(20)
        var singleLineHeight = probe.height
        // Both the native virtual delegate and agenda depend on the measured
        // full height, including an unbroken provider-like label or markup.
        probe.text = "Wednesday, December 31, 2026 · " + "LongGroupLabel".repeat(8) + " <b>literal</b>"
        wait(20)
        var wrapped = findChild(probe, "gameGroupLabel")
        check(probe.height > singleLineHeight * 2, "Long group label did not grow beyond one line")
        check(wrapped.paintedWidth <= probe.width + 1 && wrapped.paintedHeight <= probe.height + 1,
          "Wrapped group label escapes its measured area")
        same(wrapped.textFormat, Text.PlainText, "Group heading interpreted markup")
        probe.text = "Today"; wait(20)
        same(probe.height, singleLineHeight, "Group heading retained obsolete wrapped height")
        probe.destroy()
      }
      function checkNotificationGame(panel) {
        var states = fetch.leagueStates
        var settings = store.settings
        var refreshCalls = fetch.refreshCalls
        var scheduleCalls = fetch.upcomingRequests.length + fetch.globalRequests.length + fetch.favoriteAgendaRequests.length
        var source = root.sample.games.find(function(game) { return game.league === "nhl" })
        var date = DateModel.addDays(service.todayDateKey, -1)
        var target = {gameId: source.id, league: source.league, dateKey: date}
        var game = Object.assign({}, source, {awayScore: 99,
          startTime: new Date(date + "T12:00:00").toISOString()})
        function setLeagueGames(games, loading) {
          fetch.leagueStates = states.map(function(state) {
            return state.leagueId === target.league ? Object.assign({}, state, {games: games,
              hasData: !loading, loading: loading, stale: false, errorCode: "", errorSummary: ""}) : state
          })
        }

        panel.close()
        panel.openNotificationGame({gameId: "", league: target.league, dateKey: date})
        check(!panel.opened, "An invalid notification target opened the popup")
        var dateSelections = service.dateSelections
        panel.openNotificationGame(target)
        settle(panel)
        check(panel.opened && !panel.detailOpen && panel.pendingNotificationGame,
          "Notification did not open the panel and wait for the intended slate")
        same(panel.selectedDateKey, date, "Notification opened the wrong local calendar date")
        same(service.dateSelections, dateSelections + 1, "Opening the old game changed the date more than once")
        setLeagueGames([source, game], false)
        settle(panel)
        check(panel.detailOpen, "The notification did not resolve to game details when its slate arrived")
        same(panel.detailState.game.id, target.gameId, "Notification opened a different matchup")
        same(panel.detailState.game.awayScore, 99, "A repeated ID overwrote the notified game's slate")
        same(panel.detailDateKey, date)
        same(panel.returnLabel, "Back to Following")
        setLeagueGames([source], false)
        settle(panel)
        check(panel.detailState.missing && panel.detailState.game.awayScore === 99,
          "The detail lost its last update or switched dates when the game was removed")
        naturalKey(panel, Qt.Key_Escape)
        check(panel.opened && !panel.detailOpen && panel.activeDestination === "following", "Back missed the Scores view")
        same(panel.selectedDateKey, date, "Back lost the notified date")
        same(service.dateSelections, dateSelections + 1, "Back selected another date")

        panel.openNotificationGame(target)
        settle(panel)
        check(!panel.detailOpen && textItem(panel.testChrome, "This game is no longer listed. Showing scores for this date."),
          "An older duplicate ID defeated the visible missing-game fallback")
        same(service.dateSelections, dateSelections + 1, "A same-day click initiated a new date selection")
        setLeagueGames([], true)
        panel.openNotificationGame(target)
        settle(panel)
        check(panel.pendingNotificationGame, "An incomplete slate was treated as missing")
        store.settings = Object.assign({}, settings, {enabledLeagues: settings.enabledLeagues.filter(function(id) {
          return id !== target.league
        })})
        settle(panel)
        check(!panel.detailOpen && textItem(panel.testChrome, "This league is turned off. Showing scores for this date."),
          "Disabling the pending league did not show the scores fallback")
        store.settings = settings

        panel.openNotificationGame(target)
        settle(panel)
        panel.selectDate(service.todayDateKey)
        setLeagueGames([source, game], false)
        settle(panel)
        check(!panel.detailOpen && !panel.pendingNotificationGame && !panel.notificationGameNotice,
          "Pending notification interrupted the user's subsequent date selection")
        fetch.leagueStates = states
        panel.close()
        panel.open()
        settle(panel)
        same(fetch.refreshCalls, refreshCalls, "Notification navigation forced a refresh")
        same(fetch.upcomingRequests.length + fetch.globalRequests.length + fetch.favoriteAgendaRequests.length,
          scheduleCalls, "Notification navigation started a schedule fetch")
      }

      function checkProductionDirection(panel) {
        panel.selectDestination("following")
        panel.setFollowingFilter("all")
        settle(panel)
        var originalStates = fetch.leagueStates
        var originalRows = panel.resultRows.filter(function(row) { return row.kind === "game" })
        check(originalRows.length > 0, "Loaded Following has no uniform game cards")
        check(originalRows.every(function(row) { return row.featured !== true }),
          "Following retained a featured card among uniform games")
        var trackedId = originalRows[0].game.id
        var canonicalId = originalRows[0].rowId
        var originalIds = originalRows.map(function(row) { return row.rowId }).sort()
        panel.close(); panel.open(); settle(panel)
        same(JSON.stringify(panel.resultRows.filter(function(row) { return row.kind === "game" })
          .map(function(row) { return row.rowId }).sort()), JSON.stringify(originalIds),
          "Reopening unchanged Following dropped or duplicated a uniform card")
        fetch.leagueStates = originalStates.map(function(state) {
          return Object.assign({}, state, {games: state.games.map(function(game) {
            return game.id === trackedId ? Object.assign({}, game, {status: "final", clock: null, awayScore: 9}) : game
          })})
        })
        wait(150)
        var tracked = panel.resultRows.filter(function(row) { return row.kind === "game" && row.game.id === trackedId })
        same(tracked.length, 1, "Score update duplicated or dropped the canonical card")
        same(tracked[0].rowId, canonicalId, "Score/state update replaced the canonical game identity")
        same(tracked[0].game.status, "final", "Uniform card retained an obsolete live state")
        same(tracked[0].game.awayScore, 9, "Uniform card retained an obsolete score")
        same(JSON.stringify(panel.resultRows.filter(function(row) { return row.kind === "game" })
          .map(function(row) { return row.rowId }).sort()), JSON.stringify(originalIds),
          "Score update duplicated or dropped another game")
        fetch.leagueStates = originalStates.map(function(state) {
          return Object.assign({}, state, {games: state.games.filter(function(game) { return game.id !== trackedId })})
        })
        wait(150)
        same(panel.resultRows.filter(function(row) { return row.rowId === canonicalId }).length, 0,
          "Removed game retained a stale card")
        same(panel.resultRows.filter(function(row) { return row.kind === "game" }).length, originalRows.length - 1,
          "Removing one game affected another card")
        fetch.leagueStates = originalStates
        wait(150)
        same(panel.resultRows.filter(function(row) { return row.rowId === canonicalId }).length, 1,
          "Recovered game did not reuse its canonical card identity")
        check(panel.resultRows.every(function(row) { return row.featured !== true }),
          "Recovered games reintroduced a featured card")

        var filter = find(panel.testFollowingOverview, function(item) { return "options" in item && "popupOpen" in item })
        check(filter !== null, "Following lost its native filter chooser")
        filter.open(); wait(80)
        check(filter.popupOpen && panel.testCatcher.blocked, "Filter chooser does not own keyboard input")
        var filterId = panel.followingFilterId, undoCount = store.successfulUndos
        var originalFeedback = store.feedbackAction
        store.feedbackAction = {id: 701, summary: "Favorite updated", undone: false, severity: "info"}
        keyClick(Qt.Key_F); keyClick(Qt.Key_Question); keyClick(Qt.Key_Z, Qt.ControlModifier); wait(80)
        same(panel.followingFilterId, filterId, "Open chooser changed the hidden Following filter")
        check(!panel.helpOpen, "Open chooser leaked ? into help")
        same(store.successfulUndos, undoCount, "Open chooser allowed background Undo")
        keyClick(Qt.Key_Escape); wait(80)
        check(!filter.popupOpen)
        store.feedbackAction = originalFeedback
        panel.testCatcher.forceActiveFocus()

        function navigation(label) {
          return find(panel, function(item) { return item.visible && "current" in item && "tooltipText" in item && item.text === label })
        }
        function clickTab(label) {
          var target = navigation(label)
          check(target !== null, "Missing primary navigation " + label)
          mouseClick(target, target.width/2, target.height/2)
          wait(150)
        }
        panel.selectDestination("nhl"); settle(panel)
        clickTab("Standings")
        check(panel.standingsOpen, "Standings tab did not open the selected league")
        clickTab("Calendar")
        check(panel.scheduleOpen && !panel.upcomingTeamId, "Calendar tab failed from standings")
        check(navigation("Calendar").current && !navigation("Standings").current, "Multiple primary pages appear selected")
        clickTab("Scores")
        check(!panel.scheduleOpen && !panel.standingsOpen && panel.activeDestination === "nhl", "Scores tab lost the selected league")
        panel.selectDestination("following"); settle(panel)
        clickTab("Standings")
        check(panel.testLeaguePicker.popupOpen && panel.choosingStandingsLeague, "Following standings did not request a league")
        var firstLeague = panel.tabItems[1].id
        keyClick(Qt.Key_Down); keyClick(Qt.Key_Return); wait(150)
        check(panel.standingsOpen && panel.activeDestination === firstLeague, "Native standings chooser did not open its league: " + panel.activeDestination + " expected " + firstLeague)
        panel.selectDestination("following"); settle(panel)
        same(panel.navigationStack.length, 0, "Primary navigation leaked history frames")
        function nestedCalendar() {
          var gameRow = panel.resultRows.filter(function(row) { return row.kind === "game" && row.game.league === "nhl" })[0]
          panel.openGameDetail(gameRow.game)
          panel.openTeamSchedule(gameRow.game.homeTeam.id)
          settle(panel)
          var calendar = panel.testUpcomingCalendar
          var rail = findChild(calendar, "scheduleTeamTabs")
          var calendarTab = find(rail, function(item) { return item.visible && "teamId" in item && item.teamId === "" && "current" in item })
          check(calendarTab, "Team schedule lost its Calendar route")
          rail.reveal(calendarTab); wait(30)
          mouseClick(calendarTab, calendarTab.width/2, calendarTab.height/2); wait(150)
          check(panel.scheduleOpen && calendar.globalMode && panel.navigationStack.length > 0,
            "Nested team rail did not expose global calendar")
        }
        nestedCalendar()
        clickTab("Scores")
        check(!panel.detailOpen && !panel.scheduleOpen && !panel.standingsOpen && !panel.navigationStack.length,
          "Scores tab restored a nested detail instead of the root page")
        nestedCalendar()
        clickTab("Standings")
        check(!panel.detailOpen && !panel.scheduleOpen && panel.testLeaguePicker.popupOpen,
          "Standings tab retained a nested detail under its chooser")
        keyClick(Qt.Key_Escape); wait(80)
        panel.testCatcher.forceActiveFocus()
        // The offscreen backend can retain hover after clicks reparent pages.
        // Deliver an actual border click so a stale tooltip cannot cover the
        // next header action. No editor or popup is open at this boundary.
        mouseMove(window.contentItem, 2, window.height - 2, 20)
        mouseClick(window.contentItem, 2, window.height - 2)
        wait(80)
      }
      function checkSettingsGeometry(panel, destination) {
        var hub = panel.testHub
        hub.selectDestination(destination)
        settle(panel)
        var section = find(hub, function(item) {
          if (!item.visible || !("cursorBounds" in item)) return false
          return destination === "sports" ? "actionsPerLeague" in item
            : destination === "notifications" ? "preferenceOptions" in item
            : "options" in item && "ticker" in item
        })
        check(section !== null, "Missing settings section: " + destination)
        section.moveCursor(10000)
        hub.ensureCursorVisible()
        settle(panel)
        var target = find(section, function(item) {
          return item.visible && "hasCursor" in item && item.hasCursor && item.width > 0 && item.height > 0
        })
        check(target !== null, "Settings cursor has no rendered target: " + destination)
        var local = target.mapToItem(section, 0, 0)
        var bounds = section.cursorBounds()
        check(bounds.top <= local.y + 1 && bounds.bottom >= local.y + target.height - 1,
          destination + " cursorBounds does not enclose its actual target: "
          + JSON.stringify(bounds) + " target " + local.y + ".." + (local.y + target.height))
        var mapped = target.mapToItem(panel.testUtilityScroll, 0, 0)
        check(mapped.y >= -1 && mapped.y + target.height <= panel.testUtilityScroll.height + 1,
          destination + " focused action is outside the visible settings viewport")
        return section
      }
      function checkSnoozeControls(panel) {
        var originalSettings = store.settings
        store.settings = Object.assign({}, originalSettings, {notifications: Object.assign({},
          originalSettings.notifications, {enabled: true})})
        var section = checkSettingsGeometry(panel, "notifications")
        section.moveCursor(section.previewCursor - section.cursorIndex)
        // From the preview, move to the snooze button through the normal keyboard route.
        naturalKey(panel, Qt.Key_Up)
        var action = find(section, function(item) { return item.visible && item.hasCursor === true })
        check(action && action.text === "Snooze for 1 hour", "Keyboard missed the Snooze action")
        naturalKey(panel, Qt.Key_Return)
        check(section.snoozed && action.text === "Resume alerts", "Snooze did not expose early resume")
        var status = find(section, function(item) {
          return item.visible && typeof item.text === "string" && item.text.startsWith("Snoozed until ")
        })
        check(status !== null, "Snooze did not show the absolute local resume time")
        var mapped = status.mapToItem(panel.testUtilityScroll, 0, 0)
        check(mapped.y >= -1 && mapped.y + status.height <= panel.testUtilityScroll.height + 1,
          "The resume time was outside the settings viewport")
        naturalKey(panel, Qt.Key_Return)
        check(!section.snoozed && action.text === "Snooze for 1 hour", "Resume left alerts snoozed")
        store.settings = originalSettings
      }
      function checkPregameLead(panel) {
        var originalSettings = store.settings
        store.settings = Object.assign({}, originalSettings, {notifications: Object.assign({},
          originalSettings.notifications, {enabled: true, pregameReminder: false})})
        var refreshCalls = fetch.refreshCalls
        var section = checkSettingsGeometry(panel, "notifications")
        section.moveCursor(section.previewCursor - section.cursorIndex)
        naturalKey(panel, Qt.Key_Up)
        naturalKey(panel, Qt.Key_Up)
        function choice(minutes) {
          return find(section, function(item) {
            return item.visible && "selected" in item && item.text === minutes + " min"
          })
        }
        var shortChoice = choice(15)
        var defaultChoice = choice(30)
        var longChoice = choice(60)
        check(shortChoice && defaultChoice && longChoice, "Pregame reminder choices are missing")
        check(defaultChoice.hasCursor && defaultChoice.selected, "The default reminder lead was not focused at 30 minutes")
        naturalKey(panel, Qt.Key_Return)
        check(longChoice.hasCursor && longChoice.selected && section.leadMinutes === 60,
          "Keyboard selection did not choose a 60-minute reminder")
        var mapped = shortChoice.mapToItem(panel.testUtilityScroll, 0, 0)
        check(mapped.y >= -1 && mapped.y + shortChoice.height <= panel.testUtilityScroll.height + 1,
          "Reminder choices were outside the settings viewport")
        mouseClick(shortChoice, shortChoice.width / 2, shortChoice.height / 2, Qt.LeftButton, Qt.NoModifier, 20)
        settle(panel)
        check(shortChoice.selected && section.leadMinutes === 15, "Pointer selection did not choose a 15-minute reminder")
        check(store.settings.notifications.pregameReminder === false, "Choosing a lead time enabled reminders")
        same(fetch.refreshCalls, refreshCalls, "Choosing a reminder lead time forced a refresh")
        store.settings = originalSettings
      }
      function checkTeamAlertPreferences(panel) {
        var originalSettings = store.settings
        var favorites = ["nhl:6", "nba:2"]
        var notifications = Object.assign({}, originalSettings.notifications, {enabled: true, scoreChange: true})
        store.settings = Object.assign({}, originalSettings, {favoriteTeamIds: favorites, notifications: notifications})
        var section = checkSettingsGeometry(panel, "notifications")
        var requests = agendaRequestCounts()
        var picker = findChild(section, "teamAlertsTeamPicker")
        var customize = findChild(section, "teamAlertsCustomizeToggle")
        check(picker && picker.visible && customize && !customize.checked, "A favorite should start with global alert types")
        same(picker.options.map(function(option) { return option.value }).join(","), favorites.join(","),
          "Team alerts did not follow the saved favorite order")
        same(picker.value, favorites[0], "Team alerts did not select the first favorite")
        check(!findChild(section, "teamAlertsEvent-scoreChange"), "Inherited team showed custom switches")

        section.moveCursor(section.customizeCursor - section.cursorIndex)
        naturalKey(panel, Qt.Key_Up)
        check(picker.hasCursor, "Keyboard did not reach the favorite picker")
        keyClick(Qt.Key_Return)
        tryVerify(function() { return picker.popupOpen && panel.testHub.inputActive }, 800,
          "The native team picker did not take keyboard focus")
        keyClick(Qt.Key_Down)
        keyClick(Qt.Key_Return)
        tryVerify(function() { return !picker.popupOpen && panel.testCatcher.activeFocus }, 800,
          "Choosing a favorite did not return keyboard focus to settings")
        same(picker.value, favorites[1], "Keyboard did not choose the second favorite")

        naturalKey(panel, Qt.Key_Down)
        var mapped = customize.mapToItem(panel.testUtilityScroll, 0, 0)
        check(mapped.y >= -1 && mapped.y + customize.height <= panel.testUtilityScroll.height + 1,
          "The team customization switch was outside the settings viewport")
        mouseClick(customize, customize.width / 2, customize.height / 2, Qt.LeftButton, Qt.NoModifier, 20)
        wait(65)
        check(customize.checked && customize.Accessible.checked, "Pointer did not customize the selected favorite")
        var scoreToggle = findChild(section, "teamAlertsEvent-scoreChange")
        check(scoreToggle && scoreToggle.checked && scoreToggle.Accessible.name.indexOf("Boston Celtics") !== -1,
          "Custom preferences did not start with the global alert types or name the selected favorite")
        keyClick(Qt.Key_Down)
        wait(35)
        naturalKey(panel, Qt.Key_Down)
        check(scoreToggle.hasCursor, "Keyboard did not reach the team's score-change switch")
        keyClick(Qt.Key_Space)
        wait(45)
        check(!scoreToggle.checked && !scoreToggle.Accessible.checked, "Keyboard did not disable team score changes")
        same(store.settings.teamNotifications[favorites[1]].scoreChange, false)
        same(SettingsModel.teamNotificationOverride(store.settings, favorites[0]), null,
          "Customizing the Celtics changed the Bruins' settings")
        same(JSON.stringify(store.settings.notifications), JSON.stringify(notifications),
          "Editing a team changed global notification settings")
        capture("team-notifications")

        keyClick(Qt.Key_Up)
        wait(35)
        naturalKey(panel, Qt.Key_Up)
        keyClick(Qt.Key_Return)
        wait(45)
        check(!customize.checked && !findChild(section, "teamAlertsEvent-scoreChange"),
          "Returning to global settings left the favorite customized")
        same(SettingsModel.teamNotificationOverride(store.settings, favorites[1]), null)
        same(agendaRequestCounts(), requests, "Editing team alerts started or canceled provider work")
        store.settings = originalSettings
      }
      function checkQuietHours(panel) {
        var section = checkSettingsGeometry(panel, "notifications")
        var requests = agendaRequestCounts()
        var toggle = findChild(section, "quietHoursToggle")
        var start = findChild(section, "quietHoursStart")
        var end = findChild(section, "quietHoursEnd")
        var status = findChild(section, "quietHoursStatus")
        check(toggle && start && end && status && !toggle.checked && !toggle.Accessible.checked,
          "Quiet hours should start off by default")
        same(start.value, "1320", "Default quiet hours start")
        same(end.value, "420", "Default quiet hours end")
        same(start.Accessible.name, "Quiet hours start")
        same(end.Accessible.name, "Quiet hours end")
        check(!start.options.some(function(option) { return option.value === 420 })
          && !end.options.some(function(option) { return option.value === 1320 }), "Equal times could be selected")

        check(end.hasCursor, "Keyboard navigation did not reach the end time")
        keyClick(Qt.Key_Return)
        tryVerify(function() { return end.popupOpen && panel.testHub.inputActive }, 800,
          "The quiet hours time list did not take keyboard focus")
        keyClick(Qt.Key_Down)
        keyClick(Qt.Key_Return)
        tryVerify(function() { return !end.popupOpen && panel.testCatcher.activeFocus }, 800,
          "Selecting a time did not return keyboard focus to settings")
        same(end.value, "450", "Quiet hours end selection")
        check(!store.settings.notifications.quietHours.enabled, "Editing times turned on quiet hours")

        naturalKey(panel, Qt.Key_Up)
        check(start.hasCursor, "Keyboard did not reach the start time")
        keyClick(Qt.Key_Return)
        tryVerify(function() { return start.popupOpen && panel.testHub.inputActive }, 800)
        keyClick(Qt.Key_Down)
        keyClick(Qt.Key_Return)
        tryVerify(function() { return !start.popupOpen && panel.testCatcher.activeFocus }, 800)
        same(start.value, "1350", "Quiet hours start selection")
        naturalKey(panel, Qt.Key_Up)
        check(toggle.hasCursor, "Keyboard did not reach the quiet hours toggle")
        mouseClick(toggle, toggle.width / 2, toggle.height / 2, Qt.LeftButton, Qt.NoModifier, 20)
        check(toggle.checked && toggle.Accessible.checked, "Pointer did not enable quiet hours")
        var quiet = store.settings.notifications.quietHours
        check(quiet.enabled && quiet.startMinutes === 1350 && quiet.endMinutes === 450,
          "Saved quiet hours did not use the selected overnight range")

        service.nowMs = new Date(2026, 11, 17, 23, 15).getTime()
        check(status.visible && status.text.startsWith("Quiet hours active until "), "Quiet hours were not shown active at night")
        check(status.text.endsWith(end.currentLabel()), "Status and picker used different clock formats")
        panel.testUtilityScroll.contentY = panel.testUtilityScroll.contentHeight - panel.testUtilityScroll.height
        wait(65)
        capture("quiet-hours")
        service.nowMs = new Date(2026, 11, 18, 7, 30).getTime()
        check(status.visible && status.text === "Ends the following day.", "Quiet hours remained active at the end time")
        store.setNotificationQuietHours(false, 1337, 437)
        same(start.value, "1337", "Start picker did not reflect a reloaded preference")
        same(end.value, "437", "End picker did not reflect a reloaded preference")
        check(!toggle.checked && start.options.some(function(option) { return option.value === 1337 })
          && end.options.some(function(option) { return option.value === 437 }), "Stored custom minutes were not displayed")
        same(agendaRequestCounts(), requests, "Quiet hours changed provider work")
      }
      function checkOddsSettings(panel, game) {
        var detail = panel.testDetail
        var odds = game.odds.details
        // Back from Settings clears the schedule owner even on a score page.
        // Check cancellations separately within each toggle's own action.
        var requests = agendaRequestCounts(false)
        var writes = store.oddsWrites
        panel.openSettings("ticker")
        settle(panel)
        naturalKey(panel, Qt.Key_Right)
        naturalKey(panel, Qt.Key_Return)
        same(panel.testHub.destination, "display", "Display is unreachable from the settings tabs")
        var toggle = findChild(panel.testHub, "bettingOddsToggle")
        check(toggle && toggle.visible && toggle.checked && toggle.Accessible.checked,
          "The legacy default should show odds")
        naturalKey(panel, Qt.Key_Down)
        var keyboardRequests = agendaRequestCounts()
        naturalKey(panel, Qt.Key_Space)
        same(agendaRequestCounts(), keyboardRequests, "Keyboard toggle started or canceled provider work")
        check(!toggle.checked && !toggle.Accessible.checked, "Keyboard did not hide betting odds")
        same(store.oddsWrites, writes + 1, "Keyboard changed the preference more than once")
        naturalKey(panel, Qt.Key_Escape)
        check(detail.visible && detail.oddsData === null && detail.oddsLabel() === ""
          && textItem(detail, "Pregame odds") === null && detail.sourceAvailable,
          "Hidden details still show betting content or lost their source")
        same(detail.game.odds.details, odds, "Detail odds data was mutated")
        key(panel, Qt.Key_Escape)
        panel.selectDestination(game.league)
        settle(panel)
        var score = visibleGame(panel, game.league).row
        check(!score.cardStateLabel.includes(odds) && !score.Accessible.name.includes(odds)
          && !score.Accessible.description.includes(odds), "Scores exposed hidden odds")
        panel.openSettings("display")
        settle(panel)
        var pointerRequests = agendaRequestCounts()
        mouseClick(toggle, toggle.width / 2, toggle.height / 2, Qt.LeftButton, Qt.NoModifier, 20)
        settle(panel)
        same(agendaRequestCounts(), pointerRequests, "Pointer toggle started or canceled provider work")
        check(toggle.checked && toggle.Accessible.checked, "Pointer did not restore betting odds")
        same(store.oddsWrites, writes + 2, "Pointer changed the preference more than once")
        naturalKey(panel, Qt.Key_Escape)
        score = visibleGame(panel, game.league).row
        check(score.cardStateLabel.includes(odds) && score.Accessible.name.includes(odds),
          "Restoring odds did not update the score card")
        same(agendaRequestCounts(false), requests, "Odds preference changed provider or score-date intent")
      }

      function checkSpoilerMode(panel, game) {
        var detail = panel.testDetail
        var requests = agendaRequestCounts(false)
        var originalSettings = store.settings
        panel.openSettings("display"); settle(panel)
        var setting = findChild(panel.testHub, "spoilerModeToggle")
        check(setting && setting.visible && !setting.checked && !setting.Accessible.checked,
          "Spoiler mode must be off by default")
        naturalKey(panel, Qt.Key_Return)
        naturalKey(panel, Qt.Key_Space)
        check(setting.checked && setting.Accessible.checked && store.settings.spoilerMode === true,
          "Native keyboard did not enable spoiler mode")
        naturalKey(panel, Qt.Key_Escape)
        var toggle = findChild(detail, "revealGame")
        check(detail.visible && toggle.visible && detail.resultsHidden && !detail.sourceAvailable
          && textItem(detail, "Results hidden") && detail.outcomeLabel() === null
          && detail.linesData === null && detail.statsData === null && detail.situationData === null
          && detail.oddsData === null && detail.extraLinks.length === 0
          && !findChild(detail, "detailScore0").visible,
          "Details exposed a score, result, related data, or direct spoiler link")
        same(panel.detailState.game.homeScore, game.homeScore, "Spoiler mode changed the canonical detail result")
        capture("spoiler-hidden")
        naturalKey(panel, Qt.Key_Down)
        same(detail.focusId, "reveal", "Reveal game is not reachable from Back")
        naturalKey(panel, Qt.Key_Return)
        check(!detail.resultsHidden && toggle.text === "Hide result" && detail.outcomeLabel()
          && findChild(detail, "detailScore1").text === String(game.homeScore),
          "Reveal did not restore the original matchup result")
        capture("spoiler-revealed")
        mouseClick(toggle, toggle.width / 2, toggle.height / 2, Qt.LeftButton, Qt.NoModifier, 20)
        settle(panel)
        check(detail.resultsHidden && toggle.text === "Reveal game", "Hide result did not cover the matchup again")
        toggle.Accessible.pressAction()
        settle(panel)
        check(!detail.resultsHidden, "Reveal game was unreachable to assistive technology")
        key(panel, Qt.Key_Escape)
        var revealed = visibleGame(panel, game.league).row
        check(!revealed.resultsHidden && revealed.outcome !== null, "Reveal was lost on Back to the same score card")
        check(panel.resultsHiddenForGame({id: "mlb:different-matchup", isValid: true, startTime: game.startTime},
          panel.selectedDateKey), "Revealing a game also revealed another matchup")
        panel.close(); panel.open(); settle(panel)
        panel.selectDestination(game.league); settle(panel)
        var masked = visibleGame(panel, game.league).row
        check(masked.resultsHidden && masked.outcome === null && masked.awayScoreLabel === ""
          && masked.homeScoreLabel === "" && masked.Accessible.name.includes("Results hidden"),
          "Reopening retained a reveal or exposed the score to assistive technology")
        var loads = table.loadCalls
        var refreshes = table.refreshCalls
        panel.openStandings(); settle(panel)
        panel.refresh(); settle(panel)
        same(table.loadCalls, loads, "Hidden standings requested results")
        same(table.refreshCalls, refreshes, "Hidden standings could be refreshed")
        check(panel.displayRows.length === 1 && panel.displayRows[0].title === "Standings hidden",
          "Standings exposed result-derived rankings")
        panel.toggleStandings()
        same(agendaRequestCounts(false), requests, "Spoiler mode or a reveal requested provider work")
        store.settings = originalSettings
        panel.openGameDetail(game); settle(panel)
      }

      function verifyClockFormat(panel, row) {
        check(row.game.status === "scheduled", "Clock fixture needs a scheduled game")
        var start = row.game.startTime
        var date = new Date(start)
        var requests = JSON.stringify([fetch.refreshCalls, fetch.globalRequests.length, fetch.upcomingRequests.length])
        panel.bar = clockBar
        same(row.startLabel, date.toLocaleTimeString(Qt.locale(), panel.gameTimeFormat), "12-hour score card")
        check(/[h]/.test(panel.gameTimeFormat) && /[aA]/.test(panel.gameTimeFormat), "Host 12-hour clock ignored")
        var firstLabel = row.startLabel
        clockBar.layoutConfig = {center: [{id: "omarchy.clock", format: "dddd HH:mm", verticalFormat: "h\nmm\nAP"}]}
        same(row.startLabel, date.toLocaleTimeString(Qt.locale(), panel.gameTimeFormat), "24-hour score card")
        check(row.startLabel !== firstLabel && row.Accessible.name.includes(row.startLabel),
          "Clock change did not reach the visible or accessible label")
        clockBar.vertical = true
        same(row.startLabel, firstLabel, "Vertical bar did not supply its own hour cycle")
        clockBar.vertical = false
        panel.bar = null
        same(row.game.startTime, start, "Time display changed the canonical timestamp")
        same(JSON.stringify([fetch.refreshCalls, fetch.globalRequests.length, fetch.upcomingRequests.length]), requests,
          "Changing the clock format requested provider data")
      }
      function firstRunCalls(kind) {
        return root.readText("first-run-requests.jsonl").trim().split("\n").map(function(line) { return JSON.parse(line) })
          .filter(function(event) { return !kind || event.kind === kind })
      }

      function clickCenter(item, message) {
        check(item && item.visible, message)
        var origin = item.mapToItem(window.contentItem, 0, 0)
        check(origin.y >= 0 && origin.y + item.height <= window.height, message + " is clipped")
        mouseClick(item, item.width / 2, item.height / 2, Qt.LeftButton, Qt.NoModifier, 20)
      }

      function checkFirstRun(component) {
        var liveService = Services.SportrayService
        var widget = liveService.acquireWidget()
        var panel = null
        try {
          tryVerify(function() { return liveService.settingsStore.ready && liveService.fetchService.hasData }, 8000)
          var fresh = liveService.settingsStore
          same(fresh.settings.favoriteTeamIds.length, 0, "Profile has existing favorites")
          same(fresh.settings.enabledLeagues.join(","), "nhl", "First-run league defaults changed")
          same(fresh.settings.followedLeagueIds.length, 0, "Profile has followed leagues")
          var today = liveService.todayDateKey
          root.sample = Object.assign({}, root.sample, {now: new Date(liveService.nowMs).toISOString()})
          same(firstRunCalls("score").map(function(call) { return call.league }).join(","), "nhl", "Expected one startup scoreboard")
          panel = component.createObject(surface, {service: liveService, settingsStore: fresh,
            width: root.uiCase.width, height: 640, barRegion: "right"})
          check(panel !== null, component.errorString())
          panel.open()
          panel.observedTodayDateKey = today
          settle(panel)
          capture("first-run-choose")
          clickCenter(textItem(panel.testList, "Choose teams"), "Choose teams action")
          settle(panel)
          check(panel.settingsOpen && panel.testHub.destination === "teams", "Choose teams did not open favorite settings")
          var search = find(panel.testHub, function(item) { return item.visible && item.placeholderText === "Search teams" })
          clickCenter(search, "Search favorite teams")
          for (var letter of "CELTICS") keyClick(letter.charCodeAt(0))
          naturalKey(panel, Qt.Key_Down)
          naturalKey(panel, Qt.Key_Return)
          same(fresh.settings.favoriteTeamIds.join(","), "nba:2", "Keyboard did not save the first favorite")
          same(fresh.settings.enabledLeagues.join(","), "nhl", "Favoriting silently enabled a league")
          same(fresh.settings.followedLeagueIds.length, 0, "Favoriting silently followed a league")
          naturalKey(panel, Qt.Key_Escape)
          check(!panel.settingsOpen && panel.activeDestination === "following", "Escape did not return to Following")
          var empty = panel.displayRows.find(function(row) { return row.kind === "empty" })
          check(empty && empty.action && empty.action.label === "Review NBA settings",
            "First disabled favorite offers " + JSON.stringify(empty))
          capture("first-run-disabled")
          same(firstRunCalls().length, 1, "Choose teams, adding a disabled favorite or Back fetched data")

          clickCenter(textItem(panel.testList, empty.action.label), "Review NBA settings")
          settle(panel)
          check(panel.settingsOpen && panel.testHub.destination === "sports", "Recovery did not open Sports settings")
          var enable = find(panel.testHub, function(item) {
            return item.visible && item.Accessible.name === "Enable NBA" && item.hasCursor
          })
          check(enable, "Recovery did not point to NBA's Enable control")
          var bounds = enable.mapToItem(panel.testUtilityScroll, 0, 0)
          capture("first-run-enable")
          check(bounds.y >= 0 && bounds.y + enable.height <= panel.testUtilityScroll.height,
            "NBA's Enable control was outside the visible settings area: " + bounds.y + ", "
            + panel.testUtilityScroll.height + ", " + panel.testUtilityScroll.contentY + ", " + panel.testUtilityScroll.contentHeight)
          var feedbackTop = panel.testFeedback.mapToItem(panel.testUtilityScroll, 0, 0).y
          check(panel.testFeedback.visible && bounds.y + enable.height <= feedbackTop,
            "The favorite confirmation covered NBA's Enable control")
          same(firstRunCalls().length, 1, "Reviewing NBA fetched data")
          var recoveryY = panel.utilityReturnContext.rowViewportY
          naturalKey(panel, Qt.Key_Escape)
          same(panel.selectedRowId, empty.rowId, "Back lost the recovery action")
          same(panel.selectedDateKey, today, "Back changed the score date")
          check(Math.abs(rowViewportY(panel, empty.rowId) - recoveryY) < 1 && panel.testCatcher.activeFocus,
            "Back changed the recovery position or focus")
          same(firstRunCalls().length, 1, "Back from NBA settings fetched data")

          naturalKey(panel, Qt.Key_B)
          naturalKey(panel, Qt.Key_Right)
          same(panel.followingTeamId, "nba:2", "Could not select the disabled favorite tab")
          naturalKey(panel, Qt.Key_Escape)
          naturalKey(panel, Qt.Key_Down)
          naturalKey(panel, Qt.Key_Return)
          check(panel.settingsOpen && panel.testHub.destination === "sports", "Disabled team tab did not offer recovery")
          same(firstRunCalls().length, 1, "Opening recovery from the team tab fetched data")
          if (root.uiCase.name === "narrow-large") {
            clickCenter(enable, "NBA Enable")
            settle(panel)
          } else naturalKey(panel, Qt.Key_Return)
          same(fresh.settings.enabledLeagues.join(","), "nhl,nba", "Enable targeted the wrong league")
          same(fresh.settings.followedLeagueIds.length, 0, "Enabling the favorite's league followed the full slate")
          tryVerify(function() { return liveService.fetchService.games.some(function(game) { return game.league === "nba" }) }, 8000)
          naturalKey(panel, Qt.Key_Escape)
          same(panel.followingTeamId, "nba:2", "Back dropped the first favorite tab")
          same(panel.selectedDateKey, today, "Back changed the date after enabling NBA")
          tryVerify(function() { return !liveService.logoImageStore.activeUrl && !liveService.logoImageStore.queuedUrls.length }, 2500)
          var warmed = firstRunCalls()
          same(warmed.filter(function(call) { return call.kind === "score" }).map(function(call) { return call.league }).join(","),
            "nhl,nba", "Enabling NBA did not make exactly one additional scoreboard request")
          var assets = warmed.filter(function(call) { return call.kind === "logo" })
          check(assets.length === 2 && assets[0].url !== assets[1].url, "Expected one background warm per matchup logo")

          naturalKey(panel, Qt.Key_End)
          naturalKey(panel, Qt.Key_Up)
          var gameRow = panel.displayRows[panel.selectedRowIndex]
          check(gameRow && gameRow.kind === "game" && panel.testList.contentY > panel.testList.originY,
            "Keyboard focus did not reach a scrolled game after enabling NBA")
          var gameY = rowViewportY(panel, gameRow.rowId)
          capture("first-run-game")
          naturalKey(panel, Qt.Key_Return)
          check(panel.detailOpen && panel.detailGame.id === gameRow.game.id, "Selected matchup did not open in Details")
          clickCenter(textItem(panel.testDetail, "Back"), "Details Back")
          settle(panel)
          same(panel.selectedDateKey, today, "Details Back changed the score date")
          same(panel.followingTeamId, "nba:2", "Details Back changed the favorite tab")
          same(panel.selectedRowId, gameRow.rowId, "Details Back changed the selected game")
          check(Math.abs(rowViewportY(panel, gameRow.rowId) - gameY) < 1 && panel.testCatcher.activeFocus,
            "Details Back changed scroll position or keyboard focus")
          same(firstRunCalls().length, warmed.length, "Details or Back made an extra request")

          var yesterday = DateModel.addDays(today, -1)
          naturalKey(panel, Qt.Key_BracketLeft)
          tryVerify(function() { return panel.selectedDateKey === yesterday && panel.activeView.leagueStates.some(function(state) {
            return state.leagueId === "nba" && state.hasData && !state.loading && !state.errorCode
          }) }, 8000)
          settle(panel)
          check(textItem(panel.testList, "No listed team games"), "A loaded empty day did not show the team empty state")
          var earlier = DateModel.addDays(today, -2)
          naturalKey(panel, Qt.Key_BracketLeft)
          tryVerify(function() { return panel.selectedDateKey === earlier && panel.activeView.leagueStates.some(function(state) {
            return state.leagueId === "nba" && state.errorCode === "offline"
          }) }, 8000)
          settle(panel)
          check(panel.displayRows.some(function(row) { return row.kind === "status" && row.status.affectedLeagues.some(function(state) {
            return state.leagueId === "nba" && state.errorCode === "offline"
          }) }), "An outage did not show its provider status")
          var daily = firstRunCalls("score").map(function(call) { return call.day + "/" + call.league }).sort()
          var expected = [today, yesterday, earlier].reduce(function(calls, day) {
            return calls.concat(day + "/nba", day + "/nhl")
          }, []).sort()
          same(daily.join(","), expected.join(","), "Expected just one request per enabled league and selected date")
          same(firstRunCalls("logo").length, assets.length, "Browsing empty or unavailable scores rewarmed logos")
          same(firstRunCalls("unexpected").length, 0, "First run attempted an unexpected provider route")
          tryVerify(function() { return !fresh.writePending }, 3000)
          console.log("FIRST_RUN_REQUESTS " + JSON.stringify(firstRunCalls()))
          console.log("FIRST_RUN_UI_PASS " + root.uiCase.name)
        } finally {
          if (panel) { panel.destroy(); wait(20) }
          liveService.releaseWidget(widget)
        }
      }

      function checkSeasonRecords(panel) {
        var nhl = NhlProvider.parseScoreResponse(root.readJson("records-nhl.json")).games[0]
        var nbaFeed = root.readJson("records-nba.json")
        var event = nbaFeed.events[0]
        // Pair the two teams present in the local standings fixture.
        event.competitions[0].competitors[1] = nbaFeed.events[2].competitions[0].competitors[1]
        var nba = EspnProvider.parseScoreboardResponse({events: [event]}, "nba").games[0]
        var parser = standingsFixtureParser.createObject(root)
        var parsed = parser.parseBody(JSON.stringify(root.readJson("records-standings.json").payload), "nba")
        parser.destroy()
        check(parsed && parsed.season && parsed.errors.length === 0, "Production standings parser lost the season window")
        table.leagueId = "nba"
        table.rows = parsed.rows
        table.season = parsed.season
        table.lastSuccessAt = "2026-11-24T12:00:00Z"
        fetch.leagueStates = [nhl, nba].map(function(game) {
          var slate = []
          for (var i = 0; i < 12; i++) {
            var id = String(Number(game.providerGameId) + i)
            slate.push(Object.assign({}, game, {id: game.league + ":" + id, providerGameId: id}))
          }
          return {leagueId: game.league, games: slate, hasData: true, lastSuccessAt: root.sample.now}
        })
        settle(panel)
        var requests = agendaRequestCounts()
        var tableRequests = table.loadCalls + table.refreshCalls
        var detail = panel.testDetail
        var section = findChild(detail, "detailSeasonRecords")
        check(section, "Details has no season records section")
        ;[{league: "nhl", away: "14-6-5", home: "17-5-4"},
          {league: "nba", away: "10-7", home: "7-9"}].forEach(function(expected) {
          panel.selectDestination(expected.league)
          settle(panel)
          var index = panel.displayRows.length - 3
          panel.setSelectedRow(index)
          panel.testList.positionViewAtIndex(index, ListView.Center)
          settle(panel)
          var rowId = panel.selectedRowId
          var y = rowViewportY(panel, rowId)
          var date = panel.selectedDateKey
          check(panel.testList.contentY > panel.testList.originY, "Details Back fixture did not scroll")
          key(panel, Qt.Key_Return)
          check(detail.visible && section.visible && textItem(section, expected.away) && textItem(section, expected.home),
            "Pregame records did not render for " + expected.league)
          var record = textItem(section, expected.away)
          check(record.Accessible.name.includes(expected.away), "Record was not exposed to assistive technology")
          if (expected.league === "nba") {
            var savedSeason = table.season
            table.season = null
            settle(panel)
            check(!section.visible && detail.seasonRecords === null, "Missing NBA season showed the records section")
            table.season = savedSeason
            settle(panel)
            check(section.visible, "Restoring a loaded NBA season did not restore records")
          }
          capture(expected.league + "-season-records")
          store.setSpoilerMode(true)
          settle(panel)
          check(detail.resultsHidden && !section.visible && detail.seasonRecords === null,
            "Spoiler mode exposed season records for " + expected.league)
          naturalKey(panel, Qt.Key_Down)
          same(detail.focusId, "reveal", "The spoiler reveal control lost keyboard reachability")
          naturalKey(panel, Qt.Key_Return)
          check(!detail.resultsHidden && !section.visible && detail.seasonRecords === null,
            "Revealing one game exposed standings-derived records")
          if (expected.league === "nba") capture("season-records-hidden")
          store.setSpoilerMode(false)
          settle(panel)
          check(section.visible, "Turning spoiler mode off did not restore records")
          clickCenter(textItem(detail, "Back"), "Details Back action")
          settle(panel)
          same(panel.activeDestination, expected.league, "Back changed the selected league")
          same(panel.selectedDateKey, date, "Back changed the date")
          same(panel.selectedRowId, rowId, "Back changed the selected game")
          check(Math.abs(rowViewportY(panel, rowId) - y) < 1 && panel.testCatcher.activeFocus,
            "Back changed scroll position or focus")
        })
        same(table.loadCalls + table.refreshCalls, tableRequests, "Details loaded or refreshed standings")
        same(agendaRequestCounts(), requests, "Opening Details, changing spoiler mode or Back requested provider data")
      }

      function formSchedule(league, teamId, abbreviation, file) {
        var start = "2026-11-02", end = "2026-11-24"
        var plan = UpcomingScheduleProvider.buildPlan(teamId, start, end, [{
          id: teamId, league: league, providerTeamId: teamId.split(":")[1], abbreviation: abbreviation
        }], {})
        var request = plan.requests.find(function(item) {
          return league === "nhl" ? item.monthKey === "2026-11" : item.seasonType === 2
        })
        check(request, "Missing reviewed schedule route for " + league)
        var response = UpcomingScheduleProvider.parseResponse(request, root.readText(file), {
          parseNhl: NhlProvider.parseScheduleResponse, parseEspn: EspnProvider.parseScoreboardResponse
        })
        check(response.accepted, "The schedule provider rejected the local " + league + " fixture: " + response.reason)
        return {
          updatedAtMs: root.demoNow, ttlMs: 60 * 1000,
          state: {scope: "team", teamId: teamId, hasData: true, loading: false, stale: false, failed: false,
            coverageStart: start, coverageEnd: end, coverageComplete: response.complete, partial: !response.complete,
            regularSeasonForm: response.regularSeasonForm ? [response.regularSeasonForm] : [], entries: response.entries}
        }
      }

      function checkRecentForm(panel) {
        var scenarios = [
          {league: "nhl", teamId: "nhl:54", abbreviation: "VGK", file: "form-nhl.json",
            matchup: "nhl:2026020385", latest: "WLLLL", spoken: "Win, Loss, Loss, Loss, Loss"},
          {league: "nba", teamId: "nba:2", abbreviation: "BOS", file: "form-nba.json",
            matchup: "nba:401909315", latest: "LLLLW", spoken: "Loss, Loss, Loss, Loss, Win"}
        ]
        var cache = {}
        fetch.leagueStates = scenarios.map(function(scenario) {
          var record = formSchedule(scenario.league, scenario.teamId, scenario.abbreviation, scenario.file)
          var matchup = record.state.entries.find(function(entry) { return entry.game.id === scenario.matchup })
          check(matchup && matchup.game.status === "scheduled", "Target matchup missing from " + scenario.file)
          cache[scenario.teamId] = record
          // Give the real scheduled matchup a scrolled row in each score slate.
          var slate = []
          for (var i = 12; i > 0; i--) {
            var id = "form-fixture-" + i
            var start = new Date(Date.parse(matchup.game.startTime) - i * 60000).toISOString()
            slate.push(Object.assign({}, matchup.game, {id: scenario.league + ":" + id, providerGameId: id, startTime: start}))
          }
          slate.push(matchup.game)
          return {leagueId: scenario.league, games: slate, hasData: true, lastSuccessAt: root.sample.now}
        })
        fetch.favoriteAgendaCache = cache
        settle(panel)
        var requests = agendaRequestCounts()
        var tableRequests = table.loadCalls + table.refreshCalls
        var detail = panel.testDetail
        var section = findChild(detail, "detailRecentForm")
        var away = findChild(detail, "recentFormAway")
        var home = findChild(detail, "recentFormHome")
        check(section && away && home, "Details has no team form presentation")
        scenarios.forEach(function(scenario) {
          panel.selectDestination(scenario.league)
          settle(panel)
          var index = panel.displayRows.findIndex(function(row) { return row.game && row.game.id === scenario.matchup })
          panel.setSelectedRow(index)
          panel.testList.positionViewAtIndex(index, ListView.Center)
          settle(panel)
          var rowId = panel.selectedRowId
          var y = rowViewportY(panel, rowId)
          var date = panel.selectedDateKey
          check(panel.testList.contentY > panel.testList.originY, "Details Back fixture did not scroll")
          key(panel, Qt.Key_Return)
          check(detail.visible && section.visible && away.visible && !home.visible,
            "Pregame form did not render only for the covered team in " + scenario.league)
          same(away.outcomes.map(function(result) { return result.shortLabel }).join(""), scenario.latest,
            "Displayed results lost newest-first order")
          check(findChild(away, "outcomeBadgeText").visible && away.Accessible.name.includes(scenario.spoken),
            "Form badges or accessible results are missing")
          capture(scenario.league + "-recent-form")

          fetch.favoriteAgendaCache = {}
          settle(panel)
          check(!section.visible && detail.recentForm === null, "Details showed recent form with an empty cache")
          var record = cache[scenario.teamId]
          var partial = Object.assign({}, record.state, {
            coverageComplete: false, partial: true, regularSeasonForm: []
          })
          fetch.favoriteAgendaCache = {[scenario.teamId]: Object.assign({}, record, {state: partial})}
          settle(panel)
          check(!section.visible && detail.recentForm === null, "Details showed recent form from incomplete coverage")
          fetch.favoriteAgendaCache = cache
          settle(panel)
          check(section.visible && away.visible && !home.visible, "Restoring the schedule cache did not restore team form")

          store.setSpoilerMode(true)
          settle(panel)
          check(detail.resultsHidden && !section.visible && detail.recentForm === null,
            "Spoiler mode exposed recent results for " + scenario.league)
          naturalKey(panel, Qt.Key_Down)
          same(detail.focusId, "reveal", "Adding form changed the spoiler reveal action's position")
          naturalKey(panel, Qt.Key_Return)
          check(!detail.resultsHidden && !section.visible && detail.recentForm === null,
            "Revealing a matchup exposed its teams' recent results")
          if (scenario.league === "nba") capture("recent-form-hidden")
          store.setSpoilerMode(false)
          settle(panel)
          check(section.visible, "Turning spoiler mode off did not restore form")
          if (scenario.league === "nhl") naturalKey(panel, Qt.Key_Escape)
          else {
            clickCenter(textItem(detail, "Back"), "Details Back action")
            settle(panel)
          }
          same(panel.activeDestination, scenario.league, "Back changed the selected league")
          same(panel.selectedDateKey, date, "Back changed the date")
          same(panel.selectedRowId, rowId, "Back changed the selected game")
          check(Math.abs(rowViewportY(panel, rowId) - y) < 1 && panel.testCatcher.activeFocus,
            "Back changed scroll position or focus")
        })
        same(table.loadCalls + table.refreshCalls, tableRequests, "Details loaded or refreshed standings")
        same(agendaRequestCounts(), requests, "Opening Details, changing spoiler mode or Back requested provider data")
      }

      function checkNhlGoals(panel) {
        var finalEvent = root.readJson("goal-summary.json").games[0]
        var liveEvent = Object.assign({}, finalEvent, {gameState: "LIVE", gameOutcome: null,
          periodDescriptor: {number: 3, periodType: "REG"}, clock: {timeRemaining: "08:15", running: true},
          awayTeam: Object.assign({}, finalEvent.awayTeam, {score: 1}), goals: finalEvent.goals.slice(0, 2)})
        var filler = []
        function publish(event) {
          var result = NhlProvider.parseScoreResponse({games: [event]})
          check(result.errors.length === 0 && result.games.length === 1, "NHL fixture failed to parse")
          fetch.leagueStates = [{leagueId: "nhl", games: filler.concat(result.games),
            hasData: true, lastSuccessAt: root.sample.now}]
          return result.games[0]
        }
        var liveGame = publish(liveEvent)
        for (var i = 14; i > 0; i--) {
          var start = new Date(Date.parse(liveGame.startTime) - i * 60000).toISOString()
          filler.push(Object.assign({}, liveGame, {id: "nhl:goal-fixture-" + i,
            providerGameId: "goal-fixture-" + i, startTime: start, goalSummary: null}))
        }
        publish(liveEvent)
        panel.selectDestination("nhl")
        settle(panel)
        var index = panel.displayRows.findIndex(function(row) { return row.game && row.game.id === liveGame.id })
        check(index >= 0, "The NHL Scores slate is missing the game")
        panel.setSelectedRow(index)
        panel.testList.positionViewAtIndex(index, ListView.Center)
        settle(panel)
        var rowId = panel.selectedRowId
        var y = rowViewportY(panel, rowId)
        var date = panel.selectedDateKey
        check(panel.testList.contentY > panel.testList.originY, "The NHL Scores slate did not scroll")
        var requests = agendaRequestCounts()
        var standings = table.loadCalls + table.refreshCalls
        key(panel, Qt.Key_Return)
        var detail = panel.testDetail
        var section = findChild(detail, "detailGoalSummary")
        var original = "2nd 14:23 · PIT · Sidney Crosby"
        var second = "3rd 10:18 · TBL · Jeffrey Viel"
        check(detail.visible && section && section.visible && textItem(section, original) && textItem(section, second),
          "Live Details did not show both goals")
        capture("nhl-goals-live")

        var revised = Object.assign({}, liveEvent.goals[0], {
          firstName: {default: "Bryan"}, lastName: {default: "Rust"}})
        publish(Object.assign({}, liveEvent, {goals: [revised],
          homeTeam: Object.assign({}, liveEvent.homeTeam, {score: 0})}))
        settle(panel)
        var correction = "2nd 14:23 · PIT · Bryan Rust"
        check(textItem(section, correction) && !textItem(section, original) && !textItem(section, second),
          "A corrected scorer or rescinded goal remained in the live summary")
        same(detail.focusId, "back", "A live score update moved Details focus")

        publish(Object.assign({}, liveEvent, {goals: liveEvent.goals.slice(0, 1)}))
        settle(panel)
        check(!section.visible && detail.goalSummary === null, "An incomplete list remained visible after a poll")
        publish(liveEvent)
        store.setSpoilerMode(true)
        settle(panel)
        check(!section.visible && detail.goalSummary === null && !detail.game.goalSummary,
          "Spoiler mode leaked scorer data into the Details view")
        capture("nhl-goals-hidden")
        naturalKey(panel, Qt.Key_Down)
        same(detail.focusId, "reveal", "Goal rows displaced the Reveal action")
        naturalKey(panel, Qt.Key_Return)
        check(section.visible && textItem(section, original), "Reveal did not restore the goal summary")
        naturalKey(panel, Qt.Key_Return)
        check(!section.visible, "Hide result did not clear the goal summary")
        store.setSpoilerMode(false)
        settle(panel)
        naturalKey(panel, Qt.Key_Escape)
        same(panel.selectedDateKey, date, "Back changed the date")
        same(panel.selectedRowId, rowId, "Back changed the game")
        check(Math.abs(rowViewportY(panel, rowId) - y) < 1 && panel.testCatcher.activeFocus,
          "Back did not restore scroll and focus")
        key(panel, Qt.Key_Return)
        publish(finalEvent)
        settle(panel)
        check(detail.finalPresentation && section.visible && textItem(section, "PIT won shootout"),
          "A final scoreboard update did not label the shootout winner")
        check(detail.goalSummary.goals.length === 2 && !textItem(section, "Shootout 00:00 · PIT · S. Crosby"),
          "The placeholder shootout clock was shown as a goal")
        capture("nhl-goals-final")
        same(agendaRequestCounts(), requests, "Goal presentation requested provider data")
        same(table.loadCalls + table.refreshCalls, standings, "Goal presentation requested standings")
      }

      function checkNbaLeaders(panel) {
        var finalFeed = root.readJson("nba-points-leaders.json")
        var liveFeed = JSON.parse(JSON.stringify(finalFeed))
        var live = liveFeed.events[0].competitions[0]
        live.status = {period: 4, displayClock: "05:40",
          type: {name: "STATUS_IN_PROGRESS", state: "in", detail: "4th"}}
        var portland = live.competitors.find(team => team.homeAway === "away")
        var category = portland.leaders[0]
        var sharpe = {displayValue: "22", value: 22, team: {id: "22"},
          athlete: {id: "4432158", displayName: "Shaedon Sharpe", team: {id: "22"}}}
        category.leaders.push(sharpe)
        var reboundCategory = portland.leaders.find(category => category.name === "rebounds")
        reboundCategory.leaders.push(Object.assign({}, sharpe, {value: 10, displayValue: "10"}))
        var assistCategory = portland.leaders.find(category => category.name === "assists")
        var filler = []
        function publish(feed) {
          var result = EspnProvider.parseScoreboardResponse(feed, "nba")
          check(result.errors.length === 0 && result.games.length === 1, "NBA fixture failed to parse")
          fetch.leagueStates = [{leagueId: "nba", games: filler.concat(result.games),
            hasData: true, lastSuccessAt: root.sample.now}]
          return result.games[0]
        }
        var game = publish(liveFeed)
        for (var i = 14; i > 0; i--) {
          var start = new Date(Date.parse(game.startTime) - i * 60000).toISOString()
          filler.push(Object.assign({}, game, {id: "nba:leader-fixture-" + i,
            providerGameId: "leader-fixture-" + i, startTime: start,
            pointsLeaders: null, reboundsLeaders: null, assistsLeaders: null}))
        }
        publish(liveFeed)
        panel.selectDestination("nba")
        settle(panel)
        var index = panel.displayRows.findIndex(row => row.game && row.game.id === game.id)
        check(index >= 0, "The NBA Scores slate is missing the game")
        panel.setSelectedRow(index)
        panel.testList.positionViewAtIndex(index, ListView.Center)
        settle(panel)
        var rowId = panel.selectedRowId
        var y = rowViewportY(panel, rowId)
        var date = panel.selectedDateKey
        check(panel.testList.contentY > panel.testList.originY, "The NBA Scores slate did not scroll")
        var requests = agendaRequestCounts()
        var standings = table.loadCalls + table.refreshCalls
        key(panel, Qt.Key_Return)
        var detail = panel.testDetail
        var section = findChild(detail, "detailPointsLeaders")
        var reboundSection = findChild(detail, "detailReboundsLeaders")
        var assistSection = findChild(detail, "detailAssistsLeaders")
        var deniText = "POR · Deni Avdija · 22 PTS"
        var aaronText = "IND · Aaron Nesmith · 22 PTS"
        var sharpeText = "POR · Shaedon Sharpe · 22 PTS"
        check(detail.visible && detail.livePresentation && section && section.visible
          && textItem(section, deniText) && textItem(section, aaronText) && textItem(section, sharpeText),
          "Live Details lost a reported tie")
        same(textItem(section, sharpeText).Accessible.name, "POR Shaedon Sharpe, 22 points",
          "Points leader accessible label differs from the visible value")
        check(reboundSection && textItem(reboundSection, "POR · Deni Avdija · 10 REB")
          && textItem(reboundSection, "POR · Shaedon Sharpe · 10 REB")
          && textItem(reboundSection, "IND · Ivica Zubac · 10 REB"), "Live Details lost a reported rebound tie")
        check(assistSection && textItem(assistSection, "POR · Ja Morant · 13 AST")
          && textItem(assistSection, "IND · Andrew Nembhard · 9 AST"), "Live Details lost assists leaders")
        same(textItem(assistSection, "POR · Ja Morant · 13 AST").Accessible.name, "POR Ja Morant, 13 assists")
        capture("nba-leaders-tied")

        category.leaders = [Object.assign({}, sharpe, {value: 23, displayValue: "23"})]
        reboundCategory.leaders = [Object.assign({}, sharpe, {value: 11, displayValue: "11"})]
        assistCategory.leaders = [Object.assign({}, sharpe, {value: 14, displayValue: "14"})]
        publish(liveFeed)
        settle(panel)
        check(textItem(section, "POR · Shaedon Sharpe · 23 PTS") && textItem(section, aaronText)
          && !textItem(section, deniText) && !textItem(section, sharpeText),
          "A corrected points leader did not replace the previous snapshot")
        check(textItem(reboundSection, "POR · Shaedon Sharpe · 11 REB")
          && !textItem(reboundSection, "POR · Deni Avdija · 10 REB"), "The new rebound leader did not replace a tie")
        check(textItem(assistSection, "POR · Shaedon Sharpe · 14 AST")
          && !textItem(assistSection, "POR · Ja Morant · 13 AST"), "The new assists leader did not replace a previous leader")
        same(detail.focusId, "back", "A leaders update moved Details focus")
        portland.leaders = []
        publish(liveFeed)
        settle(panel)
        check(section.visible && detail.pointsLeaders.length === 1 && textItem(section, aaronText),
          "Missing data on one team erased the other team's verified leader")
        check(detail.reboundsLeaders.length === 1 && textItem(reboundSection, "IND · Ivica Zubac · 10 REB")
          && detail.assistsLeaders.length === 1 && textItem(assistSection, "IND · Andrew Nembhard · 9 AST"),
          "Missing data on one team erased the other team's rebound or assist leader")
        live.competitors.find(team => team.homeAway === "home").leaders = []
        publish(liveFeed)
        settle(panel)
        check(!section.visible && !reboundSection.visible && !assistSection.visible
          && detail.pointsLeaders === null && detail.reboundsLeaders === null && detail.assistsLeaders === null,
          "Missing data left old leaders visible")

        publish(finalFeed)
        settle(panel)
        check(detail.finalPresentation && section.visible && textItem(section, deniText) && textItem(section, aaronText),
          "Final Details did not show each team's leader")
        check(textItem(reboundSection, "POR · Deni Avdija · 10 REB")
          && textItem(assistSection, "POR · Ja Morant · 13 AST"), "Final Details did not refresh the leader categories")
        capture("nba-leaders-final")
        store.setSpoilerMode(true)
        settle(panel)
        check(detail.resultsHidden && !section.visible && !reboundSection.visible && !assistSection.visible
          && !detail.game.pointsLeaders && !detail.game.reboundsLeaders && !detail.game.assistsLeaders,
          "Spoiler mode exposed leader data")
        capture("nba-leaders-hidden")
        naturalKey(panel, Qt.Key_Down)
        same(detail.focusId, "reveal", "Points leaders displaced the Reveal action")
        naturalKey(panel, Qt.Key_Return)
        check(textItem(section, deniText) && textItem(reboundSection, "POR · Deni Avdija · 10 REB")
          && textItem(assistSection, "POR · Ja Morant · 13 AST"), "Reveal did not restore the leader categories")
        naturalKey(panel, Qt.Key_Return)
        check(!section.visible && !reboundSection.visible && !assistSection.visible,
          "Hide result did not clear the leader categories")
        // Restore the originating live group before checking its precise row geometry.
        liveFeed = JSON.parse(JSON.stringify(finalFeed))
        liveFeed.events[0].competitions[0].status = live.status
        publish(liveFeed)
        store.setSpoilerMode(false)
        settle(panel)
        naturalKey(panel, Qt.Key_Escape)
        same(panel.activeDestination, "nba", "Back changed the selected league")
        same(panel.selectedDateKey, date, "Back changed the date")
        same(panel.selectedRowId, rowId, "Back changed the selected game")
        check(Math.abs(rowViewportY(panel, rowId) - y) < 1 && panel.testCatcher.activeFocus,
          "Back did not restore scroll and focus")
        same(agendaRequestCounts(), requests, "Points leaders requested provider data")
        same(table.loadCalls + table.refreshCalls, standings, "Points leaders requested standings")
      }

      function checkDiagnostics(panel) {
        var start = agendaRequestCounts(false)
        var standings = table.loadCalls + table.refreshCalls
        var prior = fetch.leagueStates.slice()
        fetch.leagueStates = prior.map(function(state) {
          if (state.leagueId !== "nba") return state
          return Object.assign({}, state, {scoreUrl: EspnProvider.buildScoreUrl("nba", "20261011"),
            retryNotBeforeMs: root.demoNow + 90000})
        })
        fetch.transportState = {cooldowns: {"site.api.espn.com": root.demoNow + 60000}}
        panel.openUtility("display")
        settle(panel)
        naturalKey(panel, Qt.Key_Right)
        naturalKey(panel, Qt.Key_Return)
        same(panel.testHub.destination, "diagnostics", "Keyboard could not reach Diagnostics")
        var view = findChild(panel.testHub, "diagnosticsView")
        check(view && view.visible && view.rows.length === 8, "Diagnostics missed enabled leagues")
        var nba = view.rows.find(row => row.label === "NBA")
        same(nba.status, "Provider requested a pause")
        same(nba.lastSuccessAt, root.sample.now)
        same(nba.retryAtMs, root.demoNow + 90000)
        check(textItem(view, "Provider requested a pause"), "Cooldown reason did not render")
        var button = findChild(view, "diagnosticTestNotification")
        check(button && button.enabled, "The test notification action is missing")
        naturalKey(panel, Qt.Key_Return)
        same(alerts.testCalls, 1, "Keyboard did not submit exactly one test notification")
        check(textItem(view, "Waiting to send the test notification."), "Missing queue status")
        check(!button.enabled, "An in-flight test could be requested again in Diagnostics")
        alerts.testNotificationStatus = "timeout"
        settle(panel)
        check(textItem(view, "The test notification timed out.") && button.enabled, "Failed outcome did not render")
        naturalKey(panel, Qt.Key_Return)
        same(alerts.testCalls, 2, "Test notification could not be retried")
        alerts.testNotificationStatus = "delivered"
        settle(panel)
        check(textItem(view, "The desktop accepted the test notification."), "Successful outcome did not render")
        capture("diagnostics")
        for (var i = 0; i < view.rows.length; i++) naturalKey(panel, Qt.Key_Down)
        check(panel.testUtilityScroll.contentY > 0, "Keyboard could not scroll to the last league")
        naturalKey(panel, Qt.Key_Escape)
        check(!panel.settingsOpen && panel.testCatcher.activeFocus, "Back did not restore Scores focus")
        same(table.loadCalls + table.refreshCalls, standings, "Diagnostics requested standings")
        same(agendaRequestCounts(false), start, "Diagnostics requested score or schedule data")
      }

      function run() {
        var panel = null
        try {
          root.uiCase = root.readJson("ui-case.json")
          root.sample = root.readJson("sample-state.json")
          // Busy fixture ensures navigation tests actually scroll instead of
          // proving an always-visible row. IDs stay distinct, data normalized.
          var expanded = root.sample.games.slice()
          for (var n = 0; n < 10; n++) {
            var added = JSON.parse(JSON.stringify(root.sample.games[0]))
            added.id = "nhl:ui-fixture-" + n
            added.providerGameId = "ui-fixture-" + n
            expanded.push(added)
          }
          root.sample = Object.assign({}, root.sample, {games: expanded})
          Commons.Color.loadUserShell("")
          Commons.Color.loadColors(root.readText("theme/colors.toml"))
          Commons.Color.loadShell(root.readText("theme/shell.toml"))
          Commons.Style.cornerRadius = 8
          Commons.Style.fontBaseSize = root.uiCase.fontSize
          Commons.Style.fontFamily = "JetBrainsMono Nerd Font"
          var component = Qt.createComponent(Qt.resolvedUrl("../../Panel.qml"))
          same(component.status, Component.Ready, component.errorString())
          var flow = Quickshell.env("SPORTRAY_UI_FLOW")
          if (flow === "season-records" || flow === "recent-form")
            root.sample = Object.assign({}, root.sample, {dateKey: "2026-11-24", now: "2026-11-24T22:00:00Z"})
          if (flow === "nhl-goals")
            root.sample = Object.assign({}, root.sample, {dateKey: "2026-12-12", now: "2026-12-12T22:15:00Z"})
          if (flow === "nba-leaders")
            root.sample = Object.assign({}, root.sample, {dateKey: "2026-12-17", now: "2026-12-18T02:00:00Z"})
          if (flow === "first-run") {
            checkFirstRun(component)
            Qt.quit()
            return
          }
          panel = component.createObject(surface, {service: service, settingsStore: store,
            width: root.uiCase.width, height: 640, barRegion: "right"})
          check(panel !== null, component.errorString())
          panel.open()
          panel.observedTodayDateKey = root.sample.dateKey
          settle(panel, true)
          same(panel.activeDestination, "following")
          if (flow === "diagnostics") {
            checkDiagnostics(panel)
            console.log("DIAGNOSTICS_UI_PASS " + root.uiCase.name)
            panel.destroy()
            Qt.quit()
            return
          }
          if (flow === "nba-leaders") {
            checkNbaLeaders(panel)
            console.log("NBA_LEADERS_UI_PASS " + root.uiCase.name)
            panel.destroy()
            Qt.quit()
            return
          }
          if (flow === "nhl-goals") {
            checkNhlGoals(panel)
            console.log("NHL_GOALS_UI_PASS " + root.uiCase.name)
            panel.destroy()
            Qt.quit()
            return
          }
          if (flow === "recent-form") {
            checkRecentForm(panel)
            console.log("RECENT_FORM_UI_PASS " + root.uiCase.name)
            panel.destroy()
            Qt.quit()
            return
          }
          if (flow === "season-records") {
            checkSeasonRecords(panel)
            console.log("SEASON_RECORDS_UI_PASS " + root.uiCase.name)
            panel.destroy()
            Qt.quit()
            return
          }
          if (flow === "quiet-hours") {
            panel.openUtility("notifications")
            settle(panel)
            checkQuietHours(panel)
            console.log("QUIET_HOURS_UI_PASS " + root.uiCase.name)
            panel.destroy()
            Qt.quit()
            return
          }
          if (flow === "team-notifications") {
            panel.openUtility("notifications")
            settle(panel)
            checkTeamAlertPreferences(panel)
            console.log("TEAM_NOTIFICATIONS_UI_PASS " + root.uiCase.name)
            panel.destroy()
            Qt.quit()
            return
          }
          if (flow === "spoilers") {
            checkFavoriteAgenda(panel, true)
            var sample = root.sample.games.find(function(game) { return game.id === root.sample.detailGameId })
            var completed = Object.assign({}, sample, {status: "final", statusDetail: "Final score 5–3",
              awayScore: 3, homeScore: 5, odds: root.fixtureOdds})
            fetch.leagueStates = [{leagueId: completed.league, games: [completed], hasData: true}]
            panel.selectDestination(completed.league)
            settle(panel)
            panel.openGameDetail(completed)
            settle(panel)
            checkSpoilerMode(panel, completed)
            console.log("SPOILER_UI_PASS " + root.uiCase.name)
            panel.destroy()
            Qt.quit()
            return
          }
          check(panel.displayRows.filter(function(row) { return row.kind === "game" }).length > 10)
          check(panel.testList.contentHeight > panel.testList.height, "Busy fixture must overflow the viewport")
          check(panel.displayRows.some(function(row) { return row.kind === "status" }),
            "Busy fixture must retain a league-specific failure notice alongside games")
          check(panel.testLeaguePicker.width > 0 && panel.testLeaguePicker.width <= root.uiCase.width)
          var scheduledRow = visibleGame(panel, "nba").row
          verifyClockFormat(panel, scheduledRow)
          var baselineComponent = Qt.createComponent(Qt.resolvedUrl("../../components/LegacyDensityGameRow.qml"))
          same(baselineComponent.status, Component.Ready, baselineComponent.errorString())
          var baselineCard = baselineComponent.createObject(surface, {visible: false, width: scheduledRow.width,
            game: scheduledRow.game, settingsStore: store, imageStore: logos, currentTime: root.demoNow})
          check(baselineCard !== null, baselineComponent.errorString())
          wait(80)
          var controlCost = panel.testFollowingOverview.height + panel.testTeamTabs.height
            + panel.testChrome.spacing * 2
          var newRows = Math.floor((panel.testList.height + panel.testList.spacing)
            / (scheduledRow.height + panel.testList.spacing))
          var oldRows = Math.floor((panel.testList.height + controlCost + panel.testList.spacing)
            / (baselineCard.height + panel.testList.spacing))
          console.info("UI_DENSITY " + JSON.stringify({case: root.uiCase.name,
            overviewHeight: panel.testFollowingOverview.height, teamTabsHeight: panel.testTeamTabs.height,
            controlCost: controlCost,
            scoreChromeHeight: panel.testChrome.height, listHeight: panel.testList.height,
            viewportHeight: window.height, baselineScheduled: baselineCard.height,
            scheduled: scheduledRow.height, oldRows: oldRows, newRows: newRows}))
          if (root.uiCase.name === "light") {
            check(panel.testFollowingOverview.height + panel.testChrome.spacing <= 48,
              "The existing Following filter exceeds its native control budget")
            check(panel.testTeamTabs.height <= 48,
              "Favorite-team navigation grew beyond a single compact row")
            check(scheduledRow.height < baselineCard.height,
              "Uniform scheduled cards must remain shorter than the original legacy cards")
            check(newRows >= 3, "Normal Following cannot fit three complete uniform scheduled cards")
            // The new favorite-team rail intentionally spends vertical space on
            // direct navigation. Compare individual card density above, and
            // verify real complete cards below rather than claiming the old
            // extra-row gain after adding another control row.
            var densityStates = fetch.leagueStates
            var densityGame = scheduledRow.game
            fetch.leagueStates = densityStates.map(function(state) {
              return Object.assign({}, state, {stale: false, errorCode: "", errorSummary: "",
                games: state.leagueId === densityGame.league ? [0, 1, 2, 3].map(function(n) {
                  return Object.assign({}, densityGame, {id: densityGame.league + ":density-" + n,
                    providerGameId: "density-" + n})
                }) : []})
            })
            settle(panel)
            panel.testList.positionViewAtBeginning()
            panel.testList.forceLayout()
            wait(80)
            var fullyVisible = 0
            for (var densityIndex = 0; densityIndex < panel.displayRows.length; densityIndex++) {
              if (panel.displayRows[densityIndex].kind !== "game") continue
              var densityDelegate = panel.testList.itemAtIndex(densityIndex)
              if (!densityDelegate) continue
              var densityY = densityDelegate.mapToItem(panel.testList, 0, 0).y
              if (densityY >= -1 && densityY + densityDelegate.height <= panel.testList.height + 1) fullyVisible++
            }
            check(fullyVisible >= 3, "Normal Following must expose three complete scheduled cards")
            fetch.leagueStates = densityStates
            settle(panel)
          }
          baselineCard.destroy()
          panel.testList.positionViewAtBeginning()
          wait(80)
          capture("following")
          checkGameGroupHeadings(panel)
          checkProductionDirection(panel)
          checkNotificationGame(panel)
          checkFavoriteTeamLogos(panel)
          checkFavoriteOrdering(panel)
          checkFavoriteReview(panel)
          checkTeamTabs(panel)
          checkFollowingScheduleShortcuts(panel)
          checkFavoriteAgenda(panel)
          checkSchedulePage(panel)
          checkFollowingPolish(panel)

          // Genuine pointer input on nested children must not also open detail.
          var first = visibleGame(panel, "nhl")
          naturalKey(panel, Qt.Key_Down)
          panel.setSelectedRow(first.index)
          panel.testCatcher.forceActiveFocus()
          naturalKey(panel, Qt.Key_Menu)
          check(panel.gameActionsOpen && panel.testCatcher.blocked, "Menu must own keyboard input")
          // Moving selection can recycle the earlier offscreen ListView item
          // at320px/16px. Inspect the canonical menu owner after activation.
          check(panel.activeGameActionsRow && panel.activeGameActionsRow.game.id === panel.displayRows[first.index].game.id,
            "Game actions opened for a different canonical row")
          first.row = panel.activeGameActionsRow
          var actions = find(first.row, function(item) { return "actions" in item && "menuGameId" in item })
          check(actions !== null && actions.popupOpen, "Native game action popup missing")
          var actionDate = panel.selectedDateKey
          var actionRefresh = fetch.refreshCalls
          naturalKey(panel, Qt.Key_BracketRight)
          naturalKey(panel, Qt.Key_R)
          naturalKey(panel, Qt.Key_F)
          same(panel.followingFilterId, "all", "Menu F changed hidden Following filter")
          same(panel.selectedDateKey, actionDate, "Menu changed hidden date")
          same(fetch.refreshCalls, actionRefresh, "Menu refreshed hidden scores")
          naturalKey(panel, Qt.Key_Down)
          naturalKey(panel, Qt.Key_Down)
          same(actions.actions[actions.cursorIndex].kind, "alerts")
          same(store.watchCalls, 0)
          naturalKey(panel, Qt.Key_Return)
          same(store.watchCalls, 1, "Menu alert must activate exactly once")
          check(!panel.detailOpen && !panel.gameActionsOpen, "Alert also opened detail or retained popup")
          keyClick(Qt.Key_F10, Qt.ShiftModifier)
          settle(panel)
          check(panel.gameActionsOpen, "Shift F10 did not open selected game actions")
          actions = find(first.row, function(item) { return "actions" in item && "menuGameId" in item })
          naturalKey(panel, Qt.Key_Down)
          naturalKey(panel, Qt.Key_Down)
          naturalKey(panel, Qt.Key_Down)
          same(actions.actions[actions.cursorIndex].kind, "source")
          naturalKey(panel, Qt.Key_Return)
          check(!panel.detailOpen && !panel.gameActionsOpen, "Source also opened detail or retained popup")

          // Keep real row selection and scroll across detail and Settings.
          var targetIndex = panel.displayRows.map(function(row) { return row.kind }).lastIndexOf("game") - 4
          while (panel.displayRows[targetIndex].kind !== "game") targetIndex--
          panel.setSelectedRow(targetIndex)
          // Let ListView instantiate variable-height delegates before fixing
          // the pointer target; its initial offscreen size estimate may move.
          for (var layoutPass = 0; layoutPass < 3; layoutPass++) {
            panel.testList.forceLayout()
            panel.testList.positionViewAtIndex(targetIndex, ListView.Center)
            wait(100)
          }
          var savedId = panel.selectedRowId
          var savedY = panel.testList.contentY
          check(savedY > 0, "Navigation fixture did not scroll")
          var selected = panel.testList.itemAtIndex(targetIndex)
          check(selected !== null)
          var selectedGame = find(selected, function(item) { return item.visible && "awayLabel" in item })
          var savedRowY = selectedGame.mapToItem(panel.testList, 0, 0).y
          var savedOriginY = panel.testList.originY
          var clickPoint = selectedGame.mapToItem(panel.testList, 8, selectedGame.height / 2)
          check(clickPoint.y >= 0 && clickPoint.y < panel.testList.height, "Fixture click outside score viewport: " + clickPoint.y + "/" + panel.testList.height)
          mouseClick(selectedGame, 8, selectedGame.height / 2, Qt.LeftButton, Qt.NoModifier, 20)
          settle(panel)
          check(panel.detailOpen, "Row pointer activation did not open detail")
          key(panel, Qt.Key_Escape)
          check(!panel.detailOpen)
          same(panel.selectedRowId, savedId, "Back changed selected game")
          check(Math.abs(rowViewportY(panel, savedId) - savedRowY) < 1, "Back moved score row " + savedRowY + " -> " + rowViewportY(panel, savedId))
          check(!panel.tabStripFocused, "Back lost row cursor")
          panel.openUtility("notifications")
          settle(panel)
          key(panel, Qt.Key_Escape)
          check(!panel.settingsOpen)
          same(panel.selectedRowId, savedId, "Settings return changed selected game")
          check(Math.abs(rowViewportY(panel, savedId) - savedRowY) < 1, "Settings return moved score row")
          check(!panel.tabStripFocused, "Settings return lost row cursor")

          // Long live state must stay fully readable at every tested width.
          var longGame = JSON.parse(JSON.stringify(root.sample.games[0]))
          longGame.periodLabel = "Overtime after weather delay, resumed with possession review"
          longGame.clock = "00:42"
          panel.selectDestination("nhl")
          fetch.leagueStates = [{leagueId: "nhl", displayName: "NHL", games: [longGame],
            hasData: true, loading: false, stale: false, errorCode: "", errorSummary: "",
            lastSuccessAt: root.sample.now}]
          settle(panel)
          first = visibleGame(panel)
          check(!first.row.inlineState, "Long live context must use the full-width fallback")
          var state = find(first.row, function(item) { return item.visible && "text" in item && item.text
            && item.text.indexOf(first.row.cardStateLabel) !== -1 })
          check(state !== null, "Live status text not rendered")
          check(!state.truncated, "Live status was elided")
          check(state.wrapMode !== Text.NoWrap, "Live status does not allow wrapping")
          check(state.width <= first.row.width, "Live status exceeds row")
          check(state.height >= state.implicitHeight - 1, "Wrapped live status lost its full height")
          var statePoint = state.mapToItem(first.row, 0, 0)
          check(statePoint.y >= -1 && statePoint.y + state.height <= first.row.height + 1,
            "Wrapped live status escapes its card")

          // Twelve periods remain accessible in the horizontal line table;
          // full last-play content wraps rather than disappearing into ellipsis.
          var rich = JSON.parse(JSON.stringify(root.sample.games.filter(function(game) {
            return game.id === root.sample.detailGameId
          })[0]))
          // Exercise the complete bounded detail surface, including its two
          // admitted secondary links and a long, wrapping venue descriptor.
          rich.links = [{key: "highlights", url: "https://www.espn.com/mlb/game/_/gameId/401999901"},
            {key: "preview", url: "https://www.espn.com/mlb/game/_/gameId/401999902"}]
          rich.venue = "Yankee Stadium · New York Yankees home ballpark in the Bronx, New York · Major League Baseball championship venue with listed seating and accessibility information"
          rich.lines = {away: [], home: []}
          for (var period = 1; period <= 12; period++) {
            rich.lines.away.push({period: period, value: period % 2})
            rich.lines.home.push({period: period, value: (period + 1) % 2})
          }
          rich.stats = {away: [], home: []}
          for (var stat = 0; stat < 8; stat++) {
            rich.stats.away.push({key: "fixture-" + stat, label: "Fixture team stat " + stat, value: String(stat)})
            rich.stats.home.push({key: "fixture-" + stat, label: "Fixture team stat " + stat, value: String(stat + 1)})
          }
          rich.situation.lastPlay = "Judge singles to center; the runner advances to second after a long throw, and the next batter steps in with two runners aboard and one out."
          fetch.leagueStates = [{leagueId: rich.league, displayName: "MLB", games: [rich],
            hasData: true, loading: false, stale: false, errorCode: "", errorSummary: "",
            lastSuccessAt: root.sample.now}]
          panel.openGameDetail(rich)
          settle(panel)
          var detail = panel.testDetail
          var play = find(detail, function(item) {
            return item.visible && "text" in item && item.text.indexOf(rich.situation.lastPlay) !== -1
          })
          check(play !== null && !play.truncated, "Long last play is missing or elided")
          check(play.wrapMode !== Text.NoWrap, "Long last play does not wrap")
          same(detail.linesData.away.length, 12)
          var lineScroll = find(detail, function(item) {
            return item.visible && "contentX" in item && "contentWidth" in item && item.contentWidth > item.width
          })
          check(lineScroll !== null, "Twelve periods have no horizontal overflow surface")
          var detailScroll = find(detail, function(item) {
            return item.visible && "flickableDirection" in item
              && item.flickableDirection === Flickable.VerticalFlick
          })
          check(detailScroll !== null && detailScroll.contentHeight > detailScroll.height,
            "Rich fixture must have vertical overflow: " + (detailScroll ? detailScroll.contentHeight + "/" + detailScroll.height : "missing"))
          var actionCursor = detail.cursorIndex
          var backgroundSelection = panel.selectedRowId
          same(lineScroll.contentX, 0, "New detail did not start at the first period")
          key(panel, Qt.Key_Right)
          check(lineScroll.contentX > 0, "Right key did not scroll periods")
          same(detail.cursorIndex, actionCursor, "Horizontal period scrolling changed action cursor")
          var linePosition = lineScroll.mapToItem(detailScroll, 0, 0)
          check(linePosition.y >= -1 && linePosition.y + lineScroll.height <= detailScroll.height + 1,
            "Keyboard period scrolling did not reveal its table vertically")
          key(panel, Qt.Key_Left)
          same(lineScroll.contentX, 0, "Left key did not return to the first period")
          same(detail.cursorIndex, actionCursor, "Left key changed action cursor")
          for (var step = 0; step < 10; step++) key(panel, Qt.Key_Right)
          check(Math.abs(lineScroll.contentX - (lineScroll.contentWidth - lineScroll.width)) < 1,
            "Keyboard cannot reach the last periods")
          capture("detail")
          key(panel, Qt.Key_Home)
          same(detailScroll.contentY, 0, "Home did not return detail to the top")
          key(panel, Qt.Key_PageDown)
          var afterPageDown = detailScroll.contentY
          check(afterPageDown > 0, "PageDown did not scroll detail")
          key(panel, Qt.Key_PageUp)
          check(detailScroll.contentY < afterPageDown, "PageUp did not scroll detail back")
          key(panel, Qt.Key_End)
          check(Math.abs(detailScroll.contentY - (detailScroll.contentHeight - detailScroll.height)) < 1,
            "End did not reveal the last detail section")
          key(panel, Qt.Key_Home)
          same(detailScroll.contentY, 0)
          same(detail.cursorIndex, actionCursor, "Viewport keys changed detail action cursor")
          same(panel.selectedRowId, backgroundSelection, "Detail viewport keys changed background selection")
          key(panel, Qt.Key_Escape)
          panel.openGameDetail(rich)
          settle(panel)
          same(lineScroll.contentX, 0, "Deliberate reopen retained the previous horizontal period offset")
          key(panel, Qt.Key_Escape)

          // State changes render only relevant optional sections. Start with a
          // normalized sparse pregame, then odds and a final result, retaining
          // the same fixture source identity throughout.
          var sparse = JSON.parse(JSON.stringify(rich))
          sparse.status = "scheduled"
          sparse.awayScore = null
          sparse.homeScore = null
          sparse.period = null
          sparse.periodLabel = null
          sparse.clock = null
          sparse.lines = null
          sparse.stats = null
          sparse.situation = null
          sparse.odds = null
          sparse.links = []
          function showGame(game) {
            fetch.leagueStates = [{leagueId: game.league, displayName: "MLB", games: [game],
              hasData: true, loading: false, stale: false, errorCode: "", errorSummary: "",
              lastSuccessAt: root.sample.now}]
            panel.openGameDetail(game)
            settle(panel)
          }
          showGame(sparse)
          same(detail.linesData, null)
          same(detail.statsData, null)
          same(detail.situationData, null)
          same(detail.oddsData, null)
          same(detail.outcomeLabel(), null)
          check(detail.sourceAvailable, "Sparse pregame lost its source action")
          check(textItem(detail, "Game situation") === null, "Sparse game shows an empty situation section")
          check(textItem(detail, "Scoring by inning") === null, "Sparse game shows an empty line table")
          check(textItem(detail, "Team stats") === null, "Sparse game shows empty team stats")
          check(textItem(detail, "Pregame odds") === null, "Sparse game shows an empty odds section")
          var pregame = JSON.parse(JSON.stringify(sparse))
          pregame.odds = {details: "NYY -110", overUnder: 8.5, provider: "Fixture bookmaker"}
          showGame(pregame)
          check(detail.oddsData !== null && textItem(detail, "Pregame odds") !== null,
            "Pregame odds section was not rendered")
          checkOddsSettings(panel, pregame)
          var finalGame = JSON.parse(JSON.stringify(pregame))
          finalGame.status = "final"
          finalGame.awayScore = 2
          finalGame.homeScore = 4
          showGame(finalGame)
          check(detail.detail.outcome !== null && detail.detail.outcome.winner === "home",
            "Final result did not show its outcome")
          check(textItem(detail, detail.outcomeLabel()) !== null, "Final outcome text is not visible")
          check(textItem(detail, "Pregame odds") === null, "Final game shows the pregame odds section")
          naturalKey(panel, Qt.Key_Down)
          same(detail.cursorActions[detail.cursorIndex].id, "away-schedule", "Detail Down did not reach away schedule")
          naturalKey(panel, Qt.Key_Down)
          same(detail.cursorActions[detail.cursorIndex].id, "home-schedule")
          naturalKey(panel, Qt.Key_Down)
          same(detail.cursorActions[detail.cursorIndex].id, "source", "Final detail did not skip disabled Watch toward source")
          naturalKey(panel, Qt.Key_Up)
          same(detail.cursorActions[detail.cursorIndex].id, "home-schedule")
          naturalKey(panel, Qt.Key_Up)
          naturalKey(panel, Qt.Key_Up)
          same(detail.cursorActions[detail.cursorIndex].id, "back")
          naturalKey(panel, Qt.Key_Return)
          check(!panel.detailOpen, "Return after source Up did not activate Back")

          panel.selectDestination("nhl")
          panel.selectDate("2026-10-10")
          panel.openStandings()
          settle(panel)
          var retainedDate = panel.selectedDateKey
          check(retainedDate !== panel.todayDateKey, "Date guard fixture must use a non-today date")
          check(!panel.testDates.visible, "Score-date strip remains visible in standings")
          check(find(panel, function(item) {
            return item.visible && "tooltipText" in item && item.tooltipText === "Return to today"
          }) === null, "Standings exposes a misleading Today action")
          naturalKey(panel, Qt.Key_BracketLeft)
          same(panel.selectedDateKey, retainedDate, "Standings [ changed the hidden score date")
          naturalKey(panel, Qt.Key_BracketRight)
          same(panel.selectedDateKey, retainedDate, "Standings ] changed the hidden score date")
          naturalKey(panel, Qt.Key_T)
          same(panel.selectedDateKey, retainedDate, "Standings T changed the hidden score date")

          // Header refresh busy state and click routing follow the visible
          // standings owner, independently of an unrelated score request.
          var refresh = find(panel, function(item) {
            return item.visible && "refreshing" in item && "clicked" in item
          })
          check(refresh !== null, "Header refresh action is missing")
          fetch.loading = true
          table.loading = false
          settle(panel)
          check(refresh.enabled && !refresh.refreshing && refresh.tooltipText === "Refresh standings",
            "Unrelated score loading disabled or mislabeled standings Refresh")
          var tableRefreshCalls = table.refreshCalls
          var scoreRefreshCalls = fetch.refreshCalls
          mouseClick(refresh, refresh.width / 2, refresh.height / 2, Qt.LeftButton, Qt.NoModifier, 20)
          settle(panel)
          same(table.refreshCalls, tableRefreshCalls + 1, "Refresh did not target standings exactly once")
          same(fetch.refreshCalls, scoreRefreshCalls, "Standings Refresh also requested scores")
          fetch.loading = false
          table.loading = true
          settle(panel)
          check(!refresh.enabled && refresh.refreshing && refresh.tooltipText === "Refreshing standings",
            "Standings loading did not disable and label its Refresh action")
          table.loading = false
          settle(panel)
          var standingIndex = panel.displayRows.findIndex(function(row) {
            return row.kind === "standings" && store.settings.favoriteTeamIds.indexOf(row.standing.team.id) === -1
              && !root.sample.games.some(function(game) {
                return game.awayTeam.id === row.standing.team.id || game.homeTeam.id === row.standing.team.id
              })
          })
          check(standingIndex >= 0)
          panel.testList.positionViewAtIndex(standingIndex, ListView.Beginning)
          wait(60)
          var standing = find(panel.testList.itemAtIndex(standingIndex), function(item) {
            return item.visible && "standing" in item && "activatePrimaryAction" in item
          })
          check(standing !== null)
          var favoriteAction = find(standing, function(item) {
            return item.visible && "clicked" in item && "pointerPressed" in item
              && (("iconName" in item && item.iconName.indexOf("star") !== -1)
                || ("tooltipText" in item && item.tooltipText.toLowerCase().indexOf("favorite") !== -1))
          })
          check(favoriteAction !== null, "Standings has no explicit favorite action")
          var oldFavoriteCalls = store.favoriteCalls
          panel.setSelectedRow(standingIndex)
          var standingRowId = panel.selectedRowId
          var standingsScroll = rowViewportY(panel, standingRowId)
          // Rank/metrics select the row; the named team is the pointer route.
          mouseClick(standing, standing.geometry.padding + standing.geometry.rankWidth / 2,
            standing.height / 2, Qt.LeftButton, Qt.NoModifier, 20)
          wait(40)
          same(store.favoriteCalls, oldFavoriteCalls, "Clicking table body changed a favorite")
          check(!panel.scheduleOpen, "Standings metrics unexpectedly opened a schedule")
          same(panel.selectedRowId, standingRowId, "Standings body did not select its row")
          check(panel.testCatcher.activeFocus && !panel.testCatcher.blocked,
            "Standings body selection did not acquire keyboard focus")
          naturalKey(panel, Qt.Key_Return)
          check(panel.scheduleOpen && panel.upcomingTeamId === standing.standing.team.id,
            "Standings Enter did not open selected team schedule")
          same(panel.testUpcomingCalendar.selectedDateKey, root.sample.dateKey, "Historical standings team schedule did not begin Today")
          naturalKey(panel, Qt.Key_Escape)
          check(panel.standingsOpen && !panel.scheduleOpen, "Back from team lost standings")
          same(panel.selectedDateKey, retainedDate, "Back from team lost standings date")
          same(panel.selectedRowId, standingRowId, "Back from team lost standings row")
          check(Math.abs(rowViewportY(panel, standingRowId) - standingsScroll) < 1, "Back moved standings row")
          same(store.favoriteCalls, oldFavoriteCalls, "Back from standings team mutated favorites")
          var standingLink = find(standing, function(item) {
            return item.visible && "scheduleTeamId" in item && item.scheduleTeamId === standing.standing.team.id
          })
          check(standingLink !== null, "Standings team has no explicit schedule link")
          mouseClick(standingLink, standingLink.width / 2, standingLink.height / 2, Qt.LeftButton, Qt.NoModifier, 20)
          settle(panel)
          check(panel.scheduleOpen && panel.upcomingTeamId === standing.standing.team.id,
            "Standings team link did not open schedule")
          same(store.favoriteCalls, oldFavoriteCalls, "Standings team link changed favorites")
          naturalKey(panel, Qt.Key_Escape)
          check(panel.standingsOpen && !panel.scheduleOpen, "Team link Back lost standings")
          same(panel.selectedRowId, standingRowId)
          check(Math.abs(rowViewportY(panel, standingRowId) - standingsScroll) < 1, "Team link Back moved standings row")
          mouseClick(favoriteAction, favoriteAction.width / 2, favoriteAction.height / 2,
            Qt.LeftButton, Qt.NoModifier, 20)
          wait(50)
          same(store.favoriteCalls, oldFavoriteCalls + 1, "Favorite star did not activate exactly once")
          capture("standings")

          panel.toggleStandings()
          check(!panel.standingsOpen, "Settings date guard must start from scores")
          panel.openUtility("notifications")
          settle(panel)
          var settingsDate = panel.selectedDateKey
          naturalKey(panel, Qt.Key_BracketLeft)
          same(panel.selectedDateKey, settingsDate, "Settings [ changed hidden score date")
          naturalKey(panel, Qt.Key_BracketRight)
          same(panel.selectedDateKey, settingsDate, "Settings ] changed hidden score date")
          naturalKey(panel, Qt.Key_T)
          same(panel.selectedDateKey, settingsDate, "Settings T changed hidden score date")
          var refreshCallsBeforeSettingsKey = fetch.refreshCalls
          naturalKey(panel, Qt.Key_R)
          same(fetch.refreshCalls, refreshCallsBeforeSettingsKey, "Settings R refreshed hidden scores")
          checkSnoozeControls(panel)
          checkPregameLead(panel)
          checkSettingsGeometry(panel, "sports")
          checkSettingsGeometry(panel, "ticker")
          var tickerSection = find(panel.testHub, function(item) {
            return item.visible && "choices" in item && "setValue" in item
          })
          check(tickerSection !== null, "Ticker settings section missing")
          var topChoice = find(tickerSection, function(item) {
            return item.visible && "text" in item && item.text === "Top" && "clicked" in item
          })
          var slowChoice = find(tickerSection, function(item) {
            return item.visible && "text" in item && item.text === "Slow" && "clicked" in item
          })
          check(topChoice !== null && slowChoice !== null, "Explicit ticker choices missing")
          mouseClick(topChoice, topChoice.width / 2, topChoice.height / 2, Qt.LeftButton, Qt.NoModifier, 20)
          wait(50)
          same(store.settings.ticker.position, "top", "Top choice did not select its explicit value")
          mouseClick(slowChoice, slowChoice.width / 2, slowChoice.height / 2, Qt.LeftButton, Qt.NoModifier, 20)
          wait(50)
          same(store.settings.ticker.speed, "slow", "Slow choice did not select its explicit value")
          same(store.tickerCalls.length, 2, "Ticker choices did not mutate exactly once each")
          check(topChoice.selected && slowChoice.selected, "Ticker selected states disagree with preferences")
          capture("settings")

          // Reach Teams through the settings tab cursor, then use only real
          // keys: search -> results -> filter -> search -> Escape. No direct
          // opening of the dropdown or forced focus can mask a missing route.
          naturalKey(panel, Qt.Key_Left)
          same(panel.testHub.sectionCursor, 2, "Left did not reach Alerts tab cursor")
          naturalKey(panel, Qt.Key_Left)
          same(panel.testHub.sectionCursor, 1, "Left did not reach Teams tab cursor")
          naturalKey(panel, Qt.Key_Return)
          same(panel.testHub.destination, "teams", "Tab cursor did not activate Teams")
          var picker = find(panel.testHub, function(item) {
            return item.visible && "leagueFilter" in item && "visibleTeams" in item
          })
          check(picker !== null, "Favorite picker missing")
          check(picker.inputActive && panel.testCatcher.blocked, "Teams did not focus its search editor")
          var filter = find(picker, function(item) {
            return item.visible && "options" in item && "popupOpen" in item && "open" in item
          })
          check(filter !== null, "Native favorite league filter missing")
          var callsBeforeBrowse = store.favoriteCalls
          naturalKey(panel, Qt.Key_Down)
          check(!picker.inputActive && panel.testCatcher.activeFocus,
            "Search Down did not hand focus to result navigation")
          same(store.favoriteCalls, callsBeforeBrowse, "Leaving search changed a favorite")
          var cursorBeforeBrowse = picker.cursorIndex
          naturalKey(panel, Qt.Key_Down)
          same(picker.cursorIndex, cursorBeforeBrowse + 1, "Result Down did not browse teams")
          naturalKey(panel, Qt.Key_Return)
          same(store.favoriteCalls, callsBeforeBrowse + 1, "Result Enter did not toggle exactly one favorite")
          naturalKey(panel, Qt.Key_F)
          check(filter.popupOpen && panel.testCatcher.blocked, "F did not open the native league filter")
          keyClick(Qt.Key_Down)
          keyClick(Qt.Key_Return)
          settle(panel)
          same(picker.leagueFilter, "nhl", "Popup arrows/Enter did not select NHL")
          check(picker.visibleTeams.length > 0 && picker.visibleTeams.every(function(team) {
            return team.league === "nhl"
          }), "Favorite league filter did not update its rows")
          check(!filter.popupOpen && panel.settingsOpen, "Selecting a filter closed Settings")
          check(panel.testCatcher.activeFocus, "Filter selection did not return focus to results")
          naturalKey(panel, Qt.Key_F)
          check(filter.popupOpen)
          keyClick(Qt.Key_Escape)
          settle(panel)
          check(!filter.popupOpen && panel.settingsOpen, "Filter Escape also closed Settings")
          check(panel.testCatcher.activeFocus, "Filter Escape did not restore result navigation")

          // From results, Left/Right reaches another settings page rather than
          // disappearing into an input. Enter activates the highlighted tab.
          naturalKey(panel, Qt.Key_Right)
          same(panel.testHub.sectionCursor, 2)
          check(!panel.testHub.contentFocused)
          naturalKey(panel, Qt.Key_Return)
          same(panel.testHub.destination, "notifications", "Right/Enter did not open Alerts")
          naturalKey(panel, Qt.Key_Left)
          naturalKey(panel, Qt.Key_Return)
          same(panel.testHub.destination, "teams")
          naturalKey(panel, Qt.Key_Down)
          naturalKey(panel, Qt.Key_Slash)
          check(picker.inputActive && panel.testCatcher.blocked, "/ did not return to team search")
          var callsBeforeSearchReturn = store.favoriteCalls
          naturalKey(panel, Qt.Key_Return)
          check(!picker.inputActive && panel.testCatcher.activeFocus,
            "Search Return did not hand off to results")
          same(store.favoriteCalls, callsBeforeSearchReturn, "Search Return implicitly toggled a favorite")
          naturalKey(panel, Qt.Key_Slash)
          check(picker.inputActive)
          naturalKey(panel, Qt.Key_Tab)
          check(picker.inputActive && panel.testCatcher.blocked,
            "Native editor Tab did not keep ownership on filter control")
          naturalKey(panel, Qt.Key_Return)
          check(filter.popupOpen, "Native editor Tab/Return did not open the league filter")
          keyClick(Qt.Key_Escape)
          settle(panel)
          check(!filter.popupOpen && panel.settingsOpen, "Tab-opened filter Escape closed Settings")
          naturalKey(panel, Qt.Key_Slash)
          check(picker.inputActive)
          keyClick(Qt.Key_Escape)
          settle(panel)
          check(!panel.settingsOpen, "Escape from search did not close Settings")

          // Disable the league that Settings will return to through its real
          // control, then close normally. Restore the in-memory fixture only.
          var savedFixtureSettings = JSON.parse(JSON.stringify(store.settings))
          panel.selectDestination("nhl")
          panel.openUtility("sports")
          settle(panel)
          same(panel.utilityReturnDestination, "nhl")
          var sports = find(panel.testHub, function(item) {
            return item.visible && "actionsPerLeague" in item && "leagues" in item
          })
          check(sports !== null)
          var nhlSettingsRow = find(sports, function(item) {
            return item.visible && "modelData" in item && item.modelData
              && item.modelData.id === "nhl" && "index" in item
          })
          check(nhlSettingsRow !== null, "NHL settings fixture row is missing")
          var disableNhl = find(nhlSettingsRow, function(item) {
            return item.visible && "tooltipText" in item && item.tooltipText === "Disable league"
          })
          check(disableNhl !== null)
          mouseClick(disableNhl, disableNhl.width / 2, disableNhl.height / 2, Qt.LeftButton, Qt.NoModifier, 20)
          settle(panel)
          check(!store.isLeagueEnabled("nhl"), "League control did not disable NHL")
          same(store.leagueCalls.length, 1, "League control toggled more than once")
          naturalKey(panel, Qt.Key_Escape)
          check(!panel.settingsOpen)
          same(panel.activeDestination, "following", "Settings restored a disabled league destination")
          same(panel.testLeaguePicker.value, "following", "League chooser disagrees with fallback route")
          check(!panel.tabItems.some(function(item) { return item.id === "nhl" }),
            "Disabled league remains in navigation")
          store.settings = savedFixtureSettings
          settle(panel)
          check(store.isLeagueEnabled("nhl"), "In-memory league fixture was not restored")
          same(JSON.stringify(store.settings), JSON.stringify(savedFixtureSettings))
          checkActionFeedback(panel)
          checkSetupAndHelp(panel)
          console.log("UI_PRESENTATION_PASS " + root.uiCase.name)
        } catch (error) {
          console.error("UI_PRESENTATION_FAIL " + String(error) + " " + error.stack)
        }
        if (panel) panel.destroy()
        Qt.quit()
      }
    }
  }
}
