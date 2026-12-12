import jwt from "jsonwebtoken";
import User from "../model/user.model.js";
import { getAuthCookieName, getJwtSecret } from "../config/auth.js";

export function createAuthMiddleware(UserModel = User) {
  return async function requireAuthentication(req, res, next) {
    const token = req.cookies?.[getAuthCookieName()];
    if (!token) {
      return res.status(401).json({ message: "Authentication required" });
    }

    const secret = getJwtSecret();
    let payload;
    try {
      payload = jwt.verify(token, secret);
    } catch {
      return res.status(401).json({ message: "Authentication required" });
    }
    if (
      typeof payload !== "object" ||
      typeof payload.sub !== "string" ||
      !Number.isSafeInteger(payload.exp) ||
      payload.exp <= Math.floor(Date.now() / 1000) ||
      !Number.isSafeInteger(payload.authTokenVersion)
    ) {
      return res.status(401).json({ message: "Authentication required" });
    }

    const user = await UserModel.findById(payload.sub);
    if (
      !user ||
      !user.emailVerified ||
      payload.authTokenVersion !== (user.authTokenVersion || 0)
    ) {
      return res.status(401).json({ message: "Authentication required" });
    }
    req.user = user;
    return next();
  };
}

export default createAuthMiddleware();
