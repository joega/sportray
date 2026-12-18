// Plan warming once for the shared service. Provider snapshots and preferences
// drive this plan independently of delegate creation and scrolling.
var SCORE_GAME_LIMIT = 12;
var STANDINGS_TEAM_LIMIT = 12;
var SCHEDULE_GAME_LIMIT = 12;

function build(favoriteTeams, slateLogos, leagueStates, tickerEntries, scoreGames, standingsRows, scheduleEntries) {
  var urls = [];
  var seen = Object.create(null);
  var loadedLeagues = Object.create(null);
  leagueStates.forEach(function(state) { loadedLeagues[state.leagueId] = state.hasData === true; });
  function add(url) {
    if (typeof url !== "string" || url === "" || seen[url]) return;
    seen[url] = true;
    urls.push(url);
  }
  function addGame(game) {
    if (!game) return;
    add(game.awayTeam && game.awayTeam.logoUrl);
    add(game.homeTeam && game.homeTeam.logoUrl);
  }

  favoriteTeams.forEach(function(team) {
    var slateLogo = slateLogos[team.id];
    // A catalog URL can differ from the URL already cached for this team.
    // Prefer the displayed variant before warming the empty-slate fallback.
    if (slateLogo || loadedLeagues[team.id.split(":")[0]]) add(slateLogo || team.logoUrl);
  });
  tickerEntries.forEach(function(entry) { addGame(entry.game); });
  standingsRows.slice(0, STANDINGS_TEAM_LIMIT).forEach(function(row) { add(row.team && row.team.logoUrl); });
  scheduleEntries.slice(0, SCHEDULE_GAME_LIMIT).forEach(function(entry) { addGame(entry.game); });
  scoreGames.slice(0, SCORE_GAME_LIMIT).forEach(addGame);
  return urls;
}

if (typeof module !== "undefined" && module.exports) module.exports = {build: build};
