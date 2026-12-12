import mongoose from "mongoose";

const notificationPreferencesSchema = new mongoose.Schema(
  {
    masterToggle: { type: Boolean, default: true },
    channels: {
      inApp: { type: Boolean, default: true },
      email: { type: Boolean, default: true },
      browser: { type: Boolean, default: false },
    },
    events: {
      degraded: { type: Boolean, default: true },
      down: { type: Boolean, default: true },
      highErrorRate: { type: Boolean, default: true },
      highLatency: { type: Boolean, default: true },
      incidentCreated: { type: Boolean, default: true },
      incidentAcknowledged: { type: Boolean, default: true },
      incidentResolved: { type: Boolean, default: true },
      recovery: { type: Boolean, default: true },
    },
    severities: {
      "SEV-1": { type: Boolean, default: true },
      "SEV-2": { type: Boolean, default: true },
      "SEV-3": { type: Boolean, default: true },
    },
  },
  { _id: false, strict: "throw" },
);

const monitoringPreferencesSchema = new mongoose.Schema(
  {
    interval: { type: Number, min: 15, max: 3600, default: 60 },
    timeout: { type: Number, min: 1000, max: 30000, default: 5000 },
    dashboardRange: {
      type: String,
      enum: ["1h", "24h", "7d", "30d"],
      default: "24h",
    },
    environment: {
      type: String,
      enum: ["Production", "Staging", "Development"],
      default: "Production",
    },
    severityFilter: {
      type: String,
      enum: ["SEV-1", "SEV-2", "SEV-3", "All"],
      default: "SEV-2",
    },
  },
  { _id: false, strict: "throw" },
);

const appearancePreferencesSchema = new mongoose.Schema(
  {
    theme: {
      type: String,
      enum: ["Dark Observability", "High Contrast"],
      default: "Dark Observability",
    },
    density: {
      type: String,
      enum: ["Comfortable", "Compact"],
      default: "Comfortable",
    },
    refreshDisplay: {
      type: String,
      enum: ["Auto (30s)", "Auto (60s)", "Manual only"],
      default: "Auto (30s)",
    },
  },
  { _id: false, strict: "throw" },
);

const userPreferencesSchema = new mongoose.Schema(
  {
    notifications: { type: notificationPreferencesSchema, default: () => ({}) },
    monitoring: { type: monitoringPreferencesSchema, default: () => ({}) },
    appearance: { type: appearancePreferencesSchema, default: () => ({}) },
  },
  { _id: false, strict: "throw" },
);

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 80,
    },
    jobTitle: {
      type: String,
      trim: true,
      maxlength: 100,
      default: "",
    },
    organization: {
      type: String,
      trim: true,
      maxlength: 120,
      default: "",
    },
    timezone: {
      type: String,
      enum: [
        "UTC-05:00 (America/New_York)",
        "UTC-08:00 (America/Los_Angeles)",
        "UTC+00:00 (UTC)",
        "UTC+01:00 (Europe/Berlin)",
        "UTC+05:30 (Asia/Kolkata)",
      ],
      default: "UTC+00:00 (UTC)",
    },
    preferences: {
      type: userPreferencesSchema,
      default: () => ({}),
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
      index: true,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    emailVerified: {
      type: Boolean,
      default: false,
      required: true,
    },
    otpHash: {
      type: String,
      select: false,
    },
    otpPurpose: {
      type: String,
      enum: ["email-verification", "login"],
    },
    otpExpiresAt: Date,
    otpAttempts: {
      type: Number,
      default: 0,
    },
    otpLastSentAt: Date,
    otpResendWindowStartedAt: Date,
    otpResendCount: {
      type: Number,
      default: 0,
    },
    passwordResetOtpHash: {
      type: String,
      select: false,
    },
    passwordResetOtpExpiresAt: Date,
    passwordResetOtpAttempts: {
      type: Number,
      default: 0,
    },
    passwordResetOtpLastSentAt: Date,
    passwordResetResendWindowStartedAt: Date,
    passwordResetResendCount: {
      type: Number,
      default: 0,
    },
    passwordResetGrantHash: {
      type: String,
      select: false,
    },
    passwordResetGrantExpiresAt: Date,
    authTokenVersion: {
      type: Number,
      default: 0,
      min: 0,
    },
  },
  { timestamps: true },
);

const User = mongoose.models.User || mongoose.model("User", userSchema);

export default User;
