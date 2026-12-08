const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const Game = require('../model/GameModel.js');
const Format = require('../model/Formatters.js');
const Cache = require('../model/CalendarDiskCachePolicy.js');
const Espn = require('../providers/EspnProvider.js');
const Nhl = require('../providers/NhlProvider.js');
const Upcoming = require('../providers/UpcomingScheduleProvider.js');
const NhlTeams = require('../providers/NhlTeamCatalog.js');
const EspnTeams = require('../providers/EspnTeamCatalog.js');
const fixtures = require('../fixtures/broadcasts/provider-fields.json');
const clone = value => JSON.parse(JSON.stringify(value));
const nhl = require('../fixtures/globalcalendar/daily-nhl.json').games[0];
const espn = require('../fixtures/espn/raw/scheduled.json').events[0];
let count = 0;
function test(name, run) { run(); count++; console.log('ok - '+name); }
function parse(fields, provider = Espn) {
  const event = clone(espn);
  Object.assign(event.competitions[0], fields);
  return provider.parseGame(event, 'nfl').broadcasts;
}
function standalone(path) {
  const scope = {}; vm.createContext(scope);
  vm.runInContext(fs.readFileSync(require.resolve(path), 'utf8'), scope);
  return scope;
}
const qmlEspn = standalone('../providers/EspnProvider.js');
const qmlNhl = standalone('../providers/NhlProvider.js');
for (const fixture of fixtures) test('official broadcast shape: '+fixture.name, () => {
  const actual = fixture.name.startsWith('nhl')
    ? Nhl.parseGame({...clone(nhl), ...fixture.fields}).broadcasts : parse(fixture.fields);
  assert.deepEqual(actual, fixture.expected);
  const native = fixture.name.startsWith('nhl')
    ? qmlNhl.parseGame({...clone(nhl), ...fixture.fields}).broadcasts : parse(fixture.fields, qmlEspn);
  assert.deepEqual(JSON.parse(JSON.stringify(native)), fixture.expected);
});
test('legacy daily names are used only without typed metadata', () => {
  const broadcasts = [{names:[' ESPN ', 'espn', 'ABC', null]}];
  assert.deepEqual(parse({broadcasts}), ['ESPN','ABC']);
  for (const type of [{id:'5',shortName:'Radio'},{id:'99',shortName:'Unknown'}])
    assert.deepEqual(parse({broadcasts,geoBroadcasts:[{type,media:{shortName:'ERADM'}}]}), []);
  assert.deepEqual(parse({broadcasts:[{type:{shortName:'STREAMING'},media:{shortName:'Apple TV'}}]}), ['Apple TV']);
});
test('missing and malformed listings never infer a network or use URLs', () => {
  for (const value of [null,{},'ESPN',[null,5,{}, {names:[null,{},5]}]]) {
    assert.deepEqual(parse({broadcasts:value,geoBroadcasts:null}), []);
    assert.deepEqual(Nhl.parseGame({...clone(nhl),tvBroadcasts:value}).broadcasts, []);
  }
  assert.deepEqual(parse({broadcasts:[{type:{id:'1'},media:{$ref:'https://example.test',href:'https://example.test'}}]}), []);
});
test('provider output is bounded, deduplicated and identical without require', () => {
  const names=[' NESN\n  360 ', 'nesn 360', '__proto__', 'constructor', 'x'.repeat(49),...Array.from({length:40},(_,i)=>'TV '+i)];
  const expected=['NESN 360','__proto__','constructor','TV 0','TV 1','TV 2','TV 3','TV 4'];
  const tvBroadcasts=names.map(network=>({network}));
  assert.deepEqual(Nhl.parseGame({...clone(nhl),tvBroadcasts}).broadcasts,expected);
  assert.deepEqual(JSON.parse(JSON.stringify(qmlNhl.parseGame({...clone(nhl),tvBroadcasts}).broadcasts)),expected);
  const fields={broadcasts:names.map(name=>({names:[name]}))};
  assert.deepEqual(parse(fields),expected);
  assert.deepEqual(JSON.parse(JSON.stringify(parse(fields,qmlEspn))),expected);
  assert.deepEqual(parse({broadcasts:Array(32).fill(null).concat([{names:['Hidden']}])}),[]);
  assert.deepEqual(parse({broadcasts:[{names:Array(16).fill(null).concat(['Hidden'])}]}),[]);
});
test('normalized optional fields and formatting handle older and hostile games', () => {
  const input={league:'nhl',providerGameId:'1',broadcasts:[' NESN ','nesn',null,'x'.repeat(49),'TNT']};
  assert.deepEqual(Game.normalizeGame(input).broadcasts,['NESN','TNT']);
  assert.deepEqual(Game.createDefaultGame().broadcasts,[]);
  assert.deepEqual(Game.normalizeGame({league:'nhl',providerGameId:'old'}).broadcasts,[]);
  assert.equal(Format.formatBroadcasts(input),'NESN, TNT');
  assert.equal(Format.formatBroadcasts({broadcasts:{0:'NESN',1:'TNT',length:2}}),'NESN, TNT');
  for(const value of [null,{}, {broadcasts:'ESPN'}]) assert.equal(Format.formatBroadcasts(value),'');
  const qmlGame=standalone('../model/GameModel.js'), qmlFormat=standalone('../model/Formatters.js');
  assert.equal(JSON.stringify(qmlGame.normalizeGame(input).broadcasts),JSON.stringify(Game.normalizeGame(input).broadcasts));
  assert.equal(qmlFormat.formatBroadcasts(input),Format.formatBroadcasts(input));
  const markup={broadcasts:['<img src="https://example.test"> & TV']};
  assert.equal(Format.formatBroadcasts(markup),markup.broadcasts[0]); // PlainText is the rendering boundary.
});
test('calendar disk roundtrip retains labels, supports old entries and bounds untrusted arrays', () => {
  const value=Game.normalizeGame({league:'nhl',providerGameId:'1',broadcasts:['NESN','TNT']});
  const day=Cache.createDay('nhl','2026-12-08',[value],Date.parse('2026-12-08T12:00Z'));
  const loaded=Cache.parseDayText(JSON.stringify(day),'nhl','2026-12-08','2026-12-08');
  assert(loaded);
  assert.deepEqual(loaded.games[0].broadcasts,['NESN','TNT']);
  const legacy=clone(day); delete legacy.games[0].broadcasts;
  assert.equal(Format.formatBroadcasts(Cache.parseDayText(JSON.stringify(legacy),'nhl','2026-12-08','2026-12-08').games[0]),'');
  value.broadcasts=Array(20).fill('TNT');
  assert.equal(Cache.createDay('nhl','2026-12-08',[value],1).games[0].broadcasts.length,8);
});
test('team-schedule adapter preserves typed labels through score-object conversion', () => {
  const payload=clone(require('../fixtures/upcoming/nfl-buf-2026-regular.json'));
  const entry=payload.events.find(e=>e.date.startsWith('2026-12'));
  entry.competitions[0].broadcasts=fixtures.find(f=>f.name==='espn-nfl-team').fields.broadcasts;
  const plan=Upcoming.buildPlan('nfl:2','2026-12-01','2027-01-04',EspnTeams.listTeamsForLeagues(['nfl']),{});
  const request=plan.requests.find(r=>r.kind==='espn-season'&&r.seasonType===2);
  const result=Upcoming.parseResponse(request,JSON.stringify(payload),{parseEspn:Espn.parseScoreboardResponse});
  assert.equal(result.accepted,true);
  assert.deepEqual(result.entries.find(e=>e.game.providerGameId===entry.id).game.broadcasts,['CBS']);
  const nhlPayload=clone(require('../fixtures/upcoming/nhl-vgk-2026-11.json'));
  nhlPayload.games[0].tvBroadcasts=fixtures.find(f=>f.name==='nhl-club-month').fields.tvBroadcasts;
  const nhlRequest=Upcoming.buildPlan('nhl:54','2026-11-01','2026-12-05',NhlTeams.listTeams(),{}).requests.find(r=>r.monthKey==='2026-11');
  const parsed=Upcoming.parseResponse(nhlRequest,JSON.stringify(nhlPayload),{parseNhl:Nhl.parseScheduleResponse});
  assert.equal(parsed.accepted,true);
  assert.deepEqual(parsed.entries.find(e=>e.game.providerGameId===String(nhlPayload.games[0].id)).game.broadcasts,fixtures.find(f=>f.name==='nhl-club-month').expected);
});
console.log('Broadcasts: '+count+' checks passed');
