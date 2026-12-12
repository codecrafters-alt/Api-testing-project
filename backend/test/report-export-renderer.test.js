import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { makeCsv, makePdf } from "../src/services/report-export-renderer.js";

const exportedAt = new Date("2026-12-07T08:30:00.000Z");
const createdAt = new Date("2026-12-06T08:30:00.000Z");

function reportFixture(overrides = {}) {
  return {
    _id: "saved-report-identifier",
    name: "API Performance Summary",
    type: "api_performance_summary",
    from: new Date("2026-12-01T00:00:00.000Z"),
    to: new Date("2026-12-07T00:00:00.000Z"),
    createdAt,
    generatedAt: createdAt,
    creator: {
      name: "Original Investigator",
      email: "investigator@example.invalid",
    },
    snapshot: {
      metrics: {
        totalChecks: 120,
        successfulChecks: 108,
        failedChecks: 12,
        uptimePercentage: 90,
        errorRatePercentage: 10,
        averageResponseTime: 45.5,
        minimumResponseTime: 20,
        maximumResponseTime: 140,
        p95Latency: 110,
        p99Latency: 135,
        totalMonitors: 1,
        activeMonitors: 1,
        confirmedDowntimeMs: 120000,
        incidents: { total: 2 },
      },
      performanceRows: [
        {
          monitorId: "internal-monitor-id",
          name: "Payments API",
          active: true,
          totalChecks: 120,
          successfulChecks: 108,
          failedChecks: 12,
          availabilityPercentage: 90,
          errorRatePercentage: 10,
          averageResponseTime: 45.5,
          p95Latency: 110,
          p99Latency: 135,
        },
      ],
      trend: [
        {
          at: new Date("2026-12-01T00:00:00.000Z"),
          totalChecks: 4,
          successfulChecks: 3,
          failedChecks: 1,
          uptimePercentage: 75,
          averageResponseTime: 50,
        },
        {
          at: new Date("2026-12-01T06:00:00.000Z"),
          totalChecks: 0,
          successfulChecks: 0,
          failedChecks: 0,
          uptimePercentage: null,
          averageResponseTime: null,
        },
      ],
    },
    ...overrides,
  };
}

describe("report export renderer", () => {
  it("renders readable CSV identity, labels, and populated trend rows without internal paths", () => {
    const csv = makeCsv(reportFixture(), {
      exporter: { name: "Exporting Engineer" },
      exportedAt,
    }).toString("utf8");

    assert.match(csv, /"Prepared By \(Investigator\)","Original Investigator"/);
    assert.match(csv, /"Exported By","Exporting Engineer"/);
    assert.match(csv, /"Exported At",/);
    assert.match(csv, /"Report ID","saved-report-identifier"/);
    assert.match(csv, /Successful checks/);
    assert.match(csv, /MONITOR-WISE PERFORMANCE/);
    assert.match(csv, /P95 Latency/);
    assert.match(csv, /1 empty intervals were omitted/);
    assert.doesNotMatch(csv, /metrics\.totalChecks|performanceRows\[1\]|trend\[1\]\.at/);
    assert.doesNotMatch(csv, /internal-monitor-id/);
    assert.doesNotMatch(csv, /Unavailable,""/);
  });

  it("labels unavailable metrics and omits empty trend records for a no-data report", () => {
    const report = reportFixture({
      type: "slo_compliance",
      name: "SLO Compliance",
      creator: { name: "", email: "must-not-be-used@example.invalid" },
      createdAt: undefined,
      snapshot: {
        metrics: {
          totalChecks: 0,
          successfulChecks: 0,
          failedChecks: 0,
          uptimePercentage: null,
          errorRatePercentage: null,
          averageResponseTime: null,
          minimumResponseTime: null,
          maximumResponseTime: null,
          p95Latency: null,
          p99Latency: null,
          totalMonitors: 1,
          activeMonitors: 0,
          confirmedDowntimeMs: 0,
          incidents: { total: 0 },
        },
        performanceRows: [],
        trend: [
          { at: new Date("2026-12-01T00:00:00.000Z"), totalChecks: 0 },
          { at: new Date("2026-12-01T06:00:00.000Z"), totalChecks: 0 },
        ],
        slo: {
          targetAvailability: 99.9,
          measuredAvailability: null,
          status: "no_data",
          allowedDowntimeMs: 604800,
          confirmedDowntimeMs: null,
          remainingBudgetMs: null,
        },
      },
    });
    const csv = makeCsv(report, {
      exporter: { name: "", email: "must-not-be-used@example.invalid" },
      exportedAt,
    }).toString("utf8");

    assert.match(csv, /"Prepared By \(Investigator\)","Unavailable"/);
    assert.match(csv, /"Created At","Unavailable"/);
    assert.match(csv, /"Exported By","Unavailable"/);
    assert.doesNotMatch(csv, /must-not-be-used@example\.invalid/);
    assert.match(csv, /No monitoring checks/);
    assert.match(csv, /Insufficient data \(0 checks; needs 20\)/);
    assert.match(csv, /Insufficient data \(0 checks; needs 100\)/);
    assert.match(csv, /No data - cannot determine compliance/);
    assert.match(csv, /2 empty intervals were omitted/);
    assert.doesNotMatch(csv, /"0%"/);
    assert.doesNotMatch(csv, /trend\[\d+\]/);
  });

  it("does not interpret a missing check count as zero checks", () => {
    const report = reportFixture({
      snapshot: {
        metrics: {
          successfulChecks: 0,
          failedChecks: 0,
          uptimePercentage: null,
          errorRatePercentage: null,
          p95Latency: null,
          p99Latency: null,
        },
        performanceRows: [],
        trend: [],
      },
    });
    const csv = makeCsv(report, {
      exporter: { name: "Exporting Engineer" },
      exportedAt,
    }).toString("utf8");

    assert.match(csv, /monitoring check count is unavailable/);
    assert.match(csv, /N\/A - monitoring check count unavailable/);
    assert.doesNotMatch(csv, /No monitoring checks were recorded/);
  });

  it("explains insufficient P95/P99 samples instead of printing blank values", () => {
    const report = reportFixture({
      snapshot: {
        metrics: {
          totalChecks: 12,
          successfulChecks: 10,
          failedChecks: 2,
          uptimePercentage: 83.33,
          errorRatePercentage: 16.67,
          averageResponseTime: 50,
          minimumResponseTime: 20,
          maximumResponseTime: 100,
          p95Latency: null,
          p99Latency: null,
          totalMonitors: 1,
          activeMonitors: 1,
          confirmedDowntimeMs: 120000,
          incidents: { total: 0 },
        },
        performanceRows: [
          {
            name: "Low-sample API",
            active: true,
            totalChecks: 12,
            successfulChecks: 10,
            failedChecks: 2,
            availabilityPercentage: 83.33,
            errorRatePercentage: 16.67,
            averageResponseTime: 50,
            p95Latency: null,
            p99Latency: null,
          },
        ],
        trend: [],
      },
    });
    const csv = makeCsv(report, {
      exporter: { name: "Exporting Engineer" },
      exportedAt,
    }).toString("utf8");

    assert.match(csv, /Insufficient data \(12 checks; needs 20\)/);
    assert.match(csv, /Insufficient data \(12 checks; needs 100\)/);
    assert.doesNotMatch(csv, /"P95 latency",""/);
    assert.doesNotMatch(csv, /"P99 latency",""/);
  });

  it("creates a multi-page PDF with saved investigator identity and separate exporter metadata", async () => {
    const rows = Array.from({ length: 180 }, (_, index) => ({
      checkedAt: new Date(exportedAt.getTime() - index * 60_000),
      statusCode: index % 8 === 0 ? 500 : 200,
      success: index % 8 !== 0,
      responseTime: 30 + index,
      errorMessage: index % 8 === 0 ? "Recorded timeout evidence" : undefined,
    }));
    const report = reportFixture({
      type: "incident_post_mortem",
      name: "Payments API Incident Post-Mortem",
      snapshot: {
        metrics: reportFixture().snapshot.metrics,
        performanceRows: reportFixture().snapshot.performanceRows,
        trend: reportFixture().snapshot.trend,
        incident: {
          title: "Payments API repeated failures",
          severity: "SEV-1",
          status: "resolved",
          monitorName: "Payments API",
          startedAt: createdAt,
          detectedAt: createdAt,
          resolvedAt: exportedAt,
          durationMs: 86400000,
          failureCount: 3,
          timeline: [],
          investigation: {
            summary: "The service returned recorded server errors.",
            possibleCauses: ["A dependency may have been unavailable."],
            immediateActions: ["Check the dependency health endpoint."],
            evidence: ["Three failures were recorded before recovery."],
            confidence: { level: "medium", explanation: "Supported by the stored checks." },
            generatedAt: createdAt,
          },
        },
        evidence: { totalChecks: rows.length, truncated: false, checks: rows },
      },
    });
    const pdf = await makePdf(report, {
      exporter: { name: "Exporting Engineer" },
      exportedAt,
    });
    const raw = pdf.toString("latin1");
    const pageCount = (raw.match(/\/Type\s*\/Page\b/g) ?? []).length;

    assert.equal(pdf.subarray(0, 5).toString("ascii"), "%PDF-");
    assert.ok(pageCount > 1, "long evidence tables should flow onto additional pages");
  });
});
