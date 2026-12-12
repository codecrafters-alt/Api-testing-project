import { Router } from "express";
import { createTelemetryController } from "../controllers/telemetry.controller.js";
import { createAuthMiddleware } from "../middlewares/auth.middleware.js";
import { telemetryService } from "../services/telemetry.service.js";

export function createTelemetryRouter({ service = telemetryService, UserModel } = {}) {
  const router = Router();
  const controller = createTelemetryController(service);
  router.use(createAuthMiddleware(UserModel));
  router.get("/", controller.overview);
  return router;
}

export default createTelemetryRouter();
