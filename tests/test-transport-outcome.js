const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const t = require('../model/TransportOutcome.js');
let checks = 0;
function check(name, fn) { fn(); checks++; process.stdout.write('ok - transport: ' + name + '\n'); }
const espn = 'https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard';
const nhl = 'https://api-web.nhle.com/v1/score/2026-12-08';
const mlb = 'https://statsapi.mlb.com/api/v1/schedule';
function envelope(code, status, retryAfterMs) { return JSON.stringify({sportrayTransport:1,code,status,retryAfterMs}); }

check('success payload is never interpreted as a failure envelope', () => {
  assert.deepEqual(t.decode(0, envelope('rate-limited',429,60000)), {code:'',status:0,retryAfterMs:0});
});
check('failure categories remain exact and safe', () => {
  for (const code of ['timeout','offline','tls','unavailable','invalid-data','rejected']) {
    assert.deepEqual(t.decode(4,envelope(code,0,999999)), {code,status:0,retryAfterMs:0});
    assert.equal(typeof t.message(code), 'string');
    assert.ok(t.message(code).length < 100);
  }
  assert.equal(t.message('<img src=x>'), t.message('unavailable'));
});
check('invalid, oversized and incompatible metadata fails closed', () => {
  const fallback={code:'unavailable',status:0,retryAfterMs:0};
  for (const body of ['', '{}', 'x'.repeat(1025), '[]', 'null',
      JSON.stringify({sportrayTransport:2,code:'timeout',status:0}),
      envelope('injected',0,0),envelope('rate-limited',503,60000),envelope('server',429,60000),
      envelope('timeout',900,0),envelope('timeout','0',0)]) assert.deepEqual(t.decode(4,body),fallback);
  assert.deepEqual(t.decode(28,envelope('timeout',0,0)),fallback);
  assert.deepEqual(t.decode(undefined,''),fallback);
});
check('only rate-limit and service-unavailable metadata admits retry floors', () => {
  assert.equal(t.decode(4,envelope('rate-limited',429,0)).retryAfterMs,60000);
  assert.equal(t.decode(4,envelope('rate-limited',429,120000)).retryAfterMs,120000);
  assert.equal(t.decode(4,envelope('rate-limited',429,1e12)).retryAfterMs,86400000);
  assert.equal(t.decode(4,envelope('server',503,7200000)).retryAfterMs,7200000);
  assert.equal(t.decode(4,envelope('server',503,120000)).retryAfterMs,120000);
  assert.equal(t.decode(4,envelope('server',500,120000)).retryAfterMs,0);
  assert.equal(t.decode(4,envelope('server',503,'120000')).retryAfterMs,0);
  assert.equal(t.decode(4,envelope('server',503,-1)).retryAfterMs,0);
});
check('shared origin floor crosses dates and consumers without touching other origins', () => {
  const state=t.createState(),now=1000;
  t.record(state,espn,t.decode(4,envelope('rate-limited',429,120000)),now);
  assert.equal(t.remaining(state,'https://site.api.espn.com/another/date',now+1),119999);
  assert.equal(t.remaining(state,nhl,now),0);
  assert.equal(t.remaining(state,mlb,now),0);
  assert.equal(t.remaining(state,espn,now+120000),0);
});
check('retry floor survives successes, manual state changes and shorter retry hints', () => {
  const state=t.createState(),now=1000;
  t.record(state,espn,{code:'rate-limited',status:429,retryAfterMs:120000},now);
  t.record(state,espn,t.decode(0,'{}'),now+1);
  t.record(state,espn,{code:'rate-limited',status:429,retryAfterMs:60000},now+2);
  assert.equal(t.remaining(state,espn,now+2),119998);
  assert.equal(t.remaining(state,espn,now+3),119997);
});
check('expiry compacts the ledger and state is bounded to three exact HTTPS origins', () => {
  const state=t.createState(),now=1000;
  state.cooldowns={'evil.invalid':now+500000, arbitrary:now+20};
  for (const url of [espn,nhl,mlb]) t.record(state,url,{code:'server',status:503,retryAfterMs:60000},now);
  assert.equal(Object.keys(state.cooldowns).length,3);
  assert.equal(t.remaining(state,'HTTPS://SITE.API.ESPN.COM:443/x',now),60000);
  for (const bad of ['http://site.api.espn.com/x','https://site.api.espn.com.evil/x',
      'https://user@site.api.espn.com/x','https://site.api.espn.com:444/x',
      'https://site.api.espn.com:0443/x','https://site.api.espn.com\\@evil.invalid/x',
      'https://site.api.espn.com/x\nInjected','https://evil.invalid/x']) {
    assert.equal(t.remaining(state,bad,now),0);
    const before=JSON.stringify(state);t.record(state,bad,{code:'rate-limited',status:429,retryAfterMs:1e12},now);
    assert.equal(JSON.stringify(state),before);
  }
  t.record(state,espn,{code:'offline',status:0,retryAfterMs:0},now+60001);
  assert.deepEqual(state.cooldowns,{});
});
check('malformed clocks and arbitrary stored values cannot create endless retry floors', () => {
  for (const now of [NaN,Infinity,-1,'1000',null]) {
    const state=t.createState();t.record(state,espn,{code:'rate-limited',status:429,retryAfterMs:60000},now);
    assert.deepEqual(state,t.createState());assert.equal(t.remaining(state,espn,now),0);
  }
  assert.equal(t.remaining({cooldowns:{'site.api.espn.com':1e15}},espn,1000),0);
  assert.equal(t.remaining(null,espn,1000),0);
});
check('QML require-free policy executes with identical outcomes', () => {
  const scope={};vm.createContext(scope);vm.runInContext(fs.readFileSync(path.join(__dirname,'../model/TransportOutcome.js'),'utf8'),scope);
  const input=envelope('rate-limited',429,90000);
  assert.equal(JSON.stringify(scope.decode(4,input)),JSON.stringify(t.decode(4,input)));
  const state=scope.createState();scope.record(state,espn,scope.decode(4,input),1000);
  assert.equal(scope.remaining(state,espn,2000),89000);
});
process.stdout.write('Transport outcomes: '+checks+' checks passed\n');
