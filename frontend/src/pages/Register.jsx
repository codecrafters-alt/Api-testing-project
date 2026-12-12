import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Eye, EyeOff } from "lucide-react";
import {
  getApiErrorMessage,
  registerAccount,
  resendVerification,
  verifyEmail,
} from "../services/authApi";
import "./AuthPages.css";

const RESEND_COOLDOWN_SECONDS = 60;

export default function Register() {
  const navigate = useNavigate();
  const [step, setStep] = useState("register");
  const [values, setValues] = useState({
    name: "",
    email: "",
    password: "",
    otp: "",
  });
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = window.setTimeout(() => setCooldown((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  const update = (event) => {
    setValues((current) => ({ ...current, [event.target.name]: event.target.value }));
    setError("");
    setMessage("");
  };

  const submitRegistration = async (event) => {
    event.preventDefault();
    const name = values.name.trim();
    const email = values.email.trim();
    if (!name || name.length > 80) {
      setError("Name must be between 1 and 80 characters.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError("Enter a valid email address.");
      return;
    }
    if (values.password.length < 8 || new TextEncoder().encode(values.password).length > 72) {
      setError("Password must be at least 8 characters and no more than 72 bytes.");
      return;
    }
    if (!/[A-Z]/.test(values.password) || !/\d/.test(values.password)) {
      setError("Password must include at least one uppercase letter and one number.");
      return;
    }

    setLoading(true);
    setError("");
    try {
      await registerAccount({ name, email, password: values.password });
      setValues((current) => ({ ...current, name, email, password: "" }));
      setStep("verify");
      setCooldown(RESEND_COOLDOWN_SECONDS);
      setMessage("A verification code has been sent to your email.");
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "Registration failed."));
    } finally {
      setLoading(false);
    }
  };

  const submitVerification = async (event) => {
    event.preventDefault();
    if (!/^\d{6}$/.test(values.otp)) {
      setError("Enter the six-digit verification code.");
      return;
    }

    setLoading(true);
    setError("");
    try {
      await verifyEmail({ email: values.email, otp: values.otp });
      setMessage("Email verified. You can now sign in.");
      setStep("complete");
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "Verification failed."));
    } finally {
      setLoading(false);
    }
  };

  const requestAnotherCode = async () => {
    setLoading(true);
    setError("");
    setMessage("");
    try {
      const result = await resendVerification({ email: values.email });
      setMessage(result.message || "If the account can receive a code, one will be sent.");
      setCooldown(RESEND_COOLDOWN_SECONDS);
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "Could not resend the verification code."));
    } finally {
      setLoading(false);
    }
  };

  if (step === "complete") {
    return (
      <section className="auth-page">
        <h1>Email verified</h1>
        <p role="status">{message}</p>
        <button className="auth-submit" type="button" onClick={() => navigate("/login")}>
          Continue to sign in
        </button>
      </section>
    );
  }

  return (
    <section className="auth-page">
      <h1>{step === "register" ? "Create your account" : "Verify your email"}</h1>
      <p>
        {step === "register"
          ? "Register to monitor your APIs with Reliability Sentinel."
          : `Enter the code sent to ${values.email}.`}
      </p>
      {step === "register" ? (
        <form className="auth-form" onSubmit={submitRegistration} noValidate>
          <label>
            Full name
            <input
              name="name"
              autoComplete="name"
              maxLength={80}
              value={values.name}
              onChange={update}
              required
            />
          </label>
          <label>
            Email address
            <input
              type="email"
              name="email"
              autoComplete="email"
              value={values.email}
              onChange={update}
              required
            />
          </label>
          <label>
            Password
            <span className="auth-password-field">
              <input
                type={showPassword ? "text" : "password"}
                name="password"
                autoComplete="new-password"
                value={values.password}
                onChange={update}
                aria-describedby="registration-password-hint"
                required
              />
              <button
                className="auth-password-toggle"
                type="button"
                onClick={() => setShowPassword((visible) => !visible)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </span>
            <span className="auth-password-hint" id="registration-password-hint">
              Use at least 8 characters, including an uppercase letter and a number.
            </span>
          </label>
          {error && <p className="auth-error" role="alert">{error}</p>}
          <button className="auth-submit" type="submit" disabled={loading}>
            {loading ? "Creating account…" : "Create account"}
          </button>
        </form>
      ) : (
        <form className="auth-form" onSubmit={submitVerification} noValidate>
          <label>
            Six-digit verification code
            <input
              name="otp"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={values.otp}
              onChange={update}
              required
            />
          </label>
          {error && <p className="auth-error" role="alert">{error}</p>}
          {message && <p className="auth-message" role="status">{message}</p>}
          <button className="auth-submit" type="submit" disabled={loading}>
            {loading ? "Verifying…" : "Verify email"}
          </button>
          <button
            className="auth-secondary"
            type="button"
            onClick={requestAnotherCode}
            disabled={loading || cooldown > 0}
          >
            {cooldown > 0 ? `Resend code in ${cooldown}s` : "Resend verification code"}
          </button>
        </form>
      )}
      {step === "register" && (
        <p className="auth-switch">
          Already registered? <Link to="/login">Sign in</Link>
        </p>
      )}
    </section>
  );
}
