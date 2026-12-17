import QtQuick
import QtQuick.Window
import QtTest as Test
import Quickshell
import qs.Commons as Commons
import "../../components" as Components
import "../../model/CalendarDiskCachePolicy.js" as CalendarCache
import "../../model/Formatters.js" as Formatters
import "../../model/UiContrast.js" as UiContrast
import "../../model/GameTime.js" as GameTime

ShellRoot {
  id: root
  property var uiCase: ({width:400,fontSize:12})
  property var fixture: ({team:[],global:[]})
  property int activations: 0
  property string selected: ""
  property var detailRequests: []
  function readText(path) {
    var request = new XMLHttpRequest(); request.open("GET",Qt.resolvedUrl(path),false);request.send();return request.responseText
  }
  function state(entries, teamId, start) {
    return {teamId:teamId, dateKey:"2026-11-24",entries:entries,hasData:true,loading:false,stale:false,partial:false,
      coverageStart:start || "2026-11-24",coverageEnd:"2026-12-28",lastSuccessAt:"2026-11-24T16:00:00Z"}
  }
  QtObject { id: logos; function sourceFor(url) { return "" } }
  Window {
    id: window
    visible:true
    width:root.uiCase.width
    height:640
    color:Commons.Color.popups.background
    Rectangle { anchors.fill:parent; color:Commons.Color.popups.background }
    Item { id:headerFocus }
    Text {
      x:16;y:12;text:calendar.globalMode?"Calendar":"Team schedule";textFormat:Text.PlainText
      color:Commons.Color.popups.text;font.family:"Adwaita Sans";font.pixelSize:Commons.Style.font.subtitle;font.bold:true
    }
    Components.UpcomingCalendar {
      id:calendar
      x:16;y:48;width:window.width-32;height:window.height-y-16
      teamOptions:[{value:"",label:"All followed leagues"},{value:"nhl:6",label:"Boston Bruins · NHL"}]
      favoriteTeamIds:["nhl:6"]
      scheduleTeams:[{id:"nhl:6",label:"Boston Bruins",logoUrl:"",enabled:true}]
      teamId:"nhl:6"
      todayDateKey:"2026-11-24"
      selectedDateKey:"2026-11-24"
      monthKey:"2026-11-01"
      currentTime:Date.parse("2026-11-24T16:05:00Z")
      imageStore:logos
      onDateSelected:function(dateKey){root.activations++;root.selected=dateKey}
      onDetailsRequested: function(entry, stale) {
        root.detailRequests = root.detailRequests.concat([{entry: entry, stale: stale, context: calendar.captureContext()}])
      }
      onViewSelected:function(value){
        viewId=value
        selectedDateKey=value==="results"?"2026-10-21":"2026-11-24"
        scheduleState=root.state(value==="results"?root.fixture.results:root.fixture.team,"nhl:6",selectedDateKey)
      }
    }
    Test.TestCase {
      id:checks
      when:false
      function check(value,message){if(!value)throw new Error(message)}
      function items(object,predicate,found){
        if(!object)return found
        if(predicate(object))found.push(object)
        var children=object.children||[]
        for(var i=0;i<children.length;i++)items(children[i],predicate,found)
        return found
      }
      function rows(){return items(calendar,function(item){return item.visible&&"gameId"in item&&"dateKey"in item&&item.activeFocusOnTab},[])}
      function capture(name){
        var done=false,saved=false
        window.contentItem.grabToImage(function(result){saved=result.saveToFile(Quickshell.env("SPORTRAY_TEST_CAPTURE")+"/"+name+".png");done=true})
        tryVerify(function(){return done},5000);check(saved,"Capture failed")
      }
      function checkColumns(){
        for(var row of rows()){
            var card=findChild(row,"scheduleMatchup")
            check(card&&card.scheduleCard,"Agenda lost its shared matchup card")
            var details = findChild(row, "agendaDetails")
            check(details && details.visible !== calendar.globalMode, "Details appeared on the wrong schedule surface")
            if (details.visible) {
              var actionPoint = details.mapToItem(card, 0, 0)
              check(actionPoint.x >= 0 && actionPoint.x + details.width <= card.width + 1
                && actionPoint.y >= 0 && actionPoint.y + details.height <= card.height + 1,
                "Details exceeded its matchup card")
            }
            if(row.sectionLabel){
              var heading=findChild(row,"gameGroupHeading"), label=findChild(heading,"gameGroupLabel")
              check(heading&&label&&label.paintedWidth<=heading.width+1&&label.paintedHeight<=heading.height+1,
                "Agenda date label escaped its measured bounds")
              check(card.y>=heading.height,"Agenda date label overlaps its matchup")
              check(UiContrast.contrastRatio(label.color,Commons.Color.popups.background)>=4.5,
                "Agenda date label lost readable contrast")
              check(!heading.activeFocusOnTab,"Agenda date label added a focus stop")
            }
            if(card.broadcastLabel){
              check(findChild(card,"gameMetadata").text.indexOf(card.broadcastLabel)!==-1,"Schedule card omitted its networks")
              check(row.Accessible.name.indexOf("TV and streaming: "+card.broadcastLabel)!==-1,"Schedule action omitted accessible networks")
              var saved=CalendarCache.createDay("nhl",row.dateKey,[card.game],1)
              check(Formatters.formatBroadcasts(saved.games[0])===card.broadcastLabel,"QML sequence broadcasts lost during calendar persistence")
            }
            var names=findChild(card,"gameMatchupNames")
            var result=findChild(card,card.stacked?"gameResultStacked":"gameResult")
            check(names&&result&&result.visible,"Shared schedule card lost matchup or result")
            var texts=items(card,function(item){return item.visible&&"paintedWidth"in item&&"textFormat"in item},[])
            for(var text of texts){
              var point=text.mapToItem(card,0,0)
              check(text.paintedWidth<=text.width+1,"Schedule text escaped its width: "+text.text)
              check(point.x>=-1&&point.x+text.width<=card.width+1,"Schedule text escaped card edge: "+text.text)
              check(point.y>=-1&&point.y+text.height<=card.height+1,"Schedule text escaped card height: "+text.text)
            }

        }
      }
      function checkTeamRail(){
        calendar.visible=false
        var component=Qt.createComponent(Qt.resolvedUrl("../../components/TeamTabs.qml"))
        check(component.status===Component.Ready,component.errorString())
        var probe=component.createObject(window.contentItem,{x:16,y:48,width:window.width-32})
        check(probe!==null,component.errorString())
        var viewport=findChild(probe,"teamRailViewport")
        var previous=findChild(probe,"previousTeams"),next=findChild(probe,"nextTeams")
        wait(30)
        check(!probe.overflowing&&!previous.visible&&!next.visible,"Single fitting tab kept empty scroll controls")
        var choices=[],switches=[],controls=[]
        probe.teamSelected.connect(function(id){choices.push(id);probe.selectedTeamId=id})
        probe.panelSwitchRequested.connect(function(direction){switches.push(direction)})
        probe.controlNavigationRequested.connect(function(direction){controls.push(direction)})
        probe.teams=Array.from({length:8},function(_,index){return {id:"nhl:scroll-"+index,
          label:index===7?"VeryLongFavoriteTeamName".repeat(5)+" <b>literal</b> · disabled":"Favorite team "+index,enabled:index!==7}})
        wait(40)
        var height=probe.height
        check(probe.overflowing&&previous.visible&&next.visible,"Overflowing favorites hid scroll controls")
        check(!previous.enabled&&next.enabled,"First edge has wrong scroll availability")
        check(!previous.activeFocusOnTab&&!next.activeFocusOnTab,"Scroll arrows added shell Tab stops")
        check(previous.Accessible.name==="Scroll teams left"&&next.Accessible.name==="Scroll teams right",
          "Scroll arrows lost accessible direction labels")
        check(viewport.width>0&&viewport.x>=previous.width&&viewport.x+viewport.width<=next.x,
          "Team viewport overlaps its scroll arrows")
        capture("team-scroll-start")
        mouseClick(next,next.width/2,next.height/2);wait(20)
        check(viewport.contentX>0&&previous.enabled,"Pointer scroll did not reveal later favorites")
        check(choices.length===0&&probe.selectedTeamId==="","Paging selected a team")
        capture("team-scroll-middle")
        // Assistive activation uses the same guarded action and stays bounded.
        for(var i=0;i<24&&next.enabled;i++)next.Accessible.pressAction()
        wait(20)
        check(!next.enabled&&previous.enabled,"Last edge has wrong scroll availability")
        check(Math.abs(viewport.contentX-(viewport.contentWidth-viewport.width))<1,"Team scroll escaped its last edge")
        check(choices.length===0,"Assistive scrolling selected a team")
        var last=items(probe,function(item){return "teamId"in item&&item.teamId==="nhl:scroll-7"&&"current"in item},[])[0]
        check(last&&last.width<=viewport.width+1,"Long favorite tab escaped viewport width")
        check(last.Accessible.name.indexOf("<b>literal</b>")!==-1,"Elided team lost full accessible name")
        mouseClick(last,last.width/2,last.height/2);wait(20)
        check(choices.length===1&&probe.selectedTeamId==="nhl:scroll-7","Revealed last favorite was not selectable once")
        keyClick(Qt.Key_Left);wait(20)
        check(probe.selectedTeamId==="nhl:scroll-6"&&probe.inputActive,"Keyboard selection failed after paging")
        var active=probe.selectedTab(),point=active.mapToItem(viewport,0,0)
        check(active.activeFocus&&point.x>=-1&&point.x+active.width<=viewport.width+1,"Keyboard did not reveal complete selected tab")
        keyClick(Qt.Key_Tab);keyClick(Qt.Key_Backtab,Qt.ShiftModifier)
        check(JSON.stringify(switches)==="[1,-1]","Overflow changed shell Tab routes")
        probe.nativeTabNavigation=true;keyClick(Qt.Key_Tab);keyClick(Qt.Key_Backtab,Qt.ShiftModifier)
        check(JSON.stringify(controls)==="[1,-1]","Overflow changed schedule Tab routes")
        var fontSize=Commons.Style.fontBaseSize
        Commons.Style.fontBaseSize=fontSize+4;wait(30)
        active=probe.selectedTab();point=active.mapToItem(viewport,0,0)
        check(point.x>=-1&&point.x+active.width<=viewport.width+1,"Font change hid active favorite")
        Commons.Style.fontBaseSize=fontSize;wait(30)
        probe.width=10000;wait(30)
        check(!probe.overflowing&&!previous.visible&&!next.visible&&viewport.contentX===0,"Fitting rail retained arrows or scroll offset")
        probe.width=window.width-32;wait(30)
        check(probe.overflowing&&probe.height===height,"Resize changed one-row team rail height")
        probe.selectedTeamId="";probe.teams=[];wait(30)
        check(!probe.overflowing&&viewport.contentX===0,"Removing overflow left stale controls or offset")
        probe.destroy();calendar.visible=true;wait(20)
      }
      function checkViewSwitch(){
        var group=findChild(calendar,"scheduleViewSwitch"),track=findChild(group,"scheduleViewTrack")
        var upcoming=items(group,function(item){return "clicked"in item&&item.text==="Upcoming"},[])[0]
        var results=items(group,function(item){return "clicked"in item&&item.text==="Recent results"},[])[0]
        check(group&&track&&upcoming&&results,"Grouped view switch lost its native segments")
        check(group.Accessible.role===Accessible.PageTabList,"View switch lost its tab-list semantics")
        check(upcoming.Accessible.name==="Upcoming games"&&results.Accessible.name==="Recent results",
          "Grouped view switch lost accessible names")
        function geometry(){
          check(group.width<=calendar.width&&group.height===Commons.Style.space(36),"View switch exceeded its compact chrome bounds")
          for(var button of [upcoming,results]){
            var point=button.mapToItem(group,0,0)
            check(point.x>=0&&point.y>=0&&point.x+button.width<=group.width+1&&point.y+button.height<=group.height+1,
              "View segment escaped its group")
            var label=items(button,function(item){return item.visible&&"paintedWidth"in item&&item.text===button.text},[])[0]
            check(label&&label.paintedWidth<=button.width+1&&label.paintedHeight<=button.height+1,"View segment clipped its label")
            var fill=button._showFocusRing?Commons.Style.focusFillFor(button.hoverColor,button.hoverColor)
              :button._hot?Commons.Style.hoverFillFor(button.hoverColor,button.hoverColor)
              :button.selected?Commons.Style.selectedFillFor(button.foreground,Commons.Color.accent):"#00000000"
            check(UiContrast.contrastRatio(label.color,UiContrast.composite(fill,track.color))>=4.5,
              "View segment lost readable contrast on its grouped surface")
          }
        }
        geometry()
        if(root.uiCase.name==="light")check(group.width<calendar.width*.8,"Default view switch still spans the team agenda")
        var width=group.width,modes=[]
        function changed(mode){modes.push(mode)}
        calendar.viewSelected.connect(changed)
        upcoming.forceActiveFocus();keyClick(Qt.Key_Tab);wait(20)
        check(results.activeFocus&&upcoming.selected&&!results.selected,"Tab focus silently changed the selected view")
        geometry();capture("agenda-switch-focus")
        mouseClick(results,results.width/2,results.height/2);wait(30)
        check(calendar.viewId==="results"&&results.selected&&!upcoming.selected,"Pointer did not select Recent results")
        check(group.width===width,"Mode change shifted the view switch width")
        geometry()
        keyClick(Qt.Key_Backtab,Qt.ShiftModifier);wait(20)
        check(upcoming.activeFocus&&results.selected&&!upcoming.selected,"Backtab focus silently changed Recent results")
        geometry()
        mouseClick(upcoming,upcoming.width/2,upcoming.height/2);wait(30)
        check(calendar.viewId==="upcoming"&&upcoming.selected,"Pointer did not restore Upcoming")
        check(group.width===width,"Returning to Upcoming shifted the group")
        calendar.viewSelected.disconnect(changed)
        check(JSON.stringify(modes)==='["results","upcoming"]',"Each pointer action must emit one existing mode intent")
        var fontSize=Commons.Style.fontBaseSize
        Commons.Style.fontBaseSize=fontSize+4;wait(30);geometry()
        var largerWidth=group.width
        results.forceActiveFocus();keyClick(Qt.Key_Return);wait(20)
        check(calendar.viewId==="results"&&group.width===largerWidth,"Large text mode switch shifted or failed")
        geometry()
        keyClick(Qt.Key_Left);wait(20)
        check(calendar.viewId==="upcoming"&&group.width===largerWidth,"Large text arrow route failed")
        Commons.Style.fontBaseSize=fontSize;wait(30);geometry()
        check(group.width===width,"View switch did not restore original font sizing")
      }
      function run(){
        try{
          root.uiCase=JSON.parse(root.readText("ui-case.json"));root.fixture=JSON.parse(root.readText("agenda-fixture.json"))
          Commons.Color.loadUserShell("");Commons.Color.loadColors(root.readText("theme/colors.toml"));Commons.Color.loadShell(root.readText("theme/shell.toml"))
          Commons.Style.fontFamily="JetBrainsMono Nerd Font";Commons.Style.fontBaseSize=root.uiCase.fontSize;Commons.Style.cornerRadius=8
          checkTeamRail()
          calendar.scheduleState=root.state(root.fixture.team,"nhl:6");wait(120)
          checkViewSwitch()
          check(calendar.chooserOpen===false,"Closed chooser claimed ownership")
          var gameRows=rows()
          check(calendar.agendaEntries.length===root.fixture.team.length,"Uniform agenda lost or duplicated an upcoming game")
          var networkRows=rows().filter(function(row){return row.game.broadcasts && row.game.broadcasts.length>0})
          check(networkRows.length>0,"Broadcast fixture did not exercise a real schedule card")
          check(findChild(networkRows[0],"scheduleMatchup").broadcastLabel==="NESN, TNT","QML sequence lost supplied schedule networks")
          check(gameRows.length===calendar.agendaEntries.length,"Date headings displaced game indexes")
          check(gameRows[0].sectionLabel==="Tomorrow","First date heading missing")
          check(gameRows.some(function(row){return row.sectionLabel===GameTime.dayLabel("2026-12-02", true)}),"Later date heading missing")
          var timed = gameRows.find(function(row) { return row.modelData.timeKnown && row.game.status === "scheduled" })
          check(timed !== undefined, "Missing timed schedule fixture")
          calendar.gameTimeFormat = "HH:mm"
          check(timed.timeText === GameTime.format(timed.game.startTime, "HH:mm") && timed.Accessible.name.includes(timed.timeText),
            "Schedule start time did not reach the visual and accessible labels")
          calendar.gameTimeFormat = ""

          var firstCard=findChild(gameRows[0],"scheduleMatchup")
          check(firstCard.game.id===root.fixture.team[0].game.id,"Card replaced normalized game identity")
          var unknownTime=JSON.parse(JSON.stringify(root.fixture.team));unknownTime[0].timeKnown=false
          calendar.scheduleState=root.state(unknownTime,"nhl:6");wait(25)
          check(findChild(rows()[0],"scheduleMatchup").startLabel==="Time TBD","Unknown time became a fabricated start")
          calendar.scheduleState=root.state(root.fixture.team,"nhl:6");wait(25)
          gameRows=rows()
          gameRows[0].forceActiveFocus();keyClick(Qt.Key_Return)
          check(root.selected===root.fixture.team[0].dateKey,"First View day opened a different fixture date")
          checkColumns();capture("agenda-team")
          var initialLogoSize=findChild(gameRows[0],"scheduleMatchup").logoSize
          Commons.Style.fontBaseSize=root.uiCase.fontSize+4;wait(40)
          check(findChild(rows()[0],"scheduleMatchup").logoSize>initialLogoSize,"Shared card did not react to in-place font change")
          checkColumns();capture("agenda-font-change")
          Commons.Style.fontBaseSize=root.uiCase.fontSize;wait(40)
          check(findChild(rows()[0],"scheduleMatchup").logoSize===initialLogoSize,"Shared card did not restore original sizing")
          gameRows=rows()
          var last=gameRows[gameRows.length-1];last.forceActiveFocus();wait(50)
          var snapshot=calendar.captureContext()
          check(snapshot.focusKind==="agenda"&&snapshot.gameId===last.gameId,"Context lost canonical last game")
          check(snapshot.scrollY>0,"Fixture must overflow vertically")
          headerFocus.forceActiveFocus();wait(20)
          check(calendar.captureContext().gameId===snapshot.gameId,"Header focus erased the remembered agenda action")
          last.forceActiveFocus();wait(20)
          var before=root.activations;keyClick(Qt.Key_Return);check(root.activations===before+1&&root.selected===last.dateKey,"Keyboard agenda action did not fire exactly once")
          calendar.visible=false;wait(20);calendar.visible=true;calendar.restoreContext(snapshot);wait(80)
          check(calendar.captureContext().gameId===snapshot.gameId,"Restoration focused a week header instead of game")
          check(Math.abs(calendar.captureContext().scrollY-snapshot.scrollY)<1,"Restoration lost agenda scroll: "+JSON.stringify(snapshot)+" -> "+JSON.stringify(calendar.captureContext()))
          last=rows()[rows().length-1];mouseClick(last,last.width/2,last.height*.75,Qt.LeftButton,Qt.NoModifier,20);wait(20)
          check(root.activations===before+2,"Pointer agenda action fired more than once")
          last.forceActiveFocus();keyClick(Qt.Key_Tab);wait(30)
          var details = findChild(last, "agendaDetails")
          check(details.activeFocus && details.Accessible.name.indexOf(last.game.homeTeam.shortName) !== -1,
            "Tab could not reach accessible Details")
          keyClick(Qt.Key_Return);wait(20)
          var detailRequest = root.detailRequests[0]
          check(root.detailRequests.length === 1 && root.activations === before + 2,
            "Keyboard Details emitted unexpected intents: " + root.detailRequests.length + " Details; " + root.activations + " View day")
          check(detailRequest.entry.game.id === last.gameId && detailRequest.entry.dateKey === last.dateKey,
            "Details did not carry its normalized entry")
          check(detailRequest.context.gameId === last.gameId && detailRequest.context.focusKind === "agenda-details",
            "Details activation captured the wrong focus: " + JSON.stringify(detailRequest.context))
          calendar.visible = false; wait(20); calendar.visible = true
          calendar.restoreContext(detailRequest.context); wait(80)
          check(details.activeFocus && Math.abs(calendar.captureContext().scrollY - detailRequest.context.scrollY) < 1,
            "Returning from Details lost its action focus or viewport")
          details.Accessible.pressAction();wait(20)
          check(root.detailRequests.length === 2 && root.activations === before + 2,
            "Assistive Details press also triggered View day")
          calendar.focusCalendar();wait(30)
          var reached={}, focusTrail=[]
          for(var n=0;n<40;n++){
            keyClick(Qt.Key_Tab);wait(8)
            var focused=window.activeFocusItem
            focusTrail.push(focused ? String(focused)+":"+(focused.text || focused.gameId || focused.teamId || focused.objectName || "") : "none")
            for(var row of rows())if(row.activeFocus)reached[row.gameId]=true
            if(Object.keys(reached).length===gameRows.length)break
          }
          check(Object.keys(reached).length===gameRows.length,"Native Tab could not reach every canonical game: "+JSON.stringify(focusTrail))
          var resultTab=items(calendar,function(item){return item.visible&&"text"in item&&item.text==="Recent results"&&"clicked"in item},[])[0]
          check(resultTab,"Recent results tab missing")
          mouseClick(resultTab,resultTab.width/2,resultTab.height/2);wait(60)
          check(calendar.viewId==="results"&&calendar.agendaEntries.length===3,"Recent results lost finals")
          check(calendar.agendaEntries[0].dateKey==="2026-11-24"&&rows()[0].sectionLabel==="Today","Results are not newest-first/date-grouped")
          check(findChild(rows()[0],"scheduleMatchup").cardStateLabel.indexOf("FT-Pens")!==-1,"Penalty final lost its supplied status")
          var resultCard=findChild(rows()[0],"scheduleMatchup")
          check(resultCard.outcome && resultCard.outcome.kind==="loss","Selected home-team result lost its loss badge")
          check(rows()[0].Accessible.name.indexOf("Loss for Boston Bruins")!==-1,"Schedule accessible name lost result perspective")
          var tiedResults=JSON.parse(JSON.stringify(root.fixture.results));tiedResults[2].game.homeScore=3
          calendar.scheduleState=root.state(tiedResults,"nhl:6",calendar.selectedDateKey);wait(25)
          check(findChild(rows()[0],"scheduleMatchup").outcome===null,"Penalty result inferred a winner from tied scores")
          calendar.scheduleState=root.state(root.fixture.results,"nhl:6",calendar.selectedDateKey);wait(25)
          checkColumns();capture("agenda-results")
          rows()[0].forceActiveFocus();before=root.activations;keyClick(Qt.Key_Return)
          check(root.activations===before+1&&root.selected==="2026-11-24","Results View day lost exact date")
          calendar.scheduleState = Object.assign({}, calendar.scheduleState, {stale: true}); wait(30)
          var resultDetails = findChild(rows()[0], "agendaDetails")
          resultDetails.forceActiveFocus(); wait(20)
          mouseClick(resultDetails, resultDetails.width / 2, resultDetails.height / 2); wait(20)
          check(root.detailRequests.length === 3 && root.activations === before + 1
            && root.detailRequests[2].entry.game.id === rows()[0].gameId && root.detailRequests[2].stale,
            "Pointer Details lost the retained result or also triggered View day")
          calendar.scheduleState=Object.assign({},calendar.scheduleState,{entries:[]});wait(30)
          check(calendar.agendaEntries.length===0,"Empty results retained obsolete games")
          check(items(calendar,function(item){return item.visible&&"text"in item&&item.text==="No completed games are listed in this range."},[]).length===1,"Empty results lost truthful recovery copy")
          calendar.viewId="upcoming";calendar.selectedDateKey="2026-11-24"
          calendar.teamId="";calendar.scheduleState=root.state(root.fixture.global,"");calendar.focusCalendar();wait(60)
          var monthTitle=findChild(calendar,"calendarMonthTitle")
          check(monthTitle&&!monthTitle.truncated,"Responsive month title clipped its month/year")
          checkColumns();check(rows().length===root.fixture.global.length,"Global agenda lost games")
          check(rows().some(function(row){return row.timeText==="Time TBD"}),"TBD became a fabricated time")
          check(rows().some(function(row){var card=findChild(row,"scheduleMatchup");return card.live&&card.resultLabel!==""}),"Fresh live score/status missing")
          var globalRows=rows(), globalCount=globalRows.length
          for(var row of globalRows){
            var card=findChild(row,"scheduleMatchup")
            if(row.game.league==="nhl") check(card.leadAway===(row.game.awayTeam.id==="nhl:6")
              && (card.awayIsFavorite||card.homeIsFavorite),"Global card lost favorite-team perspective")
            check(row.Accessible.name.indexOf(row.leagueLabel)!==-1,"Global action lost its league")
          }
          var finals=globalRows.filter(function(row){return row.game.status==="final"})
          check(finals.length===3,"Global result fixture lost finals")
          check(finals.filter(function(row){return findChild(row,"scheduleMatchup").outcome!==null}).length===2,"Global cards inferred a tied penalty outcome")
          check(finals.some(function(row){var outcome=findChild(row,"scheduleMatchup").outcome;return outcome&&outcome.kind==="win"})
            &&finals.some(function(row){var outcome=findChild(row,"scheduleMatchup").outcome;return outcome&&outcome.kind==="loss"}),"Global favorite results lost W/L perspective")
          var beforeGlobal=root.activations, lastGlobal=globalRows[globalRows.length-1]
          lastGlobal.forceActiveFocus();wait(30)
          var globalContext=calendar.captureContext()
          keyClick(Qt.Key_Return);check(root.activations===beforeGlobal+1,"Global keyboard action did not fire once")
          calendar.visible=false;wait(15);calendar.visible=true;calendar.restoreContext(globalContext);wait(60)
          check(calendar.captureContext().gameId===globalContext.gameId,"Global restoration lost canonical card focus")
          check(Math.abs(calendar.captureContext().scrollY-globalContext.scrollY)<1,"Global restoration lost its viewport")
          lastGlobal=rows()[rows().length-1]
          mouseClick(lastGlobal,lastGlobal.width/2,lastGlobal.height*.75);wait(20)
          check(root.activations===beforeGlobal+2,"Global pointer action did not fire once")
          calendar.focusCalendar();wait(30)
          var reachedGlobal={}
          for(var n=0;n<60;n++){
            keyClick(Qt.Key_Tab);wait(8)
            for(var row of rows())if(row.activeFocus)reachedGlobal[row.gameId]=true
            if(Object.keys(reachedGlobal).length===globalCount)break
          }
          check(Object.keys(reachedGlobal).length===globalCount,"Native Tab could not reach every global card")
          calendar.favoriteTeamIds=[];wait(30)
          check(globalRows.filter(function(row){return row.game.league==="nhl"}).every(function(row){return !findChild(row,"scheduleMatchup").leadAway}),"Removing favorites did not restore home-first perspective")
          calendar.favoriteTeamIds=["nhl:6"];wait(30)
          calendar.focusCalendar();wait(20)
          capture("agenda-global")
          calendar.scheduleState=Object.assign({},calendar.scheduleState,{stale:true});wait(30)
          check(rows().every(function(row){return row.timeText!=="Live"&&row.timeText!=="Intermission"}),"Retained schedule claimed current live state")
          check(calendar.notice.stale&&calendar.notice.visible,"Retained rows lost parent freshness notice")
          console.log("AGENDA_PRESENTATION_PASS "+root.uiCase.name);Qt.quit()
        }catch(error){console.error("AGENDA_PRESENTATION_FAIL "+String(error)+" "+error.stack);Qt.quit()}
      }
    }
    Timer{interval:200;running:true;onTriggered:checks.run()}
  }
}
