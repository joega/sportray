// Calendar-entry presentation only. No provider parsing, request or preference state.
var WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function dateParts(key) {
  if (typeof key !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
  var y = Number(key.slice(0, 4)), m = Number(key.slice(5, 7)), d = Number(key.slice(8, 10));
  var date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return {key: key, year: y, month: m, day: d, weekday: WEEKDAYS[date.getUTCDay()],
    monthLabel: MONTHS[m - 1], ordinal: Math.floor(date.getTime() / 86400000), weekDay: date.getUTCDay()};
}

function weekStart(key) {
  var parts = dateParts(key);
  return parts ? parts.ordinal - (parts.weekDay + 6) % 7 : null;
}

function weekLabel(key, todayKey) {
  var start = weekStart(key), today = weekStart(todayKey), parts = dateParts(key);
  if (start === null || !parts) return "Upcoming games";
  if (today !== null && start === today) return "This week";
  if (today !== null && start === today + 7) return "Next week";
  var first = new Date(start * 86400000), reference = dateParts(todayKey);
  return "Week of " + MONTHS[first.getUTCMonth()] + " " + first.getUTCDate()
    + (reference && first.getUTCFullYear() !== reference.year ? ", " + first.getUTCFullYear() : "");
}

function sectionLabels(entries, todayKey) {
  if (!Array.isArray(entries) || entries.length > 256) return [];
  var previous = null;
  return entries.map(function(entry) {
    var start = entry ? weekStart(entry.dateKey) : null;
    var label = start !== null && start !== previous ? weekLabel(entry.dateKey, todayKey) : "";
    previous = start;
    return label;
  });
}

function teamLabel(team) {
  return team ? team.shortName || team.name || team.abbreviation || "Team unavailable" : "Team unavailable";
}

function opponent(entry, teamId) {
  var game = entry && entry.game;
  if (!game) return null;
  if (game.awayTeam && game.awayTeam.id === teamId) return {team: game.homeTeam, prefix: "at"};
  if (game.homeTeam && game.homeTeam.id === teamId) return {team: game.awayTeam, prefix: "vs"};
  return null;
}

function score(entry, teamId) {
  var game = entry && entry.game;
  if (!game || ["live", "intermission", "final"].indexOf(game.status) < 0
      || typeof game.awayScore !== "number" || !isFinite(game.awayScore)
      || typeof game.homeScore !== "number" || !isFinite(game.homeScore)) return "";
  return teamId && game.homeTeam && game.homeTeam.id === teamId
    ? game.homeScore + "–" + game.awayScore : game.awayScore + "–" + game.homeScore;
}

function normalizeView(value) { return value === "results" ? "results" : "upcoming"; }

// Copy normalized presentation data for a shared card. Only global day cards
// receive favorites; selected-team schedules retain their explicit perspective.
function cardGame(game, leagueLabel, favoriteIds) {
  var source = game && typeof game === "object" && !Array.isArray(game) ? game : {};
  var previous = source.presentation && typeof source.presentation === "object"
    && !Array.isArray(source.presentation) ? source.presentation : {};
  var presentation = Object.assign({}, previous, {
    leagueLabel: typeof leagueLabel === "string" ? leagueLabel.slice(0, 64) : ""
  });
  if (favoriteIds !== undefined) {
    var pattern = /^[a-z0-9.-]{1,24}:[a-z0-9-]{1,32}$/;
    var awayId = source.awayTeam && typeof source.awayTeam.id === "string"
      && pattern.test(source.awayTeam.id) ? source.awayTeam.id : "";
    var homeId = source.homeTeam && typeof source.homeTeam.id === "string"
      && pattern.test(source.homeTeam.id) ? source.homeTeam.id : "";
    var away = false, home = false;
    // QML can expose a sequence instead of a JS Array. Preferences admit at
    // most 32 favorites; inspect no more than that existing settings bound.
    var ids = favoriteIds && typeof favoriteIds === "object" ? favoriteIds : {};
    var length = typeof ids.length === "number" && isFinite(ids.length)
      && ids.length >= 0 && Math.floor(ids.length) === ids.length ? Math.min(ids.length, 32) : 0;
    for (var i = 0; i < length; i++) {
      if (typeof ids[i] !== "string" || ids[i].length > 58) continue;
      var id = ids[i].trim().toLowerCase();
      if (!pattern.test(id)) continue;
      if (awayId && id === awayId) away = true;
      if (homeId && id === homeId) home = true;
    }
    presentation.awayIsFavorite = away;
    presentation.homeIsFavorite = home;
    presentation.isFavorite = away || home;
    presentation.showLeagueContext = true;
  }
  return Object.assign({}, source, {presentation: presentation});
}

function dayLabel(key, todayKey, formatDate) {
  var parts = dateParts(key), today = dateParts(todayKey);
  if (!parts) return "Date unavailable";
  if (today && parts.ordinal === today.ordinal) return "Today";
  if (today && parts.ordinal === today.ordinal - 1) return "Yesterday";
  if (today && parts.ordinal === today.ordinal + 1) return "Tomorrow";
  var includeYear = !!today && parts.year !== today.year;
  if (typeof formatDate === "function") return formatDate(key, true, includeYear);
  return parts.weekday + ", " + parts.monthLabel + " " + parts.day
    + (includeYear ? ", " + parts.year : "");
}

// Projection over one admitted, bounded team window. This does not fetch,
// infer results from scores, or claim complete provider coverage.
function projectTeam(entries, teamId, viewId, startKey, todayKey, formatDate) {
  if (!Array.isArray(entries) || entries.length > 256 || !teamId) return {entries: [], labels: []};
  var mode = normalizeView(viewId), first = dateParts(startKey), today = dateParts(todayKey);
  var seen = Object.create(null);
  var values = entries.filter(function(entry) {
    var game = entry && entry.game, date = entry && dateParts(entry.dateKey);
    if (!game || game.isValid !== true || !game.id || !date || seen[game.id]
        || !opponent(entry, teamId) || (first && (date.ordinal < first.ordinal || date.ordinal > first.ordinal + 34))) return false;
    if (mode === "results" ? game.status !== "final" || (today && date.ordinal > today.ordinal)
        : ["scheduled", "live", "intermission", "postponed"].indexOf(game.status) < 0) return false;
    seen[game.id] = true;
    return true;
  }).slice().sort(function(left, right) {
    if (left.dateKey !== right.dateKey)
      return (left.dateKey < right.dateKey ? -1 : 1) * (mode === "results" ? -1 : 1);
    var a = left.timeKnown === false ? NaN : Date.parse(left.game.startTime);
    var b = right.timeKnown === false ? NaN : Date.parse(right.game.startTime);
    if (isFinite(a) !== isFinite(b)) return isFinite(a) ? -1 : 1;
    if (isFinite(a) && a !== b) return (a < b ? -1 : 1) * (mode === "results" ? -1 : 1);
    return left.game.id < right.game.id ? -1 : left.game.id > right.game.id ? 1 : 0;
  });
  var previous = "";
  var labels = values.map(function(entry) {
    var result = entry.dateKey !== previous ? dayLabel(entry.dateKey, todayKey, formatDate) : "";
    previous = entry.dateKey;
    return result;
  });
  return {entries: values, labels: labels};
}

if (typeof module !== "undefined" && module.exports) module.exports = {
  dateParts: dateParts, weekStart: weekStart, weekLabel: weekLabel,
  sectionLabels: sectionLabels, teamLabel: teamLabel, opponent: opponent, score: score,
  normalizeView: normalizeView, dayLabel: dayLabel, projectTeam: projectTeam, cardGame: cardGame
};
