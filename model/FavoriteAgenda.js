// Aggregate normalized team windows. Provider plans and response parsing stay
// with the existing schedule owner.
var MAX_FAVORITES = 32;
var MAX_LEAGUES = 8;
var MAX_CATALOG_TEAMS = 4096;
var MAX_REQUESTS = 8;
var MAX_WINDOW_ENTRIES = 256;
var MAX_SAVED_WINDOWS = 8;
var DAY_MS = 86400000;

function boundedLength(value, maximum) {
  if (!value || typeof value !== "object") return -1;
  var length = value.length;
  return typeof length === "number" && Number.isInteger(length)
    && length >= 0 && length <= maximum ? length : -1;
}

function dateTime(key) {
  if (typeof key !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return NaN;
  var instant = new Date(key + "T12:00:00Z");
  return !isNaN(instant.getTime()) && instant.toISOString().slice(0, 10) === key
    ? instant.getTime() : NaN;
}

function validWindow(input) {
  if (!input) return false;
  var distance = dateTime(input.endDate) - dateTime(input.startDate);
  return distance >= 0 && distance <= 34 * DAY_MS;
}

function teamId(value) {
  return typeof value === "string" && /^[a-z0-9.-]{1,24}:\d{1,32}$/.test(value);
}

function favorites(input) {
  var count = boundedLength(input.favoriteTeamIds, MAX_FAVORITES);
  var catalogSize = boundedLength(input.catalog, MAX_CATALOG_TEAMS);
  var leagueCount = boundedLength(input.enabledLeagues, MAX_LEAGUES);
  if (count <= 0 || catalogSize < 0 || leagueCount < 0) return [];

  var catalog = Object.create(null);
  for (var i = 0; i < catalogSize; i++) {
    var team = input.catalog[i];
    if (team && teamId(team.id) && team.id === team.league + ":" + String(team.providerTeamId))
      catalog[team.id] = team;
  }
  var enabled = Object.create(null);
  for (var j = 0; j < leagueCount; j++) enabled[input.enabledLeagues[j]] = true;

  var seen = Object.create(null), result = [];
  for (var k = 0; k < count; k++) {
    var id = input.favoriteTeamIds[k];
    if (!teamId(id) || seen[id]) continue;
    seen[id] = true;
    var known = catalog[id];
    var league = id.split(":")[0];
    result.push({id: id, league: league, enabled: enabled[league] === true,
      known: Boolean(known), label: known && (known.shortName || known.name) || "Team unavailable"});
  }
  return result;
}

function matchesWindow(record, id, start, end) {
  var state = record && record.state;
  return state && state.teamId === id && state.coverageStart === start && state.coverageEnd === end
    && state.loading !== true && Array.isArray(state.entries) && state.entries.length <= MAX_WINDOW_ENTRIES
    && Number.isFinite(record.updatedAtMs) && Number.isFinite(record.ttlMs) && record.ttlMs > 0;
}

function savedRecordFor(id, start, end, savedCache, now) {
  var record = savedCache && savedCache[id + ":" + start + ":" + end];
  return matchesWindow(record, id, start, end) && now >= record.updatedAtMs
    && now < record.expiresAtMs ? record : null;
}

function overlappingSavedRecord(id, start, end, savedCache, now) {
  var best = null, bestDays = 0;
  var values = Object.values(savedCache || {}).slice(0, MAX_SAVED_WINDOWS);
  values.forEach(function(record) {
    var state = record && record.state;
    if (!state || state.teamId !== id || !(now >= record.updatedAtMs && now < record.expiresAtMs)) return;
    var first = start > state.coverageStart ? start : state.coverageStart;
    var last = end < state.coverageEnd ? end : state.coverageEnd;
    var days = (dateTime(last) - dateTime(first)) / DAY_MS + 1;
    if (days > bestDays || (days > 0 && days === bestDays && record.updatedAtMs > best.updatedAtMs)) {
      best = record;
      bestDays = days;
    }
  });
  return best;
}

function recordFor(id, start, end, windows, sharedCache, savedCache, now) {
  if (!teamId(id)) return null;
  var retained = windows && windows[id];
  var shared = sharedCache && sharedCache[id + ":" + start + ":" + end];
  if (!matchesWindow(shared, id, start, end)) shared = null;
  if (!matchesWindow(retained, id, start, end)) retained = null;
  var live = retained && (!shared || retained.updatedAtMs >= shared.updatedAtMs) ? retained : shared;
  var saved = savedRecordFor(id, start, end, savedCache, now);
  return saved && (!live || saved.updatedAtMs > live.updatedAtMs) ? saved : live;
}

function fresh(record, now) {
  if (!record || !Number.isFinite(now)) return false;
  var age = now - record.updatedAtMs;
  return age >= 0 && age < record.ttlMs;
}

function admit(input, buildPlan, isCooling) {
  if (!validWindow(input) || typeof buildPlan !== "function" || typeof isCooling !== "function"
      || !Number.isInteger(input.remaining) || input.remaining < 1) return [];
  var remaining = Math.min(input.remaining, MAX_REQUESTS);
  var plans = [];
  favorites(input).some(function(team) {
    if (!team.enabled || !team.known || input.filterId && input.filterId !== team.id) return false;
    var record = recordFor(team.id, input.startDate, input.endDate, input.windows,
      input.sharedCache, input.savedCache, input.nowMs);
    if (fresh(record, input.nowMs)) return false;
    var plan = buildPlan(team.id, input.startDate, input.endDate);
    if (!plan || plan.kind !== "plan" || plan.teamId !== team.id || plan.leagueId !== team.league
        || plan.startDate !== input.startDate || plan.endDate !== input.endDate
        || !Array.isArray(plan.requests) || !plan.requests.length || plan.requests.length > remaining
        || plan.requests.some(function(request) {
          return !request || typeof request.url !== "string" || isCooling(request.url);
        })) return false;
    plans.push(plan);
    remaining -= plan.requests.length;
    return remaining === 0;
  });
  return plans;
}

function coverageStatus(team, record, now) {
  if (!team.enabled) return "disabled";
  if (!team.known) return "unavailable";
  if (!record) return "unloaded";
  if (record.state.failed === true) return "failed";
  // A schedule published between panel clock ticks starts at age zero.
  var displayTime = Number.isFinite(now) ? Math.max(now, record.updatedAtMs) : now;
  if (record.state.stale === true || !fresh(record, displayTime)) return "stale";
  return record.state.coverageComplete === true ? "complete" : "partial";
}

function containsTeam(game, id) {
  return Boolean(game.awayTeam && game.awayTeam.id === id || game.homeTeam && game.homeTeam.id === id);
}

function progress(status) {
  if (status === "final") return 2;
  return status === "live" || status === "intermission" ? 1 : 0;
}

function shouldReplace(existing, candidate) {
  if (!existing) return true;
  if (existing.progress !== candidate.progress) return candidate.progress > existing.progress;
  if (existing.stale !== candidate.stale) return !candidate.stale;
  return candidate.updatedAtMs > existing.updatedAtMs;
}

function compareGame(left, right, direction) {
  if (left.dateKey !== right.dateKey) return (left.dateKey < right.dateKey ? -1 : 1) * direction;
  if (left.timeKnown !== right.timeKnown) return left.timeKnown ? -1 : 1;
  if (left.timeKnown && left.time !== right.time) return (left.time < right.time ? -1 : 1) * direction;
  return left.game.id < right.game.id ? -1 : left.game.id > right.game.id ? 1 : 0;
}

function project(input, dayLabel) {
  if (!validWindow(input)) return {entries: [], coverage: [], summary: "Schedule range unavailable."};
  var games = Object.create(null), dates = Object.create(null);
  var coverage = favorites(input).map(function(team) {
    var record = recordFor(team.id, input.startDate, input.endDate, input.windows,
      input.sharedCache, input.savedCache, input.nowMs);
    var status = coverageStatus(team, record, input.nowMs);
    if (!record && status === "unloaded") {
      record = overlappingSavedRecord(team.id, input.startDate, input.endDate, input.savedCache, input.nowMs);
      if (record) status = "stale";
    }
    if (record && team.enabled && team.known) {
      var stale = status === "failed" || status === "stale";
      record.state.entries.forEach(function(entry) {
        var game = entry && entry.game;
        if (!game || game.isValid !== true || typeof game.id !== "string" || game.id.length < 1
            || game.id.length > 128 || game.league !== team.league || !containsTeam(game, team.id)
            || typeof entry.dateKey !== "string" || entry.dateKey.length !== 10
            || entry.dateKey < input.startDate || entry.dateKey > input.endDate) return;
        if (dates[entry.dateKey] === undefined) dates[entry.dateKey] = !isNaN(dateTime(entry.dateKey));
        if (!dates[entry.dateKey]) return;
        var time = entry.timeKnown === true && typeof game.startTime === "string"
          ? Date.parse(game.startTime) : NaN;
        var candidate = {game: game, dateKey: entry.dateKey, timeKnown: Number.isFinite(time), time: time,
          stale: stale, progress: progress(game.status), updatedAtMs: record.updatedAtMs};
        if (shouldReplace(games[game.id], candidate)) games[game.id] = candidate;
      });
    }
    return {id: team.id, label: team.label, status: status};
  });

  var results = input.viewId === "results";
  var today = !isNaN(dateTime(input.todayDateKey)) ? input.todayDateKey : "";
  var previous = "";
  var entries = Object.keys(games).map(function(id) { return games[id]; }).filter(function(entry) {
    if (input.filterId && !containsTeam(entry.game, input.filterId)) return false;
    if (results) return entry.game.status === "final" && (!today || entry.dateKey <= today);
    return ["scheduled", "live", "intermission", "postponed"].indexOf(entry.game.status) !== -1;
  }).sort(function(left, right) { return compareGame(left, right, results ? -1 : 1); }).map(function(entry) {
    var label = entry.dateKey === previous ? ""
      : typeof dayLabel === "function" ? dayLabel(entry.dateKey, today) : entry.dateKey;
    previous = entry.dateKey;
    return {game: entry.game, dateKey: entry.dateKey, timeKnown: entry.timeKnown,
      stale: entry.stale, sectionLabel: label};
  });
  var complete = coverage.filter(function(item) { return item.status === "complete"; }).length;
  var summary = coverage.length ? complete + " of " + coverage.length + " schedules complete" : "No favorite teams selected.";
  return {entries: entries, coverage: coverage, summary: summary};
}

if (typeof module !== "undefined" && module.exports) module.exports = {
  admit: admit, project: project, recordFor: recordFor, savedRecordFor: savedRecordFor
};
