import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import {
  getJwtExpiresIn,
  getJwtSecret,
  getOtpResendCooldownMs,
} from "../config/auth.js";
import User from "../model/user.model.js";
import { sendVerificationOtp } from "./email.service.js";

const OTP_TTL_MS = 5 * 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;
const OTP_RESEND_WINDOW_MS = 60 * 60 * 1000;
const MAX_OTP_RESENDS_PER_WINDOW = 5;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DEFAULT_BCRYPT_ROUNDS = 12;
const DUMMY_PASSWORD_HASH = bcrypt.hashSync("not-a-real-password", 10);
const LOGIN_FAILURE_MESSAGE = "Unable to sign in with those credentials";
const LOGIN_OTP_FAILURE_MESSAGE = "Unable to verify sign-in; check the code or request a new one";
const GENERIC_RESEND_MESSAGE = "If the account can receive a code, one will be sent";
const PASSWORD_RESET_REQUEST_MESSAGE =
  "If an account exists for this address, password reset instructions will be sent";
const PASSWORD_RESET_OTP_FAILURE_MESSAGE =
  "Unable to verify the reset code; check it or request a new one";
const PASSWORD_RESET_GRANT_FAILURE_MESSAGE =
  "Password reset request is invalid or expired";

export class AuthError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function normalizeEmail(value) {
  if (typeof value !== "string") {
    throw new AuthError(400, "A valid email address is required");
  }
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
    throw new AuthError(400, "A valid email address is required");
  }
  return email;
}

function validateName(value) {
  if (typeof value !== "string") {
    throw new AuthError(400, "Name must be between 1 and 80 characters");
  }
  const name = value.trim();
  if (name.length < 1 || name.length > 80) {
    throw new AuthError(400, "Name must be between 1 and 80 characters");
  }
  return name;
}

function validatePassword(value) {
  if (
    typeof value !== "string" ||
    value.length < 8 ||
    Buffer.byteLength(value, "utf8") > 72
  ) {
    throw new AuthError(400, "Password must be at least 8 characters and no more than 72 bytes");
  }
  if (!/[A-Z]/.test(value) || !/\d/.test(value)) {
    throw new AuthError(400, "Password must include at least one uppercase letter and one number");
  }
  return value;
}

function createOtp() {
  return randomInt(100000, 1000000).toString();
}

function hashOtp(otp, secret, purpose) {
  return createHmac("sha256", secret).update(`${purpose}:${otp}`).digest("hex");
}

function matchesOtp(otp, storedHash, secret, purpose) {
  const candidate = Buffer.from(hashOtp(otp, secret, purpose), "hex");
  const expected = Buffer.from(storedHash, "hex");
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

function hashPasswordResetGrant(token, secret) {
  return createHmac("sha256", secret)
    .update(`password-reset-grant:${token}`)
    .digest("hex");
}

function matchesPasswordResetGrant(token, storedHash, secret) {
  const candidate = Buffer.from(hashPasswordResetGrant(token, secret), "hex");
  const expected = Buffer.from(storedHash, "hex");
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

function getBcryptRounds() {
  const rounds = Number(process.env.BCRYPT_SALT_ROUNDS || DEFAULT_BCRYPT_ROUNDS);
  if (!Number.isInteger(rounds) || rounds < 10 || rounds > 15) {
    throw new Error("BCRYPT_SALT_ROUNDS must be an integer between 10 and 15");
  }
  return rounds;
}

function clearOtp(user) {
  user.otpHash = undefined;
  user.otpExpiresAt = undefined;
  user.otpPurpose = undefined;
  user.otpAttempts = 0;
}

function clearPasswordResetOtp(user) {
  user.passwordResetOtpHash = undefined;
  user.passwordResetOtpExpiresAt = undefined;
  user.passwordResetOtpAttempts = 0;
}

function clearPasswordReset(user) {
  clearPasswordResetOtp(user);
  user.passwordResetOtpLastSentAt = undefined;
  user.passwordResetResendWindowStartedAt = undefined;
  user.passwordResetResendCount = 0;
  user.passwordResetGrantHash = undefined;
  user.passwordResetGrantExpiresAt = undefined;
}

export function createAuthService({
  User,
  sendOtp = sendVerificationOtp,
  now = () => Date.now(),
  generateOtp = createOtp,
}) {
  async function sendNewOtp(
    user,
    { isResend = false, purpose = "email-verification" } = {},
  ) {
    const timestamp = now();
    const secret = getJwtSecret();

    if (isResend) {
      if (
        user.otpLastSentAt &&
        timestamp - user.otpLastSentAt.getTime() < getOtpResendCooldownMs()
      ) {
        return false;
      }

      const windowStartedAt = user.otpResendWindowStartedAt?.getTime();
      if (!windowStartedAt || timestamp - windowStartedAt >= OTP_RESEND_WINDOW_MS) {
        user.otpResendWindowStartedAt = new Date(timestamp);
        user.otpResendCount = 0;
      }
      if (user.otpResendCount >= MAX_OTP_RESENDS_PER_WINDOW) {
        return false;
      }
      user.otpResendCount += 1;
    }

    const otp = generateOtp();
    user.otpHash = hashOtp(otp, secret, purpose);
    user.otpPurpose = purpose;
    user.otpExpiresAt = new Date(timestamp + OTP_TTL_MS);
    user.otpAttempts = 0;
    user.otpLastSentAt = new Date(timestamp);
    await user.save();

    try {
      await sendOtp({
        email: user.email,
        name: user.name,
        otp,
        purpose: user.otpPurpose,
      });
    } catch {
      clearOtp(user);
      user.otpLastSentAt = undefined;
      if (isResend && user.otpResendCount > 0) {
        user.otpResendCount -= 1;
      }
      await user.save();
      throw new AuthError(503, "Verification email could not be sent; please try again");
    }
    return true;
  }

  async function sendPasswordResetOtp(user, { isResend = false } = {}) {
    const timestamp = now();
    if (
      user.passwordResetOtpLastSentAt &&
      timestamp - user.passwordResetOtpLastSentAt.getTime() < getOtpResendCooldownMs()
    ) {
      return false;
    }

    if (isResend) {
      const windowStartedAt = user.passwordResetResendWindowStartedAt?.getTime();
      if (!windowStartedAt || timestamp - windowStartedAt >= OTP_RESEND_WINDOW_MS) {
        user.passwordResetResendWindowStartedAt = new Date(timestamp);
        user.passwordResetResendCount = 0;
      }
      if (user.passwordResetResendCount >= MAX_OTP_RESENDS_PER_WINDOW) {
        return false;
      }
      user.passwordResetResendCount += 1;
    }

    const otp = generateOtp();
    user.passwordResetOtpHash = hashOtp(otp, getJwtSecret(), "password-reset");
    user.passwordResetOtpExpiresAt = new Date(timestamp + OTP_TTL_MS);
    user.passwordResetOtpAttempts = 0;
    user.passwordResetOtpLastSentAt = new Date(timestamp);
    user.passwordResetGrantHash = undefined;
    user.passwordResetGrantExpiresAt = undefined;
    await user.save();

    try {
      await sendOtp({
        email: user.email,
        name: user.name,
        otp,
        purpose: "password-reset",
      });
    } catch {
      console.error("Password reset email delivery failed");
      clearPasswordReset(user);
      await user.save();
      return false;
    }
    return true;
  }

  return {
    async register({ name, email, password } = {}) {
      const validatedName = validateName(name);
      const normalizedEmail = normalizeEmail(email);
      const validatedPassword = validatePassword(password);
      if (await User.findOne({ email: normalizedEmail })) {
        return { email: normalizedEmail };
      }

      const passwordHash = await bcrypt.hash(validatedPassword, getBcryptRounds());
      let user;
      try {
        user = await User.create({
          name: validatedName,
          email: normalizedEmail,
          passwordHash,
          emailVerified: false,
        });
      } catch (error) {
        if (error?.code === 11000) {
          return { email: normalizedEmail };
        }
        throw error;
      }
      await sendNewOtp(user);
      return { email: user.email };
    },

    async login({ email, password } = {}) {
      const normalizedEmail = normalizeEmail(email);
      const user = await User.findOne({ email: normalizedEmail }).select("+passwordHash");
      const passwordToCheck = typeof password === "string" ? password : "";
      const passwordMatches = await bcrypt.compare(
        passwordToCheck,
        user?.passwordHash || DUMMY_PASSWORD_HASH,
      );
      if (!user || !passwordMatches || !user.emailVerified) {
        throw new AuthError(401, LOGIN_FAILURE_MESSAGE);
      }

      await sendNewOtp(user, { purpose: "login" });
      return {
        requiresOtp: true,
        resendCooldownSeconds: Math.ceil(getOtpResendCooldownMs() / 1000),
      };
    },

    async verifyEmail({ email, otp } = {}) {
      const normalizedEmail = normalizeEmail(email);
      if (typeof otp !== "string" || !/^\d{6}$/.test(otp)) {
        throw new AuthError(400, "Verification code is invalid or expired");
      }

      const user = await User.findOne({ email: normalizedEmail }).select("+otpHash");
      if (
        !user ||
        user.emailVerified ||
        user.otpPurpose !== "email-verification" ||
        !user.otpHash ||
        !user.otpExpiresAt
      ) {
        throw new AuthError(400, "Verification code is invalid or expired");
      }
      if (user.otpExpiresAt.getTime() <= now()) {
        clearOtp(user);
        await user.save();
        throw new AuthError(400, "Verification code is invalid or expired");
      }
      if (user.otpAttempts >= MAX_OTP_ATTEMPTS) {
        clearOtp(user);
        await user.save();
        throw new AuthError(429, "Verification attempt limit reached; request a new code");
      }

      user.otpAttempts += 1;
      if (!matchesOtp(otp, user.otpHash, getJwtSecret(), "email-verification")) {
        await user.save();
        throw new AuthError(400, "Verification code is invalid or expired");
      }

      user.emailVerified = true;
      clearOtp(user);
      user.otpLastSentAt = undefined;
      user.otpResendWindowStartedAt = undefined;
      user.otpResendCount = 0;
      await user.save();
      return { email: user.email, emailVerified: true };
    },

    async resendVerification({ email } = {}) {
      const normalizedEmail = normalizeEmail(email);
      const user = await User.findOne({ email: normalizedEmail }).select("+otpHash");
      if (!user || user.emailVerified) {
        return {
          message: GENERIC_RESEND_MESSAGE,
          resendCooldownSeconds: Math.ceil(getOtpResendCooldownMs() / 1000),
        };
      }

      await sendNewOtp(user, { isResend: true });
      return {
        message: GENERIC_RESEND_MESSAGE,
        resendCooldownSeconds: Math.ceil(getOtpResendCooldownMs() / 1000),
      };
    },

    async verifyLoginOtp({ email, otp } = {}) {
      const normalizedEmail = normalizeEmail(email);
      if (typeof otp !== "string" || !/^\d{6}$/.test(otp)) {
        throw new AuthError(401, LOGIN_OTP_FAILURE_MESSAGE);
      }

      const user = await User.findOne({ email: normalizedEmail }).select("+otpHash");
      if (
        !user ||
        !user.emailVerified ||
        user.otpPurpose !== "login" ||
        !user.otpHash ||
        !user.otpExpiresAt
      ) {
        throw new AuthError(401, LOGIN_OTP_FAILURE_MESSAGE);
      }
      if (user.otpExpiresAt.getTime() <= now()) {
        clearOtp(user);
        await user.save();
        throw new AuthError(401, LOGIN_OTP_FAILURE_MESSAGE);
      }
      if (user.otpAttempts >= MAX_OTP_ATTEMPTS) {
        throw new AuthError(429, "Too many verification attempts; request a new code");
      }
      if (!matchesOtp(otp, user.otpHash, getJwtSecret(), "login")) {
        user.otpAttempts += 1;
        await user.save();
        throw new AuthError(401, LOGIN_OTP_FAILURE_MESSAGE);
      }

      const verifiedUser = await User.findOneAndUpdate(
        {
          _id: user._id,
          emailVerified: true,
          otpPurpose: "login",
          otpHash: user.otpHash,
          otpExpiresAt: { $gt: new Date(now()) },
          otpAttempts: { $lt: MAX_OTP_ATTEMPTS },
        },
        {
          $unset: {
            otpHash: 1,
            otpExpiresAt: 1,
            otpPurpose: 1,
            otpLastSentAt: 1,
            otpResendWindowStartedAt: 1,
            otpResendCount: 1,
          },
          $set: { otpAttempts: 0 },
        },
        { new: true },
      );
      if (!verifiedUser) {
        throw new AuthError(401, LOGIN_OTP_FAILURE_MESSAGE);
      }

      const token = jwt.sign(
        { authTokenVersion: verifiedUser.authTokenVersion ?? 0 },
        getJwtSecret(),
        {
          subject: verifiedUser._id.toString(),
          expiresIn: getJwtExpiresIn(),
        },
      );
      return { token, user: verifiedUser };
    },

    async resendLoginOtp({ email } = {}) {
      const normalizedEmail = normalizeEmail(email);
      const user = await User.findOne({ email: normalizedEmail }).select("+otpHash");
      if (
        user &&
        user.emailVerified &&
        user.otpPurpose === "login" &&
        user.otpHash
      ) {
        await sendNewOtp(user, { isResend: true, purpose: "login" });
      }
      return {
        message: GENERIC_RESEND_MESSAGE,
        resendCooldownSeconds: Math.ceil(getOtpResendCooldownMs() / 1000),
      };
    },

    async requestPasswordReset({ email } = {}) {
      const normalizedEmail = normalizeEmail(email);
      const user = await User.findOne({ email: normalizedEmail }).select(
        "+passwordResetOtpHash +passwordResetGrantHash",
      );
      if (user?.emailVerified) {
        await sendPasswordResetOtp(user);
      }
      return {
        message: PASSWORD_RESET_REQUEST_MESSAGE,
        resendCooldownSeconds: Math.ceil(getOtpResendCooldownMs() / 1000),
      };
    },

    async verifyPasswordResetOtp({ email, otp } = {}) {
      const normalizedEmail = normalizeEmail(email);
      if (typeof otp !== "string" || !/^\d{6}$/.test(otp)) {
        throw new AuthError(401, PASSWORD_RESET_OTP_FAILURE_MESSAGE);
      }

      const user = await User.findOne({ email: normalizedEmail }).select(
        "+passwordResetOtpHash +passwordResetGrantHash",
      );
      if (
        !user ||
        !user.emailVerified ||
        !user.passwordResetOtpHash ||
        !user.passwordResetOtpExpiresAt
      ) {
        throw new AuthError(401, PASSWORD_RESET_OTP_FAILURE_MESSAGE);
      }
      if (user.passwordResetOtpExpiresAt.getTime() <= now()) {
        clearPasswordResetOtp(user);
        await user.save();
        throw new AuthError(401, PASSWORD_RESET_OTP_FAILURE_MESSAGE);
      }
      if (user.passwordResetOtpAttempts >= MAX_OTP_ATTEMPTS) {
        throw new AuthError(429, "Too many verification attempts; request a new code");
      }
      if (!matchesOtp(otp, user.passwordResetOtpHash, getJwtSecret(), "password-reset")) {
        user.passwordResetOtpAttempts += 1;
        await user.save();
        throw new AuthError(401, PASSWORD_RESET_OTP_FAILURE_MESSAGE);
      }

      const resetToken = randomBytes(32).toString("base64url");
      const resetGrantHash = hashPasswordResetGrant(resetToken, getJwtSecret());
      const verifiedUser = await User.findOneAndUpdate(
        {
          _id: user._id,
          emailVerified: true,
          passwordResetOtpHash: user.passwordResetOtpHash,
          passwordResetOtpExpiresAt: { $gt: new Date(now()) },
          passwordResetOtpAttempts: { $lt: MAX_OTP_ATTEMPTS },
        },
        {
          $set: {
            passwordResetGrantHash: resetGrantHash,
            passwordResetGrantExpiresAt: new Date(now() + OTP_TTL_MS),
            passwordResetOtpAttempts: 0,
          },
          $unset: {
            passwordResetOtpHash: 1,
            passwordResetOtpExpiresAt: 1,
            passwordResetOtpLastSentAt: 1,
            passwordResetResendWindowStartedAt: 1,
            passwordResetResendCount: 1,
          },
        },
        { new: true },
      );
      if (!verifiedUser) {
        throw new AuthError(401, PASSWORD_RESET_OTP_FAILURE_MESSAGE);
      }

      return { resetToken, expiresInSeconds: OTP_TTL_MS / 1000 };
    },

    async resendPasswordResetOtp({ email } = {}) {
      const normalizedEmail = normalizeEmail(email);
      const user = await User.findOne({ email: normalizedEmail }).select(
        "+passwordResetOtpHash +passwordResetGrantHash",
      );
      if (user?.emailVerified && user.passwordResetOtpHash) {
        await sendPasswordResetOtp(user, { isResend: true });
      }
      return {
        message: PASSWORD_RESET_REQUEST_MESSAGE,
        resendCooldownSeconds: Math.ceil(getOtpResendCooldownMs() / 1000),
      };
    },

    async resetPassword({ email, resetToken, password, confirmPassword } = {}) {
      const normalizedEmail = normalizeEmail(email);
      const validatedPassword = validatePassword(password);
      if (password !== confirmPassword) {
        throw new AuthError(400, "Passwords do not match");
      }
      if (typeof resetToken !== "string" || resetToken.length !== 43) {
        throw new AuthError(401, PASSWORD_RESET_GRANT_FAILURE_MESSAGE);
      }

      const user = await User.findOne({ email: normalizedEmail }).select(
        "+passwordResetGrantHash",
      );
      if (
        !user ||
        !user.passwordResetGrantHash ||
        !user.passwordResetGrantExpiresAt ||
        !matchesPasswordResetGrant(
          resetToken,
          user.passwordResetGrantHash,
          getJwtSecret(),
        )
      ) {
        throw new AuthError(401, PASSWORD_RESET_GRANT_FAILURE_MESSAGE);
      }
      if (user.passwordResetGrantExpiresAt.getTime() <= now()) {
        user.passwordResetGrantHash = undefined;
        user.passwordResetGrantExpiresAt = undefined;
        await user.save();
        throw new AuthError(401, PASSWORD_RESET_GRANT_FAILURE_MESSAGE);
      }

      const passwordHash = await bcrypt.hash(validatedPassword, getBcryptRounds());
      const updatedUser = await User.findOneAndUpdate(
        {
          _id: user._id,
          passwordResetGrantHash: user.passwordResetGrantHash,
          passwordResetGrantExpiresAt: { $gt: new Date(now()) },
        },
        {
          $set: { passwordHash, otpAttempts: 0, passwordResetOtpAttempts: 0 },
          $inc: { authTokenVersion: 1 },
          $unset: {
            passwordResetOtpHash: 1,
            passwordResetOtpExpiresAt: 1,
            passwordResetOtpLastSentAt: 1,
            passwordResetResendWindowStartedAt: 1,
            passwordResetResendCount: 1,
            passwordResetGrantHash: 1,
            passwordResetGrantExpiresAt: 1,
            otpHash: 1,
            otpExpiresAt: 1,
            otpPurpose: 1,
            otpLastSentAt: 1,
            otpResendWindowStartedAt: 1,
            otpResendCount: 1,
          },
        },
        { new: true },
      );
      if (!updatedUser) {
        throw new AuthError(401, PASSWORD_RESET_GRANT_FAILURE_MESSAGE);
      }

      return { message: "Password reset complete. Sign in with your new password." };
    },

    async logout(user) {
      user.authTokenVersion = (user.authTokenVersion || 0) + 1;
      await user.save();
    },
  };
}

export const authService = createAuthService({ User });

export function toSafeUser(user) {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    emailVerified: user.emailVerified,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}
