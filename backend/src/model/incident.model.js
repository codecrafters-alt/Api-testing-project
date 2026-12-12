import mongoose from "mongoose";

const timelineEventSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: [
        "failure_detected",
        "incident_created",
        "additional_failure",
        "recovery_detected",
        "acknowledged",
        "resolved",
      ],
      required: true,
    },
    at: { type: Date, required: true },
    message: { type: String, required: true, maxlength: 300 },
    resultId: { type: mongoose.Schema.Types.ObjectId, ref: "MonitoringResult" },
  },
  { _id: false },
);

const investigationSchema = new mongoose.Schema(
  {
    provider: { type: String, required: true },
    model: { type: String, required: true },
    generatedAt: { type: Date, required: true },
    summary: { type: String, required: true, maxlength: 4000 },
    possibleCauses: [{ type: String, maxlength: 1000 }],
    immediateActions: [{ type: String, maxlength: 1000 }],
    confidence: {
      level: { type: String, enum: ["low", "medium", "high"], required: true },
      explanation: { type: String, required: true, maxlength: 1000 },
    },
    evidence: [{ type: String, maxlength: 1000 }],
    evidenceReferences: [
      {
        resultId: { type: mongoose.Schema.Types.ObjectId, ref: "MonitoringResult" },
        checkedAt: { type: Date, required: true },
      },
    ],
  },
  { _id: false },
);

const incidentSchema = new mongoose.Schema(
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
    conditionKey: {
      type: String,
      enum: ["consecutive_failures", "repeated_5xx", "high_latency"],
      required: true,
    },
    activeKey: { type: String, unique: true, sparse: true },
    title: { type: String, required: true, maxlength: 200 },
    severity: { type: String, enum: ["SEV-1", "SEV-2", "SEV-3"], required: true },
    status: {
      type: String,
      enum: ["active", "acknowledged", "resolved"],
      default: "active",
      required: true,
    },
    triggerType: { type: String, required: true },
    startedAt: { type: Date, required: true },
    detectedAt: { type: Date, required: true },
    recoveredAt: { type: Date },
    resolvedAt: { type: Date },
    failureCount: { type: Number, default: 0, min: 0 },
    timeline: { type: [timelineEventSchema], default: [] },
    investigation: { type: investigationSchema },
    investigationGenerationStartedAt: { type: Date },
  },
  { timestamps: true },
);

incidentSchema.index({ userId: 1, startedAt: -1 });
incidentSchema.index({ userId: 1, status: 1, detectedAt: -1 });
incidentSchema.index({ userId: 1, "timeline.at": 1 });
incidentSchema.index({ userId: 1, monitorId: 1, conditionKey: 1, status: 1 });

const Incident =
  mongoose.models.Incident || mongoose.model("Incident", incidentSchema);

export default Incident;
