const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const catalog = require(path.join(root, "providers/LeagueCatalog.js"));
const teams = require(path.join(root, "model/TeamModel.js"));
const games = require(path.join(root, "model/GameModel.js"));
const gameDetails = require(path.join(root, "model/GameDetailModel.js"));
const gameDetailState = require(path.join(root, "model/GameDetailState.js"));
const formatters = require(path.join(root, "model/Formatters.js"));
const barPresentation = require(path.join(root, "model/BarPresentation.js"));
const barPlacement = require(path.join(root, "model/BarPlacement.js"));
const gameTime = require(path.join(root, "model/GameTime.js"));
const presentation = require(path.join(root, "model/FavoritePresentation.js"));
const nhl = require(path.join(root, "providers/NhlProvider.js"));
const espn = require(path.join(root, "providers/EspnProvider.js"));
const mlbStats = require(path.join(root, "providers/MlbStatsProvider.js"));
const nhlTeams = require(path.join(root, "providers/NhlTeamCatalog.js"));
const espnTeams = require(path.join(root, "providers/EspnTeamCatalog.js"));
const pickerModel = require(path.join(root, "model/TeamPickerModel.js"));
const settingsModel = require(path.join(root, "model/SettingsModel.js"));
const settingsPermissionPolicy = require(path.join(root, "model/SettingsPermissionPolicy.js"));
const scoreboard = require(path.join(root, "model/ScoreboardModel.js"));
const panelPresentation = require(path.join(root, "model/PanelPresentation.js"));
const resultRows = require(path.join(root, "model/ResultRows.js"));
const standingsModel = require(path.join(root, "model/StandingsModel.js"));
const standingsRows = require(path.join(root, "model/StandingsRows.js"));
const pollPolicy = require(path.join(root, "model/PollPolicy.js"));
const freshness = require(path.join(root, "model/FreshnessPolicy.js"));
const transitions = require(path.join(root, "model/TransitionDetector.js"));
const ambientGamesPolicy = require(path.join(root, "model/AmbientGamesPolicy.js"));
const transitionDedupe = require(path.join(root, "model/TransitionDedupe.js"));
const watchPolicy = require(path.join(root, "model/WatchPolicy.js"));
const stateModel = require(path.join(root, "model/StateModel.js"));
const notificationModel = require(path.join(root, "model/NotificationModel.js"));
const iconography = require(path.join(root, "model/Iconography.js"));
const dateModel = require(path.join(root, "model/DateModel.js"));
const dateCachePolicy = require(path.join(root, "model/DateCachePolicy.js"));
const nextEvent = require(path.join(root, "model/NextEventModel.js"));
const lookahead = require(path.join(root, "model/LookaheadPolicy.js"));
const monitorOwnership = require(path.join(root, "model/MonitorOwnership.js"));
const panelLayout = require(path.join(root, "model/PanelLayout.js"));
const gameRowLayout = require(path.join(root, "model/GameRowLayout.js"));
const pointerInteraction = require(path.join(root, "model/PointerInteractionPolicy.js"));
const keyboardRouting = require(path.join(root, "model/KeyboardRoutingPolicy.js"));
const lifecycle = require(path.join(root, "model/LifecyclePolicy.js"));
const assetUrlPolicy = require(path.join(root, "model/AssetUrlPolicy.js"));
const logoWarmPlan = require(path.join(root, "model/LogoWarmPlan.js"));
const responsePolicy = require(path.join(root, "model/ResponsePolicy.js"));
const liveFavoriteRotation = require(path.join(root, "model/LiveFavoriteRotationPolicy.js"));
const countdownProjection = require(path.join(root, "model/CountdownProjectionPolicy.js"));
const pregameReminder = require(path.join(root, "model/PregameReminderPolicy.js"));
const closeGame = require(path.join(root, "model/CloseGamePolicy.js"));
const calendarModel = require(path.join(root, "model/CalendarModel.js"));
const providerFallback = require(path.join(root, "model/ProviderFallbackPolicy.js"));
const chunkPolicy = require(path.join(root, "model/ChunkPolicy.js"));
const calendarCachePolicy = require(path.join(root, "model/CalendarCachePolicy.js"));
const calendarDiskCachePolicy = require(path.join(root, "model/CalendarDiskCachePolicy.js"));
const ticketPresentation = require(path.join(root, "model/TicketPresentation.js"));
const providerUrlPolicy = require(path.join(root, "model/ProviderUrlPolicy.js"));
const diagnostics = require(path.join(root, "model/DiagnosticsPresentation.js"));
const transportOutcomes = require(path.join(root, "model/TransportOutcome.js"));

test("Score diagnostics reflect shared provider cooldowns and local retry eligibility", () => {
  const now = Date.parse("2026-12-18T22:00:00Z");
  const url = espn.buildScoreUrl("nba", "20261218");
  const transport = transportOutcomes.createState();
  transportOutcomes.record(transport, espn.buildScoreUrl("nfl", "20261218"),
    {code: "rate-limited", status: 429, retryAfterMs: 90000}, now);
  const states = [
    {leagueId: "nhl", hasData: true, scoreUrl: nhl.buildScoreUrl("2026-12-18"), lastSuccessAt: "2026-12-18T21:59:00Z"},
    {leagueId: "nba", scoreUrl: url, errorSummary: "The update timed out", retryNotBeforeMs: now + 120000}
  ];
  const rows = (at) => diagnostics.scoreboardRows(catalog.listLeagues(), ["nhl", "nba"], states,
    transport, at, transportOutcomes.remaining);
  assert.deepEqual(rows(now), [
    {label: "NHL", status: "Current", lastSuccessAt: "2026-12-18T21:59:00Z", retryAtMs: 0},
    {label: "NBA", status: "Provider requested a pause", lastSuccessAt: "", retryAtMs: now + 120000}
  ]);
  assert.equal(rows(now + 90001)[1].status, "The update timed out");
  assert.equal(rows(now + 120001)[1].retryAtMs, 0);
  assert.match(diagnostics.testNotificationLabel("delivered"), /desktop accepted/);
  assert.match(diagnostics.testNotificationLabel("timeout"), /timed out/);
  assert.equal(diagnostics.testNotificationLabel("idle"), "");
});

function readFixture(name) {
  const fixturePath = path.join(root, "fixtures/nhl", `${name}.json`);
  return JSON.parse(fs.readFileSync(fixturePath, "utf8"));
}

function readRawFixture(name) {
  const fixturePath = path.join(root, "fixtures/nhl/raw", `${name}.json`);
  return JSON.parse(fs.readFileSync(fixturePath, "utf8"));
}

function readLookaheadFixture(name) {
  const fixturePath = path.join(root, "fixtures/nhl/lookahead", `${name}.json`);
  return JSON.parse(fs.readFileSync(fixturePath, "utf8"));
}

function readEspnFixture(name) {
  const fixturePath = path.join(root, "fixtures/espn/raw", `${name}.json`);
  return JSON.parse(fs.readFileSync(fixturePath, "utf8"));
}

function readStandingsFixture() {
  return JSON.parse(fs.readFileSync(
    path.join(root, "fixtures/espn/raw/standings-nfl.json"), "utf8"));
}

function readNhlStandingsFixture() {
  return JSON.parse(fs.readFileSync(
    path.join(root, "fixtures/nhl/standings.json"), "utf8"));
}

function readGameDetailFixture() {
  return JSON.parse(fs.readFileSync(
    path.join(root, "fixtures/espn/raw/game-detail.json"), "utf8"));
}

function readEspnTeamFixture(league) {
  const fixturePath = path.join(root, "fixtures/espn", `teams-${league}.json`);
  return JSON.parse(fs.readFileSync(fixturePath, "utf8"));
}

function readTeamFixture(name) {
  const fixturePath = path.join(root, "fixtures/nhl", `${name}.json`);
  return JSON.parse(fs.readFileSync(fixturePath, "utf8"));
}

function readPresentationFixture() {
  return JSON.parse(fs.readFileSync(path.join(root, "fixtures/nhl/presentation.json"), "utf8"));
}

function readU3ScoreCardFixture() {
  return JSON.parse(fs.readFileSync(path.join(root, "fixtures/nhl/u3-score-cards.json"), "utf8"));
}

function readSource(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function readTransitionFixture() {
  return JSON.parse(fs.readFileSync(path.join(root, "fixtures/transitions/m6-1.json"), "utf8"));
}

function readDedupeFixture() {
  return JSON.parse(fs.readFileSync(path.join(root, "fixtures/transitions/m6-2.json"), "utf8"));
}

function readDateCacheFixture() {
  return JSON.parse(fs.readFileSync(path.join(root, "fixtures/transitions/m6-4.json"), "utf8"));
}

function readLogoUrlFixture() {
  return JSON.parse(fs.readFileSync(path.join(root, "fixtures/asset-hosts/team-logo-urls.json"), "utf8"));
}

function readResponseBoundsFixture() {
  return JSON.parse(fs.readFileSync(path.join(root, "fixtures/response-bounds/limits.json"), "utf8"));
}

function readSettingsPermissionFixture() {
  return JSON.parse(fs.readFileSync(
    path.join(root, "fixtures/settings-permissions/permissions.json"), "utf8"));
}

function readSettingsSchemaFixture() {
  return JSON.parse(fs.readFileSync(
    path.join(root, "fixtures/settings-schemas/state.json"), "utf8"));
}

function readWatchFixture() {
  return JSON.parse(fs.readFileSync(path.join(root, "fixtures/watches/policy.json"), "utf8"));
}

function readMixedFollowingLayoutFixture() {
  return JSON.parse(fs.readFileSync(
    path.join(root, "fixtures/layout/mixed-following.json"), "utf8"));
}

function readAccessibilityActionsFixture() {
  return JSON.parse(fs.readFileSync(
    path.join(root, "fixtures/accessibility-actions/actions.json"), "utf8"));
}

function readGameDetailRouteFixture() {
  return JSON.parse(fs.readFileSync(
    path.join(root, "fixtures/game-detail-route/route.json"), "utf8"));
}

function readSettingsBoundaryFixture() {
  return JSON.parse(fs.readFileSync(
    path.join(root, "fixtures/settings-boundary/panel.json"), "utf8"));
}

function readBindingLoopFixture() {
  return JSON.parse(fs.readFileSync(
    path.join(root, "fixtures/settings-boundary/binding-loop.json"), "utf8"));
}

function readBarPresentationFixture() {
  return JSON.parse(fs.readFileSync(
    path.join(root, "fixtures/bar-presentation/policy.json"), "utf8"));
}

function readLiveFavoriteRotationFixture() {
  return JSON.parse(fs.readFileSync(
    path.join(root, "fixtures/bar-presentation/live-favorite-rotation.json"), "utf8"));
}

function readCountdownFixture() {
  return JSON.parse(fs.readFileSync(
    path.join(root, "fixtures/bar-presentation/countdown.json"), "utf8"));
}

function readNotificationFixture() {
  return JSON.parse(fs.readFileSync(path.join(root, "fixtures/transitions/m6-3.json"), "utf8"));
}

function readPregameReminderFixture() {
  return JSON.parse(fs.readFileSync(path.join(root, "fixtures/transitions/m6-5.json"), "utf8"));
}

function readCloseGameFixture() {
  return JSON.parse(fs.readFileSync(
    path.join(root, "fixtures/transitions/m6-6.json"), "utf8"));
}

function readW2NotificationFixture() {
  return JSON.parse(fs.readFileSync(
    path.join(root, "fixtures/notifications/w2.json"), "utf8"));
}

function readCalendarFixture() {
  return JSON.parse(fs.readFileSync(
    path.join(root, "fixtures/calendar/calendar.json"), "utf8"));
}

function readMonthCalendarFixture() {
  return JSON.parse(fs.readFileSync(
    path.join(root, "fixtures/calendar/month-grid.json"), "utf8"));
}

function readCalendarDiskCacheFixture() {
  return JSON.parse(fs.readFileSync(
    path.join(root, "fixtures/calendar/disk-cache.json"), "utf8"));
}

function readProviderFallbackFixture() {
  return JSON.parse(fs.readFileSync(
    path.join(root, "fixtures/provider-fallback/chain.json"), "utf8"));
}

function readProviderWiringFixture() {
  return JSON.parse(fs.readFileSync(
    path.join(root, "fixtures/provider-fallback/wiring.json"), "utf8"));
}

function readChunkFixture() {
  return JSON.parse(fs.readFileSync(
    path.join(root, "fixtures/provider-range/c2.json"), "utf8"));
}

function readMlbStatsFixture(name) {
  return JSON.parse(fs.readFileSync(
    path.join(root, "fixtures/mlb-stats", `${name}.json`), "utf8"));
}

function readTeamPickerDiscoveryFixture() {
  return JSON.parse(fs.readFileSync(
    path.join(root, "fixtures/team-picker/discovery.json"), "utf8"));
}

function readTicketPresentationFixture() {
  return JSON.parse(fs.readFileSync(path.join(root, "fixtures/bar-presentation/ticket-strip.json"), "utf8"));
}

test("background logo warming prioritizes favorite and ticker assets and bounds secondary data", () => {
  const asset = (name) => "https://a.espncdn.com/i/teamlogos/fixture/" + name + ".png";
  const game = (name) => ({awayTeam: {logoUrl: asset(name)}, homeTeam: {logoUrl: asset("slate-favorite")}});
  const favorites = [{id: "nhl:6", logoUrl: asset("catalog-favorite")},
    {id: "nhl:13", logoUrl: asset("favorite-without-game")}];
  const entries = [{game: game("ticker")}, {game: game("ticker")}];
  const scores = Array.from({length: 20}, (_, i) => game("score-" + i));
  assert.deepEqual(logoWarmPlan.build(favorites, {}, [{leagueId: "nhl", hasData: false}], [], [], [], []), []);
  const plan = logoWarmPlan.build(favorites, {"nhl:6": asset("slate-favorite")}, [{leagueId: "nhl", hasData: true}], entries,
    scores, [{team: {logoUrl: asset("standings")}}], [{game: game("schedule")}]);
  assert.deepEqual(plan.slice(0, 5), ["slate-favorite", "favorite-without-game",
    "ticker", "standings", "schedule"].map(asset));
  assert.equal(plan.length, 17);
  assert.equal(plan.at(-1), asset("score-11"));
  assert.equal(new Set(plan).size, plan.length);
  assert.equal(assetUrlPolicy.safeLogoUrl("https://constructor/team.png"), null);
});

test("ticker orders live and upcoming games ahead of recent finals", () => {
  const fixture = readTicketPresentationFixture();
  const leagues = {
    nhl: {label: "NHL", sport: "hockey"},
    "usa.1": {label: "MLS", sport: "soccer"},
    "eng.1": {label: "Premier League", sport: "soccer"}
  };
  const result = ticketPresentation.build({
    games: fixture.games,
    favoriteTeamIds: ["usa.1:3"],
    nowMs: Date.parse(fixture.now),
    formatStartTime: () => "8:00 PM",
    leagueInfo: (id) => leagues[id]
  });
  assert.deepEqual(result.entries.map((entry) => entry.game.id), fixture.expectedOrder);
  fixture.expectedSegments.forEach((segment) => assert.equal(result.text.includes(segment), true));
  assert.equal(result.text.includes("CHC"), false);
  assert.equal(result.text.includes("SPORTRAY"), false);
  assert.equal((result.text.match(/MLS/g) || []).length, 1);
  assert.equal(result.text.includes("///"), false);
  const scheduledItem = result.items.find((item) => item.away === "LAFC");
  assert.equal(scheduledItem.separatorEmoji, "⚽");
  assert.equal(scheduledItem.groupStart, false);
  assert.equal(result.text.includes("•"), false);
  assert.equal(result.text.includes("|"), false);
  assert.equal(scheduledItem.awayLogoUrl, "https://a.espncdn.com/lafc.png");
  assert.equal(scheduledItem.homeLogoUrl, "https://a.espncdn.com/rsl.png");
  assert.equal(scheduledItem.divider, "@");
  assert.equal(result.state, "ready");
});

test("ticker bounds stale finals and degrades without provider details", () => {
  const fixture = readTicketPresentationFixture();
  const oldFinal = fixture.games.find((game) => game.id === "old-final");
  assert.equal(ticketPresentation.build({games: [oldFinal], nowMs: Date.parse(fixture.now)}).state,
    "empty");
  assert.equal(ticketPresentation.build({state: "loading"}).text.includes("UPDATING"), true);
  assert.equal(ticketPresentation.build({state: "offline"}).text.includes("UNAVAILABLE"), true);
  const long = ticketPresentation.build({games: [{id: "long", league: "nhl", status: "live",
    startTime: fixture.now, awayScore: 1, homeScore: 2,
    awayTeam: {name: "A".repeat(200)}, homeTeam: {name: "B".repeat(200)}}],
    nowMs: Date.parse(fixture.now)});
  assert.ok(long.text.length <= ticketPresentation.MAX_SEGMENT_LENGTH + 14);
  const crowded = Array.from({length: ticketPresentation.MAX_GAMES}, (_, index) => ({
    id: `scheduled-${index}`, league: "mlb", status: "scheduled",
    startTime: "2026-09-05T20:00:00Z"
  }));
  crowded.push({id: "late-live", league: "nhl", status: "live",
    startTime: fixture.now, awayScore: 1, homeScore: 0});
  const bounded = ticketPresentation.build({games: crowded, nowMs: Date.parse(fixture.now)});
  assert.equal(bounded.entries.length, ticketPresentation.MAX_GAMES);
  assert.equal(bounded.entries[0].game.id, "late-live");
});

test("ticker omits the clock for untimed baseball games but keeps it for timed sports", () => {
  const leagues = {
    mlb: {label: "MLB", sport: "baseball"},
    nhl: {label: "NHL", sport: "hockey"}
  };
  const buildFor = (games) => ticketPresentation.build({
    games: games,
    nowMs: Date.parse("2026-09-05T17:00:00Z"),
    leagueInfo: (id) => leagues[id]
  });
  const baseball = buildFor([{id: "live-mlb", league: "mlb", status: "live",
    startTime: "2026-09-05T16:00:00Z", periodLabel: "Top 6th", clock: "0:00",
    awayTeam: {abbreviation: "CHC"}, homeTeam: {abbreviation: "MIA"},
    awayScore: 5, homeScore: 4}]);
  assert.equal(baseball.state, "ready");
  assert.equal(baseball.text.includes("Top 6th"), true);
  assert.equal(baseball.text.includes("0:00"), false);
  const hockey = buildFor([{id: "live-nhl", league: "nhl", status: "live",
    startTime: "2026-09-05T16:00:00Z", periodLabel: "2nd", clock: "04:12",
    awayTeam: {abbreviation: "BOS"}, homeTeam: {abbreviation: "TOR"},
    awayScore: 3, homeScore: 2}]);
  assert.equal(hockey.text.includes("2nd 04:12"), true);
});

test("ticker keeps safe per-game provider URLs and neutralizes unsafe games", () => {
  ["https://espn.com/a", "HTTPS://WWW.NHL.COM/a", "https://mlb.com/a"].forEach((url) =>
    assert.equal(providerUrlPolicy.safeGameUrl(url), url));
  ["https://example.invalid/espn.com", "https://espn.com.evil/a",
    "https://user:pass@espn.com/a", "https://espn.com:443/a", "http://espn.com/a",
    "espn.com/a", ""].forEach((url) => assert.equal(providerUrlPolicy.safeGameUrl(url), "", url));
  const fixture = readTicketPresentationFixture();
  const leagues = {
    nhl: {label: "NHL", sport: "hockey"},
    "usa.1": {label: "MLS", sport: "soccer"},
    "eng.1": {label: "Premier League", sport: "soccer"}
  };
  const result = ticketPresentation.build({
    games: fixture.games,
    nowMs: Date.parse(fixture.now),
    formatStartTime: () => "8:00 PM",
    leagueInfo: (id) => leagues[id]
  });
  const sourceById = {};
  result.entries.forEach((entry, position) => {
    sourceById[entry.game.id] = result.items[position].sourceUrl;
  });
  assert.equal(sourceById.live, "https://www.espn.com/nhl/game/_/gameId/401123456");
  assert.equal(sourceById.scheduled, "https://www.espn.com/soccer/game/_/gameId/789");
  assert.equal(sourceById["scheduled-two"], "https://www.espn.com/soccer/game/_/gameId/790");
  assert.equal(sourceById["recent-final"], "");
  const unlinked = ticketPresentation.build({
    games: [{id: "no-link", league: "nhl", status: "live",
      startTime: fixture.now, awayScore: 1, homeScore: 0}],
    nowMs: Date.parse(fixture.now)
  });
  assert.equal(unlinked.items[0].sourceUrl, "");
  assert.equal(ticketPresentation.safeGameUrl("https://www.nhl.com/gamecenter/1"), "https://www.nhl.com/gamecenter/1");
  assert.equal(ticketPresentation.safeGameUrl("https://www.mlb.com/gameday/1"), "https://www.mlb.com/gameday/1");
  assert.equal(ticketPresentation.safeGameUrl("http://evil.example.com/game"), "");
  assert.equal(ticketPresentation.safeGameUrl("https://evil.example.com/game"), "");
  assert.equal(ticketPresentation.safeGameUrl("not a url"), "");
  assert.equal(ticketPresentation.safeGameUrl(null), "");
});

test("ticker strip opens per-game provider pages through the guarded source route", () => {
  const strip = readSource("components/TicketStrip.qml");
  assert.match(strip, /import Quickshell/);
  assert.match(strip, /PointerInteractionPolicy/);
  assert.match(strip, /function openTickerSource\(url\)/);
  assert.match(strip, /ProviderUrlPolicy\.safeGameUrl\(url\)/);
  assert.match(strip, /ProviderUrlPolicy\.safeGameUrl\(url\)/);
  assert.match(strip, /ProviderUrlPolicy/);
  assert.match(strip, /omarchy-launch-browser/);
  assert.match(strip, /id: gameMouse/);
  assert.match(strip, /enabled: gameItem\.canOpenGame/);
  assert.match(strip, /onPressed: root\.gameActionPressed = true/);
  assert.match(strip, /onClicked: \{\s+root\.gameActionPressed = false\s+gameItem\.openGame\(\)/);
  assert.match(strip, /allowsRowActivation\(root\.gameActionPressed\)/);
  assert.match(strip, /Accessible\.onPressAction: gameItem\.openGame\(\)/);
  assert.match(strip, /gameItem\.canOpenGame \? Accessible\.Button : Accessible\.StaticText/);
  assert.match(strip, /Item \{\s+id: gameHit/);
  assert.match(strip, /id: gameHitRow/);
  assert.match(strip, /width: gameHitRow\.implicitWidth/);
  assert.match(strip, /Iconography.iconNameForLeague/);
  assert.ok(strip.indexOf("id: stripMouse") < strip.indexOf("id: tickerContent"));
  assert.match(strip, /root\.primaryActionRequested\(\)/);
  assert.match(strip, /height: Commons\.Style\.space\(32\)/);
  assert.match(strip, /Rectangle \{\s+width: 1[\s\S]*visible: gameItem\.index > 0/);
  assert.match(strip, /modelData\.favorite/);
});

function normalizeFixtureGames(fixture) {
  return fixture.games.map((game) => games.normalizeGame(game));
}

function test(name, callback) {
  callback();
  process.stdout.write(`ok - ${name}\n`);
}

function withTimezone(timezone, callback) {
  const previous = process.env.TZ;
  process.env.TZ = timezone;
  try {
    callback();
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
}

function testCalendarFixture(name, callback) {
  // The provider instants and cached date keys in calendar.json are paired
  // for Eastern time, including a game at midnight UTC on the next date.
  test(name, () => withTimezone("America/New_York", callback));
}

test("catalog exposes NHL enabled by default", () => {
  assert.deepEqual(catalog.defaultLeagueIds(), ["nhl"]);
  assert.equal(catalog.getLeague("NHL").displayName, "NHL");
  assert.equal(catalog.getLeague("mlb").displayName, "MLB");
  assert.equal(catalog.getLeague("college-football").displayName, "NCAA Football");
  assert.equal(catalog.getLeague("ENG.1").displayName, "Premier League");
  assert.equal(catalog.getLeague("USA.1").displayName, "MLS");
  assert.equal(catalog.getLeague("MENS-COLLEGE-BASKETBALL").displayName,
    "NCAA Men's Basketball");
  assert.deepEqual(catalog.listLeagues().map((league) => league.id),
    ["nhl", "nfl", "mlb", "nba", "college-football", "eng.1", "usa.1",
      "mens-college-basketball"]);
  assert.deepEqual(catalog.ESPN_LEAGUE_METADATA, {
    nfl: {id: "nfl", name: "NFL", displayName: "NFL", enabledByDefault: false, provider: "espn", sport: "football", slug: "nfl", standingsSupported: true},
    mlb: {id: "mlb", name: "MLB", displayName: "MLB", enabledByDefault: false, provider: "espn", sport: "baseball", slug: "mlb", standingsSupported: true, fallbackProviders: ["mlb-stats"]},
    nba: {id: "nba", name: "NBA", displayName: "NBA", enabledByDefault: false, provider: "espn", sport: "basketball", slug: "nba", standingsSupported: true},
    "college-football": {id: "college-football", name: "NCAA Football", displayName: "NCAA Football", enabledByDefault: false, provider: "espn", sport: "football", slug: "college-football", standingsSupported: true},
    "eng.1": {id: "eng.1", name: "Premier League", displayName: "Premier League", enabledByDefault: false, provider: "espn", sport: "soccer", slug: "eng.1", standingsSupported: true},
    "usa.1": {id: "usa.1", name: "MLS", displayName: "MLS", enabledByDefault: false, provider: "espn", sport: "soccer", slug: "usa.1", standingsSupported: true},
    "mens-college-basketball": {id: "mens-college-basketball", name: "NCAA Men's Basketball", displayName: "NCAA Men's Basketball", enabledByDefault: false, provider: "espn", sport: "basketball", slug: "mens-college-basketball", standingsSupported: true}
  });
  assert.equal(catalog.NHL.standingsSupported, true);
});

test("MLB StatsAPI URLs and team translation are explicit and bounded", () => {
  const fixture = readMlbStatsFixture("translation");
  assert.equal(mlbStats.MLB_STATS_PROVIDER, "mlb-stats");
  assert.equal(mlbStats.buildScoreUrl(),
    "https://statsapi.mlb.com/api/v1/schedule?sportId=1&hydrate=team,linescore");
  assert.equal(mlbStats.buildScoreUrl("2026-08-25"),
    "https://statsapi.mlb.com/api/v1/schedule?sportId=1&date=2026-08-25&hydrate=team,linescore");
  assert.equal(mlbStats.buildScoreUrl("20260825"), null);
  assert.equal(mlbStats.buildGameUrl("824233"), "https://www.mlb.com/gameday/824233");
  assert.equal(mlbStats.buildGameUrl(""), null);
  assert.deepEqual(mlbStats.TEAM_IDS_BY_STATS_ID, fixture.pairs);
  assert.equal(Object.keys(mlbStats.TEAM_IDS_BY_STATS_ID).length, 30);
  assert.equal(new Set(Object.values(mlbStats.TEAM_IDS_BY_STATS_ID)).size, 30);
});

test("MLB StatsAPI scheduled and final fixtures normalize canonical teams", () => {
  const scheduled = mlbStats.parseScoreResponse(readMlbStatsFixture("scheduled"));
  assert.equal(scheduled.errors.length, 0);
  assert.equal(scheduled.games.length, 1);
  assert.deepEqual(scheduled.games[0].awayTeam, {
    id: "mlb:30", league: "mlb", providerTeamId: "30", name: "Tampa Bay Rays",
    shortName: "Rays", abbreviation: "TB", primaryColor: null, logoUrl: null, link: null
  });
  assert.equal(scheduled.games[0].homeTeam.id, "mlb:6");
  assert.equal(scheduled.games[0].status, "scheduled");
  assert.equal(scheduled.games[0].awayScore, null);
  assert.equal(scheduled.games[0].link, "https://www.mlb.com/gameday/824233");

  const final = mlbStats.parseScoreResponse(readMlbStatsFixture("final"));
  assert.equal(final.errors.length, 0);
  assert.equal(final.games[0].status, "final");
  assert.equal(final.games[0].awayScore, 4);
  assert.equal(final.games[0].homeScore, 1);
  assert.equal(final.games[0].period, 9);
  assert.equal(final.games[0].statusDetail, "Final");
  assert.equal(final.games[0].venue, "Comerica Park");
});

test("MLB StatsAPI live and administrative states stay provider-neutral", () => {
  const live = mlbStats.parseScoreResponse(readMlbStatsFixture("live"));
  assert.equal(live.errors.length, 0);
  assert.equal(live.games[0].status, "live");
  assert.equal(live.games[0].period, 7);
  assert.equal(live.games[0].periodLabel, "Top 7th");
  assert.equal(live.games[0].awayScore, 3);

  const variants = mlbStats.parseScoreResponse(readMlbStatsFixture("status-variants"));
  assert.equal(variants.errors.length, 0);
  assert.deepEqual(variants.games.map((game) => game.status),
    ["postponed", "canceled", "final"]);
  assert.equal(variants.games[0].statusDetail, "Postponed");
  assert.equal(variants.games[1].statusDetail, "Cancelled");
  assert.equal(variants.games[2].statusDetail, "Final");
});

test("MLB StatsAPI accepts empty offseason slates and rejects malformed teams", () => {
  const empty = mlbStats.parseScoreResponse(readMlbStatsFixture("empty"));
  assert.deepEqual(empty, {games: [], errors: []});

  const malformed = mlbStats.parseScoreResponse(readMlbStatsFixture("malformed"));
  assert.equal(malformed.games.length, 0);
  assert.deepEqual(malformed.errors, [
    {index: "0:0", code: "invalid-game"},
    {index: "0:1", code: "invalid-game"}
  ]);

  const oversized = readMlbStatsFixture("scheduled");
  oversized.dates[0].games = Array.from({length: 257}, (_, index) => ({
    ...oversized.dates[0].games[0], gamePk: 900000 + index
  }));
  assert.deepEqual(mlbStats.parseScoreResponse(oversized), {
    games: [], errors: [{index: null, code: "too-many-events"}]
  });
});

test("ESPN team catalogs expose canonical identities without provider payloads", () => {
  assert.equal(espnTeams.listTeams("nfl").length, 32);
  assert.equal(espnTeams.listTeams("mlb").length, 30);
  assert.equal(espnTeams.listTeams("nba").length, 30);
  assert.equal(espnTeams.listTeams("college-football").length, 45);
  assert.equal(espnTeams.listTeams("eng.1").length, 20);
  assert.equal(espnTeams.listTeams("usa.1").length, 30);
  assert.equal(espnTeams.listTeams("mens-college-basketball").length, 50);
  assert.equal(espnTeams.listTeams("NFL").find((team) => team.abbreviation === "NE").id, "nfl:17");
  assert.equal(espnTeams.listTeams("MLB").find((team) => team.abbreviation === "BOS").id, "mlb:2");
  assert.equal(espnTeams.listTeams("NBA").find((team) => team.abbreviation === "BOS").id, "nba:2");
  assert.equal(espnTeams.listTeams("college-football").find((team) => team.abbreviation === "UNC").id,
    "college-football:153");
  assert.equal(espnTeams.listTeams("eng.1").find((team) => team.abbreviation === "ARS").id,
    "eng.1:359");
  assert.equal(espnTeams.listTeams("usa.1").find((team) => team.abbreviation === "MIA").id,
    "usa.1:20232");
  assert.equal(espnTeams.listTeams("mens-college-basketball").find((team) => team.abbreviation === "AMER").id,
    "mens-college-basketball:44");
  assert.equal(espnTeams.buildTeamCatalogUrl("mens-college-basketball"),
    "https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/teams");
  assert.equal(espnTeams.buildTeamCatalogUrl("ncaab"), null);
  assert.equal(espnTeams.listTeamsForLeagues(["nhl"])[0], undefined);
});

test("ESPN team catalogs isolate malformed and unknown provider records", () => {
  const nfl = espnTeams.parseTeamCatalogResponse(readEspnTeamFixture("nfl"), "nfl");
  assert.deepEqual(nfl.teams.map((team) => team.id), ["nfl:2", "nfl:17"]);
  assert.deepEqual(nfl.errors, [{index: 2, code: "invalid-team"}, {index: 3, code: "invalid-team"}]);
  const mlb = espnTeams.parseTeamCatalogResponse(readEspnTeamFixture("mlb"), "mlb");
  assert.deepEqual(mlb.teams.map((team) => team.id), ["mlb:2", "mlb:10"]);
  const nba = espnTeams.parseTeamCatalogResponse(readEspnTeamFixture("nba"), "nba");
  assert.deepEqual(nba.teams.map((team) => team.id), ["nba:2", "nba:13"]);
  const ncaaf = espnTeams.parseTeamCatalogResponse(
    readEspnTeamFixture("college-football"), "college-football");
  assert.deepEqual(ncaaf.teams.map((team) => team.id),
    ["college-football:153", "college-football:2628"]);
  assert.deepEqual(ncaaf.errors, [{index: 2, code: "invalid-team"}, {index: 4, code: "invalid-team"}]);
  const epl = espnTeams.parseTeamCatalogResponse(readEspnTeamFixture("eng.1"), "eng.1");
  assert.deepEqual(epl.teams.map((team) => team.id), ["eng.1:359", "eng.1:388", "eng.1:360", "eng.1:361"]);
  assert.deepEqual(epl.errors, [{index: 3, code: "invalid-team"}]);
  const mls = espnTeams.parseTeamCatalogResponse(readEspnTeamFixture("usa.1"), "usa.1");
  assert.deepEqual(mls.teams.map((team) => team.id), ["usa.1:183", "usa.1:20232", "usa.1:189"]);
  assert.deepEqual(mls.errors, [{index: 3, code: "invalid-team"}, {index: 4, code: "invalid-team"}]);
  const ncaab = espnTeams.parseTeamCatalogResponse(
    readEspnTeamFixture("mens-college-basketball"), "mens-college-basketball");
  assert.deepEqual(ncaab.teams.map((team) => team.id),
    ["mens-college-basketball:44", "mens-college-basketball:9"]);
  assert.deepEqual(ncaab.errors, [{index: 2, code: "invalid-team"}, {index: 4, code: "invalid-team"}]);
  assert.deepEqual(espnTeams.parseTeamCatalogResponse({}, "nba"), {
    teams: [], errors: [{code: "invalid-team-response"}]
  });
});

test("NHL team catalog is bounded to the current normalized roster", () => {
  const teams = nhlTeams.listTeams();
  assert.equal(teams.length, 32);
  assert.deepEqual(teams[0], {
    id: "nhl:24",
    league: "nhl",
    providerTeamId: "24",
    name: "Anaheim Ducks",
    shortName: "Anaheim Ducks",
    abbreviation: "ANA",
    primaryColor: null,
    logoUrl: "https://a.espncdn.com/i/teamlogos/nhl/500/ana.png",
    link: null
  });
  assert.equal(teams.some((team) => team.providerTeamId === "36"), false);
  assert.equal(teams.some((team) => team.providerTeamId === "68" && team.abbreviation === "UTA"), true);
});

test("NHL team discovery normalizes current records and skips history", () => {
  const result = nhlTeams.parseTeamCatalogResponse(readTeamFixture("teams"));
  assert.equal(result.teams.length, 4);
  assert.deepEqual(result.teams.map((team) => team.id), ["nhl:6", "nhl:13", "nhl:10", "nhl:68"]);
  assert.equal(result.teams.find((team) => team.id === "nhl:6").logoUrl,
    "https://a.espncdn.com/i/teamlogos/nhl/500/bos.png");
  assert.equal(result.errors.length, 0);
});

test("NHL reviewed rasters preserve canonical IDs across scores, schedules, standings and picker", () => {
  const fixture = readFixture("raster-logos");
  assert.equal(fixture.teams.length, 32);
  assert.equal(new Set(fixture.teams.map((team) => team.nhlId)).size, 32);
  const pickerTeams = nhlTeams.listTeams();
  fixture.teams.forEach(({nhlId, abbreviation, name, suffix}) => {
    const logo = "https://a.espncdn.com/i/teamlogos/nhl/500/" + suffix + ".png";
    const raw = {id: Number(nhlId), abbrev: abbreviation, name: {default: name}};
    const event = {...readRawFixture("live").games[0], awayTeam: raw};
    const score = nhl.parseScoreResponse({games: [event]}).games[0].awayTeam;
    const schedule = nhl.parseScheduleResponse({gameWeek: [{games: [event]}]}).games[0].awayTeam;
    const standing = nhl.normalizeStandingsEntry({teamAbbrev: abbreviation}).team;
    const discovered = nhlTeams.normalizeTeamRecord({id: Number(nhlId), triCode: abbreviation, fullName: name});
    const bundled = pickerTeams.find((team) => team.providerTeamId === nhlId);
    [score, schedule, standing, discovered, bundled].forEach((team) => {
      assert.equal(team.id, "nhl:" + nhlId);
      assert.equal(team.providerTeamId, nhlId);
      assert.equal(team.logoUrl, logo);
    });
  });
});

test("NHL raster selection ignores raw feed logos and keeps unmapped teams readable", () => {
  const policy = readFixture("raster-logo-policy");
  policy.untrustedFeedLogos.forEach((logo) => {
    const event = {...readRawFixture("live").games[0], awayTeam: {
      id: 68, abbrev: "BOS", name: {default: "Utah Mammoth"}, logo
    }};
    const score = nhl.parseGame(event).awayTeam;
    assert.equal(score.id, "nhl:68");
    assert.equal(score.logoUrl, "https://a.espncdn.com/i/teamlogos/nhl/500/utah.png");
    assert.equal(nhlTeams.normalizeTeamRecord({id: 68, triCode: "UTA", fullName: "Utah Mammoth",
      teamLogo: logo}).logoUrl, score.logoUrl);
  });
  policy.unmappedIds.forEach((id) => {
    const event = {...readRawFixture("live").games[0], awayTeam: {
      id, abbrev: "UTA", name: {default: "Unmapped team"}, logo: policy.acceptedHosts[0]
    }};
    const team = nhl.parseGame(event).awayTeam;
    assert.equal(team.name, "Unmapped team");
    assert.equal(team.abbreviation, "UTA");
    assert.equal(team.logoUrl, null);
    assert.equal(nhlTeams.normalizeTeamRecord({id, triCode: "UTA", fullName: "Unmapped team"}), null);
  });
  policy.malformedIds.forEach((id) => {
    const event = {...readRawFixture("live").games[0], awayTeam: {id}};
    assert.equal(nhl.parseGame(event), null);
    assert.equal(nhlTeams.normalizeTeamRecord({id, triCode: "UTA", fullName: "Malformed team"}), null);
  });
});

test("NHL raster URL host fixtures retain the existing Node admission boundary", () => {
  const policy = readFixture("raster-logo-policy");
  policy.acceptedHosts.forEach((url) => assert.equal(assetUrlPolicy.safeLogoUrl(url), url));
  policy.rejectedUrls.forEach((url) => assert.equal(assetUrlPolicy.safeLogoUrl(url), null));
});

test("NHL current standings query uses the local day across UTC midnight and DST", () => {
  readFixture("standings-query-dates").forEach(({timezone, instant, expected}) => {
    withTimezone(timezone, () => {
      const url = nhl.buildStandingsUrl(dateModel.localDateKey(new Date(instant)));
      assert.equal(url, "https://api-web.nhle.com/v1/standings/" + expected, timezone + ": " + instant);
    });
  });
});

test("NHL standings fixture projects conference order, canonical teams, and nulls", () => {
  assert.equal(nhl.buildStandingsUrl(), "https://api-web.nhle.com/v1/standings/now");
  assert.equal(nhl.STANDINGS_ENDPOINT, nhl.buildStandingsUrl());
  assert.equal(nhl.buildStandingsUrl("2026-08-24"),
    "https://api-web.nhle.com/v1/standings/2026-08-24");
  assert.equal(nhl.buildStandingsUrl("20260824"), null);

  const result = nhl.parseStandingsResponse(readNhlStandingsFixture());
  assert.deepEqual(result.groups.map((group) => group.label),
    ["Eastern Conference", "Western Conference"]);
  assert.deepEqual(result.rows.map((row) => row.team.id),
    ["nhl:12", "nhl:6", "nhl:21", "nhl:25"]);
  assert.deepEqual(result.groups.map((group) => group.rows.map((row) => row.rank)),
    [[1, 5], [1, 2]]);
  assert.equal(result.rows[0].ties, 7);
  assert.equal(result.rows[0].recordLabel, "53-22-7");
  assert.equal(result.rows[0].team.logoUrl,
    "https://a.espncdn.com/i/teamlogos/nhl/500/car.png");
  assert.equal(result.rows[1].team.id, "nhl:6");
  assert.equal(result.rows[1].team.name, null);
  assert.equal(result.rows[1].played, null);
  assert.equal(result.rows[1].wins, null);
  assert.equal(result.rows[1].points, null);
  assert.equal(result.rows[1].recordLabel, null);
  assert.equal(result.errors.length, 1);
  assert.deepEqual(result.errors[0], {index: 4, code: "invalid-standing-entry"});
  assert.equal(JSON.stringify(result).includes("teamLogo"), false);
});

test("NHL standings rejects malformed and empty payloads without inventing rows", () => {
  assert.deepEqual(nhl.parseStandingsResponse({standings: []}), {
    leagueId: "nhl", groups: [], rows: [], errors: []
  });
  assert.equal(nhl.parseStandingsResponse({}).errors[0].code,
    "invalid-standings-response");
  const mixed = nhl.parseStandingsResponse({standings: [
    {conferenceAbbrev: "E", conferenceName: "Eastern", conferenceSequence: 1,
      teamAbbrev: {default: "NOPE"}},
    {conferenceAbbrev: "E", conferenceName: "Eastern", conferenceSequence: 2,
      teamAbbrev: {default: "NYR"}, wins: "not-a-number"}
  ]});
  assert.equal(mixed.rows.length, 1);
  assert.equal(mixed.rows[0].team.id, "nhl:3");
  assert.equal(mixed.rows[0].wins, null);
  assert.equal(mixed.errors[0].code, "invalid-standing-entry");
});

test("malformed or missing team data fails safely", () => {
  const malformed = nhlTeams.parseTeamCatalogResponse(readTeamFixture("teams-malformed"));
  assert.deepEqual(malformed.teams.map((team) => team.id), ["nhl:6"]);
  assert.deepEqual(malformed.errors, [{index: 1, code: "invalid-team"}]);
  const missing = nhlTeams.parseTeamCatalogResponse(readTeamFixture("teams-missing"));
  assert.deepEqual(missing, {teams: [], errors: [{code: "invalid-team-response"}]});
});

test("keyboard cursor and activation bounds are deterministic", () => {
  assert.equal(pickerModel.clampCursor(0, -1, 3), 0);
  assert.equal(pickerModel.clampCursor(2, 1, 3), 2);
  assert.equal(pickerModel.clampCursor(1, -1, 3), 0);
  assert.equal(pickerModel.clampCursor(0, 1, 0), -1);
  const list = [{id: "nhl:6"}, {id: "nhl:13"}];
  assert.deepEqual(pickerModel.teamAt(list, 1), {id: "nhl:13"});
  assert.equal(pickerModel.teamAt(list, 2), null);
});

test("favorite team picker filters, chips, and selected-first ordering are deterministic", () => {
  const catalog = [
    {id: "nfl:2", league: "nfl", name: "Buffalo Bills", abbreviation: "BUF"},
    {id: "college-football:194", league: "college-football", name: "Ohio State Buckeyes", abbreviation: "OSU"},
    {id: "nfl:17", league: "nfl", name: "New England Patriots", abbreviation: "NE"},
    {id: "nhl:6", league: "nhl", name: "Boston Bruins", abbreviation: "BOS"}
  ];
  const favorites = ["nfl:17", "nhl:6"];
  assert.deepEqual(
    pickerModel.filterAndOrderTeams(catalog, "", "all", favorites).map((team) => team.id),
    ["nfl:17", "nhl:6", "nfl:2", "college-football:194"]
  );
  assert.deepEqual(
    pickerModel.filterAndOrderTeams(catalog, "ohio", "college-football", favorites)
      .map((team) => team.id),
    ["college-football:194"]
  );
  assert.deepEqual(
    pickerModel.filterAndOrderTeams(catalog, "buf", "nfl", favorites).map((team) => team.id),
    ["nfl:2"]
  );
  assert.equal(pickerModel.selectedCount(catalog, favorites), 2);
  assert.deepEqual(pickerModel.filterAndOrderTeams(catalog, "", "nba", favorites), []);
});

test("cross-league discovery matches league names and ranks direct hits first", () => {
  const discovery = readTeamPickerDiscoveryFixture();
  const leagues = discovery.leagues;

  // League display-name discovery returns whole bounded catalogs for that
  // league even when no team text contains the query.
  assert.deepEqual(
    pickerModel.filterAndOrderTeams(discovery.teams, "premier", "all", [], leagues)
      .map((team) => team.id),
    ["eng.1:357", "eng.1:364"]
  );
  assert.deepEqual(
    pickerModel.filterAndOrderTeams(discovery.teams, "ncaa football", "all", [], leagues)
      .map((team) => team.id),
    ["college-football:150", "college-football:194"]
  );
  // Without league metadata the same query stays a plain text search.
  assert.deepEqual(
    pickerModel.filterAndOrderTeams(discovery.teams, "premier", "all", []).map((t) => t.id),
    []
  );
  // A specific league chip still narrows discovery results.
  assert.deepEqual(
    pickerModel.filterAndOrderTeams(discovery.teams, "premier", "usa.1", [], leagues),
    []
  );

  // Direct hits rank above league-name matches inside one result list.
  const mixed = pickerModel.filterAndOrderTeams(
    discovery.teams, "boston", "all", [], leagues).map((team) => team.id);
  assert.deepEqual(mixed, ["nhl:6"]);

  // Exact abbreviation/id hits outrank prefix hits, which outrank substrings.
  const rankedCatalog = [
    {id: "x:2", league: "x", name: "New Boston FC", abbreviation: "NBF"},
    {id: "x:1", league: "x", name: "Boston Rockets", abbreviation: "BXR"},
    {id: "nhl:6", league: "nhl", name: "Boston Bruins", abbreviation: "BOS"}
  ];
  assert.deepEqual(
    pickerModel.filterAndOrderTeams(rankedCatalog, "bos", "all", []).map((t) => t.id),
    ["nhl:6", "x:1", "x:2"]
  );

  // The QML picker supplies league metadata so discovery works in the panel.
  assert.equal(readSource("components/TeamPicker.qml").includes(
    "root.teams, root.query, root.leagueFilter, root.favoriteIds, root.leagues)"), true);
});

test("discovery search input and result list stay bounded", () => {
  const discovery = readTeamPickerDiscoveryFixture();

  // The query is clamped before matching.
  const longQuery = "a".repeat(60) + "bruins";
  assert.equal(pickerModel.normalizeQuery(longQuery).length,
    discovery.bounds.maxQueryLength);
  assert.equal(pickerModel.MAX_QUERY_LENGTH, discovery.bounds.maxQueryLength);
  const clamped = longQuery.slice(0, discovery.bounds.maxQueryLength);
  assert.deepEqual(
    pickerModel.filterAndOrderTeams(discovery.teams, longQuery, "all", []),
    pickerModel.filterAndOrderTeams(discovery.teams, clamped, "all", [])
  );

  // Filler catalog larger than the result cap, all matching the query "fc".
  const filler = [];
  for (let i = 1; i <= discovery.fillerCount; i++) {
    filler.push({
      id: discovery.fillerTeam.id.replace("{n}", String(i)),
      league: discovery.fillerTeam.league,
      name: discovery.fillerTeam.name.replace("{n}", String(i)),
      shortName: discovery.fillerTeam.shortName.replace("{n}", String(i)),
      abbreviation: discovery.fillerTeam.abbreviation.replace("{n}", String(i))
    });
  }
  assert.equal(pickerModel.MAX_RESULTS, discovery.bounds.maxResults);

  // Empty queries keep browsing uncapped so no static catalog is hidden.
  assert.equal(pickerModel.filterAndOrderTeams(filler, "", "all", []).length,
    discovery.fillerCount);

  // Bounded search results are capped deterministically by the ranked order.
  // All filler teams share one match tier, so name then id decides the order.
  const capped = pickerModel.filterAndOrderTeams(filler, "fc", "all", []);
  const expected = filler.slice()
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    .slice(0, discovery.bounds.maxResults);
  assert.equal(capped.length, discovery.bounds.maxResults);
  assert.deepEqual(capped.map((team) => team.id), expected.map((team) => team.id));

  // Favorites survive the cap and stay at the top of the bounded results.
  const favoriteId = filler[discovery.fillerCount - 1].id;
  const withFavorite = pickerModel.filterAndOrderTeams(filler, "fc", "all", [favoriteId]);
  assert.equal(withFavorite.length, discovery.bounds.maxResults);
  assert.equal(withFavorite[0].id, favoriteId);
});

test("team IDs are canonical and preserve provider identity", () => {
  assert.equal(teams.canonicalTeamId("NHL", "bruins"), "nhl:bruins");
  const team = teams.normalizeTeam({
    league: "NHL",
    providerTeamId: "bruins",
    name: " Boston Bruins ",
    abbreviation: " BOS ",
    logoUrl: "not-a-url"
  });
  assert.deepEqual(team, {
    id: "nhl:bruins",
    league: "nhl",
    providerTeamId: "bruins",
    name: "Boston Bruins",
    shortName: null,
    abbreviation: "BOS",
    primaryColor: null,
    logoUrl: null,
    link: null
  });
  assert.equal(teams.normalizeTeam({ league: "nhl", providerTeamId: "" }), null);
  assert.equal(teams.normalizePrimaryColor(" BD3039 "), "#bd3039");
  assert.equal(teams.normalizePrimaryColor("not-a-color"), null);
  assert.equal(teams.createUnknownTeam("nhl", "bruins").name, null);
});

test("team logo URLs accept reviewed HTTPS hosts and preserve neutral fallbacks", () => {
  const fixture = readLogoUrlFixture();
  assert.deepEqual(Object.keys(assetUrlPolicy.REVIEWED_LOGO_HOSTS).sort(),
    ["a.espncdn.com", "assets.nhle.com"]);

  fixture.accepted.forEach((url, index) => {
    assert.equal(assetUrlPolicy.safeLogoUrl(url), url);
    const team = teams.normalizeTeam({league: "nhl", providerTeamId: String(index + 1),
      name: "Team", abbreviation: "T", logoUrl: url});
    assert.equal(team.logoUrl, url);
    const game = games.normalizeGame({league: "nhl", providerGameId: "logo-" + index,
      awayTeam: {league: "nhl", providerTeamId: String(index + 1), logoUrl: url},
      homeTeam: {league: "nhl", providerTeamId: String(index + 2), logoUrl: url}});
    assert.equal(game.awayTeam.logoUrl, url);
    assert.equal(game.homeTeam.logoUrl, url);
  });

  fixture.rejected.forEach(({label, url}, index) => {
    assert.equal(assetUrlPolicy.safeLogoUrl(url), null, label);
    const team = teams.normalizeTeam({league: "nhl", providerTeamId: "reject-" + index,
      name: "Team", abbreviation: "T", logoUrl: url});
    assert.equal(team.logoUrl, null, label);
    const game = games.normalizeGame({league: "nhl", providerGameId: "reject-" + index,
      awayTeam: {league: "nhl", providerTeamId: "reject-away-" + index, logoUrl: url},
      homeTeam: {league: "nhl", providerTeamId: "reject-home-" + index, logoUrl: url}});
    assert.equal(game.awayTeam.logoUrl, null, label);
    assert.equal(game.homeTeam.logoUrl, null, label);
  });

  const gameRow = readSource("components/GameRow.qml");
  const picker = readSource("components/TeamPicker.qml");
  assert.match(gameRow, /root\.imageStore\.sourceFor\(root\.game\.awayTeam\.logoUrl\)/);
  assert.match(gameRow, /visible: !logo\.visible/);
  assert.match(picker, /root\.imageStore\.sourceFor\(modelData\.logoUrl\)/);
  assert.match(picker, /visible: !logo\.visible \|\| logo\.status !== Image\.Ready/);
});

test("scheduled fixture normalizes without inventing scores", () => {
  const [game] = normalizeFixtureGames(readFixture("scheduled"));
  assert.equal(game.isValid, true);
  assert.equal(game.status, games.GAME_STATES.SCHEDULED);
  assert.equal(game.id, "nhl:20261007-bos-mtl");
  assert.equal(game.startTime, "2026-10-08T00:00:00.000Z");
  assert.equal(game.awayScore, null);
  assert.equal(game.homeScore, null);
  assert.equal(game.awayTeam.id, "nhl:bruins");
  assert.equal(game.homeTeam.id, "nhl:canadiens");
});

test("live and intermission fixtures retain status details", () => {
  const normalized = normalizeFixtureGames(readFixture("live"));
  assert.equal(normalized[0].status, games.GAME_STATES.LIVE);
  assert.equal(normalized[0].period, 2);
  assert.equal(normalized[0].clock, "08:42");
  assert.equal(normalized[1].status, games.GAME_STATES.INTERMISSION);
  assert.equal(normalized[1].period, 1);
  assert.equal(normalized[1].clock, null);
});

test("final fixture normalizes end time and scores", () => {
  const [game] = normalizeFixtureGames(readFixture("final"));
  assert.equal(game.status, games.GAME_STATES.FINAL);
  assert.equal(game.awayScore, 4);
  assert.equal(game.homeScore, 3);
  assert.equal(game.endTime, "2026-10-10T01:42:00.000Z");
});

test("postponed, canceled, and unknown states are provider-neutral", () => {
  assert.equal(games.normalizeState("postponed"), "postponed");
  assert.equal(games.normalizeState("cancelled"), "canceled");
  assert.equal(games.normalizeState("provider-added-state"), "unknown");
  assert.equal(games.normalizeState(undefined), "unknown");
});

test("pure transition sequences cover all required leagues and silent baselines", () => {
  const fixture = readTransitionFixture();
  const expected = [
    ["game-start", "score-change", "game-final"],
    ["game-start", "score-change", "game-final"],
    ["game-start", "score-change", "game-final"],
    ["game-start", "score-change", "game-final"]
  ];

  fixture.sequences.forEach((sequence, sequenceIndex) => {
    const normalized = sequence.snapshots.map((snapshot) => games.normalizeGame(snapshot));
    assert.equal(normalized[0].id, sequence.gameId);
    assert.deepEqual(transitions.detect(null, normalized[0]), []);
    assert.deepEqual(transitions.detect(undefined, normalized[0]), []);

    const actual = [];
    for (let i = 1; i < normalized.length; i++) {
      actual.push(...transitions.detect(normalized[i - 1], normalized[i]).map((event) => event.type));
    }
    assert.deepEqual(actual, expected[sequenceIndex], sequence.league);
  });
});

test("a first fetch that discovers an already-live or final game is silent", () => {
  const fixture = readTransitionFixture();
  [fixture.sequences[0].snapshots[1], fixture.sequences[0].snapshots[4]].forEach((snapshot) => {
    assert.deepEqual(transitions.detect(null, games.normalizeGame(snapshot)), []);
  });
});

test("final transition coalesces an unseen score change", () => {
  const fixture = readTransitionFixture();
  const sequence = fixture.sequences[0].snapshots.map((snapshot) => games.normalizeGame(snapshot));
  const events = transitions.detect(sequence[3], sequence[4]);
  assert.deepEqual(events.map((event) => event.type), ["game-final"]);
  assert.deepEqual(events[0], {
    type: "game-final",
    gameId: "nhl:m6-nhl",
    league: "nhl",
    previousStatus: "intermission",
    currentStatus: "final",
    previousAwayScore: 1,
    previousHomeScore: 0,
    awayScore: 2,
    homeScore: 0
  });
});

test("corrections are observable score changes but repeated payloads are silent", () => {
  const fixture = readTransitionFixture();
  const normalized = fixture.correction.map((snapshot) => games.normalizeGame(snapshot));
  assert.deepEqual(transitions.detect(normalized[0], normalized[1]).map((event) => event.type), ["score-change"]);
  assert.deepEqual(transitions.detect(normalized[1], normalized[2]), []);
});

test("unknown, malformed, mismatched, and sibling games never create false transitions", () => {
  const fixture = readTransitionFixture();
  const normalized = fixture.sequences[0].snapshots.map((snapshot) => games.normalizeGame(snapshot));
  const unknown = games.normalizeGame({
    league: "nhl", providerGameId: "m6-nhl", status: "provider-added-state", awayScore: 2, homeScore: 0
  });
  const malformed = games.normalizeGame({league: "nhl", status: "live", awayScore: 2, homeScore: 0});
  const other = games.normalizeGame({
    league: "nhl", providerGameId: "m6-other", status: "live", awayScore: 2, homeScore: 0
  });

  assert.deepEqual(transitions.detect(normalized[2], unknown), []);
  assert.deepEqual(transitions.detect(normalized[2], malformed), []);
  assert.deepEqual(transitions.detect(normalized[2], other), []);
  assert.deepEqual(transitions.detectGames([normalized[2]], [other, normalized[4], normalized[4]]).map((event) => event.gameId), ["nhl:m6-nhl"]);
  assert.equal(transitions.isUsableGame(unknown), false);
  assert.equal(transitions.isUsableGame(malformed), false);
});

test("persistent dedupe fingerprints duplicate transition events", () => {
  const fixture = readDedupeFixture();
  const first = transitionDedupe.acceptEvents(
    transitionDedupe.createDefaults(),
    fixture.events.concat(fixture.events),
    fixture.now
  );

  assert.deepEqual(first.events.map((event) => event.type), [
    "game-start", "score-change", "game-final"
  ]);
  assert.deepEqual(first.state.fingerprints.map((entry) => entry.fingerprint), [
    "nhl:m6-2:final",
    "nhl:m6-2:score:1:0",
    "nhl:m6-2:start"
  ]);

  const replay = transitionDedupe.acceptEvents(first.state, fixture.events, fixture.now + 1);
  assert.deepEqual(replay.events, []);
  assert.equal(replay.state.fingerprints.length, 3);
});

test("persisted dedupe state survives a state-file reload without replay", () => {
  const fixture = readDedupeFixture();
  const accepted = transitionDedupe.acceptEvents(
    transitionDedupe.createDefaults(), fixture.events, fixture.now
  );
  const persisted = stateModel.createState(settingsModel.createDefaults(), accepted.state,
    settingsModel, transitionDedupe, fixture.now);
  const loaded = stateModel.parseStateText(JSON.stringify(persisted), fixture.now + 1);

  assert.equal(loaded.status, "valid");
  assert.equal(loaded.recovered, false);
  assert.deepEqual(loaded.transitionDedupe, accepted.state);
  assert.deepEqual(
    transitionDedupe.acceptEvents(loaded.transitionDedupe, fixture.events, fixture.now + 1).events,
    []
  );
});

test("dedupe pruning is deterministic by age and count", () => {
  const fixture = readDedupeFixture();
  const result = transitionDedupe.normalizeState({
    schemaVersion: 1,
    fingerprints: fixture.pruning.entries
  }, fixture.pruning.now, fixture.pruning);

  assert.deepEqual(result.state.fingerprints, [
    {fingerprint: "nhl:first", seenAt: 901},
    {fingerprint: "nhl:second", seenAt: 950},
    {fingerprint: "nhl:latest", seenAt: 1000}
  ]);
  assert.equal(result.changed, true);

  const bounded = transitionDedupe.acceptEvents(transitionDedupe.createDefaults(), [
    {type: "game-start", gameId: "nhl:a"},
    {type: "game-start", gameId: "nhl:b"},
    {type: "game-start", gameId: "nhl:c"},
    {type: "game-start", gameId: "nhl:d"}
  ], 1000, {maxFingerprints: 3, maxAgeMs: 1000});
  assert.equal(bounded.state.fingerprints.length, 3);
  assert.deepEqual(bounded.state.fingerprints.map((entry) => entry.fingerprint), [
    "nhl:b:start", "nhl:c:start", "nhl:d:start"
  ]);
  assert.equal(transitionDedupe.acceptEvents(bounded.state, [
    {type: "game-start", gameId: "nhl:a"}
  ], 1000, {maxFingerprints: 3, maxAgeMs: 1000}).events.length, 1);
});

test("missing or corrupt persisted dedupe state recovers to safe defaults", () => {
  const fixture = readDedupeFixture();
  const missing = stateModel.parseStateText("", fixture.now);
  assert.equal(missing.status, "missing");
  assert.deepEqual(missing.transitionDedupe, transitionDedupe.createDefaults());

  const legacy = stateModel.parseStateText(JSON.stringify(settingsModel.createDefaults()), fixture.now);
  assert.equal(legacy.recovered, true);
  assert.equal(legacy.needsWrite, true);
  assert.deepEqual(legacy.transitionDedupe, transitionDedupe.createDefaults());

  const corrupt = stateModel.parseStateText(JSON.stringify({
    schemaVersion: 1,
    enabledLeagues: ["nhl"],
    favoriteTeamIds: [],
    notifications: settingsModel.createDefaults().notifications,
    transitionDedupe: {schemaVersion: 1, fingerprints: ["not-an-entry"]}
  }), fixture.now);
  assert.equal(corrupt.recovered, true);
  assert.equal(corrupt.needsWrite, true);
  assert.deepEqual(corrupt.transitionDedupe, transitionDedupe.createDefaults());
  assert.deepEqual(transitionDedupe.acceptEvents(corrupt.transitionDedupe, fixture.events, fixture.now).events,
    fixture.events);
});

test("future state schemas stay opaque and never request a destructive write", () => {
  const fixture = readSettingsSchemaFixture();
  const future = stateModel.parseStateText(fixture.futureWithExtraFields, 1700000000000,
    settingsModel, transitionDedupe);
  assert.equal(future.status, "unsupported-schema");
  assert.equal(future.recovered, true);
  assert.equal(future.needsWrite, false);
  assert.equal(future.preservedRawText, fixture.futureWithExtraFields);
  assert.deepEqual(future.settings, settingsModel.createDefaults());
  assert.deepEqual(future.transitionDedupe, transitionDedupe.createDefaults());
  assert.equal(JSON.stringify(future.settings).includes("futurePreference"), false);

  const malformedFuture = stateModel.parseStateText(fixture.futureMalformed, 1700000000000,
    settingsModel, transitionDedupe);
  assert.equal(malformedFuture.status, "unsupported-schema");
  assert.equal(malformedFuture.needsWrite, false);
  assert.equal(malformedFuture.preservedRawText, fixture.futureMalformed);
  assert.deepEqual(malformedFuture.settings, settingsModel.createDefaults());

  const settingsFuture = settingsModel.parseSettingsText(fixture.futureWithExtraFields);
  assert.equal(settingsFuture.status, "unsupported-schema");
  assert.equal(settingsFuture.needsWrite, false);
  assert.equal(settingsFuture.preservedRawText, fixture.futureWithExtraFields);

  const schema1 = stateModel.parseStateText(fixture.schema1, 1700000000000,
    settingsModel, transitionDedupe);
  assert.equal(schema1.status, "field-recovered");
  assert.equal(schema1.needsWrite, true);
  assert.equal(schema1.preservedRawText, "");

  const corrupt = stateModel.parseStateText(fixture.corrupt, 1700000000000,
    settingsModel, transitionDedupe);
  assert.equal(corrupt.status, "invalid-json");
  assert.equal(corrupt.needsWrite, true);
  assert.equal(corrupt.preservedRawText, "");
});

test("loading persisted state never creates a first-load transition", () => {
  const transitionsFixture = readTransitionFixture();
  const live = games.normalizeGame(transitionsFixture.sequences[0].snapshots[1]);
  const firstFetchEvents = transitions.detect(null, live);
  const loaded = stateModel.parseStateText("", 1700000000000);

  assert.deepEqual(firstFetchEvents, []);
  assert.deepEqual(
    transitionDedupe.acceptEvents(loaded.transitionDedupe, firstFetchEvents, 1700000000000).events,
    []
  );
});

test("notification delivery gates favorites and global/event preferences", () => {
  const fixture = readNotificationFixture();
  const favorite = games.normalizeGame(fixture.favoriteGame);
  const other = games.normalizeGame(fixture.otherGame);
  const [start, scoreChange, final, otherScore] = fixture.events;
  const all = [start, scoreChange, final, otherScore];

  assert.deepEqual(
    notificationModel.buildDeliveries(all, [favorite, other], fixture.favoriteSettings)
      .map((delivery) => delivery.event.type),
    ["game-start", "score-change", "game-final"]
  );

  [
    ["gameStart", start],
    ["scoreChange", scoreChange],
    ["gameFinal", final]
  ].forEach(([key, event]) => {
    const disabled = JSON.parse(JSON.stringify(fixture.favoriteSettings));
    disabled.notifications[key] = false;
    assert.deepEqual(notificationModel.buildDeliveries([event], [favorite], disabled), []);
  });

  const globallyDisabled = JSON.parse(JSON.stringify(fixture.favoriteSettings));
  globallyDisabled.notifications.enabled = false;
  assert.deepEqual(notificationModel.buildDeliveries(all, [favorite, other], globallyDisabled), []);
});

test("W2 admits active watched games without duplicating favorite delivery", () => {
  const fixture = readW2NotificationFixture();
  const now = Date.parse(fixture.now);
  const settings = {...fixture.settings, favoriteTeamIds: []};
  const watchOnly = games.normalizeGame(fixture.watchOnly);
  const event = {type: "score-change", gameId: watchOnly.id,
    awayScore: 2, homeScore: 1};
  const active = [fixture.activeWatch];
  assert.equal(notificationModel.isAdmittedGame(watchOnly, settings, active, now), true);
  assert.equal(notificationModel.buildDeliveries([event], [watchOnly], settings, active, now).length, 1);

  const favoriteSettings = {...fixture.settings};
  const favoriteGame = games.normalizeGame({...fixture.watchOnly,
    providerGameId: "w2-favorite-and-watch", awayTeam: {
      ...fixture.watchOnly.awayTeam, id: "nhl:6", providerTeamId: "6"
    }});
  const overlapWatch = {...fixture.activeWatch, gameId: favoriteGame.id,
    providerGameId: favoriteGame.providerGameId};
  assert.equal(notificationModel.buildDeliveries([{
    type: "score-change", gameId: favoriteGame.id, awayScore: 2, homeScore: 1
  }], [favoriteGame], favoriteSettings, [overlapWatch], now).length, 1);
});

test("W2 removes watch-only admission for removed, expired, or malformed watches", () => {
  const fixture = readW2NotificationFixture();
  const now = Date.parse(fixture.now);
  const game = games.normalizeGame(fixture.watchOnly);
  const settings = {...fixture.settings, favoriteTeamIds: []};
  assert.equal(notificationModel.isAdmittedGame(game, settings, [], now), false);
  assert.equal(notificationModel.isAdmittedGame(game, settings, [fixture.expiredWatch], now), false);
  assert.equal(notificationModel.isAdmittedGame(game, settings, [fixture.malformedWatch], now), false);
  assert.equal(notificationModel.isAdmittedGame(game, settings, [fixture.activeWatch], now), true);
  const disabled = {...settings, notifications: {...settings.notifications, enabled: false}};
  assert.equal(notificationModel.buildDeliveries([{
    type: "score-change", gameId: game.id, awayScore: 2, homeScore: 1
  }], [game], disabled, [fixture.activeWatch], now).length, 0);

  const reloaded = stateModel.parseStateText(JSON.stringify({
    schemaVersion: 1, enabledLeagues: ["nhl"], favoriteTeamIds: [],
    notifications: fixture.settings.notifications, transitionDedupe: {schemaVersion: 1, fingerprints: []},
    watchedGames: [fixture.activeWatch]
  }), now, settingsModel, transitionDedupe, watchPolicy);
  assert.equal(notificationModel.isAdmittedGame(game, reloaded.settings,
    reloaded.watchedGames, now), true);
  assert.equal(readSource("services/NotificationService.qml").includes("CalendarFetch"), false);
});

test("notification argv and sport-neutral score/status text are deterministic", () => {
  const fixture = readNotificationFixture();
  const game = games.normalizeGame(fixture.favoriteGame);
  const delivery = notificationModel.buildDelivery(fixture.events[1], game);
  const started = notificationModel.buildDelivery(fixture.events[0], game);
  const finalGame = games.normalizeGame(fixture.scorePlusFinal.current);
  const finalized = notificationModel.buildDelivery(fixture.events[2], finalGame);
  assert.deepEqual(delivery.argv, fixture.expectedScoreArgv);
  assert.equal(started.headline, "Sportray · Game started");
  assert.equal(finalized.headline, "Sportray · Final");
  assert.equal(finalized.description, "BOS 4–2 TOR · Final");
  assert.equal(delivery.description.includes("BOS 3–2 TOR"), true);
  assert.equal(delivery.description.includes("2nd · 08:42"), true);
  assert.equal(delivery.description.includes("goal"), false);
  assert.equal(delivery.description.includes("touchdown"), false);
  assert.equal(delivery.description.includes("home run"), false);
});

test("provider notification text cannot become helper options", () => {
  const fixture = readNotificationFixture();
  const game = games.normalizeGame(fixture.favoriteGame);
  game.awayTeam.abbreviation = "--hint=string:omarchy-exec:touch /tmp/should-not-run";
  game.homeTeam.abbreviation = "\u0000 Knicks; echo injected";
  game.periodLabel = "--app-name injected";
  game.clock = "a".repeat(300);

  const delivery = notificationModel.buildDelivery(fixture.events[1], game);
  assert.equal(delivery.description.startsWith("· --hint="), true);
  assert.equal(delivery.description.includes("\u0000"), false);
  assert.equal(delivery.description.length <= 320, true);
  assert.equal(delivery.argv[14], delivery.description);
  assert.deepEqual(delivery.argv.slice(15), ["0", "1", "urgency", "y", "1", "-1"]);
  assert.equal(delivery.argv.includes("--hint=string:omarchy-exec:touch /tmp/should-not-run"), false);
  assert.deepEqual(delivery.argv.slice(0, 5), ["/usr/bin/busctl", "--user", "--timeout=5s", "--", "call"]);
});

test("provider notification markup, controls, and bidi text are plain before helper argv", () => {
  const fixture = JSON.parse(fs.readFileSync(
    path.join(root, "fixtures/notifications/s1-security.json"), "utf8"));
  const base = readNotificationFixture();
  const game = games.normalizeGame(base.favoriteGame);
  game.awayTeam.abbreviation = fixture.awayAbbreviation;
  game.homeTeam.abbreviation = fixture.homeAbbreviation;
  game.periodLabel = fixture.periodLabel;
  game.clock = fixture.clock;

  const delivery = notificationModel.buildDelivery(base.events[1], game);
  const helperText = delivery.argv.slice(13, 15).join(" ");
  assert.equal(delivery.description, "img src='https://attacker.invalid/leak' --AWAY 3–2 HOME scriptalert(1)/script · b2nd/b remaining · 08:42 svg/");
  assert.equal(/[<>&\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/.test(helperText), false);
  assert.deepEqual(delivery.argv.slice(0, 4), [
    "/usr/bin/busctl", "--user", "--timeout=5s", "--"
  ]);
});

test("notification preview uses the real helper boundary without preferences", () => {
  const preview = notificationModel.buildTestDelivery();
  assert.deepEqual(preview.argv.slice(13, 15), [
    "Sportray · Test notification",
    "Alerts are working. This is a preview from Sportray."
  ]);
  assert.equal(preview.headline, "Sportray · Test notification");
  assert.equal(readSource("services/NotificationService.qml").includes(
    "function sendTestNotification()"), true);
  assert.equal(readSource("components/SettingsView.qml").includes(
    "Send test notification"), true);
});

test("notification dedupe suppresses accepted deliveries after state reload", () => {
  const fixture = readNotificationFixture();
  const game = games.normalizeGame(fixture.favoriteGame);
  const delivery = notificationModel.buildDelivery(fixture.events[1], game);
  const accepted = transitionDedupe.acceptEvents(
    transitionDedupe.createDefaults(), [delivery.event], fixture.now
  );
  const persisted = stateModel.createState(settingsModel.createDefaults(), accepted.state,
    settingsModel, transitionDedupe, fixture.now);
  const loaded = stateModel.parseStateText(JSON.stringify(persisted), fixture.now + 1);
  const replay = transitionDedupe.acceptEvents(loaded.transitionDedupe, [delivery.event], fixture.now + 1);
  assert.equal(accepted.events.length, 1);
  assert.equal(replay.events.length, 0);
});

test("score-plus-final transition produces one final notification", () => {
  const fixture = readNotificationFixture();
  const previous = games.normalizeGame(fixture.scorePlusFinal.previous);
  const current = games.normalizeGame(fixture.scorePlusFinal.current);
  const events = transitions.detect(previous, current);
  assert.deepEqual(events.map((event) => event.type), ["game-final"]);
  const deliveries = notificationModel.buildDeliveries(
    events, [current], fixture.favoriteSettings
  );
  assert.deepEqual(deliveries.map((delivery) => delivery.headline), ["Sportray · Final"]);
});

test("notification helper failure is represented safely without throwing", () => {
  assert.deepEqual(notificationModel.helperOutcome(0, 0), {
    ok: true, exitCode: 0, exitStatus: 0
  });
  assert.deepEqual(notificationModel.helperOutcome(1, 1), {
    ok: false, exitCode: 1, exitStatus: 1
  });
  assert.doesNotThrow(() => notificationModel.helperOutcome(undefined, undefined));
  assert.equal(readSource("services/NotificationService.qml").includes(
    "Sportray notification helper failed"), true);
});

test("pregame reminders admit only opted-in favorite games in the bounded local-date window", () => {
  const fixture = readPregameReminderFixture();
  const normalized = fixture.games.map((game) => games.normalizeGame(game));
  const now = Date.parse(fixture.now);
  const events = pregameReminder.eligibleEvents(
    normalized, fixture.settings, now, fixture.todayDateKey);
  assert.deepEqual(events, [fixture.expectedEvent]);

  const delivery = notificationModel.buildDelivery(events[0], normalized[0]);
  assert.deepEqual(delivery.argv, fixture.expectedArgv);
  assert.equal(delivery.description.includes("nhl:m6-5-eligible"), false);
  assert.equal(delivery.description.length <= 320, true);

  const disabled = JSON.parse(JSON.stringify(fixture.settings));
  disabled.notifications.pregameReminder = false;
  assert.deepEqual(pregameReminder.eligibleEvents(normalized, disabled, now,
    fixture.todayDateKey), []);
});

test("pregame reminder lead time keeps the legacy default and honors each selected boundary", () => {
  const fixture = readPregameReminderFixture();
  const settings = fixture.settings;
  const game = games.normalizeGame(fixture.games[0]);
  const now = new Date(2026, 9, 8, 12).getTime();
  const minute = 60000;
  const eligible = (minutes, prefs) => pregameReminder.eligibleEvents(
    [{...game, startTime: new Date(now + minutes * minute).toISOString()}], prefs, now, "2026-10-08"
  );
  const configured = (value) => ({...settings, notifications: {
    ...settings.notifications, pregameReminderLeadMinutes: value
  }});

  assert.deepEqual(settingsModel.PREGAME_REMINDER_LEAD_OPTIONS, [15, 30, 60]);
  assert.equal(settingsModel.pregameReminderLeadMinutes(settings), 30);
  assert.equal(eligible(30, settings).length, 1);
  assert.equal(eligible(30.001, settings).length, 0);
  for (const minutes of settingsModel.PREGAME_REMINDER_LEAD_OPTIONS) {
    const prefs = settingsModel.normalizeSettings(configured(minutes)).settings;
    assert.equal(settingsModel.pregameReminderLeadMinutes(prefs), minutes);
    assert.equal(eligible(minutes, prefs)[0].remainingMs, minutes * minute);
    assert.equal(eligible(minutes + 0.001, prefs).length, 0);
    assert.equal(eligible(0, prefs).length, 0);
  }
  for (const invalid of ["60", null, NaN, Infinity, 0, -15, 45, 30.5]) {
    const result = settingsModel.normalizeSettings(configured(invalid));
    assert.equal(result.invalidFields.includes("notifications.pregameReminderLeadMinutes"), true);
    assert.equal(result.settings.notifications.pregameReminderLeadMinutes, undefined);
    assert.equal(eligible(45, configured(invalid)).length, 0);
    assert.equal(eligible(30, configured(invalid)).length, 1);
  }

  const firstEvent = eligible(45, configured(60))[0];
  const laterEvent = eligible(15, configured(15))[0];
  const first = transitionDedupe.acceptEvents(transitionDedupe.createDefaults(), [firstEvent], now);
  const later = transitionDedupe.acceptEvents(first.state, [laterEvent], now + 30 * minute);
  assert.equal(first.events.length, 1);
  assert.equal(later.events.length, 0, "Changing the lead time must not admit another reminder");
});

test("W2 extends pregame and close admission to active watches only", () => {
  const fixture = readW2NotificationFixture();
  const now = Date.parse(fixture.now);
  const watchGame = games.normalizeGame({...fixture.watchOnly,
    status: "scheduled", startTime: "2026-10-08T14:15:00Z"});
  const settings = {...fixture.settings, favoriteTeamIds: []};
  const watch = {...fixture.activeWatch, startTime: watchGame.startTime};
  const reminders = pregameReminder.eligibleEvents([watchGame], settings, now,
    "2026-10-08", [watch]);
  assert.equal(reminders.length, 1);
  assert.equal(pregameReminder.eligibleEvents([watchGame], settings, now,
    "2026-10-08", [fixture.expiredWatch]).length, 0);

  const previous = games.normalizeGame({...fixture.watchOnly, awayScore: 2, homeScore: 0});
  const current = games.normalizeGame({...fixture.watchOnly, awayScore: 2, homeScore: 1});
  assert.equal(closeGame.eligibleEvents([previous], [current], settings,
    "2026-10-08", [fixture.activeWatch], now).length, 1);
  assert.equal(closeGame.eligibleEvents([previous], [current], settings,
    "2026-10-08", []).length, 0);
});

test("pregame reminder fingerprints use the existing persisted transition dedupe", () => {
  const fixture = readPregameReminderFixture();
  const event = fixture.expectedEvent;
  assert.equal(notificationModel.eventKey(event), "nhl:m6-5-eligible:pregame");
  assert.equal(transitionDedupe.fingerprintForEvent(event), "nhl:m6-5-eligible:pregame");

  const first = transitionDedupe.acceptEvents(
    transitionDedupe.createDefaults(), [event], Date.parse(fixture.now));
  const persisted = stateModel.createState(settingsModel.createDefaults(), first.state,
    settingsModel, transitionDedupe, Date.parse(fixture.now));
  const loaded = stateModel.parseStateText(JSON.stringify(persisted), Date.parse(fixture.now) + 1,
    settingsModel, transitionDedupe);
  const replay = transitionDedupe.acceptEvents(loaded.transitionDedupe, [event],
    Date.parse(fixture.now) + 1);
  assert.equal(first.events.length, 1);
  assert.equal(replay.events.length, 0);
});

test("close-game policy admits only an opted-in favorite entering a one-score margin", () => {
  const fixture = readCloseGameFixture();
  const previous = games.normalizeGame(fixture.eligible.previous);
  const current = games.normalizeGame(fixture.eligible.current);
  const settings = settingsModel.normalizeSettings({
    schemaVersion: 1,
    enabledLeagues: ["nhl"],
    favoriteTeamIds: fixture.settings.favoriteTeamIds,
    notifications: fixture.settings.notifications
  }).settings;
  const events = closeGame.eligibleEvents([previous], [current], settings,
    fixture.todayDateKey);
  assert.deepEqual(events, [fixture.expectedEvent]);

  const delivery = notificationModel.buildDelivery(events[0], current);
  assert.deepEqual(delivery.argv, fixture.expectedArgv);
  assert.equal(delivery.description.includes("nhl:m6-6-eligible"), false);
  assert.equal(delivery.description.length <= 320, true);

  const disabled = settingsModel.normalizeSettings({
    schemaVersion: 1,
    enabledLeagues: ["nhl"],
    favoriteTeamIds: fixture.disabled.favoriteTeamIds,
    notifications: fixture.disabled.notifications
  }).settings;
  assert.deepEqual(closeGame.eligibleEvents([previous], [current], disabled,
    fixture.todayDateKey), []);

  const nonFavorite = games.normalizeGame(fixture.nonFavorite);
  assert.deepEqual(closeGame.eligibleEvents([], [nonFavorite], settings,
    fixture.todayDateKey), []);

  const notApplicable = fixture.notApplicable.map((game) => games.normalizeGame(game));
  assert.deepEqual(closeGame.eligibleEvents([], notApplicable, settings,
    fixture.todayDateKey), []);
});

test("close-game alerts use one persisted fingerprint across reloads", () => {
  const fixture = readCloseGameFixture();
  const event = fixture.expectedEvent;
  assert.equal(notificationModel.eventKey(event), "nhl:m6-6-eligible:close");
  assert.equal(transitionDedupe.fingerprintForEvent(event), "nhl:m6-6-eligible:close");

  const now = Date.parse("2026-10-10T23:31:00Z");
  const first = transitionDedupe.acceptEvents(
    transitionDedupe.createDefaults(), [event], now);
  const persisted = stateModel.createState(settingsModel.createDefaults(), first.state,
    settingsModel, transitionDedupe, now);
  const loaded = stateModel.parseStateText(JSON.stringify(persisted), now + 1,
    settingsModel, transitionDedupe);
  const replay = transitionDedupe.acceptEvents(loaded.transitionDedupe, [event], now + 1);
  assert.equal(first.events.length, 1);
  assert.equal(replay.events.length, 0);
});

test("panel explicitly refreshes derived presentation on settings changes", () => {
  const source = readSource("Panel.qml");
  assert.equal(source.includes("property int presentationRevision: 0"), true);
  assert.equal(source.includes("function copyStringList(value, fallback)"), true);
  assert.equal(source.includes("root.copyStringList(root.settingsStore"), true);
  assert.equal(source.includes("target: root.settingsStore"), true);
  assert.equal(source.includes("function onSettingsChanged()"), true);
  assert.equal(source.includes("FavoritePresentation.isFavoriteGame, root.followedLeagueIds"), true);
});

test("panel keeps the host settings property and injects its distinct settings store", () => {
  const fixture = readSettingsBoundaryFixture();
  const panel = readSource("Panel.qml");
  const barWidget = readSource("BarWidget.qml");

  assert.equal((panel.match(new RegExp(fixture.panel.declaration, "g")) || []).length, 1);
  assert.equal((panel.match(new RegExp(fixture.panel.forbiddenDeclaration, "g")) || []).length, 0);
  fixture.panel.consumerTokens.forEach((token) => assert.equal(panel.includes(token), true));
  fixture.barWidget.consumerTokens.forEach((token) => assert.equal(barWidget.includes(token), true));
  assert.equal((panel.match(/\broot\.settings\b/g) || []).length, 0);
  assert.equal((barWidget.match(/target\.settings\b/g) || []).length, 0);
  assert.equal(panel.includes("readonly property var notificationService: root.service"), true);
  assert.equal(panel.includes("notificationService: root.notificationService"), true);
  assert.equal(readSource("services/SportrayService.qml").includes(
    "readonly property var notificationService: notificationServiceImpl"), true);
});

test("settings are unified behind one hub with a deep-linkable favorite destination", () => {
  const panel = readSource("Panel.qml");
  const hub = readSource("components/SettingsHub.qml");
  const picker = readSource("components/TeamPicker.qml");
  assert.equal(panel.includes('id: settingsButton'), true);
  assert.equal(panel.includes('SettingsHub {'), true);
  assert.equal(panel.includes('root.openUtility("teams")'), true);
  assert.equal(panel.includes("property bool pickerOpen"), false);
  assert.equal(hub.includes('"Sports & leagues"'), true);
  assert.equal(hub.includes('"Favorite teams"'), true);
  assert.equal(hub.includes('"Notifications"'), true);
  assert.equal(hub.includes("id: sectionTabs"), true);
  assert.equal(hub.includes("id: sectionTabBlock"), true);
  assert.equal(hub.includes("radius: 0"), true);
  assert.equal(hub.includes("Accessible.role: Accessible.PageTab"), true);
  assert.equal(hub.includes("y: sectionTabs.height"), true);
  assert.equal(hub.includes("selected: root.destination === modelData.id"), true);
  assert.match(hub, /PresentationTokens \{ id: visual \}/);
  assert.match(hub, /color: root\.destination === tabButton\.modelData\.id \? visual\.accent : "transparent"/);
  assert.match(hub, /color: visual\.line/);
  assert.equal(hub.includes("function reset(destination)"), true);
  assert.equal(readSource("components/SportsSettings.qml").includes('text: "Sports & leagues"'), false);
  assert.equal(readSource("components/TeamPicker.qml").includes('text: "Favorite teams"'), false);
  assert.equal(readSource("components/SettingsView.qml").includes('text: "Notification preferences"'), false);
  assert.equal(readSource("components/SportsSettings.qml").includes('text: "Enable the scoreboards you want in the sport chooser."'), false);
  assert.match(picker, /text: root\.selectedCount \+ " selected(?: · selected teams stay at the top)?"/);
  assert.equal(readSource("components/SettingsView.qml").includes('text: "Alerts for your favorite teams and watched games."'), true);
  assert.equal(picker.includes("filterAndOrderTeams"), true);
  assert.equal(picker.includes("ListView"), true);
  assert.equal(picker.includes("logo.status"), true);
  assert.match(picker, /onVisibleChanged:[\s\S]*?if \(!root\.visible\) \{[\s\S]*?searchInput\.focus = false/);
});

test("U2.4 keeps semantic icons local and maps every active league", () => {
  const expected = {
    following: "neutral",
    nhl: "hockey",
    nfl: "football",
    mlb: "baseball",
    nba: "basketball",
    "college-football": "football",
    "eng.1": "soccerField",
    "usa.1": "soccerField",
    "mens-college-basketball": "basketball"
  };
  Object.entries(expected).forEach(([league, iconName]) => {
    assert.equal(iconography.iconNameForLeague(league), iconName, league);
    assert.equal(iconography.glyph(iconName).length > 0, true, iconName);
    assert.equal(iconography.fallback(iconName).length > 0, true, iconName);
  });
  assert.equal(iconography.glyph("soccerField").codePointAt(0), 0xf04b8);
  assert.equal(iconography.glyph("neutral").codePointAt(0), 0xf0a1d);
  assert.equal(iconography.glyph("undo").codePointAt(0), 0xf054c);
  assert.equal(iconography.glyph("calendar").codePointAt(0), 0xf00ed);
  assert.equal(iconography.displayText("settings", "JetBrainsMono Nerd Font").length > 0, true);
  assert.equal(iconography.displayText("settings", "monospace").codePointAt(0), 0xf0493);
  assert.equal(iconography.displayText("settings", "Sans").includes("[ ]"), true);

  assert.equal(presentation.isLiveFavoriteState({kind: "neutral", game: null}), false);
  assert.equal(presentation.isLiveFavoriteState({kind: "live-favorite", game: {}}), true);
  assert.equal(presentation.isLiveFavoriteState({kind: "live-favorite-count", count: 2}), true);
  assert.equal(presentation.isLiveFavoriteState({kind: "live-favorite-count", count: 0}), false);

  const panel = readSource("Panel.qml");
  const hub = readSource("components/SettingsHub.qml");
  const picker = readSource("components/TeamPicker.qml");
  const gameRow = readSource("components/GameRow.qml");
  const icon = readSource("components/SemanticIcon.qml");
  const action = readSource("components/SemanticActionButton.qml");
  const atmosphere = readSource("components/SportAtmosphere.qml");
  const bar = readSource("BarWidget.qml");
  assert.equal(panel.includes('import "model/Iconography.js" as Iconography'), true);
  assert.equal(panel.includes("SemanticActionButton {"), true);
  assert.equal(panel.includes("SportAtmosphere {"), true);
  assert.match(panel, /root\.settingsOpen \? "Settings"[\s\S]*root\.scheduleOpen/);
  assert.match(panel, /root\.detailOpen \? "Game details"/);
  assert.equal(panel.includes('font.family: Typography.family'), true);
  assert.equal(panel.includes('iconName: "refresh"'), true);
  assert.equal(panel.includes('iconName: fetchService.loading ? "overflow" : "refresh"'), false);
  assert.equal(panel.includes('iconName: root.settingsOpen ? "close" : "settings"'), true);
  assert.equal(panel.includes('fallbackText: root.settingsOpen ? "X" : "[ ]"'), true);
  assert.equal(panel.includes('tooltipText: root.settingsOpen ? "Close settings" : "Sportray settings"'), true);
  assert.equal(panel.includes("Iconography.iconNameForLeague"), true);
  assert.equal(hub.includes('text: "Settings"'), false);
  assert.equal(hub.includes('text: "Choose a settings area, then use Back or Escape to return to scores."'), false);
  assert.equal(picker.includes('iconName: root.isFavorite(modelData) ? "star" : "starOutline"'), true);
  assert.equal(gameRow.includes('text: root.favorite ? "★" : ""'), true);
  assert.equal(icon.includes("Iconography.displayText"), true);
  assert.equal(action.includes("Accessible.name: root.tooltipText"), true);
  assert.equal(action.includes('property string text: ""'), true);
  assert.equal(action.includes("property bool textBold: false"), true);
  assert.equal(action.includes("font.bold: root.textBold"), true);
  assert.equal(atmosphere.includes("clip: true"), true);
  assert.equal(atmosphere.includes("Util.alpha(Commons.Color.accent"), true);
  ["hockeyRink", "baseballDiamond", "footballField", "basketballKey", "soccerField"].forEach((shape) => {
    assert.equal(atmosphere.includes("id: " + shape), true, shape);
  });
  assert.equal(atmosphere.includes("property bool reducedMotion: false"), true);
  assert.equal(atmosphere.includes("Behavior on opacity"), false);
  assert.equal(bar.includes("BarIconButton {"), true);
  assert.equal(bar.includes("Iconography.displayText(root.barIconName"), true);
  assert.equal(bar.includes("tooltipText: root.barTooltipText"), true);
  assert.equal(bar.includes("Accessible.name: root.barTooltipText"), true);
  assert.equal(bar.includes("root.barHasLiveFavorite"), true);
  assert.equal(panel.includes("SemanticIcon {"), true);
  assert.equal(panel.includes("iconName: Iconography.iconNameForLeague(root.activeDestination)"), true);
  assert.equal(panel.includes('return "Live favorite · " + text'), true);
  assert.equal(bar.includes("root.scoreText"), false);
  assert.equal(bar.includes("root.verticalScoreLines"), false);
  assert.equal(panel.includes('readonly property string barIconName: barIconNameForState()'), true);
  assert.equal(panel.includes('if (root.opened && !root.settingsOpen && root.activeDestination !== "following")'), true);
  assert.equal(panel.includes('return Iconography.iconNameForLeague(root.activeDestination)'), true);
  assert.equal(panel.includes('return "soccerField"'), true);
});

test("date navigation stays provider-neutral and refresh controls live in the header", () => {
  const panel = readSource("Panel.qml");
  const carousel = readSource("components/DateCarousel.qml");
  const fetchService = readSource("services/FetchService.qml");
  const leagueFetch = readSource("services/LeagueFetch.qml");
  assert.equal(panel.includes('id: refreshButton'), true);
  assert.equal(panel.includes('DateCarousel {'), true);
  assert.equal(panel.includes('selectedDateKey: root.selectedDateKey'), true);
  assert.equal(panel.includes('text: fetchService.stale ? "Some updates are stale" : "Today"'), false);
  assert.equal(panel.includes('text: "Sports"'), false);
  assert.equal(panel.includes('id: sportsLabel'), false);
  assert.equal(panel.includes('root.activeView.title || root.activeView.displayName || "Scores"'), false);
  assert.equal(panel.includes('"Your teams on " + root.selectedDateLabel'), false);
  assert.equal(panel.includes('"Live scores · refreshing"'), false);
  assert.equal(panel.includes('"Live scores"'), false);
  assert.equal(panel.includes('text === "[" || text === "{"'), true);
  assert.equal(panel.includes('text === "]" || text === "}"'), true);
  assert.equal(carousel.includes('signal dateSelected(string dateKey)'), true);
  assert.equal(panel.includes('id: todayButton'), true);
  assert.equal(panel.includes('visible: !root.settingsOpen && !root.detailOpen'), true);
  assert.equal(panel.includes('text: header.compactActions ? "" : "Show Today"'), true);
  assert.equal(panel.includes('iconName: ""'), true);
  assert.equal(panel.includes('textBold: true'), true);
  assert.equal(panel.includes('textFontSize: Style.font.caption'), true);
  assert.equal(panel.includes('textVerticalPadding: Style.spacing.controlPaddingY / 2'), true);
  assert.equal(panel.includes('iconText: Iconography.displayText("undo", Style.font.family)'), false);
  assert.equal(panel.includes('horizontalPadding: Style.spacing.controlPaddingX'), false);
  assert.equal(panel.includes('verticalPadding: Style.spacing.controlPaddingY / 2'), false);
  assert.equal(panel.includes('height: refreshButton.implicitHeight'), true);
  assert.equal(panel.includes('fontSize: Style.font.caption'), false);
  assert.equal(carousel.includes('id: todayButton'), false);
  assert.equal(carousel.includes('id: dateTagLabel'), false);
  assert.equal(carousel.includes('id: dateLabel'), false);
  assert.equal(carousel.includes('root.isToday ? "CURRENT" : "SELECTED"'), false);
  assert.equal(carousel.includes('tooltipText: "Previous day"'), true);
  assert.equal(carousel.includes('tooltipText: "Next day"'), true);
  assert.equal(panel.includes('tooltipText: "Return to today"'), true);
  assert.equal(fetchService.includes('property string selectedDateKey'), true);
  assert.equal((fetchService.match(/dateKey: root\.selectedDateKey/g) || []).length, 8);
  assert.equal(leagueFetch.includes('NhlProvider.buildScoreUrl(root.dateKey)'), true);
  assert.equal(leagueFetch.includes('root.dateKey.replace(/-/g, "")'), true);
});

test("date cache admission preserves same-date restore and rejects stale snapshots", () => {
  const fixture = readDateCacheFixture();
  fixture.scenarios.forEach((scenario) => {
    assert.equal(
      dateCachePolicy.canRestoreLastKnown(
        scenario.snapshotDateKey,
        scenario.selectedDateKey,
        scenario.lastKnownGames,
        scenario.currentGames),
      scenario.expectedRestore,
      scenario.name);
  });
  assert.equal(dateCachePolicy.snapshotMatchesDate("2026-08-19", "2026-08-19"), true);
  assert.equal(dateCachePolicy.snapshotMatchesDate("2026-08-19", "2026-08-20"), false);
  assert.equal(dateCachePolicy.snapshotMatchesDate("not-a-date", "not-a-date"), false);
});

test("panel presentation keeps canonical favorites when its QML import has no require", () => {
  assert.deepEqual(panelPresentation.normalizeFavoriteIds([
    "NHL:6", "nhl:6", "not-an-id"
  ]), ["nhl:6"]);
});

test("score rows reserve theme focus chrome while keeping scores calm", () => {
  const source = readSource("components/GameRow.qml");
  assert.match(source, /border\.color: root\.selected \? visual\.accent : visual\.line/);
  assert.match(source, /color: visual\.surface/);
  assert.doesNotMatch(source, /color: root\.live \? Color\.urgent/);
  assert.match(source, /font\.features: \(\{"tnum": 1\}\)/);
});

test("score context has its own wrapping row above reachable actions", () => {
  const source = readSource("components/GameRow.qml");
  assert.match(source, /readonly property string venueLabel: root\.venueName \? "At " \+ root\.venueName : ""/);
  assert.match(source, /root\.venueName \? "At " \+ root\.venueName/);
  assert.match(source, /Column \{\s+id: meta/);
  assert.match(source, /GameActions \{/);
  assert.match(readSource("components/GameActions.qml"), /QQC\.Popup/);
  assert.match(source, /id: detailText[\s\S]*?width: parent\.width[\s\S]*?wrapMode: Text\.Wrap/);
  assert.match(source, /GameActions \{[\s\S]*?anchors\.right: parent\.right/);
  assert.doesNotMatch(source, /anchors\.right: actionsRow\.left/);
});

test("score rows prioritize live context and retain scheduled local start times", () => {
  const source = readSource("components/GameRow.qml");
  assert.match(source, /GameTime\.format\(value, root\.gameTimeFormat\)/);
  assert.match(source, /includeStartTime: root\.game\.status === "scheduled"/);
  assert.match(source, /startTimeText: root\.resolvedStartTimeText\(root\.game\.startTime\)/);
  assert.match(source, /property string startTimeTextOverride: ""/);
});

test("game time follows the active Omarchy clock while keeping locale punctuation", () => {
  const native = "h:mm Ap";
  const bar = {center: [{id: "omarchy.clock", format: "dddd HH:mm:ss", verticalFormat: "h\nmm\nAP"}]};
  assert.equal(gameTime.forBar(bar, false, native), "HH:mm");
  assert.equal(gameTime.forBar(bar, true, native), native);
  assert.equal(gameTime.forBar({left: ["omarchy.clock"]}, false, native), "HH:mm");
  assert.equal(gameTime.forBar({}, false, native), native);
  assert.equal(gameTime.forBar({right: [{id: "omarchy.clock", format: "d MMMM 'h:mm AP' yyyy"}]}, false, native), native);
  assert.equal(gameTime.hourCycle("h:mm 'AP'"), 24);
  assert.equal(gameTime.hourCycle("HH:mm AP"), 24);
  assert.equal(gameTime.hourCycle("Ap h:mm"), 12);
  assert.equal(gameTime.timePattern("Ap h:mm", 24), "HH:mm");
  assert.equal(gameTime.timePattern("H.mm", 12), "h.mm AP");
  assert.equal(gameTime.timePattern("H.mm", 24), "H.mm");
});

test("game cards expose normalized provider source links", () => {
  const gameRow = readSource("components/GameRow.qml");
  const nextGameCard = readSource("components/NextGameCard.qml");
  const sourceButton = readSource("components/SourceLinkButton.qml");
  assert.equal(gameRow.includes("GameActions {"), true);
  assert.equal(readSource("components/GameActions.qml").includes("SourceLinkButton {"), true);
  assert.equal(nextGameCard.includes("SourceLinkButton {"), true);
  assert.equal(sourceButton.includes("root.game.link"), true);
  assert.equal(sourceButton.includes("omarchy-launch-browser"), true);
  assert.equal(sourceButton.includes('tooltipText: "Open " + root.sourceName + " game page"'), true);
  assert.match(nextGameCard, /MatchupScoreboard \{/);
  assert.match(nextGameCard, /game: root\.game/);
  assert.match(nextGameCard, /imageStore: root\.imageStore/);
  assert.match(nextGameCard, /root\.venueName \? " · " \+ root\.venueName/);

  const direct = games.normalizeGame({
    league: "nhl", providerGameId: "unsafe-link", status: "scheduled",
    link: "https://attacker.example/?next=www.nhl.com"
  });
  assert.equal(direct.link, null);

  const espnPayload = JSON.parse(JSON.stringify(readEspnFixture("nfl-scheduled")));
  espnPayload.events[0].links = [{rel: ["event"], href: "https://attacker.example/espn.com"}];
  assert.equal(espn.parseScoreboardResponse(espnPayload, "nfl").games[0].link,
    "https://www.espn.com/nfl/game/_/gameId/401772901");

  const nhlPayload = JSON.parse(JSON.stringify(readRawFixture("scheduled")));
  nhlPayload.games[0].gameCenterLink = "https://attacker.example/nhl.com";
  assert.equal(nhl.parseScoreResponse(nhlPayload).games[0].link,
    "https://www.nhl.com/gamecenter/2026020003");
});

test("malformed fixture fails safely and never exposes raw fields", () => {
  const normalized = normalizeFixtureGames(readFixture("malformed"));
  assert.equal(normalized[0].status, "malformed");
  assert.equal(normalized[0].isValid, false);
  assert.equal(normalized[1].status, "malformed");
  assert.equal(normalized[2].status, "unknown");
  assert.equal(normalized[2].awayScore, null);
  assert.equal(normalized[2].homeScore, 1);
  assert.equal(normalized[2].awayTeam.id, "other-league:one");
  assert.equal(Object.prototype.hasOwnProperty.call(normalized[2], "statusProviderObject"), false);
  assert.equal(games.normalizeGame({ league: "nhl", providerGameId: "safe" }).status, "unknown");
});

test("default game is safe and empty", () => {
  assert.deepEqual(games.createDefaultGame(), {
    id: null,
    league: null,
    providerGameId: null,
    startTime: null,
    endTime: null,
    status: "unknown",
    statusDetail: null,
    period: null,
    periodLabel: null,
    clock: null,
    awayTeam: null,
    homeTeam: null,
    awayScore: null,
    homeScore: null,
    venue: null,
    broadcasts: [],
    link: null,
    lastUpdated: null,
    isValid: false
  });
});

test("formatters keep presentation out of QML", () => {
  const [game] = normalizeFixtureGames(readFixture("live"));
  assert.equal(formatters.formatMatchup(game), "BOS vs TOR");
  assert.equal(formatters.formatScore(game), "3–2");
  assert.equal(formatters.formatStatus(game), "2nd · 08:42");
  assert.equal(formatters.formatGameStateLabel(game), "LIVE · 2nd · 08:42");
  assert.equal(formatters.formatGameStateLabel(game, {
    includeStartTime: true,
    startTimeText: "Aug 16, 4:10 PM"
  }), "Aug 16, 4:10 PM · LIVE · 2nd · 08:42");
  assert.equal(formatters.formatGameStateLabel({status: "intermission", periodLabel: "Halftime"}),
    "INTERMISSION · Halftime");
  assert.equal(formatters.formatGameStateLabel({status: "final"}), "FINAL");
  assert.equal(formatters.formatGameStateLabel({
    status: "final", startTime: "2026-08-16T20:10:00.000Z"
  }, {includeStartTime: true, startTimeText: "Aug 16, 4:10 PM"}),
    "Aug 16, 4:10 PM · FINAL");
  assert.equal(formatters.formatGameStateLabel({
    status: "scheduled", startTime: "2026-08-20T23:00:00.000Z"
  }, {startTimeText: "Aug 20, 7:00 PM"}), "SCHEDULED · Aug 20, 7:00 PM");
  assert.equal(formatters.formatGameStateLabel({status: "postponed"}), "POSTPONED");
  assert.equal(formatters.formatStatus({ status: "final" }), "Final");
  assert.equal(formatters.formatMatchup({}), "TBD vs TBD");
  assert.equal(formatters.formatScore({ awayScore: null, homeScore: null }), "—");
  assert.equal(formatters.formatStartTime("2026-10-08T00:00:00.000Z"), "Oct 8, 12:00 AM");
  assert.equal(formatters.formatStartTime("bad-time"), "Time unavailable");
});

test("detail status formatting removes duplicate and missing placeholders", () => {
  assert.equal(formatters.formatDetailStatus({state: "scheduled", detail: "Scheduled"}), "Scheduled");
  assert.equal(formatters.formatDetailStatus({
    state: "live", detail: "2nd", periodLabel: "2nd", clock: "08:42"
  }), "Live · 2nd · 08:42");
  assert.equal(formatters.formatDetailStatus({state: "final", detail: "Final"}), "Final");
  assert.equal(formatters.formatDetailStatus({state: "unknown"}), "Status unavailable");
  assert.equal(formatters.formatDetailTiming("—", "—"), "Timing unavailable");
  assert.equal(formatters.formatDetailTiming("Aug 14, 3:00 PM", "—"), "Start Aug 14, 3:00 PM");
  assert.equal(formatters.formatDetailTiming("—", "Aug 14, 5:00 PM"), "End Aug 14, 5:00 PM");
  assert.equal(formatters.formatDetailTiming("Aug 14, 3:00 PM", "Aug 14, 5:00 PM"),
    "Start Aug 14, 3:00 PM · End Aug 14, 5:00 PM");

  const detail = readSource("components/GameDetailView.qml");
  const matchup = readSource("components/MatchupScoreboard.qml");
  assert.match(detail, /MatchupScoreboard \{/);
  assert.match(detail, /detail: root\.detail/);
  assert.match(matchup, /Formatters\.formatDetailStatus\(root\.presentationStatus\)/);
  assert.match(matchup, /root\.normalized\.status/);
  assert.match(detail, /Formatters\.formatDetailTiming\(/);
  assert.equal(detail.includes("function stateLabel()"), false);
  assert.equal(detail.includes("function statusDetailLabel()"), false);
});

test("scoring period units use sport-aware nouns per league", () => {
  assert.equal(formatters.scoringPeriodUnit("mlb"), "Inning");
  assert.equal(formatters.scoringPeriodUnit("nhl"), "Period");
  assert.equal(formatters.scoringPeriodUnit("nfl"), "Quarter");
  assert.equal(formatters.scoringPeriodUnit("college-football"), "Quarter");
  assert.equal(formatters.scoringPeriodUnit("nba"), "Quarter");
  assert.equal(formatters.scoringPeriodUnit("mens-college-basketball"), "Quarter");
  assert.equal(formatters.scoringPeriodUnit("eng.1"), "Half");
  assert.equal(formatters.scoringPeriodUnit("usa.1"), "Half");
  assert.equal(formatters.scoringPeriodUnit("unknown-league"), "Period");
  assert.equal(formatters.scoringPeriodUnit(null), "Period");
  assert.equal(formatters.scoringPeriodUnit(42), "Period");

  const view = readSource("components/GameDetailView.qml");
  assert.match(view, /Formatters\.scoringPeriodUnit\(root\.detail\.league\)\.toLowerCase\(\)/);
  assert.equal(view.includes('"SCORING BY PERIOD"'), false);
});

test("league formatters use normalized NFL, MLB, and NBA fields", () => {
  const nflScheduled = espn.parseScoreboardResponse(readEspnFixture("nfl-scheduled"), "nfl").games[0];
  const nflLive = espn.parseScoreboardResponse(readEspnFixture("nfl-live"), "nfl").games[0];
  const nflHalftime = espn.parseScoreboardResponse(readEspnFixture("nfl-halftime"), "nfl").games[0];
  const mlbLive = espn.parseScoreboardResponse(readEspnFixture("mlb-live"), "mlb").games[0];
  const mlbFinal = espn.parseScoreboardResponse(readEspnFixture("mlb-final"), "mlb").games[0];
  const nbaLive = espn.parseScoreboardResponse(readEspnFixture("nba-live"), "nba").games[0];
  const nbaHalftime = espn.parseScoreboardResponse(readEspnFixture("nba-halftime"), "nba").games[0];
  const ncaafScheduled = espn.parseScoreboardResponse(
    readEspnFixture("ncaaf-scheduled"), "college-football").games[0];
  const ncaafLive = espn.parseScoreboardResponse(
    readEspnFixture("ncaaf-live"), "college-football").games[0];
  const ncaafIntermission = espn.parseScoreboardResponse(
    readEspnFixture("ncaaf-intermission"), "college-football").games[0];
  const eplScheduled = espn.parseScoreboardResponse(
    readEspnFixture("epl-scheduled"), "eng.1").games[0];
  const eplLive = espn.parseScoreboardResponse(readEspnFixture("epl-live"), "eng.1").games[0];
  const eplIntermission = espn.parseScoreboardResponse(
    readEspnFixture("epl-intermission"), "eng.1").games[0];
  const eplFinal = espn.parseScoreboardResponse(readEspnFixture("epl-final"), "eng.1").games[0];
  const mlsScheduled = espn.parseScoreboardResponse(
    readEspnFixture("mls-scheduled"), "usa.1").games[0];
  const mlsLive = espn.parseScoreboardResponse(readEspnFixture("mls-live"), "usa.1").games[0];
  const mlsIntermission = espn.parseScoreboardResponse(
    readEspnFixture("mls-intermission"), "usa.1").games[0];
  const mlsFinal = espn.parseScoreboardResponse(readEspnFixture("mls-final"), "usa.1").games[0];

  assert.equal(
    formatters.formatCompactGame(nflScheduled, {timeZone: "America/New_York"}),
    "BUF vs NE · 1:00 PM"
  );
  assert.equal(formatters.formatPanelStatus(nflScheduled, {timeZone: "America/New_York"}),
    "Scheduled · Sep 13, 1:00 PM");
  assert.equal(formatters.formatCompactGame(nflLive), "ARI 14–17 KC");
  assert.equal(formatters.formatPanelStatus(nflLive), "3rd · 6:42");
  assert.equal(formatters.formatPanelStatus(nflHalftime), "Halftime · 0:00");

  assert.equal(formatters.formatCompactGame(mlbLive), "SD 5–4 LAD");
  assert.equal(formatters.formatPanelStatus(mlbLive), "Bottom 7th · 0:00");
  assert.deepEqual(formatters.formatPanelGame(mlbFinal), {
    awayLabel: "TEX",
    homeLabel: "HOU",
    matchup: "TEX vs HOU",
    score: "6–2",
    status: "Final"
  });

  assert.equal(formatters.formatCompactGame(nbaLive), "OKC 91–88 DEN");
  assert.equal(formatters.formatPanelStatus(nbaLive), "3rd Quarter · 4:37");
  assert.equal(formatters.formatPanelStatus(nbaHalftime), "Halftime · 0:00");

  assert.equal(formatters.formatCompactGame(ncaafScheduled, {timeZone: "America/New_York"}),
    "UNC vs TCU · 12:00 PM");
  assert.equal(formatters.formatPanelStatus(ncaafScheduled, {timeZone: "America/New_York"}),
    "Scheduled · Aug 29, 12:00 PM");
  assert.equal(formatters.formatCompactGame(ncaafLive), "SJSU 14–17 USC");
  assert.equal(formatters.formatPanelStatus(ncaafLive), "3rd · 6:42");
  assert.equal(formatters.formatPanelStatus(ncaafIntermission), "Halftime · 0:00");

  assert.equal(formatters.formatCompactGame(eplScheduled, {timeZone: "America/New_York"}),
    "COV vs ARS · 3:00 PM");
  assert.equal(formatters.formatPanelStatus(eplLive), "78'");
  assert.equal(formatters.formatPanelStatus(eplIntermission), "Halftime · 45:00");
  assert.equal(formatters.formatCompactGame(eplFinal), "CHE 1–1 ARS");
  assert.equal(formatters.formatPanelStatus(eplFinal), "Final");
  assert.equal(formatters.formatCompactGame(mlsScheduled, {timeZone: "America/New_York"}),
    "NE vs DC · 7:30 PM");
  assert.equal(formatters.formatPanelStatus(mlsLive), "72'");
  assert.equal(formatters.formatPanelStatus(mlsIntermission), "Halftime · 45:00");
  assert.equal(formatters.formatCompactGame(mlsFinal), "NSH 2–2 RBNY");
  assert.equal(formatters.formatPanelStatus(mlsFinal), "Final");
});

test("league period fallbacks remain provider-neutral", () => {
  assert.equal(formatters.formatPeriodClock({league: "nfl", status: "live", period: 4, clock: "2:10"}),
    "4th · 2:10");
  assert.equal(formatters.formatPeriodClock({league: "mlb", status: "live", period: 11, clock: "0:00"}),
    "11th inning · 0:00");
  assert.equal(formatters.formatPeriodClock({league: "nba", status: "live", period: 2, clock: "5:00"}),
    "2nd Quarter · 5:00");
  assert.equal(formatters.formatPeriodClock({league: "college-football", status: "live", period: 4, clock: "2:10"}),
    "4th · 2:10");
  assert.equal(formatters.formatPeriodClock({league: "eng.1", status: "live", period: 2, clock: "12'"}),
    "2nd half · 12'");
  assert.equal(formatters.formatPeriodClock({league: "mens-college-basketball", status: "live", period: 1, clock: "12:34"}),
    "1st half · 12:34");
  assert.equal(formatters.formatPeriodClock({league: "mens-college-basketball", status: "live", period: 2, clock: "4:21"}),
    "2nd half · 4:21");
  assert.equal(formatters.formatStatus({league: "eng.1", status: "final", statusDetail: "AET"}), "AET");
});

test("NHL provider builds the verified no-key score URLs", () => {
  assert.equal(nhl.ENDPOINT, "https://api-web.nhle.com/v1/score/now");
  assert.equal(nhl.buildScoreUrl(), nhl.ENDPOINT);
  assert.equal(nhl.buildScoreUrl("2026-09-29"), "https://api-web.nhle.com/v1/score/2026-09-29");
  assert.equal(nhl.buildScoreUrl("2026/09/29"), null);
  assert.equal(nhl.buildGameUrl("2026020010"),
    "https://www.nhl.com/gamecenter/2026020010");
  assert.equal(nhl.buildGameUrl(""), null);
});

test("ESPN provider exposes controlled no-key scoreboard URLs and metadata", () => {
  assert.equal(espn.metadataFor("NFL").sport, "football");
  assert.equal(espn.buildScoreUrl("nfl"), "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard");
  assert.equal(espn.buildScoreUrl("mlb", "20260816"), "https://site.api.espn.com/apis/site/v2/sports/baseball/mlb/scoreboard?dates=20260816");
  assert.equal(espn.metadataFor("college-football").displayName, "NCAA Football");
  assert.equal(espn.buildScoreUrl("college-football", "20260829"),
    "https://site.api.espn.com/apis/site/v2/sports/football/college-football/scoreboard?dates=20260829");
  assert.equal(espn.metadataFor("ENG.1").displayName, "Premier League");
  assert.equal(espn.buildScoreUrl("eng.1"),
    "https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/scoreboard");
  assert.equal(espn.metadataFor("USA.1").displayName, "MLS");
  assert.equal(espn.buildScoreUrl("usa.1"),
    "https://site.api.espn.com/apis/site/v2/sports/soccer/usa.1/scoreboard");
  assert.equal(espn.metadataFor("MENS-COLLEGE-BASKETBALL").displayName,
    "NCAA Men's Basketball");
  assert.equal(espn.buildScoreUrl("mens-college-basketball"),
    "https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/scoreboard");
  assert.equal(espn.buildScoreUrl("nba", "2026-08-16"), null);
  assert.equal(espn.buildScoreUrl("nhl"), null);
  assert.equal(espn.buildNextGamesUrl("eng.1", "2026-08-20", "2026-09-24"),
    "https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/scoreboard?dates=20260820-20260924");
  assert.equal(espn.buildNextGamesUrl("eng.1", "20260820", "20260924"), null);
  assert.equal(espn.buildGameUrl("mlb", "401816587"),
    "https://www.espn.com/mlb/game/_/gameId/401816587");
  assert.equal(espn.buildGameUrl("nhl", "401816587"), null);
});

test("ESPN range responses project complete local calendar days", () => {
  const payload = {events: [readEspnFixture("nfl-scheduled").events[0]]};
  const parsed = espn.parseCalendarRangeResponse(payload, "nfl", "2026-09-13", "2026-09-15");
  assert.deepEqual(parsed.errors, []);
  assert.deepEqual(parsed.days.map((day) => day.dateKey),
    ["2026-09-13", "2026-09-14", "2026-09-15"]);
  assert.equal(parsed.days.reduce((total, day) => total + day.games.length, 0), 1);
  assert.equal(parsed.days[0].games[0].id, "nfl:401772901");
  assert.deepEqual(espn.parseCalendarRangeResponse({}, "nfl", "2026-09-13", "2026-09-15").errors[0].code,
    "invalid-scoreboard-response");
});

test("ESPN standings fixture normalizes grouped rows, ordering, and missing fields", () => {
  assert.equal(espn.buildStandingsUrl("nfl"),
    "https://site.api.espn.com/apis/v2/sports/football/nfl/standings");
  assert.equal(espn.buildStandingsUrl("nhl"), null);
  const result = espn.parseStandingsResponse(readStandingsFixture(), "nfl");
  assert.equal(result.errors.length, 0);
  assert.deepEqual(result.groups.map((group) => group.label), ["AFC East", "AFC North"]);
  assert.deepEqual(result.rows.map((row) => row.team.id), ["nfl:17", "nfl:2", "nfl:8", "nfl:33"]);
  assert.equal(result.rows[0].rank, 1);
  assert.equal(result.rows[0].wins, 13);
  assert.equal(result.rows[0].team.logoUrl, null);
  assert.equal(result.rows[3].rank, null);
  assert.equal(result.rows[3].team.name, null);
  assert.equal(result.rows[3].team.abbreviation, "CLE");
  assert.equal(JSON.stringify(result).includes("stats"), false);
  assert.equal(JSON.stringify(result).includes('"logos"'), false);
});

test("current ESPN standings use parent groups, actual seasons and explicit rank or seed", () => {
  ["nfl", "mlb", "nba", "eng.1", "usa.1"].forEach((league) => {
    const fixture = JSON.parse(readSource("fixtures/espn/standings/" + league + ".json"));
    assert.equal(espn.buildStandingsUrl(league), fixture.source);
    const before = JSON.stringify(fixture.payload);
    const result = espn.parseStandingsResponse(fixture.payload, league);
    assert.deepEqual(result.errors, [], league);
    assert.deepEqual(result.groups.map((g) => g.label), fixture.expected.labels, league);
    assert.deepEqual(result.rows.map((r) => r.team.id), fixture.expected.ids, league);
    assert.deepEqual(result.rows.map((r) => r.rank), fixture.expected.ranks, league);
    assert.deepEqual(result.rows.map((r) => r.rankKind), fixture.expected.rankKinds, league);
    assert.deepEqual(result.rows.map((r) => r.recordLabel), fixture.expected.records, league);
    assert.deepEqual(result.rows.map((r) => r.points), fixture.expected.points, league);
    assert.equal(JSON.stringify(fixture.payload), before, "provider input remains unchanged");
    const rebound = standingsModel.normalizeGroups(result.groups.map((g) => ({
      id: g.id, label: g.label, entries: g.rows
    })), league, result.errors);
    assert.deepEqual(rebound.rows.map((r) => [r.rank, r.rankKind]),
      result.rows.map((r) => [r.rank, r.rankKind]), "fetch owner's normalization keeps seed semantics");
  });
});

test("current standings isolate malformed siblings and ignore nested duplicate tables", () => {
  const fixture = JSON.parse(readSource("fixtures/espn/standings/edge-cases.json"));
  fixture.malformed.forEach((entry) => {
    const result = espn.parseStandingsResponse(entry.payload, "nfl");
    assert.equal(result.errors[0].code, entry.code, entry.name);
    assert.deepEqual(result.rows.map((r) => r.team.id), entry.ids, entry.name);
  });
  const duplicate = espn.parseStandingsResponse(fixture.duplicates.payload, "nfl");
  assert.deepEqual(duplicate.rows.map((r) => r.team.id), fixture.duplicates.ids);
  assert.deepEqual(duplicate.errors.map((e) => e.code), fixture.duplicates.codes);
  assert.deepEqual(duplicate.groups.map((g) => g.id), ["a", "b"]);
});

test("standings bounds reject overlarge tables without truncating them into success", () => {
  const limits = JSON.parse(readSource("fixtures/espn/standings/edge-cases.json")).limits;
  assert.equal(espn.MAX_STANDINGS_GROUPS, limits.groups);
  assert.equal(espn.MAX_STANDINGS_STATS, limits.stats);
  const group = (entries, id) => ({id: id || "g", standings: {entries}});
  const tooManyGroups = espn.parseStandingsResponse({children:
    Array.from({length: limits.groups + 1}, (_, i) => group([], String(i)))}, "nfl");
  assert.equal(tooManyGroups.rows.length, 0);
  assert.equal(tooManyGroups.errors[0].code, "too-many-standings-groups");
  const tooManyRows = espn.parseStandingsResponse({children: [group(
    Array.from({length: limits.entries + 1}, (_, i) => ({team: {id: String(i)}})))]}, "nfl");
  assert.equal(tooManyRows.rows.length, 0);
  assert.equal(tooManyRows.errors[0].code, "too-many-standings");
  const mixed = espn.parseStandingsResponse({children: [group([
    {team: {id: "1"}, stats: Array(limits.stats + 1).fill({})},
    {team: {id: "2".repeat(65)}},
    {team: {id: "3", displayName: "A".repeat(1000), logos: [{href: "https://a.espncdn.com/" + "x".repeat(2100)}]}}
  ])]}, "nfl");
  assert.equal(mixed.errors.length, 2);
  assert.equal(mixed.rows.length, 1);
  assert.equal(mixed.rows[0].team.name.length, 160);
  assert.equal(mixed.rows[0].team.logoUrl, null);
});

test("equal standings ranks retain provider order instead of inventing a name tiebreaker", () => {
  const fixture = JSON.parse(readSource("fixtures/espn/standings/edge-cases.json")).ties;
  assert.deepEqual(espn.parseStandingsResponse(fixture.payload, "eng.1").rows.map((r) => r.team.id), fixture.ids);
});

test("standings adapters retain their normalized groups when imported by QML", () => {
  const cases = [
    {source: "providers/EspnProvider.js", league: "nfl",
      payload: JSON.parse(readSource("fixtures/espn/standings/nfl.json")).payload, adapter: espn},
    {source: "providers/NhlProvider.js", league: "nhl", payload: readNhlStandingsFixture(), adapter: nhl}
  ];
  cases.forEach((entry) => {
    const context = {};
    vm.runInNewContext(readSource(entry.source), context);
    const raw = JSON.parse(JSON.stringify(context.parseStandingsResponse(entry.payload, entry.league)));
    const result = standingsModel.normalizeGroups(raw.groups, entry.league, raw.errors);
    assert.deepEqual(result, entry.adapter.parseStandingsResponse(entry.payload, entry.league), entry.league);
  });
});

test("standings model preserves null fields, deterministic rank ordering, and safe empties", () => {
  const normalized = standingsModel.normalizeGroups([{
    id: "division-a",
    label: "Division A",
    entries: [
      {rank: 2, team: {id: "2", name: "Beta"}, wins: 3},
      {rank: 1, team: {id: "1", name: "Alpha"}, losses: 1},
      {team: {id: "3", abbreviation: "GAM"}}
    ]
  }], "test-league");
  assert.deepEqual(normalized.rows.map((row) => row.team.id), [
    "test-league:1", "test-league:2", "test-league:3"
  ]);
  assert.equal(normalized.rows[0].wins, null);
  assert.equal(normalized.rows[0].losses, 1);
  assert.equal(normalized.rows[2].rank, null);
  assert.deepEqual(standingsModel.normalizeGroups([], "test-league"), {
    leagueId: "test-league", groups: [], rows: [], errors: []
  });
});

test("standings provider rejects malformed input while keeping valid sibling groups", () => {
  const malformed = espn.parseStandingsResponse({standings: [{id: "broken"}]}, "nfl");
  assert.equal(malformed.rows.length, 0);
  assert.equal(malformed.errors[0].code, "invalid-standings-group");
  const mixed = espn.parseStandingsResponse({standings: [
    {id: "bad", entries: [{team: null}]},
    {id: "good", displayName: "Good", entries: [
      {rank: 1, team: {id: "99", displayName: "Valid", abbreviation: "VAL"}, stats: []}
    ]}
  ]}, "nfl");
  assert.equal(mixed.rows.length, 1);
  assert.equal(mixed.rows[0].team.id, "nfl:99");
  assert.ok(mixed.errors.length >= 1);
  assert.deepEqual(espn.parseStandingsResponse({standings: []}, "nfl"), {
    leagueId: "nfl", groups: [], rows: [], errors: []
  });
  assert.equal(espn.parseStandingsResponse({}, "nfl").errors[0].code,
    "invalid-standings-response");
});

test("standings columns use existing sport metrics with aligned bounded table geometry", () => {
  const view = require("../model/StandingsPresentation.js");
  const fixture = JSON.parse(readSource("fixtures/presentation/standings-columns.json"));
  fixture.columns.forEach(({league, labels, keys}) => {
    const columns = view.columnsForLeague(league);
    assert.deepEqual(columns.map(column => column.label), labels, league);
    assert.deepEqual(columns.map(column => column.key), keys, league);
    const parsed = league === "nhl" ? nhl.parseStandingsResponse(readNhlStandingsFixture())
      : espn.parseStandingsResponse(JSON.parse(readSource("fixtures/espn/standings/" + league + ".json")).payload, league);
    assert.ok(parsed.rows.length > 0, league + " must exercise normalized provider fixtures");
    parsed.rows.forEach(row => columns.forEach(column => {
      const value = row[column.key];
      assert.equal(view.metricValue(row, column.key), typeof value === "number" ? String(value) : "—");
    }));
    fixture.widths.forEach(width => fixture.scales.forEach(scale => {
      const g = view.layout(width, scale, league);
      const total = g.padding * 2 + g.gap * 3 + g.rankWidth + g.favoriteWidth + g.metricsWidth + g.teamWidth;
      assert.ok(Math.abs(total - width) < 0.001, league + " columns must fit " + width + " @ " + scale);
      assert.ok(g.teamWidth > 0 && g.favoriteWidth >= 22, "team and favorite remain reachable");
    }));
  });
  assert.equal(view.metricValue({wins: 0}, "wins"), "0");
  assert.equal(view.metricValue({points: NaN}, "points"), "—");
  assert.equal(view.metricValue({points: Infinity}, "points"), "—");
  assert.equal(view.metricValue({}, "points"), "—");
});

test("standings rows open team schedules while the explicit star keeps favorite routing", () => {
  const result = espn.parseStandingsResponse(readStandingsFixture(), "nfl");
  const rows = standingsRows.flatten(result, ["nfl:17"]);
  assert.deepEqual(rows.map((row) => row.kind), [
    "standings-section", "standings", "standings", "standings-section", "standings", "standings"
  ]);
  assert.equal(rows[1].favorite, true);
  assert.deepEqual(rows[1].action,
    {type: "open-team-schedule", label: "Open team schedule", enabled: true});
  assert.deepEqual(rows[2].action,
    {type: "open-team-schedule", label: "Open team schedule", enabled: true});
  const source = readSource("components/StandingsRow.qml");
  assert.match(source, /root\.settings\.toggleFavoriteTeam\(root\.standing\.team\.id(?:,\s*root\.teamLabel\(\))?\)/);
  const nhlRows = standingsRows.flatten(nhl.parseStandingsResponse(readNhlStandingsFixture()), ["nhl:12"]);
  assert.equal(nhlRows[1].favorite, true);
  assert.deepEqual(nhlRows[1].action,
    {type: "open-team-schedule", label: "Open team schedule", enabled: true});
  const fetch = readSource("services/StandingsFetch.qml");
  assert.equal(fetch.includes('import "../providers/NhlProvider.js" as NhlProvider'), true);
  assert.equal(fetch.includes('import "../model/StandingsModel.js" as StandingsModel'), true);
  assert.equal(fetch.includes('? NhlProvider.parseStandingsResponse(payload)'), true);
  assert.match(fetch, /StandingsModel\.normalizeGroups\(groups, targetLeague, parsed\.errors\)/);
  assert.match(fetch, /normalized\.season = parsed\.season \|\| null/);
  assert.equal(fetch.includes('? NhlProvider.buildStandingsUrl(DateModel.localDateKey(new Date()))'), true);
});

test("pregame NHL records come from both teams on verified scheduled regular-season matchups", () => {
  const payload = JSON.parse(readSource("fixtures/globalcalendar/daily-nhl.json"));
  const game = nhl.parseScoreResponse(payload).games[0];
  assert.deepEqual(gameDetails.pregameSeasonRecords(game), {away: "14-6-5", home: "17-5-4"});
  const event = payload.games[0];
  for (const input of [
    {...event, gameState: "LIVE"},
    {...event, gameType: 1},
    {...event, homeTeam: {...event.homeTeam, record: null}},
    {...event, awayTeam: {...event.awayTeam, record: "14-6"}},
    {...event, awayTeam: {...event.awayTeam, record: "14-6-5 <b>"}},
  ]) {
    assert.equal(gameDetails.pregameSeasonRecords(nhl.parseGame(input)), null);
  }
  assert.equal(gameDetails.pregameSeasonRecords({...game, status: "final"}), null);
});

test("NBA pregame records require both canonical teams and a matching standings season window", () => {
  const {payload} = JSON.parse(readSource("fixtures/espn/standings/nba.json"));
  const parsed = espn.parseStandingsResponse(payload, "nba");
  const standings = {...parsed, hasData: true, lastSuccessAt: "2026-11-24T12:00:00Z"};
  const game = {league: "nba", status: "scheduled", isValid: true, startTime: "2026-11-25T01:00:00Z",
    awayTeam: {league: "nba", id: "nba:19"}, homeTeam: {league: "nba", id: "nba:6"}};
  const records = gameDetails.pregameSeasonRecords;
  assert.deepEqual(records(game, standings), {away: "7-9", home: "10-7", updatedAt: standings.lastSuccessAt});
  assert.equal(records(game, {...standings, season: null}), null);
  assert.equal(records(game, {...standings, leagueId: "nfl"}), null);
  assert.equal(records(game, {...standings, stale: true}), null);
  assert.equal(records(game, {...standings, errorCode: "partial-data"}), null);
  assert.equal(records(game, {...standings, lastSuccessAt: "2026-11-25T02:00:00Z"}), null);
  assert.equal(records(game, {...standings, lastSuccessAt: "2026-04-01T12:00:00Z"}), null);
  assert.equal(records({...game, homeTeam: {...game.homeTeam, id: "nba:0"}}, standings), null);
  assert.equal(records({...game, startTime: null}, standings), null);
  assert.equal(records({...game, startTime: "2027-10-21T01:00:00Z"}, standings), null);
  assert.equal(records({...game, status: "live"}, standings), null);
  const offseason = {...payload, season: {...payload.season, year: 2028}};
  assert.equal(espn.parseStandingsResponse(offseason, "nba").season, undefined);
  const differentTable = structuredClone(payload);
  differentTable.children[0].standings.name = "playoffs";
  assert.equal(espn.parseStandingsResponse(differentTable, "nba").season, undefined);
});

test("ESPN NBA points leaders preserve team ties, listed co-leaders, and poll corrections", () => {
  const payload = readEspnFixture("nba-points-leaders");
  const [competition] = payload.events[0].competitions;
  const [home, away] = competition.competitors;
  const parse = (league = "nba") => espn.parseScoreboardResponse(payload, league).games[0];
  const deni = {side: "away", name: "Deni Avdija", points: 22};
  const aaron = {side: "home", name: "Aaron Nesmith", points: 22};
  assert.deepEqual(parse().pointsLeaders, [deni, aaron]);
  assert.equal(parse("mens-college-basketball").pointsLeaders, undefined);

  competition.status.type = {name: "STATUS_IN_PROGRESS", state: "in"};
  const portlandPoints = away.leaders[0].leaders;
  const another = {...portlandPoints[0], athlete: {id: "4432158", displayName: "Shaedon Sharpe", team: {id: "22"}}};
  portlandPoints.push(another);
  assert.deepEqual(parse().pointsLeaders, [deni, {side: "away", name: "Shaedon Sharpe", points: 22}, aaron]);
  away.leaders[0].leaders = [{...another, value: 23, displayValue: "23"}];
  assert.deepEqual(parse().pointsLeaders, [{side: "away", name: "Shaedon Sharpe", points: 23}, aaron]);

  delete home.leaders;
  assert.equal(parse().pointsLeaders.length, 1);
  delete away.leaders;
  assert.equal(parse().pointsLeaders, undefined);
  away.leaders = [{name: "points", leaders: [another]}];
  competition.status.type = {name: "STATUS_SCHEDULED", state: "pre"};
  assert.equal(parse().pointsLeaders, undefined);
});

test("Invalid ESPN NBA points rows leave the team scores and other leader intact", () => {
  const payload = readEspnFixture("nba-points-leaders");
  const [home, away] = payload.events[0].competitions[0].competitors;
  const [category] = home.leaders;
  const [row] = category.leaders;
  const invalid = [
    [], [row, row], [{...row, team: {id: "22"}}],
    [{...row, athlete: {...row.athlete, team: {id: "22"}}}],
    [{...row, athlete: {...row.athlete, displayName: "a".repeat(81)}}],
    [{...row, value: 7.5}], [{...row, value: 101, displayValue: "101"}],
    [{...row, value: 21}],
    [row, {...row, athlete: {...row.athlete, id: "3"}, value: 20, displayValue: "20"}],
    Array(17).fill(row)
  ];
  for (const leaders of invalid) {
    category.leaders = leaders;
    const result = espn.parseScoreboardResponse(payload, "nba");
    assert.deepEqual(result.errors, []);
    assert.equal(result.games[0].homeScore, 100);
    assert.deepEqual(result.games[0].pointsLeaders, [{side: "away", name: "Deni Avdija", points: 22}]);
  }
  category.leaders = [row];
  home.leaders = [category, category];
  delete away.leaders;
  assert.equal(espn.parseScoreboardResponse(payload, "nba").games[0].pointsLeaders, undefined);
});

test("ESPN NBA rebounds and assists validate team totals independently of points", () => {
  const payload = readEspnFixture("nba-points-leaders");
  const [competition] = payload.events[0].competitions;
  const [home, away] = competition.competitors;
  const parse = (league = "nba") => {
    const result = espn.parseScoreboardResponse(payload, league);
    assert.deepEqual(result.errors, []);
    return result.games[0];
  };
  const deni = {side: "away", name: "Deni Avdija", rebounds: 10};
  const ivica = {side: "home", name: "Ivica Zubac", rebounds: 10};
  const ja = {side: "away", name: "Ja Morant", assists: 13};
  const andrew = {side: "home", name: "Andrew Nembhard", assists: 9};
  assert.deepEqual(parse().reboundsLeaders, [deni, ivica]);
  assert.deepEqual(parse().assistsLeaders, [ja, andrew]);
  assert.equal(parse("mens-college-basketball").reboundsLeaders, undefined);
  assert.equal(parse("mens-college-basketball").assistsLeaders, undefined);

  competition.status.type = {name: "STATUS_IN_PROGRESS", state: "in"};
  const homeRebounds = home.leaders.find(category => category.name === "rebounds").leaders;
  homeRebounds.push({...homeRebounds[0], athlete: home.leaders[0].leaders[0].athlete});
  assert.deepEqual(parse().reboundsLeaders, [deni, ivica, {side: "home", name: "Aaron Nesmith", rebounds: 10}]);

  const assists = away.leaders.find(category => category.name === "assists").leaders;
  assists[0] = {...assists[0], value: 14, displayValue: "14"};
  assert.deepEqual(parse().assistsLeaders, [{...ja, assists: 14}, andrew]);

  const homeTotal = home.statistics.find(statistic => statistic.name === "rebounds");
  homeTotal.displayValue = "19";
  assert.deepEqual(parse().reboundsLeaders, [deni], "Two tied leaders cannot exceed the team rebound total");
  const awayTotal = away.statistics.find(statistic => statistic.name === "assists");
  awayTotal.displayValue = "12";
  assert.deepEqual(parse().assistsLeaders, [andrew], "An assists count cannot exceed the team assists total");
  assert.equal(parse().pointsLeaders.length, 2);

  delete home.statistics;
  assert.equal(parse().assistsLeaders, undefined);
  assert.deepEqual(parse().reboundsLeaders, [deni]);
  away.statistics.push(away.statistics[0]);
  assert.equal(parse().reboundsLeaders, undefined, "Ambiguous team rebound totals are withheld");
  assert.equal(parse().pointsLeaders.length, 2);

  competition.status.type = {name: "STATUS_SCHEDULED", state: "pre"};
  assert.equal(parse().reboundsLeaders, undefined);
  assert.equal(parse().assistsLeaders, undefined);
});

function fixtureRecentForm(league) {
  const provider = require("../providers/UpcomingScheduleProvider.js");
  const freshness = Date.parse("2026-11-24T17:36:00Z");
  const end = dateModel.localDateKey(freshness);
  const team = league === "nhl" ? nhlTeams.listTeams().find(team => team.id === "nhl:54")
    : espnTeams.listTeams("nba").find(team => team.id === "nba:2");
  const body = readSource(`fixtures/upcoming/${league === "nhl" ? "nhl-vgk-2026-11" : "nba-bos-2027-regular"}.json`);
  const start = dateModel.addDays(end, -22);
  const plan = provider.buildPlan(team.id, start, end, [team]);
  const request = plan.requests[0];
  const parsed = provider.parseResponse(request, body, {
    parseNhl: nhl.parseScheduleResponse, parseEspn: espn.parseScoreboardResponse
  });
  assert.equal(parsed.accepted, true);
  const scoreFeed = JSON.parse(readSource(`fixtures/globalcalendar/daily-${league}.json`));
  const game = league === "nhl" ? nhl.parseScoreResponse(scoreFeed).games[0]
    : espn.parseScoreboardResponse(scoreFeed, "nba").games.find(game => game.providerGameId === "401909315");
  const record = {updatedAtMs: freshness - 2000, ttlMs: 900000, state: {scope: "team", teamId: team.id,
    hasData: true, coverageStart: start, coverageEnd: end, entries: parsed.entries,
    coverageComplete: parsed.complete, partial: !parsed.complete,
    regularSeasonForm: parsed.regularSeasonForm ? [parsed.regularSeasonForm] : []}};
  return {game, record, freshness};
}

test("NHL recent form requires a fresh contiguous cache and the actual last five resolved outcomes", () => {
  const {game, record, freshness} = fixtureRecentForm("nhl");
  const policy = require("../model/RecentForm.js");
  const outcome = require("../model/GameOutcomePresentation.js");
  const form = (cache, current = game) => policy.project(current, cache, freshness, dateModel, outcome.forTeam);
  const labels = {away: ["W", "L", "L", "L", "L"], home: null};
  const letters = output => output && {away: output.away.map(game => game.shortLabel), home: output.home};
  assert.deepEqual(letters(form({record})), labels);
  assert.equal(form({record: {...record, updatedAtMs: freshness - record.ttlMs}}), null);
  assert.equal(form({record: {...record, state: {...record.state, coverageComplete: false}}}), null);
  assert.equal(form({record: {...record, state: {...record.state, failed: true}}}), null);
  assert.equal(form({record}, {...game, startTime: new Date(freshness).toISOString()}), null);

  const end = record.state.coverageEnd;
  const split = dateModel.addDays(end, -4);
  const window = (first, last) => ({...record, state: {...record.state, coverageStart: first, coverageEnd: last,
    entries: record.state.entries.filter(entry => entry.dateKey >= first && entry.dateKey <= last)}});
  const older = window(record.state.coverageStart, split);
  const newer = window(dateModel.addDays(split, 1), end);
  assert.deepEqual(letters(form({older, newer})), labels);
  assert.deepEqual(letters(form({older, overlap: window(dateModel.addDays(split, -3), end)})), labels);
  assert.equal(form({older, gap: window(dateModel.addDays(split, 2), end)}), null);
  assert.equal(form({older}), null);

  const entries = structuredClone(record.state.entries);
  const latest = entries.filter(entry => entry.game.status === "final").at(-1);
  latest.game.homeScore = latest.game.awayScore;
  assert.equal(form({record: {...record, state: {...record.state, entries}}}), null);
  latest.game.status = "scheduled";
  assert.equal(form({record: {...record, state: {...record.state, entries}}}), null);
});

test("NBA recent form uses only the published, validated regular phase for the exact matchup", () => {
  const {game, record, freshness} = fixtureRecentForm("nba");
  const policy = require("../model/RecentForm.js");
  const outcome = require("../model/GameOutcomePresentation.js");
  const form = (updated = record, target = game) => policy.project(target, {window: updated}, freshness, dateModel, outcome.forTeam);
  const results = form();
  assert.deepEqual(results.away.map(result => result.shortLabel), ["L", "L", "L", "L", "W"]);
  assert.equal(results.home, null);
  assert.equal(record.state.coverageComplete, false);
  assert.equal(form({...record, state: {...record.state, regularSeasonForm: []}}), null);
  assert.equal(form({...record, state: {...record.state, failed: true}}), null);
  assert.equal(form(record, {...game, id: "nba:unpublished"}), null);
  const phase = record.state.regularSeasonForm[0];
  const unbracketed = {...phase, endDate: dateModel.addDays(record.state.coverageEnd, -1)};
  assert.equal(form({...record, state: {...record.state, regularSeasonForm: [unbracketed]}}), null);
});

test("generic game details normalize ESPN games into ordered provider-neutral fields", () => {
  const result = espn.parseGameDetailResponse(readGameDetailFixture(), "nfl");
  assert.deepEqual(result.details.map((detail) => detail.id), [
    "nfl:detail-final", "nfl:detail-scheduled", "nfl:detail-missing"
  ]);
  assert.deepEqual(result.errors, [{
    provider: "espn",
    league: "nfl",
    endpoint: "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard",
    index: 2,
    code: "invalid-event"
  }]);

  const final = result.details[0];
  assert.equal(final.league, "nfl");
  assert.equal(final.providerGameId, "detail-final");
  assert.deepEqual(final.participants.map((participant) => participant.side), ["away", "home"]);
  assert.equal(final.participants[0].team.id, "nfl:8");
  assert.equal(final.participants[1].team.abbreviation, "CLE");
  assert.deepEqual(final.participants.map((participant) => participant.score), [14, 17]);
  assert.deepEqual(final.status, {
    state: "final", detail: "Final", period: 4, periodLabel: null, clock: "0:00"
  });
  assert.deepEqual(final.timing, {
    startTime: "2026-08-14T19:00:00.000Z", endTime: null, lastUpdated: null
  });
  assert.equal(final.venue, "Final Field");
  assert.deepEqual(final.source, {
    provider: "espn", label: "ESPN",
    url: "https://www.espn.com/nfl/game/_/gameId/detail-final"
  });
  assert.equal(final.isValid, true);
  assert.deepEqual(final.errors, []);
  assert.equal(JSON.stringify(final).includes("competitions"), false);
  assert.equal(JSON.stringify(final).includes("STATUS_FINAL"), false);
});

test("generic game details preserve explicit nulls for omitted normalized fields", () => {
  const detail = espn.parseGameDetailResponse(readGameDetailFixture(), "nfl").details
    .find((value) => value.providerGameId === "detail-missing");
  assert.equal(detail.participants[0].team.name, null);
  assert.equal(detail.participants[0].team.shortName, null);
  assert.equal(detail.participants[0].score, null);
  assert.equal(detail.participants[0].team.abbreviation, "IND");
  assert.equal(detail.participants[1].team.abbreviation, "JAX");
  assert.equal(detail.status.detail, null);
  assert.equal(detail.status.period, null);
  assert.equal(detail.status.periodLabel, null);
  assert.equal(detail.status.clock, null);
  assert.equal(detail.timing.startTime, null);
  assert.equal(detail.timing.endTime, null);
  assert.equal(detail.timing.lastUpdated, null);
  assert.equal(detail.venue, null);
  assert.equal(detail.source.provider, "espn");
  assert.equal(detail.source.label, "ESPN");
  assert.equal(detail.source.url, "https://www.espn.com/nfl/game/_/gameId/detail-missing");
});

test("generic game-detail model bounds malformed input without raw payload fields", () => {
  const invalid = gameDetails.normalizeDetail(games.createDefaultGame(), {
    provider: "espn", label: "ESPN"
  });
  assert.equal(invalid.isValid, false);
  assert.deepEqual(invalid.participants, [
    {side: "away", team: null, score: null},
    {side: "home", team: null, score: null}
  ]);
  assert.deepEqual(invalid.errors, [{code: "invalid-game"}]);

  const validGame = espn.parseScoreboardResponse(readEspnFixture("nfl-final"), "nfl").games[0];
  assert.deepEqual(gameDetails.normalizeDetails("not-an-array", {}).errors,
    [{index: null, code: "invalid-games"}]);
  const overLimit = gameDetails.normalizeDetails(
    Array.from({length: gameDetails.MAX_DETAILS + 1}, () => validGame), {});
  assert.deepEqual(overLimit, {
    details: [], errors: [{index: null, code: "too-many-games"}]
  });
  assert.equal(JSON.stringify(invalid).includes("raw"), false);
});

test("optional game outcomes project bounded final scores without provider fields", () => {
  const result = espn.parseGameDetailResponse(readEspnFixture("game-detail-outcome"), "nfl");
  assert.deepEqual(result.errors, []);

  const details = Object.fromEntries(result.details.map((detail) => [detail.providerGameId, detail]));
  assert.deepEqual(details["outcome-home"].outcome, {winner: "home", margin: 3});
  assert.equal(details["outcome-missing"].outcome, null);
  assert.equal(details["outcome-malformed"].outcome, null);
  assert.equal(details["outcome-bounded"].outcome, null);
  assert.equal(gameDetails.MAX_OUTCOME_SCORE, 9999);
  assert.equal(JSON.stringify(details["outcome-home"].outcome).includes("providerGameId"), false);
});

test("optional game lines project bounded per-side period scores without provider fields", () => {
  const result = espn.parseGameDetailResponse(readEspnFixture("game-detail-lines"), "nfl");
  assert.deepEqual(result.errors, []);

  const details = Object.fromEntries(result.details.map((detail) => [detail.providerGameId, detail]));
  assert.deepEqual(details["lines-final"].lines, {
    away: [
      {period: 1, value: 0}, {period: 2, value: 7},
      {period: 3, value: 7}, {period: 4, value: 7}
    ],
    home: [
      {period: 1, value: 7}, {period: 2, value: 3},
      {period: 3, value: 7}, {period: 4, value: 7}
    ]
  });
  assert.deepEqual(details["lines-out-of-order"].lines, {
    away: [{period: 1, value: 0}, {period: 2, value: 7}],
    home: [{period: 1, value: 0}, {period: 2, value: 10}]
  });
  assert.equal(details["lines-missing"].lines, null);

  const rejected = ["lines-malformed-entry", "lines-side-mismatch",
    "lines-over-bound", "lines-duplicate-period"];
  rejected.forEach((id) => assert.equal(details[id].lines, null, id));

  assert.equal(gameDetails.MAX_LINE_PERIODS, 12);
  assert.equal(gameDetails.MAX_LINE_PERIOD_NUMBER, 99);
  assert.equal(
    gameDetails.normalizeLineSide(
      Array.from({length: gameDetails.MAX_LINE_PERIODS + 1},
        (_, index) => ({value: 0, period: index + 1}))),
    null);
  assert.equal(JSON.stringify(details["lines-final"].lines).includes("displayValue"), false);
});

test("optional team stats project bounded rows without provider fields", () => {
  const result = espn.parseGameDetailResponse(readEspnFixture("game-detail-stats"), "nfl");
  assert.deepEqual(result.errors, []);

  const details = Object.fromEntries(result.details.map((detail) => [detail.providerGameId, detail]));
  assert.deepEqual(details["stats-final"].stats, {
    away: [
      {key: "hits", label: "Hits", value: 5},
      {key: "errors", label: "Errors", value: 1}
    ],
    home: [
      {key: "hits", label: "Hits", value: 7},
      {key: "errors", label: "Errors", value: 0}
    ]
  });
  assert.deepEqual(details["stats-partial"].stats, {
    away: [{key: "errors", label: "Errors", value: 0}],
    home: [{key: "errors", label: "Errors", value: 3}]
  });

  ["stats-malformed", "stats-over-bound", "stats-missing"].forEach((id) =>
    assert.equal(details[id].stats, null, id));

  assert.equal(gameDetails.MAX_STAT_ROWS, 8);
  assert.equal(gameDetails.MAX_STAT_KEY_LENGTH, 32);
  assert.equal(gameDetails.MAX_STAT_LABEL_LENGTH, 24);
  assert.equal(
    gameDetails.normalizeStatSide(
      Array.from({length: gameDetails.MAX_STAT_ROWS + 1},
        (_, index) => ({key: `stat-${index}`, label: "S", value: index}))),
    null);
  assert.equal(gameDetails.normalizeStatSide([
    {key: "hits", label: "Hits", value: 1},
    {key: "hits", label: "Hits", value: 2}
  ]), null);
  assert.equal(
    gameDetails.normalizeStatSide([{key: "Bad Key", label: "Hits", value: 1}]), null);
  assert.equal(
    gameDetails.normalizeStatSide([
      {key: "x".repeat(gameDetails.MAX_STAT_KEY_LENGTH + 1), label: "Hits", value: 1}
    ]),
    null);
  assert.equal(gameDetails.normalizeStatSide([{key: "hits", label: "", value: 1}]), null);
  assert.equal(
    gameDetails.normalizeStatSide([{key: "hits", label: "Hits", value: 10000}]), null);
  assert.equal(gameDetails.normalizeStats({stats: {
    away: [{key: "hits", label: "Hits", value: 1}],
    home: [{key: "errors", label: "Errors", value: 1}]
  }}), null);
  assert.equal(JSON.stringify(details["stats-final"].stats).includes("displayValue"), false);
});

test("optional live situation projects bounded at-bat state without provider fields", () => {
  const result = espn.parseGameDetailResponse(readEspnFixture("game-detail-situation"), "nfl");
  assert.deepEqual(result.errors, []);

  const details = Object.fromEntries(result.details.map((detail) => [detail.providerGameId, detail]));
  assert.deepEqual(details["situation-live"].situation, {
    balls: 2,
    strikes: 1,
    outs: 1,
    onFirst: true,
    onSecond: false,
    onThird: true,
    lastPlay: "Pitch 3 : Ball 2 to R. Calder"
  });
  assert.equal(details["situation-missing"].situation, null);
  ["situation-no-count", "situation-malformed", "situation-bad-bases",
    "situation-over-bound"].forEach((id) =>
    assert.equal(details[id].situation, null, id));

  const longText = details["situation-long-text"].situation;
  assert.equal(longText.balls, 3);
  assert.equal(longText.strikes, 2);
  assert.equal(longText.outs, 2);
  assert.equal(longText.lastPlay.length, 160);

  assert.equal(gameDetails.MAX_SITUATION_COUNT, 9);
  assert.equal(gameDetails.MAX_SITUATION_TEXT_LENGTH, 160);
  assert.equal(gameDetails.normalizeSituation({situation: {
    balls: gameDetails.MAX_SITUATION_COUNT + 1, strikes: 0, outs: 0,
    onFirst: false, onSecond: false, onThird: false
  }}), null);
  assert.equal(gameDetails.normalizeSituation({situation: {
    balls: 0, strikes: -1, outs: 0,
    onFirst: false, onSecond: false, onThird: false
  }}), null);
  assert.equal(gameDetails.normalizeSituation({situation: {
    balls: 0, strikes: 0, outs: 0
  }}), null);
  assert.equal(gameDetails.normalizeSituation({situation: {
    balls: 1, strikes: 1, outs: 1,
    onFirst: true, onSecond: true, onThird: true,
    lastPlay: "y".repeat(gameDetails.MAX_SITUATION_TEXT_LENGTH + 1)
  }}), null);
  assert.equal(gameDetails.normalizeSituation(null), null);
  assert.equal(JSON.stringify(details["situation-live"]).includes("pitcher"), false);
  assert.equal(JSON.stringify(details["situation-live"].situation).includes("athlete"), false);
  assert.equal(JSON.stringify(details["situation-live"].situation).includes("lastPlayId"), false);

  const view = readSource("components/GameDetailView.qml");
  assert.match(view, /readonly property var situationData: root\.detail\.situation/);
  assert.match(view, /text: root\.finalPresentation \? "Last game situation" : "Game situation"/);
  assert.match(view, /visible: root\.situationData !== null/);
  assert.match(view, /function situationCountLabel\(\)/);
  assert.match(view, /root\.situationOutsLabel\(\)/);
  assert.match(view, /root\.situationAccessibleBases\(\)/);
});

test("optional betting odds project bounded attributed lines without provider fields", () => {
  const result = espn.parseGameDetailResponse(readEspnFixture("game-detail-odds"), "nfl");
  assert.deepEqual(result.errors, []);

  const details = Object.fromEntries(result.details.map((detail) => [detail.providerGameId, detail]));
  assert.deepEqual(details["odds-scheduled"].odds, {
    details: "SUM -3.5",
    overUnder: 48.5,
    provider: "DraftKings"
  });
  assert.equal(details["odds-no-provider"].odds, null);
  assert.deepEqual(details["odds-malformed-ou"].odds, {
    details: "HAR -2",
    overUnder: null,
    provider: "Example Book"
  });
  assert.equal(details["odds-missing"].odds, null);
  assert.equal(details["odds-long-details"].odds.details.length,
    gameDetails.MAX_ODDS_DETAILS_LENGTH);

  assert.equal(gameDetails.MAX_ODDS_DETAILS_LENGTH, 48);
  assert.equal(gameDetails.MAX_ODDS_PROVIDER_LENGTH, 32);
  assert.equal(gameDetails.MAX_ODDS_TOTAL, 999);
  assert.equal(gameDetails.normalizeOdds(null), null);
  assert.equal(gameDetails.normalizeOdds({odds: {details: "SUM -3.5"}}), null);
  assert.equal(gameDetails.normalizeOdds({odds: {
    details: "SUM -3.5", provider: "Book"
  }}).overUnder, null);
  assert.equal(gameDetails.normalizeOdds({odds: {
    details: "SUM -3.5", provider: "Book", overUnder: "high"
  }}), null);
  assert.equal(gameDetails.normalizeOdds({odds: {
    details: "SUM -3.5", provider: "Book", overUnder: 1000
  }}), null);
  assert.equal(gameDetails.normalizeOdds({odds: {
    details: "x".repeat(gameDetails.MAX_ODDS_DETAILS_LENGTH + 1), provider: "Book"
  }}), null);
  assert.equal(gameDetails.normalizeOdds({odds: {
    details: "SUM -3.5", provider: "p".repeat(gameDetails.MAX_ODDS_PROVIDER_LENGTH + 1)
  }}), null);

  const oddsJson = JSON.stringify(details["odds-scheduled"]);
  assert.equal(oddsJson.includes("moneyline"), false);
  assert.equal(oddsJson.includes("pointSpread"), false);
  assert.equal(oddsJson.includes("awayTeamOdds"), false);
  assert.equal(oddsJson.includes("disclaimer"), false);
  assert.equal(oddsJson.includes("sportsbook"), false);

  const runtime = espn.parseScoreboardResponse(readEspnFixture("game-detail-odds"), "nfl");
  assert.deepEqual(runtime.errors, []);
  const runtimeById = Object.fromEntries(runtime.games.map((game) => [game.providerGameId, game]));
  assert.deepEqual(runtimeById["odds-scheduled"].odds, {
    details: "SUM -3.5",
    overUnder: 48.5,
    provider: "DraftKings"
  });
  assert.equal(Object.prototype.hasOwnProperty.call(runtimeById["odds-missing"], "odds"), false);

  const view = readSource("components/GameDetailView.qml");
  assert.match(view, /readonly property var oddsData: root\.showBettingOdds \? root\.detail\.odds : null/);
  assert.match(view, /text: root\.oddsData \? "Pregame odds" : ""/);
  assert.match(view, /visible: root\.oddsData !== null/);
  assert.match(view, /function oddsLabel\(\)/);

  const row = readSource("components/GameRow.qml");
  assert.match(row, /readonly property string oddsSuffix: !root\.resultsHidden && root\.showBettingOdds && root\.game/);
  assert.match(row, /root\.game\.status === "scheduled" && root\.game\.odds/);
  assert.match(row, /\) \+ root\.oddsSuffix/);
});

test("runtime scoreboard parsing carries the same bounded detail records as the detail path", () => {
  ["game-detail-outcome", "game-detail-lines", "game-detail-stats",
    "game-detail-situation", "game-detail-odds"].forEach((name) => {
    const payload = readEspnFixture(name);
    const runtime = espn.parseScoreboardResponse(payload, "nfl");
    assert.deepEqual(runtime.errors, [], name);
    const projected = gameDetails.normalizeDetails(
      runtime.games.map((game) => game), {provider: "espn", label: "ESPN"});
    const expected = espn.parseGameDetailResponse(payload, "nfl");
    assert.deepEqual(projected.details, expected.details, name);
    assert.deepEqual(projected.errors, expected.errors, name);
  });

  const mixed = espn.parseScoreboardResponse(readGameDetailFixture(), "nfl");
  assert.deepEqual(mixed.errors, [{
    provider: "espn",
    league: "nfl",
    endpoint: "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard",
    index: 2,
    code: "invalid-event"
  }]);
  const byId = Object.fromEntries(mixed.games.map((game) => [game.providerGameId, game]));
  ["lines", "stats", "situation", "odds", "links"].forEach((key) =>
    ["detail-scheduled", "detail-missing"].forEach((id) =>
      assert.equal(Object.prototype.hasOwnProperty.call(byId[id], key), false,
        id + ":" + key)));
  assert.equal(JSON.stringify(mixed.games).includes("competitions"), false);
  assert.equal(JSON.stringify(mixed.games).includes("linescores"), false);

  const sparse = gameDetails.normalizeDetail(
    espn.parseScoreboardResponse(readEspnFixture("nfl-final"), "nfl").games[0],
    {provider: "espn", label: "ESPN"});
  assert.equal(sparse.lines, null);
  assert.equal(sparse.stats, null);
  assert.equal(sparse.situation, null);

  const fetch = readSource("services/LeagueFetch.qml");
  assert.equal(fetch.includes("parseScoreboardResponse(payload"), true);
});

test("provider event links project bounded labeled pages beside the source action", () => {
  const result = espn.parseScoreboardResponse(readEspnFixture("game-detail-links"), "nfl");
  assert.deepEqual(result.errors, []);
  const byId = Object.fromEntries(result.games.map((game) => [game.providerGameId, game]));

  assert.deepEqual(byId["links-highlights"].links, [
    {key: "highlights", label: "Highlights",
      url: "https://www.espn.com/video/clip/_/id/49695313/game-highlights"}
  ]);
  assert.deepEqual(byId["links-preview"].links, [
    {key: "preview", label: "Preview", url: "https://www.espn.com/nfl/preview/_/gameId/links-preview"}
  ]);
  assert.deepEqual(byId["links-both"].links, [
    {key: "highlights", label: "Highlights",
      url: "https://www.espn.com/video/clip/_/id/49708153/game-highlights"},
    {key: "preview", label: "Preview", url: "https://www.espn.com/nfl/preview/_/gameId/links-both"}
  ]);
  ["links-rejected-http", "links-missing"].forEach((id) =>
    assert.equal(Object.prototype.hasOwnProperty.call(byId[id], "links"), false, id));
  assert.equal(byId["links-both"].link,
    "https://www.espn.com/nfl/game/_/gameId/links-both");
  assert.equal(espn.MAX_EVENT_LINKS, 2);

  const detail = gameDetails.normalizeDetail(byId["links-both"], {
    provider: "espn", label: "ESPN"
  });
  assert.deepEqual(detail.links, byId["links-both"].links);
  const plain = gameDetails.normalizeDetail(
    espn.parseScoreboardResponse(readEspnFixture("nfl-scheduled"), "nfl").games[0],
    {provider: "espn", label: "ESPN"});
  assert.deepEqual(plain.links, []);
  assert.equal(JSON.stringify(detail.links).includes("rel"), false);

  assert.equal(gameDetails.MAX_DETAIL_LINKS, 2);
  assert.equal(gameDetails.MAX_LINK_URL_LENGTH, 2048);
  assert.deepEqual(
    gameDetails.normalizeDetailLinks({links: [
      {key: "highlights", url: "https://www.espn.com/video/a"},
      {key: "preview", url: "https://www.espn.com/nfl/preview/b"},
      {key: "recap", url: "https://www.espn.com/nfl/recap/c"}
    ]}).map((link) => link.key),
    ["highlights", "preview"]);
  assert.deepEqual(
    gameDetails.normalizeDetailLinks({links: [
      {key: "highlights", url: "https://www.espn.com/a"},
      {key: "highlights", url: "https://www.espn.com/b"}
    ]}),
    [{key: "highlights", label: "Highlights", url: "https://www.espn.com/a"}]);
  ["http://www.espn.com/a", "not-a-url", ""].forEach((url) =>
    assert.deepEqual(gameDetails.normalizeDetailLinks({links: [{key: "preview", url}]}), [],
      url));
  assert.deepEqual(gameDetails.normalizeDetailLinks({links: [
    {key: "preview", url: "https://www.espn.com/a b"}]}), []);
  assert.deepEqual(gameDetails.normalizeDetailLinks({links: [
    {key: "preview", url: "https://www.espn.com/" + "a".repeat(2100)}]}), []);
  assert.deepEqual(gameDetails.normalizeDetailLinks({links: ["nope"]}), []);
  assert.deepEqual(gameDetails.normalizeDetailLinks(null), []);

  const view = readSource("components/GameDetailView.qml");
  assert.match(view, /readonly property var extraLinks: root\.detail\.links \|\| \[\]/);
  assert.match(view, /model: root\.extraLinks/);
  assert.equal(
    view.includes('Quickshell.execDetached(["omarchy-launch-browser", url])'), true);
  assert.equal(view.includes('url.indexOf("https://") !== 0'), true);
});

test("loaded game rows route to local detail while keeping the safe source action", () => {
  const fixture = readGameDetailRouteFixture();
  const game = espn.parseScoreboardResponse(readEspnFixture("nfl-final"), "nfl").games[0];
  const row = resultRows.flatten({
    kind: "league", leagueId: "nfl", displayName: "NFL", pinnedGames: [game], otherGames: [],
    loading: false, stale: false, errorCode: "", availability: "ready"
  }, "nfl").find((value) => value.kind === "game");
  assert.deepEqual(row.action, Object.assign({}, fixture.rowAction, {enabled: true}));
  assert.equal(resultRows.flatten({
    kind: "league", leagueId: "nfl", displayName: "NFL",
    pinnedGames: [Object.assign({}, game, {isValid: false})], otherGames: [],
    loading: false, stale: false, errorCode: "", availability: "ready"
  }, "nfl").find((value) => value.kind === "game").action.enabled, false);

  const panel = readSource("Panel.qml");
  const gameRow = readSource("components/GameRow.qml");
  const detail = readSource("components/GameDetailView.qml");
  const source = readSource("components/SourceLinkButton.qml");
  assert.match(source, /ProviderUrlPolicy\.safeGameUrl\(root\.sourceUrl\)/);
  assert.match(panel, /function openGameDetail\(game\)/);
  assert.match(panel, /onPrimaryActionRequested: \{\s+root\.setSelectedRow\(index\)\s+root\.resultActionFocus = ""\s+root\.openGameDetail\(gameValue\)/);
  assert.match(gameRow, /if \(root\.game && root\.game\.isValid === true\) root\.primaryActionRequested\(\)/);
  assert.match(detail, /GameDetailModel\.normalizeDetail\(root\.game, root\.sourceMetadata\)/);
  assert.match(detail, /SourceLinkButton \{/);
  assert.match(source, /Quickshell\.execDetached\(\["omarchy-launch-browser", safeUrl\]\)/);
});

test("game detail keeps missing scores neutral and hides unavailable optional sections", () => {
  const fixture = readGameDetailRouteFixture();
  const detail = readSource("components/GameDetailView.qml");
  const matchup = readSource("components/MatchupScoreboard.qml");
  fixture.sparsePlaceholders.forEach((placeholder) => assert.equal(detail.includes(placeholder), true));
  assert.match(detail, /function valueOrDash\(value\)/);
  assert.match(detail, /detail: root\.detail/);
  assert.match(matchup, /readonly property var participants: root\.normalized\.participants/);
  assert.match(matchup, /Formatters\.formatScoreboardTeamScore\(/);
  assert.match(matchup, /text: root\.scoreText\(0\)/);
  assert.match(matchup, /text: root\.scoreText\(1\)/);
  assert.match(matchup, /readonly property bool showScores: !root\.resultsHidden && !root\.scheduled/);
  assert.match(detail, /root\.detail\.status/);
  assert.match(detail, /root\.detail\.timing\.startTime/);
  assert.match(detail, /root\.detail\.venue/);
});

test("game detail renders optional outcome and bounded lines with null placeholders", () => {
  const detail = readSource("components/GameDetailView.qml");
  const gameDetail = readSource("model/GameDetailModel.js");
  const panel = readSource("Panel.qml");

  assert.equal(panel.includes("property bool detailOpen"), true);
  assert.match(detail, /function outcomeLabel\(\)/);
  assert.match(detail, /visible: root\.finalPresentation && root\.outcomeLabel\(\) !== null/);
  assert.match(detail, /text: root\.outcomeLabel\(\) \|\| ""/);
  assert.match(detail, /readonly property var linesData: root\.detail\.lines/);
  assert.match(detail, /visible: root\.linesData !== null/);
  assert.match(detail, /value === null \|\| value === undefined \|\| value === "" \? "—"/);
  assert.match(detail, /root\.linePeriods\(\)/);
  assert.match(detail, /root\.lineValues\(linesSideRow\.modelData\)/);
  assert.match(gameDetail, /MAX_LINE_PERIODS = 12/);
  assert.match(detail, /readonly property var statsData: root\.detail\.stats/);
  assert.match(detail, /text: "Team stats"/);
  assert.match(detail, /visible: root\.statsData !== null/);
  assert.match(detail, /root\.statRows\(\)/);

  const final = espn.parseGameDetailResponse(readEspnFixture("game-detail-lines"), "nfl")
    .details.find((value) => value.providerGameId === "lines-final");
  assert.equal(final.outcome.winner, "home");
  assert.equal(final.outcome.margin, 3);
  assert.equal(final.lines.away.length, 4);
  assert.equal(final.lines.home.length, 4);

  const sparse = espn.parseGameDetailResponse(readEspnFixture("game-detail-lines"), "nfl")
    .details.find((value) => value.providerGameId === "lines-missing");
  assert.equal(sparse.lines, null);
});

test("game detail back and Escape close only the local detail route first", () => {
  const fixture = readGameDetailRouteFixture();
  const panel = readSource("Panel.qml");
  const detail = readSource("components/GameDetailView.qml");
  assert.equal(fixture.detailActions.back, "close-detail");
  assert.equal(fixture.detailActions.escapeWhileOpen, "close-detail");
  assert.equal(fixture.detailActions.escapeFromScores, "close-panel");
  assert.match(panel, /onCloseRequested: root\.detailOpen \? root\.closeDetail\(\)/);
  assert.match(panel, /function closeDetail\(\)/);
  assert.match(panel, /root\.detailOpen = false/);
  assert.match(panel, /onBackRequested: root\.closeDetail\(\)/);
  assert.match(detail, /onClicked: root\.backRequested\(\)/);
  assert.match(detail, /function activateCursor\(\)/);
});

test("game detail hides internal game ids and scrolls within the panel bounds", () => {
  const detail = readSource("components/GameDetailView.qml");

  assert.equal(detail.includes("root.detail.id"), false);
  assert.equal(detail.includes("gameIdLabel"), false);
  assert.equal((detail.match(/root\.detail\.providerGameId/g) || []).length, 0);
  assert.match(detail, /Accessible\.name: "Game details for "/);

  assert.match(detail, /Flickable \{/);
  assert.match(detail, /id: detailScroll/);
  assert.match(detail, /contentHeight: detailColumn\.implicitHeight/);
  assert.match(detail, /clip: true/);
  assert.match(detail, /interactive: contentHeight > height/);
  assert.match(detail, /ScrollBar\.vertical/);
  assert.match(detail, /function ensureVisible\(item\)/);
  assert.match(detail, /root\.ensureVisible\(target\)/);
  assert.match(detail, /detailScroll\.contentY = 0/);
});

test("detail height requests obey their supplied viewport fraction and fixed cap", () => {
  const tokens = {minimum: 320, fixedCap: 600, viewportFraction: 0.5};
  assert.equal(panelLayout.detailContentRequest(400, 720, tokens), 360);
  assert.equal(panelLayout.detailContentRequest(200, 720, tokens), 320);
  assert.equal(panelLayout.detailContentRequest(300, 720, tokens), 320);
  assert.equal(panelLayout.detailContentRequest(900, 1440, tokens), 600);
  assert.equal(panelLayout.detailContentRequest(900, 0, tokens), 600);
  assert.equal(panelLayout.detailContentRequest(900, undefined, tokens), 600);
  assert.equal(panelLayout.detailContentRequest(900, "bad", tokens), 600);
  assert.equal(panelLayout.detailContentRequest(900, 500, tokens), 320);

  const panel = readSource("Panel.qml");
  assert.match(panel, /PanelLayout\.detailContentRequest\(/);
  assert.match(panel, /panel && panel\.screen \? panel\.screen\.height : 0/);
  assert.match(panel, /viewportFraction: 0\.65/);
  const productionTokens = {minimum: 320, fixedCap: 600, viewportFraction: 0.65};
  assert.equal(panelLayout.detailContentRequest(900, 720, productionTokens), 468);
  assert.equal(panelLayout.detailContentRequest(900, 1440, productionTokens), 600);
  assert.equal(panelLayout.detailContentRequest(900, 0, productionTokens), 600);
});

test("popup insets follow the visible ticker height and placement", () => {
  const bottom = {position: "bottom", height: 43};
  const top = {position: "top", height: 43};
  assert.deepEqual(panelLayout.tickerInsets(bottom, "top"), {margin: 0, gap: 0, oppositeHeight: 43});
  assert.deepEqual(panelLayout.tickerInsets(top, "bottom"), {margin: 0, gap: 0, oppositeHeight: 43});
  assert.deepEqual(panelLayout.tickerInsets(bottom, "bottom"), {margin: 0, gap: 43, oppositeHeight: 0});
  assert.deepEqual(panelLayout.tickerInsets(top, "top"), {margin: 0, gap: 43, oppositeHeight: 0});
  assert.deepEqual(panelLayout.tickerInsets(top, "left"), {margin: 43, gap: 0, oppositeHeight: 0});
  assert.deepEqual(panelLayout.tickerInsets(bottom, "right"), {margin: 43, gap: 0, oppositeHeight: 0});
  assert.deepEqual(panelLayout.tickerInsets(null, "top"), {margin: 0, gap: 0, oppositeHeight: 0});
});

test("NHL next-game lookup uses the schedule endpoint and keeps normalized games", () => {
  assert.equal(nhl.buildNextGamesUrl("2026-10-01"),
    "https://api-web.nhle.com/v1/schedule/2026-10-01");
  assert.equal(nhl.buildNextGamesUrl("20261001"), null);
  const result = nhl.parseScheduleResponse({gameWeek: [], nextStartDate: "2026-10-08"});
  assert.deepEqual(result, {games: [], errors: [], nextDateKey: "2026-10-08"});
});

test("NHL lookahead requires progress and caches a bounded safe outcome", () => {
  const selected = "2026-08-19";
  const requested = "2026-08-20";
  const parsed = (name) => nhl.parseScheduleResponse(readLookaheadFixture(name));

  assert.deepEqual(lookahead.decideNextDate(selected, requested,
    parsed("repeated").nextDateKey, 1), {kind: "finish", reason: "non-progressing-date"});
  assert.deepEqual(lookahead.decideNextDate(selected, requested,
    parsed("earlier").nextDateKey, 1), {kind: "finish", reason: "non-progressing-date"});
  assert.deepEqual(lookahead.decideNextDate(selected, requested,
    parsed("malformed").nextDateKey, 1), {kind: "finish", reason: "invalid-date"});
  assert.deepEqual(lookahead.decideNextDate(selected, requested,
    parsed("malformed-response").nextDateKey, 1), {kind: "finish", reason: "invalid-date"});
  assert.deepEqual(lookahead.decideNextDate(selected, requested,
    parsed("valid-later").nextDateKey, 1), {
    kind: "request", dateKey: "2026-08-21", hopCount: 2
  });
  const next = nextEvent.findNext(parsed("valid-later").games, selected);
  assert.equal(next.dateKey, "2026-08-21");
  assert.equal(next.game.providerGameId, "2026020099");
  assert.deepEqual(lookahead.decideNextDate(selected, requested,
    parsed("over-limit").nextDateKey, lookahead.MAX_HOPS), {
    kind: "finish", reason: "hop-limit"
  });
});

test("date model provides a stable local carousel and provider query keys", () => {
  assert.equal(dateModel.isDateKey("2026-08-19"), true);
  assert.equal(dateModel.isDateKey("2026-02-30"), false);
  assert.equal(dateModel.addDays("2026-08-19", -1), "2026-08-18");
  assert.equal(dateModel.addDays("2026-08-19", 1), "2026-08-20");
  assert.equal(dateModel.providerDateKey("2026-08-19"), "20260819");
  assert.equal(dateModel.displayLabel("2026-08-19", "2026-08-19"), "Today");
  assert.equal(dateModel.displayLabel("2026-08-18", "2026-08-19"), "Yesterday");
  assert.equal(dateModel.displayLabel("2026-08-20", "2026-08-19"), "Tomorrow");
  assert.equal(dateModel.displayLabel("2026-08-15", "2026-08-19"), "4 days ago");
  assert.equal(dateModel.displayLabel("2026-08-25", "2026-08-19"), "6 days from now");
  assert.equal(dateModel.shortDateLabel("2026-08-22"), "Sat, Aug 22");
  assert.equal(dateModel.calendarDistance("2026-08-22", "2026-08-19"), 3);
  assert.deepEqual(dateModel.carouselDates("2026-08-19", 2).map((day) => day.key), [
    "2026-08-17", "2026-08-18", "2026-08-19", "2026-08-20", "2026-08-21"
  ]);
  assert.equal(dateModel.dateKeyFromTimestamp("2026-08-19T23:00:00.000Z").length, 10);
});

test("next-event model chooses the first future active date and ignores canceled games", () => {
  const makeGame = (id, startTime, status = "scheduled") => ({
    id, startTime, status, isValid: true
  });
  const result = nextEvent.findNext([
    makeGame("same-day", "2026-08-19T08:00:00.000Z"),
    makeGame("canceled", "2026-08-20T08:00:00.000Z", "canceled"),
    makeGame("later", "2026-08-22T12:00:00.000Z"),
    makeGame("first", "2026-08-21T12:00:00.000Z")
  ], "2026-08-19");
  assert.equal(result.dateKey, "2026-08-21");
  assert.equal(result.game.id, "first");
  assert.equal(nextEvent.findNext([], "2026-08-19"), null);
});

test("scoreboard composition only exposes games for the selected date", () => {
  const makeGame = (id, startTime) => ({
    id, providerGameId: id, league: "nhl", startTime, isValid: true,
    status: "scheduled", awayTeam: {id: "nhl:1", abbreviation: "A"},
    homeTeam: {id: "nhl:2", abbreviation: "H"}
  });
  const states = [{
    leagueId: "nhl", displayName: "NHL", hasData: true,
    games: [
      makeGame("yesterday", "2026-08-18T18:00:00.000Z"),
      makeGame("today", "2026-08-19T18:00:00.000Z"),
      makeGame("tomorrow", "2026-08-20T18:00:00.000Z")
    ]
  }];
  assert.deepEqual(scoreboard.compose(states, ["nhl"], [], null, "2026-08-19")
    .games.map((game) => game.id), ["today"]);
  assert.deepEqual(scoreboard.compose(states, ["nhl"], [], null, "2026-08-20")
    .games.map((game) => game.id), ["tomorrow"]);
});

function assertEspnNormalizedGame(game, league) {
  assert.equal(game.isValid, true);
  assert.equal(game.league, league);
  assert.deepEqual(Object.keys(game).sort(), [
    "awayScore", "awayTeam", "broadcasts", "clock", "endTime", "homeScore", "homeTeam",
    "id", "isValid", "lastUpdated", "league", "link", "period", "periodLabel",
    "providerGameId", "startTime", "status", "statusDetail", "venue"
  ].sort());
  assert.equal(JSON.stringify(game).includes("competitions"), false);
  assert.equal(JSON.stringify(game).includes("STATUS_"), false);
}

test("ESPN provider maps scheduled events and nested team fields", () => {
  const result = espn.parseScoreboardResponse(readEspnFixture("scheduled"), "nfl");
  assert.equal(result.errors.length, 0);
  assert.equal(result.games.length, 1);
  const [game] = result.games;
  assertEspnNormalizedGame(game, "nfl");
  assert.equal(game.status, "scheduled");
  assert.equal(game.providerGameId, "401873272");
  assert.equal(game.startTime, "2026-08-13T23:00:00.000Z");
  assert.equal(game.awayTeam.id, "nfl:8");
  assert.equal(game.homeTeam.abbreviation, "CIN");
  assert.equal(game.clock, null);
  assert.equal(game.link, "https://www.espn.com/nfl/game/_/gameId/401873272");
});

test("NFL scheduled fixture preserves identity and null score state", () => {
  const game = espn.parseScoreboardResponse(readEspnFixture("nfl-scheduled"), "nfl").games[0];
  assertEspnNormalizedGame(game, "nfl");
  assert.equal(game.providerGameId, "401772901");
  assert.equal(game.startTime, "2026-09-13T17:00:00.000Z");
  assert.equal(game.status, "scheduled");
  assert.equal(game.statusDetail, "Sun, Sep 13 at 1:00 PM EDT");
  assert.equal(game.period, null);
  assert.equal(game.clock, null);
  assert.equal(game.awayTeam.id, "nfl:2");
  assert.equal(game.homeTeam.id, "nfl:17");
  assert.equal(game.awayScore, null);
  assert.equal(game.homeScore, null);
});

test("NFL live fixture maps football period, clock, and score", () => {
  const game = espn.parseScoreboardResponse(readEspnFixture("nfl-live"), "nfl").games[0];
  assertEspnNormalizedGame(game, "nfl");
  assert.equal(game.providerGameId, "401772902");
  assert.equal(game.status, "live");
  assert.equal(game.statusDetail, "3rd");
  assert.equal(game.period, 3);
  assert.equal(game.periodLabel, "3rd");
  assert.equal(game.clock, "6:42");
  assert.equal(game.awayScore, 14);
  assert.equal(game.homeScore, 17);
  assert.equal(game.awayTeam.id, "nfl:33");
  assert.equal(game.homeTeam.id, "nfl:12");
});

test("NCAA Football fixtures normalize all required states and provider extras", () => {
  const scheduled = espn.parseScoreboardResponse(
    readEspnFixture("ncaaf-scheduled"), "college-football").games[0];
  assertEspnNormalizedGame(scheduled, "college-football");
  assert.equal(scheduled.id, "college-football:401856766");
  assert.equal(scheduled.status, "scheduled");
  assert.equal(scheduled.awayTeam.id, "college-football:153");
  assert.equal(scheduled.homeTeam.id, "college-football:2628");
  assert.equal(scheduled.awayScore, null);
  assert.equal(scheduled.homeScore, null);
  assert.equal(scheduled.venue, "Aviva Stadium");
  assert.equal(JSON.stringify(scheduled).includes("curatedRank"), false);
  assert.equal(JSON.stringify(scheduled).includes("neutralSite"), false);

  const live = espn.parseScoreboardResponse(readEspnFixture("ncaaf-live"), "college-football").games[0];
  assert.equal(live.status, "live");
  assert.equal(live.period, 3);
  assert.equal(live.periodLabel, "3rd");
  assert.equal(live.clock, "6:42");
  assert.equal(live.awayScore, 14);
  assert.equal(live.homeScore, 17);

  const intermission = espn.parseScoreboardResponse(
    readEspnFixture("ncaaf-intermission"), "college-football").games[0];
  assert.equal(intermission.status, "intermission");
  assert.equal(intermission.period, 2);
  assert.equal(intermission.periodLabel, "Halftime");

  const final = espn.parseScoreboardResponse(readEspnFixture("ncaaf-final"), "college-football").games[0];
  assert.equal(final.status, "final");
  assert.equal(final.period, 4);
  assert.equal(final.awayScore, 27);
  assert.equal(final.homeScore, 9);

  assert.deepEqual(espn.parseScoreboardResponse(readEspnFixture("ncaaf-empty"), "college-football"), {
    games: [], errors: []
  });
  assert.equal(espn.parseScoreboardResponse(
    readEspnFixture("ncaaf-malformed"), "college-football").games.length, 0);
  const mixed = espn.parseScoreboardResponse(readEspnFixture("ncaaf-mixed"), "college-football");
  assert.equal(mixed.games.length, 1);
  assert.deepEqual(mixed.errors, [{
    provider: "espn",
    league: "college-football",
    endpoint: "https://site.api.espn.com/apis/site/v2/sports/football/college-football/scoreboard",
    index: 1,
    code: "invalid-event"
  }]);
});

test("Premier League fixtures normalize soccer states, draws, and bounded extras", () => {
  const scheduled = espn.parseScoreboardResponse(
    readEspnFixture("epl-scheduled"), "eng.1").games[0];
  assertEspnNormalizedGame(scheduled, "eng.1");
  assert.equal(scheduled.id, "eng.1:401879301");
  assert.equal(scheduled.status, "scheduled");
  assert.equal(scheduled.awayTeam.id, "eng.1:388");
  assert.equal(scheduled.homeTeam.id, "eng.1:359");
  assert.equal(scheduled.awayScore, null);
  assert.equal(scheduled.homeScore, null);
  assert.equal(scheduled.venue, "Emirates Stadium");

  const live = espn.parseScoreboardResponse(readEspnFixture("epl-live"), "eng.1").games[0];
  assert.equal(live.status, "live");
  assert.equal(live.period, 2);
  assert.equal(live.periodLabel, "78'");
  assert.equal(live.clock, "78'");
  assert.equal(live.awayScore, 0);
  assert.equal(live.homeScore, 2);

  const intermission = espn.parseScoreboardResponse(
    readEspnFixture("epl-intermission"), "eng.1").games[0];
  assert.equal(intermission.status, "intermission");
  assert.equal(intermission.period, 1);
  assert.equal(intermission.periodLabel, "Halftime");

  const final = espn.parseScoreboardResponse(readEspnFixture("epl-final"), "eng.1").games[0];
  assert.equal(final.status, "final");
  assert.equal(final.awayScore, 1);
  assert.equal(final.homeScore, 1);
  assert.equal(final.statusDetail, "FT");

  assert.equal(espn.parseScoreboardResponse(
    readEspnFixture("epl-postponed"), "eng.1").games[0].status, "postponed");
  assert.equal(espn.parseScoreboardResponse(
    readEspnFixture("epl-canceled"), "eng.1").games[0].status, "canceled");
  assert.deepEqual(espn.parseScoreboardResponse(readEspnFixture("epl-empty"), "eng.1"), {
    games: [], errors: []
  });
  assert.equal(espn.parseScoreboardResponse(
    readEspnFixture("epl-malformed"), "eng.1").games.length, 0);

  const mixed = espn.parseScoreboardResponse(readEspnFixture("epl-mixed"), "eng.1");
  assert.deepEqual(mixed.games.map((game) => game.status), ["final", "postponed", "canceled"]);
  assert.deepEqual(mixed.errors, [{
    provider: "espn",
    league: "eng.1",
    endpoint: "https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/scoreboard",
    index: 3,
    code: "invalid-event"
  }]);
  assert.equal(JSON.stringify(mixed).includes("STATUS_"), false);
});

test("MLS fixtures normalize soccer states, draws, and isolated edge responses", () => {
  const scheduled = espn.parseScoreboardResponse(
    readEspnFixture("mls-scheduled"), "usa.1").games[0];
  assertEspnNormalizedGame(scheduled, "usa.1");
  assert.equal(scheduled.id, "usa.1:761725");
  assert.equal(scheduled.status, "scheduled");
  assert.equal(scheduled.awayTeam.id, "usa.1:189");
  assert.equal(scheduled.homeTeam.id, "usa.1:193");
  assert.equal(scheduled.venue, "Audi Field");
  assert.equal(scheduled.awayScore, null);
  assert.equal(scheduled.homeScore, null);

  const live = espn.parseScoreboardResponse(readEspnFixture("mls-live"), "usa.1").games[0];
  assert.equal(live.status, "live");
  assert.equal(live.period, 2);
  assert.equal(live.periodLabel, "72'");
  assert.equal(live.clock, "72'");
  assert.equal(live.awayScore, 1);
  assert.equal(live.homeScore, 2);

  const intermission = espn.parseScoreboardResponse(
    readEspnFixture("mls-intermission"), "usa.1").games[0];
  assert.equal(intermission.status, "intermission");
  assert.equal(intermission.period, 1);
  assert.equal(intermission.periodLabel, "Halftime");

  const final = espn.parseScoreboardResponse(readEspnFixture("mls-final"), "usa.1").games[0];
  assert.equal(final.status, "final");
  assert.equal(final.awayScore, 2);
  assert.equal(final.homeScore, 2);
  assert.equal(final.statusDetail, "FT");

  assert.equal(espn.parseScoreboardResponse(
    readEspnFixture("mls-postponed"), "usa.1").games[0].status, "postponed");
  assert.equal(espn.parseScoreboardResponse(
    readEspnFixture("mls-canceled"), "usa.1").games[0].status, "canceled");
  assert.deepEqual(espn.parseScoreboardResponse(readEspnFixture("mls-empty"), "usa.1"), {
    games: [], errors: []
  });
  assert.equal(espn.parseScoreboardResponse(
    readEspnFixture("mls-malformed"), "usa.1").games.length, 0);

  const mixed = espn.parseScoreboardResponse(readEspnFixture("mls-mixed"), "usa.1");
  assert.deepEqual(mixed.games.map((game) => game.status), ["final", "postponed", "canceled"]);
  assert.deepEqual(mixed.errors, [{
    provider: "espn",
    league: "usa.1",
    endpoint: "https://site.api.espn.com/apis/site/v2/sports/soccer/usa.1/scoreboard",
    index: 3,
    code: "invalid-event"
  }]);
  assert.equal(JSON.stringify(mixed).includes("STATUS_"), false);
});

test("NCAA Men's Basketball fixtures normalize halves, final, empty, and malformed states", () => {
  const scheduled = espn.parseScoreboardResponse(
    readEspnFixture("ncaab-scheduled"), "mens-college-basketball").games[0];
  assertEspnNormalizedGame(scheduled, "mens-college-basketball");
  assert.equal(scheduled.id, "mens-college-basketball:401912207");
  assert.equal(scheduled.status, "scheduled");
  assert.equal(scheduled.awayTeam.id, "mens-college-basketball:44");
  assert.equal(scheduled.homeTeam.id, "mens-college-basketball:2132");
  assert.equal(scheduled.awayScore, null);
  assert.equal(scheduled.homeScore, null);
  assert.equal(scheduled.venue, "Fifth Third Arena");

  const live = espn.parseScoreboardResponse(
    readEspnFixture("ncaab-live"), "mens-college-basketball").games[0];
  assert.equal(live.status, "live");
  assert.equal(live.period, 1);
  assert.equal(live.periodLabel, "1st Half");
  assert.equal(live.clock, "12:34");
  assert.equal(live.awayScore, 31);
  assert.equal(live.homeScore, 38);

  const halftime = espn.parseScoreboardResponse(
    readEspnFixture("ncaab-intermission"), "mens-college-basketball").games[0];
  assert.equal(halftime.status, "intermission");
  assert.equal(halftime.period, 1);
  assert.equal(halftime.periodLabel, "Halftime");

  const final = espn.parseScoreboardResponse(
    readEspnFixture("ncaab-final"), "mens-college-basketball").games[0];
  assert.equal(final.status, "final");
  assert.equal(final.period, 2);
  assert.equal(final.awayScore, 78);
  assert.equal(final.homeScore, 82);
  assert.equal(final.statusDetail, "Final");

  assert.deepEqual(espn.parseScoreboardResponse(readEspnFixture("ncaab-empty"),
    "mens-college-basketball"), {games: [], errors: []});
  assert.equal(espn.parseScoreboardResponse(readEspnFixture("ncaab-malformed"),
    "mens-college-basketball").games.length, 0);
  const mixed = espn.parseScoreboardResponse(readEspnFixture("ncaab-mixed"),
    "mens-college-basketball");
  assert.equal(mixed.games.length, 1);
  assert.deepEqual(mixed.errors, [{
    provider: "espn",
    league: "mens-college-basketball",
    endpoint: "https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/scoreboard",
    index: 1,
    code: "invalid-event"
  }]);
  assert.equal(JSON.stringify(mixed).includes("STATUS_"), false);
  assert.equal(JSON.stringify(live).includes("competitions"), false);
});

test("NFL halftime fixture maps to canonical intermission", () => {
  const game = espn.parseScoreboardResponse(readEspnFixture("nfl-halftime"), "nfl").games[0];
  assertEspnNormalizedGame(game, "nfl");
  assert.equal(game.providerGameId, "401772903");
  assert.equal(game.status, "intermission");
  assert.equal(game.statusDetail, "Halftime");
  assert.equal(game.period, 2);
  assert.equal(game.periodLabel, "Halftime");
  assert.equal(game.clock, "0:00");
  assert.equal(game.awayScore, 13);
  assert.equal(game.homeScore, 10);
});

test("NFL final fixture maps completed score and preserves bounded link/venue", () => {
  const game = espn.parseScoreboardResponse(readEspnFixture("nfl-final"), "nfl").games[0];
  assertEspnNormalizedGame(game, "nfl");
  assert.equal(game.providerGameId, "401772904");
  assert.equal(game.status, "final");
  assert.equal(game.statusDetail, "Final");
  assert.equal(game.period, 4);
  assert.equal(game.clock, "0:00");
  assert.equal(game.awayScore, 21);
  assert.equal(game.homeScore, 24);
  assert.equal(game.venue, "Lumen Field");
  assert.equal(game.link, "https://www.espn.com/nfl/game/_/gameId/401772904");
});

test("NFL malformed sibling stays isolated with bounded provider context", () => {
  const result = espn.parseScoreboardResponse(readEspnFixture("nfl-mixed"), "nfl");
  assert.equal(result.games.length, 1);
  assert.equal(result.games[0].providerGameId, "401772905");
  assert.equal(result.games[0].league, "nfl");
  assert.deepEqual(result.errors, [{
    provider: "espn",
    league: "nfl",
    endpoint: "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard",
    index: 1,
    code: "invalid-event"
  }]);
  assert.equal(JSON.stringify(result).includes("Incomplete Away"), false);
  assert.equal(JSON.stringify(result).includes("competitions"), false);
});

test("MLB scheduled fixture preserves identity, start time, and null score state", () => {
  const game = espn.parseScoreboardResponse(readEspnFixture("mlb-scheduled"), "mlb").games[0];
  assertEspnNormalizedGame(game, "mlb");
  assert.equal(game.providerGameId, "401810001");
  assert.equal(game.startTime, "2026-08-17T23:10:00.000Z");
  assert.equal(game.status, "scheduled");
  assert.equal(game.statusDetail, "Mon, Aug 17 at 7:10 PM EDT");
  assert.equal(game.period, null);
  assert.equal(game.periodLabel, null);
  assert.equal(game.clock, null);
  assert.equal(game.awayTeam.id, "mlb:10");
  assert.equal(game.homeTeam.id, "mlb:2");
  assert.equal(game.awayScore, null);
  assert.equal(game.homeScore, null);
  assert.equal(game.venue, "Fenway Park");
  assert.equal(game.homeTeam.primaryColor, "#bd3039");
  assert.equal(game.link, "https://www.espn.com/mlb/game/_/gameId/401810001");
});

test("MLB live fixture maps bottom-inning detail, period, clock, and score", () => {
  const game = espn.parseScoreboardResponse(readEspnFixture("mlb-live"), "mlb").games[0];
  assertEspnNormalizedGame(game, "mlb");
  assert.equal(game.providerGameId, "401810002");
  assert.equal(game.startTime, "2026-08-16T20:10:00.000Z");
  assert.equal(game.status, "live");
  assert.equal(game.statusDetail, "Bottom 7th");
  assert.equal(game.period, 7);
  assert.equal(game.periodLabel, "Bottom 7th");
  assert.equal(game.clock, "0:00");
  assert.equal(game.awayTeam.id, "mlb:25");
  assert.equal(game.homeTeam.id, "mlb:19");
  assert.equal(game.awayScore, 5);
  assert.equal(game.homeScore, 4);
  assert.equal(game.venue, "Dodger Stadium");
  assert.equal(game.link, "https://www.espn.com/mlb/game/_/gameId/401810002");
});

test("MLB final fixture maps completed score and bounded venue/link", () => {
  const game = espn.parseScoreboardResponse(readEspnFixture("mlb-final"), "mlb").games[0];
  assertEspnNormalizedGame(game, "mlb");
  assert.equal(game.providerGameId, "401810003");
  assert.equal(game.startTime, "2026-08-15T20:10:00.000Z");
  assert.equal(game.status, "final");
  assert.equal(game.statusDetail, "Final");
  assert.equal(game.period, 9);
  assert.equal(game.periodLabel, null);
  assert.equal(game.clock, "0:00");
  assert.equal(game.awayTeam.id, "mlb:13");
  assert.equal(game.homeTeam.id, "mlb:18");
  assert.equal(game.awayScore, 6);
  assert.equal(game.homeScore, 2);
  assert.equal(game.venue, "Daikin Park");
  assert.equal(game.link, "https://www.espn.com/mlb/game/_/gameId/401810003");
});

test("MLB malformed sibling stays isolated with bounded provider context", () => {
  const result = espn.parseScoreboardResponse(readEspnFixture("mlb-mixed"), "mlb");
  assert.equal(result.games.length, 1);
  assertEspnNormalizedGame(result.games[0], "mlb");
  assert.equal(result.games[0].providerGameId, "401810004");
  assert.equal(result.games[0].statusDetail, "Top 9th");
  assert.deepEqual(result.errors, [{
    provider: "espn",
    league: "mlb",
    endpoint: "https://site.api.espn.com/apis/site/v2/sports/baseball/mlb/scoreboard",
    index: 1,
    code: "invalid-event"
  }]);
  assert.equal(JSON.stringify(result).includes("Incomplete MLB Away"), false);
  assert.equal(JSON.stringify(result).includes("competitions"), false);
  assert.equal(JSON.stringify(result).includes("STATUS_"), false);
});

test("NBA scheduled fixture preserves identity, start time, and null score state", () => {
  const game = espn.parseScoreboardResponse(readEspnFixture("nba-scheduled"), "nba").games[0];
  assertEspnNormalizedGame(game, "nba");
  assert.equal(game.providerGameId, "401810101");
  assert.equal(game.startTime, "2026-10-22T23:00:00.000Z");
  assert.equal(game.status, "scheduled");
  assert.equal(game.statusDetail, "Thu, Oct 22 at 7:00 PM EDT");
  assert.equal(game.period, null);
  assert.equal(game.periodLabel, null);
  assert.equal(game.clock, null);
  assert.equal(game.awayTeam.id, "nba:13");
  assert.equal(game.homeTeam.id, "nba:2");
  assert.equal(game.awayScore, null);
  assert.equal(game.homeScore, null);
  assert.equal(game.venue, "TD Garden");
  assert.equal(game.link, "https://www.espn.com/nba/game/_/gameId/401810101");
});

test("NBA live fixture maps quarter, clock, detail, and score", () => {
  const game = espn.parseScoreboardResponse(readEspnFixture("nba-live"), "nba").games[0];
  assertEspnNormalizedGame(game, "nba");
  assert.equal(game.providerGameId, "401810102");
  assert.equal(game.startTime, "2026-10-23T23:00:00.000Z");
  assert.equal(game.status, "live");
  assert.equal(game.statusDetail, "3rd Quarter");
  assert.equal(game.period, 3);
  assert.equal(game.periodLabel, "3rd Quarter");
  assert.equal(game.clock, "4:37");
  assert.equal(game.awayTeam.id, "nba:25");
  assert.equal(game.homeTeam.id, "nba:7");
  assert.equal(game.awayScore, 91);
  assert.equal(game.homeScore, 88);
  assert.equal(game.venue, "Ball Arena");
  assert.equal(game.link, "https://www.espn.com/nba/game/_/gameId/401810102");
});

test("NBA halftime fixture maps to canonical intermission", () => {
  const game = espn.parseScoreboardResponse(readEspnFixture("nba-halftime"), "nba").games[0];
  assertEspnNormalizedGame(game, "nba");
  assert.equal(game.providerGameId, "401810103");
  assert.equal(game.status, "intermission");
  assert.equal(game.statusDetail, "Halftime");
  assert.equal(game.period, 2);
  assert.equal(game.periodLabel, "Halftime");
  assert.equal(game.clock, "0:00");
  assert.equal(game.awayTeam.id, "nba:28");
  assert.equal(game.homeTeam.id, "nba:20");
  assert.equal(game.awayScore, 49);
  assert.equal(game.homeScore, 54);
  assert.equal(game.venue, null);
  assert.equal(game.link, "https://www.espn.com/nba/game/_/gameId/401810103");
});

test("NBA final fixture maps completed score and bounded venue/link", () => {
  const game = espn.parseScoreboardResponse(readEspnFixture("nba-final"), "nba").games[0];
  assertEspnNormalizedGame(game, "nba");
  assert.equal(game.providerGameId, "401810104");
  assert.equal(game.startTime, "2026-10-21T23:00:00.000Z");
  assert.equal(game.status, "final");
  assert.equal(game.statusDetail, "Final");
  assert.equal(game.period, 4);
  assert.equal(game.periodLabel, null);
  assert.equal(game.clock, "0:00");
  assert.equal(game.awayTeam.id, "nba:9");
  assert.equal(game.homeTeam.id, "nba:4");
  assert.equal(game.awayScore, 118);
  assert.equal(game.homeScore, 112);
  assert.equal(game.venue, "United Center");
  assert.equal(game.link, "https://www.espn.com/nba/game/_/gameId/401810104");
});

test("NBA malformed sibling stays isolated with bounded provider context", () => {
  const result = espn.parseScoreboardResponse(readEspnFixture("nba-mixed"), "nba");
  assert.equal(result.games.length, 1);
  assertEspnNormalizedGame(result.games[0], "nba");
  assert.equal(result.games[0].providerGameId, "401810105");
  assert.equal(result.games[0].statusDetail, "4th Quarter");
  assert.deepEqual(result.errors, [{
    provider: "espn",
    league: "nba",
    endpoint: "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard",
    index: 1,
    code: "invalid-event"
  }]);
  assert.equal(JSON.stringify(result).includes("Incomplete NBA Away"), false);
  assert.equal(JSON.stringify(result).includes("competitions"), false);
  assert.equal(JSON.stringify(result).includes("STATUS_"), false);
});

test("ESPN provider maps live clock, period, inning detail, and NBA halftime", () => {
  const live = espn.parseScoreboardResponse(readEspnFixture("live"), "mlb").games[0];
  assertEspnNormalizedGame(live, "mlb");
  assert.equal(live.status, "live");
  assert.equal(live.period, 8);
  assert.equal(live.periodLabel, "Top 8th");
  assert.equal(live.clock, "0:00");
  assert.equal(live.awayScore, 3);

  const halftime = espn.parseScoreboardResponse(readEspnFixture("halftime"), "nba").games[0];
  assertEspnNormalizedGame(halftime, "nba");
  assert.equal(halftime.status, "intermission");
  assert.equal(halftime.period, 2);
  assert.equal(halftime.periodLabel, "Halftime");
  assert.equal(halftime.homeScore, 54);
});

test("ESPN provider maps final state and retains bounded venue data", () => {
  const game = espn.parseScoreboardResponse(readEspnFixture("final"), "nfl").games[0];
  assertEspnNormalizedGame(game, "nfl");
  assert.equal(game.status, "final");
  assert.equal(game.statusDetail, "Final");
  assert.equal(game.awayScore, 9);
  assert.equal(game.homeScore, 28);
});

test("ESPN provider tolerates missing optional fields", () => {
  const game = espn.parseScoreboardResponse(readEspnFixture("missing-optional"), "nba").games[0];
  assertEspnNormalizedGame(game, "nba");
  assert.equal(game.startTime, null);
  assert.equal(game.awayTeam.name, null);
  assert.equal(game.homeTeam.logoUrl, null);
  assert.equal(game.venue, null);
  assert.equal(game.period, null);
  assert.equal(game.clock, null);
  assert.equal(game.link, "https://www.espn.com/nba/game/_/gameId/missing-fields");
});

test("ESPN provider preserves unknown states without exposing provider fields", () => {
  const game = espn.parseScoreboardResponse(readEspnFixture("unknown"), "nfl").games[0];
  assertEspnNormalizedGame(game, "nfl");
  assert.equal(game.status, "unknown");
  assert.equal(game.period, 1);
  assert.equal(game.statusDetail, "Provider update");
});

test("ESPN provider isolates malformed sibling events with provider context", () => {
  const result = espn.parseScoreboardResponse(readEspnFixture("mixed"), "mlb");
  assert.equal(result.games.length, 1);
  assert.equal(result.games[0].providerGameId, "valid-sibling");
  assert.deepEqual(result.errors, [{
    provider: "espn",
    league: "mlb",
    endpoint: "https://site.api.espn.com/apis/site/v2/sports/baseball/mlb/scoreboard",
    index: 1,
    code: "invalid-event"
  }]);

  const invalid = espn.parseScoreboardResponse({events: "not-an-array"}, "nba");
  assert.deepEqual(invalid.errors, [{
    provider: "espn",
    league: "nba",
    endpoint: "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard",
    index: null,
    code: "invalid-scoreboard-response"
  }]);
});

test("provider response and event bounds reject oversized input before normalization", () => {
  const fixture = readResponseBoundsFixture();
  assert.equal(responsePolicy.MAX_RESPONSE_BYTES, 2 * 1024 * 1024);
  assert.equal(responsePolicy.MAX_EVENTS, fixture.events.overLimitCount - 1);
  assert.equal(responsePolicy.bodyWithinLimit(fixture.response.normalBody), true);
  assert.equal(responsePolicy.bodyWithinLimit(
    "x".repeat(responsePolicy.MAX_RESPONSE_CHARS + fixture.response.oversizedExtraChars)), false);
  assert.equal(responsePolicy.canAppend("x".repeat(responsePolicy.MAX_RESPONSE_CHARS - 1), "xx"), false);

  const espnPayload = readEspnFixture("nfl-scheduled");
  assert.equal(espnPayload.events.length, fixture.events.normalCount);
  assert.equal(espn.parseScoreboardResponse(espnPayload, "nfl").games.length, 1);
  const espnOverLimit = {events: Array.from({length: fixture.events.overLimitCount},
    () => espnPayload.events[0])};
  assert.deepEqual(espn.parseScoreboardResponse(espnOverLimit, "nfl"), {
    games: [],
    errors: [{
      provider: "espn",
      league: "nfl",
      endpoint: "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard",
      index: null,
      code: "too-many-events"
    }]
  });
  assert.deepEqual(espn.parseNextGamesResponse(espnOverLimit, "nfl").games, []);

  const nhlPayload = readRawFixture("scheduled");
  assert.equal(nhl.parseScoreResponse(nhlPayload).games.length, 1);
  const nhlOverLimit = {games: Array.from({length: fixture.events.overLimitCount},
    () => nhlPayload.games[0])};
  assert.deepEqual(nhl.parseScoreResponse(nhlOverLimit), {
    games: [], errors: [{index: null, code: "too-many-events"}]
  });
  const scheduleOverLimit = {gameWeek: [{games: nhlOverLimit.games}]};
  assert.deepEqual(nhl.parseScheduleResponse(scheduleOverLimit), {
    games: [], errors: [{index: null, code: "too-many-events"}], nextDateKey: ""
  });

  const healthyNhl = nhl.parseScoreResponse(nhlPayload).games[0];
  const healthyMlb = espn.parseScoreboardResponse(readEspnFixture("mlb-live"), "mlb").games[0];
  const failedNhl = freshness.applyFailure({
    games: [healthyNhl], hasData: true, lastSuccessAt: "2026-08-17T12:00:00.000Z"
  }, "invalid-data");
  const composed = scoreboard.compose([
    Object.assign({leagueId: "nhl", displayName: "NHL"}, failedNhl),
    {leagueId: "mlb", displayName: "MLB", games: [healthyMlb], hasData: true}
  ], ["nhl", "mlb"], []);
  assert.equal(composed.games.some((game) => game.league === "nhl"), true);
  assert.equal(composed.games.some((game) => game.league === "mlb"), true);
  assert.equal(composed.sections.find((section) => section.leagueId === "nhl").stale, true);
  assert.equal(composed.sections.find((section) => section.leagueId === "mlb").stale, false);
});

function assertNormalizedGame(game) {
  assert.equal(game.isValid, true);
  assert.deepEqual(Object.keys(game).sort(), [
    "awayScore", "awayTeam", "broadcasts", "clock", "endTime", "homeScore", "homeTeam",
    "id", "isValid", "lastUpdated", "league", "link", "period", "periodLabel",
    "providerGameId", "startTime", "status", "statusDetail", "venue"
  ].sort());
  for (const team of [game.awayTeam, game.homeTeam]) {
    assert.ok(team);
    assert.deepEqual(Object.keys(team).sort(), [
      "abbreviation", "id", "league", "link", "logoUrl", "name", "primaryColor",
      "providerTeamId", "shortName"
    ].sort());
  }
  assert.equal(JSON.stringify(game).includes("gameState"), false);
  assert.equal(JSON.stringify(game).includes("gameScheduleState"), false);
}

test("NHL provider maps scheduled games and provider team identity", () => {
  const result = nhl.parseScoreResponse(readRawFixture("scheduled"));
  assert.equal(result.errors.length, 0);
  assert.equal(result.games.length, 1);
  const [game] = result.games;
  assertNormalizedGame(game);
  assert.equal(game.status, "scheduled");
  assert.equal(game.providerGameId, "2026020003");
  assert.equal(game.awayTeam.id, "nhl:3");
  assert.equal(game.homeTeam.abbreviation, "BOS");
  assert.equal(game.homeTeam.primaryColor, "#231f20");
  assert.equal(game.link, "https://www.nhl.com/gamecenter/nyr-vs-bos/2026/09/29/2026020003");
});

test("NHL provider maps live and intermission clock states", () => {
  const live = nhl.parseScoreResponse(readRawFixture("live")).games[0];
  assertNormalizedGame(live);
  assert.equal(live.status, "live");
  assert.equal(live.period, 2);
  assert.equal(live.periodLabel, "2nd");
  assert.equal(live.clock, "08:42");
  assert.equal(live.awayScore, 3);

  const intermission = nhl.parseScoreResponse(readRawFixture("intermission")).games[0];
  assertNormalizedGame(intermission);
  assert.equal(intermission.status, "intermission");
  assert.equal(intermission.periodLabel, "1st");
  assert.equal(intermission.clock, "00:00");
});

test("NHL provider distinguishes clock stoppages from intermissions", () => {
  const [live] = readRawFixture("live").games;
  const parse = (clock, overrides) =>
    nhl.parseScoreResponse({games: [{...live, clock, ...overrides}]}).games[0].status;
  const stopped = {running: false, secondsRemaining: 819, timeRemaining: "13:39"};
  const expired = {running: false, secondsRemaining: 0, timeRemaining: "00:00"};

  assert.equal(parse(stopped), "live");
  assert.equal(parse({...stopped, inIntermission: false}), "live");
  assert.equal(parse({...stopped, inIntermission: true}), "intermission");
  assert.equal(parse({...expired, inIntermission: false}), "live");
  assert.equal(parse({running: false, timeRemaining: "00:00"}), "intermission");
  assert.equal(parse({running: false}), "live");
  assert.equal(parse(expired, {periodDescriptor: {number: 5, periodType: "SO"}}), "live");
  assert.equal(parse({...stopped, inIntermission: false}, {gameState: "BREAK"}), "intermission");
});

test("NHL scoreboard projects complete snapshots and distinguishes overtime from shootouts", () => {
  const [final] = readRawFixture("goal-summary").games;
  const summary = (event) => nhl.parseScoreResponse({games: [event]}).games[0].goalSummary;
  const [first, second, winner] = final.goals;
  const expected = [
    {side: "away", scorer: "Sidney Crosby", periodLabel: "2nd", time: "14:23"},
    {side: "home", scorer: "Jeffrey Viel", periodLabel: "3rd", time: "10:18"}
  ];
  assert.deepEqual(summary(final), {goals: expected, shootoutWinner: "away"});

  const live = {...final, gameState: "LIVE", awayTeam: {...final.awayTeam, score: 1}, goals: [first, second]};
  delete live.gameOutcome;
  assert.deepEqual(summary(live), {goals: expected, shootoutWinner: null});
  const corrected = {...first, firstName: null, name: {default: "B. Rust"}};
  const restoredScore = {...live, homeTeam: {...live.homeTeam, score: 0}, goals: [corrected]};
  assert.deepEqual(summary(restoredScore), {goals: [{...expected[0], scorer: "B. Rust"}], shootoutWinner: null});
  assert.equal(summary({...live, gameState: "FUT"}), undefined);

  const overtime = {...winner, period: 4, periodDescriptor: {number: 4, periodType: "OT"}, timeInPeriod: "03:38"};
  assert.deepEqual(summary({...final, gameOutcome: {lastPeriodType: "OT"}, goals: [first, second, overtime]}), {
    goals: [...expected, {side: "away", scorer: "S. Crosby", periodLabel: "OT", time: "03:38"}],
    shootoutWinner: null
  });
});

test("Incomplete or invalid NHL goals leave the scoreboard game intact", () => {
  const [final] = readRawFixture("goal-summary").games;
  const [first, second, winner] = final.goals;
  const invalid = [
    undefined, [], [first, winner], [second, first, winner], [first, first, second, winner],
    [{...first, teamAbbrev: "BOS"}, second, winner],
    [{...first, timeInPeriod: "99:73"}, second, winner],
    [{...first, firstName: null, name: {default: "Invalid\u0000Scorer"}}, second, winner],
    [first, second, {...winner, timeInPeriod: "01:00"}],
    Array(33).fill(first)
  ];
  invalid.forEach((goals) => {
    const parsed = nhl.parseScoreResponse({games: [{...final, goals}]});
    assert.deepEqual(parsed.errors, []);
    assert.equal(parsed.games[0].awayScore, 2);
    assert.equal(parsed.games[0].goalSummary, undefined);
  });
});

test("NHL provider maps final, postponed, and canceled schedule states", () => {
  const final = nhl.parseScoreResponse(readRawFixture("final")).games[0];
  assertNormalizedGame(final);
  assert.equal(final.status, "final");
  assert.equal(final.endTime, "2026-09-30T01:42:00.000Z");
  assert.equal(final.awayScore, 4);
  assert.equal(final.homeScore, 3);

  assert.equal(nhl.parseScoreResponse(readRawFixture("postponed")).games[0].status, "postponed");
  assert.equal(nhl.parseScoreResponse(readRawFixture("canceled")).games[0].status, "canceled");
});

test("NHL provider preserves unknown state and tolerates omitted optional fields", () => {
  const unknown = nhl.parseScoreResponse(readRawFixture("unknown")).games[0];
  assertNormalizedGame(unknown);
  assert.equal(unknown.status, "unknown");

  const missing = nhl.parseScoreResponse(readRawFixture("missing-optional")).games[0];
  assertNormalizedGame(missing);
  assert.equal(missing.status, "scheduled");
  assert.equal(missing.startTime, null);
  assert.equal(missing.venue, null);
  assert.equal(missing.awayTeam.name, null);
  assert.equal(missing.awayTeam.logoUrl, "https://a.espncdn.com/i/teamlogos/nhl/500/buf.png");
  assert.equal(missing.period, null);
  assert.equal(missing.clock, null);
  assert.equal(missing.link, "https://www.nhl.com/gamecenter/2026020016");
});

test("NHL provider drops malformed events without erasing valid siblings", () => {
  const result = nhl.parseScoreResponse(readRawFixture("mixed"));
  assert.equal(result.games.length, 2);
  assert.equal(result.errors.length, 1);
  assert.deepEqual(result.errors[0], {index: 1, code: "invalid-game"});
  assert.deepEqual(result.games.map((game) => game.providerGameId), ["2026020017", "2026020018"]);
  result.games.forEach(assertNormalizedGame);

  const malformed = nhl.parseScoreResponse(readRawFixture("malformed"));
  assert.equal(malformed.games.length, 0);
  assert.equal(malformed.errors.length, 1);
  assert.equal(malformed.errors[0].code, "invalid-score-response");
});

test("settings defaults are versioned and safe", () => {
  assert.deepEqual(settingsModel.createDefaults(), {
    schemaVersion: 3,
    enabledLeagues: ["nhl"],
    followedLeagueIds: [],
    favoriteTeamIds: [],
    favoriteTeamReviewIds: [],
    notifications: {
      enabled: false,
      gameStart: false,
      scoreChange: false,
      gameFinal: false,
      pregameReminder: false,
      closeGame: false
    },
    ticker: {
      enabled: true,
      position: "bottom",
      speed: "normal"
    }
  });
  const result = settingsModel.parseSettingsText("");
  assert.equal(result.status, "missing");
  assert.equal(result.recovered, true);
  assert.equal(result.needsWrite, true);
  assert.deepEqual(result.settings, settingsModel.createDefaults());
});

test("settings permission repair uses owner-only state paths and safe admission", () => {
  const fixture = readSettingsPermissionFixture();
  const commands = settingsPermissionPolicy.commands(fixture.statePath);
  assert.deepEqual(settingsPermissionPolicy.paths(fixture.statePath), {
    statePath: fixture.statePath,
    stateDirectory: "/tmp/sportray-settings-test/state/omarchy/settings"
  });
  assert.deepEqual(commands.makeDirectory,
    ["/usr/bin/mkdir", "-p", "--", "/tmp/sportray-settings-test/state/omarchy/settings"]);
  assert.deepEqual(commands.hardenDirectory,
    ["/usr/bin/chmod", "700", "--", "/tmp/sportray-settings-test/state/omarchy/settings"]);
  assert.deepEqual(commands.hardenFile,
    ["/usr/bin/chmod", "--no-dereference", "600", "--", fixture.statePath]);
  assert.deepEqual(settingsPermissionPolicy.repairResult(
    fixture.newFile.parentExitCode,
    fixture.newFile.fileCheckExitCode,
    fixture.newFile.fileExitCode
  ), {parentReady: true, fileExists: false, fileReady: true, ready: true});
  assert.deepEqual(settingsPermissionPolicy.repairResult(
    fixture.existingOverlyPermissiveFile.parentExitCode,
    fixture.existingOverlyPermissiveFile.fileCheckExitCode,
    fixture.existingOverlyPermissiveFile.fileExitCode
  ), {parentReady: true, fileExists: true, fileReady: true, ready: true});
  assert.equal(settingsPermissionPolicy.DIRECTORY_MODE, fixture.parentDirectoryRepair.directoryMode);
  assert.equal(settingsPermissionPolicy.FILE_MODE, fixture.parentDirectoryRepair.fileMode);
  assert.equal(settingsPermissionPolicy.repairResult(
    fixture.permissionFailure.parentExitCode,
    fixture.permissionFailure.fileCheckExitCode,
    fixture.permissionFailure.fileExitCode
  ).ready, false);
  assert.equal(settingsPermissionPolicy.repairResult(0, 2, null).ready, false);
  assert.equal(settingsPermissionPolicy.writeResult(0), true);
  assert.equal(settingsPermissionPolicy.writeResult(1), false);
});

test("SettingsStore routes persistence through the fixed descriptor-bound helper", () => {
  const source = readSource("services/SettingsStore.qml");
  assert.equal(source.includes("SettingsPermissionPolicy.js"), false);
  assert.equal(source.includes("preload: false"), true);
  assert.equal(source.includes("watchChanges: !root.shuttingDown"), true);
  assert.equal(source.includes("/usr/bin/python3"), true);
  assert.equal(source.includes("settings-state-helper.py"), true);
  assert.match(source, /StdioCollector \{\s+id: stateHelperOutput\s+waitForEnd: true/);
  assert.equal(source.includes("root.startHelperRead()"), true);
  assert.equal(source.includes("root.startHelperWrite(JSON.stringify(state, null, 2) + \"\\n\")"), true);
  assert.equal(source.includes("root.pendingWrite = {"), true);
  assert.equal(source.includes("function flushPendingWrite()"), true);
  assert.equal(source.includes("root.flushPendingWrite()"), true);
  assert.equal(source.includes("settingsFile.setText("), false);
  assert.equal(source.includes("onLoaded: root.applyText"), false);
  assert.equal(source.includes("property string preservedRawStateText: \"\""), true);
  assert.equal(source.includes("root.preservedRawStateText = result.preservedRawText || \"\""), true);
  assert.equal(source.includes("if (root.preservedRawStateText.length > 0) return false"), true);
  assert.equal(source.includes("function rejectState()"), true);
  assert.equal(source.includes("root.preservedRawStateText = \"rejected-state\""), true);
  assert.equal(source.includes("JSON.stringify(state"), true);
  assert.equal(source.includes("rawResponse"), false);
});

test("SettingsStore breaks the notification games binding loop with a settings identity guard", () => {
  const fixture = readBindingLoopFixture();
  const store = readSource("services/SettingsStore.qml");
  const service = readSource("services/SportrayService.qml");

  assert.equal(store.includes(fixture.settingsStore.identityGuard), true);
  assert.equal(store.includes(fixture.settingsStore.dedupeWritePath), true);
  assert.equal(store.includes(fixture.settingsStore.uiWritePath), true);
  assert.equal(
    store.includes(fixture.settingsStore.forbiddenUnconditionalAssignment), false);

  assert.match(service, /games: root\.selectedDateKey === root\.todayDateKey\s*\|\| root\.selectedDateKey === root\.overnightDateKey \? fetchService\.games : \[\]/);
  assert.equal((service.match(/NotificationService \{/g) || []).length, 1);
  assert.equal((service.match(/FetchService \{/g) || []).length, 1);
  assert.equal((service.match(/SettingsStore \{/g) || []).length, 1);

  const fetch = readSource("services/FetchService.qml");
  fixture.fetchService.unchangedTokens.forEach((token) =>
    assert.equal(fetch.includes(token), true));
});

test("notification preferences toggle independently and round-trip", () => {
  const base = settingsModel.createDefaults();
  const keys = ["enabled", "gameStart", "scoreChange", "gameFinal", "pregameReminder", "closeGame"];
  let selected = base;

  keys.forEach((key) => {
    selected = settingsModel.toggleNotification(selected, key);
    assert.equal(selected.notifications[key], true);
  });
  assert.deepEqual(selected.notifications, {
    enabled: true,
    gameStart: true,
    scoreChange: true,
    gameFinal: true,
    pregameReminder: true,
    closeGame: true
  });

  keys.forEach((key) => {
    selected = settingsModel.toggleNotification(selected, key);
    assert.equal(selected.notifications[key], false);
  });
  assert.deepEqual(selected, base);
  assert.deepEqual(settingsModel.toggleNotification(base, "unknown"), base);
});

test("global notification off preserves event choices and blocks deliveries", () => {
  const keys = ["enabled", "gameStart", "scoreChange", "gameFinal", "pregameReminder", "closeGame"];
  let settings = settingsModel.createDefaults();
  keys.forEach((key) => { settings = settingsModel.toggleNotification(settings, key); });

  const globalOff = settingsModel.toggleNotification(settings, "enabled");
  assert.equal(globalOff.notifications.enabled, false);
  assert.deepEqual(globalOff.notifications, {
    enabled: false,
    gameStart: true,
    scoreChange: true,
    gameFinal: true,
    pregameReminder: true,
    closeGame: true
  });

  const fixture = readNotificationFixture();
  const favorite = games.normalizeGame(fixture.favoriteGame);
  assert.deepEqual(notificationModel.buildDeliveries(
    fixture.events.slice(0, 3), [favorite], globalOff
  ), []);

  assert.equal(readSource("components/SettingsView.qml").includes(
    'key: "pregameReminder"'), true);
  assert.equal(readSource("components/SettingsView.qml").includes(
    'key: "closeGame"'), true);
  assert.equal(readSource("services/NotificationService.qml").includes(
    "PregameReminderPolicy.eligibleEvents"), true);
  assert.equal(readSource("services/NotificationService.qml").includes(
    "CloseGamePolicy.eligibleEvents"), true);
});

test("W1 watch policy normalizes, deduplicates, bounds, expires, and strips provider fields", () => {
  const fixture = readWatchFixture();
  const entries = [fixture.valid, fixture.duplicate];
  for (let i = 0; i < 40; i++) entries.push({...fixture.valid, gameId: `nhl:watch-${i}`, providerGameId: `watch-${i}`,
    createdAt: `2026-10-08T13:${String(i).padStart(2, "0")}:00Z`, expiresAt: "2026-11-07T13:00:00Z"});
  const result = watchPolicy.normalizeWatches(entries, Date.parse(fixture.now));
  assert.equal(result.watches.length, watchPolicy.MAX_WATCHES);
  assert.equal(result.watches.some((watch) => watch.gameId === "nhl:watch-1"), true);
  assert.equal(result.watches.find((watch) => watch.gameId === "nhl:watch-1").createdAt,
    watchPolicy.normalizeEntry(fixture.duplicate).createdAt);
  assert.equal(JSON.stringify(result.watches).includes("raw"), false);
  assert.equal(watchPolicy.normalizeEntry({...fixture.valid, provider: {secret: true}}).provider, undefined);
  assert.equal(watchPolicy.normalizeEntry({...fixture.valid, gameId: "wrong:id"}), null);
});

test("W1 watch expiry covers clock skew, postponement, hard maximum, and terminal recovery", () => {
  const fixture = readWatchFixture();
  const now = Date.parse(fixture.now);
  const active = watchPolicy.normalizeWatches([fixture.valid], now).watches[0];
  assert.equal(active.status, "active");
  assert.equal(watchPolicy.normalizeWatches([{...fixture.valid, expiresAt: "2026-10-08T13:59:00Z"}], now).watches[0].status, "expired");
  assert.equal(watchPolicy.normalizeWatches([{...fixture.valid, startTime: "2026-10-20T15:00:00Z"}], now).watches[0].status, "active");
  const terminal = watchPolicy.normalizeWatches([fixture.valid], now, {"nhl:watch-1": {status: "final"}}).watches[0];
  assert.equal(Date.parse(terminal.expiresAt), now + watchPolicy.TERMINAL_RECOVERY_MS);
  assert.equal(watchPolicy.normalizeWatches([terminal], now + watchPolicy.TERMINAL_RECOVERY_MS).watches[0].status, "expired");
  const hard = {...fixture.valid, createdAt: "2026-09-01T13:00:00Z", expiresAt: "2026-12-01T13:00:00Z"};
  assert.equal(watchPolicy.normalizeWatches([hard], now).watches[0].status, "expired");
});

test("W1 watches persist in the current state without changing future-schema opacity", () => {
  const fixture = readWatchFixture();
  const state = stateModel.createState(settingsModel.createDefaults(), transitionDedupe.createDefaults(),
    settingsModel, transitionDedupe, Date.parse(fixture.now), [fixture.valid]);
  const loaded = stateModel.parseStateText(JSON.stringify(state), Date.parse(fixture.now), settingsModel, transitionDedupe);
  assert.equal(loaded.status, "valid");
  assert.deepEqual(loaded.watchedGames[0], watchPolicy.normalizeEntry(fixture.valid));
  const future = stateModel.parseStateText(JSON.stringify({...state, schemaVersion: state.schemaVersion + 1, future: {raw: true}}), Date.parse(fixture.now));
  assert.equal(future.needsWrite, false);
  assert.equal(future.preservedRawText.includes('"future"'), true);
  assert.deepEqual(future.watchedGames, []);
});

test("W3 watch identity and mutation helpers fail closed and suppress duplicates", () => {
  const fixture = readWatchFixture();
  const game = games.normalizeGame({
    league: "NHL", providerGameId: "watch-1",
    startTime: fixture.valid.startTime, status: "scheduled"
  });
  const now = Date.parse(fixture.now);
  assert.equal(watchPolicy.gameIdFor(game), "nhl:watch-1");
  assert.equal(watchPolicy.isActiveWatch([fixture.valid], game, now), true);
  assert.equal(watchPolicy.isActiveWatch([fixture.valid],
    {...game, providerGameId: "missing"}, now), false);
  assert.equal(watchPolicy.createWatch({...game, providerGameId: ""},
    fixture.valid.createdAt, now), null);
  const expired = {...fixture.valid, expiresAt: "2026-10-08T13:59:00Z"};
  assert.deepEqual(watchPolicy.removeExpired([expired, fixture.valid], now), [
    watchPolicy.normalizeEntry(fixture.valid)
  ]);
  const current = watchPolicy.normalizeWatches([fixture.valid, fixture.duplicate], now).watches;
  assert.equal(current.length, 1);
  assert.equal(current[0].createdAt, watchPolicy.normalizeEntry(fixture.duplicate).createdAt);
});

test("W3 wires one bounded watch action through rows, detail, and SettingsStore", () => {
  const action = readSource("components/WatchAction.qml");
  const row = readSource("components/GameRow.qml");
  const detail = readSource("components/GameDetailView.qml");
  const store = readSource("services/SettingsStore.qml");
  const panel = readSource("Panel.qml");
  assert.equal(action.includes("WatchPolicy.findWatch"), true);
  assert.equal(action.includes("WatchPolicy.MAX_WATCHES"), true);
  assert.equal(action.includes("Accessible.name: root.available"), true);
  assert.equal(action.includes("enabled: root.available"), true);
  assert.equal(action.includes("onClicked: root.activate()"), true);
  assert.equal(row.includes("GameActions {"), true);
  assert.equal(readSource("components/GameActions.qml").includes("WatchAction {"), true);
  assert.match(row, /settingsStore: root\.showHiddenResult \? null : root\.settingsStore/);
  assert.equal(detail.includes("WatchAction {"), true);
  assert.equal(detail.includes('action.id === "watch") watchAction.activate()'), true);
  assert.match(store, /function toggleWatch\(game(?:,\s*label)?\)/);
  assert.equal(store.includes("WatchPolicy.removeExpired"), true);
  assert.equal(store.includes("WatchPolicy.createWatch"), true);
  assert.equal(store.includes("root.preservedRawStateText.length > 0"), true);
  assert.equal(panel.includes("settingsStore: root.settingsStore"), true);
});

test("notification preferences persist through the current state serializer", () => {
  const keys = ["enabled", "gameStart", "scoreChange", "gameFinal", "pregameReminder", "closeGame"];
  let settings = settingsModel.createDefaults();
  keys.forEach((key) => { settings = settingsModel.toggleNotification(settings, key); });

  const state = stateModel.createState(settings, transitionDedupe.createDefaults(),
    settingsModel, transitionDedupe, 1700000000000);
  const loaded = stateModel.parseStateText(JSON.stringify(state), 1700000001000,
    settingsModel, transitionDedupe);
  assert.deepEqual(loaded.settings.notifications, settings.notifications);
  assert.deepEqual(loaded.settings.enabledLeagues, ["nhl"]);
  assert.equal(loaded.status, "valid");
  assert.deepEqual(JSON.parse(JSON.stringify(state)).notifications, {
    enabled: true,
    gameStart: true,
    scoreChange: true,
    gameFinal: true,
    pregameReminder: true,
    closeGame: true
  });
});

test("snooze stores an absolute deadline independently of notification toggles", () => {
  const settings = settingsModel.createDefaults();
  const beforeDstTransition = Date.parse("2026-11-01T01:30:00-04:00");
  const until = beforeDstTransition + 3600000;
  assert.equal(until, Date.parse("2026-11-01T01:30:00-05:00"));
  assert.equal(settingsModel.notificationSnoozeUntil(settings), 0);
  settings.notifications.snoozedUntilMs = until;

  const changed = settingsModel.toggleNotification(settings, "pregameReminder");
  const state = stateModel.createState(changed, transitionDedupe.createDefaults(),
    settingsModel, transitionDedupe, beforeDstTransition);
  const loaded = stateModel.parseStateText(JSON.stringify(state), until - 1,
    settingsModel, transitionDedupe);
  assert.equal(loaded.status, "valid");
  assert.equal(settingsModel.notificationSnoozeUntil(loaded.settings), until);
  assert.equal(loaded.settings.notifications.pregameReminder, true);

  for (const invalid of [String(until), -1, null, 0.5, Infinity, 8640000000000001]) {
    settings.notifications.snoozedUntilMs = invalid;
    const result = settingsModel.normalizeSettings(settings);
    assert.equal(settingsModel.notificationSnoozeUntil(result.settings), 0);
    assert.ok(result.invalidFields.includes("notifications.snoozedUntilMs"));
    assert.equal(Object.hasOwn(result.settings.notifications, "snoozedUntilMs"), false);
  }
});

test("valid schema 1 settings round-trip without provider or raw response fields", () => {
  const input = {
    schemaVersion: 1,
    enabledLeagues: ["nhl"],
    followedLeagueIds: [],
    favoriteTeamIds: ["nhl:3", "nhl:10"],
    notifications: {
      enabled: true,
      gameStart: true,
      scoreChange: false,
      gameFinal: true,
      pregameReminder: false,
       closeGame: false
     },
     ticker: settingsModel.createDefaults().ticker
  };
  const result = settingsModel.parseSettingsText(JSON.stringify(input));
  assert.equal(result.status, "migrated");
  assert.equal(result.recovered, false);
  assert.equal(result.needsWrite, true);
  assert.deepEqual(result.settings, {...input, schemaVersion: 3, favoriteTeamReviewIds: []});
  assert.equal(JSON.stringify(result.settings).includes("gameState"), false);
  assert.equal(JSON.stringify(result.settings).includes("games"), false);
});

test("S1 migrates a complete schema 1 state without losing compatible values", () => {
  const input = {
    schemaVersion: 1,
    enabledLeagues: ["nhl", "nfl"],
    followedLeagueIds: ["nfl"],
    favoriteTeamIds: ["nhl:6", "nfl:12"],
    notifications: {...settingsModel.createDefaults().notifications, enabled: true, gameFinal: true},
    transitionDedupe: {schemaVersion: 1, fingerprints: [{fingerprint: "nhl:old", seenAt: 1700000000000}]},
    watchedGames: []
  };
  const result = stateModel.parseStateText(JSON.stringify(input), 1700000001000,
    settingsModel, transitionDedupe, watchPolicy);
  assert.equal(result.status, "migrated");
  assert.equal(result.needsWrite, true);
  assert.equal(result.settings.schemaVersion, 3);
  assert.deepEqual(result.settings.enabledLeagues, input.enabledLeagues);
  assert.deepEqual(result.settings.followedLeagueIds, input.followedLeagueIds);
  assert.deepEqual(result.settings.favoriteTeamIds, input.favoriteTeamIds);
  assert.deepEqual(result.settings.notifications, input.notifications);
  assert.deepEqual(result.transitionDedupe.fingerprints, input.transitionDedupe.fingerprints);
  assert.deepEqual(result.watchedGames, []);

  const persisted = stateModel.createState(result.settings, result.transitionDedupe,
    settingsModel, transitionDedupe, 1700000001000, result.watchedGames, watchPolicy);
  assert.equal(persisted.schemaVersion, 3);
  assert.deepEqual(stateModel.parseStateText(JSON.stringify(persisted), 1700000002000,
    settingsModel, transitionDedupe, watchPolicy).settings, result.settings);
});

test("L1 followed leagues migrate schema 1 to empty and enforce enabled canonical bounds", () => {
  const legacy = settingsModel.parseSettingsText(JSON.stringify({
    schemaVersion: 1, enabledLeagues: ["NHL", "nfl"], favoriteTeamIds: [],
    notifications: settingsModel.createDefaults().notifications
  }));
  assert.deepEqual(legacy.settings.followedLeagueIds, []);
  assert.equal(legacy.status, "field-recovered");

  const normalized = settingsModel.normalizeSettings({
    schemaVersion: 1,
    enabledLeagues: ["nhl", "nfl", "mlb"],
    followedLeagueIds: ["NFL", "nfl", "mlb", "nba", "bad", null],
    favoriteTeamIds: [], notifications: settingsModel.createDefaults().notifications
  }).settings;
  assert.deepEqual(normalized.followedLeagueIds, ["nfl", "mlb"]);
  assert.deepEqual(settingsModel.toggleLeague({
    ...normalized, followedLeagueIds: ["nfl", "mlb"]
  }, "nfl").followedLeagueIds, ["mlb"]);
  assert.deepEqual(settingsModel.toggleFollowedLeague(normalized, "nba").followedLeagueIds, ["nfl", "mlb"]);
  assert.deepEqual(settingsModel.moveFollowedLeague(normalized, "mlb", "up").followedLeagueIds,
    ["mlb", "nfl"]);
});

test("L1 presentation orders followed leagues and deduplicates games", () => {
  const duplicate = {id: "nhl:shared", league: "nhl", isValid: true, status: "live", startTime: "2026-08-25T12:00:00Z", awayTeam: {id: "nhl:1"}, homeTeam: {id: "nhl:2"}};
  const other = {...duplicate, id: "nfl:other", league: "nfl", awayTeam: {id: "nfl:1"}, homeTeam: {id: "nfl:2"}};
  const composed = {leagueStates: [
    {leagueId: "nhl", displayName: "NHL", games: [duplicate], hasData: true},
    {leagueId: "nfl", displayName: "NFL", games: [duplicate, other], hasData: true},
    {leagueId: "mlb", displayName: "MLB", games: [], hasData: true}
  ]};
  const model = panelPresentation.build(composed, ["nhl:1"], null, null, ["nfl", "nhl", "mlb", "nfl", "unknown"]);
  assert.deepEqual(model.orderedLeagueIds, ["nfl", "nhl", "mlb"]);
  assert.deepEqual(model.followedLeagueIds, ["nfl", "nhl", "mlb"]);
  assert.deepEqual(model.following.sections.map((section) => section.leagueId), ["nfl", "nhl", "mlb"]);
  assert.deepEqual(model.following.games.map((game) => game.id), ["nhl:shared", "nfl:other"]);
  assert.deepEqual(panelPresentation.orderLeagueIds(["nhl", "nfl", "mlb"], ["mlb", "nhl", "mlb", "bad"]),
    ["mlb", "nhl", "nfl"]);
});

test("L2 keeps enabled and followed league intent distinct across UI routes", () => {
  const labels = JSON.parse(fs.readFileSync(
    path.join(root, "fixtures/settings/followed-league-ui.json"), "utf8"));
  const sports = readSource("components/SportsSettings.qml");
  const store = readSource("services/SettingsStore.qml");
  const panel = readSource("Panel.qml");
  assert.match(sports, /function isEnabled\(league\)/);
  assert.match(sports, /function isFollowed\(league\)/);
  assert.match(sports, /root\.settingsStore\.toggleLeague\(league\.id\)/);
  assert.match(sports, /root\.settingsStore\.toggleFollowedLeague\(league\.id\)/);
  assert.match(sports, /root\.settingsStore\.moveFollowedLeague\(league\.id, "up"\)/);
  assert.match(sports, /root\.settingsStore\.moveFollowedLeague\(league\.id, "down"\)/);
  labels.enabled.forEach((label) => assert.equal(sports.includes(`"${label}"`), true));
  labels.followed.forEach((label) => assert.equal(sports.includes(`"${label}"`), true));
  labels.ordering.forEach((label) => assert.equal(sports.includes(`text: "${label}"`), true));
  assert.match(sports, /enabled: root\.isEnabled\(modelData\)/);
  assert.match(sports, /enabled: root\.isFollowed\(modelData\) && root\.followedIndex\(modelData\) > 0/);
  assert.match(sports, /Accessible\.role: Accessible\.Button/);
  assert.match(store, /function toggleFollowedLeague\(leagueId\)/);
  assert.match(store, /function moveFollowedLeague\(leagueId, direction\)/);
  assert.match(panel, /FavoritePresentation\.isFavoriteGame, root\.followedLeagueIds, root\.presentationRevision/);
  assert.match(panel, /PanelPresentation\.orderLeagueIds\(root\.enabledLeagues, root\.followedLeagueIds\)/);
  assert.match(panel, /function onSettingsChanged\(\) \{\s*root\.presentationRevision\+\+/);
  assert.match(sports, /var revision = root\.settingsRevision/);
});

test("schema 1 admits required leagues while keeping NHL as the default", () => {
  const input = {
    schemaVersion: 1,
    enabledLeagues: ["NHL", "nfl", "MLB", "nba", "college-football", "eng.1", "usa.1",
      "mens-college-basketball", "soccer", "nfl"],
    favoriteTeamIds: ["nfl:17", "mlb:2", "nba:2", "college-football:153", "eng.1:359",
      "usa.1:20232", "mens-college-basketball:44", "soccer:1"],
    notifications: settingsModel.createDefaults().notifications
  };
  const result = settingsModel.parseSettingsText(JSON.stringify(input));
  assert.deepEqual(result.settings.enabledLeagues,
    ["nhl", "nfl", "mlb", "nba", "college-football", "eng.1", "usa.1",
      "mens-college-basketball"]);
  assert.deepEqual(result.settings.favoriteTeamIds,
    ["nfl:17", "mlb:2", "nba:2", "college-football:153", "eng.1:359", "usa.1:20232",
      "mens-college-basketball:44"]);
  assert.deepEqual(settingsModel.toggleLeague(settingsModel.createDefaults(), "nfl").enabledLeagues,
    ["nhl", "nfl"]);
  assert.deepEqual(settingsModel.toggleLeague({
    schemaVersion: 1,
    enabledLeagues: ["nhl", "nfl"],
    favoriteTeamIds: [],
    notifications: settingsModel.createDefaults().notifications
  }, "NFL").enabledLeagues, ["nhl"]);
});

test("NCAA Football settings reject aliases and preserve canonical favorites", () => {
  const selected = settingsModel.toggleLeague(settingsModel.createDefaults(), "college-football");
  assert.deepEqual(selected.enabledLeagues, ["nhl", "college-football"]);
  assert.deepEqual(settingsModel.toggleLeague(selected, "ncaaf").enabledLeagues,
    ["nhl", "college-football"]);
  assert.deepEqual(settingsModel.toggleFavoriteTeam(selected, "college-football:153").favoriteTeamIds,
    ["college-football:153"]);
});

test("Premier League settings preserve the dotted canonical league ID", () => {
  const selected = settingsModel.toggleLeague(settingsModel.createDefaults(), "ENG.1");
  assert.deepEqual(selected.enabledLeagues, ["nhl", "eng.1"]);
  assert.deepEqual(settingsModel.toggleLeague(selected, "epl").enabledLeagues,
    ["nhl", "eng.1"]);
  assert.deepEqual(settingsModel.toggleFavoriteTeam(selected, "ENG.1:359").favoriteTeamIds,
    ["eng.1:359"]);
  assert.deepEqual(presentation.normalizeFavoriteIds(["ENG.1:359", "eng.1:359", "eng.1:bad id"]),
    ["eng.1:359"]);
});

test("MLS settings preserve the dotted canonical league ID", () => {
  const selected = settingsModel.toggleLeague(settingsModel.createDefaults(), "USA.1");
  assert.deepEqual(selected.enabledLeagues, ["nhl", "usa.1"]);
  assert.deepEqual(settingsModel.toggleLeague(selected, "mls").enabledLeagues,
    ["nhl", "usa.1"]);
  assert.deepEqual(settingsModel.toggleFavoriteTeam(selected, "USA.1:20232").favoriteTeamIds,
    ["usa.1:20232"]);
});

test("NCAA Men's Basketball settings reject aliases and preserve canonical favorites", () => {
  const selected = settingsModel.toggleLeague(settingsModel.createDefaults(),
    "mens-college-basketball");
  assert.deepEqual(selected.enabledLeagues, ["nhl", "mens-college-basketball"]);
  assert.deepEqual(settingsModel.toggleLeague(selected, "ncaab").enabledLeagues,
    ["nhl", "mens-college-basketball"]);
  assert.deepEqual(settingsModel.toggleFavoriteTeam(selected,
    "MENS-COLLEGE-BASKETBALL:44").favoriteTeamIds,
    ["mens-college-basketball:44"]);
  assert.deepEqual(presentation.normalizeFavoriteIds([
    "mens-college-basketball:44", "mens-college-basketball:44"
  ]), ["mens-college-basketball:44"]);
});

test("missing schema 1 fields recover independently to defaults", () => {
  const result = settingsModel.parseSettingsText(JSON.stringify({
    schemaVersion: 1,
    enabledLeagues: ["nhl"]
  }));
  assert.equal(result.status, "field-recovered");
  assert.deepEqual(result.missingFields, ["favoriteTeamIds", "followedLeagueIds", "notifications"]);
  assert.deepEqual(result.settings.favoriteTeamIds, []);
  assert.deepEqual(result.settings.notifications, settingsModel.createDefaults().notifications);
});

test("corrupt JSON and unsupported schema recover to defaults", () => {
  const corrupt = settingsModel.parseSettingsText("{not-json");
  assert.equal(corrupt.status, "invalid-json");
  assert.deepEqual(corrupt.settings, settingsModel.createDefaults());

  const future = settingsModel.parseSettingsText(JSON.stringify({schemaVersion: settingsModel.SCHEMA_VERSION + 1}));
  assert.equal(future.status, "unsupported-schema");
  assert.equal(future.recovered, true);
  assert.equal(future.needsWrite, false);
  assert.deepEqual(future.settings, settingsModel.createDefaults());
});

test("invalid types and bounded values never escape the schema", () => {
  const tooManyFavorites = Array.from({length: 40}, (_, index) => `nhl:${index}`);
  const result = settingsModel.parseSettingsText(JSON.stringify({
    schemaVersion: 1,
    enabledLeagues: "nhl",
    favoriteTeamIds: tooManyFavorites.concat(["not-canonical", "NHL:3"]),
    notifications: {
      enabled: "yes",
      gameStart: true,
      scoreChange: 1,
      gameFinal: false,
      pregameReminder: false,
      closeGame: false
    },
    rawResponse: {games: [{gameState: "LIVE"}]}
  }));
  assert.equal(result.status, "field-recovered");
  assert.ok(result.invalidFields.includes("enabledLeagues"));
  assert.ok(result.invalidFields.includes("notifications.enabled"));
  assert.ok(result.invalidFields.includes("notifications.scoreChange"));
  assert.deepEqual(result.settings.enabledLeagues, ["nhl"]);
  assert.equal(result.settings.favoriteTeamIds.length, settingsModel.MAX_FAVORITE_TEAM_IDS);
  assert.equal(result.settings.favoriteTeamIds.includes("not-canonical"), false);
  assert.equal(result.settings.favoriteTeamIds.includes("nhl:0"), true);
  assert.deepEqual(result.settings.notifications, {
    enabled: false,
    gameStart: true,
    scoreChange: false,
    gameFinal: false,
    pregameReminder: false,
    closeGame: false
  });
  assert.ok(result.unknownFields.includes("rawResponse"));
  assert.equal(JSON.stringify(result.settings).includes("gameState"), false);
});

test("picker favorite updates preserve the exact schema-3 store shape", () => {
  const base = settingsModel.createDefaults();
  const selected = settingsModel.toggleFavoriteTeam(base, "nhl:6");
  assert.deepEqual(selected, {
    schemaVersion: 3,
    enabledLeagues: ["nhl"],
    followedLeagueIds: [],
    favoriteTeamIds: ["nhl:6"],
    favoriteTeamReviewIds: [],
    notifications: {
      enabled: false,
      gameStart: false,
      scoreChange: false,
      gameFinal: false,
      pregameReminder: false,
       closeGame: false
     },
     ticker: settingsModel.createDefaults().ticker
  });
  assert.deepEqual(settingsModel.toggleFavoriteTeam(selected, "nhl:6"), base);
  assert.deepEqual(settingsModel.toggleFavoriteTeam(base, "not-canonical"), base);
});

test("favorite presentation orders live, favorite, upcoming, final, and unknown games", () => {
  const fixture = readPresentationFixture();
  const normalized = normalizeFixtureGames(fixture);
  const ordered = presentation.orderGames(normalized, ["nhl:6", "nhl:24", "nhl:13"]);
  assert.deepEqual(ordered.map((game) => game.providerGameId), [
    "102", "101", "104", "103", "105", "106", "109", "107", "108"
  ]);
  assert.equal(presentation.isFavoriteGame(ordered[0], ["NHL:24"]), true);
  assert.equal(presentation.isFavoriteGame(ordered[8], ["nhl:6", "not-canonical", null]), false);
  assert.doesNotThrow(() => presentation.orderGames([null, undefined, {status: "unknown"}], ["bad"]));
});

test("favorite presentation accepts canonical favorites across required leagues", () => {
  const nflGame = espn.parseScoreboardResponse(readEspnFixture("nfl-live"), "nfl").games[0];
  assert.equal(presentation.isFavoriteGame(nflGame, ["nfl:12"]), true);
  assert.equal(presentation.isFavoriteGame(nflGame, ["nhl:12"]), false);
  assert.deepEqual(presentation.normalizeFavoriteIds(["NFL:12", "mlb:2", "soccer:1"]), ["nfl:12", "mlb:2", "soccer:1"]);
});

test("multi-league composition renders each healthy league through normalized games", () => {
  const states = [
    {leagueId: "nhl", displayName: "NHL", games: [nhl.parseScoreResponse(readRawFixture("scheduled")).games[0],], hasData: true},
    {leagueId: "nfl", displayName: "NFL", games: [espn.parseScoreboardResponse(readEspnFixture("nfl-live"), "nfl").games[0]], hasData: true},
    {leagueId: "mlb", displayName: "MLB", games: [espn.parseScoreboardResponse(readEspnFixture("mlb-live"), "mlb").games[0]], hasData: true},
    {leagueId: "nba", displayName: "NBA", games: [espn.parseScoreboardResponse(readEspnFixture("nba-halftime"), "nba").games[0]], hasData: true}
  ];
  const result = scoreboard.compose(states, ["nhl", "nfl", "mlb", "nba"], ["nfl:12"]);
  assert.deepEqual(result.sections.map((section) => section.leagueId), ["nhl", "nfl", "mlb", "nba"]);
  assert.equal(result.sections.length, 4);
  assert.equal(result.games[0].league, "nfl");
  assert.equal(result.games.every((game) => game.isValid === true), true);
});

test("empty leagues have no heading and disabled leagues stop composing without changing favorites", () => {
  const nhlGame = nhl.parseScoreResponse(readRawFixture("scheduled")).games[0];
  const result = scoreboard.compose([
    {leagueId: "nhl", displayName: "NHL", games: [nhlGame], hasData: true},
    {leagueId: "mlb", displayName: "MLB", games: [], hasData: true},
    {leagueId: "nba", displayName: "NBA", games: [], hasData: true}
  ], ["nhl", "mlb", "nba"], ["nba:2"]);
  assert.deepEqual(result.sections.map((section) => section.leagueId), ["nhl"]);
  assert.deepEqual(result.statuses, []);

  const disabled = scoreboard.compose([
    {leagueId: "nhl", displayName: "NHL", games: [nhlGame], hasData: true},
    {leagueId: "nfl", displayName: "NFL", games: [nhlGame], hasData: true}
  ], ["nhl"], ["nfl:12"]);
  assert.deepEqual(disabled.sections.map((section) => section.leagueId), ["nhl"]);
  assert.deepEqual(disabled.enabledLeagues, ["nhl"]);
});

test("HTTP and malformed league failures are isolated from healthy siblings", () => {
  const nhlGame = nhl.parseScoreResponse(readRawFixture("scheduled")).games[0];
  const mlbGame = espn.parseScoreboardResponse(readEspnFixture("mlb-live"), "mlb").games[0];
  const nbaGame = espn.parseScoreboardResponse(readEspnFixture("nba-live"), "nba").games[0];
  const malformed = espn.parseScoreboardResponse({events: [{id: "bad", competitions: []}]}, "nfl");
  assert.equal(malformed.games.length, 0);
  assert.equal(malformed.errors.length, 1);

  const result = scoreboard.compose([
    {leagueId: "nhl", displayName: "NHL", games: [nhlGame], hasData: true},
    {leagueId: "nfl", displayName: "NFL", games: [], hasData: false, errorCode: "unavailable"},
    {leagueId: "mlb", displayName: "MLB", games: [mlbGame], hasData: true},
    {leagueId: "nba", displayName: "NBA", games: [nbaGame], hasData: true, stale: true, errorCode: "partial-data", partialErrorCount: 1}
  ], ["nhl", "nfl", "mlb", "nba"], []);
  assert.deepEqual(result.sections.map((section) => section.leagueId), ["nhl", "mlb", "nba"]);
  assert.equal(result.sections.find((section) => section.leagueId === "nba").stale, true);
  assert.deepEqual(result.statuses.map((status) => status.leagueId), ["nfl"]);
  assert.equal(result.statuses[0].errorCode, "unavailable");
  assert.equal(result.games.some((game) => game.league === "nhl"), true);
  assert.equal(result.games.some((game) => game.league === "mlb"), true);
});

test("U1.1 builds Following and stable league destinations from composed state", () => {
  const nhlGames = normalizeFixtureGames(readPresentationFixture());
  const nflGame = espn.parseScoreboardResponse(readEspnFixture("nfl-live"), "nfl").games[0];
  const mlbGame = espn.parseScoreboardResponse(readEspnFixture("mlb-live"), "mlb").games[0];
  const states = [
    {leagueId: "nhl", displayName: "NHL", games: nhlGames.concat(nhlGames[0]), hasData: true},
    {leagueId: "nfl", displayName: "NFL", games: [nflGame], hasData: true},
    {leagueId: "mlb", displayName: "MLB", games: [], hasData: true},
    {leagueId: "nba", displayName: "NBA", games: [], hasData: false, loading: true},
    {leagueId: "nhl-disabled", displayName: "Disabled", games: [nhlGames[0]], hasData: true}
  ];
  const favorites = ["nhl:6", "nhl:10", "nhl:13", "nhl:68", "nfl:12"];
  const composed = scoreboard.compose(states, ["nhl", "nfl", "mlb", "nba"], favorites);
  const model = panelPresentation.build(composed, favorites);

  assert.deepEqual(model.enabledLeagues, ["nhl", "nfl", "mlb", "nba"]);
  assert.deepEqual(model.leagues.map((view) => view.leagueId), ["nhl", "nfl", "mlb", "nba"]);
  assert.equal(model.leagues.some((view) => view.leagueId === "nhl-disabled"), false);
  assert.equal(model.following.games.filter((game) => game.id === nhlGames[0].id).length, 1);
  assert.equal(model.following.games.every((game) => game.presentation.isFavorite), true);
  assert.equal(model.leagues[0].pinnedGames.length, 4);
  assert.equal(model.leagues[0].otherGames.length, 5);
  assert.equal(model.leagues[0].games.length, 9);
  assert.equal(model.leagues[0].pinnedGames.every((game) => game.presentation.isPinned), true);
  assert.equal(model.leagues[0].otherGames.some((game) => game.presentation.isPinned), false);
  assert.equal(model.leagues[2].availability, "empty");
  assert.equal(model.leagues[3].availability, "loading");
});

test("U1.1 state matrix distinguishes zero favorites and no favorite games", () => {
  const gamesForOneLeague = normalizeFixtureGames(readPresentationFixture());
  const composed = scoreboard.compose([
    {leagueId: "nhl", displayName: "NHL", games: gamesForOneLeague, hasData: true},
    {leagueId: "nfl", displayName: "NFL", games: [], hasData: true, stale: true,
      errorCode: "partial-data", partialErrorCount: 1},
    {leagueId: "mlb", displayName: "MLB", games: [], hasData: false, errorCode: "unavailable"},
    {leagueId: "nba", displayName: "NBA", games: [], hasData: false, loading: true}
  ], ["nhl", "nfl", "mlb", "nba"], []);
  const noFavorites = panelPresentation.build(composed, []);
  assert.equal(noFavorites.following.hasFavorites, false);
  assert.equal(noFavorites.following.emptyState, "no-favorites");
  assert.equal(noFavorites.leagues[1].availability, "stale");
  assert.equal(noFavorites.leagues[2].availability, "error");
  assert.equal(noFavorites.leagues[3].availability, "loading");

  const noGames = panelPresentation.build(composed, ["nhl:999"]);
  assert.equal(noGames.following.hasFavorites, true);
  assert.equal(noGames.following.emptyState, "no-favorite-games");
  assert.equal(noGames.following.games.length, 0);
});

test("U2.1 flattens provider-neutral section, game, status, and empty rows", () => {
  const game = Object.assign({}, normalizeFixtureGames(readPresentationFixture())[0], {
    link: "https://www.espn.com/nhl/game/_/gameId/123"
  });
  const ready = {
    kind: "league", leagueId: "nhl", displayName: "NHL", availability: "ready",
    loading: false, errorCode: "", stale: false, pinnedGames: [game], otherGames: [],
    hasFavoriteGames: true
  };
  const rows = resultRows.flatten(ready, "nhl");
  assert.deepEqual(rows.map((row) => row.kind), ["section-header", "game"]);
  assert.equal(rows[1].rowId, "game:nhl:" + game.providerGameId);
  assert.equal(rows[1].game, game);

  const status = Object.assign({}, ready, {
    pinnedGames: [], otherGames: [], availability: "error", errorCode: "unavailable",
    errorSummary: "Scores are temporarily unavailable"
  });
  const statusRows = resultRows.flatten(status, "nhl");
  assert.deepEqual(statusRows.map((row) => row.kind), ["status"]);
  assert.equal(statusRows[0].status.errorSummary, "Scores are temporarily unavailable");

  const empty = Object.assign({}, ready, {pinnedGames: [], availability: "empty"});
  assert.deepEqual(resultRows.flatten(empty, "nhl").map((row) => row.kind), ["empty"]);
  const next = Object.assign({}, empty, {
    nextGameStatus: "ready",
    nextGameDateKey: "2026-08-22",
    nextGame: game
  });
  assert.deepEqual(resultRows.flatten(next, "nhl").map((row) => row.kind), ["empty", "next-game"]);
  assert.equal(resultRows.flatten(next, "nhl")[0].text, "Nothing scheduled on this day");
  assert.equal(resultRows.flatten(next, "nhl")[1].dateKey, "2026-08-22");
  const searching = Object.assign({}, empty, {nextGameStatus: "loading"});
  assert.deepEqual(resultRows.flatten(searching, "nhl").map((row) => row.kind), ["empty", "empty"]);
  const following = resultRows.flatten({kind: "following", hasFavorites: false, hasGames: false,
    followedLeagueIds: []}, "following");
  assert.equal(following.length, 1);
  assert.equal(following[0].title, "Make this your scoreboard");
  assert.equal(following[0].supportingText, "Follow a league in Settings to include its full slate.");
  assert.deepEqual(following[0].action,
    {type: "choose-teams", label: "Choose teams", enabled: true});
});

test("Following preserves relevant per-league freshness and truthful empty states", () => {
  const fixture = JSON.parse(readSource("fixtures/presentation/following-freshness.json"));
  fixture.cases.forEach((sample) => {
    const composed = scoreboard.compose(sample.states, sample.enabled, sample.favorites);
    const view = panelPresentation.build(composed, sample.favorites, null, null,
      sample.followed, 0, sample.watches, Date.parse(fixture.now)).following;
    const rows = resultRows.flatten(view, "following", sample.dateLabel || "Today");
    assert.deepEqual(rows.filter((r) => r.kind === "status").map((r) => r.status.leagueId),
      sample.statusLeagues, sample.name);
    assert.deepEqual(rows.filter((r) => r.kind === "game").map((r) => r.game.id), sample.gameIds, sample.name);
    assert.deepEqual(rows.filter((r) => r.kind === "game").map((r) => r.stale), sample.stale, sample.name);
    assert.equal(view.loading, sample.loading, sample.name);
    assert.equal(rows.some((r) => r.kind === "loading"), sample.loading && !sample.gameIds.length, sample.name);
    assert.deepEqual(rows.filter((r) => r.kind === "empty").map((r) => r.title),
      sample.emptyTitle ? [sample.emptyTitle] : [], sample.name);
    rows.filter((r) => r.kind === "status").forEach((row) => {
      const source = sample.states.find((s) => s.leagueId === row.status.leagueId);
      assert.equal(row.status.lastSuccessAt, source.lastSuccessAt);
      assert.equal(row.status.errorCode, source.errorCode);
      assert.equal(row.status.partialErrorCount, source.partialErrorCount || 0);
      assert.equal(row.status.stale, source.stale || Boolean(source.errorCode && source.hasData));
      assert.equal(row.action.type, "retry");
      assert.equal(row.action.enabled, !source.loading);
    });
  });
});

test("Following recovery clears only the recovered league warning without mutating retained input", () => {
  const sample = JSON.parse(readSource("fixtures/presentation/following-freshness.json")).cases[0];
  const raw = JSON.stringify(sample);
  const project = (states) => resultRows.flatten(panelPresentation.build(
    scoreboard.compose(states, sample.enabled, sample.favorites), sample.favorites,
    null, null, sample.followed).following, "following", "Today");
  const before = project(sample.states);
  assert.equal(before.filter((r) => r.kind === "game" && r.stale).length, 1);
  const recovered = sample.states.map((state) => state.leagueId === "nhl"
    ? {...state, stale: false, errorCode: "", lastSuccessAt: "2026-11-23T23:06:00Z"} : state);
  const after = project(recovered);
  assert.equal(after.some((r) => r.kind === "status"), false);
  assert.equal(after.filter((r) => r.kind === "game").every((r) => !r.stale), true);
  assert.deepEqual(after.filter((r) => r.kind === "game").map((r) => r.rowId),
    before.filter((r) => r.kind === "game").map((r) => r.rowId));
  assert.equal(JSON.stringify(sample), raw);
});

test("U3.1 gives actionable rows typed primary actions and safe fallbacks", () => {
  const game = Object.assign({}, normalizeFixtureGames(readPresentationFixture())[0], {
    link: "https://www.espn.com/nhl/game/_/gameId/123"
  });
  const view = {
    kind: "league", leagueId: "nhl", displayName: "NHL", availability: "ready",
    loading: false, errorCode: "", stale: false, pinnedGames: [game], otherGames: []
  };
  const rows = resultRows.flatten(view, "nhl");
  assert.equal(rows[1].action.type, "open-detail");
  assert.equal(rows[1].action.enabled, true);
  assert.equal(resultRows.flatten(Object.assign({}, view, {
    pinnedGames: [Object.assign({}, game, {isValid: false})]
  }), "nhl")[1].action.enabled, false);
  assert.equal(resultRows.flatten(Object.assign({}, view, {
    pinnedGames: [], availability: "error", errorCode: "offline"
  }), "nhl")[0].action.type, "retry");
  const next = resultRows.flatten(Object.assign({}, view, {
    pinnedGames: [], availability: "empty", nextGameStatus: "ready",
    nextGame: game, nextGameDateKey: "2026-08-22"
  }), "nhl");
  assert.equal(next[1].action.type, "view-day");

  const panel = readSource("Panel.qml");
  const gameRow = readSource("components/GameRow.qml");
  const status = readSource("components/LeagueStatus.qml");
  const nextCard = readSource("components/NextGameCard.qml");
  const picker = readSource("components/TeamPicker.qml");
  assert.equal(panel.includes("function activateRow(index)"), true);
  assert.equal(panel.includes("else root.activateRow(root.selectedRowIndex)"), true);
  assert.equal(panel.includes("root.activateRow(index)"), true);
  assert.equal(panel.includes("root.toggleStandings()"), true);
  assert.equal(panel.includes('text === "s" || text === "S"'), true);
  assert.match(panel, /readonly property var standingsRows: root\.spoilerMode[\s\S]*?: StandingsRows\.flatten/);
  assert.equal(panel.includes("StandingsRow {"), true);
  assert.equal(gameRow.includes(
    "Accessible.role: root.game && root.game.isValid === true ? Accessible.Button : Accessible.StaticText"), true);
  assert.equal(readSource("components/GameActions.qml").includes("External game page unavailable"), true);
  assert.equal(status.includes("Accessible.role: root.status.loading ? Accessible.StaticText : Accessible.Button"), true);
  assert.equal(nextCard.includes("Accessible.name: \"Next game: \""), true);
  assert.equal(picker.includes("Accessible.role: Accessible.CheckBox"), true);
  assert.equal(picker.includes("Accessible.checked: root.isFavorite(modelData)"), true);
});

test("U3.5 maps assistive press/toggle actions to one existing route", () => {
  const fixture = readAccessibilityActionsFixture();
  const sourceByPath = {};
  fixture.pressActions.concat(fixture.toggleActions, fixture.disabledGuards).forEach((entry) => {
    sourceByPath[entry.source] = readSource(entry.source);
  });

  fixture.pressActions.forEach((entry) => {
    const source = sourceByPath[entry.source];
    assert.equal(source.split(entry.signal).length - 1, 1,
      entry.control + " declares one " + entry.signal);
    assert.equal(source.split(entry.route).length - 1, 1,
      entry.control + " routes to one existing callback");
  });

  fixture.toggleActions.forEach((entry) => {
    const source = sourceByPath[entry.source];
    assert.equal(source.split(entry.signal).length - 1, 1,
      entry.control + " declares one " + entry.signal);
    assert.equal(source.split(entry.route).length - 1, 1,
      entry.control + " routes to one existing callback");
    assert.equal(source.includes(entry.checked), true,
      entry.control + " exposes current checked state");
    assert.equal(source.includes(entry.checkable), true,
      entry.control + " exposes checkbox semantics");
  });

  fixture.disabledGuards.forEach((entry) => {
    assert.equal(sourceByPath[entry.source].includes(entry.guard), true,
      entry.control + " remains non-activatable when unavailable");
  });

  const sourceButton = sourceByPath["components/SourceLinkButton.qml"];
  assert.equal(sourceButton.includes('onClicked: root.openSource()'), true,
    "source assistive press reaches the existing source callback through the shared button");
  const panel = readSource("Panel.qml");
  assert.equal(panel.includes("onClicked: root.activateRow(index)"), true,
    "empty-state utility action keeps the existing row callback");
  assert.equal(panel.includes("root.setSelectedRow(index)"), true,
    "whole-row pointer/keyboard selection remains unchanged");
});

test("nested pointer actions keep their tap out of the enclosing result row", () => {
  function activate(sourcePressed, retryPressed, nextGamePressed, emptyActionPressed) {
    const childPressed = pointerInteraction.childActionPressed(
      sourcePressed, retryPressed, nextGamePressed, emptyActionPressed);
    const calls = {child: childPressed ? 1 : 0, row: 0};
    if (pointerInteraction.allowsRowActivation(childPressed)) calls.row += 1;
    return calls;
  }

  assert.deepEqual(activate(true, false, false, false), {child: 1, row: 0}, "provider source");
  assert.deepEqual(activate(false, true, false, false), {child: 1, row: 0}, "retry");
  assert.deepEqual(activate(false, false, true, false), {child: 1, row: 0}, "next-game action");
  assert.deepEqual(activate(false, false, false, true), {child: 1, row: 0}, "empty-row action");
  assert.deepEqual(activate(false, false, false, false), {child: 0, row: 1}, "whole row");

  const panel = readSource("Panel.qml");
  const action = readSource("components/SemanticActionButton.qml");
  const source = readSource("components/SourceLinkButton.qml");
  const gameRow = readSource("components/GameRow.qml");
  const status = readSource("components/LeagueStatus.qml");
  const nextCard = readSource("components/NextGameCard.qml");
  assert.match(panel, /enabled: PointerInteractionPolicy\.allowsRowActivation\(parent\.nestedActionPressed\)/);
  assert.match(panel, /if \(!PointerInteractionPolicy\.allowsRowActivation\(parent\.nestedActionPressed\)\) return/);
  assert.match(action, /readonly property bool pointerPressed: actionMouse\.pressed/);
  assert.match(source, /readonly property bool pointerPressed: action\.pointerPressed/);
  assert.match(gameRow, /readonly property bool childActionPressed: gameActions\.pointerPressed \|\| awayLink\.pointerPressed \|\| homeLink\.pointerPressed/);
  assert.match(readSource("components/MatchupScoreboard.qml"),
    /readonly property bool childActionPressed: awayTeamLink\.pointerPressed \|\| homeTeamLink\.pointerPressed/);
  assert.match(status, /readonly property bool pointerPressed: noticeView\.pointerPressed/);
  assert.match(nextCard, /sourceLink\.pointerPressed \|\| jumpButton\.pointerPressed/);
});

test("active editors own catcher shortcuts while Escape and navigation stay routed", () => {
  ["h", "j", "k", "l", "x"].forEach((text) => {
    assert.equal(keyboardRouting.targetForKey("", text, true, false), "editor", text);
  });
  assert.equal(keyboardRouting.targetForKey("Space", " ", true, false), "editor", "space");
  assert.equal(keyboardRouting.targetForKey("Escape", "", true, false), "editor", "editor escape");
  assert.equal(keyboardRouting.targetForKey("Escape", "", false, false), "catcher-close", "panel escape");
  assert.equal(keyboardRouting.targetForKey("j", "j", false, false), "catcher-navigation", "panel navigation");
  assert.equal(keyboardRouting.targetForKey("", "a", false, false), "catcher-text", "panel text key");
  assert.equal(keyboardRouting.targetForKey("j", "j", false, true), "editor", "popup-owned key");

  const panel = readSource("Panel.qml");
  const hub = readSource("components/SettingsHub.qml");
  const picker = readSource("components/TeamPicker.qml");
  assert.match(panel, /blocked: root\.helpOpen \|\| root\.scheduleOpen \|\| root\.gameActionsOpen \|\| teamTabs\.inputActive \|\| teamScheduleShortcuts\.inputActive \|\| KeyboardRoutingPolicy\.catcherBlocked\(/);
  assert.match(panel, /property bool scheduleOpen: false/);
  assert.match(panel, /id: upcomingPage/);
  assert.doesNotMatch(panel, /id: upcomingPopup/);
  assert.match(panel, /settingsHub\.inputActive, \(sportsPicker && sportsPicker\.popupOpen\) \|\| followingOverview\.popupOpen/);
  assert.match(hub, /onEscapeRequested: root\.escapeRequested\(\)/);
  assert.match(picker, /if \(event\.key === Qt\.Key_Escape\)/);
});

test("calendar filter is reachable through the panel text-key routing policy", () => {
  const fixture = JSON.parse(fs.readFileSync(
    path.join(root, "fixtures/keyboard-routing/filter-shortcut.json"), "utf8"));
  fixture.cases.forEach((testCase) => {
    assert.equal(
      keyboardRouting.calendarFilterAction(testCase.text, testCase.calendarOpen,
        testCase.settingsOpen, testCase.detailOpen),
      testCase.expected,
      `${testCase.text} with calendar=${testCase.calendarOpen} settings=${testCase.settingsOpen} detail=${testCase.detailOpen}`);
  });

  const panel = readSource("Panel.qml");
  assert.match(panel,
    /KeyboardRoutingPolicy\.calendarFilterAction\(text, root\.calendarOpen,\s*\n\s*root\.settingsOpen, root\.detailOpen\)/);
  assert.match(panel,
    /=== "toggle-calendar-filter"\)\s*\n\s*root\.toggleCalendarFilter\(\)/);
  // The route lives inside the catcher's text-key path only; no second
  // interaction surface or pointer-only behavior was added.
  const textKeyIndex = panel.indexOf("onTextKey: function(text) {");
  const filterRouteIndex = panel.indexOf('KeyboardRoutingPolicy.calendarFilterAction(text');
  const extraKeysIndex = panel.indexOf("Keys.onPressed: function(event) {");
  assert.ok(textKeyIndex !== -1 && filterRouteIndex > textKeyIndex
    && filterRouteIndex < extraKeysIndex, "filter route stays in onTextKey");
});

test("calendar next-games jump is reachable through the panel text-key routing policy", () => {
  const fixture = JSON.parse(fs.readFileSync(
    path.join(root, "fixtures/keyboard-routing/calendar-jump.json"), "utf8"));
  fixture.cases.forEach((testCase) => {
    assert.equal(
      keyboardRouting.calendarJumpAction(testCase.text, testCase.calendarOpen,
        testCase.settingsOpen, testCase.detailOpen),
      testCase.expected,
      `${testCase.text} with calendar=${testCase.calendarOpen} settings=${testCase.settingsOpen} detail=${testCase.detailOpen}`);
  });

  const model = readSource("model/CalendarModel.js");
  const panel = readSource("Panel.qml");
  const gameRow = readSource("components/GameRow.qml");
  assert.match(panel,
    /KeyboardRoutingPolicy\.calendarJumpAction\(text, root\.calendarOpen,\s*\n\s*root\.settingsOpen, root\.detailOpen\)/);
  assert.match(panel,
    /=== "jump-to-next-games"\)\s*\n\s*root\.jumpCalendarToNextGames\(\)/);
  // The jump reuses the existing selected-date path and never fetches outside
  // the composed cache window.
  assert.match(panel,
    /var target = CalendarModel\.nextGamesDateKey\(root\.calendarState,\s*\n\s*root\.selectedDateKey\)/);
  assert.match(panel, /if \(!DateModel\.isDateKey\(target\)\) return\s*\n\s*root\.selectDate\(target\)/);
  assert.doesNotMatch(panel, /modelData\.timeLabel/);
  assert.match(panel, /gameTimeFormat: root\.gameTimeFormat/);
  assert.equal(model.includes("curl"), false);
  assert.equal(model.includes("Process"), false);
  assert.equal(gameRow.includes("startTimeTextOverride"), true);
});

test("calendar league filtering is bounded and keyboard reachable", () => {
  const fixture = JSON.parse(fs.readFileSync(
    path.join(root, "fixtures/keyboard-routing/calendar-league.json"), "utf8"));
  fixture.cases.forEach((testCase) => {
    assert.equal(
      keyboardRouting.calendarLeagueAction(testCase.text, testCase.calendarOpen,
        testCase.settingsOpen, testCase.detailOpen),
      testCase.expected,
      `${testCase.text} with calendar=${testCase.calendarOpen} settings=${testCase.settingsOpen} detail=${testCase.detailOpen}`);
  });

  const panel = readSource("Panel.qml");
  assert.match(panel,
    /KeyboardRoutingPolicy\.calendarLeagueAction\(text, root\.calendarOpen,\s*\n\s*root\.settingsOpen, root\.detailOpen\)/);
  assert.match(panel,
    /=== "cycle-calendar-league"\)\s*\n\s*root\.cycleCalendarLeague\(\)/);
  assert.match(panel, /property string calendarLeagueId: ""/);
  assert.match(panel, /leagueId: root\.calendarLeagueId/);
});

test("deferred callbacks run for live owners and reject destroyed owners", () => {
  const owner = lifecycle.createOwnerState();
  const generation = lifecycle.captureGeneration(owner);
  let runs = 0;
  if (lifecycle.canRun(owner, generation)) runs += 1;
  assert.equal(runs, 1, "live callback executes");
  assert.equal(lifecycle.invalidate(owner), true, "owner invalidates once");
  assert.equal(lifecycle.canRun(owner, generation), false, "destroyed callback is rejected");
  assert.equal(lifecycle.invalidate(owner), false, "owner stays invalidated");

  const nextGeneration = lifecycle.captureGeneration(owner);
  assert.equal(lifecycle.canRun(owner, nextGeneration), false, "new generation cannot revive owner");
  const panel = readSource("Panel.qml");
  const widget = readSource("BarWidget.qml");
  const hub = readSource("components/SettingsHub.qml");
  const picker = readSource("components/TeamPicker.qml");
  assert.match(panel, /function deferPanelCallback\(callback\)/);
  assert.match(panel, /function deferResultListCallback\(callback\)/);
  assert.match(panel, /readonly property var resultListLifecycle: LifecyclePolicy\.createOwnerState\(\)/);
  assert.match(panel, /var listLifecycle = root\.resultListLifecycle/);
  assert.match(panel, /resultList !== list/);
  assert.match(panel, /LifecyclePolicy\.invalidate\(root\.callbackOwner\)/);
  assert.match(panel, /LifecyclePolicy\.invalidate\(root\.resultListLifecycle\)/);
  assert.match(panel, /panelHeightSettleTimer\.stop\(\)/);
  assert.match(hub, /root\.deferCallback\(root\.focusContent\)/);
  assert.match(picker, /root\.deferCallback\(root\.ensureCursorVisible\)/);
});

test("ticker presentation is integrated into the shared bar widget", () => {
  const widget = readSource("BarWidget.qml");
  const panel = readSource("Panel.qml");
  const service = readSource("services/SportrayService.qml");
  assert.match(widget, /readonly property var sharedService: Services\.SportrayService/);
  assert.match(widget, /TicketOverlay/);
  assert.match(widget, /hostWidget: root/);
  assert.match(widget, /targetScreen:/);
  assert.doesNotMatch(panel, /TicketStrip/);
  const overlay = readSource("components/TicketOverlay.qml");
  assert.match(overlay, /screen: root\.targetScreen/);
  assert.match(overlay, /anchors\.bottom: root\.tickerPosition !== "top"/);
  assert.match(overlay, /implicitHeight: root\.tickerEnabled \? root\.tickerHeight : 0/);
  assert.match(overlay, /visible: !!root\.targetScreen && root\.tickerEnabled/);
  assert.match(overlay, /reducedMotion: Commons\.Style\.reduceMotion/);
  assert.match(overlay, /exclusionMode: ExclusionMode\.Auto/);
  assert.match(overlay, /WlrLayer\.Top/);
  assert.match(overlay, /WlrKeyboardFocus\.None/);
  const strip = readSource("components/TicketStrip.qml");
  assert.match(strip, /FrameAnimation/);
  assert.match(strip, /property real motionOffset/);
  assert.match(strip, /effectiveMotionPaused/);
  assert.match(strip, /root\.imageStore\.sourceFor\(gameItem\.modelData\.awayLogoUrl\)/);
  assert.match(strip, /root\.imageStore\.sourceFor\(gameItem\.modelData\.homeLogoUrl\)/);
  assert.match(strip, /text: gameItem\.modelData\.displayDetail[\s\S]*opacity: gameItem\.modelData\.isLive \? 1 : 0\.85/);
  assert.doesNotMatch(strip, /leagueLabel \+ "  \|"/);
  assert.doesNotMatch(strip, /"\|  " \+ gameItem\.modelData\.detail/);
  assert.match(strip, /id: gameRow[\s\S]*spacing: Commons\.Style\.spacing\.sm/);
  assert.match(strip, /Rectangle \{\s+width: 1[\s\S]*visible: gameItem\.index > 0/);
  assert.match(strip, /modelData\.favorite/);
  assert.doesNotMatch(strip, /: "   •   "/);
  assert.match(service, /readonly property var ambientGames/);
  assert.match(service, /readonly property string ambientTickerState/);
});

test("ambient ticker remains on today's slate while panel browses another date", () => {
  const today = [{id: "today"}];
  const other = [{id: "other"}];
  assert.deepEqual(ambientGamesPolicy.project(today, "2026-09-05", "2026-09-05", today), today);
  assert.deepEqual(ambientGamesPolicy.project(other, "2026-09-06", "2026-09-05", today), today);
  assert.deepEqual(ambientGamesPolicy.project(today, "2026-09-05", "2026-09-05", today), today);
  const service = readSource("services/SportrayService.qml");
  assert.match(service, /AmbientGamesPolicy\.project/);
  assert.match(service, /property var ambientGameSnapshot/);
});

test("U2.1 result row identity stays canonical and Panel uses one virtualized result list", () => {
  assert.equal(resultRows.gameIdentity({id: "NHL:123"}), "nhl:123");
  assert.equal(resultRows.gameIdentity({providerGameId: "GAME-9"}), "game-9");
  assert.equal(resultRows.gameIdentity({}), "");
  const panel = readSource("Panel.qml");
  assert.equal(panel.includes("readonly property var resultRows: ResultRows.flatten"), true);
  assert.equal(panel.includes("ListView {\n                id: resultList"), true);
  assert.equal(panel.includes("Repeater {\n            model: root.activeDestination"), false);
  assert.equal(panel.includes("ScrollBar.vertical: ScrollBar { policy: ScrollBar.AsNeeded }"), true);
  assert.equal(panel.includes("positionViewAtIndex(index, ListView.Contain)"), true);
  assert.equal(panel.includes("Qt.Key_PageDown"), true);
  assert.equal(panel.includes("Qt.Key_PageUp"), true);
  assert.equal(panel.includes("Qt.Key_Home"), true);
  assert.equal(panel.includes("Qt.Key_End"), true);
  assert.equal(readSource("services/SportrayService.qml").includes("lookaheadLeagueId"), true);
  const nextCard = readSource("components/NextGameCard.qml");
  assert.equal(nextCard.includes('kickerText: "Next game"'), true);
  assert.equal(nextCard.includes('dateText: GameTime.dayLabel(root.dateKey, true)'), true);
  assert.equal(nextCard.includes('text: "View day"'), true);
  assert.equal(nextCard.includes('import "SemanticActionButton.qml"'), false);
  assert.equal(nextCard.includes('import "SemanticIcon.qml"'), false);
  assert.equal(panel.includes("onJumpRequested: root.selectDate(modelData.dateKey)"), true);
});

test("U2.1 uses a compact vertical sport chooser instead of a clipped tab strip", () => {
  const panel = readSource("Panel.qml");
  assert.equal(panel.includes("readonly property var sportOptions: buildSportOptions()"), true);
  assert.equal(panel.includes("Dropdown {"), true);
  assert.equal(panel.includes("id: leaguePicker"), true);
  assert.equal(panel.includes("options: root.sportOptions"), true);
  assert.equal(panel.includes("settingsHub.inputActive, (sportsPicker && sportsPicker.popupOpen) || followingOverview.popupOpen"), true);
  assert.equal(panel.includes("orientation: ListView.Horizontal"), false);
  assert.equal(panel.includes("text: tabList.contentWidth > tabList.width"), false);
});

test("the visible league chooser exposes every enabled destination including the default NHL view", () => {
  const panel = readSource("Panel.qml");
  const functionSource = panel.match(/function buildSportOptions\(\) \{[\s\S]*?\n  \}/)[0];
  const fixture = JSON.parse(readSource("fixtures/layout/league-navigation.json"));
  fixture.cases.forEach((entry) => {
    const select = vm.runInNewContext("(" + functionSource + ")", {root: {tabItems: entry.tabs}});
    assert.deepEqual(JSON.parse(JSON.stringify(select())), entry.tabs.map((tab) => ({value: tab.id, label: tab.label})), entry.name);
  });
  assert.match(panel, /label: "League"\s+showLabel: false/);
});

test("header refresh state follows the visible scores, standings, or schedule request", () => {
  const panel = readSource("Panel.qml");
  const expression = panel.match(/readonly property bool refreshing: ([\s\S]*?)\n\s+visible:/)[1].trim();
  const resolve = (standingsOpen, tableLoading, scoresLoading, scheduleOpen = false, scheduleLoading = false) => vm.runInNewContext(expression,
    {root: {standingsOpen, scheduleOpen, standingsState: {loading: tableLoading},
      upcomingScheduleState: {loading: scheduleLoading}}, fetchService: {loading: scoresLoading}});
  assert.equal(resolve(true, false, true), false, "score request must not disable table refresh");
  assert.equal(resolve(true, true, false), true, "table refresh owns the standings busy state");
  assert.equal(resolve(false, true, false), false, "table request must not disable score refresh");
  assert.equal(resolve(false, false, true), true);
  assert.equal(resolve(true, true, true, true, false), false, "hidden score/table requests must not disable schedule refresh");
  assert.equal(resolve(false, false, false, true, true), true, "visible schedule request owns its busy state");
  assert.match(panel, /tooltipText: root\.scheduleOpen[\s\S]*?root\.standingsOpen[\s\S]*?"Refresh standings"/);
});

test("primary navigation exposes labeled scores, calendar and standings routes", () => {
  const panel = readSource("Panel.qml");
  const start = panel.indexOf("id: primaryNavigation");
  const block = panel.slice(start, panel.indexOf("id: panelBody", start));
  const property = (name, state) => vm.runInNewContext(block.match(new RegExp("^ *" + name + ": (.*)$", "m"))[1], {root: state});
  const following = {settingsOpen: false, detailOpen: false, scheduleOpen: false,
    activeLeagueSupportsStandings: false, standingsOpen: false};
  assert.equal(property("visible", following), true);
  assert.equal(block.includes("enabled:"), false, "Following can open the league chooser");
  assert.equal(property("visible", {...following, detailOpen: true}), false);
  assert.equal(property("visible", {...following, settingsOpen: true}), false);
  assert.equal(property("visible", {...following, scheduleOpen: true, upcomingTeamId: "nhl:6"}), false);
  const items = vm.runInNewContext(block.match(/model: (\[\{id: "scores".*\}\])/)[1]);
  assert.deepEqual(JSON.parse(JSON.stringify(items)), [
    {id: "scores", label: "Scores"}, {id: "calendar", label: "Calendar"},
    {id: "standings", label: "Standings"}]);
  assert.match(block, /text: modelData\.label/);
  assert.match(block, /Accessible\.role: Accessible\.PageTab/);
  assert.match(block, /Accessible\.selected: current/);
  const body = block.match(/onClicked: \{([\s\S]*?)\n              \}\n              Accessible\.name/)[1];
  const calls = [], state = {...following,
    openUpcomingCalendar() { calls.push("calendar"); this.scheduleOpen = true; },
    hideSchedule() { calls.push("leave-schedule"); this.scheduleOpen = false; },
    toggleStandings() { calls.push("standings"); this.standingsOpen = true; },
    recalculatePanelHeight() { calls.push("height"); },
    deferPanelCallback(callback) { callback(); }};
  const leave = panel.match(/function leaveScheduleForPrimaryPage\([^)]*\) \{[\s\S]*?\n  \}/)[0];
  state.leaveScheduleForPrimaryPage = vm.runInNewContext("(" + leave + ")", {root: state});
  const activate = id => vm.runInNewContext("(function(){" + body + "})()", {
    root: state, modelData: {id}, keyCatcher: {forceActiveFocus() { calls.push("focus"); }}});
  activate("calendar"); assert.deepEqual(calls.splice(0), ["calendar", "height"]);
  state.detailOpen = true; state.detailGame = {id:"example"}; state.navigationStack = [{surface:"detail"}];
  activate("standings"); assert.deepEqual(calls.splice(0), ["leave-schedule", "standings", "height"]);
  assert.equal(state.detailOpen, false); assert.equal(state.detailGame, null); assert.equal(state.navigationStack.length, 0);
  activate("scores"); assert.deepEqual(calls.splice(0), ["focus", "height"]);
  assert.equal(state.standingsOpen, false);
});

test("league and standings activation use the visible chooser instead of an invisible tab cursor", () => {
  const panel = readSource("Panel.qml");
  const method = (name, state) => vm.runInNewContext("(" + panel.match(new RegExp("function " + name + "\\([^)]*\\) \\{[\\s\\S]*?\\n  \\}"))[0] + ")", {root: state});
  const actions = [];
  const state = {
    activeLeagueSupportsStandings: false, choosingStandingsLeague: false,
    sportsPicker: {open: () => actions.push("open-picker")},
    selectDestination: (id) => actions.push("select:" + id),
    openStandings: () => actions.push("standings"),
    tabItems: [{id: "following"}, {id: "nfl"}], tabCursor: 0
  };
  method("toggleStandings", state)();
  assert.equal(state.choosingStandingsLeague, true);
  method("chooseLeague", state)("nfl");
  assert.deepEqual(actions, ["open-picker", "select:nfl", "standings"]);
  assert.equal(state.choosingStandingsLeague, false);
  actions.length = 0;
  method("activateTabCursor", state)();
  method("moveTabCursor", state)(1);
  assert.deepEqual(actions, ["open-picker", "select:nfl"]);
});

test("U2.1 section headers avoid a QQuickText implicit-height binding loop", () => {
  const panel = readSource("Panel.qml");
  assert.match(panel, /GameGroupHeading \{\s+width: parent.width\s+height: modelData && modelData\.kind === "section-header" \? implicitHeight : 0/);
  const heading = readSource("components/GameGroupHeading.qml");
  assert.match(heading, /Item \{[\s\S]*implicitHeight: label\.implicitHeight/);
  assert.doesNotMatch(heading.slice(heading.indexOf("  Text {")), /\bheight:/);
});

test("overlay stays attached to the configured bar and leaves the ticker visible", () => {
  const widget = readSource("BarWidget.qml");
  const panel = readSource("Panel.qml");
  assert.match(widget, /tickerReservation: ticketOverlay\.visible\s*\? \{position: ticketOverlay\.tickerPosition, height: ticketOverlay\.implicitHeight\}/);
  assert.match(panel, /centerOnBar: root\.barRegion === "center"/);
  assert.match(panel, /margin: root\.tickerInsets\.margin/);
  assert.match(panel, /gap: root\.tickerInsets\.gap/);
  assert.match(panel, /panel\.availableCardHeight - root\.tickerInsets\.oppositeHeight/);
  assert.doesNotMatch(panel, /borderSpec: Border\.none\(\)/);
});

test("the shared service declares its local types for Quickshell's module loader", () => {
  const declarations = readSource("services/qmldir").trim().split(/\r?\n/);
  assert.equal(declarations.includes("singleton SportrayService 1.0 SportrayService.qml"), true);
  const internalFiles = declarations.filter((line) => line.startsWith("internal "))
    .map((line) => line.trim().split(/\s+/)[2]).sort();
  const serviceFiles = fs.readdirSync(path.join(root, "services"))
    .filter((name) => name.endsWith(".qml") && name !== "SportrayService.qml").sort();
  assert.deepEqual(internalFiles, serviceFiles);
});

test("bar placement resolves exact module ids through the public layout snapshot", () => {
  const fixture = JSON.parse(readSource("fixtures/layout/bar-placement.json"));
  const before = JSON.stringify(fixture);
  fixture.cases.forEach((entry) => {
    assert.equal(barPlacement.regionForLayout(entry.layout, fixture.moduleName), entry.region, entry.name);
  });
  [null, "", 42, {}, []].forEach((id) => {
    assert.equal(barPlacement.regionForLayout(fixture.cases[0].layout, id), "");
  });
  assert.equal(JSON.stringify(fixture), before, "section detection must not mutate the host snapshot");
});

test("bar placement follows relocation and removal without retaining an old section", () => {
  const fixture = JSON.parse(readSource("fixtures/layout/bar-placement.json"));
  fixture.snapshots.forEach((entry) => {
    assert.equal(barPlacement.regionForLayout(entry.layout, fixture.moduleName), entry.region);
  });
});

test("right-edge placement is exclusive to horizontal right-section widgets", () => {
  const fixture = JSON.parse(readSource("fixtures/layout/bar-placement.json"));
  fixture.orientations.forEach((orientation) => {
    fixture.cases.forEach((entry) => {
      const region = barPlacement.regionForLayout(entry.layout, fixture.moduleName);
      assert.equal(barPlacement.usesRightEdgeAnchor(region, orientation.vertical),
        orientation.rightEdgeRegions.includes(region), entry.name + "/" + orientation.position);
    });
  });
});

test("horizontal overlay anchors to its button and clamps at the screen edge", () => {
  const widget = readSource("BarWidget.qml");
  const panel = readSource("Panel.qml");
  assert.equal(widget.includes("readonly property string barRegion: BarPlacement.regionForLayout("), true);
  assert.equal(widget.includes("root.bar ? root.bar.layoutConfig : null, root.moduleName)"), true);
  assert.equal(widget.includes("moduleSlots"), false);
  assert.equal(widget.includes("readonly property string barPosition"), true);
  assert.equal(widget.includes("BarPlacement.usesRightEdgeAnchor("), true);
  assert.equal(widget.includes("onPanelAnchorItemChanged: injectPanel()"), true);
  assert.equal(widget.includes("id: rightEdgeAnchor"), true);
  assert.equal(widget.includes("id: panelAnchorWatcher"), true);
  assert.equal(widget.includes("root.mapFromItem(root.bar, edgeX, edgeY)"), false);
  assert.equal(widget.includes("target.barRegion = root.barRegion"), true);
  assert.equal(widget.includes("target.anchorItem = root.panelAnchorItem"), true);
  assert.equal(panel.includes("centerOnBar: root.barRegion === \"center\""), true);
  assert.equal(panel.includes("id: headerActions"), true);
  assert.equal(panel.includes("anchors.right: parent.right"), true);
  assert.equal(panel.includes("function measuredPanelContentRequest()"), true);
  assert.equal(panel.includes("resultList.contentHeight"), true);
  assert.equal(panel.includes("height: !root.calendarOpen ? (sportsPicker ? sportsPicker.implicitHeight : 0) : 0"), true);
  assert.equal(panel.includes("readonly property var sportsPicker: leaguePicker"), true);
  assert.equal(panel.includes("id: leaguePicker"), true);
  assert.equal(panel.includes("readonly property var sportsPicker: null"), false);
});

test("U2.2 groups every normalized game state into a provider-neutral slate", () => {
  const fixture = readPresentationFixture();
  const games = normalizeFixtureGames(fixture).concat([
    {id: "nhl:postponed", status: "postponed", awayTeam: {abbreviation: "A"}, homeTeam: {abbreviation: "B"}},
    {id: "nhl:canceled", status: "canceled", awayTeam: {abbreviation: "C"}, homeTeam: {abbreviation: "D"}},
    {id: "nhl:malformed", status: "malformed", awayTeam: null, homeTeam: null},
    {id: "nhl:unknown", status: "unknown", awayTeam: null, homeTeam: null}
  ]);
  const view = {
    kind: "league", leagueId: "nhl", displayName: "NHL", loading: false,
    errorCode: "", stale: true, availability: "stale",
    pinnedGames: [games[0], games[0], games[2]],
    otherGames: games.slice(1)
  };
  const rows = resultRows.flatten(view, "nhl");
  assert.deepEqual(rows.filter((row) => row.kind === "section-header").map((row) => row.label),
    ["Live", "Upcoming", "Schedule changes", "Final", "Unavailable"]);
  assert.equal(rows.filter((row) => row.kind === "game").length, games.length);
  assert.equal(rows.filter((row) => row.kind === "game")[0].game.id, games[0].id);
  assert.equal(rows.filter((row) => row.kind === "game").every((row) => row.stale), true);
  assert.equal(resultRows.slateBucket({status: "intermission"}), "live");
  assert.equal(resultRows.slateBucket({status: "postponed"}), "changes");
  assert.equal(resultRows.slateBucket({status: "canceled"}), "changes");
  assert.equal(resultRows.slateBucket({status: "final"}), "final");
  assert.equal(resultRows.slateBucket({status: "unknown"}), "unavailable");

  const denseMlb = {
    id: "mlb:dense-1", league: "mlb", status: "live", awayScore: 123, homeScore: 98,
    awayTeam: {name: "A very long baseball away team name"},
    homeTeam: {name: "A very long baseball home team name"},
    presentation: {isFavorite: true}
  };
  const denseNcaa = {
    id: "mens-college-basketball:dense-2", league: "mens-college-basketball",
    status: "scheduled", awayScore: 0, homeScore: 0,
    awayTeam: {name: "A very long college basketball away team name"},
    homeTeam: {name: "A very long college basketball home team name"},
    presentation: {isFavorite: true}
  };
  const denseRows = resultRows.flatten({kind: "league", leagueId: "mlb", availability: "ready",
    pinnedGames: [denseMlb], otherGames: [denseNcaa]}, "mlb");
  assert.equal(denseRows.filter((row) => row.kind === "game").length, 2);
  assert.equal(formatters.teamLabel(denseMlb.awayTeam).length <= 18, true);
  assert.equal(formatters.formatScoreboardTeamScore(denseMlb, "away"), "123");
  assert.equal(formatters.formatScoreboardTeamScore(denseNcaa, "away"), "VS");
});

test("U2.2 scoreboard formatters avoid pregame scores and mark stale state", () => {
  assert.equal(formatters.formatScoreboardTeamScore({status: "scheduled", awayScore: 0, homeScore: 0}, "away"), "VS");
  assert.equal(formatters.formatScoreboardTeamScore({status: "scheduled", awayScore: 0, homeScore: 0}, "home"), "");
  assert.equal(formatters.formatScoreboardScore({status: "scheduled", awayScore: 0, homeScore: 0}), "VS");
  assert.equal(formatters.formatGameStateLabel({status: "scheduled", startTime: "bad-time"}), "SCHEDULED");
  assert.equal(formatters.formatGameStateLabel({status: "live", periodLabel: "2nd"}, {stale: true}),
    "STALE · age unavailable · LIVE · 2nd");
  assert.equal(formatters.formatGameStateLabel({status: "malformed"}), "DATA UNAVAILABLE");
  assert.equal(formatters.isWinningTeam({status: "final", awayScore: 123, homeScore: 7}, "away"), true);
  assert.equal(formatters.isWinningTeam({status: "final", awayScore: 123, homeScore: 7}, "home"), false);
  assert.equal(formatters.isWinningTeam({status: "final", awayScore: 1, homeScore: 1}, "away"), false);
});

test("U2.2 GameRow keeps logos optional and readable team and result regions", () => {
  const source = readSource("components/GameRow.qml");
  assert.equal(source.includes("readonly property string resultLabel"), true);
  assert.equal(source.includes("horizontalAlignment: Text.AlignRight"), true);
  assert.equal(source.includes("Formatters.formatScoreboardTeamScore"), true);
  assert.equal(source.includes("visible: !logo.visible"), true);
  assert.equal(source.includes("STALE"), false);
  assert.equal(source.includes("game.provider"), false);
});

test("U3.2 annotates each followed side and adds league context only to mixed Following", () => {
  const fixtureGames = readU3ScoreCardFixture().games.map((game) => games.normalizeGame(game));
  const away = fixtureGames[0];
  const home = fixtureGames[1];
  const both = fixtureGames[2];
  const mlb = Object.assign({}, home, {
    id: "mlb:u3-mixed",
    league: "mlb",
    awayTeam: Object.assign({}, home.awayTeam, {id: "mlb:2", league: "mlb"}),
    homeTeam: Object.assign({}, home.homeTeam, {id: "mlb:10", league: "mlb"})
  });
  const composed = {
    leagueStates: [
      {leagueId: "nhl", displayName: "NHL", sport: "hockey", games: [away, home, both]},
      {leagueId: "mlb", displayName: "MLB", sport: "baseball", games: [mlb]}
    ]
  };
  const mixed = panelPresentation.build(composed, ["nhl:6", "nhl:22", "nhl:18", "nhl:20", "mlb:2"]);
  const mixedGames = mixed.following.games;
  assert.equal(mixedGames.length, 4);
  assert.equal(mixedGames.find((game) => game.id === away.id).presentation.awayIsFavorite, true);
  assert.equal(mixedGames.find((game) => game.id === away.id).presentation.homeIsFavorite, false);
  assert.equal(mixedGames.find((game) => game.id === home.id).presentation.awayIsFavorite, false);
  assert.equal(mixedGames.find((game) => game.id === home.id).presentation.homeIsFavorite, true);
  assert.equal(mixedGames.find((game) => game.id === both.id).presentation.awayIsFavorite, true);
  assert.equal(mixedGames.find((game) => game.id === both.id).presentation.homeIsFavorite, true);
  assert.equal(mixedGames.every((game) => game.presentation.showLeagueContext), true);
  assert.equal(mixedGames.find((game) => game.id === mlb.id).presentation.leagueLabel, "MLB");

  const single = panelPresentation.build({leagueStates: [
    {leagueId: "nhl", displayName: "NHL", sport: "hockey", games: [away]}
  ]}, ["nhl:6"]);
  assert.equal(single.following.games[0].presentation.showLeagueContext, false);
});

test("U3.4 reserves a reachable trailing source action in mixed Following rows", () => {
  const fixture = readMixedFollowingLayoutFixture();
  const source = readSource("components/GameRow.qml");
  const sourceButton = readSource("components/SourceLinkButton.qml");
  const fixtureGames = readU3ScoreCardFixture().games.map((game) => games.normalizeGame(game));
  const away = Object.assign({}, fixtureGames[0], {link: "https://www.nhl.com/game/away"});
  const home = Object.assign({}, fixtureGames[1], {link: "https://www.nhl.com/game/home"});
  const both = Object.assign({}, fixtureGames[2], {link: "https://www.nhl.com/game/both"});
  const mlb = Object.assign({}, home, {
    id: "mlb:u3-mixed",
    league: "mlb",
    link: "https://www.espn.com/mlb/game/mixed",
    awayTeam: Object.assign({}, home.awayTeam, {id: "mlb:2", league: "mlb"}),
    homeTeam: Object.assign({}, home.homeTeam, {id: "mlb:10", league: "mlb"})
  });
  const composed = {
    leagueStates: [
      {leagueId: "nhl", displayName: "NHL", sport: "hockey", games: [away, home, both]},
      {leagueId: "mlb", displayName: "MLB", sport: "baseball", games: [mlb]}
    ]
  };
  const presentationView = panelPresentation.build(composed,
    ["nhl:6", "nhl:22", "nhl:18", "nhl:20", "mlb:2"]);
  const rows = resultRows.flatten(presentationView.following, "following")
    .filter((row) => row.kind === "game");
  assert.deepEqual(rows.map((row) => row.rowId), fixture.rows.map((row) => row.rowId));
  assert.equal(rows.every((row) => row.game.presentation.showLeagueContext), true);

  fixture.panelWidths.forEach((panelWidth) => {
    const rowWidth = panelWidth.panelWidth - fixture.cardInset * 2;
    fixture.rows.forEach((row) => {
      const layout = gameRowLayout.footerLayout(rowWidth, row.contextNaturalWidth,
        row.favoriteWidth, row.sourceWidth, fixture.spacing, fixture.minimumDetailWidth);
      assert.equal(layout.sourceReachable, true,
        `${panelWidth.name} source action must remain reachable for ${row.rowId}`);
      assert.equal(layout.sourceWidth > 0, true);
      assert.equal(layout.detailWidth >= fixture.minimumDetailWidth, true,
        `${panelWidth.name} detail must retain a budget for ${row.rowId}`);
      assert.equal(layout.nonOverlapping, true,
        `${panelWidth.name} metadata must not overlap source for ${row.rowId}`);
    });
  });

  assert.match(source, /Column \{\s+id: meta/);
  assert.match(source, /GameActions \{/);
  assert.match(readSource("components/GameActions.qml"), /QQC\.Popup/);
  assert.match(source, /anchors\.right: parent\.right/);
  assert.match(source, /id: detailText[\s\S]*?width: parent\.width[\s\S]*?wrapMode: Text\.Wrap/);
  assert.match(sourceButton, /focusable: true/);
});

test("U3.2 keeps every scoreboard state textual and separates stale age from status", () => {
  const fixtureGames = readU3ScoreCardFixture().games.map((game) => games.normalizeGame(game));
  assert.deepEqual(fixtureGames.map((game) => game.status),
    ["live", "final", "final", "live", "postponed", "canceled", "unknown"]);
  assert.equal(formatters.formatGameStateLabel(fixtureGames[0]), "LIVE · 2nd · 08:42");
  assert.equal(formatters.formatGameStateLabel(fixtureGames[1]), "FINAL");
  assert.equal(formatters.formatGameStateLabel(fixtureGames[4]), "POSTPONED");
  assert.equal(formatters.formatGameStateLabel(fixtureGames[5]), "CANCELED");
  assert.equal(formatters.formatGameStateLabel(fixtureGames[6]), "DATA UNAVAILABLE");
  assert.equal(formatters.formatGameStateLabel(fixtureGames[3], {
    stale: true, now: Date.parse("2026-08-19T15:00:00.000Z")
  }), "STALE · 60m ago · LIVE · In progress");
  assert.equal(formatters.formatScoreboardTeamScore(fixtureGames[0], "away"), "123");

  const source = readSource("components/GameRow.qml");
  assert.equal(source.includes("awayIsFavorite"), true);
  assert.equal(source.includes("homeIsFavorite"), true);
  assert.equal(source.includes('text: root.favorite ? "★" : ""'), true);
  assert.equal(source.includes("font.underline: root.awayIsFavorite"), false);
  assert.equal(source.includes("bold: root.leadAway"), true);
  assert.equal(source.includes("showLeagueContext"), true);
  assert.equal(source.includes("root.stateLabel"), true);
});

test("U3.3 keeps sparse states compact while dense and utility views stay bounded", () => {
  const tokens = {
    compactMinimum: 280, maximum: 640, scoreChrome: 112,
    section: 22, game: 88, status: 42, loading: 170,
    nextGame: 250, empty: 104, rowGap: 12,
    settings: 440, teams: 640, notifications: 520
  };
  const sparse = panelLayout.contentRequest([
    {kind: "empty"}
  ], "sports", false, tokens);
  const oneGame = panelLayout.contentRequest([
    {kind: "section-header"}, {kind: "game"}
  ], "sports", false, tokens);
  const dense = panelLayout.contentRequest(Array.from({length: 12}, () => ({kind: "game"})),
    "sports", false, tokens);
  assert.equal(sparse, 280);
  assert.ok(oneGame >= sparse);
  assert.equal(dense, 640);
  assert.equal(panelLayout.contentRequest([{kind: "empty"}], "teams", true, tokens), 640);
  assert.equal(panelLayout.dateRadius(359, 360), 1);
  assert.equal(panelLayout.dateRadius(360, 360), 2);
  assert.equal(panelLayout.compactTabLabel("notifications", true), "Alerts");

  const noGames = resultRows.flatten({
    kind: "following", hasFavorites: true, hasGames: false, loading: false
  }, "following");
  assert.equal(noGames[0].action.type, "browse-leagues");
  assert.equal(noGames[0].supportingText, "Browse a league for the full slate.");
  const loading = resultRows.flatten({
    kind: "following", hasFavorites: true, hasGames: false, loading: true
  }, "following");
  assert.deepEqual(loading.map((row) => row.kind), ["loading"]);

  const retainedGame = normalizeFixtureGames(readPresentationFixture())[0];
  const retained = resultRows.flatten({
    kind: "league", leagueId: "nhl", displayName: "NHL", loading: true,
    errorCode: "", stale: false, pinnedGames: [retainedGame], otherGames: []
  }, "nhl");
  assert.equal(retained[0].kind, "section-header");
  assert.equal(retained.filter((row) => row.kind === "game").length, 1);
  assert.equal(retained.some((row) => row.kind === "status"), false);
  const retainedFollowing = resultRows.flatten({
    kind: "following", hasFavorites: true, hasGames: true, loading: true,
    games: [retainedGame]
  }, "following");
  assert.equal(retainedFollowing.some((row) => row.kind === "status"), false);
  assert.equal(retainedFollowing.filter((row) => row.kind === "game").length, 1);

  const panel = readSource("Panel.qml");
  const carousel = readSource("components/DateCarousel.qml");
  const hub = readSource("components/SettingsHub.qml");
  const picker = readSource("components/TeamPicker.qml");
  const loadingState = readSource("components/LoadingState.qml");
  // The helper remains configurable for existing 640px callers. Production
  // now admits a 740px content request, still fitted by the native screen host.
  const productionTokens = {...tokens, maximum: 740};
  assert.equal(panelLayout.contentRequest(Array.from({length: 12}, () => ({kind: "game"})),
    "sports", false, productionTokens), 740);
  assert.equal(panelLayout.contentRequest([{kind: "empty"}], "teams", true, productionTokens), 640);
  assert.match(panel, /maximum: Style\.space\(740\)/);
  assert.match(panel, /contentHeight: \{\s*var cap = Style\.space\(740\)[\s\S]*?return panel\.fittedContentHeight\(root\.panelContentHeightRequest, cap\)/);
  assert.equal(panel.includes("property int panelContentHeightRequest"), true);
  assert.equal(panel.includes("property bool panelHeightRecalculationPending"), true);
  assert.equal(panel.includes("PanelLayout.contentRequest"), true);
  assert.equal(panel.includes("function queuePanelHeightRecalculation()"), true);
  assert.equal(panel.includes("root.queuePanelHeightRecalculation()"), true);
  assert.equal(panel.includes('row.kind === "loading"'), true);
  assert.equal(panel.includes("onResultRowsChanged: {"), true);
  assert.equal(panel.includes("id: panelHeightSettleTimer"), true);
  assert.equal(panel.includes("root.activeView && root.activeView.loading === true"), true);
  assert.equal(panel.includes("root.deferPanelCallback(root.recalculatePanelHeight)"), true);
  assert.equal(panel.includes("fittedContentHeight(Style.space(560)"), false);
  assert.equal(panel.includes("interactive: settingsHub.destination !== \"teams\""), true);
  assert.equal(carousel.includes("root.compact ? 1 : root.radius"), true);
  assert.equal(hub.includes("shortLabel: \"Alerts\""), true);
  assert.equal(hub.includes("contentBoundsRequested"), true);
  assert.equal(picker.includes("function cursorBounds()"), true);
  assert.equal(loadingState.includes("model: 2"), true);
  assert.equal(loadingState.includes("Behavior on opacity"), false);
  assert.equal(panel.includes("id: refreshToast"), true);
  assert.equal(panel.includes('text: "Updating scores…"'), true);
  assert.equal(panel.includes("root.resultRows.some(function(row) { return row.kind === \"game\" })"), true);
});

test("U3.5 release assets and visitor README describe the current candidate", () => {
  function pngSize(relativePath) {
    const bytes = fs.readFileSync(path.join(root, relativePath));
    assert.equal(bytes.toString("ascii", 1, 4), "PNG");
    return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  }

  assert.deepEqual(pngSize("preview.png"), [1340, 820]);
  const readme = readSource("README.md");
  const manifest = JSON.parse(readSource("manifest.json"));
  const changelog = readSource("CHANGELOG.md");
  for (const name of ["following", "standings", "details", "favorites", "leagues", "notifications"]) {
    const image = "screenshots/sportray-" + name + ".png";
    assert.deepEqual(pngSize(image), [840, 1480]);
    assert.ok(readme.includes(image), "feature capture must be linked: " + image);
  }
  const tickerSize = pngSize("screenshots/sportray-ticker.png");
  assert.equal(tickerSize[1], 64);
  assert.ok(tickerSize[0] >= 1200 && tickerSize[0] <= 2560);
  assert.ok(readme.includes("Screenshots show illustrative games"));
  assert.equal(readme.includes("**Favorite-first**"), true);
  assert.equal(readme.includes("**Eight leagues**"), true);
  assert.equal(readme.includes("**No account or API key**"), true);
  assert.equal(readme.includes("**View day**"), true);
  assert.equal(readme.includes("Marketplace listing"), false);
  assert.equal(readme.includes("Proposed category"), false);
  assert.equal(readme.includes("## Install"), true);
  assert.equal(readme.includes("## License"), true);
  assert.equal(readme.includes("View <date>"), false);
  assert.equal(changelog.match(/^## (\S+)$/m)?.[1], manifest.version,
    "the newest changelog entry should match the manifest version");
  assert.match(manifest.description, /favorite teams.*daily schedules.*alerts/);
  assert.match(changelog, /## 1\.0\.0-rc\.7/);
});

test("bar priority handles one live favorite, multiple live favorites, and starting soon", () => {
  const fixture = readPresentationFixture();
  const normalized = normalizeFixtureGames(fixture);
  const now = fixture.now;

  const oneLive = presentation.selectBarState(normalized, ["nhl:6"], now);
  assert.equal(oneLive.kind, "live-favorite");
  assert.equal(oneLive.game.providerGameId, "101");

  const multipleLive = presentation.selectBarState(normalized, ["nhl:6", "nhl:24"], now);
  assert.deepEqual(multipleLive, {kind: "live-favorite-count", game: null, count: 2});

  const startingSoon = presentation.selectBarState(normalized, ["nhl:13"], now);
  assert.equal(startingSoon.kind, "favorite-starting-soon");
  assert.equal(startingSoon.game.providerGameId, "103");
});

test("bar priority selects the next scheduled favorite before neutral games", () => {
  const fixture = readPresentationFixture();
  const normalized = normalizeFixtureGames(fixture);
  const state = presentation.selectBarState(normalized, ["nhl:22"], fixture.now);
  assert.equal(state.kind, "favorite-upcoming");
  assert.equal(state.game.providerGameId, "109");

  const earlierNeutral = Object.assign({}, normalized.find((game) => game.providerGameId === "106"), {
    startTime: "2026-10-08T10:10:00Z"
  });
  const withEarlierNeutral = normalized.concat([earlierNeutral]);
  const prioritized = presentation.selectBarState(withEarlierNeutral, ["nhl:22"], fixture.now);
  assert.equal(prioritized.game.providerGameId, "109");
});

test("adaptive polling prioritizes live favorites and open-panel live games", () => {
  const fixture = readPresentationFixture();
  const normalized = normalizeFixtureGames(fixture);
  const now = Date.parse(fixture.now);
  const liveFavorite = pollPolicy.selectCadence(normalized, ["nhl:6"], false, now, 0);
  assert.deepEqual(liveFavorite, {kind: "live-favorite", intervalMs: 30000});

  const visibleLiveFavorite = pollPolicy.selectCadence(normalized, ["nhl:6"], true, now, 0);
  assert.deepEqual(visibleLiveFavorite, {kind: "panel-live", intervalMs: 20000});

  const panelLive = pollPolicy.selectCadence(normalized, [], true, now, 0);
  assert.deepEqual(panelLive, {kind: "panel-live", intervalMs: 20000});
});

test("adaptive polling selects starting-soon, pregame, and final cadences", () => {
  const fixture = readPresentationFixture();
  const normalized = normalizeFixtureGames(fixture);
  const now = Date.parse(fixture.now);
  const soonGame = normalized.filter((game) => game.providerGameId === "103");
  const nearGame = [Object.assign({}, soonGame[0], {
    startTime: new Date(now + 5 * 60 * 1000).toISOString()
  })];
  const startingSoon = pollPolicy.selectCadence(nearGame, ["nhl:13"], false, now, 0);
  assert.deepEqual(startingSoon, {kind: "favorite-starting-soon", intervalMs: 120000});

  const pregame = pollPolicy.selectCadence(nearGame, [], false, now, 0);
  assert.deepEqual(pregame, {kind: "pregame", intervalMs: 600000});

  const finals = normalized.filter((game) => game.status === "final");
  const finalCadence = pollPolicy.selectCadence(finals, [], false, now, 1234);
  assert.equal(finalCadence.kind, "final");
  assert.equal(finalCadence.intervalMs,
    pollPolicy.FINAL_BASE_INTERVAL_MS + pollPolicy.finalJitterMs(1234));
  assert.ok(finalCadence.intervalMs >= pollPolicy.FINAL_MIN_INTERVAL_MS);
  assert.ok(finalCadence.intervalMs <= pollPolicy.FINAL_MAX_INTERVAL_MS);
});

test("far scheduled slates stay cached until the pregame boundary", () => {
  const now = Date.parse("2026-08-19T10:00:00.000Z");
  const twelveHoursAway = [{
    id: "nhl:future", status: "scheduled", startTime: "2026-08-19T22:00:00.000Z"
  }];
  assert.deepEqual(pollPolicy.selectCadence(
    twelveHoursAway, [], false, now, 0, "2026-08-19", "2026-08-19"), {
    kind: "scheduled-cached",
    intervalMs: (11 * 60 + 50) * 60 * 1000
  });

  const thirtyHoursAway = [{
    id: "nhl:later", status: "scheduled", startTime: "2026-08-20T16:00:00.000Z"
  }];
  assert.deepEqual(pollPolicy.selectCadence(
    thirtyHoursAway, [], false, now, 0, "2026-08-20", "2026-08-19"), {
    kind: "scheduled-cached",
    intervalMs: pollPolicy.SCHEDULE_RECHECK_MAX_INTERVAL_MS
  });
});

test("empty, completed, and historical slates use long cache windows", () => {
  const now = Date.parse("2026-08-19T10:00:00.000Z");
  assert.deepEqual(pollPolicy.selectCadence(
    [], [], false, now, 0, "2026-08-19", "2026-08-19"), {
    kind: "empty", intervalMs: 6 * 60 * 60 * 1000
  });
  assert.deepEqual(pollPolicy.selectCadence(
    [{id: "done", status: "final"}], [], false, now, 0, "2026-08-19", "2026-08-19"), {
    kind: "final", intervalMs: 6 * 60 * 60 * 1000
  });
  assert.deepEqual(pollPolicy.selectCadence(
    [{id: "old", status: "final"}], [], true, now, 0, "2026-08-18", "2026-08-19"), {
    kind: "historical", intervalMs: 24 * 60 * 60 * 1000
  });
});

test("background live polling is isolated and slower than visible live polling", () => {
  const game = [{id: "nhl:live", status: "live"}];
  assert.deepEqual(pollPolicy.selectCadence(game, [], false, 0, 0), {
    kind: "background-live", intervalMs: 2 * 60 * 1000
  });
});

test("only the immediately previous day keeps live polling through midnight", () => {
  const now = Date.parse("2026-11-02T05:01:00Z");
  const game = {id: "nhl:night-game", status: "intermission", awayTeam: {id: "nhl:54"}};
  assert.equal(pollPolicy.selectCadence([game], ["nhl:54"], false, now, 0,
    "2026-11-01", "2026-11-02").kind, "live-favorite");
  assert.equal(pollPolicy.selectCadence([game], [], true, now, 0,
    "2026-11-01", "2026-11-02").kind, "panel-live");
  assert.equal(pollPolicy.selectCadence([game], [], false, now, 0,
    "2026-10-31", "2026-11-02").kind, "historical");
  assert.equal(pollPolicy.selectCadence([{...game, status: "final"}], [], true, now, 0,
    "2026-11-01", "2026-11-02").kind, "historical");
});

test("final cadence jitter remains deterministic and bounded", () => {
  assert.equal(pollPolicy.finalJitterMs(0), 0);
  assert.equal(pollPolicy.finalJitterMs(30001), 0);
  assert.ok(pollPolicy.finalJitterMs(0xffffffff) <= pollPolicy.FINAL_JITTER_MS);
  assert.ok(pollPolicy.FINAL_BASE_INTERVAL_MS + pollPolicy.FINAL_JITTER_MS
    <= pollPolicy.FINAL_MAX_INTERVAL_MS);
});

test("scheduler immediate refresh triggers are explicit", () => {
  ["initialization", "manual", "enabled-leagues-changed", "date-changed"]
    .forEach((reason) => assert.equal(pollPolicy.isImmediateRefreshTrigger(reason), true));
  ["timer", "panel-open", "panel-close", "favorites-changed", "games-changed", "", null]
    .forEach((reason) =>
    assert.equal(pollPolicy.isImmediateRefreshTrigger(reason), false));
});

test("provider failures back off exponentially with a bounded randomized spread", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 20].map(pollPolicy.retryDelayMs),
    [60000, 120000, 240000, 480000, 960000, 1800000, 1800000]);
  assert.equal(pollPolicy.spreadIntervalMs(60000, 0), 60000);
  assert.equal(pollPolicy.spreadIntervalMs(60000, 1), 66000);
  assert.equal(pollPolicy.spreadIntervalMs(60000, -1), 60000);
  assert.equal(pollPolicy.spreadIntervalMs(60000, 2), 66000);
  assert.equal(pollPolicy.spreadIntervalMs(12 * 60 * 60 * 1000, 1),
    12 * 60 * 60 * 1000 + pollPolicy.MAX_JITTER_MS);
});

test("scheduler deadlines retain the earliest retry across healthy cadence updates", () => {
  const now = 100000;
  const retryDueAt = now + pollPolicy.retryDelayMs(1);
  const healthyCadenceDueAt = now + 6 * 60 * 60 * 1000;
  assert.equal(pollPolicy.earliestDeadline(retryDueAt, healthyCadenceDueAt), retryDueAt);
  assert.equal(pollPolicy.delayUntil(retryDueAt, now), pollPolicy.retryDelayMs(1));
  assert.equal(pollPolicy.earliestDeadline(healthyCadenceDueAt, retryDueAt), retryDueAt);
  assert.equal(pollPolicy.earliestDeadline(0, healthyCadenceDueAt), healthyCadenceDueAt);
  assert.equal(pollPolicy.delayUntil(now - 1, now), 1);
  assert.equal(pollPolicy.isRequestDue({consecutiveFailures: 1,
    retryNotBeforeMs: retryDueAt}, "manual", now), true);
});

test("request admission reuses fresh league/date snapshots and honors manual refresh", () => {
  const now = Date.parse("2026-08-19T10:00:00.000Z");
  const nextEligible = now + (11 * 60 + 50) * 60 * 1000;
  const cached = {
    hasData: true,
    lastSuccessMs: now,
    nextEligibleAtMs: nextEligible,
    consecutiveFailures: 0,
    games: [{id: "nhl:future", status: "scheduled", startTime: "2026-08-19T22:00:00.000Z"}],
    favoriteTeamIds: [],
    panelOpen: true,
    selectedDateKey: "2026-08-19",
    todayDateKey: "2026-08-19",
    jitterUnit: 0
  };
  assert.equal(pollPolicy.isRequestDue(cached, "panel-open", now + 60 * 60 * 1000), false);
  assert.equal(pollPolicy.isRequestDue(cached, "timer", nextEligible - 1), false);
  assert.equal(pollPolicy.isRequestDue(cached, "timer", nextEligible), true);
  assert.equal(pollPolicy.isRequestDue(cached, "manual", now + 1000), true);
});

test("request admission shortens live visibility cadence and gates failed retries", () => {
  const now = Date.parse("2026-08-19T10:00:00.000Z");
  const live = {
    hasData: true,
    lastSuccessMs: now,
    nextEligibleAtMs: now + pollPolicy.BACKGROUND_LIVE_INTERVAL_MS,
    games: [{id: "nhl:live", status: "live"}],
    panelOpen: true,
    selectedDateKey: "2026-08-19",
    todayDateKey: "2026-08-19",
    jitterUnit: 0
  };
  assert.equal(pollPolicy.isRequestDue(live, "timer", now + 19999), false);
  assert.equal(pollPolicy.requestDelayMs(live, "timer", now + 19999), 1);
  assert.equal(pollPolicy.isRequestDue(live, "timer", now + 20000), true);

  const failed = {
    hasData: false,
    consecutiveFailures: 3,
    retryNotBeforeMs: now + 240000
  };
  assert.equal(pollPolicy.isRequestDue(failed, "timer", now + 239999), false);
  assert.equal(pollPolicy.requestDelayMs(failed, "timer", now + 239999), 1);
  assert.equal(pollPolicy.isRequestDue(failed, "timer", now + 240000), true);
});

test("freshness thresholds are bounded and follow the active cadence", () => {
  assert.equal(freshness.staleThresholdMs(20 * 1000), 5 * 60 * 1000);
  assert.equal(freshness.staleThresholdMs(2 * 60 * 1000), 5 * 60 * 1000);
  assert.equal(freshness.staleThresholdMs(10 * 60 * 1000), 20 * 60 * 1000);
  assert.equal(freshness.staleThresholdMs(12 * 60 * 1000 + 30 * 1000), 24 * 60 * 1000 + 60 * 1000);
  assert.equal(freshness.staleThresholdMs(60 * 60 * 1000), freshness.MAX_STALE_THRESHOLD_MS);
  const successAt = "2026-08-17T12:00:00.000Z";
  assert.equal(freshness.isPastStaleThreshold(successAt, "2026-08-17T12:20:00.000Z", 10 * 60 * 1000), false);
  assert.equal(freshness.isPastStaleThreshold(successAt, "2026-08-17T12:20:00.001Z", 10 * 60 * 1000), true);
});

test("freshness state tracks attempts, preserves last success, and recovers", () => {
  const first = freshness.applySuccess(
    freshness.beginAttempt({games: [], hasData: false}, "2026-08-17T12:00:00.000Z"),
    [{id: "nhl-1"}],
    "2026-08-17T12:00:01.000Z");
  assert.equal(first.lastAttemptAt, "2026-08-17T12:00:00.000Z");
  assert.equal(first.lastSuccessAt, "2026-08-17T12:00:01.000Z");
  assert.equal(first.stale, false);

  const timedOut = freshness.applyFailure(
    freshness.beginAttempt(first, "2026-08-17T12:10:00.000Z"), "timeout");
  assert.deepEqual(timedOut.games, first.games);
  assert.equal(timedOut.lastAttemptAt, "2026-08-17T12:10:00.000Z");
  assert.equal(timedOut.lastSuccessAt, first.lastSuccessAt);
  assert.equal(timedOut.errorSummary, "Scores are temporarily unavailable");
  assert.equal(timedOut.stale, true);

  const recovered = freshness.applySuccess(timedOut, [{id: "nhl-2"}], "2026-08-17T12:10:02.000Z");
  assert.deepEqual(recovered.games, [{id: "nhl-2"}]);
  assert.equal(recovered.lastSuccessAt, "2026-08-17T12:10:02.000Z");
  assert.equal(recovered.errorCode, "");
  assert.equal(recovered.stale, false);
});

test("timeout, no-connection, and malformed recovery returns to healthy state", () => {
  const good = freshness.applySuccess(
    freshness.beginAttempt({games: [], hasData: false}, "2026-08-17T12:00:00.000Z"),
    [{id: "nhl-healthy"}], "2026-08-17T12:00:01.000Z");

  ["timeout", "unavailable", "invalid-data"].forEach((code, index) => {
    const failed = freshness.applyFailure(
      freshness.beginAttempt(good, `2026-08-17T12:0${index + 1}:00.000Z`), code);
    assert.deepEqual(failed.games, good.games);
    assert.equal(failed.lastSuccessAt, good.lastSuccessAt);
    assert.equal(failed.stale, true);

    const recovered = freshness.applySuccess(
      failed, [{id: `nhl-recovered-${code}`}], `2026-08-17T13:0${index}:00.000Z`);
    assert.deepEqual(recovered.games, [{id: `nhl-recovered-${code}`}]);
    assert.equal(recovered.errorCode, "");
    assert.equal(recovered.stale, false);
  });
});

test("lifecycle owner topology remains singular and destruction-safe", () => {
  const scheduler = readSource("services/PollScheduler.qml");
  const leagueFetch = readSource("services/LeagueFetch.qml");
  const responsePolicySource = readSource("model/ResponsePolicy.js");
  assert.equal((scheduler.match(/\bTimer\s*\{/g) || []).length, 1);
  assert.equal((scheduler.match(/\bProcess\s*\{/g) || []).length, 0);
  assert.equal((leagueFetch.match(/\bProcess\s*\{/g) || []).length, 2);
  assert.match(leagueFetch, /id: lookaheadProcess/);
  assert.match(scheduler, /Component\.onDestruction:\s*pollTimer\.stop\(\)/);
  assert.match(leagueFetch, /property int requestGeneration/);
  assert.match(leagueFetch, /Component\.onDestruction/);
  assert.match(leagueFetch, /if \(requestProcess\.running\) requestProcess\.running = false/);
  assert.match(leagueFetch, /property var dateCache: \(\{\}\)/);
  assert.match(leagueFetch, /readonly property int dateCacheLimit: 5/);
  assert.match(leagueFetch, /import "\.\.\/model\/DateCachePolicy\.js" as DateCachePolicy/);
  assert.match(leagueFetch, /DateCachePolicy\.canRestoreLastKnown/);
  assert.match(leagueFetch, /root\.snapshotDateKey = root\.dateKey/);
  assert.match(leagueFetch, /if \(!root\.initialized\) return/);
  assert.match(leagueFetch, /property int lookaheadHopCount: 0/);
  assert.match(leagueFetch, /LookaheadPolicy\.decideNextDate/);
  assert.match(leagueFetch, /root\.finishLookahead\("unavailable", PollPolicy\.EMPTY_INTERVAL_MS\)/);
  assert.match(leagueFetch, /function requestDelayMs\(reason, nowMs\)/);
  assert.match(leagueFetch, /PollPolicy\.retryDelayMs\(root\.consecutiveFailures\)/);
  assert.match(leagueFetch, /"cache-hit"/);
  assert.match(leagueFetch, /signal retryRequested\(int delayMs\)/);
  assert.match(scheduler, /function scheduleRetry\(delayMs\)/);
  assert.match(scheduler, /PollPolicy\.earliestDeadline\(root\.timerDueAtMs, requestedDueAt\)/);
  assert.match(scheduler, /PollPolicy\.delayUntil\(dueAt, now\)/);
  assert.match(responsePolicySource, /MAX_RESPONSE_BYTES = 2 \* 1024 \* 1024/);
  assert.match(responsePolicySource, /MAX_EVENTS = 256/);
  assert.match(leagueFetch, /provider-transport-helper\.py/);
  assert.equal((leagueFetch.match(/\/usr\/bin\/python3/g) || []).length, 2);
  assert.equal((leagueFetch.match(/stdout: SplitParser/g) || []).length, 2);
  assert.equal((leagueFetch.match(/StdioCollector/g) || []).length, 0);
  assert.match(leagueFetch, /ResponsePolicy\.canAppend/);
  assert.match(leagueFetch, /requestProcess\.signal\(9\)/);
  assert.match(leagueFetch, /lookaheadProcess\.signal\(9\)/);
});

test("multi-monitor panels share one polling, notification, and settings owner", () => {
  let contexts = monitorOwnership.emptyContexts();
  contexts = monitorOwnership.updateContext(contexts, "panel-1", true, "nhl");
  contexts = monitorOwnership.updateContext(contexts, "panel-2", true, "nba");
  assert.equal(monitorOwnership.anyPanelOpen(contexts), true);
  assert.equal(monitorOwnership.lookaheadLeagueId(contexts), "nba");

  contexts = monitorOwnership.updateContext(contexts, "panel-2", false, "");
  assert.equal(monitorOwnership.anyPanelOpen(contexts), true);
  assert.equal(monitorOwnership.lookaheadLeagueId(contexts), "nhl");
  contexts = monitorOwnership.removeContext(contexts, "panel-1");
  assert.equal(monitorOwnership.anyPanelOpen(contexts), false);
  assert.equal(monitorOwnership.lookaheadLeagueId(contexts), "");

  const service = readSource("services/SportrayService.qml");
  const barWidget = readSource("BarWidget.qml");
  const panel = readSource("Panel.qml");
  assert.equal((service.match(/\bFetchService\s*\{/g) || []).length, 1);
  assert.equal((service.match(/\bNotificationService\s*\{/g) || []).length, 1);
  assert.equal((service.match(/\bSettingsStore\s*\{/g) || []).length, 1);
  assert.equal((panel.match(/\bFetchService\s*\{/g) || []).length, 0);
  assert.equal((panel.match(/\bNotificationService\s*\{/g) || []).length, 0);
  assert.equal((barWidget.match(/\bSettingsStore\s*\{/g) || []).length, 0);
  assert.match(barWidget, /Services\.SportrayService/);
  assert.match(panel, /root\.service\.updatePanel/);
  assert.match(panel, /root\.service\.unregisterPanel/);
});

test("NCAA Football owns one isolated fetch state in the existing scheduler", () => {
  const fetchService = readSource("services/FetchService.qml");
  assert.match(fetchService, /id: ncaafFetch/);
  assert.match(fetchService, /leagueId: "college-football"/);
  assert.match(fetchService, /ncaafFetch\.refresh\(refreshReason\)/);
  assert.match(fetchService, /ncaafFetch\.snapshot\(\)/);
  assert.match(fetchService, /target: ncaafFetch/);
  assert.equal((fetchService.match(/\bLeagueFetch\s*\{/g) || []).length, 8);
});

test("Premier League owns one isolated fetch state in the existing scheduler", () => {
  const fetchService = readSource("services/FetchService.qml");
  assert.match(fetchService, /id: eplFetch/);
  assert.match(fetchService, /leagueId: "eng\.1"/);
  assert.match(fetchService, /eplFetch\.refresh\(refreshReason\)/);
  assert.match(fetchService, /eplFetch\.snapshot\(\)/);
  assert.match(fetchService, /target: eplFetch/);
  assert.equal((fetchService.match(/\bLeagueFetch\s*\{/g) || []).length, 8);
});

test("MLS owns one isolated fetch state in the existing scheduler", () => {
  const fetchService = readSource("services/FetchService.qml");
  assert.match(fetchService, /id: mlsFetch/);
  assert.match(fetchService, /leagueId: "usa\.1"/);
  assert.match(fetchService, /mlsFetch\.refresh\(refreshReason\)/);
  assert.match(fetchService, /mlsFetch\.snapshot\(\)/);
  assert.match(fetchService, /target: mlsFetch/);
  assert.equal((fetchService.match(/\bLeagueFetch\s*\{/g) || []).length, 8);
});

test("NCAA Men's Basketball owns one isolated fetch state in the existing scheduler", () => {
  const fetchService = readSource("services/FetchService.qml");
  assert.match(fetchService, /id: ncaabFetch/);
  assert.match(fetchService, /leagueId: "mens-college-basketball"/);
  assert.match(fetchService, /ncaabFetch\.refresh\(refreshReason\)/);
  assert.match(fetchService, /ncaabFetch\.snapshot\(\)/);
  assert.match(fetchService, /target: ncaabFetch/);
  assert.equal((fetchService.match(/\bLeagueFetch\s*\{/g) || []).length, 8);
});

test("malformed and partial responses retain safe data until recovery", () => {
  const good = freshness.applySuccess(
    freshness.beginAttempt({games: [], hasData: false}, "2026-08-17T12:00:00.000Z"),
    [{id: "nba-1"}, {id: "nba-2"}],
    "2026-08-17T12:00:01.000Z");
  const malformed = freshness.applyFailure(
    freshness.beginAttempt(good, "2026-08-17T12:05:00.000Z"), "invalid-data");
  assert.deepEqual(malformed.games, good.games);
  assert.equal(malformed.lastSuccessAt, good.lastSuccessAt);
  assert.equal(malformed.errorSummary, "Scores could not be read");

  const partial = freshness.applyPartial(
    freshness.beginAttempt(malformed, "2026-08-17T12:06:00.000Z"), [{id: "nba-new"}], 1);
  assert.deepEqual(partial.games, good.games);
  assert.deepEqual(partial.lastKnownGames, good.lastKnownGames);
  assert.equal(partial.lastSuccessAt, good.lastSuccessAt);
  assert.equal(partial.errorCode, "partial-data");
  assert.equal(partial.stale, true);
});

test("failed league state retains its data while healthy sibling remains renderable", () => {
  const failedNhl = freshness.applyFailure({
    leagueId: "nhl",
    games: [{id: "nhl-1", league: "nhl", isValid: true}],
    hasData: true,
    lastSuccessAt: "2026-08-17T12:00:00.000Z"
  }, "unavailable");
  const result = scoreboard.compose([
    Object.assign({leagueId: "nhl", displayName: "NHL"}, failedNhl),
    {leagueId: "mlb", displayName: "MLB", games: [{id: "mlb-1", league: "mlb", isValid: true}], hasData: true}
  ], ["nhl", "mlb"], []);
  assert.deepEqual(result.sections.map((section) => section.leagueId), ["nhl", "mlb"]);
  assert.equal(result.sections.find((section) => section.leagueId === "nhl").stale, true);
  assert.equal(result.sections.find((section) => section.leagueId === "mlb").stale, false);
  assert.equal(result.games.some((game) => game.league === "mlb"), true);
});

test("NCAA Football failure and recovery stay isolated from NHL", () => {
  const nhlGame = nhl.parseScoreResponse(readRawFixture("scheduled")).games[0];
  const ncaafGame = espn.parseScoreboardResponse(
    readEspnFixture("ncaaf-live"), "college-football").games[0];
  const failed = scoreboard.compose([
    {leagueId: "nhl", displayName: "NHL", games: [nhlGame], hasData: true},
    {leagueId: "college-football", displayName: "NCAA Football", games: [ncaafGame],
      hasData: true, stale: true, errorCode: "unavailable"}
  ], ["nhl", "college-football"], ["college-football:153"]);
  assert.deepEqual(failed.sections.map((section) => section.leagueId), ["nhl", "college-football"]);
  assert.equal(failed.sections.find((section) => section.leagueId === "college-football").stale, true);
  assert.equal(failed.games.some((game) => game.league === "nhl"), true);

  const recovered = scoreboard.compose([
    {leagueId: "nhl", displayName: "NHL", games: [nhlGame], hasData: true},
    {leagueId: "college-football", displayName: "NCAA Football", games: [ncaafGame],
      hasData: true, stale: false, errorCode: ""}
  ], ["nhl", "college-football"], ["college-football:153"]);
  assert.equal(recovered.sections.find((section) => section.leagueId === "college-football").stale, false);
  assert.equal(recovered.statuses.length, 0);
});

test("Premier League failure and recovery stay isolated from NHL", () => {
  const nhlGame = nhl.parseScoreResponse(readRawFixture("scheduled")).games[0];
  const eplGame = espn.parseScoreboardResponse(
    readEspnFixture("epl-live"), "eng.1").games[0];
  const failed = scoreboard.compose([
    {leagueId: "nhl", displayName: "NHL", games: [nhlGame], hasData: true},
    {leagueId: "eng.1", displayName: "Premier League", games: [eplGame],
      hasData: true, stale: true, errorCode: "unavailable"}
  ], ["nhl", "eng.1"], ["eng.1:359"]);
  assert.deepEqual(failed.sections.map((section) => section.leagueId), ["nhl", "eng.1"]);
  assert.equal(failed.sections.find((section) => section.leagueId === "eng.1").stale, true);
  assert.equal(failed.games.some((game) => game.league === "nhl"), true);

  const recovered = scoreboard.compose([
    {leagueId: "nhl", displayName: "NHL", games: [nhlGame], hasData: true},
    {leagueId: "eng.1", displayName: "Premier League", games: [eplGame],
      hasData: true, stale: false, errorCode: ""}
  ], ["nhl", "eng.1"], ["eng.1:359"]);
  assert.equal(recovered.sections.find((section) => section.leagueId === "eng.1").stale, false);
  assert.equal(recovered.statuses.length, 0);
});

test("MLS failure and recovery stay isolated from NHL", () => {
  const nhlGame = nhl.parseScoreResponse(readRawFixture("scheduled")).games[0];
  const mlsGame = espn.parseScoreboardResponse(
    readEspnFixture("mls-live"), "usa.1").games[0];
  const failed = scoreboard.compose([
    {leagueId: "nhl", displayName: "NHL", games: [nhlGame], hasData: true},
    {leagueId: "usa.1", displayName: "MLS", games: [mlsGame],
      hasData: true, stale: true, errorCode: "unavailable"}
  ], ["nhl", "usa.1"], ["usa.1:20232"]);
  assert.deepEqual(failed.sections.map((section) => section.leagueId), ["nhl", "usa.1"]);
  assert.equal(failed.sections.find((section) => section.leagueId === "usa.1").stale, true);
  assert.equal(failed.games.some((game) => game.league === "nhl"), true);

  const recovered = scoreboard.compose([
    {leagueId: "nhl", displayName: "NHL", games: [nhlGame], hasData: true},
    {leagueId: "usa.1", displayName: "MLS", games: [mlsGame],
      hasData: true, stale: false, errorCode: ""}
  ], ["nhl", "usa.1"], ["usa.1:20232"]);
  assert.equal(recovered.sections.find((section) => section.leagueId === "usa.1").stale, false);
  assert.equal(recovered.statuses.length, 0);
});

test("NCAA Men's Basketball failure and recovery stay isolated from NHL", () => {
  const nhlGame = nhl.parseScoreResponse(readRawFixture("scheduled")).games[0];
  const ncaabGame = espn.parseScoreboardResponse(
    readEspnFixture("ncaab-live"), "mens-college-basketball").games[0];
  const failed = scoreboard.compose([
    {leagueId: "nhl", displayName: "NHL", games: [nhlGame], hasData: true},
    {leagueId: "mens-college-basketball", displayName: "NCAA Men's Basketball",
      games: [ncaabGame], hasData: true, stale: true, errorCode: "unavailable"}
  ], ["nhl", "mens-college-basketball"], ["mens-college-basketball:44"]);
  assert.deepEqual(failed.sections.map((section) => section.leagueId),
    ["nhl", "mens-college-basketball"]);
  assert.equal(failed.sections.find((section) => section.leagueId === "mens-college-basketball").stale,
    true);
  assert.equal(failed.games.some((game) => game.league === "nhl"), true);

  const recovered = scoreboard.compose([
    {leagueId: "nhl", displayName: "NHL", games: [nhlGame], hasData: true},
    {leagueId: "mens-college-basketball", displayName: "NCAA Men's Basketball",
      games: [ncaabGame], hasData: true, stale: false, errorCode: ""}
  ], ["nhl", "mens-college-basketball"], ["mens-college-basketball:44"]);
  assert.equal(recovered.sections.find((section) => section.leagueId === "mens-college-basketball").stale,
    false);
  assert.equal(recovered.statuses.length, 0);
});

test("empty and malformed favorites preserve the neutral FLA vs CAR bar fallback", () => {
  const fixture = readPresentationFixture();
  const game = normalizeFixtureGames(fixture).find((value) => value.providerGameId === "109");
  const state = presentation.selectBarState([game], [], fixture.now);
  assert.equal(state.kind, "neutral");
  assert.equal(formatters.formatBarText(state, {timeZone: "America/New_York"}), "FLA vs CAR · 5:00 PM");

  const malformed = presentation.selectBarState([game], [null, "", "NHL", "nhl:bad id", "nhl:999"], fixture.now);
  assert.equal(malformed.kind, "neutral");
  assert.deepEqual(presentation.normalizeFavoriteIds(["NHL:6", "not-canonical", "nhl:6", 6, "nhl:"]), ["nhl:6"]);
});

test("compact bar text and tooltip summaries stay bounded", () => {
  const countText = formatters.formatBarText({kind: "live-favorite-count", count: 32}, {leagueLabel: "NHL"});
  assert.equal(countText, "NHL · 32 live favorites");
  assert.ok(formatters.formatBarTooltip({kind: "live-favorite-count", count: 32}, {maxLength: 24}).length <= 24);

  const longGame = {
    status: "live",
    awayTeam: {abbreviation: "A".repeat(100)},
    homeTeam: {abbreviation: "B".repeat(100)},
    awayScore: 1,
    homeScore: 0
  };
  const tooltip = formatters.formatBarTooltip({kind: "live-favorite", game: longGame}, {maxLength: 32});
  assert.ok(tooltip.length <= 32);
  assert.equal(tooltip.endsWith("…"), true);
});

test("degraded presentation bounds long labels and never exposes provider errors", () => {
  const longGame = {
    status: "live",
    awayTeam: {name: "A very long away team name that must elide"},
    homeTeam: {name: "A very long home team name that must elide"},
    awayScore: 123456,
    homeScore: 987654
  };
  const bar = formatters.formatBarText({kind: "live-favorite", game: longGame}, {maxLength: 32});
  assert.ok(bar.length <= 32);
  assert.ok(formatters.formatPanelGame(longGame).awayLabel.length <= 18);
  assert.equal(formatters.formatScore(longGame), "1234…–9876…");

  const healthy = normalizeFixtureGames(readFixture("live"))[0];
  const mlbHealthy = espn.parseScoreboardResponse(readEspnFixture("mlb-live"), "mlb").games[0];
  const nbaHealthy = espn.parseScoreboardResponse(readEspnFixture("nba-live"), "nba").games[0];
  const dense = scoreboard.compose([
    {leagueId: "nhl", displayName: "NHL", games: [healthy, healthy, healthy], hasData: true},
    {leagueId: "nfl", displayName: "NFL", games: [], hasData: false, errorCode: "invalid-data",
      errorSummary: "raw provider payload: secret endpoint details"},
    {leagueId: "mlb", displayName: "MLB", games: [mlbHealthy], hasData: true, stale: true,
      errorCode: "unavailable", errorSummary: "raw provider payload: secret endpoint details"},
    {leagueId: "nba", displayName: "NBA", games: [nbaHealthy], hasData: true, stale: true,
      errorCode: "partial-data", errorSummary: "raw provider payload: stack trace"}
  ], ["nhl", "nfl", "mlb", "nba"], []);
  assert.equal(dense.sections.length, 3);
  assert.equal(dense.statuses[0].errorSummary, "Scores could not be read");
  assert.equal(dense.sections.find((section) => section.leagueId === "nba").errorSummary,
    "Some scores could not be updated");
  assert.equal(JSON.stringify(dense).includes("raw provider payload"), false);
});

test("ambient bar policy selects bounded modes from the installed bar orientation", () => {
  const fixture = readBarPresentationFixture();
  fixture.modeCases.forEach((modeCase) => {
    const input = {vertical: modeCase.vertical, mode: modeCase.mode};
    assert.equal(barPresentation.build(input).mode, modeCase.expectedMode, modeCase.name);
  });

  const barWidget = readSource("BarWidget.qml");
  assert.equal(barWidget.includes('import "model/BarPresentation.js" as BarPresentation'), true);
  assert.equal(barWidget.includes("BarPresentation.modeForBar(root.bar)"), true);
  assert.equal(barWidget.includes("BarIconButton {"), true);
  assert.equal(barWidget.includes("text: Iconography.displayText(root.barIconName, fullButton.fontFamily)"), true);
  assert.equal(barWidget.includes("visible: !root.fullMode"), true);
  assert.equal(barWidget.includes("visible: root.fullMode"), true);
});

test("ambient bar policy bounds long labels and keeps compact text in the tooltip", () => {
  const fixture = readBarPresentationFixture();
  const result = barPresentation.build(fixture.longLabel);
  assert.equal(result.mode, "full");
  assert.equal(result.label.length <= barPresentation.FULL_LABEL_MAX_LENGTH, true);
  assert.equal(result.tooltipText.length <= barPresentation.TOOLTIP_MAX_LENGTH, true);
  assert.equal(result.label.endsWith("…"), true);

  const compact = barPresentation.build(Object.assign({}, fixture.longLabel, {mode: "compact"}));
  assert.equal(compact.label, "");
  assert.equal(compact.tooltipText.length <= barPresentation.TOOLTIP_MAX_LENGTH, true);
});

test("ambient bar policy preserves neutral empty/offline fallbacks", () => {
  const fixture = readBarPresentationFixture();
  fixture.fallbackCases.forEach((fallbackCase) => {
    const result = barPresentation.build(fallbackCase);
    assert.equal(result.fullText, fallbackCase.expectedText, fallbackCase.name);
    assert.equal(result.state.kind, "neutral", fallbackCase.name);
  });
});

test("ambient bar policy preserves live favorite priority and today input", () => {
  const fixture = readBarPresentationFixture();
  const result = barPresentation.build(fixture.priority);
  assert.equal(result.state.kind, fixture.priority.expectedKind);
  assert.equal(result.state.game.id, fixture.priority.expectedGameId);
  assert.equal(result.hasLiveFavorite, true);
});

test("ambient bar rotation replaces only the multi-live favorite presentation", () => {
  const fixture = readLiveFavoriteRotationFixture();
  const policy = readBarPresentationFixture().rotationPresentation;
  const normalized = fixture.games.map((game) => games.normalizeGame(game));
  const rotation = liveFavoriteRotation.select({
    todayDateKey: fixture.todayDateKey,
    selectedDateKey: fixture.selectedDateKey,
    nowMs: Date.parse(fixture.now),
    cadenceMs: fixture.cadenceMs,
    favoriteTeamIds: fixture.favoriteTeamIds,
    hasData: true,
    games: normalized
  });

  const rotated = barPresentation.applyLiveFavoriteRotation(policy.baseState, rotation);
  assert.equal(rotated.kind, "live-favorite");
  assert.equal(rotated.game.id, fixture.expectedBoundedIds[0]);
  assert.equal(rotated.count, policy.baseState.count);
  assert.deepEqual(
    barPresentation.applyLiveFavoriteRotation(policy.countdownState, rotation),
    policy.countdownState);
  assert.deepEqual(
    barPresentation.applyLiveFavoriteRotation(policy.singleState, rotation),
    policy.singleState);

  const panel = readSource("Panel.qml");
  const barWidget = readSource("BarWidget.qml");
  assert.equal(panel.includes('import "model/BarPresentation.js" as BarPresentation'), true);
  assert.equal(panel.includes('import "model/LiveFavoriteRotationPolicy.js" as LiveFavoriteRotationPolicy'), true);
  assert.equal(panel.includes("BarPresentation.applyLiveFavoriteRotation("), true);
  assert.equal(panel.includes("ambientRotationCadenceMs: 60 * 1000"), true);
  assert.equal(barWidget.includes("new Timer"), false);
});

test("ambient bar rotation keeps empty, offline, and non-today states safe", () => {
  const fixture = readLiveFavoriteRotationFixture();
  const policy = readBarPresentationFixture().rotationPresentation;
  const base = {
    todayDateKey: fixture.todayDateKey,
    selectedDateKey: fixture.selectedDateKey,
    nowMs: Date.parse(fixture.now),
    cadenceMs: fixture.cadenceMs,
    favoriteTeamIds: fixture.favoriteTeamIds
  };
  [fixture.empty, fixture.offline, fixture.notToday].forEach((scenario) => {
    const rotation = liveFavoriteRotation.select(Object.assign({}, base, scenario));
    assert.notEqual(rotation.kind, "rotation");
    assert.deepEqual(
      barPresentation.applyLiveFavoriteRotation(policy.baseState, rotation),
      policy.baseState,
      rotation.kind);
  });
});

test("ambient priority transitions preserve rotation cadence and countdown fallback", () => {
  const fixture = readLiveFavoriteRotationFixture();
  const transitions = fixture.transitionMatrix;
  const normalized = (values) => values.map((game) => games.normalizeGame(game));
  const selectAmbient = (values, now) => {
    const normalizedGames = normalized(values);
    const baseState = presentation.selectBarState(
      normalizedGames, fixture.favoriteTeamIds, now);
    const rotation = liveFavoriteRotation.select({
      todayDateKey: fixture.todayDateKey,
      selectedDateKey: fixture.selectedDateKey,
      nowMs: now,
      cadenceMs: fixture.cadenceMs,
      favoriteTeamIds: fixture.favoriteTeamIds,
      hasData: true,
      games: normalizedGames
    });
    return {
      baseState,
      rotation,
      state: barPresentation.applyLiveFavoriteRotation(baseState, rotation)
    };
  };

  const before = selectAmbient(fixture.games, Date.parse(transitions.cadenceBoundary.before));
  const after = selectAmbient(fixture.games, Date.parse(transitions.cadenceBoundary.after));
  assert.equal(before.baseState.kind, "live-favorite-count");
  assert.equal(after.baseState.kind, "live-favorite-count");
  assert.equal(before.state.game.id, transitions.cadenceBoundary.expectedBeforeId);
  assert.equal(after.state.game.id, transitions.cadenceBoundary.expectedAfterId);
  assert.equal(after.rotation.index, before.rotation.index + 1);

  const scheduled = selectAmbient(
    transitions.liveRemoved.games, Date.parse(fixture.now));
  assert.equal(scheduled.rotation.kind, "empty");
  assert.equal(scheduled.state.kind, transitions.liveRemoved.expectedKind);
  assert.equal(scheduled.state.game.id, transitions.liveRemoved.expectedGameId);
  const countdown = countdownProjection.project({
    todayDateKey: fixture.todayDateKey,
    selectedDateKey: fixture.selectedDateKey,
    nowMs: Date.parse(fixture.now),
    favoriteTeamIds: fixture.favoriteTeamIds,
    hasData: true,
    game: scheduled.state.game
  });
  assert.deepEqual(countdown, Object.assign({}, transitions.liveRemoved.expectedCountdown, {
    todayDateKey: fixture.todayDateKey,
    selectedDateKey: fixture.selectedDateKey,
    game: scheduled.state.game,
    startTimeMs: Date.parse("2026-10-08T17:30:00Z"),
    nowMs: Date.parse(fixture.now),
    remainingMs: 3.5 * 60 * 60 * 1000
  }));

  const neutral = selectAmbient(
    transitions.neutralAfterRemoval.games, Date.parse(fixture.now));
  assert.equal(neutral.rotation.kind, "empty");
  assert.equal(neutral.state.kind, transitions.neutralAfterRemoval.expectedKind);
  assert.equal(neutral.state.game.id, transitions.neutralAfterRemoval.expectedGameId);
});

test("ambient bar policy keeps countdowns out of the tray and exposes status indicators", () => {
  const fixture = readBarPresentationFixture().countdownPresentation;
  const withCountdown = (countdown, mode = "full") => barPresentation.build({
    mode,
    state: fixture.state,
    fullText: fixture.sourceText,
    tooltipText: fixture.sourceText,
    countdown
  });

  const future = withCountdown(fixture.future);
  assert.equal(future.countdown.kind, "future");
  assert.equal(future.fullText, fixture.sourceText);
  assert.equal(future.label, fixture.sourceText);
  assert.equal(future.tooltipText, fixture.sourceText);
  assert.equal(future.hasUpcomingFavorite, true);

  const due = withCountdown(fixture.due, "compact");
  assert.equal(due.mode, "compact");
  assert.equal(due.fullText, fixture.sourceText);
  assert.equal(due.label, "");
  assert.equal(due.tooltipText, fixture.sourceText);

  [fixture.empty, fixture.offline].forEach((countdown) => {
    const safe = withCountdown(countdown);
    assert.equal(safe.fullText, fixture.sourceText);
    assert.equal(safe.tooltipText, fixture.sourceText);
  });

  const live = barPresentation.build({
    mode: "full",
    state: readBarPresentationFixture().priority.games
      ? presentation.selectBarState(readBarPresentationFixture().priority.games,
        readBarPresentationFixture().priority.favoriteTeamIds,
        Date.parse(readBarPresentationFixture().priority.now)) : null,
    fullText: fixture.sourceText,
    countdown: fixture.future
  });
  assert.equal(live.state.kind, "live-favorite");
  assert.equal(live.fullText, fixture.sourceText);
  assert.equal(live.hasUpcomingFavorite, false);

  const indicator = readBarPresentationFixture().indicatorPresentation;
  const upcoming = barPresentation.build({
    mode: "full",
    state: indicator.upcomingState,
    fullText: fixture.sourceText,
    tooltipText: fixture.sourceText
  });
  assert.equal(upcoming.hasUpcomingFavorite, indicator.expectedUpcoming);
  assert.equal(upcoming.hasLiveFavorite, indicator.expectedLive);

  const barWidget = readSource("BarWidget.qml");
  assert.equal(barWidget.includes("barHasUpcomingFavorite"), true);
  assert.equal(barWidget.includes("root.barHasLiveFavorite ? Color.urgent : Color.accent"), true);
  assert.equal(barWidget.includes("text: root.barLabelText"), false);
});

test("ambient countdown wiring keeps caller time and existing ownership boundaries", () => {
  const barWidget = readSource("BarWidget.qml");
  const panel = readSource("Panel.qml");
  const service = readSource("services/SportrayService.qml");
  assert.equal(barWidget.includes('import "model/CountdownProjectionPolicy.js" as CountdownProjectionPolicy'), true);
  assert.equal(barWidget.includes("CountdownProjectionPolicy.project({"), true);
  assert.equal(barWidget.includes("nowMs: panelLoader.item.ambientNowMs"), true);
  assert.equal(barWidget.includes('kind === "favorite-upcoming"'), true);
  assert.equal(panel.includes("ambientNowMs"), true);
  assert.equal(panel.includes("ambientTodayDateKey"), true);
  assert.equal(service.includes("property double nowMs: Date.now()"), true);
  assert.equal(service.includes("root.nowMs = Date.now()"), true);
  assert.equal(barWidget.includes("new Timer"), false);
});

test("live favorite rotation orders normalized today games deterministically", () => {
  const fixture = readLiveFavoriteRotationFixture();
  const normalized = fixture.games.map((game) => games.normalizeGame(game));
  const input = {
    todayDateKey: fixture.todayDateKey,
    selectedDateKey: fixture.selectedDateKey,
    nowMs: Date.parse(fixture.now),
    cadenceMs: fixture.cadenceMs,
    maxItems: 3,
    favoriteTeamIds: fixture.favoriteTeamIds,
    hasData: true,
    games: normalized
  };
  const result = liveFavoriteRotation.select(input);
  assert.equal(result.kind, "rotation");
  assert.deepEqual(result.rotationGames.map((game) => game.id), fixture.expectedBoundedIds);
  assert.equal(result.game.id, "nhl:104");
  assert.equal(result.index, 0);
  assert.equal(result.nextAtMs, input.nowMs + fixture.cadenceMs);
});

test("live favorite rotation keeps today's identity and cadence index stable", () => {
  const fixture = readLiveFavoriteRotationFixture();
  const normalized = fixture.games.map((game) => games.normalizeGame(game));
  const input = {
    todayDateKey: fixture.todayDateKey,
    selectedDateKey: fixture.selectedDateKey,
    nowMs: Date.parse(fixture.now) + fixture.cadenceMs,
    cadenceMs: fixture.cadenceMs,
    maxItems: 99,
    favoriteTeamIds: fixture.favoriteTeamIds,
    hasData: true,
    games: normalized
  };
  const first = liveFavoriteRotation.select(input);
  const reordered = liveFavoriteRotation.select(Object.assign({}, input, {
    games: normalized.slice().reverse()
  }));
  assert.equal(first.todayDateKey, fixture.todayDateKey);
  assert.equal(first.selectedDateKey, fixture.todayDateKey);
  assert.deepEqual(reordered.rotationGames.map((game) => game.id), first.rotationGames.map((game) => game.id));
  assert.equal(reordered.index, first.index);
  assert.equal(reordered.game.id, first.game.id);
  assert.equal(first.rotationGames.length, liveFavoriteRotation.MAX_ROTATION_ITEMS);
  assert.equal(first.index < first.rotationGames.length, true);
});

test("live favorite rotation returns bounded empty, offline, and non-today states", () => {
  const fixture = readLiveFavoriteRotationFixture();
  const base = {
    todayDateKey: fixture.todayDateKey,
    selectedDateKey: fixture.selectedDateKey,
    nowMs: Date.parse(fixture.now),
    cadenceMs: fixture.cadenceMs,
    favoriteTeamIds: fixture.favoriteTeamIds
  };
  const empty = liveFavoriteRotation.select(Object.assign({}, base, fixture.empty));
  assert.deepEqual(empty, {
    kind: "empty",
    reason: "no-live-favorite",
    todayDateKey: fixture.todayDateKey,
    selectedDateKey: fixture.selectedDateKey,
    rotationGames: [],
    index: 0,
    game: null,
    count: 0,
    cadenceMs: null,
    nextAtMs: null
  });
  const offline = liveFavoriteRotation.select(Object.assign({}, base, fixture.offline));
  assert.equal(offline.kind, "offline");
  assert.equal(offline.rotationGames.length, 0);
  assert.equal(offline.index, 0);
  const notToday = liveFavoriteRotation.select(Object.assign({}, base, fixture.notToday));
  assert.equal(notToday.kind, "not-today");
  assert.equal(notToday.reason, "today-scope");
  assert.equal(notToday.index, 0);
  assert.equal(notToday.rotationGames.length, 0);
});

test("live favorite rotation clamps cadence and never leaks an unbounded index", () => {
  const fixture = readLiveFavoriteRotationFixture();
  const normalized = fixture.games.map((game) => games.normalizeGame(game));
  const result = liveFavoriteRotation.select({
    todayDateKey: fixture.todayDateKey,
    selectedDateKey: fixture.selectedDateKey,
    nowMs: Date.parse(fixture.now),
    cadenceMs: Number.MAX_SAFE_INTEGER,
    maxItems: Number.MAX_SAFE_INTEGER,
    favoriteTeamIds: fixture.favoriteTeamIds,
    hasData: true,
    games: normalized
  });
  assert.equal(result.cadenceMs, liveFavoriteRotation.MAX_CADENCE_MS);
  assert.equal(result.rotationGames.length, liveFavoriteRotation.MAX_ROTATION_ITEMS);
  assert.equal(result.index >= 0, true);
  assert.equal(result.index < result.rotationGames.length, true);
  assert.equal(result.count <= liveFavoriteRotation.MAX_ROTATION_ITEMS, true);
});

test("countdown projection returns future and due states for normalized favorite games", () => {
  const fixture = readCountdownFixture();
  const normalized = fixture.games.map((game) => games.normalizeGame(game));
  const base = {
    todayDateKey: fixture.todayDateKey,
    selectedDateKey: fixture.selectedDateKey,
    nowMs: Date.parse(fixture.now),
    favoriteTeamIds: fixture.favoriteTeamIds,
    hasData: true
  };
  const future = countdownProjection.project(Object.assign({}, base, {
    game: normalized[0]
  }));
  assert.equal(future.kind, "future");
  assert.equal(future.reason, "favorite-upcoming");
  assert.equal(future.game.id, "nhl:201");
  assert.equal(future.todayDateKey, fixture.todayDateKey);
  assert.equal(future.selectedDateKey, fixture.todayDateKey);
  assert.equal(future.remainingMs, 3.5 * 60 * 60 * 1000);
  assert.equal(future.label, "Starts in 3h 30m");

  const due = countdownProjection.project(Object.assign({}, base, {
    game: normalized[1],
    startTimeMs: Date.parse("2026-10-08T14:00:00Z")
  }));
  assert.equal(due.kind, "due");
  assert.equal(due.remainingMs, 0);
  assert.equal(due.label, "Starting now");
});

test("countdown projection fails closed for invalid, non-favorite, and non-today inputs", () => {
  const fixture = readCountdownFixture();
  const normalized = fixture.games.map((game) => games.normalizeGame(game));
  const base = {
    todayDateKey: fixture.todayDateKey,
    selectedDateKey: fixture.selectedDateKey,
    nowMs: Date.parse(fixture.now),
    favoriteTeamIds: fixture.favoriteTeamIds,
    hasData: true
  };
  const invalid = countdownProjection.project(Object.assign({}, base, {
    game: normalized[2]
  }));
  assert.equal(invalid.kind, "invalid");
  assert.equal(invalid.reason, "invalid-start-time");
  assert.equal(invalid.game, null);

  const nonFavorite = countdownProjection.project(Object.assign({}, base, {
    game: normalized[3],
    favoriteTeamIds: ["nhl:6"]
  }));
  assert.equal(nonFavorite.kind, "empty");
  assert.equal(nonFavorite.reason, "no-upcoming-favorite");

  const nonToday = countdownProjection.project(Object.assign({}, base, {
    selectedDateKey: "2026-10-07",
    game: normalized[0]
  }));
  assert.equal(nonToday.kind, "not-today");
  assert.equal(nonToday.reason, "today-scope");
  assert.equal(nonToday.todayDateKey, fixture.todayDateKey);
  assert.equal(nonToday.selectedDateKey, "2026-10-07");
});

test("countdown projection preserves bounded empty and offline states", () => {
  const fixture = readCountdownFixture();
  const base = {
    todayDateKey: fixture.todayDateKey,
    selectedDateKey: fixture.selectedDateKey,
    nowMs: Date.parse(fixture.now),
    favoriteTeamIds: fixture.favoriteTeamIds
  };
  const empty = countdownProjection.project(Object.assign({}, base, fixture.empty));
  assert.equal(empty.kind, "empty");
  assert.equal(empty.reason, "no-upcoming-favorite");
  assert.equal(empty.todayDateKey, fixture.todayDateKey);
  assert.equal(empty.label.length <= countdownProjection.MAX_LABEL_LENGTH, true);

  const offline = countdownProjection.project(Object.assign({}, base, fixture.offline));
  assert.equal(offline.kind, "offline");
  assert.equal(offline.reason, "unavailable");
  assert.equal(offline.todayDateKey, fixture.todayDateKey);
  assert.equal(offline.label, "Scores offline");
});

test("countdown projection bounds caller-visible text and uses supplied timestamps", () => {
  const fixture = readCountdownFixture();
  const normalized = fixture.games.map((game) => games.normalizeGame(game));
  const result = countdownProjection.project({
    todayDateKey: fixture.todayDateKey,
    selectedDateKey: fixture.selectedDateKey,
    nowMs: Date.parse(fixture.now),
    startTimeMs: Date.parse("2026-10-08T17:30:00Z"),
    maxLabelLength: Number.MAX_SAFE_INTEGER,
    favoriteTeamIds: fixture.favoriteTeamIds,
    hasData: true,
    game: normalized[0]
  });
  assert.equal(result.startTimeMs, Date.parse("2026-10-08T17:30:00Z"));
  assert.equal(result.nowMs, Date.parse(fixture.now));
  assert.equal(result.label.length <= countdownProjection.MAX_LABEL_LENGTH, true);
  assert.equal(result.label, "Starts in 3h 30m");

  const shortened = countdownProjection.project({
    todayDateKey: fixture.todayDateKey,
    selectedDateKey: fixture.selectedDateKey,
    nowMs: Date.parse(fixture.now),
    maxLabelLength: 8,
    favoriteTeamIds: fixture.favoriteTeamIds,
    hasData: true,
    game: normalized[0]
  });
  assert.equal(shortened.label, "Starts…");
  assert.equal(shortened.label.length <= 8, true);
});

testCalendarFixture("calendar composes the bounded date window and filters enabled leagues", () => {
  const fixture = readCalendarFixture();
  const calendar = calendarModel.compose(fixture.windows, {
    enabledLeagues: fixture.enabledLeagues,
    favoriteTeamIds: fixture.favoriteTeamIds,
    centerDateKey: fixture.centerDateKey,
    halfWidth: fixture.halfWidth,
    orderer: presentation.orderGames,
    matcher: presentation.isFavoriteGame
  });

  assert.equal(calendar.kind, "calendar");
  assert.deepEqual(calendar.days.map((day) => day.dateKey), fixture.expected.dayKeys);
  assert.equal(calendar.days.every((day) => typeof day.label === "string" && day.label !== ""), true);
  assert.equal(calendar.gameCount, 5);
  assert.equal(calendar.hasGames, true);

  const day24 = calendar.days.find((day) => day.dateKey === "2026-08-24");
  assert.deepEqual(day24.games.map((game) => game.id), fixture.expected.orderedDay24Ids);

  // The disabled NFL window, outside-window dates, malformed day keys, and
  // invalid records never widen the projection.
  const allIds = calendar.days.flatMap((day) => day.games.map((game) => game.id));
  assert.equal(allIds.includes("nfl:cal-disabled-league"), false);
  assert.equal(allIds.includes("nhl:cal-outside-window"), false);
  assert.equal(allIds.includes("nhl:cal-malformed-day"), false);
  assert.equal(allIds.includes("mlb:cal-empty-league-id"), false);
});

testCalendarFixture("calendar followed-team filter keeps only favorite games", () => {
  const fixture = readCalendarFixture();
  const base = {
    enabledLeagues: fixture.enabledLeagues,
    favoriteTeamIds: fixture.favoriteTeamIds,
    centerDateKey: fixture.centerDateKey,
    halfWidth: fixture.halfWidth,
    favoritesOnly: true,
    orderer: presentation.orderGames,
    matcher: presentation.isFavoriteGame
  };
  const filtered = calendarModel.compose(fixture.windows, base);
  assert.equal(filtered.favoritesOnly, true);
  assert.deepEqual(
    ["2026-08-22", "2026-08-24", "2026-08-26"].map((dateKey) => {
      return filtered.days.find((day) => day.dateKey === dateKey).games.map((game) => game.id);
    }),
    fixture.expected.favoritesOnlyDay22And24And26Ids
  );
  assert.equal(filtered.gameCount, 3);
  assert.equal(filtered.hasGames, true);
});

testCalendarFixture("calendar chronological fallback, clamps, and malformed input fail closed", () => {
  const fixture = readCalendarFixture();
  const chronological = calendarModel.compose(fixture.windows, {
    enabledLeagues: fixture.enabledLeagues,
    favoriteTeamIds: [],
    centerDateKey: fixture.centerDateKey,
    halfWidth: fixture.halfWidth
  });
  const day24 = chronological.days.find((day) => day.dateKey === "2026-08-24");
  assert.deepEqual(day24.games.map((game) => game.id), fixture.expected.chronologicalDay24Ids);

  const clamped = calendarModel.compose([{
    leagueId: "nhl",
    displayName: "NHL",
    days: [{dateKey: "2026-08-17", games: []}, {dateKey: "2026-08-31", games: []}]
  }], {
    enabledLeagues: ["nhl"],
    favoriteTeamIds: [],
    centerDateKey: "2026-08-24",
    halfWidth: 30
  });
  assert.equal(clamped.halfWidth, calendarModel.MAX_HALF_WIDTH_DAYS);
  assert.deepEqual(clamped.days[0].dateKey, "2026-08-17");
  assert.deepEqual(clamped.days[clamped.days.length - 1].dateKey, "2026-08-31");

  const invalidCenter = calendarModel.compose(fixture.windows, {
    enabledLeagues: fixture.enabledLeagues,
    favoriteTeamIds: [],
    centerDateKey: "not-a-date"
  });
  assert.deepEqual(invalidCenter.days, []);
  assert.equal(invalidCenter.hasGames, false);

  [null, undefined, "calendar", 42].forEach((input) => {
    const safe = calendarModel.compose(input, {centerDateKey: "2026-08-24"});
    assert.equal(safe.hasGames, false);
  });

  const oversized = Array.from({length: calendarModel.MAX_GAMES_PER_DAY + 8}, (_, index) => ({
    id: "nhl:bulk-" + index,
    league: "nhl",
    isValid: true,
    status: "scheduled",
    startTime: "2026-08-24T18:" + String(index % 60).padStart(2, "0")
      + ":" + String(index % 60).padStart(2, "0") + ".000Z",
    awayTeam: {id: "nhl:6"},
    homeTeam: {id: "nhl:10"}
  }));
  const bounded = calendarModel.compose([{
    leagueId: "nhl",
    days: [{dateKey: "2026-08-24", games: oversized}]
  }], {enabledLeagues: ["nhl"], favoriteTeamIds: [], centerDateKey: "2026-08-24"});
  assert.equal(bounded.days.find((day) => day.dateKey === "2026-08-24").games.length,
    calendarModel.MAX_GAMES_PER_DAY);
});

testCalendarFixture("calendar flatten reuses scoreboard row vocabulary for the panel list", () => {
  const fixture = readCalendarFixture();
  const rows = calendarModel.flatten(calendarModel.compose(fixture.windows, {
    enabledLeagues: fixture.enabledLeagues,
    favoriteTeamIds: fixture.favoriteTeamIds,
    centerDateKey: fixture.centerDateKey,
    halfWidth: fixture.halfWidth,
    orderer: presentation.orderGames,
    matcher: presentation.isFavoriteGame
  }));

  const headerRows = rows.filter((row) => row.kind === "section-header");
  assert.equal(headerRows.length, 5);
  assert.equal(headerRows.every((row) => row.rowId.startsWith("section:calendar:")), true);
  const emptyRows = rows.filter((row) => row.kind === "empty" && row.text === "No games");
  assert.equal(emptyRows.length, 0);
  const uncheckedRows = rows.filter((row) => row.kind === "empty" && row.text === "Games not checked");
  assert.equal(uncheckedRows.length, 2);
  const gameRows = rows.filter((row) => row.kind === "game");
  assert.equal(gameRows.length, 5);
  assert.equal(gameRows.every((row) => row.action.type === "open-detail"
    && row.action.enabled === true), true);
  assert.equal(new Set(rows.map((row) => row.rowId)).size, rows.length);
  assert.equal(gameRows.every((row) => row.game.presentation
    && typeof row.game.presentation.leagueLabel === "string"), false);

  assert.deepEqual(calendarModel.flatten(null), []);
  assert.deepEqual(calendarModel.flatten({}), []);
});

testCalendarFixture("calendar direct date jump finds the first later cached day with games", () => {
  const fixture = readCalendarFixture();
  const calendar = calendarModel.compose(fixture.windows, {
    enabledLeagues: fixture.enabledLeagues,
    favoriteTeamIds: fixture.favoriteTeamIds,
    centerDateKey: fixture.centerDateKey,
    halfWidth: fixture.halfWidth
  });

  Object.keys(fixture.expected.nextGamesDateKeys).forEach((fromDateKey) => {
    assert.equal(calendarModel.nextGamesDateKey(calendar, fromDateKey),
      fixture.expected.nextGamesDateKeys[fromDateKey],
      `jump target from ${fromDateKey}`);
  });

  // Empty days are skipped and never widen the window; malformed inputs fail
  // closed to an empty target.
  const allEmpty = calendarModel.compose([{
    leagueId: "nhl", displayName: "NHL",
    days: [{dateKey: "2026-08-25", games: []}, {dateKey: "2026-08-26", games: []}]
  }], {enabledLeagues: ["nhl"], favoriteTeamIds: [], centerDateKey: "2026-08-24"});
  assert.equal(calendarModel.nextGamesDateKey(allEmpty, "2026-08-24"), "");
  assert.equal(calendarModel.nextGamesDateKey(null, "2026-08-24"), "");
  assert.equal(calendarModel.nextGamesDateKey("calendar", "2026-08-24"), "");
  assert.equal(calendarModel.nextGamesDateKey(calendar, "not-a-date"), "");
  assert.equal(calendarModel.nextGamesDateKey(calendar, undefined), "");
});

testCalendarFixture("calendar rows preserve normalized start times for the locale-aware view", () => {
  const fixture = readCalendarFixture();
  const rows = calendarModel.flatten(calendarModel.compose(fixture.windows, {
    enabledLeagues: fixture.enabledLeagues,
    favoriteTeamIds: [],
    centerDateKey: fixture.centerDateKey,
    halfWidth: fixture.halfWidth
  }));
  const gameRows = rows.filter((row) => row.kind === "game");
  assert.equal(gameRows.length, 5);
  assert.equal(gameRows.find((row) => row.game.id === "nhl:cal-live-favorite").game.startTime,
    "2026-08-24T23:30:00.000Z");
  assert.equal(gameRows.some((row) => Object.hasOwn(row, "timeLabel")), false);
});

testCalendarFixture("calendar week-strip summaries project bounded per-day overviews", () => {
  const fixture = readCalendarFixture();
  const annotate = (game, leagueMeta) => panelPresentation.annotate(game,
    fixture.favoriteTeamIds, false, presentation.isFavoriteGame, leagueMeta, true);
  const composed = calendarModel.compose(fixture.windows, {
    enabledLeagues: fixture.enabledLeagues,
    favoriteTeamIds: fixture.favoriteTeamIds,
    centerDateKey: fixture.centerDateKey,
    halfWidth: fixture.halfWidth,
    orderer: presentation.orderGames,
    matcher: presentation.isFavoriteGame,
    annotate
  });
  const expected = fixture.expected.weekStrip;
  const summaries = calendarModel.daySummaries(composed, {
    todayDateKey: expected.todayDateKey
  });

  assert.deepEqual(summaries.map((summary) => summary.dateKey),
    fixture.expected.dayKeys);
  summaries.forEach((summary, index) => {
    const want = expected.summaries[index];
    assert.equal(summary.weekday, want.weekday, `weekday ${want.dateKey}`);
    assert.equal(summary.month, want.month, `month ${want.dateKey}`);
    assert.equal(summary.dayOfMonth, want.dayOfMonth, `day ${want.dateKey}`);
    assert.equal(summary.gameCount, want.gameCount, `count ${want.dateKey}`);
    assert.equal(summary.hasGames, want.gameCount > 0, `hasGames ${want.dateKey}`);
    assert.deepEqual(summary.leagueIds, want.leagueIds, `leagues ${want.dateKey}`);
    assert.equal(summary.hasFavoriteGames, want.hasFavoriteGames,
      `favorites ${want.dateKey}`);
    assert.equal(summary.isToday, want.isToday, `today ${want.dateKey}`);
    assert.equal(summary.isCenter, want.isCenter, `center ${want.dateKey}`);
    assert.equal(typeof summary.label === "string" && summary.label !== "", true);
  });

  // Favorite highlights come only from explicit annotated presentation flags;
  // an unannotated composition projects no favorite marks.
  const unannotated = calendarModel.compose(fixture.windows, {
    enabledLeagues: fixture.enabledLeagues,
    favoriteTeamIds: fixture.favoriteTeamIds,
    centerDateKey: fixture.centerDateKey,
    halfWidth: fixture.halfWidth
  });
  assert.equal(calendarModel.daySummaries(unannotated, {
    todayDateKey: expected.todayDateKey
  }).every((summary) => summary.hasFavoriteGames
    === expected.unannotatedHasFavoriteGames), true);

  // League dots stay capped regardless of how many leagues share a day.
  const crowded = calendarModel.compose(
    ["nhl", "mlb", "nba", "nfl", "eng.1", "usa.1"].map((leagueId) => ({
      leagueId,
      days: [{dateKey: "2026-08-24", games: [{
        id: leagueId + ":strip-cap", league: leagueId, isValid: true,
        status: "scheduled", startTime: "2026-08-24T20:00:00.000Z",
        awayTeam: {id: leagueId + ":1"}, homeTeam: {id: leagueId + ":2"}
      }]}]
    })), {enabledLeagues: ["nhl", "mlb", "nba", "nfl", "eng.1", "usa.1"],
      favoriteTeamIds: [], centerDateKey: "2026-08-24"});
  const crowdedSummary = calendarModel.daySummaries(crowded, {})
    .find((summary) => summary.dateKey === "2026-08-24");
  assert.equal(crowdedSummary.leagueIds.length,
    calendarModel.MAX_LEAGUES_PER_DAY_SUMMARY);

  // Malformed input fails closed.
  assert.deepEqual(calendarModel.daySummaries(null, {}), []);
  assert.deepEqual(calendarModel.daySummaries("calendar"), []);
  assert.deepEqual(calendarModel.daySummaries({days: "not-an-array"}), []);
});

testCalendarFixture("calendar selected-day rows reuse scoreboard vocabulary for one day", () => {
  const fixture = readCalendarFixture();
  const composed = calendarModel.compose(fixture.windows, {
    enabledLeagues: fixture.enabledLeagues,
    favoriteTeamIds: fixture.favoriteTeamIds,
    centerDateKey: fixture.centerDateKey,
    halfWidth: fixture.halfWidth,
    orderer: presentation.orderGames,
    matcher: presentation.isFavoriteGame
  });
  const expected = fixture.expected.selectedDayRows;

  const rows = calendarModel.flattenDay(composed, expected.dateKey);
  assert.deepEqual(rows.map((row) => row.kind), expected.rowKinds);
  assert.deepEqual(rows.filter((row) => row.kind === "game")
    .map((row) => row.rowId), expected.gameRowIds);
  assert.equal(rows[0].label, "Mon, Aug 24");
  assert.equal(new Set(rows.map((row) => row.rowId)).size, rows.length);

  // Empty and outside-window days fail closed without inventing rows.
  const emptyRows = calendarModel.flattenDay(composed, expected.emptyDateKey);
  assert.deepEqual(emptyRows.map((row) => row.kind), expected.emptyRowKinds);
  assert.deepEqual(calendarModel.flattenDay(composed, expected.outsideDateKey), []);
  assert.deepEqual(calendarModel.flattenDay(composed, "not-a-date"), []);
  assert.deepEqual(calendarModel.flattenDay(null, expected.dateKey), []);
  assert.deepEqual(calendarModel.flattenDay("calendar", expected.dateKey), []);
});

test("calendar assigns a midnight UTC game to the correct local cache day", () => {
  const game = readCalendarFixture().windows[0].days
    .find((day) => day.dateKey === "2026-08-26").games[0];
  const dates = ["2026-08-26", "2026-08-27"];
  const windows = [{leagueId: "nhl", days: dates.map((dateKey) => ({dateKey, games: [game]}))}];
  for (const [timezone, expected] of [["America/New_York", dates[0]], ["UTC", dates[1]]]) {
    withTimezone(timezone, () => {
      const calendar = calendarModel.compose(windows, {enabledLeagues: ["nhl"], dateKeys: dates});
      assert.equal(calendar.gameCount, 1, timezone);
      assert.equal(calendar.days.find((day) => day.hasGames).dateKey, expected, timezone);
    });
  }
});

test("calendar month geometry is exactly 42 local date cells", () => {
  const fixture = readMonthCalendarFixture();
  Object.values(fixture.months).forEach((month) => {
    const keys = calendarModel.monthDateKeys(month.monthKey);
    assert.equal(keys.length, 42);
    assert.equal(keys[0], month.first || keys[0]);
    assert.equal(keys[41], month.last || keys[41]);
    assert.equal(new Set(keys).size, 42);
  });
  const leap = calendarModel.monthDateKeys(fixture.months.leap.monthKey);
  assert.equal(leap.includes(fixture.months.leap.contains), true);
  assert.deepEqual(calendarModel.monthDateKeys("not-a-month"), []);
  assert.deepEqual(calendarModel.monthDateKeys("2026-02-30"), []);
});

test("calendar month model distinguishes complete empty, cached games, and unknown", () => {
  const fixture = readMonthCalendarFixture();
  const grid = calendarModel.monthGrid(fixture.windows, {
    monthKey: "2026-08-01",
    selectedDateKey: fixture.expected.selectedDateKey,
    todayDateKey: "2026-08-01",
    enabledLeagues: ["nhl"],
    favoriteTeamIds: [],
    matcher: presentation.isFavoriteGame
  });
  assert.equal(grid.cells.length, 42);
  const empty = grid.cells.find((cell) => cell.dateKey === fixture.expected.emptyDateKey);
  const game = grid.cells.find((cell) => cell.dateKey === fixture.expected.gameDateKey);
  const unknown = grid.cells.find((cell) => cell.dateKey === fixture.expected.unknownDateKey);
  assert.equal(empty.state, "empty");
  assert.equal(empty.known, true);
  assert.equal(game.state, "known");
  assert.equal(game.gameCount, 1);
  assert.equal(unknown.state, "unknown");
  assert.equal(unknown.known, false);
  assert.equal(unknown.gameCount, 0);
  assert.equal(grid.cells.find((cell) => cell.isToday).dateKey, "2026-08-01");
  assert.equal(grid.cells.find((cell) => cell.isSelected).dateKey, "2026-08-02");
  assert.equal(calendarModel.flattenDay(grid, "2026-08-03", {showUnknown: true})[1].text,
    "Games not checked");
  assert.equal(calendarModel.flattenDay(grid, "2026-08-03",
    {showUnknown: true, loading: true})[1].kind, "loading");

  const partialLeagueGrid = calendarModel.monthGrid(fixture.windows, {
    monthKey: "2026-08-01",
    selectedDateKey: fixture.expected.selectedDateKey,
    enabledLeagues: ["nhl", "mlb"],
    knownLeagueIds: ["nhl"],
    favoriteTeamIds: [],
    matcher: presentation.isFavoriteGame
  });
  assert.equal(partialLeagueGrid.cells.find((cell) => cell.dateKey === fixture.expected.emptyDateKey).state,
    "empty");
});

test("calendar month model preserves filters, bounds, rollover, and local DST dates", () => {
  const fixture = readMonthCalendarFixture();
  const filtered = calendarModel.monthGrid(fixture.windows, {
    monthKey: "2026-08-01",
    selectedDateKey: "2026-08-02",
    enabledLeagues: ["nhl"],
    favoriteTeamIds: ["nhl:6"],
    favoritesOnly: true,
    matcher: presentation.isFavoriteGame
  });
  assert.equal(filtered.cells.find((cell) => cell.dateKey === "2026-08-02").gameCount, 1);
  assert.equal(calendarModel.addMonths("2026-12-01", 1), "2027-01-01");
  assert.equal(calendarModel.addMonths("2027-01-01", -1), "2026-12-01");
  assert.equal(calendarModel.addMonths("not-a-date", 1), "");
  const dstStart = dateModel.localDateKey(new Date("2026-03-08T06:59:00.000Z"));
  const dstEnd = dateModel.localDateKey(new Date("2026-11-01T05:59:00.000Z"));
  assert.equal(dateModel.isDateKey(dstStart), true);
  assert.equal(dateModel.isDateKey(dstEnd), true);
  assert.equal(calendarModel.MAX_MONTH_CELLS, 42);

  const otherLeague = JSON.parse(JSON.stringify(fixture.windows[0]));
  otherLeague.leagueId = "nfl";
  otherLeague.displayName = "NFL";
  const otherLeagueDay = otherLeague.days.find((day) => Array.isArray(day.games) && day.games.length > 0);
  otherLeagueDay.games[0].league = "nfl";
  otherLeagueDay.games[0].id = otherLeagueDay.games[0].id + "-nfl";
  const allLeagues = calendarModel.monthGrid(fixture.windows.concat([otherLeague]), {
    monthKey: "2026-08-01", selectedDateKey: "2026-08-02",
    enabledLeagues: ["nhl", "nfl"], favoriteTeamIds: [], matcher: presentation.isFavoriteGame
  });
  const nflOnly = calendarModel.monthGrid(fixture.windows.concat([otherLeague]), {
    monthKey: "2026-08-01", selectedDateKey: "2026-08-02", leagueId: "nfl",
    enabledLeagues: ["nhl", "nfl"], favoriteTeamIds: [], matcher: presentation.isFavoriteGame
  });
  assert.equal(allLeagues.cells.find((cell) => cell.dateKey === "2026-08-02").gameCount, 2);
  assert.equal(nflOnly.cells.find((cell) => cell.dateKey === "2026-08-02").gameCount, 1);
});

test("calendar projection adds no new fetch ownership or provider parsing", () => {
  const fetchService = readSource("services/FetchService.qml");
  const leagueFetch = readSource("services/LeagueFetch.qml");
  const panel = readSource("Panel.qml");
  const model = readSource("model/CalendarModel.js");

  // The calendar path reads existing caches only: no new curl invocations,
  // no new Process objects, and no new polling owner.
  assert.equal(fetchService.includes("function buildCalendarStates()"), true);
  assert.equal(fetchService.includes("calendarSnapshot()"), true);
  assert.equal((leagueFetch.match(/Process \{/g) || []).length, 2);
  assert.equal((fetchService.match(/curl/g) || []).length, 0);
  assert.equal(model.includes("curl"), false);
  assert.equal(model.includes("Process"), false);
  assert.equal(model.includes("Timer"), false);
  assert.equal(model.includes("JSON.parse"), false);

  // Panel mounts it behind a minimal entry point without touching the
  // ambient bar state or notification graph.
  assert.equal(panel.includes("readonly property var calendarDaySummaries: root.calendarState.cells"), true);
  assert.equal(panel.includes("readonly property var calendarDayRows: CalendarModel.flattenDay("), true);
  assert.equal(panel.includes("root.calendarOpen ? root.calendarDayRows : root.resultRows"), true);
  assert.equal(panel.includes("root.fetchService ? root.fetchService.calendarStates : []"), true);
  assert.equal(panel.includes("readonly property var calendarPages: !root.calendarOpen ? [] : [-1, 0, 1].map"), true);
  assert.equal(panel.includes("pages: root.calendarPages"), true);
  assert.equal(panel.includes("root.calendarOpen = true"), true);
  assert.match(panel, /function measuredPanelContentRequest\(\)/);
  assert.match(panel, /scoreChrome\.implicitHeight \+ Style\.spacing\.md/);
  assert.match(panel, /resultList\.contentHeight/);
  assert.match(panel, /height: root\.calendarOpen \? implicitHeight : 0/);
  assert.equal(panel.includes(": root.calendarOpen ? root.closeCalendar() : root.navigationStack.length ? root.goBack() : root.close()"), true);
  assert.equal(panel.includes('root.toggleCalendar()'), true);
  assert.equal(panel.includes('root.toggleCalendarFilter()'), true);

  // The vertical week stream replaces the shared date chrome while the
  // calendar route is open, and the component owns edge navigation, arrow
  // movement, and activation.
  assert.equal(panel.includes("MonthCalendar {"), true);
  assert.equal(panel.includes("else if (root.calendarOpen) monthCalendar.moveFocus(dx, dy)"), true);
  assert.equal(panel.includes("else if (root.calendarOpen) monthCalendar.activateFocused()"), true);
  const monthCalendar = readSource("components/MonthCalendar.qml");
  assert.equal(monthCalendar.includes("ListView {"), true);
  assert.equal(monthCalendar.includes("onAtYBeginningChanged"), true);
  assert.equal(monthCalendar.includes("onAtYEndChanged"), true);
  assert.equal(monthCalendar.includes("edgeRequestsSuppressed"), true);
  assert.match(monthCalendar, /!root\.edgeRequestsSuppressed/);
  assert.match(monthCalendar, /property string positionedMonthKey/);
  assert.match(monthCalendar, /model: root\.weekRowCount/);
  assert.match(monthCalendar, /monthKey === root\.positionedMonthKey/);
  assert.equal(monthCalendar.includes("new Date"), false);
  assert.equal(monthCalendar.includes("Process"), false);
  assert.equal(monthCalendar.includes("JSON.parse"), false);
  const calendarFetch = readSource("services/CalendarFetch.qml");
  assert.match(calendarFetch, /root\.requestedMonthKey = requested/);
  assert.match(calendarFetch, /Qt\.callLater\(function\(\) \{ root\.requestMonth\(root\.requestedMonthKey\) \}\)/);
  const fetchServiceSource = readSource("services/FetchService.qml");
  assert.match(fetchServiceSource, /onCalendarOpenChanged:/);
  assert.match(fetchServiceSource, /root\.deferCallback\(function\(\) \{ root\.syncCalendarOpen\(\) \}\)/);
  assert.match(fetchServiceSource, /function monthNeedsHydration\(monthKey\)/);
  assert.match(fetchServiceSource, /calendarDiskCache\.shouldRequestMonth/);
  assert.match(fetchServiceSource, /calendarFetch\.requestMonth\(requested\)/);
  assert.match(fetchServiceSource, /root\.requestCalendarMonth\(monthKey\)/);
  assert.match(fetchServiceSource, /function calendarKnownLeagueIds\(\)/);
  assert.match(panel, /knownLeagueIds:/);
  assert.match(panel, /scoreContent[\s\S]*clip: true/);
  assert.match(panel, /root\.fetchService\.calendarOpen = true/);
  assert.match(panel, /root\.fetchService\.calendarOpen = false/);
  assert.match(panel, /property bool compactActions/);
  assert.match(panel, /header\.compactActions/);
  assert.equal(fs.existsSync(path.join(root, "components/CalendarWeekStrip.qml")), false);
});

test("production disables Calendar UI and schedule work without disabling daily scores", () => {
  const service = readSource("services/SportrayService.qml");
  const fetchService = readSource("services/FetchService.qml");
  const calendarFetch = readSource("services/CalendarFetch.qml");
  const panel = readSource("Panel.qml");

  assert.match(service, /readonly property bool calendarFeatureEnabled: false/);
  assert.match(service, /calendarFeatureEnabled: root\.calendarFeatureEnabled/);
  assert.match(fetchService, /property bool calendarFeatureEnabled: false/);
  assert.match(fetchService, /if \(!root\.calendarFeatureEnabled\) return false/);
  assert.match(fetchService, /calendarEnabled: root\.calendarFeatureEnabled &&/);
  assert.match(fetchService, /return root\.calendarFeatureEnabled\n\s+&& \(root\.calendarOpen/);
  assert.match(fetchService, /started = nhlFetch\.refresh\(refreshReason\)/);
  assert.match(calendarFetch, /property bool calendarFeatureEnabled: false/);
  assert.match(calendarFetch, /!root\.calendarFeatureEnabled \|\| !root\.calendarEnabled/);
  assert.match(panel, /readonly property bool calendarFeatureEnabled: root\.service/);
  assert.match(panel, /if \(!root\.calendarFeatureEnabled\) return/);
  assert.match(panel, /visible: root\.calendarFeatureEnabled && !root\.settingsOpen && !root\.detailOpen/);
  assert.match(panel, /root\.calendarFeatureEnabled && \(text === "c" \|\| text === "C"\)/);
  assert.match(panel, /root\.fetchService\.calendarOpen = root\.calendarFeatureEnabled && root\.calendarOpen/);
});

test("provider fallback retains a healthy primary for its league chain", () => {
  const fixture = readProviderFallbackFixture();
  const result = providerFallback.evaluate({
    leagueId: fixture.leagueId,
    candidates: fixture.candidates,
    nowMs: Date.parse(fixture.now),
    health: fixture.healthyPrimary.health,
    currentProviderId: fixture.healthyPrimary.currentProviderId
  });
  assert.equal(result.kind, "primary");
  assert.equal(result.reason, "next-healthy");
  assert.equal(result.providerId, "espn");
  assert.equal(result.index, 0);
  assert.deepEqual(result.attempted, []);
  assert.equal(result.leagueId, "nhl");
  assert.deepEqual(providerFallback.evaluate(null).kind, "invalid");
});

test("provider fallback advances past a failed primary within its cooldown", () => {
  const fixture = readProviderFallbackFixture();
  const nowMs = Date.parse(fixture.now);
  const result = providerFallback.evaluate({
    leagueId: fixture.leagueId,
    candidates: fixture.candidates,
    nowMs: nowMs,
    health: fixture.failingPrimary.health,
    currentProviderId: fixture.failingPrimary.currentProviderId
  });
  assert.equal(result.kind, "fallback");
  assert.equal(result.providerId, "nhl");
  assert.equal(result.index, 1);
  assert.deepEqual(result.attempted, ["espn"]);

  const state = fixture.failingPrimary.health.espn;
  assert.equal(providerFallback.isCoolingDown(state, nowMs), true);
  assert.equal(
    providerFallback.isCoolingDown(
      {consecutiveFailures: providerFallback.FAILURE_THRESHOLD - 1,
        lastFailureAtMs: Date.parse(state.lastFailureAtMs)}, nowMs),
    false);
});

test("provider fallback recovers to the primary after success or cooldown expiry", () => {
  const fixture = readProviderFallbackFixture();
  const nowMs = Date.parse(fixture.now);

  // Caller-supplied success bookkeeping clears the primary's failures.
  let health = {};
  for (let i = 0; i < providerFallback.FAILURE_THRESHOLD + 2; i++)
    health = providerFallback.recordFailure(health, "espn", nowMs);
  assert.equal(health.espn.consecutiveFailures, providerFallback.FAILURE_THRESHOLD);
  health = providerFallback.recordSuccess(health, "espn");
  assert.equal(health.espn, undefined);

  const recovered = providerFallback.evaluate({
    leagueId: fixture.leagueId,
    candidates: fixture.candidates,
    nowMs: nowMs,
    health: fixture.recoveredPrimary.health,
    currentProviderId: fixture.recoveredPrimary.currentProviderId
  });
  assert.equal(recovered.kind, "current");
  assert.equal(recovered.reason, "current-healthy");
  assert.equal(recovered.providerId, "espn");

  // A cooled-down primary becomes retryable ahead of the fallback again.
  const expired = providerFallback.evaluate({
    leagueId: fixture.leagueId,
    candidates: fixture.candidates,
    nowMs: nowMs,
    health: fixture.coolingExpired.health,
    currentProviderId: fixture.coolingExpired.currentProviderId
  });
  assert.equal(expired.kind, "fallback");
  assert.equal(expired.providerId, "espn");
  assert.equal(expired.index, 0);
});

test("provider fallback fails closed on malformed chains and unknown callers", () => {
  const fixture = readProviderFallbackFixture();
  const cases = [
    [fixture.malformed.badLeague, "league-id"],
    [fixture.malformed.emptyCandidates, "candidates"],
    [fixture.malformed.duplicateCandidates, "candidates"],
    [fixture.malformed.overBoundCandidates, "candidates"],
    [fixture.malformed.nonStringCandidate, "candidates"],
    [Object.assign({nowMs: Date.parse(fixture.now)},
      fixture.malformed.unknownCurrent), "current-provider-id"],
    [{leagueId: fixture.leagueId, candidates: fixture.candidates}, "now-ms"],
    [{leagueId: fixture.leagueId, candidates: fixture.candidates,
      nowMs: Number.NaN}, "now-ms"]
  ];
  cases.forEach(([input, reason]) => {
    const result = providerFallback.evaluate(input);
    assert.equal(result.kind, "invalid");
    assert.equal(result.reason, reason);
    assert.equal(result.providerId, null);
    assert.equal(result.index, -1);
  });
});

test("provider fallback reports bounded exhaustion when every candidate cools", () => {
  const fixture = readProviderFallbackFixture();
  const result = providerFallback.evaluate({
    leagueId: fixture.leagueId,
    candidates: fixture.candidates,
    nowMs: Date.parse(fixture.now),
    health: fixture.exhausted.health,
    currentProviderId: fixture.exhausted.currentProviderId
  });
  assert.equal(result.kind, "exhausted");
  assert.equal(result.reason, "all-providers-cooling");
  assert.equal(result.providerId, null);
  assert.equal(result.index, -1);
  assert.deepEqual(result.attempted, ["espn", "nhl"]);
  assert.equal(result.cooldownMs, providerFallback.COOLDOWN_MS);

  // The pure policy stays free of timers, requests, and provider parsing.
  const source = readSource("model/ProviderFallbackPolicy.js");
  assert.equal(source.includes("Timer"), false);
  assert.equal(source.includes("curl"), false);
  assert.equal(source.includes("Date.now"), false);
  assert.equal(source.includes("JSON.parse"), false);
  assert.equal(source.includes("require("), false);
});

test("every catalog league exposes its verified provider chain candidates", () => {
  const fixture = readProviderWiringFixture();
  const expectedChains = {
    nhl: fixture.productionChains.nhl,
    mlb: fixture.productionChains.mlb
  };
  fixture.productionChains.espnLeagueIds.forEach((leagueId) => {
    expectedChains[leagueId] = fixture.productionChains.espnChain;
  });

  for (const league of catalog.listLeagues()) {
    assert.deepEqual(catalog.providerChain(league.id), expectedChains[league.id],
      league.id);
    assert.deepEqual(providerFallback.normalizeCandidates(expectedChains[league.id]),
      expectedChains[league.id], league.id);
  }
  assert.equal(catalog.providerChain(fixture.unknownLeagueId), null);
  assert.equal(catalog.providerChain(null), null);
  assert.equal(catalog.providerChain(42), null);
});

test("wired admission keeps the healthy verified primary for its league", () => {
  const fixture = readProviderWiringFixture();
  // Mirrors LeagueFetch.admitProviderRequest: the current provider id is
  // omitted entirely until a first admission selects one.
  const admission = (leagueId, chain, currentProviderId, health, nowMs) => {
    const input = {leagueId, candidates: chain, health, nowMs};
    if (currentProviderId !== "") input.currentProviderId = currentProviderId;
    return providerFallback.evaluate(input);
  };

  const first = admission("mlb", fixture.productionChains.espnChain, "", {},
    Date.parse(fixture.wiredHealthyPrimary.now));
  assert.equal(first.kind, "primary");
  assert.equal(first.providerId, "espn");
  assert.equal(first.index, 0);

  const retained = admission("mlb", fixture.productionChains.espnChain, "espn", {},
    Date.parse(fixture.wiredHealthyPrimary.now) + 1000);
  assert.equal(retained.kind, "current");
  assert.equal(retained.reason, "current-healthy");
  assert.equal(retained.providerId, "espn");

  const unknown = admission(fixture.unknownLeagueId,
    catalog.providerChain(fixture.unknownLeagueId), "", {},
    Date.parse(fixture.wiredHealthyPrimary.now));
  assert.equal(unknown.kind, "invalid");
  assert.equal(unknown.reason, "candidates");
});

test("wired fallback records failures then advances to the next healthy candidate", () => {
  const fixture = readProviderWiringFixture();
  const sequence = fixture.wiredFallbackSequence;
  const nowMs = Date.parse(sequence.now);

  // The exact LeagueFetch call order: admit, record each failed response,
  // then re-admit before the next request.
  let health = {};
  let decision = providerFallback.evaluate({
    leagueId: sequence.leagueId, candidates: sequence.chain, health, nowMs
  });
  assert.equal(decision.kind, "primary");
  assert.equal(decision.providerId, "espn");

  for (const failureAt of sequence.primaryFailureTimes)
    health = providerFallback.recordFailure(health, decision.providerId,
      Date.parse(failureAt));
  assert.equal(health.espn.consecutiveFailures, providerFallback.FAILURE_THRESHOLD);

  decision = providerFallback.evaluate({
    leagueId: sequence.leagueId, candidates: sequence.chain,
    currentProviderId: decision.providerId, health, nowMs
  });
  assert.equal(decision.kind, "fallback");
  assert.equal(decision.reason, "next-healthy");
   assert.equal(decision.providerId, "mlb-stats");
  assert.equal(decision.index, 1);
  assert.deepEqual(decision.attempted, ["espn"]);

  health = providerFallback.recordSuccess(health, decision.providerId);
  const stayedCurrent = providerFallback.evaluate({
    leagueId: sequence.leagueId, candidates: sequence.chain,
    currentProviderId: decision.providerId, health, nowMs: nowMs + 1
  });
  assert.equal(stayedCurrent.kind, "current");
   assert.equal(stayedCurrent.providerId, "mlb-stats");
});

test("wired exhaustion isolates the cooling league beside a healthy sibling", () => {
  const fixture = readProviderWiringFixture();
  const isolation = fixture.exhaustedIsolation;
  const nowMs = Date.parse(isolation.now);

  let failingHealth = {};
  for (const failureAt of isolation.failureTimes)
    failingHealth = providerFallback.recordFailure(failingHealth, "espn",
      Date.parse(failureAt));

  const exhausted = providerFallback.evaluate({
    leagueId: isolation.failingLeagueId, candidates: isolation.failingChain,
    currentProviderId: "espn", health: failingHealth, nowMs
  });
  assert.equal(exhausted.kind, "exhausted");
  assert.equal(exhausted.providerId, null);
  assert.deepEqual(exhausted.attempted, ["espn"]);

  const sibling = providerFallback.evaluate({
    leagueId: isolation.healthyLeagueId, candidates: isolation.healthyChain,
    health: {}, nowMs
  });
  assert.equal(sibling.kind, "primary");
  assert.equal(sibling.providerId, "nhl");

  // Cooldown expiry restores the bounded retry opportunity on the primary.
  const retried = providerFallback.evaluate({
    leagueId: isolation.failingLeagueId, candidates: isolation.failingChain,
    currentProviderId: "espn", health: failingHealth,
    nowMs: Date.parse(isolation.cooldownRetryAt)
  });
  assert.equal(retried.kind, "current");
  assert.equal(retried.reason, "current-healthy");
  assert.equal(retried.providerId, "espn");
});

test("C2 range reconnaissance is sanitized and preserves honest provider status", () => {
  const fixture = readChunkFixture();
  const expected = ["espn-nfl", "espn-mlb", "espn-nba", "espn-cfb",
    "espn-epl", "espn-mls", "espn-ncaab", "nhl", "mlb-stats"];
  assert.deepEqual(Object.keys(fixture.observations).sort(), expected.sort());
  assert.equal(fixture.request.spanDays, 42);
  assert.equal(fixture.request.maxFilesizeBytes, responsePolicy.MAX_RESPONSE_BYTES);
  assert.equal(fixture.observations["espn-mlb"].eventCount, 100);
  assert.equal(fixture.observations["espn-mlb"].continuation, null);
  assert.equal(fixture.observations.nhl.continuation, "2026-04-08");
  assert.equal(fixture.observations["mlb-stats"].bytes, null);
  assert.equal(fixture.observations["espn-ncaab"].status, 404);
  Object.values(fixture.observations).forEach((observation) => {
    assert.equal(Object.prototype.hasOwnProperty.call(observation, "raw"), false);
    assert.equal(Object.prototype.hasOwnProperty.call(observation, "payload"), false);
  });
});

test("C2 chunk planner stays within provider-neutral request and date bounds", () => {
  const fixture = readChunkFixture();
  const plan = chunkPolicy.plan("espn-epl", fixture.request.startDate,
    fixture.request.endDate);
  assert.equal(plan.kind, "plan");
  assert.equal(plan.requestCount, 6);
  assert.equal(plan.maxConcurrency, chunkPolicy.MAX_CONCURRENCY);
  assert.deepEqual(plan.windows[0], {
    startDate: "2026-04-01", endDate: "2026-04-07", spanDays: 7
  });
  assert.deepEqual(plan.windows.at(-1), {
    startDate: "2026-05-06", endDate: "2026-05-12", spanDays: 7
  });
  assert.equal(chunkPolicy.plan("espn-mlb", fixture.request.startDate,
    fixture.request.endDate).reason, "request-count");
  assert.equal(chunkPolicy.plan("espn-ncaab", fixture.request.startDate,
    fixture.request.endDate).reason, "unsupported-provider");
  assert.equal(chunkPolicy.plan("espn-epl", "2026-04-02", "2026-04-01").reason,
    "date-span");
  assert.equal(chunkPolicy.plan("espn-epl", "not-a-date", "2026-04-01").reason,
    "invalid-date");
  assert.equal(chunkPolicy.plan("espn-epl", "2026-01-01", "2026-02-12").reason,
    "date-span");

  // QML imports do not expose CommonJS require(). Exercise the standalone
  // fallback too so Node's DateModel dependency cannot hide a runtime plan
  // collapse.
  const qmlContext = {};
  vm.runInNewContext(readSource("model/ChunkPolicy.js"), qmlContext);
  const qmlPlan = qmlContext.plan("espn-epl", fixture.request.startDate,
    fixture.request.endDate);
  assert.equal(qmlPlan.requestCount, 6);
  assert.equal(qmlPlan.windows[0].endDate, "2026-04-07");
  assert.equal(qmlPlan.windows.at(-1).endDate, "2026-05-12");
});

test("C2 admission rejects malformed, oversized, capped, incomplete, and non-continuing ranges", () => {
  const accepted = {status: 200, bytes: 556256, eventCount: 50,
    dateSpanDays: 7, complete: true};
  assert.equal(chunkPolicy.admit("espn-epl", accepted).kind, "accept");
  assert.equal(chunkPolicy.admit("espn-epl", Object.assign({}, accepted,
    {status: 404})).reason, "status");
  assert.equal(chunkPolicy.admit("espn-epl", Object.assign({}, accepted,
    {bytes: chunkPolicy.MAX_RESPONSE_BYTES + 1})).reason, "bytes");
  assert.equal(chunkPolicy.admit("espn-epl", Object.assign({}, accepted,
    {eventCount: chunkPolicy.MAX_EVENTS + 1})).reason, "events");
  assert.equal(chunkPolicy.admit("espn-epl", Object.assign({}, accepted,
    {dateSpanDays: 8})).reason, "date-span");
  assert.equal(chunkPolicy.admit("espn-epl", Object.assign({}, accepted,
    {complete: false})).reason, "incomplete");
  assert.equal(chunkPolicy.admit("espn-mlb", Object.assign({}, accepted,
    {dateSpanDays: 1, eventCount: 100})).reason, "provider-event-cap");
  assert.equal(chunkPolicy.admit("nhl", Object.assign({}, accepted,
    {eventCount: 56, nextDateKey: "2026-04-08"})).kind, "accept");
  assert.equal(chunkPolicy.admit("nhl", accepted).reason, "missing-continuation");
  assert.equal(chunkPolicy.admit("mlb-stats", accepted).reason, "unsupported-provider");
});

test("C2 policy is pure and C1 runtime ownership remains unchanged", () => {
  const source = readSource("model/ChunkPolicy.js");
  assert.equal(/\bQML\b|\bcurl\b|\bProcess\b|\bTimer\b|JSON\.parse|\bfetch\b|XMLHttpRequest/.test(source), false);
  assert.equal(source.includes("Date.now"), false);
  const leagueFetch = readSource("services/LeagueFetch.qml");
  const fetchService = readSource("services/FetchService.qml");
  assert.equal(leagueFetch.includes("ChunkPolicy"), false);
  assert.equal(fetchService.includes("CalendarFetch"), true);
  assert.equal((leagueFetch.match(/\bProcess\s*\{/g) || []).length, 2);
  assert.equal((leagueFetch.match(/\bTimer\s*\{/g) || []).length, 0);
  assert.equal((leagueFetch.match(/provider-transport-helper\.py/g) || []).length, 1);
  assert.equal((leagueFetch.match(/\/usr\/bin\/python3/g) || []).length, 2);
  assert.match(leagueFetch, /readonly property int dateCacheLimit: 5/);
  assert.match(leagueFetch, /provider-transport-helper\.py/);
});

test("C3 NHL calendar schedule parsing keeps normalized day buckets", () => {
  const raw = readRawFixture("scheduled");
  const parsed = nhl.parseCalendarScheduleResponse({
    gameWeek: [{date: "2026-09-29", games: raw.games}],
    nextStartDate: "2026-10-06"
  });
  assert.deepEqual(parsed.errors, []);
  assert.equal(parsed.nextDateKey, "2026-10-06");
  assert.equal(parsed.days.length, 1);
  assert.equal(parsed.days[0].dateKey, "2026-09-29");
  assert.equal(parsed.days[0].games[0].id, "nhl:2026020003");
  assert.equal(Object.prototype.hasOwnProperty.call(parsed.days[0].games[0], "gameWeek"), false);
});

test("C3 calendar cache marks missing coverage partial and merges live identity", () => {
  const game = {id: "nhl:calendar-game", league: "nhl", isValid: true};
  const parsed = {errors: [], days: [{dateKey: "2026-09-29", games: [game]}]};
  const window = calendarCachePolicy.applyChunk(
    calendarCachePolicy.createWindow("nhl", "2026-09-29", "2026-10-05", 100),
    "2026-09-29", "2026-10-05", parsed, 100);
  assert.equal(window.status, "partial");
  assert.equal(window.days.length, 7);
  assert.equal(window.days[0].complete, true);
  assert.equal(window.days[1].state, "partial");
  const merged = calendarCachePolicy.mergeState(window, {
    leagueId: "nhl", days: [{dateKey: "2026-09-29", complete: true,
      games: [{id: "nhl:calendar-game", league: "nhl", isValid: true, status: "live"}]}]
  });
  assert.equal(merged.days.find((day) => day.dateKey === "2026-09-29").games.length, 1);
  assert.equal(merged.days.find((day) => day.dateKey === "2026-09-29").complete, true);

  const qmlContext = {};
  vm.runInNewContext(readSource("model/CalendarCachePolicy.js"), qmlContext);
  const qmlWindow = qmlContext.createWindow("espn-nfl",
    "2026-07-27", "2026-08-02", 100);
  assert.equal(qmlWindow.configurationValid, true);
  assert.equal(qmlWindow.days.length, 7);
  assert.equal(qmlWindow.days[0].dateKey, "2026-07-27");
  assert.equal(qmlWindow.days.at(-1).dateKey, "2026-08-02");
  assert.equal(qmlContext.createWindow("espn-nfl", "bad", "bad", 100)
    .configurationValid, false);
});

test("C3 calendar cache freshness and bounds stay low frequency", () => {
  assert.equal(calendarCachePolicy.MAX_DAYS, 42);
  assert.equal(calendarCachePolicy.MAX_REQUESTS, 8);
  assert.equal(calendarCachePolicy.MAX_CACHE_WINDOWS, 24);
  const future = calendarCachePolicy.createWindow("nhl", "2026-09-01", "2026-09-07", 1000);
  future.status = "complete";
  assert.equal(calendarCachePolicy.isFresh(future, 1000 + calendarCachePolicy.FUTURE_TTL_MS - 1,
    "2026-08-25"), true);
  assert.equal(calendarCachePolicy.isFresh(future, 1000 + calendarCachePolicy.FUTURE_TTL_MS,
    "2026-08-25"), false);
});

test("persistent calendar day files are normalized, bounded, and restart-readable", () => {
  const fixture = readCalendarDiskCacheFixture();
  const entry = calendarDiskCachePolicy.createDay(
    fixture.valid.leagueId, fixture.valid.dateKey, [fixture.malformedProviderFields],
    fixture.valid.updatedAtMs);
  assert.equal(entry.cacheVersion, calendarDiskCachePolicy.CACHE_VERSION);
  assert.equal(entry.games.length, 1);
  assert.equal(Object.prototype.hasOwnProperty.call(entry.games[0], "rawResponse"), false);
  const raw = JSON.stringify(entry);
  const restored = calendarDiskCachePolicy.parseDayText(
    raw, "nhl", fixture.valid.dateKey, fixture.today);
  assert.equal(restored.games[0].id, "nhl:cached");
  assert.equal(calendarDiskCachePolicy.fileName("NHL", fixture.valid.dateKey),
    "nhl:2026-08-25.json");
  assert.equal(calendarDiskCachePolicy.inWindow("2026-07-26", fixture.today), true);
  assert.equal(calendarDiskCachePolicy.inWindow("2026-07-25", fixture.today), false);
  const retention = fixture.retentionAdmission;
  assert.ok(calendarDiskCachePolicy.createRetainedDay("nhl", retention.pastEdge,
    [], 1, fixture.today));
  assert.ok(calendarDiskCachePolicy.createRetainedDay("nhl", retention.futureEdge,
    [], 1, fixture.today));
  assert.equal(calendarDiskCachePolicy.createRetainedDay("nhl", retention.pastOutside,
    [], 1, fixture.today), null);
  assert.equal(calendarDiskCachePolicy.createRetainedDay("nhl", retention.futureOutside,
    [], 1, fixture.today), null);
  const old = calendarDiskCachePolicy.createDay("nhl", "2026-07-25", [], 20);
  const current = calendarDiskCachePolicy.createDay("nhl", fixture.today, [], 10);
  const kept = calendarDiskCachePolicy.prune({
    [calendarDiskCachePolicy.key("nhl", old.dateKey)]: old,
    [calendarDiskCachePolicy.key("nhl", current.dateKey)]: current
  }, fixture.today);
  assert.deepEqual(Object.keys(kept), ["nhl:2026-08-25"]);
  const mlb = calendarDiskCachePolicy.createDay("mlb", fixture.today, [], 11);
  assert.deepEqual(calendarDiskCachePolicy.manifest({
    [calendarDiskCachePolicy.key("nhl", current.dateKey)]: current,
    [calendarDiskCachePolicy.key("mlb", mlb.dateKey)]: mlb
  }, fixture.today), fixture.manifest);

  const coverageFixture = fixture.rehydrationCoverage;
  const partialEntries = {
    "nhl:2026-08-24": calendarDiskCachePolicy.createDay("nhl", "2026-08-24", [], 1),
    "nhl:2026-08-25": current,
    "nfl:2026-08-24": calendarDiskCachePolicy.createDay("nfl", "2026-08-24", [], 1)
  };
  const partialCoverage = calendarDiskCachePolicy.coverage(partialEntries,
    coverageFixture.leagueIds, coverageFixture.dateKeys, fixture.today);
  assert.deepEqual(partialCoverage, {
    leagueCount: coverageFixture.retainedLeagueCount,
    dateCount: coverageFixture.retainedDateCount,
    requiredCount: coverageFixture.requiredCount,
    availableCount: 3,
    missingCount: 3,
    needsHydration: true
  });
  const completeEntries = Object.assign({}, partialEntries, {
    "nhl:2026-08-26": calendarDiskCachePolicy.createDay("nhl", "2026-08-26", [], 1),
    "nfl:2026-08-25": calendarDiskCachePolicy.createDay("nfl", "2026-08-25", [], 1),
    "nfl:2026-08-26": calendarDiskCachePolicy.createDay("nfl", "2026-08-26", [], 1)
  });
  assert.equal(calendarDiskCachePolicy.coverage(completeEntries,
    coverageFixture.leagueIds, coverageFixture.dateKeys, fixture.today).needsHydration, false);
  assert.equal(calendarDiskCachePolicy.coverage({}, [], coverageFixture.dateKeys,
    fixture.today).needsHydration, false);
  assert.equal(calendarDiskCachePolicy.shouldRequestRange(partialCoverage, true), true);
  assert.equal(calendarDiskCachePolicy.shouldRequestRange(partialCoverage, false), false);
  assert.equal(calendarDiskCachePolicy.shouldRequestRange({needsHydration: false}, true), false);
  assert.equal(calendarDiskCachePolicy.shouldRequestRange(null, true), false);
});

test("calendar rehydration plans only uncached days in the rolling window", () => {
  const fixture = readCalendarDiskCacheFixture().windowHydration;
  const windowKeys = calendarDiskCachePolicy.windowDateKeys(fixture.today);
  assert.equal(windowKeys.length, fixture.windowCount);
  assert.equal(windowKeys[0], fixture.windowStart);
  assert.equal(windowKeys.at(-1), fixture.windowEnd);
  assert.equal(calendarDiskCachePolicy.windowDateKeys("not-a-date").length, 0);

  const monthKeys = calendarModel.monthDateKeys(fixture.monthKey);
  assert.equal(monthKeys.includes(fixture.outsideMonth[0]), false);
  assert.equal(monthKeys.includes(fixture.outsideMonth[1]), false);
  const monthEntries = {};
  monthKeys.forEach((dateKey) => {
    const entry = calendarDiskCachePolicy.createDay("nhl", dateKey, [], 1);
    if (entry) monthEntries[calendarDiskCachePolicy.key("nhl", dateKey)] = entry;
  });
  const monthCoverage = calendarDiskCachePolicy.coverage(monthEntries, ["nhl"],
    monthKeys, fixture.today);
  assert.equal(monthCoverage.needsHydration, false);
  const windowCoverage = calendarDiskCachePolicy.coverage(monthEntries, ["nhl"],
    windowKeys, fixture.today);
  assert.equal(windowCoverage.needsHydration, true);
  assert.deepEqual(calendarDiskCachePolicy.missingDateKeys(monthEntries, "nhl",
    windowKeys, fixture.today).slice(0, 1), [fixture.outsideMonth[0]]);
  assert.equal(calendarDiskCachePolicy.missingDateKeys(monthEntries, "nhl",
    windowKeys, fixture.today).at(-1), fixture.outsideMonth[2]);

  const ranges = calendarDiskCachePolicy.hydrationRanges(monthEntries, ["nhl", "NHL"],
    windowKeys, fixture.today, chunkPolicy.MAX_RANGE_DAYS);
  assert.deepEqual(ranges, [
    {leagueId: "nhl", startDate: fixture.outsideMonth[0], endDate: fixture.outsideMonth[0]},
    {leagueId: "nhl", startDate: fixture.outsideMonth[1], endDate: fixture.outsideMonth[2]}
  ]);
  const emptyRanges = calendarDiskCachePolicy.hydrationRanges({}, ["nhl"],
    windowKeys, fixture.today, chunkPolicy.MAX_RANGE_DAYS);
  assert.equal(emptyRanges.length, 2);
  assert.deepEqual(emptyRanges[0], {
    leagueId: "nhl", startDate: fixture.windowStart, endDate: fixture.splitEnd
  });
  assert.deepEqual(emptyRanges[1], {
    leagueId: "nhl", startDate: fixture.splitNext, endDate: fixture.windowEnd
  });
  assert.deepEqual(calendarDiskCachePolicy.hydrationRanges(monthEntries, ["nhl"],
    monthKeys, fixture.today, chunkPolicy.MAX_RANGE_DAYS), []);
  emptyRanges.forEach((range) => {
    const plan = chunkPolicy.plan("espn-nfl", range.startDate, range.endDate);
    assert.equal(plan.kind, "plan");
    assert.equal(plan.requestCount <= chunkPolicy.MAX_REQUESTS, true);
  });

  const qmlContext = {};
  vm.runInNewContext(readSource("model/CalendarDiskCachePolicy.js"), qmlContext);
  const qmlWindow = qmlContext.windowDateKeys(fixture.today);
  assert.equal(qmlWindow.length, fixture.windowCount);
  assert.equal(qmlWindow[0], fixture.windowStart);
  assert.equal(qmlWindow.at(-1), fixture.windowEnd);
});

test("settings watcher cannot bypass bounded helper content I/O", () => {
  const source = readSource("services/SettingsStore.qml");
  const watcher = source.match(/\bFileView\s*\{([^{}]*)\}/);
  assert.ok(watcher, "one metadata-only FileView remains for external changes");
  assert.equal((source.match(/\bFileView\s*\{/g) || []).length, 1);
  assert.match(watcher[1], /\bpreload:\s*false\b/);
  assert.match(watcher[1], /\bwatchChanges:\s*!root\.shuttingDown\b/);
  assert.match(watcher[1], /onFileChanged:\s*root\.reloadSettings\(\)/);
  // FileView's blocking properties do not prohibit I/O. Content access and
  // adapters must stay out of this watcher, including future call sites.
  assert.doesNotMatch(watcher[1], /\b(?:blockLoading|blockAllReads|blockWrites|adapter)\s*:/);
  assert.doesNotMatch(source, /\bsettingsFile\s*(?:\.|\[)/);
  assert.match(source, /function reloadSettings\(\)\s*\{\s*root\.startHelperRead\(\)/);
});

test("persistent calendar cache is a separate sequential descriptor-helper owner", () => {
  const source = readSource("services/CalendarDiskCache.qml");
  const fetchService = readSource("services/FetchService.qml");
  assert.match(source, /readonly property string cacheRoot/);
  assert.match(source, /CachePolicy\.prune/);
  assert.match(source, /CachePolicy\.parseDayText/);
  assert.match(source, /CachePolicy\.manifest/);
  assert.match(source, /calendar-cache-helper\.py/);
  assert.match(source, /\["\/usr\/bin\/python3", "-I", "-S", root\.helperPath, operation, name\]/);
  assert.match(source, /stdinEnabled: true/);
  assert.equal(source.includes("FileView"), false);
  assert.equal(source.includes('"/usr/bin/rm"'), false);
  assert.match(source, /function persistStates\(states\)/);
  assert.match(source, /CachePolicy\.createRetainedDay\(state\.leagueId, day\.dateKey,/);
  assert.match(source, /function coverageFor\(leagueIds, dateKeys\)/);
  assert.match(source, /function windowDateKeys\(\)/);
  assert.match(source, /function hydrationRanges\(leagueIds, dateKeys, maxRangeDays\)/);
  assert.match(source, /function shouldRequestMonth\(leagueIds, dateKeys\)/);
  assert.match(source, /CachePolicy\.shouldRequestRange/);
  assert.equal((source.match(/Qt\.callLater\([^\n]*root\.readNext/g) || []).length, 2);
  assert.equal((source.match(/\bProcess\s*\{/g) || []).length, 1);
  assert.match(fetchService, /CalendarDiskCache \{ id: calendarDiskCache \}/);
  assert.match(fetchService, /function refreshCalendarStates\(persist\)/);
  assert.match(fetchService, /if \(persist === true\) calendarDiskCache\.persistStates/);
  assert.match(fetchService, /function calendarProjectionActive\(\)/);
  assert.equal(fetchService.includes("root.calendarStates = root.buildCalendarStates()\n    calendarDiskCache.persistStates"), false);
  assert.match(fetchService, /calendarDiskCache\.coverageFor/);
  assert.equal(fetchService.includes("calendarDiskCache.*curl"), false);
});

test("C3 schedule owner hydrates eligible leagues through bounded range chunks", () => {
  const source = readSource("services/CalendarFetch.qml");
  assert.match(source, /function leagueCovered\(leagueId, dates\)/);
  assert.match(source, /if \(root\.leagueCovered\(leagueId, dates\)\) return/);
  assert.match(source, /property var diskCache/);
  assert.match(source, /function beginWindowHydration\(requested\)/);
  assert.match(source, /function appendPlanWindows\(leagueId, monthKey, startDate, endDate\)/);
  assert.match(source, /ChunkPolicy\.plan\(providerId, startDate, endDate\)/);
  assert.match(source, /root\.diskCache\.hydrationRanges/);
  assert.match(source, /window\.monthStart !== root\.activeRangeStart/);
  assert.match(source, /ChunkPolicy\.planRolling\("nhl"/);
  assert.match(source, /EspnProvider\.buildNextGamesUrl/);
  assert.match(source, /EspnProvider\.parseCalendarRangeResponse/);
  assert.match(source, /function snapshotFor\(leagueId\)/);
  assert.match(source, /property var enabledLeagues/);
  assert.equal(source.includes('if (leagueId === "mlb")'), false);
  assert.match(source, /calendarCacheReady/);
  assert.match(source, /ChunkPolicy\.ROLLING_INTERVAL_MS/);
  assert.match(source, /root\.backgroundIndex/);
  assert.match(source, /root\.planWindows = \[plan\.windows\[index\]\]/);
  assert.match(source, /CalendarCachePolicy\.MAX_CACHE_WINDOWS/);
  assert.match(source, /root\.generation\+\+/);
  assert.match(source, /requestGeneration !== root\.activeGeneration/);
  assert.match(source, /provider-transport-helper\.py/);
  assert.match(source, /\/usr\/bin\/python3/);
  assert.equal((source.match(/\bProcess\s*\{/g) || []).length, 1);
  assert.equal((source.match(/\bTimer\s*\{/g) || []).length, 1);
  assert.equal(source.includes("Notification"), false);
  const fetchService = readSource("services/FetchService.qml");
  assert.match(fetchService, /CalendarCachePolicy\.mergeState/);
  assert.match(fetchService, /requestCalendarMonth/);
  assert.match(fetchService, /diskCache: calendarDiskCache/);
  assert.match(fetchService, /if \(!requested \|\| !root\.monthNeedsHydration\(requested\)\) return false/);
  assert.match(fetchService, /calendarFetch\.snapshotFor\(state\.leagueId\)/);
  assert.match(fetchService, /function maybeStartCalendarRehydration\(\)/);
  assert.match(fetchService, /calendarDiskCache\.windowDateKeys\(\)/);
  assert.match(fetchService, /calendarFetch\.requestRehydration\(monthKey\)/);
  assert.match(fetchService, /property int calendarStatesRevision/);
  assert.match(fetchService, /root\.calendarStatesRevision\+\+/);
  assert.match(fetchService, /readonly property bool calendarCacheReady/);
  assert.match(fetchService, /property string rehydrationAttemptedKey/);
  assert.match(source, /function requestRehydration\(monthKey\)/);
  assert.match(source, /property string rehydrationStatus/);
  assert.match(source, /root\.planKind === "rehydration"/);
  assert.match(source, /Closing the view must not kill a one-time startup rehydration/);
  const panel = readSource("Panel.qml");
  const monthCalendar = readSource("components/MonthCalendar.qml");
  assert.match(panel, /root\.fetchService\.refreshCalendarStates\(false\)/);
  assert.match(panel, /calendarStatesRevision:/);
  assert.match(panel, /calendarCacheLoading:/);
  assert.match(monthCalendar, /Loading saved calendar/);
  assert.match(panel, /calendarRehydrating/);
  assert.match(panel, /rehydrationCompleted:/);
  assert.match(monthCalendar, /Rehydrating calendar/);
  assert.match(monthCalendar, /Calendar refresh incomplete/);
  assert.match(monthCalendar, /return root\.calendarCacheLoading \|\| root\.rehydrating \? "Loading…"/);
});

test("calendar open uses retained coverage instead of refetching a complete month", () => {
  const diskPolicy = {};
  vm.runInNewContext(readSource("model/CalendarDiskCachePolicy.js"), diskPolicy);
  assert.equal(diskPolicy.shouldRequestRange({needsHydration: true}, true), true);
  assert.equal(diskPolicy.shouldRequestRange({needsHydration: true}, false), false);
  assert.equal(diskPolicy.shouldRequestRange({needsHydration: false}, true), false);
  const fetchService = readSource("services/FetchService.qml");
  const calendarFetch = readSource("services/CalendarFetch.qml");
  const monthCalendar = readSource("components/MonthCalendar.qml");
  const panel = readSource("Panel.qml");
  assert.match(fetchService, /function monthNeedsHydration\(monthKey\)/);
  assert.match(fetchService, /calendarDiskCache\.shouldRequestMonth\(leagues, dates\)/);
  assert.match(fetchService, /if \(calendarFetch\.rehydrating && calendarFetch\.rehydrationMonthKey === requested\)/);
  assert.match(fetchService, /root\.requestCalendarMonth\(monthKey\)/);
  assert.match(fetchService, /if \(persist === true\) calendarDiskCache\.persistStates/);
  assert.match(fetchService, /function calendarProjectionActive\(\)/);
  assert.match(fetchService, /if \(root\.calendarOpen\) root\.refreshCalendarStates\(false\)/);
  assert.match(calendarFetch, /function leagueCovered\(leagueId, dates\)/);
  assert.match(calendarFetch, /if \(root\.leagueCovered\(leagueId, dates\)\) return/);
  assert.equal(calendarCachePolicy.MAX_CACHE_WINDOWS >= 15, true);
  assert.match(monthCalendar, /model: root\.weekRowCount/);
  assert.match(monthCalendar, /required property int index/);
  assert.match(monthCalendar, /monthKey === root\.positionedMonthKey/);
  assert.match(panel, /readonly property var calendarState: !root\.calendarOpen/);
  assert.match(panel, /readonly property var calendarPages: !root\.calendarOpen \? \[\]/);
});

test("C5 NHL rolling plan is bounded and unsupported leagues stay rejected", () => {
  const plan = chunkPolicy.planRolling("nhl", "2026-08-25");
  assert.equal(plan.kind, "plan");
  assert.equal(plan.startDate, "2026-08-25");
  assert.equal(plan.endDate, "2026-09-23");
  assert.equal(plan.requestCount, 5);
  assert.equal(plan.maxConcurrency, chunkPolicy.MAX_CONCURRENCY);
  assert.equal(plan.windows[0].spanDays, 7);
  assert.equal(plan.windows.at(-1).spanDays, 2);
  assert.equal(chunkPolicy.ROLLING_DAYS, 30);
  assert.equal(chunkPolicy.ROLLING_INTERVAL_MS, 15 * 60 * 1000);
  assert.equal(chunkPolicy.planRolling("espn-nfl", "2026-08-25").reason,
    "unsupported-background-provider");
  assert.equal(chunkPolicy.planRolling("espn-ncaab", "2026-08-25").reason,
    "unsupported-background-provider");
});

test("LeagueFetch admits through the fallback chain without new fetch ownership", () => {
  const leagueFetch = readSource("services/LeagueFetch.qml");
  assert.match(leagueFetch,
    /import "\.\.\/model\/ProviderFallbackPolicy\.js" as ProviderFallbackPolicy/);
  assert.match(leagueFetch,
    /import "\.\.\/providers\/LeagueCatalog\.js" as LeagueCatalog/);
  assert.match(leagueFetch,
    /import "\.\.\/providers\/MlbStatsProvider\.js" as MlbStatsProvider/);
  assert.match(leagueFetch, /LeagueCatalog\.providerChain\(root\.leagueId\)/);
  assert.match(leagueFetch, /providerId === "mlb-stats".*MlbStatsProvider\.buildScoreUrl/s);
  assert.match(leagueFetch, /requestProviderId === "mlb-stats".*MlbStatsProvider\.parseScoreResponse/s);
  assert.match(leagueFetch, /ProviderFallbackPolicy\.evaluate\(/);
  assert.match(leagueFetch, /ProviderFallbackPolicy\.recordFailure\(/);
  assert.match(leagueFetch, /ProviderFallbackPolicy\.recordSuccess\(/);
  assert.match(leagueFetch, /function blockForProviderCooldown\(/);
  assert.match(leagueFetch, /function cooldownRetryDelayMs\(/);
  assert.match(leagueFetch, /PollPolicy\.RETRY_MAX_INTERVAL_MS/);
  assert.match(leagueFetch, /property var providerHealth: \(\{\}\)/);
  assert.match(leagueFetch, /property string activeProviderId: ""/);

  // The wiring adds no process, timer, or provider parsing: still exactly two
  // Process objects and two fixed helper command arrays.
  assert.equal((leagueFetch.match(/\bProcess\s*\{/g) || []).length, 2);
  assert.equal((leagueFetch.match(/\bTimer\s*\{/g) || []).length, 0);
  assert.equal((leagueFetch.match(/\/usr\/bin\/python3/g) || []).length, 2);
  assert.equal((leagueFetch.match(/JSON\.parse/g) || []).length, 2);
});

test("source links, logos, aggregate updates, and favorite checks stay bounded", () => {
  const sourceButton = readSource("components/SourceLinkButton.qml");
  assert.match(sourceButton, /ProviderUrlPolicy\.safeGameUrl\(root\.sourceUrl\)/);

  const espn = readSource("providers/EspnProvider.js");
  assert.equal(espn.includes("var href = safeUrl(links[i].href);"), false);
  assert.match(espn, /function teamLink\(team\)[\s\S]*?safeGameUrl\(links\[i\]\.href\)/);

  const gameRow = readSource("components/GameRow.qml");
  assert.equal((gameRow.match(/sourceSize:/g) || []).length >= 1, true);
  assert.equal((gameRow.match(/cache: true/g) || []).length >= 1, true);
  assert.match(gameRow, /team: root\.game\.awayTeam/);
  assert.match(readSource("components/TeamScheduleLink.qml"), /textFormat: Text\.PlainText/);
  assert.match(gameRow, /team: root\.game\.homeTeam/);
  assert.match(gameRow, /id: detailText[\s\S]*?textFormat: Text\.PlainText/);

  const strip = readSource("components/TicketStrip.qml");
  assert.equal((strip.match(/textFormat: Text\.PlainText/g) || []).length >= 5, true);

  const fetchService = readSource("services/FetchService.qml");
  assert.match(fetchService, /property bool aggregateUpdatePending/);
  assert.match(fetchService, /function requestAggregateUpdate\(\)/);
  assert.match(fetchService, /function onGamesChanged\(\) \{ root\.requestAggregateUpdate\(\) \}/);

  const favorites = require("../model/FavoritePresentation.js");
  assert.equal(typeof favorites.isFavoriteGameNormalized, "function");
  var normed = favorites.normalizeFavoriteIds(["NHL:123", "nfl:456"]);
  assert.deepEqual(normed, ["nhl:123", "nfl:456"]);
  assert.equal(favorites.isFavoriteGameNormalized({awayTeam: {id: "nhl:123"}, homeTeam: {id: "nhl:999"}}, normed), true);
  assert.equal(favorites.isFavoriteGameNormalized({awayTeam: {id: "nhl:111"}, homeTeam: {id: "nhl:999"}}, normed), false);
  var ordered = favorites.orderGames([
    {id: "nhl:2", status: "final", startTime: "2026-09-05T19:00:00.000Z", awayTeam: {id: "nhl:111"}, homeTeam: {id: "nhl:999"}},
    {id: "nhl:1", status: "live", startTime: "2026-09-05T19:00:00.000Z", awayTeam: {id: "nhl:123"}, homeTeam: {id: "nhl:999"}}
  ], ["nhl:123"]);
  assert.deepEqual(ordered.map((game) => game.id), ["nhl:1", "nhl:2"]);

  const panel = readSource("Panel.qml");
  assert.equal(panel.includes("borderSpec: Border.none()"), false);
});

test("open details track exact game identity and retain truthful failure snapshots", () => {
  const fixture = JSON.parse(readSource("fixtures/presentation/game-detail-state.json"));
  fixture.cases.forEach((sample) => {
    const selection = {game: fixture.games[sample.selectionGame], dateKey: fixture.dateKey,
      lastSuccessAt: "selectionLastSuccessAt" in sample ? sample.selectionLastSuccessAt : fixture.lastSuccessAt};
    const states = sample.states.map((state) => {
      const next = {...state, games: state.gameKeys.map((key) => fixture.games[key])};
      delete next.gameKeys;
      return next;
    });
    const before = JSON.stringify({selection, states});
    const result = gameDetailState.resolve(selection, states,
      sample.selectedDateKey || fixture.dateKey, Date.parse(sample.now || fixture.now));
    assert.equal(result.game, fixture.games[sample.expected.game], sample.name);
    for (const key of ["stale", "missing", "loading", "message"]) {
      assert.equal(result[key], sample.expected[key], sample.name + ": " + key);
    }
    if ("lastSuccessAt" in sample.expected)
      assert.equal(result.lastSuccessAt, sample.expected.lastSuccessAt, sample.name);
    assert.equal(JSON.stringify({selection, states}), before, "projection changed its inputs");
  });
});

test("schedule details keep the listed matchup and accept only current game updates", () => {
  const game = {id: "nhl:agenda-detail", league: "nhl", isValid: true, status: "scheduled"};
  const now = Date.parse("2026-11-24T21:07:00Z");
  const selection = {game, dateKey: "2026-11-24", lastSuccessAt: "2026-11-24T21:00:00Z",
    scheduleSource: {stale: false}};
  const live = {...game, status: "live", awayScore: 1, homeScore: 0};
  const scores = [{leagueId: game.league, hasData: true, games: [live], lastSuccessAt: "2026-11-24T21:05:00Z"}];

  const differentDay = gameDetailState.resolve(selection, scores, "2026-11-28", now);
  assert.equal(differentDay.game, game);
  assert.equal(differentDay.stale, false);
  assert.equal(differentDay.missing, false);
  assert.equal(gameDetailState.resolve(selection, scores, selection.dateKey, now).game, live);
  assert.equal(gameDetailState.resolve(selection, [{...scores[0], lastSuccessAt: "2026-11-24T20:59:00Z"}],
    selection.dateKey, now).game, game);

  const result = {...live, status: "final", homeScore: 2};
  assert.equal(gameDetailState.resolve({...selection, game: result}, scores, selection.dateKey, now).game, result);
  const retained = gameDetailState.resolve({...selection, scheduleSource: {stale: true}}, [], selection.dateKey, now);
  assert.equal(retained.game, game);
  assert.equal(retained.message, "Showing retained schedule data");
  assert.equal(retained.stale, true);
  assert.equal(retained.missing, false);
});

test("standings states retain tables and expose only available retry actions", () => {
  const fixture = JSON.parse(readSource("fixtures/presentation/standings-states.json"));
  fixture.cases.forEach((sample) => {
    const before = JSON.stringify(sample.state);
    const rows = standingsRows.flatten(sample.state, []);
    assert.deepEqual(rows.map((row) => row.kind), sample.kinds, sample.name);
    const status = rows.find((row) => row.kind === "standings-status");
    assert.equal(Boolean(status && status.action && status.action.enabled), sample.retry, sample.name);
    assert.equal(JSON.stringify(sample.state), before, "projection changed its input");
  });
});

// Focused UI policies run under the standard deterministic acceptance command.
// Each suite also remains directly runnable during isolated development.
for (const suite of ["test-following-presentation.js", "test-navigation-context.js",
    "test-notice-presentation.js", "test-ticket-model.js", "test-ui-contrast.js", "test-agenda-presentation.js",
    "test-settings-preservation.js", "test-action-feedback.js", "test-score-change-presentation.js",
    "test-shortcut-presentation.js", "test-game-outcome-presentation.js", "test-broadcasts.js", "test-notification-delivery.js",
    "test-transport-outcome.js"]) {
  require(path.join(__dirname, suite));
}

process.stdout.write("M2.1, M2.2, M3.1, M3.2, M3.3, M4.1, M4.2, M4.3, M5.1, M5.2, M5.3, M6.1, M6.2, M6.3, M10.1, M10.2, M10.3, and M10.4 JavaScript fixtures passed.\n");
