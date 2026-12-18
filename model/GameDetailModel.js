// Provider-neutral game-detail boundary. Providers first normalize their
// payloads into GameModel's game shape; this model exposes only the small
// detail shape that a future drill-down can consume.

var TeamModel = null;
if (typeof require === "function") TeamModel = require("./TeamModel.js");

var MAX_DETAILS = 256;
var MAX_OUTCOME_SCORE = 9999;
var MAX_LINE_PERIODS = 12;
var MAX_LINE_PERIOD_NUMBER = 99;
var MAX_STAT_ROWS = 8;
var MAX_STAT_KEY_LENGTH = 32;
var MAX_STAT_LABEL_LENGTH = 24;
var MAX_SITUATION_COUNT = 9;
var MAX_SITUATION_TEXT_LENGTH = 160;
var MAX_ODDS_DETAILS_LENGTH = 48;
var MAX_ODDS_PROVIDER_LENGTH = 32;
var MAX_ODDS_TOTAL = 999;
var MAX_ODDS_DETAILS_LENGTH = 48;
var MAX_ODDS_PROVIDER_LENGTH = 32;
var MAX_ODDS_VALUE = 999;
var MAX_DETAIL_LINKS = 2;
var MAX_LINK_URL_LENGTH = 2048;
var LINK_LABELS = {highlights: "Highlights", preview: "Preview"};
var VALID_STATES = {
  scheduled: true,
  live: true,
  intermission: true,
  final: true,
  postponed: true,
  canceled: true,
  unknown: true
};

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function cleanString(value) {
  if (typeof value !== "string") return null;
  var result = value.trim();
  return result || null;
}

function nonNegativeInteger(value) {
  if (typeof value === "string" && /^\d+$/.test(value.trim())) value = Number(value);
  if (typeof value !== "number" || !isFinite(value) || value < 0 || Math.floor(value) !== value)
    return null;
  return value;
}

function normalizeTimestamp(value) {
  if (typeof value !== "string") return null;
  var date = new Date(value);
  return isNaN(date.getTime()) ? null : date.toISOString();
}

function normalizeTeam(team) {
  if (!isRecord(team)) return null;
  if (TeamModel) return TeamModel.normalizeTeam(team);

  var id = cleanString(team.id);
  var league = cleanString(team.league);
  var providerTeamId = cleanString(team.providerTeamId);
  if (!id || !league || !providerTeamId) return null;
  return {
    id: id,
    league: league,
    providerTeamId: providerTeamId,
    name: cleanString(team.name),
    shortName: cleanString(team.shortName),
    abbreviation: cleanString(team.abbreviation),
    primaryColor: cleanString(team.primaryColor),
    logoUrl: cleanString(team.logoUrl),
    link: cleanString(team.link)
  };
}

function normalizeSource(source, game) {
  var input = isRecord(source) ? source : {};
  var url = cleanString(input.url) || (game ? cleanString(game.link) : null);
  if (url && !/^https:\/\//i.test(url)) url = null;
  return {
    provider: cleanString(input.provider),
    label: cleanString(input.label),
    url: url
  };
}

function normalizeOutcome(game) {
  if (!isRecord(game) || game.status !== "final") return null;

  var awayScore = nonNegativeInteger(game.awayScore);
  var homeScore = nonNegativeInteger(game.homeScore);
  if (awayScore === null || homeScore === null
      || awayScore > MAX_OUTCOME_SCORE || homeScore > MAX_OUTCOME_SCORE) return null;

  return {
    winner: awayScore === homeScore ? "draw" : awayScore > homeScore ? "away" : "home",
    margin: Math.abs(awayScore - homeScore)
  };
}

function normalizeLineSide(value) {
  if (!Array.isArray(value)) return null;
  if (value.length < 1 || value.length > MAX_LINE_PERIODS) return null;

  var entries = [];
  for (var i = 0; i < value.length; i++) {
    var entry = value[i];
    if (!isRecord(entry)) return null;
    var period = nonNegativeInteger(entry.period);
    if (period === null || period < 1 || period > MAX_LINE_PERIOD_NUMBER) return null;
    var score = nonNegativeInteger(entry.value);
    if (score === null || score > MAX_OUTCOME_SCORE) return null;
    for (var j = 0; j < entries.length; j++) {
      if (entries[j].period === period) return null;
    }
    entries.push({period: period, value: score});
  }

  entries.sort(function(left, right) { return left.period - right.period; });
  return entries;
}

function normalizeLines(game) {
  if (!isRecord(game) || !isRecord(game.lines)) return null;
  var away = normalizeLineSide(game.lines.away);
  var home = normalizeLineSide(game.lines.home);
  if (!away || !home || away.length !== home.length) return null;
  return {away: away, home: home};
}

function normalizeStats(game) {
  if (!isRecord(game) || !isRecord(game.stats)) return null;
  var away = normalizeStatSide(game.stats.away);
  var home = normalizeStatSide(game.stats.home);
  if (!away || !home || away.length !== home.length) return null;
  for (var i = 0; i < away.length; i++) {
    if (away[i].key !== home[i].key) return null;
  }
  return {away: away, home: home};
}

function normalizeStatSide(value) {
  if (!Array.isArray(value)) return null;
  if (value.length < 1 || value.length > MAX_STAT_ROWS) return null;

  var entries = [];
  for (var i = 0; i < value.length; i++) {
    var entry = value[i];
    if (!isRecord(entry)) return null;
    var key = cleanString(entry.key);
    if (!key || key.length > MAX_STAT_KEY_LENGTH || !/^[a-z0-9-]+$/.test(key)) return null;
    var label = cleanString(entry.label);
    if (!label || label.length > MAX_STAT_LABEL_LENGTH) return null;
    var statValue = nonNegativeInteger(entry.value);
    if (statValue === null || statValue > MAX_OUTCOME_SCORE) return null;
    for (var j = 0; j < entries.length; j++) {
      if (entries[j].key === key) return null;
    }
    entries.push({key: key, label: label, value: statValue});
  }
  return entries;
}

// Situation projection: a bounded at-bat snapshot (count, outs, bases,
// optional last-play text) for sports whose provider supplies it live.
function normalizeSituation(game) {
  if (!isRecord(game) || !isRecord(game.situation)) return null;

  var balls = nonNegativeInteger(game.situation.balls);
  var strikes = nonNegativeInteger(game.situation.strikes);
  var outs = nonNegativeInteger(game.situation.outs);
  if (balls === null || strikes === null || outs === null
      || balls > MAX_SITUATION_COUNT || strikes > MAX_SITUATION_COUNT
      || outs > MAX_SITUATION_COUNT) return null;
  var onFirst = game.situation.onFirst;
  var onSecond = game.situation.onSecond;
  var onThird = game.situation.onThird;
  if (typeof onFirst !== "boolean" || typeof onSecond !== "boolean"
      || typeof onThird !== "boolean") return null;
  var lastPlay = cleanString(game.situation.lastPlay);
  if (lastPlay && lastPlay.length > MAX_SITUATION_TEXT_LENGTH) return null;

  return {
    balls: balls,
    strikes: strikes,
    outs: outs,
    onFirst: onFirst,
    onSecond: onSecond,
    onThird: onThird,
    lastPlay: lastPlay
  };
}

// Odds projection: a bounded, attributed pre-game line (spread/total text,
// optional over/under, bookmaker label) for sports whose provider supplies
// it on the already fetched scoreboard snapshot.
function normalizeOdds(game) {
  if (!isRecord(game) || !isRecord(game.odds)) return null;

  var details = cleanString(game.odds.details);
  if (!details || details.length > MAX_ODDS_DETAILS_LENGTH) return null;
  var provider = cleanString(game.odds.provider);
  if (!provider || provider.length > MAX_ODDS_PROVIDER_LENGTH) return null;
  var overUnder = null;
  if (game.odds.overUnder !== null && game.odds.overUnder !== undefined) {
    if (typeof game.odds.overUnder !== "number" || !isFinite(game.odds.overUnder)
        || Math.abs(game.odds.overUnder) > MAX_ODDS_TOTAL) return null;
    overUnder = game.odds.overUnder;
  }

  return {details: details, overUnder: overUnder, provider: provider};
}

function normalizeDetailLinks(game) {
  var input = isRecord(game) && Array.isArray(game.links) ? game.links : [];
  var seenKeys = {};
  var entries = [];
  for (var i = 0; i < input.length && entries.length < MAX_DETAIL_LINKS; i++) {
    var entry = input[i];
    if (!isRecord(entry)) continue;
    var label = LINK_LABELS[entry.key];
    if (!label || seenKeys[entry.key]) continue;
    var url = cleanString(entry.url);
    if (!url || url.length > MAX_LINK_URL_LENGTH) continue;
    if (!/^https:\/\//i.test(url) || /\s/.test(url)) continue;
    seenKeys[entry.key] = true;
    entries.push({key: entry.key, label: label, url: url});
  }
  return entries;
}

function nbaTeamRecord(rows, team) {
  if (!team || team.league !== "nba") return null;
  var row = rows.find(function(entry) { return entry && entry.team && entry.team.id === team.id; });
  if (!row || row.league !== "nba" || !Number.isInteger(row.wins) || !Number.isInteger(row.losses)
      || row.wins < 0 || row.losses < 0 || row.wins > 999 || row.losses > 999) return null;
  return row.wins + "-" + row.losses;
}

function pregameSeasonRecords(game, standings) {
  if (!game || game.isValid !== true || game.status !== "scheduled") return null;
  if (game.league === "nhl") return game.seasonRecords || null;
  if (game.league !== "nba" || !standings || standings.leagueId !== "nba" || standings.hasData !== true
      || standings.stale || standings.errorCode || !standings.season || !Array.isArray(standings.rows)) return null;

  var kickoff = Date.parse(game.startTime);
  var updated = Date.parse(standings.lastSuccessAt);
  var start = Date.parse(standings.season.start);
  var end = Date.parse(standings.season.end);
  if (!(start <= updated && updated <= kickoff && kickoff <= end)) return null;

  var away = nbaTeamRecord(standings.rows, game.awayTeam);
  var home = nbaTeamRecord(standings.rows, game.homeTeam);
  return away && home ? {away: away, home: home, updatedAt: standings.lastSuccessAt} : null;
}

function emptyDetail(errorCode) {
  return {
    id: null,
    league: null,
    providerGameId: null,
    participants: [
      {side: "away", team: null, score: null},
      {side: "home", team: null, score: null}
    ],
    status: {
      state: "unknown",
      detail: null,
      period: null,
      periodLabel: null,
      clock: null
    },
    timing: {
      startTime: null,
      endTime: null,
      lastUpdated: null
    },
    venue: null,
    outcome: null,
    lines: null,
    stats: null,
    situation: null,
    odds: null,
    links: [],
    source: {
      provider: null,
      label: null,
      url: null
    },
    isValid: false,
    errors: errorCode ? [{code: errorCode}] : []
  };
}

function normalizeDetail(game, source) {
  if (!isRecord(game)) return emptyDetail("invalid-game");

  var league = cleanString(game.league);
  var providerGameId = cleanString(game.providerGameId);
  if (!league || !providerGameId || game.isValid !== true) return emptyDetail("invalid-game");

  var state = cleanString(game.status);
  state = state && VALID_STATES[state] ? state : "unknown";
  var detail = {
    id: league.toLowerCase() + ":" + providerGameId,
    league: league.toLowerCase(),
    providerGameId: providerGameId,
    participants: [
      {
        side: "away",
        team: normalizeTeam(game.awayTeam),
        score: nonNegativeInteger(game.awayScore)
      },
      {
        side: "home",
        team: normalizeTeam(game.homeTeam),
        score: nonNegativeInteger(game.homeScore)
      }
    ],
    status: {
      state: state,
      detail: cleanString(game.statusDetail),
      period: nonNegativeInteger(game.period),
      periodLabel: cleanString(game.periodLabel),
      clock: cleanString(game.clock)
    },
    timing: {
      startTime: normalizeTimestamp(game.startTime),
      endTime: normalizeTimestamp(game.endTime),
      lastUpdated: normalizeTimestamp(game.lastUpdated)
    },
    venue: cleanString(game.venue),
    outcome: normalizeOutcome(game),
    lines: normalizeLines(game),
    stats: normalizeStats(game),
    situation: normalizeSituation(game),
    odds: normalizeOdds(game),
    links: normalizeDetailLinks(game),
    source: normalizeSource(source, game),
    isValid: true,
    errors: []
  };
  return detail;
}

function compareDetails(left, right) {
  var leftTime = left && left.timing ? left.timing.startTime : null;
  var rightTime = right && right.timing ? right.timing.startTime : null;
  if (leftTime === null && rightTime !== null) return 1;
  if (leftTime !== null && rightTime === null) return -1;
  if (leftTime !== rightTime) return leftTime < rightTime ? -1 : 1;

  var leftId = left && typeof left.id === "string" ? left.id : "";
  var rightId = right && typeof right.id === "string" ? right.id : "";
  if (leftId === rightId) return 0;
  return leftId < rightId ? -1 : 1;
}

function normalizeDetails(games, source) {
  var result = {details: [], errors: []};
  if (!Array.isArray(games)) {
    result.errors.push({index: null, code: "invalid-games"});
    return result;
  }
  if (games.length > MAX_DETAILS) {
    result.errors.push({index: null, code: "too-many-games"});
    return result;
  }

  games.forEach(function(game, index) {
    var detail = normalizeDetail(game, source);
    if (!detail.isValid) {
      result.errors.push({index: index, code: "invalid-game"});
      return;
    }
    result.details.push(detail);
  });
  result.details.sort(compareDetails);
  return result;
}

function createDefaultDetail() {
  return emptyDetail();
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    MAX_DETAILS: MAX_DETAILS,
    MAX_OUTCOME_SCORE: MAX_OUTCOME_SCORE,
    MAX_LINE_PERIODS: MAX_LINE_PERIODS,
    MAX_LINE_PERIOD_NUMBER: MAX_LINE_PERIOD_NUMBER,
    MAX_STAT_ROWS: MAX_STAT_ROWS,
    MAX_STAT_KEY_LENGTH: MAX_STAT_KEY_LENGTH,
    MAX_STAT_LABEL_LENGTH: MAX_STAT_LABEL_LENGTH,
    MAX_SITUATION_COUNT: MAX_SITUATION_COUNT,
    MAX_SITUATION_TEXT_LENGTH: MAX_SITUATION_TEXT_LENGTH,
    MAX_ODDS_DETAILS_LENGTH: MAX_ODDS_DETAILS_LENGTH,
    MAX_ODDS_PROVIDER_LENGTH: MAX_ODDS_PROVIDER_LENGTH,
    MAX_ODDS_TOTAL: MAX_ODDS_TOTAL,
    MAX_DETAIL_LINKS: MAX_DETAIL_LINKS,
    MAX_LINK_URL_LENGTH: MAX_LINK_URL_LENGTH,
    normalizeDetailLinks: normalizeDetailLinks,
    pregameSeasonRecords: pregameSeasonRecords,
    compareDetails: compareDetails,
    createDefaultDetail: createDefaultDetail,
    normalizeOutcome: normalizeOutcome,
    normalizeLineSide: normalizeLineSide,
    normalizeLines: normalizeLines,
    normalizeStatSide: normalizeStatSide,
    normalizeStats: normalizeStats,
    normalizeSituation: normalizeSituation,
    normalizeOdds: normalizeOdds,
    normalizeDetail: normalizeDetail,
    normalizeDetails: normalizeDetails
  };
}
