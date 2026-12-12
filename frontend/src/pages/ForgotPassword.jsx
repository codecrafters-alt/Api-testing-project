import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  getApiErrorMessage,
  requestPasswordReset,
  resendPasswordResetOtp,
  resetPassword,
  verifyPasswordResetOtp,
} from "../services/authApi";
import "./AuthPages.css";

export default function ForgotPassword() {
  const [step, setStep] = useState("request");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = window.setTimeout(() => setCooldown((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  const requestCode = async (event) => {
    event.preventDefault();
    const normalizedEmail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setError("Enter a valid email address.");
      return;
    }

    setLoading(true);
    setError("");
    try {
      const result = await requestPasswordReset({ email: normalizedEmail });
      setEmail(normalizedEmail);
      setStep("verify");
      setCooldown(result.resendCooldownSeconds || 60);
      setNotice(result.message || "If an account exists, password reset instructions will be sent.");
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "The request could not be completed."));
    } finally {
      setLoading(false);
    }
  };

  const verifyCode = async (event) => {
    event.preventDefault();
    if (!/^\d{6}$/.test(otp)) {
      setError("Enter the six-digit reset code.");
      return;
    }

    setLoading(true);
    setError("");
    try {
      const result = await verifyPasswordResetOtp({ email, otp });
      if (!result.resetToken) {
        setError("Unable to verify the reset code; request a new one.");
        return;
      }
      setResetToken(result.resetToken);
      setOtp("");
      setNotice("");
      setStep("password");
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "Unable to verify the reset code."));
    } finally {
      setLoading(false);
    }
  };

  const resendCode = async () => {
    setLoading(true);
    setError("");
    setNotice("");
    try {
      const result = await resendPasswordResetOtp({ email });
      setCooldown(result.resendCooldownSeconds || 60);
      setNotice(result.message || "If an account exists, password reset instructions will be sent.");
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "The request could not be completed."));
    } finally {
      setLoading(false);
    }
  };

  const submitNewPassword = async (event) => {
    event.preventDefault();
    if (
      password.length < 8 ||
      new TextEncoder().encode(password).length > 72 ||
      !/[A-Z]/.test(password) ||
      !/\d/.test(password)
    ) {
      setError("Use at least 8 characters, including an uppercase letter and a number; maximum 72 bytes.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);
    setError("");
    try {
      await resetPassword({ email, resetToken, password, confirmPassword });
      setPassword("");
      setConfirmPassword("");
      setResetToken("");
      setStep("complete");
      setNotice("Your password has been reset. Sign in with your new password and email code.");
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "Unable to reset your password."));
    } finally {
      setLoading(false);
    }
  };

  const useAnotherEmail = () => {
    setStep("request");
    setOtp("");
    setResetToken("");
    setPassword("");
    setConfirmPassword("");
    setError("");
    setNotice("");
    setCooldown(0);
  };

  if (step === "complete") {
    return (
      <section className="auth-page">
        <h1>Password reset</h1>
        <p className="auth-message" role="status">{notice}</p>
        <p className="auth-switch"><Link to="/login">Return to sign in</Link></p>
      </section>
    );
  }

  return (
    <section className="auth-page">
      <h1>
        {step === "request"
          ? "Forgot password?"
          : step === "verify"
            ? "Verify reset code"
            : "Set a new password"}
      </h1>
      <p>
        {step === "request"
          ? "Enter your email and we’ll send password reset instructions if an account exists."
          : step === "verify"
            ? "Enter the six-digit code sent to your registered email."
            : "Choose a new password for your account."}
      </p>

      {step === "request" && (
        <form className="auth-form" onSubmit={requestCode} noValidate>
          <label>
            Email address
            <input
              type="email"
              name="email"
              autoComplete="email"
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                setError("");
              }}
              required
            />
          </label>
          {error && <p className="auth-error" role="alert">{error}</p>}
          <button className="auth-submit" type="submit" disabled={loading}>
            {loading ? "Sending…" : "Send reset code"}
          </button>
        </form>
      )}

      {step === "verify" && (
        <form className="auth-form" onSubmit={verifyCode} noValidate>
          <label>
            Email address
            <input type="email" value={email} readOnly />
          </label>
          <label>
            Six-digit reset code
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={otp}
              onChange={(event) => {
                setOtp(event.target.value.replace(/\D/g, "").slice(0, 6));
                setError("");
              }}
              required
            />
          </label>
          {notice && <p className="auth-message" role="status">{notice}</p>}
          {error && <p className="auth-error" role="alert">{error}</p>}
          <button className="auth-submit" type="submit" disabled={loading}>
            {loading ? "Verifying…" : "Verify code"}
          </button>
          <button className="auth-secondary" type="button" onClick={resendCode} disabled={loading || cooldown > 0}>
            {cooldown > 0 ? `Resend code in ${cooldown}s` : "Resend code"}
          </button>
        </form>
      )}

      {step === "password" && (
        <form className="auth-form" onSubmit={submitNewPassword} noValidate>
          <label>
            New password
            <input
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                setError("");
              }}
              required
            />
            <span className="auth-password-hint">
              At least 8 characters, including an uppercase letter and a number; maximum 72 bytes.
            </span>
          </label>
          <label>
            Confirm new password
            <input
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) => {
                setConfirmPassword(event.target.value);
                setError("");
              }}
              required
            />
          </label>
          {error && <p className="auth-error" role="alert">{error}</p>}
          <button className="auth-submit" type="submit" disabled={loading}>
            {loading ? "Saving…" : "Reset password"}
          </button>
        </form>
      )}

      {step !== "request" && (
        <p className="auth-switch">
          <button className="auth-link-button" type="button" onClick={useAnotherEmail} disabled={loading}>
            Use a different email
          </button>
        </p>
      )}
      {step === "request" && (
        <p className="auth-switch"><Link to="/login">Back to sign in</Link></p>
      )}
    </section>
  );
}
