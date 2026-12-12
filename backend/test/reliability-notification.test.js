import assert from "node:assert/strict";
import { describe, it } from "node:test";
import mongoose from "mongoose";
import { createReliabilityNotificationService } from "../src/services/reliability-notification.service.js";

const OWNER_ID = "64b000000000000000000001";
const OTHER_ID = "64b000000000000000000002";

function makeModels(overrides = {}) {
  const records = [];
  const users = new Map([
    [OWNER_ID, { _id: new mongoose.Types.ObjectId(OWNER_ID), email: "owner@example.invalid", preferences: {} }],
    [OTHER_ID, {
      _id: new mongoose.Types.ObjectId(OTHER_ID),
      email: "other@example.invalid",
      preferences: {
        notifications: {
          masterToggle: false,
          channels: { inApp: true, email: true, browser: true },
          events: { down: true },
          severities: { "SEV-1": true },
        },
      },
    }],
  ]);
  class UserModel {
    static async findById(id) {
      return users.get(String(id)) ?? null;
    }
  }
  class NotificationModel {
    static records = records;

    static async create(input) {
      const record = {
        _id: new mongoose.Types.ObjectId(),
        ...input,
        async save() {
          return this;
        },
      };
      records.push(record);
      return record;
    }
  }
  return { UserModel, NotificationModel, users, records, ...overrides };
}

describe("reliability notification preferences", () => {
  it("suppresses disabled master, event, and severity combinations", async () => {
    const models = makeModels();
    const service = createReliabilityNotificationService({
      UserModel: models.UserModel,
      NotificationModel: models.NotificationModel,
    });
    const input = {
      userId: OWNER_ID,
      eventType: "down",
      severity: "SEV-1",
      title: "API down",
      message: "Three consecutive checks failed.",
      sourceKey: "test-down-1",
    };

    assert.deepEqual(await service.publish({
      ...input,
      userId: OTHER_ID,
    }), []);
    models.users.get(OWNER_ID).preferences = {
      notifications: {
        masterToggle: true,
        channels: { inApp: true, email: false, browser: true },
        events: { down: false },
        severities: { "SEV-1": true },
      },
    };
    assert.deepEqual(await service.publish(input), []);
    models.users.get(OWNER_ID).preferences.notifications.events.down = true;
    models.users.get(OWNER_ID).preferences.notifications.severities = { "SEV-1": false };
    assert.deepEqual(await service.publish(input), []);
    assert.equal(models.records.length, 0);
  });

  it("persists enabled in-app and browser events and records honest email failures", async () => {
    const models = makeModels();
    models.users.get(OWNER_ID).preferences = {
      notifications: {
        masterToggle: true,
        channels: { inApp: true, email: true, browser: true },
        events: { down: true },
        severities: { "SEV-1": true },
      },
    };
    const emails = [];
    const service = createReliabilityNotificationService({
      UserModel: models.UserModel,
      NotificationModel: models.NotificationModel,
      sendEmail: async (message) => {
        emails.push(message);
        throw new Error("transport failure");
      },
      env: { ALERT_EMAIL_ENABLED: "false" },
    });
    const notifications = await service.publish({
      userId: OWNER_ID,
      eventType: "down",
      severity: "SEV-1",
      title: "Payments API down",
      message: "The monitoring rule was breached.",
      sourceKey: "alert-123",
    });

    assert.deepEqual(notifications.map((item) => item.channel), ["inApp", "browser", "email"]);
    assert.deepEqual(notifications.map((item) => item.status), ["unread", "queued", "failed"]);
    assert.equal(notifications[2].failureReason, "Email delivery is disabled.");
    assert.equal(emails.length, 1);
    assert.equal(emails[0].to, "owner@example.invalid");
  });
});
