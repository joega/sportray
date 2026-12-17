var SettingsModel = null;
var TransitionDedupe = null;
var WatchPolicy = null;
if (typeof require === "function") {
  SettingsModel = require("./SettingsModel.js");
  TransitionDedupe = require("./TransitionDedupe.js");
  WatchPolicy = require("./WatchPolicy.js");
}

var SCHEMA_VERSION = 3;
var SETTINGS_FIELDS = ["schemaVersion", "enabledLeagues", "followedLeagueIds", "favoriteTeamIds",
  "favoriteTeamReviewIds", "notifications", "teamNotifications", "ticker", "hideBettingOdds", "spoilerMode"];
var STATE_FIELDS = SETTINGS_FIELDS.concat(["transitionDedupe", "watchedGames"]);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isFutureSchema(value) {
  return isRecord(value)
    && typeof value.schemaVersion === "number"
    && value.schemaVersion > SCHEMA_VERSION;
}

function copySettingsFields(value) {
  var source = isRecord(value) ? value : {};
  var settings = {
    schemaVersion: source.schemaVersion,
    enabledLeagues: source.enabledLeagues,
    followedLeagueIds: source.followedLeagueIds,
    favoriteTeamIds: source.favoriteTeamIds,
    favoriteTeamReviewIds: source.favoriteTeamReviewIds,
    notifications: source.notifications,
    ticker: source.ticker
  };
  if (source.teamNotifications !== undefined) settings.teamNotifications = source.teamNotifications;
  if (source.hideBettingOdds !== undefined) settings.hideBettingOdds = source.hideBettingOdds;
  if (source.spoilerMode !== undefined) settings.spoilerMode = source.spoilerMode;
  return settings;
}

function settingsModule(value) {
  return value || SettingsModel;
}

function dedupeModule(value) {
  return value || TransitionDedupe;
}

function createState(settings, dedupeState, settingsApi, dedupeApi, currentTime, watchedGames, watchApi, identityApi) {
  var Settings = settingsModule(settingsApi);
  var Dedupe = dedupeModule(dedupeApi);
  var normalizedSettings = Settings.normalizeSettings(settings, identityApi).settings;
  var normalizedDedupe = Dedupe.normalizeState(dedupeState, currentTime).state;
  var Watches = watchApi || WatchPolicy;
  var normalizedWatches = Watches.normalizeWatches(watchedGames, currentTime).watches;
  return Object.assign(copySettingsFields(normalizedSettings), {
    schemaVersion: SCHEMA_VERSION,
    transitionDedupe: normalizedDedupe,
    watchedGames: normalizedWatches
  });
}

function parseStateText(raw, currentTime, settingsApi, dedupeApi, watchApi, identityApi) {
  var Settings = settingsModule(settingsApi);
  var Dedupe = dedupeModule(dedupeApi);
  var Watches = watchApi || WatchPolicy;
  var originalText = String(raw === undefined || raw === null ? "" : raw);
  var text = originalText.trim();
  if (!text) {
    var missing = createState(Settings.createDefaults(), Dedupe.createDefaults(), Settings, Dedupe, currentTime, [], Watches);
    return {
      settings: copySettingsFields(missing),
      transitionDedupe: missing.transitionDedupe,
      watchedGames: missing.watchedGames,
      status: "missing",
      recovered: true,
      needsWrite: true,
      unknownFields: [],
      preservedRawText: ""
    };
  }

  var value;
  try {
    value = JSON.parse(text);
  } catch (error) {
    var invalid = createState(Settings.createDefaults(), Dedupe.createDefaults(), Settings, Dedupe, currentTime, [], Watches);
    return {
      settings: copySettingsFields(invalid),
      transitionDedupe: invalid.transitionDedupe,
      watchedGames: invalid.watchedGames,
      status: "invalid-json",
      recovered: true,
      needsWrite: true,
      unknownFields: [],
      error: String(error),
      preservedRawText: ""
    };
  }

  if (!isRecord(value) || !Settings.isSupportedSchema(value.schemaVersion)) {
    var preserveFuture = isFutureSchema(value);
    var unsupported = createState(Settings.createDefaults(), Dedupe.createDefaults(), Settings, Dedupe, currentTime, [], Watches);
    return {
      settings: copySettingsFields(unsupported),
      transitionDedupe: unsupported.transitionDedupe,
      watchedGames: unsupported.watchedGames,
      status: "unsupported-schema",
      recovered: true,
      needsWrite: !preserveFuture,
      unknownFields: [],
      preservedRawText: preserveFuture ? originalText : ""
    };
  }

  var settingsResult = Settings.normalizeSettings(copySettingsFields(value), identityApi);
  var dedupeResult = Dedupe.normalizeState(value.transitionDedupe, currentTime);
  var watchResult = Watches.normalizeWatches(value.watchedGames, currentTime);
  var unknownFields = [];
  for (var key in value) {
    if (STATE_FIELDS.indexOf(key) === -1) unknownFields.push(key);
  }

  var migrated = value.schemaVersion < SCHEMA_VERSION;
  if (migrated) Settings.migrateLegacyFavorites(settingsResult.settings, identityApi);
  var state = createState(settingsResult.settings, dedupeResult.state, Settings, Dedupe, currentTime,
    watchResult.watches, Watches, identityApi);
  var recovered = settingsResult.invalidFields.length > 0
    || settingsResult.missingFields.length > 0 || dedupeResult.recovered || watchResult.recovered;
  var needsWrite = migrated || settingsResult.changed || dedupeResult.changed || watchResult.changed
    || unknownFields.length > 0;
  return {
    settings: copySettingsFields(state),
    transitionDedupe: state.transitionDedupe,
    watchedGames: state.watchedGames,
    status: migrated && !recovered ? "migrated" : (recovered ? "field-recovered" : (unknownFields.length ? "unknown-fields-dropped" : "valid")),
    recovered: recovered,
    needsWrite: needsWrite,
    invalidFields: settingsResult.invalidFields,
    missingFields: settingsResult.missingFields,
    unknownFields: unknownFields,
    error: null,
    preservedRawText: ""
  };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    SCHEMA_VERSION: SCHEMA_VERSION,
    createState: createState,
    parseStateText: parseStateText
  };
}
