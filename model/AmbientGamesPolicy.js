function project(currentGames, selectedDateKey, ambientDateKey, ambientGameSnapshot) {
  if (selectedDateKey === ambientDateKey) return Array.isArray(currentGames) ? currentGames : [];
  return Array.isArray(ambientGameSnapshot) ? ambientGameSnapshot : [];
}
if (typeof module !== "undefined" && module.exports) module.exports = {project: project};
