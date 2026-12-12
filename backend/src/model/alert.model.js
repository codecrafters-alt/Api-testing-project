import mongoose from "mongoose";

const alertSchema = new mongoose.Schema(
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
    ruleId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AlertRule",
      required: true,
    },
    ruleName: { type: String, required: true, maxlength: 120 },
    conditionType: {
      type: String,
      enum: ["high_p95_latency", "high_error_rate", "api_down"],
      required: true,
    },
    threshold: { type: Number, required: true, min: 0 },
    currentValue: { type: Number, required: true },
    unit: { type: String, enum: ["ms", "%"], required: true },
    severity: {
      type: String,
      enum: ["SEV-1", "SEV-2", "SEV-3"],
      required: true,
    },
    status: {
      type: String,
      enum: ["active", "resolved"],
      default: "active",
      required: true,
    },
    activeKey: { type: String },
    triggeredAt: { type: Date, required: true },
    lastObservedAt: { type: Date, required: true },
    resolvedAt: { type: Date },
    resolutionReason: { type: String, maxlength: 240 },
    incidentId: { type: mongoose.Schema.Types.ObjectId, ref: "Incident" },
  },
  { timestamps: true },
);

alertSchema.index(
  { activeKey: 1 },
  { unique: true, partialFilterExpression: { status: "active" } },
);
alertSchema.index({ userId: 1, status: 1, triggeredAt: -1 });
alertSchema.index({ userId: 1, triggeredAt: -1 });
alertSchema.index({ userId: 1, monitorId: 1, ruleId: 1, status: 1 });

const Alert = mongoose.models.Alert || mongoose.model("Alert", alertSchema);

export default Alert;
