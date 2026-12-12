import mongoose from "mongoose";

const exporterSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    name: { type: String, required: true, maxlength: 80 },
    email: { type: String, required: true, maxlength: 254 },
  },
  { _id: false },
);

const reportExportSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    reportId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Report",
      required: true,
      immutable: true,
    },
    reportName: { type: String, required: true, maxlength: 180, immutable: true },
    reportType: {
      type: String,
      enum: [
        "api_performance_summary",
        "incident_post_mortem",
        "slo_compliance",
      ],
      required: true,
      immutable: true,
    },
    exporter: { type: exporterSchema, required: true, immutable: true },
    format: { type: String, enum: ["csv", "pdf"], required: true, immutable: true },
    status: { type: String, enum: ["succeeded", "failed"], required: true },
    fileName: { type: String, maxlength: 220 },
    failureReason: { type: String, maxlength: 240 },
  },
  { timestamps: true },
);

reportExportSchema.index({ userId: 1, reportId: 1, createdAt: -1 });

const ReportExport =
  mongoose.models.ReportExport ||
  mongoose.model("ReportExport", reportExportSchema);

export default ReportExport;
