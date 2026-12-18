const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const model = require("../model/SettingsModel.js");
const stateModel = require("../model/StateModel.js");
const dedupe = require("../model/TransitionDedupe.js");
const feedback = require("../model/ActionFeedbackPolicy.js");
const spoilers = require("../model/SpoilerPresentation.js");
let count = 0;
function test(name, body) { body(); count++; console.log("ok - " + name); }
function fixture() {
  const value = model.createDefaults();
  value.enabledLeagues = ["nhl", "nfl", "nba"];
  value.followedLeagueIds = ["nhl", "nfl"];
  value.favoriteTeamIds = ["nhl:6", "nfl:2"];
  value.notifications = {enabled: true, gameStart: false, scoreChange: true,
    gameFinal: false, pregameReminder: true, closeGame: false};
  value.ticker = {enabled: false, position: "top", speed: "slow"};
  return value;
}
function preserved(before, after, changed) {
  for (const key of Object.keys(before)) {
    if (!changed.includes(key)) assert.deepEqual(after[key], before[key], "Unrelated field changed: " + key);
  }
}

test("adding and removing a favorite preserves all other preferences", () => {
  const before = fixture();
  const added = model.toggleFavoriteTeam(before, "nba:13");
  assert.deepEqual(added.favoriteTeamIds, ["nhl:6", "nfl:2", "nba:13"]);
  preserved(before, added, ["favoriteTeamIds"]);
  assert.deepEqual(model.toggleFavoriteTeam(added, "nba:13"), before);
});
test("moving a favorite swaps its saved neighbor without changing membership or preferences", () => {
  const before = fixture();
  before.favoriteTeamIds = ["nhl:6", "mlb:2", "nfl:2"];
  const moved = model.moveFavoriteTeam(before, " NFL:2 ", "up");
  assert.deepEqual(moved.favoriteTeamIds, ["nhl:6", "nfl:2", "mlb:2"]);
  preserved(before, moved, ["favoriteTeamIds"]);
  assert.deepEqual(model.moveFavoriteTeam(moved, "nfl:2", "down"), before);
  for (const [id, direction] of [["nhl:6", "up"], ["nfl:2", "down"], ["nba:2", "up"], ["nhl:6", "left"], [null, "up"]]) {
    assert.deepEqual(model.moveFavoriteTeam(before, id, direction), before);
  }
  assert.deepEqual(before.favoriteTeamIds, ["nhl:6", "mlb:2", "nfl:2"]);
});
test("enabling and disabling a league only changes its enabled/followed state", () => {
  const before = fixture();
  const added = model.toggleLeague(before, "mlb");
  assert.deepEqual(added.enabledLeagues, ["nhl", "nfl", "nba", "mlb"]);
  preserved(before, added, ["enabledLeagues"]);
  const removed = model.toggleLeague(before, "nfl");
  assert.deepEqual(removed.enabledLeagues, ["nhl", "nba"]);
  assert.deepEqual(removed.followedLeagueIds, ["nhl"]);
  preserved(before, removed, ["enabledLeagues", "followedLeagueIds"]);
});
test("following and unfollowing a league preserves favorites and ticker settings", () => {
  const before = fixture();
  const followed = model.toggleFollowedLeague(before, "nba");
  assert.deepEqual(followed.followedLeagueIds, ["nhl", "nfl", "nba"]);
  preserved(before, followed, ["followedLeagueIds"]);
  assert.deepEqual(model.toggleFollowedLeague(followed, "nba"), before);
});
test("reordering followed leagues changes only their order", () => {
  const before = fixture();
  const moved = model.moveFollowedLeague(before, "nfl", "up");
  assert.deepEqual(moved.followedLeagueIds, ["nfl", "nhl"]);
  preserved(before, moved, ["followedLeagueIds"]);
  assert.deepEqual(model.moveFollowedLeague(moved, "nfl", "down"), before);
});
test("each notification toggle preserves every other notification and preference", () => {
  const before = fixture();
  for (const key of Object.keys(before.notifications)) {
    const after = model.toggleNotification(before, key);
    preserved(before, after, ["notifications"]);
    assert.deepEqual(after.notifications, {...before.notifications, [key]: !before.notifications[key]});
  }
});
test("team alerts inherit by default, round-trip custom flags, and reset cleanly", () => {
  const before = fixture();
  assert.equal(model.teamNotificationOverride(before, "nhl:6"), null);
  const custom = model.setTeamNotificationsCustomized(before, "nhl:6", true);
  assert.deepEqual(custom.teamNotifications["nhl:6"], {
    gameStart: false, scoreChange: true, gameFinal: false, pregameReminder: true, closeGame: false
  });
  const edited = model.toggleTeamNotification(custom, "nhl:6", "scoreChange");
  preserved(before, edited, []);
  assert.equal(edited.teamNotifications["nhl:6"].scoreChange, false);
  assert.equal(model.teamNotificationOverride(edited, "nfl:2"), null);
  assert.equal(model.toggleTeamNotification(edited, "nhl:6", "enabled"), edited);
  assert.equal(model.setTeamNotificationsCustomized(edited, "nhl:1", true), edited);
  const now = Date.parse("2026-12-17T20:00:00Z");
  const state = stateModel.createState(edited, dedupe.createDefaults(), null, null, now, []);
  const parsed = stateModel.parseStateText(JSON.stringify(state), now);
  assert.equal(parsed.needsWrite, false);
  assert.deepEqual(parsed.settings, edited);
  assert.deepEqual(model.setTeamNotificationsCustomized(parsed.settings, "nhl:6", false), before);
  assert.equal(model.toggleFavoriteTeam(edited, "nhl:6").teamNotifications, undefined);
  const invalid = {...edited, teamNotifications: {"nhl:6": {scoreChange: "false"}, "nhl:1": custom.teamNotifications["nhl:6"]}};
  const recovered = model.normalizeSettings(invalid);
  assert.deepEqual(recovered.invalidFields, ["teamNotifications.nhl:6"]);
  assert.deepEqual(recovered.settings, before);
});
test("team alerts rebase edits per team and type without reviving removed favorites", () => {
  const before = model.setTeamNotificationsCustomized(fixture(), "nhl:6", true);
  const desired = model.toggleTeamNotification(before, "nhl:6", "scoreChange");
  const incoming = model.setTeamNotificationsCustomized(
    model.toggleTeamNotification(before, "nhl:6", "gameStart"), "nfl:2", true);
  const merge = (base, other, local) => feedback.mergeSettings(base, other, local, model);
  assert.deepEqual(merge(before, incoming, desired).teamNotifications, {
    ...incoming.teamNotifications, "nhl:6": {...incoming.teamNotifications["nhl:6"], scoreChange: false}
  });

  const reset = model.setTeamNotificationsCustomized(incoming, "nhl:6", false);
  assert.deepEqual(merge(before, incoming, model.setTeamNotificationsCustomized(before, "nhl:6", false)), reset);
  const resetWithNewGlobal = model.toggleNotification(reset, "closeGame");
  assert.deepEqual(merge(before, resetWithNewGlobal, desired).teamNotifications["nhl:6"], {
    gameStart: false, scoreChange: false, gameFinal: false, pregameReminder: true, closeGame: true
  });
  const removed = model.toggleFavoriteTeam(incoming, "nhl:6");
  assert.deepEqual(merge(before, removed, desired), removed);
});
test("quiet hours are opt-in, persist, and keep independent notification preferences", () => {
  const before = fixture();
  const defaults = {enabled: false, startMinutes: 1320, endMinutes: 420};
  assert.deepEqual(model.notificationQuietHours(before), defaults);
  const quietHours = {enabled: true, startMinutes: 1350, endMinutes: 390};
  const edited = {...before, notifications: {...before.notifications, quietHours}};
  const now = Date.parse("2026-12-17T20:00:00Z");
  const saved = stateModel.createState(edited, dedupe.createDefaults(), null, null, now, []);
  const parsed = stateModel.parseStateText(JSON.stringify(saved), now);
  assert.equal(parsed.needsWrite, false);
  assert.deepEqual(parsed.settings, edited);
  assert.deepEqual(model.toggleNotification(edited, "gameFinal").notifications.quietHours, quietHours);
  assert.deepEqual(model.normalizeSettings({...edited, notifications: {...edited.notifications, quietHours: defaults}}).settings, before);
  for (const invalid of [null, {...quietHours, startMinutes: 1440}, {...quietHours, endMinutes: 1350},
      {...quietHours, enabled: "true"}, {...quietHours, endMinutes: 420.5}]) {
    const result = model.normalizeSettings({...edited, notifications: {...edited.notifications, quietHours: invalid}});
    assert.deepEqual(result.invalidFields, ["notifications.quietHours"]);
    assert.deepEqual(result.settings, before);
  }
});
test("quiet-hour edits merge with global, endpoint, and snooze changes", () => {
  const withQuiet = (settings, startMinutes, endMinutes) => ({...settings,
    notifications: {...settings.notifications, quietHours: {enabled: true, startMinutes, endMinutes}}});
  const base = withQuiet(fixture(), 1320, 420);
  const incoming = withQuiet(model.toggleNotification(base, "gameFinal"), 1350, 420);
  incoming.notifications.snoozedUntilMs = 1797552000000;
  const desired = withQuiet(base, 1320, 480);
  const merge = (other, local) => feedback.mergeSettings(base, other, local, model);
  assert.deepEqual(merge(incoming, desired), withQuiet(incoming, 1350, 480));
  assert.deepEqual(merge(incoming, model.toggleNotification(base, "gameStart")).notifications.quietHours,
    incoming.notifications.quietHours);
  assert.deepEqual(merge(withQuiet(incoming, 480, 420), desired).notifications.quietHours,
    desired.notifications.quietHours);
});
test("quiet hours use local wall time, including midnight and daylight saving changes", () => {
  const schedule = (startMinutes, endMinutes, enabled = true) => ({
    notifications: {quietHours: {enabled, startMinutes, endMinutes}}
  });
  const todayAt = (hours, minutes, seconds = 0) => +new Date(2026, 11, 17, hours, minutes, seconds);
  const night = schedule(1320, 420);
  for (const time of [todayAt(22, 0), todayAt(0, 0), todayAt(6, 59, 59)]) {
    assert.equal(model.quietHoursActive(night, time), true);
  }
  for (const time of [todayAt(21, 59, 59), todayAt(7, 0), todayAt(18, 30), NaN]) {
    assert.equal(model.quietHoursActive(night, time), false);
  }
  const day = schedule(720, 900);
  assert.equal(model.quietHoursActive(day, todayAt(12, 0)), true);
  assert.equal(model.quietHoursActive(day, todayAt(15, 0)), false);
  assert.equal(model.quietHoursActive(schedule(0, 60), todayAt(0, 0)), true);
  assert.equal(model.quietHoursActive(schedule(1320, 420, false), todayAt(22, 0)), false);

  const originalZone = process.env.TZ;
  try {
    process.env.TZ = "America/New_York";
    const spring = schedule(90, 180);
    assert.equal(model.quietHoursActive(spring, Date.parse("2026-03-08T06:59:59Z")), true);
    assert.equal(model.quietHoursActive(spring, Date.parse("2026-03-08T07:00:00Z")), false);
    const fall = schedule(75, 105);
    for (const offset of ["-04:00", "-05:00"]) {
      assert.equal(model.quietHoursActive(fall, Date.parse("2026-11-01T01:30:00" + offset)), true);
      assert.equal(model.quietHoursActive(fall, Date.parse("2026-11-01T01:45:00" + offset)), false);
    }
  } finally {
    if (originalZone === undefined) delete process.env.TZ;
    else process.env.TZ = originalZone;
  }
});
test("all valid ticker combinations survive each preference mutation", () => {
  for (const enabled of [false, true]) for (const position of ["top", "bottom"])
    for (const speed of ["slow", "normal", "fast"]) {
      const before = fixture(); before.ticker = {enabled, position, speed};
      const results = [model.toggleFavoriteTeam(before, "nba:13"), model.toggleLeague(before, "mlb"),
        model.toggleFollowedLeague(before, "nba"), model.moveFollowedLeague(before, "nfl", "up"),
        model.toggleNotification(before, "enabled")];
      results.forEach(after => assert.deepEqual(after.ticker, before.ticker));
    }
});
test("invalid intents and unavailable reorder/follow actions remain normalized no-ops", () => {
  const before = fixture();
  const results = [model.toggleFavoriteTeam(before, "not-canonical"), model.toggleLeague(before, "invalid"),
    model.toggleFollowedLeague(before, "mlb"), model.moveFollowedLeague(before, "nhl", "up"),
    model.moveFollowedLeague(before, "nfl", "sideways"), model.toggleNotification(before, "unknown")];
  results.forEach(after => assert.deepEqual(after, before));
});
test("normalization still drops unknown fields and recovers malformed ticker settings", () => {
  const before = fixture(); before.ticker = {enabled: "no", position: "side", speed: null}; before.unknown = 1;
  const after = model.toggleFavoriteTeam(before, "nba:13");
  assert.deepEqual(after.ticker, model.createDefaults().ticker);
  assert.equal(Object.hasOwn(after, "unknown"), false);
});
test("betting odds opt-out round-trips and leaves older files on the visible default", () => {
  const before = fixture();
  const now = Date.parse("2026-12-17T20:00:00Z");
  const saved = stateModel.createState(before, dedupe.createDefaults(), null, null, now, []);
  const loaded = stateModel.parseStateText(JSON.stringify(saved), now);
  assert.equal(loaded.needsWrite, false);
  assert.equal(loaded.settings.hideBettingOdds, undefined);
  const hidden = {...before, hideBettingOdds: true};
  const hiddenState = stateModel.createState(hidden, dedupe.createDefaults(), null, null, now, []);
  const hiddenReloaded = stateModel.parseStateText(JSON.stringify(hiddenState), now);
  assert.equal(hiddenReloaded.needsWrite, false);
  assert.deepEqual(hiddenReloaded.settings, hidden);
  assert.deepEqual(model.normalizeSettings({...before, hideBettingOdds: "true"}).invalidFields, ["hideBettingOdds"]);
  assert.deepEqual(model.normalizeSettings({...before, hideBettingOdds: false}).settings, before);
  const editedElsewhere = {...before, ticker: {...before.ticker, speed: "fast"}};
  assert.deepEqual(feedback.mergeSettings(before, editedElsewhere, hidden, model),
    {...editedElsewhere, hideBettingOdds: true});
  assert.deepEqual(feedback.mergeSettings(hidden, {...editedElsewhere, hideBettingOdds: true}, before, model),
    editedElsewhere);
  assert.equal(feedback.mergeSettings(before, hidden, editedElsewhere, model).hideBettingOdds, true);
});

test("spoiler mode is opt-in and retains the betting preference across reload and merges", () => {
  const before = fixture();
  assert.equal(before.spoilerMode, undefined);
  const now = Date.parse("2026-12-17T20:00:00Z");
  const saved = stateModel.createState({...before, spoilerMode: true, hideBettingOdds: true},
    dedupe.createDefaults(), null, null, now, []);
  const loaded = stateModel.parseStateText(JSON.stringify(saved), now);
  assert.equal(loaded.needsWrite, false);
  assert.deepEqual(loaded.settings, {...before, hideBettingOdds: true, spoilerMode: true});
  assert.deepEqual(model.normalizeSettings({...before, spoilerMode: "true"}).invalidFields, ["spoilerMode"]);
  const rebased = feedback.mergeSettings(before, {...before, hideBettingOdds: true}, {...before, spoilerMode: true}, model);
  assert.deepEqual(rebased, loaded.settings);
  const reset = feedback.mergeSettings(rebased, rebased, {...before, hideBettingOdds: true}, model);
  assert.equal(reset.spoilerMode, undefined);
  assert.equal(reset.hideBettingOdds, true);
});

test("a reveal is bounded to a canonical matchup and date and masking retains only safe metadata", () => {
  const game = {id: "nhl:7", isValid: true, league: "nhl", startTime: "2026-12-17T21:00:00Z",
    awayScore: 2, homeScore: 3, status: "final", statusDetail: "SO winner", endTime: "2026-12-18T05:00:00Z",
    lines: [2,3], stats: {}, situation: {}, odds: {}, link: "https://example.test/", links: [],
    presentation: {leagueLabel: "NHL", awayIsFavorite: true, outcome: "loss"}};
  const key = spoilers.gameKey(game, "2026-12-17");
  assert.equal(spoilers.gameKey({id: "../bad", isValid: true}, "2026-12-17"), "");
  const revealed = spoilers.toggleReveal([], key);
  assert.equal(spoilers.isHidden(true, revealed, key), false);
  assert.equal(spoilers.isHidden(true, revealed, spoilers.gameKey(game, "2026-12-18")), true);
  assert.equal(spoilers.isHidden(false, [], key), false);
  assert.deepEqual(spoilers.toggleReveal(revealed, key), []);
  assert.equal(spoilers.toggleReveal(Array(40).fill("old"), key).length, spoilers.MAX_REVEALED_GAMES);
  const projected = spoilers.matchup(game);
  for (const field of ["awayScore", "homeScore", "statusDetail", "endTime", "lines", "stats", "situation", "odds", "link", "links"])
    assert.equal(Object.hasOwn(projected, field), false, field);
  assert.equal(projected.presentation.outcome, undefined);
  assert.equal(projected.presentation.awayIsFavorite, true);
  assert.equal(projected.id, game.id);
  assert.equal(projected.startTime, game.startTime);
  assert.equal(game.homeScore, 3);
});

test("favorite capacity and input immutability remain enforced", () => {
  const before = fixture();
  before.favoriteTeamIds = Array.from({length: model.MAX_FAVORITE_TEAM_IDS}, (_, i) => "nhl:" + (i + 1));
  const snapshot = JSON.stringify(before);
  assert.deepEqual(model.toggleFavoriteTeam(before, "nhl:99"), before);
  model.toggleLeague(before, "nfl"); model.toggleNotification(before, "gameStart");
  assert.equal(JSON.stringify(before), snapshot);
});
test("the QML require-free module preserves the same unrelated fields", () => {
  const source = fs.readFileSync(path.join(__dirname, "../model/SettingsModel.js"), "utf8");
  const scope = {}; vm.createContext(scope); vm.runInContext(source, scope);
  const before = fixture();
  assert.equal(JSON.stringify(scope.toggleFavoriteTeam(before, "nba:13")),
    JSON.stringify(model.toggleFavoriteTeam(before, "nba:13")));
  assert.deepEqual(JSON.parse(JSON.stringify(scope.toggleNotification(before, "closeGame").ticker)), before.ticker);
});
console.log("Settings preservation: " + count + " checks passed");
