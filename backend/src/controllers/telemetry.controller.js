import { telemetryService } from "../services/telemetry.service.js";

export function createTelemetryController(service = telemetryService) {
  return {
    async overview(req, res) {
      const telemetry = await service.getOverview(req.user._id, req.query);
      return res.json({ message: "Telemetry retrieved", telemetry });
    },
  };
}
