export function isAutoRefreshEnabled(refreshDisplay) {
  return refreshDisplay !== "Manual only";
}

export function getRefreshIntervalMs(refreshDisplay) {
  return refreshDisplay === "Auto (60s)" ? 60000 : 30000;
}
