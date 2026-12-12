import mongoose from "mongoose";
import Incident from "../model/incident.model.js";
import MonitoringResult from "../model/monitoring-result.model.js";
import { reliabilityNotificationService } from "./reliability-notification.service.js";

const ACTIVE_STATUSES = ["active", "acknowledged"];
const DEFAULT_FAILURE_THRESHOLD = 3;
const DEFAULT_HIGH_LATENCY_MS = 3000;
const DEFAULT_5XX_THRESHOLD = 3;
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

export class IncidentError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function positiveInteger(value, fallback) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function parsePage(value, fallback, max = Number.MAX_SAFE_INTEGER) {
  if (value === undefined) return fallback;
  if (!/^\d+$/.test(String(value))) return NaN;
  const parsed = Number(value);
  return parsed > 0 && parsed <= max ? parsed : NaN;
}

function incidentId(incident) {
  return incident?._id?.toString?.() ?? incident?.id?.toString?.();
}

function activeKeyFor(userId, monitorId, conditionKey) {
  return `${userId}:${monitorId}:${conditionKey}`;
}

function triggerTitle(monitorName, conditionKey) {
  const descriptions = {
    consecutive_failures: "consecutive monitoring failures",
    repeated_5xx: "repeated HTTP 5xx errors",
    high_latency: "high response latency",
  };
  return `${monitorName}: ${descriptions[conditionKey]}`;
}

function timelineMessage(conditionKey, result) {
  if (conditionKey === "high_latency") {
    return `High latency detected: ${Math.round(result.responseTime)} ms`;
  }
  if (conditionKey === "repeated_5xx") {
    return `HTTP ${result.statusCode} failure detected`;
  }
  return result.success
    ? "Monitoring check recovered"
    : `Monitoring check failed${result.statusCode ? ` (HTTP ${result.statusCode})` : ""}`;
}

function isRelevantFailure(conditionKey, result, highLatencyMs) {
  if (conditionKey === "consecutive_failures") return !result.success;
  if (conditionKey === "repeated_5xx") {
    return result.statusCode >= 500 && result.statusCode <= 599;
  }
  return result.responseTime >= highLatencyMs;
}

function isRecovered(conditionKey, result, highLatencyMs) {
  if (conditionKey === "high_latency") return result.success && result.responseTime < highLatencyMs;
  return result.success;
}

function summarizeIncident(incident, now) {
  const id = incidentId(incident);
  const durationEnd = incident.resolvedAt || now;
  return {
    id,
    incidentCode: `INC-${id.slice(-6).toUpperCase()}`,
    monitorId: incident.monitorId?.toString?.() ?? String(incident.monitorId),
    monitorName: incident.monitorName,
    title: incident.title,
    conditionKey: incident.conditionKey,
    severity: incident.severity,
    status: incident.status,
    triggerType: incident.triggerType,
    startedAt: incident.startedAt,
    detectedAt: incident.detectedAt,
    recoveredAt: incident.recoveredAt ?? null,
    resolvedAt: incident.resolvedAt ?? null,
    durationMs: Math.max(0, durationEnd.getTime() - incident.startedAt.getTime()),
    failureCount: incident.failureCount,
    timeline: incident.timeline,
    investigation: incident.investigation ?? null,
  };
}

async function findOwnedIncident(Model, userId, id) {
  if (typeof id !== "string" || !mongoose.isObjectIdOrHexString(id)) {
    throw new IncidentError(404, "Incident not found");
  }
  const incident = await Model.findOne({ _id: id, userId });
  if (!incident) throw new IncidentError(404, "Incident not found");
  return incident;
}

export function createIncidentService({
  IncidentModel = Incident,
  ResultModel = MonitoringResult,
  notifications = reliabilityNotificationService,
  now = () => new Date(),
  failureThreshold = positiveInteger(
    process.env.INCIDENT_FAILURE_THRESHOLD,
    DEFAULT_FAILURE_THRESHOLD,
  ),
  highLatencyMs = positiveInteger(
    process.env.INCIDENT_HIGH_LATENCY_MS,
    DEFAULT_HIGH_LATENCY_MS,
  ),
  fiveXXThreshold = positiveInteger(
    process.env.INCIDENT_5XX_THRESHOLD,
    DEFAULT_5XX_THRESHOLD,
  ),
} = {}) {
  async function notifyIncident(incident, eventType, at, message) {
    await notifications.publish({
      userId: incident.userId,
      eventType,
      severity: incident.severity,
      title: `${eventType === "incidentCreated" ? "Incident created" : eventType === "incidentAcknowledged" ? "Incident acknowledged" : eventType === "incidentResolved" ? "Incident resolved" : "API recovery"}: ${incident.title}`,
      message,
      entityType: "incident",
      entityId: incidentId(incident),
      incidentId: incident._id,
      monitorId: incident.monitorId,
      monitorName: incident.monitorName,
      sourceKey: `incident:${incidentId(incident)}:${eventType}:${at.getTime()}`,
    });
  }

  async function addTimeline(incident, event) {
    const sameEvent = incident.timeline.some(
      (item) =>
        item.type === event.type &&
        String(item.resultId ?? "") === String(event.resultId ?? ""),
    );
    if (!sameEvent) incident.timeline.push(event);
    incident.failureCount = Math.max(incident.failureCount || 0, 0);
    await incident.save();
  }

  async function updateActiveIncident(incident, result) {
    if (isRelevantFailure(incident.conditionKey, result, highLatencyMs)) {
      incident.recoveredAt = undefined;
      const alreadyRecorded = incident.timeline.some(
        (event) =>
          event.type === "additional_failure" &&
          String(event.resultId ?? "") === String(result._id ?? ""),
      );
      if (!alreadyRecorded) {
        incident.failureCount += 1;
        incident.timeline.push({
          type: "additional_failure",
          at: result.checkedAt,
          message: timelineMessage(incident.conditionKey, result),
          resultId: result._id,
        });
        await incident.save();
      }
      return;
    }

    if (
      isRecovered(incident.conditionKey, result, highLatencyMs) &&
      incident.timeline.at(-1)?.type !== "recovery_detected"
    ) {
      incident.recoveredAt = result.checkedAt;
      incident.timeline.push({
        type: "recovery_detected",
        at: result.checkedAt,
        message: "Recovery detected by a successful monitoring check",
        resultId: result._id,
      });
      await incident.save();
      await notifyIncident(
        incident,
        "recovery",
        new Date(result.checkedAt),
        "Recovery was detected by a successful monitoring check.",
      );
    }
  }

  async function createOrReuseIncident(monitor, result, conditionKey, evidence) {
    const userId = String(monitor.userId);
    const monitorId = String(monitor._id);
    const activeKey = activeKeyFor(userId, monitorId, conditionKey);
    let activeIncident = await IncidentModel.findOne({
      activeKey,
      status: { $in: ACTIVE_STATUSES },
    });
    if (activeIncident) {
      await updateActiveIncident(activeIncident, result);
      return activeIncident;
    }

    const title = triggerTitle(monitor.name, conditionKey);
    const severity = {
      consecutive_failures: "SEV-1",
      repeated_5xx: "SEV-2",
      high_latency: "SEV-3",
    }[conditionKey];
    const firstEvidence = evidence.at(-1) || result;
    const at = result.checkedAt;
    const failureCount =
      conditionKey === "high_latency" ? 1 : evidence.length;
    const incident = new IncidentModel({
      userId: monitor.userId,
      monitorId: monitor._id,
      monitorName: monitor.name,
      conditionKey,
      activeKey,
      title,
      severity,
      status: "active",
      triggerType: conditionKey,
      startedAt: firstEvidence.checkedAt,
      detectedAt: at,
      failureCount,
      timeline: [
        {
          type: "failure_detected",
          at,
          message: timelineMessage(conditionKey, result),
          resultId: result._id,
        },
        {
          type: "incident_created",
          at,
          message: `${severity} incident created after the detection rule was met`,
        },
      ],
    });
    try {
      await incident.save();
      await notifyIncident(
        incident,
        "incidentCreated",
        new Date(at),
        `${severity} incident created after the detection rule was met.`,
      );
      if (conditionKey === "high_latency") {
        await notifyIncident(
          incident,
          "degraded",
          new Date(at),
          "A high-latency condition was detected for this monitor.",
        );
        await notifyIncident(
          incident,
          "highLatency",
          new Date(at),
          "A high-latency incident was detected for this monitor.",
        );
      } else {
        await notifyIncident(
          incident,
          "down",
          new Date(at),
          "A repeated monitoring failure or server-error incident was detected.",
        );
      }
      return incident;
    } catch (error) {
      if (error?.code !== 11000) throw error;
      activeIncident = await IncidentModel.findOne({
        activeKey,
        status: { $in: ACTIVE_STATUSES },
      });
      if (!activeIncident) throw error;
      await updateActiveIncident(activeIncident, result);
      return activeIncident;
    }
  }

  return {
    async evaluateResult(monitor, result) {
      const observations = await ResultModel.find({
        monitorId: monitor._id,
        userId: monitor.userId,
      })
        .sort({ checkedAt: -1 })
        .limit(Math.max(failureThreshold, fiveXXThreshold, 3))
        .lean();
      const failureEvidence = [];
      const serverErrorEvidence = [];
      for (const observation of observations) {
        if (!observation.success) failureEvidence.push(observation);
        else break;
      }
      for (const observation of observations) {
        if (observation.statusCode >= 500 && observation.statusCode <= 599) {
          serverErrorEvidence.push(observation);
        } else {
          break;
        }
      }

      const activeIncidents = await IncidentModel.find({
        userId: monitor.userId,
        monitorId: monitor._id,
        status: { $in: ACTIVE_STATUSES },
      });
      const activeByCondition = new Map(
        activeIncidents.map((incident) => [incident.conditionKey, incident]),
      );
      for (const incident of activeIncidents) {
        await updateActiveIncident(incident, result);
      }

      const triggered = [];
      if (failureEvidence.length >= failureThreshold) {
        triggered.push(["consecutive_failures", failureEvidence]);
      }
      if (serverErrorEvidence.length >= fiveXXThreshold) {
        triggered.push(["repeated_5xx", serverErrorEvidence]);
      }
      if (result.responseTime >= highLatencyMs) {
        triggered.push(["high_latency", [result]]);
      }

      for (const [conditionKey, evidence] of triggered) {
        if (!activeByCondition.has(conditionKey)) {
          await createOrReuseIncident(monitor, result, conditionKey, evidence);
        }
      }
    },

    async list(userId, query = {}) {
      const page = parsePage(query.page, 1, 100000);
      const limit = parsePage(query.limit, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
      if (!Number.isInteger(page) || !Number.isInteger(limit)) {
        throw new IncidentError(400, "Invalid incident pagination");
      }
      const filter = { userId };
      if (query.status && query.status !== "all") {
        if (!["active", "acknowledged", "resolved"].includes(query.status)) {
          throw new IncidentError(400, "Invalid incident status filter");
        }
        filter.status = query.status;
      }
      if (query.severity && query.severity !== "all") {
        if (!["SEV-1", "SEV-2", "SEV-3"].includes(query.severity)) {
          throw new IncidentError(400, "Invalid incident severity filter");
        }
        filter.severity = query.severity;
      }
      if (query.search !== undefined) {
        if (typeof query.search !== "string" || query.search.length > 120) {
          throw new IncidentError(400, "Incident search must be at most 120 characters");
        }
        const search = new RegExp(escapeRegex(query.search.trim()), "i");
        filter.$or = [{ title: search }, { monitorName: search }];
      }

      const [incidents, total] = await Promise.all([
        IncidentModel.find(filter)
          .sort({ detectedAt: -1 })
          .skip((page - 1) * limit)
          .limit(limit),
        IncidentModel.countDocuments(filter),
      ]);
      return {
        incidents: incidents.map((incident) => summarizeIncident(incident, now())),
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      };
    },

    async get(userId, id) {
      return summarizeIncident(await findOwnedIncident(IncidentModel, userId, id), now());
    },

    async acknowledge(userId, id) {
      const incident = await findOwnedIncident(IncidentModel, userId, id);
      if (incident.status === "resolved") {
        throw new IncidentError(409, "Resolved incidents cannot be acknowledged");
      }
      if (incident.status === "active") {
        incident.status = "acknowledged";
        incident.timeline.push({
          type: "acknowledged",
          at: now(),
          message: "Incident acknowledged by a user",
        });
        await incident.save();
        await notifyIncident(
          incident,
          "incidentAcknowledged",
          incident.timeline.at(-1).at,
          "Incident acknowledged by a user.",
        );
      }
      return summarizeIncident(incident, now());
    },

    async resolve(userId, id) {
      const incident = await findOwnedIncident(IncidentModel, userId, id);
      if (incident.status !== "resolved") {
        incident.status = "resolved";
        incident.resolvedAt = now();
        incident.activeKey = undefined;
        incident.timeline.push({
          type: "resolved",
          at: incident.resolvedAt,
          message: "Incident resolved by a user",
        });
        await incident.save();
        await notifyIncident(
          incident,
          "incidentResolved",
          incident.resolvedAt,
          "Incident resolved by a user.",
        );
      }
      return summarizeIncident(incident, now());
    },

    async getTelemetry(userId, id) {
      const incident = await findOwnedIncident(IncidentModel, userId, id);
      const from = new Date(incident.startedAt.getTime() - 60 * 60 * 1000);
      const until = now();
      const results = await ResultModel.find({
        userId,
        monitorId: incident.monitorId,
        checkedAt: { $gte: from, $lte: until },
      })
        .sort({ checkedAt: -1 })
        .limit(500)
        .lean();
      results.reverse();
      const responseTimes = results
        .map((item) => item.responseTime)
        .filter(Number.isFinite)
        .sort((left, right) => left - right);
      const count = responseTimes.length;
      const percentile = (fraction) =>
        count >= Math.ceil(1 / (1 - fraction))
          ? responseTimes[Math.ceil(fraction * count) - 1]
          : null;
      const failed = results.filter((item) => !item.success).length;
      return {
        results,
        summary: {
          totalChecks: results.length,
          failedChecks: failed,
          errorRate: results.length ? (failed / results.length) * 100 : null,
          p99Latency: percentile(0.99),
          p99Available: count >= 100,
        },
      };
    },

    async getForInvestigation(userId, id) {
      return findOwnedIncident(IncidentModel, userId, id);
    },

    async getInvestigationContext(userId, incident) {
      const from = new Date(incident.startedAt.getTime() - 60 * 60 * 1000);
      const results = await ResultModel.find({
        userId,
        monitorId: incident.monitorId,
        checkedAt: { $gte: from, $lte: now() },
      })
        .sort({ checkedAt: -1 })
        .limit(50)
        .select("checkedAt responseTime statusCode success errorMessage")
        .lean();
      return results.reverse();
    },

    async saveInvestigation(incident, investigation) {
      incident.investigation = investigation;
      incident.investigationGenerationStartedAt = undefined;
      await incident.save();
      return incident.investigation;
    },

    async claimInvestigation(incident, staleBefore) {
      const claimed = await IncidentModel.findOneAndUpdate(
        {
          _id: incident._id,
          userId: incident.userId,
          $or: [
            { investigationGenerationStartedAt: { $exists: false } },
            { investigationGenerationStartedAt: null },
            { investigationGenerationStartedAt: { $lt: staleBefore } },
          ],
        },
        { $set: { investigationGenerationStartedAt: now() } },
        { new: true },
      );
      return claimed;
    },

    async releaseInvestigation(incident) {
      await IncidentModel.updateOne(
        { _id: incident._id, userId: incident.userId },
        { $unset: { investigationGenerationStartedAt: 1 } },
      );
    },

    async getCachedInvestigation(userId, id) {
      const incident = await findOwnedIncident(IncidentModel, userId, id);
      return incident.investigation ?? null;
    },
  };
}

export const incidentService = createIncidentService();
