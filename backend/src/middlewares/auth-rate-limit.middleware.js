import { createHmac } from "node:crypto";
import { getJwtSecret } from "../config/auth.js";
import AuthRateLimit from "../model/auth-rate-limit.model.js";

export const DEFAULT_AUTH_RATE_LIMITS = Object.freeze({
  register: { accountMax: 0, ipMax: 10, windowMs: 15 * 60 * 1000 },
  login: { accountMax: 10, ipMax: 30, windowMs: 15 * 60 * 1000 },
  verify: { accountMax: 5, ipMax: 30, windowMs: 15 * 60 * 1000 },
  resend: { accountMax: 5, ipMax: 20, windowMs: 60 * 60 * 1000 },
  passwordResetRequest: { accountMax: 3, ipMax: 12, windowMs: 60 * 60 * 1000 },
  passwordResetVerify: { accountMax: 5, ipMax: 30, windowMs: 15 * 60 * 1000 },
  passwordResetResend: { accountMax: 5, ipMax: 20, windowMs: 60 * 60 * 1000 },
  passwordResetComplete: { accountMax: 5, ipMax: 20, windowMs: 15 * 60 * 1000 },
});

export function createAuthRateLimitMiddleware({
  RateLimitModel = AuthRateLimit,
  scope,
  accountMax,
  ipMax,
  windowMs,
  now = () => Date.now(),
} = {}) {
  return async function limitAuthenticationRequests(req, res, next) {
    const email = typeof req.body?.email === "string"
      ? req.body.email.trim().toLowerCase()
      : "";
    const ip = req.ip || req.socket?.remoteAddress || "unknown";
    const secret = getJwtSecret();
    const dimensions = [];

    if (email && accountMax > 0) {
      dimensions.push({ type: "account", value: email, max: accountMax });
    }
    if (ipMax > 0) {
      dimensions.push({ type: "ip", value: ip, max: ipMax });
    }

    const currentTime = now();
    const counts = await Promise.all(
      dimensions.map(({ type, value }) => {
        const key = createHmac("sha256", secret)
          .update(`${scope}:${type}:${value}`)
          .digest("hex");
        return RateLimitModel.consume(key, { now: currentTime, windowMs });
      }),
    );

    if (counts.some((count, index) => count > dimensions[index].max)) {
      return res.status(429).json({ message: "Too many authentication attempts; try again later" });
    }
    return next();
  };
}
