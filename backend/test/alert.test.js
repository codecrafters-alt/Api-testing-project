import assert from "node:assert/strict";
import { createServer } from "node:http";
import { afterEach, beforeEach, describe, it } from "node:test";
import cookieParser from "cookie-parser";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { getAuthCookieName, getJwtSecret } from "../src/config/auth.js";
import { errorHandler } from "../src/middlewares/error.middleware.js";
import { createAlertRouter } from "../src/routes/alerts.routes.js";
import { createAlertService, AlertError } from "../src/services/alert.service.js";
import { createMonitorService } from "../src/services/monitor.service.js";

process.env.JWT_SECRET = "test-only-secret-with-at-least-32-characters";
process.env.JWT_COOKIE_NAME = "alert_test_auth";
process.env.NODE_ENV = "test";

const OWNER_ID = "64b000000000000000000001";
const OTHER_ID = "64b000000000000000000002";
const MONITOR_ID = "64b000000000000000000003";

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
      let hasOperator = false;
      if ("$in" in expected) {
        hasOperator = true;
        return expected.$in.some((value) => sameValue(actual, value));
      }
      if ("$gte" in expected) {
        hasOperator = true;
        if (new Date(actual) < expected.$gte) return false;
      }
      if ("$lte" in expected) {
        hasOperator = true;
        if (new Date(actual) > expected.$lte) return false;
      }
      if ("$ne" in expected) {
        hasOperator = true;
        if (sameValue(actual, expected.$ne)) return false;
      }
      if (hasOperator) return true;
    }
    return sameValue(actual, expected);
  });
}

function applyUpdate(record, update) {
  Object.assign(record, update.$set ?? {});
  for (const key of Object.keys(update.$unset ?? {})) delete record[key];
  if (!update.$set && !update.$unset) Object.assign(record, update);
}

class FakeQuery {
  constructor(execute) {
    this.execute = execute;
  }

  select() { return this; }
  sort(value) { this.sortOrder = value; return this; }
  skip(value) { this.offset = value; return this; }
  limit(value) { this.rowLimit = value; return this; }
  lean() { return this; }

  then(resolve, reject) {
    return Promise.resolve().then(() => {
      const value = this.execute();
      if (!Array.isArray(value)) return value;
      let rows = [...value];
      if (this.sortOrder) {
        for (const [field, direction] of Object.entries(this.sortOrder)) {
          rows.sort((left, right) => {
            const leftValue = left[field] instanceof Date
              ? left[field].getTime()
              : left[field];
            const rightValue = right[field] instanceof Date
              ? right[field].getTime()
              : right[field];
            return direction * (leftValue > rightValue ? 1 : leftValue < rightValue ? -1 : 0);
          });
        }
      }
      return rows.slice(
        this.offset ?? 0,
        (this.offset ?? 0) + (this.rowLimit ?? rows.length),
      );
    }).then(resolve, reject);
  }
}

function fakeModel({ uniqueActiveKey = false, uniqueDeduplicationKey = false } = {}) {
  const records = new Map();
  class FakeDocument {
    constructor(values) {
      Object.assign(this, {
        _id: new mongoose.Types.ObjectId(),
        createdAt: new Date(),
        updatedAt: new Date(),
      }, values);
    }

    async save() {
      this.updatedAt = new Date();
      records.set(String(this._id), this);
      return this;
    }
  }

  class FakeModel {
    static records = records;

    static async create(values) {
      if (
        uniqueActiveKey &&
        values.status === "active" &&
        [...records.values()].some(
          (item) => item.status === "active" && item.activeKey === values.activeKey,
        )
      ) {
        throw Object.assign(new Error("duplicate active key"), { code: 11000 });
      }
      if (
        uniqueDeduplicationKey &&
        [...records.values()].some(
          (item) => item.deduplicationKey === values.deduplicationKey,
        )
      ) {
        throw Object.assign(new Error("duplicate notification key"), { code: 11000 });
      }
      const document = new FakeDocument(values);
      await document.save();
      return document;
    }

    static find(filter) {
      return new FakeQuery(() =>
        [...records.values()].filter((item) => matches(item, filter)),
      );
    }

    static findOne(filter) {
      return new FakeQuery(() =>
        [...records.values()].find((item) => matches(item, filter)) ?? null,
      );
    }

    static async countDocuments(filter) {
      return [...records.values()].filter((item) => matches(item, filter)).length;
    }

    static async updateOne(filter, update) {
      const record = [...records.values()].find((item) => matches(item, filter));
      if (!record) return { matchedCount: 0 };
      applyUpdate(record, update);
      return { matchedCount: 1 };
    }

    static async findOneAndUpdate(filter, update) {
      const record = [...records.values()].find((item) => matches(item, filter));
      if (!record) return null;
      applyUpdate(record, update);
      return record;
    }

    static async deleteOne(filter) {
      const record = [...records.entries()].find(([, item]) => matches(item, filter));
      if (!record) return { deletedCount: 0 };
      records.delete(record[0]);
      return { deletedCount: 1 };
    }

    static async deleteMany(filter) {
      const ids = [...records.entries()]
        .filter(([, item]) => matches(item, filter))
        .map(([id]) => id);
      ids.forEach((id) => records.delete(id));
      return { deletedCount: ids.length };
    }
  }

  return FakeModel;
}

function createHarness({
  sendNotification = async () => {},
  notifications = {
    async getAllowedChannels() { return ["email"]; },
    async publish() { return []; },
  },
  now,
} = {}) {
  const RuleModel = fakeModel();
  const AlertModel = fakeModel({ uniqueActiveKey: true });
  const HistoryModel = fakeModel();
  const NotificationModel = fakeModel({ uniqueDeduplicationKey: true });
  const MonitorModel = fakeModel();
  const ResultModel = fakeModel();
  const IncidentModel = fakeModel();
  const service = createAlertService({
    RuleModel,
    AlertModel,
    HistoryModel,
    NotificationModel,
    MonitorModel,
    ResultModel,
    IncidentModel,
    sendNotification,
    notifications,
    now: now ?? (() => new Date("2026-12-07T08:00:00.000Z")),
  });
  const userId = new mongoose.Types.ObjectId(OWNER_ID);
  const otherUserId = new mongoose.Types.ObjectId(OTHER_ID);
  const monitorId = new mongoose.Types.ObjectId(MONITOR_ID);
  let resultSequence = 0;

  async function addMonitor(id = monitorId, owner = userId) {
    return MonitorModel.create({
      _id: id,
      userId: owner,
      name: "Payments API",
      url: "https://api.example.com",
      active: true,
    });
  }

  async function addResult(monitor, { success, responseTime = 100, checkedAt } = {}) {
    return ResultModel.create({
      userId: monitor.userId,
      monitorId: monitor._id,
      success,
      responseTime,
      statusCode: success ? 200 : 503,
      checkedAt: checkedAt ?? new Date(
        Date.parse("2026-12-07T08:00:00.000Z") + resultSequence++,
      ),
    });
  }

  return {
    service,
    userId,
    otherUserId,
    monitorId,
    RuleModel,
    AlertModel,
    HistoryModel,
    NotificationModel,
    MonitorModel,
    ResultModel,
    IncidentModel,
    addMonitor,
    addResult,
  };
}

function ruleInput(monitorId, overrides = {}) {
  return {
    name: "High error rate",
    monitorId: String(monitorId),
    conditionType: "high_error_rate",
    threshold: 5,
    severity: "SEV-2",
    evaluation: { mode: "checks", consecutiveChecks: 3 },
    cooldownMinutes: 10,
    destination: "alerts@example.test",
    enabled: true,
    ...overrides,
  };
}

beforeEach(() => {
  process.env.ALERT_EMAIL_ENABLED = "false";
});

afterEach(() => {
  delete process.env.ALERT_EMAIL_ENABLED;
});

describe("alert rules", () => {
  it("creates, updates, disables, enables, and deletes owner-scoped rules", async () => {
    const harness = createHarness();
    const monitor = await harness.addMonitor();
    const rule = await harness.service.createRule(
      harness.userId,
      ruleInput(monitor._id),
    );

    assert.equal(rule.monitorName, "Payments API");
    assert.equal((await harness.service.listRules(harness.userId)).pagination.total, 1);
    assert.equal((await harness.service.listRules(harness.otherUserId)).pagination.total, 0);
    await assert.rejects(
      harness.service.updateRule(harness.otherUserId, String(rule._id), { name: "Spoof" }),
      (error) => error instanceof AlertError && error.status === 404,
    );
    await assert.rejects(
      harness.service.createRule(
        harness.otherUserId,
        ruleInput(monitor._id),
      ),
      (error) => error instanceof AlertError && error.status === 404,
    );

    const updated = await harness.service.updateRule(
      harness.userId,
      String(rule._id),
      { name: "Payments error rate" },
    );
    assert.equal(updated.name, "Payments error rate");
    assert.equal((await harness.service.setRuleEnabled(
      harness.userId,
      String(rule._id),
      false,
    )).enabled, false);
    assert.equal((await harness.service.setRuleEnabled(
      harness.userId,
      String(rule._id),
      true,
    )).enabled, true);
    await harness.service.deleteRule(harness.userId, String(rule._id));
    assert.equal((await harness.service.listRules(harness.userId)).pagination.total, 0);
  });

  it("rejects invalid conditions, evaluation values, and insufficient P95 samples", async () => {
    const harness = createHarness();
    const monitor = await harness.addMonitor();
    for (const invalid of [
      { conditionType: "unknown" },
      { threshold: 101 },
      { evaluation: { mode: "checks", consecutiveChecks: 0 } },
      {
        conditionType: "high_p95_latency",
        evaluation: { mode: "checks", consecutiveChecks: 3 },
      },
    ]) {
      await assert.rejects(
        harness.service.createRule(
          harness.userId,
          ruleInput(monitor._id, invalid),
        ),
        (error) => error instanceof AlertError && error.status === 400,
      );
    }
  });
});

describe("alert evaluation and notifications", () => {
  it("closes active alerts when an edit disables or changes the rule condition", async () => {
    let currentTime = Date.parse("2026-12-07T08:00:00.000Z");
    const harness = createHarness({ now: () => new Date(currentTime) });
    const monitor = await harness.addMonitor();
    const rule = await harness.service.createRule(
      harness.userId,
      ruleInput(monitor._id, {
        evaluation: { mode: "checks", consecutiveChecks: 1 },
      }),
    );
    const result = await harness.addResult(monitor, { success: false });
    await harness.service.evaluateResult(monitor, result);
    assert.equal((await harness.service.listActive(harness.userId)).pagination.total, 1);

    await harness.service.updateRule(harness.userId, String(rule._id), {
      enabled: false,
    });
    assert.equal((await harness.service.listActive(harness.userId)).pagination.total, 0);
    assert.ok(
      [...harness.HistoryModel.records.values()].some(
        (event) => event.eventType === "rule_disabled",
      ),
    );

    await harness.service.setRuleEnabled(harness.userId, String(rule._id), true);
    currentTime += 11 * 60 * 1000;
    const secondResult = await harness.addResult(monitor, { success: false });
    await harness.service.evaluateResult(monitor, secondResult);
    assert.equal((await harness.service.listActive(harness.userId)).pagination.total, 1);

    await harness.service.updateRule(harness.userId, String(rule._id), {
      threshold: 8,
    });
    assert.equal((await harness.service.listActive(harness.userId)).pagination.total, 0);
    assert.ok(
      [...harness.HistoryModel.records.values()].some(
        (event) =>
          event.eventType === "resolved" &&
          event.message === "Rule configuration changed",
      ),
    );
  });

  it("evaluates a time window, persists the alert, delivers notifications, and records recovery", async () => {
    let currentTime = Date.parse("2026-12-07T08:00:00.000Z");
    const sends = [];
    const harness = createHarness({
      now: () => new Date(currentTime),
      sendNotification: async (notification) => sends.push(notification),
    });

    it("creates an alert but suppresses actual notification delivery when preferences disable the event", async () => {
      const sends = [];
      const preferenceChecks = [];
      const harness = createHarness({
        sendNotification: async (notification) => sends.push(notification),
        notifications: {
          async getAllowedChannels(userId, eventType, severity) {
            preferenceChecks.push({ userId: String(userId), eventType, severity });
            return [];
          },
          async publish(_notification, options) {
            assert.deepEqual(options.channels, []);
          },
        },
      });
      const monitor = await harness.addMonitor();
      await harness.service.createRule(
        harness.userId,
        ruleInput(monitor._id, {
          evaluation: { mode: "checks", consecutiveChecks: 1 },
        }),
      );
      const result = await harness.addResult(monitor, { success: false });

      await harness.service.evaluateResult(monitor, result);

      assert.equal(harness.AlertModel.records.size, 1);
      assert.equal(harness.NotificationModel.records.size, 0);
      assert.equal(sends.length, 0);
      assert.deepEqual(preferenceChecks, [{
        userId: String(harness.userId),
        eventType: "highErrorRate",
        severity: "SEV-2",
      }]);
    });
    const monitor = await harness.addMonitor();
    await harness.service.createRule(
      harness.userId,
      ruleInput(monitor._id, {
        evaluation: { mode: "window", windowMinutes: 5 },
      }),
    );
    for (let index = 0; index < 4; index += 1) {
      await harness.addResult(monitor, {
        success: true,
        checkedAt: new Date(currentTime - (4 - index) * 1000),
      });
    }
    const failedResult = await harness.addResult(monitor, {
      success: false,
      checkedAt: new Date(currentTime),
    });
    await harness.service.evaluateResult(monitor, failedResult);

    assert.equal(harness.AlertModel.records.size, 1);
    assert.equal([...harness.AlertModel.records.values()][0].currentValue, 20);
    assert.equal([...harness.NotificationModel.records.values()][0].status, "sent");
    assert.equal(sends.length, 1);

    currentTime += 6 * 60 * 1000;
    const recoveredResult = await harness.addResult(monitor, {
      success: true,
      checkedAt: new Date(currentTime),
    });
    await harness.service.evaluateResult(monitor, recoveredResult);

    assert.equal((await harness.service.listActive(harness.userId)).pagination.total, 0);
    assert.deepEqual(
      [...harness.HistoryModel.records.values()]
        .map((event) => event.eventType)
        .sort(),
      ["recovered", "triggered"],
    );
    assert.equal(harness.NotificationModel.records.size, 2);
    assert.equal(sends.length, 2);
    const statistics = await harness.service.getStatistics(harness.userId);
    assert.equal(statistics.activeAlerts, 0);
    assert.equal(statistics.triggeredToday, 1);
    assert.equal(statistics.rulesEnabled, 1);
    assert.equal(statistics.notificationsSent, 2);
  });

  it("requires the configured number of consecutive failed checks and ignores slow successful checks for API-down rules", async () => {
    const harness = createHarness();
    const monitor = await harness.addMonitor();
    await harness.service.createRule(
      harness.userId,
      ruleInput(monitor._id, {
        name: "API down",
        conditionType: "api_down",
        threshold: 99,
      }),
    );

    for (const sample of [
      { success: false },
      { success: false },
      { success: true, responseTime: 5000 },
      { success: false },
      { success: false },
    ]) {
      const result = await harness.addResult(monitor, sample);
      await harness.service.evaluateResult(monitor, result);
    }
    assert.equal(harness.AlertModel.records.size, 0);

    for (let index = 0; index < 3; index += 1) {
      const result = await harness.addResult(monitor, { success: false });
      await harness.service.evaluateResult(monitor, result);
    }
    assert.equal(harness.AlertModel.records.size, 1);

    const recovered = await harness.addResult(monitor, {
      success: true,
      responseTime: 6000,
    });
    await harness.service.evaluateResult(monitor, recovered);
    assert.equal((await harness.service.listActive(harness.userId)).pagination.total, 0);
  });

  it("waits for sufficient P95 samples before triggering a latency alert", async () => {
    const harness = createHarness();
    const monitor = await harness.addMonitor();
    await harness.service.createRule(
      harness.userId,
      ruleInput(monitor._id, {
        conditionType: "high_p95_latency",
        threshold: 800,
        evaluation: { mode: "window", windowMinutes: 5 },
      }),
    );
    for (let index = 0; index < 19; index += 1) {
      const sample = await harness.addResult(monitor, {
        success: true,
        responseTime: 1000,
      });
      if (index === 18) await harness.service.evaluateResult(monitor, sample);
    }
    assert.equal(harness.AlertModel.records.size, 0);
    const result = await harness.addResult(monitor, {
      success: true,
      responseTime: 1000,
    });
    await harness.service.evaluateResult(monitor, result);
    assert.equal(harness.AlertModel.records.size, 1);
    assert.equal([...harness.AlertModel.records.values()][0].currentValue, 1000);
  });

  it("prevents duplicate active alerts, respects cooldown, and does not let failed delivery break evaluation", async () => {
    let currentTime = Date.parse("2026-12-07T08:00:00.000Z");
    const harness = createHarness({
      now: () => new Date(currentTime),
      sendNotification: async () => {
        throw new Error("SMTP secret-bearing response");
      },
    });
    const monitor = await harness.addMonitor();
    await harness.service.createRule(
      harness.userId,
      ruleInput(monitor._id, {
        evaluation: { mode: "checks", consecutiveChecks: 1 },
      }),
    );

    let result = await harness.addResult(monitor, { success: false });
    await harness.service.evaluateResult(monitor, result);
    result = await harness.addResult(monitor, { success: false });
    await harness.service.evaluateResult(monitor, result);
    assert.equal(harness.AlertModel.records.size, 1);
    assert.equal(harness.NotificationModel.records.size, 1);
    const failedNotification = [...harness.NotificationModel.records.values()][0];
    assert.equal(failedNotification.status, "failed");
    assert.doesNotMatch(failedNotification.failureReason, /secret-bearing/);

    result = await harness.addResult(monitor, { success: true });
    await harness.service.evaluateResult(monitor, result);
    result = await harness.addResult(monitor, { success: false });
    await harness.service.evaluateResult(monitor, result);
    assert.equal(harness.AlertModel.records.size, 1);
    assert.equal((await harness.service.listActive(harness.userId)).pagination.total, 0);

    currentTime += 11 * 60 * 1000;
    result = await harness.addResult(monitor, {
      success: false,
      checkedAt: new Date(currentTime),
    });
    await harness.service.evaluateResult(monitor, result);
    assert.equal((await harness.service.listActive(harness.userId)).pagination.total, 1);
    assert.equal((await harness.service.getStatistics(harness.userId)).notificationsFailed, 3);
  });

  it("deduplicates concurrent evaluations of the same result", async () => {
    const harness = createHarness();
    const monitor = await harness.addMonitor();
    await harness.service.createRule(
      harness.userId,
      ruleInput(monitor._id, {
        evaluation: { mode: "checks", consecutiveChecks: 1 },
      }),
    );
    const result = await harness.addResult(monitor, { success: false });

    await Promise.all([
      harness.service.evaluateResult(monitor, result),
      harness.service.evaluateResult(monitor, result),
    ]);

    assert.equal(harness.AlertModel.records.size, 1);
    assert.equal(harness.NotificationModel.records.size, 1);
  });
});

describe("alert routes and development simulation", () => {
  function makeUserModel() {
    const users = new Map([
      [OWNER_ID, { _id: new mongoose.Types.ObjectId(OWNER_ID), emailVerified: true }],
      [OTHER_ID, { _id: new mongoose.Types.ObjectId(OTHER_ID), emailVerified: true }],
    ]);
    return { findById: async (id) => users.get(String(id)) ?? null };
  }

  async function startServer(router) {
    const app = express();
    app.use(express.json(), cookieParser());
    app.use("/api/alerts", router);
    app.use(errorHandler);
    const server = createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}/api/alerts`;
    const cookieFor = (id) =>
      `${getAuthCookieName()}=${jwt.sign({ authTokenVersion: 0 }, getJwtSecret(), {
        subject: id,
        expiresIn: "1h",
      })}`;
    return {
      baseUrl,
      cookieFor,
      close: () => new Promise((resolve) => server.close(resolve)),
    };
  }

  it("requires authentication and hides other users' rules", async (t) => {
    const harness = createHarness();
    const monitor = await harness.addMonitor();
    await harness.service.createRule(harness.userId, ruleInput(monitor._id));
    const router = createAlertRouter({
      service: harness.service,
      monitors: {},
      UserModel: makeUserModel(),
      env: { NODE_ENV: "production" },
    });
    const server = await startServer(router);
    t.after(server.close);

    assert.equal((await fetch(`${server.baseUrl}/rules`)).status, 401);
    const response = await fetch(`${server.baseUrl}/rules`, {
      headers: { cookie: server.cookieFor(OTHER_ID) },
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).pagination.total, 0);
  });

  it("records development simulation results through the normal monitoring and alert pipeline", async () => {
    const harness = createHarness();
    const monitor = await harness.addMonitor();
    await harness.service.createRule(
      harness.userId,
      ruleInput(monitor._id, {
        name: "API down",
        conditionType: "api_down",
        threshold: 99,
        evaluation: { mode: "checks", consecutiveChecks: 1 },
      }),
    );
    const monitorService = createMonitorService({
      MonitorModel: harness.MonitorModel,
      ResultModel: harness.ResultModel,
      incidentDetector: { evaluateResult: async () => {} },
      alertEvaluator: harness.service,
    });

    const result = await monitorService.simulateCheck(
      String(harness.userId),
      String(monitor._id),
      "outage",
    );

    assert.equal(result.success, false);
    assert.equal(result.statusCode, 503);
    assert.equal(harness.ResultModel.records.size, 1);
    assert.equal(harness.AlertModel.records.size, 1);
  });
});
