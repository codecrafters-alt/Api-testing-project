export const defaultSettings = {
  notifications: {
    masterToggle: true,
    channels: {
      inApp: true,
      email: true,
      browser: false,
    },
    events: {
      degraded: true,
      down: true,
      highErrorRate: true,
      highLatency: true,
      incidentCreated: true,
      incidentAcknowledged: true,
      incidentResolved: true,
      recovery: true,
    },
    severities: {
      "SEV-1": true,
      "SEV-2": true,
      "SEV-3": true,
    },
  },
  monitoring: {
    interval: 60,
    timeout: 5000,
    dashboardRange: "24h",
    environment: "Production",
    severityFilter: "SEV-2",
  },
  appearance: {
    theme: "Dark Observability",
    density: "Comfortable",
    refreshDisplay: "Auto (30s)",
  },
};

export const notificationEventLabels = {
  degraded: "API degraded",
  down: "API down",
  highErrorRate: "High error rate",
  highLatency: "High latency",
  incidentCreated: "Incident created",
  incidentAcknowledged: "Incident acknowledged",
  incidentResolved: "Incident resolved",
  recovery: "API recovery",
};
