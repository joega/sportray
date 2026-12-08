// A result from one displayed team's perspective over normalized match scores.
// Equal scores do not establish a draw or a penalty/shootout winner.
function forTeam(game, teamId) {
  if (!game || game.isValid !== true || game.status !== "final"
      || typeof teamId !== "string" || !teamId || !game.awayTeam || !game.homeTeam
      || !game.awayTeam.id || !game.homeTeam.id || game.awayTeam.id === game.homeTeam.id) return null;
  var away = game.awayScore, home = game.homeScore;
  if (typeof away !== "number" || !isFinite(away) || away < 0 || Math.floor(away) !== away
      || typeof home !== "number" || !isFinite(home) || home < 0 || Math.floor(home) !== home
      || away === home) return null;
  var leadingAway = teamId === game.awayTeam.id;
  if (!leadingAway && teamId !== game.homeTeam.id) return null;
  var won = leadingAway ? away > home : home > away;
  return {kind: won ? "win" : "loss", shortLabel: won ? "W" : "L", label: won ? "Win" : "Loss"};
}

if (typeof module !== "undefined" && module.exports) module.exports = {forTeam: forTeam};
