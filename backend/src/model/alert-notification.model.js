import mongoose from "mongoose";

const alertNotificationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    alertId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Alert",
      required: true,
    },
    ruleId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AlertRule",
      required: true,
    },
    monitorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Monitor",
      required: true,
    },
    eventType: { type: String, enum: ["triggered", "recovered"], required: true },
    deduplicationKey: { type: String, required: true, unique: true },
    destination: { type: String, required: true, trim: true, lowercase: true },
    status: {
      type: String,
      enum: ["pending", "sent", "failed"],
      default: "pending",
      required: true,
    },
    sentAt: { type: Date },
    failureReason: { type: String, maxlength: 240 },
  },
  { timestamps: true },
);

alertNotificationSchema.index({ userId: 1, createdAt: -1 });
alertNotificationSchema.index({ userId: 1, status: 1, sentAt: -1 });

const AlertNotification =
  mongoose.models.AlertNotification ||
  mongoose.model("AlertNotification", alertNotificationSchema);

export default AlertNotification;
