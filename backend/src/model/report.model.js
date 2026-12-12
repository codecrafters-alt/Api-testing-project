import mongoose from "mongoose";
import { isDeepStrictEqual } from "node:util";

const creatorSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    name: { type: String, required: true, maxlength: 80, immutable: true },
    email: { type: String, required: true, maxlength: 254, immutable: true },
  },
  { _id: false },
);

const reportSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    type: {
      type: String,
      enum: [
        "api_performance_summary",
        "incident_post_mortem",
        "slo_compliance",
      ],
      required: true,
      immutable: true,
    },
    name: { type: String, required: true, maxlength: 180, immutable: true },
    from: { type: Date, required: true, immutable: true },
    to: { type: Date, required: true, immutable: true },
    generatedAt: { type: Date, required: true, immutable: true },
    creator: { type: creatorSchema, required: true, immutable: true },
    snapshot: { type: mongoose.Schema.Types.Mixed, required: true, immutable: true },
  },
  { timestamps: true },
);

reportSchema.index({ userId: 1, createdAt: -1 });
reportSchema.index({ userId: 1, type: 1, createdAt: -1 });

reportSchema.pre("save", async function () {
  if (this.isNew) return;
  const original = await this.constructor.findById(this._id).lean();
  if (!original) return;

  const current = this.toObject({
    depopulate: true,
    getters: false,
    virtuals: false,
  });
  const immutableFields = [
    "userId",
    "type",
    "name",
    "from",
    "to",
    "generatedAt",
    "creator",
    "snapshot",
  ];
  if (
    immutableFields.some(
      (field) => !isDeepStrictEqual(current[field], original[field]),
    )
  ) {
    throw new Error("Report snapshots and creator metadata are immutable.");
  }
});

for (const operation of [
  "updateOne",
  "updateMany",
  "findOneAndUpdate",
  "replaceOne",
]) {
  reportSchema.pre(operation, function () {
    throw new Error("Reports are immutable.");
  });
}

const Report = mongoose.models.Report || mongoose.model("Report", reportSchema);

export default Report;
