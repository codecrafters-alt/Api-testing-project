import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";

const BLOCKED_HOST_SUFFIXES = [
  ".localhost",
  ".local",
  ".internal",
  ".home.arpa",
];

export class UnsafeTargetError extends Error {
  constructor(message = "Monitor URL is not allowed") {
    super(message);
    this.name = "UnsafeTargetError";
  }
}

function normalizeHostname(hostname) {
  return hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
}

function assertPublicAddress(address) {
  let parsed;
  try {
    parsed = ipaddr.process(address);
  } catch {
    throw new UnsafeTargetError("Monitor URL resolved to an invalid address");
  }
  if (parsed.range() !== "unicast") {
    throw new UnsafeTargetError("Monitor URL must resolve only to public IP addresses");
  }
  return parsed.toString();
}

export function parseMonitorUrl(value) {
  if (typeof value !== "string" || value.length > 2048) {
    throw new UnsafeTargetError("A valid HTTP or HTTPS URL is required");
  }
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new UnsafeTargetError("A valid HTTP or HTTPS URL is required");
  }

  if (
    !["http:", "https:"].includes(url.protocol) ||
    !url.hostname ||
    url.username ||
    url.password
  ) {
    throw new UnsafeTargetError("Only credential-free HTTP and HTTPS URLs are allowed");
  }

  const hostname = normalizeHostname(url.hostname);
  if (
    hostname === "localhost" ||
    BLOCKED_HOST_SUFFIXES.some((suffix) => hostname.endsWith(suffix))
  ) {
    throw new UnsafeTargetError("Monitor URL cannot target local or internal hosts");
  }

  if (isIP(hostname)) assertPublicAddress(hostname);
  return url;
}

export async function resolvePublicTarget(
  url,
  resolveHost = lookup,
  { timeoutMs = 5000 } = {},
) {
  const hostname = normalizeHostname(url.hostname);
  if (isIP(hostname)) {
    const address = assertPublicAddress(hostname);
    return { address, family: isIP(address) };
  }

  let records;
  let timeout;
  try {
    records = await Promise.race([
      resolveHost(hostname, { all: true, verbatim: true }),
      new Promise((_, reject) => {
        timeout = setTimeout(
          () => reject(new UnsafeTargetError("Monitor hostname resolution timed out")),
          timeoutMs,
        );
      }),
    ]);
  } catch (error) {
    if (error instanceof UnsafeTargetError) throw error;
    throw new UnsafeTargetError("Monitor hostname could not be resolved");
  } finally {
    clearTimeout(timeout);
  }
  if (!Array.isArray(records) || records.length === 0) {
    throw new UnsafeTargetError("Monitor hostname has no address records");
  }

  const publicAddresses = records.map((record) => {
    const address = assertPublicAddress(record.address);
    return { address, family: isIP(address) };
  });
  return publicAddresses[0];
}
