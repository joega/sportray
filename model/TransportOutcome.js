// Safe helper outcomes and a shared, bounded provider-origin retry floor.
// No request, timer, settings, or provider payload parsing lives here.
var MAX_ENVELOPE_CHARS = 1024;
var MAX_RETRY_AFTER_MS = 24 * 60 * 60 * 1000;
var DEFAULT_RATE_LIMIT_MS = 60 * 1000;
var HOSTS = ["site.api.espn.com", "api-web.nhle.com", "statsapi.mlb.com"];
var CODES = ["timeout", "offline", "tls", "rate-limited", "server", "unavailable", "invalid-data", "rejected"];
var MESSAGES = {
  timeout: "The update timed out",
  offline: "The provider could not be reached",
  tls: "The secure connection failed",
  "rate-limited": "The provider requested a pause before retrying",
  server: "The provider is temporarily unavailable",
  "invalid-data": "The response could not be read",
  rejected: "The provider response was rejected",
  unavailable: "The update is temporarily unavailable"
};

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validNow(value) {
  return typeof value === "number" && isFinite(value) && value >= 0 && value <= 8640000000000000;
}

function origin(url) {
  if (typeof url !== "string" || url.length > 4096 || /[\x00-\x20\x7f\\]/.test(url)) return "";
  var match = /^https:\/\/([^\/?#]+)(?:[\/?#]|$)/i.exec(url);
  if (!match) return "";
  var authority = match[1].toLowerCase().replace(/:443$/, "");
  return HOSTS.indexOf(authority) !== -1 ? authority : "";
}

function delayFor(code, status, value) {
  var delay = typeof value === "number" && isFinite(value) && value >= 0 && Math.floor(value) === value
    ? Math.min(MAX_RETRY_AFTER_MS, value) : 0;
  if (code === "rate-limited" && status === 429) return Math.max(DEFAULT_RATE_LIMIT_MS, delay);
  return code === "server" && status === 503 ? delay : 0;
}

function decode(exitCode, body) {
  if (exitCode === 0) return {code: "", status: 0, retryAfterMs: 0};
  var fallback = {code: "unavailable", status: 0, retryAfterMs: 0};
  if (exitCode !== 4 || typeof body !== "string" || body.length > MAX_ENVELOPE_CHARS) return fallback;
  var value;
  try { value = JSON.parse(body); } catch (error) { return fallback; }
  if (!isRecord(value) || value.sportrayTransport !== 1 || CODES.indexOf(value.code) === -1
      || typeof value.status !== "number" || Math.floor(value.status) !== value.status
      || !(value.status === 0 || value.status >= 100 && value.status <= 599)) return fallback;
  if (value.code === "rate-limited" && value.status !== 429
      || value.code === "server" && (value.status < 500 || value.status > 599)) return fallback;
  return {code: value.code, status: value.status,
    retryAfterMs: delayFor(value.code, value.status, value.retryAfterMs)};
}

function createState() { return {cooldowns: {}}; }

function remaining(state, url, now) {
  var host = origin(url);
  if (!host || !validNow(now) || !isRecord(state) || !isRecord(state.cooldowns)) return 0;
  var until = state.cooldowns[host];
  if (!validNow(until) || Math.floor(until) !== until || until <= now || until - now > MAX_RETRY_AFTER_MS) return 0;
  return Math.ceil(until - now);
}

function record(state, url, outcome, now) {
  if (!isRecord(state)) state = createState();
  if (!validNow(now)) return state;
  var next = {};
  for (var i = 0; i < HOSTS.length; i++) {
    var host = HOSTS[i], time = isRecord(state.cooldowns) ? state.cooldowns[host] : 0;
    if (validNow(time) && Math.floor(time) === time && time > now && time - now <= MAX_RETRY_AFTER_MS) next[host] = time;
  }
  var key = origin(url), value = isRecord(outcome) ? outcome : {};
  var delay = delayFor(value.code, value.status, value.retryAfterMs);
  if (key && delay > 0) next[key] = Math.max(next[key] || 0, Math.min(8640000000000000, Math.floor(now + delay)));
  state.cooldowns = next;
  return state;
}

function message(code) {
  return CODES.indexOf(code) !== -1 ? MESSAGES[code] : MESSAGES.unavailable;
}

if (typeof module !== "undefined" && module.exports) module.exports = {
  MAX_RETRY_AFTER_MS: MAX_RETRY_AFTER_MS, DEFAULT_RATE_LIMIT_MS: DEFAULT_RATE_LIMIT_MS,
  createState: createState, decode: decode, record: record, remaining: remaining, message: message
};
