// Before state schema 3, an ID could be saved from the team picker or from
// a provider score. Keep both possible teams for a user's explicit choice.
var PREVIOUS_PICKER_IDS = {
  nfl: {3: 4, 4: 5, 5: 6, 6: 3, 7: 26, 14: 24, 19: 14, 20: 7,
    21: 27, 24: 25, 25: 19, 26: 20, 27: 21},
  mlb: {3: 6, 6: 28, 8: 15, 9: 30, 15: 8, 22: 3, 24: 9, 26: 22, 28: 24, 30: 26},
  nba: {18: 19, 19: 20, 20: 18}
};

function choices(id) {
  var parts = typeof id === "string" && /^(nfl|mlb|nba):(\d{1,2})$/.exec(id);
  if (!parts) return [];
  var correctedId = PREVIOUS_PICKER_IDS[parts[1]][parts[2]];
  return correctedId ? [parts[1] + ":" + correctedId, id] : [];
}

function needsReview(id) { return choices(id).length > 0; }

if (typeof module !== "undefined" && module.exports) module.exports = {choices: choices, needsReview: needsReview};
