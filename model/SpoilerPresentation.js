var MAX_REVEALED_GAMES = 32;

function gameKey(game, dateKey) {
  if (!game || game.isValid !== true || typeof game.id !== "string"
      || !/^[a-z0-9.-]{1,24}:[a-z0-9-]{1,64}$/i.test(game.id)
      || typeof dateKey !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return "";
  return game.id + "@" + dateKey;
}

function isHidden(spoilerMode, revealedKeys, key) {
  return spoilerMode === true && (!key || revealedKeys.indexOf(key) === -1);
}

function toggleReveal(revealedKeys, key) {
  if (!key) return revealedKeys;
  if (revealedKeys.indexOf(key) !== -1) {
    return revealedKeys.filter(function(value) { return value !== key; });
  }
  return revealedKeys.slice(1 - MAX_REVEALED_GAMES).concat(key);
}

// Allow only the fields used for matchup identity, schedule and navigation.
// Provider status text, result statistics, and links can all reveal a score.
function matchup(game) {
  if (!game) return game;
  var p = game.presentation || {};
  return {
    id: game.id, providerGameId: game.providerGameId, league: game.league, isValid: game.isValid,
    awayTeam: game.awayTeam, homeTeam: game.homeTeam, status: game.status,
    startTime: game.startTime, lastUpdated: game.lastUpdated,
    venue: game.venue, broadcasts: game.broadcasts,
    presentation: {awayIsFavorite: p.awayIsFavorite, homeIsFavorite: p.homeIsFavorite,
      leagueLabel: p.leagueLabel, showLeagueContext: p.showLeagueContext}
  };
}

if (typeof module !== "undefined" && module.exports) module.exports = {
  MAX_REVEALED_GAMES: MAX_REVEALED_GAMES, gameKey: gameKey, isHidden: isHidden,
  toggleReveal: toggleReveal, matchup: matchup
};
