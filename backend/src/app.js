import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import helmet from "helmet";
import authRouter from "./routes/auth.routes.js";
import profileRouter from "./routes/profile.routes.js";
import monitorRouter from "./routes/monitor.routes.js";
import incidentRouter from "./routes/incident.routes.js";
import telemetryRouter from "./routes/telemetry.routes.js";
import alertRouter from "./routes/alerts.routes.js";
import reportRouter from "./routes/report.routes.js";
import settingsRouter from "./routes/settings.routes.js";
import reliabilityNotificationRouter from "./routes/reliability-notification.routes.js";
import { errorHandler } from "./middlewares/error.middleware.js";

const app = express();

const configuredFrontendOrigin =
  process.env.FRONTEND_ORIGIN ||
  (process.env.NODE_ENV === "production" ? undefined : "http://localhost:5173");
if (!configuredFrontendOrigin) {
  throw new Error("FRONTEND_ORIGIN is required in production");
}

let frontendOrigin;
try {
  frontendOrigin = new URL(configuredFrontendOrigin).origin;
} catch {
  throw new Error("FRONTEND_ORIGIN must be a valid absolute URL");
}

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || origin === frontendOrigin) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
    exposedHeaders: ["Retry-After"],
  }),
);
app.use(helmet());
app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use(cookieParser());
app.use("/api/auth", authRouter);
app.use("/api/users", profileRouter);
app.use("/api/settings", settingsRouter);
app.use("/api/notifications", reliabilityNotificationRouter);
app.use("/api/monitors", monitorRouter);
app.use("/api/incidents", incidentRouter);
app.use("/api/telemetry", telemetryRouter);
app.use("/api/alerts", alertRouter);
app.use("/api/reports", reportRouter);
app.use(errorHandler);

export default app;
