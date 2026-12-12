import assert from "node:assert/strict";
import { createServer } from "node:http";
import { describe, it } from "node:test";
import cookieParser from "cookie-parser";
import express from "express";
import jwt from "jsonwebtoken";
import { getAuthCookieName, getJwtSecret } from "../src/config/auth.js";
import { errorHandler } from "../src/middlewares/error.middleware.js";
import { createSettingsRouter } from "../src/routes/settings.routes.js";
import { createSettingsService } from "../src/services/settings.service.js";

process.env.JWT_SECRET = "test-only-secret-with-at-least-32-characters";
process.env.JWT_COOKIE_NAME = "settings_test_auth";
process.env.NODE_ENV = "test";

const OWNER_ID = "64b000000000000000000001";
const OTHER_ID = "64b000000000000000000002";

class FakeUser {
  static records = new Map();

  constructor(values) {
    Object.assign(this, values);
  }

  async save() {
    FakeUser.records.set(String(this._id), this);
    return this;
  }

  static async findById(id) {
    return FakeUser.records.get(String(id)) ?? null;
  }
}

class FakeMonitor {
  static records = new Map();
  static updateCount = 0;

  static async updateMany(filter, update) {
    FakeMonitor.updateCount += 1;
    for (const monitor of FakeMonitor.records.values()) {
      if (String(monitor.userId) === String(filter.userId)) {
        Object.assign(monitor, update.$set);
      }
    }
  }

  static find(filter) {
    const records = [...FakeMonitor.records.values()].filter(
      (monitor) =>
        String(monitor.userId) === String(filter.userId) &&
        monitor.active === filter.active,
    );
    return {
      lean() {
        return Promise.resolve(records);
      },
    };
  }
}

function makeUser(id, name) {
  const user = new FakeUser({
    _id: id,
    name,
    email: `${name.toLowerCase().replaceAll(" ", ".")}@example.invalid`,
    emailVerified: true,
    preferences: {},
  });
  FakeUser.records.set(id, user);
  return user;
}

function startServer(service) {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use("/api/settings", createSettingsRouter({ service, UserModel: FakeUser }));
  app.use(errorHandler);
  const server = createServer(app);
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const baseUrl = `http://127.0.0.1:${server.address().port}/api/settings`;
      resolve({
        baseUrl,
        cookieFor(userId) {
          const token = jwt.sign({ authTokenVersion: 0 }, getJwtSecret(), { subject: userId, expiresIn: "1h" });
          return `${getAuthCookieName()}=${token}`;
        },
        close: () =>
          new Promise((done, reject) =>
            server.close((error) => (error ? reject(error) : done())),
          ),
      });
    });
  });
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

describe("user settings", () => {
  it("persists isolated partial preferences and updates every owned monitor interval", async (t) => {
    FakeUser.records.clear();
    FakeMonitor.records.clear();
    FakeMonitor.updateCount = 0;
    makeUser(OWNER_ID, "Owner User");
    makeUser(OTHER_ID, "Other User");
    const ownedActive = {
      _id: "monitor-owner-active",
      userId: OWNER_ID,
      intervalSeconds: 90,
      timeoutMs: 12000,
      environment: "Staging",
      active: true,
    };
    const ownedInactive = {
      _id: "monitor-owner-inactive",
      userId: OWNER_ID,
      intervalSeconds: 120,
      timeoutMs: 4000,
      environment: "Development",
      active: false,
    };
    const foreign = {
      _id: "monitor-other",
      userId: OTHER_ID,
      intervalSeconds: 180,
      timeoutMs: 8000,
      environment: "Production",
      active: true,
    };
    for (const monitor of [ownedActive, ownedInactive, foreign]) {
      FakeMonitor.records.set(monitor._id, monitor);
    }
    const scheduled = [];
    const service = createSettingsService({
      UserModel: FakeUser,
      MonitorModel: FakeMonitor,
      scheduler: { scheduleMonitor: (monitor) => scheduled.push(monitor) },
      env: { ALERT_EMAIL_ENABLED: "false" },
    });
    const server = await startServer(service);
    t.after(server.close);

    const unauthorized = await requestJson(`${server.baseUrl}/`);
    assert.equal(unauthorized.status, 401);

    const update = await requestJson(`${server.baseUrl}/`, {
      method: "PATCH",
      cookie: server.cookieFor(OWNER_ID),
      body: {
        notifications: { events: { down: false } },
        monitoring: { interval: 30, environment: "Staging" },
        appearance: { density: "Compact" },
      },
    });
    assert.equal(update.status, 200);
    const body = await update.json();
    assert.equal(body.settings.notifications.events.down, false);
    assert.equal(body.settings.notifications.events.recovery, true);
    assert.equal(body.settings.monitoring.interval, 30);
    assert.equal(body.settings.appearance.density, "Compact");
    assert.equal(body.capabilities.emailDeliveryAvailable, false);
    assert.equal(ownedActive.intervalSeconds, 30);
    assert.equal(ownedInactive.intervalSeconds, 30);
    assert.equal(foreign.intervalSeconds, 180);
    assert.equal(ownedActive.timeoutMs, 12000);
    assert.equal(ownedActive.environment, "Staging");
    assert.equal(ownedInactive.active, false);
    assert.deepEqual(scheduled.map((monitor) => monitor._id), [ownedActive._id]);
    assert.equal(scheduled[0].intervalSeconds, 30);
    assert.equal(FakeMonitor.updateCount, 1);

    const ownerRead = await requestJson(`${server.baseUrl}/`, {
      cookie: server.cookieFor(OWNER_ID),
    });
    const otherRead = await requestJson(`${server.baseUrl}/`, {
      cookie: server.cookieFor(OTHER_ID),
    });
    assert.equal((await ownerRead.json()).settings.notifications.events.down, false);
    assert.equal((await otherRead.json()).settings.notifications.events.down, true);

    const invalid = await requestJson(`${server.baseUrl}/`, {
      method: "PATCH",
      cookie: server.cookieFor(OWNER_ID),
      body: {
        notifications: { events: { down: true, attackerControlled: true } },
      },
    });
    assert.equal(invalid.status, 400);
    assert.equal(FakeUser.records.get(OWNER_ID).preferences.notifications.events.down, false);
  });

  it("does not rewrite monitors when saving another monitoring preference with the same interval", async () => {
    FakeUser.records.clear();
    FakeMonitor.records.clear();
    FakeMonitor.updateCount = 0;
    makeUser(OWNER_ID, "Owner User");
    const active = {
      _id: "monitor-owner-active",
      userId: OWNER_ID,
      intervalSeconds: 60,
      timeoutMs: 12000,
      active: true,
    };
    FakeMonitor.records.set(active._id, active);
    const scheduled = [];
    const service = createSettingsService({
      UserModel: FakeUser,
      MonitorModel: FakeMonitor,
      scheduler: { scheduleMonitor: (monitor) => scheduled.push(monitor) },
    });

    await service.update(OWNER_ID, {
      monitoring: { interval: 60, timeout: 8000 },
    });

    assert.equal(FakeMonitor.updateCount, 0);
    assert.deepEqual(scheduled, []);
    assert.equal(active.intervalSeconds, 60);
    assert.equal(active.timeoutMs, 12000);
  });
});
