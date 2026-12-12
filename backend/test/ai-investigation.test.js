import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createAiInvestigationService,
  InvestigationError,
} from "../src/services/ai-investigation.service.js";
import { createIncidentService, IncidentError } from "../src/services/incident.service.js";

const incidentId = "64b000000000000000000003";
let nextIncidentId = 4;

function validInvestigation(summary = "The endpoint returned repeated failures.") {
  return {
    summary,
    possibleCauses: ["A dependency may be unavailable."],
    immediateActions: ["Check the dependency health."],
    confidence: { level: "low", explanation: "The monitoring evidence is limited." },
    evidence: ["The latest check returned HTTP 500."],
  };
}

function makeHarness({ responses = [validInvestigation()], onRequest } = {}) {
  const incident = {
    _id: `64b0000000000000000000${String(nextIncidentId++).padStart(2, "0")}`,
    title: "Test API failure",
    severity: "SEV-2",
    status: "active",
    triggerType: "repeated_5xx",
    monitorName: "Test API",
    startedAt: new Date("2026-01-01T00:00:00.000Z"),
    detectedAt: new Date("2026-01-01T00:01:00.000Z"),
    timeline: [{ type: "failure_detected", at: new Date(), message: "HTTP 500" }],
    investigation: undefined,
  };
  const observations = [
    {
      _id: incidentId,
      checkedAt: new Date("2026-01-01T00:01:00.000Z"),
      responseTime: 123,
      statusCode: 500,
      success: false,
      errorMessage: "HTTP 500",
    },
  ];
  const state = { requests: [], saved: [], released: 0 };
  let responseIndex = 0;
  let clock = Date.now();
  const incidents = {
    async getForInvestigation() {
      return incident;
    },
    async claimInvestigation() {
      return incident;
    },
    async getInvestigationContext() {
      return observations;
    },
    async saveInvestigation(_claimedIncident, investigation) {
      incident.investigation = investigation;
      state.saved.push(investigation);
      return investigation;
    },
    async releaseInvestigation() {
      state.released += 1;
    },
    async getCachedInvestigation() {
      return incident.investigation ?? null;
    },
  };
  const service = createAiInvestigationService({
    incidents,
    clientFactory: () => ({
      chat: {
        completions: {
          async create(params) {
            state.requests.push(params);
            if (onRequest) return onRequest(params, state);
            const response = responses[responseIndex++];
            if (response instanceof Error) throw response;
            return {
              choices: [{ message: { content: JSON.stringify(response) } }],
            };
          },
        },
      },
    }),
    env: { AI_MODEL: "openai/gpt-oss-20b" },
    now: () => new Date(++clock),
  });
  return { service, incident, observations, state };
}

describe("Groq AI investigation", () => {
  it("generates, validates, and persists the investigation using incident evidence", async () => {
    const { service, incident, observations, state } = makeHarness();

    const result = await service.generate("user-id", incident._id);

    assert.equal(result.provider, "groq");
    assert.equal(result.model, "openai/gpt-oss-20b");
    assert.equal(result.summary, "The endpoint returned repeated failures.");
    assert.deepEqual(result.evidenceReferences, [
      { resultId: observations[0]._id, checkedAt: observations[0].checkedAt },
    ]);
    assert.equal(state.saved.length, 1);
    assert.equal(incident.investigation, result);
    assert.equal(state.requests.length, 1);
    assert.equal(state.requests[0].stream, false);
    assert.deepEqual(state.requests[0].response_format, { type: "json_object" });
    assert.match(state.requests[0].messages[0].content, /Test API failure/);
    assert.match(state.requests[0].messages[0].content, /HTTP 500/);
    assert.equal(state.released, 1);
  });

  it("returns cached investigation without another Groq request", async () => {
    const { service, incident, state } = makeHarness();
    const first = await service.generate("user-id", incident._id);

    assert.equal(await service.getInvestigation("user-id", incident._id), first);
    assert.equal(await service.generate("user-id", incident._id), first);
    assert.equal(state.requests.length, 1);
    assert.equal(state.saved.length, 1);
  });

  it("requests and persists a fresh investigation when explicitly regenerated", async () => {
    const { service, incident, state } = makeHarness({
      responses: [validInvestigation("First result."), validInvestigation("Fresh result.")],
    });

    const first = await service.generate("user-id", incident._id);
    const regenerated = await service.generate("user-id", incident._id, { regenerate: true });

    assert.notEqual(regenerated.generatedAt, first.generatedAt);
    assert.equal(regenerated.summary, "Fresh result.");
    assert.equal(state.requests.length, 2);
    assert.equal(state.saved.length, 2);
    assert.equal(incident.investigation, regenerated);
  });

  it("rejects concurrent generations for the same incident", async () => {
    let finishRequest;
    let requestStarted;
    const started = new Promise((resolve) => {
      requestStarted = resolve;
    });
    const pending = new Promise((resolve) => {
      finishRequest = resolve;
    });
    const { service, incident, state } = makeHarness({
      onRequest: async () => {
        requestStarted();
        await pending;
        return { choices: [{ message: { content: JSON.stringify(validInvestigation()) } }] };
      },
    });

    const firstRequest = service.generate("user-id", incident._id);
    await started;
    await assert.rejects(
      service.generate("user-id", incident._id),
      (error) => error instanceof InvestigationError && error.status === 409,
    );
    finishRequest();
    await firstRequest;

    assert.equal(state.requests.length, 1);
    assert.equal(state.saved.length, 1);
  });

  it("maps Groq authentication, rate-limit, model, and server failures safely", async () => {
    for (const [status, message] of [
      [401, /credentials or access/i],
      [403, /credentials or access/i],
      [404, /configured Groq model is unavailable/i],
      [429, /Groq is rate limited/i],
      [503, /Groq is temporarily unavailable/i],
    ]) {
      const error = Object.assign(new Error("provider response may contain sensitive data"), {
        status,
      });
      const { service, incident, state } = makeHarness({ responses: [error] });
      await assert.rejects(
        service.generate("user-id", incident._id),
        (mapped) => {
          assert.ok(mapped instanceof InvestigationError);
          assert.equal(mapped.status, 503);
          assert.match(mapped.message, message);
          assert.equal(mapped.message.includes("sensitive"), false);
          return true;
        },
      );
      assert.equal(state.saved.length, 0);
      assert.equal(state.released, 1);
    }
  });

  it("maps network and timeout failures to safe retryable errors", async () => {
    for (const [error, status, message] of [
      [Object.assign(new Error("fetch failed"), { name: "APIConnectionError" }), 503, /temporarily unavailable/i],
      [Object.assign(new Error("request timed out"), { name: "APIConnectionTimeoutError" }), 504, /timed out/i],
    ]) {
      const { service, incident, state } = makeHarness({ responses: [error] });
      await assert.rejects(
        service.generate("user-id", incident._id),
        (mapped) => {
          assert.equal(mapped.status, status);
          assert.match(mapped.message, message);
          return true;
        },
      );
      assert.equal(state.saved.length, 0);
    }
  });

  it("rejects missing, malformed, and incomplete provider output", async () => {
    for (const content of [
      null,
      "not JSON",
      JSON.stringify({ summary: "Missing required fields" }),
    ]) {
      const { service, incident, state } = makeHarness({
        onRequest: async () => ({ choices: [{ message: { content } }] }),
      });
      await assert.rejects(
        service.generate("user-id", incident._id),
        (error) => error instanceof InvestigationError && error.status === 502,
      );
      assert.equal(state.saved.length, 0);
      assert.equal(state.released, 1);
    }
  });

  it("preserves the prior successful cache after regeneration fails", async () => {
    const { service, incident, state } = makeHarness({
      responses: [validInvestigation("Previously saved."), Object.assign(new Error("network"), { status: 503 })],
    });
    const previous = await service.generate("user-id", incident._id);

    await assert.rejects(
      service.generate("user-id", incident._id, { regenerate: true }),
      (error) => error instanceof InvestigationError && error.status === 503,
    );

    assert.equal(incident.investigation, previous);
    assert.equal((await service.getInvestigation("user-id", incident._id)).summary, "Previously saved.");
    assert.equal(state.saved.length, 1);
  });
});

describe("incident investigation ownership", () => {
  it("does not allow a different user to retrieve an incident for generation", async () => {
    const queriedFilters = [];
    const incidents = createIncidentService({
      IncidentModel: {
        async findOne(filter) {
          queriedFilters.push(filter);
          return null;
        },
      },
    });
    let providerCalled = false;
    const service = createAiInvestigationService({
      incidents,
      clientFactory: () => {
        providerCalled = true;
        throw new Error("should not be called");
      },
      env: { AI_MODEL: "openai/gpt-oss-20b" },
    });

    await assert.rejects(
      service.generate("another-user-id", incidentId),
      (error) => error instanceof IncidentError && error.status === 404,
    );

    assert.deepEqual(queriedFilters, [{ _id: incidentId, userId: "another-user-id" }]);
    assert.equal(providerCalled, false);
  });
});
