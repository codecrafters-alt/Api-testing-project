import mongoose from "mongoose";
import ReliabilityNotification from "../model/reliability-notification.model.js";
import User from "../model/user.model.js";
import { sendAlertNotification } from "./email.service.js";
import { normalizeUserPreferences } from "./user-preferences.js";

const CHANNELS = new Set(["inApp", "email", "browser"]);
const MAX_PAGE_SIZE = 100;

export class ReliabilityNotificationError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function pageSize(value) {
  if (value === undefined) return 20;
  if (!/^\d+$/.test(String(value))) return NaN;
  const parsed = Number(value);
  return parsed > 0 && parsed <= MAX_PAGE_SIZE ? parsed : NaN;
}

function emailFailureReason(env) {
  if (env.ALERT_EMAIL_ENABLED !== "true") return "Email delivery is disabled.";
  if (!env.SMTP_HOST || !env.SMTP_PORT || !env.SMTP_USER || !env.SMTP_PASSWORD || !env.SMTP_FROM) {
    return "Email delivery is not configured.";
  }
  return "Email delivery failed. Check SMTP configuration.";
}

export function createReliabilityNotificationService({
  UserModel = User,
  NotificationModel = ReliabilityNotification,
  sendEmail = sendAlertNotification,
  env = process.env,
  now = () => new Date(),
} = {}) {
  async function getUser(userId) {
    let query = UserModel.findById(userId);
    if (typeof query?.select === "function") query = query.select("email preferences");
    return query;
  }

  async function getAllowedChannels(userId, eventType, severity) {
    const user = await getUser(userId);
    if (!user) return [];
    const preferences = normalizeUserPreferences(user.preferences).notifications;
    if (
      !preferences.masterToggle ||
      preferences.events[eventType] !== true ||
      (severity && preferences.severities[severity] !== true)
    ) {
      return [];
    }
    return Object.entries(preferences.channels)
      .filter(([, enabled]) => enabled)
      .map(([channel]) => channel);
  }

  async function createChannelRecords(input, channels) {
    const records = [];
    for (const channel of channels) {
      const status = channel === "inApp" ? "unread" : channel === "browser" ? "queued" : "pending";
      let record;
      try {
        record = await NotificationModel.create({
          userId: input.userId,
          channel,
          eventType: input.eventType,
          ...(input.severity ? { severity: input.severity } : {}),
          title: input.title,
          message: input.message,
          ...(input.entityType ? { entityType: input.entityType } : {}),
          ...(input.entityId ? { entityId: String(input.entityId) } : {}),
          ...(input.monitorId ? { monitorId: input.monitorId } : {}),
          ...(input.monitorName ? { monitorName: input.monitorName } : {}),
          ...(input.incidentId ? { incidentId: input.incidentId } : {}),
          ...(input.alertId ? { alertId: input.alertId } : {}),
          deduplicationKey: `${input.sourceKey}:${channel}`,
          status,
        });
      } catch (error) {
        if (error?.code !== 11000) throw error;
        continue;
      }

      if (channel === "email") {
        try {
          await sendEmail({
            to: input.emailTo || input.userEmail,
            subject: input.title,
            text: input.message,
          });
          record.status = "sent";
          record.deliveredAt = now();
        } catch {
          record.status = "failed";
          record.failureReason = emailFailureReason(env);
        }
        await record.save();
      }
      records.push(record);
    }
    return records;
  }

  return {
    getAllowedChannels,

    async publish(input, { channels: requestedChannels } = {}) {
      const user = await getUser(input.userId);
      if (!user) return [];
      const allowed = await getAllowedChannels(input.userId, input.eventType, input.severity);
      const channels = requestedChannels
        ? allowed.filter((channel) => requestedChannels.includes(channel))
        : allowed;
      const emailChannels = channels.includes("email")
        ? [channels.find((channel) => channel === "email")]
        : [];
      const nonEmailChannels = channels.filter((channel) => channel !== "email");
      return [
        ...(await createChannelRecords(
          { ...input, userEmail: user.email },
          nonEmailChannels,
        )),
        ...(await createChannelRecords(
          { ...input, userEmail: user.email },
          emailChannels,
        )),
      ];
    },

    async list(userId, query = {}) {
      const limit = pageSize(query.limit);
      if (!Number.isInteger(limit)) {
        throw new ReliabilityNotificationError(400, "Invalid notification page size");
      }
      const filter = { userId };
      if (query.channel !== undefined) {
        if (!CHANNELS.has(query.channel)) {
          throw new ReliabilityNotificationError(400, "Invalid notification channel");
        }
        filter.channel = query.channel;
      }
      if (query.status !== undefined) {
        if (!["pending", "unread", "read", "queued", "delivered", "sent", "failed"].includes(query.status)) {
          throw new ReliabilityNotificationError(400, "Invalid notification status");
        }
        filter.status = query.status;
      }
      const notifications = await NotificationModel.find(filter)
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean();
      return { notifications };
    },

    async markInAppRead(userId, notificationId) {
      if (!mongoose.isObjectIdOrHexString(notificationId)) {
        throw new ReliabilityNotificationError(404, "Notification not found");
      }
      const notification = await NotificationModel.findOneAndUpdate(
        { _id: notificationId, userId, channel: "inApp" },
        { $set: { status: "read", readAt: now() } },
        { new: true },
      );
      if (!notification) throw new ReliabilityNotificationError(404, "Notification not found");
      return notification;
    },

    async markBrowserDelivery(userId, notificationId, delivered) {
      if (!mongoose.isObjectIdOrHexString(notificationId)) {
        throw new ReliabilityNotificationError(404, "Notification not found");
      }
      if (typeof delivered !== "boolean") {
        throw new ReliabilityNotificationError(400, "Delivery result must be a boolean");
      }
      const notification = await NotificationModel.findOneAndUpdate(
        { _id: notificationId, userId, channel: "browser", status: "queued" },
        {
          $set: delivered
            ? { status: "delivered", deliveredAt: now() }
            : { status: "failed", failureReason: "Browser notification could not be displayed." },
        },
        { new: true },
      );
      if (!notification) throw new ReliabilityNotificationError(404, "Notification not found");
      return notification;
    },
  };
}

export const reliabilityNotificationService = createReliabilityNotificationService();
