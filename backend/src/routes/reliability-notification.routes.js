import { Router } from "express";
import rateLimit from "express-rate-limit";
import { createReliabilityNotificationController } from "../controllers/reliability-notification.controller.js";
import { createAuthMiddleware } from "../middlewares/auth.middleware.js";
import { reliabilityNotificationService } from "../services/reliability-notification.service.js";

const notificationRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 120,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { message: "Too many notification requests; try again later" },
});

export function createReliabilityNotificationRouter({
  service = reliabilityNotificationService,
  UserModel,
} = {}) {
  const router = Router();
  const controller = createReliabilityNotificationController(service);
  router.use(createAuthMiddleware(UserModel), notificationRateLimit);
  router.get("/", controller.list);
  router.patch("/:id/read", controller.markInAppRead);
  router.patch("/:id/delivery", controller.markBrowserDelivery);
  return router;
}

export default createReliabilityNotificationRouter();
