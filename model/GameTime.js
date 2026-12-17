// The bar clock stores a Qt format, which may contain dates, quoted text or
// newlines. Read only its hour cycle and keep the system's clock punctuation.
function hourCycle(pattern) {
  var tokens = String(pattern || "").replace(/'[^']*'?/g, "");
  if (!/[hH]/.test(tokens)) return null;
  return !/H/.test(tokens) && /[aA]/.test(tokens) ? 12 : 24;
}

function forBar(layout, vertical, systemPattern) {
  var sections = Object.keys(layout || {});
  for (var section of sections) {
    var entries = layout[section];
    if (!Array.isArray(entries)) continue;
    var clock = entries.find(function(entry) {
      return entry === "omarchy.clock" || (entry && entry.id === "omarchy.clock");
    });
    if (!clock) continue;
    var configured = vertical ? clock.verticalFormat : clock.format;
    // Match the installed clock's own defaults when a clock is in the layout
    // without an explicit format. A date-only format has no hour preference.
    var cycle = hourCycle(configured == null ? "HH:mm" : configured);
    return timePattern(systemPattern, cycle);
  }
  return systemPattern;
}

function timePattern(systemPattern, cycle) {
  if (cycle === null || cycle === hourCycle(systemPattern)) return systemPattern;
  var adjusted = systemPattern.replace(/'[^']*'?|[hH]{1,2}|[aA][pP]?/g, function(token) {
    if (token[0] === "'") return token;
    if (/^[hH]/.test(token)) return cycle === 24 ? "HH" : "h";
    return "";
  }).trim();
  return cycle === 12 ? adjusted + " AP" : adjusted;
}

function format(value, pattern, locale) {
  if (typeof value !== "string" || !value) return "";
  var date = new Date(value);
  if (isNaN(date.getTime())) return "";
  var regional = locale || Qt.locale();
  return date.toLocaleTimeString(regional, pattern || regional.timeFormat(Locale.ShortFormat));
}

// Clock times and their accompanying dates keep the session's LC_TIME
// locale. Compact labels retain the locale's month/day order.
function dateLabel(date, weekday, year, locale) {
  if (isNaN(date.getTime())) return "";
  var regional = locale || Qt.locale();
  var shortDate = regional.dateFormat(Locale.ShortFormat).replace(/'[^']*'?/g, "");
  var dayFirst = shortDate.indexOf("d") < shortDate.indexOf("M");
  var format = dayFirst ? "d MMM" : "MMM d";
  if (year) {
    if (/^y/.test(shortDate)) format = "yyyy " + format;
    else format += dayFirst ? " yyyy" : ", yyyy";
  }
  if (weekday) {
    var longDate = regional.dateFormat(Locale.LongFormat).replace(/'[^']*'?/g, "");
    format = /^[^dMy]*ddd/.test(longDate) ? "ddd, " + format : format + ", ddd";
  }
  return date.toLocaleDateString(regional, format);
}

// A civil date key belongs to local noon, independent of the event instant.
function dayLabel(key, weekday, year) {
  return dateLabel(new Date(key + "T12:00:00"), weekday, year);
}

if (typeof module !== "undefined" && module.exports)
  module.exports = {hourCycle: hourCycle, forBar: forBar, timePattern: timePattern};
