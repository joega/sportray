function scoreboardRows(leagues, enabled, states, transportState, now, remaining) {
  return leagues.filter(function(league) { return enabled.indexOf(league.id) !== -1; }).map(function(league) {
    var state = states.find(function(row) { return row.leagueId === league.id; }) || {};
    var pause = remaining(transportState, state.scoreUrl, now);
    var retry = typeof state.retryNotBeforeMs === "number" && isFinite(state.retryNotBeforeMs)
      && state.retryNotBeforeMs > now ? state.retryNotBeforeMs : 0;
    var reason = state.loading ? "Updating scores"
      : pause > 0 ? "Provider requested a pause"
      : state.errorSummary || (state.stale ? "Showing retained scores"
        : state.hasData ? "Current" : "Waiting for first update");
    return {
      label: league.displayName,
      status: reason,
      lastSuccessAt: state.lastSuccessAt || "",
      retryAtMs: Math.max(retry, pause > 0 ? now + pause : 0)
    };
  });
}

function testNotificationLabel(status) {
  switch (status) {
    case "queued": return "Waiting to send the test notification.";
    case "sending": return "Sending the test notification…";
    case "delivered": return "The desktop accepted the test notification.";
    case "timeout": return "The test notification timed out.";
    case "unavailable": return "The test notification service was unavailable.";
    case "failed": return "The desktop could not deliver the test notification.";
    case "not-sent": return "The test notification could not be sent.";
    default: return "";
  }
}

if (typeof module !== "undefined" && module.exports)
  module.exports = {scoreboardRows: scoreboardRows, testNotificationLabel: testNotificationLabel};
