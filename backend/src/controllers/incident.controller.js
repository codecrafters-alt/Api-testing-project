import { incidentService } from "../services/incident.service.js";
import { aiInvestigationService } from "../services/ai-investigation.service.js";

export function createIncidentController({
  service = incidentService,
  investigationService = aiInvestigationService,
} = {}) {
  return {
    async list(req, res) {
      const result = await service.list(req.user._id, req.query);
      return res.json({ message: "Incidents retrieved", ...result });
    },

    async get(req, res) {
      const incident = await service.get(req.user._id, req.params.id);
      return res.json({ message: "Incident retrieved", incident });
    },

    async acknowledge(req, res) {
      const incident = await service.acknowledge(req.user._id, req.params.id);
      return res.json({ message: "Incident acknowledged", incident });
    },

    async resolve(req, res) {
      const incident = await service.resolve(req.user._id, req.params.id);
      return res.json({ message: "Incident resolved", incident });
    },

    async timeline(req, res) {
      const incident = await service.get(req.user._id, req.params.id);
      return res.json({ message: "Incident timeline retrieved", timeline: incident.timeline });
    },

    async telemetry(req, res) {
      const telemetry = await service.getTelemetry(req.user._id, req.params.id);
      return res.json({ message: "Incident telemetry retrieved", ...telemetry });
    },

    async investigation(req, res) {
      const investigation = await investigationService.getInvestigation(
        req.user._id,
        req.params.id,
      );
      return res.json({ message: "Incident investigation retrieved", investigation });
    },

    async generateInvestigation(req, res) {
      const investigation = await investigationService.generate(
        req.user._id,
        req.params.id,
      );
      return res.json({ message: "Incident investigation generated", investigation });
    },

    async regenerateInvestigation(req, res) {
      const investigation = await investigationService.generate(
        req.user._id,
        req.params.id,
        { regenerate: true },
      );
      return res.json({ message: "Incident investigation regenerated", investigation });
    },
  };
}
