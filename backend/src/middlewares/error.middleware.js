import { AuthError } from "../services/auth.service.js";
import { ProfileError } from "../services/profile.service.js";
import { MonitorError } from "../services/monitor.service.js";
import { IncidentError } from "../services/incident.service.js";
import { InvestigationError } from "../services/ai-investigation.service.js";
import { TelemetryError } from "../services/telemetry.service.js";
import { AlertError } from "../services/alert.service.js";
import { ReportError } from "../services/report.service.js";
import { SettingsError } from "../services/settings.service.js";
import { ReliabilityNotificationError } from "../services/reliability-notification.service.js";

export function errorHandler(error, _req, res, _next) {
  if (
    error instanceof AuthError ||
    error instanceof ProfileError ||
    error instanceof MonitorError ||
    error instanceof IncidentError ||
    error instanceof InvestigationError ||
    error instanceof TelemetryError ||
    error instanceof AlertError ||
    error instanceof ReportError ||
    error instanceof SettingsError ||
    error instanceof ReliabilityNotificationError
  ) {
    return res.status(error.status).json({ message: error.message });
  }
  if (error?.code === 11000) {
    return res.status(409).json({ message: "An account with this email already exists" });
  }
  if (error?.name === "ValidationError") {
    return res.status(400).json({ message: "Submitted data is invalid" });
  }
  if (error?.type === "entity.parse.failed" && error?.status === 400) {
    return res.status(400).json({ message: "Request body must be valid JSON" });
  }

  console.error("Unhandled API error");
  return res.status(500).json({ message: "An unexpected error occurred" });
}
