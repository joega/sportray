// Pending work only: accepted transition fingerprints remain owned by SettingsStore.
var MAX_PENDING = 16;
var MAX_AGE_MS = 120000;

function prune(queue, now) {
  var pending = [], expired = 0;
  (Array.isArray(queue) ? queue : []).slice(-MAX_PENDING).forEach(function(item) {
    if (!item || !item.delivery || !Number.isFinite(item.queuedAtMs)
        || now < item.queuedAtMs || now - item.queuedAtMs >= MAX_AGE_MS) expired++;
    else pending.push(item);
  });
  return {pending: pending, expired: expired, coalesced: 0, dropped: 0};
}

function enqueue(queue, deliveries, now) {
  var result = prune(queue, now);
  (Array.isArray(deliveries) ? deliveries : []).slice(0, 1024).forEach(function(delivery) {
    if (!delivery || !Array.isArray(delivery.argv)) { result.dropped++; return; }
    var type = delivery.event ? delivery.event.type : "preview";
    if (type !== "game-final" && delivery.gameId && result.pending.some(function(item) {
      return item.delivery.gameId === delivery.gameId && item.delivery.event
        && item.delivery.event.type === "game-final";
    })) { result.dropped++; return; }
    result.pending = result.pending.filter(function(item) {
      var old = item.delivery, oldType = old.event ? old.event.type : "preview";
      var sameGame = delivery.gameId && delivery.gameId === old.gameId;
      var replace = type === "preview" && oldType === "preview"
        || sameGame && (type === "game-final"
          || type === "score-change" && oldType === "score-change"
          || type === "game-start" && oldType === "pregame-reminder");
      if (replace) result.coalesced++;
      return !replace;
    });
    if (result.pending.length >= MAX_PENDING) {
      var index = result.pending.findIndex(function(item) {
        return !item.delivery.event || item.delivery.event.type !== "game-final";
      });
      // A lower-priority update must not evict a pending final.
      if (index < 0 && type !== "game-final") { result.dropped++; return; }
      result.pending.splice(index < 0 ? 0 : index, 1);
      result.dropped++;
    }
    result.pending.push({delivery: delivery, queuedAtMs: now});
  });
  return result;
}

if (typeof module !== "undefined" && module.exports)
  module.exports = {MAX_PENDING: MAX_PENDING, MAX_AGE_MS: MAX_AGE_MS, prune: prune, enqueue: enqueue};
