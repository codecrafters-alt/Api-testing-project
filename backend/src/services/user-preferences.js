export const DEFAULT_USER_PREFERENCES = Object.freeze({
  notifications: Object.freeze({
    masterToggle: true,
    channels: Object.freeze({ inApp: true, email: true, browser: false }),
    events: Object.freeze({
      degraded: true,
      down: true,
      highErrorRate: true,
      highLatency: true,
      incidentCreated: true,
      incidentAcknowledged: true,
      incidentResolved: true,
      recovery: true,
    }),
    severities: Object.freeze({ "SEV-1": true, "SEV-2": true, "SEV-3": true }),
  }),
  monitoring: Object.freeze({
    interval: 60,
    timeout: 5000,
    dashboardRange: "24h",
    environment: "Production",
    severityFilter: "SEV-2",
  }),
  appearance: Object.freeze({
    theme: "Dark Observability",
    density: "Comfortable",
    refreshDisplay: "Auto (30s)",
  }),
});

export const NOTIFICATION_EVENT_TYPES = Object.freeze([
  "degraded",
  "down",
  "highErrorRate",
  "highLatency",
  "incidentCreated",
  "incidentAcknowledged",
  "incidentResolved",
  "recovery",
]);

export function normalizeUserPreferences(value) {
  const stored = value?.toObject?.() ?? value ?? {};
  const defaults = DEFAULT_USER_PREFERENCES;
  return {
    notifications: {
      masterToggle: stored.notifications?.masterToggle ?? defaults.notifications.masterToggle,
      channels: {
        ...defaults.notifications.channels,
        ...(stored.notifications?.channels?.toObject?.() ?? stored.notifications?.channels ?? {}),
      },
      events: {
        ...defaults.notifications.events,
        ...(stored.notifications?.events?.toObject?.() ?? stored.notifications?.events ?? {}),
      },
      severities: {
        ...defaults.notifications.severities,
        ...(stored.notifications?.severities?.toObject?.() ?? stored.notifications?.severities ?? {}),
      },
    },
    monitoring: {
      ...defaults.monitoring,
      ...(stored.monitoring?.toObject?.() ?? stored.monitoring ?? {}),
    },
    appearance: {
      ...defaults.appearance,
      ...(stored.appearance?.toObject?.() ?? stored.appearance ?? {}),
    },
  };
}
