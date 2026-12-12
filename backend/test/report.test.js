import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, describe, it } from "node:test";
import cookieParser from "cookie-parser";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { getAuthCookieName, getJwtSecret } from "../src/config/auth.js";
import { errorHandler } from "../src/middlewares/error.middleware.js";
import { createReportRouter } from "../src/routes/report.routes.js";
import { createReportService, ReportError } from "../src/services/report.service.js";

process.env.JWT_SECRET = "test-only-secret-with-at-least-32-characters";
process.env.JWT_COOKIE_NAME = "report_test_auth";
process.env.NODE_ENV = "test";

const OWNER_ID = new mongoose.Types.ObjectId();
const OTHER_ID = new mongoose.Types.ObjectId();
const MONITOR_ID = new mongoose.Types.ObjectId();
const INCIDENT_ID = new mongoose.Types.ObjectId();
const NOW = new Date("2026-03-10T12:00:00.000Z");
const FROM = new Date("2026-03-03T12:00:00.000Z");

function sameValue(left, right) {
  if (left instanceof Date || right instanceof Date) {
    return new Date(left).getTime() === new Date(right).getTime();
  }
  return String(left) === String(right);
}

function matches(record, filter) {
  return Object.entries(filter).every(([key, expected]) => {
    const actual = record[key];
    if (expected && typeof expected === "object" && !(expected instanceof Date)) {
      if ("$gte" in expected && new Date(actual) < expected.$gte) return false;
      if ("$lte" in expected && new Date(actual) > expected.$lte) return false;
      if ("$in" in expected && !expected.$in.some((value) => sameValue(actual, value))) {
        return false;
      }
      if (
        "$gte" in expected ||
        "$lte" in expected ||
        "$in" in expected
      ) {
        return true;
      }
    }
    return sameValue(actual, expected);
  });
}

class FakeQuery {
  constructor(execute) {
    this.execute = execute;
  }

  select() { return this; }
  sort(order) { this.order = order; return this; }
  skip(value) { this.offset = value; return this; }
  limit(value) { this.maximum = value; return this; }
  lean() { return this; }

  then(resolve, reject) {
    return Promise.resolve().then(() => {
      const value = this.execute();
      if (!Array.isArray(value)) return value;
      let rows = [...value];
      if (this.order) {
        for (const [field, direction] of Object.entries(this.order)) {
          rows.sort((left, right) => {
            const a = left[field] instanceof Date ? left[field].getTime() : left[field];
            const b = right[field] instanceof Date ? right[field].getTime() : right[field];
            return direction * (a > b ? 1 : a < b ? -1 : 0);
          });
        }
      }
      return rows.slice(
        this.offset ?? 0,
        (this.offset ?? 0) + (this.maximum ?? rows.length),
      );
    }).then(resolve, reject);
  }
}

function makeFixture({ uptime = 98.5, totalChecks = 200 } = {}) {
  const monitorRows = [
    { _id: MONITOR_ID, userId: OWNER_ID, name: "payments", active: true },
    {
      _id: new mongoose.Types.ObjectId(),
      userId: OWNER_ID,
      name: "no samples",
      active: false,
    },
  ];
  const resultRows = [
    {
      _id: new mongoose.Types.ObjectId(),
      userId: OWNER_ID,
      monitorId: MONITOR_ID,
      checkedAt: new Date("2026-03-07T10:00:00.000Z"),
      responseTime: 40,
      statusCode: 200,
      success: true,
      errorMessage: undefined,
    },
  ];
  const incident = {
    _id: INCIDENT_ID,
    userId: OWNER_ID,
    monitorId: MONITOR_ID,
    monitorName: "payments",
    title: "payments: repeated failures",
    conditionKey: "consecutive_failures",
    severity: "SEV-1",
    status: "resolved",
    triggerType: "consecutive_failures",
    startedAt: new Date("2026-03-07T09:00:00.000Z"),
    detectedAt: new Date("2026-03-07T10:00:00.000Z"),
    recoveredAt: new Date("2026-03-07T10:30:00.000Z"),
    resolvedAt: new Date("2026-03-07T10:40:00.000Z"),
    failureCount: 3,
    timeline: [
      {
        type: "failure_detected",
        at: new Date("2026-03-07T10:00:00.000Z"),
        message: "HTTP 500 failure detected",
      },
    ],
    investigation: null,
  };
  const reports = new Map();
  const exports = [];
  let latestResultFilter;

  class ReportModel {
    static async create(value) {
      const report = {
        ...value,
        _id: new mongoose.Types.ObjectId(),
        createdAt: NOW,
        toObject() { return { ...this }; },
      };
      reports.set(String(report._id), report);
      return report;
    }

    static findOne(filter) {
      return new FakeQuery(() =>
        [...reports.values()].find((item) => matches(item, filter)) ?? null,
      );
    }

    static find(filter) {
      return new FakeQuery(() =>
        [...reports.values()].filter((item) => matches(item, filter)),
      );
    }

    static async countDocuments(filter) {
      return [...reports.values()].filter((item) => matches(item, filter)).length;
    }

    static async deleteOne(filter) {
      const item = [...reports.values()].find((report) => matches(report, filter));
      if (item) reports.delete(String(item._id));
      return { deletedCount: item ? 1 : 0 };
    }
  }

  class ExportModel {
    static async create(value) {
      const record = { ...value, _id: new mongoose.Types.ObjectId(), createdAt: NOW };
      exports.push(record);
      return record;
    }

    static find(filter) {
      return new FakeQuery(() => exports.filter((item) => matches(item, filter)));
    }
  }

  class MonitorModel {
    static find(filter) {
      return new FakeQuery(() => monitorRows.filter((item) => matches(item, filter)));
    }

    static findOne(filter) {
      return new FakeQuery(() =>
        monitorRows.find((item) => matches(item, filter)) ?? null,
      );
    }
  }

  class ResultModel {
    static aggregate(pipeline) {
      latestResultFilter = pipeline[0].$match;
      return Promise.resolve([
        {
          _id: MONITOR_ID,
          totalChecks,
          successfulChecks: Math.round(totalChecks * (uptime / 100)),
          failedChecks: totalChecks - Math.round(totalChecks * (uptime / 100)),
          averageResponseTime: 51,
          percentiles: [100, 220],
        },
      ]);
    }

    static countDocuments(filter) {
      return resultRows.filter((item) => matches(item, filter)).length;
    }

    static find(filter) {
      return new FakeQuery(() => resultRows.filter((item) => matches(item, filter)));
    }
  }

  class IncidentModel {
    static findOne(filter) {
      return new FakeQuery(() => (matches(incident, filter) ? incident : null));
    }

    static find(filter) {
      return new FakeQuery(() => [incident].filter((item) => matches(item, filter)));
    }
  }

  class AlertModel {
    static find() { return new FakeQuery(() => []); }
    static async countDocuments() { return 0; }
  }

  const telemetry = {
    async getOverview(_userId, options) {
      return {
        range: "custom",
        from: options.from,
        to: options.to,
        summary: {
          totalChecks,
          successfulChecks: Math.round(totalChecks * (uptime / 100)),
          failedChecks: totalChecks - Math.round(totalChecks * (uptime / 100)),
          uptimePercentage: totalChecks ? uptime : null,
          errorRatePercentage: totalChecks ? 100 - uptime : null,
          averageResponseTime: totalChecks ? 51 : null,
          minimumResponseTime: totalChecks ? 4 : null,
          maximumResponseTime: totalChecks ? 900 : null,
          p95Latency: totalChecks >= 20 ? 100 : null,
          p99Latency: totalChecks >= 100 ? 220 : null,
          p95Available: totalChecks >= 20,
          p99Available: totalChecks >= 100,
          confirmedDowntimeMs: 120000,
        },
        incidents: {
          total: 1,
          bySeverity: { "SEV-1": 1, "SEV-2": 0, "SEV-3": 0 },
          byStatus: { active: 0, acknowledged: 0, resolved: 1 },
        },
        series: [
          {
            at: new Date("2026-03-07T00:00:00.000Z"),
            totalChecks: 2,
            successfulChecks: 2,
            failedChecks: 0,
            uptimePercentage: 100,
            errorRatePercentage: 0,
            averageResponseTime: 42,
            p95Latency: null,
            p99Latency: null,
          },
        ],
      };
    },
  };

  const service = createReportService({
    ReportModel,
    ExportModel,
    MonitorModel,
    ResultModel,
    IncidentModel,
    AlertModel,
    telemetry,
    now: () => new Date(NOW),
  });
  return {
    service,
    reports,
    exports,
    incident,
    getResultFilter: () => latestResultFilter,
  };
}

const OWNER = {
  _id: OWNER_ID,
  name: "Report Owner",
  email: "report-owner@example.invalid",
};

function rangeInput(overrides = {}) {
  return {
    from: FROM.toISOString(),
    to: new Date("2026-03-10T11:00:00.000Z").toISOString(),
    ...overrides,
  };
}

describe("historical reports", () => {
  it("persists owner-scoped performance snapshots with null metrics for missing samples", async () => {
    const fixture = makeFixture();
    const report = await fixture.service.create(OWNER, {
      type: "api_performance_summary",
      ...rangeInput(),
    });

    assert.equal(report.type, "api_performance_summary");
    assert.equal(report.creator.email, OWNER.email);
    assert.equal(report.snapshot.metrics.totalChecks, 200);
    assert.equal(report.snapshot.metrics.p95Latency, 100);
    assert.equal(report.snapshot.performanceRows.length, 2);
    assert.equal(
      report.snapshot.performanceRows.find((row) => row.name === "no samples")
        .availabilityPercentage,
      null,
    );
    assert.ok(
      report.snapshot.trend.some(
        (bucket) => bucket.totalChecks === 0 && bucket.uptimePercentage === null,
      ),
    );
    assert.equal(String(fixture.getResultFilter().userId), String(OWNER_ID));
    await assert.rejects(
      fixture.service.create(OWNER, {
        type: "api_performance_summary",
        ...rangeInput(),
        userId: OTHER_ID,
      }),
      ReportError,
    );
    await assert.rejects(
      fixture.service.create(OWNER, {
        type: "api_performance_summary",
        from: null,
        to: null,
      }),
      ReportError,
    );
  });

  it("requires an explicit SLO target and marks no-data reports as unknown", async () => {
    const missingData = makeFixture({ uptime: 0, totalChecks: 0 });
    await assert.rejects(
      missingData.service.create(OWNER, {
        type: "slo_compliance",
        ...rangeInput(),
      }),
      /explicit SLO availability target/,
    );
    const report = await missingData.service.create(OWNER, {
      type: "slo_compliance",
      ...rangeInput(),
      targetAvailability: 99.9,
    });
    assert.equal(report.snapshot.slo.status, "no_data");
    assert.equal(report.snapshot.slo.measuredAvailability, null);
    assert.equal(report.snapshot.slo.targetAvailability, 99.9);
    assert.equal(report.snapshot.slo.confirmedDowntimeMs, null);
    assert.equal(report.snapshot.slo.remainingBudgetMs, null);
  });

  it("uses only incidents owned by the creator for post-mortem snapshots", async () => {
    const fixture = makeFixture();
    const report = await fixture.service.create(OWNER, {
      type: "incident_post_mortem",
      ...rangeInput(),
      incidentId: String(INCIDENT_ID),
    });
    assert.equal(report.snapshot.incident.title, fixture.incident.title);
    assert.equal(report.snapshot.evidence.totalChecks, 1);
    await assert.rejects(
      fixture.service.create(
        { ...OWNER, _id: OTHER_ID },
        {
          type: "incident_post_mortem",
          ...rangeInput(),
          incidentId: String(INCIDENT_ID),
        },
      ),
      (error) => error instanceof ReportError && error.status === 404,
    );
  });

  it("validates bounded analytics filters and always scopes by user", async () => {
    const fixture = makeFixture();
    const result = await fixture.service.analytics(OWNER_ID, {
      entity: "checks",
      ...rangeInput(),
      monitorId: String(MONITOR_ID),
      success: false,
      page: 1,
      limit: 10,
    });
    assert.equal(result.entity, "checks");
    await assert.rejects(
      fixture.service.analytics(OWNER_ID, {
        entity: "checks",
        ...rangeInput(),
        filter: { $where: "true" },
      }),
      ReportError,
    );
    await assert.rejects(
      fixture.service.analytics(OWNER_ID, {
        entity: "checks",
        ...rangeInput(),
        monitorId: String(new mongoose.Types.ObjectId()),
      }),
      (error) => error instanceof ReportError && error.status === 404,
    );
  });

  it("exports the stored snapshot and audits the authenticated exporter", async () => {
    const fixture = makeFixture();
    const report = await fixture.service.create(OWNER, {
      type: "api_performance_summary",
      ...rangeInput(),
    });
    const csv = await fixture.service.exportReport(OWNER, String(report._id), "csv");
    assert.equal(csv.contentType, "text/csv; charset=utf-8");
    const csvText = csv.content.toString("utf8");
    assert.match(csvText, /API Performance Summary/);
    assert.match(csvText, /"Prepared By \(Investigator\)","Report Owner"/);
    assert.match(csvText, /"Exported By","Report Owner"/);
    assert.match(csvText, /"Report ID",/);
    assert.doesNotMatch(csvText, /metrics\.totalChecks|performanceRows\[\d+\]|trend\[\d+\]/);
    const pdf = await fixture.service.exportReport(OWNER, String(report._id), "pdf");
    assert.equal(pdf.contentType, "application/pdf");
    assert.equal(pdf.content.subarray(0, 5).toString("ascii"), "%PDF-");
    assert.equal(fixture.exports.length, 2);
    assert.equal(fixture.exports[0].status, "succeeded");
    assert.equal(String(fixture.exports[0].exporter.userId), String(OWNER_ID));
    assert.equal(fixture.exports[0].exporter.name, OWNER.name);
    assert.equal(fixture.exports[0].createdAt.getTime(), NOW.getTime());
    assert.equal(fixture.exports[1].format, "pdf");
  });

  it("enforces authentication and report ownership through the HTTP routes", async () => {
    const fixture = makeFixture();
    const report = await fixture.service.create(OWNER, {
      type: "api_performance_summary",
      ...rangeInput(),
    });
    class UserModel {
      static async findById(id) {
        if (String(id) === String(OWNER_ID)) return { ...OWNER, emailVerified: true };
        if (String(id) === String(OTHER_ID)) {
          return {
            _id: OTHER_ID,
            name: "Other",
            email: "other@example.invalid",
            emailVerified: true,
          };
        }
        return null;
      }
    }
    const app = express();
    app.use(cookieParser());
    app.use("/api/reports", createReportRouter({ service: fixture.service, UserModel }));
    app.use(errorHandler);
    const server = createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    const request = async (userId) => {
      const token = jwt.sign({ authTokenVersion: 0 }, getJwtSecret(), {
        subject: String(userId),
        expiresIn: "1m",
      });
      return fetch(`http://127.0.0.1:${port}/api/reports/${report._id}`, {
        headers: {
          cookie: `${getAuthCookieName()}=${token}`,
        },
      });
    };
    try {
      const ownerResponse = await request(OWNER_ID);
      assert.equal(ownerResponse.status, 200);
      const foreignResponse = await request(OTHER_ID);
      assert.equal(foreignResponse.status, 404);
      const anonymousResponse = await fetch(
        `http://127.0.0.1:${port}/api/reports/${report._id}`,
      );
      assert.equal(anonymousResponse.status, 401);
    } finally {
      await new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });
});
