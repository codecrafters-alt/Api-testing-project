import { Router } from "express";
import rateLimit from "express-rate-limit";
import { createMonitorController } from "../controllers/monitor.controller.js";
import { createAuthMiddleware } from "../middlewares/auth.middleware.js";
import { monitorService } from "../services/monitor.service.js";
import { monitoringScheduler } from "../services/monitoring-scheduler.service.js";
import { alertService } from "../services/alert.service.js";

const monitorRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 120,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { message: "Too many monitor requests; try again later" },
});

export function createMonitorRouter({
  service = monitorService,
  scheduler = monitoringScheduler,
  alertLifecycle,
  UserModel,
} = {}) {
  const router = Router();
  const controller = createMonitorController({
    service,
    scheduler,
    alertLifecycle,
  });
  const requireAuthentication = createAuthMiddleware(UserModel);

  router.use(requireAuthentication, monitorRateLimit);
  router.post("/", controller.create);
  router.get("/", controller.list);
  router.get("/:id/results", controller.results);
  router.patch("/:id/status", controller.setActive);
  router.get("/:id", controller.get);
  router.patch("/:id", controller.update);
  router.delete("/:id", controller.remove);

  return router;
}

export default createMonitorRouter({ alertLifecycle: alertService });
