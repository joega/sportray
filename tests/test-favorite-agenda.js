#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const Agenda = require("../model/FavoriteAgenda.js");
const Disk = require("../model/FavoriteAgendaDiskPolicy.js");
const Dates = require("../model/DateModel.js");
const Games = require("../model/GameModel.js");
const Presentation = require("../model/AgendaPresentation.js");
const Provider = require("../providers/UpcomingScheduleProvider.js");
const Nhl = require("../providers/NhlProvider.js");
const Mlb = require("../providers/MlbStatsProvider.js");
const NhlTeams = require("../providers/NhlTeamCatalog.js");
const EspnTeams = require("../providers/EspnTeamCatalog.js");

process.env.TZ = "America/New_York";

const leagues = ["nhl", "mlb", "nba", "nfl", "college-football", "mens-college-basketball", "eng.1", "usa.1"];
const catalog = NhlTeams.listTeams().concat(EspnTeams.listTeamsForLeagues(leagues));
const now = Date.parse("2026-11-24T17:00:00Z");
const startDate = "2026-11-01";
const endDate = "2026-12-05";
const vgk = "nhl:54";
const bos = "nhl:6";
const nyy = "mlb:10";
const input = {favoriteTeamIds: [vgk, bos, nyy], enabledLeagues: leagues, catalog,
  startDate, endDate, viewId: "results", todayDateKey: "2026-11-24", nowMs: now, remaining: 8};
const key = (teamId, start = startDate, end = endDate) => teamId + ":" + start + ":" + end;
const noCooldown = () => false;
const plan = (id, start, end) => Provider.buildPlan(id, start, end, catalog, Mlb.TEAM_IDS_BY_STATS_ID);
const record = (teamId, entries, options = {}) => ({
  updatedAtMs: now, ttlMs: 900000, ...options,
  state: {teamId, coverageStart: startDate, coverageEnd: endDate,
    entries, coverageComplete: true, ...options.state}
});

let count = 0;
function test(name, run) {
  run();
  count++;
  console.log("ok " + count + " - " + name);
}

const nhlBody = fs.readFileSync(path.join(__dirname, "../fixtures/upcoming/nhl-vgk-2026-11.json"), "utf8");
const nhlSource = JSON.parse(nhlBody);
const nhlGame = nhlSource.games.find(game => String(game.id) === "2026020232");
const monthPlan = team => plan(team, startDate, endDate).requests.find(request => request.monthKey === "2026-11");
const parseNhl = (team, body) => Provider.parseResponse(monthPlan(team), body, {parseNhl: Nhl.parseScheduleResponse});
const fromVegas = parseNhl(vgk, nhlBody);
const fromBoston = parseNhl(bos, JSON.stringify({...nhlSource, games: [nhlGame]}));
const matchup = fromBoston.entries[0];

test("uses exact-window records and the latest attempt, preferring the foreground record on a tie", () => {
  const shared = record(vgk, []);
  const current = record(vgk, [], {state: {failed: true}});
  assert.equal(Agenda.recordFor(vgk, startDate, endDate, {[vgk]: current}, {[key(vgk)]: shared}), current);
  const other = record(vgk, [], {updatedAtMs: now + 5, state: {coverageEnd: "2026-11-10"}});
  assert.equal(Agenda.recordFor(vgk, startDate, endDate, {[vgk]: other}, {[key(vgk)]: shared}), shared);
  const newer = record(vgk, [], {updatedAtMs: now + 10});
  assert.equal(Agenda.recordFor(vgk, startDate, endDate, {[vgk]: current}, {[key(vgk)]: newer}), newer);
  assert.equal(Agenda.recordFor(vgk, startDate, endDate, {[vgk]: other}, {}), null);
  assert.equal(Agenda.recordFor(vgk, startDate, endDate, {[vgk]: record(vgk, Array(257))}, {}), null);
});

test("admission preserves saved order, skips a plan that does not wholly fit and stays within eight", () => {
  const start = "2026-06-20", end = "2026-07-24";
  const ids = ["nba:2", "nba:1", "mlb:10", "mlb:2"];
  const batch = Agenda.admit({...input, startDate: start, endDate: end, favoriteTeamIds: ids,
    remaining: 99}, plan, noCooldown);
  assert.deepEqual(batch.map(item => [item.teamId, item.requests.length]), [[ids[0], 6], [ids[2], 1], [ids[3], 1]]);
  const notEnough = Agenda.admit({...input, startDate: start, endDate: end, favoriteTeamIds: ids,
    remaining: 2, filterId: ids[0]}, plan, noCooldown);
  assert.deepEqual(notEnough, []);
  const qmlSequence = {0: vgk, 1: nyy, length: 2};
  assert.deepEqual(Agenda.admit({...input, favoriteTeamIds: qmlSequence, remaining: 1}, plan, noCooldown)
    .map(item => item.teamId), [nyy]);
  assert.deepEqual(Agenda.admit({...input, favoriteTeamIds: Array(33).fill(vgk)}, plan, noCooldown), []);
});

test("skips warm, cooling, disabled and unknown teams while admitting a stale exact range", () => {
  const sharedCache = {[key(vgk)]: record(vgk, []),
    [key(nyy)]: record(nyy, [], {updatedAtMs: now - 900001})};
  const favoriteTeamIds = [vgk, bos, vgk, "nhl:999999", "nba:2", nyy];
  const state = {...input, favoriteTeamIds, enabledLeagues: ["nhl", "mlb"], sharedCache};
  const attempted = [];
  const build = (team, start, end) => { attempted.push(team); return plan(team, start, end); };
  assert.deepEqual(Agenda.admit(state, build, url => url.includes("nhle.com")).map(item => item.teamId), [nyy]);
  assert.deepEqual(attempted, [bos, nyy]);
  assert.deepEqual(Agenda.admit({...state, filterId: vgk, startDate: "2026-02-31"}, plan, noCooldown), []);
  assert.deepEqual(Agenda.admit({...state, filterId: vgk, endDate: "2026-12-06"}, plan, noCooldown), []);
  assert.deepEqual(Agenda.admit({...state, filterId: "nba:2"}, plan, noCooldown), []);
});

test("projects one real matchup for two favorite teams without overstating either window", () => {
  assert(fromVegas.accepted && fromBoston.accepted && matchup);
  const windows = {[vgk]: record(vgk, fromVegas.entries), [bos]: record(bos, fromBoston.entries,
    {state: {coverageComplete: false}})};
  const full = Agenda.project({...input, windows}, Presentation.dayLabel);
  assert.equal(full.entries.filter(entry => entry.game.id === matchup.game.id).length, 1);
  assert.deepEqual(full.coverage.map(item => item.status), ["complete", "partial", "unloaded"]);
  assert.equal(full.summary, "1 of 3 schedules complete");
  for (const id of [vgk, bos]) {
    const filtered = Agenda.project({...input, windows: {[vgk]: windows[vgk]}, filterId: id}, Presentation.dayLabel);
    assert.equal(filtered.entries.filter(entry => entry.game.id === matchup.game.id).length, 1);
    assert.equal(filtered.coverage.find(item => item.id === bos).status, "unloaded");
  }
});

test("shows a newly published schedule before the panel clock ticks again", () => {
  const updatedAtMs = now + 30_000;
  const ttlMs = 900_000;
  const publish = state => ({[bos]: record(bos, [matchup], {updatedAtMs, ttlMs, state})});
  const project = (windows, nowMs = now) => Agenda.project({...input, windows, nowMs});
  const complete = project(publish({}));
  assert.equal(complete.coverage.find(team => team.id === bos).status, "complete");
  assert.equal(complete.entries[0].stale, false);

  const partial = project(publish({coverageComplete: false}));
  assert.equal(partial.coverage.find(team => team.id === bos).status, "partial");
  assert.equal(partial.entries[0].stale, false);
  assert.equal(project(publish({stale: true})).entries[0].stale, true);
  assert.equal(project(publish({failed: true})).entries[0].stale, true);
  assert.equal(project(publish({}), updatedAtMs + ttlMs).entries[0].stale, true);
});

test("keeps the final over duplicate scheduled copies and preserves retained coverage truth", () => {
  const scheduled = {...matchup, game: {...matchup.game, status: "scheduled"}};
  const windows = {[vgk]: record(vgk, [matchup], {updatedAtMs: now - 31_000,
    ttlMs: 30_000, state: {failed: true, stale: true, coverageComplete: false}}),
  [bos]: record(bos, [scheduled])};
  const output = Agenda.project({...input, windows, favoriteTeamIds: [vgk, bos, nyy, "nhl:999999"],
    enabledLeagues: ["nhl"]});
  assert.deepEqual(output.coverage.map(item => item.status), ["failed", "complete", "disabled", "unavailable"]);
  assert.equal(output.entries[0].game.id, matchup.game.id);
  assert.equal(output.entries[0].stale, true);
  assert.deepEqual(Agenda.project({...input, windows, viewId: "upcoming"}).entries, []);
});

test("orders named times before TBD and groups day labels, with results bounded by today", () => {
  const entry = (id, dateKey, hour, status = "scheduled", timeKnown = true) => ({dateKey, timeKnown,
    game: {...matchup.game, id: "nhl:" + id, status, startTime: dateKey + "T" + hour + ":00:00.000Z"}});
  const rows = [entry("2", "2026-11-25", "21"), entry("6", "2026-11-24", "22", "final"),
    entry("8", "2026-11-26", "22", "final"), entry("3", "2026-11-25", "00", "scheduled", false),
    entry("4", "2026-11-24", "21", "live"), entry("1", "2026-11-25", "20"),
    entry("5", "2026-11-20", "22", "final"), entry("7", "2026-11-24", "20", "final")];
  const windows = {[vgk]: record(vgk, rows, {updatedAtMs: now - 900000})};
  const projection = viewId => Agenda.project({...input, viewId, windows}, Presentation.dayLabel);
  assert.deepEqual(projection("upcoming").entries.map(row => [row.game.id, row.sectionLabel]),
    [["nhl:4", "Today"], ["nhl:1", "Tomorrow"], ["nhl:2", ""], ["nhl:3", ""]]);
  assert.deepEqual(projection("results").entries.map(row => row.game.id), ["nhl:6", "nhl:7", "nhl:5"]);
  assert(projection("results").entries.every(row => row.stale));
  assert.equal(projection("upcoming").coverage[0].status, "stale");
});

test("remains callable without CommonJS from QML", () => {
  const source = fs.readFileSync(path.join(__dirname, "../model/FavoriteAgenda.js"), "utf8");
  const context = vm.createContext({input});
  vm.runInContext(source + "\nvar result = project(input);", context);
  assert.equal(context.result.coverage.length, 3);
  assert.equal(context.result.summary, "0 of 3 schedules complete");
});

test("round-trips a favorite window and keeps archive age separate from freshness and admission", () => {
  const original = record(vgk, fromVegas.entries, {state: {scope: "team", hasData: true}});
  const saved = Disk.windowFor(original, now, Dates, Games);
  assert(saved);
  const restored = Disk.parse(Disk.serialize({[key(vgk)]: saved}), now, Dates, Games);
  assert.deepEqual(restored[key(vgk)], saved);
  const options = {...input, favoriteTeamIds: [vgk], savedCache: restored};
  const project = (time, extra) => Agenda.project({...options, nowMs: time, ...extra});
  assert.equal(project(now).coverage[0].status, "complete");
  assert.equal(project(now).entries[0].stale, false);
  assert.deepEqual(Agenda.admit(options, plan, noCooldown), []);
  assert.equal(project(now + Disk.FRESH_MS).coverage[0].status, "stale");
  assert(project(now + Disk.FRESH_MS).entries.every(entry => entry.stale));
  assert.equal(Agenda.admit({...options, nowMs: now + Disk.FRESH_MS}, plan, noCooldown).length, 1);
  assert.equal(project(now + Disk.RETAIN_MS).coverage[0].status, "unloaded");
  assert.equal(project(now + Disk.RETAIN_MS).entries.length, 0);
  const tomorrow = {...options, startDate: "2026-11-02", endDate: "2026-12-06"};
  const overlap = Agenda.project(tomorrow);
  assert.equal(overlap.coverage[0].status, "stale");
  assert(overlap.entries.length > 0 && overlap.entries.every(entry => entry.stale));
  assert.equal(Agenda.admit(tomorrow, plan, noCooldown).length, 1);
  assert.equal(Agenda.project({...tomorrow, nowMs: now + Disk.RETAIN_MS}).entries.length, 0);
});

test("archive discards malformed, foreign, old and future windows and bounds retained entries", () => {
  const original = record(vgk, [matchup], {state: {scope: "team", hasData: true}});
  const window = Disk.windowFor(original, now, Dates, Games);
  assert(window);
  const fromDisk = windows => Disk.parse(JSON.stringify({version: Disk.VERSION, windows}), now, Dates, Games);
  const changed = state => ({...original, state: {...original.state, ...state}});
  const empty = Disk.windowFor(changed({entries: []}), now, Dates, Games);
  assert(empty);
  assert.equal(fromDisk([empty])[key(vgk)].state.coverageComplete, true);
  assert.deepEqual(fromDisk([empty])[key(vgk)].state.entries, []);
  for (const invalid of [
    {...original, updatedAtMs: now + 1},
    {...original, updatedAtMs: now - Disk.RETAIN_MS},
    changed({scope: "global"}), changed({failed: true}), changed({stale: true}), changed({loading: true}),
    changed({entries: [matchup, matchup]}), changed({entries: [{...matchup, dateKey: "2026-11-01"}]}),
    changed({entries: [{...matchup, game: {...matchup.game, id: "nhl:1"}}]}),
    changed({teamId: "nhl:52"}), changed({coverageEnd: "2026-12-06"}),
    changed({entries: [], coverageComplete: false}), changed({entries: Array(257).fill(matchup)})
  ]) {
    assert.equal(Object.keys(fromDisk([invalid])).length, 0);
  }
  assert.equal(Object.keys(fromDisk(Array(9).fill(window))).length, 0);
  assert.equal(Object.keys(Disk.parse('{"version":2,"windows":[]}', now, Dates, Games)).length, 0);
  assert.equal(Object.keys(Disk.parse("{", now, Dates, Games)).length, 0);
  const retained = {};
  for (let i = 0; i < 12; i++) {
    const date = Dates.addDays("2026-10-01", i);
    const input = {...original, updatedAtMs: now - i, state: {...original.state,
      entries: [], coverageStart: date, coverageEnd: date}};
    const candidate = Disk.windowFor(input, now, Dates, Games);
    retained[Disk.keyFor(candidate.state)] = candidate;
  }
  assert.equal(Object.keys(Disk.merge({}, retained, now)).length, Disk.MAX_WINDOWS);
  assert(Disk.serialize(Disk.merge({}, retained, now)).length <= Disk.MAX_TEXT_CHARS);
});

console.log("Favorite agenda: " + count + " checks passed.");
