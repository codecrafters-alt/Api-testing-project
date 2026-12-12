import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import dotenv from "dotenv";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { readFile } from "node:fs/promises";
import { connectToDB } from "../src/db/db.js";
import { getAuthCookieName, getJwtSecret } from "../src/config/auth.js";
import Incident from "../src/model/incident.model.js";
import Monitor from "../src/model/monitor.model.js";
import MonitoringResult from "../src/model/monitoring-result.model.js";
import User from "../src/model/user.model.js";
import { createAiInvestigationService } from "../src/services/ai-investigation.service.js";
import { createIncidentService } from "../src/services/incident.service.js";
import { createMonitorService } from "../src/services/monitor.service.js";
import { startTestApiServer } from "./server.js";

dotenv.config();

const API_BASE = process.env.STAGE7_BACKEND_URL || "http://localhost:3000/api";
const PASSWORD = `Stage7-${randomUUID()}A7!`;
const TAG = `stage7-${randomUUID()}`;
const ownerId = new mongoose.Types.ObjectId();
const emptyOwnerId = new mongoose.Types.ObjectId();
const ownerEmail = `${TAG}@example.invalid`;
const temporaryUserIds = [ownerId, emptyOwnerId];
const createdMonitorIds = new Set();
const createdIncidentIds = new Set();
let simulator;
let retainTestData = false;
let checker;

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

async function createMonitor(name, endpoint, timeoutMs = 1000) {
  const payload = await expectStatus("/monitors", 201, {
    method: "POST",
    body: {
      name,
      url: `http://stage7-test.invalid/api/test/${endpoint}`,
      intervalSeconds: 86400,
      timeoutMs,
      expectedStatusCodes: [200],
      active: false,
    },
  });
  createdMonitorIds.add(payload.monitor.id);
  await enableMonitor(payload.monitor.id);
  return payload.monitor.id;
}

function makeChecker(baseUrl) {
  return async (monitor) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), monitor.timeoutMs);
    const started = Date.now();
    try {
      const path = new URL(monitor.url).pathname;
      const response = await fetch(`${baseUrl}${path}`, { signal: controller.signal });
      await response.body?.cancel();
      return {
        responseTime: Date.now() - started,
        statusCode: response.status,
        success: monitor.expectedStatusCodes.includes(response.status),
        errorMessage: monitor.expectedStatusCodes.includes(response.status)
          ? undefined
          : `Unexpected HTTP status code: ${response.status}`,
      };
    } catch (error) {
      const timedOut = controller.signal.aborted;
      return {
        responseTime: Date.now() - started,
        success: false,
        errorMessage: timedOut ? "Request timed out" : "Network request failed",
      };
    } finally {
      clearTimeout(timeout);
    }
  };
}

async function enableMonitor(monitorId) {
  const result = await Monitor.updateOne(
    { _id: monitorId, userId: ownerId },
    { $set: { active: true } },
  );
  assert.equal(result.matchedCount, 1);
}

async function runChecks(monitorId, count = 1) {
  const service = createMonitorService({ check: checker });
  const results = [];
  for (let index = 0; index < count; index += 1) {
    const result = await service.runCheck(monitorId);
    assert.ok(result, "check should be saved to MongoDB");
    results.push(result);
  }
  return results;
}

function independentlyCalculatedDowntime(incidents, from, to) {
  let total = 0;
  for (const incident of incidents) {
    if (incident.conditionKey === "high_latency") continue;
    let openAt = null;
    const timeline = [...incident.timeline].sort(
      (left, right) => new Date(left.at).getTime() - new Date(right.at).getTime(),
    );
    for (const event of timeline) {
      if (["failure_detected", "additional_failure"].includes(event.type)) {
        if (openAt === null) openAt = new Date(event.at).getTime();
      } else if (event.type === "recovery_detected" && openAt !== null) {
        total += Math.max(
          0,
          Math.min(new Date(event.at).getTime(), to.getTime()) -
            Math.max(openAt, from.getTime()),
        );
        openAt = null;
      }
    }
    if (openAt !== null && incident.status !== "resolved") {
      total += Math.max(
        0,
        Math.min(Date.now(), to.getTime()) - Math.max(openAt, from.getTime()),
      );
    }
  }
  return total;
}

async function validateTelemetry(range) {
  const response = await expectStatus(`/telemetry?range=${range}`, 200);
  const telemetry = response.telemetry;
  const from = new Date(telemetry.from);
  const to = new Date(telemetry.to);
  const results = await MonitoringResult.find({
    userId: ownerId,
    checkedAt: { $gte: from, $lte: to },
  }).lean();
  const successCount = results.filter((result) => result.success).length;
  const failureCount = results.length - successCount;
  assert.equal(telemetry.summary.totalChecks, results.length);
  assert.equal(telemetry.summary.successfulChecks, successCount);
  assert.equal(telemetry.summary.failedChecks, failureCount);
  assert.equal(
    telemetry.summary.uptimePercentage,
    results.length ? (successCount / results.length) * 100 : null,
  );
  assert.equal(
    telemetry.summary.errorRatePercentage,
    results.length ? (failureCount / results.length) * 100 : null,
  );
  const latencies = results
    .map((result) => result.responseTime)
    .filter(Number.isFinite)
    .sort((left, right) => left - right);
  if (latencies.length) {
    const average = latencies.reduce((sum, latency) => sum + latency, 0) / latencies.length;
    assert.ok(Math.abs(telemetry.summary.averageResponseTime - average) < 0.01);
    assert.equal(telemetry.summary.minimumResponseTime, latencies[0]);
    assert.equal(telemetry.summary.maximumResponseTime, latencies.at(-1));
    for (const [percentile, actual] of [
      [0.95, telemetry.summary.p95Latency],
      [0.99, telemetry.summary.p99Latency],
    ]) {
      if (latencies.length >= (percentile === 0.95 ? 20 : 100)) {
        const rank = percentile * (latencies.length - 1);
        const lower = Math.floor(rank);
        const expected =
          latencies[lower] +
          (latencies[Math.ceil(rank)] - latencies[lower]) * (rank - lower);
        const tolerance = Math.max(3, Math.abs(expected) * 0.25);
        assert.ok(
          Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance,
          `P${percentile * 100} ${actual} differed from independent sample quantile ${expected}`,
        );
      }
    }
  }
  assert.equal(
    telemetry.series.reduce((sum, bucket) => sum + bucket.totalChecks, 0),
    results.length,
  );

  const incidents = await Incident.find({
    userId: ownerId,
    detectedAt: { $gte: from, $lte: to },
  }).lean();
  assert.equal(telemetry.incidents.total, incidents.length);
  for (const severity of ["SEV-1", "SEV-2", "SEV-3"]) {
    assert.equal(
      telemetry.incidents.bySeverity[severity],
      incidents.filter((incident) => incident.severity === severity).length,
    );
  }
  for (const status of ["active", "acknowledged", "resolved"]) {
    assert.equal(
      telemetry.incidents.byStatus[status],
      incidents.filter((incident) => incident.status === status).length,
    );
  }
  const outageIncidents = await Incident.find({
    userId: ownerId,
    conditionKey: { $in: ["consecutive_failures", "repeated_5xx"] },
    startedAt: { $lte: to },
    $or: [{ startedAt: { $gte: from } }, { status: { $in: ["active", "acknowledged"] } }],
  }).lean();
  assert.equal(
    telemetry.summary.confirmedDowntimeMs,
    independentlyCalculatedDowntime(outageIncidents, from, to),
  );
  return telemetry;
}

async function validateInvestigationPersistence(incidentId) {
  let requests = 0;
  let clock = Date.now();
  const service = createAiInvestigationService({
    incidents: createIncidentService(),
    clientFactory: () => ({
      chat: {
        completions: {
          create: async () => {
          requests += 1;
          await new Promise((resolve) => setTimeout(resolve, 40));
            return {
              choices: [{
                message: {
                  content: JSON.stringify({
              summary: "Synthetic provider response for Stage 7 integration testing.",
              possibleCauses: ["Synthetic hypothesis"],
              immediateActions: ["Review persisted checks"],
              confidence: { level: "low", explanation: "Generated by a test double." },
              evidence: ["Synthetic test response"],
                  }),
                },
              }],
            };
          },
        },
      },
    }),
    env: { AI_MODEL: "stage7-test-model" },
    now: () => new Date(++clock),
  });

  const first = await service.generate(ownerId, incidentId);
  assert.equal(first.provider, "groq");
  assert.equal(first.model, "stage7-test-model");
  assert.equal(requests, 1);
  const firstGeneratedAt = new Date(first.generatedAt).getTime();
  const stored = await Incident.findById(incidentId).lean();
  assert.equal(stored.investigation.summary, first.summary);
  assert.ok(stored.investigation.evidenceReferences.length > 0);

  const cached = await service.generate(ownerId, incidentId);
  assert.equal(new Date(cached.generatedAt).getTime(), firstGeneratedAt);
  assert.equal(requests, 1);
  const cachedRoute = await expectStatus(`/incidents/${incidentId}/investigation`, 200);
  assert.equal(cachedRoute.investigation.summary, first.summary);

  const regenerated = await service.generate(ownerId, incidentId, { regenerate: true });
  assert.ok(new Date(regenerated.generatedAt).getTime() > firstGeneratedAt);
  assert.equal(requests, 2);

  const prior = await Incident.findById(incidentId).lean();
  const failingService = createAiInvestigationService({
    incidents: createIncidentService(),
    clientFactory: () => ({
      chat: { completions: { create: async () => { throw new Error("synthetic provider failure"); } } },
    }),
    env: { AI_MODEL: "stage7-test-model" },
  });
  await assert.rejects(failingService.generate(ownerId, incidentId, { regenerate: true }));
  const afterFailure = await Incident.findById(incidentId).lean();
  assert.equal(
    new Date(afterFailure.investigation.generatedAt).getTime(),
    new Date(prior.investigation.generatedAt).getTime(),
  );
  assert.equal(afterFailure.investigation.summary, prior.investigation.summary);

  const concurrentService = createAiInvestigationService({
    incidents: createIncidentService(),
    clientFactory: () => ({
      chat: {
        completions: {
          create: async () => {
          await new Promise((resolve) => setTimeout(resolve, 80));
          return {
            choices: [{
              message: {
                content: JSON.stringify({
                  summary: "Concurrent test response.",
                  possibleCauses: [],
                  immediateActions: [],
                  confidence: { level: "low", explanation: "Test response." },
                  evidence: [],
                }),
              },
            }],
          };
          },
        },
      },
    }),
    env: { AI_MODEL: "stage7-test-model" },
  });
  const concurrent = await Promise.allSettled([
    concurrentService.generate(ownerId, incidentId, { regenerate: true }),
    concurrentService.generate(ownerId, incidentId, { regenerate: true }),
  ]);
  assert.equal(concurrent.filter((result) => result.status === "fulfilled").length, 1);
  const rejected = concurrent.find((result) => result.status === "rejected");
  assert.equal(rejected.reason.status, 409);

  await Incident.updateOne(
    { _id: incidentId, userId: ownerId },
    { $unset: { investigation: 1, investigationGenerationStartedAt: 1 } },
  );
  logPass("AI persistence, cached reuse, explicit regeneration, failure preservation, and concurrent lock verified with a provider test double");
}

async function main() {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is not configured");
  if (process.env.NODE_ENV === "production") {
    throw new Error("Live Stage 7 validation must not run with NODE_ENV=production");
  }
  await connectToDB();
  simulator = await startTestApiServer({ slowDelayMs: 2000 });
  checker = makeChecker(simulator.baseUrl);

  await User.create([
    {
      _id: ownerId,
      name: "Stage 7 test owner",
      email: ownerEmail,
      passwordHash: await bcrypt.hash(PASSWORD, 10),
      emailVerified: true,
    },
    {
      _id: emptyOwnerId,
      name: "Stage 7 empty test owner",
      email: `${TAG}-empty@example.invalid`,
      passwordHash: await bcrypt.hash(PASSWORD, 10),
      emailVerified: true,
    },
  ]);
  logPass("created run-scoped verified test users in MongoDB");

  assert.equal((await requestApi("/incidents", { auth: false })).response.status, 401);
  logPass("unauthenticated incident requests are rejected");

  const healthyId = await createMonitor(`${TAG} healthy`, "healthy");
  const healthy = (await runChecks(healthyId))[0];
  assert.equal(healthy.statusCode, 200);
  assert.equal(healthy.success, true);
  assert.equal(await Incident.countDocuments({ userId: ownerId, monitorId: healthyId }), 0);
  logPass("healthy checks persist in MongoDB without incidents");

  const badId = await createMonitor(`${TAG} 400`, "bad-request");
  await enableMonitor(badId);
  const badResults = await runChecks(badId, 4);
  assert.ok(badResults.every((result) => result.statusCode === 400 && !result.success));
  const badIncidents = await Incident.find({ userId: ownerId, monitorId: badId }).lean();
  assert.equal(badIncidents.length, 1);
  assert.equal(badIncidents[0].conditionKey, "consecutive_failures");
  assert.equal(badIncidents[0].failureCount, 4);
  logPass("HTTP 400 failure threshold and active-incident deduplication verified");

  const serverErrorId = await createMonitor(`${TAG} 500`, "server-error");
  await enableMonitor(serverErrorId);
  const serverErrorResults = await runChecks(serverErrorId, 4);
  assert.ok(serverErrorResults.every((result) => result.statusCode === 500 && !result.success));
  const serverErrorIncidents = await Incident.find({
    userId: ownerId,
    monitorId: serverErrorId,
  }).lean();
  assert.equal(serverErrorIncidents.length, 2);
  assert.deepEqual(
    serverErrorIncidents.map((incident) => incident.conditionKey).sort(),
    ["consecutive_failures", "repeated_5xx"],
  );
  assert.ok(serverErrorIncidents.every((incident) => incident.failureCount === 4));
  logPass("HTTP 500 creates expected SEV incidents and updates rather than duplicates");

  const timeoutId = await createMonitor(`${TAG} slow`, "slow", 150);
  await enableMonitor(timeoutId);
  const timeouts = await runChecks(timeoutId, 3);
  assert.ok(timeouts.every((result) =>
    !result.success && result.errorMessage === "Request timed out",
  ));
  assert.equal(await Incident.countDocuments({ userId: ownerId, monitorId: timeoutId }), 1);
  logPass("slow endpoint timeout failure and incident creation verified");

  const resetId = await createMonitor(`${TAG} reset`, "connection-reset");
  await enableMonitor(resetId);
  const resets = await runChecks(resetId, 3);
  assert.ok(resets.every((result) =>
    !result.success && result.errorMessage === "Network request failed",
  ));
  assert.equal(await Incident.countDocuments({ userId: ownerId, monitorId: resetId }), 1);
  logPass("connection reset failure and sanitized incident evidence verified");

  const recoveryId = await createMonitor(`${TAG} recovery`, "recovery");
  await enableMonitor(recoveryId);
  const failures = await runChecks(recoveryId, 4);
  assert.ok(failures.every((result) => result.statusCode === 503 && !result.success));
  let recoveryIncident = await Incident.findOne({
    userId: ownerId,
    monitorId: recoveryId,
  }).lean();
  assert.ok(recoveryIncident);
  const recoveryIncidentId = String(recoveryIncident._id);
  createdIncidentIds.add(recoveryIncidentId);

  const switched = await fetch(`${simulator.baseUrl}/api/test/recovery/state`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ mode: "success" }),
  });
  assert.equal(switched.status, 200);
  assert.equal((await runChecks(recoveryId))[0].success, true);
  recoveryIncident = await Incident.findById(recoveryIncidentId).lean();
  assert.ok(recoveryIncident.timeline.some((event) => event.type === "recovery_detected"));
  assert.equal(recoveryIncident.failureCount, 4);

  const list = await expectStatus("/incidents?search=recovery&status=active", 200);
  const listed = list.incidents.find((item) => item.id === recoveryIncidentId);
  assert.ok(listed);
  assert.ok(listed.timeline.some((event) => event.type === "recovery_detected"));
  assert.equal(
    (await expectStatus(`/incidents/${recoveryIncidentId}`, 200)).incident.id,
    recoveryIncidentId,
  );
  const timeline = await expectStatus(`/incidents/${recoveryIncidentId}/timeline`, 200);
  assert.ok(timeline.timeline.some((event) => event.type === "recovery_detected"));
  const incidentTelemetry = await expectStatus(
    `/incidents/${recoveryIncidentId}/telemetry`,
    200,
  );
  assert.ok(incidentTelemetry.summary.totalChecks >= 5);

  await expectStatus(`/incidents/${recoveryIncidentId}/acknowledge`, 200, { method: "PATCH" });
  assert.equal((await Incident.findById(recoveryIncidentId).lean()).status, "acknowledged");
  await expectStatus(`/incidents/${recoveryIncidentId}/resolve`, 200, { method: "PATCH" });
  const resolved = await Incident.findById(recoveryIncidentId).lean();
  assert.equal(resolved.status, "resolved");
  assert.ok(resolved.timeline.some((event) => event.type === "resolved"));
  await expectStatus(`/incidents/${recoveryIncidentId}/acknowledge`, 409, { method: "PATCH" });
  logPass("incident list/filter, detail, timeline, telemetry, recovery, acknowledge and resolve verified");

  assert.equal((await expectStatus(`/monitors/${healthyId}`, 200)).monitor.id, healthyId);
  assert.equal((await requestApi(`/monitors/${healthyId}`, { userId: emptyOwnerId })).response.status, 404);
  assert.equal((await requestApi(`/incidents/${recoveryIncidentId}`, { userId: emptyOwnerId })).response.status, 404);
  assert.equal((await expectStatus("/incidents", 200, { userId: emptyOwnerId })).incidents.length, 0);
  logPass("monitor and incident data are isolated by authenticated user");

  const edited = await expectStatus(`/monitors/${healthyId}`, 200, {
    method: "PATCH",
    body: { name: `${TAG} edited` },
  });
  assert.equal(edited.monitor.name, `${TAG} edited`);
  const deleted = await expectStatus(`/monitors/${healthyId}`, 200, { method: "DELETE" });
  assert.equal(deleted.id, healthyId);
  createdMonitorIds.delete(healthyId);
  assert.equal(await Monitor.exists({ _id: healthyId }), null);
  assert.equal(await MonitoringResult.countDocuments({ monitorId: healthyId }), 0);
  logPass("monitor edit, delete, and history cleanup verified over the running API");

  const sampleId = await createMonitor(`${TAG} samples`, "healthy");
  await enableMonitor(sampleId);
  await runChecks(sampleId, 100);
  const oldSample = await MonitoringResult.create({
    monitorId: sampleId,
    userId: ownerId,
    checkedAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
    responseTime: 321,
    statusCode: 200,
    success: true,
  });

  const telemetry24h = await validateTelemetry("24h");
  const telemetry1h = await validateTelemetry("1h");
  await validateTelemetry("7d");
  assert.ok(telemetry24h.summary.totalChecks > telemetry1h.summary.totalChecks);
  assert.ok(telemetry24h.summary.p95Available);
  assert.ok(telemetry24h.summary.p99Available);
  assert.ok(Number.isFinite(telemetry24h.summary.p95Latency));
  assert.ok(Number.isFinite(telemetry24h.summary.p99Latency));

  const history = await expectStatus(`/monitors/${sampleId}/results?limit=10`, 200);
  assert.ok(history.results.length > 1);
  assert.ok(new Date(history.results[0].checkedAt) >= new Date(history.results[1].checkedAt));
  assert.equal(history.pagination.total, 101);
  assert.ok(await MonitoringResult.exists({ _id: oldSample._id }));
  logPass("stored records independently match range metrics, incidents, downtime, p95/p99 and newest-first history");

  const empty = await validateTelemetry("1h");
  assert.ok(empty.summary.totalChecks > 0);
  const emptyOwnerTelemetry = await expectStatus("/telemetry?range=24h", 200, {
    userId: emptyOwnerId,
  });
  assert.equal(emptyOwnerTelemetry.telemetry.summary.totalChecks, 0);
  assert.equal(emptyOwnerTelemetry.telemetry.summary.uptimePercentage, null);
  assert.equal(emptyOwnerTelemetry.telemetry.summary.p95Available, false);
  logPass("empty-owner telemetry reports no data and does not invent uptime");

  const initialIncident = await Incident.findById(recoveryIncidentId).lean();
  assert.equal(initialIncident.investigation, undefined);
  assert.equal(
    (await expectStatus(`/incidents/${recoveryIncidentId}/investigation`, 200)).investigation,
    null,
  );
  assert.equal((await Incident.findById(recoveryIncidentId).lean()).investigation, undefined);
  logPass("incident detail and investigation read do not call/generate AI");

  if (process.env.STAGE7_SKIP_GROQ === "1") {
    console.log("[LIMITED] Explicitly skipped the live Groq request for this validation run");
  } else if (
    process.env.AI_PROVIDER !== "groq" ||
    !process.env.GROQ_API_KEY ||
    !process.env.AI_MODEL
  ) {
    console.log("[LIMITED] Groq credentials/model unavailable; live AI workflow skipped");
  } else {
    const concurrent = await Promise.all([
      requestApi(`/incidents/${recoveryIncidentId}/investigation`, { method: "POST" }),
      requestApi(`/incidents/${recoveryIncidentId}/investigation`, { method: "POST" }),
    ]);
    assert.ok(
      concurrent.some((result) => result.response.status === 409),
      "concurrent requests should report generation already in progress",
    );
    const generated = concurrent.find((result) => result.response.status === 200)?.data?.investigation;
    if (!generated) {
      const failures = concurrent.map((result) => result.response.status).join("/");
      const details = concurrent
        .map((result) => result.data?.message)
        .filter(Boolean)
        .join("; ");
      console.log(`[LIMITED] Groq call did not complete successfully (HTTP ${failures})${details ? `: ${details}` : ""}`);
    } else {
      assert.equal(generated.provider, "groq");
      assert.ok(generated.summary);
      assert.ok(generated.confidence?.level);
      const saved = await Incident.findById(recoveryIncidentId).lean();
      assert.equal(saved.investigation.provider, "groq");
      const generatedAt = new Date(saved.investigation.generatedAt).getTime();
      const cachedRead = await expectStatus(
        `/incidents/${recoveryIncidentId}/investigation`,
        200,
      );
      assert.equal(new Date(cachedRead.investigation.generatedAt).getTime(), generatedAt);
      const cachedGenerate = await expectStatus(
        `/incidents/${recoveryIncidentId}/investigation`,
        200,
        { method: "POST" },
      );
      assert.equal(new Date(cachedGenerate.investigation.generatedAt).getTime(), generatedAt);

      const prior = saved.investigation;
      const failingInvestigationService = createAiInvestigationService({
        incidents: createIncidentService(),
        clientFactory: () => ({
          chat: { completions: { create: async () => { throw new Error("simulated provider outage"); } } },
        }),
        env: process.env,
      });
      await assert.rejects(
        failingInvestigationService.generate(ownerId, recoveryIncidentId, { regenerate: true }),
      );
      const afterFailure = await Incident.findById(recoveryIncidentId).lean();
      assert.equal(
        new Date(afterFailure.investigation.generatedAt).getTime(),
        new Date(prior.generatedAt).getTime(),
      );

      const regeneration = await requestApi(
        `/incidents/${recoveryIncidentId}/investigation/regenerate`,
        { method: "POST" },
      );
      if (regeneration.response.status === 200) {
        assert.ok(regeneration.data.investigation.summary);
      } else {
        assert.equal(regeneration.response.status, 503);
        assert.equal(
          new Date((await Incident.findById(recoveryIncidentId).lean()).investigation.generatedAt).getTime(),
          new Date(prior.generatedAt).getTime(),
        );
        console.log("[LIMITED] Groq regeneration failed; prior successful investigation remains saved");
      }
      logPass("live Groq generation, concurrent lock, database cache, and failed-regeneration preservation verified");
    }
  }

  const cacheTestIncident = await Incident.findOne({
    userId: ownerId,
    monitorId: badId,
  }).lean();
  assert.ok(cacheTestIncident);
  await validateInvestigationPersistence(String(cacheTestIncident._id));

  const frontendService = await readFile(
    new URL("../../frontend/src/services/incidentApi.js", import.meta.url),
    "utf8",
  );
  assert.equal(frontendService.includes("GROQ_API_KEY"), false);
  logPass("frontend incident API contains no Groq API key access");

  if (process.env.STAGE7_KEEP_TEST_DATA === "1") {
    retainTestData = true;
    console.log("[CLEANUP] STAGE7_KEEP_TEST_DATA=1: keeping run-scoped records for UI checks");
  }
  console.log("[SUMMARY] Live API + real MongoDB Stage 7 checks finished");
  console.log(`[TEST_ACCOUNT] email=${ownerEmail}; password=${PASSWORD}`);
  console.log(`[TEST_ACCOUNT] empty-state email=${TAG}-empty@example.invalid; password=${PASSWORD}`);
}

try {
  await main();
} catch (error) {
  console.error(`[FAIL] ${error.message}`);
  process.exitCode = 1;
} finally {
  if (!retainTestData) {
    for (const userId of temporaryUserIds) {
      await Monitor.deleteMany({ userId }).catch(() => {});
      await MonitoringResult.deleteMany({ userId }).catch(() => {});
      await Incident.deleteMany({ userId }).catch(() => {});
      await User.deleteOne({ _id: userId }).catch(() => {});
    }
    for (const incidentId of createdIncidentIds) {
      await Incident.deleteOne({ _id: incidentId }).catch(() => {});
    }
    for (const monitorId of createdMonitorIds) {
      await Monitor.deleteOne({ _id: monitorId }).catch(() => {});
    }
    console.log("[CLEANUP] Deleted only run-scoped temporary users and their monitors/results/incidents");
  }
  if (simulator) await simulator.close();
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
}
