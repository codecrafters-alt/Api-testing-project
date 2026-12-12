import mongoose from "mongoose";

const alertHistorySchema = new mongoose.Schema(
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
    ruleName: { type: String, required: true, maxlength: 120 },
    monitorName: { type: String, required: true, maxlength: 120 },
    conditionType: {
      type: String,
      enum: ["high_p95_latency", "high_error_rate", "api_down"],
      required: true,
    },
    eventType: {
      type: String,
      enum: [
        "triggered",
        "updated",
        "recovered",
        "resolved",
        "rule_disabled",
        "rule_deleted",
        "monitor_paused",
        "monitor_deleted",
      ],
      required: true,
    },
    severity: {
      type: String,
      enum: ["SEV-1", "SEV-2", "SEV-3"],
      required: true,
    },
    value: { type: Number, required: true },
    threshold: { type: Number, required: true },
    unit: { type: String, enum: ["ms", "%"], required: true },
    message: { type: String, required: true, maxlength: 300 },
    at: { type: Date, required: true },
    incidentId: { type: mongoose.Schema.Types.ObjectId, ref: "Incident" },
  },
  { timestamps: true },
);

alertHistorySchema.index({ userId: 1, at: -1 });
alertHistorySchema.index({ userId: 1, alertId: 1, at: 1 });

const AlertHistory =
  mongoose.models.AlertHistory ||
  mongoose.model("AlertHistory", alertHistorySchema);

export default AlertHistory;
