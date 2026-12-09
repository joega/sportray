#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const Espn = require("../providers/EspnProvider.js");
const EspnTeams = require("../providers/EspnTeamCatalog.js");
const Mlb = require("../providers/MlbStatsProvider.js");
const Upcoming = require("../providers/UpcomingScheduleProvider.js");
const {teams: sourceTeams} = require("../fixtures/espn/team-identities.json");

const leagues = Object.keys(sourceTeams).filter(league => league !== "mlb-stats");
const catalog = EspnTeams.listTeamsForLeagues(leagues);
const byId = new Map(catalog.map(team => [team.id, team]));
const proLeagues = new Set(["nfl", "mlb", "nba"]);
const nbaAliases = {UTAH: "UTA", WSH: "WAS", SA: "SAS", NO: "NOP"};
const mlbAliases = {AZ: "ARI", CWS: "CHW"};
const statsByAbbreviation = new Map(sourceTeams["mlb-stats"].map(([id, abbreviation, name]) => [
  mlbAliases[abbreviation] || abbreviation, {id, name}
]));

assert.deepEqual(Object.keys(EspnTeams.CURRENT_TEAMS).sort(), leagues.slice().sort());
assert.equal(byId.size, catalog.length, "each picker team needs a distinct ID");
assert.equal(Object.keys(Mlb.TEAM_IDS_BY_STATS_ID).length, statsByAbbreviation.size);
assert.equal(statsByAbbreviation.size, sourceTeams.mlb.length);

// Each source row includes the provider's ID and abbreviation, followed by
// either the provider's logo filename (pro leagues) or its full team name.
for (const league of leagues) {
  const rows = sourceTeams[league];
  assert.equal(EspnTeams.listTeams(league).length, rows.length, league);
  for (const [providerId, abbreviation, nameOrLogoFile] of rows) {
    const id = `${league}:${providerId}`;
    const team = byId.get(id);
    const pickerAbbreviation = league === "nba" ? nbaAliases[abbreviation] || abbreviation : abbreviation;
    assert.equal(team?.abbreviation, pickerAbbreviation, id);
    if (proLeagues.has(league)) {
      assert.equal(EspnTeams.catalogLogoUrl(id),
        `https://a.espncdn.com/i/teamlogos/${league}/500/${nameOrLogoFile}`, id);
    } else {
      assert.equal(team.name, nameOrLogoFile, id);
    }

    const plan = Upcoming.buildPlan(id, "2026-12-09", "2026-12-10", catalog, Mlb.TEAM_IDS_BY_STATS_ID);
    assert.equal(plan.kind, "plan", id);
    assert(plan.requests.length > 0 && plan.requests.length <= Upcoming.MAX_REQUESTS, id);
    assert.equal(plan.maxConcurrency, 1, id);
    if (league === "mlb") {
      const stats = statsByAbbreviation.get(abbreviation);
      assert.equal(team.name, stats.name, id);
      assert.equal(Mlb.TEAM_IDS_BY_STATS_ID[stats.id], String(providerId), id);
      assert.equal(plan.requests[0].statsTeamId, String(stats.id), id);
      assert.equal(new URL(plan.requests[0].url).searchParams.get("teamId"), String(stats.id), id);
    } else {
      assert(plan.requests.every(request => {
        const path = new URL(request.url).pathname;
        return path.match(/\/teams\/(\d+)(?:\/|$)/)?.[1] === String(providerId);
      }), id);
    }
  }
}
console.log("ok - each reviewed picker ID, logo, and schedule target matches its provider");

// Exercise both providers with the Detroit/Tampa matchup from the MLB Stats
// fixture. Both teams previously disagreed with the static ESPN picker.
const statsPayload = require("../fixtures/mlb-stats/scheduled.json");
const espnPayload = structuredClone(require("../fixtures/espn/raw/mlb-scheduled.json"));
const {home, away} = statsPayload.dates[0].games[0].teams;
const espnEvent = espnPayload.events[0];
for (const [side, {team}] of Object.entries({home, away})) {
  const [providerId] = sourceTeams.mlb.find(([, abbreviation]) => abbreviation === team.abbreviation);
  const competitor = espnEvent.competitions[0].competitors.find(item => item.homeAway === side);
  competitor.id = String(providerId);
  competitor.team = {id: String(providerId), abbreviation: team.abbreviation, displayName: team.name};
}
const [espnGame] = Espn.parseScoreboardResponse(espnPayload, "mlb").games;
const [statsGame] = Mlb.parseScoreResponse(statsPayload).games;
assert.equal(espnGame.homeTeam.id, statsGame.homeTeam.id);
assert.equal(espnGame.awayTeam.id, statsGame.awayTeam.id);
assert.equal(byId.get(espnGame.homeTeam.id).name, home.team.name);
assert.equal(byId.get(espnGame.awayTeam.id).name, away.team.name);
console.log("ok - ESPN and MLB StatsAPI normalize the same matchup to the same favorite IDs");

console.log(`ESPN team identity: ${catalog.length} ESPN teams and ${statsByAbbreviation.size} MLB StatsAPI teams`);
