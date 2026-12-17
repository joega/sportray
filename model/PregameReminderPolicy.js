var SettingsModel = typeof require === "function" ? require("./SettingsModel.js") : null;
var NotificationModel = typeof require === "function" ? require("./NotificationModel.js") : null;

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function integer(value) {
  return typeof value === "number" && isFinite(value) && Math.floor(value) === value;
}

function pad(value) {
  var text = String(value);
  return text.length < 2 ? "0" + text : text;
}

function localDateKey(timestampMs) {
  var date = new Date(timestampMs);
  if (isNaN(date.getTime())) return "";
  var year = date.getFullYear();
  var month = pad(date.getMonth() + 1);
  var day = pad(date.getDate());
  return year + "-" + month + "-" + day;
}

function eventFor(game, startTimeMs, nowMs) {
  return {
    type: "pregame-reminder",
    gameId: game.id,
    league: game.league,
    currentStatus: game.status,
    startTimeMs: startTimeMs,
    remainingMs: startTimeMs - nowMs
  };
}

function eligibleEvents(games, settings, now, todayDate, watches, settingsApi, notificationApi) {
  if (settings?.notifications?.enabled !== true) return [];
  var source = Array.isArray(games) ? games : [];
  var nowMs = integer(now) && now >= 0 ? now : Date.now();
  var todayDateKey = typeof todayDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(todayDate)
    ? todayDate : localDateKey(nowMs);
  var leadTimeMs = (settingsApi || SettingsModel).pregameReminderLeadMinutes(settings) * 60000;

  var notifications = notificationApi || NotificationModel;
  var seen = Object.create(null);
  var events = [];
  for (var i = 0; i < source.length; i++) {
    var game = source[i];
    if (!isRecord(game) || game.isValid !== true || typeof game.id !== "string"
        || !game.id.trim() || seen[game.id] || game.status !== "scheduled"
        || typeof game.startTime !== "string"
        || !notifications.gameEventEnabled("pregame-reminder", game, settings, watches, nowMs)) continue;

    var startTimeMs = Date.parse(game.startTime);
    if (!isFinite(startTimeMs) || startTimeMs <= nowMs
        || startTimeMs - nowMs > leadTimeMs
        || localDateKey(startTimeMs) !== todayDateKey) continue;

    seen[game.id] = true;
    events.push(eventFor(game, startTimeMs, nowMs));
  }
  return events;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    localDateKey: localDateKey,
    eligibleEvents: eligibleEvents
  };
}
