import mongoose from "mongoose";

const alertRuleSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    monitorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Monitor",
      required: true,
    },
    monitorName: { type: String, required: true, maxlength: 120 },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    conditionType: {
      type: String,
      enum: ["high_p95_latency", "high_error_rate", "api_down"],
      required: true,
    },
    threshold: { type: Number, required: true, min: 0 },
    severity: {
      type: String,
      enum: ["SEV-1", "SEV-2", "SEV-3"],
      required: true,
    },
    evaluation: {
      mode: { type: String, enum: ["checks", "window"], required: true },
      consecutiveChecks: { type: Number, min: 1, max: 100 },
      windowMinutes: { type: Number, min: 1, max: 1440 },
    },
    cooldownMinutes: { type: Number, min: 1, max: 1440, required: true },
    destination: { type: String, required: true, trim: true, lowercase: true },
    enabled: { type: Boolean, default: true, required: true },
    lastTriggeredAt: { type: Date },
  },
  { timestamps: true },
);

alertRuleSchema.index({ userId: 1, monitorId: 1, enabled: 1 });
alertRuleSchema.index({ userId: 1, createdAt: -1 });

const AlertRule =
  mongoose.models.AlertRule || mongoose.model("AlertRule", alertRuleSchema);

export default AlertRule;
