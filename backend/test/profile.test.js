import assert from "node:assert/strict";
import { createServer } from "node:http";
import { afterEach, beforeEach, describe, it } from "node:test";
import cookieParser from "cookie-parser";
import express from "express";
import jwt from "jsonwebtoken";
import { getAuthCookieName, getJwtSecret } from "../src/config/auth.js";
import { errorHandler } from "../src/middlewares/error.middleware.js";
import { createProfileRouter } from "../src/routes/profile.routes.js";

process.env.JWT_SECRET = "test-only-secret-with-at-least-32-characters";
process.env.JWT_COOKIE_NAME = "test_auth";
process.env.NODE_ENV = "test";

class FakeUser {
  static records = new Map();

  constructor(values) {
    Object.assign(this, values);
  }

  async save() {
    FakeUser.records.set(this._id, this);
    return this;
  }

  static async findById(id) {
    return FakeUser.records.get(id) ?? null;
  }
}

function makeUser(id, overrides = {}) {
  const user = new FakeUser({
    _id: id,
    name: "Ada Lovelace",
    email: "ada@example.com",
    emailVerified: true,
    jobTitle: "Engineer",
    organization: "Reliability",
    timezone: "UTC+00:00 (UTC)",
    passwordHash: "stored-password-hash",
    role: "user",
    otpHash: "stored-otp-hash",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    ...overrides,
  });
  FakeUser.records.set(id, user);
  return user;
}

async function startTestServer() {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use("/api/users", createProfileRouter({ UserModel: FakeUser }));
  app.use(errorHandler);
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();

  return {
    baseUrl: `http://127.0.0.1:${port}/api/users`,
    cookieFor(userId) {
      const token = jwt.sign({ authTokenVersion: 0 }, getJwtSecret(), { subject: userId, expiresIn: "1h" });
      return `${getAuthCookieName()}=${token}`;
    },
    close: () =>
      new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  };
}

async function patchProfile(baseUrl, cookie, body) {
  return fetch(`${baseUrl}/me`, {
    method: "PATCH",
    headers: {
      "content-type": "application/json",
      cookie,
    },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  FakeUser.records.clear();
});

afterEach(() => {
  delete process.env.JWT_COOKIE_SECURE;
});

describe("profile routes", () => {
  it("retrieves a safe profile and derives avatar initials from the authenticated user's name", async (t) => {
    makeUser("user-1");
    const server = await startTestServer();
    t.after(server.close);

    const response = await fetch(`${server.baseUrl}/me`, {
      headers: { cookie: server.cookieFor("user-1") },
    });

    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.message, "Profile retrieved");
    assert.deepEqual(body.profile, {
      id: "user-1",
      fullName: "Ada Lovelace",
      email: "ada@example.com",
      emailVerified: true,
      jobTitle: "Engineer",
      organization: "Reliability",
      timezone: "UTC+00:00 (UTC)",
      avatarInitials: "AL",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    for (const protectedField of ["passwordHash", "otpHash", "role"]) {
      assert.equal(protectedField in body.profile, false);
    }
  });

  it("updates only editable fields on the authenticated user and preserves protected data", async (t) => {
    const user = makeUser("user-1");
    makeUser("user-2", { name: "Other User", email: "other@example.com" });
    const originalProtected = {
      email: user.email,
      emailVerified: user.emailVerified,
      passwordHash: user.passwordHash,
      otpHash: user.otpHash,
      role: user.role,
    };
    const server = await startTestServer();
    t.after(server.close);

    const response = await patchProfile(server.baseUrl, server.cookieFor("user-1"), {
      fullName: "  Grace   Hopper  ",
      jobTitle: "  Chief Engineer ",
      organization: "  Sentinel Labs ",
      timezone: "UTC+05:30 (Asia/Kolkata)",
    });

    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.message, "Profile updated");
    assert.equal(body.profile.id, "user-1");
    assert.equal(body.profile.fullName, "Grace   Hopper");
    assert.equal(body.profile.avatarInitials, "GH");
    assert.equal(body.profile.jobTitle, "Chief Engineer");
    assert.equal(body.profile.organization, "Sentinel Labs");
    assert.equal(body.profile.timezone, "UTC+05:30 (Asia/Kolkata)");
    assert.deepEqual(
      {
        email: user.email,
        emailVerified: user.emailVerified,
        passwordHash: user.passwordHash,
        otpHash: user.otpHash,
        role: user.role,
      },
      originalProtected,
    );
    assert.equal(FakeUser.records.get("user-2").name, "Other User");
  });

  it("accepts the Asia/Kolkata IANA timezone and stores the frontend's canonical option", async (t) => {
    const user = makeUser("user-1");
    const server = await startTestServer();
    t.after(server.close);

    const response = await patchProfile(
      server.baseUrl,
      server.cookieFor("user-1"),
      { timezone: "Asia/Kolkata" },
    );

    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.profile.timezone, "UTC+05:30 (Asia/Kolkata)");
    assert.equal(user.timezone, "UTC+05:30 (Asia/Kolkata)");
  });

  it("requires authentication for profile retrieval and updates", async (t) => {
    makeUser("user-1");
    const server = await startTestServer();
    t.after(server.close);

    const getResponse = await fetch(`${server.baseUrl}/me`);
    const patchResponse = await patchProfile(server.baseUrl, "", { fullName: "Grace Hopper" });
    assert.equal(getResponse.status, 401);
    assert.equal(patchResponse.status, 401);
  });

  it("rejects malformed, empty, oversized, and unsupported profile values", async (t) => {
    makeUser("user-1");
    const server = await startTestServer();
    t.after(server.close);
    const cookie = server.cookieFor("user-1");

    const invalidBodies = [
      {},
      { fullName: "   " },
      { fullName: "a".repeat(81) },
      { jobTitle: { $ne: "" } },
      { timezone: "UTC+09:00 (Asia/Tokyo)" },
      { organization: "line\u0000break" },
    ];

    for (const body of invalidBodies) {
      const response = await patchProfile(server.baseUrl, cookie, body);
      assert.equal(response.status, 400, JSON.stringify(body));
      assert.equal((await response.json()).message.length > 0, true);
    }
    assert.equal(FakeUser.records.get("user-1").name, "Ada Lovelace");
  });

  it("rejects email, identity, and protected-field changes without mutating the user", async (t) => {
    const user = makeUser("user-1");
    makeUser("user-2", { name: "Other User", email: "other@example.com" });
    const server = await startTestServer();
    t.after(server.close);
    const cookie = server.cookieFor("user-1");
    const protectedUpdates = [
      { email: "attacker@example.com" },
      { emailVerified: false },
      { role: "admin" },
      { passwordHash: "attacker-controlled-hash" },
      { otpHash: "attacker-controlled-otp" },
      { fullName: "Must not partially update", role: "admin" },
      { userId: "user-2", fullName: "Changed Other User" },
      { _id: "user-2", fullName: "Changed Other User" },
    ];

    for (const body of protectedUpdates) {
      const response = await patchProfile(server.baseUrl, cookie, body);
      assert.equal(response.status, 400, JSON.stringify(body));
    }

    assert.equal(user.name, "Ada Lovelace");
    assert.equal(user.email, "ada@example.com");
    assert.equal(user.emailVerified, true);
    assert.equal(user.role, "user");
    assert.equal(user.passwordHash, "stored-password-hash");
    assert.equal(FakeUser.records.get("user-2").name, "Other User");
  });
});
