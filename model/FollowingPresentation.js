// A view over the existing Following union. This owns no fetch or preference.
var FILTERS = ["all", "live", "favorites"];
var SPOILER_FILTERS = ["all", "favorites"];

function normalizeFilter(value, spoilerMode) {
  var filters = spoilerMode === true ? SPOILER_FILTERS : FILTERS;
  return filters.indexOf(value) !== -1 ? value : "all";
}
function nextFilter(value, spoilerMode) {
  var filters = spoilerMode === true ? SPOILER_FILTERS : FILTERS;
  return filters[(filters.indexOf(normalizeFilter(value, spoilerMode)) + 1) % filters.length];
}
function teamTabs(favoriteIds, catalog, enabledLeagues, catalogLogoUrl) {
  var teams = Object.create(null);
  (Array.isArray(catalog) ? catalog : []).forEach(function(team) {
    if (team && typeof team.id === "string") teams[team.id] = team;
  });
  var seen = Object.create(null);
  return (Array.isArray(favoriteIds) ? favoriteIds : []).filter(function(id) {
    if (!teams[id] || seen[id]) return false;
    seen[id] = true;
    return true;
  }).map(function(id) {
    var team = teams[id], enabled = Array.isArray(enabledLeagues) && enabledLeagues.indexOf(team.league) !== -1;
    return {id: id, label: (team.shortName || team.name || team.abbreviation || id)
      + (enabled ? "" : " · Scores disabled"), abbreviation: team.abbreviation || "",
      logoUrl: team.logoUrl || (typeof catalogLogoUrl === "function" ? catalogLogoUrl(id) : null) || "",
      enabled: enabled};
  });
}

function teamLogos(games) {
  var logos = Object.create(null);
  (Array.isArray(games) ? games : []).forEach(function(game) {
    [game && game.awayTeam, game && game.homeTeam].forEach(function(team) {
      if (team && team.id && team.logoUrl) logos[team.id] = team.logoUrl;
    });
  });
  return logos;
}

function project(view, filterId, teamId, spoilerMode) {
  var source = view && typeof view === "object" ? view : {};
  var filter = normalizeFilter(filterId, spoilerMode), seen = Object.create(null);
  var games = (Array.isArray(source.games) ? source.games : []).filter(function(game) {
    if (!game || typeof game.id !== "string" || !game.id || seen[game.id]) return false;
    seen[game.id] = true;
    return true;
  });
  var selectedTeam = typeof teamId === "string" ? teamId : "";
  games = games.filter(function(game) {
    return !selectedTeam || (game.awayTeam && game.awayTeam.id === selectedTeam)
      || (game.homeTeam && game.homeTeam.id === selectedTeam);
  });
  var counts = {all: games.length, live: 0, favorites: 0, upcoming: 0, final: 0, changes: 0};
  games.forEach(function(game) {
    if (game.presentation && game.presentation.isFavorite === true) counts.favorites++;
    if (spoilerMode === true) return;
    if (game.status === "live" || game.status === "intermission") counts.live++;
    if (game.status === "scheduled") counts.upcoming++;
    if (game.status === "final") counts.final++;
    if (game.status === "postponed" || game.status === "canceled") counts.changes++;
  });
  var filtered = games.filter(function(game) {
    return filter === "all" || (filter === "live" && (game.status === "live" || game.status === "intermission"))
      || (filter === "favorites" && game.presentation && game.presentation.isFavorite === true);
  });
  var leagues = [];
  filtered.forEach(function(game) { if (leagues.indexOf(game.league) === -1) leagues.push(game.league); });
  filtered = filtered.map(function(game) {
    return Object.assign({}, game, {presentation: Object.assign({}, game.presentation || {}, {
      showLeagueContext: leagues.length > 1
    })});
  });
  var limited = (Array.isArray(source.leagueStates) ? source.leagueStates : []).some(function(state) {
    return state.loading === true || state.stale === true || !!state.errorCode || state.hasData !== true;
  });
  var parts = [];
  if (counts.live) parts.push(counts.live + " live");
  if (counts.upcoming) parts.push(counts.upcoming + " upcoming");
  if (counts.final) parts.push(counts.final + " final");
  if (counts.changes) parts.push(counts.changes + (counts.changes === 1 ? " schedule change" : " schedule changes"));
  var summary = parts.length ? parts.join(" · ") : games.length ? games.length + " listed games" : "Your followed games";
  return {filterId: filter, counts: counts, limited: limited,
    summary: summary + (limited && games.length ? " · loaded games" : ""),
    view: Object.assign({}, source, {games: filtered, hasGames: filtered.length > 0,
      compactNotices: true, interactiveNotice: true,
      followingFilterId: filter, followingTeamId: selectedTeam,
      filteredEmpty: (filter !== "all" || selectedTeam !== "") && filtered.length === 0,
      unfilteredHasGames: games.length > 0})};
}

if (typeof module !== "undefined" && module.exports)
  module.exports = {FILTERS: FILTERS, normalizeFilter: normalizeFilter, nextFilter: nextFilter, project: project, teamTabs: teamTabs, teamLogos: teamLogos};
