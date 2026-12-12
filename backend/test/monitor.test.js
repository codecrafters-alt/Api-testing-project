import assert from "node:assert/strict";
import { createServer } from "node:http";
import { afterEach, beforeEach, describe, it } from "node:test";
import cookieParser from "cookie-parser";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { getAuthCookieName, getJwtSecret } from "../src/config/auth.js";
import { errorHandler } from "../src/middlewares/error.middleware.js";
import { createMonitorRouter } from "../src/routes/monitor.routes.js";
import {
  createMonitorService,
  MonitorError,
} from "../src/services/monitor.service.js";
import {
  decryptMonitorHeaders,
  encryptMonitorHeaders,
  decryptMonitorRequestBody,
  encryptMonitorRequestBody,
} from "../src/services/monitor-headers.crypto.js";
import {
  createHttpChecker,
  createPinnedLookup,
} from "../src/services/monitor-http-checker.service.js";
import {
  parseMonitorUrl,
  resolvePublicTarget,
} from "../src/services/ssrf-protection.service.js";
import { createMonitoringScheduler } from "../src/services/monitoring-scheduler.service.js";

process.env.JWT_SECRET = "test-only-secret-with-at-least-32-characters";
process.env.JWT_COOKIE_NAME = "monitor_test_auth";
process.env.NODE_ENV = "test";
process.env.MONITOR_HEADERS_ENCRYPTION_KEY =
  "test-only-encryption-key-with-at-least-32-characters";

const OWNER_ID = "64b000000000000000000001";
const OTHER_ID = "64b000000000000000000002";
const MONITOR_ID = "64b000000000000000000003";

function matches(record, filter) {
  return Object.entries(filter).every(([key, value]) => {
    const actual = record[key];
    if (
      value &&
      typeof value === "object" &&
      !(value instanceof Date) &&
      ("$gte" in value || "$lte" in value)
    ) {
      if ("$gte" in value && new Date(actual) < value.$gte) return false;
      if ("$lte" in value && new Date(actual) > value.$lte) return false;
      return true;
    }
    return String(actual) === String(value);
  });
}

class FakeQuery {
  constructor(execute) {
    this.execute = execute;
  }

  select() { return this; }
  sort(order) { this.order = order; return this; }
  skip(count) { this.offset = count; return this; }
  limit(count) { this.count = count; return this; }
  lean() { return this; }

  then(resolve, reject) {
    return Promise.resolve().then(() => {
      const value = this.execute();
      if (!Array.isArray(value)) return value;
      const records = [...value];
      if (this.order) {
        const [key, direction] = Object.entries(this.order)[0];
        records.sort((left, right) =>
          direction * (new Date(left[key]).getTime() - new Date(right[key]).getTime()),
        );
      }
      return records.slice(this.offset || 0, (this.offset || 0) + (this.count ?? records.length));
    }).then(resolve, reject);
  }
}

class FakeMonitor {
  static records = new Map();

  constructor(values) {
    Object.assign(this, {
      _id: new mongoose.Types.ObjectId(),
      createdAt: new Date(),
      updatedAt: new Date(),
      intervalSeconds: 60,
      timeoutMs: 5000,
      expectedStatusCodes: [200],
      method: "GET",
      active: true,
      ...values,
    });
  }

  async save() {
    this.updatedAt = new Date();
    FakeMonitor.records.set(String(this._id), this);
    return this;
  }

  static async create(values) {
    const monitor = new FakeMonitor(values);
    await monitor.save();
    return monitor;
  }

  static findOne(filter) {
    return new FakeQuery(() =>
      [...FakeMonitor.records.values()].find((record) => matches(record, filter)) ?? null,
    );
  }

  static find(filter) {
    return new FakeQuery(() =>
      [...FakeMonitor.records.values()].filter((record) => matches(record, filter)),
    );
  }

  static async deleteOne(filter) {
    const record = [...FakeMonitor.records.values()].find((item) => matches(item, filter));
    if (record) FakeMonitor.records.delete(String(record._id));
    return { deletedCount: record ? 1 : 0 };
  }
}

class FakeResult {
  static records = [];

  static async create(values) {
    const record = { _id: new mongoose.Types.ObjectId(), ...values };
    FakeResult.records.push(record);
    return record;
  }

  static find(filter) {
    return new FakeQuery(() =>
      FakeResult.records.filter((record) => matches(record, filter)),
    );
  }

  static async countDocuments(filter) {
    return FakeResult.records.filter((record) => matches(record, filter)).length;
  }

  static async deleteMany(filter) {
    const previousCount = FakeResult.records.length;
    FakeResult.records = FakeResult.records.filter((record) => !matches(record, filter));
    return { deletedCount: previousCount - FakeResult.records.length };
  }
}

class FakeUser {
  static records = new Map();

  static async findById(id) {
    return FakeUser.records.get(String(id)) ?? null;
  }
}

function makeUser(id) {
  const user = { _id: new mongoose.Types.ObjectId(id), emailVerified: true };
  FakeUser.records.set(id, user);
  return user;
}

async function startServer(service, scheduler = { scheduleMonitor() {}, unscheduleMonitor() {} }) {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use(
    "/api/monitors",
    createMonitorRouter({ service, scheduler, UserModel: FakeUser }),
  );
  app.use(errorHandler);
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/monitors`;
  const cookieFor = (id) => {
    const token = jwt.sign({ authTokenVersion: 0 }, getJwtSecret(), { subject: id, expiresIn: "1h" });
    return `${getAuthCookieName()}=${token}`;
  };
  return {
    baseUrl,
    cookieFor,
    close: () => new Promise((resolve, reject) =>
      server.close((error) => error ? reject(error) : resolve()),
    ),
  };
}

async function requestJson(url, { method = "GET", cookie, body } = {}) {
  return fetch(url, {
    method,
    headers: {
      ...(cookie ? { cookie } : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

function makeService(overrides = {}) {
  return createMonitorService({
    MonitorModel: FakeMonitor,
    ResultModel: FakeResult,
    UserModel: FakeUser,
    incidentDetector: { evaluateResult: async () => {} },
    alertEvaluator: { evaluateResult: async () => {} },
    ...overrides,
  });
}

beforeEach(() => {
  FakeMonitor.records.clear();
  FakeResult.records = [];
  FakeUser.records.clear();
  makeUser(OWNER_ID);
  makeUser(OTHER_ID);
});

afterEach(() => {
  delete process.env.JWT_COOKIE_SECURE;
});

describe("monitor management routes", () => {
  it("creates and lists only safe monitor configuration for the authenticated owner", async (t) => {
    const scheduled = [];
    const service = makeService();
    const server = await startServer(service, {
      scheduleMonitor: (monitor) => scheduled.push(monitor),
      unscheduleMonitor() {},
    });

    t.after(server.close);

    const create = await requestJson(server.baseUrl, {
      method: "POST",
      cookie: server.cookieFor(OWNER_ID),
      body: {
        name: "  Public health check ",
        url: "https://api.example.com/health",
        headers: { authorization: "Bearer do-not-return", accept: "application/json" },
      },
    });

    assert.equal(create.status, 201);
    const created = (await create.json()).monitor;
    assert.equal(created.name, "Public health check");
    assert.equal(created.hasHeaders, true);
    assert.equal("headers" in created, false);
    assert.equal(FakeMonitor.records.get(created.id).headersEncrypted.includes("do-not-return"), false);
    assert.equal(scheduled.length, 1);

    const list = await requestJson(server.baseUrl, { cookie: server.cookieFor(OWNER_ID) });
    assert.equal(list.status, 200);
    assert.equal((await list.json()).monitors.length, 1);
    const otherUserList = await requestJson(server.baseUrl, {
      cookie: server.cookieFor(OTHER_ID),
    });
    assert.equal((await otherUserList.json()).monitors.length, 0);
  });

  it("uses the authenticated user's saved defaults when creating a monitor", async (t) => {
    FakeUser.records.get(OWNER_ID).preferences = {
      monitoring: {
        interval: 30,
        timeout: 2500,
        environment: "Staging",
      },
    };
    const service = makeService();
    const server = await startServer(service);
    t.after(server.close);

    const response = await requestJson(server.baseUrl, {
      method: "POST",
      cookie: server.cookieFor(OWNER_ID),
      body: {
        name: "Inherited defaults",
        url: "https://api.example.com/health",
      },
    });

    assert.equal(response.status, 201);
    const monitor = (await response.json()).monitor;
    assert.equal(monitor.intervalSeconds, 30);
    assert.equal(monitor.timeoutMs, 2500);
    assert.equal(monitor.environment, "Staging");
    const stored = FakeMonitor.records.get(monitor.id);
    assert.equal(stored.active, true);
    assert.deepEqual(stored.expectedStatusCodes, [200]);
  });

  it("updates configuration, toggles scheduling, and deletes owned history", async (t) => {
    const scheduled = [];
    const unscheduled = [];
    const service = makeService();
    const server = await startServer(service, {
      scheduleMonitor: (monitor) => scheduled.push(String(monitor._id)),
      unscheduleMonitor: (id) => unscheduled.push(String(id)),
    });
    t.after(server.close);
    const created = await service.create(OWNER_ID, {
      name: "Service",
      url: "https://api.example.com/health",
      method: "GET",
    });
    const id = String(created._id);
    await FakeResult.create({
      monitorId: created._id,
      userId: OWNER_ID,
      checkedAt: new Date(),
      responseTime: 20,
      success: true,
    });

    const update = await requestJson(`${server.baseUrl}/${id}`, {
      method: "PATCH",
      cookie: server.cookieFor(OWNER_ID),
      body: { name: "Updated service", intervalSeconds: 120 },
    });
    assert.equal(update.status, 200);
    assert.equal((await update.json()).monitor.intervalSeconds, 120);
    assert.equal(scheduled.at(-1), id);

    const disable = await requestJson(`${server.baseUrl}/${id}/status`, {
      method: "PATCH",
      cookie: server.cookieFor(OWNER_ID),
      body: { active: false },
    });
    assert.equal(disable.status, 200);
    assert.equal((await disable.json()).monitor.active, false);
    assert.equal(unscheduled.at(-1), id);

    const enable = await requestJson(`${server.baseUrl}/${id}/status`, {
      method: "PATCH",
      cookie: server.cookieFor(OWNER_ID),
      body: { active: true },
    });
    assert.equal(enable.status, 200);
    assert.equal(scheduled.at(-1), id);

    const deletion = await requestJson(`${server.baseUrl}/${id}`, {
      method: "DELETE",
      cookie: server.cookieFor(OWNER_ID),
    });
    assert.equal(deletion.status, 200);
    assert.equal(FakeMonitor.records.has(id), false);
    assert.equal(FakeResult.records.length, 0);
    assert.equal(unscheduled.at(-1), id);
  });

  it("rejects unauthorized and cross-user reads, updates, deletes, and history access", async (t) => {
    const service = makeService();
    const server = await startServer(service);
    t.after(server.close);
    await service.create(OWNER_ID, {
      name: "Private monitor",
      url: "https://api.example.com",
    });

    const unauthorized = await requestJson(server.baseUrl);
    assert.equal(unauthorized.status, 401);
    const monitorId = String([...FakeMonitor.records.values()][0]._id);
    const otherCookie = server.cookieFor(OTHER_ID);
    for (const [url, options] of [
      [`${server.baseUrl}/${monitorId}`, { cookie: otherCookie }],
      [`${server.baseUrl}/${monitorId}`, { method: "PATCH", cookie: otherCookie, body: { name: "Steal" } }],
      [`${server.baseUrl}/${monitorId}`, { method: "DELETE", cookie: otherCookie }],
      [`${server.baseUrl}/${monitorId}/results`, { cookie: otherCookie }],
    ]) {
      assert.equal((await requestJson(url, options)).status, 404);
    }
  });

  it("rejects invalid URLs, SSRF targets, and attempts to set protected fields", async (t) => {
    const server = await startServer(makeService());
    t.after(server.close);
    const cookie = server.cookieFor(OWNER_ID);
    for (const url of [
      "file:///etc/passwd",
      "http://localhost/private",
      "http://service.local/private",
      "http://127.0.0.1/",
      "http://10.2.3.4/",
      "http://169.254.169.254/latest/meta-data",
      "http://[::1]/",
      "https://user:password@api.example.com/",
    ]) {
      const response = await requestJson(server.baseUrl, {
        method: "POST",
        cookie,
        body: { name: "Invalid", url },
      });
      assert.equal(response.status, 400, url);
    }

    const protectedUpdate = await requestJson(server.baseUrl, {
      method: "POST",
      cookie,
      body: { name: "Invalid", url: "https://api.example.com", userId: OTHER_ID },
    });
    assert.equal(protectedUpdate.status, 400);
    assert.equal(FakeMonitor.records.size, 0);
  });

  it("encrypts request bodies, rejects body/method conflicts, and allows clearing a body", async () => {
    const service = makeService();
    const monitor = await service.create(OWNER_ID, {
      name: "Signed request",
      url: "https://api.example.com",
      method: "POST",
      headers: { authorization: "Bearer private-token" },
      requestBody: '{"key":"private-body-value"}',
    });
    assert.equal(monitor.requestBodyEncrypted.includes("private-body-value"), false);
    assert.deepEqual(decryptMonitorRequestBody(monitor.requestBodyEncrypted), {
      key: "private-body-value",
    });
    assert.equal(monitor.headersEncrypted.includes("private-token"), false);

    await assert.rejects(
      service.update(OWNER_ID, String(monitor._id), { method: "GET" }),
      { status: 400 },
    );
    const updated = await service.update(OWNER_ID, String(monitor._id), {
      requestBody: null,
      method: "GET",
      headers: {},
    });
    assert.equal(updated.requestBodyEncrypted, undefined);
    assert.equal(updated.requestBodyConfigured, false);
    assert.equal(updated.headersEncrypted, undefined);
    assert.equal(updated.headersConfigured, false);
  });

  it("paginates monitoring history and filters results", async (t) => {
    const service = makeService();
    const server = await startServer(service);
    t.after(server.close);
    const monitor = await service.create(OWNER_ID, {
      name: "History",
      url: "https://api.example.com",
    });
    for (let index = 0; index < 3; index += 1) {
      await FakeResult.create({
        monitorId: monitor._id,
        userId: OWNER_ID,
        checkedAt: new Date(Date.now() - index * 1000),
        responseTime: index + 10,
        success: index !== 1,
      });
    }
    const response = await requestJson(
      `${server.baseUrl}/${monitor._id}/results?page=2&limit=1`,
      { cookie: server.cookieFor(OWNER_ID) },
    );
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.results.length, 1);
    assert.equal(body.results[0].success, false);
    assert.deepEqual(body.pagination, { page: 2, limit: 1, total: 3, pages: 3 });
    assert.equal("headers" in body.results[0], false);

    const filtered = await requestJson(
      `${server.baseUrl}/${monitor._id}/results?success=false`,
      { cookie: server.cookieFor(OWNER_ID) },
    );
    assert.equal((await filtered.json()).pagination.total, 1);

    const invalid = await requestJson(
      `${server.baseUrl}/${monitor._id}/results?limit=1000`,
      { cookie: server.cookieFor(OWNER_ID) },
    );
    assert.equal(invalid.status, 400);
  });
});

describe("SSRF protection and HTTP checks", () => {
  it("rejects local and reserved DNS answers before the HTTP request is made", async () => {
    const url = parseMonitorUrl("https://public.example.test/health");
    for (const address of ["127.0.0.1", "10.0.0.1", "169.254.169.254", "192.0.2.1", "::1", "fc00::1"]) {
      await assert.rejects(
        resolvePublicTarget(url, async () => [{ address, family: address.includes(":") ? 6 : 4 }]),
        /public IP addresses/,
      );
    }
    await assert.rejects(
      resolvePublicTarget(url, async () => [
        { address: "8.8.8.8", family: 4 },
        { address: "127.0.0.1", family: 4 },
      ]),
      /public IP addresses/,
    );
  });

  it("rejects DNS lookups that exceed their time budget", async () => {
    const url = parseMonitorUrl("https://slow-dns.example.test/");
    await assert.rejects(
      resolvePublicTarget(url, () => new Promise(() => {}), { timeoutMs: 5 }),
      /resolution timed out/,
    );
  });

  it("pins a checked public DNS answer and records success, status, and elapsed time", async () => {
    let time = 10;
    let requestOptions;
    const check = createHttpChecker({
      resolveHost: async () => [{ address: "8.8.8.8", family: 4 }],
      request: async (_url, options) => {
        requestOptions = options;
        time = 42.35;
        return { statusCode: 204 };
      },
      clock: () => time,
    });
    const result = await check({
      url: "https://api.example.com/health",
      method: "GET",
      timeoutMs: 1000,
      expectedStatusCodes: [204],
    });
    assert.deepEqual(result, {
      responseTime: 32.35,
      statusCode: 204,
      success: true,
      errorMessage: undefined,
    });
    assert.deepEqual(requestOptions.target, { address: "8.8.8.8", family: 4 });
    assert.equal(requestOptions.maxResponseBytes, 256 * 1024);
  });

  it("uses the prevalidated address for both single and all-address socket lookup modes", () => {
    const lookup = createPinnedLookup({ address: "8.8.8.8", family: 4 });
    lookup("api.example.com", {}, (error, address, family) => {
      assert.equal(error, null);
      assert.equal(address, "8.8.8.8");
      assert.equal(family, 4);
    });
    lookup("api.example.com", { all: true }, (error, records) => {
      assert.equal(error, null);
      assert.deepEqual(records, [{ address: "8.8.8.8", family: 4 }]);
    });
  });

  it("records unexpected statuses, timeouts, and network failures without sensitive details", async () => {
    const makeCheck = (request) => createHttpChecker({
      resolveHost: async () => [{ address: "1.1.1.1", family: 4 }],
      request,
      clock: (() => { let value = 0; return () => value += 5; })(),
    });
    const monitor = {
      url: "https://public.example.com",
      method: "GET",
      timeoutMs: 100,
      expectedStatusCodes: [200],
    };
    const statusResult = await makeCheck(async () => ({ statusCode: 503 }))(monitor);
    assert.equal(statusResult.success, false);
    assert.equal(statusResult.statusCode, 503);
    assert.equal(statusResult.errorMessage, "Unexpected HTTP status code: 503");

    const timeoutResult = await makeCheck(async () => {
      throw Object.assign(new Error("secret-bearing low-level text"), { code: "ETIMEDOUT" });
    })(monitor);
    assert.equal(timeoutResult.errorMessage, "Request timed out");

    const networkResult = await makeCheck(async () => {
      throw new Error("authorization bearer token must not escape");
    })(monitor);
    assert.equal(networkResult.errorMessage, "Network request failed");
    assert.equal(networkResult.responseTime, 5);
  });

  it("encrypts monitor headers and persists only check data without request secrets", async () => {
    const headers = { authorization: "Bearer private-token" };
    const encrypted = encryptMonitorHeaders(headers);
    assert.notEqual(encrypted, JSON.stringify(headers));
    assert.deepEqual(decryptMonitorHeaders(encrypted), headers);

    const monitor = await FakeMonitor.create({
      userId: OWNER_ID,
      name: "Persistence",
      url: "https://api.example.com",
      headersEncrypted: encrypted,
    });
    const service = makeService({
      check: async () => ({
        responseTime: 14.5,
        statusCode: 200,
        success: true,
        errorMessage: undefined,
      }),
      now: () => new Date("2026-01-01T00:00:00.000Z"),
    });
    const result = await service.runCheck(String(monitor._id));
    assert.equal(result.responseTime, 14.5);
    assert.equal(result.statusCode, 200);
    assert.equal(result.success, true);
    assert.equal("headers" in result, false);
    assert.equal("headersEncrypted" in result, false);
  });

  it("persists failed checks with their start time and sanitized error", async () => {
    const monitor = await FakeMonitor.create({
      userId: OWNER_ID,
      name: "Failed check",
      url: "https://api.example.com",
      active: true,
    });
    const checkedAt = new Date("2026-03-05T10:00:00.000Z");
    const service = makeService({
      check: async () => {
        throw new Error("never expose this transport detail");
      },
      now: () => checkedAt,
    });
    const result = await service.runCheck(String(monitor._id));
    assert.equal(result.checkedAt, checkedAt);
    assert.equal(result.success, false);
    assert.equal(result.errorMessage, "Monitor check failed");
    assert.equal("headersEncrypted" in result, false);
  });

  it("passes decrypted request configuration only to the checker", async () => {
    const monitor = await makeService().create(OWNER_ID, {
      name: "Configured request",
      url: "https://api.example.com",
      method: "POST",
      headers: { authorization: "Bearer hidden-value" },
      requestBody: { secret: "hidden-body" },
    });
    let checked;
    const service = makeService({
      check: async (value) => {
        checked = value;
        return { responseTime: 5, success: true };
      },
    });
    const result = await service.runCheck(String(monitor._id));
    assert.equal(checked.headersEncrypted.includes("hidden-value"), false);
    assert.deepEqual(decryptMonitorHeaders(checked.headersEncrypted), {
      authorization: "Bearer hidden-value",
    });
    assert.deepEqual(decryptMonitorRequestBody(checked.requestBodyEncrypted), {
      secret: "hidden-body",
    });
    assert.equal("requestBodyEncrypted" in result, false);
  });
});

describe("monitoring scheduler", () => {
  function fakeTimers() {
    const timers = new Map();
    let nextId = 0;
    return {
      timers,
      setTimer(callback, delay) {
        const timer = { id: ++nextId, delay, unref() {} };
        timer.callback = () => {
          timers.delete(timer.id);
          return callback();
        };
        timers.set(timer.id, timer);
        return timer;
      },
      clearTimer(timer) { timers.delete(timer.id); },
    };
  }

  it("restores active schedules on startup and prevents duplicate registrations", async () => {
    const timers = fakeTimers();
    let runCount = 0;
    const monitor = { _id: MONITOR_ID, active: true, intervalSeconds: 60 };
    const service = {
      findActive: async () => [monitor],
      runCheck: async () => { runCount += 1; },
      findActiveById: async () => monitor,
    };
    const scheduler = createMonitoringScheduler({
      service,
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
      now: () => 0,
    });

    await scheduler.start();
    await scheduler.start();
    assert.equal(scheduler.getScheduledCount(), 1);
    const initialTimer = [...timers.timers.values()][0];
    assert.equal(initialTimer.delay, 0);
    await initialTimer.callback();
    assert.equal(runCount, 1);
    assert.equal(scheduler.getScheduledCount(), 1);
    assert.equal([...timers.timers.values()][0].delay, 60000);

    scheduler.stop();
    assert.equal(scheduler.getScheduledCount(), 0);
    await scheduler.start();
    assert.equal(scheduler.getScheduledCount(), 1);
    scheduler.stop();
  });

  it("replaces a monitor schedule when its saved interval changes without overlapping checks", async () => {
    const timers = fakeTimers();
    const monitor = { _id: MONITOR_ID, active: true, intervalSeconds: 60 };
    let runs = 0;
    const service = {
      findActive: async () => [monitor],
      runCheck: async () => { runs += 1; },
      findActiveById: async () => monitor,
    };
    const scheduler = createMonitoringScheduler({
      service,
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
      now: () => 0,
    });

    await scheduler.start();
    assert.equal(scheduler.getScheduledCount(), 1);
    monitor.intervalSeconds = 30;
    scheduler.scheduleMonitor(monitor);
    assert.equal(scheduler.getScheduledCount(), 1);
    await [...timers.timers.values()][0].callback();
    assert.equal(runs, 1);
    assert.equal(scheduler.getRunningCount(), 0);
    assert.equal(scheduler.getScheduledCount(), 1);
    assert.equal([...timers.timers.values()][0].delay, 30000);
    scheduler.stop();
  });

  it("cancels scheduled and in-flight work when a monitor is disabled or deleted", async () => {
    const timers = fakeTimers();
    let observedSignal;
    const service = {
      findActive: async () => [{ _id: MONITOR_ID, active: true, intervalSeconds: 30 }],
      findActiveById: async () => null,
      runCheck: async (_id, { signal }) => {
        observedSignal = signal;
        await new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }));
      },
    };
    const scheduler = createMonitoringScheduler({
      service,
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
    });
    await scheduler.start();
    const timer = [...timers.timers.values()][0];
    const running = timer.callback();
    await new Promise((resolve) => setImmediate(resolve));
    scheduler.unscheduleMonitor(MONITOR_ID);
    await running;
    assert.equal(observedSignal.aborted, true);
    assert.equal(scheduler.getScheduledCount(), 0);
    scheduler.stop();
  });
});
