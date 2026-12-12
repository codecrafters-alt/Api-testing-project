import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import { performance } from "node:perf_hooks";
import {
  parseMonitorUrl,
  resolvePublicTarget,
  UnsafeTargetError,
} from "./ssrf-protection.service.js";
import {
  decryptMonitorHeaders,
  decryptMonitorRequestBody,
} from "./monitor-headers.crypto.js";

const MAX_RESPONSE_BYTES = 256 * 1024;
const MAX_REQUEST_BYTES = 16 * 1024;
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

export function createPinnedLookup(target) {
  return (_hostname, lookupOptions, callback) => {
    if (lookupOptions?.all) {
      callback(null, [{ address: target.address, family: target.family }]);
    } else {
      callback(null, target.address, target.family);
    }
  };
}

function prepareHeaders(headers, requestBody) {
  const result = {};
  for (const [name, value] of Object.entries(headers)) {
    const lowerName = name.toLowerCase();
    if (
      !/^[!#$%&'*+.^_`|~0-9a-z-]+$/i.test(name) ||
      FORBIDDEN_HEADERS.has(lowerName) ||
      typeof value !== "string" ||
      /[\r\n]/.test(value)
    ) {
      throw new Error("Monitor contains an invalid request header");
    }
    result[name] = value;
  }
  if (requestBody !== undefined && !Object.keys(result).some((name) => name.toLowerCase() === "content-type")) {
    result["content-type"] = "application/json";
  }
  return result;
}

function sendPinnedRequest(url, options) {
  const transport = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    let responseBytes = 0;
    let request;
    const timeout = setTimeout(() => {
      const error = new Error("Request timed out");
      error.code = "ETIMEDOUT";
      request?.destroy(error);
    }, options.timeoutMs);
    request = transport.request(
      url,
      {
        method: options.method,
        headers: options.headers,
        agent: false,
        lookup: createPinnedLookup(options.target),
        ...(!isIP(url.hostname.replace(/^\[|\]$/g, ""))
          ? { servername: url.hostname }
          : {}),
      },
      (response) => {
        response.on("data", (chunk) => {
          responseBytes += chunk.length;
          if (responseBytes > MAX_RESPONSE_BYTES) {
            const error = new Error("Response exceeded the configured size limit");
            error.code = "RESPONSE_TOO_LARGE";
            request.destroy(error);
          }
        });
        response.on("end", () => {
          resolve({ statusCode: response.statusCode });
        });
        response.on("error", reject);
      },
    );

    const abort = () => request.destroy(Object.assign(new Error("Aborted"), { code: "ABORT_ERR" }));
    options.signal?.addEventListener("abort", abort, { once: true });
    request.on("close", () => {
      clearTimeout(timeout);
      options.signal?.removeEventListener("abort", abort);
    });
    request.on("error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });

    if (options.body !== undefined) request.write(options.body);
    request.end();
  });
}

function toErrorMessage(error) {
  if (error?.code === "ETIMEDOUT") return "Request timed out";
  if (error?.code === "RESPONSE_TOO_LARGE") return "Response exceeded the 256 KB limit";
  if (error instanceof UnsafeTargetError) return error.message;
  if (error?.code === "ABORT_ERR") return "Check cancelled";
  return "Network request failed";
}

export function createHttpChecker({
  resolveHost,
  request = sendPinnedRequest,
  clock = () => performance.now(),
} = {}) {
  return async function checkMonitor(monitor, { signal } = {}) {
    const startedAt = clock();
    let statusCode;
    let errorMessage;
    try {
      const url = parseMonitorUrl(monitor.url);
      const target = await resolvePublicTarget(url, resolveHost, {
        timeoutMs: Math.min(monitor.timeoutMs, 5000),
      });
      if (signal?.aborted) return null;

      const requestBody = decryptMonitorRequestBody(monitor.requestBodyEncrypted);
      const headers = prepareHeaders(
        decryptMonitorHeaders(monitor.headersEncrypted),
        requestBody,
      );
      const body = requestBody === undefined
        ? undefined
        : Buffer.from(JSON.stringify(requestBody));
      if (body && body.length > MAX_REQUEST_BYTES) {
        throw new Error("Request body exceeds the 16 KB limit");
      }

      const response = await request(url, {
        target,
        method: monitor.method,
        headers,
        body,
        timeoutMs: monitor.timeoutMs,
        signal,
        maxResponseBytes: MAX_RESPONSE_BYTES,
      });
      statusCode = response.statusCode;
      if (!Number.isInteger(statusCode) || statusCode < 100 || statusCode > 599) {
        errorMessage = "The endpoint returned an invalid HTTP status";
      } else if (!monitor.expectedStatusCodes.includes(statusCode)) {
        errorMessage = `Unexpected HTTP status code: ${statusCode}`;
      }
    } catch (error) {
      if (signal?.aborted || error?.code === "ABORT_ERR") return null;
      errorMessage = toErrorMessage(error);
    }

    return {
      responseTime: Math.max(0, Math.round((clock() - startedAt) * 100) / 100),
      statusCode,
      success: !errorMessage,
      errorMessage,
    };
  };
}

export const httpChecker = createHttpChecker();
