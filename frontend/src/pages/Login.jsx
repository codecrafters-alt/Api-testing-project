import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Eye, EyeOff } from "lucide-react";
import useAuth from "../hooks/useAuth";
import { getApiErrorMessage } from "../services/authApi";
import "./AuthPages.css";

export default function Login() {
  const { login, verifyLoginOtp, resendLoginOtp } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [values, setValues] = useState({ email: "", password: "" });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [otpStep, setOtpStep] = useState(false);
  const [otp, setOtp] = useState("");
  const [resendIn, setResendIn] = useState(0);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (resendIn <= 0) return undefined;
    const timer = window.setTimeout(() => setResendIn((remaining) => remaining - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [resendIn]);

  const update = (event) => {
    setValues((current) => ({ ...current, [event.target.name]: event.target.value }));
    setError("");
  };

  const submit = async (event) => {
    event.preventDefault();
    if (!otpStep) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) {
        setError("Enter a valid email address.");
        return;
      }
      if (!values.password) {
        setError("Enter your password.");
        return;
      }
    } else if (!/^\d{6}$/.test(otp)) {
      setError("Enter the six-digit sign-in code.");
      return;
    }

    setLoading(true);
    setError("");
    try {
      if (!otpStep) {
        const result = await login({ email: values.email.trim(), password: values.password });
        if (result.requiresOtp) {
          setOtpStep(true);
          setResendIn(result.resendCooldownSeconds || 60);
          setNotice("If the credentials are valid, a sign-in code has been sent.");
          return;
        }
      } else {
        await verifyLoginOtp({ email: values.email.trim(), otp });
      }
      navigate(location.state?.from?.pathname || "/", { replace: true });
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, otpStep ? "Sign-in verification failed." : "Sign in failed."));
    } finally {
      setLoading(false);
    }
  };

  const resendCode = async () => {
    setLoading(true);
    setError("");
    setNotice("");
    try {
      const result = await resendLoginOtp({ email: values.email.trim() });
      setNotice("If a sign-in code can be sent, it will arrive shortly.");
      setResendIn(result.resendCooldownSeconds || 60);
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "The request could not be completed."));
    } finally {
      setLoading(false);
    }
  };

  const useAnotherAccount = () => {
    setOtpStep(false);
    setOtp("");
    setError("");
    setNotice("");
  };

  return (
    <section className="auth-page">
      <h1>Sign in</h1>
      <p>{otpStep ? "Enter the code sent to your registered email." : "Access your Reliability Sentinel workspace."}</p>
      <form className="auth-form" onSubmit={submit} noValidate>
        <label>
          Email address
          <input
            type="email"
            name="email"
            autoComplete="email"
            value={values.email}
            onChange={update}
            readOnly={otpStep}
            required
          />
        </label>
        {!otpStep ? (
          <label>
            Password
            <span className="auth-password-field">
              <input
                type={showPassword ? "text" : "password"}
                name="password"
                autoComplete="current-password"
                value={values.password}
                onChange={update}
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
          </label>
        ) : (
          <label>
            Sign-in code
            <input
              type="text"
              name="otp"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              value={otp}
              onChange={(event) => {
                setOtp(event.target.value.replace(/\D/g, "").slice(0, 6));
                setError("");
              }}
              required
            />
          </label>
        )}
        {notice && <p className="auth-message" role="status">{notice}</p>}
        {error && <p className="auth-error" role="alert">{error}</p>}
        <button className="auth-submit" type="submit" disabled={loading}>
          {loading ? (otpStep ? "Verifying…" : "Signing in…") : (otpStep ? "Verify and sign in" : "Continue")}
        </button>
      </form>
      {otpStep ? (
        <div className="auth-switch">
          <button type="button" className="auth-link-button" onClick={resendCode} disabled={loading || resendIn > 0}>
            {resendIn > 0 ? `Resend code in ${resendIn}s` : "Resend code"}
          </button>
          <button type="button" className="auth-link-button" onClick={useAnotherAccount} disabled={loading}>
            Use another account
          </button>
        </div>
      ) : (
        <>
          <p className="auth-switch">
            <Link to="/forgot-password">Forgot Password?</Link>
          </p>
          <p className="auth-switch">
            New to Reliability Sentinel? <Link to="/register">Create an account</Link>
          </p>
        </>
      )}
    </section>
  );
}
