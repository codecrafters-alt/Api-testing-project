import { authService, toSafeUser } from "../services/auth.service.js";
import { getAuthCookieName, getAuthCookieOptions } from "../config/auth.js";

export function createAuthController(service = authService) {
  return {
    async register(req, res) {
      const result = await service.register(req.body);
      return res.status(202).json({
        message: "If registration can proceed, a verification message will be sent",
        email: result.email,
      });
    },

    async login(req, res) {
      const result = await service.login(req.body);
      return res.status(202).json({
        requiresOtp: result.requiresOtp,
        resendCooldownSeconds: result.resendCooldownSeconds,
        message: "If the credentials are valid, a sign-in code will be sent",
      });
    },

    async verifyLoginOtp(req, res) {
      const { token, user } = await service.verifyLoginOtp(req.body);
      res.cookie(getAuthCookieName(), token, getAuthCookieOptions());
      return res.json({ user: toSafeUser(user) });
    },

    async resendLoginOtp(req, res) {
      const result = await service.resendLoginOtp(req.body);
      return res.status(202).json(result);
    },

    async requestPasswordReset(req, res) {
      const result = await service.requestPasswordReset(req.body);
      return res.status(202).json(result);
    },

    async verifyPasswordResetOtp(req, res) {
      const result = await service.verifyPasswordResetOtp(req.body);
      return res.json(result);
    },

    async resendPasswordResetOtp(req, res) {
      const result = await service.resendPasswordResetOtp(req.body);
      return res.status(202).json(result);
    },

    async resetPassword(req, res) {
      const result = await service.resetPassword(req.body);
      return res.json(result);
    },

    async verifyEmail(req, res) {
      const result = await service.verifyEmail(req.body);
      return res.json({ message: "Email verified", ...result });
    },

    async resendVerification(req, res) {
      const result = await service.resendVerification(req.body);
      return res.json(result);
    },

    async logout(req, res) {
      await service.logout(req.user);
      res.clearCookie(getAuthCookieName(), getAuthCookieOptions(false));
      return res.json({ message: "Logged out" });
    },

    me(req, res) {
      return res.json({ user: toSafeUser(req.user) });
    },
  };
}
