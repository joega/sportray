var Legacy = typeof require === "function" ? require("./FavoriteIdentity.js") : null;
var SCHEMA_VERSION = 3;
var MIN_SUPPORTED_SCHEMA_VERSION = 1;
var MAX_ENABLED_LEAGUES = 8;
var MAX_FOLLOWED_LEAGUES = 8;
var MAX_FAVORITE_TEAM_IDS = 32;
var MAX_ID_LENGTH = 64;
var PREGAME_REMINDER_LEAD_OPTIONS = [15, 30, 60];
var DEFAULT_PREGAME_REMINDER_LEAD_MINUTES = 30;

// The default remains NHL-only. Supported and expanded league IDs are admitted
// here so the picker can persist them without exposing provider-shaped data.
var ALLOWED_LEAGUE_IDS = ["nhl", "nfl", "mlb", "nba", "college-football", "eng.1", "usa.1",
  "mens-college-basketball"];

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isFutureSchema(value) {
  return isPlainObject(value)
    && typeof value.schemaVersion === "number"
    && value.schemaVersion > SCHEMA_VERSION;
}

function createDefaults() {
  return {
    schemaVersion: SCHEMA_VERSION,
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
  };
}

function addUniqueBounded(out, value, max, predicate) {
  if (out.length >= max || typeof value !== "string") return;
  var normalized = value.trim().toLowerCase();
  if (!normalized || normalized.length > MAX_ID_LENGTH || !predicate(normalized)) return;
  if (out.indexOf(normalized) === -1) out.push(normalized);
}

function normalizeEnabledLeagues(value) {
  if (!Array.isArray(value)) return null;
  var out = [];
  for (var i = 0; i < value.length; i++) {
    addUniqueBounded(out, value[i], MAX_ENABLED_LEAGUES, function(id) {
      return ALLOWED_LEAGUE_IDS.indexOf(id) !== -1;
    });
  }
  return out;
}

function normalizeFavoriteTeamIds(value) {
  if (!Array.isArray(value)) return null;
  var out = [];
  for (var i = 0; i < value.length; i++) {
    addUniqueBounded(out, value[i], MAX_FAVORITE_TEAM_IDS, function(id) {
      if (!/^[a-z0-9.-]{1,24}:[a-z0-9-]{1,32}$/.test(id)) return false;
      return ALLOWED_LEAGUE_IDS.indexOf(id.slice(0, id.indexOf(":"))) !== -1;
    });
  }
  return out;
}

function normalizeFollowedLeagueIds(value, enabledLeagues) {
  if (!Array.isArray(value)) return null;
  var enabled = Array.isArray(enabledLeagues) ? enabledLeagues : [];
  var out = [];
  for (var i = 0; i < value.length; i++) {
    addUniqueBounded(out, value[i], MAX_FOLLOWED_LEAGUES, function(id) {
      return ALLOWED_LEAGUE_IDS.indexOf(id) !== -1 && enabled.indexOf(id) !== -1;
    });
  }
  return out;
}

function normalizedSnoozeUntil(value) {
  return Number.isInteger(value) && value > 0 && value <= 8640000000000000 ? value : 0;
}

function notificationSnoozeUntil(settings) {
  var notifications = isPlainObject(settings) ? settings.notifications : null;
  return isPlainObject(notifications) ? normalizedSnoozeUntil(notifications.snoozedUntilMs) : 0;
}

function pregameReminderLeadMinutes(settings) {
  var notifications = isPlainObject(settings) ? settings.notifications : null;
  var minutes = isPlainObject(notifications) ? notifications.pregameReminderLeadMinutes : undefined;
  return PREGAME_REMINDER_LEAD_OPTIONS.indexOf(minutes) !== -1
    ? minutes : DEFAULT_PREGAME_REMINDER_LEAD_MINUTES;
}

function normalizeNotifications(value) {
  if (!isPlainObject(value)) return null;
  var defaults = createDefaults().notifications;
  var out = {};
  var keys = ["enabled", "gameStart", "scoreChange", "gameFinal", "pregameReminder", "closeGame"];
  for (var i = 0; i < keys.length; i++) {
    var key = keys[i];
    out[key] = typeof value[key] === "boolean" ? value[key] : defaults[key];
  }
  var snoozedUntilMs = normalizedSnoozeUntil(value.snoozedUntilMs);
  if (snoozedUntilMs) out.snoozedUntilMs = snoozedUntilMs;
  var leadMinutes = pregameReminderLeadMinutes({notifications: value});
  if (leadMinutes !== DEFAULT_PREGAME_REMINDER_LEAD_MINUTES) out.pregameReminderLeadMinutes = leadMinutes;
  return out;
}

function normalizeTicker(value) {
  var defaults = createDefaults().ticker;
  if (!isPlainObject(value)) return null;
  return {
    enabled: typeof value.enabled === "boolean" ? value.enabled : defaults.enabled,
    position: ["top", "bottom"].indexOf(value.position) !== -1 ? value.position : defaults.position,
    speed: ["slow", "normal", "fast"].indexOf(value.speed) !== -1 ? value.speed : defaults.speed
  };
}

function normalizeSettings(value, identityApi) {
  var out = createDefaults();
  var invalidFields = [];
  var missingFields = [];

  if (!isPlainObject(value)) {
    return {
      settings: out,
      invalidFields: ["root"],
      missingFields: [],
      unknownFields: [],
      changed: true
    };
  }

  var enabledLeagues = normalizeEnabledLeagues(value.enabledLeagues);
  if (enabledLeagues === null) {
    if (value.enabledLeagues === undefined) missingFields.push("enabledLeagues");
    else invalidFields.push("enabledLeagues");
  } else {
    out.enabledLeagues = enabledLeagues;
  }

  var favoriteTeamIds = normalizeFavoriteTeamIds(value.favoriteTeamIds);
  if (favoriteTeamIds === null) {
    if (value.favoriteTeamIds === undefined) missingFields.push("favoriteTeamIds");
    else invalidFields.push("favoriteTeamIds");
  } else {
    out.favoriteTeamIds = favoriteTeamIds;
  }

  if (value.favoriteTeamReviewIds !== undefined) {
    var reviewIds = normalizeFavoriteTeamIds(value.favoriteTeamReviewIds);
    var Identity = identityApi || Legacy;
    if (reviewIds === null) invalidFields.push("favoriteTeamReviewIds");
    else out.favoriteTeamReviewIds = Identity ? reviewIds.filter(Identity.needsReview) : reviewIds;
  }

  var followedLeagueIds = normalizeFollowedLeagueIds(value.followedLeagueIds, out.enabledLeagues);
  if (followedLeagueIds === null) {
    if (value.followedLeagueIds === undefined) missingFields.push("followedLeagueIds");
    else invalidFields.push("followedLeagueIds");
  } else {
    out.followedLeagueIds = followedLeagueIds;
  }

  var notifications = normalizeNotifications(value.notifications);
  if (notifications === null) {
    if (value.notifications === undefined) missingFields.push("notifications");
    else invalidFields.push("notifications");
  } else {
    out.notifications = notifications;
    var notificationKeys = ["enabled", "gameStart", "scoreChange", "gameFinal", "pregameReminder", "closeGame"];
    for (var i = 0; i < notificationKeys.length; i++) {
      var notificationKey = notificationKeys[i];
      if (value.notifications[notificationKey] === undefined)
        missingFields.push("notifications." + notificationKey);
      else if (typeof value.notifications[notificationKey] !== "boolean")
        invalidFields.push("notifications." + notificationKey);
    }
    if (value.notifications.snoozedUntilMs !== undefined && !notifications.snoozedUntilMs)
      invalidFields.push("notifications.snoozedUntilMs");
    var leadMinutes = value.notifications.pregameReminderLeadMinutes;
    if (leadMinutes !== undefined && PREGAME_REMINDER_LEAD_OPTIONS.indexOf(leadMinutes) === -1)
      invalidFields.push("notifications.pregameReminderLeadMinutes");
  }

  var ticker = value.ticker === undefined ? out.ticker : normalizeTicker(value.ticker);
  if (ticker === null) {
    invalidFields.push("ticker");
  } else {
    out.ticker = ticker;
    if (value.ticker !== undefined) {
      var tickerKeys = ["enabled", "position", "speed"];
      for (var j = 0; j < tickerKeys.length; j++) {
        if (value.ticker[tickerKeys[j]] === undefined) missingFields.push("ticker." + tickerKeys[j]);
      }
    }
  }

  // Older settings keep the display defaults. Persist only explicit opt-ins.
  ["hideBettingOdds", "spoilerMode"].forEach(function(key) {
    if (value[key] === true) out[key] = true;
    else if (value[key] !== undefined && value[key] !== false) invalidFields.push(key);
  });

  var knownFields = ["schemaVersion", "enabledLeagues", "followedLeagueIds", "favoriteTeamIds",
    "favoriteTeamReviewIds", "notifications", "ticker", "hideBettingOdds", "spoilerMode"];
  var unknownFields = [];
  for (var key in value) {
    if (knownFields.indexOf(key) === -1) unknownFields.push(key);
  }

  out.schemaVersion = SCHEMA_VERSION;
  return {
    settings: out,
    invalidFields: invalidFields,
    missingFields: missingFields,
    unknownFields: unknownFields,
    changed: invalidFields.length > 0 || missingFields.length > 0 || unknownFields.length > 0
      || JSON.stringify(value) !== JSON.stringify(out)
  };
}

function toggleFavoriteTeam(value, teamId) {
  var normalized = normalizeSettings(value).settings;
  if (typeof teamId !== "string") return normalized;

  var id = teamId.trim().toLowerCase();
  var favorites = normalized.favoriteTeamIds;
  var index = favorites.indexOf(id);
  if (index === -1) favorites.push(id);
  else favorites.splice(index, 1);

  normalized.favoriteTeamIds = normalizeFavoriteTeamIds(favorites);
  return normalized;
}

function moveFavoriteTeam(value, teamId, direction) {
  var normalized = normalizeSettings(value).settings;
  moveOrderedId(normalized.favoriteTeamIds, teamId, direction);
  return normalized;
}

function migrateLegacyFavorites(settings, identityApi) {
  var Identity = identityApi || Legacy;
  settings.favoriteTeamReviewIds = [];
  settings.favoriteTeamIds = settings.favoriteTeamIds.filter(function(id) {
    if (!Identity.needsReview(id)) return true;
    settings.favoriteTeamReviewIds.push(id);
    return false;
  });
}

function resolveFavoriteReview(value, legacyId, chosenId, identityApi) {
  var Identity = identityApi || Legacy;
  var normalized = normalizeSettings(value, Identity).settings;
  var index = normalized.favoriteTeamReviewIds.indexOf(legacyId);
  if (index === -1 || !Identity || (chosenId !== "" && Identity.choices(legacyId).indexOf(chosenId) === -1))
    return normalized;
  if (chosenId && normalized.favoriteTeamIds.indexOf(chosenId) === -1) {
    if (normalized.favoriteTeamIds.length === MAX_FAVORITE_TEAM_IDS) return normalized;
    normalized.favoriteTeamIds.push(chosenId);
  }
  normalized.favoriteTeamReviewIds.splice(index, 1);
  return normalized;
}

function toggleLeague(value, leagueId) {
  var normalized = normalizeSettings(value).settings;
  if (typeof leagueId !== "string") return normalized;

  var id = leagueId.trim().toLowerCase();
  if (ALLOWED_LEAGUE_IDS.indexOf(id) === -1) return normalized;

  var enabled = normalized.enabledLeagues;
  var index = enabled.indexOf(id);
  if (index === -1) enabled.push(id);
  else {
    enabled.splice(index, 1);
    normalized.followedLeagueIds = normalized.followedLeagueIds.filter(function(followedId) {
      return followedId !== id;
    });
  }

  return normalized;
}

function toggleFollowedLeague(value, leagueId) {
  var normalized = normalizeSettings(value).settings;
  if (typeof leagueId !== "string") return normalized;
  var id = leagueId.trim().toLowerCase();
  if (normalized.enabledLeagues.indexOf(id) === -1) return normalized;
  var followed = normalized.followedLeagueIds;
  var index = followed.indexOf(id);
  if (index === -1) followed.push(id);
  else followed.splice(index, 1);
  return normalized;
}

function moveFollowedLeague(value, leagueId, direction) {
  var normalized = normalizeSettings(value).settings;
  moveOrderedId(normalized.followedLeagueIds, leagueId, direction);
  return normalized;
}

function moveOrderedId(ids, value, direction) {
  var id = typeof value === "string" ? value.trim().toLowerCase() : "";
  var index = ids.indexOf(id);
  var delta = direction === "up" ? -1 : direction === "down" ? 1 : 0;
  var target = index + delta;
  if (index < 0 || delta === 0 || target < 0 || target >= ids.length) return;
  ids[index] = ids[target];
  ids[target] = id;
}

function toggleNotification(value, key) {
  var normalized = normalizeSettings(value).settings;
  var keys = ["enabled", "gameStart", "scoreChange", "gameFinal", "pregameReminder", "closeGame"];
  if (typeof key !== "string" || keys.indexOf(key) === -1) return normalized;

  normalized.notifications[key] = !normalized.notifications[key];
  return normalized;
}

function isSupportedSchema(version) {
  return Number.isInteger(version) && version >= MIN_SUPPORTED_SCHEMA_VERSION && version <= SCHEMA_VERSION;
}

function parseSettingsText(raw, identityApi) {
  var originalText = String(raw === undefined || raw === null ? "" : raw);
  var text = originalText.trim();
  if (!text) {
    return {
      settings: createDefaults(),
      status: "missing",
      recovered: true,
      needsWrite: true,
      error: null,
      preservedRawText: ""
    };
  }

  var value;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return {
      settings: createDefaults(),
      status: "invalid-json",
      recovered: true,
      needsWrite: true,
      error: String(error),
      preservedRawText: ""
    };
  }

  if (!isPlainObject(value)) {
    return {
      settings: createDefaults(),
      status: "invalid-root",
      recovered: true,
      needsWrite: true,
      error: "settings root must be an object",
      preservedRawText: ""
    };
  }

  if (!isSupportedSchema(value.schemaVersion)) {
    var preserveFuture = isFutureSchema(value);
    return {
      settings: createDefaults(),
      status: "unsupported-schema",
      recovered: true,
      needsWrite: !preserveFuture,
      error: "expected schema version " + MIN_SUPPORTED_SCHEMA_VERSION + " through " + SCHEMA_VERSION,
      preservedRawText: preserveFuture ? originalText : ""
    };
  }

  var normalized = normalizeSettings(value, identityApi);
  var recovered = normalized.invalidFields.length > 0 || normalized.missingFields.length > 0;
  var migrated = value.schemaVersion < SCHEMA_VERSION;
  if (migrated) migrateLegacyFavorites(normalized.settings, identityApi);
  return {
    settings: normalized.settings,
    status: migrated && !recovered ? "migrated" : (recovered ? "field-recovered" : (normalized.unknownFields.length ? "unknown-fields-dropped" : "valid")),
    recovered: recovered,
    needsWrite: normalized.changed || value.schemaVersion !== SCHEMA_VERSION,
    error: null,
    invalidFields: normalized.invalidFields,
    missingFields: normalized.missingFields,
    unknownFields: normalized.unknownFields,
    preservedRawText: ""
  };
}

var exported = {
  SCHEMA_VERSION: SCHEMA_VERSION,
  MAX_ENABLED_LEAGUES: MAX_ENABLED_LEAGUES,
  MAX_FOLLOWED_LEAGUES: MAX_FOLLOWED_LEAGUES,
  MAX_FAVORITE_TEAM_IDS: MAX_FAVORITE_TEAM_IDS,
  PREGAME_REMINDER_LEAD_OPTIONS: PREGAME_REMINDER_LEAD_OPTIONS,
  createDefaults: createDefaults,
  normalizeSettings: normalizeSettings,
  toggleFavoriteTeam: toggleFavoriteTeam,
  moveFavoriteTeam: moveFavoriteTeam,
  migrateLegacyFavorites: migrateLegacyFavorites,
  resolveFavoriteReview: resolveFavoriteReview,
  toggleLeague: toggleLeague,
  toggleFollowedLeague: toggleFollowedLeague,
  moveFollowedLeague: moveFollowedLeague,
  toggleNotification: toggleNotification,
  notificationSnoozeUntil: notificationSnoozeUntil,
  pregameReminderLeadMinutes: pregameReminderLeadMinutes,
  normalizeTicker: normalizeTicker,
  isSupportedSchema: isSupportedSchema,
  parseSettingsText: parseSettingsText
};

if (typeof module !== "undefined" && module.exports) module.exports = exported;
