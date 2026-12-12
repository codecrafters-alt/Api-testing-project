import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import dotenv from "dotenv";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { connectToDB } from "../src/db/db.js";
import { getAuthCookieName, getJwtSecret } from "../src/config/auth.js";
import Alert from "../src/model/alert.model.js";
import AlertHistory from "../src/model/alert-history.model.js";
import AlertNotification from "../src/model/alert-notification.model.js";
import AlertRule from "../src/model/alert-rule.model.js";
import Incident from "../src/model/incident.model.js";
import Monitor from "../src/model/monitor.model.js";
import MonitoringResult from "../src/model/monitoring-result.model.js";
import User from "../src/model/user.model.js";

dotenv.config();

const API_BASE = process.env.STAGE8_BACKEND_URL || "http://localhost:3000/api";
const TAG = `stage8-${randomUUID()}`;
const ownerId = new mongoose.Types.ObjectId();
const otherUserId = new mongoose.Types.ObjectId();
const temporaryUserIds = [ownerId, otherUserId];
let connected = false;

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

async function requestApi(path, { userId = ownerId, method = "GET", body, auth = true } = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    method,
    headers: {
      ...(auth ? { cookie: cookieFor(userId) } : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  let data;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  return { response, data };
}

async function expectStatus(path, status, options = {}) {
  const result = await requestApi(path, options);
  assert.equal(
    result.response.status,
    status,
    `${options.method || "GET"} ${path}: expected ${status}, received ${result.response.status}`,
  );
  return result.data;
}

async function createTestUser(userId, suffix) {
  await User.create({
    _id: userId,
    name: `Stage 8 ${suffix}`,
    email: `${TAG}-${suffix}@example.invalid`,
    passwordHash: await bcrypt.hash(`${randomUUID()}A8!`, 4),
    emailVerified: true,
  });
}

async function createRule(monitorId, name = "Stage 8 API availability") {
  const response = await expectStatus("/alerts/rules", 201, {
    method: "POST",
    body: {
      name,
      monitorId,
      conditionType: "api_down",
      threshold: 99,
      severity: "SEV-1",
      evaluation: { mode: "checks", consecutiveChecks: 1 },
      cooldownMinutes: 1,
      destination: "stage8-alerts@example.invalid",
      enabled: true,
    },
  });
  return response.rule;
}

async function cleanup() {
  for (const userId of temporaryUserIds) {
    await Promise.all([
      AlertHistory.deleteMany({ userId }),
      AlertNotification.deleteMany({ userId }),
      Alert.deleteMany({ userId }),
      AlertRule.deleteMany({ userId }),
      Incident.deleteMany({ userId }),
      MonitoringResult.deleteMany({ userId }),
      Monitor.deleteMany({ userId }),
      User.deleteOne({ _id: userId }),
    ]);
    const remaining = await Promise.all([
      AlertHistory.countDocuments({ userId }),
      AlertNotification.countDocuments({ userId }),
      Alert.countDocuments({ userId }),
      AlertRule.countDocuments({ userId }),
      Incident.countDocuments({ userId }),
      MonitoringResult.countDocuments({ userId }),
      Monitor.countDocuments({ userId }),
      User.countDocuments({ _id: userId }),
    ]);
    assert.deepEqual(remaining, [0, 0, 0, 0, 0, 0, 0, 0]);
  }
}

async function run() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Stage 8 integration validation cannot run in production");
  }
  if (process.env.ALERT_EMAIL_ENABLED === "true") {
    throw new Error(
      "Disable ALERT_EMAIL_ENABLED before the live test to prevent external email delivery",
    );
  }
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is not configured");
  await connectToDB();
  connected = true;

  const unauthenticated = await requestApi("/alerts/dashboard", { auth: false });
  assert.equal(unauthenticated.response.status, 401);
  logPass("alert endpoints require authentication");

  await createTestUser(ownerId, "owner");
  await createTestUser(otherUserId, "other");

  const created = await expectStatus("/monitors", 201, {
    method: "POST",
    body: {
      name: `${TAG} monitor`,
      url: "https://stage8.example.invalid/health",
      intervalSeconds: 86400,
      timeoutMs: 1000,
      expectedStatusCodes: [200],
      active: false,
    },
  });
  const monitorId = created.monitor.id;
  assert.equal(created.monitor.active, false);

  const initialDashboard = await expectStatus("/alerts/dashboard", 200);
  assert.equal(initialDashboard.dashboard.activeAlerts.length, 0);
  assert.equal(initialDashboard.dashboard.rules.length, 0);
  assert.equal(initialDashboard.dashboard.history.length, 0);
  assert.equal(initialDashboard.dashboard.notifications.length, 0);
  logPass("empty dashboard returns persisted empty state without mock records");

  await expectStatus(`/monitors/${monitorId}`, 404, { userId: otherUserId });
  await expectStatus(`/alerts/simulate`, 404, {
    userId: otherUserId,
    method: "POST",
    body: { monitorId, scenario: "outage" },
  });
  logPass("monitor ownership prevents another user from reading or simulating checks");

  const updateResult = await Monitor.updateOne(
    { _id: monitorId, userId: ownerId },
    { $set: { active: true } },
  );
  assert.equal(updateResult.matchedCount, 1);
  const rule = await createRule(monitorId);

  const firstFailure = await expectStatus("/alerts/simulate", 201, {
    method: "POST",
    body: { monitorId, scenario: "outage" },
  });
  assert.equal(firstFailure.result.success, false);
  const persistedFailure = await MonitoringResult.findOne({
    _id: firstFailure.result._id,
    userId: ownerId,
  }).lean();
  assert.equal(persistedFailure.success, false);

  const activeAlert = await Alert.findOne({ userId: ownerId, status: "active" }).lean();
  assert.ok(activeAlert, "the failed stored check should trigger an alert");
  assert.equal(await Alert.countDocuments({ userId: ownerId, status: "active" }), 1);
  const generatedHistory = await AlertHistory.find({
    userId: ownerId,
    alertId: activeAlert._id,
  }).lean();
  assert.ok(generatedHistory.some((event) => event.eventType === "triggered"));
  const triggeredNotification = await AlertNotification.findOne({
    userId: ownerId,
    alertId: activeAlert._id,
    eventType: "triggered",
  }).lean();
  assert.equal(triggeredNotification.status, "failed");
  assert.equal(triggeredNotification.failureReason, "Email delivery is disabled.");
  logPass("simulated failure is persisted and evaluated into an alert/history/notification record");

  await expectStatus(`/alerts/${activeAlert._id}/resolve`, 404, {
    userId: otherUserId,
    method: "PATCH",
  });
  await expectStatus("/alerts/simulate", 201, {
    method: "POST",
    body: { monitorId, scenario: "outage" },
  });
  assert.equal(await Alert.countDocuments({ userId: ownerId, status: "active" }), 1);
  logPass("cross-user alert resolution is denied and repeated failures do not duplicate active alerts");

  await expectStatus("/alerts/simulate", 201, {
    method: "POST",
    body: { monitorId, scenario: "recover" },
  });
  assert.equal(await Alert.countDocuments({ userId: ownerId, status: "active" }), 0);
  assert.ok(await AlertHistory.exists({ userId: ownerId, alertId: activeAlert._id, eventType: "recovered" }));
  assert.ok(await AlertNotification.exists({ userId: ownerId, alertId: activeAlert._id, eventType: "recovered" }));
  logPass("healthy monitoring result records recovery and closes the active alert");

  const otherRuleList = await expectStatus("/alerts/rules", 200, { userId: otherUserId });
  assert.equal(otherRuleList.rules.length, 0);
  const ruleId = String(rule.id ?? rule._id);
  const editedRule = await expectStatus(`/alerts/rules/${ruleId}`, 200, {
    method: "PATCH",
    body: { name: "Stage 8 edited availability rule" },
  });
  assert.equal(editedRule.rule.name, "Stage 8 edited availability rule");
  const disabledRule = await expectStatus(`/alerts/rules/${ruleId}/status`, 200, {
    method: "PATCH",
    body: { enabled: false },
  });
  assert.equal(disabledRule.rule.enabled, false);
  const enabledRule = await expectStatus(`/alerts/rules/${ruleId}/status`, 200, {
    method: "PATCH",
    body: { enabled: true },
  });
  assert.equal(enabledRule.rule.enabled, true);
  logPass("rule ownership, editing, disable, and re-enable actions work through the API");

  await AlertRule.updateOne(
    { _id: ruleId, userId: ownerId },
    { $set: { lastTriggeredAt: new Date(Date.now() - 2 * 60 * 1000) } },
  );
  const configuredFailureThreshold = Number(process.env.INCIDENT_FAILURE_THRESHOLD);
  const incidentFailureThreshold =
    Number.isInteger(configuredFailureThreshold) && configuredFailureThreshold > 0
      ? configuredFailureThreshold
      : 3;
  for (let index = 0; index < incidentFailureThreshold; index += 1) {
    await expectStatus("/alerts/simulate", 201, {
      method: "POST",
      body: { monitorId, scenario: "outage" },
    });
  }
  const incident = await Incident.findOne({
    userId: ownerId,
    monitorId,
    conditionKey: "consecutive_failures",
    status: "active",
  }).lean();
  assert.ok(incident, "persisted consecutive failures should create an incident");
  logPass("consecutive simulated failures trigger the existing incident engine");
  const alertForResolution = await Alert.findOne({
    userId: ownerId,
    status: "active",
  }).lean();
  assert.ok(alertForResolution);
  const resolvedByUser = await expectStatus(`/alerts/${alertForResolution._id}/resolve`, 200, {
    method: "PATCH",
  });
  assert.equal(resolvedByUser.alert.status, "resolved");
  logPass("user resolution closes an active alert");

  const notifications = await expectStatus("/alerts/notifications", 200, {
    userId: ownerId,
  });
  assert.ok(notifications.notifications.length >= 3);
  assert.ok(notifications.notifications.every((item) => item.status === "failed"));
  const statistics = await expectStatus("/alerts/stats", 200);
  assert.equal(statistics.statistics.activeAlerts, 0);
  assert.equal(statistics.statistics.rulesEnabled, 1);
  assert.ok(statistics.statistics.notificationsFailed >= 3);
  logPass("notification history and aggregate statistics match MongoDB records");

  const disableMonitor = await expectStatus(`/monitors/${monitorId}/status`, 200, {
    method: "PATCH",
    body: { active: false },
  });
  assert.equal(disableMonitor.monitor.active, false);
  await expectStatus(`/alerts/rules/${ruleId}`, 200, { method: "DELETE" });
  assert.equal(await AlertRule.countDocuments({ userId: ownerId }), 0);
  logPass("monitor disable and alert-rule deletion complete their lifecycle safely");

  const deletedMonitor = await expectStatus(`/monitors/${monitorId}`, 200, {
    method: "DELETE",
  });
  assert.equal(deletedMonitor.id, monitorId);
  assert.equal(await Monitor.exists({ _id: monitorId, userId: ownerId }), null);
  assert.equal(await MonitoringResult.countDocuments({ monitorId, userId: ownerId }), 0);
  logPass("monitor deletion removes only the run-owned monitor and monitoring results");
}

try {
  await run();
  console.log("[SUMMARY] Stage 8 live alert integration checks passed");
} catch (error) {
  console.error(`[FAIL] ${error.message}`);
  process.exitCode = 1;
} finally {
  if (connected) {
    try {
      await cleanup();
      console.log("[CLEANUP] Removed temporary Stage 8 accounts and all owned test records");
    } catch (error) {
      console.error(`[CLEANUP FAIL] ${error.message}`);
      process.exitCode = 1;
    }
  }
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
}
