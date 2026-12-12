import mongoose from "mongoose";

const monitoringResultSchema = new mongoose.Schema(
  {
    monitorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Monitor",
      required: true,
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    checkedAt: { type: Date, required: true, index: true },
    responseTime: { type: Number, min: 0, required: true },
    statusCode: { type: Number, min: 100, max: 599 },
    success: { type: Boolean, required: true },
    errorMessage: { type: String, maxlength: 200 },
  },
  { timestamps: true },
);

monitoringResultSchema.index({ userId: 1, monitorId: 1, checkedAt: -1 });

const MonitoringResult =
  mongoose.models.MonitoringResult ||
  mongoose.model("MonitoringResult", monitoringResultSchema);

export default MonitoringResult;
