import mongoose from "mongoose";

const authRateLimitSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    count: { type: Number, required: true, default: 0 },
    expiresAt: { type: Date, required: true },
  },
  { versionKey: false },
);

authRateLimitSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

authRateLimitSchema.statics.consume = async function consume(key, { now, windowMs }) {
  const currentTime = new Date(now);
  const nextExpiry = new Date(now + windowMs);
  const expired = {
    $lte: [{ $ifNull: ["$expiresAt", new Date(0)] }, currentTime],
  };
  const update = [
    {
      $set: {
        count: {
          $cond: [
            expired,
            1,
            { $add: [{ $ifNull: ["$count", 0] }, 1] },
          ],
        },
        expiresAt: { $cond: [expired, nextExpiry, "$expiresAt"] },
      },
    },
  ];

  try {
    const bucket = await this.findOneAndUpdate(
      { key },
      update,
      { upsert: true, returnDocument: "after" },
    );
    return bucket.count;
  } catch (error) {
    if (error?.code !== 11000) {
      throw error;
    }
    const bucket = await this.findOneAndUpdate(
      { key },
      update,
      { returnDocument: "after" },
    );
    return bucket.count;
  }
};

const AuthRateLimit =
  mongoose.models.AuthRateLimit || mongoose.model("AuthRateLimit", authRateLimitSchema);

export default AuthRateLimit;
