import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

function getEncryptionKey() {
  const configuredKey = process.env.MONITOR_HEADERS_ENCRYPTION_KEY;
  if (!configuredKey || configuredKey.length < 32) {
    throw new Error(
      "MONITOR_HEADERS_ENCRYPTION_KEY must contain at least 32 characters",
    );
  }
  return createHash("sha256").update(configuredKey).digest();
}

function encryptValue(value) {
  if (value === undefined) return undefined;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", getEncryptionKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(value), "utf8"),
    cipher.final(),
  ]);
  return [
    iv.toString("base64"),
    cipher.getAuthTag().toString("base64"),
    encrypted.toString("base64"),
  ].join(".");
}

function decryptValue(value) {
  if (!value) return {};
  const [encodedIv, encodedTag, encodedData] = value.split(".");
  if (!encodedIv || !encodedTag || !encodedData) {
    throw new Error("Stored monitor headers are invalid");
  }
  const decipher = createDecipheriv(
    "aes-256-gcm",
    getEncryptionKey(),
    Buffer.from(encodedIv, "base64"),
  );
  decipher.setAuthTag(Buffer.from(encodedTag, "base64"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(encodedData, "base64")),
    decipher.final(),
  ]).toString("utf8");
  return JSON.parse(decrypted);
}

export function encryptMonitorHeaders(headers) {
  return headers && Object.keys(headers).length ? encryptValue(headers) : undefined;
}

export function decryptMonitorHeaders(value) {
  return value ? decryptValue(value) : {};
}

export function encryptMonitorRequestBody(body) {
  return encryptValue(body);
}

export function decryptMonitorRequestBody(value) {
  return value ? decryptValue(value) : undefined;
}
