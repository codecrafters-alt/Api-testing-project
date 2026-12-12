import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import dotenv from "dotenv";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { connectToDB } from "../src/db/db.js";
import { getAuthCookieName, getJwtSecret } from "../src/config/auth.js";
import Alert from "../src/model/alert.model.js";
import Incident from "../src/model/incident.model.js";
import Monitor from "../src/model/monitor.model.js";
import MonitoringResult from "../src/model/monitoring-result.model.js";
import Report from "../src/model/report.model.js";
import ReportExport from "../src/model/report-export.model.js";
import User from "../src/model/user.model.js";

dotenv.config();

const API_BASE = process.env.STAGE9_BACKEND_URL || "http://localhost:3000/api";
const TAG = `stage9-${randomUUID()}`;
const ownerId = new mongoose.Types.ObjectId();
const otherUserId = new mongoose.Types.ObjectId();
const userIds = [ownerId, otherUserId];
let connected = false;

async function savePdfForInspection(name, content) {
  const outputDirectory = process.env.STAGE9_PDF_OUTPUT_DIR;
  if (!outputDirectory) return;
  if (!path.isAbsolute(outputDirectory)) {
    throw new Error("STAGE9_PDF_OUTPUT_DIR must be an absolute path.");
  }
  await mkdir(outputDirectory, { recursive: true });
  await writeFile(path.join(outputDirectory, `${name}.pdf`), content);
}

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

async function requestApi(path, {
  userId = ownerId,
  method = "GET",
  body,
  auth = true,
} = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    method,
    headers: {
      ...(auth ? { cookie: cookieFor(userId) } : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const contentType = response.headers.get("content-type") || "";
  const data = contentType.includes("application/json")
    ? await response.json()
    : Buffer.from(await response.arrayBuffer());
  return { response, data };
}

async function expectStatus(path, status, options = {}) {
  const result = await requestApi(path, options);
  assert.equal(
    result.response.status,
    status,
    `${options.method || "GET"} ${path}: expected ${status}, received ${result.response.status}`,
  );
  return result;
}

async function createUser(userId, suffix) {
  await User.create({
    _id: userId,
    name: `Stage 9 ${suffix}`,
    email: `${TAG}-${suffix}@example.invalid`,
    passwordHash: await bcrypt.hash(`${randomUUID()}A9!`, 4),
    emailVerified: true,
  });
}

async function cleanup() {
  for (const userId of userIds) {
    await Promise.all([
      ReportExport.deleteMany({ userId }),
      Report.deleteMany({ userId }),
      Alert.deleteMany({ userId }),
      Incident.deleteMany({ userId }),
      MonitoringResult.deleteMany({ userId }),
      Monitor.deleteMany({ userId }),
      User.deleteOne({ _id: userId }),
    ]);
    const remaining = await Promise.all([
      ReportExport.countDocuments({ userId }),
      Report.countDocuments({ userId }),
      Alert.countDocuments({ userId }),
      Incident.countDocuments({ userId }),
      MonitoringResult.countDocuments({ userId }),
      Monitor.countDocuments({ userId }),
      User.countDocuments({ _id: userId }),
    ]);
    assert.deepEqual(remaining, [0, 0, 0, 0, 0, 0, 0]);
  }
}

async function run() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Stage 9 integration validation cannot run in production.");
  }
  if (!process.env.MONGODB_URI) {
    throw new Error("MONGODB_URI is not configured.");
  }
  await connectToDB();
  connected = true;
  await createUser(ownerId, "owner");
  await createUser(otherUserId, "other");

  const now = new Date();
  const from = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const ownerMonitor = await Monitor.create({
    userId: ownerId,
    name: `${TAG} monitored API`,
    url: "https://stage9.example.invalid/health",
    method: "GET",
    intervalSeconds: 86400,
    timeoutMs: 1000,
    expectedStatusCodes: [200],
    active: false,
  });
  const emptyMonitor = await Monitor.create({
    userId: ownerId,
    name: `${TAG} no-data API`,
    url: "https://stage9.example.invalid/empty",
    method: "GET",
    intervalSeconds: 86400,
    timeoutMs: 1000,
    expectedStatusCodes: [200],
    active: false,
  });

  const sampleCount = 120;
  const samples = Array.from({ length: sampleCount }, (_, index) => {
    const success = index % 10 !== 0;
    return {
      userId: ownerId,
      monitorId: ownerMonitor._id,
      checkedAt: new Date(now.getTime() - index * 60 * 60 * 1000),
      responseTime: 20 + index,
      statusCode: success ? 200 : 500,
      success,
      ...(success ? {} : { errorMessage: "Synthetic test failure" }),
    };
  });
  await MonitoringResult.insertMany(samples);
  const storedSamples = await MonitoringResult.find({
    userId: ownerId,
    monitorId: ownerMonitor._id,
    checkedAt: { $gte: from, $lte: now },
  }).lean();
  const independentlySuccessful = storedSamples.filter((item) => item.success).length;
  const independentlyFailed = storedSamples.length - independentlySuccessful;

  const startedAt = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000);
  const incident = await Incident.create({
    userId: ownerId,
    monitorId: ownerMonitor._id,
    monitorName: ownerMonitor.name,
    conditionKey: "consecutive_failures",
    title: `${TAG} synthetic incident`,
    severity: "SEV-1",
    status: "resolved",
    triggerType: "consecutive_failures",
    startedAt,
    detectedAt: new Date(startedAt.getTime() + 60_000),
    recoveredAt: new Date(startedAt.getTime() + 15 * 60_000),
    resolvedAt: new Date(startedAt.getTime() + 20 * 60_000),
    failureCount: 3,
    investigation: {
      provider: "test-fixture",
      model: "synthetic-validation-data",
      generatedAt: new Date(startedAt.getTime() + 10 * 60_000),
      summary: "The test incident includes persisted HTTP 500 checks followed by a recorded recovery.",
      possibleCauses: ["A test dependency may have returned a server error (hypothesis)."],
      immediateActions: ["Review the test endpoint and its stored response checks."],
      confidence: {
        level: "low",
        explanation: "This validation fixture has no independent external traces.",
      },
      evidence: [
        "Persisted test checks include HTTP 500 responses.",
        "The incident timeline records a subsequent recovery.",
      ],
      evidenceReferences: [],
    },
    timeline: [
      {
        type: "failure_detected",
        at: new Date(startedAt.getTime() + 60_000),
        message: "Synthetic Stage 9 failure evidence",
      },
      {
        type: "recovery_detected",
        at: new Date(startedAt.getTime() + 15 * 60_000),
        message: "Synthetic Stage 9 recovery evidence",
      },
    ],
  });
  await Alert.create({
    userId: ownerId,
    monitorId: ownerMonitor._id,
    monitorName: ownerMonitor.name,
    ruleId: new mongoose.Types.ObjectId(),
    ruleName: `${TAG} alert rule`,
    conditionType: "api_down",
    threshold: 99,
    currentValue: 90,
    unit: "%",
    severity: "SEV-2",
    status: "resolved",
    triggeredAt: startedAt,
    lastObservedAt: startedAt,
    resolvedAt: new Date(startedAt.getTime() + 15 * 60_000),
  });

  const unauthenticated = await requestApi("/reports", { auth: false });
  assert.equal(unauthenticated.response.status, 401);
  logPass("report routes require authentication");

  const query = `from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(now.toISOString())}`;
  const options = await expectStatus(`/reports/options?${query}`, 200);
  assert.ok(options.data.monitors.some((item) => item.id === String(ownerMonitor._id)));
  assert.ok(options.data.incidents.some((item) => item.id === String(incident._id)));
  logPass("report options return only the authenticated user's monitor and incidents");

  await expectStatus("/reports", 201, {
    method: "POST",
    body: {
      type: "api_performance_summary",
      from: from.toISOString(),
      to: now.toISOString(),
    },
  });
  const list = await expectStatus("/reports?limit=10", 200);
  const performanceReport = list.data.reports[0];
  assert.equal(performanceReport.type, "api_performance_summary");
  const storedReport = await Report.findOne({
    _id: performanceReport.id,
    userId: ownerId,
  });
  assert.ok(storedReport);
  assert.equal(storedReport.snapshot.metrics.totalChecks, storedSamples.length);
  assert.equal(storedReport.snapshot.metrics.successfulChecks, independentlySuccessful);
  assert.equal(storedReport.snapshot.metrics.failedChecks, independentlyFailed);
  assert.equal(
    storedReport.snapshot.metrics.uptimePercentage,
    (independentlySuccessful / storedSamples.length) * 100,
  );
  assert.equal(storedReport.snapshot.metrics.p95Available, true);
  assert.equal(storedReport.snapshot.metrics.p99Available, true);
  assert.equal(
    storedReport.snapshot.performanceRows.find(
      (row) => row.monitorId === String(emptyMonitor._id),
    ).availabilityPercentage,
    null,
  );
  storedReport.snapshot.metrics.totalChecks = -1;
  storedReport.markModified("snapshot");
  storedReport.name = "Attempted snapshot mutation";
  storedReport.creator.name = "Attempted creator mutation";
  await assert.rejects(storedReport.save(), /immutable/i);
  await assert.rejects(
    Report.updateOne(
      { _id: performanceReport.id, userId: ownerId },
      { $set: { "snapshot.metrics.totalChecks": -1 } },
    ),
    /immutable/i,
  );
  const immutableCheck = await Report.findOne({
    _id: performanceReport.id,
    userId: ownerId,
  }).lean();
  assert.equal(immutableCheck.snapshot.metrics.totalChecks, storedSamples.length);
  assert.equal(immutableCheck.name, "API Performance Summary");
  assert.equal(immutableCheck.creator.name, "Stage 9 owner");
  logPass("stored performance snapshot matches independently counted MongoDB checks and preserves no-data uptime");
  logPass("MongoDB report snapshot and creator metadata reject later mutation");

  const originalCount = immutableCheck.snapshot.metrics.totalChecks;
  await MonitoringResult.create({
    userId: ownerId,
    monitorId: ownerMonitor._id,
    checkedAt: new Date(now.getTime() - 30_000),
    responseTime: 500,
    statusCode: 503,
    success: false,
    errorMessage: "Post-snapshot synthetic result",
  });
  const reread = await expectStatus(`/reports/${performanceReport.id}`, 200);
  assert.equal(reread.data.report.snapshot.metrics.totalChecks, originalCount);
  assert.equal(String(reread.data.report.creator.userId), String(ownerId));
  logPass("report detail reuses its immutable MongoDB snapshot after source records change");

  const staleIncidentRequest = await expectStatus("/reports", 201, {
    method: "POST",
    body: {
      type: "incident_post_mortem",
      from: from.toISOString(),
      to: now.toISOString(),
      incidentId: String(incident._id),
    },
  });
  assert.equal(
    staleIncidentRequest.data.report.snapshot.incident.title,
    incident.title,
  );
  assert.equal(
    staleIncidentRequest.data.report.snapshot.incident.investigation.summary,
    incident.investigation.summary,
  );
  assert.ok(staleIncidentRequest.data.report.snapshot.evidence.totalChecks >= sampleCount);
  logPass("incident post-mortem uses the selected owned incident and persisted evidence");

  const slo = await expectStatus("/reports", 201, {
    method: "POST",
    body: {
      type: "slo_compliance",
      from: from.toISOString(),
      to: now.toISOString(),
      targetAvailability: 99.9,
    },
  });
  assert.equal(slo.data.report.snapshot.slo.targetAvailability, 99.9);
  assert.equal(slo.data.report.snapshot.slo.status, "missed");
  const noDataSlo = await expectStatus("/reports", 201, {
    userId: otherUserId,
    method: "POST",
    body: {
      type: "slo_compliance",
      from: from.toISOString(),
      to: now.toISOString(),
      targetAvailability: 99.9,
    },
  });
  assert.equal(noDataSlo.data.report.snapshot.slo.status, "no_data");
  logPass("SLO reports require an explicit target and report missed/no-data states honestly");

  const emptyPerformance = await expectStatus("/reports", 201, {
    userId: otherUserId,
    method: "POST",
    body: {
      type: "api_performance_summary",
      from: from.toISOString(),
      to: now.toISOString(),
    },
  });
  assert.equal(emptyPerformance.data.report.snapshot.metrics.totalChecks, 0);
  assert.equal(emptyPerformance.data.report.snapshot.metrics.uptimePercentage, null);
  const emptyPerformancePdf = await expectStatus(
    `/reports/${emptyPerformance.data.report.id}/export/pdf`,
    200,
    { userId: otherUserId },
  );
  await savePdfForInspection("performance-no-data", emptyPerformancePdf.data);
  const emptySloPdf = await expectStatus(
    `/reports/${noDataSlo.data.report.id}/export/pdf`,
    200,
    { userId: otherUserId },
  );
  await savePdfForInspection("slo-no-data", emptySloPdf.data);

  const lowSampleMonitor = await Monitor.create({
    userId: otherUserId,
    name: `${TAG} low-sample API`,
    url: "https://stage9.example.invalid/low-sample",
    method: "GET",
    intervalSeconds: 86400,
    timeoutMs: 1000,
    expectedStatusCodes: [200],
    active: false,
  });
  await MonitoringResult.insertMany(
    Array.from({ length: 12 }, (_, index) => ({
      userId: otherUserId,
      monitorId: lowSampleMonitor._id,
      checkedAt: new Date(now.getTime() - index * 60_000),
      responseTime: 40 + index,
      statusCode: 200,
      success: true,
    })),
  );
  const lowSamplePerformance = await expectStatus("/reports", 201, {
    userId: otherUserId,
    method: "POST",
    body: {
      type: "api_performance_summary",
      from: from.toISOString(),
      to: now.toISOString(),
    },
  });
  assert.equal(lowSamplePerformance.data.report.snapshot.metrics.totalChecks, 12);
  assert.equal(lowSamplePerformance.data.report.snapshot.metrics.p95Available, false);
  assert.equal(lowSamplePerformance.data.report.snapshot.metrics.p99Available, false);
  const lowSamplePdf = await expectStatus(
    `/reports/${lowSamplePerformance.data.report.id}/export/pdf`,
    200,
    { userId: otherUserId },
  );
  await savePdfForInspection("performance-low-sample", lowSamplePdf.data);
  logPass("empty and low-sample reports export without treating missing metrics as zero or full uptime");

  const analytics = await expectStatus("/reports/analytics", 200, {
    method: "POST",
    body: {
      entity: "checks",
      from: from.toISOString(),
      to: now.toISOString(),
      monitorId: String(ownerMonitor._id),
      success: false,
      page: 1,
      limit: 5,
    },
  });
  assert.equal(analytics.data.pagination.total, independentlyFailed + 1);
  assert.equal(analytics.data.records.length, 5);
  const incidentAnalytics = await expectStatus("/reports/analytics", 200, {
    method: "POST",
    body: {
      entity: "incidents",
      from: from.toISOString(),
      to: now.toISOString(),
      severity: "SEV-1",
      page: 1,
      limit: 10,
    },
  });
  assert.ok(incidentAnalytics.data.records.some((item) => item.title === incident.title));
  const alertAnalytics = await expectStatus("/reports/analytics", 200, {
    method: "POST",
    body: {
      entity: "alerts",
      from: from.toISOString(),
      to: now.toISOString(),
      page: 1,
      limit: 10,
    },
  });
  assert.ok(alertAnalytics.data.records.some((item) => item.ruleName === `${TAG} alert rule`));
  await expectStatus("/reports/analytics", 400, {
    method: "POST",
    body: {
      entity: "checks",
      from: from.toISOString(),
      to: now.toISOString(),
      $where: "true",
    },
  });
  logPass("custom check, incident, and alert analytics are paginated and reject arbitrary query operators");

  await User.updateOne({ _id: ownerId }, { $set: { name: "Stage 9 exporter" } });
  const creatorAfterRename = await Report.findById(performanceReport.id).lean();
  assert.equal(creatorAfterRename.creator.name, "Stage 9 owner");
  const csv = await expectStatus(
    `/reports/${performanceReport.id}/export/csv`,
    200,
  );
  assert.ok(csv.response.headers.get("content-type").includes("text/csv"));
  assert.ok(csv.data.toString("utf8").includes("API Performance Summary"));
  assert.ok(csv.data.toString("utf8").includes('"Prepared By (Investigator)","Stage 9 owner"'));
  assert.ok(csv.data.toString("utf8").includes('"Exported By","Stage 9 exporter"'));
  assert.ok(!/metrics\.totalChecks|performanceRows\[\d+\]|trend\[\d+\]/.test(csv.data.toString("utf8")));
  const pdf = await expectStatus(
    `/reports/${performanceReport.id}/export/pdf`,
    200,
  );
  assert.equal(pdf.data.subarray(0, 5).toString("ascii"), "%PDF-");
  await savePdfForInspection("performance-populated", pdf.data);
  const postMortemPdf = await expectStatus(
    `/reports/${staleIncidentRequest.data.report.id}/export/pdf`,
    200,
  );
  await savePdfForInspection("incident-post-mortem", postMortemPdf.data);
  const postMortemCsv = await expectStatus(
    `/reports/${staleIncidentRequest.data.report.id}/export/csv`,
    200,
  );
  assert.ok(postMortemCsv.data.toString("utf8").includes("INVESTIGATION FINDINGS"));
  const sloPdf = await expectStatus(`/reports/${slo.data.report.id}/export/pdf`, 200);
  await savePdfForInspection("slo-populated", sloPdf.data);
  const sloCsv = await expectStatus(`/reports/${slo.data.report.id}/export/csv`, 200);
  assert.ok(sloCsv.data.toString("utf8").includes("Configured availability target"));
  const exportHistory = await expectStatus(
    `/reports/${performanceReport.id}/exports`,
    200,
  );
  assert.equal(exportHistory.data.exports.length, 2);
  assert.ok(
    exportHistory.data.exports.every(
      (item) =>
        item.status === "succeeded" &&
        String(item.exporter.userId) === String(ownerId) &&
        item.exporter.name === "Stage 9 exporter" &&
        item.createdAt,
    ),
  );
  logPass("CSV/PDF exports for all report types are generated from saved snapshots and record exporter identity/time");

  await expectStatus(`/reports/${performanceReport.id}`, 404, {
    userId: otherUserId,
  });
  await expectStatus(`/reports/${performanceReport.id}/export/csv`, 404, {
    userId: otherUserId,
  });
  await expectStatus("/reports", 400, {
    method: "POST",
    body: {
      type: "api_performance_summary",
      from: from.toISOString(),
      to: now.toISOString(),
      creator: { email: "forged@example.invalid" },
    },
  });
  await expectStatus(`/reports/${performanceReport.id}`, 404, {
    userId: otherUserId,
    method: "DELETE",
  });
  await expectStatus(`/reports/${performanceReport.id}`, 200, {
    method: "DELETE",
  });
  assert.equal(
    await Report.countDocuments({ _id: performanceReport.id, userId: ownerId }),
    0,
  );
  assert.equal(
    await ReportExport.countDocuments({
      reportId: performanceReport.id,
      userId: ownerId,
    }),
    2,
  );
  logPass("cross-user read/export/delete and caller-supplied identity are rejected; owned deletion succeeds");

  await cleanup();
  logPass("temporary Stage 9 accounts, reports, exports, alerts, incidents, monitors, and checks cleaned");
}

try {
  await run();
} finally {
  if (connected) {
    try {
      await cleanup();
    } finally {
      await mongoose.disconnect();
    }
  }
}
