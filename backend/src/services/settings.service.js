import Monitor from "../model/monitor.model.js";
import User from "../model/user.model.js";
import { monitoringScheduler } from "./monitoring-scheduler.service.js";
import { normalizeUserPreferences } from "./user-preferences.js";

const SECTION_FIELDS = {
  notifications: {
    masterToggle: "boolean",
    channels: ["inApp", "email", "browser"],
    events: [
      "degraded",
      "down",
      "highErrorRate",
      "highLatency",
      "incidentCreated",
      "incidentAcknowledged",
      "incidentResolved",
      "recovery",
    ],
    severities: ["SEV-1", "SEV-2", "SEV-3"],
  },
  monitoring: {
    interval: { min: 15, max: 3600 },
    timeout: { min: 1000, max: 30000 },
    dashboardRange: ["1h", "24h", "7d", "30d"],
    environment: ["Production", "Staging", "Development"],
    severityFilter: ["SEV-1", "SEV-2", "SEV-3", "All"],
  },
  appearance: {
    theme: ["Dark Observability", "High Contrast"],
    density: ["Comfortable", "Compact"],
    refreshDisplay: ["Auto (30s)", "Auto (60s)", "Manual only"],
  },
};

export class SettingsError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validateSettingsPatch(input) {
  if (!isRecord(input) || !Object.keys(input).length) {
    throw new SettingsError(400, "Settings updates must be a non-empty JSON object");
  }

  const patch = {};
  for (const [section, values] of Object.entries(input)) {
    const schema = SECTION_FIELDS[section];
    if (
      !Object.hasOwn(SECTION_FIELDS, section) ||
      !schema ||
      !isRecord(values) ||
      !Object.keys(values).length
    ) {
      throw new SettingsError(400, `Settings section is invalid: ${section}`);
    }

    patch[section] = {};
    for (const [field, value] of Object.entries(values)) {
      const rule = Object.hasOwn(schema, field) ? schema[field] : null;
      if (!rule) {
        throw new SettingsError(400, `Setting is not editable: ${section}.${field}`);
      }

      if (section === "notifications" && field === "masterToggle") {
        if (typeof value !== "boolean") {
          throw new SettingsError(400, "Master notification toggle must be a boolean");
        }
      } else if (section === "notifications") {
        if (!isRecord(value) || !Object.keys(value).length) {
          throw new SettingsError(400, `${section}.${field} must be a non-empty object`);
        }
        for (const [key, enabled] of Object.entries(value)) {
          if (!rule.includes(key) || typeof enabled !== "boolean") {
            throw new SettingsError(400, `Invalid notification preference: ${field}.${key}`);
          }
          patch[section][field] ??= {};
          patch[section][field][key] = enabled;
        }
      } else if (Array.isArray(rule)) {
        if (typeof value !== "string" || !rule.includes(value)) {
          throw new SettingsError(400, `Unsupported setting value: ${section}.${field}`);
        }
        patch[section][field] = value;
      } else if (typeof rule === "object") {
        if (!Number.isInteger(value) || value < rule.min || value > rule.max) {
          throw new SettingsError(
            400,
            `${section}.${field} must be an integer between ${rule.min} and ${rule.max}`,
          );
        }
        patch[section][field] = value;
      }
    }
  }
  return patch;
}

function mergePreferences(current, patch) {
  const next = structuredClone(current);
  for (const [section, values] of Object.entries(patch)) {
    for (const [field, value] of Object.entries(values)) {
      if (isRecord(value)) {
        next[section][field] = { ...next[section][field], ...value };
      } else {
        next[section][field] = value;
      }
    }
  }
  return next;
}

function emailDeliveryAvailable(env) {
  return Boolean(env.SMTP_HOST && env.SMTP_PORT && env.SMTP_USER && env.SMTP_PASSWORD && env.SMTP_FROM);
}

function emailDeliveryEnabled(env) {
  return env.ALERT_EMAIL_ENABLED === "true";
}

export function createSettingsService({
  UserModel = User,
  MonitorModel = Monitor,
  scheduler = monitoringScheduler,
  env = process.env,
} = {}) {
  async function findUser(userId) {
    const user = await UserModel.findById(userId);
    if (!user) throw new SettingsError(404, "User not found");
    return user;
  }

  function toSettingsResponse(user) {
    return {
      settings: normalizeUserPreferences(user.preferences),
      capabilities: {
        emailDeliveryAvailable: emailDeliveryAvailable(env),
        emailDeliveryEnabled: emailDeliveryEnabled(env),
      },
    };
  }

  return {
    async get(userId) {
      return toSettingsResponse(await findUser(userId));
    },

    async update(userId, input) {
      const patch = validateSettingsPatch(input);
      const user = await findUser(userId);
      const previous = normalizeUserPreferences(user.preferences);
      const next = mergePreferences(previous, patch);
      const updateMonitorIntervals =
        Object.hasOwn(patch.monitoring ?? {}, "interval") &&
        next.monitoring.interval !== previous.monitoring.interval;

      user.preferences = next;
      await user.save();

      if (updateMonitorIntervals) {
        const intervalSeconds = next.monitoring.interval;
        try {
          await MonitorModel.updateMany(
            { userId },
            { $set: { intervalSeconds } },
          );
          const activeMonitors = await MonitorModel.find({
            userId,
            active: true,
          }).lean();
          for (const monitor of activeMonitors) {
            scheduler.scheduleMonitor({ ...monitor, intervalSeconds });
          }
        } catch (error) {
          user.preferences = previous;
          await user.save();
          throw error;
        }
      }

      return toSettingsResponse(user);
    },
  };
}

export const settingsService = createSettingsService();
