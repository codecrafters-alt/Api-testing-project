import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import dotenv from "dotenv";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { getAuthCookieName, getJwtSecret } from "../src/config/auth.js";
import { connectToDB } from "../src/db/db.js";
import Alert from "../src/model/alert.model.js";
import AlertHistory from "../src/model/alert-history.model.js";
import AlertNotification from "../src/model/alert-notification.model.js";
import AlertRule from "../src/model/alert-rule.model.js";
import Incident from "../src/model/incident.model.js";
import Monitor from "../src/model/monitor.model.js";
import MonitoringResult from "../src/model/monitoring-result.model.js";
import ReliabilityNotification from "../src/model/reliability-notification.model.js";
import User from "../src/model/user.model.js";

dotenv.config();

const API_BASE = process.env.STAGE10_BACKEND_URL || "http://localhost:3000/api";
const TAG = `stage10-${randomUUID()}`;
const PASSWORD = `Stage10-${randomUUID()}Aa9!`;
const users = [];
let connected = false;
let cleanupComplete = false;

function logPass(message) {
  console.log(`[PASS] ${message}`);
}

function cookieFor(userId) {
  const token = jwt.sign({}, getJwtSecret(), {
    subject: String(userId),
    expiresIn: "1h",
  });
  return `${getAuthCookieName()}=${token}`;
}

async function request(path, { cookie, method = "GET", body, expectedStatus = 200 } = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    method,
    headers: {
      ...(cookie ? { cookie } : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  let payload;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  assert.equal(
    response.status,
    expectedStatus,
    `${method} ${path} returned ${response.status}: ${payload?.message || "no response message"}`,
  );
  return { payload, response };
}

async function createUser(label) {
  const user = await User.create({
    name: `Stage 10 ${label}`,
    email: `${TAG}-${label.toLowerCase()}@example.invalid`,
    passwordHash: await bcrypt.hash(PASSWORD, 10),
    emailVerified: true,
  });
  users.push(user);
  return user;
}

async function createMonitor(cookie, name, overrides = {}) {
  const { payload } = await request("/monitors", {
    cookie,
    method: "POST",
    expectedStatus: 201,
    body: {
      name: `${TAG} ${name}`,
      url: `https://${TAG}-${name.toLowerCase().replaceAll(" ", "-")}.invalid/health`,
      method: "GET",
      expectedStatusCodes: [200],
      active: false,
      ...overrides,
    },
  });
  assert.ok(payload.monitor.id);
  const ownedMonitors = await request("/monitors", { cookie });
  assert.ok(
    ownedMonitors.payload.monitors.some((monitor) => monitor.id === payload.monitor.id),
    "new monitor was not returned in its authenticated owner's inventory",
  );
  return payload.monitor;
}

async function removeUserData(userIds) {
  const filters = { userId: { $in: userIds } };
  await Promise.all([
    AlertHistory.deleteMany(filters),
    AlertNotification.deleteMany(filters),
    Alert.deleteMany(filters),
    AlertRule.deleteMany(filters),
    Incident.deleteMany(filters),
    ReliabilityNotification.deleteMany(filters),
    MonitoringResult.deleteMany(filters),
    Monitor.deleteMany(filters),
    User.deleteMany({ _id: { $in: userIds } }),
  ]);
}

try {
  assert.ok(process.env.MONGODB_URI, "MONGODB_URI must be configured");
  await connectToDB();
  connected = true;

  const owner = await createUser("owner");
  const other = await createUser("other");
  const ownerCookie = cookieFor(owner._id);
  const otherCookie = cookieFor(other._id);

  await request("/settings", { expectedStatus: 401 });
  const initialSettings = await request("/settings", { cookie: ownerCookie });
  assert.equal(initialSettings.payload.settings.monitoring.interval, 60);
  logPass("settings API requires authentication and returns saved defaults");

  const ownerFirstMonitor = await createMonitor(ownerCookie, "First Monitor");
  const ownerSecondMonitor = await createMonitor(ownerCookie, "Second Monitor", {
    intervalSeconds: 120,
    timeoutMs: 9000,
    environment: "Development",
  });
  const otherMonitor = await createMonitor(otherCookie, "Other Monitor", {
    intervalSeconds: 120,
    timeoutMs: 8000,
  });

  const notificationEvents = {
    degraded: true,
    down: false,
    highErrorRate: true,
    highLatency: true,
    incidentCreated: true,
    incidentAcknowledged: true,
    incidentResolved: true,
    recovery: true,
  };
  const preferences = {
    notifications: {
      masterToggle: true,
      channels: { inApp: true, email: false, browser: false },
      events: notificationEvents,
      severities: { "SEV-1": true, "SEV-2": true, "SEV-3": true },
    },
    monitoring: {
      interval: 30,
      timeout: 7000,
      dashboardRange: "1h",
      environment: "Staging",
      severityFilter: "SEV-1",
    },
    appearance: {
      theme: "High Contrast",
      density: "Compact",
      refreshDisplay: "Manual only",
    },
  };
  const update = await request("/settings", {
    cookie: ownerCookie,
    method: "PATCH",
    body: preferences,
  });
  assert.equal(update.payload.settings.appearance.theme, "High Contrast");
  assert.equal(update.payload.settings.appearance.density, "Compact");
  assert.equal(update.payload.settings.appearance.refreshDisplay, "Manual only");
  assert.equal(update.payload.settings.notifications.channels.email, false);

  const [firstAfterUpdate, secondAfterUpdate, otherAfterUpdate] = await Promise.all([
    Monitor.findById(ownerFirstMonitor.id).lean(),
    Monitor.findById(ownerSecondMonitor.id).lean(),
    Monitor.findById(otherMonitor.id).lean(),
  ]);
  assert.equal(firstAfterUpdate.intervalSeconds, 30);
  assert.equal(secondAfterUpdate.intervalSeconds, 30);
  assert.equal(secondAfterUpdate.timeoutMs, 9000);
  assert.equal(secondAfterUpdate.environment, "Development");
  assert.equal(otherAfterUpdate.intervalSeconds, 120);
  assert.equal(otherAfterUpdate.timeoutMs, 8000);
  logPass("all owner monitor intervals changed while foreign monitors and per-monitor settings stayed intact");

  const inheritedMonitor = await createMonitor(ownerCookie, "Inherited Defaults");
  assert.equal(inheritedMonitor.intervalSeconds, 30);
  assert.equal(inheritedMonitor.timeoutMs, 7000);
  assert.equal(inheritedMonitor.environment, "Staging");

  await request("/users/me", {
    cookie: ownerCookie,
    method: "PATCH",
    body: {
      fullName: "Stage 10 Owner Updated",
      jobTitle: "Reliability Tester",
      organization: "Validation",
      timezone: "UTC+05:30 (Asia/Kolkata)",
    },
  });
  const profile = await request("/users/me", { cookie: ownerCookie });
  assert.equal(profile.payload.profile.fullName, "Stage 10 Owner Updated");
  assert.equal(profile.payload.profile.jobTitle, "Reliability Tester");
  assert.equal(profile.payload.profile.organization, "Validation");
  assert.equal(profile.payload.profile.email, owner.email);
  assert.equal(profile.payload.profile.emailVerified, true);
  logPass("authenticated profile updates persisted without changing the account email");

  const otherSettings = await request("/settings", { cookie: otherCookie });
  assert.equal(otherSettings.payload.settings.monitoring.interval, 60);
  assert.equal(otherSettings.payload.settings.appearance.theme, "Dark Observability");
  assert.equal(otherSettings.payload.settings.notifications.events.down, true);
  const foreignProfileUpdate = await request("/users/me", {
    cookie: otherCookie,
    method: "PATCH",
    body: { fullName: "Stage 10 Other User" },
  });
  assert.equal(foreignProfileUpdate.payload.profile.fullName, "Stage 10 Other User");

  const now = new Date();
  await MonitoringResult.create([
    {
      userId: owner._id,
      monitorId: inheritedMonitor.id,
      checkedAt: new Date(now.getTime() - 10 * 60 * 1000),
      responseTime: 50,
      success: true,
      statusCode: 200,
    },
    {
      userId: owner._id,
      monitorId: inheritedMonitor.id,
      checkedAt: new Date(now.getTime() - 48 * 60 * 60 * 1000),
      responseTime: 90,
      success: true,
      statusCode: 200,
    },
  ]);
  const hourTelemetry = await request("/telemetry?range=1h", { cookie: ownerCookie });
  const monthTelemetry = await request("/telemetry?range=30d", { cookie: ownerCookie });
  assert.equal(hourTelemetry.payload.telemetry.summary.totalChecks, 1);
  assert.equal(monthTelemetry.payload.telemetry.summary.totalChecks, 2);
  logPass("telemetry range requests return different real persisted check windows");

  const login = await request("/auth/login", {
    method: "POST",
    expectedStatus: 200,
    body: { email: owner.email, password: PASSWORD },
  });
  const loginCookie = login.response.headers.get("set-cookie")?.split(";")[0];
  assert.ok(loginCookie, "login did not return the authenticated session cookie");
  const persistedAfterLogin = await request("/settings", { cookie: loginCookie });
  assert.equal(persistedAfterLogin.payload.settings.monitoring.interval, 30);
  assert.equal(persistedAfterLogin.payload.settings.appearance.density, "Compact");
  assert.equal(persistedAfterLogin.payload.settings.notifications.events.down, false);
  assert.equal(persistedAfterLogin.payload.settings.notifications.channels.email, false);
  logPass("settings persist across a fresh authenticated login");

  const incidentMonitor = await createMonitor(loginCookie, "Incident Simulation");
  await Monitor.updateOne(
    { _id: incidentMonitor.id, userId: owner._id },
    { $set: { active: true } },
  );
  await request("/alerts/rules", {
    cookie: loginCookie,
    method: "POST",
    expectedStatus: 201,
    body: {
      name: `${TAG} API-down rule`,
      monitorId: incidentMonitor.id,
      conditionType: "api_down",
      threshold: 99,
      severity: "SEV-2",
      evaluation: { mode: "checks", consecutiveChecks: 1 },
      cooldownMinutes: 60,
      destination: `${TAG}@example.invalid`,
      enabled: true,
    },
  });
  const failureThreshold = Number(process.env.INCIDENT_FAILURE_THRESHOLD) || 3;
  for (let index = 0; index < failureThreshold; index += 1) {
    await request("/alerts/simulate", {
      cookie: loginCookie,
      method: "POST",
      expectedStatus: 201,
      body: { monitorId: incidentMonitor.id, scenario: "outage" },
    });
  }

  const notificationFeed = await request(
    "/notifications?channel=inApp&status=unread&limit=100",
    { cookie: loginCookie },
  );
  assert.ok(
    notificationFeed.payload.notifications.some(
      (item) => item.eventType === "incidentCreated" && item.monitorId === incidentMonitor.id,
    ),
    "enabled incident-created preference did not create an in-app notification",
  );
  assert.ok(
    !notificationFeed.payload.notifications.some(
      (item) => item.eventType === "down" && item.monitorId === incidentMonitor.id,
    ),
    "disabled down-event preference created an in-app notification",
  );
  const emailFeed = await request("/notifications?channel=email&limit=100", {
    cookie: loginCookie,
  });
  const browserFeed = await request("/notifications?channel=browser&limit=100", {
    cookie: loginCookie,
  });
  assert.equal(emailFeed.payload.notifications.length, 0);
  assert.equal(browserFeed.payload.notifications.length, 0);

  const severityOne = await request("/incidents?severity=SEV-1&limit=100", {
    cookie: loginCookie,
  });
  const severityTwo = await request("/incidents?severity=SEV-2&limit=100", {
    cookie: loginCookie,
  });
  assert.ok(
    severityOne.payload.incidents.some((item) => item.monitorId === incidentMonitor.id),
  );
  assert.ok(
    severityTwo.payload.incidents.every((item) => item.severity === "SEV-2"),
  );
  logPass("real incident simulation honored event/channel settings and incident severity filters");

  const allUserIds = users.map((user) => user._id);
  await removeUserData(allUserIds);
  const remaining = await Promise.all([
    User.countDocuments({ _id: { $in: allUserIds } }),
    Monitor.countDocuments({ userId: { $in: allUserIds } }),
    MonitoringResult.countDocuments({ userId: { $in: allUserIds } }),
    Incident.countDocuments({ userId: { $in: allUserIds } }),
    Alert.countDocuments({ userId: { $in: allUserIds } }),
    AlertHistory.countDocuments({ userId: { $in: allUserIds } }),
    AlertNotification.countDocuments({ userId: { $in: allUserIds } }),
    AlertRule.countDocuments({ userId: { $in: allUserIds } }),
    ReliabilityNotification.countDocuments({ userId: { $in: allUserIds } }),
  ]);
  assert.ok(remaining.every((count) => count === 0), "cleanup left temporary Stage 10 records");
  cleanupComplete = true;
  logPass("temporary accounts and all related monitors, checks, incidents, alerts, and notifications were removed");
  console.log("[PASS] Stage 10 live API/MongoDB validation completed");
} catch (error) {
  console.error(`[FAIL] Stage 10 validation failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  if (connected && !cleanupComplete) {
    await removeUserData(users.map((user) => user._id)).catch((error) => {
      console.error(`[CLEANUP ERROR] ${error.message}`);
      process.exitCode = 1;
    });
  }
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
}
