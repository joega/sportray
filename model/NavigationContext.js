// Bounded panel-session history. Frames contain normalized view state only.
var MAX_DEPTH = 8;
function push(stack, frame) {
  return (Array.isArray(stack) ? stack : []).slice(-(MAX_DEPTH - 1)).concat([frame]);
}
function pop(stack) {
  var values = Array.isArray(stack) ? stack : [];
  return {frame: values.length ? values[values.length - 1] : null, stack: values.slice(0, -1)};
}
function label(frame) {
  if (!frame) return "Back";
  if (frame.surface === "detail") return "Back to game";
  if (frame.surface === "standings") return "Back to standings";
  if (frame.surface === "team") return "Back to team schedule";
  if (frame.surface === "favorites") return "Back to favorite schedules";
  if (frame.surface === "calendar") return "Back to calendar";
  return frame.destination === "following" ? "Back to Following" : "Back to scores";
}
function destination(frame, enabledLeagues) {
  if (!frame || typeof frame.destination !== "string") return "following";
  if (frame.destination === "following") return "following";
  if (!enabledLeagues || typeof enabledLeagues.length !== "number"
      || !isFinite(enabledLeagues.length) || enabledLeagues.length < 0 || enabledLeagues.length > 8
      || Math.floor(enabledLeagues.length) !== enabledLeagues.length) return "following";
  for (var i = 0; i < enabledLeagues.length; i++) {
    if (enabledLeagues[i] === frame.destination) return frame.destination;
  }
  return "following";
}
// UI memory only: sixteen recently visited team/view combinations. This is
// independent of the provider's bounded data cache and owns no fetching.
var MAX_SCHEDULE_CONTEXTS = 16;
function scheduleContext(contexts, teamId, viewId) {
  var values = Array.isArray(contexts) ? contexts.slice(-MAX_SCHEDULE_CONTEXTS) : [];
  for (var i = values.length - 1; i >= 0; i--) {
    var frame = values[i];
    if (frame && frame.teamId === teamId && frame.viewId === viewId) return frame;
  }
  return null;
}
function rememberSchedule(contexts, frame) {
  var values = Array.isArray(contexts) ? contexts.slice(-MAX_SCHEDULE_CONTEXTS) : [];
  if (!frame || typeof frame.teamId !== "string" || !/^[a-z0-9.-]{1,24}:\d+$/.test(frame.teamId)
      || ["upcoming", "results"].indexOf(frame.viewId) === -1) return values;
  return values.filter(function(value) {
    return value && (value.teamId !== frame.teamId || value.viewId !== frame.viewId);
  }).concat([frame]).slice(-MAX_SCHEDULE_CONTEXTS);
}
if (typeof module !== "undefined" && module.exports)
  module.exports = {MAX_DEPTH: MAX_DEPTH, push: push, pop: pop, label: label, destination: destination, MAX_SCHEDULE_CONTEXTS: MAX_SCHEDULE_CONTEXTS,
    scheduleContext: scheduleContext, rememberSchedule: rememberSchedule};
