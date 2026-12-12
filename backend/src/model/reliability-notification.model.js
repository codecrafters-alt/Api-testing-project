import mongoose from "mongoose";
import { NOTIFICATION_EVENT_TYPES } from "../services/user-preferences.js";

const reliabilityNotificationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    channel: {
      type: String,
      enum: ["inApp", "email", "browser"],
      required: true,
    },
    eventType: {
      type: String,
      enum: NOTIFICATION_EVENT_TYPES,
      required: true,
    },
    severity: { type: String, enum: ["SEV-1", "SEV-2", "SEV-3"] },
    title: { type: String, required: true, maxlength: 160 },
    message: { type: String, required: true, maxlength: 1000 },
    entityType: { type: String, enum: ["monitor", "incident", "alert"] },
    entityId: { type: String, maxlength: 64 },
    monitorId: { type: mongoose.Schema.Types.ObjectId, ref: "Monitor" },
    monitorName: { type: String, maxlength: 120 },
    incidentId: { type: mongoose.Schema.Types.ObjectId, ref: "Incident" },
    alertId: { type: mongoose.Schema.Types.ObjectId, ref: "Alert" },
    deduplicationKey: { type: String, required: true, maxlength: 240 },
    status: {
      type: String,
      enum: ["pending", "unread", "read", "queued", "delivered", "sent", "failed"],
      required: true,
    },
    readAt: Date,
    deliveredAt: Date,
    failureReason: { type: String, maxlength: 240 },
  },
  { timestamps: true },
);

reliabilityNotificationSchema.index(
  { userId: 1, channel: 1, deduplicationKey: 1 },
  { unique: true },
);
reliabilityNotificationSchema.index({ userId: 1, channel: 1, status: 1, createdAt: -1 });

const ReliabilityNotification =
  mongoose.models.ReliabilityNotification ||
  mongoose.model("ReliabilityNotification", reliabilityNotificationSchema);

export default ReliabilityNotification;
