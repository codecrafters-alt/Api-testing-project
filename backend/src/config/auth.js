export function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("JWT_SECRET must be configured with at least 32 characters");
  }
  return secret;
}

export function getJwtExpiresIn() {
  return process.env.JWT_EXPIRES_IN || "1h";
}

export function getAuthCookieName() {
  return process.env.JWT_COOKIE_NAME || "reliability_sentinel_auth";
}

export function getAuthCookieOptions(includeMaxAge = true) {
  const sameSite = (process.env.JWT_COOKIE_SAME_SITE || "lax").toLowerCase();
  if (!["strict", "lax", "none"].includes(sameSite)) {
    throw new Error("JWT_COOKIE_SAME_SITE must be strict, lax, or none");
  }

  const secure =
    process.env.NODE_ENV === "production" ||
    process.env.JWT_COOKIE_SECURE === "true" ||
    sameSite === "none";
  const options = {
    httpOnly: true,
    secure,
    sameSite,
    path: "/",
  };

  if (includeMaxAge) {
    const maxAge = Number(process.env.JWT_COOKIE_MAX_AGE_MS || 3_600_000);
    if (!Number.isSafeInteger(maxAge) || maxAge <= 0) {
      throw new Error("JWT_COOKIE_MAX_AGE_MS must be a positive integer");
    }
    options.maxAge = maxAge;
  }

  return options;
}

export function getOtpResendCooldownMs() {
  const seconds = Number(process.env.OTP_RESEND_COOLDOWN_SECONDS || 60);
  if (!Number.isSafeInteger(seconds) || seconds < 1) {
    throw new Error("OTP_RESEND_COOLDOWN_SECONDS must be a positive integer");
  }
  return seconds * 1000;
}
