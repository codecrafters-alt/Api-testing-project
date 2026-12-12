import { Router } from "express";
import rateLimit from "express-rate-limit";
import { createIncidentController } from "../controllers/incident.controller.js";
import { createAuthMiddleware } from "../middlewares/auth.middleware.js";
import { incidentService } from "../services/incident.service.js";
import { aiInvestigationService } from "../services/ai-investigation.service.js";

const investigationRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { message: "Too many investigation requests; try again later" },
});

export function createIncidentRouter({
  service = incidentService,
  investigationService = aiInvestigationService,
  UserModel,
} = {}) {
  const router = Router();
  const controller = createIncidentController({ service, investigationService });
  router.use(createAuthMiddleware(UserModel));
  router.get("/", controller.list);
  router.get("/:id/investigation", controller.investigation);
  router.post("/:id/investigation", investigationRateLimit, controller.generateInvestigation);
  router.post(
    "/:id/investigation/regenerate",
    investigationRateLimit,
    controller.regenerateInvestigation,
  );
  router.get("/:id/timeline", controller.timeline);
  router.get("/:id/telemetry", controller.telemetry);
  router.patch("/:id/acknowledge", controller.acknowledge);
  router.patch("/:id/resolve", controller.resolve);
  router.get("/:id", controller.get);
  return router;
}

export default createIncidentRouter();
