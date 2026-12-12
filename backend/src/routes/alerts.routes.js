import { Router } from "express";
import rateLimit from "express-rate-limit";
import { createAlertController } from "../controllers/alert.controller.js";
import { createAuthMiddleware } from "../middlewares/auth.middleware.js";
import { alertService } from "../services/alert.service.js";
import { monitorService } from "../services/monitor.service.js";

const alertRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 120,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { message: "Too many alert requests; try again later" },
});

export function createAlertRouter({
  service = alertService,
  monitors = monitorService,
  UserModel,
  env = process.env,
} = {}) {
  const router = Router();
  const controller = createAlertController({ service, monitors, env });
  router.use(createAuthMiddleware(UserModel), alertRateLimit);

  router.get("/dashboard", controller.dashboard);
  router.get("/stats", controller.statistics);
  router.get("/rules", controller.listRules);
  router.post("/rules", controller.createRule);
  router.patch("/rules/:ruleId/status", controller.setRuleEnabled);
  router.patch("/rules/:ruleId", controller.updateRule);
  router.delete("/rules/:ruleId", controller.deleteRule);
  router.get("/active", controller.active);
  router.get("/history", controller.history);
  router.get("/notifications", controller.notifications);
  router.post("/simulate", controller.simulate);
  router.patch("/:alertId/resolve", controller.resolve);

  return router;
}

export default createAlertRouter();
