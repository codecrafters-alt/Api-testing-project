import mongoose from "mongoose";

const monitorSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    url: { type: String, required: true, maxlength: 2048 },
    method: {
      type: String,
      enum: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"],
      default: "GET",
      required: true,
    },
    environment: {
      type: String,
      enum: ["Production", "Staging", "Development"],
      default: "Production",
      required: true,
    },
    intervalSeconds: { type: Number, min: 10, max: 86400, required: true },
    timeoutMs: { type: Number, min: 100, max: 120000, required: true },
    expectedStatusCodes: {
      type: [Number],
      required: true,
      validate: (values) =>
        values.length > 0 &&
        values.every((value) => Number.isInteger(value) && value >= 100 && value <= 599),
    },
    headersEncrypted: { type: String, select: false },
    headersConfigured: { type: Boolean, default: false, required: true },
    requestBodyEncrypted: { type: String, select: false },
    requestBodyConfigured: { type: Boolean, default: false, required: true },
    active: { type: Boolean, default: true, required: true },
  },
  { timestamps: true },
);

monitorSchema.index({ userId: 1, createdAt: -1 });
monitorSchema.index({ active: 1 });

const Monitor =
  mongoose.models.Monitor || mongoose.model("Monitor", monitorSchema);

export default Monitor;
