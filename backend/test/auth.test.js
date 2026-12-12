import assert from "node:assert/strict";
import { createServer } from "node:http";
import { afterEach, beforeEach, describe, it } from "node:test";
import bcrypt from "bcryptjs";
import cookieParser from "cookie-parser";
import express from "express";
import jwt from "jsonwebtoken";
import { createAuthRouter } from "../src/routes/auth.routes.js";
import { getAuthCookieName, getJwtSecret } from "../src/config/auth.js";
import { errorHandler } from "../src/middlewares/error.middleware.js";
import { AuthError, createAuthService } from "../src/services/auth.service.js";

process.env.JWT_SECRET = "test-only-secret-with-at-least-32-characters";
process.env.BCRYPT_SALT_ROUNDS = "10";
process.env.JWT_COOKIE_NAME = "test_auth";
process.env.JWT_COOKIE_MAX_AGE_MS = "3600000";
process.env.JWT_COOKIE_SAME_SITE = "lax";
process.env.NODE_ENV = "test";

class FakeUser {
  static records = new Map();
  static nextId = 1;

  constructor(values) {
    Object.assign(this, values);
    this.authTokenVersion ??= 0;
    this.otpAttempts ??= 0;
    this.passwordResetOtpAttempts ??= 0;
    this.passwordResetResendCount ??= 0;
    this._id = String(FakeUser.nextId++);
    this.createdAt = new Date();
    this.updatedAt = this.createdAt;
  }

  async save() {
    this.updatedAt = new Date();
    FakeUser.records.set(this.email, this);
    return this;
  }

  static findOne({ email }) {
    const user = FakeUser.records.get(email) ?? null;
    return {
      select() {
        return this;
      },
      then(resolve, reject) {
        return Promise.resolve(user).then(resolve, reject);
      },
    };
  }

  static async create(values) {
    const user = new FakeUser(values);
    await user.save();
    return user;
  }

  static async findById(id) {
    return [...FakeUser.records.values()].find((user) => user._id === id) ?? null;
  }

  static async findOneAndUpdate(filter, update) {
    const user = [...FakeUser.records.values()].find((candidate) => candidate._id === filter._id);
    if (!user) return null;

    for (const [field, expected] of Object.entries(filter)) {
      if (field === "_id") continue;
      if (expected && typeof expected === "object" && !Array.isArray(expected)) {
        if ("$gt" in expected && !(user[field]?.getTime() > expected.$gt.getTime())) return null;
        if ("$lt" in expected && !(user[field] < expected.$lt)) return null;
      } else if (user[field] !== expected) {
        return null;
      }
    }

    for (const field of Object.keys(update.$unset || {})) {
      delete user[field];
    }
    Object.assign(user, update.$set || {});
    for (const [field, amount] of Object.entries(update.$inc || {})) {
      user[field] = (user[field] || 0) + amount;
    }
    await user.save();
    return user;
  }
}

class FakeRateLimit {
  static records = new Map();

  static async consume(key, { now, windowMs }) {
    const record = FakeRateLimit.records.get(key);
    if (!record || record.expiresAt <= now) {
      FakeRateLimit.records.set(key, { count: 1, expiresAt: now + windowMs });
      return 1;
    }
    record.count += 1;
    return record.count;
  }
}

function makeService({ sendOtp = async () => {}, clock = { value: Date.now() } } = {}) {
  const sentCodes = [];
  const service = createAuthService({
    User: FakeUser,
    now: () => clock.value,
    generateOtp: () => String(100000 + sentCodes.length),
    sendOtp: async (message) => {
      sentCodes.push(message);
      await sendOtp(message);
    },
  });
  return { service, sentCodes, clock };
}

async function startTestServer(service, rateLimits) {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use("/api/auth", createAuthRouter({
    service,
    UserModel: FakeUser,
    RateLimitModel: FakeRateLimit,
    rateLimits,
  }));
  app.use(errorHandler);
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}/api/auth`,
    close: () => new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    ),
  };
}

async function post(baseUrl, path, body, headers = {}) {
  return fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  FakeUser.records.clear();
  FakeUser.nextId = 1;
  FakeRateLimit.records.clear();
});

afterEach(() => {
  delete process.env.JWT_COOKIE_SECURE;
});

describe("authentication service", () => {
  it("normalizes registration, hashes credentials, and sends a hashed five-minute OTP", async () => {
    const { service, sentCodes, clock } = makeService();
    const result = await service.register({
      name: "  Ada Lovelace ",
      email: " ADA@EXAMPLE.COM ",
      password: "Correct-horse1",
    });
    const user = FakeUser.records.get("ada@example.com");

    assert.deepEqual(result, { email: "ada@example.com" });
    assert.equal(user.name, "Ada Lovelace");
    assert.equal(user.emailVerified, false);
    assert.notEqual(user.passwordHash, "Correct-horse1");
    assert.equal(await bcrypt.compare("Correct-horse1", user.passwordHash), true);
    assert.match(sentCodes[0].otp, /^\d{6}$/);
    assert.notEqual(user.otpHash, sentCodes[0].otp);
    assert.equal(user.otpExpiresAt.getTime(), clock.value + 5 * 60 * 1000);
  });

  it("returns a generic result for duplicate email and rejects invalid passwords", async () => {
    const { service } = makeService();
    await service.register({ name: "Ada", email: "ada@example.com", password: "Correct-horse1" });
    assert.deepEqual(
      await service.register({ name: "Other", email: "ADA@example.com", password: "Correct-horse1" }),
      { email: "ada@example.com" },
    );
    await assert.rejects(
      service.register({ name: "Other", email: "other@example.com", password: "short" }),
      { status: 400 },
    );
    await assert.rejects(
      service.register({ name: "Other", email: "other@example.com", password: "lowercase1" }),
      { status: 400, message: "Password must include at least one uppercase letter and one number" },
    );
    await assert.rejects(
      service.register({ name: "Other", email: "other@example.com", password: "Uppercase" }),
      { status: 400, message: "Password must include at least one uppercase letter and one number" },
    );
    assert.equal(FakeUser.records.size, 1);
  });

  it("requires email verification, then requires a single-use login OTP before issuing a JWT", async () => {
    const { service, sentCodes } = makeService();
    await service.register({ name: "Ada", email: "ada@example.com", password: "Correct-horse1" });
    await assert.rejects(
      service.login({ email: "ada@example.com", password: "Correct-horse1" }),
      { status: 401, message: "Unable to sign in with those credentials" },
    );

    const verified = await service.verifyEmail({
      email: "ada@example.com",
      otp: sentCodes[0].otp,
    });
    assert.deepEqual(verified, { email: "ada@example.com", emailVerified: true });
    const user = FakeUser.records.get("ada@example.com");
    assert.equal(user.otpHash, undefined);
    await assert.rejects(
      service.verifyEmail({ email: "ada@example.com", otp: sentCodes[0].otp }),
      { status: 400 },
    );

    const challenge = await service.login({ email: "ada@example.com", password: "Correct-horse1" });
    assert.deepEqual(challenge, { requiresOtp: true, resendCooldownSeconds: 60 });
    assert.equal(sentCodes[1].purpose, "login");
    assert.equal(user.otpPurpose, "login");
    const { token } = await service.verifyLoginOtp({
      email: "ada@example.com",
      otp: sentCodes[1].otp,
    });
    assert.equal(jwt.verify(token, getJwtSecret()).sub, user._id);
    await assert.rejects(
      service.verifyLoginOtp({ email: "ada@example.com", otp: sentCodes[1].otp }),
      { status: 401, message: "Unable to verify sign-in; check the code or request a new one" },
    );
  });

  it("uses the same failure for incorrect and expired login codes", async () => {
    const clock = { value: Date.now() };
    const { service, sentCodes } = makeService({ clock });
    await service.register({ name: "Ada", email: "ada@example.com", password: "Correct-horse1" });
    await service.verifyEmail({ email: "ada@example.com", otp: sentCodes[0].otp });

    await service.login({ email: "ada@example.com", password: "Correct-horse1" });
    const incorrect = await service.verifyLoginOtp({
      email: "ada@example.com",
      otp: "000000",
    }).catch((error) => error);
    assert.equal(incorrect.status, 401);
    assert.equal(incorrect.message, "Unable to verify sign-in; check the code or request a new one");

    clock.value += 5 * 60 * 1000;
    const expired = await service.verifyLoginOtp({
      email: "ada@example.com",
      otp: sentCodes[1].otp,
    }).catch((error) => error);
    assert.equal(expired.status, 401);
    assert.equal(expired.message, incorrect.message);
    assert.equal(FakeUser.records.get("ada@example.com").otpHash, undefined);
  });

  it("rejects incorrect and expired OTPs and caps email verification attempts", async () => {
    const { service, sentCodes, clock } = makeService();
    await service.register({ name: "Ada", email: "ada@example.com", password: "Correct-horse1" });
    await assert.rejects(
      service.verifyEmail({ email: "ada@example.com", otp: "000000" }),
      { status: 400 },
    );
    for (let attempt = 1; attempt < 5; attempt += 1) {
      await assert.rejects(
        service.verifyEmail({ email: "ada@example.com", otp: "000000" }),
        { status: 400 },
      );
    }
    await assert.rejects(
      service.verifyEmail({ email: "ada@example.com", otp: sentCodes[0].otp }),
      { status: 429 },
    );

    const next = makeService({ clock: { value: clock.value + 1 } });
    await next.service.register({
      name: "Grace",
      email: "grace@example.com",
      password: "Correct-horse1",
    });
    next.clock.value += 5 * 60 * 1000;
    await assert.rejects(
      next.service.verifyEmail({
        email: "grace@example.com",
        otp: next.sentCodes[0].otp,
      }),
      { status: 400 },
    );
    assert.equal(FakeUser.records.get("grace@example.com").otpHash, undefined);
  });

  it("enforces resend cooldown and resend-window limits", async () => {
    const { service, sentCodes, clock } = makeService();
    await service.register({ name: "Ada", email: "ada@example.com", password: "Correct-horse1" });
    assert.match((await service.resendVerification({ email: "ada@example.com" })).message, /If the account/);
    assert.equal(sentCodes.length, 1);

    for (let resend = 0; resend < 5; resend += 1) {
      clock.value += 60_000;
      await service.resendVerification({ email: "ada@example.com" });
    }
    clock.value += 60_000;
    await service.resendVerification({ email: "ada@example.com" });
    assert.equal(sentCodes.length, 6);
  });

  it("reports SMTP failures without exposing or logging the OTP", async () => {
    const { service } = makeService({
      sendOtp: async () => {
        throw new Error("transport credentials must not be returned");
      },
    });
    await assert.rejects(
      service.register({ name: "Ada", email: "ada@example.com", password: "Correct-horse1" }),
      { status: 503, message: "Verification email could not be sent; please try again" },
    );
    assert.equal(FakeUser.records.get("ada@example.com").otpLastSentAt, undefined);
  });

  it("resets the password with a separate OTP, hashes it, invalidates JWTs, and requires OTP login again", async () => {
    const { service, sentCodes } = makeService();
    await service.register({ name: "Ada", email: "ada@example.com", password: "Correct-horse1" });
    await service.verifyEmail({ email: "ada@example.com", otp: sentCodes[0].otp });
    await service.login({ email: "ada@example.com", password: "Correct-horse1" });
    const existingSession = await service.verifyLoginOtp({
      email: "ada@example.com",
      otp: sentCodes[1].otp,
    });

    await service.login({ email: "ada@example.com", password: "Correct-horse1" });
    const request = await service.requestPasswordReset({ email: "ada@example.com" });
    assert.match(request.message, /If an account exists/);
    assert.equal(sentCodes[3].purpose, "password-reset");
    const user = FakeUser.records.get("ada@example.com");
    assert.notEqual(user.passwordResetOtpHash, sentCodes[3].otp);
    assert.equal(user.otpPurpose, "login");
    assert.ok(user.otpHash);
    await assert.rejects(
      service.verifyPasswordResetOtp({ email: "ada@example.com", otp: sentCodes[2].otp }),
      { status: 401 },
    );
    await assert.rejects(
      service.verifyLoginOtp({ email: "ada@example.com", otp: sentCodes[3].otp }),
      { status: 401 },
    );

    const grant = await service.verifyPasswordResetOtp({
      email: "ada@example.com",
      otp: sentCodes[3].otp,
    });
    assert.equal(typeof grant.resetToken, "string");
    assert.notEqual(user.passwordResetGrantHash, grant.resetToken);
    assert.equal(user.passwordResetOtpHash, undefined);

    const result = await service.resetPassword({
      email: "ada@example.com",
      resetToken: grant.resetToken,
      password: "NewPassword2",
      confirmPassword: "NewPassword2",
    });
    assert.equal("token" in result, false);
    assert.equal("user" in result, false);
    assert.equal(await bcrypt.compare("NewPassword2", user.passwordHash), true);
    assert.equal(await bcrypt.compare("Correct-horse1", user.passwordHash), false);
    assert.equal(user.authTokenVersion, 1);
    assert.equal(user.passwordResetGrantHash, undefined);
    assert.equal(jwt.verify(existingSession.token, getJwtSecret()).authTokenVersion, 0);

    await assert.rejects(
      service.resetPassword({
        email: "ada@example.com",
        resetToken: grant.resetToken,
        password: "AnotherPassword3",
        confirmPassword: "AnotherPassword3",
      }),
      { status: 401, message: "Password reset request is invalid or expired" },
    );
    await assert.rejects(
      service.login({ email: "ada@example.com", password: "Correct-horse1" }),
      { status: 401, message: "Unable to sign in with those credentials" },
    );
    const nextChallenge = await service.login({
      email: "ada@example.com",
      password: "NewPassword2",
    });
    assert.equal(nextChallenge.requiresOtp, true);
    assert.equal(sentCodes[4].purpose, "login");
    const nextSession = await service.verifyLoginOtp({
      email: "ada@example.com",
      otp: sentCodes[4].otp,
    });
    assert.equal(jwt.verify(nextSession.token, getJwtSecret()).authTokenVersion, 1);
  });

  it("rejects incorrect, expired, and reused password-reset OTPs generically", async () => {
    const clock = { value: Date.now() };
    const { service, sentCodes } = makeService({ clock });
    await service.register({ name: "Ada", email: "ada@example.com", password: "Correct-horse1" });
    await service.verifyEmail({ email: "ada@example.com", otp: sentCodes[0].otp });
    const request = await service.requestPasswordReset({ email: "ada@example.com" });
    assert.match(request.message, /If an account exists/);

    const incorrect = await service.verifyPasswordResetOtp({
      email: "ada@example.com",
      otp: "000000",
    }).catch((error) => error);
    assert.equal(incorrect.status, 401);
    assert.equal(incorrect.message, "Unable to verify the reset code; check it or request a new one");

    clock.value += 5 * 60 * 1000;
    const expired = await service.verifyPasswordResetOtp({
      email: "ada@example.com",
      otp: sentCodes[1].otp,
    }).catch((error) => error);
    assert.equal(expired.status, 401);
    assert.equal(expired.message, incorrect.message);

    await service.requestPasswordReset({ email: "ada@example.com" });
    const grant = await service.verifyPasswordResetOtp({
      email: "ada@example.com",
      otp: sentCodes[2].otp,
    });
    const reused = await service.verifyPasswordResetOtp({
      email: "ada@example.com",
      otp: sentCodes[2].otp,
    }).catch((error) => error);
    assert.equal(reused.status, 401);
    assert.equal(reused.message, incorrect.message);
    await service.resetPassword({
      email: "ada@example.com",
      resetToken: grant.resetToken,
      password: "NewPassword2",
      confirmPassword: "NewPassword2",
    });
  });

  it("expires the post-OTP reset grant and enforces password-reset resend cooldown and cap", async () => {
    const clock = { value: Date.now() };
    const { service, sentCodes } = makeService({ clock });
    await service.register({ name: "Ada", email: "ada@example.com", password: "Correct-horse1" });
    await service.verifyEmail({ email: "ada@example.com", otp: sentCodes[0].otp });
    await service.requestPasswordReset({ email: "ada@example.com" });

    await service.resendPasswordResetOtp({ email: "ada@example.com" });
    assert.equal(sentCodes.length, 2);
    for (let resend = 0; resend < 5; resend += 1) {
      clock.value += 60_000;
      await service.resendPasswordResetOtp({ email: "ada@example.com" });
    }
    assert.equal(sentCodes.length, 7);
    clock.value += 60_000;
    await service.resendPasswordResetOtp({ email: "ada@example.com" });
    assert.equal(sentCodes.length, 7);

    clock.value += 60 * 60 * 1000;
    await service.requestPasswordReset({ email: "ada@example.com" });
    const grant = await service.verifyPasswordResetOtp({
      email: "ada@example.com",
      otp: sentCodes[7].otp,
    });
    clock.value += 5 * 60 * 1000;
    await assert.rejects(
      service.resetPassword({
        email: "ada@example.com",
        resetToken: grant.resetToken,
        password: "NewPassword2",
        confirmPassword: "NewPassword2",
      }),
      { status: 401, message: "Password reset request is invalid or expired" },
    );
    assert.equal(await bcrypt.compare(
      "Correct-horse1",
      FakeUser.records.get("ada@example.com").passwordHash,
    ), true);
  });

  it("rejects mismatched reset passwords without consuming the verified reset grant", async () => {
    const { service, sentCodes } = makeService();
    await service.register({ name: "Ada", email: "ada@example.com", password: "Correct-horse1" });
    await service.verifyEmail({ email: "ada@example.com", otp: sentCodes[0].otp });
    await service.requestPasswordReset({ email: "ada@example.com" });
    const grant = await service.verifyPasswordResetOtp({
      email: "ada@example.com",
      otp: sentCodes[1].otp,
    });

    await assert.rejects(
      service.resetPassword({
        email: "ada@example.com",
        resetToken: grant.resetToken,
        password: "NewPassword2",
        confirmPassword: "DifferentPassword3",
      }),
      { status: 400, message: "Passwords do not match" },
    );
    assert.ok(FakeUser.records.get("ada@example.com").passwordResetGrantHash);
    await service.resetPassword({
      email: "ada@example.com",
      resetToken: grant.resetToken,
      password: "NewPassword2",
      confirmPassword: "NewPassword2",
    });
  });

  it("returns generic reset-request responses and logs no email or OTP on mail failure", async () => {
    const { service, sentCodes } = makeService({
      sendOtp: async () => {
        throw new Error("private transport detail");
      },
    });
    const user = await FakeUser.create({
      name: "Ada",
      email: "ada@example.com",
      passwordHash: await bcrypt.hash("Correct-horse1", 10),
      emailVerified: true,
    });
    const logMessages = [];
    const originalError = console.error;
    console.error = (message) => logMessages.push(message);
    let existing;
    let missing;
    try {
      existing = await service.requestPasswordReset({ email: user.email });
      missing = await service.requestPasswordReset({ email: "missing@example.com" });
    } finally {
      console.error = originalError;
    }

    assert.deepEqual(existing, missing);
    assert.equal(existing.message, "If an account exists for this address, password reset instructions will be sent");
    assert.deepEqual(logMessages, ["Password reset email delivery failed"]);
    assert.equal(sentCodes[0].purpose, "password-reset");
  });
});

describe("authentication routes", () => {
  it("blocks protected access before OTP, then sets a secure cookie and invalidates it on logout", async (t) => {
    const { service, sentCodes } = makeService();
    const user = await FakeUser.create({
      name: "Ada",
      email: "ada@example.com",
      passwordHash: await bcrypt.hash("Correct-horse1", 10),
      emailVerified: true,
    });
    const server = await startTestServer(service);
    t.after(server.close);
    const previousNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    t.after(() => {
      process.env.NODE_ENV = previousNodeEnv;
    });

    const login = await post(server.baseUrl, "/login", {
      email: "ada@example.com",
      password: "Correct-horse1",
    });
    assert.equal(login.status, 202);
    const loginBody = await login.json();
    assert.equal(loginBody.requiresOtp, true);
    assert.equal(login.headers.get("set-cookie"), null);
    const beforeOtp = await fetch(`${server.baseUrl}/me`);
    assert.equal(beforeOtp.status, 401);

    const verifiedLogin = await post(server.baseUrl, "/verify-login", {
      email: "ada@example.com",
      otp: sentCodes[0].otp,
    });
    assert.equal(verifiedLogin.status, 200);
    const loginResult = await verifiedLogin.json();
    assert.equal(loginResult.user.id, user._id);
    assert.equal("token" in loginResult, false);
    const cookie = verifiedLogin.headers.get("set-cookie");
    assert.match(cookie, /^test_auth=/);
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /Secure/i);
    assert.match(cookie, /SameSite=Lax/i);
    assert.match(cookie, /Path=\//i);
    assert.equal("passwordHash" in loginResult.user, false);
    assert.equal("otpHash" in loginResult.user, false);

    const me = await fetch(`${server.baseUrl}/me`, { headers: { cookie } });
    assert.equal(me.status, 200);
    assert.equal((await me.json()).user.email, "ada@example.com");

    const invalid = await fetch(`${server.baseUrl}/me`, {
      headers: { cookie: `${getAuthCookieName()}=not-a-jwt` },
    });
    assert.equal(invalid.status, 401);

    const cookieToken = cookie.split(";")[0].split("=")[1];
    const tamperedToken = `${cookieToken.slice(0, -1)}${cookieToken.endsWith("a") ? "b" : "a"}`;
    const tampered = await fetch(`${server.baseUrl}/me`, {
      headers: { cookie: `${getAuthCookieName()}=${tamperedToken}` },
    });
    assert.equal(tampered.status, 401);

    const tokenWithoutExpiration = jwt.sign(
      { authTokenVersion: user.authTokenVersion },
      getJwtSecret(),
      { subject: user._id },
    );
    const missingExpiration = await fetch(`${server.baseUrl}/me`, {
      headers: { cookie: `${getAuthCookieName()}=${tokenWithoutExpiration}` },
    });
    assert.equal(missingExpiration.status, 401);

    const expiredToken = jwt.sign(
      { authTokenVersion: user.authTokenVersion },
      getJwtSecret(),
      { subject: user._id, expiresIn: -1 },
    );
    const expired = await fetch(`${server.baseUrl}/me`, {
      headers: { cookie: `${getAuthCookieName()}=${expiredToken}` },
    });
    assert.equal(expired.status, 401);

    const logout = await post(server.baseUrl, "/logout", {}, { cookie });
    assert.equal(logout.status, 200);
    assert.match(logout.headers.get("set-cookie"), /Expires=Thu, 01 Jan 1970/i);
    const afterLogout = await fetch(`${server.baseUrl}/me`, { headers: { cookie } });
    assert.equal(afterLogout.status, 401);
  });

  it("rate-limits OTP verification by account and client IP", async (t) => {
    let verificationCalls = 0;
    const service = {
      verifyEmail: async () => {
        verificationCalls += 1;
        throw new AuthError(400, "Invalid code");
      },
    };
    const server = await startTestServer(service);
    t.after(server.close);

    const responses = [];
    for (let attempt = 0; attempt < 6; attempt += 1) {
      responses.push(await post(server.baseUrl, "/verify-email", {
        email: "ada@example.com",
        otp: "000000",
      }));
    }

    assert.deepEqual(responses.map((response) => response.status), [400, 400, 400, 400, 400, 429]);
    assert.equal(verificationCalls, 5);
  });

  it("rate-limits login attempts by account and by IP", async (t) => {
    let loginCalls = 0;
    const service = {
      login: async () => {
        loginCalls += 1;
        return { requiresOtp: true };
      },
    };
    const testLimits = {
      register: { accountMax: 0, ipMax: 20, windowMs: 60_000 },
      login: { accountMax: 2, ipMax: 3, windowMs: 60_000 },
      verify: { accountMax: 5, ipMax: 20, windowMs: 60_000 },
      resend: { accountMax: 5, ipMax: 20, windowMs: 60_000 },
    };
    const server = await startTestServer(service, testLimits);
    t.after(server.close);

    const accountAttempts = [];
    for (let attempt = 0; attempt < 3; attempt += 1) {
      accountAttempts.push(await post(server.baseUrl, "/login", {
        email: "ada@example.com",
        password: "not-relevant-to-this-test",
      }));
    }
    assert.deepEqual(accountAttempts.map((response) => response.status), [202, 202, 429]);

    FakeRateLimit.records.clear();
    const ipAttempts = [];
    for (const email of ["ada@example.com", "grace@example.com", "lin@example.com", "mary@example.com"]) {
      ipAttempts.push(await post(server.baseUrl, "/login", { email, password: "ignored" }));
    }
    assert.deepEqual(ipAttempts.map((response) => response.status), [202, 202, 202, 429]);
    assert.equal(loginCalls, 5);
  });

  it("rate-limits resend requests and keeps the response generic", async (t) => {
    let resendCalls = 0;
    const service = {
      resendLoginOtp: async () => {
        resendCalls += 1;
        return {
          message: "If the account can receive a code, one will be sent",
          resendCooldownSeconds: 60,
        };
      },
    };
    const testLimits = {
      register: { accountMax: 0, ipMax: 20, windowMs: 60_000 },
      login: { accountMax: 10, ipMax: 20, windowMs: 60_000 },
      verify: { accountMax: 5, ipMax: 20, windowMs: 60_000 },
      resend: { accountMax: 1, ipMax: 20, windowMs: 60_000 },
    };
    const server = await startTestServer(service, testLimits);
    t.after(server.close);

    const first = await post(server.baseUrl, "/resend-login-otp", { email: "ada@example.com" });
    const second = await post(server.baseUrl, "/resend-login-otp", { email: "ada@example.com" });
    assert.equal(first.status, 202);
    assert.match((await first.json()).message, /If the account/);
    assert.equal(second.status, 429);
    assert.equal((await second.json()).message, "Too many authentication attempts; try again later");
    assert.equal(resendCalls, 1);
  });

  it("rate-limits password reset request, verification, and resend endpoints", async (t) => {
    const calls = { request: 0, verify: 0, resend: 0 };
    const service = {
      requestPasswordReset: async () => {
        calls.request += 1;
        return { message: "If an account exists for this address, password reset instructions will be sent" };
      },
      verifyPasswordResetOtp: async () => {
        calls.verify += 1;
        return { resetToken: "test-reset-grant" };
      },
      resendPasswordResetOtp: async () => {
        calls.resend += 1;
        return { message: "If an account exists for this address, password reset instructions will be sent" };
      },
    };
    const testLimits = {
      register: { accountMax: 0, ipMax: 50, windowMs: 60_000 },
      login: { accountMax: 10, ipMax: 50, windowMs: 60_000 },
      verify: { accountMax: 5, ipMax: 50, windowMs: 60_000 },
      resend: { accountMax: 5, ipMax: 50, windowMs: 60_000 },
      passwordResetRequest: { accountMax: 1, ipMax: 50, windowMs: 60_000 },
      passwordResetVerify: { accountMax: 1, ipMax: 50, windowMs: 60_000 },
      passwordResetResend: { accountMax: 1, ipMax: 50, windowMs: 60_000 },
      passwordResetComplete: { accountMax: 2, ipMax: 50, windowMs: 60_000 },
    };
    const server = await startTestServer(service, testLimits);
    t.after(server.close);

    const requestPath = "/forgot-password";
    const verifyPath = "/verify-password-reset-otp";
    const resendPath = "/resend-password-reset-otp";
    const responses = [];
    for (const path of [requestPath, requestPath, verifyPath, verifyPath, resendPath, resendPath]) {
      responses.push(await post(server.baseUrl, path, {
        email: "ada@example.com",
        otp: "000000",
      }));
    }

    assert.deepEqual(
      responses.map((response) => response.status),
      [202, 429, 200, 429, 202, 429],
    );
    assert.deepEqual(calls, { request: 1, verify: 1, resend: 1 });
  });

  it("does not authenticate after a reset and requires new-password login plus OTP", async (t) => {
    const { service, sentCodes } = makeService();
    await service.register({ name: "Ada", email: "ada@example.com", password: "Correct-horse1" });
    await service.verifyEmail({ email: "ada@example.com", otp: sentCodes[0].otp });
    const server = await startTestServer(service);
    t.after(server.close);

    const login = await post(server.baseUrl, "/login", {
      email: "ada@example.com",
      password: "Correct-horse1",
    });
    assert.equal(login.status, 202);
    assert.equal(login.headers.get("set-cookie"), null);
    const loginOtp = await post(server.baseUrl, "/verify-login", {
      email: "ada@example.com",
      otp: sentCodes[1].otp,
    });
    const cookie = loginOtp.headers.get("set-cookie");
    assert.ok(cookie);

    const resetRequest = await post(server.baseUrl, "/forgot-password", {
      email: "ada@example.com",
    });
    const unknownResetRequest = await post(server.baseUrl, "/forgot-password", {
      email: "missing@example.com",
    });
    assert.equal(resetRequest.status, 202);
    assert.equal(unknownResetRequest.status, 202);
    assert.deepEqual(await resetRequest.json(), await unknownResetRequest.json());

    const verifiedReset = await post(server.baseUrl, "/verify-password-reset-otp", {
      email: "ada@example.com",
      otp: sentCodes[2].otp,
    });
    assert.equal(verifiedReset.status, 200);
    const { resetToken } = await verifiedReset.json();
    const completed = await post(server.baseUrl, "/reset-password", {
      email: "ada@example.com",
      resetToken,
      password: "NewPassword2",
      confirmPassword: "NewPassword2",
    });
    assert.equal(completed.status, 200);
    assert.equal(completed.headers.get("set-cookie"), null);

    const oldSession = await fetch(`${server.baseUrl}/me`, { headers: { cookie } });
    assert.equal(oldSession.status, 401);
    const oldPasswordLogin = await post(server.baseUrl, "/login", {
      email: "ada@example.com",
      password: "Correct-horse1",
    });
    assert.equal(oldPasswordLogin.status, 401);
    const newPasswordLogin = await post(server.baseUrl, "/login", {
      email: "ada@example.com",
      password: "NewPassword2",
    });
    assert.equal(newPasswordLogin.status, 202);
    assert.equal(newPasswordLogin.headers.get("set-cookie"), null);
    const newSession = await post(server.baseUrl, "/verify-login", {
      email: "ada@example.com",
      otp: sentCodes[3].otp,
    });
    assert.equal(newSession.status, 200);
    assert.ok(newSession.headers.get("set-cookie"));
  });

  it("returns the same sign-in failure for unknown email and wrong password", async () => {
    const { service } = makeService();
    const user = await FakeUser.create({
      name: "Ada",
      email: "ada@example.com",
      passwordHash: await bcrypt.hash("Correct-horse1", 10),
      emailVerified: true,
    });
    const unknown = await service.login({ email: "unknown@example.com", password: "wrong-pass1" })
      .catch((error) => error);
    const incorrect = await service.login({ email: user.email, password: "Wrong-password1" })
      .catch((error) => error);
    assert.equal(unknown.status, 401);
    assert.equal(unknown.message, incorrect.message);
  });
});
