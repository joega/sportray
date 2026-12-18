// Last five completed games from the existing bounded team schedule cache.
var RESULT_COUNT = 5;
var MAX_CACHE_WINDOWS = 8;
var MAX_WINDOW_DAYS = 35;
var MAX_GAMES_PER_WINDOW = 256;

function validWindow(window, calendar) {
  if (!window || !Array.isArray(window.entries) || window.entries.length > MAX_GAMES_PER_WINDOW) return false;
  var days = calendar.calendarDistance(window.endDate, window.startDate);
  return days !== null && days >= 0 && days < MAX_WINDOW_DAYS;
}

function windowsFor(game, team, records, now, kickoff, calendar) {
  if (!team || team.league !== game.league || typeof team.id !== "string"
      || !/^(nhl|nba):\d{1,32}$/.test(team.id) || !team.id.startsWith(game.league + ":")) return [];
  var windows = [];
  records.forEach(function(record) {
    var state = record && record.state;
    if (!state || state.scope !== "team" || state.teamId !== team.id || !state.hasData
        || state.loading || state.failed || !Number.isFinite(record.updatedAtMs)
        || !Number.isFinite(record.ttlMs) || record.updatedAtMs >= kickoff
        || Math.max(0, now - record.updatedAtMs) >= record.ttlMs) return;
    // NBA evidence comes from the fresh, published regular-season phase,
    // independently of the broader agenda's retained or unpublished phases.
    var qualified = [];
    if (game.league === "nhl") {
      if (state.coverageComplete === true && !state.partial && !state.stale)
        qualified.push({startDate: state.coverageStart, endDate: state.coverageEnd, entries: state.entries});
    } else if (Array.isArray(state.regularSeasonForm)) {
      qualified = state.regularSeasonForm.slice(0, 2).filter(function(window) {
        return window && Array.isArray(window.scheduledIds) && window.scheduledIds.length <= MAX_GAMES_PER_WINDOW
          && window.scheduledIds.indexOf(game.id) !== -1;
      });
    }
    qualified.forEach(function(window) {
      if (validWindow(window, calendar)) windows.push({window: window, updatedAtMs: record.updatedAtMs});
    });
  });
  return windows.sort(function(left, right) { return right.updatedAtMs - left.updatedAtMs; });
}

function finalsOn(day, window, game, teamId, cutoff) {
  var finals = [];
  for (var i = 0; i < window.entries.length; i++) {
    var entry = window.entries[i];
    if (!entry || entry.dateKey !== day) continue;
    var previous = entry.game;
    if (!previous || previous.isValid !== true || previous.league !== game.league || !previous.id
        || !previous.awayTeam || !previous.homeTeam || previous.awayTeam.id === previous.homeTeam.id
        || (previous.awayTeam.id !== teamId && previous.homeTeam.id !== teamId)) return null;
    if (previous.id === game.id || previous.status === "canceled" || previous.status === "postponed") continue;
    var start = entry.timeKnown === true ? Date.parse(previous.startTime) : NaN;
    if (!Number.isFinite(start)) return null;
    if (start >= cutoff && previous.status === "scheduled") continue;
    if (start >= cutoff || previous.status !== "final") return null;
    finals.push({game: previous, start: start});
  }
  return finals.sort(function(left, right) { return right.start - left.start; });
}

function teamForm(game, team, records, now, kickoff, calendar, outcomeForTeam) {
  var windows = windowsFor(game, team, records, now, kickoff, calendar);
  var day = calendar.localDateKey(now), seen = Object.create(null), results = [];
  var latestStart = Infinity;
  for (var offset = 0; offset < MAX_CACHE_WINDOWS * MAX_WINDOW_DAYS; offset++) {
    var source = windows.find(function(candidate) {
      return candidate.window.startDate <= day && day <= candidate.window.endDate;
    });
    if (!source) return null; // A gap could conceal a more recent result.
    var finals = finalsOn(day, source.window, game, team.id, Math.max(now, source.updatedAtMs));
    if (!finals) return null;
    for (var i = 0; i < finals.length; i++) {
      var entry = finals[i];
      if (seen[entry.game.id] || entry.start >= latestStart) return null;
      var outcome = outcomeForTeam(entry.game, team.id);
      if (!outcome) return null;
      seen[entry.game.id] = true;
      latestStart = entry.start;
      results.push(outcome);
      if (results.length === RESULT_COUNT) return results;
    }
    day = calendar.addDays(day, -1);
  }
  return null;
}

function project(game, cache, now, calendar, outcomeForTeam) {
  if (!game || game.isValid !== true || game.status !== "scheduled"
      || (game.league !== "nhl" && game.league !== "nba") || !cache || !Number.isFinite(now)) return null;
  var kickoff = Date.parse(game.startTime);
  if (!(kickoff > now)) return null;
  var records = Object.values(cache).slice(0, MAX_CACHE_WINDOWS);
  var away = teamForm(game, game.awayTeam, records, now, kickoff, calendar, outcomeForTeam);
  var home = teamForm(game, game.homeTeam, records, now, kickoff, calendar, outcomeForTeam);
  return away || home ? {away: away, home: home} : null;
}

if (typeof module !== "undefined" && module.exports) module.exports = {project: project};
