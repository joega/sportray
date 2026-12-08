const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const outcome = require('../model/GameOutcomePresentation.js');
let count=0;
function test(name, body) { body(); count++; console.log('ok - '+name); }
function game(away=3, home=2) {
  return {id:'nhl:1',isValid:true,status:'final',awayTeam:{id:'nhl:6'},homeTeam:{id:'nhl:10'},awayScore:away,homeScore:home};
}
test('final result follows the displayed canonical team on either side',()=>{
  assert.deepEqual(outcome.forTeam(game(),'nhl:6'),{kind:'win',shortLabel:'W',label:'Win'});
  assert.deepEqual(outcome.forTeam(game(),'nhl:10'),{kind:'loss',shortLabel:'L',label:'Loss'});
  assert.equal(outcome.forTeam(game(0,1),'nhl:10').kind,'win');
});
test('unknown, missing, or ambiguous team identities remain neutral',()=>{
  for(const id of [null,undefined,'',42,'nhl:99']) assert.equal(outcome.forTeam(game(),id),null);
  for(const change of [{awayTeam:null},{homeTeam:null},{awayTeam:{}},{homeTeam:{id:'nhl:6'}}])
    assert.equal(outcome.forTeam({...game(),...change},'nhl:6'),null);
});
test('live and administrative states cannot produce a final outcome',()=>{
  for(const status of ['scheduled','live','intermission','postponed','canceled','unknown','malformed','FINAL'])
    assert.equal(outcome.forTeam({...game(),status},'nhl:6'),null);
  assert.equal(outcome.forTeam({...game(),isValid:false},'nhl:6'),null);
  assert.equal(outcome.forTeam(null,'nhl:6'),null);
});
test('missing and invalid scores never invent a win or loss',()=>{
  for(const value of [null,undefined,'3',NaN,Infinity,-1,2.5]) {
    assert.equal(outcome.forTeam({...game(),awayScore:value},'nhl:6'),null);
    assert.equal(outcome.forTeam({...game(),homeScore:value},'nhl:6'),null);
  }
});
test('tied finals never infer a draw, penalty winner, or aggregate advancement',()=>{
  for(const league of ['nhl','nfl','mlb','nba','eng.1','usa.1'])
    for(const statusDetail of ['Final','FT','FT-Pens','Final / SO','Final / OT'])
      assert.equal(outcome.forTeam({...game(2,2),league,statusDetail},'nhl:6'),null);
});
test('score corrections and perspective changes update without mutating the game',()=>{
  const value=Object.freeze(game()), before=JSON.stringify(value);
  assert.equal(outcome.forTeam(value,'nhl:6').kind,'win');
  assert.equal(outcome.forTeam({...value,homeScore:4},'nhl:6').kind,'loss');
  assert.equal(outcome.forTeam(value,'nhl:10').kind,'loss');
  assert.equal(JSON.stringify(value),before);
});
test('QML require-free evaluation matches the fixture projection',()=>{
  const scope={};vm.createContext(scope);
  vm.runInContext(fs.readFileSync(require.resolve('../model/GameOutcomePresentation.js'),'utf8'),scope);
  assert.equal(JSON.stringify(scope.forTeam(game(),'nhl:6')),JSON.stringify(outcome.forTeam(game(),'nhl:6')));
  assert.equal(scope.forTeam(game(0,0),'nhl:6'),null);
});
console.log('Game outcome presentation: '+count+' checks passed');
