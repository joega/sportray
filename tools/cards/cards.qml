pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Window
import QtTest as Test
import Quickshell
import qs.Commons as Commons
import qs.Ui as Ui
import "../../components" as Components
import "../../model/WatchPolicy.js" as WatchPolicy
import "../../model/PointerInteractionPolicy.js" as PointerPolicy
import "../../model/UiContrast.js" as Contrast
import "../../model/GameTime.js" as GameTime

ShellRoot {
  id: root
  property var fixture: null
  property var logoSources: ({})
  property var uiCase: ({name: "light", width: 400, fontSize: 12})
  property int details: 0
  property var teams: []
  property int returns: 0
  property int refreshes: 0
  property string mode: "cards"
  function readText(path) {
    var xhr = new XMLHttpRequest()
    xhr.open("GET", Qt.resolvedUrl(path), false); xhr.send(); return xhr.responseText
  }
  QtObject { id: logos; function sourceFor(url) { return root.logoSources[url] || "" } }
  QtObject {
    id: store
    property bool ready: true
    property var watchedGames: []
    property int watchCalls: 0
    property int favoriteCalls: 0
    function toggleFavoriteTeam(id) { favoriteCalls++ }
    function isLeagueEnabled(league) { return true }
    function toggleWatch(game) {
      watchCalls++
      watchedGames = WatchPolicy.findWatch(watchedGames, game) ? []
        : [WatchPolicy.createWatch(game, root.fixture.now, Date.parse(root.fixture.now))]
      return true
    }
  }
  Window {
    id: window
    width: root.uiCase.width
    height: 640
    visible: true
    color: Commons.Color.popups.background
    Ui.BorderSurface {
      id: surface
      anchors.fill: parent
      color: Commons.Color.popups.background
      borderSpec: Commons.Border.surfaceSpec("popups", "border", Commons.Color.popups.border, 2)
      Column {
        id: cards
        visible: root.mode === "cards"
        x: Commons.Style.space(16)
        y: Commons.Style.space(16)
        width: parent.width - Commons.Style.space(32)
        spacing: Commons.Style.spacing.md
        Repeater {
          id: cardRepeater
          model: root.fixture ? root.fixture.games : []
          Item {
            id: wrapper
            required property var modelData
            required property int index
            width: cards.width
            height: card.implicitHeight
            property alias card: card
            Components.GameRow {
              id: card
              width: parent.width
              game: wrapper.modelData
              settingsStore: store
              imageStore: logos
              currentTime: root.fixture ? Date.parse(root.fixture.now) : Date.now()
              onPrimaryActionRequested: root.details++
              onTeamScheduleRequested: function(teamId) { root.teams = root.teams.concat([teamId]) }
              onFocusReturnRequested: { root.returns++; catcher.forceActiveFocus() }
            }
            TapHandler {
              enabled: PointerPolicy.allowsRowActivation(card.childActionPressed)
              onTapped: if (PointerPolicy.allowsRowActivation(card.childActionPressed)) card.activatePrimaryAction()
            }
          }
        }
      }
      Column {
        x: -2000
        width: cards.width
        Repeater {
          id: baselineRepeater
          model: root.fixture ? root.fixture.games : []
          Components.BaselineGameRow {
            required property var modelData
            width: cards.width
            game: modelData
            settingsStore: store
            imageStore: logos
            currentTime: root.fixture ? Date.parse(root.fixture.now) : Date.now()
          }
        }
      }
      Ui.PanelKeyCatcher {
        id: detailCatcher
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.top: parent.top
        anchors.margins: Commons.Style.space(16)
        height: Math.min(Commons.Style.space(320), parent.height - Commons.Style.space(32))
        visible: root.mode === "detail"
        onMoveRequested: function(dx, dy) { detail.moveCursor(dy !== 0 ? dy : dx) }
        onActivateRequested: detail.activateCursor()
        onCloseRequested: root.mode = "cards"
        Components.GameDetailView {
          id: detail
          anchors.fill: parent
          visible: root.mode === "detail"
          game: root.fixture ? root.fixture.detail : null
          imageStore: logos
          settingsStore: store
          currentTime: root.fixture ? Date.parse(root.fixture.now) : Date.now()
          lastSuccessAt: root.fixture ? root.fixture.now : ""
          onTeamScheduleRequested: function(teamId) { root.teams = root.teams.concat([teamId]) }
          onRefreshRequested: root.refreshes++
        }
      }
      Components.StandingsRow {
        id: standing
        x: Commons.Style.space(16)
        y: Commons.Style.space(16)
        width: parent.width - Commons.Style.space(32)
        visible: root.mode === "standings"
        standing: root.fixture ? root.fixture.standing : ({team: {}, league: "nhl"})
        settings: store
        imageStore: logos
        onTeamScheduleRequested: function(teamId) { root.teams = root.teams.concat([teamId]) }
      }
      Item {
        id: catcher
        focus: true
        Keys.onPressed: function(event) {
          if (event.key === Qt.Key_Menu || (event.key === Qt.Key_F10 && event.modifiers & Qt.ShiftModifier)) {
            cardRepeater.itemAt(0).card.openActions(); event.accepted = true
          }
        }
      }
    }
    Timer { interval: 300; running: true; onTriggered: checks.run() }
    Test.TestCase {
      id: checks
      when: false
      function check(value, message) { if (!value) throw new Error(message) }
      function same(actual, expected, message) { if (actual !== expected) throw new Error(message + ": " + actual + " != " + expected) }
      function find(object, predicate, seen) {
        if (!object || seen.indexOf(object) !== -1 || seen.length > 5000) return null
        seen.push(object)
        if (predicate(object)) return object
        for (var key of ["children", "data", "contentItem"]) {
          var value = object[key]
          if (!value) continue
          if (typeof value.length === "number") {
            for (var child of value) { var found = find(child, predicate, seen); if (found) return found }
          } else { var item = find(value, predicate, seen); if (item) return item }
        }
        return null
      }
      function badgeFor(card) { return findChild(card, card.stacked ? "gameOutcomeStacked" : "gameOutcome") }
      function checkHierarchy(card) {
        var league=findChild(card,"gameLeague"), metadata=findChild(card,"gameMetadata")
        var inline=findChild(card,"gameStateInline"), full=findChild(card,"gameStateFull")
        same(inline.visible,card.inlineState,"Status column visibility differs from fit decision")
        same(full.visible,!card.inlineState,"Full-width status fallback differs from fit decision")
        var state=card.inlineState?inline:full
        same(state.text,card.cardStateLabel,"Status placement lost complete game context")
        check(state.textFormat===Text.PlainText && state.height>=state.implicitHeight-1,"Status lost PlainText or wrapped height")
        check(Contrast.contrastRatio(state.color,card.children[0].color)>=4.5,"Status text lacks contrast")
        check(metadata.text.indexOf(card.cardStateLabel)===-1,"Timing status still crowds broadcast metadata")
        if(card.inlineLeague){
          check(league.visible && league.text===card.leagueLabel,"League missing beside team identity")
          check(metadata.text.indexOf(card.leagueLabel+" · ")===-1,"League duplicated in metadata")
        }else if(card.leagueLabel) check(metadata.text.indexOf(card.leagueLabel+" · ")===0,"Long league label lost fallback")
        for(var item of [league,metadata,state]){
          if(!item.visible)continue
          var point=item.mapToItem(card,0,0)
          check(item.paintedWidth<=item.width+1,"Card hierarchy text escaped width: "+item.text)
          check(point.x>=-1 && point.y>=-1 && point.x+item.width<=card.width+1 && point.y+item.height<=card.height+1,
            "Card hierarchy text escaped card: "+item.text)
        }
        if(card.inlineState){
          var score=findChild(card,"gameResult"), a=score.mapToItem(card,0,0), b=state.mapToItem(card,0,0)
          check(b.y>=a.y+score.height-1,"Status overlaps score")
          check(Math.abs(b.x+state.width-(a.x+score.width)-(card.outcome?-badgeFor(card).width-Commons.Style.spacing.xs:0))<2,
            "Status lost its right-hand result column")
        }
      }
      function checkOutcome(card, kind, label) {
        var badge=badgeFor(card)
        check(card.outcome && card.outcome.kind===kind && badge && badge.visible, "Final result badge lost its team perspective")
        same(findChild(badge,"outcomeBadgeText").text,label,"Wrong result badge label")
        check(Contrast.contrastRatio(badge.labelColor,badge.color)>=4.5,"Result badge text lacks contrast")
        check(!badge.activeFocusOnTab,"Passive result badge introduced a focus stop")
        var point=badge.mapToItem(card,0,0)
        check(point.x>=-1 && point.y>=-1 && point.x+badge.width<=card.width+1 && point.y+badge.height<=card.height+1,
          "Result badge escaped its card")
        check(card.accessibleLabel.indexOf(card.outcome.label+" for ")!==-1,"Accessible card omitted the named team's result")
      }
      function capture(name) {
        var done = false, saved = false
        var target = name === "menu" ? window.contentItem : surface
        target.grabToImage(function(result) {
          saved = result.saveToFile(Quickshell.env("SPORTRAY_TEST_CAPTURE") + "/" + name + ".png"); done = true
        }, Qt.size(window.width * 2, window.height * 2))
        tryVerify(function() { return done }, 4000); check(saved, "capture failed: " + name)
      }
      function run() {
        try {
          root.uiCase = JSON.parse(root.readText("ui-case.json"))
          root.fixture = JSON.parse(root.readText("cards-fixture.json"))
          root.logoSources = JSON.parse(root.readText("logos.json"))
          Commons.Color.loadUserShell("")
          Commons.Color.loadColors(root.readText("theme/colors.toml")); Commons.Color.loadShell(root.readText("theme/shell.toml"))
          Commons.Style.fontFamily = "JetBrainsMono Nerd Font"; Commons.Style.fontBaseSize = root.uiCase.fontSize; Commons.Style.cornerRadius = 8
          wait(120)
          var live = cardRepeater.itemAt(0).card
          var scheduled = cardRepeater.itemAt(1).card
          var final = cardRepeater.itemAt(2).card
          var longCard = cardRepeater.itemAt(3).card
          var oldScheduled = baselineRepeater.itemAt(1)
          var oldLive = baselineRepeater.itemAt(0)
          same(live.broadcastLabel, "CBS", "Live card lost supplied network")
          same(scheduled.broadcastLabel, "NBA TV", "Scheduled card lost supplied network")
          same(final.broadcastLabel, "", "Card invented a network without metadata")
          var broadcastText = findChild(scheduled, "gameMetadata")
          check(broadcastText.text.indexOf(" · NBA TV") !== -1, "Network missing from Home/Away metadata")
          check(scheduled.accessibleLabel.indexOf("TV and streaming: NBA TV.") !== -1, "Network absent from accessible card name")
          var longMetadata = findChild(longCard, "gameMetadata")
          check(longMetadata.text.indexOf(longCard.broadcastLabel) !== -1, "Long network list was truncated")
          check(longMetadata.textFormat === Text.PlainText && longMetadata.height >= longMetadata.implicitHeight - 1,
            "Broadcast metadata lost PlainText or wrapped height")
          var originalScheduled = scheduled.game
          scheduled.stale = true
          wait(25)
          same(scheduled.broadcastLabel, "NBA TV", "Retained card dropped broadcast metadata")
          check(scheduled.accessibleLabel.toLowerCase().indexOf("stale") !== -1, "Retained network card lost stale context")
          scheduled.stale = false
          scheduled.game = Object.assign({}, originalScheduled, {broadcasts: ["<img src=\"https://example.test\"> & TV"]})
          wait(25)
          check(findChild(scheduled, "gameMetadata").text.indexOf("<img src=") !== -1,
            "Network markup was interpreted instead of displayed literally")
          scheduled.game = originalScheduled
          wait(25)
          for(var card of [live,scheduled,final,longCard])checkHierarchy(card)
          check(!longCard.inlineState,"Long odds text was squeezed into the result column")
          var fallbackGame=scheduled.game
          for(var status of ["postponed","canceled","unknown","malformed"]){
            scheduled.game=Object.assign({},fallbackGame,{status:status});wait(25);checkHierarchy(scheduled)
          }
          scheduled.game=Object.assign({},fallbackGame,{presentation:Object.assign({},fallbackGame.presentation,
            {leagueLabel:"NCAA Men's Basketball"})});wait(25)
          check(!scheduled.inlineLeague,"Long league label squeezed the full team name")
          checkHierarchy(scheduled)
          scheduled.game=fallbackGame;wait(25)
          var view = 640 - 164
          var oldCount = Math.floor((view + Commons.Style.spacing.md) / (oldScheduled.height + Commons.Style.spacing.md))
          var newCount = Math.floor((view - 48 + Commons.Style.spacing.md) / (scheduled.height + Commons.Style.spacing.md))
          console.log("CARDS_METRICS " + JSON.stringify({case:root.uiCase.name, oldScheduled:oldScheduled.height, scheduled:scheduled.height,
            oldLive:oldLive.height, live:live.height, oldCount:oldCount, newCountIncluding48pxControls:newCount}))
          if (!scheduled.stacked) check(scheduled.height < oldScheduled.height, "Scheduled card was not shorter")
          else {
            // At combined narrow/large-text sizing, keep both complete team
            // names and move the result below them rather than squeezing type.
            check(scheduled.height < window.height / 2, "Stacked card consumed half the viewport")
            check(scheduled.resultLabel.length > 0, "Stacked scheduled card lost its start time")
          }
          // The dashboard rail deliberately spends one row on team navigation.
          // Keep the per-card compactness gate and three-complete-card minimum.
          if (root.uiCase.name === "light") check(newCount >= 3, "Normal viewport cannot fit three complete uniform cards")
          var status = find(longCard, function(item) { return item.visible && "wrapMode" in item && item.text && item.text.indexOf("deliberately long") !== -1 }, [])
          check(status !== null && status.width > 0 && status.width <= longCard.width, "Status lost full card width")
          check(status.height >= status.implicitHeight - 1, "Long status clipped")
          var perspectiveGame = live.game
          live.game = Object.assign({}, perspectiveGame, {presentation: Object.assign({}, perspectiveGame.presentation,
            {awayIsFavorite: true, homeIsFavorite: true}), awayScore: 9999, homeScore: 8888})
          live.preferredTeamId = live.game.awayTeam.id
          wait(30)
          check(live.leadAway && live.resultLabel === "9999 – 8888", "Away team tab lost its exact score perspective")
          live.preferredTeamId = live.game.homeTeam.id
          wait(30)
          check(!live.leadAway && live.resultLabel === "8888 – 9999", "Home team tab lost its exact score perspective")
          var scoreText = find(live, function(item) { return item.visible && "text" in item && item.text === live.resultLabel }, [])
          check(scoreText !== null && !scoreText.truncated && scoreText.width <= live.width, "Large score clipped")
          live.preferredTeamId = ""
          live.game = perspectiveGame
          wait(30)
          var originalFinal=final.game
          final.game=Object.assign({},originalFinal,{awayScore:3,homeScore:2,status:"final"})
          final.preferredTeamId=final.game.awayTeam.id;wait(25)
          checkOutcome(final,"win","W")
          checkHierarchy(final)
          final.preferredTeamId=final.game.homeTeam.id;wait(25)
          checkOutcome(final,"loss","L")
          checkHierarchy(final)
          var badge=badgeFor(final), detailsBefore=root.details
          mouseClick(badge,badge.width/2,badge.height/2,Qt.LeftButton,Qt.NoModifier,20);wait(20)
          same(root.details,detailsBefore+1,"Badge click did not reuse the containing card action exactly once")
          root.details=detailsBefore
          final.stale=true;wait(25)
          checkOutcome(final,"loss","L")
          check(badgeFor(final).retained && final.cardStateLabel.indexOf("STALE")!==-1,"Retained result lost its freshness context")
          check(!final.inlineState,"Stale freshness context was squeezed into result column")
          checkHierarchy(final)
          final.stale=false
          final.game=Object.assign({},final.game,{awayScore:2,homeScore:2,statusDetail:"FT-Pens"});wait(25)
          check(final.outcome===null && !badgeFor(final).visible,"Tied penalty final invented an outcome")
          checkHierarchy(final)
          final.game=Object.assign({},final.game,{awayScore:null});wait(25)
          check(final.outcome===null && !badgeFor(final).visible,"Missing score invented an outcome")
          final.game=Object.assign({},originalFinal,{status:"live",awayScore:3,homeScore:2});wait(25)
          check(final.outcome===null && !badgeFor(final).visible,"Live score produced a final badge")
          final.game=originalFinal;final.preferredTeamId="";wait(25)
          capture("cards")
          // The exact parent TapHandler policy must not also activate details
          // for team links or the always-visible action trigger.
          var team = find(live, function(item) { return "team" in item && "requested" in item && item.team && item.team.id === live.game.awayTeam.id }, [])
          check(team !== null, "Away team route absent")
          mouseClick(team, team.width / 2, team.height / 2, Qt.LeftButton, Qt.NoModifier, 20)
          same(root.teams.length, 1, "Team click did not route once")
          same(root.details, 0, "Team click also opened details")
          mouseClick(live, live.width - Commons.Style.space(42), live.height - Commons.Style.space(10), Qt.LeftButton, Qt.NoModifier, 20)
          same(root.details, 1, "Card background did not open local details exactly once")
          var actions = find(live, function(item) { return "cursorIndex" in item && "actions" in item && "alertsActive" in item }, [])
          var trigger = find(actions, function(item) { return "tooltipText" in item && item.tooltipText === "Game actions" }, [])
          check(trigger !== null, "Always-visible Game actions trigger absent")
          mouseClick(trigger, trigger.width / 2, trigger.height / 2, Qt.LeftButton, Qt.NoModifier, 20)
          wait(30)
          check(live.popupOpen, "Trigger did not open native action popup")
          same(root.details, 1, "Menu trigger also opened details")
          capture("menu")
          keyClick(Qt.Key_Escape); wait(30)
          check(!live.popupOpen && root.returns > 0, "Escape did not close only menu and return focus")
          catcher.forceActiveFocus(); keyClick(Qt.Key_F10, Qt.ShiftModifier); wait(30)
          check(live.popupOpen, "Shift+F10 did not open game actions")
          keyClick(Qt.Key_Escape); wait(20)
          catcher.forceActiveFocus(); keyClick(Qt.Key_Menu); wait(30)
          check(live.popupOpen, "Keyboard menu key did not open actions")
          keyClick(Qt.Key_Down); keyClick(Qt.Key_Down); keyClick(Qt.Key_Return); wait(30)
          same(store.watchCalls, 1, "Alert keyboard route did not toggle exactly once")
          same(root.details, 1, "Alert menu route also opened details")
          check(actions.alertsActive, "Active watch is not reflected")
          check(find(live, function(item) { return "text" in item && item.text && item.text.indexOf("Alerts on") !== -1 }, []) !== null,
            "Active watch status not visibly labeled")
          live.openActions(); wait(30)
          keyClick(Qt.Key_Down); keyClick(Qt.Key_Down); keyClick(Qt.Key_Down); keyClick(Qt.Key_Return); wait(50)
          check(!live.popupOpen, "Explicit source route did not close menu")
          same(root.details, 1, "Source menu route also opened details")
          live.openActions(); wait(30); keyClick(Qt.Key_Return); wait(30)
          same(root.teams.length, 2, "Keyboard team schedule route absent")
          same(root.details, 1, "Keyboard team schedule route opened details")
          final.openActions(); wait(30)
          var ended = find(window.contentItem, function(item) { return item.visible && "text" in item && item.text === "Game has ended" }, [])
          check(ended !== null, "Disabled alert reason is not visible")
          keyClick(Qt.Key_Down); keyClick(Qt.Key_Down); keyClick(Qt.Key_Return); wait(30)
          same(store.watchCalls, 1, "Disabled final-game alert activated")
          live.openActions(); wait(20)
          var originalLive = live.game
          live.game = Object.assign({}, originalLive, {awayScore: originalLive.awayScore + 1})
          wait(20)
          check(live.popupOpen, "Same-game update dismissed actions")
          live.game = Object.assign({}, originalLive, {id: "nfl:replacement-card", providerGameId: "replacement-card"})
          wait(20)
          check(!live.popupOpen, "A replaced game retained an old open action menu")
          live.game = originalLive
          root.mode = "detail"
          detail.resetCursor(); wait(50)
          same(detail.focusId, "back", "Detail reset focus is not semantic Back")
          keyClick(Qt.Key_Down); wait(30)
          same(detail.focusId, "away-schedule", "Away schedule is not keyboard reachable")
          var teamsBefore = root.teams.length
          keyClick(Qt.Key_Return); wait(30)
          same(root.teams.length, teamsBefore + 1, "Detail keyboard schedule did not emit exactly once")
          same(root.teams[root.teams.length - 1], root.fixture.detail.awayTeam.id, "Detail emitted wrong canonical team")
          keyClick(Qt.Key_Down); wait(30)
          same(detail.focusId, "home-schedule", "Home schedule is not keyboard reachable")
          keyClick(Qt.Key_Return); wait(30)
          same(root.teams.length, teamsBefore + 2, "Detail home schedule did not emit exactly once")
          same(root.teams[root.teams.length - 1], root.fixture.detail.homeTeam.id, "Detail home emitted wrong canonical team")
          detail.scrollLines(1); detail.scrollPage(1); wait(20)
          var saved = detail.captureContext()
          check(saved.scrollY > 0 && saved.linesX > 0, "Rich detail context did not overflow: " + JSON.stringify(saved) + " lines=" + detail.linesData.away.length)
          detail.resetCursor(); wait(30)
          detail.restoreContext(saved); wait(50)
          var restored = detail.captureContext()
          same(restored.focusId, saved.focusId, "Detail action identity not restored")
          check(Math.abs(restored.scrollY - saved.scrollY) < 1 && Math.abs(restored.linesX - saved.linesX) < 1,
            "Detail viewport was not restored exactly")
          detail.stale = true
          detail.updateMessage = "The score provider could not update this game. Saved scores are shown."
          wait(30)
          var retry = detail.indexForFocusId("status-retry")
          check(retry >= 0, "Retained detail has no retry cursor")
          detail.cursorIndex = retry
          detail.focusCursor(); wait(30)
          keyClick(Qt.Key_Return); wait(30)
          same(root.refreshes, 1, "Detail retry did not activate once")
          detail.loading = true; wait(30)
          same(detail.indexForFocusId("status-retry"), -1, "Loading retained detail exposes Retry")
          detail.loading = false; detail.stale = false; detail.updateMessage = "Updated"; wait(30)
          same(detail.indexForFocusId("status-details"), -1, "Healthy detail creates updated-message noise")
          detail.resetCursor(); wait(30)
          capture("detail-links")
          // State composition uses the same normalized game identity. Unknown
          // pregame scores must not become giant zero/dash placeholders, and
          // existing scores/results remain primary once the game is played.
          function node(name) {
            return find(detail, function(item) { return item.objectName === name }, [])
          }
          var originalDetail = detail.game
          var liveHeight = detail.implicitHeight
          var pregame = JSON.parse(JSON.stringify(originalDetail))
          pregame.status = "scheduled"; pregame.statusDetail = "Scheduled"
          pregame.period = null; pregame.periodLabel = null; pregame.clock = null
          pregame.awayScore = 0; pregame.homeScore = 0
          pregame.lines = null; pregame.stats = null; pregame.situation = null
          pregame.venue = "Fixture arena"
          pregame.odds = {details: "NYY -110", overUnder: 8.5, provider: "Fixture bookmaker"}
          detail.game = pregame; detail.resetCursor(); wait(40)
          check(detail.scheduledPresentation && !detail.livePresentation && !detail.finalPresentation,
            "Pregame uses the wrong presentation")
          check(!node("detailScore0").visible && !node("detailScore1").visible,
            "Pregame exposes unplayed score placeholders")
          check(node("detailPregame").visible && node("detailStartDate").text === GameTime.dayLabel("2026-10-11", true)
            && node("detailStartTime").text === new Date(pregame.startTime).toLocaleTimeString(Qt.locale(), Locale.ShortFormat),
            "Pregame does not feature its normalized start")
          check(node("detailPregame").mapToItem(detail, 0, 0).y
            < node("detailActions").mapToItem(detail, 0, 0).y,
            "Attributed pregame odds follow actions")
          check(detail.implicitHeight < liveHeight - Commons.Style.space(40),
            "Sparse pregame did not become more compact")
          capture("detail-scheduled")
          var noTime = JSON.parse(JSON.stringify(pregame)); noTime.startTime = null
          detail.game = noTime; wait(30)
          same(node("detailStartTime").text, "Start time unavailable", "Missing time was inferred")
          var finalGame = JSON.parse(JSON.stringify(originalDetail))
          finalGame.status = "final"; finalGame.statusDetail = "Final"
          finalGame.awayScore = 4; finalGame.homeScore = 2
          detail.game = finalGame; detail.resetCursor(); wait(40)
          check(detail.finalPresentation && node("detailOutcome").visible,
            "Final result has no primary outcome")
          same(node("detailScore0").text, "4"); same(node("detailScore1").text, "2")
          check(node("detailOutcome").mapToItem(detail, 0, 0).y
            < node("detailActions").mapToItem(detail, 0, 0).y,
            "Final outcome is buried below secondary actions")
          check(!node("detailPregame").visible, "Final retained pregame timing/odds")
          capture("detail-final")
          for (var administrative of ["postponed", "canceled", "unknown"]) {
            var other = JSON.parse(JSON.stringify(pregame)); other.status = administrative
            other.statusDetail = null; detail.game = other; wait(25)
            check(!detail.scheduledPresentation && !detail.finalPresentation && !node("detailOutcome").visible,
              "Administrative/unknown state invents a result")
          }
          detail.game = originalDetail; detail.resetCursor(); wait(30)
          check(detail.livePresentation && node("detailScore0").visible && !node("detailPregame").visible,
            "Live composition did not restore scores/current action")
          root.mode = "standings"; wait(40)
          teamsBefore = root.teams.length
          var standingLink = find(standing, function(item) { return "scheduleTeamId" in item && item.scheduleTeamId !== "" }, [])
          check(standingLink !== null, "Standings team link absent")
          mouseClick(standingLink, standingLink.width / 2, standingLink.height / 2, Qt.LeftButton, Qt.NoModifier, 20)
          same(root.teams.length, teamsBefore + 1, "Standings team click did not route once")
          same(store.favoriteCalls, 0, "Standings team link toggled favorite")
          var star = find(standing, function(item) { return "iconName" in item && item.iconName === "starOutline" }, [])
          check(star !== null, "Standings star absent")
          mouseClick(star, star.width / 2, star.height / 2, Qt.LeftButton, Qt.NoModifier, 20)
          same(store.favoriteCalls, 1, "Standings favorite star did not toggle exactly once")
          same(root.teams.length, teamsBefore + 1, "Star also opened team schedule")
          standing.activatePrimaryAction()
          same(root.teams.length, teamsBefore + 2, "Standing row keyboard action is not schedule")
          same(store.favoriteCalls, 1, "Standing primary action changed favorite")
          console.log("CARDS_PASS " + root.uiCase.name)
          Qt.quit()
        } catch (error) { console.error("CARDS_FAIL " + error.message + "\n" + error.stack); Qt.quit() }
      }
    }
  }
}
