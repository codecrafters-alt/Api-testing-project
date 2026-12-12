import mongoose from "mongoose";
import Alert from "../model/alert.model.js";
import Incident from "../model/incident.model.js";
import Monitor from "../model/monitor.model.js";
import MonitoringResult from "../model/monitoring-result.model.js";
import Report from "../model/report.model.js";
import ReportExport from "../model/report-export.model.js";
import { telemetryService } from "./telemetry.service.js";
import { makeCsv, makePdf } from "./report-export-renderer.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_RANGE_MS = 366 * DAY_MS;
const MAX_MONITORS = 500;
const MAX_EVIDENCE_CHECKS = 500;
const MAX_TIMELINE_EVENTS = 500;
const REPORT_TYPES = new Set([
  "api_performance_summary",
  "incident_post_mortem",
  "slo_compliance",
]);
const REPORT_NAMES = {
  api_performance_summary: "API Performance Summary",
  incident_post_mortem: "Incident Post-Mortem",
  slo_compliance: "SLO Compliance",
};
const VALID_SEVERITIES = new Set(["SEV-1", "SEV-2", "SEV-3"]);
const VALID_INCIDENT_STATUSES = new Set(["active", "acknowledged", "resolved"]);
const VALID_ALERT_STATUSES = new Set(["active", "resolved"]);

export class ReportError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function isValidId(value) {
  return typeof value === "string" && mongoose.isObjectIdOrHexString(value);
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function parsePage(value, fallback, maximum) {
  if (value === undefined) return fallback;
  if (!/^\d+$/.test(String(value))) return NaN;
  const parsed = Number(value);
  return parsed > 0 && parsed <= maximum ? parsed : NaN;
}

function validateRange(fromInput, toInput, now) {
  if (
    typeof fromInput !== "string" ||
    typeof toInput !== "string" ||
    !fromInput.trim() ||
    !toInput.trim()
  ) {
    throw new ReportError(
      400,
      "Choose a valid date range no longer than 366 days and not in the future.",
    );
  }
  const from = new Date(fromInput);
  const to = new Date(toInput);
  if (
    fromInput === undefined ||
    toInput === undefined ||
    Number.isNaN(from.getTime()) ||
    Number.isNaN(to.getTime()) ||
    from > to ||
    to > now ||
    to.getTime() - from.getTime() > MAX_RANGE_MS
  ) {
    throw new ReportError(
      400,
      "Choose a valid date range no longer than 366 days and not in the future.",
    );
  }
  return { from, to };
}

function percentileValues(values, count) {
  return {
    p95Latency: count >= 20 ? values?.[0] ?? null : null,
    p99Latency: count >= 100 ? values?.[1] ?? null : null,
  };
}

function periodStart(value, config) {
  const date = new Date(value);
  if (config.unit === "day") {
    date.setUTCHours(0, 0, 0, 0);
    return date;
  }
  const bucketHour = Math.floor(date.getUTCHours() / config.binSize) * config.binSize;
  date.setUTCHours(bucketHour, 0, 0, 0);
  return date;
}

function trendConfig(durationMs) {
  if (durationMs <= DAY_MS) return { unit: "hour", binSize: 1 };
  if (durationMs <= 7 * DAY_MS) return { unit: "hour", binSize: 6 };
  return { unit: "day", binSize: 1 };
}

function fillTrend(series, from, to) {
  const durationMs = to.getTime() - from.getTime();
  const config = trendConfig(durationMs);
  const intervalMs =
    config.unit === "day" ? DAY_MS : config.binSize * 60 * 60 * 1000;
  const actual = new Map(series.map((item) => [new Date(item.at).toISOString(), item]));
  const start = periodStart(from, config);
  const buckets = [];
  for (let at = start; at <= to && buckets.length <= 367; at = new Date(at.getTime() + intervalMs)) {
    const key = at.toISOString();
    buckets.push(
      actual.get(key) ?? {
        at: new Date(at),
        totalChecks: 0,
        successfulChecks: 0,
        failedChecks: 0,
        uptimePercentage: null,
        errorRatePercentage: null,
        averageResponseTime: null,
        p95Latency: null,
        p99Latency: null,
      },
    );
  }
  return buckets;
}

function cleanIdentity(user) {
  const userId = user?._id ?? user?.id;
  const name = typeof user?.name === "string" ? user.name.trim() : "";
  const email = typeof user?.email === "string" ? user.email.trim().toLowerCase() : "";
  if (!userId || !name || !email) {
    throw new ReportError(401, "Authenticated user identity is unavailable.");
  }
  return { userId, name, email };
}

function toReportSummary(report) {
  return {
    id: String(report._id),
    name: report.name,
    type: report.type,
    from: report.from,
    to: report.to,
    generatedAt: report.generatedAt,
    creator: report.creator,
  };
}

export function createReportService({
  ReportModel = Report,
  ExportModel = ReportExport,
  MonitorModel = Monitor,
  ResultModel = MonitoringResult,
  IncidentModel = Incident,
  AlertModel = Alert,
  telemetry = telemetryService,
  now = () => new Date(),
} = {}) {
  async function findReport(userId, id) {
    if (!isValidId(id)) throw new ReportError(404, "Report not found");
    const report = await ReportModel.findOne({ _id: id, userId });
    if (!report) throw new ReportError(404, "Report not found");
    return report;
  }

  async function buildPerformance(userId, range, monitorId) {
    const filter = { userId, checkedAt: { $gte: range.from, $lte: range.to } };
    if (monitorId) filter.monitorId = monitorId;
    const overviewOptions = { from: range.from, to: range.to };
    if (monitorId) overviewOptions.monitorId = String(monitorId);
    const [overview, monitors, aggregates] = await Promise.all([
      telemetry.getOverview(userId, overviewOptions),
      MonitorModel.find(monitorId ? { _id: monitorId, userId } : { userId })
        .select("_id name active")
        .sort({ name: 1 })
        .limit(MAX_MONITORS + 1)
        .lean(),
      ResultModel.aggregate([
        { $match: filter },
        {
          $group: {
            _id: "$monitorId",
            totalChecks: { $sum: 1 },
            successfulChecks: { $sum: { $cond: ["$success", 1, 0] } },
            failedChecks: { $sum: { $cond: ["$success", 0, 1] } },
            averageResponseTime: { $avg: "$responseTime" },
            percentiles: {
              $percentile: {
                input: "$responseTime",
                p: [0.95, 0.99],
                method: "approximate",
              },
            },
          },
        },
      ]),
    ]);
    if (monitors.length > MAX_MONITORS) {
      throw new ReportError(
        400,
        `Reports support at most ${MAX_MONITORS} monitored APIs at a time.`,
      );
    }
    const byMonitor = new Map(aggregates.map((item) => [String(item._id), item]));
    const performanceRows = monitors.map((monitor) => {
      const aggregate = byMonitor.get(String(monitor._id));
      const totalChecks = aggregate?.totalChecks ?? 0;
      const percentiles = percentileValues(aggregate?.percentiles, totalChecks);
      return {
        monitorId: String(monitor._id),
        name: monitor.name,
        active: monitor.active,
        totalChecks,
        successfulChecks: aggregate?.successfulChecks ?? 0,
        failedChecks: aggregate?.failedChecks ?? 0,
        availabilityPercentage: totalChecks
          ? ((aggregate.successfulChecks ?? 0) / totalChecks) * 100
          : null,
        errorRatePercentage: totalChecks
          ? ((aggregate.failedChecks ?? 0) / totalChecks) * 100
          : null,
        averageResponseTime: aggregate?.averageResponseTime ?? null,
        ...percentiles,
      };
    });
    const totalMonitors = monitors.length;
    const activeMonitors = monitors.filter((monitor) => monitor.active).length;
    const trend = fillTrend(overview.series, range.from, range.to);
    return {
      metrics: {
        ...overview.summary,
        totalMonitors,
        activeMonitors,
        incidents: overview.incidents,
      },
      performanceRows,
      trend,
    };
  }

  async function create(user, input = {}) {
    const identity = cleanIdentity(user);
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw new ReportError(400, "Report request must be a JSON object.");
    }
    const allowed = new Set([
      "type",
      "from",
      "to",
      "incidentId",
      "targetAvailability",
    ]);
    if (Object.keys(input).some((key) => !allowed.has(key))) {
      throw new ReportError(400, "Report request contains unsupported fields.");
    }
    if (!REPORT_TYPES.has(input.type)) {
      throw new ReportError(400, "Unsupported report type.");
    }
    if (
      input.type === "slo_compliance" &&
      (typeof input.targetAvailability !== "number" ||
        !Number.isFinite(input.targetAvailability) ||
        input.targetAvailability < 0 ||
        input.targetAvailability > 100)
    ) {
      throw new ReportError(
        400,
        "An explicit SLO availability target between 0 and 100 percent is required.",
      );
    }
    if (
      input.type !== "slo_compliance" &&
      input.targetAvailability !== undefined
    ) {
      throw new ReportError(400, "SLO target applies only to SLO compliance reports.");
    }
    const range = validateRange(input.from, input.to, now());
    let snapshot;
    let reportName = REPORT_NAMES[input.type];

    if (input.type === "incident_post_mortem") {
      if (!isValidId(input.incidentId)) {
        throw new ReportError(400, "Choose an incident for the post-mortem report.");
      }
      const incident = await IncidentModel.findOne({
        _id: input.incidentId,
        userId: identity.userId,
      }).lean();
      if (!incident) throw new ReportError(404, "Incident not found");
      if (
        new Date(incident.detectedAt) < range.from ||
        new Date(incident.detectedAt) > range.to
      ) {
        throw new ReportError(400, "The selected incident is outside this date range.");
      }
      const evidenceFilter = {
        userId: identity.userId,
        monitorId: incident.monitorId,
        checkedAt: { $gte: range.from, $lte: range.to },
      };
      const [performance, totalEvidence, evidence] = await Promise.all([
        buildPerformance(identity.userId, range, incident.monitorId),
        ResultModel.countDocuments(evidenceFilter),
        ResultModel.find(evidenceFilter)
          .select("checkedAt responseTime statusCode success errorMessage")
          .sort({ checkedAt: -1 })
          .limit(MAX_EVIDENCE_CHECKS)
          .lean(),
      ]);
      evidence.reverse();
      reportName = `${incident.monitorName} Incident Post-Mortem`;
      snapshot = {
        incident: {
          id: String(incident._id),
          incidentCode: `INC-${String(incident._id).slice(-6).toUpperCase()}`,
          title: incident.title,
          monitorId: String(incident.monitorId),
          monitorName: incident.monitorName,
          conditionKey: incident.conditionKey,
          severity: incident.severity,
          status: incident.status,
          triggerType: incident.triggerType,
          startedAt: incident.startedAt,
          detectedAt: incident.detectedAt,
          recoveredAt: incident.recoveredAt ?? null,
          resolvedAt: incident.resolvedAt ?? null,
          durationMs: Math.max(
            0,
            (incident.resolvedAt ?? now()).getTime() - new Date(incident.startedAt).getTime(),
          ),
          failureCount: incident.failureCount,
          timeline: (incident.timeline ?? []).slice(-MAX_TIMELINE_EVENTS),
          timelineTruncated: (incident.timeline ?? []).length > MAX_TIMELINE_EVENTS,
          investigation: incident.investigation ?? null,
        },
        metrics: performance.metrics,
        performanceRows: performance.performanceRows,
        trend: performance.trend,
        evidence: {
          totalChecks: totalEvidence,
          truncated: totalEvidence > evidence.length,
          checks: evidence,
        },
      };
    } else {
      const performance = await buildPerformance(identity.userId, range);
      snapshot = {
        metrics: performance.metrics,
        performanceRows: performance.performanceRows,
        trend: performance.trend,
      };
      if (input.type === "slo_compliance") {
        const target = input.targetAvailability;
        const availability = performance.metrics.uptimePercentage;
        const allowedDowntimeMs =
          (range.to.getTime() - range.from.getTime()) * (1 - target / 100);
        const confirmedDowntimeMs =
          availability === null
            ? null
            : performance.metrics.confirmedDowntimeMs ?? 0;
        snapshot.slo = {
          targetAvailability: target,
          measuredAvailability: availability,
          status:
            availability === null
              ? "no_data"
              : availability >= target
                ? "met"
                : "missed",
          allowedDowntimeMs,
          confirmedDowntimeMs,
          remainingBudgetMs:
            availability === null
              ? null
              : allowedDowntimeMs - confirmedDowntimeMs,
        };
        snapshot.metrics.targetAvailability = target;
      }
    }

    const report = await ReportModel.create({
      userId: identity.userId,
      type: input.type,
      name: reportName,
      from: range.from,
      to: range.to,
      generatedAt: now(),
      creator: identity,
      snapshot,
    });
    return report;
  }

  async function list(userId, query = {}) {
    const page = parsePage(query.page, 1, 100000);
    const limit = parsePage(query.limit, 20, 100);
    if (!Number.isInteger(page) || !Number.isInteger(limit)) {
      throw new ReportError(400, "Invalid report pagination.");
    }
    const filter = { userId };
    if (query.type && query.type !== "all") {
      if (!REPORT_TYPES.has(query.type)) throw new ReportError(400, "Invalid report type filter.");
      filter.type = query.type;
    }
    if (query.status && query.status !== "all" && query.status !== "ready") {
      throw new ReportError(400, "Invalid report status filter.");
    }
    if (query.search !== undefined) {
      if (typeof query.search !== "string" || query.search.length > 120) {
        throw new ReportError(400, "Report search must be at most 120 characters.");
      }
      filter.name = new RegExp(escapeRegex(query.search.trim()), "i");
    }
    const [reports, total] = await Promise.all([
      ReportModel.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      ReportModel.countDocuments(filter),
    ]);
    return {
      reports: reports.map(toReportSummary),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    };
  }

  async function get(userId, id) {
    const report = await findReport(userId, id);
    const value = report.toObject ? report.toObject() : report;
    return {
      ...toReportSummary(value),
      snapshot: value.snapshot,
    };
  }

  async function remove(userId, id) {
    const report = await findReport(userId, id);
    await ReportModel.deleteOne({ _id: report._id, userId });
    return { id: String(report._id) };
  }

  async function listOptions(userId, query = {}) {
    const range = validateRange(query.from, query.to, now());
    const [monitors, incidents] = await Promise.all([
      MonitorModel.find({ userId })
        .select("_id name active")
        .sort({ name: 1 })
        .limit(MAX_MONITORS + 1)
        .lean(),
      IncidentModel.find({
        userId,
        detectedAt: { $gte: range.from, $lte: range.to },
      })
        .select("_id title monitorName severity status detectedAt")
        .sort({ detectedAt: -1 })
        .limit(100)
        .lean(),
    ]);
    return {
      monitors: monitors.slice(0, MAX_MONITORS).map((monitor) => ({
        id: String(monitor._id),
        name: monitor.name,
        active: monitor.active,
      })),
      incidents: incidents.map((incident) => ({
        id: String(incident._id),
        title: incident.title,
        monitorName: incident.monitorName,
        severity: incident.severity,
        status: incident.status,
        detectedAt: incident.detectedAt,
      })),
    };
  }

  async function analytics(userId, input = {}) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw new ReportError(400, "Analytics query must be a JSON object.");
    }
    const allowed = new Set([
      "entity",
      "from",
      "to",
      "monitorId",
      "status",
      "severity",
      "success",
      "statusCode",
      "page",
      "limit",
    ]);
    if (Object.keys(input).some((key) => !allowed.has(key))) {
      throw new ReportError(400, "Analytics query contains unsupported fields.");
    }
    if (!["checks", "incidents", "alerts"].includes(input.entity)) {
      throw new ReportError(400, "Choose checks, incidents, or alerts to query.");
    }
    const range = validateRange(input.from, input.to, now());
    const page = parsePage(input.page, 1, 100000);
    const limit = parsePage(input.limit, 25, 100);
    if (!Number.isInteger(page) || !Number.isInteger(limit)) {
      throw new ReportError(400, "Invalid analytics pagination.");
    }
    const filter = {
      userId,
      [input.entity === "checks"
        ? "checkedAt"
        : input.entity === "incidents"
          ? "detectedAt"
          : "triggeredAt"]: { $gte: range.from, $lte: range.to },
    };
    if (input.monitorId !== undefined) {
      if (!isValidId(input.monitorId)) throw new ReportError(400, "Invalid monitor ID.");
      const ownedMonitor = await MonitorModel.findOne({
        _id: input.monitorId,
        userId,
      });
      if (!ownedMonitor) throw new ReportError(404, "Monitor not found");
      filter.monitorId = input.monitorId;
    }

    let Model;
    let sortField;
    let projection;
    if (input.entity === "checks") {
      Model = ResultModel;
      sortField = "checkedAt";
      projection = "monitorId checkedAt responseTime statusCode success errorMessage";
      if (input.success !== undefined) {
        if (input.success !== true && input.success !== false) {
          throw new ReportError(400, "Check success filter must be a boolean.");
        }
        filter.success = input.success;
      }
      if (input.statusCode !== undefined) {
        const statusCode = Number(input.statusCode);
        if (!Number.isInteger(statusCode) || statusCode < 100 || statusCode > 599) {
          throw new ReportError(400, "HTTP status filter must be between 100 and 599.");
        }
        filter.statusCode = statusCode;
      }
      if (input.status !== undefined || input.severity !== undefined) {
        throw new ReportError(400, "Status and severity filters do not apply to checks.");
      }
    } else if (input.entity === "incidents") {
      Model = IncidentModel;
      sortField = "detectedAt";
      projection =
        "monitorId monitorName title severity status conditionKey detectedAt startedAt recoveredAt resolvedAt failureCount";
      if (input.status !== undefined && input.status !== "all") {
        if (!VALID_INCIDENT_STATUSES.has(input.status)) {
          throw new ReportError(400, "Invalid incident status filter.");
        }
        filter.status = input.status;
      }
      if (input.severity !== undefined && input.severity !== "all") {
        if (!VALID_SEVERITIES.has(input.severity)) {
          throw new ReportError(400, "Invalid severity filter.");
        }
        filter.severity = input.severity;
      }
      if (input.success !== undefined || input.statusCode !== undefined) {
        throw new ReportError(400, "Check filters do not apply to incidents.");
      }
    } else {
      Model = AlertModel;
      sortField = "triggeredAt";
      projection =
        "monitorId monitorName ruleName conditionType severity status triggeredAt lastObservedAt resolvedAt currentValue threshold unit";
      if (input.status !== undefined && input.status !== "all") {
        if (!VALID_ALERT_STATUSES.has(input.status)) {
          throw new ReportError(400, "Invalid alert status filter.");
        }
        filter.status = input.status;
      }
      if (input.severity !== undefined && input.severity !== "all") {
        if (!VALID_SEVERITIES.has(input.severity)) {
          throw new ReportError(400, "Invalid severity filter.");
        }
        filter.severity = input.severity;
      }
      if (input.success !== undefined || input.statusCode !== undefined) {
        throw new ReportError(400, "Check filters do not apply to alerts.");
      }
    }
    const [records, total] = await Promise.all([
      Model.find(filter)
        .select(projection)
        .sort({ [sortField]: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Model.countDocuments(filter),
    ]);
    return {
      entity: input.entity,
      records,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    };
  }

  async function exportReport(user, id, format) {
    if (!["csv", "pdf"].includes(format)) {
      throw new ReportError(400, "Export format must be csv or pdf.");
    }
    const identity = cleanIdentity(user);
    const report = await findReport(identity.userId, id);
    const fileName = `${String(report._id)}.${format}`;
    const exportedAt = new Date(now());
    let content;
    try {
      content =
        format === "csv"
          ? makeCsv(report, { exporter: identity, exportedAt })
          : await makePdf(report, { exporter: identity, exportedAt });
    } catch {
      await ExportModel.create({
        userId: identity.userId,
        reportId: report._id,
        reportName: report.name,
        reportType: report.type,
        exporter: identity,
        format,
        status: "failed",
        failureReason: "Report export generation failed.",
        createdAt: exportedAt,
      });
      throw new ReportError(500, "Report export could not be generated. Try again.");
    }
    await ExportModel.create({
      userId: identity.userId,
      reportId: report._id,
      reportName: report.name,
      reportType: report.type,
      exporter: identity,
      format,
      status: "succeeded",
      fileName,
      createdAt: exportedAt,
    });
    return {
      content,
      fileName,
      contentType: format === "csv" ? "text/csv; charset=utf-8" : "application/pdf",
    };
  }

  async function exportHistory(userId, id) {
    const report = await findReport(userId, id);
    const records = await ExportModel.find({ userId, reportId: report._id })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    return records.map((record) => ({
      id: String(record._id),
      format: record.format,
      status: record.status,
      fileName: record.fileName ?? null,
      failureReason: record.failureReason ?? null,
      exporter: record.exporter,
      createdAt: record.createdAt,
    }));
  }

  return {
    create,
    list,
    get,
    remove,
    listOptions,
    analytics,
    exportReport,
    exportHistory,
  };
}

export const reportService = createReportService();
