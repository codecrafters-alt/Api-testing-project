import { Router } from "express";
import rateLimit from "express-rate-limit";
import { createReportController } from "../controllers/report.controller.js";
import { createAuthMiddleware } from "../middlewares/auth.middleware.js";
import { reportService } from "../services/report.service.js";

const reportRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 90,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { message: "Too many report requests; try again later" },
});

export function createReportRouter({ service = reportService, UserModel } = {}) {
  const router = Router();
  const controller = createReportController(service);
  router.use(createAuthMiddleware(UserModel), reportRateLimit);

  router.get("/", controller.list);
  router.post("/", controller.create);
  router.get("/options", controller.options);
  router.post("/analytics", controller.analytics);
  router.get("/:id/exports", controller.exportHistory);
  router.get("/:id/export/:format", controller.export);
  router.get("/:id", controller.get);
  router.delete("/:id", controller.remove);

  return router;
}

export default createReportRouter();
