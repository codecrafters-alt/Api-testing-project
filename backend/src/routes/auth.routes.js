import { Router } from "express";
import { createAuthController } from "../controllers/auth.controller.js";
import { createAuthMiddleware } from "../middlewares/auth.middleware.js";
import {
  createAuthRateLimitMiddleware,
  DEFAULT_AUTH_RATE_LIMITS,
} from "../middlewares/auth-rate-limit.middleware.js";
import { authService } from "../services/auth.service.js";

export function createAuthRouter({
  service = authService,
  UserModel,
  RateLimitModel,
  rateLimits = DEFAULT_AUTH_RATE_LIMITS,
} = {}) {
  const router = Router();
  const controller = createAuthController(service);
  const requireAuthentication = createAuthMiddleware(UserModel);
  const limit = (scope, policy) => createAuthRateLimitMiddleware({
    RateLimitModel,
    scope,
    ...policy,
  });

  router.post("/register", limit("register", rateLimits.register), controller.register);
  router.post("/login", limit("login", rateLimits.login), controller.login);
  router.post("/verify-email", limit("verify-email", rateLimits.verify), controller.verifyEmail);
  router.post(
    "/resend-verification",
    limit("resend-verification", rateLimits.resend),
    controller.resendVerification,
  );
  router.post("/verify-login", limit("verify-login", rateLimits.verify), controller.verifyLoginOtp);
  router.post(
    "/resend-login-otp",
    limit("resend-login-otp", rateLimits.resend),
    controller.resendLoginOtp,
  );
  router.post(
    "/forgot-password",
    limit("password-reset-request", rateLimits.passwordResetRequest),
    controller.requestPasswordReset,
  );
  router.post(
    "/verify-password-reset-otp",
    limit("password-reset-verify", rateLimits.passwordResetVerify),
    controller.verifyPasswordResetOtp,
  );
  router.post(
    "/resend-password-reset-otp",
    limit("password-reset-resend", rateLimits.passwordResetResend),
    controller.resendPasswordResetOtp,
  );
  router.post(
    "/reset-password",
    limit("password-reset-complete", rateLimits.passwordResetComplete),
    controller.resetPassword,
  );
  router.post("/logout", requireAuthentication, controller.logout);
  router.get("/me", requireAuthentication, controller.me);

  return router;
}

export default createAuthRouter();
