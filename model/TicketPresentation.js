var MAX_GAMES = 24;
var MAX_SEGMENT_LENGTH = 96;
var FINAL_WINDOW_MS = 12 * 60 * 60 * 1000;
var SCHEDULE_GRACE_MS = 15 * 60 * 1000;

function record(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function text(value, fallback) {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function cap(value, limit) {
  var result = text(value, "");
  var max = Math.max(1, Math.min(MAX_SEGMENT_LENGTH,
    Number(limit) || MAX_SEGMENT_LENGTH));
  return result.length <= max ? result
    : result.slice(0, max - 3).replace(/\s+$/, "") + "...";
}

function timestamp(value) {
  var parsed = typeof value === "number" ? value : Date.parse(value);
  return isFinite(parsed) ? parsed : null;
}

function teamLabel(team) {
  return cap(team && (team.abbreviation || team.shortName || team.name), 18) || "TBD";
}

function teamId(team) {
  return text(team && team.id, "").toLowerCase();
}

function teamName(team) {
  return cap(team && (team.name || team.shortName || team.abbreviation), 64) || "Team TBD";
}

function providerName(url) {
  var value = text(url, "").toLowerCase();
  if (value.indexOf("nhl.com") !== -1) return "NHL.com";
  if (value.indexOf("mlb.com") !== -1) return "MLB.com";
  if (value.indexOf("espn.com") !== -1) return "ESPN";
  return "";
}

function isFavorite(game, favoriteTeamIds) {
  var values = Array.isArray(favoriteTeamIds) ? favoriteTeamIds : [];
  return values.indexOf(teamId(game && game.awayTeam)) !== -1
    || values.indexOf(teamId(game && game.homeTeam)) !== -1;
}

function statusRank(game, nowMs) {
  var status = text(game && game.status, "unknown").toLowerCase();
  if (status === "live" || status === "intermission") return 0;
  var start = timestamp(game && game.startTime);
  if (status === "scheduled")
    return start !== null && start >= nowMs - SCHEDULE_GRACE_MS ? 1 : -1;
  if (status !== "final") return -1;
  var completed = timestamp(game && game.endTime);
  if (completed === null) completed = start;
  return completed !== null && completed >= nowMs - FINAL_WINDOW_MS ? 2 : -1;
}

function gameTime(game) {
  return timestamp(game && (game.endTime || game.startTime)) || 0;
}

function compare(left, right) {
  if (left.rank !== right.rank) return left.rank - right.rank;
  if (left.leagueOrder !== right.leagueOrder)
    return left.leagueOrder < right.leagueOrder ? -1 : 1;
  if (left.favorite !== right.favorite) return left.favorite ? -1 : 1;
  if (left.rank === 2 && left.time !== right.time) return right.time - left.time;
  if (left.time !== right.time) return left.time - right.time;
  if (left.game.status === "hidden") {
    var leftId = text(left.game.id, "");
    var rightId = text(right.game.id, "");
    if (leftId !== rightId) return leftId < rightId ? -1 : 1;
  }
  return left.index - right.index;
}

function liveStatus(game, sport) {
  var fields = [game && game.periodLabel, game && game.statusDetail];
  if (text(sport, "").toLowerCase() !== "baseball") fields.push(game && game.clock);
  var details = [];
  fields.forEach(function(value) {
    var label = cap(value, 24);
    if (label && details.indexOf(label) === -1) details.push(label);
  });
  return details.length > 0 ? details.join(" ") : "LIVE";
}

function livePrimaryStatus(game, sport) {
  var fields = [game && game.periodLabel];
  if (text(sport, "").toLowerCase() !== "baseball") fields.push(game && game.clock);
  var details = fields.map(function(value) { return cap(value, 16); }).filter(function(value) { return value !== ""; });
  return details.length ? details.join(" ") : cap(game && game.statusDetail, 24) || "LIVE";
}

function safeGameUrl(value) {
  if (typeof value !== "string") return "";
  var url = value.trim();
  if (!url || !/^https:\/\//i.test(url)) return "";
  var match = /^https:\/\/([^/?#]+)(?:[/?#]|$)/i.exec(url);
  if (!match) return "";
  var host = match[1].toLowerCase();
  return host === "espn.com" || host === "www.espn.com"
    || host === "nhl.com" || host === "www.nhl.com"
    || host === "mlb.com" || host === "www.mlb.com" ? url : "";
}

function sportEmoji(sport) {
  switch (text(sport, "").toLowerCase()) {
  case "baseball": return "⚾";
  case "basketball": return "🏀";
  case "football": return "🏈";
  case "hockey": return "🏒";
  case "soccer": return "⚽";
  default: return "🏆";
  }
}

function leagueContext(game, describeLeague) {
  var leagueId = text(game && game.league, "sport").toLowerCase();
  var description = typeof describeLeague === "function"
    ? describeLeague(leagueId) : null;
  return {
    id: leagueId,
    label: cap(description && description.label, 24).toUpperCase()
      || leagueId.toUpperCase(),
    emoji: sportEmoji(description && description.sport),
    sport: text(description && description.sport, "").toLowerCase()
  };
}

function spoilerTeam(team) {
  return {id: teamId(team), abbreviation: teamLabel(team), name: teamName(team),
    logoUrl: text(team && team.logoUrl, "")};
}

function spoilerGame(game) {
  return {id: game.id || game.providerGameId, league: game.league, startTime: game.startTime,
    status: "hidden", awayTeam: spoilerTeam(game.awayTeam), homeTeam: spoilerTeam(game.homeTeam)};
}

function segment(entry, formatStartTime, sport) {
  var game = entry.game;
  var away = teamLabel(game.awayTeam);
  var home = teamLabel(game.homeTeam);
  var status = text(game.status, "unknown").toLowerCase();
  var masked = status === "hidden";
  var matchupOnly = status === "scheduled" || masked;
  var matchup;
  var detail;
  if (matchupOnly) {
    matchup = away + " @ " + home;
    var startLabel = masked ? "Results hidden" : "UPCOMING";
    detail = typeof formatStartTime === "function"
      ? text(formatStartTime(game.startTime), startLabel) : startLabel;
  } else {
    var awayScore = typeof game.awayScore === "number" ? String(game.awayScore) : "-";
    var homeScore = typeof game.homeScore === "number" ? String(game.homeScore) : "-";
    matchup = away + " " + awayScore + "-" + homeScore + " " + home;
    detail = status === "final" ? "FINAL" : liveStatus(game, sport);
  }
  return {
    gameId: cap(game.id || game.providerGameId, 80),
    status: status,
    isLive: status === "live" || status === "intermission",
    favorite: entry.favorite === true,
    fullMatchup: teamName(game.awayTeam) + " at " + teamName(game.homeTeam),
    away: away,
    home: home,
    awayLogoUrl: text(game.awayTeam && game.awayTeam.logoUrl, ""),
    homeLogoUrl: text(game.homeTeam && game.homeTeam.logoUrl, ""),
    awayScore: matchupOnly ? "" : awayScore,
    homeScore: matchupOnly ? "" : homeScore,
    divider: matchupOnly ? "@" : "-",
    detail: detail,
    displayDetail: matchupOnly ? detail : status === "final" ? "Final" : livePrimaryStatus(game, sport),
    sourceUrl: safeGameUrl(game.link),
    text: cap(matchup + "   " + detail)
  };
}

function selectEntries(games, favoriteTeamIds, nowMs, spoilerMode) {
  var entries = [];
  var leagueOrders = {};
  var nextLeagueOrder = 0;
  for (var i = 0; i < games.length; i++) {
    var original = games[i];
    if (!record(original)) continue;
    var start = spoilerMode ? timestamp(original.startTime) : null;
    // The result cannot change either a game's slot or its retention window.
    var rank = spoilerMode ? 0 : statusRank(original, nowMs);
    if (rank < 0 || (start !== null && start < nowMs - FINAL_WINDOW_MS)) continue;
    var game = spoilerMode ? spoilerGame(original) : original;
    var leagueId = text(game.league, "sport").toLowerCase();
    if (leagueOrders[leagueId] === undefined)
      leagueOrders[leagueId] = nextLeagueOrder++;
    entries.push({game: game, rank: rank,
      favorite: isFavorite(game, favoriteTeamIds),
      leagueOrder: spoilerMode ? leagueId : leagueOrders[leagueId], time: gameTime(game), index: i});
  }
  entries.sort(compare);
  return entries.slice(0, MAX_GAMES);
}

function build(input) {
  var source = record(input) ? input : {};
  var nowMs = timestamp(source.nowMs);
  if (nowMs === null) nowMs = Date.now();
  var state = text(source.state, "empty").toLowerCase();
  if (state === "loading")
    return {state: state, entries: [], items: [], text: "UPDATING SCORES"};
  if (state === "offline")
    return {state: state, entries: [], items: [], text: "SCORES UNAVAILABLE"};

  var games = Array.isArray(source.games) ? source.games : [];
  var spoilerMode = source.spoilerMode === true;
  var entries = selectEntries(games, source.favoriteTeamIds, nowMs, spoilerMode);
  var segments = [];
  var items = [];
  var previousLeague = "";
  entries.forEach(function(entry) {
    var league = leagueContext(entry.game, source.leagueInfo);
    var groupStart = league.id !== previousLeague;
    var prefix = !groupStart ? "   " + league.emoji + "   "
      : (segments.length > 0 ? "     " : "")
        + league.emoji + "  " + league.label + "   ";
    var game = segment(entry, source.formatStartTime, league.sport);
    game.providerName = providerName(game.sourceUrl);
    game.tooltip = game.fullMatchup + " · " + league.label + " · " + game.detail
      + (spoilerMode ? (game.detail === "Results hidden" ? "" : " · Results hidden") + ". Open Sportray to reveal."
        : game.providerName ? ". Open " + game.providerName + " game page."
        : ". Open scores; external game page unavailable.");
    segments.push(prefix + game.text);
    game.groupStart = groupStart;
    game.leagueId = league.id;
    game.leagueEmoji = league.emoji;
    game.leagueLabel = league.label;
    game.separatorEmoji = league.emoji;
    items.push(game);
    previousLeague = league.id;
  });
  return {state: segments.length > 0 ? "ready" : "empty", entries: entries,
    items: items,
    text: segments.length > 0
      ? segments.join("") : spoilerMode ? "NO MATCHUPS" : "NO LIVE OR UPCOMING GAMES"};
}

if (typeof module !== "undefined" && module.exports) module.exports = {
  MAX_GAMES: MAX_GAMES,
  MAX_SEGMENT_LENGTH: MAX_SEGMENT_LENGTH,
  FINAL_WINDOW_MS: FINAL_WINDOW_MS,
  SCHEDULE_GRACE_MS: SCHEDULE_GRACE_MS,
  build: build,
  selectEntries: selectEntries,
  cap: cap,
  safeGameUrl: safeGameUrl,
  teamLabel: teamLabel
};
