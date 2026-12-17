const assert = require("node:assert/strict");
const policy = require("../model/NotificationDeliveryPolicy.js");
const notifications = require("../model/NotificationModel.js");
const delivery = (gameId, type) => ({gameId, event: {type}, argv: ["fixture"]});
const score = delivery("nhl:1", "score-change");
let state = policy.enqueue([], [score], 1000);
state = policy.enqueue(state.pending, [score, score], 1001);
assert.equal(state.pending.length, 1);
assert.equal(state.coalesced, 2);
state = policy.enqueue(state.pending, [delivery("nhl:1", "game-final")], 1002);
assert.equal(state.pending[0].delivery.event.type, "game-final");
assert.equal(state.coalesced, 1);
state = policy.enqueue(state.pending, [score], 1003);
assert.equal(state.pending.length, 1);
assert.equal(state.dropped, 1);
state = policy.enqueue([], Array.from({length: 100}, (_, i) => delivery("nhl:"+i, "score-change")), 1000);
assert.equal(state.pending.length, policy.MAX_PENDING);
assert.equal(state.dropped, 100-policy.MAX_PENDING);
let finals = policy.enqueue([], Array.from({length:policy.MAX_PENDING},(_,i)=>delivery("nhl:"+i,"game-final")),1000);
state = policy.enqueue(finals.pending,[score],1001);
assert.equal(state.dropped,1);
assert.deepEqual(state.pending,finals.pending);
state = policy.enqueue([], [{argv:[]},{argv:[]}],1000);
assert.equal(state.pending.length,1);
assert.equal(state.coalesced,1);
assert.equal(policy.prune(state.pending,1000+policy.MAX_AGE_MS).pending.length,0);
assert.equal(policy.prune(state.pending,999).expired,1);
state = policy.enqueue([], [delivery("nhl:1","pregame-reminder")],1000);
state = policy.enqueue(state.pending,[delivery("nhl:1","game-start")],1001);
assert.equal(state.pending.length,1);
assert.equal(state.coalesced,1);
const game = {id: "nhl:1", league: "nhl", providerGameId: "1", isValid: true, status: "final", awayScore: 4, homeScore: 3,
  awayTeam: {id: "nhl:away", abbreviation: "AWY"}, homeTeam: {id: "nhl:home", abbreviation: "HOM"},
  statusDetail: "AWY won in OT", periodLabel: "3rd", clock: "1:42"};
const settings = {favoriteTeamIds: ["nhl:away"], notifications: {enabled: true,
  gameStart: true, scoreChange: true, gameFinal: true, closeGame: true, pregameReminder: true}};
const events = ["game-start", "score-change", "game-final", "close-game", "pregame-reminder"]
  .map(type => ({type, gameId: game.id, awayScore: 4, homeScore: 3, remainingMs: 900000}));
const visible = notifications.buildDeliveries(events, [game], settings);
const hidden = notifications.buildDeliveries(events, [game], {...settings, spoilerMode: true});
assert.deepEqual(hidden.map(value => value.fingerprint), visible.map(value => value.fingerprint));
assert.deepEqual(hidden.map(value => value.headline), ["Sportray · Game started", "Sportray · Game update",
  "Sportray · Game update", "Sportray · Game update", "Sportray · Upcoming game"]);
assert.deepEqual(hidden.map(value => value.description),
  [...Array(4).fill("AWY vs HOM · Scores and results hidden"), "AWY vs HOM · Starts in 15 min"]);
assert.deepEqual(visible.map(value => notifications.hideDeliveryResult(value, game)), hidden);
assert.equal(notifications.hideDeliveryResult(hidden[0], null), hidden[0]);
assert.equal(notifications.hideDeliveryResult(visible[0], null).description, "Scores and results hidden.");

const closeGame = require("../model/CloseGamePolicy.js");
const pregameReminder = require("../model/PregameReminderPolicy.js");
const teamFlags = {gameStart: false, scoreChange: false, gameFinal: false, closeGame: false, pregameReminder: false};
const custom = {...settings, favoriteTeamIds: ["nhl:away", "nhl:home"], teamNotifications: {
  "nhl:away": {...teamFlags, scoreChange: true, pregameReminder: true},
  "nhl:home": {...teamFlags, scoreChange: true, gameFinal: true, closeGame: true}
}, notifications: {...settings.notifications, closeGame: false, pregameReminder: false}};
const types = deliveries => deliveries.map(({event}) => event.type);
assert.deepEqual(types(notifications.buildDeliveries(events, [game], custom)),
  ["score-change", "game-final", "close-game", "pregame-reminder"]);
assert.deepEqual(types(notifications.buildDeliveries(events, [game], {...custom, favoriteTeamIds: ["nhl:away"]})),
  ["score-change", "pregame-reminder"]);
assert.deepEqual(notifications.buildDeliveries(events, [game], {...custom,
  notifications: {...custom.notifications, enabled: false}}), []);
const now = new Date(2042, 2, 17, 14).getTime();
const watch = {status: "active", gameId: game.id, league: "nhl", providerGameId: "1",
  expiresAt: new Date(now + 3600000).toISOString()};
assert.deepEqual(types(notifications.buildDeliveries(events, [game], custom, [watch], now)),
  ["game-start", "score-change", "game-final", "close-game", "pregame-reminder"]);
const scheduled = {...game, status: "scheduled", startTime: new Date(now + 600000).toISOString()};
assert.equal(pregameReminder.eligibleEvents([scheduled, scheduled], custom, now).length, 1);
assert.deepEqual(pregameReminder.eligibleEvents([scheduled], {...custom, favoriteTeamIds: ["nhl:home"]}, now), []);
const live = {...game, status: "live", startTime: new Date(now).toISOString()};
assert.equal(closeGame.eligibleEvents([{...live, awayScore: 0}], [live, live], custom,
  "2042-03-17", [], now).length, 1);
assert.deepEqual(closeGame.eligibleEvents([], [live], {...custom, favoriteTeamIds: ["nhl:away"]},
  "2042-03-17", [], now), []);
console.log("Notification delivery and per-team eligibility checks passed");
