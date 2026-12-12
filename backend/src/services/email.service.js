import nodemailer from "nodemailer";

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (character) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });
}

function createTransport() {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD } = process.env;
  if (!SMTP_HOST || !SMTP_PORT || !SMTP_USER || !SMTP_PASSWORD) {
    throw new Error("SMTP_HOST, SMTP_PORT, SMTP_USER, and SMTP_PASSWORD are required");
  }

  const port = Number(SMTP_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("SMTP_PORT must be a valid TCP port");
  }

  return nodemailer.createTransport({
    host: SMTP_HOST,
    port,
    secure: process.env.SMTP_SECURE === "true" || port === 465,
    auth: { user: SMTP_USER, pass: SMTP_PASSWORD },
  });
}

export async function sendVerificationOtp({ email, name, otp, purpose = "email-verification" }) {
  const from = process.env.SMTP_FROM;
  if (!from) {
    throw new Error("SMTP_FROM is required");
  }

  const isLogin = purpose === "login";
  const isPasswordReset = purpose === "password-reset";
  const subject = isPasswordReset
    ? "Your Reliability Sentinel password reset code"
    : isLogin
      ? "Your Reliability Sentinel sign-in code"
      : "Verify your Reliability Sentinel account";
  const heading = isPasswordReset
    ? "Reset your password"
    : isLogin
      ? "Verify your sign-in"
      : "Verify your email";
  const instruction = isPasswordReset
    ? "Use this code to verify your password reset request:"
    : isLogin
      ? "Use this code to complete your sign-in:"
      : "Use this verification code to finish creating your account:";
  const ignoredMessage = isPasswordReset
    ? "If you did not request a password reset, you can ignore this email."
    : isLogin
      ? "If you did not try to sign in, you can ignore this email."
      : "If you did not create this account, you can ignore this email.";
  const safeName = escapeHtml(name);
  const transport = createTransport();
  await transport.sendMail({
    from,
    to: email,
    subject,
    text: `Hello ${name},\n\nYour code is ${otp}. It expires in five minutes. ${ignoredMessage}`,
    html: `<!doctype html><html><body style="margin:0;background:#10131a;color:#e1e2ec;font-family:Arial,sans-serif"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 12px"><tr><td align="center"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#191b23;border:1px solid #424754;border-radius:8px"><tr><td style="padding:32px"><p style="margin:0 0 8px;color:#adc6ff;font-size:12px;font-weight:bold;letter-spacing:1px">RELIABILITY SENTINEL</p><h1 style="margin:0 0 20px;font-size:24px">${heading}</h1><p>Hello ${safeName},</p><p>${instruction}</p><p style="margin:24px 0;padding:16px;background:#0b0e15;border-radius:4px;text-align:center;font-family:monospace;font-size:32px;font-weight:bold;letter-spacing:8px">${otp}</p><p>This code expires in five minutes. ${ignoredMessage}</p></td></tr></table></td></tr></table></body></html>`,
  });
}

export async function sendAlertNotification({ to, subject, text }) {
  if (process.env.ALERT_EMAIL_ENABLED !== "true") {
    throw new Error("Alert email delivery is disabled");
  }
  const from = process.env.SMTP_FROM;
  if (!from) {
    throw new Error("SMTP_FROM is required");
  }

  const transport = createTransport();
  await transport.sendMail({ from, to, subject, text });
}
