import Groq from "groq-sdk";
import { incidentService } from "./incident.service.js";

const GENERATION_TIMEOUT_MS = 30_000;
const STALE_GENERATION_MS = 2 * 60 * 1000;
const generationLocks = new Set();
let reusableClient;

export class InvestigationError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function getClient(env = process.env) {
  if (env.AI_PROVIDER !== "groq") {
    throw new InvestigationError(503, "AI investigation is not configured.");
  }
  if (!env.GROQ_API_KEY || !env.AI_MODEL) {
    throw new InvestigationError(503, "AI investigation is not configured.");
  }
  if (!reusableClient) {
    reusableClient = new Groq({
      apiKey: env.GROQ_API_KEY,
      timeout: GENERATION_TIMEOUT_MS,
      maxRetries: 0,
    });
  }
  return reusableClient;
}

function buildPrompt(incident, observations) {
  const context = {
    incident: {
      id: String(incident._id),
      title: incident.title,
      severity: incident.severity,
      status: incident.status,
      triggerType: incident.triggerType,
      monitorName: incident.monitorName,
      startedAt: incident.startedAt,
      detectedAt: incident.detectedAt,
      timeline: incident.timeline.map(({ type, at, message }) => ({
        type,
        at,
        message,
      })),
    },
    monitoringObservations: observations.map((result) => ({
      resultId: String(result._id),
      checkedAt: result.checkedAt,
      responseTimeMs: result.responseTime,
      statusCode: result.statusCode ?? null,
      success: result.success,
      sanitizedError: result.errorMessage ?? null,
    })),
  };
  return [
    "Analyze this API reliability incident using only the supplied monitoring evidence.",
    "Do not claim a confirmed root cause. Treat causes as hypotheses, state uncertainty, and never invent metrics, events, or evidence.",
    "Return only a JSON object with: summary (string), possibleCauses (array of strings), immediateActions (array of strings), confidence (object with level low|medium|high and explanation string), and evidence (array of strings).",
    "Every evidence statement must be directly supported by the supplied observations or timeline. If evidence is insufficient, say so.",
    JSON.stringify(context),
  ].join("\n\n");
}

function extractText(response) {
  const text = response?.choices?.[0]?.message?.content;
  if (typeof text === "string" && text.trim()) {
    return text;
  }
  throw new InvestigationError(502, "The AI provider returned no investigation text.");
}

function parseInvestigation(text) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw new InvestigationError(502, "The AI provider returned invalid investigation JSON.");
  }
  const listIsValid = (items) =>
    Array.isArray(items) &&
    items.length <= 12 &&
    items.every(
      (item) => typeof item === "string" && item.trim().length > 0 && item.length <= 1000,
    );
  if (
    !value ||
    typeof value !== "object" ||
    typeof value.summary !== "string" ||
    !value.summary.trim() ||
    value.summary.length > 4000 ||
    !listIsValid(value.possibleCauses) ||
    !listIsValid(value.immediateActions) ||
    !listIsValid(value.evidence) ||
    !value.confidence ||
    !["low", "medium", "high"].includes(value.confidence.level) ||
    typeof value.confidence.explanation !== "string" ||
    !value.confidence.explanation.trim() ||
    value.confidence.explanation.length > 1000
  ) {
    throw new InvestigationError(502, "The AI provider returned an invalid investigation format.");
  }
  return {
    summary: value.summary.trim(),
    possibleCauses: value.possibleCauses.map((item) => item.trim()),
    immediateActions: value.immediateActions.map((item) => item.trim()),
    confidence: {
      level: value.confidence.level,
      explanation: value.confidence.explanation.trim(),
    },
    evidence: value.evidence.map((item) => item.trim()),
  };
}

function providerError(error) {
  const status = error?.statusCode ?? error?.status;
  if (status === 404) {
    return new InvestigationError(
      503,
      "The configured Groq model is unavailable to this account. Check AI_MODEL and model access.",
    );
  }
  if (status === 401 || status === 403) {
    return new InvestigationError(
      503,
      "Groq rejected this account's credentials or access.",
    );
  }
  if (status === 429) {
    return new InvestigationError(503, "Groq is rate limited. Try again shortly.");
  }
  if (Number.isInteger(status) && status >= 500) {
    return new InvestigationError(503, "Groq is temporarily unavailable. Try again shortly.");
  }
  if (
    error?.name === "AbortError" ||
    error?.name === "TimeoutError" ||
    /timeout/i.test(error?.name ?? "") ||
    /timeout/i.test(error?.message ?? "")
  ) {
    return new InvestigationError(504, "Groq timed out. Try again shortly.");
  }
  return new InvestigationError(503, "Groq is temporarily unavailable. Try again shortly.");
}

export function createAiInvestigationService({
  incidents = incidentService,
  clientFactory,
  env = process.env,
  now = () => new Date(),
} = {}) {
  const createClient = clientFactory ?? (() => getClient(env));

  async function getInvestigation(userId, id) {
    return incidents.getCachedInvestigation(userId, id);
  }

  async function generate(userId, id, { regenerate = false } = {}) {
    const incident = await incidents.getForInvestigation(userId, id);
    if (!regenerate && incident.investigation) return incident.investigation;
    const lockKey = `${userId}:${id}`;
    if (generationLocks.has(lockKey)) {
      throw new InvestigationError(409, "An investigation is already being generated.");
    }
    generationLocks.add(lockKey);
    let claimedIncident;
    try {
      claimedIncident = await incidents.claimInvestigation(
        incident,
        new Date(now().getTime() - STALE_GENERATION_MS),
      );
      if (!claimedIncident) {
        throw new InvestigationError(409, "An investigation is already being generated.");
      }

      const observations = await incidents.getInvestigationContext(userId, incident);
      let response;
      try {
        response = await createClient().chat.completions.create(
          {
            model: env.AI_MODEL,
            messages: [{ role: "user", content: buildPrompt(incident, observations) }],
            stream: false,
            response_format: { type: "json_object" },
          },
        );
      } catch (error) {
        throw providerError(error);
      }
      if (
        !response ||
        typeof response !== "object" ||
        typeof response[Symbol.asyncIterator] === "function" ||
        !Array.isArray(response.choices)
      ) {
        throw new InvestigationError(502, "The AI provider did not complete the investigation.");
      }
      const analysis = parseInvestigation(extractText(response));
      const investigation = {
        provider: "groq",
        model: env.AI_MODEL,
        generatedAt: now(),
        ...analysis,
        evidenceReferences: observations.map((result) => ({
          resultId: result._id,
          checkedAt: result.checkedAt,
        })),
      };
      return await incidents.saveInvestigation(claimedIncident, investigation);
    } catch (error) {
      if (error instanceof InvestigationError) throw error;
      throw providerError(error);
    } finally {
      if (claimedIncident) await incidents.releaseInvestigation(claimedIncident);
      generationLocks.delete(lockKey);
    }
  }

  return { getInvestigation, generate };
}

export const aiInvestigationService = createAiInvestigationService();
