import mongoose from "mongoose";
import Alert from "../model/alert.model.js";
import AlertHistory from "../model/alert-history.model.js";
import AlertNotification from "../model/alert-notification.model.js";
import AlertRule from "../model/alert-rule.model.js";
import Incident from "../model/incident.model.js";
import Monitor from "../model/monitor.model.js";
import MonitoringResult from "../model/monitoring-result.model.js";
import { sendAlertNotification } from "./email.service.js";
import { reliabilityNotificationService } from "./reliability-notification.service.js";

const ACTIVE_STATUSES = ["active", "acknowledged"];
const MIN_P95_SAMPLES = 20;
const MAX_EVALUATION_RESULTS = 1000;
const MAX_PAGE_SIZE = 100;
const VALID_CONDITIONS = new Set([
  "high_p95_latency",
  "high_error_rate",
  "api_down",
]);
const VALID_SEVERITIES = new Set(["SEV-1", "SEV-2", "SEV-3"]);
const VALID_RULE_FIELDS = new Set([
  "name",
  "monitorId",
  "conditionType",
  "threshold",
  "severity",
  "evaluation",
  "cooldownMinutes",
  "destination",
  "enabled",
]);
const evaluationLocks = new Set();

export class AlertError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function valueId(value) {
  return value?._id?.toString?.() ?? value?.id?.toString?.() ?? String(value ?? "");
}

function parsePage(value, fallback, maximum = Number.MAX_SAFE_INTEGER) {
  if (value === undefined) return fallback;
  if (!/^\d+$/.test(String(value))) return NaN;
  const parsed = Number(value);
  return parsed > 0 && parsed <= maximum ? parsed : NaN;
}

function validatePage(query = {}) {
  const page = parsePage(query.page, 1, 100000);
  const limit = parsePage(query.limit, 20, MAX_PAGE_SIZE);
  if (!Number.isInteger(page) || !Number.isInteger(limit)) {
    throw new AlertError(400, "Invalid alert pagination");
  }
  return { page, limit, skip: (page - 1) * limit };
}

function normalizeRuleInput(input, existing) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new AlertError(400, "Alert rule must be a JSON object");
  }
  for (const key of Object.keys(input)) {
    if (!VALID_RULE_FIELDS.has(key)) {
      throw new AlertError(400, `Alert rule field is not editable: ${key}`);
    }
  }
  const previous = existing
    ? {
        name: existing.name,
        monitorId: valueId(existing.monitorId),
        conditionType: existing.conditionType,
        threshold: existing.threshold,
        severity: existing.severity,
        evaluation: existing.evaluation?.toObject?.() ?? existing.evaluation,
        cooldownMinutes: existing.cooldownMinutes,
        destination: existing.destination,
        enabled: existing.enabled,
      }
    : {};
  const value = { ...previous, ...input };
  const name =
    typeof value.name === "string" ? value.name.normalize("NFKC").trim() : "";
  if (!name || name.length > 120 || /[\u0000-\u001f\u007f]/.test(name)) {
    throw new AlertError(400, "Rule name must be between 1 and 120 characters");
  }
  if (
    typeof value.monitorId !== "string" ||
    !mongoose.isObjectIdOrHexString(value.monitorId)
  ) {
    throw new AlertError(400, "A valid monitored API is required");
  }
  if (!VALID_CONDITIONS.has(value.conditionType)) {
    throw new AlertError(400, "Unsupported alert condition");
  }
  if (
    typeof value.threshold !== "number" ||
    !Number.isFinite(value.threshold) ||
    value.threshold < 0 ||
    value.threshold > (value.conditionType === "high_p95_latency" ? 120000 : 100)
  ) {
    throw new AlertError(400, "Alert threshold is outside the supported range");
  }
  if (!VALID_SEVERITIES.has(value.severity)) {
    throw new AlertError(400, "Unsupported alert severity");
  }
  if (
    !Number.isInteger(value.cooldownMinutes) ||
    value.cooldownMinutes < 1 ||
    value.cooldownMinutes > 1440
  ) {
    throw new AlertError(400, "Cooldown must be between 1 and 1440 minutes");
  }
  if (typeof value.destination !== "string" || value.destination.length > 254) {
    throw new AlertError(400, "A notification email destination is required");
  }
  const destination = value.destination.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(destination)) {
    throw new AlertError(400, "Notification destination must be a valid email address");
  }
  if (typeof value.enabled !== "boolean") {
    throw new AlertError(400, "Alert rule enabled state must be a boolean");
  }

  const evaluation = value.evaluation;
  if (!evaluation || typeof evaluation !== "object" || Array.isArray(evaluation)) {
    throw new AlertError(400, "Evaluation configuration is required");
  }
  let normalizedEvaluation;
  if (evaluation.mode === "checks") {
    const consecutiveChecks = evaluation.consecutiveChecks;
    if (
      !Number.isInteger(consecutiveChecks) ||
      consecutiveChecks < 1 ||
      consecutiveChecks > 100
    ) {
      throw new AlertError(400, "Consecutive checks must be between 1 and 100");
    }
    if (
      value.conditionType === "high_p95_latency" &&
      consecutiveChecks < MIN_P95_SAMPLES
    ) {
      throw new AlertError(
        400,
        `P95 evaluation requires at least ${MIN_P95_SAMPLES} checks`,
      );
    }
    normalizedEvaluation = { mode: "checks", consecutiveChecks };
  } else if (evaluation.mode === "window") {
    const windowMinutes = evaluation.windowMinutes;
    if (
      !Number.isInteger(windowMinutes) ||
      windowMinutes < 1 ||
      windowMinutes > 1440
    ) {
      throw new AlertError(400, "Evaluation window must be between 1 and 1440 minutes");
    }
    normalizedEvaluation = { mode: "window", windowMinutes };
  } else {
    throw new AlertError(400, "Evaluation mode must be checks or window");
  }

  return {
    name,
    monitorId: value.monitorId,
    conditionType: value.conditionType,
    threshold: value.threshold,
    severity: value.severity,
    evaluation: normalizedEvaluation,
    cooldownMinutes: value.cooldownMinutes,
    destination,
    enabled: value.enabled,
  };
}

function p95(values) {
  if (values.length < MIN_P95_SAMPLES) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const rank = 0.95 * (sorted.length - 1);
  const lowerIndex = Math.floor(rank);
  const upperIndex = Math.ceil(rank);
  return sorted[lowerIndex] +
    (sorted[upperIndex] - sorted[lowerIndex]) * (rank - lowerIndex);
}

function calculateMetric(rule, results) {
  const samples = results.filter(
    (result) =>
      Number.isFinite(result.responseTime) &&
      typeof result.success === "boolean",
  );
  if (rule.evaluation.mode === "checks" &&
      samples.length < rule.evaluation.consecutiveChecks) {
    return null;
  }
  if (!samples.length) return null;

  const failed = samples.filter((result) => !result.success).length;
  if (rule.conditionType === "high_p95_latency") {
    const value = p95(samples.map((result) => result.responseTime));
    return value === null
      ? null
      : {
          value,
          unit: "ms",
          sampleCount: samples.length,
          consecutiveBreached: samples.every(
            (result) => result.responseTime > rule.threshold,
          ),
        };
  }
  const errorRate = (failed / samples.length) * 100;
  return {
    value: rule.conditionType === "high_error_rate" ? errorRate : 100 - errorRate,
    unit: "%",
    sampleCount: samples.length,
    consecutiveBreached: samples.every((result) => !result.success),
  };
}

function metricBreached(rule, metric) {
  if (rule.evaluation.mode === "checks") return metric.consecutiveBreached;
  const { value } = metric;
  return rule.conditionType === "api_down"
    ? value < rule.threshold
    : value > rule.threshold;
}

function conditionLabel(conditionType) {
  return {
    high_p95_latency: "P95 latency",
    high_error_rate: "Error rate",
    api_down: "Availability",
  }[conditionType];
}

function createAlertKey(userId, monitorId, ruleId) {
  return `${userId}:${monitorId}:${ruleId}`;
}

function makeMessage(rule, value, unit, recovered = false) {
  const metric = conditionLabel(rule.conditionType);
  if (recovered) {
    return `${rule.name} recovered: ${metric} is now ${value.toFixed(2)}${unit}.`;
  }
  return `${rule.name}: ${metric} is ${value.toFixed(2)}${unit} (threshold ${rule.conditionType === "api_down" ? "<" : ">"} ${rule.threshold}${unit}).`;
}

function safeNotificationFailure() {
  return process.env.ALERT_EMAIL_ENABLED === "true"
    ? "Email delivery failed. Check SMTP configuration."
    : "Email delivery is disabled.";
}

export function createAlertService({
  RuleModel = AlertRule,
  AlertModel = Alert,
  HistoryModel = AlertHistory,
  NotificationModel = AlertNotification,
  MonitorModel = Monitor,
  ResultModel = MonitoringResult,
  IncidentModel = Incident,
  sendNotification = sendAlertNotification,
  notifications = reliabilityNotificationService,
  now = () => new Date(),
} = {}) {
  async function findRule(userId, ruleId) {
    if (typeof ruleId !== "string" || !mongoose.isObjectIdOrHexString(ruleId)) {
      throw new AlertError(404, "Alert rule not found");
    }
    const rule = await RuleModel.findOne({ _id: ruleId, userId });
    if (!rule) throw new AlertError(404, "Alert rule not found");
    return rule;
  }

  async function findAlert(userId, alertId, status) {
    if (typeof alertId !== "string" || !mongoose.isObjectIdOrHexString(alertId)) {
      throw new AlertError(404, "Alert not found");
    }
    const filter = { _id: alertId, userId };
    if (status) filter.status = status;
    const alert = await AlertModel.findOne(filter);
    if (!alert) throw new AlertError(404, "Alert not found");
    return alert;
  }

  async function writeHistory(alert, eventType, message, value, at = now()) {
    return HistoryModel.create({
      userId: alert.userId,
      alertId: alert._id,
      ruleId: alert.ruleId,
      monitorId: alert.monitorId,
      ruleName: alert.ruleName,
      monitorName: alert.monitorName,
      conditionType: alert.conditionType,
      eventType,
      severity: alert.severity,
      value: value ?? alert.currentValue,
      threshold: alert.threshold,
      unit: alert.unit,
      message,
      at,
      ...(alert.incidentId ? { incidentId: alert.incidentId } : {}),
    });
  }

  async function notify(alert, rule, eventType, message) {
    const preferenceEventType =
      eventType === "recovered"
        ? "recovery"
        : {
            high_p95_latency: "highLatency",
            high_error_rate: "highErrorRate",
            api_down: "down",
          }[alert.conditionType];
    const channels = await notifications.getAllowedChannels(
      alert.userId,
      preferenceEventType,
      alert.severity,
    );
    await notifications.publish(
      {
        userId: alert.userId,
        eventType: preferenceEventType,
        severity: alert.severity,
        title: `[${alert.severity}] ${alert.monitorName}: ${rule.name}`,
        message,
        entityType: "alert",
        entityId: String(alert._id),
        alertId: alert._id,
        monitorId: alert.monitorId,
        monitorName: alert.monitorName,
        sourceKey: `alert:${alert._id}:${eventType}`,
      },
      { channels: channels.filter((channel) => channel !== "email") },
    );
    if (!channels.includes("email")) return null;

    const deduplicationKey = `${alert._id}:${eventType}`;
    let notification;
    try {
      notification = await NotificationModel.create({
        userId: alert.userId,
        alertId: alert._id,
        ruleId: rule._id,
        monitorId: alert.monitorId,
        eventType,
        deduplicationKey,
        destination: rule.destination,
        status: "pending",
      });
    } catch (error) {
      if (error?.code === 11000) return null;
      throw error;
    }

    try {
      await sendNotification({
        to: rule.destination,
        subject: `[${alert.severity}] ${alert.monitorName}: ${rule.name}`,
        text: `${message}\n\nMonitor: ${alert.monitorName}\nRule: ${rule.name}\nCondition: ${conditionLabel(rule.conditionType)} ${rule.conditionType === "api_down" ? "<" : ">"} ${rule.threshold}${alert.unit}\nCurrent value: ${alert.currentValue}${alert.unit}`,
      });
      notification.status = "sent";
      notification.sentAt = now();
    } catch {
      notification.status = "failed";
      notification.failureReason = safeNotificationFailure();
    }
    await notification.save();
    return notification;
  }

  async function activeIncidentId(userId, monitorId) {
    const incident = await IncidentModel.findOne({
      userId,
      monitorId,
      status: { $in: ACTIVE_STATUSES },
    }).select("_id");
    return incident?._id;
  }

  async function evaluateRule(rule, monitor, result) {
    const lockKey = `${rule._id}:${result._id}`;
    if (evaluationLocks.has(lockKey)) return;
    evaluationLocks.add(lockKey);
    try {
      let resultQuery = ResultModel.find({
        userId: monitor.userId,
        monitorId: monitor._id,
      }).sort({ checkedAt: -1 });
      if (rule.evaluation.mode === "checks") {
        resultQuery = resultQuery.limit(rule.evaluation.consecutiveChecks);
      } else {
        const from = new Date(
          new Date(result.checkedAt).getTime() -
            rule.evaluation.windowMinutes * 60 * 1000,
        );
        resultQuery = ResultModel.find({
          userId: monitor.userId,
          monitorId: monitor._id,
          checkedAt: { $gte: from, $lte: result.checkedAt },
        })
          .sort({ checkedAt: -1 })
          .limit(MAX_EVALUATION_RESULTS);
      }
      const results = await resultQuery.lean();
      const metric = calculateMetric(rule, results);
      if (!metric) return;

      const userId = valueId(monitor.userId);
      const monitorId = valueId(monitor._id);
      const activeKey = createAlertKey(userId, monitorId, valueId(rule._id));
      const activeAlert = await AlertModel.findOne({ activeKey, status: "active" });
      const breached = metricBreached(rule, metric);
      const at = new Date(result.checkedAt);

      if (activeAlert && !breached) {
        const recoveredMessage = makeMessage(rule, metric.value, metric.unit, true);
        const recovered = await AlertModel.findOneAndUpdate(
          { _id: activeAlert._id, status: "active" },
          {
            $set: {
              status: "resolved",
              currentValue: metric.value,
              lastObservedAt: at,
              resolvedAt: at,
              resolutionReason: "Condition recovered",
            },
            $unset: { activeKey: 1 },
          },
          { new: true },
        );
        if (recovered) {
          await writeHistory(recovered, "recovered", recoveredMessage, metric.value, at);
          const currentRule = await RuleModel.findOne({
            _id: rule._id,
            userId: monitor.userId,
          });
          if (currentRule) {
            await notify(recovered, currentRule, "recovered", recoveredMessage);
          }
        }
        return;
      }

      if (activeAlert) {
        if (activeAlert.currentValue !== metric.value) {
          await AlertModel.updateOne(
            { _id: activeAlert._id, status: "active" },
            { $set: { currentValue: metric.value, lastObservedAt: at } },
          );
          await writeHistory(
            activeAlert,
            "updated",
            makeMessage(rule, metric.value, metric.unit),
            metric.value,
            at,
          );
        } else {
          await AlertModel.updateOne(
            { _id: activeAlert._id, status: "active" },
            { $set: { lastObservedAt: at } },
          );
        }
        return;
      }
      if (!breached) return;

      const latestRule = await RuleModel.findOne({
        _id: rule._id,
        userId: monitor.userId,
        enabled: true,
      });
      if (!latestRule) return;
      const cooldownUntil = latestRule.lastTriggeredAt
        ? new Date(latestRule.lastTriggeredAt).getTime() +
          latestRule.cooldownMinutes * 60 * 1000
        : 0;
      if (now().getTime() < cooldownUntil) return;

      const incidentId = await activeIncidentId(monitor.userId, monitor._id);
      const message = makeMessage(rule, metric.value, metric.unit);
      let alert;
      try {
        alert = await AlertModel.create({
          userId: monitor.userId,
          monitorId: monitor._id,
          monitorName: monitor.name,
          ruleId: rule._id,
          ruleName: rule.name,
          conditionType: rule.conditionType,
          threshold: rule.threshold,
          currentValue: metric.value,
          unit: metric.unit,
          severity: rule.severity,
          status: "active",
          activeKey,
          triggeredAt: at,
          lastObservedAt: at,
          ...(incidentId ? { incidentId } : {}),
        });
      } catch (error) {
        if (error?.code === 11000) return;
        throw error;
      }
      await RuleModel.updateOne(
        { _id: latestRule._id, userId: monitor.userId },
        { $set: { lastTriggeredAt: at } },
      );
      await writeHistory(alert, "triggered", message, metric.value, at);
      await notify(alert, latestRule, "triggered", message);
    } finally {
      evaluationLocks.delete(lockKey);
    }
  }

  async function closeAlert(alert, eventType, reason) {
    const at = now();
    const updated = await AlertModel.findOneAndUpdate(
      { _id: alert._id, status: "active" },
      {
        $set: {
          status: "resolved",
          resolvedAt: at,
          resolutionReason: reason,
        },
        $unset: { activeKey: 1 },
      },
      { new: true },
    );
    if (updated) {
      await writeHistory(updated, eventType, reason, updated.currentValue, at);
    }
    return updated;
  }

  async function resolveRuleAlerts(userId, ruleId, eventType, reason) {
    const activeAlerts = await AlertModel.find({
      userId,
      ruleId,
      status: "active",
    }).lean();
    for (const alert of activeAlerts) await closeAlert(alert, eventType, reason);
  }

  return {
    async listRules(userId, query = {}) {
      const { page, limit, skip } = validatePage(query);
      const filter = { userId };
      if (query.monitorId !== undefined) {
        if (!mongoose.isObjectIdOrHexString(query.monitorId)) {
          throw new AlertError(400, "Invalid monitor ID filter");
        }
        filter.monitorId = query.monitorId;
      }
      const [rules, total] = await Promise.all([
        RuleModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
        RuleModel.countDocuments(filter),
      ]);
      return {
        rules,
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      };
    },

    async createRule(userId, input) {
      const value = normalizeRuleInput(input);
      const monitor = await MonitorModel.findOne({
        _id: value.monitorId,
        userId,
      });
      if (!monitor) throw new AlertError(404, "Monitor not found");
      return RuleModel.create({
        ...value,
        monitorId: monitor._id,
        monitorName: monitor.name,
        userId,
      });
    },

    async updateRule(userId, ruleId, input) {
      const rule = await findRule(userId, ruleId);
      const value = normalizeRuleInput(input, rule);
      const monitor = await MonitorModel.findOne({
        _id: value.monitorId,
        userId,
      });
      if (!monitor) throw new AlertError(404, "Monitor not found");
      const evaluationChanged =
        rule.evaluation.mode !== value.evaluation.mode ||
        rule.evaluation.consecutiveChecks !== value.evaluation.consecutiveChecks ||
        rule.evaluation.windowMinutes !== value.evaluation.windowMinutes;
      const conditionChanged =
        String(rule.monitorId) !== String(monitor._id) ||
        rule.conditionType !== value.conditionType ||
        rule.threshold !== value.threshold ||
        evaluationChanged;
      Object.assign(rule, value, { monitorId: monitor._id, monitorName: monitor.name });
      await rule.save();
      if (!value.enabled) {
        await resolveRuleAlerts(userId, rule._id, "rule_disabled", "Rule disabled");
      } else if (conditionChanged) {
        await resolveRuleAlerts(
          userId,
          rule._id,
          "resolved",
          "Rule configuration changed",
        );
      }
      return rule;
    },

    async setRuleEnabled(userId, ruleId, enabled) {
      if (typeof enabled !== "boolean") {
        throw new AlertError(400, "Rule enabled state must be a boolean");
      }
      const rule = await findRule(userId, ruleId);
      rule.enabled = enabled;
      await rule.save();
      if (!enabled) {
        await resolveRuleAlerts(userId, rule._id, "rule_disabled", "Rule disabled");
      }
      return rule;
    },

    async deleteRule(userId, ruleId) {
      const rule = await findRule(userId, ruleId);
      await resolveRuleAlerts(userId, rule._id, "rule_deleted", "Rule deleted");
      await RuleModel.deleteOne({ _id: rule._id, userId });
      return { id: valueId(rule._id) };
    },

    async evaluateResult(monitor, result) {
      if (!monitor?.active || !monitor.userId || !monitor._id || !result?._id) return;
      const rules = await RuleModel.find({
        userId: monitor.userId,
        monitorId: monitor._id,
        enabled: true,
      }).lean();
      for (const rule of rules) await evaluateRule(rule, monitor, result);
    },

    async listActive(userId, query = {}) {
      const { page, limit, skip } = validatePage(query);
      const filter = { userId, status: "active" };
      if (query.severity && query.severity !== "all") {
        if (!VALID_SEVERITIES.has(query.severity)) {
          throw new AlertError(400, "Invalid alert severity filter");
        }
        filter.severity = query.severity;
      }
      const [alerts, total] = await Promise.all([
        AlertModel.find(filter).sort({ triggeredAt: -1 }).skip(skip).limit(limit).lean(),
        AlertModel.countDocuments(filter),
      ]);
      return {
        alerts,
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      };
    },

    async listHistory(userId, query = {}) {
      const { page, limit, skip } = validatePage(query);
      const filter = { userId };
      if (query.eventType !== undefined) {
        const validEvents = [
          "triggered",
          "updated",
          "recovered",
          "resolved",
          "rule_disabled",
          "rule_deleted",
          "monitor_paused",
          "monitor_deleted",
        ];
        if (!validEvents.includes(query.eventType)) {
          throw new AlertError(400, "Invalid alert history event filter");
        }
        filter.eventType = query.eventType;
      }
      const [events, total] = await Promise.all([
        HistoryModel.find(filter).sort({ at: -1 }).skip(skip).limit(limit).lean(),
        HistoryModel.countDocuments(filter),
      ]);
      return {
        events,
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      };
    },

    async listNotifications(userId, query = {}) {
      const { page, limit, skip } = validatePage(query);
      const filter = { userId };
      if (query.status && query.status !== "all") {
        if (!["pending", "sent", "failed"].includes(query.status)) {
          throw new AlertError(400, "Invalid notification status filter");
        }
        filter.status = query.status;
      }
      const [notifications, total] = await Promise.all([
        NotificationModel.find(filter)
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limit)
          .lean(),
        NotificationModel.countDocuments(filter),
      ]);
      return {
        notifications,
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      };
    },

    async getStatistics(userId) {
      const today = now();
      const startOfDay = new Date(
        Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()),
      );
      const [activeAlerts, triggeredToday, rulesEnabled, notificationsSent, notificationsFailed] =
        await Promise.all([
          AlertModel.countDocuments({ userId, status: "active" }),
          AlertModel.countDocuments({ userId, triggeredAt: { $gte: startOfDay } }),
          RuleModel.countDocuments({ userId, enabled: true }),
          NotificationModel.countDocuments({
            userId,
            status: "sent",
            sentAt: { $gte: startOfDay },
          }),
          NotificationModel.countDocuments({
            userId,
            status: "failed",
            createdAt: { $gte: startOfDay },
          }),
        ]);
      return {
        activeAlerts,
        triggeredToday,
        rulesEnabled,
        notificationsSent,
        notificationsFailed,
      };
    },

    async resolveAlert(userId, alertId) {
      const alert = await findAlert(userId, alertId, "active");
      const resolved = await closeAlert(alert, "resolved", "Resolved by user");
      if (!resolved) throw new AlertError(409, "Alert was already resolved");
      return resolved;
    },

    async pauseMonitor(userId, monitorId, deleted = false) {
      const activeAlerts = await AlertModel.find({
        userId,
        monitorId,
        status: "active",
      }).lean();
      const eventType = deleted ? "monitor_deleted" : "monitor_paused";
      const reason = deleted ? "Monitor deleted" : "Monitoring disabled";
      for (const alert of activeAlerts) await closeAlert(alert, eventType, reason);
      if (deleted) await RuleModel.deleteMany({ userId, monitorId });
    },

    async dashboard(userId) {
      const [statistics, activeAlerts, history, rules, notifications] = await Promise.all([
        this.getStatistics(userId),
        this.listActive(userId, { page: 1, limit: 20 }),
        this.listHistory(userId, { page: 1, limit: 20 }),
        this.listRules(userId, { page: 1, limit: 100 }),
        this.listNotifications(userId, { page: 1, limit: 20 }),
      ]);
      return {
        statistics,
        activeAlerts: activeAlerts.alerts,
        history: history.events,
        rules: rules.rules,
        notifications: notifications.notifications,
      };
    },
  };
}

export const alertService = createAlertService();
