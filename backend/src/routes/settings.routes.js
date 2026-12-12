import { Router } from "express";
import { createSettingsController } from "../controllers/settings.controller.js";
import { createAuthMiddleware } from "../middlewares/auth.middleware.js";
import { settingsService } from "../services/settings.service.js";

export function createSettingsRouter({ service = settingsService, UserModel } = {}) {
  const router = Router();
  const controller = createSettingsController(service);
  router.use(createAuthMiddleware(UserModel));
  router.get("/", controller.get);
  router.patch("/", controller.update);
  return router;
}

export default createSettingsRouter();
