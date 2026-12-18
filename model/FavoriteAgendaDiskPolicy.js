var VERSION = 1;
var MAX_WINDOWS = 8;
var MAX_ENTRIES = 256;
var FRESH_MS = 15 * 60 * 1000;
var RETAIN_MS = 7 * 24 * 60 * 60 * 1000;
// UTF-8 uses at most three bytes per UTF-16 code unit in serialized JSON.
var MAX_TEXT_CHARS = Math.floor(512 * 1024 / 3);

function teamId(value) {
  return typeof value === "string" && /^[a-z0-9.-]{1,24}:\d{1,32}$/.test(value);
}

function text(value, cap) {
  return typeof value === "string" && value.length <= cap && !/[\x00-\x1f\x7f]/.test(value)
    ? value : null;
}

function team(value, league) {
  if (!value || !teamId(value.id) || value.league !== league
      || typeof value.providerTeamId !== "string"
      || value.id !== league + ":" + value.providerTeamId) return null;
  return {id: value.id, league: league, providerTeamId: value.providerTeamId,
    name: text(value.name, 96), shortName: text(value.shortName, 64),
    abbreviation: text(value.abbreviation, 12), primaryColor: text(value.primaryColor, 7),
    logoUrl: text(value.logoUrl, 512)};
}

function number(value, cap) {
  return Number.isInteger(value) && value >= 0 && value <= cap ? value : null;
}

function gameFrom(entry, state, dates, games) {
  if (!entry || !dates.isDateKey(entry.dateKey) || entry.dateKey < state.coverageStart
      || entry.dateKey > state.coverageEnd || typeof entry.timeKnown !== "boolean") return null;
  var raw = entry.game;
  var league = state.teamId.split(":")[0];
  if (!raw || raw.isValid !== true || raw.league !== league
      || typeof raw.providerGameId !== "string" || !/^\d{1,32}$/.test(raw.providerGameId)
      || raw.id !== league + ":" + raw.providerGameId
      || ["scheduled", "live", "intermission", "final", "postponed", "unknown"].indexOf(raw.status) < 0) return null;
  var away = team(raw.awayTeam, league), home = team(raw.homeTeam, league);
  if (!away || !home || away.id === home.id || (away.id !== state.teamId && home.id !== state.teamId)) return null;
  var startTime = games.normalizeTimestamp(text(raw.startTime, 48));
  if (entry.timeKnown && (!startTime || dates.localDateKey(startTime) !== entry.dateKey)) return null;
  var broadcasts = Array.isArray(raw.broadcasts) ? raw.broadcasts.slice(0, 8).map(function(value) {
    return text(value, 48);
  }).filter(Boolean) : [];
  var game = games.normalizeGame({league: league, providerGameId: raw.providerGameId,
    startTime: startTime, endTime: text(raw.endTime, 48), status: raw.status,
    statusDetail: text(raw.statusDetail, 96), period: number(raw.period, 100), periodLabel: text(raw.periodLabel, 24),
    clock: text(raw.clock, 24), awayTeam: away, homeTeam: home, awayScore: number(raw.awayScore, 999),
    homeScore: number(raw.homeScore, 999), venue: text(raw.venue, 120), broadcasts: broadcasts,
    link: text(raw.link, 512)});
  return {game: game, dateKey: entry.dateKey, timeKnown: entry.timeKnown};
}

function keyFor(state) { return state.teamId + ":" + state.coverageStart + ":" + state.coverageEnd; }

function windowFor(record, now, dates, games) {
  var state = record && record.state;
  if (!state || state.scope !== "team" || !teamId(state.teamId) || state.hasData !== true
      || state.loading || state.failed || state.stale
      || !Array.isArray(state.entries) || state.entries.length > MAX_ENTRIES
      || !Number.isInteger(record.updatedAtMs) || !Number.isFinite(now)
      || record.updatedAtMs <= 0 || now - record.updatedAtMs < 0 || now - record.updatedAtMs >= RETAIN_MS) return null;
  var distance = dates.calendarDistance(state.coverageEnd, state.coverageStart);
  if (distance === null || distance < 0 || distance >= 35
      || typeof state.coverageComplete !== "boolean"
      || (!state.coverageComplete && state.entries.length === 0)) return null;

  var entries = [], seen = new Set();
  for (var i = 0; i < state.entries.length; i++) {
    var entry = gameFrom(state.entries[i], state, dates, games);
    if (!entry || seen.has(entry.game.id)) return null;
    seen.add(entry.game.id);
    entries.push(entry);
  }
  var complete = state.coverageComplete;
  return {updatedAtMs: record.updatedAtMs, ttlMs: FRESH_MS, expiresAtMs: record.updatedAtMs + RETAIN_MS,
    state: {scope: "team", teamId: state.teamId, hasData: true, loading: false,
      coverageStart: state.coverageStart, coverageEnd: state.coverageEnd, coverageComplete: complete,
      partial: !complete, stale: false, failed: false, entries: entries,
      lastSuccessAt: new Date(record.updatedAtMs).toISOString(),
      errorSummary: complete ? "" : "Only published games are shown. More dates may be announced."}};
}

function merge(existing, additions, now) {
  var next = Object.create(null), length = 40, count = 0;
  Object.values(additions).concat(Object.values(existing)).sort(function(left, right) {
    return right.updatedAtMs - left.updatedAtMs;
  }).some(function(record) {
    if (now < record.updatedAtMs || now >= record.expiresAtMs) return false;
    var id = keyFor(record.state);
    if (next[id]) return false;
    var size = JSON.stringify(record).length + 1;
    if (length + size > MAX_TEXT_CHARS) return false;
    next[id] = record;
    length += size;
    return ++count === MAX_WINDOWS;
  });
  return next;
}

function parse(raw, now, dates, games) {
  var records = Object.create(null);
  if (typeof raw !== "string" || raw.length > MAX_TEXT_CHARS) return records;
  var doc;
  try { doc = JSON.parse(raw); } catch (error) { return records; }
  if (!doc || doc.version !== VERSION || !Array.isArray(doc.windows) || doc.windows.length > MAX_WINDOWS) return records;
  doc.windows.forEach(function(value) {
    var record = windowFor(value, now, dates, games);
    if (!record) return;
    var key = keyFor(record.state);
    if (!records[key] || records[key].updatedAtMs < record.updatedAtMs) records[key] = record;
  });
  return records;
}

function serialize(records) {
  return JSON.stringify({version: VERSION, windows: Object.values(records)});
}

if (typeof module !== "undefined" && module.exports) module.exports = {
  VERSION: VERSION, MAX_WINDOWS: MAX_WINDOWS, FRESH_MS: FRESH_MS, RETAIN_MS: RETAIN_MS,
  MAX_TEXT_CHARS: MAX_TEXT_CHARS, keyFor: keyFor, windowFor: windowFor, merge: merge,
  parse: parse, serialize: serialize
};
