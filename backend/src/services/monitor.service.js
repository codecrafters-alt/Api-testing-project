import mongoose from "mongoose";
import Monitor from "../model/monitor.model.js";
import MonitoringResult from "../model/monitoring-result.model.js";
import User from "../model/user.model.js";
import {
  decryptMonitorRequestBody,
  encryptMonitorHeaders,
  encryptMonitorRequestBody,
} from "./monitor-headers.crypto.js";
import { httpChecker } from "./monitor-http-checker.service.js";
import { parseMonitorUrl } from "./ssrf-protection.service.js";
import { incidentService } from "./incident.service.js";
import { alertService } from "./alert.service.js";
import {
  DEFAULT_USER_PREFERENCES,
  normalizeUserPreferences,
} from "./user-preferences.js";

const EDITABLE_FIELDS = new Set([
  "name",
  "url",
  "method",
  "environment",
  "intervalSeconds",
  "timeoutMs",
  "expectedStatusCodes",
  "headers",
  "requestBody",
  "active",
]);
const METHODS = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"]);
const MAX_HEADERS = 30;
const MAX_HEADERS_BYTES = 16 * 1024;
const MAX_REQUEST_BYTES = 16 * 1024;
const RESULT_LIMIT_DEFAULT = 25;
const RESULT_LIMIT_MAX = 100;
const FORBIDDEN_HEADERS = new Set([
  "connection",
  "content-length",
  "host",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

export class MonitorError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function validateName(value) {
  if (typeof value !== "string") {
    throw new MonitorError(400, "Monitor name must be a string");
  }
  const name = value.normalize("NFKC").trim();
  if (!name || name.length > 120 || /[\u0000-\u001f\u007f]/.test(name)) {
    throw new MonitorError(400, "Monitor name must be between 1 and 120 characters");
  }
  return name;
}

function validateHeaders(value) {
  if (value === undefined) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new MonitorError(400, "Headers must be a JSON object of string values");
  }
  const entries = Object.entries(value);
  if (entries.length > MAX_HEADERS) {
    throw new MonitorError(400, `No more than ${MAX_HEADERS} request headers are allowed`);
  }
  let bytes = 0;
  for (const [name, headerValue] of entries) {
    if (
      !/^[!#$%&'*+.^_`|~0-9a-z-]+$/i.test(name) ||
      FORBIDDEN_HEADERS.has(name.toLowerCase()) ||
      typeof headerValue !== "string" ||
      /[\r\n]/.test(headerValue)
    ) {
      throw new MonitorError(400, "A request header is invalid");
    }
    bytes += Buffer.byteLength(name) + Buffer.byteLength(headerValue);
  }
  if (bytes > MAX_HEADERS_BYTES) {
    throw new MonitorError(400, "Request headers exceed the 16 KB limit");
  }
  return Object.fromEntries(entries);
}

function validateRequestBody(value) {
  if (value === undefined) return undefined;
  if (value === null) return undefined;
  let body = value;
  if (typeof value === "string") {
    try {
      body = JSON.parse(value);
    } catch {
      throw new MonitorError(400, "Request body must be valid JSON");
    }
  }
  let serialized;
  try {
    serialized = JSON.stringify(body);
  } catch {
    throw new MonitorError(400, "Request body must be valid JSON");
  }
  if (serialized === undefined || Buffer.byteLength(serialized) > MAX_REQUEST_BYTES) {
    throw new MonitorError(400, "Request body must not exceed 16 KB");
  }
  return body;
}

function validateInput(input, { partial = false } = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new MonitorError(400, "Monitor configuration must be a JSON object");
  }
  const keys = Object.keys(input);
  if (!keys.length) throw new MonitorError(400, "At least one monitor field is required");
  for (const key of keys) {
    if (!EDITABLE_FIELDS.has(key)) {
      throw new MonitorError(400, `Monitor field is not editable: ${key}`);
    }
  }

  const changes = {};
  if ("name" in input) changes.name = validateName(input.name);
  else if (!partial) throw new MonitorError(400, "Monitor name is required");

  if ("url" in input) {
    try {
      changes.url = parseMonitorUrl(input.url).toString();
    } catch (error) {
      throw new MonitorError(400, error.message);
    }
  } else if (!partial) {
    throw new MonitorError(400, "A monitor URL is required");
  }

  if ("method" in input) {
    if (typeof input.method !== "string" || !METHODS.has(input.method.toUpperCase())) {
      throw new MonitorError(400, "HTTP method is not supported");
    }
    changes.method = input.method.toUpperCase();
  } else if (!partial) {
    changes.method = "GET";
  }

  if ("environment" in input) {
    if (!["Production", "Staging", "Development"].includes(input.environment)) {
      throw new MonitorError(400, "Monitor environment is not supported");
    }
    changes.environment = input.environment;
  } else if (!partial) {
    changes.environment = DEFAULT_USER_PREFERENCES.monitoring.environment;
  }

  for (const [field, { fallback, min, max, message }] of [
    [
      "intervalSeconds",
      { fallback: 60, min: 10, max: 86400, message: "Interval must be 10 to 86400 seconds" },
    ],
    [
      "timeoutMs",
      { fallback: 5000, min: 100, max: 120000, message: "Timeout must be 100 to 120000 milliseconds" },
    ],
  ]) {
    if (field in input) {
      const value = input[field];
      if (!Number.isInteger(value) || value < min || value > max) {
        throw new MonitorError(400, message);
      }
      changes[field] = value;
    } else if (!partial) {
      changes[field] = fallback;
    }
  }

  if ("expectedStatusCodes" in input) {
    const codes = input.expectedStatusCodes;
    if (
      !Array.isArray(codes) ||
      !codes.length ||
      codes.length > 20 ||
      codes.some((code) => !Number.isInteger(code) || code < 100 || code > 599)
    ) {
      throw new MonitorError(400, "Expected status codes must be an array of HTTP status codes");
    }
    changes.expectedStatusCodes = [...new Set(codes)];
  } else if (!partial) {
    changes.expectedStatusCodes = [200];
  }

  if ("headers" in input) changes.headers = validateHeaders(input.headers);
  if ("requestBody" in input) changes.requestBody = validateRequestBody(input.requestBody);
  if ("active" in input) {
    if (typeof input.active !== "boolean") {
      throw new MonitorError(400, "Monitor active state must be a boolean");
    }
    changes.active = input.active;
  } else if (!partial) {
    changes.active = true;
  }

  if (
    changes.requestBody !== undefined &&
    ["GET", "HEAD"].includes(changes.method || input.method)
  ) {
    throw new MonitorError(400, "GET and HEAD monitors cannot have a request body");
  }
  return changes;
}

function idOf(value) {
  return value?._id?.toString?.() ?? value?.id?.toString?.();
}

function toSafeMonitor(monitor) {
  return {
    id: idOf(monitor),
    name: monitor.name,
    url: monitor.url,
    method: monitor.method,
    environment: monitor.environment || DEFAULT_USER_PREFERENCES.monitoring.environment,
    intervalSeconds: monitor.intervalSeconds,
    timeoutMs: monitor.timeoutMs,
    expectedStatusCodes: monitor.expectedStatusCodes,
    hasHeaders: Boolean(monitor.headersConfigured),
    requestBodyConfigured: Boolean(monitor.requestBodyConfigured),
    active: monitor.active,
    createdAt: monitor.createdAt,
    updatedAt: monitor.updatedAt,
  };
}

function parsePage(value, fallback, max = Number.MAX_SAFE_INTEGER) {
  if (value === undefined) return fallback;
  if (!/^\d+$/.test(String(value))) return NaN;
  const number = Number(value);
  return number > 0 && number <= max ? number : NaN;
}

async function findOwnedMonitor(MonitorModel, monitorId, userId, selectSecrets = false) {
  if (
    typeof monitorId !== "string" ||
    !mongoose.isObjectIdOrHexString(monitorId)
  ) {
    throw new MonitorError(404, "Monitor not found");
  }
  let query = MonitorModel.findOne({ _id: monitorId, userId });
  if (selectSecrets && query.select) {
    query = query.select("+headersEncrypted +requestBodyEncrypted");
  }
  const monitor = await query;
  if (!monitor) throw new MonitorError(404, "Monitor not found");
  return monitor;
}

export function createMonitorService({
  MonitorModel = Monitor,
  ResultModel = MonitoringResult,
  UserModel = User,
  check = httpChecker,
  incidentDetector = incidentService,
  alertEvaluator = alertService,
  now = () => new Date(),
} = {}) {
  async function persistResult(monitor, result, checkedAt) {
    const record = await ResultModel.create({
      monitorId: monitor._id,
      userId: monitor.userId,
      checkedAt,
      ...result,
    });
    await incidentDetector.evaluateResult(monitor, record);
    await alertEvaluator.evaluateResult(monitor, record);
    return record;
  }

  return {
    async create(userId, input) {
      const changes = validateInput(input);
      if (
        !Object.hasOwn(input, "intervalSeconds") ||
        !Object.hasOwn(input, "timeoutMs") ||
        !Object.hasOwn(input, "environment")
      ) {
        const user = await UserModel.findById(userId);
        const preferences = normalizeUserPreferences(user?.preferences);
        if (!Object.hasOwn(input, "intervalSeconds")) {
          changes.intervalSeconds = preferences.monitoring.interval;
        }
        if (!Object.hasOwn(input, "timeoutMs")) {
          changes.timeoutMs = preferences.monitoring.timeout;
        }
        if (!Object.hasOwn(input, "environment")) {
          changes.environment = preferences.monitoring.environment;
        }
      }
      const headersEncrypted = encryptMonitorHeaders(changes.headers);
      const requestBodyEncrypted = encryptMonitorRequestBody(changes.requestBody);
      delete changes.headers;
      delete changes.requestBody;
      const monitor = await MonitorModel.create({
        ...changes,
        headersEncrypted,
        headersConfigured: Boolean(headersEncrypted),
        requestBodyEncrypted,
        requestBodyConfigured: Boolean(requestBodyEncrypted),
        userId,
      });
      return monitor;
    },

    async list(userId) {
      return MonitorModel.find({ userId }).sort({ createdAt: -1 });
    },

    async get(userId, monitorId) {
      return findOwnedMonitor(MonitorModel, monitorId, userId, true);
    },

    async update(userId, monitorId, input) {
      const changes = validateInput(input, { partial: true });
      const monitor = await findOwnedMonitor(MonitorModel, monitorId, userId, true);
      const method = changes.method ?? monitor.method;
      const requestBody =
        "requestBody" in changes
          ? changes.requestBody
          : decryptMonitorRequestBody(monitor.requestBodyEncrypted);
      if (requestBody !== undefined && ["GET", "HEAD"].includes(method)) {
        throw new MonitorError(400, "GET and HEAD monitors cannot have a request body");
      }
      if ("headers" in changes) {
        monitor.headersEncrypted = encryptMonitorHeaders(changes.headers);
        monitor.headersConfigured = Boolean(monitor.headersEncrypted);
        delete changes.headers;
      }
      if ("requestBody" in changes) {
        monitor.requestBodyEncrypted = encryptMonitorRequestBody(changes.requestBody);
        monitor.requestBodyConfigured = Boolean(monitor.requestBodyEncrypted);
        delete changes.requestBody;
      }
      Object.assign(monitor, changes);
      await monitor.save();
      return monitor;
    },

    async remove(userId, monitorId) {
      await findOwnedMonitor(MonitorModel, monitorId, userId);
      await ResultModel.deleteMany({ monitorId, userId });
      await MonitorModel.deleteOne({ _id: monitorId, userId });
      return { id: monitorId };
    },

    async setActive(userId, monitorId, active) {
      if (typeof active !== "boolean") {
        throw new MonitorError(400, "Monitor active state must be a boolean");
      }
      const monitor = await findOwnedMonitor(MonitorModel, monitorId, userId);
      monitor.active = active;
      await monitor.save();
      return monitor;
    },

    async getResults(userId, monitorId, query = {}) {
      await findOwnedMonitor(MonitorModel, monitorId, userId);
      const page = parsePage(query.page, 1, 100000);
      const limit = parsePage(query.limit, RESULT_LIMIT_DEFAULT, RESULT_LIMIT_MAX);
      if (!Number.isInteger(page) || !Number.isInteger(limit)) {
        throw new MonitorError(400, "Invalid results pagination");
      }
      const filter = { monitorId, userId };
      if (query.success !== undefined) {
        if (!["true", "false"].includes(query.success)) {
          throw new MonitorError(400, "Success filter must be true or false");
        }
        filter.success = query.success === "true";
      }
      if (query.from !== undefined || query.to !== undefined) {
        const checkedAt = {};
        if (query.from !== undefined) {
          const from = new Date(query.from);
          if (Number.isNaN(from.getTime())) throw new MonitorError(400, "Invalid results date range");
          checkedAt.$gte = from;
        }
        if (query.to !== undefined) {
          const to = new Date(query.to);
          if (Number.isNaN(to.getTime())) throw new MonitorError(400, "Invalid results date range");
          checkedAt.$lte = to;
        }
        if (checkedAt.$gte && checkedAt.$lte && checkedAt.$gte > checkedAt.$lte) {
          throw new MonitorError(400, "Invalid results date range");
        }
        filter.checkedAt = checkedAt;
      }

      const [results, total] = await Promise.all([
        ResultModel.find(filter)
          .sort({ checkedAt: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .lean(),
        ResultModel.countDocuments(filter),
      ]);
      return {
        results,
        pagination: {
          page,
          limit,
          total,
          pages: Math.ceil(total / limit),
        },
      };
    },

    async runCheck(monitorId, { signal } = {}) {
      const monitor = await MonitorModel.findOne({ _id: monitorId, active: true })
        .select("+headersEncrypted +requestBodyEncrypted");
      if (!monitor) return null;
      const checkedAt = now();
      let result;
      try {
        result = await check(monitor, { signal });
      } catch {
        if (signal?.aborted) return null;
        result = {
          responseTime: 0,
          success: false,
          errorMessage: "Monitor check failed",
        };
      }
      if (!result || signal?.aborted) return null;

      return persistResult(monitor, result, checkedAt);
    },

    async simulateCheck(userId, monitorId, scenario) {
      if (process.env.NODE_ENV === "production") {
        throw new MonitorError(404, "Monitor not found");
      }
      if (
        typeof monitorId !== "string" ||
        !mongoose.isObjectIdOrHexString(monitorId)
      ) {
        throw new MonitorError(400, "A valid monitor ID is required");
      }
      const monitor = await MonitorModel.findOne({ _id: monitorId, userId });
      if (!monitor) throw new MonitorError(404, "Monitor not found");
      if (!monitor.active) {
        throw new MonitorError(409, "Enable monitoring before simulating an event");
      }
      const scenarios = {
        degrade: {
          responseTime: 2500,
          statusCode: 200,
          success: true,
        },
        outage: {
          responseTime: 0,
          statusCode: 503,
          success: false,
          errorMessage: "Simulated monitoring failure",
        },
        recover: {
          responseTime: 80,
          statusCode: 200,
          success: true,
        },
      };
      if (!Object.hasOwn(scenarios, scenario)) {
        throw new MonitorError(400, "Unsupported simulation scenario");
      }
      return persistResult(monitor, scenarios[scenario], now());
    },

    async findActive() {
      return MonitorModel.find({ active: true });
    },

    async findActiveById(monitorId) {
      return MonitorModel.findOne({ _id: monitorId, active: true });
    },

    toSafeMonitor,
  };
}

export const monitorService = createMonitorService();
