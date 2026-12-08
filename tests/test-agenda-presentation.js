const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const agenda = require('../model/AgendaPresentation.js');
let checks = 0;
function test(name, body) { body(); console.log('ok '+(++checks)+' - '+name); }
function entry(id, dateKey, status='scheduled') { return {dateKey, game: {id,status,awayTeam:{id:'nhl:6',shortName:'Bruins'},homeTeam:{id:'nhl:10',name:'Toronto Maple Leafs'},awayScore:3,homeScore:2}}; }
test('global card projection annotates either favorite side without mutating normalized games', () => {
  const source=entry('1','2026-12-08').game;
  source.presentation={custom:'retained',awayIsFavorite:true};
  const before=JSON.stringify(source);
  for(const [ids,away,home] of [[['nhl:6'],true,false],[['nhl:10'],false,true],[['nhl:6','nhl:10'],true,true],[[],false,false]]) {
    const projected=agenda.cardGame(source,'NHL',ids);
    assert.notEqual(projected,source);
    assert.notEqual(projected.presentation,source.presentation);
    assert.equal(projected.presentation.awayIsFavorite,away);
    assert.equal(projected.presentation.homeIsFavorite,home);
    assert.equal(projected.presentation.isFavorite,away||home);
    assert.equal(projected.presentation.showLeagueContext,true);
    assert.equal(projected.presentation.leagueLabel,'NHL');
    assert.equal(projected.presentation.custom,'retained');
  }
  assert.equal(JSON.stringify(source),before);
});
test('card favorites admit bounded canonical preferences and QML sequences', () => {
  const source=entry('1','2026-12-08').game;
  assert.equal(agenda.cardGame(source,'NHL',{0:' NHL:6 ',1:'nhl:10',length:2}).presentation.isFavorite,true);
  for(const ids of [null,'nhl:6',{}, {0:'nhl:6',length:Infinity}, {0:'nhl:6',length:1.5},['nhl:06','nhl:6/x',{},null]])
    assert.equal(agenda.cardGame(source,'NHL',ids).presentation.isFavorite,false);
  assert.equal(agenda.cardGame(source,'NHL',Array(32).fill('nfl:2').concat(['nhl:6'])).presentation.isFavorite,false);
  assert.equal(agenda.cardGame({...source,awayTeam:{id:'nhl:6/x'}},'NHL',['nhl:6/x']).presentation.isFavorite,false);
});
test('team cards preserve their supplied annotation and invalid games remain invalid', () => {
  const source={...entry('1','2026-12-08').game,presentation:{awayIsFavorite:true,showLeagueContext:false}};
  const result=agenda.cardGame(source,'NHL');
  assert.equal(result.presentation.awayIsFavorite,true);
  assert.equal(result.presentation.showLeagueContext,false);
  assert.equal(result.presentation.leagueLabel,'NHL');
  for(const game of [null,undefined,42,[]]) assert.equal(agenda.cardGame(game,null,[]).isValid,undefined);
  assert.equal(agenda.cardGame(source,'x'.repeat(100),[]).presentation.leagueLabel.length,64);
});
test('QML require-free card projection matches Node with array-like favorites', () => {
  const context={};vm.createContext(context);vm.runInContext(fs.readFileSync(require.resolve('../model/AgendaPresentation.js'),'utf8'),context);
  const source=entry('1','2026-12-08').game, ids={0:'nhl:6',length:1};
  assert.deepEqual(JSON.parse(JSON.stringify(context.cardGame(source,'NHL',ids))),agenda.cardGame(source,'NHL',ids));
});
test('date columns validate actual calendar dates', () => {
  assert.deepEqual(agenda.dateParts('2026-11-27'),{key:'2026-11-27',year:2026,month:11,day:27,weekday:'Fri',monthLabel:'Nov',ordinal:20784,weekDay:5});
  for(const invalid of ['2026-02-30','2025-02-29','date','',null,'2026-11-27extra']) assert.equal(agenda.dateParts(invalid),null);
  assert.equal(agenda.dateParts('2028-02-29').day,29);
});
test('weeks start on Monday across weekends and month boundaries', () => {
  assert.equal(agenda.weekLabel('2026-11-29','2026-11-24'),'This week');
  assert.equal(agenda.weekLabel('2026-11-30','2026-11-24'),'Next week');
  assert.equal(agenda.weekLabel('2026-12-06','2026-11-24'),'Next week');
  assert.equal(agenda.weekLabel('2026-12-07','2026-11-24'),'Week of Dec 7');
});
test('relative week labels remain local-date and year aware', () => {
  assert.equal(agenda.weekLabel('2027-01-04','2026-11-24'),'Week of Jan 4, 2027');
  assert.equal(agenda.weekLabel('2026-12-28','2026-12-30'),'This week');
  assert.equal(agenda.weekLabel('2027-01-03','2026-12-30'),'This week');
  assert.equal(agenda.weekLabel('2027-01-04','2026-12-30'),'Next week');
  assert.equal(agenda.weekLabel('2026-03-08','2026-03-03'),'This week');
  assert.equal(agenda.weekLabel('2026-03-09','2026-03-03'),'Next week');
});
test('group headings appear once per contiguous week without changing entries', () => {
  const entries=['2026-11-27','2026-11-29','2026-11-30','2026-12-02','2026-12-07'].map((date,i)=>entry(String(i),date));
  const before=JSON.stringify(entries);
  assert.deepEqual(agenda.sectionLabels(entries,'2026-11-24'),['This week','','Next week','','Week of Dec 7']);
  assert.equal(JSON.stringify(entries),before);
  assert.deepEqual(agenda.sectionLabels(Array(257).fill(entries[0]),'2026-11-24'),[]);
  assert.deepEqual(agenda.sectionLabels(null,'2026-11-24'),[]);
});
test('opponent presentation distinguishes home, road and unknown teams', () => {
  const game=entry('1','2026-11-27');
  assert.deepEqual(agenda.opponent(game,'nhl:6'),{team:game.game.homeTeam,prefix:'at'});
  assert.deepEqual(agenda.opponent(game,'nhl:10'),{team:game.game.awayTeam,prefix:'vs'});
  assert.equal(agenda.opponent(game,'nhl:99'),null);
  assert.equal(agenda.teamLabel(game.game.homeTeam),'Toronto Maple Leafs');
  assert.equal(agenda.teamLabel(null),'Team unavailable');
});
test('scores appear only for played game states with both normalized scores', () => {
  for(const status of ['live','intermission','final']) assert.equal(agenda.score(entry('1','2026-11-27',status)),'3–2');
  for(const status of ['scheduled','postponed','canceled','unknown']) assert.equal(agenda.score(entry('1','2026-11-27',status)),'');
  const missing=entry('1','2026-11-27','final'); missing.game.homeScore=null;
  assert.equal(agenda.score(missing),'');
  missing.game.homeScore=NaN; assert.equal(agenda.score(missing),'');
});
test('QML require-free scope produces identical groups and opponent data', () => {
  const context={}; vm.createContext(context); vm.runInContext(fs.readFileSync(require.resolve('../model/AgendaPresentation.js'),'utf8'),context);
  const entries=[entry('1','2026-11-27'),entry('2','2026-11-30')];
  assert.deepEqual(JSON.parse(JSON.stringify(context.sectionLabels(entries,'2026-11-24'))),['This week','Next week']);
  assert.equal(context.opponent(entries[0],'nhl:6').prefix,'at');
});
test('team modes sort date groups and retain each canonical game once', () => {
  const items=[entry('future','2026-12-08'),entry('old','2026-12-05','final'),entry('recent','2026-12-06','final'),entry('live','2026-12-07','live')];
  items.forEach((e,i)=>{e.game.isValid=true;e.game.startTime=e.dateKey+'T20:00:00Z';});
  const before=JSON.stringify(items);
  assert.deepEqual(agenda.projectTeam(items,'nhl:6','upcoming','2026-12-07','2026-12-07').entries.map(e=>e.game.id),['live','future']);
  const results=agenda.projectTeam(items.concat(items[1]),'nhl:6','results','2026-11-03','2026-12-07');
  assert.deepEqual(results.entries.map(e=>e.game.id),['recent','old']);
  assert.deepEqual(results.labels,['Yesterday','Sat, Dec 5']);
  assert.equal(JSON.stringify(items),before);
  assert.deepEqual(agenda.projectTeam(Array(257).fill(items[0]),'nhl:6','upcoming','2026-12-07','2026-12-07').entries,[]);
});
test('team projections reject wrong identities, invalid dates, unknown and future results', () => {
  const final=entry('final','2026-12-07','final');final.game.isValid=true;
  const unknown={...final,dateKey:'2026-02-30'};
  const future={...final,dateKey:'2026-12-08',game:{...final.game,id:'future'}};
  const valid=agenda.projectTeam([final,unknown,future],'nhl:6','results','2026-11-03','2026-12-07');
  assert.deepEqual(valid.entries.map(e=>e.game.id),['final']);
  assert.deepEqual(agenda.projectTeam([final],'nhl:99','results','2026-11-03','2026-12-07').entries,[]);
  assert.equal(agenda.score(final,'nhl:10'),'2–3');
  final.game.statusDetail='FT-Pens';
  assert.equal(agenda.score(final,'nhl:6'),'3–2');
  assert.equal(agenda.dayLabel('2027-01-05','2026-12-07'),'Tue, Jan 5, 2027');
});
console.log('PASS '+checks+' agenda presentation checks');
