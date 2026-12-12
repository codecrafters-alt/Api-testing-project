import mongoose from "mongoose";
import Incident from "../model/incident.model.js";
import MonitoringResult from "../model/monitoring-result.model.js";
import Monitor from "../model/monitor.model.js";

const RANGES = {
  "1h": { durationMs: 60 * 60 * 1000, unit: "minute", binSize: 5 },
  "24h": { durationMs: 24 * 60 * 60 * 1000, unit: "hour", binSize: 1 },
  "7d": { durationMs: 7 * 24 * 60 * 60 * 1000, unit: "hour", binSize: 6 },
  "30d": { durationMs: 30 * 24 * 60 * 60 * 1000, unit: "day", binSize: 1 },
};
const ACTIVE_STATUSES = ["active", "acknowledged"];
const MIN_P95_SAMPLES = 20;
const MIN_P99_SAMPLES = 100;
const MAX_CUSTOM_RANGE_MS = 366 * 24 * 60 * 60 * 1000;

function customRangeConfig(durationMs) {
  if (durationMs <= 24 * 60 * 60 * 1000) {
    return { unit: "hour", binSize: 1 };
  }
  if (durationMs <= 7 * 24 * 60 * 60 * 1000) {
    return { unit: "hour", binSize: 6 };
  }
  return { unit: "day", binSize: 1 };
}

export class TelemetryError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function percentileValues(values, count) {
  return {
    p95: count >= MIN_P95_SAMPLES ? values?.[0] ?? null : null,
    p99: count >= MIN_P99_SAMPLES ? values?.[1] ?? null : null,
  };
}

function accumulateDowntime(incidents, from, to, now) {
  let totalMs = 0;
  for (const incident of incidents) {
    if (["high_latency"].includes(incident.conditionKey)) continue;
    let openAt = null;
    const events = [...(incident.timeline ?? [])].sort(
      (left, right) => new Date(left.at).getTime() - new Date(right.at).getTime(),
    );
    for (const event of events) {
      if (event.type === "failure_detected" || event.type === "additional_failure") {
        if (openAt === null) openAt = new Date(event.at).getTime();
      } else if (event.type === "recovery_detected" && openAt !== null) {
        const intervalStart = Math.max(openAt, from.getTime());
        const intervalEnd = Math.min(new Date(event.at).getTime(), to.getTime());
        totalMs += Math.max(0, intervalEnd - intervalStart);
        openAt = null;
      }
    }
    if (openAt !== null && incident.status !== "resolved") {
      const intervalStart = Math.max(openAt, from.getTime());
      const intervalEnd = Math.min(now.getTime(), to.getTime());
      totalMs += Math.max(0, intervalEnd - intervalStart);
    }
  }
  return totalMs;
}

export function createTelemetryService({
  ResultModel = MonitoringResult,
  IncidentModel = Incident,
  MonitorModel = Monitor,
  now = () => new Date(),
} = {}) {
  return {
    async getOverview(
      userId,
      { range = "24h", monitorId, from: fromInput, to: toInput } = {},
    ) {
      const hasCustomRange = fromInput !== undefined || toInput !== undefined;
      const currentTime = now();
      let from;
      let until;
      let rangeConfig;
      if (hasCustomRange) {
        const validInput = (value) =>
          (typeof value === "string" && value.trim().length > 0) ||
          (value instanceof Date && !Number.isNaN(value.getTime()));
        if (!validInput(fromInput) || !validInput(toInput)) {
          throw new TelemetryError(400, "Invalid telemetry date range");
        }
        const parsedFrom = new Date(fromInput);
        const parsedTo = new Date(toInput);
        if (
          fromInput === undefined ||
          toInput === undefined ||
          Number.isNaN(parsedFrom.getTime()) ||
          Number.isNaN(parsedTo.getTime()) ||
          parsedFrom > parsedTo ||
          parsedTo > currentTime ||
          parsedTo.getTime() - parsedFrom.getTime() > MAX_CUSTOM_RANGE_MS
        ) {
          throw new TelemetryError(400, "Invalid telemetry date range");
        }
        from = parsedFrom;
        until = parsedTo;
        rangeConfig = customRangeConfig(until.getTime() - from.getTime());
      } else {
        rangeConfig = RANGES[range];
        if (!rangeConfig) {
          throw new TelemetryError(400, "Unsupported telemetry time range");
        }
        until = currentTime;
        from = new Date(until.getTime() - rangeConfig.durationMs);
      }
      const match = { userId, checkedAt: { $gte: from, $lte: until } };
      if (monitorId !== undefined) {
        if (
          typeof monitorId !== "string" ||
          !mongoose.isObjectIdOrHexString(monitorId)
        ) {
          throw new TelemetryError(400, "Invalid monitor ID");
        }
        const ownedMonitor = await MonitorModel.findOne({ _id: monitorId, userId });
        if (!ownedMonitor) throw new TelemetryError(404, "Monitor not found");
        match.monitorId = new mongoose.Types.ObjectId(monitorId);
      }

      const [aggregation, incidentCounts, outageIncidents] = await Promise.all([
        ResultModel.aggregate([
          { $match: match },
          {
            $facet: {
              summary: [
                {
                  $group: {
                    _id: null,
                    totalChecks: { $sum: 1 },
                    successfulChecks: { $sum: { $cond: ["$success", 1, 0] } },
                    failedChecks: { $sum: { $cond: ["$success", 0, 1] } },
                    averageResponseTime: { $avg: "$responseTime" },
                    minimumResponseTime: { $min: "$responseTime" },
                    maximumResponseTime: { $max: "$responseTime" },
                    percentiles: {
                      $percentile: {
                        input: "$responseTime",
                        p: [0.95, 0.99],
                        method: "approximate",
                      },
                    },
                  },
                },
              ],
              series: [
                {
                  $group: {
                    _id: {
                      $dateTrunc: {
                        date: "$checkedAt",
                        unit: rangeConfig.unit,
                        binSize: rangeConfig.binSize,
                      },
                    },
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
                { $sort: { _id: 1 } },
              ],
            },
          },
        ]),
        IncidentModel.aggregate([
          { $match: { userId, detectedAt: { $gte: from, $lte: until } } },
          {
            $facet: {
              total: [{ $count: "count" }],
              bySeverity: [{ $group: { _id: "$severity", count: { $sum: 1 } } }],
              byStatus: [{ $group: { _id: "$status", count: { $sum: 1 } } }],
            },
          },
        ]),
        IncidentModel.find({
          userId,
          conditionKey: { $in: ["consecutive_failures", "repeated_5xx"] },
          startedAt: { $lte: until },
          $or: [
            { startedAt: { $gte: from } },
            { status: { $in: ACTIVE_STATUSES } },
          ],
        })
          .select("conditionKey status timeline")
          .lean(),
      ]);

      const result = aggregation[0] ?? { summary: [], series: [] };
      const totals = result.summary[0] ?? {};
      const totalChecks = totals.totalChecks ?? 0;
      const latencyPercentiles = percentileValues(totals.percentiles, totalChecks);
      const summary = {
        totalChecks,
        successfulChecks: totals.successfulChecks ?? 0,
        failedChecks: totals.failedChecks ?? 0,
        uptimePercentage: totalChecks
          ? ((totals.successfulChecks ?? 0) / totalChecks) * 100
          : null,
        errorRatePercentage: totalChecks
          ? ((totals.failedChecks ?? 0) / totalChecks) * 100
          : null,
        averageResponseTime: totals.averageResponseTime ?? null,
        minimumResponseTime: totals.minimumResponseTime ?? null,
        maximumResponseTime: totals.maximumResponseTime ?? null,
        p95Latency: latencyPercentiles.p95,
        p99Latency: latencyPercentiles.p99,
        p95Available: totalChecks >= MIN_P95_SAMPLES,
        p99Available: totalChecks >= MIN_P99_SAMPLES,
        confirmedDowntimeMs: accumulateDowntime(outageIncidents, from, until, until),
      };
      const counts = incidentCounts[0] ?? {};
      const countBy = (items, keys) =>
        Object.fromEntries(
          keys.map((key) => [
            key,
            items.find((item) => item._id === key)?.count ?? 0,
          ]),
        );
      const incidents = {
        total: counts.total?.[0]?.count ?? 0,
        bySeverity: countBy(counts.bySeverity ?? [], ["SEV-1", "SEV-2", "SEV-3"]),
        byStatus: countBy(counts.byStatus ?? [], ["active", "acknowledged", "resolved"]),
      };

      return {
        range: hasCustomRange ? "custom" : range,
        from,
        to: until,
        summary,
        incidents,
        series: (result.series ?? []).map((bucket) => {
          const bucketPercentiles = percentileValues(
            bucket.percentiles,
            bucket.totalChecks,
          );
          return {
            at: bucket._id,
            totalChecks: bucket.totalChecks,
            successfulChecks: bucket.successfulChecks,
            failedChecks: bucket.failedChecks,
            uptimePercentage:
              bucket.totalChecks > 0
                ? (bucket.successfulChecks / bucket.totalChecks) * 100
                : null,
            errorRatePercentage:
              bucket.totalChecks > 0
                ? (bucket.failedChecks / bucket.totalChecks) * 100
                : null,
            averageResponseTime: bucket.averageResponseTime,
            p95Latency: bucketPercentiles.p95,
            p99Latency: bucketPercentiles.p99,
          };
        }),
      };
    },
  };
}

export const telemetryService = createTelemetryService();
