import { Router } from "express";
import { createProfileController } from "../controllers/profile.controller.js";
import { createAuthMiddleware } from "../middlewares/auth.middleware.js";
import { profileService } from "../services/profile.service.js";

export function createProfileRouter({
  service = profileService,
  UserModel,
} = {}) {
  const router = Router();
  const controller = createProfileController(service);
  const requireAuthentication = createAuthMiddleware(UserModel);

  router.get("/me", requireAuthentication, controller.getProfile);
  router.patch("/me", requireAuthentication, controller.updateProfile);

  return router;
}

export default createProfileRouter();
